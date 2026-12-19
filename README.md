# Gitarrenstimmer

Ein schlanker Gitarrenstimmer als Progressive Web App (PWA) für die Standardstimmung **E A D G H e**.
Läuft direkt im Browser, lässt sich auf Handy und Desktop installieren und funktioniert nach dem ersten Aufruf auch offline.

## Funktionen

- Tonhöhenerkennung über das Mikrofon (McLeod Pitch Method, selbst implementiert)
- Automatische Saitenerkennung oder feste Auswahl einer Saite
- Zeigerinstrument mit Abweichung in Cent und Frequenz in Hz
- Referenzton für jede Saite
- Einstellbarer Kammerton (430 bis 450 Hz)
- Bildschirm bleibt beim Stimmen an (Screen Wake Lock, wo unterstützt)
- Offline-fähig dank Service Worker

## Technik

Reines HTML, CSS und JavaScript (ES-Module) ohne Build-Schritt und **ohne Laufzeit-Abhängigkeiten**.
Verwendet werden nur Browser-Standards: Web Audio API, `getUserMedia`, Service Worker und Web App Manifest.

```
index.html             Oberfläche
css/style.css          Gestaltung
js/app.js              Audio, Anzeige, Bedienung
js/pitch.js            Tonhöhenerkennung (reine Funktion, testbar)
js/tuning.js           Standardstimmung, Noten- und Cent-Berechnung
sw.js                  Service Worker (Offline-Cache)
manifest.webmanifest   PWA-Manifest
tests/                 Unit-Tests (node:test)
```

## Lokal starten

Mikrofonzugriff braucht `https` oder `localhost`:

```sh
./run-local.sh        # Port 8080, öffnet den Browser
./run-local.sh 3000   # anderer Port
```

## Tests

Benötigt Node.js 20 oder neuer, keine Installation nötig:

```sh
npm test
```

## Neue Version veröffentlichen

Nach Änderungen an gecachten Dateien die Konstante `CACHE` in `sw.js` hochzählen, damit installierte Apps die neue Version laden.

## Lizenz

[MIT](LICENSE) © 2026 Ingo von Otte
