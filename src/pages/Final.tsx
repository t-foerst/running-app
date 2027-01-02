import { daysLeft, fastest, fmtHours, fmtKm, fmtPts, fmtTime, isOver, personStats, YEAR, type Person, type Run } from '../model'
import { wins } from '../duels'
import { RecapList } from './Recap'
import { Avatar, Page, useData } from '../ui'

export function ChallengeLink() {
  const left = daysLeft()
  return (
    <a className="notice" href="#/final">
      <b>{isOver() ? `Die Challenge ${YEAR} ist vorbei` : `Challenge ${YEAR}`}</b>
      <span>{isOver() ? 'Zur Auswertung' : `Zwischenstand ansehen, noch ${left} ${left === 1 ? 'Tag' : 'Tage'}`}</span>
    </a>
  )
}

/** Auswertung: bis Silvester Zwischenstand, danach Endstand */
export function Final() {
  const { people, runsOf, runs, score, badges, duels } = useData()
  const all = people.map((p) => {
    const mine = runsOf.get(p.id) ?? []
    return { p, won: wins(duels, p.id, runsOf).won, runPoints: score.parts.get(p.id)?.runs ?? 0, runs: mine, s: personStats(mine), points: score.points.get(p.id) ?? 0,
      badges: badges.filter((b) => score.earned.get(p.id)?.get(b.id)?.count).length }
  }).filter((x) => x.runs.length > 0)
  type Row = (typeof all)[number]
  const podium = [...all].sort((a, b) => b.points - a.points || b.s.dist - a.s.dist)
  const time = (m: number) => (x: Row) => { const f = fastest(x.runs, m); return f ? -f.sec : null }
  const quick = (v: number) => fmtTime(-v)
  const cats: [string, (x: Row) => number | null, (v: number) => string][] = [
    ['Meiste Kilometer', (x) => x.s.dist, (v) => fmtKm(v) + ' km'],
    ['Meiste Läufe', (x) => x.s.count, String],
    ['Meiste Laufpunkte', (x) => x.runPoints, fmtPts],
    ['Meiste Lauftage', (x) => x.s.days, String],
    ['Längste Zeit unterwegs', (x) => x.s.dur, fmtHours],
    ['Längster Lauf', (x) => x.s.longest?.dist ?? null, (v) => fmtKm(v) + ' km'],
    ['Stärkste Woche', (x) => x.s.bestWeek, (v) => fmtKm(v) + ' km'],
    ['Längste Tagesserie', (x) => x.s.streak.longest, (v) => `${v} ${v === 1 ? 'Tag' : 'Tage'}`],
    ['Meiste Höhenmeter', (x) => x.s.elev, (v) => Math.round(v).toLocaleString('de-DE')],
    ['Schnellste 5 km', time(5000), quick],
    ['Schnellste 10 km', time(10000), quick],
    ['Schnellster Halbmarathon', time(21097), quick],
    ['Schnellster Marathon', time(42195), quick],
    ['Meiste Starts vor 8 Uhr', (x) => x.s.early, String],
    ['Meiste verschiedene Abzeichen', (x) => x.badges, String],
    ['Meiste gewonnene Duelle', (x) => x.won, String],
  ]
  const left = daysLeft()
  return (
    <Page title={`Challenge ${YEAR}`} sub>
      <p className="lead">{isOver() ? 'Endstand. Danke fürs Mitlaufen!' : `Zwischenstand, noch ${left} ${left === 1 ? 'Tag' : 'Tage'} bis zur Auswertung.`}</p>
      {all.length === 0 ? <div className="empty"><p>{YEAR} ist noch niemand gelaufen.</p></div> : <>
        <ol className="podium">
          {podium.slice(0, 3).map(({ p, points, s }) => {
            // Gleichstand bei Punkten und Kilometern teilt sich den Platz
            const place = podium.findIndex((x) => x.points === points && x.s.dist === s.dist) + 1
            return (
              <li key={p.id} className={'place' + place}>
                <a href={'#/p/' + p.id}><Avatar p={p} size={place === 1 ? 64 : 50} /><b>{p.name}</b></a>
                <div><strong>{place}</strong><span>{fmtPts(points)} Punkte</span><span>{fmtKm(s.dist)} km</span></div>
              </li>
            )
          })}
        </ol>
        <h2>Alle zusammen</h2>
        <Together runs={runs} people={all.length} />
        <h2>Die Besten</h2>
        <dl className="facts">
          {cats.map(([label, f, show]) => {
            const w = winners(all.map((x) => ({ p: x.p, v: f(x) })))
            return <div key={label}><dt>{label}</dt><dd>{w ? <>{w.who.map((p) => p.name).join(', ')}<small>{show(w.v)}</small></> : '–'}</dd></div>
          })}
        </dl>
      </>}
      <RecapList />
    </Page>
  )
}

function winners(rows: { p: Person; v: number | null }[]) {
  const ok = rows.filter((r): r is { p: Person; v: number } => r.v !== null && r.v !== 0)
  if (!ok.length) return null
  const v = Math.max(...ok.map((r) => r.v))
  return { v, who: ok.filter((r) => r.v === v).map((r) => r.p) }
}

function Together({ runs, people }: { runs: Run[]; people: number }) {
  const s = personStats(runs)
  return (
    <dl className="facts">
      <div><dt>Kilometer</dt><dd>{fmtKm(s.dist)}</dd></div>
      <div><dt>Läufe</dt><dd>{s.count} von {people} {people === 1 ? 'Person' : 'Leuten'}</dd></div>
      <div><dt>Zeit</dt><dd>{fmtHours(s.dur)}</dd></div>
    </dl>
  )
}
