import { fullName, recordHolder, scoreboard, type Badge } from './badges'
import { DUEL_KINDS, duelState, standings, type Duel, type DuelState } from './duels'
import { dayDate, fmtKm, fmtPts, fmtTime, sum, type Person, type Run } from './model'
import { names } from './recap'

/** Was man einzeln an- und abschalten kann */
export type Kind = 'runs' | 'badges' | 'kudos' | 'duels' | 'recap'
export const KINDS: [Kind, string][] = [
  ['runs', 'Jemand ist gelaufen'],
  ['badges', 'Abzeichen, Rekorde und Führungswechsel'],
  ['kudos', 'Applaus für deine Läufe'],
  ['duels', 'Duelle: Herausforderungen, Antworten, Ergebnisse'],
  ['recap', 'Monatsrückblick und Auswertung'],
]

export interface Note {
  kind: Kind
  /** Empfänger; fehlt: alle */
  to?: string
  /** diese Person nicht */
  not?: string
  /** nur an Geräte, die diese Art abgeschaltet haben (sonst käme es doppelt) */
  unless?: Kind
  title: string
  body: string
  path: string
}

const RECENT = 3 * 86400000 // ältere Läufe sind Nachträge und keine Neuigkeit

const group = (people: Person[], runs: Run[]) => {
  const m = new Map<string, Run[]>(people.map((p) => [p.id, []]))
  for (const r of [...runs].sort((a, b) => a.start - b.start)) m.get(r.person)?.push(r)
  return m
}
const quote = (b: Badge[]) => b.map((x) => `„${x.name}“`).join(', ')

/**
 * Neuigkeiten zwischen zwei Ständen. Beide werden mit denselben heutigen Regeln bewertet,
 * damit ein im Admin-Bereich geändertes Abzeichen keine Nachrichtenflut auslöst.
 */
export function news(people: Person[], badges: Badge[], badgesBefore: Badge[], before: Run[], after: Run[], now: number,
  duelsBefore?: Map<string, number>, duelsAfter?: Map<string, number>): Note[] {
  const out: Note[] = []
  const old = new Map(before.map((r) => [r.id, r]))
  const allBefore = group(people, before)
  const allAfter = group(people, after)
  const a = scoreboard(badgesBefore, allBefore, duelsBefore)
  const b = scoreboard(badges, allAfter, duelsAfter)
  const active = badges.filter((x) => x.active)

  for (const p of people) {
    const fresh = allAfter.get(p.id)!.filter((r) => !old.has(r.id))
    const recent = fresh.filter((r) => now - r.start < RECENT)
    const won = active.filter((x) => {
      const [is, was] = [b, a].map((s) => s.earned.get(p.id)?.get(x.id))
      // Aufstieg um eine Stufe: gleich viele Erfolge, aber mehr Punkte
      return (is?.count ?? 0) > (was?.count ?? 0) || (is?.points ?? 0) > (was?.points ?? 0)
    })
      // Einen Rekord gewinnt nur, wer selbst gelaufen ist, nicht wer nach einer Löschung aufrückt
      .filter((x) => x.rule.type === 'manual' || fresh.length > 0)
    const manual = won.some((x) => x.rule.type === 'manual')
    const path = '#/p/' + p.id
    const label = (x: Badge) => fullName(x, b.earned.get(p.id)?.get(x.id)?.hits.at(-1)?.level)
    const wonText = won.map((x) => `„${label(x)}“`).join(', ')
    const badgeText = won.length ? `Neu: ${wonText}` : ''

    if (recent.length === 1) {
      const r = recent[0]
      const pace = `${fmtTime(r.dur)}, ${fmtTime(r.dur / (r.dist / 1000))} /km`
      out.push({ kind: 'runs', not: p.id, title: `${p.name} ist ${fmtKm(r.dist)} km gelaufen`, body: [pace, badgeText].filter(Boolean).join('. '), path: '#/run/' + r.id })
    } else if (recent.length > 1) {
      out.push({ kind: 'runs', not: p.id, title: `${p.name} war ${recent.length}-mal laufen`, body: [`Zusammen ${fmtKm(sum(recent, (r) => r.dist))} km`, badgeText].filter(Boolean).join('. '), path })
    }
    if (won.length) {
      // Beim Aufstieg in die nächste Wochenstufe fällt die vorige weg
      const moved = active.filter((x) => won.includes(x) || x.rule.type === 'weekly')
      const points = sum(moved, (x) => (b.earned.get(p.id)?.get(x.id)?.points ?? 0) - (a.earned.get(p.id)?.get(x.id)?.points ?? 0))
      out.push({ kind: 'badges', to: p.id, title: won.length === 1 ? `Abzeichen geschafft: ${label(won[0])}` : `${won.length} Abzeichen geschafft`, body: `${won.length > 1 ? wonText + '. ' : ''}+${fmtPts(points)} Punkte`, path: '#/badges' })
      if (recent.length || manual) {
        out.push({ kind: 'badges', not: p.id, ...(recent.length ? { unless: 'runs' as const } : {}), title: `${p.name} hat ${won.length === 1 ? `${wonText} geschafft` : `${won.length} Abzeichen geschafft`}`, body: won.length > 1 ? wonText : won[0].desc || `+${fmtPts(points)} Punkte`, path })
      }
    }

    for (const r of allAfter.get(p.id)!) {
      const who = (r.kudos ?? []).filter((k) => k !== p.id && !old.get(r.id)?.kudos?.includes(k)).map((k) => people.find((x) => x.id === k)).filter((x) => !!x)
      if (who.length) out.push({ kind: 'kudos', to: p.id, title: `${names(who)} applaudier${who.length > 1 ? 'en' : 't'} dir`, body: `Für deinen Lauf über ${fmtKm(r.dist)} km`, path: '#/run/' + r.id })
    }
  }

  // Wanderpokal verloren
  for (const x of active) {
    if (x.rule.type !== 'record') continue
    const was = recordHolder(x.rule, allBefore)?.person
    const is = recordHolder(x.rule, allAfter)?.person
    const thief = people.find((p) => p.id === is)
    if (!was || !thief || was === is || !allAfter.get(thief.id)!.some((r) => !old.has(r.id))) continue
    out.push({ kind: 'badges', to: was, title: `${thief.name} hat dir ${quote([x])} abgenommen`, body: 'Zeit für eine Revanche.', path: '#/badges' })
  }

  // Führungswechsel, nur bei eindeutiger Spitze
  const leader = (points: Map<string, number>) => {
    const [x, y] = [...points].sort((m, n) => n[1] - m[1])
    return x && x[1] > 0 && x[1] > (y?.[1] ?? 0) ? x[0] : null
  }
  const was = leader(a.points)
  const is = leader(b.points)
  const first = people.find((p) => p.id === is)
  if (was && first && was !== is) {
    const body = `Mit ${fmtPts(b.points.get(first.id)!)} Punkten`
    out.push({ kind: 'badges', not: first.id, title: `${first.name} führt jetzt die Challenge an`, body, path: '#/board' })
    out.push({ kind: 'badges', to: first.id, title: 'Du führst jetzt die Challenge an', body, path: '#/board' })
  }
  return out
}

/** Zuletzt gemeldeter Stand eines Duells */
export interface DuelMark { answers: Duel['answers']; state: DuelState }
export const duelMarks = (duels: Duel[], day: number): Record<string, DuelMark> =>
  Object.fromEntries(duels.map((d) => [d.id, { answers: d.answers, state: duelState(d, day) }]))

const date = (day: number) => dayDate(day).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'numeric' })

export function duelNews(people: Person[], duels: Duel[], before: Record<string, DuelMark>, runs: Run[], day: number): Note[] {
  const out: Note[] = []
  const name = (id: string) => people.find((p) => p.id === id)?.name
  const runsOf = group(people, runs)
  for (const d of duels) {
    const old = before[d.id]
    const state = duelState(d, day)
    const from = name(d.from)
    if (!from) continue
    const what = `${DUEL_KINDS[d.kind]}, ${d.start === d.end ? date(d.start) : `${date(d.start)} bis ${date(d.end)}`}`
    const note = (to: string, title: string, body: string) => out.push({ kind: 'duels', to, title, body, path: '#/duels' })
    if (!old && !d.cancelled && day <= d.start) {
      for (const p of d.invited) if (!d.answers[p]) note(p, `${from} fordert dich heraus`, `${what}, ${d.stake ? `Einsatz: ${d.stake} Punkte` : 'ohne Einsatz'}`)
    }
    for (const p of d.invited) {
      if (d.answers[p] && !old?.answers[p] && name(p)) note(d.from, `${name(p)} ${d.answers[p] === 'yes' ? 'nimmt deine Herausforderung an' : 'lehnt dein Duell ab'}`, what)
    }
    if (state === 'done' && old?.state !== 'done') {
      const table = standings(d, runsOf)
      const best = table.filter((s) => s.place === 1)
      const first = names(best.map((s) => people.find((p) => p.id === s.person)!))
      for (const s of table) {
        const title = !best.length ? 'Duell ohne Sieger' : s.place !== 1 ? `Duell verloren gegen ${first}` : best.length > 1 ? 'Duell unentschieden' : 'Duell gewonnen!'
        note(s.person, title, s.delta ? `${what}, ${s.delta > 0 ? '+' : '−'}${fmtPts(Math.abs(s.delta))} Punkte` : what)
      }
    }
  }
  return out
}

export interface Device { id: string; person: string; token: string; prefs: Partial<Record<Kind, boolean>> }
export const wants = (d: Device, n: Note) =>
  d.prefs[n.kind] === true && (!n.to || n.to === d.person) && n.not !== d.person && (!n.unless || d.prefs[n.unless] !== true)

/** Alles für ein Gerät zu einer Nachricht zusammenfassen; nur der Rückblick bleibt für sich */
export function bundle(d: Device, notes: Note[]): Pick<Note, 'title' | 'body' | 'path'>[] {
  const order: Kind[] = ['duels', 'runs', 'badges', 'kudos']
  const mine = notes.filter((n) => wants(d, n))
  const [first, ...rest] = mine.filter((n) => n.kind !== 'recap').sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const lines = rest.slice(0, 4).map((n) => n.title)
  if (rest.length > 4) lines.push(`und ${rest.length - 4} weitere Neuigkeiten`)
  return [
    ...(first ? [{ title: first.title, body: [first.body, ...lines].join('\n'), path: rest.length > 4 ? '#/' : first.path }] : []),
    ...mine.filter((n) => n.kind === 'recap'),
  ]
}
