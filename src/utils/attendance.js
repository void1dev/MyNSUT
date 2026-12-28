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
    return { canBunk: 0, classesNeeded: null };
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

export function computeBunkStats(
  attended,
  total,
  targetPercent = OFFICIAL_SAFE_PERCENT,
  unofficialPercent = UNOFFICIAL_SAFE_PERCENT
) {
  const safeAttended = Math.max(0, Number(attended) || 0);
  const safeTotal = Math.max(0, Number(total) || 0);
  const target = Math.min(100, Math.max(50, Number(targetPercent) || OFFICIAL_SAFE_PERCENT));
  const unofficial = Math.max(1, Number(unofficialPercent) || UNOFFICIAL_SAFE_PERCENT);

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

  const targetMargin = calcMarginForTarget(safeAttended, safeTotal, target);
  const unofficialMargin = calcMarginForTarget(safeAttended, safeTotal, unofficial);

  // Progress bar & badge tiers: > 75% Green (Official Safe), 60-75% Orange (Unofficial Safe), < 60% Red (Short)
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
    canBunk: targetMargin.canBunk,
    classesNeeded: targetMargin.classesNeeded,
    canBunkUnofficial: unofficialMargin.canBunk,
    classesNeededUnofficial: unofficialMargin.classesNeeded,
  };
}
