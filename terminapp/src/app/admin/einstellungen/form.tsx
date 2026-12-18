'use client';
import { useActionState } from 'react';
import { saveSettingsAction, testMailAction } from '../actions';
import { FormStatus } from '../form-status';
import ActionForm from '../../action-form';

export interface Settings {
  reminder_customer_h: number; reminder_host_h: number; notify_host: boolean;
  cancel_cutoff_h: number; allow_customer_cancel: boolean; allow_customer_reschedule: boolean;
  public_name: string; name: string;
}

export function SettingsForm({ s }: { s: Settings }) {
  const [state, action, pending] = useActionState(saveSettingsAction, null);
  return (
    <ActionForm action={action}>
      <h2>So sehen dich Kunden</h2>
      <div className="field"><label className="f" htmlFor="pn">Name für Kunden</label>
        <input id="pn" name="public_name" type="text" maxLength={80} defaultValue={s.public_name} placeholder={s.name} aria-describedby="pn-hint" />
        <p className="hint" id="pn-hint">Steht oben auf der Startseite („Termine bei …“) und nach der Code-Eingabe. Leer lassen = „{s.name}“.</p></div>

      <h2 style={{ marginTop: 20 }}>Benachrichtigungen</h2>
      <div className="row">
        <div className="field"><label className="f" htmlFor="rc">Erinnerung an Kunden (Std. vorher, 0 = aus)</label>
          <input id="rc" name="reminder_customer_h" type="number" min={0} max={168} defaultValue={s.reminder_customer_h} /></div>
        <div className="field"><label className="f" htmlFor="rh">Erinnerung an dich (Std. vorher, 0 = aus)</label>
          <input id="rh" name="reminder_host_h" type="number" min={0} max={168} defaultValue={s.reminder_host_h} /></div>
      </div>
      <label className="check field"><input type="checkbox" name="notify_host" defaultChecked={s.notify_host} />
        <span>E-Mail an mich bei jeder neuen Buchung, Absage oder Verschiebung</span></label>
      <p className="note">Kunden bekommen immer eine Bestätigung (mit Kalenderdatei) und eine E-Mail, wenn ein Termin abgesagt oder verschoben wird.</p>

      <h2 style={{ marginTop: 20 }}>Absagen und Verschieben durch Kunden</h2>
      <label className="check field"><input type="checkbox" name="allow_customer_cancel" defaultChecked={s.allow_customer_cancel} />
        <span>Kunden dürfen selbst absagen</span></label>
      <label className="check field"><input type="checkbox" name="allow_customer_reschedule" defaultChecked={s.allow_customer_reschedule} />
        <span>Kunden dürfen selbst verschieben (auf einen anderen freien Slot derselben Terminart)</span></label>
      <div className="field" style={{ maxWidth: 320 }}><label className="f" htmlFor="cc">Bis wie viele Stunden vor dem Termin?</label>
        <input id="cc" name="cancel_cutoff_h" type="number" min={0} max={720} defaultValue={s.cancel_cutoff_h} /></div>
      {/* Meldung direkt über dem Knopf – auf dem Handy sonst außerhalb des Bildschirms */}
      <FormStatus state={state} />
      <button className="btn" disabled={pending}>{pending ? 'Speichere …' : 'Speichern'}</button>
    </ActionForm>
  );
}

export function TestMailForm() {
  const [state, action, pending] = useActionState(testMailAction, null);
  return (
    <ActionForm action={action}>
      <FormStatus state={state} />
      <button className="btn ghost" disabled={pending}>{pending ? 'Sende …' : 'Test-E-Mail an mich schicken'}</button>
    </ActionForm>
  );
}
