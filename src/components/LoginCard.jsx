import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Calculator,
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.jsx';

const CREDS_STORAGE_KEY = 'mynsut-saved-creds';

function loadSavedCreds() {
  try {
    const raw = localStorage.getItem(CREDS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && typeof parsed.pwd === 'string') {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

const HERO_FEATURES = [
  {
    icon: BarChart3,
    tone: 'emerald',
    title: 'Live Attendance',
    desc: 'Track subject percentages and total classes clearly.',
  },
  {
    icon: Calculator,
    tone: 'crimson',
    title: 'Bunk Planner',
    desc: 'See safe skips and recovery classes at a glance.',
  },
  {
    icon: CalendarDays,
    tone: 'amber',
    title: 'Daily Timetable',
    desc: 'Follow active lectures, labs, and upcoming slots.',
  },
  {
    icon: Sparkles,
    tone: 'violet',
    title: 'What-If Simulator',
    desc: 'Test attending or skipping classes before deciding.',
  },
];

export function LoginCard({
  theme,
  onToggleTheme,
  captchaDataUrl,
  finYear,
  captchaLoading,
  submitting,
  error,
  onRefreshCaptcha,
  onSubmit,
}) {
  const [initialCreds] = useState(loadSavedCreds);
  const [uid, setUid] = useState(() => initialCreds?.uid || '');
  const [pwd, setPwd] = useState(() => initialCreds?.pwd || '');
  const [remember, setRemember] = useState(() => Boolean(initialCreds));
  const [cap, setCap] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  const persistCreds = (nextUid, nextPwd) => {
    try {
      localStorage.setItem(
        CREDS_STORAGE_KEY,
        JSON.stringify({ uid: nextUid.trim(), pwd: nextPwd })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const clearSavedCreds = () => {
    try {
      localStorage.removeItem(CREDS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleRememberToggle = (checked) => {
    setRemember(checked);
    if (checked) {
      if (uid.trim() || pwd) {
        persistCreds(uid, pwd);
      }
    } else {
      clearSavedCreds();
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!uid.trim() || !pwd || !cap.trim()) return;
    if (remember) {
      persistCreds(uid, pwd);
    } else {
      clearSavedCreds();
    }
    onSubmit({ uid: uid.trim(), pwd, cap: cap.trim() });
  };

  return (
    <div className="login-shell">
      <header className="login-topbar">
        <BrandLogo size="lg" showSubtitle />

        <div className="login-topbar-actions">
          <span className="live-status-pill" title="Connected directly to NSUT IMS portal">
            <span className="live-dot" aria-hidden="true" />
            <span>imsnsit.org</span>
          </span>
          <button
            type="button"
            className="btn btn-secondary theme-icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      <main className="login-wrapper">
        <section className="login-hero">
          <div className="hero-intro">
            <div className="hero-eyebrow">
              <ShieldCheck size={14} />
              <span>Official IMS Session • Direct Sync</span>
            </div>

            <h1 className="hero-title">
              Track attendance.
              <br />
              <span className="hero-accent">Plan every bunk.</span>
            </h1>

            <p className="hero-subtitle">
              Skip nested portal frames. Check your real-time subject attendance, plan bunks, switch
              semesters, and view your daily schedule in one clean place.
            </p>
          </div>

          <div className="hero-bento">
            {HERO_FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <div className="bento-tile" key={item.title}>
                  <div className={`bento-icon bento-icon-${item.tone}`}>
                    <Icon size={16} />
                  </div>
                  <div className="bento-copy">
                    <strong>{item.title}</strong>
                    <span>{item.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-card-header">
            <div className="login-badge-row">
              <h2 id="login-heading">Sign in</h2>
              <span className="session-chip mono">AY {finYear || '2026-27'}</span>
            </div>
            <p>Enter your NSUT IMS Roll Number, password, and CAPTCHA</p>
          </div>

          {error && (
            <div className="alert-error" role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="field-group">
              <label className="field-label" htmlFor="uid">
                Roll Number / User ID
              </label>
              <div className="input-wrap">
                <User size={16} className="input-icon-left" />
                <input
                  id="uid"
                  className="input-field with-left-icon mono"
                  type="text"
                  placeholder="e.g. 2024UCS9876"
                  value={uid}
                  onChange={(e) => setUid(e.target.value)}
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="pwd">
                IMS Password
              </label>
              <div className="input-wrap">
                <KeyRound size={16} className="input-icon-left" />
                <input
                  id="pwd"
                  className="input-field with-left-icon with-right-btn"
                  type={showPwd ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={pwd}
                  onChange={(e) => setPwd(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="icon-btn-inside"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                >
                  {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cap">
                <span>Security CAPTCHA</span>
                <span className="field-hint">Case-sensitive</span>
              </label>

              <div className="captcha-bar">
                <div className="captcha-frame">
                  {captchaLoading ? (
                    <span className="captcha-loading">Loading…</span>
                  ) : captchaDataUrl ? (
                    <img src={captchaDataUrl} alt="NSUT IMS Security CAPTCHA" />
                  ) : (
                    <span className="captcha-loading">Unavailable</span>
                  )}
                </div>

                <input
                  id="cap"
                  className="captcha-input mono"
                  type="text"
                  placeholder="Type code"
                  value={cap}
                  onChange={(e) => setCap(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  required
                />

                <button
                  type="button"
                  className="btn btn-secondary captcha-refresh-btn"
                  onClick={() => {
                    setCap('');
                    onRefreshCaptcha();
                  }}
                  disabled={captchaLoading || submitting}
                  aria-label="Refresh CAPTCHA"
                  title="Refresh CAPTCHA"
                >
                  <RefreshCw size={15} className={captchaLoading ? 'spin' : ''} />
                </button>
              </div>
            </div>

            <label className="remember-row" htmlFor="remember-creds">
              <input
                id="remember-creds"
                type="checkbox"
                className="remember-input"
                checked={remember}
                onChange={(e) => handleRememberToggle(e.target.checked)}
              />
              <span className="remember-box" aria-hidden="true">
                {remember && <Check size={12} strokeWidth={3} />}
              </span>
              <span className="remember-text">Remember Roll No &amp; Password on this device</span>
            </label>

            <button
              type="submit"
              className="btn btn-primary login-submit-btn"
              disabled={submitting || captchaLoading || !captchaDataUrl}
            >
              {submitting ? (
                <>
                  <RefreshCw size={16} className="spin" />
                  <span>Signing into IMS…</span>
                </>
              ) : (
                <>
                  <span>Fetch My Attendance</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          <div className="login-card-footer">
            <Lock size={12} />
            <span>Zero server password storage • Direct proxy to imsnsit.org</span>
          </div>
        </section>
      </main>
    </div>
  );
}
