import { dayNo, fastest, minuteOfDay, monthKey, stretches, sum, timeOver, weekNo, weekStart, type Run } from './model'

export type Metric = 'km' | 'runs' | 'minutes' | 'elev' | 'days'
export type Window = 'run' | 'day' | 'week' | 'month' | 'year' | 'all'
export type RecordKind = 'fastest' | 'longest' | 'climb' | 'total' | 'streak'

export type Rule =
  | { type: 'sum'; metric: Metric; window: Window; min: number }
  | { type: 'streak'; unit: 'day' | 'week'; min: number; perWeek: number }
  | { type: 'time'; km: number; maxSec: number }
  | { type: 'record'; what: RecordKind; km: number }
  | { type: 'clock'; from: number; to: number; min: number }
  | { type: 'manual'; people: string[] }

export interface Badge {
  id: string
  name: string
  emoji: string
  desc: string
  points: number
  active: boolean
  repeat: boolean // zählt jedes Mal neu statt nur einmal
  max?: number // nur mit repeat: so oft höchstens, fehlt = unbegrenzt
  order: number
  rule: Rule
}

export interface Earned {
  count: number
  last: number | null // Tagesnummer, an dem zuletzt verdient
  progress: number // 0..1 bis zum (nächsten) Erreichen
}

const NONE: Earned = { count: 0, last: null, progress: 0 }

const value = (metric: Metric, runs: Run[]) => {
  switch (metric) {
    case 'km': return sum(runs, (r) => r.dist) / 1000
    case 'runs': return runs.length
    case 'minutes': return sum(runs, (r) => r.dur) / 60
    case 'elev': return sum(runs, (r) => r.elev)
    case 'days': return new Set(runs.map(dayNo)).size
  }
}

const windowKey = (w: Window, r: Run) => {
  const d = dayNo(r)
  switch (w) {
    case 'run': return r.id
    case 'day': return String(d)
    case 'week': return String(weekNo(d))
    case 'month': return monthKey(d)
    case 'year': return monthKey(d).slice(0, 4)
    case 'all': return ''
  }
}

const EPS = 1e-9

/** Zahl der Erfolge aus chronologischer Datumsliste, höchstens "limit"; es zählen die ersten */
function result(days: number[], progress: number, limit: number): Earned {
  if (!days.length) return { ...NONE, progress: Math.min(1, Math.max(0, progress || 0)) }
  const count = Math.min(days.length, limit)
  return { count, last: days[count - 1], progress: 1 }
}

/** runs: Läufe der Person, chronologisch. all: Läufe aller Personen, für Rekorde. */
export function evaluate(badge: Pick<Badge, 'rule' | 'repeat' | 'max'>, person: string, runs: Run[], all: Map<string, Run[]>): Earned {
  const { rule, repeat } = badge
  const limit = !repeat ? 1 : badge.max && badge.max >= 1 ? badge.max : Infinity
  switch (rule.type) {
    case 'sum': {
      if (!(rule.min > 0)) return NONE
      const groups = new Map<string, Run[]>()
      for (const r of runs) {
        const k = windowKey(rule.window, r)
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
      const days: number[] = []
      let best = 0
      for (const g of groups.values()) {
        // Lauf für Lauf aufaddieren, damit das Datum des Erreichens stimmt.
        // Insgesamt-Ziele können sich wiederholen (alle 100 km), Zeiträume zählen je einmal.
        const seen = new Set<number>()
        let v = 0
        let hit = 0
        for (const r of g) {
          if (rule.metric !== 'days') v += value(rule.metric, [r])
          else if (!seen.has(dayNo(r))) { seen.add(dayNo(r)); v++ }
          const target = rule.window === 'all' && repeat ? Math.floor(v / rule.min + EPS) : v + EPS >= rule.min ? 1 : 0
          for (; hit < target; hit++) days.push(dayNo(r))
        }
        best = Math.max(best, v)
      }
      return result(days.sort((a, b) => a - b), best / rule.min, limit)
    }
    case 'streak': {
      if (!(rule.min >= 1)) return NONE
      const perWeek = new Map<number, Set<number>>()
      for (const r of runs) {
        const w = weekNo(dayNo(r))
        perWeek.set(w, (perWeek.get(w) ?? new Set()).add(dayNo(r)))
      }
      const week = rule.unit === 'week'
      const need = Math.max(1, rule.perWeek)
      const s = stretches(week ? [...perWeek].filter(([, d]) => d.size >= need).map(([w]) => w) : runs.map(dayNo))
      const days = s.flatMap(({ from, len }) =>
        Array.from({ length: Math.floor(len / rule.min) }, (_, i) => {
          const end = from + (i + 1) * rule.min - 1
          // Wochenserien gelten an dem Tag, an dem das Wochensoll voll war
          return week ? [...perWeek.get(end)!].sort((a, b) => a - b)[need - 1] ?? weekStart(end) : end
        }))
      return result(days, Math.max(0, ...s.map((x) => x.len)) / rule.min, limit)
    }
    case 'time': {
      const m = rule.km * 1000
      const best = fastest(runs, m)
      if (!best) return NONE
      const hits = runs.filter((r) => (timeOver(r, m) ?? Infinity) <= rule.maxSec)
      return result(hits.map(dayNo), rule.maxSec / best.sec, limit)
    }
    case 'clock': {
      // from > to bedeutet über Mitternacht, z. B. 22:00 bis 04:00
      const inside = (m: number) => (rule.from <= rule.to ? m >= rule.from && m < rule.to : m >= rule.from || m < rule.to)
      const min = Math.max(1, rule.min)
      const hits = runs.filter((r) => inside(minuteOfDay(r)))
      return result(hits.filter((_, i) => (i + 1) % min === 0).map(dayNo), hits.length / min, limit)
    }
    case 'record': {
      const holder = recordHolder(rule, all)
      return holder?.person === person ? { count: 1, last: holder.day, progress: 1 } : NONE
    }
    case 'manual':
      return rule.people.includes(person) ? { count: 1, last: null, progress: 1 } : NONE
  }
}

/** "je Mal, max. 5×" bzw. "Punkte" */
export const pointsUnit = (b: Pick<Badge, 'repeat' | 'max'>) => (!b.repeat ? 'Punkte' : b.max ? `je Mal, max. ${b.max}×` : 'je Mal')

/** Wer hält den Rekord? Bei Gleichstand, wer ihn zuerst aufgestellt hat. */
export function recordHolder(rule: Extract<Rule, { type: 'record' }>, all: Map<string, Run[]>) {
  let top: { person: string; score: number; day: number } | null = null
  for (const [person, runs] of all) {
    if (!runs.length) continue
    let score = 0
    let day = dayNo(runs.at(-1)!)
    if (rule.what === 'fastest') {
      const f = fastest(runs, rule.km * 1000)
      if (!f) continue
      score = -f.sec
      day = dayNo(f.run)
    } else if (rule.what === 'total') {
      score = sum(runs, (r) => r.dist)
    } else if (rule.what === 'streak') {
      for (const s of stretches(runs.map(dayNo))) if (s.len > score) { score = s.len; day = s.from + s.len - 1 }
    } else {
      for (const r of runs) {
        const v = rule.what === 'longest' ? r.dist : (r.elev ?? 0)
        if (v > score) { score = v; day = dayNo(r) }
      }
    }
    if (score !== 0 && (!top || score > top.score || (score === top.score && day < top.day))) top = { person, score, day }
  }
  return top
}

export interface Scoreboard {
  points: Map<string, number>
  earned: Map<string, Map<string, Earned>> // person -> badge -> Ergebnis
}

export function scoreboard(badges: Badge[], all: Map<string, Run[]>): Scoreboard {
  const points = new Map<string, number>()
  const earned = new Map<string, Map<string, Earned>>()
  for (const [person, runs] of all) {
    const mine = new Map<string, Earned>()
    let p = 0
    for (const b of badges) {
      if (!b.active) continue
      const e = evaluate(b, person, runs, all)
      mine.set(b.id, e)
      p += e.count * b.points
    }
    points.set(person, p)
    earned.set(person, mine)
  }
  return { points, earned }
}

// ---------- Regel in Worten ----------
const num = (n: number) => n.toLocaleString('de-DE')
export const METRIC: Record<Metric, string> = { km: 'km', runs: 'Läufe', minutes: 'Minuten', elev: 'Höhenmeter', days: 'Lauftage' }
export const WINDOW: Record<Window, string> = {
  run: 'in einem Lauf', day: 'an einem Tag', week: 'in einer Woche', month: 'in einem Monat', year: 'im ganzen Jahr', all: 'insgesamt',
}
export const RECORD: Record<RecordKind, string> = {
  fastest: 'Schnellste Zeit über eine Strecke', longest: 'Längster Lauf', climb: 'Meiste Höhenmeter in einem Lauf',
  total: 'Meiste Kilometer insgesamt', streak: 'Längste Tagesserie',
}
const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`

export function describe(rule: Rule): string {
  switch (rule.type) {
    case 'sum': return `${num(rule.min)} ${METRIC[rule.metric]} ${WINDOW[rule.window]}`
    case 'streak': return rule.unit === 'day'
      ? `${num(rule.min)} Tage in Folge laufen`
      : `${num(rule.min)} Wochen in Folge an mindestens ${num(rule.perWeek)} Tagen laufen`
    case 'time': {
      const s = rule.maxSec
      return `${num(rule.km)} km in höchstens ${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }
    case 'record': return rule.what === 'fastest' ? `Schnellste ${num(rule.km)} km der Gruppe` : `${RECORD[rule.what]} der Gruppe`
    case 'clock': return `${num(rule.min)} ${rule.min === 1 ? 'Lauf' : 'Läufe'} mit Start zwischen ${hhmm(rule.from)} und ${hhmm(rule.to)} Uhr`
    case 'manual': return 'Wird von Hand verliehen'
  }
}

// ---------- Startausstattung ----------
const sumRule = (metric: Metric, window: Window, min: number): Rule => ({ type: 'sum', metric, window, min })
const rec = (what: RecordKind, km = 10): Rule => ({ type: 'record', what, km })
type Row = [id: string, emoji: string, name: string, points: number, repeat: boolean, rule: Rule, desc?: string]
const rows: Row[] = [
  ['rekord-10k', '⚡', 'Schnellste 10 km', 100, false, rec('fastest', 10), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-5k', '🚀', 'Schnellste 5 km', 75, false, rec('fastest', 5), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-lang', '🗺️', 'Längster Lauf', 75, false, rec('longest'), 'Wanderpokal für den weitesten Lauf der Gruppe.'],
  ['rekord-km', '👑', 'Kilometerkönig', 100, false, rec('total'), 'Wanderpokal für die meisten Kilometer.'],
  ['serie-7', '🔥', 'Eine Woche durch', 70, true, { type: 'streak', unit: 'day', min: 7, perWeek: 1 }, 'Sieben Tage am Stück, jeden Tag ein Lauf.'],
  ['serie-3', '✨', 'Dreierpack', 15, true, { type: 'streak', unit: 'day', min: 3, perWeek: 1 }],
  ['serie-4w', '📆', 'Dranbleiben', 60, true, { type: 'streak', unit: 'week', min: 4, perWeek: 2 }],
  ['erster', '👟', 'Erster Schritt', 10, false, sumRule('runs', 'all', 1), 'Der erste Lauf ist geschafft.'],
  ['lauf-5', '🖐️', 'Fünfer', 5, true, sumRule('km', 'run', 5)],
  ['lauf-10', '🔟', 'Zehner', 15, true, sumRule('km', 'run', 10)],
  ['lauf-hm', '🥈', 'Halbmarathon', 75, true, sumRule('km', 'run', 21)],
  ['lauf-m', '🏅', 'Marathon', 250, true, sumRule('km', 'run', 42)],
  ['km-100', '💯', 'Hunderter', 50, true, sumRule('km', 'all', 100), 'Für jede 100 Gesamtkilometer.'],
  ['monat-100', '🚂', '100 im Monat', 100, true, sumRule('km', 'month', 100)],
  ['5k-25', '🏎️', '5 km unter 25', 50, false, { type: 'time', km: 5, maxSec: 1499 }],
  ['10k-60', '⏱️', '10 km unter einer Stunde', 50, false, { type: 'time', km: 10, maxSec: 3599 }],
  ['berg', '⛰️', 'Bergziege', 40, true, sumRule('elev', 'run', 300)],
  ['frueh', '🌅', 'Frühaufsteher', 20, true, { type: 'clock', from: 240, to: 420, min: 5 }],
  ['nacht', '🦉', 'Nachteule', 20, true, { type: 'clock', from: 1320, to: 240, min: 3 }],
]
export const DEFAULT_BADGES: Badge[] = rows.map(([id, emoji, name, points, repeat, rule, desc], order) => ({
  id, emoji, name, points, repeat, rule, desc: desc ?? '', active: true, order,
}))

