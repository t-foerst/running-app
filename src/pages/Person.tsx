import { useState } from 'react'
import { fullName } from '../badges'
import { setEmoji, setPhoto } from '../db'
import { wins } from '../duels'
import { portrait } from '../image'
import { DISTANCES, fastest, fmtDay, dayNo, fmtHours, fmtKm, fmtPts, fmtTime, inPeriod, isOver, personStats, sum, WEEKDAYS, YEAR } from '../model'
import { isApp } from '../native'
import { Avatar, Page, useData, Version } from '../ui'
import { Coin, PointParts } from './Badges'
import { RunCard } from './Feed'
import { HealthCard } from './Health'
import { PushCard } from './Push'
import { TrendChart } from './Trend'
import { UpdateCard } from './Update'

const EMOJIS = ['', '🦊', '🐢', '🐇', '🦄', '🐻', '🐸', '🦅', '🐆', '🦔', '🐧', '🦖', '🐙', '🌵', '🍕', '🥨', '🚀', '👻']

export function PersonPage({ id, sub }: { id: string; sub?: boolean }) {
  const { person, runsOf, score, badges, duels, me, logout, write } = useData()
  const [limit, setLimit] = useState(10)
  const p = person(id)
  if (!p) return <Page title="Nicht gefunden" sub><p>Diese Person gibt es nicht (mehr).</p></Page>
  const runs = runsOf.get(id) ?? []
  const s = personStats(runs)
  const own = id === me
  const duel = wins(duels, id, runsOf)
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
    ['Duelle gewonnen', duel.played ? `${duel.won} von ${duel.played}` : '–'],
    ['In Marathons', (s.dist / 42195).toLocaleString('de-DE', { maximumFractionDigits: 1 })],
  ]
  return (
    <Page title={own ? 'Ich' : p.name} sub={sub}>
      <section className="bib">
        <span className="bib-event">{!p.photo && p.emoji} {p.name}</span>
        {p.photo && <Avatar p={p} size={88} />}
        <strong className="bib-no">{fmtKm(s.dist)}</strong>
        <span className="bib-unit">Kilometer in {YEAR}</span>
        <div className="bib-row">
          <span><b>{per('week')}</b> Woche</span><span><b>{per('month')}</b> Monat</span><span><b>{s.count}</b> {s.count === 1 ? 'Lauf' : 'Läufe'}</span>
          <span><b>{fmtPts(score.points.get(id) ?? 0)}</b> Punkte</span>
        </div>
      </section>

      <PointParts id={id} />
      {!own && !isOver() && <a className="btn wide" href={'#/duel-new/' + id}>{p.name} herausfordern</a>}

      {own && isApp && <HealthCard />}

      <h2>Verlauf</h2>
      <TrendChart runs={runs} />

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
          {got.map((b) => { const e = score.earned.get(id)!.get(b.id)!, n = b.repeat ? e.count : 1; return <li key={b.id}><Coin b={b} /><span>{fullName(b, e.best)}{n > 1 && ` ×${n}`}</span></li> })}
        </ul>
      ) : <p className="muted">Noch keine.</p>}
      <a className="btn wide" href="#/badges">Alle Abzeichen ansehen</a>

      <h2>Läufe</h2>
      {runs.length === 0 && <p className="muted">Noch keine.</p>}
      <div className="feed">{runs.slice(-limit).reverse().map((r) => <RunCard key={r.id} r={r} hideName />)}</div>
      {runs.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 30)}>Ältere Läufe zeigen</button>}

      {own && (
        <section className="settings">
          <PushCard />
          <UpdateCard />
          <h2>Dein Bild</h2>
          <PortraitButton id={id} has={!!p.photo} />
          <div className="chips">
            {EMOJIS.map((e) => <button key={e} className="chip" aria-pressed={!p.photo && p.emoji === e} aria-label={e || 'Anfangsbuchstabe'} onClick={() => write(setEmoji(id, e))}>{e || p.name[0].toUpperCase()}</button>)}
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

function PortraitButton({ id, has }: { id: string; has: boolean }) {
  const { write } = useData()
  const [err, setErr] = useState('')
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setErr('')
    try { write(setPhoto(id, await portrait(file)), 'Profilbild gespeichert.') } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="portrait">
      <label className="btn file">{has ? 'Anderes Foto wählen' : 'Foto hochladen'}<input type="file" accept="image/*" onChange={(e) => void pick(e.target)} /></label>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="muted">{has ? 'Oder stattdessen ein Emoji:' : 'Oder ein Emoji:'}</p>
    </div>
  )
}
