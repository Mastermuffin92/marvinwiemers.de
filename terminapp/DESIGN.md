# DESIGN.md Termin-App

Gilt für alle Seiten. Änderungen am Aussehen richten sich hiernach, nicht nach Gefühl.

## Gefühl
Persönlich, ruhig, verlässlich, warm. Wie eine handgeschriebene Terminkarte in einem guten Magazin – nicht wie ein SaaS-Werkzeug.
Kern-Loop Kunde: Link öffnen → Tag tippen → Uhrzeit tippen → Name/E-Mail → „Verbindlich buchen“ (4 Tipps bis zum Ergebnis).

## Farben (CSS-Variablen in `src/app/globals.css`)
| Variable | Wert | Job |
|---|---|---|
| `--bg` | `#f6f4ee` | Papier, Seitengrund |
| `--surface` | `#fdfcf8` | Karten, Eingabefelder |
| `--text` | `#1b1917` | Text (15,9:1) |
| `--text-muted` | `#6b655c` | Nebentext (5,2:1) |
| `--border` | `#e2ddd2` | alle Linien, 1 px |
| `--accent` | `#b24c31` | NUR Hauptaktion eines Screens + gewählter Zustand (5,3:1 mit Weiß) |
| `--accent-soft` | `#f3e4dc` | Hintergrund gewählter/bestätigter Dinge |
| `--danger` | `#9b3b2a` | Absagen, Fehler (gedämpft) |
| `--success` | `#3f6b4e` | „ok“, Bestätigung (gedämpft) |

Nie reines `#fff`/`#000` als Fläche. Links im Fließtext in `--text` mit Unterstrich, nicht in Akzentfarbe.

## Schrift
- Display: **Fraunces** (variabel, lokal über `@fontsource-variable/fraunces`) – Titel, Datumszahlen, große Uhrzeit. Gewicht 600, `opsz` automatisch.
- Text: **Source Sans 3** (variabel, lokal) – alles andere. Zeilenhöhe 1.55. Gewichte 400 und 700, nichts dazwischen.
- Mono: **JetBrains Mono** (lokal) – nur Codes, Adressen, Passwörter.
- Skala: 13 / 15 / 17 / 21 / 26 / 34 / 44 px. Kunden-Titel 34 (mobil 30), Admin-H1 30, Body 16 (Kunde) / 15 (Admin).
- Verboten: Inter, Roboto, Arial, Open Sans, Lato, System-Schrift.

## Fläche
- 8er-Raster (8/16/24/32/48).
- Ein Radius: **6 px** (Knöpfe, Felder, Karten). Ausnahmen: Pillen/Schalter rund.
- Flach: 1-px-Linien, keine Schatten.
- Höchstens 2 Ebenen (Seite → Karte). Keine Karte in Karte; innen trennen Linien.
- Kundenseiten: keine umschließende Karte – der Inhalt steht direkt auf dem Papier, max. 520 px breit.

## Motion
- Ein Lade-Moment: Kundenseite blendet Kopf und Inhalt gestaffelt ein (300–400 ms).
- Feedback 150–200 ms (Farbwechsel, keine Scale-Hover).
- `prefers-reduced-motion`: alles aus.

## Zustände (jeder Screen)
Laden = Skeleton in `--border`, leer = 1 Satz was + warum + 1 Knopf, Fehler = freundlich + nächster Schritt, gefüllt, übervoll (Listen scrollen in sich, Tagesleiste wischt).

## Verboten
Lila/Teal-Verläufe, 3-Spalten-Hero, Emoji-Icons, blinkende Punkte, farbige Deko-Balken an Karten, gemischte Icon-Sets, Floskeln, Akzentfarbe auf Nebenaktionen.

## Bildwelt
Kein Bildgenerator → Pfad B: Typografie ist die Identität. Keine Stockbilder, keine Illustrationen.
