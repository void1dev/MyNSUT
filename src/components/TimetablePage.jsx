import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MapPin,
  Radio,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { buildDayTimeline } from '../utils/timetable.js';

export function TimetablePage({
  data,
  timetableLoading,
  onReloadTimetable,
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30 * 1000);
    return () => clearInterval(id);
  }, []);

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayName = dayNames[now.getDay()];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const timetable = data.timetable || { days: [], slots: [], grid: {} };
  const [selectedDay, setSelectedDay] = useState(() => {
    if (timetable.days?.includes(todayName)) return todayName;
    return timetable.days?.[0] || 'Monday';
  });

  const activeDay =
    selectedDay === 'ALL'
      ? 'ALL'
      : timetable.days?.includes(selectedDay)
      ? selectedDay
      : timetable.days?.[0] || 'Monday';

  const subjectNameLookup = useMemo(() => {
    return Object.fromEntries((data.subjects || []).map((s) => [s.code, s.name]));
  }, [data.subjects]);

  const todayTimeline = useMemo(() => {
    const todaySlots = timetable.grid?.[todayName] || [];
    return buildDayTimeline(todaySlots, nowMinutes, true);
  }, [timetable.grid, todayName, nowMinutes]);

  const activeDayTimeline = useMemo(() => {
    if (activeDay === 'ALL') return [];
    const slotsForDay = timetable.grid?.[activeDay] || [];
    return buildDayTimeline(slotsForDay, nowMinutes, activeDay === todayName);
  }, [timetable.grid, activeDay, todayName, nowMinutes]);

  const ongoingItem = todayTimeline.find((i) => i.status === 'ongoing') || null;
  const nextUpItem = todayTimeline.find((i) => i.isNextUp) || null;
  const completedCount = todayTimeline.filter((i) => i.status === 'completed').length;
  const remainingCount = todayTimeline.filter((i) => i.status === 'upcoming').length;
  const hasClassesToday = todayTimeline.length > 0;
  const allDoneToday = hasClassesToday && !ongoingItem && !nextUpItem && completedCount === todayTimeline.length;

  const nextDayInfo = useMemo(() => {
    const startIdx = now.getDay();
    for (let offset = 1; offset <= 7; offset += 1) {
      const candidateDay = dayNames[(startIdx + offset) % 7];
      const daySlots = timetable.grid?.[candidateDay] || [];
      const tl = buildDayTimeline(daySlots, null, false);
      if (tl.length > 0) {
        return {
          day: candidateDay,
          isTomorrow: offset === 1,
          firstItem: tl[0],
          totalClasses: tl.length,
        };
      }
    }
    return null;
  }, [timetable.grid, now]);

  const formattedTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="timetable-page">
      {/* Live Today Summary Strip */}
      <section className="summary-grid tt-summary-grid">
        <div className={`stat-card ${ongoingItem ? 'tt-card-live' : ''}`}>
          <div className="stat-label">
            <span className="tt-label-inline">
              {ongoingItem && <span className="live-pulse-dot" />}
              {ongoingItem ? 'Live Now' : 'Right Now'} • {formattedTime}
            </span>
          </div>
          {ongoingItem ? (
            <>
              <div className="tt-hero-class">
                {subjectNameLookup[ongoingItem.entries[0]?.code] ||
                  ongoingItem.entries[0]?.name}
              </div>
              <div className="stat-sub">
                <span className="mono">{ongoingItem.entries[0]?.code}</span>
                {ongoingItem.entries[0]?.room ? ` • ${ongoingItem.entries[0].room}` : ''} •{' '}
                <strong>{ongoingItem.statusNote}</strong>
              </div>
            </>
          ) : allDoneToday ? (
            <>
              <div className="tt-hero-class" style={{ color: 'var(--safe-text)' }}>
                Done for Today
              </div>
              <div className="stat-sub">
                All {todayTimeline.length} {todayTimeline.length === 1 ? 'session' : 'sessions'} completed
              </div>
            </>
          ) : hasClassesToday && nextUpItem ? (
            <>
              <div className="tt-hero-class" style={{ color: 'var(--text-secondary)' }}>
                {completedCount === 0 ? 'Free Morning' : 'On a Break'}
              </div>
              <div className="stat-sub">
                {completedCount === 0
                  ? `First class starts at ${nextUpItem.slot.split('-')[0]}`
                  : `Free until ${nextUpItem.slot.split('-')[0]}`}
              </div>
            </>
          ) : (
            <>
              <div className="tt-hero-class" style={{ color: 'var(--text-secondary)' }}>
                Day Off
              </div>
              <div className="stat-sub">No classes or labs scheduled today</div>
            </>
          )}
        </div>

        <div className="stat-card">
          <div className="stat-label">
            {nextUpItem
              ? 'Up Next'
              : ongoingItem
              ? 'After This'
              : nextDayInfo
              ? nextDayInfo.isTomorrow
                ? `Tomorrow (${nextDayInfo.day.slice(0, 3)})`
                : `Next (${nextDayInfo.day.slice(0, 3)})`
              : 'Up Next'}
          </div>
          {nextUpItem ? (
            <>
              <div className="tt-hero-class">
                {subjectNameLookup[nextUpItem.entries[0]?.code] ||
                  nextUpItem.entries[0]?.name}
              </div>
              <div className="stat-sub">
                <span className="mono">{nextUpItem.slot}</span>
                {nextUpItem.entries[0]?.room ? ` • ${nextUpItem.entries[0].room}` : ''} •{' '}
                <strong style={{ color: 'var(--unofficial-text)' }}>
                  {nextUpItem.statusNote}
                </strong>
              </div>
            </>
          ) : ongoingItem ? (
            <>
              <div className="tt-hero-class" style={{ color: 'var(--safe-text)' }}>
                Last Session Today
              </div>
              <div className="stat-sub">
                {nextDayInfo
                  ? `Next: ${nextDayInfo.isTomorrow ? 'Tomorrow' : nextDayInfo.day.slice(0, 3)} at ${nextDayInfo.firstItem.slot.split('-')[0]}`
                  : 'You’re free once this wraps up'}
              </div>
            </>
          ) : nextDayInfo ? (
            <>
              <div className="tt-hero-class">
                {subjectNameLookup[nextDayInfo.firstItem.entries[0]?.code] ||
                  nextDayInfo.firstItem.entries[0]?.name}
              </div>
              <div className="stat-sub">
                <span className="mono">{nextDayInfo.firstItem.slot}</span>
                {nextDayInfo.firstItem.entries[0]?.room
                  ? ` • ${nextDayInfo.firstItem.entries[0].room}`
                  : ''}{' '}
                • {nextDayInfo.totalClasses} scheduled
              </div>
            </>
          ) : (
            <>
              <div className="tt-hero-class" style={{ color: 'var(--text-secondary)' }}>
                Schedule Clear
              </div>
              <div className="stat-sub">Check weekly schedule below</div>
            </>
          )}
        </div>

        <div className="stat-card">
          <div className="stat-label">Today ({todayName.slice(0, 3)})</div>
          {hasClassesToday ? (
            <>
              <div
                className="stat-value tabular"
                style={allDoneToday ? { color: 'var(--safe-text)' } : undefined}
              >
                {completedCount} / {todayTimeline.length}
              </div>
              <div className="stat-sub">
                {allDoneToday
                  ? '100% done • All sessions wrapped'
                  : `${completedCount} done • ${ongoingItem ? '1 live • ' : ''}${remainingCount} left`}
              </div>
            </>
          ) : (
            <>
              <div className="stat-value" style={{ fontSize: 22, color: 'var(--text-secondary)' }}>
                Rest Day
              </div>
              <div className="stat-sub">
                {nextDayInfo
                  ? `${nextDayInfo.totalClasses} classes on ${nextDayInfo.day.slice(0, 3)}`
                  : 'No classes scheduled'}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Main Timeline Card */}
      <section className="table-card timetable-panel">
        <div className="history-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16 }}>Weekly Class &amp; Lab Timeline</strong>
              {data.timetableDemo && (
                <span className="demo-pill">
                  <Sparkles size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                  Sample Schedule
                </span>
              )}
            </div>
            <p className="stat-sub" style={{ margin: '4px 0 0' }}>
              {data.timetableDemo && !data.demo
                ? 'IMS has no active timetable for this upcoming term yet — showing a sample schedule using your courses.'
                : 'Live timeline of completed, ongoing, and upcoming lectures & labs.'}
            </p>
          </div>

          {!data.demo && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onReloadTimetable}
              disabled={timetableLoading}
            >
              <RefreshCw size={14} className={timetableLoading ? 'spin' : ''} />
              {timetableLoading ? 'Syncing…' : 'Sync from IMS'}
            </button>
          )}
        </div>

        <div className="tt-day-pills">
          {timetable.days.map((day) => {
            const isToday = day === todayName;
            return (
              <button
                key={day}
                type="button"
                className={`preset-btn ${activeDay === day ? 'active' : ''}`}
                onClick={() => setSelectedDay(day)}
              >
                {day.slice(0, 3)}
                {isToday && <span className="today-dot" title="Today" />}
              </button>
            );
          })}
          <button
            type="button"
            className={`preset-btn ${activeDay === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedDay('ALL')}
          >
            Full Week
          </button>
        </div>

        {activeDay === 'ALL' ? (
          <div className="table-scroll">
            <table className="data-table timetable-grid-table">
              <thead>
                <tr>
                  <th>Day</th>
                  {timetable.slots.map((slot) => (
                    <th key={slot} className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {slot}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {timetable.days.map((day) => (
                  <tr key={day}>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {day.slice(0, 3)}
                      {day === todayName && <span className="today-badge">Today</span>}
                    </td>
                    {(timetable.grid[day] || []).map((cell, idx) => (
                      <td key={idx} className="tt-grid-cell">
                        {cell.entries.length === 0 ? (
                          <span style={{ color: 'var(--text-dim)' }}>—</span>
                        ) : (
                          cell.entries.map((entry, eIdx) => (
                            <div key={eIdx} className="tt-mini-item">
                              {entry.code && <span className="tt-code mono">{entry.code}</span>}
                              <span className="tt-mini-name">
                                {subjectNameLookup[entry.code] || entry.name}
                              </span>
                              {entry.room && <span className="tt-mini-room">{entry.room}</span>}
                            </div>
                          ))
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeDayTimeline.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center' }}>
            <Clock size={26} style={{ margin: '0 auto 10px', color: 'var(--text-muted)' }} />
            <strong>No classes scheduled for {activeDay}</strong>
          </div>
        ) : (
          <div className="tt-timeline">
            {activeDayTimeline.map((item, idx) => (
              <div
                key={`${item.slot}-${idx}`}
                className={`tt-timeline-item tt-state-${item.status}`}
              >
                <div className="tt-timeline-rail" aria-hidden="true">
                  <span className={`tt-rail-node tt-node-${item.status}`}>
                    {item.status === 'completed' ? (
                      <CheckCircle2 size={14} />
                    ) : item.status === 'ongoing' ? (
                      <Radio size={13} />
                    ) : (
                      <Clock size={13} />
                    )}
                  </span>
                  {idx < activeDayTimeline.length - 1 && <span className="tt-rail-line" />}
                </div>

                <div className="tt-timeline-card">
                  <div className="tt-card-top">
                    <div className="tt-time-group">
                      <span className="tt-slot-time mono">{item.slot}</span>
                      {item.spanHours > 1 && (
                        <span className="tt-span-pill mono">{item.spanHours}h</span>
                      )}
                    </div>

                    <span className={`tt-state-badge tt-badge-${item.status}`}>
                      {item.status === 'ongoing'
                        ? `Live • ${item.statusNote}`
                        : item.isNextUp
                        ? `Next Up • ${item.statusNote}`
                        : item.status === 'completed'
                        ? 'Done'
                        : item.statusNote || 'Scheduled'}
                    </span>
                  </div>

                  {item.entries.map((entry, eIdx) => (
                    <div key={eIdx} className="tt-entry-row">
                      <div>
                        <div className="tt-entry-top">
                          {entry.code && (
                            <span className="subject-code mono" style={{ marginBottom: 0 }}>
                              {entry.code}
                            </span>
                          )}
                          {entry.type && (
                            <span
                              className={`tt-type-pill ${
                                entry.type === 'Lab'
                                  ? 'tt-type-lab'
                                  : entry.type === 'Tutorial'
                                  ? 'tt-type-tut'
                                  : 'tt-type-lec'
                              }`}
                            >
                              {entry.type}
                            </span>
                          )}
                        </div>
                        <div className="tt-entry-name">
                          {subjectNameLookup[entry.code] || entry.name}
                        </div>
                      </div>

                      {entry.room && (
                        <div className="tt-room-pill">
                          <MapPin size={13} />
                          <span>{entry.room}</span>
                        </div>
                      )}
                    </div>
                  ))}

                  {item.status === 'ongoing' && (
                    <div className="tt-live-bar">
                      <div
                        className="tt-live-fill"
                        style={{ width: `${item.progressPct}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
