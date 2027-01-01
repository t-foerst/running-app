import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export interface HealthStatus {
  availability: 'ok' | 'update' | 'missing'
  /** Läufe und Distanz dürfen gelesen werden */
  canRead: boolean
  background: boolean
  backgroundSupported: boolean
  history: boolean
  lastSync: number // ms, 0 = nie
  lastError: string
  /** Läufe, die ohne Distanz in Health Connect stehen und deshalb fehlen */
  skipped: number
}
interface HealthSync {
  status(): Promise<HealthStatus>
  connect(): Promise<HealthStatus>
  setPerson(o: { person: string; password: string }): Promise<void>
  sync(o: { full?: boolean }): Promise<HealthStatus>
  openSettings(): Promise<void>
}
export interface UpdateStatus {
  version: string
  /** Name der neueren Version oder leer */
  available: string
  /** Darf die App Updates installieren? */
  allowed: boolean
}
interface Updater {
  check(): Promise<UpdateStatus>
  /** Öffnet die Android-Einstellung "Unbekannte Apps installieren" */
  allow(): Promise<void>
  /** Lädt und installiert; bei Erfolg startet Android die App neu bzw. fragt nach */
  install(): Promise<void>
}
interface Push {
  /** Fragt bei Bedarf nach der Erlaubnis */
  token(): Promise<{ token: string }>
  /** Seite, mit der die App über eine Nachricht geöffnet wurde; danach leer */
  opened(): Promise<{ path: string }>
  addListener(event: 'open', cb: () => void): Promise<PluginListenerHandle>
}
export const push = registerPlugin<Push>('Push')
export const updater = registerPlugin<Updater>('Updater')
export const isApp = Capacitor.getPlatform() === 'android'
export const health = registerPlugin<HealthSync>('HealthSync')
