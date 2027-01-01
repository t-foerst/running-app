import { Capacitor, registerPlugin } from '@capacitor/core'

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
  setPerson(o: { person: string }): Promise<void>
  sync(o: { full?: boolean }): Promise<HealthStatus>
  openSettings(): Promise<void>
}
export const isApp = Capacitor.getPlatform() === 'android'
export const health = registerPlugin<HealthSync>('HealthSync')
