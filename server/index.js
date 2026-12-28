import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  fetchAllAvailableSemesters,
  fetchSemesterAttendance,
  fetchSessionTimetable,
  ImsError,
  initLoginSession,
  loginAndFetchAttendance,
  logoutSession,
  refreshSessionCaptcha,
} from './imsClient.js';
import { getDemoAttendancePayload, resolveDemoByYearAndSem } from './demoData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, portal: 'https://www.imsnsit.org/imsnsit/student.htm' });
  });

  app.get('/api/ims/session', async (_req, res) => {
    try {
      const data = await initLoginSession();
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/captcha/refresh', async (req, res) => {
    try {
      const { sessionId } = req.body || {};
      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required.' });
      }
      const data = await refreshSessionCaptcha(sessionId);
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/login', async (req, res) => {
    try {
      const { sessionId, uid, pwd, cap, fy, semester, filters } = req.body || {};
      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required. Please refresh CAPTCHA.' });
      }
      const payload = await loginAndFetchAttendance(sessionId, {
        uid,
        pwd,
        cap,
        fy,
        semester,
        filters,
      });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/attendance', async (req, res) => {
    try {
      const { sessionId, semester, filters } = req.body || {};
      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required.' });
      }
      const payload = await fetchSemesterAttendance(sessionId, { semester, filters });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/attendance/history', async (req, res) => {
    try {
      const { sessionId } = req.body || {};
      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required.' });
      }
      const payload = await fetchAllAvailableSemesters(sessionId);
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/timetable', async (req, res) => {
    try {
      const { sessionId, filters } = req.body || {};
      if (!sessionId) {
        return res.status(400).json({ error: 'sessionId is required.' });
      }
      const payload = await fetchSessionTimetable(sessionId, { filters });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/ims/logout', (req, res) => {
    const { sessionId } = req.body || {};
    if (sessionId) logoutSession(sessionId);
    res.json({ ok: true });
  });

  app.get('/api/demo', (req, res) => {
    const year = typeof req.query.year === 'string' ? req.query.year : undefined;
    const semester = typeof req.query.semester === 'string' ? req.query.semester : undefined;
    if (year || semester) {
      return res.json(resolveDemoByYearAndSem(year, semester));
    }
    res.json(getDemoAttendancePayload());
  });

  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    if (req.path.startsWith('/_vercel/')) {
      return res.type('application/javascript').send('');
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
      if (err) {
        res.status(404).send('Frontend build not found. Run "npm run build" or "npm run dev".');
      }
    });
  });

  return app;
}

function handleError(res, err) {
  if (err instanceof ImsError) {
    return res.status(err.status).json({
      error: err.message,
      captchaDataUrl: err.captchaDataUrl || null,
      ...(err.sessionId ? { sessionId: err.sessionId } : {}),
    });
  }
  console.error('[MyNSUT Server Error]', err);
  res.status(500).json({ error: 'Unexpected server error while communicating with NSUT IMS.' });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || '0.0.0.0';
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`MyNSUT server listening on http://${host}:${port}`);
  });
}
