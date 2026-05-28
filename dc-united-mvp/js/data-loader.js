/** @typedef {{ id: string, player: string, team: string, country: string, league: string, leagueKey: string, normalizedPosition: string, age?: number, minutes?: number, marketValue?: number, roleFitScore?: number, leagueAdjustedScore?: number, jtaClubFitScore?: number, feasibilityScore?: number, feasibilityBand?: string, overallFitScore?: number }} IndexPlayer */

export async function loadGzipJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  if (typeof DecompressionStream === "undefined" || !response.body) {
    throw new Error("Browser cannot decompress gzip (DecompressionStream missing)");
  }
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

const shardCache = new Map();

export function shardId(country, leagueKey) {
  const raw = `${country}_${leagueKey}`.toUpperCase();
  return raw.replace(/[^0-9A-Z]+/g, "_").replace(/^_|_$/g, "").slice(0, 120) || "UNKNOWN";
}

export async function loadMeta() {
  return loadGzipJson("./data/app-meta.json.gz");
}

export async function loadIndex() {
  return loadGzipJson("./data/players-index.json.gz");
}

export async function loadManifest() {
  return loadGzipJson("./data/shard-manifest.json.gz");
}

export async function loadShard(country, leagueKey) {
  const id = shardId(country, leagueKey);
  if (shardCache.has(id)) return shardCache.get(id);
  const path = `./data/shards/${id}.json.gz`;
  const data = await loadGzipJson(path);
  shardCache.set(id, data);
  return data;
}

export async function loadPlayerProfile(indexRow) {
  const shard = await loadShard(indexRow.country, indexRow.leagueKey);
  const profile = (shard.players || []).find((p) => p.id === indexRow.id);
  return profile ? { ...indexRow, ...profile } : indexRow;
}
