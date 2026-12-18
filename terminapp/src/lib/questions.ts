/** Zusatzfragen einer Terminart und die Antworten einer Buchung. */

export type QuestionKind = 'text' | 'long' | 'choice' | 'check';
export interface Question { id: string; label: string; kind: QuestionKind; required: boolean; options: string[] }
/** Antwort wird mit dem Fragetext gespeichert – spätere Änderungen an der Frage verfälschen alte Buchungen nicht. */
export interface Answer { q: string; a: string }

export const KIND_LABEL: Record<QuestionKind, string> = {
  text: 'Kurzer Text', long: 'Langer Text', choice: 'Auswahl', check: 'Häkchen',
};
export const MAX_QUESTIONS = 10;
const MAX_OPTIONS = 20;

export class QuestionError extends Error {}

/** Prüft und bereinigt die Fragen aus dem Admin-Formular (JSON). */
export function parseQuestions(raw: string): Question[] {
  let data: unknown;
  try { data = JSON.parse(raw || '[]'); } catch { throw new QuestionError('Die Zusatzfragen konnten nicht gelesen werden.'); }
  if (!Array.isArray(data)) throw new QuestionError('Die Zusatzfragen konnten nicht gelesen werden.');
  if (data.length > MAX_QUESTIONS) throw new QuestionError(`Höchstens ${MAX_QUESTIONS} Zusatzfragen.`);
  const seen = new Set<string>();
  return data.map((d: Partial<Question>, i): Question => {
    const label = String(d.label ?? '').trim().replace(/\s+/g, ' ');
    if (!label) throw new QuestionError(`Frage ${i + 1} hat keinen Text.`);
    if (label.length > 200) throw new QuestionError(`Frage ${i + 1} ist zu lang (max. 200 Zeichen).`);
    const kind = (['text', 'long', 'choice', 'check'] as const).find(k => k === d.kind);
    if (!kind) throw new QuestionError(`Frage ${i + 1}: unbekannte Art.`);
    let id = String(d.id ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
    if (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10);
    seen.add(id);
    const options = kind === 'choice'
      ? [...new Set((Array.isArray(d.options) ? d.options : []).map(o => String(o).trim()).filter(Boolean))]
      : [];
    if (kind === 'choice' && options.length < 2) throw new QuestionError(`Frage ${i + 1}: eine Auswahl braucht mindestens zwei Antworten.`);
    if (options.length > MAX_OPTIONS || options.some(o => o.length > 100)) throw new QuestionError(`Frage ${i + 1}: zu viele oder zu lange Antworten.`);
    return { id, label, kind, required: Boolean(d.required), options };
  });
}

/** Liest die Antworten aus dem Buchungsformular (Felder `q_<id>`) und prüft Pflichtfragen. */
export function readAnswers(questions: Question[], get: (name: string) => string | null): Answer[] {
  return questions.map(q => {
    const raw = (get(`q_${q.id}`) ?? '').trim();
    if (q.kind === 'check') {
      const on = raw === 'on';
      if (q.required && !on) throw new QuestionError(`Bitte bestätige: „${q.label}“`);
      return { q: q.label, a: on ? 'Ja' : 'Nein' };
    }
    if (q.kind === 'choice' && raw && !q.options.includes(raw)) throw new QuestionError(`Bitte wähle bei „${q.label}“ eine der Antworten.`);
    if (q.required && !raw) throw new QuestionError(`Bitte beantworte: „${q.label}“`);
    if (raw.length > (q.kind === 'long' ? 2000 : 300)) throw new QuestionError(`Die Antwort auf „${q.label}“ ist zu lang.`);
    return { q: q.label, a: raw };
  }).filter(a => a.a !== '');
}
