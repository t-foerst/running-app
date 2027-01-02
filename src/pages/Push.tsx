import { useState } from 'react'
import { KINDS } from '../events'
import { ALL_ON, disablePush, enablePush, pushBlocked, pushPrefs, type Prefs } from '../push'
import { useData } from '../ui'

/** compact: einmaliger Hinweis im Feed, solange nichts entschieden wurde */
export function PushCard({ compact }: { compact?: boolean }) {
  const { me, toast } = useData()
  const [prefs, setPrefs] = useState(pushPrefs)
  const [asked, setAsked] = useState(localStorage.getItem('push-asked') === '1')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const blocked = pushBlocked()
  const decided = () => { localStorage.setItem('push-asked', '1'); setAsked(true) }

  const set = async (next: Prefs | null) => {
    setBusy(true); setErr('')
    try {
      if (next) await enablePush(me, next); else await disablePush()
      setPrefs(next)
      decided()
      if (!prefs && next) toast('Benachrichtigungen sind an.')
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }

  if (compact) {
    if (prefs || asked || blocked) return null
    return (
      <section className="notice">
        <b>Mitbekommen, wenn jemand läuft?</b>
        <span>Wir melden uns bei Läufen, Abzeichen, Applaus, Duellen und zum Monatsrückblick.</span>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row tight">
          <button className="btn primary" disabled={busy} onClick={() => set(ALL_ON)}>Einschalten</button>
          <button className="btn" onClick={decided}>Nein danke</button>
        </div>
      </section>
    )
  }
  return (
    <section className="health">
      <h2>Benachrichtigungen</h2>
      {blocked ? <p className="muted">{blocked}</p> : <>
        {prefs ? KINDS.map(([k, label]) => (
          <label key={k} className="check"><input type="checkbox" checked={prefs[k]} disabled={busy} onChange={(e) => set({ ...prefs, [k]: e.target.checked })} /> {label}</label>
        )) : <p>Erfahre von neuen Läufen, Abzeichen und dem Monatsrückblick. Nachts zwischen 22 und 8 Uhr ist Ruhe.</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <button className={prefs ? 'btn' : 'btn primary'} disabled={busy} onClick={() => set(prefs ? null : ALL_ON)}>{prefs ? 'Auf diesem Gerät ausschalten' : 'Einschalten'}</button>
      </>}
    </section>
  )
}
