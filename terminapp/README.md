# Termin-App

Eigene Terminbuchung: Du gibst Zeiten frei, Kunden buchen über persönliche Links,
vor und nach jedem Termin wird Pufferzeit für dich geblockt.

**Stand: Stufe 6** (siehe `../terminapp-mockup/PLAN.md`)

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
| Andere Kalender lesen: Abo-Link (.ics: Google, Outlook, …) und CalDAV (iCloud, Nextcloud, …), alle 10 Min. | ✓ |
| Pro Kalender „Konflikte prüfen“ und „Ganztägige ignorieren“, Warn-E-Mail wenn Abgleich 6 Std. scheitert | ✓ |
| Google/Microsoft per Anmeldung (OAuth) statt Abo-Link | offen |
| Ausnahmen für einzelne Tage (andere Zeiten oder frei), Blocker über beliebige Zeiträume | ✓ |
| Kunden-Codes: Code auf der Startseite eingeben → freigegebene Terminarten, Name/E-Mail vorausgefüllt | ✓ |
| Push aufs Handy (installierbare Web-App): Gastgeber bei Buchung/Absage/Erinnerung/Kalenderstörung, Kunden als Erinnerung | ✓ |
| Team: Personen hinzufügen (Einmal-Passwort), sperren, Admin/Mitglied, eigenes Passwort ändern | ✓ |
| Terminart pro Person, **reihum** (wer frei ist, gleichmäßig verteilt) oder **gemeinsam** (alle müssen frei sein) | ✓ |
| Jede Person mit eigener Verfügbarkeit, Zeitzone, Kalendern, Erinnerungen und Push | ✓ |
| Buchungen in deinen Kalender: direkt per CalDAV (iCloud, Nextcloud) – Absagen werden wieder entfernt | ✓ |
| Abo-Adresse (.ics) mit deinen Buchungen für jeden Kalender (Google, Outlook, Apple) | ✓ |
| Kundendaten im Kalender abschaltbar (dann nur Terminart und Uhrzeit) | ✓ |
| Google direkt beschreiben (OAuth) | offen |

## Lokal starten

Voraussetzungen: Node.js 22+, PostgreSQL 14+ mit Erweiterung `btree_gist` (ist bei PostgreSQL dabei).

```bash
cp .env.example .env      # Werte eintragen, v. a. DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run setup             # legt Tabellen + deinen Zugang an (mehrfach ausführbar)
npm run dev               # http://localhost:3000
```

Danach: anmelden → **Verfügbarkeit** prüfen → **Terminarten** anpassen → unter **Private Links** einen Link erzeugen und verschicken.

## Buchungen im eigenen Kalender

Unter **Kalender → Deine Buchungen in deinem Kalender**:

- **Direkt eintragen:** Bei einem verbundenen iCloud-/CalDAV-Kalender „Buchungen eintragen“ einschalten.
  Der Hintergrund trägt neue Buchungen innerhalb einer Minute ein und löscht abgesagte wieder.
  Nur ein Kalender pro Person; Ausschalten entfernt die Einträge. Beim Lesen dieses Kalenders werden
  die eigenen Einträge übersprungen (sie blockieren ja schon als Buchung). Scheitert das Eintragen
  über eine Stunde am Stück (z. B. Passwort abgelaufen), kommt einmal eine E-Mail und eine Push-Nachricht.
- **Abo-Adresse:** geheime Adresse `/feed/<token>.ics`, in jedem Kalender abonnierbar. Nur so aktuell,
  wie der Kalender sie abruft (Google: teils mehrere Stunden). „Neue Adresse“ macht die alte ungültig.

## Team

Unter **Team** (nur für Admins) legst du Personen an. Das angezeigte Passwort gilt einmal zum Anmelden,
danach unter **Einstellungen → Mein Passwort** ändern. Jede Person pflegt ihre eigene Verfügbarkeit
und ihre eigenen Kalender. In einer Terminart wählst du unter „Wer führt den Termin durch?“:

- **Nur der Verantwortliche** – wie bisher.
- **Reihum** – Kunden sehen jede Zeit, zu der mindestens eine ausgewählte Person frei ist; gebucht wird
  bei der Person mit den wenigsten Terminen dieser Art (±30 Tage).
- **Gemeinsam** – nur Zeiten, zu denen alle ausgewählten Personen frei sind; der Termin blockiert alle.

Mitglieder sehen nur Buchungen, an denen sie beteiligt sind; Admins können auf „Ganzes Team“ umschalten.
Gesperrte Personen können sich nicht anmelden und werden nicht mehr eingeplant.

## Tests

```bash
npm test                                                   # Zeitzonen- und Slot-Logik
TEST_DATABASE_URL=postgres://…/termin_test npm test        # zusätzlich Buchen, E-Mails, Kalenderabgleich gegen echte DB (wird geleert!)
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
src/lib/ical.ts         .ics lesen → nur belegte Zeiträume (Serien, Ausnahmen, Zeitzonen)
src/lib/calendars.ts    Abo-Links und CalDAV abgleichen, Fehlerwarnung
src/lib/secret.ts       Verschlüsselung der Kalender-Zugänge (APP_SECRET)
src/lib/codes.ts        Kunden-Codes (nur Hash gespeichert)
src/lib/push.ts         Web Push (VAPID-Schlüssel von `npm run setup`)
src/lib/calwrite.ts     Buchungen in CalDAV-Kalender schreiben, Abo-Adresse
src/app/feed/[token]    Abo-Adresse (.ics)
public/sw.js            Service Worker für Push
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

## Kalender

Unter **Kalender** verbindest du andere Kalender. Gespeichert werden nur Beginn und Ende von Terminen,
keine Titel. Abo-Links und Passwörter liegen verschlüsselt in der Datenbank; der Schlüssel `APP_SECRET`
wird von `npm run setup` in der `.env` erzeugt. **Nicht ändern oder verlieren** – sonst müssen alle Kalender
neu verbunden werden. Kann ein Kalender nicht gelesen werden, bleiben die zuletzt bekannten Termine
blockiert (lieber ein Slot zu wenig als eine Doppelbuchung).

## Push

`npm run setup` legt `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` in der `.env` an (nicht ändern). Push gibt es nur über
**HTTPS**. Auf dem iPhone erst „Teilen → Zum Home-Bildschirm“, die App von dort öffnen und dann Push aktivieren
(Einstellungen bzw. Kunden auf ihrer Terminseite).

## Auf einen Server bringen

Für einen frischen Ubuntu- oder Debian-Server (mind. 1 GB RAM, besser 2 GB) gibt es ein Einrichtungsskript.
Als root ausführen:

```bash
curl -fsSL https://raw.githubusercontent.com/Mastermuffin92/marvinwiemers.de/claude/booking-software-timeslots-94hpk6/terminapp/deploy/install.sh | bash -s termine.example.de
```

Es installiert Node.js, PostgreSQL und Caddy (holt das HTTPS-Zertifikat selbst), legt Datenbank, `.env`
und einen Systemdienst `termin` an, öffnet in der Firewall nur SSH, 80 und 443 und fragt beim ersten Mal nach
Login und SMTP2GO-Zugang. Vorher beim Domain-Anbieter einen A-Eintrag auf die IP des Servers setzen.
Aktualisieren: dasselbe Skript erneut ausführen (`bash /opt/termin/terminapp/deploy/install.sh <domain>`);
Daten und `.env` bleiben erhalten. Protokoll: `journalctl -u termin -f`.

## Hinweise für den Betrieb

- Nur hinter **HTTPS** betreiben (Sitzungs-Cookie ist in Produktion `secure`).
- `PUBLIC_URL` setzen – sonst zeigen die Links in E-Mails auf `localhost`.
- Den Server dauerhaft laufen lassen (`npm start`, z. B. per systemd). Erinnerungen und Versand laufen im selben Prozess;
  bei serverlosem Hosting (z. B. Vercel) würden sie nicht zuverlässig laufen.
- Die Begrenzung von Login-Versuchen gilt pro Server-Prozess. Für einen einzelnen Server reicht das.
- Private Links stehen im Klartext in der Datenbank, damit du sie jederzeit erneut kopieren kannst. Sie erlauben nur das Buchen, keinen Zugriff auf Daten.

## Zusatzfragen, Tageslimit, Kundennotizen

- **Zusatzfragen** pro Terminart (kurzer/langer Text, Auswahl, Häkchen; optional oder Pflicht). Antworten werden mit
  dem Fragetext gespeichert, stehen in der Buchungsliste und in der E-Mail an den Gastgeber und bleiben beim Verschieben erhalten.
- **Höchstens pro Tag**: Ist die Zahl der Buchungen einer Terminart an einem Tag erreicht, verschwindet der Tag für Kunden.
- **Kundenseite** (Klick auf den Namen in der Buchungsliste): alle Termine dieser E-Mail-Adresse und eine interne Notiz,
  die das ganze Team sieht. Notizen werden gelöscht, sobald keine Buchung des Kunden mehr gespeichert ist.

## Wochenansicht

Unter **Buchungen → Woche**: Termine, Blocker und belegte Zeiten aus verbundenen Kalendern auf einen Blick,
Arbeitszeiten hell, alles andere grau. Auf dem Handy als Liste nach Tagen. Klick auf einen Termin öffnet die Kundenseite.

## Datensicherung

Einmal täglich legt die App mit `pg_dump` eine Sicherung in `BACKUP_DIR` ab (Standard `./backups`), die letzten
`BACKUP_KEEP` (Standard 14) bleiben erhalten. `BACKUP=off` schaltet das ab. Auf dem Server muss dafür
`pg_dump` installiert sein (Paket `postgresql-client`). Schlägt eine Sicherung fehl, bekommen alle Admins eine E-Mail.

Unter **Einstellungen** (nur Admins) lassen sich Sicherungen auslösen und herunterladen. Die Dateien liegen auf
demselben Server wie die Datenbank – lade regelmäßig eine herunter und bewahre sie woanders auf.

Wiederherstellen:

```bash
pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" backups/termin-JJJJ-MM-TT-HHMM.dump
```

## Datenschutzhinweise

Unter `/datenschutz` liegt eine Seite, auf die beim Buchen verlinkt wird. Ohne eigenen Text wird eine Vorlage aus
deinem Namen, deiner E-Mail und den Löschfristen erzeugt; die **Anschrift** musst du unter Einstellungen selbst
eintragen. Die Vorlage ist keine Rechtsberatung. Wer eine eigene Seite hat, setzt `PRIVACY_URL`.
