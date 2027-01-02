/**
 * Hält die Webseite aktuell. Der Service Worker startet sie aus dem Speicher, neue Versionen
 * lädt er im Hintergrund. Sobald eine übernommen hat, wird neu geladen, aber nie mitten in
 * einer Eingabe. Installierte PWAs bleiben tagelang offen, deshalb wird auch beim
 * Zurückkehren und stündlich nachgesehen.
 */
export async function keepFresh() {
  const sw = navigator.serviceWorker
  let stale = false
  let controlled = !!sw.controller
  const apply = () => {
    const field = document.activeElement as HTMLInputElement | null
    const typing = /^#\/(new|edit|admin|duel-new)/.test(location.hash) || (!!field?.matches('input, textarea') && field.value !== '')
    if (stale && !typing) location.reload()
  }
  sw.addEventListener('controllerchange', () => {
    stale = controlled // beim allerersten Besuch ist nichts veraltet
    controlled = true
    apply()
  })
  addEventListener('hashchange', apply)
  const reg = await sw.register('/sw.js')
  const look = () => {
    if (document.visibilityState !== 'visible') return
    apply()
    void reg.update().catch(() => {}) // offline
  }
  document.addEventListener('visibilitychange', look)
  setInterval(look, 3600000)
}
