export default function NotFound() {
  return (
    <main className="public">
      <div className="card center">
        <div className="done-mark warn" aria-hidden>?</div>
        <h1>Nicht gefunden</h1>
        <p className="sub" style={{ marginBottom: 0 }}>Diese Seite gibt es nicht. Wenn du einen Termin buchen willst, nutze bitte den Link, den du bekommen hast.</p>
      </div>
    </main>
  );
}
