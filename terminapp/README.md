# Termin-App

Eigene Terminbuchung: Du gibst Zeiten frei, Kunden buchen über persönliche Links,
vor und nach jedem Termin wird Pufferzeit für dich geblockt.

**Stand: Stufe 2** (siehe `../terminapp-mockup/PLAN.md`)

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
| E-Mails: Bestätigung mit Kalenderdatei an Kunden, Info an dich bei Buchung/Absage/Verschiebung | ✓ |
| Erinnerungen an Kunden und dich (Stunden vorher einstellbar) | ✓ |
| Kunden sagen selbst ab oder verschieben (Frist einstellbar, abschaltbar) | ✓ |
| Absage durch dich mit Grund, Kunde wird informiert | ✓ |
| Automatisches Löschen 90 Tage nach dem Termin | ✓ |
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
dass von 8 gleichzeitigen Anfragen auf denselben Slot genau eine durchkommt, E-Mail-Ausgang mit
Wiederholungen, Erinnerungsfenster, Absage-Fristen, Verschieben (alte Buchung bleibt bei Konflikt bestehen)
und Löschfrist.

## Aufbau

```
db/schema.sql           Tabellen; Regel `no_overlap` verhindert überlappende Buchungen
scripts/setup.mjs       Tabellen anlegen, ersten Zugang erstellen
src/lib/time.ts         Zeitzonen ohne Zusatzbibliothek
src/lib/slots.ts        Berechnung freier Slots (rein, ohne Datenbank, getestet)
src/lib/booking.ts      Buchen in einer Transaktion, Abfragen
src/lib/auth.ts         Login, Sitzungen
src/lib/emails.ts       E-Mail-Texte, Einstellen in den Ausgang (Tabelle `emails`)
src/lib/mail.ts         SMTP-Versand (ohne SMTP: nur Server-Log)
src/lib/worker.ts       Hintergrund: Erinnerungen, Versand mit Wiederholung, Löschfrist
src/instrumentation.ts  startet den Hintergrund beim Serverstart
src/app/admin/…         Gastgeber-Bereich
src/app/b/[token]       Buchen über privaten Link
src/app/t/[slug]        Buchen über öffentliche Adresse
src/app/gebucht/[ref]   Bestätigung, .ics, Absagen und Verschieben durch Kunden
```

## E-Mails

Ohne SMTP-Zugang läuft alles, E-Mails werden aber nur ins Server-Log geschrieben. Für echten Versand
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in `.env` setzen und unter
**Einstellungen → Test-E-Mail** prüfen. E-Mails landen zuerst in der Datenbank (in derselben Transaktion
wie die Buchung) und werden alle 30 Sekunden verschickt; bei Fehlern bis zu 8 Versuche mit wachsendem Abstand.

## Hinweise für den Betrieb

- Nur hinter **HTTPS** betreiben (Sitzungs-Cookie ist in Produktion `secure`).
- `PUBLIC_URL` setzen – sonst zeigen die Links in E-Mails auf `localhost`.
- Den Server dauerhaft laufen lassen (`npm start`, z. B. per systemd). Erinnerungen und Versand laufen im selben Prozess;
  bei serverlosem Hosting (z. B. Vercel) würden sie nicht zuverlässig laufen.
- Die Begrenzung von Login-Versuchen gilt pro Server-Prozess. Für einen einzelnen Server reicht das.
- Private Links stehen im Klartext in der Datenbank, damit du sie jederzeit erneut kopieren kannst. Sie erlauben nur das Buchen, keinen Zugriff auf Daten.
