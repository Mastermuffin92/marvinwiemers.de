import type { Metadata } from 'next';
import Link from 'next/link';
import CodeForm from './code-form';
import { one } from '@/lib/db';

export const metadata: Metadata = { title: 'Termin buchen' };

// Startseite für Kunden: Code eingeben. Gastgeber gehen über „Anmelden“ in den Verwaltungsbereich.
export default async function Home() {
  // Name des ersten Admins: damit Kunden sehen, bei wem sie buchen
  const owner = await one<{ name: string }>(`SELECT COALESCE(NULLIF(public_name, ''), name) AS name FROM users WHERE role = 'admin' AND active ORDER BY id LIMIT 1`);
  return (
    <main className="public">
      <div className="card">
        {owner && <div className="host">Termine bei {owner.name}</div>}
        <h1>Termin buchen</h1>
        <p className="meta-line">Gib den Code ein, den du{owner ? ` von ${owner.name}` : ''} bekommen hast.</p>
        <CodeForm />
      </div>
      <p className="foot"><Link href="/admin">Anmelden (Gastgeber)</Link></p>
    </main>
  );
}
