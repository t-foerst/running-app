import { useEffect, useState } from 'react'
import { toggleKudos } from '../db'
import { dayNo, fmtClock, fmtDay, fmtKm, fmtPace, fmtPts, fmtTime, inPeriod, isOver, minuteOfDay, runPoints, sum, type Run } from '../model'
import { health, isApp } from '../native'
import { Avatar, Page, useData } from '../ui'
import { DuelNotice } from './Duels'
import { ChallengeLink } from './Final'
import { Photo } from './Photo'
import { PushCard } from './Push'
import { RecapLink } from './Recap'
import { UpdateCard } from './Update'

export function Feed() {
  const { runs, runsOf, me } = useData()
  const [limit, setLimit] = useState(40)
  const [connect, setConnect] = useState(false)
  useEffect(() => {
    if (isApp) void health.status().then((s) => setConnect(!s.canRead))
  }, [])
  const week = runs.filter((r) => inPeriod(r, 'week'))
  const mine = (runsOf.get(me) ?? []).filter((r) => inPeriod(r, 'week'))
  const list = runs.slice(-limit).reverse()
  return (
    <Page title="Läufe">
      <section className="week">
        <div><strong>{fmtKm(sum(week, (r) => r.dist))}</strong><span>km zusammen diese Woche</span></div>
        <div><strong>{fmtKm(sum(mine, (r) => r.dist))}</strong><span>km davon von dir</span></div>
      </section>
      <UpdateCard compact />
      <DuelNotice />
      {isOver() && <ChallengeLink />}
      <RecapLink />
      <PushCard compact />
      {connect && (
        <a className="notice" href="#/me"><b>Health Connect verbinden</b><span>Dann landen deine Läufe von selbst hier.</span></a>
      )}
      {list.length === 0 && (
        <div className="empty"><p>Noch kein Lauf eingetragen.</p><a className="btn primary" href="#/new">Ersten Lauf eintragen</a></div>
      )}
      <ol className="feed">
        {list.map((r, i) => {
          const d = dayNo(r)
          return (
            <li key={r.id}>
              {(i === 0 || dayNo(list[i - 1]) !== d) && <h2>{fmtDay(d)}</h2>}
              <RunCard r={r} />
            </li>
          )
        })}
      </ol>
      {runs.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 40)}>Ältere Läufe zeigen</button>}
      <a className="fab" href="#/new" aria-label="Lauf eintragen">+</a>
    </Page>
  )
}

export function RunCard({ r, hideName }: { r: Run; hideName?: boolean }) {
  const { person, me, write } = useData()
  const p = person(r.person)
  const given = r.kudos?.includes(me)
  return (
    <article className="run">
      <a className="run-main" href={'#/run/' + r.id}>
        {!hideName && <Avatar p={p} />}
        <div className="run-who">
          <b>{hideName ? fmtDay(dayNo(r)) : p?.name}</b>
          <span>{fmtClock(minuteOfDay(r))} Uhr{r.elev ? `, ${Math.round(r.elev)} Hm` : ''}</span>
          <span>{fmtPts(runPoints(r))} Punkte</span>
        </div>
        <div className="run-dist"><strong>{fmtKm(r.dist, 2)}</strong> km
          <span>{fmtTime(r.dur)}, {fmtPace(r)}</span>
        </div>
      </a>
      {!!r.photos?.length && (
        <a className="run-photo" href={'#/run/' + r.id}><Photo id={r.photos[0]} alt={`Bild zum Lauf von ${p?.name}`} />{r.photos.length > 1 && <span>+{r.photos.length - 1}</span>}</a>
      )}
      {(r.note || !hideName) && (
        <div className="run-foot">
          <p>{r.note}</p>
          {!hideName && (r.person !== me || !!r.kudos?.length) && (
            <button className="kudos" aria-pressed={given} disabled={r.person === me} onClick={() => write(toggleKudos(r, me))}
              aria-label={`Applaus${r.kudos?.length ? `, bisher ${r.kudos.length}` : ''}`}>👏 {r.kudos?.length || ''}</button>
          )}
        </div>
      )}
    </article>
  )
}
