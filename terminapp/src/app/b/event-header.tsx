import type { EventTypeWithHost } from '@/lib/booking';

export default function EventHeader({ t }: { t: EventTypeWithHost }) {
  return (
    <>
      <div className="host">{t.host_name}</div>
      <h1>{t.title}</h1>
      <p className="meta-line">{t.duration} Minuten{t.location ? ` · ${t.location}` : ''}</p>
      {t.description && <p className="small" style={{ whiteSpace: 'pre-wrap', marginTop: -8 }}>{t.description}</p>}
    </>
  );
}
