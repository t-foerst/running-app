import { recordHolder, scoreboard, type Badge } from './badges'
import { fmtKm, fmtTime, sum, type Person, type Run } from './model'
import { names } from './recap'

/** Was man einzeln an- und abschalten kann */
export type Kind = 'runs' | 'badges' | 'kudos' | 'recap'
export const KINDS: [Kind, string][] = [
  ['runs', 'Jemand ist gelaufen'],
  ['badges', 'Abzeichen, Rekorde und Führungswechsel'],
  ['kudos', 'Applaus für deine Läufe'],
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
export function news(people: Person[], badges: Badge[], badgesBefore: Badge[], before: Run[], after: Run[], now: number): Note[] {
  const out: Note[] = []
  const old = new Map(before.map((r) => [r.id, r]))
  const allBefore = group(people, before)
  const allAfter = group(people, after)
  const a = scoreboard(badgesBefore, allBefore)
  const b = scoreboard(badges, allAfter)
  const active = badges.filter((x) => x.active)

  for (const p of people) {
    const fresh = allAfter.get(p.id)!.filter((r) => !old.has(r.id))
    const recent = fresh.filter((r) => now - r.start < RECENT)
    const won = active.filter((x) => (b.earned.get(p.id)?.get(x.id)?.count ?? 0) > (a.earned.get(p.id)?.get(x.id)?.count ?? 0))
      // Einen Rekord gewinnt nur, wer selbst gelaufen ist, nicht wer nach einer Löschung aufrückt
      .filter((x) => x.rule.type === 'manual' || fresh.length > 0)
    const manual = won.some((x) => x.rule.type === 'manual')
    const path = '#/p/' + p.id
    const badgeText = won.length ? `Neu: ${quote(won)}` : ''

    if (recent.length === 1) {
      const r = recent[0]
      const pace = `${fmtTime(r.dur)}, ${fmtTime(r.dur / (r.dist / 1000))} /km`
      out.push({ kind: 'runs', not: p.id, title: `${p.name} ist ${fmtKm(r.dist)} km gelaufen`, body: [pace, badgeText].filter(Boolean).join('. '), path: '#/run/' + r.id })
    } else if (recent.length > 1) {
      out.push({ kind: 'runs', not: p.id, title: `${p.name} war ${recent.length}-mal laufen`, body: [`Zusammen ${fmtKm(sum(recent, (r) => r.dist))} km`, badgeText].filter(Boolean).join('. '), path })
    }
    if (won.length) {
      const points = sum(won, (x) => x.points * (b.earned.get(p.id)!.get(x.id)!.count - (a.earned.get(p.id)?.get(x.id)?.count ?? 0)))
      out.push({ kind: 'badges', to: p.id, title: won.length === 1 ? `Abzeichen geschafft: ${won[0].name}` : `${won.length} Abzeichen geschafft`, body: `${won.length > 1 ? quote(won) + '. ' : ''}+${points.toLocaleString('de-DE')} Punkte`, path: '#/badges' })
      if (recent.length || manual) {
        out.push({ kind: 'badges', not: p.id, ...(recent.length ? { unless: 'runs' as const } : {}), title: `${p.name} hat ${won.length === 1 ? `${quote(won)} geschafft` : `${won.length} Abzeichen geschafft`}`, body: won.length > 1 ? quote(won) : won[0].desc || `${won[0].points} Punkte`, path })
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
    const body = `Mit ${b.points.get(first.id)!.toLocaleString('de-DE')} Punkten`
    out.push({ kind: 'badges', not: first.id, title: `${first.name} führt jetzt die Challenge an`, body, path: '#/board' })
    out.push({ kind: 'badges', to: first.id, title: 'Du führst jetzt die Challenge an', body, path: '#/board' })
  }
  return out
}

export interface Device { id: string; person: string; token: string; prefs: Partial<Record<Kind, boolean>> }
export const wants = (d: Device, n: Note) =>
  d.prefs[n.kind] === true && (!n.to || n.to === d.person) && n.not !== d.person && (!n.unless || d.prefs[n.unless] !== true)

/** Alles für ein Gerät zu einer Nachricht zusammenfassen; nur der Rückblick bleibt für sich */
export function bundle(d: Device, notes: Note[]): Pick<Note, 'title' | 'body' | 'path'>[] {
  const order: Kind[] = ['runs', 'badges', 'kudos']
  const mine = notes.filter((n) => wants(d, n))
  const [first, ...rest] = mine.filter((n) => n.kind !== 'recap').sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const lines = rest.slice(0, 4).map((n) => n.title)
  if (rest.length > 4) lines.push(`und ${rest.length - 4} weitere Neuigkeiten`)
  return [
    ...(first ? [{ title: first.title, body: [first.body, ...lines].join('\n'), path: rest.length > 4 ? '#/' : first.path }] : []),
    ...mine.filter((n) => n.kind === 'recap'),
  ]
}
