export interface Person { id: string; name: string; emoji: string; deleted?: boolean }

export interface Run {
  id: string
  person: string
  start: number // ms seit 1970
  tz: number // Minuten Abstand zu UTC am Ort des Laufs
  dist: number // Meter
  dur: number // Sekunden in Bewegung
  elev?: number // Höhenmeter
  hr?: number // Ø Puls
  note?: string
  source: 'manual' | 'hc'
  app?: string // Ursprungs-App bei Health Connect
  best?: Record<string, number> // schnellste Teilstrecken: Meter -> Sekunden
  kudos?: string[]
  deleted?: boolean // von Hand entfernt
  gone?: boolean // in Health Connect nicht mehr vorhanden
}

// ---------- Kalender (immer in der Ortszeit des Laufs) ----------
const DAY = 86400000
const local = (r: Run) => r.start + r.tz * 60000
export const nowLocal = () => Date.now() - new Date().getTimezoneOffset() * 60000
/** Fortlaufende Tagesnummer */
export const dayNo = (r: Run) => Math.floor(local(r) / DAY)
/** Fortlaufende Wochennummer, Wochen beginnen montags (1.1.1970 war ein Donnerstag) */
export const weekNo = (day: number) => Math.floor((day + 3) / 7)
export const weekStart = (week: number) => week * 7 - 3
export const today = () => Math.floor(nowLocal() / DAY)
export const dayDate = (day: number) => new Date(day * DAY)
export const monthKey = (day: number) => dayDate(day).toISOString().slice(0, 7)
export const minuteOfDay = (r: Run) => Math.floor((local(r) % DAY) / 60000)

// ---------- Challenge ----------
// Gezählt wird nur, was in diesem Jahr gelaufen wurde (Ortszeit). Das Gegenstück für den
// Abgleich aus Health Connect steht in Syncer.kt.
export const YEAR = 2027
// Für Tests lässt sich der Beginn vorziehen
const FIRST = Math.floor(Date.parse(import.meta.env.VITE_CHALLENGE_START ?? `${YEAR}-01-01`) / DAY)
const LAST = Date.UTC(YEAR, 11, 31) / DAY
export const inChallenge = (r: Run) => dayNo(r) >= FIRST && dayNo(r) <= LAST
/** Heute, aber nie nach dem letzten Tag: So bleibt nach Silvester der Endstand stehen */
export const challengeDay = () => Math.min(today(), LAST)
export const daysLeft = (now = today()) => Math.max(0, LAST - now + 1)
export const isOver = (now = today()) => now > LAST

export type Period = 'week' | 'month' | 'all'
export function inPeriod(r: Run, p: Period, now = challengeDay()) {
  const d = dayNo(r)
  if (p === 'all') return true
  if (p === 'week') return weekNo(d) === weekNo(now)
  return monthKey(d) === monthKey(now)
}

// ---------- Kennzahlen ----------
export const DISTANCES = [
  { m: 1000, label: '1 km' },
  { m: 5000, label: '5 km' },
  { m: 10000, label: '10 km' },
  { m: 21097, label: 'Halbmarathon' },
  { m: 42195, label: 'Marathon' },
]

/**
 * Zeit in Sekunden über eine Strecke. Nutzt die schnellste Teilstrecke, wenn Health
 * Connect genaue Daten lieferte, sonst das Durchschnittstempo des ganzen Laufs.
 * 0,5 % Toleranz, damit ein per GPS gemessener 9,96er als 10 km zählt.
 */
export function timeOver(r: Run, meters: number): number | null {
  if (r.dist < meters * 0.995) return null
  const avg = (r.dur * meters) / r.dist
  const key = Object.keys(r.best ?? {}).find((k) => Math.abs(+k - meters) <= 10)
  return key ? Math.min(avg, r.best![key]) : avg
}

export function fastest(runs: Run[], meters: number): { run: Run; sec: number } | null {
  let out: { run: Run; sec: number } | null = null
  for (const run of runs) {
    const sec = timeOver(run, meters)
    if (sec !== null && (!out || sec < out.sec || (sec === out.sec && run.start < out.run.start))) out = { run, sec }
  }
  return out
}

/** Zusammenhängende Abschnitte in aufsteigenden ganzen Zahlen */
export function stretches(nums: Iterable<number>): { from: number; len: number }[] {
  const out: { from: number; len: number }[] = []
  for (const n of [...new Set(nums)].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && last.from + last.len === n) last.len++
    else out.push({ from: n, len: 1 })
  }
  return out
}

export function dayStreak(runs: Run[], now = challengeDay()) {
  const s = stretches(runs.map(dayNo))
  const last = s.at(-1)
  return {
    // Die Serie lebt noch, wenn heute oder gestern gelaufen wurde
    current: last && last.from + last.len >= now ? last.len : 0,
    longest: Math.max(0, ...s.map((x) => x.len)),
  }
}

export const sum = <T,>(items: T[], f: (x: T) => number | undefined) => items.reduce<number>((a, r) => a + (f(r) ?? 0), 0)

export function personStats(runs: Run[], now = challengeDay()) {
  const dist = sum(runs, (r) => r.dist)
  const dur = sum(runs, (r) => r.dur)
  const byWeek = new Map<number, number>()
  const firstWeek = Math.max(weekNo(FIRST), weekNo(now) - 11)
  const weekdays = Array<number>(7).fill(0)
  for (const r of runs) {
    const d = dayNo(r)
    byWeek.set(weekNo(d), (byWeek.get(weekNo(d)) ?? 0) + r.dist)
    weekdays[(d + 3) % 7]++
  }
  return {
    count: runs.length,
    dist,
    dur,
    pace: dist ? dur / (dist / 1000) : 0,
    elev: sum(runs, (r) => r.elev),
    longest: runs.reduce<Run | null>((a, r) => (!a || r.dist > a.dist ? r : a), null),
    streak: dayStreak(runs, now),
    days: new Set(runs.map(dayNo)).size,
    bestWeek: Math.max(0, ...byWeek.values()),
    weekday: runs.length ? weekdays.indexOf(Math.max(...weekdays)) : null,
    early: runs.filter((r) => minuteOfDay(r) < 8 * 60).length,
    weeks: Array.from({ length: 12 }, (_, i) => {
      const w = firstWeek + i
      return { week: w, dist: byWeek.get(w) ?? 0, now: w === weekNo(now) }
    }),
  }
}

// ---------- Anzeige ----------
export const fmtKm = (m: number, digits = m < 99950 ? 1 : 0) =>
  (m / 1000).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export function fmtTime(sec: number) {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}
export const fmtHours = (sec: number) => {
  const min = Math.round(sec / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}
export const fmtDay = (day: number, now = today()) =>
  day === now ? 'Heute' : day === now - 1 ? 'Gestern'
    : dayDate(day).toLocaleDateString('de-DE', {
        timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
        ...(dayDate(day).getUTCFullYear() !== dayDate(now).getUTCFullYear() && { year: 'numeric' }),
      })
export const fmtClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

/** "52:30" -> 3150, "1:02:03" -> 3723; null bei Unsinn */
export function parseTime(s: string): number | null {
  if (!/^\d{1,3}(:[0-5]?\d){1,2}$/.test(s.trim())) return null
  return s.trim().split(':').reduce((a, p) => a * 60 + +p, 0)
}
/** Vergleichsform für Namen: Groß-/Kleinschreibung und Leerzeichen egal */
export const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')
