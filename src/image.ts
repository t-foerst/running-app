/** Verkleinert ein gewähltes Bild zu einem JPEG (data:-URL). Ortsangaben aus der Kamera fallen dabei weg. */
export async function shrink(file: File, o: { side: number; square?: boolean; limit: number }): Promise<string> {
  const img = await createImageBitmap(file).catch(() => { throw new Error('Dieses Bild lässt sich nicht öffnen. Bitte ein JPEG oder PNG nehmen.') })
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const cut = Math.min(img.width, img.height)
  const [w, h] = o.square ? [cut, cut] : [img.width, img.height]
  let side = o.side
  for (let quality = 0.82; ; quality -= 0.12) {
    if (quality < 0.4) { quality = 0.7; side *= 0.75 }
    const k = Math.min(1, side / Math.max(w, h))
    canvas.width = Math.max(1, Math.round(w * k))
    canvas.height = Math.max(1, Math.round(h * k))
    g.fillStyle = '#fff'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.length <= o.limit) { img.close(); return url }
  }
}
export const portrait = (f: File) => shrink(f, { side: 256, square: true, limit: 50000 })
export const picture = (f: File) => shrink(f, { side: 1280, limit: 210000 })
