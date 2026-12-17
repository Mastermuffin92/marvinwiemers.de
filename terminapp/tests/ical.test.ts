import { describe, expect, it } from 'vitest';
import { parseBusy } from '../src/lib/ical';

const cal = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\n${body.trim().split('\n').map(l => l.trim()).join('\r\n')}\r\nEND:VCALENDAR\r\n`;
const opts = { from: new Date('2031-03-01T00:00:00Z'), to: new Date('2031-04-30T00:00:00Z'), timezone: 'Europe/Berlin' };
const iso = (list: { start: Date; end: Date }[]) => list.map(i => [i.start.toISOString(), i.end.toISOString()]);

const BERLIN_TZ = `
BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

describe('parseBusy', () => {
  it('liest Einzeltermine in UTC und mit Zeitzone (Google-Format)', () => {
    const r = parseBusy(cal(`${BERLIN_TZ}
      BEGIN:VEVENT
      UID:1
      DTSTART:20310305T090000Z
      DTEND:20310305T100000Z
      SUMMARY:Geheim
      END:VEVENT
      BEGIN:VEVENT
      UID:2
      DTSTART;TZID=Europe/Berlin:20310401T140000
      DTEND;TZID=Europe/Berlin:20310401T153000
      END:VEVENT`), opts);
    expect(iso(r)).toEqual([
      ['2031-03-05T09:00:00.000Z', '2031-03-05T10:00:00.000Z'],
      ['2031-04-01T12:00:00.000Z', '2031-04-01T13:30:00.000Z'], // Sommerzeit: UTC+2
    ]);
  });

  it('versteht Outlook-Zeitzonen (Windows-Namen mit Definition und ohne)', () => {
    const r = parseBusy(cal(`
      BEGIN:VTIMEZONE
      TZID:W. Europe Standard Time
      BEGIN:STANDARD
      DTSTART:16010101T030000
      TZOFFSETFROM:+0200
      TZOFFSETTO:+0100
      RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
      END:STANDARD
      BEGIN:DAYLIGHT
      DTSTART:16010101T020000
      TZOFFSETFROM:+0100
      TZOFFSETTO:+0200
      RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
      END:DAYLIGHT
      END:VTIMEZONE
      BEGIN:VEVENT
      UID:a
      DTSTART;TZID=W. Europe Standard Time:20310305T100000
      DTEND;TZID=W. Europe Standard Time:20310305T110000
      END:VEVENT
      BEGIN:VEVENT
      UID:b
      DTSTART;TZID=GMT Standard Time:20310306T100000
      DTEND;TZID=GMT Standard Time:20310306T110000
      END:VEVENT
      BEGIN:VEVENT
      UID:c
      DTSTART:20310307T100000
      DTEND:20310307T110000
      END:VEVENT`), opts);
    expect(iso(r)).toEqual([
      ['2031-03-05T09:00:00.000Z', '2031-03-05T10:00:00.000Z'],
      ['2031-03-06T10:00:00.000Z', '2031-03-06T11:00:00.000Z'], // London
      ['2031-03-07T09:00:00.000Z', '2031-03-07T10:00:00.000Z'], // ohne Zeitzone → Zeitzone des Gastgebers
    ]);
  });

  it('ignoriert freie und abgesagte Termine', () => {
    const r = parseBusy(cal(`
      BEGIN:VEVENT
      UID:1
      DTSTART:20310305T090000Z
      DTEND:20310305T100000Z
      TRANSP:TRANSPARENT
      END:VEVENT
      BEGIN:VEVENT
      UID:2
      DTSTART:20310306T090000Z
      DTEND:20310306T100000Z
      STATUS:CANCELLED
      END:VEVENT`), opts);
    expect(r).toEqual([]);
  });

  it('ganztägige Termine blockieren den Tag in der Zeitzone des Gastgebers – außer abgeschaltet', () => {
    const body = `
      BEGIN:VEVENT
      UID:1
      DTSTART;VALUE=DATE:20310310
      DTEND;VALUE=DATE:20310312
      SUMMARY:Urlaub
      END:VEVENT`;
    expect(iso(parseBusy(cal(body), opts))).toEqual([['2031-03-09T23:00:00.000Z', '2031-03-11T23:00:00.000Z']]);
    expect(parseBusy(cal(body), { ...opts, ignoreAllDay: true })).toEqual([]);
  });

  it('entfaltet Serien mit Ausnahmen, verschobenen und abgesagten Einzelterminen', () => {
    const r = parseBusy(cal(`${BERLIN_TZ}
      BEGIN:VEVENT
      UID:serie
      DTSTART;TZID=Europe/Berlin:20310303T180000
      DTEND;TZID=Europe/Berlin:20310303T190000
      RRULE:FREQ=WEEKLY;COUNT=5
      EXDATE;TZID=Europe/Berlin:20310310T180000
      END:VEVENT
      BEGIN:VEVENT
      UID:serie
      RECURRENCE-ID;TZID=Europe/Berlin:20310317T180000
      DTSTART;TZID=Europe/Berlin:20310318T200000
      DTEND;TZID=Europe/Berlin:20310318T210000
      END:VEVENT
      BEGIN:VEVENT
      UID:serie
      RECURRENCE-ID;TZID=Europe/Berlin:20310324T180000
      DTSTART;TZID=Europe/Berlin:20310324T180000
      DTEND;TZID=Europe/Berlin:20310324T190000
      STATUS:CANCELLED
      END:VEVENT`), opts);
    expect(iso(r)).toEqual([
      ['2031-03-03T17:00:00.000Z', '2031-03-03T18:00:00.000Z'],
      // 10.3. per EXDATE gestrichen, 17.3. auf 18.3. 20 Uhr verschoben, 24.3. abgesagt
      ['2031-03-18T19:00:00.000Z', '2031-03-18T20:00:00.000Z'],
      ['2031-03-31T16:00:00.000Z', '2031-03-31T17:00:00.000Z'], // Sommerzeit
    ]);
  });

  it('endlose Serien seit Jahren werden nur im Fenster geliefert', () => {
    const r = parseBusy(cal(`
      BEGIN:VEVENT
      UID:taeglich
      DTSTART:20100101T070000Z
      DTEND:20100101T073000Z
      RRULE:FREQ=DAILY
      END:VEVENT`), { ...opts, to: new Date('2031-03-04T00:00:00Z') });
    expect(r.length).toBe(3);
    expect(r[0].start.toISOString()).toBe('2031-03-01T07:00:00.000Z');
  });

  it('fasst überlappende Termine zusammen und wirft bei Unsinn', () => {
    const r = parseBusy(cal(`
      BEGIN:VEVENT
      UID:1
      DTSTART:20310305T090000Z
      DTEND:20310305T100000Z
      END:VEVENT
      BEGIN:VEVENT
      UID:2
      DTSTART:20310305T093000Z
      DURATION:PT1H
      END:VEVENT`), opts);
    expect(iso(r)).toEqual([['2031-03-05T09:00:00.000Z', '2031-03-05T10:30:00.000Z']]);
    expect(() => parseBusy('<html>Login</html>', opts)).toThrow();
  });
});

describe('eigene Einträge und Zeilenfaltung (Stufe 6)', async () => {
  const { buildIcs, fold } = await import('../src/lib/ics');
  it('Einträge dieser App blockieren beim Lesen nicht zusätzlich', () => {
    const own = buildIcs({ uid: 'abc-h1', start: new Date('2031-03-05T09:00:00Z'), end: new Date('2031-03-05T10:00:00Z'), summary: 'Massage', invite: false });
    expect(parseBusy(own, opts)).toEqual([]);
    const other = own.replace('UID:abc-h1@termine', 'UID:fremd@example.com');
    expect(parseBusy(other, opts)).toHaveLength(1);
  });
  it('lange Zeilen werden gefaltet, ohne Umlaute zu zerteilen, und bleiben lesbar', () => {
    const line = 'DESCRIPTION:' + 'Ölmassage für Anna Müller – bitte klingeln. '.repeat(6);
    const f = fold(line);
    for (const part of f.split('\r\n')) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75);
    expect(f.split('\r\n').map((p, i) => i ? p.slice(1) : p).join('')).toBe(line);
    const ics = buildIcs({ uid: 'x', start: new Date('2031-03-05T09:00:00Z'), end: new Date('2031-03-05T10:00:00Z'), summary: 'S', description: line.slice(12) });
    expect(ics).toContain('\r\n ');
  });
});
