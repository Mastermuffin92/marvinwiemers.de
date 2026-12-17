// Wird einmal beim Start des Servers aufgerufen (Next.js-Konvention).
// Startet den Hintergrund-Versand für E-Mails, Erinnerungen und das Aufräumen.
// Mit WORKER=off abschaltbar (z. B. wenn ein zweiter Server nur Seiten ausliefern soll).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.WORKER !== 'off') {
    const { startWorker } = await import('./lib/worker');
    startWorker();
  }
}
