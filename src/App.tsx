import { App as CapApp } from '@capacitor/app'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { scoreboard, type Badge } from './badges'
import { isDenied, joinAs, joinGroup, normPassword, ready, watchBadges, watchDuels, watchPeople, watchRuns } from './db'
import { canAnswer, duelPoints, type Duel } from './duels'
import { inChallenge, normName, today, type Person, type Run } from './model'
import { health, isApp, push } from './native'
import { enablePush, pushPrefs } from './push'
import { Admin } from './pages/Admin'
import { BadgesPage } from './pages/Badges'
import { Board } from './pages/Board'
import { DuelForm, Duels } from './pages/Duels'
import { Feed } from './pages/Feed'
import { Final } from './pages/Final'
import { RecapPage } from './pages/Recap'
import { PersonPage } from './pages/Person'
import { RunForm, RunPage } from './pages/Run'
import { Avatar, Ctx, go, useData, useRoute, Version, type Data } from './ui'

export function App() {
  const [me, setMe] = useState(() => localStorage.getItem('me') ?? '')
  const [group, setGroup] = useState(() => localStorage.getItem('group') ?? '') // Gruppenpasswort
  const [people, setPeople] = useState<Person[] | null>(null)
  const [online, setOnline] = useState(false) // Personenliste ist vom Server bestätigt
  const [runs, setRuns] = useState<Run[]>([])
  const [badges, setBadges] = useState<Badge[]>([])
  const [duels, setDuels] = useState<Duel[]>([])
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  const changeGroup = (pw: string) => {
    if (pw) localStorage.setItem('group', pw)
    else localStorage.removeItem('group')
    setGroup(pw)
  }

  useEffect(() => {
    if (!group) return
    setError('')
    const stops: (() => void)[] = []
    let gone = false
    // Abgelehnt heißt: Das Gruppenpasswort wurde geändert
    const fail = (e: Error) => {
      if (gone) return
      if (!isDenied(e)) return setError(e.message)
      setOnline(false)
      changeGroup('')
    }
    ready.then(() => {
      if (gone) return
      stops.push(
        watchPeople((p, server) => { setPeople(p); if (server) setOnline(true) }, fail),
        watchRuns(setRuns, fail),
        watchBadges(setBadges, fail),
        // Kein Grund zum Abmelden: Kurz nach einem Update können die Regeln für Duelle noch fehlen
        watchDuels(setDuels, () => {}),
      )
    }, fail)
    return () => { gone = true; stops.forEach((s) => s()) }
  }, [group])

  // Android: Person an den Hintergrund-Abgleich melden und bei jedem Öffnen abgleichen
  useEffect(() => {
    if (!isApp) return
    const sync = () => {
      if (me && group && document.visibilityState === 'visible') void health.sync({}).catch(() => {})
    }
    void health.setPerson({ person: me, password: group }).then(sync)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [me, group])

  useEffect(() => {
    if (!isApp) return
    const l = CapApp.addListener('backButton', () => {
      if (['', '#/', '#'].includes(location.hash)) void CapApp.minimizeApp()
      else history.length > 1 ? history.back() : go('')
    })
    return () => void l.then((h) => h.remove())
  }, [])

  // Token und Person für Push-Nachrichten aktuell halten
  useEffect(() => {
    const prefs = pushPrefs()
    if (me && group && prefs) void enablePush(me, prefs, false).catch(() => {})
  }, [me, group])

  // Angetippte Nachricht: passende Seite öffnen
  useEffect(() => {
    const open = (path?: string) => { if (path?.startsWith('#/')) location.hash = path }
    if (isApp) {
      const load = () => void push.opened().then((r) => open(r.path))
      load()
      const l = push.addListener('open', load)
      return () => void l.then((h) => h.remove())
    }
    const on = (e: MessageEvent) => open((e.data as { path?: string } | null)?.path)
    navigator.serviceWorker?.addEventListener('message', on)
    return () => navigator.serviceWorker?.removeEventListener('message', on)
  }, [])

  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(''), 4000)
    return () => clearTimeout(t)
  }, [msg])

  const login = (id: string) => { localStorage.setItem('me', id); setMe(id) }
  const logout = () => { localStorage.removeItem('me'); setMe(''); go('') }

  // Wurde die eigene Person im Admin-Bereich entfernt, neu anmelden
  const known = people?.some((p) => p.id === me)
  useEffect(() => { if (me && online && people && !known) logout() }, [me, online, people, known])

  const day = today() // um Mitternacht enden Duelle
  const data = useMemo<Data>(() => {
    const list = people ?? []
    const byId = new Map(list.map((p) => [p.id, p]))
    const visible = runs.filter((r) => byId.has(r.person) && inChallenge(r))
    const runsOf = new Map<string, Run[]>(list.map((p) => [p.id, []]))
    for (const r of visible) runsOf.get(r.person)!.push(r)
    return {
      me, people: list, person: (id) => byId.get(id), runs: visible, runsOf, badges, duels,
      changeGroup, score: scoreboard(badges, runsOf, duelPoints(duels, runsOf, day)), logout, toast: setMsg,
      write: (p, done) => {
        if (done) setMsg(navigator.onLine ? done : done + ' Wird übertragen, sobald du online bist.')
        p.catch((e: Error) => setMsg('Nicht gespeichert: ' + e.message))
      },
    }
  }, [me, people, runs, badges, duels, day])

  if (!group) return <Gate onDone={changeGroup} />
  if (error && !people) return <Splash><p>Keine Verbindung zur Datenbank.</p><p className="muted">{error}</p><button className="btn" onClick={() => location.reload()}>Nochmal versuchen</button></Splash>
  if (!people || (me && !known)) return <Splash><p className="muted">Lade Läufe …</p></Splash>
  if (!me) return <Login people={people} online={online} onDone={login} />
  return (
    <Ctx.Provider value={data}>
      <Routes />
      {msg && <div className="toast" role="status">{msg}</div>}
    </Ctx.Provider>
  )
}

function Routes() {
  const [page, id] = useRoute()
  const { me, duels, person } = useData()
  const asked = duels.filter((d) => canAnswer(d, me) && person(d.from)).length
  const tabs = [
    ['', 'M4 6h16M4 12h16M4 18h10', 'Läufe'],
    ['board', 'M4 20v-7h5v7M9 20V5h6v15M15 20V10h5v10M2 20h20', 'Rangliste'],
    ['duels', 'M4 4l11 11M20 4 9 15M13 17l4-4M16 16l4 4M11 17l-4-4M8 16l-4 4', 'Duelle'],
    ['badges', 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12M8.5 14 7 21l5-2.5L17 21l-1.5-7', 'Abzeichen'],
    ['me', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5', 'Ich'],
  ]
  const view = () => {
    switch (page) {
      case 'board': return <Board />
      case 'final': return <Final />
      case 'recap': return <RecapPage month={id} />
      case 'badges': return <BadgesPage category={id} key={id} />
      case 'duels': return <Duels />
      case 'duel-new': return <DuelForm rival={id} />
      case 'me': return <PersonPage id={me} />
      case 'p': return <PersonPage id={id} sub key={id} />
      case 'run': return <RunPage id={id} />
      case 'new': return <RunForm />
      case 'edit': return <RunForm id={id} key={id} />
      case 'admin': return <Admin id={id} />
      default: return <Feed />
    }
  }
  return (
    <>
      {view()}
      <nav className="tabs" aria-label="Bereiche">
        {tabs.map(([p, icon, label]) => (
          <a key={p} href={'#/' + p} aria-current={page === p ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden><path d={icon} /></svg>{label}{p === 'duels' && asked > 0 && <em aria-label={`${asked} offen`}>{asked}</em>}</a>
        ))}
      </nav>
    </>
  )
}

const Splash = ({ children }: { children: ReactNode }) => (
  <main className="splash"><img src="/icon.svg" alt="" width="88" height="88" />{children}</main>
)

function Gate({ onDone }: { onDone: (password: string) => void }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!navigator.onLine) return setErr('Dafür musst du online sein.')
    setBusy(true); setErr('')
    try {
      const p = normPassword(pw)
      if (await joinGroup(p)) return onDone(p)
      setErr('Das Passwort stimmt nicht.')
    } catch (x) { setErr((x as Error).message) }
    setBusy(false)
  }
  return (
    <main className="login">
      <div className="bib">
        <span className="bib-event">Laufchallenge</span>
        <form onSubmit={submit}>
          <label htmlFor="group">Gruppenpasswort</label>
          <input id="group" value={pw} onChange={(e) => { setErr(''); setPw(e.target.value) }} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
          <button className="btn primary" disabled={!pw.trim() || busy}>Weiter</button>
          {err ? <p className="error" role="alert">{err}</p> : <p className="muted">Bekommst du von der Laufgruppe. Einmal pro Gerät nötig.</p>}
        </form>
      </div>
      <Version />
    </main>
  )
}

function Login({ people, online, onDone }: { people: Person[]; online: boolean; onDone: (id: string) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const existing = people.find((p) => normName(p.name) === normName(name))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try { onDone(await joinAs(name, people)) } catch { setErr('Das hat nicht geklappt. Bist du online?'); setBusy(false) }
  }
  return (
    <main className="login">
      <div className="bib">
        <span className="bib-event">Laufchallenge</span>
        <form onSubmit={submit}>
          <label htmlFor="name">Wer läuft?</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dein Name" maxLength={40} autoComplete="nickname" autoFocus />
          <button className="btn primary" disabled={!name.trim() || busy || !online}>
            {!online ? 'Verbinde …' : existing ? `Weiter als ${existing.name}` : 'Loslaufen'}
          </button>
          {err && <p className="error" role="alert">{err}</p>}
        </form>
      </div>
      {people.length > 0 && (
        <section>
          <h2>Schon dabei? Antippen genügt</h2>
          <div className="chips">
            {people.map((p) => <button key={p.id} className="chip" onClick={() => onDone(p.id)}><Avatar p={p} size={28} />{p.name}</button>)}
          </div>
        </section>
      )}
      <Version />
    </main>
  )
}
