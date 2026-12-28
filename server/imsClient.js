import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  detectLoginFailure,
  extractAnySubmitForm,
  extractCourseDirectoryFromHtml,
  extractNavigationTargets,
  extractProfessorsFromTimetableHtml,
  extractSemesterForm,
  extractStudentPhotoUrl,
  filterSelectsForBatch,
  getBatchSchedule,
  inferGradYear,
  parseAttendancePage,
  parseLoginForm,
  parseRefreshCaptcha,
  parseStudentMeta,
  parseTimetableHtml,
} from './attendanceParser.js';
import { buildDemoTimetable } from './demoData.js';

const IMS_BASE = 'https://www.imsnsit.org/imsnsit/';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SESSION_TTL_MS = 20 * 60 * 1000;
const MAX_SESSIONS = 400;
const TOKEN_PREFIX = 'st1.';
const TOKEN_SECRET_SEED =
  process.env.SESSION_SECRET ||
  process.env.VERCEL_PROJECT_ID ||
  process.env.VERCEL_GIT_REPO_ID ||
  process.env.RENDER_SERVICE_ID ||
  'mynsut-stateless-session-key';
const SESSION_KEY = crypto.createHash('sha256').update(TOKEN_SECRET_SEED).digest();

const sessions = new Map();

function pruneSessionsIfFull() {
  if (sessions.size < MAX_SESSIONS) return;
  let oldestId = null;
  let oldestTime = Infinity;
  for (const [id, sess] of sessions.entries()) {
    if (sess.lastActive < oldestTime) {
      oldestTime = sess.lastActive;
      oldestId = id;
    }
  }
  if (oldestId) sessions.delete(oldestId);
}

setInterval(() => {
  const now = Date.now();
  for (const [id, sess] of sessions.entries()) {
    if (now - sess.lastActive > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
}, 5 * 60 * 1000).unref();

export class ImsError extends Error {
  constructor(message, status = 500, extra = {}) {
    super(message);
    this.name = 'ImsError';
    this.status = status;
    Object.assign(this, extra);
  }
}

function createCookieJar(initialEntries = []) {
  const cookies = new Map(initialEntries);
  return {
    capture(response) {
      const setCookies =
        typeof response.headers.getSetCookie === 'function'
          ? response.headers.getSetCookie()
          : [];
      for (const raw of setCookies) {
        const pair = raw.split(';')[0];
        const eqIdx = pair.indexOf('=');
        if (eqIdx > 0) {
          cookies.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
        }
      }
    },
    entries() {
      return [...cookies.entries()];
    },
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

export function exportSessionToken(session) {
  const { photoDataUrl: _dropPhoto, ...compactMeta } = session.meta || {};
  const payload = {
    id: session.id,
    c: session.jar.entries(),
    ft: session.formTokens,
    li: Boolean(session.loggedIn),
    uid: session.uid || null,
    m: compactMeta,
    cd: session.courseDirectory ? [...session.courseDirectory.entries()] : [],
    au: session.attendanceUrl || null,
    ar: session.attendanceReferer || null,
    tu: session.timetableUrl || null,
    tr: session.timetableReferer || null,
    t: Date.now(),
  };
  const compressed = zlib.deflateRawSync(Buffer.from(JSON.stringify(payload), 'utf8'));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TOKEN_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decodeSessionToken(token) {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) return null;
  try {
    const parts = token.slice(TOKEN_PREFIX.length).split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(dataB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_KEY, iv);
    decipher.setAuthTag(tag);
    const compressed = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const data = JSON.parse(zlib.inflateRawSync(compressed).toString('utf8'));
    if (!data || !data.id || Date.now() - Number(data.t || 0) > SESSION_TTL_MS) {
      return null;
    }
    return {
      id: data.id,
      jar: createCookieJar(Array.isArray(data.c) ? data.c : []),
      formTokens: data.ft || null,
      loggedIn: Boolean(data.li),
      uid: data.uid || null,
      meta: data.m || {},
      courseDirectory: new Map(Array.isArray(data.cd) ? data.cd : []),
      attendanceUrl: data.au || null,
      attendanceReferer: data.ar || null,
      timetableUrl: data.tu || null,
      timetableReferer: data.tr || null,
      timetable: null,
      lastActive: Date.now(),
    };
  } catch {
    return null;
  }
}

async function imsFetch(session, relativeOrFullUrl, options = {}) {
  const url = new URL(relativeOrFullUrl, IMS_BASE).toString();
  const headers = {
    'User-Agent': CHROME_UA,
    Accept:
      options.accept ||
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: options.referer || `${IMS_BASE}student.htm`,
    ...(options.headers || {}),
  };

  let currentUrl = url;
  let currentMethod = options.method || 'GET';
  let currentBody = options.body;

  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(currentUrl, {
      method: currentMethod,
      headers: {
        ...headers,
        Cookie: session.jar.header(),
      },
      body: currentBody,
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    session.jar.capture(res);

    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      currentUrl = new URL(res.headers.get('location'), currentUrl).toString();
      currentMethod = 'GET';
      currentBody = undefined;
      delete headers['Content-Type'];
      continue;
    }

    return { res, finalUrl: currentUrl };
  }

  throw new ImsError('Too many redirects from NSUT IMS portal.', 502);
}

async function fetchImageDataUrl(session, imageUrl, referer) {
  const { res } = await imsFetch(session, imageUrl, {
    accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    referer: referer || `${IMS_BASE}student.htm`,
  });
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 100) return null;
  return `data:${contentType};base64,${buf.toString('base64')}`;
}

export function getSession(sessionId) {
  let sess = sessions.get(sessionId);
  if (!sess) {
    sess = decodeSessionToken(sessionId);
  }
  if (!sess) {
    throw new ImsError('Session expired or not found. Please reload CAPTCHA.', 440);
  }
  sess.lastActive = Date.now();
  return sess;
}

export async function initLoginSession() {
  const sessionId = crypto.randomUUID();
  const session = {
    id: sessionId,
    jar: createCookieJar(),
    formTokens: null,
    loggedIn: false,
    uid: null,
    meta: {},
    courseDirectory: new Map(),
    attendanceUrl: null,
    attendanceReferer: null,
    timetableUrl: null,
    timetableReferer: null,
    timetable: null,
    lastActive: Date.now(),
  };

  try {
    await imsFetch(session, '', { referer: IMS_BASE });
    await imsFetch(session, 'plum5_fw_login.php?t=sw&w=1', { referer: IMS_BASE });
    const { res } = await imsFetch(session, 'student_login110.php', {
      referer: `${IMS_BASE}student.htm`,
    });
    const html = await res.text();
    const formTokens = parseLoginForm(html);

    if (!formTokens.hasLoginForm || !formTokens.captchaSrc) {
      throw new ImsError(
        'NSUT IMS login form did not load as expected. The portal may be temporarily down.',
        502
      );
    }

    session.formTokens = formTokens;
    pruneSessionsIfFull();
    sessions.set(sessionId, session);

    const captchaDataUrl = await fetchImageDataUrl(
      session,
      formTokens.captchaSrc.replace(/^\/+/, ''),
      `${IMS_BASE}student_login.php`
    );

    if (!captchaDataUrl) {
      throw new ImsError('Unable to load CAPTCHA image from NSUT IMS.', 502);
    }

    return {
      sessionId: exportSessionToken(session),
      captchaDataUrl,
      finYear: formTokens.fy,
      institution: formTokens.comp,
    };
  } catch (err) {
    sessions.delete(sessionId);
    if (err instanceof ImsError) throw err;
    throw new ImsError(
      `Could not reach NSUT IMS portal (${err.message || 'network error'}).`,
      502
    );
  }
}

async function refreshCaptchaForSession(session) {
  const { res } = await imsFetch(session, 'plum5_fw_utils.php?rty=captcha&typ=login', {
    referer: `${IMS_BASE}student_login.php`,
  });
  const jsHtml = await res.text();
  const nextPath = parseRefreshCaptcha(jsHtml);
  if (!nextPath) {
    const loginRes = await imsFetch(session, 'student_login.php', {
      referer: `${IMS_BASE}student.htm`,
    });
    const html = await loginRes.res.text();
    const tokens = parseLoginForm(html);
    if (!tokens.captchaSrc) {
      throw new ImsError('Failed to refresh CAPTCHA from NSUT IMS.', 502);
    }
    session.formTokens = tokens;
    const captchaDataUrl = await fetchImageDataUrl(
      session,
      tokens.captchaSrc.replace(/^\/+/, ''),
      `${IMS_BASE}student_login.php`
    );
    return { captchaDataUrl, sessionId: exportSessionToken(session) };
  }

  const captchaDataUrl = await fetchImageDataUrl(
    session,
    nextPath.replace(/^\/+/, ''),
    `${IMS_BASE}student_login.php`
  );
  return { captchaDataUrl, sessionId: exportSessionToken(session) };
}

export async function refreshSessionCaptcha(sessionId) {
  const session = getSession(sessionId);
  return await refreshCaptchaForSession(session);
}

export async function loginAndFetchAttendance(sessionId, { uid, pwd, cap, semester, filters }) {
  const session = getSession(sessionId);
  if (!session.formTokens) {
    throw new ImsError('Login form not initialized. Please refresh CAPTCHA.', 400);
  }

  const trimmedUid = String(uid || '').trim();
  const rawPwd = String(pwd || '');
  const trimmedCap = String(cap || '').trim();

  if (!trimmedUid || !rawPwd || !trimmedCap) {
    throw new ImsError('Roll Number / User ID, Password, and CAPTCHA are all required.', 400);
  }

  const params = new URLSearchParams({
    f: '',
    uid: trimmedUid,
    pwd: rawPwd,
    HRAND_NUM: session.formTokens.hrandNum,
    fy: session.formTokens.fy,
    comp: session.formTokens.comp,
    cap: trimmedCap,
    logintype: session.formTokens.logintype || 'student',
  });

  const { res, finalUrl } = await imsFetch(session, 'student_login.php', {
    method: 'POST',
    referer: `${IMS_BASE}student_login.php`,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  const postHtml = await res.text();
  const failure = detectLoginFailure(postHtml);

  if (failure.failed) {
    let nextCaptcha = null;
    let nextSessionId = exportSessionToken(session);
    try {
      const updatedTokens = parseLoginForm(postHtml);
      if (updatedTokens.hasLoginForm) {
        session.formTokens = updatedTokens;
      }
      const refreshed = await refreshCaptchaForSession(session);
      nextCaptcha = refreshed.captchaDataUrl;
      nextSessionId = refreshed.sessionId;
    } catch {
      // Ignore secondary refresh error
    }

    throw new ImsError(failure.reason, 401, {
      captchaDataUrl: nextCaptcha,
      sessionId: nextSessionId,
    });
  }

  session.loggedIn = true;
  session.uid = trimmedUid;

  return await discoverAndParseAttendance(session, postHtml, finalUrl, { semester, filters });
}

async function discoverAndParseAttendance(session, entryHtml, entryUrl, opts = {}) {
  const visited = new Set();
  const queue = [{ html: entryHtml, url: entryUrl, depth: 0 }];
  const mergedMeta = {
    rollNumber: session.uid,
    finYear: session.formTokens?.fy || '2026-27',
  };

  let myAttendanceLink = null;
  let myActivitiesLinks = [];
  let profileLinks = [];
  let transcriptLinks = [];
  let timetableLinks = [];
  let examSubmenuLinks = [];
  let photoCandidate = null;
  let directAttendance = null;
  const seenMenuLabels = new Set();
  const fallbackLinks = [];

  const scanHtml = (html, url, refererUsed) => {
    const m = parseStudentMeta(html);
    for (const [k, v] of Object.entries(m)) {
      if (v && !mergedMeta[k]) mergedMeta[k] = v;
    }
    if (!photoCandidate) {
      const pUrl = extractStudentPhotoUrl(html, url);
      if (pUrl) photoCandidate = { url: pUrl, referer: url };
    }

    if (!directAttendance) {
      const parsedHere = parseAttendancePage(html);
      const semFormHere = extractSemesterForm(html, url);
      const selectNames = semFormHere
        ? semFormHere.selectOptions.map((s) => s.name.toLowerCase())
        : [];
      const hasYearAndSem =
        selectNames.some((n) => n === 'year') &&
        selectNames.some((n) => n === 'sem' || n === 'semester');
      if (parsedHere.subjects.length > 0 || hasYearAndSem) {
        directAttendance = { html, url, referer: refererUsed || url };
      }
    }

    const targets = extractNavigationTargets(html, url);
    for (const link of targets.links) {
      if (/logout|lo=1|signout/i.test(link.url)) continue;
      if (link.text) seenMenuLabels.add(link.text);
      const norm = link.text.toLowerCase().replace(/\s+/g, '');
      if (norm === 'myattendance' || /my\s*attendance/i.test(link.text)) {
        if (!myAttendanceLink) myAttendanceLink = link;
      } else if (norm === 'myactivities' || /my\s*activit/i.test(link.text)) {
        myActivitiesLinks.push(link);
      } else if (/personal\s*info|my\s*profile|student\s*profile|profile/i.test(link.text)) {
        profileLinks.push(link);
      } else if (/student\s*transcript\s*\(\s*cbcs\s*\)/i.test(link.text)) {
        transcriptLinks.unshift(link);
      } else if (/^my\s*time\s*table$/i.test(link.text.trim())) {
        timetableLinks.unshift(link);
      } else if (/^class\s*time\s*table$/i.test(link.text.trim())) {
        timetableLinks.push(link);
      } else if (/transcript.*cbcs|cbcs.*transcript/i.test(link.text)) {
        transcriptLinks.push(link);
      } else if (/nsut\s*transcript|current\s*semester\s*registered\s*courses|semester\s*wise\s*grade\s*card/i.test(link.text)) {
        transcriptLinks.push(link);
      } else if (/transcript|grade\s*card/i.test(link.text)) {
        transcriptLinks.push(link);
      } else if (/exam|academ|result/i.test(link.text) && !/admit|hall/i.test(link.text)) {
        examSubmenuLinks.push(link);
      } else if (/attend/i.test(link.text) || /attend/i.test(link.url)) {
        fallbackLinks.unshift(link);
      }
    }

    for (const su of targets.scriptUrls) {
      if (/attend/i.test(su)) {
        fallbackLinks.push({ text: 'script', url: su, referer: url });
      }
    }

    return [
      ...targets.frames,
      ...targets.scriptUrls.map((su) => ({ name: 'script-nav', url: su })),
    ];
  };

  // Crawl all framesets up to depth 3
  while (queue.length > 0 && visited.size < 25) {
    const item = queue.shift();
    if (visited.has(item.url) || item.depth > 3) continue;
    visited.add(item.url);

    const frames = scanHtml(item.html, item.url, item.referer);
    for (const frame of frames) {
      if (visited.has(frame.url) || /logout|lo=1/i.test(frame.url)) continue;
      try {
        const { res, finalUrl } = await imsFetch(session, frame.url, { referer: item.url });
        const frameHtml = await res.text();
        queue.push({ html: frameHtml, url: finalUrl, referer: item.url, depth: item.depth + 1 });
      } catch {
        // Ignore broken frame
      }
    }
  }

  // If portal loads student.htm frameset structure independently after login, check standard frames too
  if (!myAttendanceLink && myActivitiesLinks.length === 0) {
    for (const stdFrame of ['contents', 'top', 'banner', 'data']) {
      // Check if student.htm frameset had additional php targets
      if (!visited.has(`${IMS_BASE}${stdFrame}.php`)) {
        // Only follow discovered targets
      }
    }
  }

  // Open "My Activities" if "My Attendance", Transcript CBCS, or My Timetable links were inside the activity tree
  if (
    (!myAttendanceLink || transcriptLinks.length === 0 || timetableLinks.length === 0) &&
    myActivitiesLinks.length > 0
  ) {
    for (const actLink of myActivitiesLinks.slice(0, 3)) {
      if (visited.has(actLink.url)) continue;
      visited.add(actLink.url);
      try {
        const { res, finalUrl } = await imsFetch(session, actLink.url, {
          referer: actLink.referer,
        });
        const actHtml = await res.text();
        const subFrames = scanHtml(actHtml, finalUrl);
        for (const sf of subFrames) {
          if (visited.has(sf.url)) continue;
          visited.add(sf.url);
          const sfRes = await imsFetch(session, sf.url, { referer: finalUrl });
          scanHtml(await sfRes.res.text(), sfRes.finalUrl);
        }
        if (myAttendanceLink && transcriptLinks.length > 0 && timetableLinks.length > 0) break;
      } catch {
        // Try next activity link
      }
    }
  }

  // If Transcript CBCS wasn't at top level, inspect Exam / Academic submenu links
  if (transcriptLinks.length === 0 && examSubmenuLinks.length > 0) {
    for (const exLink of examSubmenuLinks.slice(0, 3)) {
      if (visited.has(exLink.url)) continue;
      visited.add(exLink.url);
      try {
        const { res, finalUrl } = await imsFetch(session, exLink.url, {
          referer: exLink.referer,
        });
        const exHtml = await res.text();
        if (!/invalid operation/i.test(exHtml)) {
          scanHtml(exHtml, finalUrl);
        }
        if (transcriptLinks.length > 0) break;
      } catch {
        // Ignore
      }
    }
  }

  // Optionally fetch Personal Info / Profile frame for Name, Branch, Grad Year, Photo
  for (const profLink of profileLinks.slice(0, 2)) {
    if (mergedMeta.name && mergedMeta.branch && photoCandidate) break;
    if (visited.has(profLink.url)) continue;
    visited.add(profLink.url);
    try {
      const { res, finalUrl } = await imsFetch(session, profLink.url, {
        referer: profLink.referer,
      });
      const profHtml = await res.text();
      if (!/invalid operation/i.test(profHtml)) {
        scanHtml(profHtml, finalUrl);
      }
    } catch {
      // Optional profile enrichment
    }
  }

  // Fetch Student Photo if discovered
  if (photoCandidate) {
    try {
      const dataUrl = await fetchImageDataUrl(session, photoCandidate.url, photoCandidate.referer);
      if (dataUrl) mergedMeta.photoDataUrl = dataUrl;
    } catch {
      // Ignore photo error
    }
  }

  // Enrich course names exclusively from Student Transcript (CBCS)(NSIT) (ignoring school/dept strings as prof names)
  const courseDirectory = new Map();
  const mergeDirectory = (dir) => {
    for (const [k, v] of dir.entries()) {
      const cur = courseDirectory.get(k) || {};
      courseDirectory.set(k, {
        name: cur.name || v.name || '',
        professor: cur.professor || '',
      });
    }
  };

  for (const tLink of transcriptLinks.slice(0, 4)) {
    if (visited.has(tLink.url)) continue;
    visited.add(tLink.url);
    try {
      const { res, finalUrl } = await imsFetch(session, tLink.url, { referer: tLink.referer });
      const tHtml = await res.text();
      if (/invalid operation/i.test(tHtml)) {
        console.log(`[MyNSUT] Transcript link "${tLink.text}" returned Invalid Operation`);
        continue;
      }

      const initialCount = courseDirectory.size;
      mergeDirectory(extractCourseDirectoryFromHtml(tHtml, { includeProfessors: false }));

      // Follow nested frames or script redirects inside Transcript page
      const tTargets = extractNavigationTargets(tHtml, finalUrl);
      for (const tf of [...tTargets.frames, ...tTargets.scriptUrls.map((u) => ({ url: u }))].slice(0, 4)) {
        if (visited.has(tf.url)) continue;
        visited.add(tf.url);
        const fRes = await imsFetch(session, tf.url, { referer: finalUrl });
        const fHtml = await fRes.res.text();
        if (!/invalid operation/i.test(fHtml)) {
          mergeDirectory(extractCourseDirectoryFromHtml(fHtml, { includeProfessors: false }));
        }
      }

      // If still no courses extracted from this page, auto-submit any Show/Submit form on it
      if (courseDirectory.size === initialCount) {
        const tForm = extractAnySubmitForm(tHtml, finalUrl);
        if (tForm) {
          const submittedHtml = await submitAttendanceForm(session, tForm, finalUrl, tForm.fields);
          if (!/invalid operation/i.test(submittedHtml)) {
            mergeDirectory(extractCourseDirectoryFromHtml(submittedHtml, { includeProfessors: false }));
          }
        }
      }
      console.log(
        `[MyNSUT] Visited "${tLink.text}" -> total directory courses: ${courseDirectory.size}`
      );
    } catch {
      // Optional enrichment
    }
  }
  console.log(
    `[MyNSUT] Menu links (${seenMenuLabels.size}): ${[...seenMenuLabels].slice(0, 25).join(' | ')}`
  );
  console.log(
    `[MyNSUT] Transcript links matched: ${transcriptLinks.map((l) => l.text).join(', ') || 'none'} | Courses extracted: ${courseDirectory.size}`
  );
  session.courseDirectory = courseDirectory;

  // Locate and fetch "My Timetable" (for weekly schedule + professor names)
  if (timetableLinks.length > 0) {
    session.timetableUrl = timetableLinks[0].url;
    session.timetableReferer = timetableLinks[0].referer;
    try {
      session.timetable = await loadTimetableFromUrl(
        session,
        session.timetableUrl,
        session.timetableReferer
      );
      console.log(
        `[MyNSUT] Timetable link "${timetableLinks[0].text}" -> days: ${session.timetable.days.length}, slots: ${session.timetable.slots.length}`
      );
    } catch {
      session.timetable = { days: [], slots: [], grid: {} };
    }
  } else {
    session.timetable = { days: [], slots: [], grid: {} };
  }

  // Now open My Attendance (prefer exact My Attendance link, then fallbacks)
  const attendanceCandidates = [
    ...(myAttendanceLink ? [myAttendanceLink] : []),
    ...fallbackLinks,
  ];

  let attendanceHtml = directAttendance?.html || null;
  let attendanceUrl = directAttendance?.url || null;
  let attendanceReferer = directAttendance?.referer || null;

  for (const cand of attendanceCandidates) {
    if (attendanceHtml) break;
    try {
      const { res, finalUrl } = await imsFetch(session, cand.url, {
        referer: cand.referer || entryUrl,
      });
      const html = await res.text();
      if (/invalid operation/i.test(html)) continue;

      const parsed = parseAttendancePage(html);
      const semForm = extractSemesterForm(html, finalUrl);

      if (parsed.subjects.length > 0 || semForm) {
        attendanceHtml = html;
        attendanceUrl = finalUrl;
        attendanceReferer = cand.referer || entryUrl;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  if (!attendanceHtml) {
    throw new ImsError(
      'Logged into NSUT IMS, but could not open the My Attendance page automatically.',
      502
    );
  }

  session.attendanceUrl = attendanceUrl;
  session.attendanceReferer = attendanceReferer;
  session.meta = mergedMeta;

  return await resolveSemesterAndParse(session, attendanceHtml, attendanceUrl, opts);
}

async function submitAttendanceForm(session, semForm, pageUrl, selectedFilters) {
  const formBody = new URLSearchParams({
    ...semForm.fields,
    ...selectedFilters,
  });

  const targetUrl =
    semForm.method === 'GET'
      ? `${semForm.action.split('?')[0]}?${formBody.toString()}`
      : semForm.action;

  const { res } = await imsFetch(session, targetUrl, {
    method: semForm.method,
    referer: pageUrl,
    headers:
      semForm.method === 'POST'
        ? { 'Content-Type': 'application/x-www-form-urlencoded' }
        : {},
    body: semForm.method === 'POST' ? formBody.toString() : undefined,
  });

  return await res.text();
}

async function resolveSemesterAndParse(
  session,
  html,
  pageUrl,
  { semester, filters: requestedFilters } = {}
) {
  let activeHtml = html;
  let semesters = [];
  let selectedSemester = '';
  let filters = [];
  const selectedFilters = {};

  const semForm = extractSemesterForm(html, pageUrl);
  if (semForm && semForm.selectOptions.length > 0) {
    let hasRequestedOverride = false;

    const rawFilters = semForm.selectOptions.map((sel, idx) => {
      let chosen = sel.selectedValue;
      if (requestedFilters && requestedFilters[sel.name]) {
        const match = sel.options.find((o) => o.value === requestedFilters[sel.name]);
        if (match) {
          chosen = match.value;
          if (chosen !== sel.selectedValue) hasRequestedOverride = true;
        }
      } else if (idx === 0 && semester) {
        const match = sel.options.find((o) => o.value === semester);
        if (match) {
          chosen = match.value;
          if (chosen !== sel.selectedValue) hasRequestedOverride = true;
        }
      }
      return {
        name: sel.name,
        label: sel.label,
        options: sel.options,
        selectedValue: chosen,
      };
    });

    filters = filterSelectsForBatch(
      rawFilters,
      session.meta.rollNumber || session.uid,
      session.meta.degree,
      session.meta.gradYear
    );

    filters.forEach((f, idx) => {
      if (f.selectedValue !== rawFilters[idx].selectedValue) {
        hasRequestedOverride = true;
      }
      selectedFilters[f.name] = f.selectedValue;
    });

    const semSelect = filters.find((f) => f.label === 'Semester') || filters[0];
    semesters = semSelect.options;
    selectedSemester = semSelect.selectedValue;

    const parsedInitial = parseAttendancePage(activeHtml, session.courseDirectory);
    if (parsedInitial.subjects.length === 0 || hasRequestedOverride) {
      activeHtml = await submitAttendanceForm(session, semForm, pageUrl, selectedFilters);

      if (!hasRequestedOverride) {
        let checkParsed = parseAttendancePage(activeHtml, session.courseDirectory);
        if (checkParsed.subjects.length === 0 && semSelect.options.length > 1) {
          for (const opt of [...semSelect.options].reverse().slice(0, 4)) {
            if (opt.value === selectedFilters[semSelect.name]) continue;
            const tryFilters = { ...selectedFilters, [semSelect.name]: opt.value };
            const candidateHtml = await submitAttendanceForm(session, semForm, pageUrl, tryFilters);
            const candParsed = parseAttendancePage(candidateHtml, session.courseDirectory);
            if (candParsed.subjects.length > 0) {
              activeHtml = candidateHtml;
              selectedFilters[semSelect.name] = opt.value;
              selectedSemester = opt.value;
              filters = filters.map((f) =>
                f.name === semSelect.name ? { ...f, selectedValue: opt.value } : f
              );
              break;
            }
          }
        }
      }
    }
  }

  const parsed = parseAttendancePage(activeHtml, session.courseDirectory);
  const rollNumber = parsed.meta.rollNumber || session.meta.rollNumber || session.uid;
  const degree = parsed.meta.degree || session.meta.degree || '';
  const meta = {
    ...session.meta,
    ...parsed.meta,
    rollNumber,
    degree,
    gradYear:
      parsed.meta.gradYear ||
      session.meta.gradYear ||
      inferGradYear(rollNumber, degree),
  };

  if (!meta.photoDataUrl) {
    const pUrl = extractStudentPhotoUrl(activeHtml, pageUrl);
    if (pUrl) {
      try {
        const dataUrl = await fetchImageDataUrl(session, pUrl, pageUrl);
        if (dataUrl) meta.photoDataUrl = dataUrl;
      } catch {
        // Ignore
      }
    }
  }

  const hasLiveTimetable = Boolean(session.timetable && session.timetable.days?.length > 0);
  const timetable = hasLiveTimetable
    ? session.timetable
    : buildDemoTimetable(parsed.subjects);

  return {
    sessionId: exportSessionToken(session),
    demo: false,
    meta,
    filters,
    selectedFilters,
    semesters,
    selectedSemester,
    subjects: parsed.subjects,
    dailyLog: parsed.dailyLog,
    overall: parsed.overall,
    timetable,
    timetableDemo: !hasLiveTimetable,
    hasTimetableLink: Boolean(session.timetableUrl),
    fetchedAt: new Date().toISOString(),
  };
}

async function loadTimetableFromUrl(session, url, referer, requestedFilters = null) {
  const { res, finalUrl } = await imsFetch(session, url, { referer });
  let html = await res.text();
  if (/invalid operation/i.test(html)) {
    return { days: [], slots: [], grid: {} };
  }

  const mergeTimetableProfessors = (ttHtml) => {
    const profMap = extractProfessorsFromTimetableHtml(ttHtml);
    for (const [code, prof] of profMap.entries()) {
      const cur = session.courseDirectory.get(code) || {};
      if (!cur.professor && prof) {
        session.courseDirectory.set(code, {
          name: cur.name || '',
          professor: prof,
        });
      }
    }
  };

  mergeTimetableProfessors(html);
  let parsed = parseTimetableHtml(html, session.courseDirectory);
  if (parsed.days.length > 0 && !requestedFilters) {
    return parsed;
  }

  // Follow nested frame/script if timetable renders inside a child frame
  const targets = extractNavigationTargets(html, finalUrl);
  for (const tf of [...targets.frames, ...targets.scriptUrls.map((u) => ({ url: u }))].slice(0, 3)) {
    const fRes = await imsFetch(session, tf.url, { referer: finalUrl });
    const fHtml = await fRes.res.text();
    if (!/invalid operation/i.test(fHtml)) {
      mergeTimetableProfessors(fHtml);
      const fParsed = parseTimetableHtml(fHtml, session.courseDirectory);
      if (fParsed.days.length > 0) return fParsed;
      if (extractAnySubmitForm(fHtml, fRes.finalUrl)) {
        html = fHtml;
      }
    }
  }

  // If timetable page has a filter or Submit form, submit it
  const tForm = extractSemesterForm(html, finalUrl);
  if (tForm && tForm.selectOptions.length > 0) {
    const filteredOpts = filterSelectsForBatch(
      tForm.selectOptions,
      session.meta?.rollNumber || session.uid,
      session.meta?.degree,
      session.meta?.gradYear
    );
    const submitVals = Object.fromEntries(
      filteredOpts.map((f) => [
        f.name,
        requestedFilters?.[f.name] && f.options.some((o) => o.value === requestedFilters[f.name])
          ? requestedFilters[f.name]
          : f.selectedValue,
      ])
    );
    const submittedHtml = await submitAttendanceForm(session, tForm, finalUrl, submitVals);
    if (!/invalid operation/i.test(submittedHtml)) {
      mergeTimetableProfessors(submittedHtml);
      parsed = parseTimetableHtml(submittedHtml, session.courseDirectory);
      if (parsed.days.length > 0) return parsed;
    }
  } else {
    const simpleForm = extractAnySubmitForm(html, finalUrl);
    if (simpleForm) {
      const submittedHtml = await submitAttendanceForm(session, simpleForm, finalUrl, simpleForm.fields);
      if (!/invalid operation/i.test(submittedHtml)) {
        mergeTimetableProfessors(submittedHtml);
        parsed = parseTimetableHtml(submittedHtml, session.courseDirectory);
        if (parsed.days.length > 0) return parsed;
      }
    }
  }

  return parsed;
}

export async function fetchSessionTimetable(sessionId, { filters } = {}) {
  const session = getSession(sessionId);
  if (!session.loggedIn) {
    throw new ImsError('Not logged in to NSUT IMS.', 401);
  }
  if (!session.timetableUrl) {
    return {
      sessionId: exportSessionToken(session),
      timetable: buildDemoTimetable(),
      timetableDemo: true,
      hasTimetableLink: false,
    };
  }
  const timetable = await loadTimetableFromUrl(
    session,
    session.timetableUrl,
    session.timetableReferer || `${IMS_BASE}student.htm`,
    filters
  );
  session.timetable = timetable;
  const hasLive = Boolean(timetable && timetable.days?.length > 0);
  return {
    sessionId: exportSessionToken(session),
    timetable: hasLive ? timetable : buildDemoTimetable(),
    timetableDemo: !hasLive,
    hasTimetableLink: true,
  };
}

export async function fetchSemesterAttendance(sessionId, { semester, filters } = {}) {
  const session = getSession(sessionId);
  if (!session.loggedIn || !session.attendanceUrl) {
    throw new ImsError('Not logged in to NSUT IMS.', 401);
  }

  const { res, finalUrl } = await imsFetch(session, session.attendanceUrl, {
    referer: session.attendanceReferer || `${IMS_BASE}student.htm`,
  });
  const html = await res.text();
  return await resolveSemesterAndParse(session, html, finalUrl, { semester, filters });
}

export async function fetchAllAvailableSemesters(sessionId) {
  const session = getSession(sessionId);
  if (!session.loggedIn || !session.attendanceUrl) {
    throw new ImsError('Not logged in to NSUT IMS.', 401);
  }

  const { res, finalUrl } = await imsFetch(session, session.attendanceUrl, {
    referer: session.attendanceReferer || `${IMS_BASE}student.htm`,
  });
  const html = await res.text();
  const semForm = extractSemesterForm(html, finalUrl);
  if (!semForm || semForm.selectOptions.length === 0) {
    return { history: [] };
  }

  const yearSelect = semForm.selectOptions.find((s) => s.label === 'Academic Year');
  const semSelect = semForm.selectOptions.find((s) => s.label === 'Semester') || semForm.selectOptions[0];
  const baseFilters = Object.fromEntries(
    semForm.selectOptions.map((s) => [s.name, s.selectedValue])
  );

  const schedule = getBatchSchedule(
    session.meta.rollNumber || session.uid,
    session.meta.degree,
    session.meta.gradYear
  );

  const yearsToScan = yearSelect
    ? schedule
      ? yearSelect.options.filter((o) => {
          const m = String(o.value || o.label).match(/^(20\d{2})/);
          return m && schedule.validYearStarts.includes(parseInt(m[1], 10));
        })
      : yearSelect.options.slice(0, 4)
    : [null];

  const history = [];

  const semsAll = semSelect.options.filter((o) => {
    const m = String(o.value || o.label).match(/\d+/);
    return !m || (parseInt(m[0], 10) >= 1 && parseInt(m[0], 10) <= 8);
  });

  for (const yrOpt of yearsToScan) {
    for (const semOpt of semsAll) {
      if (history.length >= 16) break;
      try {
        const targetFilters = {
          ...baseFilters,
          ...(yrOpt ? { [yearSelect.name]: yrOpt.value } : {}),
          [semSelect.name]: semOpt.value,
        };
        const semHtml = await submitAttendanceForm(session, semForm, finalUrl, targetFilters);
        const parsed = parseAttendancePage(semHtml);
        if (parsed.subjects.length > 0) {
          history.push({
            key: yrOpt ? `${yrOpt.value}-${semOpt.value}` : semOpt.value,
            label: yrOpt ? `${yrOpt.label} • Sem ${semOpt.label}` : `Sem ${semOpt.label}`,
            finYear: yrOpt?.label || session.meta.finYear || '',
            semester: semOpt.label,
            filters: targetFilters,
            overall: parsed.overall,
            subjectCount: parsed.subjects.length,
          });
        }
      } catch {
        // Skip inaccessible combo
      }
    }
  }

  return { history };
}

export function logoutSession(sessionId) {
  sessions.delete(sessionId);
  const decoded = decodeSessionToken(sessionId);
  if (decoded?.id) sessions.delete(decoded.id);
}
