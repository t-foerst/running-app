import { describe, expect, it } from 'vitest'
import type { Badge, Rule } from './badges'
import { bundle, news, wants, type Device } from './events'
import type { Person, Run } from './model'
import { finishedMonths, recap } from './recap'

const P = (id: string): Person => ({ id, name: id[0].toUpperCase() + id.slice(1), emoji: '' })
const people = [P('anna'), P('ben'), P('cem')]
let n = 0
const run = (person: string, iso: string, km: number, x: Partial<Run> = {}): Run =>
  ({ id: 'r' + n++, person, start: Date.parse(iso + 'T12:00:00Z'), tz: 60, dist: km * 1000, dur: km * 330, source: 'manual', ...x })
const badge = (id: string, points: number, rule: Rule, repeat = false): Badge => ({ id, name: id, emoji: '🏅', desc: '', points, active: true, repeat, order: 0, rule })
const ten = badge('Zehner', 15, { type: 'sum', metric: 'km', window: 'run', min: 10 }, true)
const fast = badge('Pokal', 100, { type: 'record', what: 'fastest', km: 5 })
const now = Date.parse('2027-03-10T18:00:00Z')
const diff = (b: Badge[], before: Run[], after: Run[], old = b) => news(people, b, old, before, after, now)

describe('Neuigkeiten', () => {
  it('neuer Lauf geht an alle anderen, Abzeichen steht mit drin', () => {
    const notes = diff([ten], [], [run('anna', '2027-03-10', 10)])
    expect(notes[0]).toMatchObject({ kind: 'runs', not: 'anna', title: 'Anna ist 10,0 km gelaufen', body: '55:00, 5:30 /km. Neu: „Zehner“' })
    expect(notes[1]).toMatchObject({ kind: 'badges', to: 'anna', title: 'Abzeichen geschafft: Zehner', body: '+15 Punkte' })
  })
  it('Aufstieg in die nächste Wochenstufe meldet nur den Zuwachs', () => {
    const week: Badge = { ...badge('Woche', 3, { type: 'weekly', min: 2 }, true), levels: [{ at: 2, points: 3 }, { at: 3, points: 6 }] }
    const two = [run('anna', '2027-03-08', 4), run('anna', '2027-03-09', 4)]
    const notes = diff([week], two, [...two, run('anna', '2027-03-10', 4)])
    expect(notes.find((x) => x.to === 'anna')).toMatchObject({ title: 'Abzeichen geschafft: Woche (3 Läufe)', body: '+3 Punkte' })
  })
  it('nichts geändert, nichts gemeldet; auch bei geänderter Regel', () => {
    const r = [run('anna', '2027-03-10', 10)]
    expect(diff([ten], r, r)).toEqual([])
    expect(diff([{ ...ten, points: 99 }, fast], r, r)).toEqual([])
  })
  it('Nachträge alter Läufe stören die anderen nicht', () => {
    const notes = diff([ten], [], [run('anna', '2027-01-05', 10), run('anna', '2027-01-06', 10)])
    expect(notes.map((x) => x.to)).toEqual(['anna'])
  })
  it('mehrere Läufe werden eine Nachricht', () => {
    const notes = diff([], [], [run('anna', '2027-03-09', 4), run('anna', '2027-03-10', 6)])
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ title: 'Anna war 2-mal laufen', body: 'Zusammen 10,0 km' })
  })
  it('Rekord verloren und Führungswechsel', () => {
    const a = run('anna', '2027-03-01', 5)
    const notes = diff([fast], [a], [a, run('ben', '2027-03-10', 5, { dur: 1200 })])
    expect(notes.find((x) => x.to === 'anna')!.title).toBe('Ben hat dir „Pokal“ abgenommen')
    expect(notes.find((x) => x.to === 'ben' && x.path === '#/board')!.title).toBe('Du führst jetzt die Challenge an')
  })
  it('wer nach einer Löschung aufrückt, hat nichts geschafft', () => {
    const a = run('anna', '2027-03-01', 5), b = run('ben', '2027-03-02', 5, { dur: 1200 })
    expect(diff([fast], [a, b], [a]).filter((x) => x.path !== '#/board')).toEqual([])
  })
  it('Applaus nur für neue Klatscher', () => {
    const r = run('anna', '2027-03-08', 5, { kudos: ['ben'] })
    const notes = diff([], [r], [{ ...r, kudos: ['ben', 'cem'] }])
    expect(notes).toEqual([{ kind: 'kudos', to: 'anna', title: 'Cem applaudiert dir', body: 'Für deinen Lauf über 5,0 km', path: '#/run/' + r.id }])
  })
  it('von Hand verliehenes Abzeichen', () => {
    const m = (p: string[]) => badge('Pechvogel', 5, { type: 'manual', people: p })
    expect(diff([m(['cem'])], [], [], [m([])]).map((x) => x.to ?? 'alle außer ' + x.not)).toEqual(['cem', 'alle außer cem'])
  })
  it('Empfänger nach Einstellung, ohne Dopplung', () => {
    const d = (person: string, prefs: Device['prefs']): Device => ({ id: person, person, token: 't', prefs })
    const notes = diff([ten], [], [run('anna', '2027-03-10', 10)])
    const got = (x: Device) => notes.filter((m) => wants(x, m)).map((m) => m.kind)
    expect(got(d('anna', { runs: true, badges: true }))).toEqual(['badges'])
    expect(got(d('ben', { runs: true, badges: true }))).toEqual(['runs'])
    expect(got(d('ben', { badges: true }))).toEqual(['badges'])
    expect(got(d('ben', {}))).toEqual([])
  })
  it('ein Durchgang, eine Nachricht je Gerät', () => {
    const all = { runs: true, badges: true, kudos: true, recap: true }
    const a = run('anna', '2027-03-01', 5)
    const notes = [...diff([fast], [a], [{ ...a, kudos: ['cem'] }, run('ben', '2027-03-10', 5, { dur: 1200 })]),
      { kind: 'recap' as const, title: 'Rückblick', body: 'x', path: '#/recap/2027-02' }]
    const got = bundle({ id: 'x', person: 'anna', token: 't', prefs: all }, notes)
    expect(got).toHaveLength(2)
    expect(got[0].title).toBe('Ben ist 5,0 km gelaufen')
    expect(got[0].body.split('\n').slice(1)).toEqual(['Ben hat dir „Pokal“ abgenommen', 'Ben führt jetzt die Challenge an', 'Cem applaudiert dir'])
    expect(got[1].title).toBe('Rückblick')
    expect(bundle({ id: 'x', person: 'anna', token: 't', prefs: {} }, notes)).toEqual([])
  })
})

describe('Monatsrückblick', () => {
  const day = (iso: string) => Date.parse(iso) / 86400000
  const runsOf = new Map([
    ['anna', [run('anna', '2027-01-10', 10), run('anna', '2027-02-01', 20), run('anna', '2027-03-01', 99)]],
    ['ben', [run('ben', '2027-02-02', 10)]],
  ])
  it('nur abgeschlossene Monate', () => {
    expect(finishedMonths(day('2027-01-31'))).toEqual([])
    expect(finishedMonths(day('2027-03-01'))).toEqual(['2027-02', '2027-01'])
    expect(finishedMonths(day('2028-02-01'))).toHaveLength(12)
  })
  it('vergleicht mit dem Vormonat und ignoriert spätere Läufe', () => {
    const r = recap('2027-02', people, runsOf, [ten])
    expect([r.dist, r.before, r.count]).toEqual([30000, 10000, 2])
    expect(r.text).toBe('Im Februar seid ihr zusammen 30,0 km gelaufen, verteilt auf 2 Läufe. Das sind 200 % mehr als im Januar. Am weitesten kam Anna mit 20,0 km. Die Challenge führt Anna mit 65,7 Punkten an.')
  })
  it('leerer Monat', () => expect(recap('2027-04', people, new Map(), [ten]).text).toContain('niemand gelaufen'))
})
