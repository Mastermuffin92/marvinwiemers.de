// Datenschutzhinweise für Kunden. Ohne eigenen Text wird eine Vorlage aus den Einstellungen erzeugt.
// Die Vorlage beschreibt, was diese App tatsächlich verarbeitet – sie ersetzt keine Rechtsberatung.
import { one } from './db';
import { getSetting } from './settings';
import { retentionDays } from './worker';
import { backupKeep } from './backup';

export const ADDRESS_PLACEHOLDER = '[Anschrift ergänzen]';

export async function defaultPrivacyText(): Promise<string> {
  const owner = await one<{ name: string; public_name: string; email: string }>(
    `SELECT name, public_name, email FROM users WHERE role = 'admin' AND active ORDER BY id LIMIT 1`);
  const who = owner ? (owner.public_name || owner.name) : '[Name]';
  const mail = owner?.email ?? '[E-Mail]';
  const days = retentionDays();
  return `## Verantwortlich
${who}
${ADDRESS_PLACEHOLDER}
E-Mail: ${mail}

## Welche Daten wir verarbeiten
Wenn du einen Termin buchst: deinen Namen, deine E-Mail-Adresse, den gewählten Termin und – falls du etwas eingibst – deine Nachricht und Antworten auf Zusatzfragen. Dazu, über welchen Link oder Code gebucht wurde. Zur Vorbereitung können wir uns interne Notizen zu dir machen; sie werden mit deinen Buchungsdaten gelöscht.

## Wozu
Ausschließlich, um den Termin zu vereinbaren und durchzuführen: Bestätigung, Erinnerung sowie Nachrichten bei Absage oder Verschiebung per E-Mail. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Vertrag bzw. vorvertragliche Maßnahme).

## Wie lange
Deine Buchungsdaten werden ${days} Tage nach dem Termin automatisch gelöscht, versendete E-Mails nach spätestens 30 Tagen. Sicherungskopien der Datenbank werden höchstens ${backupKeep()} Tage aufbewahrt.

## Wer die Daten sonst erhält
Die App läuft auf einem Server unseres Hosting-Anbieters, der E-Mail-Versand über unseren E-Mail-Anbieter; beide verarbeiten die Daten nur in unserem Auftrag. Ist der Termin in unserem eigenen Kalender eingetragen, liegen Termin und gegebenenfalls dein Name beim jeweiligen Kalenderdienst. Eine Weitergabe zu anderen Zwecken findet nicht statt.

## Cookies und Benachrichtigungen
Wir setzen nur technisch notwendige Cookies, z. B. damit dein Kunden-Code für die Buchung erhalten bleibt. Push-Benachrichtigungen gibt es nur, wenn du sie selbst einschaltest; du kannst sie jederzeit in deinem Browser wieder abschalten.

## Deine Rechte
Du kannst Auskunft über deine Daten verlangen sowie Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit (Art. 15–20 DSGVO). Schreib dafür einfach an ${mail}. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.`;
}

export async function privacyText(): Promise<{ text: string; custom: boolean }> {
  const custom = await getSetting('privacy_text');
  return custom ? { text: custom, custom: true } : { text: await defaultPrivacyText(), custom: false };
}

/** Wo der Link „Datenschutzhinweise“ beim Buchen hinführt */
export const privacyUrl = () => process.env.PRIVACY_URL || '/datenschutz';
