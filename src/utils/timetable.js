/**
 * Parse a slot label like "09:00-10:00", "2:00-3:00", "14:00 - 15:00", or "9:30 AM - 10:30 AM"
 * into { startMinutes, endMinutes } from midnight (college hours 07:30-19:30).
 */
export function parseSlotTimeRange(slotStr) {
  const m = String(slotStr || '').match(
    /(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*[-–—to]+\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?/i
  );
  if (!m) return null;

  const toMinutes = (hRaw, minRaw, meridiem) => {
    let h = parseInt(hRaw, 10);
    const min = parseInt(minRaw, 10);
    if (meridiem) {
      const mer = meridiem.toLowerCase();
      if (mer === 'pm' && h < 12) h += 12;
      if (mer === 'am' && h === 12) h = 0;
    } else if (h >= 1 && h <= 7) {
      // College classes 1:00..7:00 without AM/PM are afternoon (13:00..19:00)
      h += 12;
    }
    return h * 60 + min;
  };

  let startMinutes = toMinutes(m[1], m[2], m[3]);
  let endMinutes = toMinutes(m[4], m[5], m[6] || m[3]);

  if (endMinutes <= startMinutes && endMinutes < 12 * 60) {
    endMinutes += 12 * 60;
  }

  return { startMinutes, endMinutes };
}

export function formatMinutesRemaining(mins) {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

/**
 * Given a day's slot array and current time (minutes since midnight),
 * annotate each non-empty slot with status: 'completed' | 'ongoing' | 'upcoming'
 * plus isNextUp, progressPct, and countdown label.
 * Adjacent identical lab slots (e.g. 15:00-16:00 + 16:00-17:00) can optionally be merged.
 */
export function buildDayTimeline(daySlots = [], nowMinutes = null, isToday = false) {
  // Merge consecutive identical lab/class slots into unified time blocks
  const merged = [];
  for (const s of daySlots) {
    if (!s.entries || s.entries.length === 0) continue;
    const range = parseSlotTimeRange(s.slot);
    const key = s.entries.map((e) => `${e.code}|${e.type}|${e.room}`).join(';;');
    const prev = merged[merged.length - 1];

    if (
      prev &&
      prev.key === key &&
      prev.range &&
      range &&
      Math.abs(prev.range.endMinutes - range.startMinutes) <= 5
    ) {
      const startLabel = prev.slot.split(/[-–—]/)[0].trim();
      const endLabel = s.slot.split(/[-–—]/).pop().trim();
      prev.slot = `${startLabel}-${endLabel}`;
      prev.range = { startMinutes: prev.range.startMinutes, endMinutes: range.endMinutes };
      prev.spanHours += 1;
    } else {
      merged.push({
        slot: s.slot,
        entries: s.entries,
        range,
        key,
        spanHours: 1,
      });
    }
  }

  let foundNextUp = false;

  return merged.map((item) => {
    if (!isToday || nowMinutes === null || !item.range) {
      return {
        ...item,
        status: 'scheduled',
        isNextUp: false,
        progressPct: 0,
        statusNote: item.spanHours > 1 ? `${item.spanHours} hr session` : '',
      };
    }

    const { startMinutes, endMinutes } = item.range;
    if (nowMinutes >= endMinutes) {
      return {
        ...item,
        status: 'completed',
        isNextUp: false,
        progressPct: 100,
        statusNote: 'Completed',
      };
    }

    if (nowMinutes >= startMinutes && nowMinutes < endMinutes) {
      const totalDur = Math.max(1, endMinutes - startMinutes);
      const elapsed = nowMinutes - startMinutes;
      const progressPct = Math.min(100, Math.max(0, Math.round((elapsed / totalDur) * 100)));
      return {
        ...item,
        status: 'ongoing',
        isNextUp: false,
        progressPct,
        statusNote: `${formatMinutesRemaining(endMinutes - nowMinutes)} left`,
      };
    }

    const isNextUp = !foundNextUp;
    foundNextUp = true;
    return {
      ...item,
      status: 'upcoming',
      isNextUp,
      progressPct: 0,
      statusNote: `Starts in ${formatMinutesRemaining(startMinutes - nowMinutes)}`,
    };
  });
}
