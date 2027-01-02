import type { ReactNode } from 'react'
import { CATEGORIES, categoryOf, describeBadge, GROUPS, groupOf, hasLevels, levelLabel, pointsUnit, recordTable, recordValue, topPoints, type Badge, type Earned, type Hit } from '../badges'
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
  if (hit) return <CategoryPage title={hit[2]} list={active.filter((b) => categoryOf(b) === hit[0])} />
  const mine = score.earned.get(me)
  const got = active.filter((b) => mine?.get(b.id)?.count).length
  return (
    <Page title="Abzeichen">
      <p className="lead"><strong>{fmtPts(score.points.get(me) ?? 0)}</strong> Punkte, {got} von {active.length} Abzeichen</p>
      <PointParts id={me} />
      {active.length === 0 && <div className="empty"><p>Noch keine Abzeichen angelegt. Das geht im Admin-Bereich.</p><a className="btn" href="#/admin">Zum Admin-Bereich</a></div>}
      <Tiles list={active} base="#/badges/" side={(list) => {
        const have = list.filter((b) => mine?.get(b.id)?.count)
        return <><strong>{have.length}/{list.length}</strong>{fmtPts(sum(have, (b) => mine!.get(b.id)!.points))} Punkte</>
      }} />
      <p className="muted">Laufpunkte gibt es für jeden Lauf: Kilometer × (km/h)² ÷ 100. 10 km in einer Stunde bringen also 10 Punkte.</p>
    </Page>
  )
}

/** Kacheln der Kategorien, auch für den Admin-Bereich */
export function Tiles({ list, base, side }: { list: Badge[]; base: string; side: (list: Badge[]) => ReactNode }) {
  return (
    <ul className="tiles">
      {CATEGORIES.map(([id, emoji, name, text]) => {
        const mine = list.filter((b) => categoryOf(b) === id)
        return mine.length > 0 && (
          <li key={id}><a href={base + id}><Coin b={{ emoji }} /><div><h2>{name}</h2><p>{text}</p></div><span className="pts">{side(mine)}</span></a></li>
        )
      })}
    </ul>
  )
}

/** Wanderpokale, mehrfach und einmal holbare Abzeichen als getrennte Abschnitte */
export function Groups({ list, children }: { list: Badge[]; children: (list: Badge[], pokal: boolean) => ReactNode }) {
  return GROUPS.map(([id, name, text]) => {
    const mine = list.filter((b) => groupOf(b) === id)
    return mine.length > 0 && (
      <section key={id} className={'badge-group ' + id}>
        <h2>{name}</h2>
        <p className="muted">{text}</p>
        {children(mine, id === 'pokal')}
      </section>
    )
  })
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

function CategoryPage({ title, list }: { title: string; list: Badge[] }) {
  return (
    <Page title={title} sub>
      {list.length === 0 && <p className="muted">Hier gibt es gerade keine Abzeichen.</p>}
      <Groups list={list}>{(mine, pokal) => <ul className="badges">{mine.map((b) => <BadgeCard key={b.id} b={b} pokal={pokal} />)}</ul>}</Groups>
    </Page>
  )
}

function BadgeCard({ b, pokal }: { b: Badge; pokal: boolean }) {
  const { people, score, me } = useData()
  const e = score.earned.get(me)?.get(b.id)
  const levels = hasLevels(b)
  const holders = people.map((p) => ({ p, e: score.earned.get(p.id)?.get(b.id) }))
    .filter((x): x is { p: Person; e: Earned } => !!x.e?.count)
    .sort((x, y) => (levels ? y.e.points - x.e.points : y.e.count - x.e.count) || (x.e.hits[0]?.day ?? 0) - (y.e.hits[0]?.day ?? 0))
  return (
    <li>
      <div className="badge-head">
        <Coin b={b} off={!e?.count} />
        <div>
          <h3>{b.name}{b.repeat && !levels && e && e.count > 0 && (b.max || e.count > 1) && <em> {b.max ? `${e.count} von ${b.max}` : `×${e.count}`}</em>}</h3>
          <p>{describeBadge(b)}</p>
          {b.desc && <p className="muted">{b.desc}</p>}
          <Progress b={b} e={e} />
        </div>
        <span className="pts"><strong>{topPoints(b)}</strong>{pointsUnit(b)}</span>
      </div>
      {levels && <Levels b={b} e={e} />}
      {pokal ? <Ranking b={b} /> : holders.length > 0
        ? <div className="holders">{holders.map((x) => <Holder key={x.p.id} b={b} {...x} />)}</div>
        : <p className="nobody">Hat noch niemand geschafft.</p>}
    </li>
  )
}

/** Alle Stufen mit Punkten; hervorgehoben, was man selbst schon geschafft hat */
function Levels({ b, e }: { b: Badge; e?: Earned }) {
  return (
    <ol className="levels" aria-label="Stufen">
      {b.levels!.map((l, i) => {
        const n = e?.hits.filter((h) => h.level === i).length ?? 0
        const got = (e?.best ?? -1) >= i
        return (
          <li key={l.at} className={got ? 'got' : ''}>
            <b>{levelLabel(b.rule, l.at)}</b>
            <span>{l.points} Punkte</span>
            <span>{b.repeat ? (l.max ? `${n} von ${l.max}` : `${n}×`) : got ? 'geschafft' : 'offen'}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** Eine Person mit allen ihren Erfolgen; aufgeklappt sieht man jeden einzeln */
function Holder({ b, p, e }: { b: Badge; p: Person; e: Earned }) {
  const { me } = useData()
  const row = <><Avatar p={p} size={30} /><b>{p.id === me ? 'Du' : p.name}</b>{b.repeat && e.count > 1 && <em>×{e.count}</em>}<span>{e.best !== undefined && hasLevels(b) && <strong>{levelLabel(b.rule, b.levels![e.best].at)}</strong>}{e.last === null ? 'Verliehen' : fmtDay(e.last)}</span></>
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
  const text = r ? runText(b, r) : b.rule.type === 'weekly' ? weekText(h.day, runs) : b.levels && h.level !== undefined ? levelLabel(b.rule, b.levels[h.level].at) : ''
  const body = <><span>{n}.</span><b>{fmtDay(h.day)}</b><span>{text}{b.levels && h.level !== undefined && <small>{b.repeat ? '+' : ''}{b.levels[h.level].points} Punkte</small>}</span></>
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
  const next = hasLevels(b) && e?.next !== undefined ? b.levels![e.next] : null
  if (!e || (e.count && !next) || b.rule.type === 'record' || b.rule.type === 'manual' || e.progress <= 0) return null
  const pct = Math.min(99, Math.floor(e.progress * 100))
  const label = next ? `Nächste Stufe: ${levelLabel(b.rule, next.at)}` : 'Dein Fortschritt'
  return <><div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i style={{ width: pct + '%' }} /></div>{next && <p className="next">{label}</p>}</>
}
