import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

interface Drag { id: string; from: number; to: number; dy: number; shift: number }

/** Liste, deren Zeilen man am Griff ziehen (oder mit den Pfeiltasten verschieben) kann */
export function SortList<T extends { id: string; name: string }>({ items, onSort, children }: { items: T[]; onSort: (ids: string[]) => void; children: (x: T) => ReactNode }) {
  const list = useRef<HTMLUListElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [moved, setMoved] = useState<string[] | null>(null) // neue Reihenfolge, bis die Datenbank sie meldet
  const stop = useRef<((save: boolean) => void) | null>(null)
  const key = items.map((x) => x.id).join()
  useEffect(() => setMoved(null), [key])
  useEffect(() => () => stop.current?.(false), [])
  const shown = moved ? moved.flatMap((id) => items.find((x) => x.id === id) ?? []) : items

  const move = (from: number, to: number) => {
    if (to < 0 || to >= shown.length || from === to) return
    const ids = shown.map((x) => x.id)
    ids.splice(to, 0, ...ids.splice(from, 1))
    setMoved(ids)
    onSort(ids)
  }

  const start = (e: PointerEvent<HTMLButtonElement>, id: string, from: number) => {
    if (e.button !== 0 || stop.current) return
    const handle = e.currentTarget, pointer = e.pointerId
    handle.setPointerCapture(pointer)
    const boxes = [...list.current!.children].map((li) => { const r = li.getBoundingClientRect(); return { top: r.top + scrollY, height: r.height } })
    const own = boxes[from]
    const shift = boxes.length > 1 ? (from + 1 < boxes.length ? boxes[from + 1].top - own.top : own.top - boxes[from - 1].top - boxes[from - 1].height + own.height) : 0
    const startY = e.clientY + scrollY
    let y = e.clientY, to = from, frame = 0
    const update = () => {
      const dy = y + scrollY - startY
      const top = own.top + dy, bottom = top + own.height
      // Platz tauschen, sobald die gezogene Zeile die Mitte einer anderen überdeckt
      to = from
      boxes.forEach((b, i) => {
        const mid = b.top + b.height / 2
        if (i > from && bottom > mid) to = Math.max(to, i)
        if (i < from && top < mid) to = Math.min(to, i)
      })
      setDrag({ id, from, to, dy, shift })
    }
    const tick = () => { // am Rand mitscrollen
      const by = y < 90 ? -8 : y > innerHeight - 130 ? 8 : 0
      if (by) { const before = scrollY; scrollBy(0, by); if (scrollY !== before) update() }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (m: globalThis.PointerEvent) => { if (m.pointerId === pointer) { y = m.clientY; update() } }
    const onUp = () => stop.current?.(true)
    const onCancel = () => stop.current?.(false)
    stop.current = (save) => {
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onCancel)
      stop.current = null
      setDrag(null)
      if (save) move(from, to)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onCancel)
    update()
    frame = requestAnimationFrame(tick)
  }
  const onKey = (e: KeyboardEvent, i: number) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (by) { e.preventDefault(); move(i, i + by) }
  }
  const offset = (i: number) => {
    if (!drag) return undefined
    if (i === drag.from) return `translateY(${drag.dy}px)`
    if (i > drag.from && i <= drag.to) return `translateY(${-drag.shift}px)`
    if (i < drag.from && i >= drag.to) return `translateY(${drag.shift}px)`
    return undefined
  }
  return (
    <ul ref={list} className={'sort' + (drag ? ' sorting' : '')}>
      {shown.map((x, i) => (
        <li key={x.id} className={drag?.id === x.id ? 'dragged' : ''} style={{ transform: offset(i) }}>
          {children(x)}
          {items.length > 1 && <button type="button" className="grip" aria-label={`${x.name} verschieben, Platz ${i + 1} von ${shown.length}`}
            onPointerDown={(e) => start(e, x.id, i)} onKeyDown={(e) => onKey(e, i)}><svg viewBox="0 0 24 24" aria-hidden><path d="M5 8h14M5 12h14M5 16h14" /></svg></button>}
        </li>
      ))}
    </ul>
  )
}
