/** Nachricht und Antworten auf Zusatzfragen einer Buchung (kompakt, für Tabellen). */
/** inline: „Frage: Antwort“ je Zeile (für die Buchungsliste); sonst Frage über Antwort. */
export default function Answers({ b, empty, inline }: { b: { note: string; answers?: { q: string; a: string }[] }; empty?: boolean; inline?: boolean }) {
  const list = b.answers ?? [];
  if (!list.length && !b.note) return empty ? <span className="muted small">–</span> : null;
  return (
    <dl className={inline ? 'answers inline' : 'answers'}>
      {list.map((x, i) => <div key={i}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}
      {b.note && <div><dt>Nachricht</dt><dd>„{b.note}“</dd></div>}
    </dl>
  );
}
