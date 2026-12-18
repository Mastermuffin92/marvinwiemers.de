'use client';
import { useState } from 'react';
import { KIND_LABEL, MAX_QUESTIONS, type Question, type QuestionKind } from '@/lib/questions';

type Draft = Question & { optionsText: string };
const toDraft = (q: Question): Draft => ({ ...q, optionsText: q.options.join('\n') });
const newId = () => Math.random().toString(36).slice(2, 10);

/** Zusatzfragen bearbeiten. Das Ergebnis geht als JSON im versteckten Feld `questions` mit dem Formular. */
export default function QuestionsEditor({ initial }: { initial: Question[] }) {
  const [list, setList] = useState<Draft[]>(initial.map(toDraft));
  const set = (i: number, patch: Partial<Draft>) => setList(l => l.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, d: -1 | 1) => setList(l => {
    const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n;
  });
  const json = JSON.stringify(list.map(({ optionsText, ...q }) => ({
    ...q, options: q.kind === 'choice' ? optionsText.split('\n').map(o => o.trim()).filter(Boolean) : [],
  })));

  return (
    <>
      <input type="hidden" name="questions" value={json} />
      {list.length === 0 && <p className="hint" style={{ marginTop: 0 }}>Kunden geben nur Name, E-Mail und optional eine Nachricht an.</p>}
      <ol className="q-list">
        {list.map((q, i) => (
          <li key={q.id}>
            <div className="field"><label className="f" htmlFor={`ql_${q.id}`}>Frage {i + 1}</label>
              <input id={`ql_${q.id}`} type="text" value={q.label} maxLength={200} required
                placeholder={q.kind === 'check' ? 'z. B. Ich bringe meinen Ausweis mit.' : 'z. B. Telefonnummer'}
                onChange={e => set(i, { label: e.target.value })} /></div>
            <div className="row">
              <div className="field"><label className="f" htmlFor={`qk_${q.id}`}>Art</label>
                <select id={`qk_${q.id}`} value={q.kind} onChange={e => set(i, { kind: e.target.value as QuestionKind })}>
                  {(Object.keys(KIND_LABEL) as QuestionKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select></div>
              <label className="check field" style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={q.required} onChange={e => set(i, { required: e.target.checked })} />
                <span>{q.kind === 'check' ? 'muss angehakt werden' : 'Pflichtfeld'}</span>
              </label>
            </div>
            {q.kind === 'choice' && <div className="field"><label className="f" htmlFor={`qo_${q.id}`}>Antworten, eine pro Zeile</label>
              <textarea id={`qo_${q.id}`} rows={3} value={q.optionsText} onChange={e => set(i, { optionsText: e.target.value })} /></div>}
            <div className="q-actions">
              <button type="button" className="btn ghost sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Frage ${i + 1} nach oben`}>↑</button>
              <button type="button" className="btn ghost sm" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Frage ${i + 1} nach unten`}>↓</button>
              <button type="button" className="btn sm danger" onClick={() => setList(l => l.filter((_, j) => j !== i))}>Entfernen</button>
            </div>
          </li>
        ))}
      </ol>
      {list.length < MAX_QUESTIONS && (
        <button type="button" className="btn ghost sm" onClick={() => setList(l => [...l, { id: newId(), label: '', kind: 'text', required: false, options: [], optionsText: '' }])}>
          + Frage hinzufügen
        </button>
      )}
      {initial.length > 0 && <p className="hint">Geänderte Fragen gelten für neue Buchungen. Bisherige Antworten bleiben, wie sie gegeben wurden.</p>}
    </>
  );
}
