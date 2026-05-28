#!/usr/bin/env bash
set -euo pipefail
PORT="${1:-4178}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"
if lsof -i ":$PORT" >/dev/null 2>&1; then
  echo "Port $PORT ist belegt — Server läuft vermutlich schon."
  echo "Öffnen: http://127.0.0.1:$PORT/"
  echo "Alternativ anderen Port: ./scripts/serve.sh 4179"
  exit 0
fi
echo "Talent Hunter Preview: http://127.0.0.1:$PORT/"
python3 -m http.server "$PORT"
