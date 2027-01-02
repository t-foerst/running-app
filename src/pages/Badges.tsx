import { CATEGORIES, categoryOf, describe, pointsUnit, recordTable, recordValue, type Badge, type Category, type Earned, type Hit } from '../badges'
import { dayDate, dayNo, fmtDay, fmtKm, fmtPts, fmtTime, sum, timeOver, weekNo, weekStart, type Person, type Run } from '../model'
import { Avatar, Page, useData } from '../ui'

export function Coin({ b, off }: { b: Pick<Badge, 'emoji'>; off?: boolean }) {
  return <span className={'coin' + (off ? ' off' : '')} aria-hidden>{b.emoji}</span>
}

/** Übersicht: woher die Punkte kommen und je Kategorie eine Kachel */
export function BadgesPage({ category }: { category?: string }) {
  const { badges, score, me } = useData()
  const active = badges.filter((b) => b.active)
  const hit = CATEGORIES.find(([c]) => c === category)
  if (hit) return <CategoryPage id={hit[0]} title={hit[2]} list={active.filter((b) => categoryOf(b) === hit[0])} />
  const mine = score.earned.get(me)
  const got = active.filter((b) => mine?.get(b.id)?.count).length
  return (
    <Page title="Abzeichen">
      <p className="lead"><strong>{fmtPts(score.points.get(me) ?? 0)}</strong> Punkte, {got} von {active.length} Abzeichen</p>
      <PointParts id={me} />
      {active.length === 0 && <div className="empty"><p>Noch keine Abzeichen angelegt. Das geht im Admin-Bereich.</p><a className="btn" href="#/admin">Zum Admin-Bereich</a></div>}
      <ul className="tiles">
        {CATEGORIES.map(([id, emoji, name, text]) => {
          const list = active.filter((b) => categoryOf(b) === id)
          if (!list.length) return null
          const have = list.filter((b) => mine?.get(b.id)?.count)
          return (
            <li key={id}><a href={'#/badges/' + id}>
              <Coin b={{ emoji }} off={!have.length} />
              <div><h2>{name}</h2><p>{text}</p></div>
              <span className="pts"><strong>{have.length}/{list.length}</strong>{fmtPts(sum(have, (b) => b.points * mine!.get(b.id)!.count))} Punkte</span>
            </a></li>
          )
        })}
      </ul>
      <p className="muted">Laufpunkte gibt es für jeden Lauf: Kilometer × (km/h)² ÷ 100. 10 km in einer Stunde bringen also 10 Punkte.</p>
    </Page>
  )
}

export function PointParts({ id }: { id: string }) {
  const { score } = useData()
  const p = score.parts.get(id)
  if (!p) return null
  return (
    <dl className="parts">
      <div><dt>Läufe</dt><dd>{fmtPts(p.runs)}</dd></div>
      <div><dt>Abzeichen</dt><dd>{fmtPts(p.badges)}</dd></div>
      <div><dt>Duelle</dt><dd>{p.duels > 0 && '+'}{fmtPts(p.duels)}</dd></div>
    </dl>
  )
}

function CategoryPage({ id, title, list }: { id: Category; title: string; list: Badge[] }) {
  const { people, score, me } = useData()
  return (
    <Page title={title} sub>
      {list.length === 0 && <p className="muted">Hier gibt es gerade keine Abzeichen.</p>}
      <ul className="badges">
        {list.map((b) => {
          const e = score.earned.get(me)?.get(b.id)
          const holders = people.map((p) => ({ p, e: score.earned.get(p.id)?.get(b.id) }))
            .filter((x): x is { p: Person; e: Earned } => !!x.e?.count)
            .sort((x, y) => y.e.count - x.e.count || (x.e.hits[0]?.day ?? 0) - (y.e.hits[0]?.day ?? 0))
          return (
            <li key={b.id} className={e?.count ? 'got' : ''}>
              <div className="badge-head">
                <Coin b={b} off={!e?.count} />
                <div>
                  <h3>{b.name}{b.repeat && e && e.count > 0 && (b.max || e.count > 1) && <em> {b.max ? `${e.count} von ${b.max}` : `×${e.count}`}</em>}</h3>
                  <p>{describe(b.rule)}</p>
                  {b.desc && <p className="muted">{b.desc}</p>}
                  <Progress b={b} e={e} />
                </div>
                <span className="pts"><strong>{b.points}</strong>{pointsUnit(b)}</span>
              </div>
              {id === 'pokale' ? <Ranking b={b} /> : holders.length > 0
                ? <div className="holders">{holders.map((x) => <Holder key={x.p.id} b={b} {...x} />)}</div>
                : <p className="nobody">Hat noch niemand geschafft.</p>}
            </li>
          )
        })}
      </ul>
    </Page>
  )
}

/** Eine Person mit allen ihren Erfolgen; aufgeklappt sieht man jeden einzeln */
function Holder({ b, p, e }: { b: Badge; p: Person; e: Earned }) {
  const { me } = useData()
  const row = <><Avatar p={p} size={30} /><b>{p.id === me ? 'Du' : p.name}</b>{e.count > 1 && <em>×{e.count}</em>}<span>{e.last === null ? 'Verliehen' : fmtDay(e.last)}</span></>
  if (!e.hits.length) return <div className="holder"><div className="holder-row">{row}</div></div>
  return (
    <details className="holder">
      <summary className="holder-row">{row}</summary>
      <ol>{[...e.hits].reverse().map((h, i) => <HitRow key={i} n={e.hits.length - i} b={b} h={h} person={p.id} />)}</ol>
    </details>
  )
}

function HitRow({ b, h, n, person }: { b: Badge; h: Hit; n: number; person: string }) {
  const { runsOf } = useData()
  const runs = runsOf.get(person) ?? []
  const r = runs.find((x) => x.id === h.run)
  const text = r ? runText(b, r) : b.rule.type === 'weekly' ? weekText(h.day, runs) : ''
  const body = <><span>{n}.</span><b>{fmtDay(h.day)}</b><span>{text}</span></>
  return <li>{r ? <a href={'#/run/' + r.id}>{body}</a> : <div>{body}</div>}</li>
}
function runText(b: Badge, r: Run) {
  if (b.rule.type === 'time') return `${fmtTime(timeOver(r, b.rule.km * 1000)!)} auf ${b.rule.km.toLocaleString('de-DE')} km`
  const elev = b.rule.type === 'sum' && b.rule.metric === 'elev' && r.elev
  return `${fmtKm(r.dist)} km in ${fmtTime(r.dur)}${elev ? `, ${Math.round(r.elev!)} Hm` : ''}`
}
function weekText(day: number, runs: Run[]) {
  const week = weekNo(day)
  const mine = runs.filter((r) => weekNo(dayNo(r)) === week)
  const d = (x: number) => dayDate(x).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'numeric' })
  return `${mine.length} Läufe vom ${d(weekStart(week))} bis ${d(weekStart(week) + 6)}`
}

/** Wanderpokal: nicht nur wer ihn hat, sondern auch wer wie nah dran ist */
function Ranking({ b }: { b: Badge }) {
  const { runsOf, person, me } = useData()
  if (b.rule.type !== 'record') return null
  const rule = b.rule
  const table = recordTable(rule, runsOf)
  if (!table.length) return <p className="nobody">Noch frei. Wer holt ihn sich?</p>
  return (
    <ol className="holders">
      {table.map((x, i) => {
        const p = person(x.person)
        return (
          <li key={x.person} className={'holder' + (i === 0 ? ' first' : '')}>
            <a className="holder-row" href={x.run ? '#/run/' + x.run : '#/p/' + x.person}>
              <i>{i + 1}</i><Avatar p={p} size={30} /><b>{x.person === me ? 'Du' : p?.name}</b>
              <span><strong>{recordValue(rule, x.score)}</strong>{fmtDay(x.day)}</span>
            </a>
          </li>
        )
      })}
    </ol>
  )
}

function Progress({ b, e }: { b: Badge; e?: Earned }) {
  if (!e || e.count || b.rule.type === 'record' || b.rule.type === 'manual' || e.progress <= 0) return null
  const pct = Math.min(99, Math.floor(e.progress * 100))
  return <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Dein Fortschritt"><i style={{ width: pct + '%' }} /></div>
}
