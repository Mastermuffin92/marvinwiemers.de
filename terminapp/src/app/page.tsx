import type { Metadata } from 'next';
import Link from 'next/link';
import CodeForm from './code-form';

export const metadata: Metadata = { title: 'Termin buchen' };

// Startseite für Kunden: Code eingeben. Gastgeber gehen über „Anmelden“ in den Verwaltungsbereich.
export default function Home() {
  return (
    <main className="public">
      <div className="card">
        <h1>Termin buchen</h1>
        <p className="meta-line">Gib den Code ein, den du bekommen hast.</p>
        <CodeForm />
      </div>
      <p className="foot"><Link href="/admin">Anmelden (Gastgeber)</Link></p>
    </main>
  );
}
