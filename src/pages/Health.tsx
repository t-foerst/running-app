import { useEffect, useState } from 'react'
import { health, type HealthStatus } from '../native'

/** Nur in der Android-App: Verbindung zu Health Connect */
export function HealthCard() {
  const [s, setS] = useState<HealthStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (f: () => Promise<HealthStatus>) => {
    setBusy(true); setErr('')
    try { setS(await f()) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  useEffect(() => {
    const load = () => { if (document.visibilityState === 'visible') void run(() => health.status()) }
    load()
    document.addEventListener('visibilitychange', load)
    return () => document.removeEventListener('visibilitychange', load)
  }, [])
  if (!s) return null
  const connect = () => run(async () => {
    const r = await health.connect()
    // Nach abgelehnten Anfragen zeigt Android keinen Dialog mehr, dann in die Einstellungen
    if (!r.canRead) await health.openSettings()
    return r.canRead ? health.sync({ full: true }) : r
  })
  return (
    <section className="health">
      <h2>Health Connect</h2>
      {s.availability !== 'ok' ? (
        <><p>{s.availability === 'update' ? 'Health Connect muss erst aktualisiert werden.' : 'Auf diesem Handy fehlt Health Connect. Du kannst es aus dem Play Store laden oder Läufe von Hand eintragen.'}</p>
          <button className="btn" onClick={() => void health.openSettings()}>Play Store öffnen</button></>
      ) : !s.canRead ? (
        <><p>Erlaube den Zugriff auf Training und Distanz, dann kommen deine Läufe von selbst. Puls und Höhenmeter sind freiwillig; was du freigibst, sehen auch deine Freunde.</p>
          <button className="btn primary" disabled={busy} onClick={connect}>{busy ? 'Einen Moment …' : 'Verbinden'}</button></>
      ) : (
        <>
          <p>{s.lastSync ? `Zuletzt abgeglichen: ${new Date(s.lastSync).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Noch nicht abgeglichen.'}</p>
          {!s.background && <p className="muted">{s.backgroundSupported ? 'Ohne die Erlaubnis für den Hintergrund wird nur beim Öffnen der App abgeglichen.' : 'Dein Health Connect erlaubt kein Lesen im Hintergrund. Abgeglichen wird beim Öffnen der App.'}</p>}
          {!s.history && <p className="muted">Ohne Zugriff auf ältere Daten fehlen Läufe, die mehr als 30 Tage vor dem Verbinden liegen.</p>}
          {s.skipped > 0 && <p className="muted">{s.skipped === 1 ? 'Ein Lauf hat' : `${s.skipped} Läufe haben`} in Health Connect keine Distanz und {s.skipped === 1 ? 'fehlt' : 'fehlen'} deshalb hier.</p>}
          {s.lastError && <p className="error">Letzter Abgleich unvollständig: {s.lastError}</p>}
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => run(() => health.sync({ full: true }))}>{busy ? 'Gleiche ab …' : 'Alles neu einlesen'}</button>
            {((!s.background && s.backgroundSupported) || !s.history) && <button className="btn" disabled={busy} onClick={() => run(() => health.connect())}>Mehr erlauben</button>}
            <button className="btn" onClick={() => void health.openSettings()}>Einstellungen</button>
          </div>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  )
}
