import { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  GraduationCap,
  Info,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  User,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.jsx';
import { TimetablePage } from './TimetablePage.jsx';
import {
  computeBunkStats,
  OFFICIAL_SAFE_PERCENT,
  UNOFFICIAL_SAFE_PERCENT,
} from '../utils/attendance.js';

function ProgressRing({ percentage, status }) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percentage));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    status === 'short'
      ? '#f43f5e'
      : status === 'unofficial' || status === 'borderline'
      ? '#f59e0b'
      : '#10b981';

  return (
    <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true">
      <circle
        cx="42"
        cy="42"
        r={radius}
        fill="none"
        stroke="rgba(148, 163, 184, 0.16)"
        strokeWidth="8"
      />
      <circle
        cx="42"
        cy="42"
        r={radius}
        fill="none"
        stroke={strokeColor}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 42 42)"
        style={{ transition: 'stroke-dashoffset 0.3s ease' }}
      />
      <text
        x="42"
        y="46"
        textAnchor="middle"
        fill="var(--text)"
        fontSize="14"
        fontWeight="800"
        fontFamily="JetBrains Mono, monospace"
      >
        {Math.round(percentage)}%
      </text>
    </svg>
  );
}

function tierBadgeLabel(subj) {
  if (subj.percentage > OFFICIAL_SAFE_PERCENT) {
    return 'Officially Safe';
  }
  if (subj.percentage >= UNOFFICIAL_SAFE_PERCENT) {
    return 'Unofficially Safe';
  }
  return 'Short';
}

export function Dashboard({
  data,
  theme,
  onToggleTheme,
  refreshing,
  timetableLoading,
  onRefresh,
  onChangeFilter,
  onReloadTimetable,
  onLogout,
}) {
  const [targetPercent, setTargetPercent] = useState(OFFICIAL_SAFE_PERCENT);
  const [unofficialPercent] = useState(UNOFFICIAL_SAFE_PERCENT);
  const [activePage, setActivePage] = useState('attendance'); // 'attendance' | 'timetable'
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'table' | 'log'
  const [simAdjustments, setSimAdjustments] = useState({});
  const [unofficialInfoOpen, setUnofficialInfoOpen] = useState(false);

  const computedSubjects = useMemo(() => {
    return (data.subjects || []).map((subj) => {
      const adj = simAdjustments[subj.code] || { addAttended: 0, addTotal: 0 };
      const simAttended = subj.attended + adj.addAttended;
      const simTotal = subj.total + adj.addTotal;
      return {
        ...subj,
        baseAttended: subj.attended,
        baseTotal: subj.total,
        isSimulated: adj.addTotal > 0,
        ...computeBunkStats(simAttended, simTotal, targetPercent, unofficialPercent),
      };
    });
  }, [data.subjects, simAdjustments, targetPercent, unofficialPercent]);

  const overall = useMemo(() => {
    const totals = computedSubjects.reduce(
      (acc, s) => {
        acc.attended += s.attended;
        acc.total += s.total;
        return acc;
      },
      { attended: 0, total: 0 }
    );
    return computeBunkStats(totals.attended, totals.total, targetPercent, unofficialPercent);
  }, [computedSubjects, targetPercent, unofficialPercent]);

  const officialCount = computedSubjects.filter((s) => s.percentage > OFFICIAL_SAFE_PERCENT).length;
  const unofficialCount = computedSubjects.filter(
    (s) => s.percentage >= unofficialPercent && s.percentage <= OFFICIAL_SAFE_PERCENT
  ).length;
  const shortCount = computedSubjects.filter((s) => s.percentage < unofficialPercent).length;
  const hasAnySimulation = Object.values(simAdjustments).some((v) => v.addTotal > 0);
  const cleanProf = (p) =>
    p && !/sciences?\s*(?:and|&)\s*engineering/i.test(p) ? p : '';
  const hasAnyProfessor = computedSubjects.some((s) => Boolean(cleanProf(s.professor)));

  const activeFilters =
    data.filters && data.filters.length > 0
      ? data.filters
      : data.semesters && data.semesters.length > 0
      ? [
          {
            name: 'semester',
            label: 'Semester',
            options: data.semesters,
            selectedValue: data.selectedSemester || data.semesters[0]?.value || '',
          },
        ]
      : [];

  const initials = (data.meta?.name || data.meta?.rollNumber || 'NS')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const adjustSubject = (code, attendedDelta, totalDelta) => {
    setSimAdjustments((prev) => {
      const cur = prev[code] || { addAttended: 0, addTotal: 0 };
      return {
        ...prev,
        [code]: {
          addAttended: cur.addAttended + attendedDelta,
          addTotal: cur.addTotal + totalDelta,
        },
      };
    });
  };

  const resetSubject = (code) => {
    setSimAdjustments((prev) => {
      const next = { ...prev };
      delete next[code];
      return next;
    });
  };

  const handleFilterChange = (filterName, value) => {
    setSimAdjustments({});
    onChangeFilter(filterName, value);
  };

  const formatNeed = (needed, label) =>
    needed === null
      ? `${label} unreachable after an absence`
      : `Attend next ${needed} straight for ${label}`;

  const sliderZone =
    targetPercent >= 75 ? 'safe' : targetPercent >= 60 ? 'unofficial' : 'short';

  return (
    <div className="dash-shell">
      <div className="dash-brand-bar">
        <BrandLogo size="sm" />

        <nav className="view-tabs page-switcher" aria-label="Main sections">
          <button
            type="button"
            className={`tab-btn page-tab-btn ${activePage === 'attendance' ? 'active' : ''}`}
            onClick={() => setActivePage('attendance')}
          >
            <BarChart3 size={15} />
            <span>Attendance</span>
          </button>
          <button
            type="button"
            className={`tab-btn page-tab-btn ${activePage === 'timetable' ? 'active' : ''}`}
            onClick={() => setActivePage('timetable')}
          >
            <Clock size={15} />
            <span>Timetable</span>
          </button>
        </nav>

        <div className="dash-header-actions">
          <button
            type="button"
            className="btn btn-secondary header-util-btn theme-icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          {!data.demo && (
            <button
              type="button"
              className="btn btn-secondary header-util-btn"
              onClick={() => onRefresh()}
              disabled={refreshing}
              aria-label="Refresh attendance"
              title="Refresh attendance"
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
              <span className="util-btn-label">Refresh</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary header-util-btn"
            onClick={onLogout}
            aria-label="Logout"
            title="Logout"
          >
            <LogOut size={15} />
            <span className="util-btn-label">Logout</span>
          </button>
        </div>
      </div>

      <header className="topbar profile-banner">
        <div className="student-ident">
          {data.meta?.photoDataUrl ? (
            <img
              src={data.meta.photoDataUrl}
              alt={data.meta?.name || 'Student photo'}
              className="student-photo"
            />
          ) : (
            <div className="avatar-badge">{initials}</div>
          )}

          <div className="student-ident-body">
            <h1>
              {data.meta?.name || 'NSUT Student'}
              {data.demo && <span className="demo-pill">Demo Preview</span>}
            </h1>
            <div className="student-details-chips">
              {data.meta?.rollNumber && (
                <span className="detail-chip mono">{data.meta.rollNumber}</span>
              )}
              {(data.meta?.degree || data.meta?.branch) && (
                <span className="detail-chip detail-chip-branch">
                  {[data.meta?.degree, data.meta?.branch].filter(Boolean).join(' • ')}
                </span>
              )}
              {data.meta?.gradYear && (
                <span className="detail-chip">
                  <GraduationCap size={13} /> Class of {data.meta.gradYear}
                </span>
              )}
              {data.meta?.finYear && (
                <span className="detail-chip mono">{data.meta.finYear}</span>
              )}
            </div>
          </div>
        </div>
      </header>

      {activePage === 'timetable' ? (
        <TimetablePage
          data={data}
          timetableLoading={timetableLoading}
          onReloadTimetable={onReloadTimetable}
        />
      ) : (
        <>
          {/* Dedicated Academic Year & Semester Selection Section */}
          <section className="semester-section" aria-label="Choose academic year and semester">
        <div className="semester-section-info">
          <strong>Choose Academic Year &amp; Semester</strong>
          <span>
            Switch between current and previous years/semesters to load that term&apos;s
            attendance.
          </span>
        </div>

        <div className="semester-controls">
          {activeFilters.length > 0 ? (
            activeFilters.map((f) => (
              <label key={f.name} className="filter-control">
                <span>{f.label}</span>
                <select
                  className="select-field"
                  value={f.selectedValue}
                  onChange={(e) => handleFilterChange(f.name, e.target.value)}
                  disabled={refreshing}
                >
                  {f.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {f.label === 'Semester' && /^\d+$/.test(String(opt.label).trim())
                        ? `Semester ${opt.label}`
                        : opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ))
          ) : (
            <span className="stat-sub">No semester filters exposed on this page.</span>
          )}
        </div>
      </section>

      <section className="summary-grid">
        <div className="stat-card overall-card">
          <ProgressRing percentage={overall.percentage} status={overall.status} />
          <div>
            <div className="stat-label">Overall Attendance</div>
            <div className="stat-value tabular">{overall.percentage.toFixed(2)}%</div>
            <div className="stat-sub tabular">
              {overall.attended} of {overall.total} classes attended
            </div>
          </div>
        </div>

        <div className="stat-card stat-card-standing">
          <div className="stat-label">NSUT Criteria Standing</div>
          <div className="tier-breakdown">
            <span className="tier-pill status-safe">{officialCount} Official &gt;75%</span>
            <span className="tier-pill status-unofficial">
              {unofficialCount} Unofficial ≥{unofficialPercent}%
            </span>
            <span className="tier-pill status-short">
              {shortCount} Short &lt;{unofficialPercent}%
            </span>
          </div>
          <div className="stat-sub">
            {overall.absent} total missed across {computedSubjects.length} subjects
          </div>
        </div>

        <div className="stat-card stat-card-unofficial">
          <div className="stat-label stat-label-row">
            <span>Unofficial Safe (&gt;{unofficialPercent}%)</span>
            <div
              className={`info-popover-wrap ${unofficialInfoOpen ? 'open' : ''}`}
              onMouseLeave={() => setUnofficialInfoOpen(false)}
            >
              <button
                type="button"
                className="info-icon-btn"
                onClick={() => setUnofficialInfoOpen((v) => !v)}
                aria-label="Unofficial criteria disclaimer"
                aria-expanded={unofficialInfoOpen}
              >
                <Info size={13} />
              </button>
              <div className="info-tooltip" role="tooltip">
                Please make decisions responsibly. This {unofficialPercent}% threshold is unofficial
                and the attendance requirement may change or increase at any time.
              </div>
            </div>
          </div>
          <div
            className="stat-value tabular"
            style={{ color: overall.percentage >= unofficialPercent ? 'var(--unofficial-text)' : 'var(--short-text)' }}
          >
            {overall.percentage >= unofficialPercent
              ? `+${overall.canBunkUnofficial} bunks`
              : `Need ${overall.classesNeededUnofficial}`}
          </div>
          <div className="stat-sub">
            {overall.percentage >= unofficialPercent
              ? `Margin before falling below ${unofficialPercent}%`
              : `Attend straight to reach ${unofficialPercent}% floor`}
          </div>
        </div>

        <div className="stat-card stat-card-official">
          <div className="stat-label">
            {targetPercent === OFFICIAL_SAFE_PERCENT
              ? 'Official Safe (>75%)'
              : `Target Goal (${targetPercent}%)`}
          </div>
          <div
            className="stat-value tabular"
            style={{
              color:
                overall.percentage < unofficialPercent
                  ? 'var(--short-text)'
                  : overall.percentage < targetPercent
                  ? 'var(--unofficial-text)'
                  : 'var(--safe-text)',
            }}
          >
            {overall.percentage >= targetPercent
              ? `+${overall.canBunk} bunks`
              : overall.classesNeeded === null
              ? 'Unreachable'
              : `Need ${overall.classesNeeded}`}
          </div>
          <div className="stat-sub">
            {overall.percentage >= targetPercent
              ? `Can skip ${overall.canBunk} more while staying ≥ ${targetPercent}%`
              : formatNeed(overall.classesNeeded, `${targetPercent}%`)}
          </div>
        </div>
      </section>

      <section className={`target-panel target-zone-${sliderZone}`}>
        <div className="target-panel-main">
          <div className="target-panel-head">
            <div className="target-title-row">
              <SlidersHorizontal size={17} className="target-icon" />
              <label htmlFor="targetSlider" className="target-title">
                Attendance Target
              </label>
            </div>

            <span className="target-readout mono" aria-live="polite">
              {targetPercent}%
            </span>
          </div>

          <div className="range-shell">
            <input
              id="targetSlider"
              type="range"
              min="50"
              max="100"
              step="1"
              value={targetPercent}
              style={{
                '--slider-fill': `${((targetPercent - 50) / 50) * 100}%`,
              }}
              onChange={(e) => setTargetPercent(Number(e.target.value))}
            />
            <div className="range-ticks mono">
              <span className="tick-start">50%</span>
              <span
                className="tick-mark"
                style={{ left: 'calc(11px + (100% - 22px) * 0.2)' }}
              >
                60% Unofficial
              </span>
              <span
                className="tick-mark"
                style={{ left: 'calc(11px + (100% - 22px) * 0.5)' }}
              >
                75% Official
              </span>
              <span className="tick-end">100%</span>
            </div>
          </div>

          <div className="target-presets-row">
            <span className="target-presets-label">Quick Presets</span>
            <div className="preset-pills" role="group" aria-label="Target presets">
              {[60, 75].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`preset-btn mono ${targetPercent === preset ? 'active' : ''}`}
                  onClick={() => setTargetPercent(preset)}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="view-switch-card" aria-label="View options">
        <div className="view-tabs" role="tablist">
          <button
            type="button"
            className={`tab-btn ${viewMode === 'cards' ? 'active' : ''}`}
            onClick={() => setViewMode('cards')}
          >
            Cards
          </button>
          <button
            type="button"
            className={`tab-btn ${viewMode === 'table' ? 'active' : ''}`}
            onClick={() => setViewMode('table')}
          >
            Table
          </button>
          {data.dailyLog && data.dailyLog.length > 0 && (
            <button
              type="button"
              className={`tab-btn ${viewMode === 'log' ? 'active' : ''}`}
              onClick={() => setViewMode('log')}
            >
              Date Log
            </button>
          )}
        </div>

        {hasAnySimulation && (
          <button
            type="button"
            className="mini-btn view-reset-btn"
            onClick={() => setSimAdjustments({})}
            title="Reset all What-If simulations"
          >
            <RotateCcw size={12} style={{ marginRight: 5, verticalAlign: 'middle' }} />
            Reset What-If
          </button>
        )}
      </section>

      {computedSubjects.length === 0 ? (
        <div className="stat-card" style={{ textAlign: 'center', padding: 40 }}>
          <CheckCircle2 size={28} style={{ margin: '0 auto 10px', color: '#94a3b8' }} />
          <strong>No attendance records found for this selection</strong>
          <p className="stat-sub">
            Try picking another Academic Year or Semester in the section above.
          </p>
        </div>
      ) : viewMode === 'cards' ? (
        <section className="subjects-grid">
          {computedSubjects.map((subj) => (
            <article className="subject-card" key={subj.code}>
              <div className="subject-top-meta">
                <span className="subject-code mono">{subj.code}</span>
                <span className={`status-pill status-${subj.status}`}>
                  {tierBadgeLabel(subj)}
                </span>
              </div>

              <div className="subject-title-block">
                <h3 className="subject-name">{subj.name}</h3>
                {hasAnyProfessor && (
                  <div className={`subject-prof ${!cleanProf(subj.professor) ? 'is-empty' : ''}`}>
                    {cleanProf(subj.professor) ? (
                      <>
                        <User size={12} />
                        <span>{cleanProf(subj.professor)}</span>
                      </>
                    ) : (
                      <span>&nbsp;</span>
                    )}
                  </div>
                )}
              </div>

              <div className="subject-metrics">
                <span className="subject-pct tabular">{subj.percentage.toFixed(2)}%</span>
                <span className="subject-fraction mono">
                  {subj.attended}/{subj.total} classes
                </span>
              </div>

              <div className="progress-track">
                <div
                  className={`progress-fill ${subj.status}`}
                  style={{ width: `${Math.min(100, subj.percentage)}%` }}
                />
                <div
                  className="target-marker unofficial-marker"
                  style={{ left: `${unofficialPercent}%` }}
                  title={`Unofficial: ${unofficialPercent}%`}
                />
                <div
                  className="target-marker"
                  style={{ left: `${targetPercent}%` }}
                  title={`Target: ${targetPercent}%`}
                />
              </div>

              <div className="bunk-insight">
                <div>
                  {subj.percentage >= targetPercent ? (
                    subj.canBunk > 0 ? (
                      targetPercent === unofficialPercent ? (
                        <>
                          You can skip up to{' '}
                          <strong style={{ color: 'var(--safe-text)' }}>{subj.canBunk}</strong>{' '}
                          {subj.canBunk === 1 ? 'class' : 'classes'} and still stay ≥{' '}
                          {targetPercent}%.
                        </>
                      ) : (
                        <>
                          You can skip{' '}
                          <strong style={{ color: 'var(--safe-text)' }}>{subj.canBunk}</strong>{' '}
                          more {subj.canBunk === 1 ? 'class' : 'classes'} for {targetPercent}% (
                          <strong>{subj.canBunkUnofficial}</strong> before {unofficialPercent}%).
                        </>
                      )
                    ) : targetPercent === unofficialPercent ? (
                      <>
                        Right on the {targetPercent}% edge — missing the next class drops you below{' '}
                        {targetPercent}%.
                      </>
                    ) : (
                      <>
                        On the {targetPercent}% edge — missing 1 drops below {targetPercent}% (
                        <strong>{subj.canBunkUnofficial}</strong>{' '}
                        {subj.canBunkUnofficial === 1 ? 'bunk' : 'bunks'} left above{' '}
                        {unofficialPercent}%).
                      </>
                    )
                  ) : subj.percentage >= unofficialPercent ? (
                    subj.classesNeeded === null ? (
                      <>
                        You can skip{' '}
                        <strong style={{ color: 'var(--unofficial-text)' }}>
                          {subj.canBunkUnofficial}
                        </strong>{' '}
                        more before {unofficialPercent}% (100% is unreachable after an absence).
                      </>
                    ) : subj.canBunkUnofficial > 0 ? (
                      <>
                        You can skip{' '}
                        <strong style={{ color: 'var(--unofficial-text)' }}>
                          {subj.canBunkUnofficial}
                        </strong>{' '}
                        more before {unofficialPercent}%, or attend{' '}
                        <strong style={{ color: 'var(--safe-text)' }}>{subj.classesNeeded}</strong>{' '}
                        straight to hit {targetPercent}%.
                      </>
                    ) : (
                      <>
                        At the {unofficialPercent}% floor — attend{' '}
                        <strong style={{ color: 'var(--safe-text)' }}>{subj.classesNeeded}</strong>{' '}
                        {subj.classesNeeded === 1 ? 'class' : 'classes'} in a row to reach{' '}
                        {targetPercent}%.
                      </>
                    )
                  ) : targetPercent === unofficialPercent || subj.classesNeeded === null ? (
                    <>
                      Attend the next{' '}
                      <strong style={{ color: 'var(--unofficial-text)' }}>
                        {subj.classesNeededUnofficial}
                      </strong>{' '}
                      {subj.classesNeededUnofficial === 1 ? 'class' : 'classes'} in a row to reach{' '}
                      {unofficialPercent}%.
                    </>
                  ) : (
                    <>
                      Attend{' '}
                      <strong style={{ color: 'var(--unofficial-text)' }}>
                        {subj.classesNeededUnofficial}
                      </strong>{' '}
                      straight for {unofficialPercent}%, or{' '}
                      <strong style={{ color: 'var(--short-text)' }}>{subj.classesNeeded}</strong>{' '}
                      straight to hit {targetPercent}%.
                    </>
                  )}
                </div>
              </div>

              <div className="whatif-row">
                <span>{subj.isSimulated ? 'Simulated' : 'What-If'}</span>
                <div className="whatif-btns">
                  {subj.isSimulated && (
                    <button
                      type="button"
                      className="mini-btn mini-icon-btn"
                      onClick={() => resetSubject(subj.code)}
                      aria-label="Reset simulation"
                      title="Reset simulation"
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => adjustSubject(subj.code, 1, 1)}
                  >
                    +Attend
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => adjustSubject(subj.code, 0, 1)}
                  >
                    +Bunk
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      ) : viewMode === 'table' ? (
        <section className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Subject</th>
                  <th>Attended</th>
                  <th>Held</th>
                  <th>Percentage</th>
                  <th>Status</th>
                  <th>{unofficialPercent}% Unofficial</th>
                  <th>{targetPercent}% Target</th>
                </tr>
              </thead>
              <tbody>
                {computedSubjects.map((s) => (
                  <tr key={s.code}>
                    <td className="mono">{s.code}</td>
                    <td>
                      <div style={{ fontWeight: 700, fontSize: 14.5 }}>{s.name}</div>
                      {cleanProf(s.professor) && (
                        <div className="table-prof">
                          <User size={11} />
                          <span>{cleanProf(s.professor)}</span>
                        </div>
                      )}
                    </td>
                    <td className="mono">{s.attended}</td>
                    <td className="mono">{s.total}</td>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {s.percentage.toFixed(2)}%
                    </td>
                    <td>
                      <span className={`status-pill status-${s.status}`}>
                        {tierBadgeLabel(s)}
                      </span>
                    </td>
                    <td>
                      {s.percentage >= unofficialPercent
                        ? `Can bunk ${s.canBunkUnofficial}`
                        : `Need ${s.classesNeededUnofficial}`}
                    </td>
                    <td>
                      {s.percentage >= targetPercent
                        ? `Can bunk ${s.canBunk}`
                        : s.classesNeeded === null
                        ? 'Unreachable'
                        : `Need ${s.classesNeeded}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>
                    <CalendarDays size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    Date
                  </th>
                  <th>Recorded Classes</th>
                </tr>
              </thead>
              <tbody>
                {data.dailyLog.map((day) => (
                  <tr key={day.date}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                      {day.date}
                    </td>
                    <td>
                      <div className="day-chips">
                        {Object.entries(day.entries).map(([code, statuses]) => (
                          <span className="day-chip mono" key={code}>
                            <span>{code}</span>
                            {statuses.map((st, idx) => (
                              <strong
                                key={idx}
                                className={st === 'P' ? 'badge-p' : 'badge-a'}
                              >
                                {st}
                              </strong>
                            ))}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
