import { useState, type FormEvent } from 'react'
import { addDuel, answerDuel, cancelDuel } from '../db'
import { accepted, atStake, canAnswer, canCancel, dayOf, DUEL_KINDS, duelState, duelValue, lastStart, LENGTHS, MAX_STAKE, standings, type Duel, type DuelKind } from '../duels'
import { dayDate, fmtPts, isOver, today } from '../model'
import { Avatar, ConfirmButton, Field, go, Page, parseNum, Segments, useData } from '../ui'

const date = (day: number) => dayDate(day).toLocaleDateString('de-DE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
const span = (d: Pick<Duel, 'start' | 'end'>) => (d.start === d.end ? date(d.start) : `${date(d.start)} bis ${date(d.end)}`)
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmtPts(Math.abs(n))

/** Punkte, die noch nicht in anderen Duellen stecken */
function useFree() {
  const { duels, score } = useData()
  return (id: string) => Math.max(0, Math.floor((score.points.get(id) ?? 0) - atStake(duels, id)))
}

export function DuelNotice() {
  const { duels, me, person } = useData()
  const open = duels.filter((d) => canAnswer(d, me) && person(d.from))
  if (!open.length) return null
  return (
    <a className="notice" href="#/duels">
      <b>{open.length === 1 ? `${person(open[0].from)!.name} fordert dich heraus` : `${open.length} Herausforderungen warten auf dich`}</b>
      <span>{open.length === 1 ? `${DUEL_KINDS[open[0].kind]}, ${span(open[0])}` : 'Annehmen oder ablehnen?'}</span>
    </a>
  )
}

export function Duels() {
  const { duels, me, person } = useData()
  const [limit, setLimit] = useState(10)
  const all = duels.filter((d) => person(d.from) && !d.cancelled)
  const asked = all.filter((d) => canAnswer(d, me))
  const rest = all.filter((d) => !asked.includes(d))
  const of = (s: string) => rest.filter((d) => duelState(d) === s)
  // Verfallene Duelle nur denen zeigen, die dabei gewesen wären
  const past = rest.filter((d) => duelState(d) === 'done' || (duelState(d) === 'void' && accepted(d).includes(me))).sort((a, b) => b.end - a.end)
  const groups: [string, Duel[]][] = [['Du bist gefragt', asked], ['Läuft gerade', of('running')], ['Steht bevor', of('open')], ['Vorbei', past.slice(0, limit)]]
  return (
    <Page title="Duelle" action={!isOver() && <a className="btn primary" href="#/duel-new">Herausfordern</a>}>
      {groups.every(([, l]) => !l.length) && (
        <div className="empty"><p>Noch keine Duelle. Fordere jemanden heraus und setzt ein paar Punkte.</p></div>
      )}
      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title}><h2>{title}</h2><div className="duels">{list.map((d) => <DuelCard key={d.id} d={d} />)}</div></section>
      ))}
      {past.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 20)}>Ältere zeigen</button>}
    </Page>
  )
}

function DuelCard({ d }: { d: Duel }) {
  const { me, person, runsOf, write } = useData()
  const free = useFree()
  const state = duelState(d)
  const table = standings(d, runsOf)
  const ask = canAnswer(d, me)
  const poor = free(me) < d.stake
  const waiting = d.invited.filter((p) => !d.answers[p] && !(ask && p === me) && person(p))
  const no = d.invited.filter((p) => d.answers[p] === 'no' && person(p))
  const list = (ids: string[]) => ids.map((p) => (p === me ? 'du' : person(p)!.name)).join(', ')
  const left = d.end - today()
  const live = state === 'running' || state === 'done'
  return (
    <article className="duel">
      <header>
        <div><h3>{DUEL_KINDS[d.kind]}</h3><p className="muted">{span(d)}{state === 'running' && `, ${left === 0 ? 'endet heute' : left === 1 ? 'noch 1 Tag' : `noch ${left} Tage`}`}</p></div>
        <span className="pts"><strong>{d.stake || '–'}</strong>{d.stake ? 'Einsatz' : 'kein Einsatz'}</span>
      </header>
      {d.note && <p className="duel-note">„{d.note}“ <span className="muted">{person(d.from)?.name}</span></p>}
      <ol className="holders">
        {table.map((s) => (
          <li key={s.person} className={'holder' + (live && s.place === 1 ? ' first' : '')}>
            <a className="holder-row" href={'#/p/' + s.person}>
              {live && <i>{s.place ?? '–'}</i>}
              <Avatar p={person(s.person)} size={30} /><b>{s.person === me ? 'Du' : person(s.person)?.name}</b>
              {live ? <span><strong>{duelValue(d.kind, s.score)}</strong>{state === 'done' && d.stake > 0 && `${signed(s.delta)} Punkte`}</span> : <span>dabei</span>}
            </a>
          </li>
        ))}
      </ol>
      {waiting.length > 0 && today() <= d.start && <p className="muted">Noch keine Antwort: {list(waiting)}</p>}
      {no.length > 0 && <p className="muted">Abgelehnt: {list(no)}</p>}
      {state === 'void' && <p className="muted">Nicht zustande gekommen, niemand hat angenommen.</p>}
      {ask && <>
        <p className="muted">{poor ? `Dafür fehlen dir Punkte: Du kannst gerade höchstens ${free(me)} setzen.` : d.stake ? `Wenn du annimmst, setzt du ${d.stake} Punkte. Zusagen gelten, zurück geht es nicht.` : 'Zusagen gelten, zurück geht es nicht.'}{` Du hast bis ${date(d.start)} Zeit.`}</p>
        <div className="row">
          <button className="btn primary" disabled={poor} onClick={() => write(answerDuel(d.id, me, 'yes'), 'Angenommen. Viel Erfolg!')}>Annehmen</button>
          <ConfirmButton ask="Wirklich ablehnen?" onConfirm={() => write(answerDuel(d.id, me, 'no'), 'Abgelehnt.')}>Ablehnen</ConfirmButton>
        </div>
      </>}
      {canCancel(d, me) && state === 'open' && <div className="row"><ConfirmButton ask="Wirklich zurückziehen?" onConfirm={() => write(cancelDuel(d.id), 'Zurückgezogen.')}>Zurückziehen</ConfirmButton></div>}
    </article>
  )
}

const iso = (day: number) => dayDate(day).toISOString().slice(0, 10)

export function DuelForm({ rival }: { rival?: string }) {
  const { people, me, write } = useData()
  const free = useFree()
  const others = people.filter((p) => p.id !== me)
  const [f, setF] = useState({ invited: others.some((p) => p.id === rival) ? [rival!] : ([] as string[]), kind: 'dist' as DuelKind, days: '7', start: iso(Math.min(today() + 1, lastStart(1))), stake: '10', note: '' })
  const [err, setErr] = useState('')
  const put = (x: Partial<typeof f>) => { setErr(''); setF({ ...f, ...x }) }
  const mine = Math.min(free(me), MAX_STAKE)
  const start = dayOf(f.start), days = +f.days
  const stake = f.stake.trim() ? parseNum(f.stake) : 0
  const short = people.filter((p) => f.invited.includes(p.id) && free(p.id) < stake)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.invited.length) return setErr('Wen willst du herausfordern?')
    if (!(start >= today())) return setErr('Der Beginn muss heute oder später sein.')
    if (start > lastStart(days)) return setErr('So lange läuft die Challenge nicht mehr. Bitte früher beginnen oder kürzer machen.')
    if (!Number.isInteger(stake) || stake < 0) return setErr('Der Einsatz muss eine ganze Zahl sein.')
    if (stake > mine) return setErr(`Du kannst gerade höchstens ${mine} Punkte setzen.`)
    if (short.length) return setErr(`So viele Punkte haben nicht alle: ${short.map((p) => `${p.name} (${free(p.id)})`).join(', ')}.`)
    write(addDuel({ from: me, invited: f.invited, kind: f.kind, stake, start, end: start + days - 1, note: f.note.trim() || undefined }), 'Herausforderung verschickt.')
    go('duels')
  }
  return (
    <Page title="Herausfordern" sub>
      <form className="form" onSubmit={submit} noValidate>
        <fieldset className="field"><legend>Wen?</legend><div className="chips">
          {others.map((p) => { const on = f.invited.includes(p.id); return (
            <button key={p.id} type="button" className="chip" aria-pressed={on} onClick={() => put({ invited: on ? f.invited.filter((x) => x !== p.id) : [...f.invited, p.id] })}><Avatar p={p} size={24} />{p.name}</button>
          ) })}
          {!others.length && <p className="muted">Außer dir ist noch niemand dabei.</p>}
        </div></fieldset>
        <Field label="Worum geht es?">
          <select value={f.kind} onChange={(e) => put({ kind: e.target.value as DuelKind })}>{Object.entries(DUEL_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
        <div className="field"><span>Wie lange?</span><Segments label="Dauer" value={f.days} options={LENGTHS.map(([n, l]) => [String(n), l])} onChange={(d) => put({ days: d })} /></div>
        <Field label="Beginn" hint={start >= today() ? `Zeitraum: ${span({ start, end: start + days - 1 })}, annehmen geht bis zum Ende des ersten Tages.` : undefined}>
          <input type="date" min={iso(today())} max={iso(lastStart(days))} value={f.start} onChange={(e) => put({ start: e.target.value })} />
        </Field>
        <Field label="Einsatz in Punkten" hint={`Jeder setzt gleich viel, der Sieger bekommt alles. Du kannst bis zu ${mine} setzen, 0 heißt nur um die Ehre.`}>
          <input className="big" inputMode="numeric" value={f.stake} onChange={(e) => put({ stake: e.target.value })} />
        </Field>
        <Field label="Nachricht (freiwillig)"><input maxLength={200} value={f.note} onChange={(e) => put({ note: e.target.value })} /></Field>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary wide">Herausforderung schicken</button>
      </form>
    </Page>
  )
}
