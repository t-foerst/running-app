import { useEffect, useState } from 'react'
import { isApp, updater, type UpdateStatus } from '../native'

/** Nur in der Android-App. compact: Hinweis im Feed, nur wenn etwas zu tun ist */
export function UpdateCard({ compact }: { compact?: boolean }) {
  const [s, setS] = useState<UpdateStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!isApp) return
    const load = () => { if (document.visibilityState === 'visible') updater.check().then(setS, (e: Error) => setErr(e.message)) }
    load()
    document.addEventListener('visibilitychange', load)
    return () => document.removeEventListener('visibilitychange', load)
  }, [])
  if (!isApp || (compact && (!s || (s.allowed && !s.available)))) return null
  const install = async () => {
    setBusy(true); setErr('')
    try { await updater.install() } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  return (
    <section className={compact ? 'notice' : 'health'}>
      {compact ? <b>{s!.available ? `Version ${s!.available} ist da` : 'Automatische Updates erlauben'}</b> : <h2>App-Updates</h2>}
      {!compact && s && <p>Installiert: {s.version}{s.available ? `, neu: ${s.available}` : ''}</p>}
      {s && !s.allowed && <p>Erlaube der App einmalig, Updates zu installieren. Danach hält sie sich selbst aktuell.</p>}
      {s?.allowed && !s.available && <p className="muted">Die App ist aktuell und aktualisiert sich von selbst.</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {s && !s.allowed && <button className="btn primary" onClick={() => void updater.allow()}>Erlauben</button>}
      {s?.allowed && s.available && <button className="btn primary" disabled={busy} onClick={install}>{busy ? 'Lädt …' : 'Jetzt aktualisieren'}</button>}
    </section>
  )
}
