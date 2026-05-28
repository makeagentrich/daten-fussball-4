# Codex Scouting Platform — Deploy (Netlify)

## Datenmodell (Static, kein Backend)

| Datei | Inhalt | Größe (ca.) |
|-------|--------|-------------|
| `data/app-meta.json.gz` | Benchmarks, Rankings, Client, Rollen | ~200 KB |
| `data/players-index.json.gz` | Alle eligible Spieler (Suche/Filter) | ~1 MB |
| `data/shard-manifest.json.gz` | Shard-Index | ~4 KB |
| `data/shards/*.json.gz` | Volle Profile pro Land/Liga | ~2.5 MB gesamt |
| `data/app-data.json.gz` | Legacy-Hinweis (`useShards: true`) | ~4 KB |

## Pipeline (lokal, vor Deploy)

Vom Repo-Root (`daten fussball/`):

```bash
pip install -r requirements.txt
python3 -m engine.pipeline --client dc_united
```

Optional mit Excel-Konsolidierung:

```bash
python3 -m engine.pipeline --client dc_united --consolidate
```

Output landet in `dc-united-mvp/data/`.

## Lokal testen

```bash
cd dc-united-mvp
./scripts/serve.sh
# oder: python3 -m http.server 4178
```

Öffnen: `http://localhost:4178` — **ES-Module** brauchen einen HTTP-Server (kein `file://`).

Lade-Reihenfolge: Meta → Index (~1 s) → UI interaktiv; Shards on-demand beim Profil.

## Netlify

- **Publish directory:** `dc-united-mvp` (Repo-Root = dieser Ordner bei `talent-hunter`)
- `netlify.toml` setzt Cache-Header für `.gz` und Shards
- Nach Pipeline: `git add data/` und push → Netlify baut neu

```bash
cd dc-united-mvp
git add data/ app.js index.html styles.css js/ netlify.toml DEPLOY.md
git commit -m "Codex Scouting: shards, index, full UI"
git push origin main
```

Bei „Data load failed“: Browser-Cache leeren oder Netlify **Clear cache and deploy**.

## Module (UI)

- `js/data-loader.js` — `loadMeta`, `loadIndex`, `loadShard`
- `js/scoring.js` — Overall-Gewichte
- `js/checklist.js` — Validation §9
- `js/decision.js` — Decision Board §10
- `js/alternatives.js` — ähnliche Spieler
- `js/reports.js` — DE/NL/EN HTML-Export
