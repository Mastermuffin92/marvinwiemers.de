# Eigene Termin-App – Plan

Klickbares Mockup: `terminapp-mockup/index.html` (im Browser öffnen).
Oben zwischen „Gastgeber“ und „Kunde“ wechseln, rechts oben zwischen Marvin und Lisa (Team).

## 1. Funktionen

### Terminarten
- Titel, Dauer, Raster der Startzeiten, Puffer davor/danach, Mindestvorlauf, maximale Tage im Voraus, Ort, Farbe
- **Zugang pro Terminart:** öffentlich · nur privater Link · nur persönlicher Code
- **Gastgeber:** eine Person, *reihum* (wer frei ist und am wenigsten Termine hat) oder *gemeinsam* (alle müssen frei sein)

### Zugang (der Unterschied zu Cal.com)
- **Private Links:** pro Person, mit Nutzungslimit und Ablaufdatum, jederzeit löschbar. Für den Gastgeber benannt („Tom“), damit klar ist, wer welchen Link hat.
- **Persönliche Codes:** dauerhaftes „Passwort“ pro Kunde, auf bestimmte Terminarten beschränkt, sperrbar.
- **Geschützte Terminarten haben keine öffentliche Adresse.** Wer die URL errät, bekommt „Nicht gefunden“. Das ist die Lücke, die Cal.com hat.

### Verfügbarkeit & Blocken
- Wochenplan pro Person (mehrere Zeiträume pro Tag)
- Ausnahmen für einzelne Tage (anders oder ganz frei)
- Manuelle Blocker, einmalig oder wöchentlich
- Ein Slot ist nur frei, wenn **Termin + Puffer** weder eine Buchung (samt deren Puffer) noch einen Blocker noch einen Termin aus einem verbundenen Kalender schneidet

### Kalender-Sync
- Verbinden: Google, Outlook/Microsoft 365, Apple iCloud (CalDAV), beliebiger Abo-Link (.ics, nur lesen)
- Pro Kalender: **„Konflikte prüfen“** an/aus (z. B. „Privat“ blockiert, „Sport“ nicht)
- Pro Person **ein** Zielkalender für neue Buchungen **oder „nirgends“** (Standard)
- Eigener Abo-Link (.ics) mit allen Buchungen, für Apps ohne Schreibzugriff
- Sync-Status sichtbar; bei abgelaufener Anmeldung Warnung + Push, weil dann Termine nicht mehr blocken

### Kundensicht
- Öffentliche Seite mit öffentlichen Terminarten + Feld für Code
- Link → direkt in die Terminart; Code → Auswahl der erlaubten Terminarten (Name/E-Mail vorausgefüllt)
- Tag und Uhrzeit wählen, Name, E-Mail, Datenschutz-Häkchen
- Bestätigung mit .ics-Datei und **eigenem Verwalten-Link** zum Verschieben/Absagen
- Verbrauchte, abgelaufene oder gelöschte Links zeigen eine klare Meldung statt 404

### Benachrichtigungen
- Neue Buchung, Bestätigung, Erinnerungen (24 h / 1 h / 30 min), Absage/Umbuchung, Sync-Fehler
- Kanäle: Web-Push (Gastgeber zuverlässig; Kunden auf iPhone nur mit installierter Web-App) und E-Mail

### Team
- Mehrere Gastgeber mit eigener Verfügbarkeit und eigenen Kalendern
- Rollen: Admin (alles) und Mitglied (eigene Zeiten, Kalender, Buchungen)

## 2. Technik

| Baustein | Vorschlag | Warum |
|---|---|---|
| App | Next.js (TypeScript), als installierbare Web-App (PWA) | Ein Projekt für Kundenseite, Gastgeber-Bereich und API; PWA für Push |
| Datenbank | PostgreSQL | Transaktionen gegen Doppelbuchungen, Zeitbereiche mit Ausschluss-Constraint |
| Hosting | Hetzner (Deutschland), z. B. Docker auf einem VPS | Daten bleiben in der EU, ca. 5–10 €/Monat |
| Hintergrundjobs | Job-Queue (z. B. pg-boss auf Postgres) | Erinnerungen, Kalender-Abgleich, Wiederholungen bei Fehlern |
| E-Mail | Anbieter mit EU-Region (z. B. Brevo, Postmark EU) | Zustellbarkeit, AV-Vertrag |
| Push | Web Push (VAPID) | Kostenlos, kein Drittanbieter |

### Kalender-Sync im Detail
- **Google:** OAuth, Termine per Sync-Token inkrementell holen, Änderungen per Push-Kanal („watch“) melden lassen, zusätzlich alle 15 Min. abgleichen
- **Microsoft:** OAuth über Microsoft Graph, Delta-Abfragen + Abo (Subscription) für Änderungen
- **iCloud:** CalDAV mit App-spezifischem Passwort, alle 5–10 Min. per ctag/etag abfragen (Apple hat keine Push-Benachrichtigung für Fremd-Apps)
- **.ics-Abo:** alle 15 Min. laden, nur lesen
- Gespeichert werden von fremden Terminen nur **Start, Ende und Kalender**, keine Titel/Teilnehmer (Datenminimierung). Titel nur, wenn der Gastgeber sie in seiner Ansicht sehen will.
- Zugangsschlüssel der Kalender verschlüsselt in der Datenbank

### Datenmodell (Kern)
```
users             id, name, email, role, timezone
schedules         user_id, weekday, start_min, end_min
date_overrides    user_id, date, ranges (leer = frei)
blocks            user_id, date | weekday, start_min, end_min, title
event_types       id, title, slug, duration, step, buffer_before, buffer_after,
                  min_notice_h, max_days_ahead, location, color, access (public|link|code),
                  host_mode (single|round_robin|collective)
event_type_hosts  event_type_id, user_id
private_links     token_hash, event_type_id, label, max_uses, used, expires_at, revoked_at
access_codes      code_hash, name, email, active
access_code_types access_code_id, event_type_id
bookings          id, event_type_id, start_at, end_at, block_from, block_to, status,
                  name, email, via, manage_token_hash, created_at
booking_hosts     booking_id, user_id
cal_connections   id, user_id, provider, credentials (verschlüsselt), status, last_sync
calendars         id, connection_id, external_id, name, check_conflicts, is_write_target
busy_times        calendar_id, start_at, end_at, external_id
push_subs         owner, endpoint, keys
reminders         booking_id, channel, recipient, send_at, sent_at
```

### Regeln, die serverseitig gelten müssen
- Buchen in **einer Transaktion**: Slot erneut prüfen, Link-Nutzung hochzählen, Buchung anlegen. Zusätzlich ein Ausschluss-Constraint in Postgres auf `(gastgeber, [block_from, block_to))`, damit selbst bei gleichzeitigen Anfragen keine Überschneidung entsteht.
- Links und Codes nur gehasht speichern; Login-Versuche begrenzen (z. B. 5 pro 15 Min. und IP)
- Zeitzonen: alles in UTC speichern, pro Gastgeber eine Zeitzone, Kunden sehen ihre lokale Zeit
- Datenschutz: Buchungen 3 Monate nach dem Termin automatisch löschen (Job), Datenschutzhinweise beim Buchen verlinkt

## 3. Ausbaustufen

1. **Grundgerüst:** Login für Gastgeber, Terminarten, Wochenplan, Slot-Berechnung mit Puffern, Buchen über private Links, Buchungsliste. *Damit ist Cal.com ersetzbar.*
2. **E-Mails & Verwalten-Link:** Bestätigung, Erinnerungen, Verschieben/Absagen durch Kunden, automatische Löschung nach 3 Monaten
3. **Kalender-Sync lesen:** Google zuerst, dann .ics, iCloud, Microsoft. Fremde Termine blockieren.
4. **Codes, Blocker, Ausnahmen**, Push als PWA
5. **Team:** mehrere Gastgeber, reihum/gemeinsam
6. **Kalender-Sync schreiben** (optional): Buchungen in einen Zielkalender eintragen

## 4. Offene Entscheidungen
- Domain (z. B. `termine.marvinwiemers.de`)
- Wie viele Gastgeber realistisch? Davon hängt ab, wie früh Stufe 5 nötig ist.
- Sollen Kunden absagen dürfen, und bis wie viele Stunden vorher?
- Zahlungen (z. B. Anzahlung) – bisher nicht eingeplant
