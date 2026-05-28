const DEFAULT_WEIGHTS = {
  roleFit: 0.5,
  leagueAdjusted: 0.25,
  jtaClubFit: 0.15,
  feasibility: 0.1,
};

export function overallFromParts(parts, weights = DEFAULT_WEIGHTS) {
  const role = Number(parts.roleFitScore) || 0;
  const league = Number(parts.leagueAdjustedScore) || 0;
  const jta = Number(parts.jtaClubFitScore) || 0;
  const feas = Number(parts.feasibilityScore) || 0;
  const score =
    role * weights.roleFit +
    league * weights.leagueAdjusted +
    jta * weights.jtaClubFit +
    feas * weights.feasibility;
  return Math.round(score * 10) / 10;
}

/** Rough client-side role fit from index metric percentiles when shard not loaded */
export function estimateRoleFit(indexRow, role) {
  if (!role?.key_metrics?.length) return indexRow.roleFitScore;
  return indexRow.roleFitScore;
}

export function applyClientWeights(player, weights) {
  return {
    ...player,
    overallFitScore: overallFromParts(player, weights),
  };
}
