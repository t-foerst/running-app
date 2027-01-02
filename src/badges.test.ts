import { describe as group, expect, it } from 'vitest'
import { DEFAULT_BADGES, describe, evaluate, recordHolder, scoreboard, type Rule } from './badges'
import { daysLeft, dayStreak, fastest, inChallenge, inPeriod, isOver, parseTime, personStats, timeOver, type Run } from './model'

let n = 0
/** Lauf am Tag d (0 = Montag, 4.1.2027), Ortszeit */
const MON = Date.UTC(2027, 0, 4) / 86400000
const run = (d: number, km: number, min = km * 6, extra: Partial<Run> & { at?: number } = {}): Run => {
  const { at = 12 * 60, ...rest } = extra
  return { id: `r${n++}`, person: 'a', tz: 60, start: (MON + d) * 86400000 + (at - 60) * 60000, dist: km * 1000, dur: min * 60, source: 'manual', ...rest }
}
const ev = (rule: Rule, runs: Run[], repeat = false) => evaluate({ rule, repeat }, 'a', runs, new Map([['a', runs]]))

group('Serien', () => {
  const streak: Rule = { type: 'streak', unit: 'day', min: 7, perWeek: 1 }
  it('7 Tage in Folge, auch über den Wochenwechsel', () => {
    const e = ev(streak, [3, 4, 5, 6, 7, 8, 9].map((d) => run(d, 3)))
    expect(e).toEqual({ count: 1, last: MON + 9, progress: 1 })
  })
  it('eine Lücke unterbricht, zwei Läufe am Tag zählen einmal', () => {
    const e = ev(streak, [0, 1, 1, 2, 4, 5, 6].map((d) => run(d, 3)))
    expect(e.count).toBe(0)
    expect(e.progress).toBeCloseTo(3 / 7)
  })
  it('wiederholbar: 14 Tage ergeben zwei', () => {
    const runs = Array.from({ length: 15 }, (_, d) => run(d, 3))
    expect(ev(streak, runs, true).count).toBe(2)
    expect(ev(streak, runs, false).count).toBe(1)
  })
  it('Wochenserie mit Mindestzahl an Tagen', () => {
    const rule: Rule = { type: 'streak', unit: 'week', min: 2, perWeek: 2 }
    expect(ev(rule, [0, 2, 7, 9].map((d) => run(d, 3)))).toMatchObject({ count: 1, last: MON + 9 })
    expect(ev(rule, [0, 2, 7].map((d) => run(d, 3))).count).toBe(0)
  })
  it('aktuelle Serie lebt bis zum Ende des Folgetags', () => {
    const runs = [0, 1, 2].map((d) => run(d, 3))
    expect(dayStreak(runs, MON + 2).current).toBe(3)
    expect(dayStreak(runs, MON + 3).current).toBe(3)
    expect(dayStreak(runs, MON + 4)).toEqual({ current: 0, longest: 3 })
  })
})

group('Summen', () => {
  it('Kilometer insgesamt, mehrfach in einem Lauf', () => {
    const rule: Rule = { type: 'sum', metric: 'km', window: 'all', min: 10 }
    expect(ev(rule, [run(0, 9), run(1, 12)], true)).toMatchObject({ count: 2, last: MON + 1 })
    expect(ev(rule, [run(0, 4)]).progress).toBeCloseTo(0.4)
  })
  it('Woche: So und Mo gehören nicht zusammen', () => {
    const rule: Rule = { type: 'sum', metric: 'km', window: 'week', min: 20 }
    expect(ev(rule, [run(6, 10), run(7, 10)]).count).toBe(0)
    expect(ev(rule, [run(7, 10), run(8, 10)]).count).toBe(1)
  })
  it('Lauftage zählen pro Tag nur einmal', () => {
    expect(ev({ type: 'sum', metric: 'days', window: 'week', min: 3 }, [run(0, 2), run(0, 2), run(1, 2)]).count).toBe(0)
  })
  it('einmalige Abzeichen behalten das erste Datum', () => {
    expect(ev({ type: 'sum', metric: 'km', window: 'run', min: 10 }, [run(0, 10), run(5, 11)]).last).toBe(MON)
  })
  it('unsinnige Zielwerte vergeben nichts', () => {
    expect(ev({ type: 'sum', metric: 'km', window: 'all', min: 0 }, [run(0, 9)], true).count).toBe(0)
  })
})

group('Zeiten und Rekorde', () => {
  it('rechnet längere Läufe herunter, kürzere zählen nicht', () => {
    expect(timeOver(run(0, 12, 72), 10000)).toBe(3600)
    expect(timeOver(run(0, 9.9, 40), 10000)).toBeNull()
    expect(timeOver(run(0, 9.96, 50), 10000)).not.toBeNull()
  })
  it('nutzt gemessene Teilstrecken, wenn vorhanden', () => {
    const r = run(0, 12, 72, { best: { '10000': 3300, '21097': 1 } })
    expect(timeOver(r, 10000)).toBe(3300)
    expect(fastest([run(0, 10, 58), r], 10000)!.run.id).toBe(r.id)
  })
  it('Zeitziel', () => {
    const rule: Rule = { type: 'time', km: 10, maxSec: 3599 }
    expect(ev(rule, [run(0, 10, 60)]).count).toBe(0)
    expect(ev(rule, [run(0, 10, 59)]).count).toBe(1)
  })
  it('Rekord gehört genau einer Person, Gleichstand dem Früheren', () => {
    const rule = { type: 'record', what: 'fastest', km: 10 } as const
    const all = new Map([['a', [run(3, 10, 50)]], ['b', [run(1, 10, 50)]], ['c', [run(0, 5, 10)]], ['d', []]])
    expect(recordHolder(rule, all)!.person).toBe('b')
    expect(evaluate({ rule, repeat: false }, 'a', all.get('a')!, all).count).toBe(0)
  })
  it('kein Höhenmeter-Rekord ohne Höhenmeter', () => {
    expect(recordHolder({ type: 'record', what: 'climb', km: 0 }, new Map([['a', [run(0, 5)]]]))).toBeNull()
  })
})

group('Sonstiges', () => {
  it('Uhrzeit über Mitternacht, in Ortszeit', () => {
    const rule: Rule = { type: 'clock', from: 1320, to: 240, min: 1 }
    expect(ev(rule, [run(0, 5, 30, { at: 23 * 60 })]).count).toBe(1)
    expect(ev(rule, [run(0, 5, 30, { at: 60 })]).count).toBe(1)
    expect(ev(rule, [run(0, 5, 30, { at: 240 })]).count).toBe(0)
  })
  it('Zeiträume der Rangliste', () => {
    expect(inPeriod(run(6, 5), 'week', MON + 7)).toBe(false)
    expect(inPeriod(run(6, 5), 'month', MON + 7)).toBe(true)
  })
  it('nur 2027 zählt, nach Ortszeit', () => {
    const at = (iso: string, tz: number) => inChallenge({ ...run(0, 5), start: Date.parse(iso), tz })
    expect(at('2026-12-31T22:59:00Z', 60)).toBe(false)
    expect(at('2026-12-31T23:30:00Z', 60)).toBe(true)
    expect(at('2027-12-31T22:59:00Z', 60)).toBe(true)
    expect(at('2027-12-31T23:30:00Z', 60)).toBe(false)
  })
  it('Countdown und Ende', () => {
    const d = (iso: string) => Date.parse(iso) / 86400000
    expect([daysLeft(d('2027-01-01')), daysLeft(d('2027-12-31')), daysLeft(d('2028-01-01'))]).toEqual([365, 1, 0])
    expect([isOver(d('2027-12-31')), isOver(d('2028-01-01'))]).toEqual([false, true])
  })
  it('Wochendiagramm beginnt frühestens mit der ersten Woche', () => {
    const w = personStats([run(0, 5)], MON).weeks
    expect(w.length).toBe(12)
    expect(w.findIndex((x) => x.now)).toBe(1)
    expect(w[1].dist).toBe(5000)
  })
  it('Zeiten lesen', () => {
    expect([parseTime('52:30'), parseTime('1:02:03'), parseTime('abc'), parseTime('45'), parseTime('5:75')]).toEqual([3150, 3723, null, null, null])
  })
  it('Statistik und Punkte ohne Läufe bleiben endlich', () => {
    expect(personStats([], MON)).toMatchObject({ dist: 0, pace: 0, bestWeek: 0, longest: null, weekday: null })
    expect(scoreboard(DEFAULT_BADGES, new Map([['a', []]])).points.get('a')).toBe(0)
  })
  it('Punkte: Anzahl mal Wert, inaktive zählen nicht', () => {
    const b = DEFAULT_BADGES.filter((x) => ['lauf-5', 'erster'].includes(x.id))
    const all = new Map([['a', [run(0, 5), run(1, 6)]]])
    expect(scoreboard(b, all).points.get('a')).toBe(20)
    expect(scoreboard(b.map((x) => ({ ...x, active: false })), all).points.get('a')).toBe(0)
  })
  it('Deckel: nur die ersten zählen, Punkte und Datum bleiben dann stehen', () => {
    const rule: Rule = { type: 'clock', from: 240, to: 420, min: 1 }
    const runs = [0, 1, 2, 3].map((d) => run(d, 5, 30, { at: 360 }))
    const e = (repeat: boolean, max?: number) => evaluate({ rule, repeat, max }, 'a', runs, new Map())
    expect(e(true, 2)).toEqual({ count: 2, last: MON + 1, progress: 1 })
    expect([e(true, 9).count, e(true).count, e(false, 3).count]).toEqual([4, 4, 1])
    const b = { ...DEFAULT_BADGES[0], rule, repeat: true, max: 2, points: 20 }
    expect(scoreboard([b], new Map([['a', runs]])).points.get('a')).toBe(40)
  })
  it('Deckel gilt für jede wiederholbare Regelart', () => {
    const runs = Array.from({ length: 28 }, (_, d) => run(d, 10))
    const rules: Rule[] = [
      { type: 'sum', metric: 'km', window: 'all', min: 10 }, { type: 'sum', metric: 'km', window: 'run', min: 5 },
      { type: 'streak', unit: 'day', min: 3, perWeek: 1 }, { type: 'time', km: 10, maxSec: 3600 }, { type: 'clock', from: 600, to: 800, min: 2 },
    ]
    for (const rule of rules) expect(evaluate({ rule, repeat: true, max: 3 }, 'a', runs, new Map()).count).toBe(3)
  })
  it('Regeltexte', () => {
    expect(describe({ type: 'time', km: 10, maxSec: 3599 })).toBe('10 km in höchstens 59:59')
    expect(describe({ type: 'time', km: 21, maxSec: 7205 })).toBe('21 km in höchstens 2:00:05')
  })
})
