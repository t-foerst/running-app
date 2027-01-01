import { dayDate, fmtKm, today } from '../model'
import { finishedMonths, monthName, names, recap } from '../recap'
import { Avatar, Page, useData } from '../ui'

/** In der ersten Woche eines Monats auf den Rückblick hinweisen */
export function RecapLink() {
  const last = finishedMonths()[0]
  if (!last || last.endsWith('-12') || dayDate(today()).getUTCDate() > 7) return null
  return <a className="notice" href={'#/recap/' + last}><b>Euer {monthName(last)} im Rückblick</b><span>Ein kleines Zwischenfazit</span></a>
}

export function RecapList() {
  const months = finishedMonths()
  if (!months.length) return null
  return <><h2>Monatsrückblicke</h2><div className="chips">{months.map((m) => <a key={m} className="chip" href={'#/recap/' + m}>{monthName(m)}</a>)}</div></>
}

export function RecapPage({ month }: { month: string }) {
  const { people, runsOf, badges, me } = useData()
  if (!finishedMonths().includes(month)) return <Page title="Rückblick" sub><p>Diesen Rückblick gibt es (noch) nicht.</p></Page>
  const r = recap(month, people, runsOf, badges)
  const mine = r.rows.find((x) => x.p.id === me)
  const diff = mine ? mine.s.dist - mine.before : 0
  return (
    <Page title={`${monthName(month)} im Rückblick`} sub>
      <section className="bib">
        <span className="bib-event">Zusammen gelaufen</span>
        <strong className="bib-no">{fmtKm(r.dist)}</strong>
        <span className="bib-unit">Kilometer im {monthName(month)}</span>
      </section>
      <p className="recap-text">{r.text}</p>
      {mine && <>
        <h2>Dein {monthName(month)}</h2>
        {mine.runs.length ? <dl className="facts">
          <div><dt>Kilometer</dt><dd>{fmtKm(mine.s.dist)}{mine.before > 0 && <small>{fmtKm(Math.abs(diff))} km {diff >= 0 ? 'mehr' : 'weniger'} als im Vormonat</small>}</dd></div>
          <div><dt>Läufe</dt><dd>{mine.s.count}<small>an {mine.s.days} {mine.s.days === 1 ? 'Tag' : 'Tagen'}</small></dd></div>
          <div><dt>Punkte</dt><dd>{mine.gained > 0 ? '+' : ''}{mine.gained.toLocaleString('de-DE')}</dd></div>
        </dl> : <p className="muted">Kein Lauf in diesem Monat. Nächstes Mal!</p>}
      </>}
      {r.winners.length > 0 && <>
        <h2>Die Besten im {monthName(month)}</h2>
        <dl className="facts">{r.winners.map((w) => <div key={w.label}><dt>{w.label}</dt><dd>{names(w.who)}<small>{w.value}</small></dd></div>)}</dl>
      </>}
      {r.standing.length > 0 && <>
        <h2>Stand der Challenge Ende {monthName(month)}</h2>
        <ol className="board">{r.standing.slice(0, 5).map((x) => (
          <li key={x.p.id}><a href={'#/p/' + x.p.id}><span className="rank">{r.standing.filter((y) => y.points > x.points).length + 1}</span><Avatar p={x.p} size={36} /><b>{x.p.name}</b><span className="board-val"><strong>{x.points.toLocaleString('de-DE')}</strong> Punkte</span></a></li>
        ))}</ol>
      </>}
    </Page>
  )
}
