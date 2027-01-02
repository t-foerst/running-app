import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Badge, Scoreboard } from './badges'
import type { Duel } from './duels'
import type { Person, Run } from './model'

export interface Data {
  me: string
  people: Person[]
  person: (id: string) => Person | undefined
  runs: Run[] // chronologisch
  runsOf: Map<string, Run[]>
  badges: Badge[]
  score: Scoreboard
  duels: Duel[]
  logout: () => void
  /** Neues Gruppenpasswort für dieses Gerät merken */
  changeGroup: (password: string) => void
  toast: (msg: string) => void
  /** Schreibvorgang starten; Fehler landen als Hinweis beim Nutzer */
  write: (p: Promise<unknown>, done?: string) => void
}
export const Ctx = createContext<Data>(null!)
export const useData = () => useContext(Ctx)

export const go = (path: string) => { location.hash = '#/' + path }
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
  const [route, set] = useState(read)
  useEffect(() => {
    const on = () => { set(read()); window.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}
/** Setzt die Pipeline; Web und App tragen dieselbe Nummer */
export const Version = () => <p className="version">Version {import.meta.env.VITE_VERSION ?? 'lokal'}</p>

export const back = () => (history.length > 1 ? history.back() : go(''))

const COLORS = ['#b3341d', '#1f6b52', '#2f5d9b', '#8a5a0b', '#7b3f86', '#0f6d78', '#a23563', '#55642a']
export function Avatar({ p, size = 40 }: { p?: Person; size?: number }) {
  if (p?.photo) return <img className="avatar" src={p.photo} alt="" width={size} height={size} />
  const hash = [...(p?.id ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  return (
    <span className="avatar" aria-hidden style={{ width: size, height: size, fontSize: size * (p?.emoji ? 0.55 : 0.48), background: COLORS[hash % COLORS.length] }}>
      {p?.emoji || (p?.name[0] ?? '?').toUpperCase()}
    </span>
  )
}

export function Page({ title, children, sub, action }: { title: string; children: ReactNode; sub?: boolean; action?: ReactNode }) {
  return (
    <main>
      <header className="top">
        {sub && <button className="icon" onClick={back} aria-label="Zurück">←</button>}
        <h1>{title}</h1>
        {action}
      </header>
      {children}
    </main>
  )
}

/** Löschen erst beim zweiten Tippen */
export function ConfirmButton({ children, ask, onConfirm }: { children: ReactNode; ask: string; onConfirm: () => void }) {
  const [armed, arm] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <button type="button" className={'btn danger' + (armed ? ' armed' : '')} onClick={() => {
      if (armed) return onConfirm()
      arm(true)
      timer.current = window.setTimeout(() => arm(false), 4000)
    }}>{armed ? ask : children}</button>
  )
}

export function Segments<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

/** Zahl aus deutschem oder englischem Eingabeformat */
export const parseNum = (s: string) => (s.trim() === '' ? NaN : Number(s.trim().replace(',', '.')))
