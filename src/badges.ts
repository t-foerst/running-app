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

/** Ein einzelner Erfolg: an welchem Tag und, wenn es an einem Lauf hängt, mit welchem */
export interface Hit { day: number; run?: string }

export interface Earned {
  count: number
  last: number | null // Tagesnummer, an dem zuletzt verdient
  progress: number // 0..1 bis zum (nächsten) Erreichen
  hits: Hit[] // die gezählten Erfolge, chronologisch
}

const NONE: Earned = { count: 0, last: null, progress: 0, hits: [] }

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
function result(all: Hit[], progress: number, limit: number): Earned {
  if (!all.length) return { ...NONE, progress: Math.min(1, Math.max(0, progress || 0)) }
  const hits = all.slice(0, limit)
  return { count: hits.length, last: hits.at(-1)!.day, progress: 1, hits }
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
      // from > to bedeutet über Mitternacht, z. B. 22:00 bis 04:00
      const inside = (m: number) => (rule.from <= rule.to ? m >= rule.from && m < rule.to : m >= rule.from || m < rule.to)
      const min = Math.max(1, rule.min)
      const hits = runs.filter((r) => inside(minuteOfDay(r)))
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

/** "je Mal, max. 5×" bzw. "Punkte" */
export const pointsUnit = (b: Pick<Badge, 'repeat' | 'max'>) => (!b.repeat ? 'Punkte' : b.max ? `je Mal, max. ${b.max}×` : 'je Mal')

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
      p.badges += e.count * b.points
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

// ---------- Startausstattung ----------
const sumRule = (metric: Metric, window: Window, min: number): Rule => ({ type: 'sum', metric, window, min })
const rec = (what: RecordKind, km = 10): Rule => ({ type: 'record', what, km })
type Row = [id: string, emoji: string, name: string, points: number, repeat: boolean, rule: Rule, desc?: string]
const rows: Row[] = [
  ['rekord-10k', '⚡', 'Schnellste 10 km', 100, false, rec('fastest', 10), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-5k', '🚀', 'Schnellste 5 km', 75, false, rec('fastest', 5), 'Wanderpokal: gehört, wer gerade die Bestzeit hält.'],
  ['rekord-lang', '🗺️', 'Längster Lauf', 75, false, rec('longest'), 'Wanderpokal für den weitesten Lauf der Gruppe.'],
  ['rekord-km', '👑', 'Kilometerkönig', 100, false, rec('total'), 'Wanderpokal für die meisten Kilometer.'],
  ['rekord-laeufe', '🔁', 'Dauerläufer', 75, false, { type: 'record', what: 'count', km: 3 }, 'Wanderpokal für die meisten Läufe ab 3 km.'],
  ['rekord-wochen', '🧱', 'Eiserne Serie', 75, false, { type: 'record', what: 'weeks', km: 0, perWeek: 4 }, 'Wanderpokal für die längste Serie von Wochen mit mindestens 4 Läufen.'],
  // Je Woche zählt nur die höchste erreichte Stufe
  ...['Zweierwoche', 'Dreierwoche', 'Viererwoche', 'Fünferwoche', 'Sechserwoche', 'Siebenerwoche'].map((name, i): Row => {
    const n = i + 2
    return ['woche-' + n, n + '\uFE0F\u20E3', name, 3 * (n - 1), true, n === 7 ? { type: 'weekly', min: n } : { type: 'weekly', min: n, max: n }, 'Pro Woche zählt nur die höchste Stufe.']
  }),
  ['serie-7', '🔥', 'Eine Woche durch', 70, true, { type: 'streak', unit: 'day', min: 7, perWeek: 1 }, 'Sieben Tage am Stück, jeden Tag ein Lauf.'],
  ['serie-3', '✨', 'Dreierpack', 15, true, { type: 'streak', unit: 'day', min: 3, perWeek: 1 }],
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

/** Frühere Standard-Abzeichen, die der Admin-Bereich beim Aktualisieren abschaltet */
export const RETIRED = ['serie-4w']
