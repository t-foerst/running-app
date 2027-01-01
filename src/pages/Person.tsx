import { useState } from 'react'
import { setEmoji } from '../db'
import { DISTANCES, dayDate, fastest, fmtDay, dayNo, fmtHours, fmtKm, fmtTime, inPeriod, personStats, sum, weekStart, WEEKDAYS, YEAR } from '../model'
import { isApp } from '../native'
import { Page, useData, Version } from '../ui'
import { Coin } from './Badges'
import { RunCard } from './Feed'
import { HealthCard } from './Health'
import { PushCard } from './Push'
import { UpdateCard } from './Update'

const EMOJIS = ['', '🦊', '🐢', '🐇', '🦄', '🐻', '🐸', '🦅', '🐆', '🦔', '🐧', '🦖', '🐙', '🌵', '🍕', '🥨', '🚀', '👻']

export function PersonPage({ id, sub }: { id: string; sub?: boolean }) {
  const { person, runsOf, score, badges, me, logout, write } = useData()
  const [limit, setLimit] = useState(10)
  const p = person(id)
  if (!p) return <Page title="Nicht gefunden" sub><p>Diese Person gibt es nicht (mehr).</p></Page>
  const runs = runsOf.get(id) ?? []
  const s = personStats(runs)
  const own = id === me
  const got = badges.filter((b) => score.earned.get(id)?.get(b.id)?.count)
  const per = (x: 'week' | 'month') => fmtKm(sum(runs.filter((r) => inPeriod(r, x)), (r) => r.dist))
  const facts: [string, string, string?][] = [
    ['Lauftage', String(s.days)],
    ['Zeit auf den Beinen', fmtHours(s.dur)],
    ['Ø Tempo', s.pace ? fmtTime(s.pace) + ' /km' : '–'],
    ['Höhenmeter', Math.round(s.elev).toLocaleString('de-DE')],
    ['Längster Lauf', s.longest ? fmtKm(s.longest.dist) + ' km' : '–', s.longest ? fmtDay(dayNo(s.longest)) : undefined],
    ['Beste Woche', fmtKm(s.bestWeek) + ' km'],
    ['Aktuelle Serie', `${s.streak.current} ${s.streak.current === 1 ? 'Tag' : 'Tage'}`, `Längste: ${s.streak.longest}`],
    ['Liebster Lauftag', s.weekday === null ? '–' : WEEKDAYS[s.weekday]],
    ['Vor 8 Uhr gestartet', `${s.early} mal`],
    ['In Marathons', (s.dist / 42195).toLocaleString('de-DE', { maximumFractionDigits: 1 })],
  ]
  return (
    <Page title={own ? 'Ich' : p.name} sub={sub}>
      <section className="bib">
        <span className="bib-event">{p.emoji} {p.name}</span>
        <strong className="bib-no">{fmtKm(s.dist)}</strong>
        <span className="bib-unit">Kilometer in {YEAR}</span>
        <div className="bib-row">
          <span><b>{per('week')}</b> Woche</span><span><b>{per('month')}</b> Monat</span><span><b>{s.count}</b> {s.count === 1 ? 'Lauf' : 'Läufe'}</span>
          <span><b>{(score.points.get(id) ?? 0).toLocaleString('de-DE')}</b> Punkte</span>
        </div>
      </section>

      {own && isApp && <HealthCard />}

      <h2>Kilometer pro Woche</h2>
      <WeekChart weeks={s.weeks} />

      <h2>Bestzeiten</h2>
      <dl className="bests">
        {DISTANCES.map(({ m, label }) => {
          const f = fastest(runs, m)
          return <div key={m}><dt>{label}</dt><dd>{f ? <a href={'#/run/' + f.run.id}>{fmtTime(f.sec)}</a> : '–'}</dd></div>
        })}
      </dl>

      <h2>Zahlen</h2>
      <dl className="facts">
        {facts.map(([k, v, x]) => <div key={k}><dt>{k}</dt><dd>{v}{x && <small>{x}</small>}</dd></div>)}
      </dl>

      <h2>Abzeichen</h2>
      {got.length ? (
        <ul className="coins">
          {got.map((b) => { const n = score.earned.get(id)!.get(b.id)!.count; return <li key={b.id}><Coin b={b} /><span>{b.name}{n > 1 && ` ×${n}`}</span></li> })}
        </ul>
      ) : <p className="muted">Noch keine.</p>}

      <h2>Läufe</h2>
      {runs.length === 0 && <p className="muted">Noch keine.</p>}
      <div className="feed">{runs.slice(-limit).reverse().map((r) => <RunCard key={r.id} r={r} hideName />)}</div>
      {runs.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 30)}>Ältere Läufe zeigen</button>}

      {own && (
        <section className="settings">
          <PushCard />
          <UpdateCard />
          <h2>Dein Bild</h2>
          <div className="chips">
            {EMOJIS.map((e) => <button key={e} className="chip" aria-pressed={p.emoji === e} aria-label={e || 'Anfangsbuchstabe'} onClick={() => write(setEmoji(id, e))}>{e || p.name[0].toUpperCase()}</button>)}
          </div>
          <div className="row">
            <button className="btn" onClick={logout}>Name wechseln</button>
            <a className="btn" href="#/admin">Admin-Bereich</a>
          </div>
          <Version />
        </section>
      )}
    </Page>
  )
}

function WeekChart({ weeks }: { weeks: { week: number; dist: number; now: boolean }[] }) {
  const [sel, setSel] = useState(() => Math.max(0, weeks.findIndex((w) => w.now)))
  const max = Math.max(...weeks.map((w) => w.dist), 1000)
  const date = (w: number) => dayDate(weekStart(w)).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  const w = weeks[sel]
  return (
    <figure className="chart">
      <figcaption><strong>{fmtKm(w.dist)} km</strong> {w.now ? 'diese Woche' : `Woche ab ${date(w.week)}`}</figcaption>
      <div className="cols">
        {weeks.map((x, i) => (
          <button key={x.week} aria-pressed={i === sel} aria-label={`Woche ab ${date(x.week)}: ${fmtKm(x.dist)} km`}
            onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => setSel(i)}>
            <i style={{ height: `${x.dist ? Math.max(2, (x.dist / max) * 100) : 0}%` }} />
          </button>
        ))}
      </div>
      <div className="axis"><span>{date(weeks[0].week)}</span><span>{date(weeks.at(-1)!.week)}</span></div>
    </figure>
  )
}
