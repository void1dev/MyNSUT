import * as cheerio from 'cheerio';

export const OFFICIAL_SAFE_PERCENT = 75;
export const UNOFFICIAL_SAFE_PERCENT = 60;

function calcMarginForTarget(attended, total, targetPercent) {
  const target = Math.min(100, Math.max(1, Number(targetPercent) || OFFICIAL_SAFE_PERCENT));
  if (total === 0) {
    return { canBunk: 0, classesNeeded: 0 };
  }
  if (target >= 100) {
    if (attended >= total) {
      return { canBunk: 0, classesNeeded: 0 };
    }
    return { canBunk: 0, classesNeeded: null }; // Impossible to reach 100% once a class is missed
  }
  if (attended * 100 >= target * total) {
    return {
      canBunk: Math.max(0, Math.floor((attended * 100) / target - total + 1e-9)),
      classesNeeded: 0,
    };
  }
  return {
    canBunk: 0,
    classesNeeded: Math.max(
      1,
      Math.ceil((target * total - 100 * attended) / (100 - target) - 1e-9)
    ),
  };
}

/**
 * Compute attendance percentage and bunk / recovery counts for both
 * NSUT's official (75%) and unofficial (65%) criteria (plus optional custom target 50-100).
 */
export function calculateBunkMetrics(
  attended,
  total,
  targetPercent = OFFICIAL_SAFE_PERCENT,
  unofficialPercent = UNOFFICIAL_SAFE_PERCENT
) {
  const safeAttended = Math.max(0, Number(attended) || 0);
  const safeTotal = Math.max(0, Number(total) || 0);
  const target = Math.min(100, Math.max(50, Number(targetPercent) || OFFICIAL_SAFE_PERCENT));
  const unofficial = Math.min(
    target > 50 ? target - 1 : 50,
    Math.max(1, Number(unofficialPercent) || UNOFFICIAL_SAFE_PERCENT)
  );

  if (safeTotal === 0) {
    return {
      attended: 0,
      total: 0,
      absent: 0,
      percentage: 100,
      targetPercent: target,
      unofficialPercent: unofficial,
      status: 'safe',
      nsutTier: 'official',
      canBunk: 0,
      classesNeeded: 0,
      canBunkUnofficial: 0,
      classesNeededUnofficial: 0,
    };
  }

  const percentage = Number(((safeAttended / safeTotal) * 100).toFixed(2));
  const absent = Math.max(0, safeTotal - safeAttended);

  const officialMargin = calcMarginForTarget(safeAttended, safeTotal, target);
  const unofficialMargin = calcMarginForTarget(safeAttended, safeTotal, unofficial);

  let nsutTier = 'short';
  let status = 'short';

  if (percentage > OFFICIAL_SAFE_PERCENT) {
    nsutTier = 'official';
    status = 'safe';
  } else if (percentage >= unofficial) {
    nsutTier = 'unofficial';
    status = 'unofficial';
  }

  return {
    attended: safeAttended,
    total: safeTotal,
    absent,
    percentage,
    targetPercent: target,
    unofficialPercent: unofficial,
    status,
    nsutTier,
    canBunk: officialMargin.canBunk,
    classesNeeded: officialMargin.classesNeeded,
    canBunkUnofficial: unofficialMargin.canBunk,
    classesNeededUnofficial: unofficialMargin.classesNeeded,
  };
}

/**
 * Extract hidden form inputs and initial captcha image src from student_login.php HTML.
 */
export function parseLoginForm(html) {
  const $ = cheerio.load(html);
  const hrandNum = $('input[name="HRAND_NUM"]').val() || '';
  const fy = $('input[name="fy"]').val() || '2026-27';
  const comp = $('input[name="comp"]').val() || 'NETAJI SUBHAS UNIVERSITY OF TECHNOLOGY';
  const logintype = $('input[name="logintype"]').val() || 'student';
  const captchaSrc = $('#captchaimg').attr('src') || '';

  return {
    hrandNum: String(hrandNum),
    fy: String(fy),
    comp: String(comp),
    logintype: String(logintype),
    captchaSrc: String(captchaSrc),
    hasLoginForm: $('input[name="uid"]').length > 0 && $('input[name="cap"]').length > 0,
  };
}

/**
 * Extract refreshed captcha path from plum5_fw_utils.php?rty=captcha&typ=login response.
 */
export function parseRefreshCaptcha(html) {
  const match = html.match(
    /getElementById\(['"]captchaimg['"]\)\.src\s*=\s*['"]([^'"]+)['"]/i
  );
  return match ? match[1] : null;
}

/**
 * Check if a POST to student_login.php returned an authentication/captcha error.
 */
export function detectLoginFailure(html) {
  const alertMatches = [...html.matchAll(/alert\s*\(\s*['"]([^'"]+)['"]\s*\)/gi)];
  for (const m of alertMatches) {
    const msg = m[1].trim();
    if (msg && !msg.includes('dbgend')) {
      return { failed: true, reason: msg };
    }
  }

  if (/Invalid\s+security\s+Number/i.test(html)) {
    return { failed: true, reason: 'Invalid security number (CAPTCHA). Please try again.' };
  }
  if (/Invalid\s+User\s*ID|Invalid\s+Password|Incorrect\s+Password|Authentication\s+Failed/i.test(html)) {
    return { failed: true, reason: 'Invalid User ID or Password.' };
  }
  if (/Please\s+use\s+latest\s+version\s+of\s+Chrome/i.test(html)) {
    return { failed: true, reason: 'IMS rejected the browser User-Agent check.' };
  }

  const formInfo = parseLoginForm(html);
  if (formInfo.hasLoginForm) {
    return { failed: true, reason: 'Login did not succeed. Please check your credentials and CAPTCHA.' };
  }

  return { failed: false, reason: null };
}

/**
 * Extract frames, iframes, links, and JS navigation targets from an IMS HTML page.
 */
export function extractNavigationTargets(html, baseUrl = 'https://www.imsnsit.org/imsnsit/') {
  const $ = cheerio.load(html);
  const frames = [];
  const links = [];

  $('frame, iframe').each((_, el) => {
    const src = $(el).attr('src');
    const name = $(el).attr('name') || $(el).attr('id') || '';
    if (src && !src.startsWith('javascript:') && src !== 'blank.htm') {
      frames.push({
        name,
        url: resolveUrl(src, baseUrl),
      });
    }
  });

  $('meta[http-equiv="refresh"]').each((_, el) => {
    const content = $(el).attr('content') || '';
    const mRefresh = content.match(/url\s*=\s*['"]?([^'";\s]+)/i);
    if (mRefresh && mRefresh[1]) {
      frames.push({ name: 'meta-refresh', url: resolveUrl(mRefresh[1], baseUrl) });
    }
  });

  $('a').each((_, el) => {
    const href = $(el).attr('href') || '';
    const onclick = $(el).attr('onclick') || '';
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    let targetUrl = '';

    if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
      targetUrl = resolveUrl(href, baseUrl);
    } else {
      const jsSource = `${href} ${onclick}`;
      const urlMatch = jsSource.match(/['"]([^'"]+\.php[^'"]*)['"]/i);
      if (urlMatch) {
        targetUrl = resolveUrl(urlMatch[1], baseUrl);
      }
    }

    const imgAlt = $(el).find('img').attr('title') || $(el).find('img').attr('alt') || '';
    const linkTitle = $(el).attr('title') || '';
    const label = text || imgAlt || linkTitle;

    if (targetUrl) {
      links.push({ text: label, url: targetUrl, referer: baseUrl });
    }
  });

  const scriptUrls = [];
  const scriptContent = $('script')
    .toArray()
    .map((s) => $(s).html() || '')
    .join('\n');
  const regex = /['"]([a-zA-Z0-9_./-]*?\.php(?:\?[^'"]*)?)['"]/gi;
  let m;
  while ((m = regex.exec(scriptContent)) !== null) {
    const candidate = m[1];
    if (
      !candidate.includes('student_login') &&
      !candidate.includes('plum5_fw_utils') &&
      !candidate.includes('plum5_fw_login') &&
      !candidate.includes('lo=1') &&
      !/logout/i.test(candidate)
    ) {
      scriptUrls.push(resolveUrl(candidate, baseUrl));
    }
  }

  return { frames, links, scriptUrls: [...new Set(scriptUrls)] };
}

function resolveUrl(relativeOrAbsolute, baseUrl) {
  try {
    return new URL(relativeOrAbsolute, baseUrl).toString();
  } catch {
    return relativeOrAbsolute;
  }
}

function inferSelectLabel(name, options) {
  const lowerName = (name || '').toLowerCase();
  const sample = options.map((o) => o.label).join(' ');
  if (/^(year|fy|session|acad)/.test(lowerName) || /\b20\d{2}\s*[-–]\s*\d{2,4}\b/.test(sample)) {
    return 'Academic Year';
  }
  if (/sem/.test(lowerName) || /\bsem(?:ester)?\b/i.test(sample)) {
    return 'Semester';
  }
  if (/month/.test(lowerName)) {
    return 'Month';
  }
  return name;
}

/**
 * Extract semester / academic year dropdown form from the IMS Attendance page.
 * Ignores navigation trees (#tree) or single-select header forms unless they have
 * attendance controls (year/sem/semester) or a Submit button.
 */
export function extractSemesterForm(html, baseUrl = 'https://www.imsnsit.org/imsnsit/') {
  const $ = cheerio.load(html);
  if ($('#tree').length > 0) return null;

  const forms = $('form');
  if (forms.length === 0) return null;

  for (let i = 0; i < forms.length; i++) {
    const form = $(forms[i]);
    const selects = form.find('select');
    if (selects.length === 0) continue;

    const selectNames = selects
      .toArray()
      .map((s) => ($(s).attr('name') || '').toLowerCase());
    const hasSubmit =
      form.find("input[type='submit'], button[type='submit'], input[type='button']").length > 0;
    const looksLikeAttendanceFilter =
      selectNames.some((n) => /^(year|sem|semester)$/.test(n)) ||
      (hasSubmit && selects.length >= 1 && !/login|f1/i.test(form.attr('name') || ''));

    if (!looksLikeAttendanceFilter) continue;

    const action = resolveUrl(form.attr('action') || '', baseUrl);
    const method = (form.attr('method') || 'POST').toUpperCase();
    const fields = {};

    form.find('input').each((_, inp) => {
      const name = $(inp).attr('name');
      const type = ($(inp).attr('type') || 'text').toLowerCase();
      if (!name) return;
      if (type === 'submit' || type === 'button' || type === 'image') {
        if (!fields[name]) fields[name] = $(inp).attr('value') || 'Submit';
      } else {
        fields[name] = $(inp).attr('value') || '';
      }
    });

    const selectOptions = [];
    selects.each((_, sel) => {
      const selName = $(sel).attr('name');
      if (!selName) return;
      const options = [];
      let selectedValue = '';

      $(sel)
        .find('option')
        .each((__, opt) => {
          const val = $(opt).attr('value') ?? $(opt).text().trim();
          const label = $(opt).text().replace(/\s+/g, ' ').trim();
          if ($(opt).attr('selected') !== undefined && val !== '') {
            selectedValue = val;
          }
          if (val !== '' && !/^(?:--\s*)?select/i.test(label)) {
            options.push({ value: val, label });
          }
        });

      if (options.length > 0) {
        const inferredLabel = inferSelectLabel(selName, options);
        // For Academic Year pick first/latest or selected; for Semester pick selected or last
        const fallbackValue =
          inferredLabel === 'Academic Year'
            ? options[0].value
            : options[options.length - 1].value;
        selectOptions.push({
          name: selName,
          label: inferredLabel,
          options,
          selectedValue: selectedValue || fallbackValue,
        });
      }
    });

    if (selectOptions.length > 0) {
      return { action, method, fields, selectOptions };
    }
  }

  return null;
}

/**
 * Extract any non-login form (even with 0 <select> elements) so pages like
 * "Student Transcript (CBCS)(NSIT)" that require clicking a Submit/Show button can be submitted.
 */
export function extractAnySubmitForm(html, baseUrl = 'https://www.imsnsit.org/imsnsit/') {
  const withSelect = extractSemesterForm(html, baseUrl);
  if (withSelect) {
    return {
      action: withSelect.action,
      method: withSelect.method,
      fields: {
        ...withSelect.fields,
        ...Object.fromEntries(withSelect.selectOptions.map((s) => [s.name, s.selectedValue])),
      },
    };
  }

  const $ = cheerio.load(html);
  const forms = $('form');
  for (let i = 0; i < forms.length; i++) {
    const form = $(forms[i]);
    if (/login|f1/i.test(form.attr('name') || '')) continue;

    const action = resolveUrl(form.attr('action') || '', baseUrl);
    const method = (form.attr('method') || 'POST').toUpperCase();
    const fields = {};

    form.find('input, select, button').each((_, el) => {
      const name = $(el).attr('name');
      if (!name) return;
      const tag = el.tagName.toLowerCase();
      if (tag === 'select') {
        const firstOpt = $(el).find('option[selected]').val() ?? $(el).find('option').first().val() ?? '';
        fields[name] = String(firstOpt);
      } else {
        const type = ($(el).attr('type') || 'text').toLowerCase();
        if (type === 'submit' || type === 'button' || type === 'image') {
          if (!fields[name]) fields[name] = $(el).attr('value') || 'Submit';
        } else if (type === 'checkbox' || type === 'radio') {
          if ($(el).attr('checked') !== undefined) {
            fields[name] = $(el).attr('value') || 'on';
          }
        } else {
          fields[name] = $(el).attr('value') || '';
        }
      }
    });

    if (Object.keys(fields).length > 0 || form.find('input[type="submit"], button').length > 0) {
      return { action, method, fields };
    }
  }

  return null;
}

/**
 * Infer expected graduation year from NSUT roll number (e.g. 2024UCS1502 -> 2028).
 */
export function inferGradYear(rollNumber, degree = '') {
  const match = String(rollNumber || '').match(/^(20\d{2})([A-Z]{2,5})\d+/i);
  if (!match) return '';
  const admitYear = parseInt(match[1], 10);
  const code = match[2].toUpperCase();
  const lowerDeg = String(degree || '').toLowerCase();

  let duration = 4;
  if (/m\.?\s*tech|mba|m\.?\s*sc|mca/i.test(lowerDeg) || /^M/.test(code)) {
    duration = 2;
  } else if (/b\.?\s*arch/i.test(lowerDeg) || /AR/.test(code)) {
    duration = 5;
  } else if (/bba/i.test(lowerDeg)) {
    duration = 3;
  }
  return String(admitYear + duration);
}

/**
 * Given a student's roll number (e.g. 2024UCS1500) and degree, compute valid
 * academic year start range and matching semester numbers [s1, s2] for any academic year.
 */
export function getBatchSchedule(rollNumber, degree = '', gradYearOverride = '') {
  const match = String(rollNumber || '').match(/^(20\d{2})[A-Z]{2,5}\d+/i);
  if (!match) return null;
  const admitYear = parseInt(match[1], 10);
  const inferredGrad = parseInt(gradYearOverride || inferGradYear(rollNumber, degree) || String(admitYear + 4), 10);
  const durationYears = Math.max(1, inferredGrad - admitYear);

  const now = new Date();
  const currentAcadStart = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  const maxYearStart = Math.min(admitYear + durationYears - 1, Math.max(admitYear, currentAcadStart));

  const validYearStarts = [];
  for (let y = maxYearStart; y >= admitYear; y--) {
    validYearStarts.push(y);
  }

  return {
    admitYear,
    gradYear: inferredGrad,
    validYearStarts,
    semestersForYear(yearStr) {
      const ym = String(yearStr || '').match(/^(20\d{2})/);
      if (!ym) return null;
      const yStart = parseInt(ym[1], 10);
      const offset = yStart - admitYear;
      if (offset < 0 || offset >= durationYears) return [];
      return [offset * 2 + 1, offset * 2 + 2];
    },
  };
}

/**
 * Filter Academic Year options to the student's batch, while keeping all Semesters 1..8 available
 * regardless of which Academic Year is chosen.
 */
export function filterSelectsForBatch(filters, rollNumber, degree = '', gradYear = '') {
  const schedule = getBatchSchedule(rollNumber, degree, gradYear);
  if (!Array.isArray(filters) || filters.length === 0) {
    return filters;
  }

  return filters.map((f) => {
    if (f.label === 'Academic Year' && schedule) {
      const validOpts = f.options.filter((o) => {
        const m = String(o.value || o.label).match(/^(20\d{2})/);
        return m && schedule.validYearStarts.includes(parseInt(m[1], 10));
      });
      if (validOpts.length === 0) return f;
      const stillValid = validOpts.some((o) => o.value === f.selectedValue);
      return {
        ...f,
        options: validOpts,
        selectedValue: stillValid ? f.selectedValue : validOpts[0].value,
      };
    }

    if (f.label === 'Semester') {
      const semOpts = f.options.filter((o) => {
        const m = String(o.value || o.label).match(/\d+/);
        return m && parseInt(m[0], 10) >= 1 && parseInt(m[0], 10) <= 8;
      });
      if (semOpts.length === 0) return f;
      const stillValid = semOpts.some((o) => o.value === f.selectedValue);
      return {
        ...f,
        options: semOpts,
        selectedValue: stillValid ? f.selectedValue : semOpts[0].value,
      };
    }

    return f;
  });
}

/**
 * Extract likely student photo URL from an authenticated IMS HTML fragment.
 */
export function extractStudentPhotoUrl(html, baseUrl = 'https://www.imsnsit.org/imsnsit/') {
  const $ = cheerio.load(html);
  const blocked = /(captcha|logo|banner|icon|refresh|powered|blue\.gif|nsit\.jpg|plumicon)/i;
  const preferred = /(round|photo|student|profile|user|imageview|emp|stud)/i;

  const candidates = [];
  $('img').each((_, img) => {
    const src = ($(img).attr('src') || '').trim();
    if (!src || src.startsWith('data:')) return;
    const alt = $(img).attr('alt') || '';
    const title = $(img).attr('title') || '';
    const cls = $(img).attr('class') || '';
    const combined = `${src} ${alt} ${title} ${cls}`;
    if (blocked.test(combined)) return;

    const w = parseInt($(img).attr('width') || '0', 10);
    const h = parseInt($(img).attr('height') || '0', 10);
    const looksSized = w >= 45 && h >= 45;
    if (preferred.test(combined) || looksSized) {
      candidates.push({
        score: (preferred.test(combined) ? 2 : 0) + (looksSized ? 1 : 0),
        url: resolveUrl(src, baseUrl),
      });
    }
  });

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url || null;
}

/**
 * Parse student metadata (name, roll no, branch, degree, semester, grad year) from IMS HTML fragments.
 */
export function parseStudentMeta(html) {
  const $ = cheerio.load(html);
  const rawText = $.root().text().replace(/\s+/g, ' ').trim();
  const meta = {};

  // Hidden inputs on IMS attendance page
  const recentity = $('input[name="recentitycode"]').val();
  const deptInput = $('input[name="dept"]').val();
  const degreeInput = $('input[name="degree"]').val();
  if (recentity) meta.rollNumber = String(recentity).trim();
  if (deptInput) meta.branch = String(deptInput).trim();
  if (degreeInput) meta.degree = String(degreeInput).trim();

  // IMS Attendance header: "Name: AARAV SHARMA (2024UCS1502), Semester: 5"
  const imsHeaderMatch = rawText.match(
    /Name\s*:\s*([A-Za-z][A-Za-z .'-]{2,60}?)\s*(?:\(([A-Z0-9]{6,20})\))?\s*,\s*Semester\s*:\s*([IVX0-9]{1,4})/i
  );
  if (imsHeaderMatch) {
    meta.name = imsHeaderMatch[1].trim();
    if (imsHeaderMatch[2]) meta.rollNumber = imsHeaderMatch[2].trim();
    meta.semester = imsHeaderMatch[3].trim();
  }

  // Table key/value pairs (Personal Info / Profile / Welcome frames)
  const labelMap = {
    studentid: 'rollNumber',
    studentno: 'rollNumber',
    rollno: 'rollNumber',
    rollnumber: 'rollNumber',
    name: 'name',
    studentname: 'name',
    branch: 'branch',
    department: 'branch',
    programme: 'degree',
    program: 'degree',
    degree: 'degree',
    semester: 'semester',
    batch: 'batch',
    graduationyear: 'gradYear',
    passoutyear: 'gradYear',
  };

  $('tr').each((_, tr) => {
    const cells = $(tr).find('th, td');
    if (cells.length < 2) return;
    const key = $(cells[0])
      .text()
      .replace(/[^a-z0-9]+/gi, '')
      .toLowerCase();
    const val = $(cells[1]).text().replace(/\s+/g, ' ').trim();
    const field = labelMap[key];
    if (field && val && val.length <= 120 && !meta[field]) {
      meta[field] = val;
    }
  });

  if (!meta.rollNumber) {
    const rollMatch = rawText.match(
      /(?:Roll\s*(?:No|Number)|User\s*ID|Student\s*ID)\s*[:\-]?\s*([A-Z0-9]{6,20})/i
    );
    if (rollMatch) meta.rollNumber = rollMatch[1].trim();
  }

  if (!meta.name) {
    const nameMatch = rawText.match(
      /(?:Student\s*Name|Welcome(?:\s+to)?|Name)\s*[:\-]?\s*([A-Za-z][A-Za-z .]{2,45}?)(?=\s+(?:Roll|Course|Branch|Semester|Program|Session|Logout|,|$))/i
    );
    if (nameMatch && !/students$/i.test(nameMatch[1].trim())) {
      meta.name = nameMatch[1].trim();
    }
  }

  if (!meta.semester) {
    const semMatch = rawText.match(/Semester\s*[:\-]?\s*([IVX0-9]{1,4})/i);
    if (semMatch) meta.semester = semMatch[1].trim();
  }

  if (!meta.branch) {
    const branchMatch = rawText.match(
      /(?:Branch|Department)\s*[:\-]?\s*([A-Za-z0-9 &(),.-]{2,60}?)(?=\s+(?:Semester|Roll|Session|Section|Degree|$))/i
    );
    if (branchMatch) meta.branch = branchMatch[1].trim();
  }

  if (!meta.gradYear && meta.rollNumber) {
    const inferred = inferGradYear(meta.rollNumber, meta.degree);
    if (inferred) meta.gradYear = inferred;
  }

  return meta;
}

function labelKey(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, '');
}

function getBlockTextLines($, rootEl = null) {
  const htmlChunk = rootEl ? $(rootEl).html() || '' : $.html();
  const formatted = htmlChunk
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|tr|li|td|th|h[1-6]|font)\s*>/gi, '\n')
    .replace(/<\s*(?:p|div|tr|li|h[1-6])\b[^>]*>/gi, '\n');
  const $tmp = cheerio.load(formatted);
  return $tmp
    .root()
    .text()
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function isLikelyDepartmentOrNoise(text) {
  return /\b(?:sciences?\s*(?:and|&)\s*engineering|department|school\s+of|faculty\s+of|university|institute|b\.?\s*tech|m\.?\s*tech|engineering|technology|semester|credits|grade)\b/i.test(
    String(text || '')
  );
}

function splitSubjectAndProfessor(rawName) {
  let text = String(rawName || '').replace(/\s+/g, ' ').trim();
  let professor = '';

  // Match trailing "(Dr. XYZ)" / "(Prof. XYZ)" / "(Faculty: XYZ)"
  const parenMatch = text.match(
    /\(\s*((?:Dr\.?|Prof\.?|Mr\.?|Ms\.?|Mrs\.?|Faculty\s*:?|Instructor\s*:?)[^)]{2,60})\s*\)\s*$/i
  );
  if (parenMatch) {
    const candidate = parenMatch[1].replace(/^(?:Faculty|Instructor)\s*:\s*/i, '').trim();
    if (!isLikelyDepartmentOrNoise(candidate)) {
      professor = candidate;
    }
    text = text.slice(0, parenMatch.index).trim();
  }

  // Match trailing " - Dr. XYZ" or " | Prof. XYZ" or "by Dr. XYZ"
  if (!professor) {
    const dashMatch = text.match(
      /(?:\s*[-–—|/]\s*|\s+by\s+)((?:Dr\.?|Prof\.?|Mr\.?|Ms\.?|Mrs\.?)\s+[A-Za-z .'-]{2,50})$/i
    );
    if (dashMatch && !isLikelyDepartmentOrNoise(dashMatch[1])) {
      professor = dashMatch[1].trim();
      text = text.slice(0, dashMatch.index).trim();
    }
  }

  return { name: text, professor };
}

function looksLikeRoomOrSlot(line) {
  return /^(?:room|apj|block|lab|hall|lt|cr|lec|tut|prac|mon|tue|wed|thu|fri|sat|sun|\d{1,2}[:.]\d{2}|[LTP]|\([LTP]\))(?:\s|$|[-–—])/i.test(
    line
  );
}

function looksLikeProfessorName(line) {
  return /^(?:Dr\.?|Prof\.?|Mr\.?|Ms\.?|Mrs\.?)\s+[A-Za-z]/i.test(line);
}

function extractCourseDirectory($, { includeProfessors = true } = {}) {
  const map = new Map(); // code -> { name, professor }
  const codePattern = /^[A-Z]{2,6}[- ]?[A-Z0-9]{2,5}$/;
  const inlineCodePattern = /\b([A-Z]{2,6}\d{2,4}[A-Z0-9]*)\b/;

  const extractCodeToken = (raw) => {
    const cleaned = String(raw || '').replace(/[*#†\s]+$/g, '').trim();
    if (codePattern.test(cleaned)) return cleaned;
    const m = cleaned.match(/^([A-Z]{2,6}\d{2,4}[A-Z0-9]*)\b/);
    return m ? m[1] : '';
  };

  const upsert = (code, rawName, rawProf = '') => {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) return;
    const split = splitSubjectAndProfessor(rawName);
    const name = split.name;
    let professor = includeProfessors ? String(rawProf || split.professor || '').trim() : '';
    if (professor && isLikelyDepartmentOrNoise(professor)) {
      professor = '';
    }
    const existing = map.get(cleanCode) || {};
    map.set(cleanCode, {
      name: name && !codePattern.test(name) ? name : existing.name || '',
      professor: professor || existing.professor || '',
    });
  };

  // 1. Check tables with Subject/Code/Faculty columns, Transcript CBCS multi-section tables, or Timetable grid cells
  $('table').each((_, tbl) => {
    const trs = $(tbl).find('tr').toArray();
    if (trs.length === 0) return;

    let codeCol = -1;
    let nameCol = -1;
    let profCol = -1;

    for (let i = 0; i < trs.length; i++) {
      const cellsEl = $(trs[i]).find('th, td').toArray();
      const cells = cellsEl.map((c) => $(c).text().replace(/\s+/g, ' ').trim());
      const lowerCells = cells.map((c) => c.toLowerCase());

      // Detect header row anywhere in the table (handles Transcript CBCS multi-semester tables)
      const hCodeCol = lowerCells.findIndex((h) =>
        /\bcode\b|course\s*code|course\s*id|sub(?:ject)?\s*code|paper\s*code/.test(h)
      );
      const hNameCol = lowerCells.findIndex(
        (h, idx) => idx !== hCodeCol && /subject|course|paper|title|\bname\b/.test(h)
      );
      if (hCodeCol !== -1 && hNameCol !== -1) {
        codeCol = hCodeCol;
        nameCol = hNameCol;
        profCol = lowerCells.findIndex((h) =>
          /faculty|prof|teacher|instructor|taught\s*by/.test(h)
        );
        continue;
      }

      const rowCode = codeCol !== -1 ? extractCodeToken(cells[codeCol]) : '';
      if (rowCode && nameCol !== -1 && cells[nameCol]) {
        const profCandidate = profCol !== -1 ? cells[profCol] : '';
        upsert(rowCode, cells[nameCol], profCandidate);
      }

      if (cells.length >= 2 && cells.length <= 10) {
        if (!/^(date|day|days|month)$/i.test(cells[0])) {
          const codeIdx = cells.findIndex((c) => Boolean(extractCodeToken(c)));
          const foundCode = codeIdx !== -1 ? extractCodeToken(cells[codeIdx]) : '';
          if (foundCode && cells[codeIdx + 1] && cells[codeIdx + 1].length > 3) {
            const nextCell = cells[codeIdx + 1];
            if (!/^\d+(?:\.\d+)?$/.test(nextCell) && !/^[PA01,-]+$/.test(nextCell) && !codePattern.test(nextCell)) {
              const third = cells[codeIdx + 2] || '';
              const isGradeOrNum =
                /^(?:\d+(?:\.\d+)?|[A-F][+-]?|O|AB|NC|XX|PASS|FAIL|[PA01,-]+)$/i.test(third);
              const profCell =
                profCol !== -1 && third.length >= 4 && !isGradeOrNum ? third : '';
              upsert(foundCode, nextCell, profCell);
            }
          }
        }
      }

      if (includeProfessors) {
        // Parse Timetable grid cells: e.g. "COCSC201<br>Data Structures<br>Dr. Rajeev Kumar<br>APJ-01"
        cellsEl.forEach((td) => {
          const cellLines = getBlockTextLines($, td);
          if (cellLines.length < 2) return;

          for (let idx = 0; idx < cellLines.length; idx++) {
            const line = cellLines[idx];
            const cm = line.match(/^([A-Z]{2,6}\d{2,4}[A-Z0-9]*)(?:\s*[-:(]\s*(.+?)\)?\s*)?$/);
            if (!cm) continue;

            const code = cm[1];
            let candName = cm[2] ? cm[2].replace(/\b(?:L|T|P)\b/g, '').trim() : '';
            let candProf = '';

            for (let j = idx + 1; j < cellLines.length; j++) {
              const nextLine = cellLines[j];
              if (inlineCodePattern.test(nextLine) && codePattern.test(nextLine.split(/\s+/)[0])) {
                break;
              }
              if (looksLikeRoomOrSlot(nextLine) || isLikelyDepartmentOrNoise(nextLine)) continue;
              if (looksLikeProfessorName(nextLine)) {
                candProf = nextLine;
              } else if (!candName && nextLine.length >= 4 && !/^\d+$/.test(nextLine)) {
                candName = nextLine;
              } else if (candName && !candProf && /^[A-Za-z .'-]{3,45}$/.test(nextLine)) {
                candProf = nextLine;
              }
            }

            if (candName || candProf) {
              upsert(code, candName, candProf);
            }
          }
        });
      }
    }
  });

  // 2. Also check tooltip titles on Days/Subject header cells
  $('th[title], td[title]').each((_, el) => {
    const code = $(el).text().replace(/\s+/g, ' ').trim();
    const title = $(el).attr('title') || '';
    if (codePattern.test(code) && title.length > 3) {
      upsert(code, title);
    }
  });

  // 3. Scan line-broken text lines like "COCSC201 - Data Structures (Dr. ABC)"
  const lines = getBlockTextLines($);
  for (const line of lines) {
    if (line.includes('-->') || line.includes('---')) continue;
    const m = line.match(/^([A-Z]{2,}[A-Z0-9-]*\d[A-Z0-9-]*)\s*[-–—:]\s*(.+)$/);
    if (m) {
      upsert(m[1], m[2]);
    }
  }

  return map;
}

export function extractCourseDirectoryFromHtml(html, options = {}) {
  const $ = cheerio.load(html || '');
  return extractCourseDirectory($, options);
}

export function extractProfessorsFromTimetableHtml(html) {
  const dir = extractCourseDirectoryFromHtml(html, { includeProfessors: true });
  const profs = new Map();
  for (const [code, info] of dir.entries()) {
    if (info.professor) {
      profs.set(code, info.professor);
    }
  }
  return profs;
}

function parseImsDaysAttendance($, academicYear = '', courseDirectory = new Map()) {
  const tables = $('table').toArray();
  const hasDaysTable = tables.some((t) =>
    $(t)
      .find('tr')
      .toArray()
      .some((tr) => {
        const first = $(tr).find('th, td').first().text();
        return labelKey(first) === 'days';
      })
  );
  if (!hasDaysTable) return null;

  let subjectCodes = [];
  $('tr').each((_, tr) => {
    const texts = $(tr)
      .find('th, td')
      .toArray()
      .map((c) => $(c).text().replace(/\s+/g, ' ').trim());
    if (texts.length > 1 && labelKey(texts[0]) === 'days') {
      const codes = texts.slice(1).filter(Boolean);
      if (codes.length > subjectCodes.length) {
        subjectCodes = codes;
      }
    }
  });

  if (subjectCodes.length === 0) return null;

  // Extract subject full names and faculty from line-broken text like "COCSC201 - Design and Analysis of Algorithms"
  const subjectNames = {};
  const professorNames = {};
  const textLines = getBlockTextLines($);
  let lastCode = null;
  const codeSet = new Set(subjectCodes);

  for (const line of textLines) {
    if (line.includes('-->') || line.includes('---')) {
      lastCode = null;
      continue;
    }
    const m = line.match(/^([A-Z]{2,}[A-Z0-9-]*\d[A-Z0-9-]*)\s*[-–—:]\s*(.+)$/);
    if (m && codeSet.has(m[1])) {
      const split = splitSubjectAndProfessor(m[2]);
      subjectNames[m[1]] = split.name;
      if (split.professor) professorNames[m[1]] = split.professor;
      lastCode = m[1];
      continue;
    }
    if (/^[A-Z]{2}\s*[-–—]\s*/.test(line)) {
      lastCode = null;
      continue;
    }
    if (/^(days|overall|total|name:|semester)/i.test(line) || codeSet.has(line) || /^\d+$/.test(line)) {
      lastCode = null;
      continue;
    }
    if (
      lastCode &&
      Object.keys(subjectNames).length < subjectCodes.length &&
      !/^[A-Za-z]{3}-\d{1,2}$/.test(line)
    ) {
      const combined = `${subjectNames[lastCode]} ${line}`.trim();
      const split = splitSubjectAndProfessor(combined);
      subjectNames[lastCode] = split.name;
      if (split.professor) professorNames[lastCode] = split.professor;
    }
  }

  for (const code of subjectCodes) {
    const dir = courseDirectory.get(code);
    if (!subjectNames[code] && dir?.name) {
      subjectNames[code] = dir.name;
    }
    if (!professorNames[code] && dir?.professor) {
      professorNames[code] = dir.professor;
    }
  }

  const rowsByLabel = {};
  const dailyLog = [];
  const countedTotals = subjectCodes.map(() => ({ total: 0, attended: 0 }));

  for (const table of tables) {
    let headerCodes = [];
    const trs = $(table).find('tr').toArray();
    for (const tr of trs) {
      const texts = $(tr)
        .find('th, td')
        .toArray()
        .map((c) => $(c).text().replace(/\s+/g, ' ').trim());
      if (texts.length < 2) continue;

      const key = labelKey(texts[0]);
      if (key) {
        if (!rowsByLabel[key]) rowsByLabel[key] = [];
        rowsByLabel[key].push(texts.slice(1));
      }

      if (key === 'days') {
        headerCodes = texts.slice(1).filter(Boolean);
        continue;
      }

      if (headerCodes.length > 0 && /^[A-Za-z]{3}-\d{1,2}$/.test(texts[0])) {
        const entries = {};
        let hasRecord = false;
        headerCodes.forEach((code, idx) => {
          const rawCell = (texts[idx + 1] || '').replace(/\u00a0/g, ' ').trim();
          if (!rawCell) return;
          const tokens = rawCell
            .split(/[\s+,/]+/)
            .map((t) => t.trim().toUpperCase())
            .filter(Boolean);
          const dayStatuses = [];
          const codeIdx = subjectCodes.indexOf(code);

          for (const tok of tokens) {
            if (tok === '1' || tok === 'P' || tok === 'PRESENT') {
              dayStatuses.push('P');
              if (codeIdx !== -1) {
                countedTotals[codeIdx].total += 1;
                countedTotals[codeIdx].attended += 1;
              }
              hasRecord = true;
            } else if (tok === '0' || tok === 'A' || tok === 'ABSENT') {
              dayStatuses.push('A');
              if (codeIdx !== -1) {
                countedTotals[codeIdx].total += 1;
              }
              hasRecord = true;
            }
          }
          if (dayStatuses.length > 0) {
            entries[code] = dayStatuses;
          }
        });

        if (hasRecord) {
          const dateLabel = academicYear ? `${texts[0]} (${academicYear})` : texts[0];
          dailyLog.push({ date: dateLabel, entries });
        }
      }
    }
  }

  const toInt = (val) => {
    const m = String(val || '').match(/\d+/);
    return m ? parseInt(m[0], 10) : 0;
  };

  let totalValues = rowsByLabel.overallclass?.at(-1) || null;
  let presentValues = rowsByLabel.overallpresent?.at(-1) || null;

  if (!totalValues || !presentValues) {
    const monthlyTotals = rowsByLabel.totalclasses || [];
    const monthlyPresent = rowsByLabel.totalpresent || [];
    if (monthlyTotals.length > 0 && monthlyPresent.length > 0) {
      totalValues = subjectCodes.map((_, idx) =>
        monthlyTotals.reduce((acc, row) => acc + toInt(row[idx]), 0)
      );
      presentValues = subjectCodes.map((_, idx) =>
        monthlyPresent.reduce((acc, row) => acc + toInt(row[idx]), 0)
      );
    }
  }

  const subjects = [];
  subjectCodes.forEach((code, idx) => {
    const total = totalValues ? toInt(totalValues[idx]) : countedTotals[idx].total;
    const attended = presentValues ? toInt(presentValues[idx]) : countedTotals[idx].attended;
    if (total <= 0) return;

    subjects.push({
      code,
      name: subjectNames[code] || code,
      professor: professorNames[code] || '',
      ...calculateBunkMetrics(attended, total, OFFICIAL_SAFE_PERCENT, UNOFFICIAL_SAFE_PERCENT),
    });
  });

  if (subjects.length === 0) return null;
  return { subjects, dailyLog: dailyLog.reverse() };
}

/**
 * Parse NSUT IMS attendance HTML into normalized subjects, overall stats, and date-wise logs.
 * Supports:
 *  1) Real NSUT IMS `Days` matrix (`Mmm-DD` rows, `1`/`0`/`1+0`, `Overall Class`/`Overall Present`, `Total Classes`/`Total Present`)
 *  2) Subject summary tables (Code | Name | Faculty | Held | Attended | %)
 *  3) Date-by-Subject matrix tables (Date | SUB1 | SUB2 | ... + summary rows Total/Present/Absent/%)
 */
export function parseAttendancePage(html, extraDirectory = new Map()) {
  const $ = cheerio.load(html);
  const meta = parseStudentMeta(html);
  let subjects = [];
  let dailyLog = [];
  const courseDirectory = extractCourseDirectory($);
  for (const [k, v] of extraDirectory.entries()) {
    const cur = courseDirectory.get(k) || {};
    courseDirectory.set(k, {
      name: cur.name || v.name || '',
      professor: cur.professor || v.professor || '',
    });
  }

  const academicYear =
    $('select[name="year"] option[selected]').val() ||
    $('select[name="year"] option[selected]').text() ||
    '';

  const imsDaysResult = parseImsDaysAttendance($, academicYear.trim(), courseDirectory);
  if (imsDaysResult) {
    subjects = imsDaysResult.subjects;
    dailyLog = imsDaysResult.dailyLog;
  }

  if (subjects.length === 0) {
    $('table').each((_, tableEl) => {
      const rows = $(tableEl)
        .find('tr')
        .toArray()
        .map((tr) =>
          $(tr)
            .find('th, td')
            .toArray()
            .map((cell) => $(cell).text().replace(/\s+/g, ' ').trim())
        )
        .filter((r) => r.length >= 3);

      if (rows.length < 2) return;

      const header = rows[0].map((h) => h.toLowerCase());

      const isSummaryTable =
        header.some((h) => /subject|course|paper/.test(h)) &&
        header.some((h) => /total|held|classes|delivered|attended|present|%/.test(h));

      if (isSummaryTable && subjects.length === 0) {
        const parsed = parseSummaryTable(rows, header, courseDirectory);
        if (parsed.length > 0) {
          subjects.push(...parsed);
          return;
        }
      }

      const isDateMatrix =
        header.some((h) => /date|day|month/.test(h)) &&
        rows.slice(1).some((r) => /\d{1,2}[-/]\w{2,3}[-/]\d{2,4}|\d{4}[-/]\d{2}[-/]\d{2}/.test(r[0]));

      if (isDateMatrix) {
        const matrixResult = parseDateMatrixTable(rows, courseDirectory);
        if (matrixResult.subjects.length > 0 && subjects.length === 0) {
          subjects.push(...matrixResult.subjects);
        }
        if (matrixResult.dailyLog.length > 0 && dailyLog.length === 0) {
          dailyLog.push(...matrixResult.dailyLog);
        }
      }
    });
  }

  const totals = subjects.reduce(
    (acc, s) => {
      acc.attended += s.attended;
      acc.total += s.total;
      return acc;
    },
    { attended: 0, total: 0 }
  );

  return {
    meta,
    subjects,
    dailyLog,
    overall: calculateBunkMetrics(totals.attended, totals.total, OFFICIAL_SAFE_PERCENT, UNOFFICIAL_SAFE_PERCENT),
  };
}

function parseSummaryTable(rows, header, courseDirectory = new Map()) {
  const findCol = (patterns, excludeIdx = -1) => {
    for (const p of patterns) {
      const idx = header.findIndex((h, idxCol) => idxCol !== excludeIdx && p.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const codeCol = findCol([/code/, /course\s*id/, /sub\s*id/]);
  const nameCol = findCol([/subject\s*name/, /course\s*name/, /subject/, /course/, /paper/], codeCol);
  const profCol = findCol([/faculty/, /prof/, /teacher/, /instructor/]);
  const totalCol = findCol([/total/, /held/, /delivered/, /conducted/]);
  const attendedCol = findCol([/attended/, /present/]);
  const absentCol = findCol([/absent/]);

  if (totalCol === -1 && attendedCol === -1) return [];

  const results = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowJoined = row.join(' ').toLowerCase();
    if (/^(grand\s*)?total\b|overall\b/.test(rowJoined.trim())) continue;

    let code = codeCol !== -1 ? row[codeCol] : '';
    let name = nameCol !== -1 && nameCol !== codeCol ? row[nameCol] : '';
    let professor = profCol !== -1 ? row[profCol] : '';

    if (!name && code) {
      name = code;
      code = `SUB-${results.length + 1}`;
    }
    if (!code && name) {
      const splitMatch = name.match(/^([A-Z]{2,6}[- ]?[A-Z0-9]{2,5})\s*[-:]\s*(.+)$/);
      if (splitMatch) {
        code = splitMatch[1].trim();
        name = splitMatch[2].trim();
      } else {
        code = `SUB-${results.length + 1}`;
      }
    }
    if (!name || /^\d+$/.test(name)) continue;

    const split = splitSubjectAndProfessor(name);
    name = split.name;
    professor = professor || split.professor || courseDirectory.get(code)?.professor || '';

    const total = parseInt(row[totalCol], 10);
    let attended = attendedCol !== -1 ? parseInt(row[attendedCol], 10) : NaN;
    if (Number.isNaN(attended) && absentCol !== -1 && !Number.isNaN(total)) {
      const absent = parseInt(row[absentCol], 10);
      if (!Number.isNaN(absent)) attended = Math.max(0, total - absent);
    }

    if (Number.isNaN(total) || Number.isNaN(attended)) continue;

    results.push({
      code: code || `SUB-${results.length + 1}`,
      name,
      professor,
      ...calculateBunkMetrics(attended, total, OFFICIAL_SAFE_PERCENT, UNOFFICIAL_SAFE_PERCENT),
    });
  }

  return results;
}

function parseDateMatrixTable(rows, courseDirectory = new Map()) {
  const rawHeader = rows[0];
  const subjectCols = [];
  for (let c = 1; c < rawHeader.length; c++) {
    const label = rawHeader[c].trim();
    if (!label || /remark|sl\.?\s*no|s\.?\s*no/i.test(label)) continue;
    subjectCols.push({ index: c, code: label });
  }

  const counts = new Map(
    subjectCols.map((sc) => [sc.code, { total: 0, attended: 0, summaryTotal: null, summaryAttended: null }])
  );
  const dailyLog = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const firstCell = (row[0] || '').trim();
    if (!firstCell) continue;

    const lowerFirst = firstCell.toLowerCase();

    if (/^(total|held|classes)/i.test(lowerFirst)) {
      subjectCols.forEach((sc) => {
        const val = parseInt(row[sc.index], 10);
        if (!Number.isNaN(val)) counts.get(sc.code).summaryTotal = val;
      });
      continue;
    }
    if (/^(present|attended)/i.test(lowerFirst)) {
      subjectCols.forEach((sc) => {
        const val = parseInt(row[sc.index], 10);
        if (!Number.isNaN(val)) counts.get(sc.code).summaryAttended = val;
      });
      continue;
    }
    if (/^(absent|percentage|%|overall)/i.test(lowerFirst)) {
      continue;
    }

    const entries = {};
    let hasRecord = false;

    subjectCols.forEach((sc) => {
      const cell = (row[sc.index] || '').trim().toUpperCase();
      if (!cell || cell === '-' || cell === 'N/A' || cell === 'H') return;

      const tokens = cell.split(/[\s,/]+/).filter(Boolean);
      const dayTokens = [];

      for (const tok of tokens) {
        if (tok === 'P' || tok === '1' || tok === 'L' || tok === 'OD' || tok === 'PRESENT') {
          counts.get(sc.code).total += 1;
          counts.get(sc.code).attended += 1;
          dayTokens.push('P');
          hasRecord = true;
        } else if (tok === 'A' || tok === '0' || tok === 'ABSENT') {
          counts.get(sc.code).total += 1;
          dayTokens.push('A');
          hasRecord = true;
        }
      }

      if (dayTokens.length > 0) {
        entries[sc.code] = dayTokens;
      }
    });

    if (hasRecord) {
      dailyLog.push({ date: firstCell, entries });
    }
  }

  const subjects = subjectCols
    .map((sc) => {
      const stat = counts.get(sc.code);
      const total = stat.summaryTotal !== null ? stat.summaryTotal : stat.total;
      const attended = stat.summaryAttended !== null ? stat.summaryAttended : stat.attended;
      const dir = courseDirectory.get(sc.code);
      return {
        code: sc.code,
        name: dir?.name || sc.code,
        professor: dir?.professor || '',
        ...calculateBunkMetrics(attended, total, OFFICIAL_SAFE_PERCENT, UNOFFICIAL_SAFE_PERCENT),
      };
    })
    .filter((s) => s.total > 0);

  return { subjects, dailyLog };
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function normalizeDayName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (/^mon/.test(s)) return 'Monday';
  if (/^tue/.test(s)) return 'Tuesday';
  if (/^wed/.test(s)) return 'Wednesday';
  if (/^thu/.test(s)) return 'Thursday';
  if (/^fri/.test(s)) return 'Friday';
  if (/^sat/.test(s)) return 'Saturday';
  if (/^sun/.test(s)) return 'Sunday';
  return null;
}

function parseTimetableCellEntries(cellLines, courseDirectory = new Map()) {
  if (!cellLines || cellLines.length === 0) return [];
  const joined = cellLines.join(' ').trim();
  if (!joined || /^[-–—]+$/.test(joined) || /^(free|break|lunch|recess|holiday)$/i.test(joined)) {
    return [];
  }

  const codeRegex = /\b([A-Z]{2,7}\d{2,4}[A-Z0-9]*)\b/;
  const entries = [];
  let current = null;

  for (const line of cellLines) {
    if (/^[-–—]+$/.test(line) || /^(break|lunch|recess)$/i.test(line)) continue;
    const cm = line.match(codeRegex);
    if (cm) {
      if (current) entries.push(current);
      const code = cm[1];
      const dir = courseDirectory.get(code);
      const remainder = line.replace(code, '').replace(/^[\s\-:–]+/, '').trim();
      let type = '';
      if (/\b(?:lab|practical|\(P\)|P)\b/i.test(line)) type = 'Lab';
      else if (/\b(?:tut|tutorial|\(T\)|T)\b/i.test(line)) type = 'Tutorial';
      else if (/\b(?:lec|lecture|\(L\)|L)\b/i.test(line)) type = 'Lecture';

      current = {
        code,
        name: dir?.name || '',
        type,
        room: '',
        extra: remainder && !/^\([LTP]\)$/i.test(remainder) ? remainder : '',
      };
    } else if (current) {
      if (/\b(?:lab|practical|\(P\))\b/i.test(line) && !current.type) {
        current.type = 'Lab';
      } else if (/\b(?:tut|tutorial|\(T\))\b/i.test(line) && !current.type) {
        current.type = 'Tutorial';
      } else if (/\b(?:lec|lecture|\(L\))\b/i.test(line) && !current.type) {
        current.type = 'Lecture';
      } else if (/^(?:room|apj|block|lt|cr|hall|audi|lab|b-?\d|c-?\d|[A-Z]{1,4}-?\d{2,4})/i.test(line)) {
        current.room = current.room ? `${current.room}, ${line}` : line;
      } else if (!current.name && line.length >= 4 && !looksLikeProfessorName(line)) {
        current.name = line;
      } else if (!current.room && line.length <= 24) {
        current.room = line;
      }
    }
  }
  if (current) entries.push(current);

  // Fallback if cell has readable text with no standard code
  if (entries.length === 0 && joined.length > 1) {
    entries.push({
      code: '',
      name: joined,
      type: '',
      room: '',
      extra: '',
    });
  }

  return entries.map((e) => ({
    code: e.code,
    name: e.name || e.extra || e.code,
    type: e.type || 'Lecture',
    room: e.room,
  }));
}

function expandTableGrid($, tableEl) {
  const rows = [];
  $(tableEl)
    .find('tr')
    .each((rIdx, tr) => {
      if (!rows[rIdx]) rows[rIdx] = [];
      let colIdx = 0;
      $(tr)
        .find('th, td')
        .each((_, cell) => {
          while (rows[rIdx][colIdx] !== undefined) colIdx++;
          const colspan = Math.max(1, parseInt($(cell).attr('colspan') || '1', 10) || 1);
          const rowspan = Math.max(1, parseInt($(cell).attr('rowspan') || '1', 10) || 1);
          const lines = getBlockTextLines($, cell);

          for (let dr = 0; dr < rowspan; dr++) {
            for (let dc = 0; dc < colspan; dc++) {
              if (!rows[rIdx + dr]) rows[rIdx + dr] = [];
              rows[rIdx + dr][colIdx + dc] = lines;
            }
          }
          colIdx += colspan;
        });
    });
  return rows;
}

/**
 * Parse NSUT IMS "My Time Table" HTML into a structured weekly schedule.
 * Supports both Day-rows (Day | 9-10 | 10-11 ...) and Day-columns (Time | Mon | Tue ...),
 * including colspan lab sessions.
 */
export function parseTimetableHtml(html, courseDirectory = new Map()) {
  const $ = cheerio.load(html || '');
  const tables = $('table').toArray();

  for (const tbl of tables) {
    const matrix = expandTableGrid($, tbl);
    if (matrix.length < 2) continue;

    // Check Orientation 1: First column contains day names (Mon..Sat)
    const dayRows = [];
    for (let r = 1; r < matrix.length; r++) {
      const day = normalizeDayName((matrix[r][0] || []).join(' '));
      if (day) dayRows.push({ rowIndex: r, day });
    }

    if (dayRows.length >= 3) {
      const headerRow = matrix[0] || [];
      const slots = [];
      for (let c = 1; c < headerRow.length; c++) {
        const label = (headerRow[c] || []).join(' ').trim();
        slots.push(label || `Slot ${c}`);
      }

      const grid = {};
      const days = [];
      for (const { rowIndex, day } of dayRows) {
        days.push(day);
        grid[day] = slots.map((slot, idx) => {
          const cellLines = matrix[rowIndex]?.[idx + 1] || [];
          return {
            slot,
            entries: parseTimetableCellEntries(cellLines, courseDirectory),
          };
        });
      }

      return { days, slots, grid };
    }

    // Check Orientation 2: Header row contains day names (Time | Mon | Tue ...)
    const headerRow = matrix[0] || [];
    const dayCols = [];
    for (let c = 1; c < headerRow.length; c++) {
      const day = normalizeDayName((headerRow[c] || []).join(' '));
      if (day) dayCols.push({ colIndex: c, day });
    }

    if (dayCols.length >= 3) {
      const days = dayCols.map((d) => d.day);
      const slots = [];
      const grid = Object.fromEntries(days.map((d) => [d, []]));

      for (let r = 1; r < matrix.length; r++) {
        const slotLabel = (matrix[r][0] || []).join(' ').trim() || `Slot ${r}`;
        slots.push(slotLabel);
        for (const { colIndex, day } of dayCols) {
          const cellLines = matrix[r][colIndex] || [];
          grid[day].push({
            slot: slotLabel,
            entries: parseTimetableCellEntries(cellLines, courseDirectory),
          });
        }
      }

      days.sort((a, b) => DAY_NAMES.indexOf(a) - DAY_NAMES.indexOf(b));
      return { days, slots, grid };
    }
  }

  return { days: [], slots: [], grid: {} };
}
