import { deleteDevice, firebaseApp, saveDevice } from './db'
import { KINDS, type Kind } from './events'
import { isApp, push } from './native'

export type Prefs = Record<Kind, boolean>
const KEY = 'push'
/** Einstellungen dieses Geräts; null = ausgeschaltet */
export const pushPrefs = (): Prefs | null => {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
  return saved && { ...ALL_ON, ...saved } // später dazugekommene Arten sind erst einmal an
}
export const ALL_ON = Object.fromEntries(KINDS.map(([k]) => [k, true])) as Prefs

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
/** Grund, warum es hier nicht geht, oder leer */
export function pushBlocked(): string {
  if (isApp) return ''
  if ('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window) return ''
  return ios
    ? 'Auf dem iPhone gehen Benachrichtigungen erst, wenn die Seite auf dem Home-Bildschirm liegt: Teilen, dann „Zum Home-Bildschirm“, und von dort öffnen.'
    : 'Dieser Browser kann keine Benachrichtigungen.'
}

async function token(ask: boolean): Promise<string> {
  if (isApp) return (await push.token()).token
  const permission = ask ? await Notification.requestPermission() : Notification.permission
  if (permission !== 'granted') throw new Error('Benachrichtigungen sind blockiert. Erlaube sie in den Einstellungen des Browsers für diese Seite.')
  const { getMessaging, getToken } = await import('firebase/messaging')
  return getToken(getMessaging(firebaseApp), { serviceWorkerRegistration: await navigator.serviceWorker.ready })
}

/** Gerät (wieder) anmelden; auch bei jedem Start, weil sich Token und Person ändern können */
export async function enablePush(person: string, prefs: Prefs, ask = true) {
  await saveDevice({ person, prefs, token: await token(ask) })
  localStorage.setItem(KEY, JSON.stringify(prefs))
}
export async function disablePush() {
  localStorage.removeItem(KEY)
  await deleteDevice()
}
