export function findAlternatives(target, pool, limit = 5) {
  const samePos = pool.filter(
    (p) => p.id !== target.id && p.normalizedPosition === target.normalizedPosition
  );
  const scored = samePos.map((p) => ({
    player: p,
    distance: metricDistance(target, p),
  }));
  scored.sort((a, b) => {
    if (a.distance !== b.distance) return a.distance - b.distance;
    return (b.player.overallFitScore || 0) - (a.player.overallFitScore || 0);
  });
  return scored.slice(0, limit).map((row) => row.player);
}

function metricDistance(a, b) {
  const keys = ["roleFitScore", "leagueAdjustedScore", "jtaClubFitScore", "overallFitScore"];
  let sum = 0;
  keys.forEach((k) => {
    const da = Number(a[k]) || 0;
    const db = Number(b[k]) || 0;
    sum += (da - db) ** 2;
  });
  return Math.sqrt(sum);
}
