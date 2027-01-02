import { describe, pointsUnit, type Badge, type Earned } from '../badges'
import { fmtDay } from '../model'
import { Avatar, Page, useData } from '../ui'

export function Coin({ b, off }: { b: Pick<Badge, 'emoji'>; off?: boolean }) {
  return <span className={'coin' + (off ? ' off' : '')} aria-hidden>{b.emoji}</span>
}

export function BadgesPage() {
  const { badges, people, score, me } = useData()
  const active = badges.filter((b) => b.active)
  const mine = score.earned.get(me)
  const got = active.filter((b) => mine?.get(b.id)?.count).length
  return (
    <Page title="Abzeichen">
      <p className="lead"><strong>{(score.points.get(me) ?? 0).toLocaleString('de-DE')}</strong> Punkte, {got} von {active.length} Abzeichen</p>
      {active.length === 0 && <div className="empty"><p>Noch keine Abzeichen angelegt. Das geht im Admin-Bereich.</p><a className="btn" href="#/admin">Zum Admin-Bereich</a></div>}
      <ul className="badges">
        {active.map((b) => {
          const e = mine?.get(b.id)
          const holders = people.filter((p) => score.earned.get(p.id)?.get(b.id)?.count)
          return (
            <li key={b.id} className={e?.count ? 'got' : ''}>
              <Coin b={b} off={!e?.count} />
              <div>
                <h3>{b.name}{b.repeat && e && e.count > 0 && (b.max || e.count > 1) && <em> {b.max ? `${e.count} von ${b.max}` : `×${e.count}`}</em>}</h3>
                <p>{describe(b.rule)}</p>
                {b.desc && <p className="muted">{b.desc}</p>}
                <Progress b={b} e={e} />
                {holders.length > 0 && (
                  <div className="holders">
                    {holders.slice(0, 8).map((p) => <a key={p.id} href={'#/p/' + p.id} aria-label={p.name} title={p.name}><Avatar p={p} size={26} /></a>)}
                    {holders.length > 8 && <span>+{holders.length - 8}</span>}
                  </div>
                )}
              </div>
              <span className="pts"><strong>{b.points}</strong>{pointsUnit(b)}</span>
            </li>
          )
        })}
      </ul>
    </Page>
  )
}

function Progress({ b, e }: { b: Badge; e?: Earned }) {
  if (e?.count) return <p className="earned">{e.last !== null ? `Erreicht: ${fmtDay(e.last)}` : 'Verliehen'}</p>
  if (!e || b.rule.type === 'record' || b.rule.type === 'manual' || e.progress <= 0) return null
  const pct = Math.min(99, Math.floor(e.progress * 100))
  return <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Fortschritt"><i style={{ width: pct + '%' }} /></div>
}
