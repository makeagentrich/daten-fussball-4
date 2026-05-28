# Deploy: GitHub + Netlify

## 1. Repository auf GitHub

Im Ordner `dc-united-mvp`:

```bash
cd "/Users/aiagents/Downloads/daten fussball/dc-united-mvp"
git init
git add .
git commit -m "Talent Hunter dashboard for Netlify"
```

Auf [github.com/new](https://github.com/new) ein **leeres** Repository anlegen (z. B. `talent-hunter`), ohne README.

Dann verbinden und pushen:

```bash
git branch -M main
git remote add origin https://github.com/DEIN_USER/talent-hunter.git
git push -u origin main
```

`DEIN_USER` durch deinen GitHub-Benutzernamen ersetzen.

## 2. Netlify

1. [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import an existing project**
2. **GitHub** verbinden und das Repository wählen
3. Build-Einstellungen (Netlify liest auch `netlify.toml`):

| Feld | Wert |
|------|------|
| Branch | `main` |
| Build command | *(leer lassen)* |
| Publish directory | `.` |

4. **Deploy site**

Die App lädt `data/app-data.json.gz` (~10 MB). Die unkomprimierte `app-data.json` liegt nur lokal und ist in `.gitignore`.

## 3. Daten neu erzeugen (optional)

Lokal aus den Excel-Dateien im übergeordneten Projekt:

```bash
cd "/Users/aiagents/Downloads/daten fussball"
python3 dc-united-mvp/scripts/build_candidate_data.py
```

Danach `app-data.json.gz` committen und pushen; Netlify baut automatisch neu.

## Lokale Vorschau

```bash
cd "/Users/aiagents/Downloads/daten fussball/dc-united-mvp"
python3 -m http.server 4178
```

Öffnen: http://127.0.0.1:4178/
