import { dayNo, fastest, fmtKm, fmtTime, minuteOfDay, monthKey, round1, stretches, sum, timeOver, totalPoints, weekNo, weekStart, type Run } from './model'

export type Metric = 'km' | 'runs' | 'minutes' | 'elev' | 'days'
export type Window = 'run' | 'day' | 'week' | 'month' | 'year' | 'all'
export type RecordKind = 'fastest' | 'longest' | 'climb' | 'total' | 'streak' | 'count' | 'weeks'

export type Rule =
  | { type: 'sum'; metric: Metric; window: Window; min: number }
  | { type: 'streak'; unit: 'day' | 'week'; min: number; perWeek: number }
  | { type: 'time'; km: number; maxSec: number }
  /** Läufe pro Woche: zählt jede Woche mit min bis max Läufen; ohne max nach oben offen */
  | { type: 'weekly'; min: number; max?: number }
  /** km: Strecke (fastest) bzw. Mindestlänge (count); perWeek: Läufe je Woche (weeks) */
  | { type: 'record'; what: RecordKind; km: number; perWeek?: number }
  | { type: 'clock'; from: number; to: number; min: number }
  | { type: 'manual'; people: string[] }

/**
 * Stufe eines Abzeichens. at ersetzt den Zielwert der Regel (min bzw. maxSec), points gilt
 * statt der Punkte des Abzeichens. Es zählt immer die höchste erreichte Stufe.
 */
export interface Level { at: number; points: number; max?: number /* nur mit repeat: so oft höchstens */ }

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
  levels?: Level[] // leichteste zuerst; die Regel selbst trägt die Werte der ersten Stufe
}

/** Ein einzelner Erfolg: an welchem Tag und, wenn es an einem Lauf hängt, mit welchem */
export interface Hit { day: number; run?: string; level?: number /* Nummer ab 0 */ }

export interface Earned {
  count: number
  last: number | null // Tagesnummer, an dem zuletzt verdient
  progress: number // 0..1 bis zum (nächsten) Erreichen
  points: number
  best?: number // höchste erreichte Stufe
  next?: number // nächste, noch nie erreichte Stufe; darauf bezieht sich progress
  hits: Hit[] // die gezählten Erfolge, chronologisch
}

const NONE: Earned = { count: 0, last: null, progress: 0, points: 0, hits: [] }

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
function result(all: Hit[], progress: number, limit: number): Omit<Earned, 'points'> {
  if (!all.length) return { ...NONE, progress: Math.min(1, Math.max(0, progress || 0)) }
  const hits = all.slice(0, limit)
  return { count: hits.length, last: hits.at(-1)!.day, progress: 1, hits }
}

/** from > to bedeutet über Mitternacht, z. B. 22:00 bis 04:00 */
const startsInside = (rule: { from: number; to: number }, r: Run) => {
  const m = minuteOfDay(r)
  return rule.from <= rule.to ? m >= rule.from && m < rule.to : m >= rule.from || m < rule.to
}
const toHit = (r: Run): Hit => ({ day: dayNo(r), run: r.id })
/** Läufe je Woche, beides chronologisch */
function byWeek(runs: Run[]) {
  const out = new Map<number, Run[]>()
  for (const r of runs) {
    const w = weekNo(dayNo(r))
    out.set(w, [...(out.get(w) ?? []), r])
  }
  return out
}

type Scored = Pick<Badge, 'rule' | 'repeat' | 'max' | 'levels'> & { points?: number }

/** runs: Läufe der Person, chronologisch. all: Läufe aller Personen, für Rekorde. */
export function evaluate(badge: Scored, person: string, runs: Run[], all: Map<string, Run[]>): Earned {
  if (hasLevels(badge)) return evaluateLevels(badge.rule, badge.levels!, badge.repeat && canRepeatLevels(badge.rule), runs)
  const e = evaluateSimple(badge, person, runs, all)
  return { ...e, points: e.count * (badge.points ?? 0) }
}

function evaluateSimple(badge: Scored, person: string, runs: Run[], all: Map<string, Run[]>): Omit<Earned, 'points'> {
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
      const hits: Hit[] = []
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
          for (; hit < target; hit++) hits.push({ day: dayNo(r), run: r.id })
        }
        best = Math.max(best, v)
      }
      return result(hits.sort((a, b) => a.day - b.day), best / rule.min, limit)
    }
    case 'weekly': {
      if (!(rule.min >= 1)) return NONE
      const max = rule.max ?? Infinity
      const weeks = [...byWeek(runs).values()]
      const hits = weeks.filter((w) => w.length >= rule.min && w.length <= max).map((w) => ({ day: dayNo(w[rule.min - 1]) }))
      // Wochen über der Stufe zählen bei der höheren und sind hier kein Fortschritt
      return result(hits, Math.max(0, ...weeks.filter((w) => w.length < rule.min).map((w) => w.length)) / rule.min, limit)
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
      return result(days.map((day) => ({ day })), Math.max(0, ...s.map((x) => x.len)) / rule.min, limit)
    }
    case 'time': {
      const m = rule.km * 1000
      const best = fastest(runs, m)
      if (!best) return NONE
      const hits = runs.filter((r) => (timeOver(r, m) ?? Infinity) <= rule.maxSec)
      return result(hits.map(toHit), rule.maxSec / best.sec, limit)
    }
    case 'clock': {
      const min = Math.max(1, rule.min)
      const hits = runs.filter((r) => startsInside(rule, r))
      return result(hits.filter((_, i) => (i + 1) % min === 0).map(toHit), hits.length / min, limit)
    }
    case 'record': {
      const holder = recordHolder(rule, all)
      return holder?.person === person ? { count: 1, last: holder.day, progress: 1, hits: [{ day: holder.day, run: holder.run }] } : NONE
    }
    case 'manual':
      return rule.people.includes(person) ? { count: 1, last: null, progress: 1, hits: [] } : NONE
  }
}

/** Punkte der höchsten Stufe bzw. des Abzeichens */
export const topPoints = (b: Badge) => (hasLevels(b) ? b.levels!.at(-1)!.points : b.points)
/** "je Mal, max. 5×" bzw. "Punkte" */
export const pointsUnit = (b: Pick<Badge, 'rule' | 'repeat' | 'max' | 'levels'>) => (hasLevels(b) ? (b.repeat ? 'höchstens je Mal' : 'höchstens') : !b.repeat ? 'Punkte' : b.max ? `je Mal, max. ${b.max}×` : 'je Mal')

// ---------- Stufen ----------
/** Regeln, bei denen Stufen sinnvoll sind */
export const canHaveLevels = (type: Rule['type']) => type !== 'record' && type !== 'manual'
export const hasLevels = (b: Pick<Badge, 'rule' | 'levels'>) => !!b.levels?.length && canHaveLevels(b.rule.type)
/** Wo nur ein einziger Wert übers Jahr wächst, kann man jede Stufe nur einmal erreichen */
export const canRepeatLevels = (rule: Rule) => rule.type !== 'clock' && !(rule.type === 'sum' && rule.window === 'all')
/** Regel mit dem Zielwert einer Stufe */
export function withTarget(rule: Rule, at: number): Rule {
  switch (rule.type) {
    case 'time': return { ...rule, maxSec: at }
    case 'weekly': return { type: 'weekly', min: at }
    case 'sum': case 'streak': case 'clock': return { ...rule, min: at }
    default: return rule
  }
}
const targetOf = (rule: Rule) => (rule.type === 'time' ? rule.maxSec : 'min' in rule ? rule.min : 0)
/** Leichteste zuerst; bei Zeiten ist die kürzere schwerer */
export const sortLevels = (rule: Pick<Rule, 'type'>, levels: Level[]) => [...levels].sort((a, b) => (rule.type === 'time' ? b.at - a.at : a.at - b.at))

/** Eine Gelegenheit, eine Stufe zu erreichen: ein Lauf, eine Woche, eine Serie ... */
interface Chance {
  /** Erfolg, falls der Zielwert erreicht wurde */
  reach: (at: number) => Hit | null
  /** Anteil am Zielwert */
  part: (at: number) => number
}

function chances(rule: Rule, runs: Run[]): Chance[] {
  switch (rule.type) {
    case 'sum': {
      const groups = new Map<string, Run[]>()
      for (const r of runs) {
        const k = windowKey(rule.window, r)
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
      return [...groups.values()].map((g) => {
        const days = new Set<number>()
        let v = 0
        const steps = g.map((r) => {
          v = rule.metric === 'days' ? days.add(dayNo(r)).size : v + value(rule.metric, [r])
          return { v, r }
        })
        return {
          reach: (at) => { const s = steps.find((x) => x.v + EPS >= at); return s ? toHit(s.r) : null },
          part: (at) => v / at,
        }
      })
    }
    case 'weekly': return [...byWeek(runs).values()].map((w) => ({
      reach: (at) => (w.length >= at ? { day: dayNo(w[at - 1]) } : null), part: (at) => w.length / at,
    }))
    case 'time': return runs.flatMap((r) => {
      const sec = timeOver(r, rule.km * 1000)
      return sec === null ? [] : [{ reach: (at: number) => (sec <= at ? toHit(r) : null), part: (at: number) => at / sec }]
    })
    case 'streak': {
      const weeks = new Map([...byWeek(runs)].map(([w, r]) => [w, [...new Set(r.map(dayNo))]]))
      const need = Math.max(1, rule.perWeek)
      const week = rule.unit === 'week'
      return stretches(week ? [...weeks].filter(([, d]) => d.length >= need).map(([w]) => w) : runs.map(dayNo)).map(({ from, len }) => ({
        reach: (at) => (len < at ? null : { day: week ? weeks.get(from + at - 1)![need - 1] : from + at - 1 }), part: (at) => len / at,
      }))
    }
    case 'clock': {
      const hits = runs.filter((r) => startsInside(rule, r))
      return [{ reach: (at) => (hits.length >= at ? toHit(hits[at - 1]) : null), part: (at) => hits.length / at }]
    }
    default: return []
  }
}

/**
 * Wiederholbar: Jede Gelegenheit bringt die Punkte ihrer höchsten Stufe. Ist die schon so oft
 * wie erlaubt vergeben, zählt die nächstniedrigere. Sonst zählt einmalig die höchste Stufe;
 * hits nennt dann für jede Stufe, wann sie zum ersten Mal geschafft war.
 */
function evaluateLevels(rule: Rule, levels: Level[], repeat: boolean, runs: Run[]): Earned {
  const list = chances(rule, runs)
  const hits: Hit[] = []
  let points = 0
  const first = levels.map((l) => list.flatMap((c) => c.reach(l.at) ?? []).sort((a, b) => a.day - b.day)[0])
  const best = first.findLastIndex((h) => !!h)
  if (repeat) {
    const used = levels.map(() => 0)
    for (const c of list) {
      for (let i = best; i >= 0; i--) {
        const hit = used[i] < (levels[i].max ?? Infinity) && c.reach(levels[i].at)
        if (!hit) continue
        used[i]++
        points += levels[i].points
        hits.push({ ...hit, level: i })
        break
      }
    }
    hits.sort((a, b) => a.day - b.day)
  } else if (best >= 0) {
    points = levels[best].points
    first.forEach((h, level) => { if (h) hits.push({ ...h, level }) })
  }
  const next = first.findIndex((h) => !h)
  return {
    count: hits.length, last: hits.at(-1)?.day ?? null, points, hits,
    progress: next < 0 ? 1 : Math.min(1, Math.max(0, ...list.map((c) => c.part(levels[next].at)))),
    ...(best >= 0 && { best }), ...(next >= 0 && { next }),
  }
}

type RecordRule = Extract<Rule, { type: 'record' }>
export interface RecordEntry { person: string; score: number; day: number; run?: string }

/** Stand eines Wanderpokals, Bester zuerst. Bei Gleichstand, wer es zuerst geschafft hat. */
export function recordTable(rule: RecordRule, all: Map<string, Run[]>): RecordEntry[] {
  const out: RecordEntry[] = []
  for (const [person, runs] of all) {
    const e = recordOf(rule, runs)
    if (e && e.score !== 0) out.push({ person, ...e })
  }
  return out.sort((a, b) => b.score - a.score || a.day - b.day)
}
export const recordHolder = (rule: RecordRule, all: Map<string, Run[]>): RecordEntry | null => recordTable(rule, all)[0] ?? null

function recordOf(rule: RecordRule, runs: Run[]): Omit<RecordEntry, 'person'> | null {
  if (!runs.length) return null
  const longest = (s: { from: number; len: number }[]) => s.reduce((a, x) => (x.len > a.len ? x : a), { from: 0, len: 0 })
  switch (rule.what) {
    case 'fastest': {
      const f = fastest(runs, rule.km * 1000)
      return f && { score: -f.sec, ...toHit(f.run) }
    }
    case 'total': return { score: sum(runs, (r) => r.dist), day: dayNo(runs.at(-1)!) }
    case 'count': {
      const ok = runs.filter((r) => r.dist >= rule.km * 1000 * 0.995) // gleiche GPS-Toleranz wie bei den Zeiten
      return ok.length ? { score: ok.length, day: dayNo(ok.at(-1)!) } : null
    }
    case 'streak': {
      const s = longest(stretches(runs.map(dayNo)))
      return { score: s.len, day: s.from + s.len - 1 }
    }
    case 'weeks': {
      const need = rule.perWeek ?? 4
      const weeks = byWeek(runs)
      const s = longest(stretches([...weeks].filter(([, r]) => r.length >= need).map(([w]) => w)))
      return s.len ? { score: s.len, day: dayNo(weeks.get(s.from + s.len - 1)![need - 1]) } : null
    }
    default: {
      const v = (r: Run) => (rule.what === 'longest' ? r.dist : (r.elev ?? 0))
      const top = runs.reduce((a, r) => (v(r) > v(a) ? r : a))
      return { score: v(top), ...toHit(top) }
    }
  }
}

/** Rekordwert zum Anzeigen */
export function recordValue(rule: RecordRule, score: number): string {
  switch (rule.what) {
    case 'fastest': return `${fmtTime(-score)} (${fmtTime(-score / rule.km)} /km)`
    case 'longest': case 'total': return fmtKm(score) + ' km'
    case 'climb': return `${num(Math.round(score))} Hm`
    case 'streak': return `${score} ${score === 1 ? 'Tag' : 'Tage'}`
    case 'weeks': return `${score} ${score === 1 ? 'Woche' : 'Wochen'}`
    case 'count': return `${score} ${score === 1 ? 'Lauf' : 'Läufe'}`
  }
}

export interface Parts { runs: number; badges: number; duels: number }
export interface Scoreboard {
  points: Map<string, number>
  parts: Map<string, Parts> // woraus sich die Punkte zusammensetzen
  earned: Map<string, Map<string, Earned>> // person -> badge -> Ergebnis
}

/** duels: gewonnene bzw. verlorene Einsätze je Person (siehe duels.ts) */
export function scoreboard(badges: Badge[], all: Map<string, Run[]>, duels: Map<string, number> = new Map()): Scoreboard {
  const points = new Map<string, number>()
  const parts = new Map<string, Parts>()
  const earned = new Map<string, Map<string, Earned>>()
  for (const [person, runs] of all) {
    const mine = new Map<string, Earned>()
    const p: Parts = { runs: totalPoints(runs), badges: 0, duels: duels.get(person) ?? 0 }
    for (const b of badges) {
      if (!b.active) continue
      const e = evaluate(b, person, runs, all)
      mine.set(b.id, e)
      p.badges += e.points
    }
    parts.set(person, p)
    points.set(person, round1(p.runs + p.badges + p.duels))
    earned.set(person, mine)
  }
  return { points, parts, earned }
}

// ---------- Kategorien ----------
export type Category = 'distanz' | 'tempo' | 'woche' | 'extra'
export const CATEGORIES: [Category, string, string, string][] = [
  ['distanz', '📏', 'Distanzen', 'Weite Läufe und gesammelte Kilometer'],
  ['tempo', '⚡', 'Schnelligkeit', 'Strecken unter einer bestimmten Zeit'],
  ['woche', '📆', 'Regelmäßigkeit', 'Läufe und Kilometer pro Zeitraum, Serien'],
  ['extra', '🎖️', 'Besonderes', 'Höhenmeter, Uhrzeiten und alles andere'],
]
/** Ergibt sich aus der Regel, damit selbst angelegte Abzeichen von allein richtig landen */
export function categoryOf({ rule }: Pick<Badge, 'rule'>): Category {
  switch (rule.type) {
    case 'record': return rule.what === 'fastest' ? 'tempo' : rule.what === 'climb' ? 'extra' : rule.what === 'longest' || rule.what === 'total' ? 'distanz' : 'woche'
    case 'time': return 'tempo'
    case 'weekly': case 'streak': return 'woche'
    // Kilometer in einer Zeitspanne belohnen das Dranbleiben, nicht den weiten Lauf
    case 'sum': return rule.metric === 'km' ? (rule.window === 'run' || rule.window === 'all' ? 'distanz' : 'woche') : rule.metric === 'elev' || rule.metric === 'minutes' || rule.min <= 1 ? 'extra' : 'woche'
    default: return 'extra'
  }
}

export type Group = 'pokal' | 'mehrfach' | 'einmal'
/** Abschnitte innerhalb einer Kategorie, in dieser Reihenfolge */
export const GROUPS: [Group, string, string][] = [
  ['pokal', 'Wanderpokale', 'Gehören immer nur einer Person, bis jemand besser ist.'],
  ['mehrfach', 'Mehrfach holbar', 'Bringen jedes Mal neue Punkte.'],
  ['einmal', 'Einmal holbar', 'Einmal geschafft, bleiben sie dir.'],
]
export const groupOf = (b: Pick<Badge, 'rule' | 'repeat'>): Group =>
  b.rule.type === 'record' ? 'pokal' : b.repeat && b.rule.type !== 'manual' ? 'mehrfach' : 'einmal'

/**
 * Neue Nummern, wenn ein Abschnitt umsortiert wurde: Seine Abzeichen tauschen nur untereinander
 * die Plätze. Gibt nur die zurück, deren Nummer sich ändert.
 */
export function reorder(badges: Badge[], ids: string[]): { id: string; order: number }[] {
  const queue = ids.map((id) => badges.find((b) => b.id === id)!)
  return badges.map((b) => (ids.includes(b.id) ? queue.shift()! : b))
    .flatMap((b, order) => (b.order === order ? [] : [{ id: b.id, order }]))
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
  count: 'Meiste Läufe ab einer Mindestlänge', weeks: 'Längste Wochenserie mit genug Läufen',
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
    case 'weekly': return rule.max === rule.min ? `Genau ${num(rule.min)} ${rule.min === 1 ? 'Lauf' : 'Läufe'} in einer Woche`
      : rule.max ? `${num(rule.min)} bis ${num(rule.max)} Läufe in einer Woche` : `${num(rule.min)} oder mehr Läufe in einer Woche`
    case 'record': return rule.what === 'count' ? `Meiste Läufe ab ${num(rule.km)} km`
      : rule.what === 'weeks' ? `Meiste Wochen in Folge mit mindestens ${num(rule.perWeek ?? 4)} Läufen`
      : rule.what === 'fastest' ? `Schnellste ${num(rule.km)} km der Gruppe` : `${RECORD[rule.what]} der Gruppe`
    case 'clock': return `${num(rule.min)} ${rule.min === 1 ? 'Lauf' : 'Läufe'} mit Start zwischen ${hhmm(rule.from)} und ${hhmm(rule.to)} Uhr`
    case 'manual': return 'Wird von Hand verliehen'
  }
}

/** Was eine Stufe verlangt, kurz: "10 km", "unter 25:00" */
export function levelLabel(rule: Rule, at: number): string {
  switch (rule.type) {
    case 'sum': return `${num(at)} ${rule.metric === 'elev' ? 'Hm' : METRIC[rule.metric]}`
    case 'time': return (at + 1) % 30 === 0 ? `unter ${fmtTime(at + 1)}` : `höchstens ${fmtTime(at)}`
    case 'streak': return `${num(at)} ${rule.unit === 'day' ? 'Tage' : 'Wochen'}`
    default: return `${num(at)} ${at === 1 ? 'Lauf' : 'Läufe'}`
  }
}
export function describeBadge(b: Pick<Badge, 'rule' | 'levels'>): string {
  const r = b.rule
  if (!hasLevels(b)) return describe(r)
  switch (r.type) {
    case 'sum': return `${r.metric === 'km' ? 'Kilometer' : METRIC[r.metric]} ${WINDOW[r.window]}`
    case 'time': return `${num(r.km)} km auf Zeit`
    case 'weekly': return 'Läufe in einer Woche'
    case 'streak': return r.unit === 'day' ? 'Tage in Folge laufen' : `Wochen in Folge an mindestens ${num(r.perWeek)} Tagen laufen`
    case 'clock': return `Läufe mit Start zwischen ${hhmm(r.from)} und ${hhmm(r.to)} Uhr`
    default: return describe(r)
  }
}
/** Name samt Stufe, z. B. "Weitläufer (10 km)" */
export const fullName = (b: Badge, level?: number) => (level === undefined || !hasLevels(b) ? b.name : `${b.name} (${levelLabel(b.rule, b.levels![level].at)})`)

// ---------- Startausstattung ----------
const sumRule = (metric: Metric, window: Window, min: number): Rule => ({ type: 'sum', metric, window, min })
const rec = (what: RecordKind, km = 10): Rule => ({ type: 'record', what, km })
type Row = [id: string, emoji: string, name: string, points: number, repeat: boolean, rule: Rule, desc?: string, levels?: [at: number, points: number][]]
const rows: Row[] = [
  ['rekord-10k', '⚡', 'Schnellste 10 km', 100, false, rec('fastest', 10), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-5k', '🚀', 'Schnellste 5 km', 75, false, rec('fastest', 5), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-lang', '🗺️', 'Längster Lauf', 75, false, rec('longest'), 'Wanderpokal für den weitesten Lauf der Gruppe.'],
  ['rekord-km', '👑', 'Kilometerkönig', 100, false, rec('total'), 'Wanderpokal für die meisten Kilometer.'],
  ['rekord-laeufe', '🔁', 'Dauerläufer', 75, false, { type: 'record', what: 'count', km: 3 }, 'Wanderpokal für die meisten Läufe ab 3 km.'],
  ['rekord-wochen', '🧱', 'Eiserne Serie', 75, false, { type: 'record', what: 'weeks', km: 0, perWeek: 4 }, 'Wanderpokal für die längste Serie von Wochen mit mindestens 4 Läufen.'],
  ['stufen-woche', '📆', 'Wochenläufer', 3, true, { type: 'weekly', min: 2 }, '', [[2, 3], [3, 6], [4, 9], [5, 12], [6, 15], [7, 18]]],
  ['stufen-serie', '🔥', 'Serienläufer', 15, true, { type: 'streak', unit: 'day', min: 3, perWeek: 1 }, 'Am Stück, jeden Tag ein Lauf.', [[3, 15], [7, 85], [14, 200], [21, 315], [30, 450]]],
  ['erster', '👟', 'Erster Schritt', 10, false, sumRule('runs', 'all', 1), 'Der erste Lauf ist geschafft.'],
  ['stufen-lauf', '🛣️', 'Weitläufer', 5, true, sumRule('km', 'run', 5), '', [[5, 5], [10, 20], [21, 95], [42, 345]]],
  ['km-100', '💯', 'Hunderter', 50, true, sumRule('km', 'all', 100), 'Für jede 100 Gesamtkilometer.'],
  ['stufen-monat', '🚂', 'Monatskilometer', 40, true, sumRule('km', 'month', 50), '', [[50, 40], [100, 100], [150, 160], [200, 230]]],
  ['stufen-5k', '🏎️', '5 km auf Tempo', 20, false, { type: 'time', km: 5, maxSec: 1799 }, '', [[1799, 20], [1649, 35], [1499, 50], [1349, 80], [1199, 120]]],
  ['stufen-10k', '⏱️', '10 km auf Tempo', 20, false, { type: 'time', km: 10, maxSec: 4199 }, '', [[4199, 20], [3899, 35], [3599, 50], [3299, 80], [2999, 120]]],
  ['stufen-berg', '⛰️', 'Bergziege', 10, true, sumRule('elev', 'run', 100), '', [[100, 10], [300, 40], [600, 90], [1000, 160]]],
  ['frueh', '🌅', 'Frühaufsteher', 20, true, { type: 'clock', from: 240, to: 420, min: 5 }],
  ['nacht', '🦉', 'Nachteule', 20, true, { type: 'clock', from: 1320, to: 240, min: 3 }],
]
export const DEFAULT_BADGES: Badge[] = rows.map(([id, emoji, name, points, repeat, rule, desc, levels], order) => ({
  id, emoji, name, points, repeat, rule, desc: desc ?? '', active: true, order,
  ...(levels && { levels: levels.map(([at, p]) => ({ at, points: p })) }),
}))

/** Frühere Standard-Abzeichen, die ersatzlos wegfallen */
const RETIRED = ['serie-4w']

/** Gleiche Art Ziel, nur mit anderem Wert? Dann lassen sich Abzeichen zu Stufen zusammenfassen. */
const sameGoal = (a: Badge, b: Badge) => a.repeat === b.repeat && a.rule.type === b.rule.type
  && Object.keys(a.rule).every((k) => k === 'min' || k === 'max' || k === 'maxSec' || a.rule[k as keyof Rule] === b.rule[k as keyof Rule])

/**
 * Was zum aktuellen Standard fehlt (add) und was dadurch überflüssig wird (off). Neue Abzeichen mit
 * Stufen übernehmen Werte, Punkte und Deckel der einzelnen Abzeichen, die sie ersetzen.
 */
export function upgrade(badges: Badge[]): { add: Badge[]; off: Badge[] } {
  const off = badges.filter((b) => b.active && RETIRED.includes(b.id))
  const add = DEFAULT_BADGES.filter((d) => !badges.some((b) => b.id === d.id)).map((d) => {
    const old = hasLevels(d) ? badges.filter((b) => b.active && !hasLevels(b) && sameGoal(d, b)) : []
    if (!old.length) return d
    off.push(...old)
    const levels = new Map(d.levels!.map((l) => [l.at, l]))
    // Bisher zählte ein 10er auch als 5er. Damit er gleich viel wert bleibt, wird aufaddiert;
    // bei Läufen pro Woche zählte schon immer nur die höchste Stufe.
    let total = 0
    for (const l of sortLevels(d.rule, old.map((b) => ({ at: targetOf(b.rule), points: b.points, max: b.max })))) {
      total = d.rule.type === 'weekly' ? l.points : total + l.points
      levels.set(l.at, { at: l.at, points: total, ...(l.max && { max: l.max }) })
    }
    let floor = -Infinity // eine höhere Stufe soll nie weniger bringen
    const sorted = sortLevels(d.rule, [...levels.values()]).map((l) => ({ ...l, points: (floor = Math.max(floor, l.points)) }))
    return { ...d, levels: sorted, points: sorted[0].points, rule: withTarget(d.rule, sorted[0].at), order: Math.min(...old.map((b) => b.order)) }
  })
  return { add, off }
}
