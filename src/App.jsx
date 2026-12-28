import { useCallback, useEffect, useState } from 'react';
import { LoginCard } from './components/LoginCard.jsx';
import { Dashboard } from './components/Dashboard.jsx';

function getInitialTheme() {
  try {
    const saved = localStorage.getItem('mynsut-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

function mergeHistory(existing = [], incomingPayload) {
  const key =
    incomingPayload.selectedSemester ||
    `${incomingPayload.meta?.finYear || 'session'}-${incomingPayload.meta?.semester || 'current'}`;
  const label =
    incomingPayload.semesters?.find((s) => s.value === key)?.label ||
    `${incomingPayload.meta?.finYear || ''} • Sem ${incomingPayload.meta?.semester || key}`.trim();

  const entry = {
    key,
    label,
    finYear: incomingPayload.meta?.finYear || '',
    semester: incomingPayload.meta?.semester || '',
    filters: incomingPayload.selectedFilters || {},
    subjectCount: incomingPayload.subjects?.length || 0,
    overall: incomingPayload.overall,
  };

  const base = incomingPayload.semesterHistory?.length ? incomingPayload.semesterHistory : existing;
  const idx = base.findIndex((item) => item.key === key);
  if (idx === -1 && entry.subjectCount > 0) {
    return [entry, ...base];
  }
  return base;
}

export function App() {
  const [sessionId, setSessionId] = useState(null);
  const [captchaDataUrl, setCaptchaDataUrl] = useState(null);
  const [finYear, setFinYear] = useState('2026-27');
  const [captchaLoading, setCaptchaLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refreshingDash, setRefreshingDash] = useState(false);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#05070d' : '#eff3fa');
    }
    try {
      localStorage.setItem('mynsut-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const initSession = useCallback(async () => {
    setCaptchaLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ims/session');
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not initialize IMS session.');
      }
      setSessionId(json.sessionId);
      setCaptchaDataUrl(json.captchaDataUrl);
      if (json.finYear) setFinYear(json.finYear);
    } catch (err) {
      setError(err.message);
      setCaptchaDataUrl(null);
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    initSession();
  }, [initSession]);

  const handleRefreshCaptcha = async () => {
    if (!sessionId) {
      return initSession();
    }
    setCaptchaLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ims/captcha/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const json = await res.json();
      if (res.status === 440) {
        return initSession();
      }
      if (!res.ok) {
        throw new Error(json.error || 'Could not refresh CAPTCHA.');
      }
      if (json.sessionId) setSessionId(json.sessionId);
      setCaptchaDataUrl(json.captchaDataUrl);
    } catch (err) {
      setError(err.message);
    } finally {
      setCaptchaLoading(false);
    }
  };

  const handleLogin = async ({ uid, pwd, cap }) => {
    if (!sessionId) {
      setError('Session not initialized. Refreshing CAPTCHA...');
      await initSession();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/ims/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, uid, pwd, cap }),
      });
      const json = await res.json();

      if (!res.ok) {
        if (json.sessionId) setSessionId(json.sessionId);
        if (json.captchaDataUrl) {
          setCaptchaDataUrl(json.captchaDataUrl);
        } else if (res.status === 440) {
          await initSession();
        }
        throw new Error(json.error || 'Login failed.');
      }

      if (json.sessionId) setSessionId(json.sessionId);
      setDashboardData({
        ...json,
        semesterHistory: mergeHistory([], json),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const fetchAttendance = async ({ semester, filters } = {}) => {
    if (!dashboardData) return;

    if (dashboardData.demo) {
      const year = filters?.year ?? dashboardData.selectedFilters?.year;
      const sem = semester ?? filters?.semester ?? dashboardData.selectedFilters?.semester;
      const qs = new URLSearchParams();
      if (year) qs.set('year', year);
      if (sem) qs.set('semester', sem);
      const res = await fetch(`/api/demo?${qs.toString()}`);
      const json = await res.json();
      setDashboardData(json);
      return;
    }

    if (!sessionId) return;
    setRefreshingDash(true);
    try {
      const res = await fetch('/api/ims/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          semester: semester || dashboardData.selectedSemester,
          filters: filters || dashboardData.selectedFilters,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 401 || res.status === 440) {
          setDashboardData(null);
          setError(json.error || 'IMS session expired. Please sign in again.');
          await initSession();
          return;
        }
        throw new Error(json.error || 'Failed to refresh attendance.');
      }
      if (json.sessionId) setSessionId(json.sessionId);
      setDashboardData((prev) => ({
        ...json,
        timetable:
          json.timetableDemo && prev?.timetable && !prev?.timetableDemo
            ? prev.timetable
            : json.timetable,
        timetableDemo:
          json.timetableDemo && prev?.timetable && !prev?.timetableDemo
            ? false
            : json.timetableDemo,
        semesterHistory: mergeHistory(prev?.semesterHistory, json),
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshingDash(false);
    }
  };

  const handleChangeFilter = (filterName, value) => {
    if (!dashboardData) return;
    const nextFilters = {
      ...(dashboardData.selectedFilters || {}),
      [filterName]: value,
    };
    fetchAttendance({
      semester: filterName === 'semester' || filterName === 'sem' ? value : undefined,
      filters: nextFilters,
    });
  };

  const handleReloadTimetable = async () => {
    if (!sessionId || dashboardData?.demo) return;
    setTimetableLoading(true);
    try {
      const res = await fetch('/api/ims/timetable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          filters: dashboardData?.selectedFilters,
        }),
      });
      const json = await res.json();
      if (json.sessionId) setSessionId(json.sessionId);
      if (res.ok && json.timetable) {
        setDashboardData((prev) => ({
          ...prev,
          timetable: json.timetable,
          hasTimetableLink: json.hasTimetableLink,
        }));
      }
    } finally {
      setTimetableLoading(false);
    }
  };

  const handleLogout = async () => {
    const activeId = sessionId;
    setDashboardData(null);
    setError(null);
    if (activeId) {
      fetch('/api/ims/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: activeId }),
      }).catch(() => {});
    }
    await initSession();
  };

  if (dashboardData) {
    return (
      <Dashboard
        data={dashboardData}
        theme={theme}
        onToggleTheme={toggleTheme}
        refreshing={refreshingDash}
        timetableLoading={timetableLoading}
        onRefresh={() => fetchAttendance()}
        onChangeFilter={handleChangeFilter}
        onReloadTimetable={handleReloadTimetable}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <LoginCard
      theme={theme}
      onToggleTheme={toggleTheme}
      captchaDataUrl={captchaDataUrl}
      finYear={finYear}
      captchaLoading={captchaLoading}
      submitting={submitting}
      error={error}
      onRefreshCaptcha={handleRefreshCaptcha}
      onSubmit={handleLogin}
    />
  );
}
