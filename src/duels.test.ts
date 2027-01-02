import { describe, expect, it } from 'vitest'
import { atStake, canAnswer, canCancel, duelPoints, duelState, standings, type Duel } from './duels'
import { duelMarks, duelNews } from './events'
import type { Person, Run } from './model'

const D = Date.parse('2027-03-01') / 86400000
let n = 0
const run = (person: string, day: number, km: number, min = km * 6): Run =>
  ({ id: 'r' + n++, person, start: (D + day) * 86400000 + 36000000, tz: 60, dist: km * 1000, dur: min * 60, source: 'manual' })
const duel = (x: Partial<Duel> = {}): Duel => ({ id: 'd', from: 'a', invited: ['b', 'c'], kind: 'dist', stake: 10, start: D, end: D + 6, answers: { b: 'yes', c: 'yes' }, ...x })
const of = (...runs: Run[]) => new Map(['a', 'b', 'c'].map((p) => [p, runs.filter((r) => r.person === p)]))
const deltas = (d: Duel, m: Map<string, Run[]>) => Object.fromEntries(standings(d, m).map((s) => [s.person, s.delta]))

describe('Duelle', () => {
  it('Sieger bekommt alle Einsätze, gezählt wird nur der Zeitraum', () => {
    const m = of(run('a', 0, 5), run('b', 6, 8), run('a', 7, 50), run('a', -1, 50))
    expect(deltas(duel(), m)).toEqual({ b: 20, a: -10, c: -10 })
    expect(standings(duel(), m).map((s) => s.place)).toEqual([1, 2, null])
  })
  it('Gleichstand teilt den Topf; läuft niemand, passiert nichts', () => {
    expect(deltas(duel(), of(run('a', 0, 5), run('b', 1, 5)))).toEqual({ a: 5, b: 5, c: -10 })
    expect(deltas(duel(), of())).toEqual({ a: 0, b: 0, c: 0 })
  })
  it('bei Zeiten gewinnt der Schnellste, ohne Zeit verliert man', () => {
    expect(deltas(duel({ kind: 'fast5' }), of(run('a', 0, 5, 25), run('b', 0, 10, 48), run('c', 0, 4, 10)))).toEqual({ b: 20, a: -10, c: -10 })
  })
  it('wer nicht annimmt, spielt nicht mit', () => {
    expect(deltas(duel({ answers: { b: 'yes', c: 'no' } }), of(run('c', 0, 50), run('a', 0, 1)))).toEqual({ a: 10, b: -10 })
  })
  it('Ablauf', () => {
    expect([D - 1, D, D + 6, D + 7].map((t) => duelState(duel(), t))).toEqual(['open', 'running', 'running', 'done'])
    const open = duel({ answers: {} })
    expect([D, D + 1].map((t) => duelState(open, t))).toEqual(['open', 'void'])
    expect(duelState(duel({ answers: { b: 'no', c: 'no' } }), D - 1)).toBe('void')
    expect([canAnswer(open, 'b', D), canAnswer(open, 'b', D + 1), canAnswer(open, 'a', D), canAnswer(duel(), 'b', D)]).toEqual([true, false, false, false])
    expect([canCancel(open, 'a', D), canCancel(duel(), 'a', D), canCancel(open, 'b', D)]).toEqual([true, false, false])
  })
  it('Punkte fließen erst nach dem Ende, bis dahin sind sie gebunden', () => {
    const m = of(run('a', 0, 5))
    expect([...duelPoints([duel()], m, D + 6)]).toEqual([])
    expect(duelPoints([duel(), duel({ id: 'e' })], m, D + 7).get('a')).toBe(40)
    expect([atStake([duel()], 'b', D), atStake([duel()], 'b', D + 7)]).toEqual([10, 0])
  })
  it('Nachrichten: Einladung, Antwort, Ergebnis, nichts doppelt', () => {
    const people: Person[] = [['a', 'Anna'], ['b', 'Ben'], ['c', 'Cem']].map(([id, name]) => ({ id, name, emoji: '' }))
    const fresh = duel({ answers: {} })
    expect(duelNews(people, [fresh], {}, [], D - 1).map((x) => [x.to, x.title])).toEqual([['b', 'Anna fordert dich heraus'], ['c', 'Anna fordert dich heraus']])
    const marks = duelMarks([fresh], D - 1)
    expect(duelNews(people, [fresh], marks, [], D - 1)).toEqual([])
    expect(duelNews(people, [duel({ answers: { b: 'yes' } })], marks, [], D - 1).map((x) => [x.to, x.title])).toEqual([['a', 'Ben nimmt deine Herausforderung an']])
    const end = duelNews(people, [duel()], duelMarks([duel()], D), [run('b', 1, 5)], D + 7)
    expect(end.map((x) => [x.to, x.title])).toEqual([['b', 'Duell gewonnen!'], ['a', 'Duell verloren gegen Ben'], ['c', 'Duell verloren gegen Ben']])
    expect(end[0].body).toBe('Meiste Kilometer, 1.3. bis 7.3., +20 Punkte')
    expect(duelNews(people, [duel()], duelMarks([duel()], D + 7), [], D + 8)).toEqual([])
  })
})
