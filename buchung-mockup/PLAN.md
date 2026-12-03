# Buchungssoftware – Plan

Mockup: `buchung-mockup/index.html` (im Browser öffnen, Demo-Code `HEIN-7K2Q`).

## 1. Was das System kann

| Funktion | Umsetzung |
|---|---|
| Du gibst Zeitfenster frei | Admin-Bereich: Tag + Von/Bis. Nur innerhalb dieser Fenster entstehen Slots. |
| Puffer davor/danach | Pro Termin werden Puffer davor/danach für dich geblockt. Ein Slot erscheint nur, wenn Termin **und** beide Puffer frei sind. Zwischen zwei Buchungen liegt also mindestens Puffer danach + Puffer davor. |
| Zugang nur per Passwort | Jeder Kunde bekommt einen **eigenen Code** (z. B. `HEIN-7K2Q`), zusätzlich als Einladungslink. Sperrbar pro Kunde. |
| Benachrichtigung bei Buchung | Push + E-Mail an dich, Bestätigung an den Kunden. |
| Erinnerung vor dem Termin | E-Mail 24 h vorher, Push 1 h vorher (Kunde); Push 30 min vorher (du). Zeiten einstellbar. |
| Termin in deinem Kalender | Direkte Anbindung (Google Kalender API / CalDAV / Microsoft Graph): Termin + Puffer werden eingetragen, deine privaten Termine werden als „belegt“ gelesen. |

## 2. Wichtige Einschränkungen

- **Push auf dem iPhone**: Web-Push geht auf iOS nur, wenn die Seite als App zum Home-Bildschirm hinzugefügt wurde (ab iOS 16.4). Kunden machen das selten. → E-Mail ist die verlässliche Erinnerung, Push ist ein Zusatz. Wer SMS will: kostenpflichtiger Anbieter (ca. 7–9 Cent/SMS).
- **Für dich selbst** ist Push unkritisch: Du installierst die Admin-Seite einmal als App auf deinem Handy. Alternativ reicht der Kalender-Alarm des eingetragenen Termins.
- **Kalender per Abo-Link (.ics)** ist am einfachsten, aber Google aktualisiert abonnierte Kalender nur alle paar Stunden und kann keine privaten Termine zurückmelden. Daher: direkte API-Anbindung.
- **Ohne Abgleich mit deinem Kalender** können Kunden Zeiten buchen, in denen du privat schon etwas vorhast. Darum liest das System deine Belegt-Zeiten mit.
- **Statisches Hosting reicht nicht.** Erinnerungen brauchen einen Server mit Zeitsteuerung (Cron/Queue). Die bestehende Angular-13-Seite kann das nicht leisten und ist veraltet.
- **DSGVO**: Name, E-Mail und Termine sind personenbezogen → Datenschutzerklärung, AV-Vertrag mit Hoster/Mailanbieter, Löschfrist für alte Buchungen.

## 3. Bauen oder fertige Lösung

**Cal.com** (Open Source, selbst hostbar oder gehostet) kann Puffer, Google-Kalender-Sync, Erinnerungen und private Buchungslinks bereits. Der Passwort-pro-Kunde-Teil ist dort nicht 1:1 so vorhanden (eher geheime Links). Wenn dir das reicht: Tage statt Wochen Aufwand.

Eigenbau lohnt sich, wenn du genau den Code-Zugang, dein Design und volle Kontrolle willst.

## 4. Technik-Vorschlag (Eigenbau)

- **Frontend + Backend**: Next.js (oder SvelteKit), als PWA (für Push und „App“ auf dem Handy)
- **Datenbank**: PostgreSQL (z. B. Supabase oder Neon) oder SQLite auf eigenem Server
- **E-Mail**: Brevo / Postmark / Resend (EU-Region wählen)
- **Push**: Web Push (VAPID) – kostenlos, kein Drittanbieter nötig
- **Kalender**: Google Calendar API (OAuth, einmalig von dir verbunden)
- **Erinnerungen**: Cron-Job alle 5 Minuten, der fällige Erinnerungen verschickt
- **Hosting**: Vercel + Supabase oder ein kleiner VPS (Hetzner, ca. 5 €/Monat)

### Datenmodell

```
customers   (id, name, email, code_hash, active, created_at)
windows     (id, starts_at, ends_at)                 -- deine Freigaben
settings    (duration_min, step_min, buffer_before, buffer_after, min_lead_hours)
bookings    (id, customer_id, starts_at, ends_at, status, gcal_event_id, created_at)
push_subs   (id, owner: admin|customer_id, endpoint, keys)
reminders   (id, booking_id, channel, recipient, send_at, sent_at)
```

### Kernregel Slot-Berechnung

```
Slot t ist frei, wenn:
  t liegt in einem Freigabe-Fenster und t + Dauer <= Fensterende
  [t - Puffer_davor, t + Dauer + Puffer_danach] überschneidet sich nicht mit
     - einer bestehenden Buchung inkl. deren Puffern
     - einem privaten Termin aus deinem Kalender
  t liegt mindestens X Stunden in der Zukunft
```

Beim Buchen wird das **serverseitig in einer Transaktion** erneut geprüft, sonst können zwei Kunden gleichzeitig denselben Slot buchen.

### Sicherheit des Code-Zugangs

- Codes nur gehasht speichern, mind. 8 Zeichen aus eindeutigem Alphabet (ohne 0/O, 1/I)
- Rate-Limit beim Login (z. B. 5 Versuche / 15 min pro IP), sonst sind Codes durchprobierbar
- Admin-Bereich mit eigenem Passwort + 2FA

## 5. Umsetzung in Schritten

1. Datenmodell, Freigaben, Slot-Berechnung, Kunden-Login, Buchen (MVP ohne Benachrichtigungen)
2. E-Mail-Bestätigung + Erinnerungen per Cron
3. Google-Kalender-Anbindung (eintragen + Belegt-Zeiten lesen)
4. PWA + Web-Push für dich und Kunden
5. Stornieren/Umbuchen durch Kunden mit Frist, Datenschutz-Texte, Deployment
