import { useState } from 'react'
import { dayDate, fmtDay, fmtPts, fmtTime, trend, YEAR, type Bucket, type Range, type Run, type Trend } from '../model'
import { Segments } from '../ui'

const WHAT: [Trend, string][] = [['dist', 'Strecke'], ['pace', 'Tempo'], ['hr', 'Puls'], ['points', 'Laufpunkte']]
const RANGES: [Range, string][] = [['weeks', '4 Wochen'], ['months', '3 Monate'], ['year', 'Ganz ' + YEAR]]
const short = (day: number) => dayDate(day).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const month = (day: number) => dayDate(day).toLocaleDateString('de-DE', { timeZone: 'UTC', month: 'long' })

const show = (what: Trend, v: number) => {
  switch (what) {
    case 'dist': return v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' km'
    case 'points': return fmtPts(v) + ' Punkte'
    case 'pace': return fmtTime(v) + ' /km'
    case 'hr': return Math.round(v) + ' Schläge/min'
  }
}
const tick = (what: Trend, v: number) => (what === 'pace' ? fmtTime(v) : Math.round(v).toLocaleString('de-DE'))
/** Runde Obergrenze für Säulen */
function ceil(v: number) {
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((x) => x >= v)!
}

/** Mengen als Säulen ab null, Durchschnitte als Linie. Beim Tempo liegt schneller weiter oben. */
export function TrendChart({ runs }: { runs: Run[] }) {
  const [what, setWhat] = useState<Trend>('dist')
  const [range, setRange] = useState<Range>('months')
  const [sel, setSel] = useState<number | null>(null)
  const data = trend(runs, what, range)
  const known = data.flatMap((b, i) => (b.value === null ? [] : [{ i, v: b.value }]))
  const line = what === 'pace' || what === 'hr'
  const at = sel !== null && data[sel] ? sel : known.at(-1)?.i ?? 0
  const b = data[at]

  const values = known.map((k) => k.v)
  const step = what === 'pace' ? 15 : 5
  let low = 0, high = ceil(Math.max(...values, 1))
  if (line && values.length) {
    low = Math.floor((Math.min(...values) - step / 2) / step) * step
    high = Math.ceil((Math.max(...values) + step / 2) / step) * step
  }
  const y = (v: number) => { const k = (v - low) / (high - low); return (what === 'pace' ? 1 - k : k) * 100 }
  const x = (i: number) => ((i + 0.5) / data.length) * 100
  const when = (d: Bucket) => (range === 'weeks' ? fmtDay(d.from) : range === 'months' ? `Woche ab ${short(d.from)}` : month(d.from))
  const text = (d: Bucket) => `${when(d)}, ${d.runs} ${d.runs === 1 ? 'Lauf' : 'Läufe'}`
  const label = WHAT.find(([w]) => w === what)![1]
  return (
    <>
      <Segments label="Was" value={what} options={WHAT} onChange={(w) => setWhat(w)} />
      <Segments label="Zeitraum" value={range} options={RANGES} onChange={(r) => { setRange(r); setSel(null) }} />
      <figure className="chart">
        {known.length === 0 ? <p className="muted">{what === 'hr' ? 'Noch keine Läufe mit Pulsdaten in diesem Zeitraum.' : 'Noch keine Läufe in diesem Zeitraum.'}</p> : <>
          <figcaption aria-live="polite"><strong>{b.value === null ? '–' : show(what, b.value)}</strong> {text(b)}</figcaption>
          <div className="plot">
            {[high, (low + high) / 2, low].map((v) => <span key={v} className="grid-line" style={{ bottom: y(v) + '%' }}><em>{tick(what, v)}</em></span>)}
            <div className="plot-in" onMouseLeave={() => setSel(null)}>
              {line && <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><polyline points={known.map((k) => `${x(k.i)},${100 - y(k.v)}`).join(' ')} /></svg>}
              {data.map((d, i) => (
                <button key={d.from} type="button" aria-pressed={i === at} aria-label={`${text(d)}: ${d.value === null ? 'keine Daten' : show(what, d.value)}`}
                  onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => setSel(i)}>
                  {d.value !== null && (line ? <i className="dot" style={{ bottom: y(d.value) + '%' }} /> : <i className="col" style={{ height: `max(2px, ${y(d.value)}%)` }} />)}
                </button>
              ))}
            </div>
          </div>
          <div className="axis"><span>{range === 'year' ? 'Januar' : short(data[0].from)}</span><span>{range === 'year' ? 'Dezember' : short(data.at(-1)!.to)}</span></div>
          <details className="values">
            <summary>{label} als Liste</summary>
            <dl className="facts">{[...data].reverse().filter((d) => d.value !== null).map((d) => <div key={d.from}><dt>{when(d)}</dt><dd>{show(what, d.value!)}<small>{d.runs} {d.runs === 1 ? 'Lauf' : 'Läufe'}</small></dd></div>)}</dl>
          </details>
        </>}
      </figure>
    </>
  )
}
