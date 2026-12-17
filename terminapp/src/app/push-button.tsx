'use client';
import { useEffect, useState } from 'react';
import { subscribeBookingAction, subscribeHostAction, testPushAction, unsubscribeHostAction } from './push-actions';

type Status = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

async function currentSub() {
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  return { reg, sub: await reg.pushManager.getSubscription() };
}

function detect(): Status {
  if (typeof window === 'undefined') return 'loading';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return ios && !standalone ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'off';
}

/**
 * Push auf diesem Gerät an/aus.
 * mode="host": alle Benachrichtigungen des Gastgebers; mode="booking": Erinnerungen für eine Buchung (Kunde).
 */
export default function PushButton({ vapidKey, mode, refId }: { vapidKey: string; mode: 'host' | 'booking'; refId?: string }) {
  const [status, setStatus] = useState<Status>('loading');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = detect();
    if (s !== 'off') { setStatus(s); return; }
    currentSub().then(({ sub }) => setStatus(sub && mode === 'host' ? 'on' : 'off')).catch(() => setStatus('unsupported'));
  }, [mode]);

  async function enable() {
    setBusy(true); setMsg(null);
    try {
      if ((await Notification.requestPermission()) !== 'granted') { setStatus('denied'); return; }
      const { reg, sub: existing } = await currentSub();
      const sub = existing ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapidKey) });
      const res = mode === 'host' ? await subscribeHostAction(sub.toJSON()) : await subscribeBookingAction(refId!, sub.toJSON());
      if (res.error) setMsg(res.error);
      else { setStatus('on'); setMsg(mode === 'booking' ? 'Erinnerung kommt als Benachrichtigung auf dieses Gerät.' : null); }
    } catch (e) {
      setMsg('Push konnte nicht aktiviert werden: ' + (e instanceof Error ? e.message : String(e)));
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true);
    const { sub } = await currentSub();
    if (sub) { await unsubscribeHostAction(sub.endpoint); }
    setStatus('off'); setBusy(false);
  }

  async function test() { setBusy(true); const r = await testPushAction(); setMsg(r.error ?? r.ok ?? null); setBusy(false); }

  if (!vapidKey) return <p className="small muted">Push ist auf dem Server nicht eingerichtet (VAPID-Schlüssel fehlen – <code>npm run setup</code>).</p>;
  if (status === 'loading') return null;
  const hint = {
    unsupported: 'Dieser Browser unterstützt keine Push-Benachrichtigungen.',
    'ios-install': 'Auf dem iPhone: unten auf „Teilen“ → „Zum Home-Bildschirm“, die Seite dort öffnen und hier Push aktivieren.',
    denied: 'Benachrichtigungen sind für diese Seite blockiert. Erlaube sie in den Browser- bzw. Handy-Einstellungen.',
  } as Record<Status, string>;
  return (
    <div className="push">
      {hint[status] ? <p className="small muted">{hint[status]}</p> : status === 'on' ? (
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="pill" style={{ flex: '0 0 auto' }}>{mode === 'host' ? 'Push auf diesem Gerät aktiv' : 'Erinnerung per Push aktiv'}</span>
          {mode === 'host' && <><button className="btn ghost sm" style={{ flex: '0 0 auto' }} onClick={test} disabled={busy}>Test-Push</button>
            <button className="btn danger sm" style={{ flex: '0 0 auto' }} onClick={disable} disabled={busy}>Ausschalten</button></>}
        </div>
      ) : (
        <button className={mode === 'host' ? 'btn ghost' : 'btn ghost block'} onClick={enable} disabled={busy}>
          {busy ? 'Aktiviere …' : mode === 'host' ? 'Push auf diesem Gerät aktivieren' : 'Erinnerung aufs Handy (Push)'}
        </button>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
