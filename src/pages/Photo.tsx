import { useEffect, useState } from 'react'
import { loadPhoto } from '../db'
import { picture } from '../image'

export const MAX_PHOTOS = 4
const loaded = new Map<string, Promise<string | null>>()
function load(id: string) {
  let p = loaded.get(id)
  if (!p) {
    p = loadPhoto(id)
    loaded.set(id, p)
    p.catch(() => loaded.delete(id)) // offline: beim nächsten Anzeigen nochmal versuchen
  }
  return p
}

export function Photo({ id, alt }: { id: string; alt: string }) {
  const [src, setSrc] = useState<string | null>()
  useEffect(() => {
    let gone = false
    setSrc(undefined)
    load(id).then((s) => { if (!gone) setSrc(s) }, () => { if (!gone) setSrc(null) })
    return () => { gone = true }
  }, [id])
  if (src) return <img className="photo" src={src} alt={alt} />
  return <span className="photo blank">{src === null ? 'Bild gerade nicht verfügbar' : ''}</span>
}

/** Bilder auswählen; übergeben werden fertig verkleinerte JPEGs */
export function PhotoButton({ room, onPick, children }: { room: number; onPick: (p: string[]) => void; children: string }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])]
    input.value = ''
    if (!files.length) return
    setBusy(true); setErr('')
    try {
      const out: string[] = []
      for (const f of files.slice(0, room)) out.push(await picture(f))
      onPick(out)
      if (files.length > room) setErr(`Mehr als ${MAX_PHOTOS} Bilder pro Lauf gehen nicht.`)
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  return (
    <div>
      {room > 0 && <label className={'btn file' + (busy ? ' busy' : '')}>{busy ? 'Einen Moment …' : children}
        <input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => void pick(e.target)} />
      </label>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  )
}
