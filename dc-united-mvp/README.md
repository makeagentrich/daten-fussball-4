# Talent Hunter

Generisches Scouting-Dashboard nach der Entwickler-Spezifikation (Benchmarks, Top5-Vergleich, JTA-Club-Fit, Rankings). **DC United** ist die Demo-Client-Konfiguration.

## Pipeline

```bash
cd "/Users/aiagents/Downloads/daten fussball"
pip3 install -r requirements.txt
python3 -m engine.pipeline --client dc_united
```

Optional: Excel-Konsolidierung neu ausführen:

```bash
python3 -m engine.pipeline --client dc_united --consolidate
```

UI-Daten:

```bash
python3 dc-united-mvp/scripts/build_app_data.py
```

## Lokal starten

```bash
cd dc-united-mvp
python3 -m http.server 4178
```

http://127.0.0.1:4178/

## Outputs

| Pfad | Inhalt |
|------|--------|
| `outputs/engine/scored_players.json` | Bewertete Spieler |
| `outputs/engine/benchmarks.json` | Liga/Position Median P75 P90 |
| `outputs/benchmarks/*.xlsx` | Country Position Median Workbooks |
| `outputs/rankings/*.xlsx` | Shortlist-Exporte |
| `data/league_ratings/league_ratings.json` | Liga-Stärke-Matrix |
| `dc-united-mvp/data/app-data.json.gz` | UI-Payload für Netlify |

## Architektur

- `engine/` — Python-Kern (Import-Metadaten, Benchmarks, Scoring, JTA, Rankings)
- `data/clients/dc_united.yaml` — Demo-Client
- `tools/consolidate_football_excels.py` — Wyscout-Excel → Master-Datei

Das System liefert **Data Triggers**, keine Transferentscheidungen. Validierung über Video, Live-Scouting und Checklist in der UI.
