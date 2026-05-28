# Talent Hunter

Recruitment intelligence dashboard (demo client: DC United).

## Run locally

```bash
cd "/Users/aiagents/Downloads/daten fussball/dc-united-mvp"
python3 -m http.server 4178
```

Open: http://127.0.0.1:4178/

## Deploy (GitHub + Netlify)

See [DEPLOY.md](./DEPLOY.md).

## Rebuild data

```bash
cd "/Users/aiagents/Downloads/daten fussball"
python3 dc-united-mvp/scripts/build_candidate_data.py
```

The app loads `data/app-data.json.gz` in production; the build script also writes the full `app-data.json` locally (gitignored).

The generated index keeps:

- `157` original source fields per loaded candidate in `rawProfile`, aligned to `dataColumns`.
- all available numeric metrics in `allMetrics`.
- `26` DC United reference players for player-twin search.
- precomputed lower-league twins for each DC reference player.

## Scoring

- `Role Fit Score`: pure metric fit for the selected role.
- `Similarity Score`: twin-mode distance to the selected DC United reference player.
- `Upgrade Score`: where the candidate outperforms the DC reference profile.
- `Translation / Market Score`: league level, minutes reliability, age, market value, contract and sample risk.
- `Overall Talent Hunter Fit Score`: adjustable mix of role fit/twin fit and translation score.

Lower league penalties affect `Translation / Market Score`, not the pure metric fit.
