import { useEffect, useState, type FormEvent } from 'react'
import { canHaveLevels, CATEGORIES, categoryOf, describeBadge, evaluate, hasLevels, levelLabel, METRIC, pointsUnit, RECORD, reorder, sortLevels, topPoints, upgrade, WINDOW, type Badge, type Level, type Metric, type RecordKind, type Rule, type Window } from '../badges'
import { adminLogin, adminLogout, deleteBadge, getAccess, isDenied, newBadgeId, normPassword, removePerson, renamePerson, saveAccess, saveBadge, saveOrder, type Access } from '../db'
import { fmtClock, fmtTime, normName, parseTime, type Person } from '../model'
import { Avatar, back, ConfirmButton, Field, go, Page, parseNum, useData } from '../ui'
import { Coin, Groups, Tiles } from './Badges'
import { SortList } from './Sort'

export function Admin({ id }: { id?: string }) {
  const [ok, setOk] = useState(localStorage.getItem('admin') === '1')
  const { badges } = useData()
  if (!ok) return <Gate onOk={() => { localStorage.setItem('admin', '1'); setOk(true) }} />
  const category = CATEGORIES.find(([c]) => c === id)
  if (category) return <CategoryAdmin title={category[2]} list={badges.filter((b) => categoryOf(b) === id)} />
  if (id) {
    const b = badges.find((x) => x.id === id)
    if (id !== 'new' && !b) return <Page title="Abzeichen" sub><p>Dieses Abzeichen gibt es nicht (mehr).</p></Page>
    return <BadgeForm key={id} old={b} />
  }
  return <Overview onLogout={() => { localStorage.removeItem('admin'); void adminLogout().catch(() => {}); setOk(false) }} />
}

function Gate({ onOk }: { onOk: () => void }) {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!navigator.onLine) return setErr('Dafür musst du online sein.')
    setBusy(true); setErr('')
    try { if (await adminLogin(pw)) return onOk(); setErr('Falsches Passwort.') } catch (x) { setErr((x as Error).message) }
    setBusy(false)
  }
  return (
    <Page title="Admin-Bereich" sub>
      <form className="form" onSubmit={submit}>
        <Field label="Passwort"><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" autoFocus /></Field>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary wide" disabled={!pw || busy}>Öffnen</button>
      </form>
    </Page>
  )
}

function Overview({ onLogout }: { onLogout: () => void }) {
  const { badges, people, write } = useData()
  const { add, off: old } = upgrade(badges)
  return (
    <Page title="Admin-Bereich" sub action={<button className="btn" onClick={onLogout}>Abmelden</button>}>
      <div className="row between"><h2>Abzeichen</h2><a className="btn primary" href="#/admin/new">Neues Abzeichen</a></div>
      <p className="muted">Änderungen gelten sofort und rückwirkend: Alle Punkte werden aus den Läufen neu berechnet.</p>
      {add.length + old.length > 0 && (
        <section className="notice">
          <b>Standard-Abzeichen haben sich geändert</b>
          {add.length > 0 && <span>Neu: {add.map((b) => b.name).join(', ')}</span>}
          {old.length > 0 && <span>Geht darin auf oder fällt weg: {old.map((b) => b.name).join(', ')}. Diese werden nur ausgeschaltet, nicht gelöscht.</span>}
          <button className="btn primary" onClick={() => write(Promise.all([...add, ...old.map((b) => ({ ...b, active: false }))].map(saveBadge)), 'Abzeichen aktualisiert.')}>Übernehmen</button>
        </section>
      )}
      <Tiles list={badges} base="#/admin/" side={(list) => {
        const off = list.filter((b) => !b.active).length
        return <><strong>{list.length}</strong>{off ? `${off} aus` : 'Abzeichen'}</>
      }} />
      <h2>Personen</h2>
      <ul className="admin-list">{people.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
      <h2>Passwörter</h2>
      <Passwords onDenied={onLogout} />
    </Page>
  )
}

/** Aufgebaut wie die Seite, die alle sehen; antippen bearbeitet, am Griff ziehen sortiert */
function CategoryAdmin({ title, list }: { title: string; list: Badge[] }) {
  const off = list.filter((b) => !b.active)
  const { badges, write } = useData()
  return (
    <Page title={title} sub action={<a className="btn primary" href="#/admin/new">Neu</a>}>
      <p className="muted">Antippen zum Bearbeiten, am Griff ziehen zum Sortieren. Die Reihenfolge gilt für alle.</p>
      {list.length === 0 && <p>Hier gibt es keine Abzeichen mehr.</p>}
      <Groups list={list.filter((b) => b.active)}>{(mine) => (
        <SortList items={mine} onSort={(ids) => write(saveOrder(reorder(badges, ids)))}>{(b) => (
          <BadgeLink b={b} />
        )}</SortList>
      )}</Groups>
      {off.length > 0 && <details className="off-list"><summary>Ausgeschaltet ({off.length})</summary><ul className="sort">{off.map((b) => <li key={b.id}><BadgeLink b={b} /></li>)}</ul></details>}
    </Page>
  )
}

function BadgeLink({ b }: { b: Badge }) {
  return (
    <a href={'#/admin/' + b.id}><Coin b={b} off={!b.active} />
      <div><h3>{b.name}</h3><p>{describeBadge(b)}{hasLevels(b) && `: ${b.levels!.map((l) => levelLabel(b.rule, l.at)).join(', ')}`}</p></div>
      <span className="pts"><strong>{topPoints(b)}</strong>{pointsUnit(b)}</span></a>
  )
}

function Passwords({ onDenied }: { onDenied: () => void }) {
  const { toast, changeGroup } = useData()
  const [a, setA] = useState<Access | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    getAccess().then(setA, (e) => (isDenied(e) ? onDenied() : setErr('Passwörter sind nur online zu sehen.')))
  }, [])
  if (!a) return <p className="muted">{err || 'Lade …'}</p>
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const next = { group: normPassword(a.group), admin: a.admin.trim() }
    if (next.group.length < 12) return setErr('Das Gruppenpasswort braucht mindestens 12 Zeichen, am besten mehrere Wörter.')
    if (next.admin.length < 4) return setErr('Das Admin-Passwort braucht mindestens 4 Zeichen.')
    if (!navigator.onLine) return setErr('Dafür musst du online sein.')
    setBusy(true); setErr('')
    try { await saveAccess(next); setA(next); changeGroup(next.group); toast('Passwörter gespeichert.') } catch (x) { setErr((x as Error).message) }
    setBusy(false)
  }
  const on = (k: keyof Access) => (e: { target: { value: string } }) => { setErr(''); setA({ ...a, [k]: e.target.value }) }
  return (
    <form className="form" onSubmit={save}>
      <Field label="Gruppenpasswort" hint="Nach einer Änderung muss jeder auf jedem Gerät das neue eingeben."><input value={a.group} onChange={on('group')} autoCapitalize="none" autoComplete="off" /></Field>
      <Field label="Admin-Passwort"><input value={a.admin} onChange={on('admin')} autoCapitalize="none" autoComplete="off" /></Field>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" disabled={busy}>Passwörter speichern</button>
    </form>
  )
}

function PersonRow({ p }: { p: Person }) {
  const { people, write, toast } = useData()
  const [name, setName] = useState<string | null>(null)
  if (name === null) return (
    <li className="person-row"><Avatar p={p} size={36} /><b>{p.name}</b><button className="btn" onClick={() => setName(p.name)}>Bearbeiten</button></li>
  )
  const save = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim().replace(/\s+/g, ' ')
    if (!n) return
    if (people.some((x) => x.id !== p.id && normName(x.name) === normName(n))) return toast('Den Namen gibt es schon.')
    write(renamePerson(p.id, n), 'Name geändert.')
    setName(null)
  }
  return (
    <li><form className="form" onSubmit={save}>
      <Field label="Name"><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="row">
        <button className="btn primary">Speichern</button>
        <button type="button" className="btn" onClick={() => setName(null)}>Abbrechen</button>
        <ConfirmButton ask="Samt Läufen entfernen?" onConfirm={() => write(removePerson(p.id), `${p.name} entfernt.`)}>Entfernen</ConfirmButton>
      </div>
    </form></li>
  )
}

const TYPES: [Rule['type'], string][] = [
  ['sum', 'Menge erreichen (km, Läufe, Höhenmeter …)'],
  ['weekly', 'Läufe pro Woche (Stufen)'],
  ['streak', 'Serie: Tage oder Wochen in Folge'],
  ['time', 'Strecke unter einer Zeit laufen'],
  ['record', 'Rekord der Gruppe (Wanderpokal)'],
  ['clock', 'Zu einer bestimmten Uhrzeit laufen'],
  ['manual', 'Von Hand verleihen'],
]
const toMin = (s: string) => { const [h, m] = s.split(':'); return +h * 60 + +m }

/** Stufe im Formular, Werte noch als Text */
interface Row { at: string; points: string; max: string }
const EMPTY: Row = { at: '', points: '', max: '' }

function BadgeForm({ old }: { old?: Badge }) {
  const { badges, people, runsOf, write } = useData()
  const r = old?.rule
  const [f, setF] = useState({
    name: old?.name ?? '', emoji: old?.emoji ?? '🏅', desc: old?.desc ?? '', points: String(old?.points ?? 25),
    active: old?.active ?? true, repeat: old?.repeat ?? false, limit: old?.max ? String(old.max) : '',
    type: r?.type ?? ('sum' as Rule['type']),
    min: String(r && 'min' in r ? r.min : 10).replace('.', ','),
    metric: r?.type === 'sum' ? r.metric : ('km' as Metric),
    window: r?.type === 'sum' ? r.window : ('run' as Window),
    unit: r?.type === 'streak' ? r.unit : ('day' as 'day' | 'week'),
    perWeek: String(r?.type === 'streak' ? r.perWeek : r?.type === 'record' ? r.perWeek ?? 4 : 2),
    top: r?.type === 'weekly' ? String(r.max ?? '') : '',
    km: String(r && 'km' in r ? r.km : 10).replace('.', ','),
    max: r?.type === 'time' ? fmtTime(r.maxSec) : '59:59',
    what: r?.type === 'record' ? r.what : ('fastest' as RecordKind),
    from: fmtClock(r?.type === 'clock' ? r.from : 300), to: fmtClock(r?.type === 'clock' ? r.to : 420),
    people: r?.type === 'manual' ? r.people : ([] as string[]),
    stepped: !!old && hasLevels(old),
    rows: old && hasLevels(old)
      ? old.levels!.map((l): Row => ({ at: r!.type === 'time' ? fmtTime(l.at) : String(l.at).replace('.', ','), points: String(l.points), max: l.max ? String(l.max) : '' }))
      : [EMPTY, EMPTY],
  })
  const [err, setErr] = useState('')
  const put = (x: Partial<typeof f>) => { setErr(''); setF({ ...f, ...x }) }
  const text = (k: 'name' | 'emoji' | 'desc' | 'points' | 'limit' | 'min' | 'perWeek' | 'top' | 'km' | 'max' | 'from' | 'to') => ({
    value: f[k], onChange: (e: { target: { value: string } }) => put({ [k]: e.target.value }),
  })

  const canRepeat = f.type !== 'record' && f.type !== 'manual' && !(f.stepped && (f.type === 'clock' || (f.type === 'sum' && f.window === 'all')))
  const stepped = f.stepped && canHaveLevels(f.type)
  const whole = !(f.type === 'sum' && ['km', 'minutes', 'elev'].includes(f.metric)) // Anzahlen
  const readAt = (s: string) => (f.type === 'time' ? parseTime(s) ?? NaN : parseNum(s))
  /** Stufen aus dem Formular oder Fehlertext; ganz leere Zeilen zählen nicht */
  const readLevels = (): Level[] | string => {
    const out: Level[] = []
    for (const x of f.rows.filter((x) => x.at.trim() || x.points.trim())) {
      const at = readAt(x.at), points = parseNum(x.points), max = x.max.trim() ? parseNum(x.max) : undefined
      if (!(at > 0) || (f.type !== 'time' && whole && !Number.isInteger(at))) return f.type === 'time' ? 'Bitte die Zeiten als 24:59 oder 1:45:00 angeben.' : 'Jede Stufe braucht einen gültigen Zielwert.'
      if (!Number.isInteger(points)) return 'Jede Stufe braucht ganze Punkte.'
      if (max !== undefined && !(Number.isInteger(max) && max >= 1)) return '„Höchstens“ muss leer oder eine ganze Zahl ab 1 sein.'
      out.push({ at, points, ...(max !== undefined && canRepeat && f.repeat && { max }) })
    }
    const levels = sortLevels({ type: f.type }, out)
    if (levels.length < 2) return 'Bitte mindestens zwei Stufen angeben.'
    if (levels.some((l, i) => i > 0 && l.at === levels[i - 1].at)) return 'Zwei Stufen haben denselben Zielwert.'
    if (levels.some((l, i) => i > 0 && l.points < levels[i - 1].points)) return 'Eine schwerere Stufe darf nicht weniger Punkte bringen als eine leichtere.'
    return levels
  }

  /** Regel aus dem Formular oder Fehlertext; first: Zielwert der ersten Stufe */
  const build = (first?: number): Rule | string => {
    const min = first ?? parseNum(f.min), km = parseNum(f.km), perWeek = parseNum(f.perWeek)
    switch (f.type) {
      case 'sum': return min > 0 ? { type: 'sum', metric: f.metric, window: f.window, min } : 'Der Zielwert muss größer als 0 sein.'
      case 'weekly': {
        const top = f.top.trim() && first === undefined ? parseNum(f.top) : undefined
        if (!Number.isInteger(min) || min < 1) return 'Die Anzahl der Läufe muss eine ganze Zahl ab 1 sein.'
        if (top !== undefined && !(Number.isInteger(top) && top >= min)) return '„Bis“ muss leer oder mindestens so groß wie „Ab“ sein.'
        return { type: 'weekly', min, ...(top !== undefined && { max: top }) }
      }
      case 'streak':
        if (!Number.isInteger(min) || min < 1) return 'Die Länge der Serie muss eine ganze Zahl ab 1 sein.'
        if (f.unit === 'week' && !(Number.isInteger(perWeek) && perWeek >= 1 && perWeek <= 7)) return 'Lauftage pro Woche: 1 bis 7.'
        return { type: 'streak', unit: f.unit, min, perWeek: f.unit === 'week' ? perWeek : 1 }
      case 'time': {
        const maxSec = first ?? parseTime(f.max)
        if (!(km > 0)) return 'Bitte eine Strecke in km angeben.'
        return maxSec ? { type: 'time', km, maxSec } : 'Bitte die Zeit als 59:59 oder 1:45:00 angeben.'
      }
      case 'record':
        if (f.what === 'weeks') return Number.isInteger(perWeek) && perWeek >= 1 ? { type: 'record', what: 'weeks', km: 0, perWeek } : 'Läufe pro Woche: eine ganze Zahl ab 1.'
        return !['fastest', 'count'].includes(f.what) || km > 0 ? { type: 'record', what: f.what, km: km > 0 ? km : 10 } : 'Bitte eine Strecke in km angeben.'
      case 'clock': {
        if (!f.from || !f.to || f.from === f.to) return 'Bitte zwei verschiedene Uhrzeiten angeben.'
        return Number.isInteger(min) && min >= 1 ? { type: 'clock', from: toMin(f.from), to: toMin(f.to), min } : 'Die Anzahl der Läufe muss eine ganze Zahl ab 1 sein.'
      }
      case 'manual': return { type: 'manual', people: f.people }
    }
  }
  const levels = stepped ? readLevels() : undefined
  const rule = typeof levels === 'string' ? levels : build(levels?.[0].at)
  const repeat = canRepeat && f.repeat
  const limit = repeat && !stepped && f.limit.trim() ? parseNum(f.limit) : undefined // leer = unbegrenzt
  const limitOk = limit === undefined || (Number.isInteger(limit) && limit >= 1)
  const winners = typeof rule === 'string' ? [] : people.flatMap((p) => {
    const e = evaluate({ rule, repeat, max: limitOk ? limit : undefined, levels: levels as Level[] | undefined }, p.id, runsOf.get(p.id) ?? [], runsOf)
    const level = e.best !== undefined && Array.isArray(levels) ? ` (${levelLabel(rule, levels[e.best].at)})` : ''
    return e.count ? [p.name + level + (repeat && e.count > 1 ? ` ×${e.count}` : '')] : []
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const points = Array.isArray(levels) ? levels[0].points : parseNum(f.points)
    if (!f.name.trim()) return setErr('Bitte einen Namen angeben.')
    if (!f.emoji.trim()) return setErr('Bitte ein Emoji angeben.')
    if (typeof rule === 'string') return setErr(rule)
    if (!Number.isInteger(points)) return setErr('Punkte müssen eine ganze Zahl sein.')
    if (!limitOk) return setErr('„Höchstens wie oft?“ muss leer oder eine ganze Zahl ab 1 sein.')
    write(saveBadge({
      id: old?.id ?? newBadgeId(), name: f.name.trim(), emoji: f.emoji.trim(), desc: f.desc.trim(), points,
      active: f.active, repeat, max: limit, rule, levels: levels as Level[] | undefined, order: old?.order ?? Math.max(0, ...badges.map((b) => b.order + 1)),
    }), 'Abzeichen gespeichert.')
    back()
  }
  return (
    <Page title={old ? 'Abzeichen bearbeiten' : 'Neues Abzeichen'} sub>
      <form className="form" onSubmit={submit} noValidate>
        <div className="emoji-name">
          <Field label="Emoji"><input className="big" maxLength={12} {...text('emoji')} /></Field>
          <Field label="Name"><input className="big" maxLength={40} {...text('name')} /></Field>
        </div>
        <Field label="Beschreibung (freiwillig)"><input maxLength={160} {...text('desc')} /></Field>
        {!stepped && <Field label="Punkte"><input inputMode="numeric" {...text('points')} /></Field>}
        <Field label="Wofür gibt es das Abzeichen?">
          <select value={f.type} onChange={(e) => put({ type: e.target.value as Rule['type'] })}>
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>

        {f.type === 'sum' && <div className="sum">
          {!stepped && <Field label="Ziel"><input inputMode="decimal" {...text('min')} /></Field>}
          <Field label="Was"><Select value={f.metric} options={METRIC} onChange={(metric) => put({ metric })} /></Field>
          <Field label="Zeitraum"><Select value={f.window} options={WINDOW} onChange={(window) => put({ window })} /></Field>
        </div>}
        {f.type === 'weekly' && !stepped && <div className="two">
          <Field label="Läufe ab"><input inputMode="numeric" {...text('min')} /></Field>
          <Field label="bis" hint="Leer: nach oben offen"><input inputMode="numeric" {...text('top')} /></Field>
        </div>}
        {f.type === 'streak' && <div className="three">
          {!stepped && <Field label="Länge"><input inputMode="numeric" {...text('min')} /></Field>}
          <Field label="Einheit"><Select value={f.unit} options={{ day: 'Tage', week: 'Wochen' }} onChange={(unit) => put({ unit })} /></Field>
          {f.unit === 'week' && <Field label="Tage/Woche"><input inputMode="numeric" {...text('perWeek')} /></Field>}
        </div>}
        {f.type === 'time' && <div className="two">
          <Field label="Strecke in km"><input inputMode="decimal" {...text('km')} /></Field>
          {!stepped && <Field label="Höchstens"><input placeholder="59:59" {...text('max')} /></Field>}
        </div>}
        {f.type === 'record' && <>
          <Field label="Rekord" hint="Gehört immer genau einer Person und wechselt, sobald jemand besser ist."><Select value={f.what} options={RECORD} onChange={(what) => put({ what })} /></Field>
          {f.what === 'weeks' && <Field label="Läufe pro Woche, mindestens"><input inputMode="numeric" {...text('perWeek')} /></Field>}
          {(f.what === 'fastest' || f.what === 'count') && <Field label={f.what === 'count' ? 'Mindestlänge in km' : 'Strecke in km'}><input inputMode="decimal" {...text('km')} /></Field>}
        </>}
        {f.type === 'clock' && <div className="three">
          <Field label="Start ab"><input type="time" {...text('from')} /></Field>
          <Field label="Start vor"><input type="time" {...text('to')} /></Field>
          {!stepped && <Field label="Anzahl Läufe"><input inputMode="numeric" {...text('min')} /></Field>}
        </div>}
        {f.type === 'manual' && <fieldset className="field"><legend>Verliehen an</legend><div className="chips">
          {people.map((p) => { const on = f.people.includes(p.id); return (
            <button key={p.id} type="button" className="chip" aria-pressed={on} onClick={() => put({ people: on ? f.people.filter((x) => x !== p.id) : [...f.people, p.id] })}><Avatar p={p} size={24} />{p.name}</button>
          ) })}
        </div></fieldset>}

        {canHaveLevels(f.type) && <label className="check"><input type="checkbox" checked={f.stepped} onChange={(e) => put({ stepped: e.target.checked,
          // Der bisherige Wert wird die erste Stufe
          ...(e.target.checked && !f.rows.some((x) => x.at) && { rows: [{ at: f.type === 'time' ? f.max : f.min, points: f.points, max: f.limit }, EMPTY] }) })} /> Mehrere Stufen, schwerere bringen mehr Punkte</label>}
        {stepped && <LevelRows rows={f.rows} unit={f.type === 'time' ? 'Zeit höchstens' : f.type === 'sum' ? METRIC[f.metric] : f.type === 'streak' ? (f.unit === 'day' ? 'Tage' : 'Wochen') : 'Läufe'} repeat={repeat} onChange={(rows) => put({ rows })} />}
        {canRepeat && <label className="check"><input type="checkbox" checked={f.repeat} onChange={(e) => put({ repeat: e.target.checked })} /> Mehrfach erreichbar, jedes Mal neue Punkte</label>}
        {repeat && !stepped && <Field label="Höchstens wie oft?" hint="Pro Person im ganzen Jahr. Leer lassen für unbegrenzt."><input inputMode="numeric" placeholder="unbegrenzt" {...text('limit')} /></Field>}
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => put({ active: e.target.checked })} /> Aktiv</label>

        <div className="preview" aria-live="polite">
          {typeof rule === 'string' ? <p className="error">{rule}</p> : <><b>{describeBadge({ rule, levels: levels as Level[] | undefined })}</b><span>{winners.length ? `Hätten es jetzt: ${winners.join(', ')}` : 'Hat bisher niemand erreicht.'}</span></>}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary">Speichern</button>
          {old && <ConfirmButton ask="Wirklich löschen?" onConfirm={() => { write(deleteBadge(old.id), 'Abzeichen gelöscht.'); go('admin') }}>Löschen</ConfirmButton>}
        </div>
      </form>
    </Page>
  )
}

function LevelRows({ rows, unit, repeat, onChange }: { rows: Row[]; unit: string; repeat: boolean; onChange: (rows: Row[]) => void }) {
  const cls = 'level-row' + (repeat ? '' : ' once')
  const input = (i: number, k: keyof Row, label: string) => (
    <input aria-label={`Stufe ${i + 1}: ${label}`} inputMode={unit.startsWith('Zeit') && k === 'at' ? 'text' : 'decimal'} value={rows[i][k]}
      onChange={(e) => onChange(rows.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))} />
  )
  return (
    <fieldset className="field">
      <legend>Stufen</legend>
      <div>
        <div className={cls + ' level-head'} aria-hidden><span>{unit}</span><span>Punkte</span>{repeat && <span>Höchstens</span>}<span /></div>
        {rows.map((_, i) => (
          <div key={i} className={cls}>
            {input(i, 'at', unit)}{input(i, 'points', 'Punkte')}{repeat && input(i, 'max', 'höchstens wie oft')}
            <button type="button" aria-label={`Stufe ${i + 1} entfernen`} disabled={rows.length <= 2} onClick={() => onChange(rows.filter((_, n) => n !== i))}>×</button>
          </div>
        ))}
      </div>
      <button type="button" className="btn" onClick={() => onChange([...rows, EMPTY])}>Stufe hinzufügen</button>
      <small>Es zählt immer die höchste erreichte Stufe.{repeat && ' „Höchstens“ gilt pro Person im Jahr, leer heißt unbegrenzt. Ist eine Stufe ausgeschöpft, zählt die nächstniedrigere.'}</small>
    </fieldset>
  )
}

function Select<T extends string>({ value, options, onChange }: { value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return <select value={value} onChange={(e) => onChange(e.target.value as T)}>{(Object.keys(options) as T[]).map((k) => <option key={k} value={k}>{options[k]}</option>)}</select>
}
