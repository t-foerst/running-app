import { describe as group, expect, it } from 'vitest'
import { categoryOf, DEFAULT_BADGES, describe, evaluate, groupOf, recordHolder, reorder, scoreboard, upgrade, type Badge, type Rule } from './badges'
import { daysLeft, dayStreak, fastest, inChallenge, inPeriod, isOver, parseTime, personStats, runPoints, timeOver, trend, type Run } from './model'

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
    expect(e).toMatchObject({ count: 1, last: MON + 9, progress: 1 })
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
  it('Verlauf: Wochen ab der ersten der Challenge, Tage, Monate', () => {
    const runs = [run(0, 5, 30, { hr: 150 }), run(1, 10, 50), run(30, 4, 20, { hr: 170 })]
    const w = trend(runs, 'dist', 'months', MON)
    expect([w.length, w[0].value, w[1].value, w[1].runs]).toEqual([13, null, 15, 2])
    expect(trend(runs, 'pace', 'months', MON)[1].value).toBeCloseTo(4800 / 15)
    const y = trend(runs, 'hr', 'year', MON + 30)
    expect([y.length, y[0].value, y[1].value, y[2].value]).toEqual([12, 150, 170, null])
    const d = trend(runs, 'points', 'weeks', MON + 30)
    expect([d.length, d.at(-1)!.value, d.at(-1)!.from]).toEqual([28, runPoints(runs[2]), MON + 30])
  })
  it('Zeiten lesen', () => {
    expect([parseTime('52:30'), parseTime('1:02:03'), parseTime('abc'), parseTime('45'), parseTime('5:75')]).toEqual([3150, 3723, null, null, null])
  })
  it('Statistik und Punkte ohne Läufe bleiben endlich', () => {
    expect(personStats([], MON)).toMatchObject({ dist: 0, pace: 0, bestWeek: 0, longest: null, weekday: null })
    expect(scoreboard(DEFAULT_BADGES, new Map([['a', []]])).points.get('a')).toBe(0)
  })
  it('Punkte: Anzahl mal Wert, inaktive zählen nicht', () => {
    const b = DEFAULT_BADGES.filter((x) => ['stufen-lauf', 'erster'].includes(x.id))
    const all = new Map([['a', [run(0, 5), run(1, 6)]]])
    expect(scoreboard(b, all).points.get('a')).toBe(31)
    expect(scoreboard(b.map((x) => ({ ...x, active: false })), all).points.get('a')).toBe(11)
  })
  it('Deckel: nur die ersten zählen, Punkte und Datum bleiben dann stehen', () => {
    const rule: Rule = { type: 'clock', from: 240, to: 420, min: 1 }
    const runs = [0, 1, 2, 3].map((d) => run(d, 5, 30, { at: 360 }))
    const e = (repeat: boolean, max?: number) => evaluate({ rule, repeat, max }, 'a', runs, new Map())
    expect(e(true, 2)).toMatchObject({ count: 2, last: MON + 1, progress: 1 })
    expect([e(true, 9).count, e(true).count, e(false, 3).count]).toEqual([4, 4, 1])
    const b = { ...DEFAULT_BADGES[0], rule, repeat: true, max: 2, points: 20 }
    expect(scoreboard([b], new Map([['a', runs]])).parts.get('a')!.badges).toBe(40)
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

group('Laufpunkte, Wochenstufen und neue Pokale', () => {
  it('Punkte = km × (km/h)² / 100', () => {
    expect(runPoints({ dist: 10000, dur: 3600 })).toBe(10)
    expect(runPoints({ dist: 5000, dur: 1500 })).toBe(7.2)
  })
  const tiers = DEFAULT_BADGES.filter((b) => b.rule.type === 'weekly')
  const points = (n: number) => scoreboard(tiers, new Map([['a', Array.from({ length: n }, (_, i) => run(i % 7, 3))]])).parts.get('a')!.badges
  it('je Woche zählt nur die höchste Stufe: 2 → 3, 3 → 6, 4 → 9', () => {
    expect([1, 2, 3, 4, 7, 9].map(points)).toEqual([0, 3, 6, 9, 18, 18])
  })
  it('jede Woche zählt neu, Datum ist der Lauf, der die Stufe geschafft hat', () => {
    const e = ev({ type: 'weekly', min: 2, max: 2 }, [0, 3, 7, 8, 9, 15, 20].map((d) => run(d, 3)), true)
    expect(e.hits.map((h) => h.day - MON)).toEqual([3, 20])
  })
  it('Erfolge nennen den Lauf', () => {
    const r = run(2, 10)
    expect(ev({ type: 'sum', metric: 'km', window: 'run', min: 10 }, [run(0, 5), r]).hits).toEqual([{ day: MON + 2, run: r.id }])
  })
  it('Wanderpokal für die meisten Läufe ab 3 km', () => {
    const all = new Map([['a', [run(0, 3), run(1, 3)]], ['b', [run(0, 2.9), run(1, 2), run(2, 8)]]])
    expect(recordHolder({ type: 'record', what: 'count', km: 3 }, all)).toMatchObject({ person: 'a', score: 2, day: MON + 1 })
  })
  it('Wanderpokal für Wochen in Folge mit mindestens 4 Läufen', () => {
    const week = (w: number, n: number) => Array.from({ length: n }, (_, i) => run(w * 7 + i, 3))
    const all = new Map([['a', [...week(0, 4), ...week(1, 3), ...week(2, 5)]], ['b', [...week(1, 4), ...week(2, 6)]], ['c', week(0, 3)]])
    expect(recordHolder({ type: 'record', what: 'weeks', km: 0, perWeek: 4 }, all)).toMatchObject({ person: 'b', score: 2, day: MON + 17 })
    expect(recordHolder({ type: 'record', what: 'weeks', km: 0, perWeek: 4 }, new Map([['c', week(0, 3)]]))).toBeNull()
  })
  it('Kategorien', () => {
    const of = (id: string) => categoryOf(DEFAULT_BADGES.find((b) => b.id === id)!)
    expect(['stufen-lauf', 'stufen-5k', 'stufen-woche', 'stufen-berg', 'erster'].map(of)).toEqual(['distanz', 'tempo', 'woche', 'extra', 'extra'])
    expect(['km-100', 'stufen-monat'].map(of)).toEqual(['distanz', 'woche'])
    expect(['rekord-5k', 'rekord-lang', 'rekord-km', 'rekord-laeufe', 'rekord-wochen'].map(of)).toEqual(['tempo', 'distanz', 'distanz', 'woche', 'woche'])
    expect(['rekord-5k', 'stufen-lauf', 'stufen-5k'].map((id) => groupOf(DEFAULT_BADGES.find((b) => b.id === id)!))).toEqual(['pokal', 'mehrfach', 'einmal'])
  })
  it('Umsortieren lässt andere Abzeichen an ihrem Platz, auch bei doppelten Nummern', () => {
    const list = ['a', 'b', 'c', 'd'].map((id, i) => ({ ...DEFAULT_BADGES[0], id, order: [0, 1, 1, 2][i] }))
    const after = new Map([...list.map((b) => [b.id, b.order] as const), ...reorder(list, ['d', 'a']).map((x) => [x.id, x.order] as const)])
    expect([...after].sort((x, y) => x[1] - y[1])).toEqual([['d', 0], ['b', 1], ['c', 2], ['a', 3]])
  })
})

group('Stufen', () => {
  const lv = (rule: Rule, repeat: boolean, levels: [number, number, number?][], runs: Run[]) =>
    evaluate({ rule, repeat, levels: levels.map(([at, points, max]) => ({ at, points, ...(max && { max }) })) }, 'a', runs, new Map())
  const dist: Rule = { type: 'sum', metric: 'km', window: 'run', min: 5 }
  const D: [number, number][] = [[5, 5], [10, 20], [21, 95]]
  it('jeder Lauf bringt die Punkte seiner höchsten Stufe', () => {
    const e = lv(dist, true, D, [run(0, 4), run(1, 6), run(2, 12), run(3, 10)])
    expect(e).toMatchObject({ count: 3, points: 45, best: 1, next: 2, last: MON + 3 })
    expect(e.hits.map((h) => h.level)).toEqual([0, 1, 1])
    expect(e.progress).toBeCloseTo(12 / 21)
  })
  it('ausgeschöpfte Stufe: die nächstniedrigere zählt', () => {
    const runs = [0, 1, 2, 3].map((d) => run(d, 10))
    expect(lv(dist, true, [[5, 5, 1], [10, 20, 2]], runs)).toMatchObject({ count: 3, points: 45 })
  })
  it('einmalig: höchste Stufe zählt, jede mit ihrem ersten Datum', () => {
    const rule: Rule = { type: 'time', km: 5, maxSec: 1799 }
    const e = lv(rule, false, [[1799, 20], [1499, 50], [1199, 120]], [run(0, 5, 29), run(1, 5, 24), run(2, 5, 28)])
    expect(e).toMatchObject({ points: 50, best: 1, next: 2 })
    expect(e.hits.map((h) => [h.level, h.day - MON])).toEqual([[0, 0], [1, 1]])
    expect(e.progress).toBeCloseTo(1199 / 1440)
  })
  it('Serien, Uhrzeiten und Gesamtkilometer', () => {
    const daily = Array.from({ length: 8 }, (_, d) => run(d, 5, 30, { at: 360 }))
    expect(lv({ type: 'streak', unit: 'day', min: 3, perWeek: 1 }, true, [[3, 15], [7, 85]], [...daily, run(20, 5), run(21, 5), run(22, 5)]).points).toBe(100)
    expect(lv({ type: 'clock', from: 240, to: 420, min: 2 }, true, [[2, 5], [5, 15], [9, 30]], daily)).toMatchObject({ points: 15, count: 2 })
    expect(lv({ type: 'sum', metric: 'km', window: 'all', min: 10 }, true, [[10, 5], [40, 30]], daily)).toMatchObject({ points: 30, last: MON + 7 })
  })
  it('ohne Läufe und alles geschafft', () => {
    expect(lv(dist, true, D, [])).toMatchObject({ count: 0, points: 0, progress: 0, next: 0, last: null })
    const e = lv(dist, true, D, [run(0, 30)])
    expect([e.points, e.next, e.progress]).toEqual([95, undefined, 1])
  })
  const old = (id: string, points: number, rule: Rule, x: Partial<Badge> = {}): Badge => ({ id, name: id, emoji: 'x', desc: '', points, active: true, repeat: true, order: 3, rule, ...x })
  const km = (min: number): Rule => ({ type: 'sum', metric: 'km', window: 'run', min })
  it('Umstellung fasst gleichartige Abzeichen zusammen, Läufe bleiben gleich viel wert', () => {
    const before = [old('lauf-5', 5, km(5), { max: 5 }), old('eigenes', 9, km(15)), old('lauf-10', 15, km(10)), old('lauf-hm', 75, km(21)), old('lauf-m', 250, km(42), { active: false }), old('km-100', 50, { type: 'sum', metric: 'km', window: 'all', min: 100 })]
    const { add, off } = upgrade(before)
    expect(off.map((b) => b.id).sort()).toEqual(['eigenes', 'lauf-10', 'lauf-5', 'lauf-hm'])
    const b = add.find((x) => x.id === 'stufen-lauf')!
    expect(b.levels).toEqual([{ at: 5, points: 5, max: 5 }, { at: 10, points: 20 }, { at: 15, points: 29 }, { at: 21, points: 104 }, { at: 42, points: 345 }])
    expect(b.order).toBe(3)
    const all = new Map([['a', [run(0, 6), run(1, 11), run(2, 16), run(3, 25)]]])
    expect(scoreboard([b], all).parts.get('a')!.badges).toBe(scoreboard(before.slice(0, 4), all).parts.get('a')!.badges)
    const after = [...before.map((x) => ({ ...x, active: x.active && !off.includes(x) })), ...add]
    expect(upgrade(after)).toEqual({ add: [], off: [] })
  })
  it('Umstellung der Wochenstufen behält ihre Punkte', () => {
    const { add, off } = upgrade([2, 3].map((n) => old('woche-' + n, n, { type: 'weekly', min: n, max: n })))
    expect(off).toHaveLength(2)
    expect(add.find((x) => x.id === 'stufen-woche')!.levels!.map((l) => l.points)).toEqual([2, 3, 9, 12, 15, 18])
  })
})
