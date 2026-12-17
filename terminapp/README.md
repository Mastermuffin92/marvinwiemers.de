# Termin-App

Eigene Terminbuchung: Du gibst Zeiten frei, Kunden buchen über persönliche Links,
vor und nach jedem Termin wird Pufferzeit für dich geblockt.

**Stand: Stufe 1** (siehe `../terminapp-mockup/PLAN.md`)

| Funktion | Stand |
|---|---|
| Login für dich (E-Mail + Passwort, Sitzung 30 Tage, Schutz gegen Durchprobieren) | ✓ |
| Terminarten: Dauer, Raster, Puffer davor/danach, Mindestvorlauf, max. Tage voraus, Ort, Hinweis, Farbe | ✓ |
| Zugang „nur privater Link“ – **ohne** öffentliche Adresse, die man erraten könnte | ✓ |
| Zugang „öffentlich“ unter `/t/<name>` | ✓ |
| Private Links mit Name, Nutzungslimit, Ablaufdatum, Zurückziehen, Kopieren | ✓ |
| Wochenplan mit mehreren Zeiträumen pro Tag, Zeitzone | ✓ |
| Buchungsseite für Kunden, Bestätigungsseite, Kalenderdatei (.ics) | ✓ |
| Buchungsliste (kommend / vergangen / abgesagt), Absagen | ✓ |
| Doppelbuchungen unmöglich – auch bei gleichzeitigen Anfragen (Datenbank-Regel) | ✓ |
| E-Mails, Erinnerungen, Kunden sagen selbst ab | Stufe 2 |
| Andere Kalender auslesen (Google, iCloud, Outlook, .ics) | Stufe 3 |
| Codes pro Kunde, Blocker, freie Tage, Push | Stufe 4 |
| Mehrere Gastgeber | Stufe 5 |

## Lokal starten

Voraussetzungen: Node.js 22+, PostgreSQL 14+ mit Erweiterung `btree_gist` (ist bei PostgreSQL dabei).

```bash
cp .env.example .env      # Werte eintragen, v. a. DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run setup             # legt Tabellen + deinen Zugang an (mehrfach ausführbar)
npm run dev               # http://localhost:3000
```

Danach: anmelden → **Verfügbarkeit** prüfen → **Terminarten** anpassen → unter **Private Links** einen Link erzeugen und verschicken.

## Tests

```bash
npm test                                                   # Zeitzonen- und Slot-Logik
TEST_DATABASE_URL=postgres://…/termin_test npm test        # zusätzlich Buchen gegen echte DB (Datenbank wird geleert!)
```

Geprüft wird u. a.: Puffer zwischen Buchungen, Mindestvorlauf, Zeitumstellung, Link-Limits und -Ablauf,
und dass von 8 gleichzeitigen Anfragen auf denselben Slot genau eine durchkommt.

## Aufbau

```
db/schema.sql           Tabellen; Regel `no_overlap` verhindert überlappende Buchungen
scripts/setup.mjs       Tabellen anlegen, ersten Zugang erstellen
src/lib/time.ts         Zeitzonen ohne Zusatzbibliothek
src/lib/slots.ts        Berechnung freier Slots (rein, ohne Datenbank, getestet)
src/lib/booking.ts      Buchen in einer Transaktion, Abfragen
src/lib/auth.ts         Login, Sitzungen
src/app/admin/…         Gastgeber-Bereich
src/app/b/[token]       Buchen über privaten Link
src/app/t/[slug]        Buchen über öffentliche Adresse
src/app/gebucht/[ref]   Bestätigung + .ics
```

## Hinweise für den Betrieb

- Nur hinter **HTTPS** betreiben (Sitzungs-Cookie ist in Produktion `secure`).
- `PUBLIC_URL` setzen, sonst nutzen kopierte Links die Adresse aus der Anfrage.
- Die Begrenzung von Login-Versuchen gilt pro Server-Prozess. Für einen einzelnen Server reicht das.
- Private Links stehen im Klartext in der Datenbank, damit du sie jederzeit erneut kopieren kannst. Sie erlauben nur das Buchen, keinen Zugriff auf Daten.
