import { useState } from 'react'
import { dayStreak, fastest, fmtKm, fmtPace, fmtPts, fmtTime, inPeriod, sum, totalPoints, YEAR, type Period, type Run } from '../model'
import { ChallengeLink } from './Final'
import { Avatar, Page, Segments, useData } from '../ui'

type By = 'points' | 'runs' | 'dist' | 'count' | 'streak' | '5' | '10'
const OPTIONS: [By, string][] = [['points', 'Punkte'], ['runs', 'Laufpunkte'], ['dist', 'Kilometer'], ['count', 'Läufe'], ['streak', 'Tagesserie'], ['5', '5 km'], ['10', '10 km']]
const PERIODS: [Period, string][] = [['week', 'Woche'], ['month', 'Monat'], ['all', 'Ganz ' + YEAR]]

export function Board() {
  const { people, runsOf, score, me } = useData()
  const [by, setBy] = useState<By>('points')
  const [period, setPeriod] = useState<Period>('all')
  const timeless = by === 'points' || by === 'streak'

  const rate = (runs: Run[], id: string): { v: number; text: string; unit: string } | null => {
    switch (by) {
      case 'points': { const v = score.points.get(id) ?? 0; return { v, text: fmtPts(v), unit: 'Punkte' } }
      case 'runs': { const v = totalPoints(runs); return { v, text: fmtPts(v), unit: 'Punkte' } }
      case 'dist': { const v = sum(runs, (r) => r.dist); return { v, text: fmtKm(v), unit: 'km' } }
      case 'count': return { v: runs.length, text: String(runs.length), unit: runs.length === 1 ? 'Lauf' : 'Läufe' }
      case 'streak': { const v = dayStreak(runs).current; return { v, text: String(v), unit: v === 1 ? 'Tag' : 'Tage' } }
      default: { const f = fastest(runs, +by * 1000); return f && { v: 1e6 / f.sec, text: fmtTime(f.sec), unit: fmtPace({ dist: +by * 1000, dur: f.sec }) } }
    }
  }
  const rows = people
    .map((p) => ({ p, r: rate((runsOf.get(p.id) ?? []).filter((r) => timeless || inPeriod(r, period)), p.id) }))
    .sort((a, b) => (b.r?.v ?? -1) - (a.r?.v ?? -1) || a.p.name.localeCompare(b.p.name, 'de'))
  const max = rows[0]?.r?.v || 1
  return (
    <Page title="Rangliste">
      <ChallengeLink />
      <Segments label="Wertung" value={by} options={OPTIONS} onChange={setBy} />
      {!timeless && <Segments label="Zeitraum" value={period} options={PERIODS} onChange={setPeriod} />}
      {by === 'streak' && <p className="muted">Tage in Folge, Stand heute.</p>}
      {by === 'points' && <p className="muted">Laufpunkte, Abzeichen und Duelle zusammen.</p>}
      <ol className="board">
        {rows.map(({ p, r }) => {
          const rank = r && r.v > 0 ? rows.filter((x) => (x.r?.v ?? 0) > r.v).length + 1 : null
          return (
            <li key={p.id}>
              <a href={p.id === me ? '#/me' : '#/p/' + p.id} className={p.id === me ? 'mine' : ''}>
                <span className="lane" style={{ width: `${r && r.v > 0 ? Math.max(3, (r.v / max) * 100) : 0}%` }} />
                <span className="rank">{rank ?? '–'}</span>
                <Avatar p={p} size={36} />
                <b>{p.name}</b>
                <span className="board-val">{r ? <><strong>{r.text}</strong> {r.unit}</> : 'noch keine Zeit'}</span>
              </a>
            </li>
          )
        })}
      </ol>
    </Page>
  )
}
