import { DAY, dayNo, fastest, fmtHours, fmtKm, fmtPts, fmtTime, LAST, round1, sum, today, totalPoints, type Run } from './model'

/**
 * Duelle: Jemand fordert andere heraus, alle setzen gleich viele Punkte. Gespeichert werden nur
 * Einladung und Antworten. Stand, Sieger und Punkte ergeben sich wie bei den Abzeichen aus den
 * Läufen, damit auch spät abgeglichene Läufe noch zählen.
 */
export type DuelKind = 'dist' | 'runs' | 'time' | 'points' | 'elev' | 'longest' | 'fast5' | 'fast10'
export const DUEL_KINDS: Record<DuelKind, string> = {
  dist: 'Meiste Kilometer', runs: 'Meiste Läufe', points: 'Meiste Laufpunkte', time: 'Längste Zeit unterwegs',
  elev: 'Meiste Höhenmeter', longest: 'Weitester Lauf', fast5: 'Schnellste 5 km', fast10: 'Schnellste 10 km',
}
export const MAX_STAKE = 500

export interface Duel {
  id: string
  from: string
  invited: string[]
  kind: DuelKind
  stake: number
  start: number // Tagesnummer, erster Tag
  end: number // Tagesnummer, letzter Tag
  note?: string
  answers: Record<string, 'yes' | 'no'>
  cancelled?: boolean
}
export type DuelState = 'open' | 'running' | 'done' | 'void'

export const accepted = (d: Duel) => [d.from, ...d.invited.filter((p) => d.answers[p] === 'yes')]
const unanswered = (d: Duel) => d.invited.filter((p) => !d.answers[p])

/** Annehmen geht bis zum Ende des ersten Tages, sonst könnte man erst das Ergebnis abwarten */
export const canAnswer = (d: Duel, person: string, now = today()) =>
  !d.cancelled && now <= d.start && d.invited.includes(person) && !d.answers[person]
/** Zurückziehen geht, solange niemand angenommen hat */
export const canCancel = (d: Duel, person: string, now = today()) =>
  !d.cancelled && d.from === person && now <= d.start && accepted(d).length === 1

export function duelState(d: Duel, now = today()): DuelState {
  if (d.cancelled) return 'void'
  if (accepted(d).length < 2) return now <= d.start && unanswered(d).length ? 'open' : 'void'
  return now < d.start ? 'open' : now <= d.end ? 'running' : 'done'
}

function score(kind: DuelKind, runs: Run[]): number {
  switch (kind) {
    case 'dist': return sum(runs, (r) => r.dist)
    case 'runs': return runs.length
    case 'points': return totalPoints(runs)
    case 'time': return sum(runs, (r) => r.dur)
    case 'elev': return sum(runs, (r) => r.elev)
    case 'longest': return Math.max(0, ...runs.map((r) => r.dist))
    default: {
      const f = fastest(runs, kind === 'fast5' ? 5000 : 10000)
      return f ? -f.sec : 0
    }
  }
}
export function duelValue(kind: DuelKind, v: number): string {
  if (v === 0) return '–'
  switch (kind) {
    case 'dist': case 'longest': return fmtKm(v) + ' km'
    case 'runs': return `${v} ${v === 1 ? 'Lauf' : 'Läufe'}`
    case 'points': return fmtPts(v) + ' Punkte'
    case 'time': return fmtHours(v)
    case 'elev': return `${Math.round(v)} Hm`
    default: return fmtTime(-v)
  }
}

export interface Standing { person: string; score: number; place: number | null; delta: number }

/**
 * Stand unter allen, die angenommen haben, Bester zuerst. delta: Punkte, wenn es so endet.
 * Jeder Verlierer gibt seinen Einsatz ab, bei Gleichstand teilen sich die Sieger den Topf.
 */
export function standings(d: Duel, runsOf: Map<string, Run[]>): Standing[] {
  const rows = accepted(d).filter((p) => runsOf.has(p)).map((person) => ({
    person, score: score(d.kind, runsOf.get(person)!.filter((r) => dayNo(r) >= d.start && dayNo(r) <= d.end)),
  }))
  // 0 heißt: nichts Zählbares. Zeiten sind negativ, damit immer der größte Wert gewinnt.
  const rank = (s: number) => (s === 0 ? -Infinity : s)
  rows.sort((a, b) => (rank(a.score) === rank(b.score) ? 0 : rank(b.score) - rank(a.score)))
  const winners = rows.filter((r) => r.score !== 0 && r.score === rows[0].score).length
  const losers = rows.length - winners
  return rows.map((r) => {
    const place = r.score === 0 ? null : rows.findIndex((x) => x.score === r.score) + 1
    const delta = !winners || !losers ? 0 : place === 1 ? round1((losers * d.stake) / winners) : -d.stake
    return { ...r, place, delta }
  })
}

/** Gewonnene und verlorene Punkte aller beendeten Duelle je Person */
export function duelPoints(duels: Duel[], runsOf: Map<string, Run[]>, now = today()): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of duels) {
    if (duelState(d, now) !== 'done') continue
    for (const s of standings(d, runsOf)) out.set(s.person, round1((out.get(s.person) ?? 0) + s.delta))
  }
  return out
}

/** Punkte, die in offenen und laufenden Duellen stecken */
export const atStake = (duels: Duel[], person: string, now = today()) =>
  sum(duels.filter((d) => ['open', 'running'].includes(duelState(d, now)) && accepted(d).includes(person)), (d) => d.stake)

export const wins = (duels: Duel[], person: string, runsOf: Map<string, Run[]>) => {
  const mine = duels.filter((d) => duelState(d) === 'done' && accepted(d).includes(person))
  return { played: mine.length, won: mine.filter((d) => standings(d, runsOf).some((s) => s.person === person && s.place === 1)).length }
}

export const LENGTHS: [number, string][] = [[1, '1 Tag'], [3, '3 Tage'], [7, '1 Woche'], [14, '2 Wochen'], [28, '4 Wochen']]
export const lastStart = (days: number) => LAST - days + 1
export const dayOf = (iso: string) => Date.parse(iso) / DAY
