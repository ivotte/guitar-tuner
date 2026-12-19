#!/usr/bin/env sh
# Startet einen lokalen Webserver zum Testen des Gitarrenstimmers.
# Aufruf: ./run-local.sh [PORT]   (Standard: 8080)
# Mikrofonzugriff funktioniert nur über http://localhost oder https.
set -e
PORT="${1:-8080}"
cd "$(dirname "$0")"
URL="http://localhost:$PORT/"

if command -v python3 >/dev/null 2>&1; then
  SERVER="python3 -m http.server $PORT --bind 127.0.0.1"
elif command -v npx >/dev/null 2>&1; then
  SERVER="npx --yes http-server -p $PORT -a 127.0.0.1 -c-1"
else
  echo "Fehler: python3 oder Node.js (npx) wird benötigt." >&2
  exit 1
fi

echo "Gitarrenstimmer läuft unter $URL  (beenden mit Strg+C)"
# Browser nach kurzer Wartezeit öffnen (macOS: open, Linux: xdg-open)
( sleep 1
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
  fi ) &
exec $SERVER
