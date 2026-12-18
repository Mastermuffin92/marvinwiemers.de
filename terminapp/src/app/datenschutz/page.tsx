import type { Metadata } from 'next';
import { privacyText } from '@/lib/privacy';

export const metadata: Metadata = { title: 'Datenschutzhinweise' };

/** Einfaches Format: „## Überschrift“, Leerzeile = neuer Absatz */
export default async function PrivacyPage() {
  const { text } = await privacyText();
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/).map(b => b.trim()).filter(Boolean);
  return (
    <main className="public prose">
      <div className="card">
        <div className="host">Termine</div>
        <h1>Datenschutzhinweise</h1>
        {blocks.map((b, i) => {
          const [first, ...rest] = b.split('\n');
          if (first.startsWith('## ')) {
            return <section key={i}><h2>{first.slice(3)}</h2>{rest.length > 0 && <p>{rest.join('\n')}</p>}</section>;
          }
          return <p key={i}>{b}</p>;
        })}
      </div>
    </main>
  );
}
