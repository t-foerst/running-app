import { scoreboard, type Badge } from './badges'
import { duelPoints, type Duel } from './duels'
import { dayNo, fastest, fmtKm, fmtPts, fmtTime, monthKey, personStats, round1, sum, today, YEAR, type Person, type Run } from './model'

export const monthName = (m: string) => new Date(m + '-01T00:00:00Z').toLocaleDateString('de-DE', { timeZone: 'UTC', month: 'long' })
const inMonth = (r: Run, m: string) => monthKey(dayNo(r)) === m

/** Abgeschlossene Monate der Challenge, neuester zuerst */
export function finishedMonths(now = today()): string[] {
  const current = monthKey(now)
  return Array.from({ length: 12 }, (_, i) => `${YEAR}-${String(12 - i).padStart(2, '0')}`).filter((m) => m < current)
}

export interface Winner { label: string; who: Person[]; value: string }

/** runsOf: alle Läufe der Challenge je Person, chronologisch */
export function recap(month: string, people: Person[], runsOf: Map<string, Run[]>, badges: Badge[], duels: Duel[] = []) {
  const upTo = (m: string) => new Map(people.map((p) => [p.id, (runsOf.get(p.id) ?? []).filter((r) => monthKey(dayNo(r)) <= m)]))
  const i = Number(month.slice(5))
  const previous = i > 1 ? `${month.slice(0, 5)}${String(i - 1).padStart(2, '0')}` : null
  const pointsAt = (m: string) => scoreboard(badges, upTo(m), duelPoints(duels.filter((d) => monthKey(d.end) <= m), runsOf)).points
  const end = pointsAt(month)
  const start = previous ? pointsAt(previous) : new Map<string, number>()
  const rows = people.map((p) => {
    const all = runsOf.get(p.id) ?? []
    const runs = all.filter((r) => inMonth(r, month))
    return {
      p, runs, s: personStats(runs),
      before: previous ? sum(all.filter((r) => inMonth(r, previous)), (r) => r.dist) : 0,
      // Ein verlorener Wanderpokal kann Punkte kosten
      gained: round1((end.get(p.id) ?? 0) - (start.get(p.id) ?? 0)),
      points: end.get(p.id) ?? 0,
    }
  })
  const active = rows.filter((r) => r.runs.length)
  type Row = (typeof rows)[number]
  const win = (label: string, f: (r: Row) => number | null, show: (v: number) => string): Winner[] => {
    const v = Math.max(...active.map((r) => f(r) ?? -Infinity))
    if (!Number.isFinite(v) || v === 0) return []
    return [{ label, who: active.filter((r) => f(r) === v).map((r) => r.p), value: show(v) }]
  }
  const time = (m: number) => (r: Row) => { const f = fastest(r.runs, m); return f ? -f.sec : null }
  const winners = [
    ...win('Meiste Kilometer', (r) => r.s.dist, (v) => fmtKm(v) + ' km'),
    ...win('Meiste Lauftage', (r) => r.s.days, String),
    ...win('Längster Lauf', (r) => r.s.longest?.dist ?? null, (v) => fmtKm(v) + ' km'),
    ...win('Schnellste 5 km', time(5000), (v) => fmtTime(-v)),
    ...win('Schnellste 10 km', time(10000), (v) => fmtTime(-v)),
    ...win('Meiste Höhenmeter', (r) => r.s.elev, (v) => Math.round(v).toLocaleString('de-DE')),
    ...win('Meiste neue Punkte', (r) => Math.max(0, r.gained), fmtPts),
  ]
  const dist = sum(rows, (r) => r.s.dist)
  const before = sum(rows, (r) => r.before)
  const count = sum(rows, (r) => r.runs.length)
  const standing = rows.filter((r) => r.points > 0).sort((a, b) => b.points - a.points)
  return { month, rows, winners, dist, before, count, standing, text: summary() }

  function summary(): string {
    const name = monthName(month)
    if (!count) return `Im ${name} ist niemand gelaufen. Der nächste Monat kann nur besser werden.`
    const out = [`Im ${name} seid ihr zusammen ${fmtKm(dist)} km gelaufen, verteilt auf ${count} ${count === 1 ? 'Lauf' : 'Läufe'}.`]
    if (previous && before > 0) {
      const pct = Math.round((dist / before - 1) * 100)
      out.push(pct === 0 ? `Das ist genauso viel wie im ${monthName(previous)}.` : `Das sind ${Math.abs(pct)} % ${pct > 0 ? 'mehr' : 'weniger'} als im ${monthName(previous)}.`)
    }
    const top = winners[0]
    if (top) out.push(`Am weitesten kam${top.who.length > 1 ? 'en' : ''} ${names(top.who)} mit ${top.value}.`)
    if (standing[0]) {
      const lead = standing.filter((r) => r.points === standing[0].points).map((r) => r.p)
      out.push(`Die Challenge führ${lead.length > 1 ? 'en' : 't'} ${names(lead)} mit ${fmtPts(standing[0].points)} Punkten an.`)
    }
    return out.join(' ')
  }
}
export const names = (p: Person[]) => p.map((x) => x.name).join(', ').replace(/, ([^,]*)$/, ' und $1')
