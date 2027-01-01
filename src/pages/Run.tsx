import { useState, type FormEvent } from 'react'
import { addRun, editRun, removeRun } from '../db'
import { DISTANCES, dayNo, fmtClock, fmtDay, fmtKm, fmtTime, minuteOfDay, timeOver, YEAR } from '../model'
import { Avatar, back, ConfirmButton, Field, go, Page, parseNum, useData } from '../ui'

export function RunPage({ id }: { id: string }) {
  const { runs, person, me, write } = useData()
  const r = runs.find((x) => x.id === id)
  if (!r) return <Page title="Lauf" sub><p>Diesen Lauf gibt es nicht (mehr).</p></Page>
  const p = person(r.person)
  const own = r.person === me
  const splits = DISTANCES.flatMap(({ m, label }) => { const t = timeOver(r, m); return t === null ? [] : [{ label, t }] })
  const facts: [string, string][] = [
    ['Zeit', fmtTime(r.dur)],
    ['Tempo', fmtTime(r.dur / (r.dist / 1000)) + ' /km'],
    ['Geschwindigkeit', ((r.dist / r.dur) * 3.6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' km/h'],
    ...(r.elev ? [['Höhenmeter', String(Math.round(r.elev))] as [string, string]] : []),
    ...(r.hr ? [['Ø Puls', String(Math.round(r.hr))] as [string, string]] : []),
  ]
  return (
    <Page title="Lauf" sub>
      <section className="bib">
        <span className="bib-event">{fmtDay(dayNo(r))}, {fmtClock(minuteOfDay(r))} Uhr</span>
        <strong className="bib-no">{fmtKm(r.dist, 2)}</strong>
        <span className="bib-unit">Kilometer</span>
      </section>
      <a className="who" href={own ? '#/me' : '#/p/' + r.person}><Avatar p={p} /><b>{p?.name}</b></a>
      {r.note && <p className="note">{r.note}</p>}
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {splits.length > 0 && <>
        <h2>{r.best ? 'Schnellste Abschnitte' : 'Im Durchschnittstempo'}</h2>
        <dl className="bests">{splits.map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{fmtTime(s.t)}</dd></div>)}</dl>
      </>}
      {!!r.kudos?.length && <p>👏 von {r.kudos.map((k) => person(k)?.name).filter(Boolean).join(', ')}</p>}
      <p className="muted">{r.source === 'hc' ? 'Automatisch aus Health Connect' : 'Von Hand eingetragen'}</p>
      {own && (
        <div className="row">
          <button className="btn" onClick={() => go('edit/' + r.id)}>{r.source === 'hc' ? 'Notiz bearbeiten' : 'Bearbeiten'}</button>
          <ConfirmButton ask="Wirklich löschen?" onConfirm={() => { write(removeRun(r.id), 'Lauf gelöscht.'); back() }}>Löschen</ConfirmButton>
        </div>
      )}
    </Page>
  )
}

const pad = (n: number) => String(n).padStart(2, '0')

export function RunForm({ id }: { id?: string }) {
  const { runs, me, write } = useData()
  const old = id ? runs.find((r) => r.id === id) : undefined
  const [f, set] = useState(() => {
    const d = old ? new Date(old.start + old.tz * 60000) : new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    const s = Math.round(old?.dur ?? 0)
    return {
      date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16),
      km: old ? String(Math.round(old.dist) / 1000).replace('.', ',') : '',
      h: s >= 3600 ? String(Math.floor(s / 3600)) : '', m: old ? String(Math.floor((s % 3600) / 60)) : '', s: old ? pad(s % 60) : '',
      elev: old?.elev ? String(Math.round(old.elev)) : '', note: old?.note ?? '',
    }
  })
  const [err, setErr] = useState('')
  const on = (k: keyof typeof f) => (e: { target: { value: string } }) => { setErr(''); set({ ...f, [k]: e.target.value }) }
  if (id && (!old || old.person !== me)) return <Page title="Lauf" sub><p>Diesen Lauf kannst du nicht bearbeiten.</p></Page>
  const noteOnly = old?.source === 'hc'

  const km = parseNum(f.km)
  const dur = (+f.h || 0) * 3600 + (+f.m || 0) * 60 + (+f.s || 0)
  const pace = km > 0 && dur > 0 ? dur / km : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const note = f.note.trim() || undefined
    if (noteOnly) { write(editRun(old!.id, { note }), 'Notiz gespeichert.'); return back() }
    const at = new Date(`${f.date}T${f.time}`)
    const elev = f.elev.trim() ? parseNum(f.elev) : undefined
    if (isNaN(+at)) return setErr('Bitte Datum und Uhrzeit angeben.')
    if (+at > Date.now() + 60000) return setErr('Der Lauf liegt in der Zukunft.')
    if (at.getFullYear() !== YEAR) return setErr(`Für die Challenge zählen nur Läufe aus ${YEAR}.`)
    if (!(km > 0 && km <= 500)) return setErr('Bitte die Distanz in Kilometern angeben, zum Beispiel 7,5.')
    if (!(dur > 0)) return setErr('Bitte die Dauer angeben.')
    if (pace < 120) return setErr('Schneller als 2:00 pro Kilometer? Bitte Distanz und Dauer prüfen.')
    if (elev !== undefined && !(elev >= 0 && elev < 20000)) return setErr('Die Höhenmeter stimmen nicht.')
    const run = { start: +at, tz: -at.getTimezoneOffset(), dist: Math.round(km * 1000), dur, elev, note }
    write(old ? editRun(old.id, run) : addRun(me, run), old ? 'Änderung gespeichert.' : 'Lauf gespeichert.')
    if (old) back(); else go('')
  }
  return (
    <Page title={noteOnly ? 'Notiz' : old ? 'Lauf bearbeiten' : 'Lauf eintragen'} sub>
      <form className="form" onSubmit={submit} noValidate>
        {!noteOnly && <>
          <div className="two">
            <Field label="Datum"><input type="date" min={`${YEAR}-01-01`} max={`${YEAR}-12-31`} value={f.date} onChange={on('date')} /></Field>
            <Field label="Start"><input type="time" value={f.time} onChange={on('time')} /></Field>
          </div>
          <Field label="Distanz in km"><input className="big" inputMode="decimal" value={f.km} onChange={on('km')} placeholder="0,00" /></Field>
          <fieldset className="field">
            <legend>Dauer</legend>
            <div className="three">
              <input aria-label="Stunden" className="big" inputMode="numeric" value={f.h} onChange={on('h')} placeholder="h" maxLength={2} />
              <input aria-label="Minuten" className="big" inputMode="numeric" value={f.m} onChange={on('m')} placeholder="min" maxLength={3} />
              <input aria-label="Sekunden" className="big" inputMode="numeric" value={f.s} onChange={on('s')} placeholder="sek" maxLength={2} />
            </div>
            <small>{pace ? `Tempo: ${fmtTime(pace)} pro Kilometer` : 'Das Tempo wird berechnet.'}</small>
          </fieldset>
          <Field label="Höhenmeter (freiwillig)"><input inputMode="numeric" value={f.elev} onChange={on('elev')} /></Field>
        </>}
        <Field label="Notiz (freiwillig)"><textarea rows={3} maxLength={300} value={f.note} onChange={on('note')} /></Field>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary wide">Speichern</button>
      </form>
    </Page>
  )
}
