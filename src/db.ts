import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, indexedDBLocalPersistence, browserLocalPersistence, initializeAuth, onAuthStateChanged, signInAnonymously } from 'firebase/auth'
import {
  arrayRemove, arrayUnion, collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, getDoc, getDocsFromCache,
  initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, query, serverTimestamp, setDoc,
  Timestamp, updateDoc, where, writeBatch, CACHE_SIZE_UNLIMITED, type DocumentData, type DocumentSnapshot,
} from 'firebase/firestore'
import type { Badge } from './badges'
import { normName, type Person, type Run } from './model'

// Kein Geheimnis: Diese Werte stehen bei jeder Firebase-Webseite im Quelltext.
export const firebaseApp = initializeApp({
  projectId: 'running-587cf',
  appId: '1:273238617509:web:933887a3781fdb4b4f8c4c',
  apiKey: 'AIzaSyC6A5hOl5LPml144dvuw5Ol-lcUBU3f_2I',
  authDomain: 'running-587cf.firebaseapp.com',
  messagingSenderId: '273238617509',
})
const auth = initializeAuth(firebaseApp, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
const db = initializeFirestore(firebaseApp, {
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }),
})
if (import.meta.env.VITE_EMULATOR) {
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, 'localhost', 8080)
}

/** Wartet auf die (auf dem Gerät gespeicherte) anonyme Anmeldung */
export const ready = new Promise<string>((resolve, reject) => {
  onAuthStateChanged(auth, (u) => {
    if (u) resolve(u.uid)
    else signInAnonymously(auth).catch(reject)
  })
})

const people = collection(db, 'people')
const runs = collection(db, 'runs')
const badges = collection(db, 'badges')

type Fail = (e: Error) => void
const withId = <T,>(d: DocumentSnapshot<DocumentData>) => ({ ...d.data(), id: d.id }) as T

export const watchPeople = (cb: (p: Person[], fromServer: boolean) => void, fail: Fail) =>
  onSnapshot(people, { includeMetadataChanges: true }, (s) =>
    cb(s.docs.map((d) => withId<Person>(d)).filter((p) => !p.deleted), !s.metadata.fromCache), fail)

export const watchBadges = (cb: (b: Badge[]) => void, fail: Fail) =>
  onSnapshot(badges, (s) => cb(s.docs.map((d) => withId<Badge>(d)).sort((a, b) => a.order - b.order)), fail)

/**
 * Alle Läufe beobachten, ohne sie bei jedem Öffnen neu zu laden (das Gratis-Kontingent
 * zählt gelesene Dokumente). Angezeigt wird immer der lokale Cache, der auch eigene, noch
 * nicht übertragene Einträge enthält. Eine zweite Abfrage füllt ihn vom Server, und zwar
 * nur mit Dokumenten, die sich seit dem letzten Stand geändert haben. Deshalb werden Läufe
 * nie echt gelöscht, sondern markiert. Einmal pro Woche wird zur Sicherheit alles geladen.
 */
export function watchRuns(cb: (r: Run[]) => void, fail: Fail): () => void {
  const FULL = 'runs-full-load'
  const WEEK = 7 * 86400000
  const stops: (() => void)[] = []
  let stopped = false
  void (async () => {
    let newest = 0
    const cached = await getDocsFromCache(runs).catch(() => null)
    cached?.forEach((d) => {
      if (!d.metadata.hasPendingWrites) newest = Math.max(newest, (d.data().updatedAt as Timestamp | undefined)?.toMillis() ?? 0)
    })
    if (stopped) return
    stops.push(onSnapshot(runs, { source: 'cache' }, (s) =>
      cb(s.docs.map((d) => withId<Run>(d)).filter((r) => !r.deleted && !r.gone).sort((a, b) => a.start - b.start)), fail))

    const partial = newest > 0 && Date.now() - Number(localStorage.getItem(FULL) ?? 0) < WEEK
    // 10 Minuten Überlappung, falls Schreibvorgänge in anderer Reihenfolge ankamen
    const source = partial ? query(runs, where('updatedAt', '>', Timestamp.fromMillis(newest - 600000))) : runs
    stops.push(onSnapshot(source, { includeMetadataChanges: true }, (s) => {
      if (!partial && !s.metadata.fromCache) localStorage.setItem(FULL, String(Date.now()))
    }, fail))
  })()
  return () => { stopped = true; stops.forEach((s) => s()) }
}

// ---------- Schreiben ----------
// Firestore übernimmt Änderungen sofort lokal und sendet sie, sobald Netz da ist.

const slug = (name: string) =>
  normName(name).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Meldet unter einem Namen an: vorhandene Person oder neue */
export async function joinAs(name: string, known: Person[]): Promise<string> {
  const clean = name.trim().replace(/\s+/g, ' ')
  const hit = known.find((p) => normName(p.name) === normName(clean))
  if (hit) return hit.id
  let id = slug(clean) || 'person'
  // Kennung kann von einer umbenannten oder entfernten Person belegt sein
  if ((await getDoc(doc(people, id))).exists()) id += '-' + Math.random().toString(36).slice(2, 7)
  await setDoc(doc(people, id), { name: clean, emoji: '', createdAt: serverTimestamp() })
  return id
}
export const setEmoji = (id: string, emoji: string) => updateDoc(doc(people, id), { emoji })
export const renamePerson = (id: string, name: string) => updateDoc(doc(people, id), { name })
export const removePerson = (id: string) => updateDoc(doc(people, id), { deleted: true })

export type RunInput = Pick<Run, 'start' | 'tz' | 'dist' | 'dur' | 'elev' | 'note'>
export const addRun = (person: string, r: RunInput) =>
  setDoc(doc(runs), { ...r, person, source: 'manual', updatedAt: serverTimestamp() })
export const editRun = (id: string, r: Partial<RunInput>) =>
  updateDoc(doc(runs, id), {
    ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === undefined ? deleteField() : v])),
    updatedAt: serverTimestamp(),
  })
export const removeRun = (id: string) => updateDoc(doc(runs, id), { deleted: true, updatedAt: serverTimestamp() })
export const toggleKudos = (r: Run, me: string) =>
  updateDoc(doc(runs, r.id), {
    kudos: r.kudos?.includes(me) ? arrayRemove(me) : arrayUnion(me),
    updatedAt: serverTimestamp(),
  })

// ---------- Zugang ----------
export const isDenied = (e: unknown) => (e as { code?: string }).code === 'permission-denied'
/** Großschreibung und Leerzeichen sollen beim Gruppenpasswort egal sein */
export const normPassword = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '-')

/** Passwort hinterlegen; die Firestore-Regeln lehnen ein falsches ab */
async function present(where: 'members' | 'admins', password: string): Promise<boolean> {
  const uid = await ready
  try {
    await setDoc(doc(db, where, uid), { password })
    return true
  } catch (e) {
    if (isDenied(e)) return false
    throw e
  }
}
export const joinGroup = (password: string) => present('members', password)

// ---------- Push ----------
export const saveDevice = async (d: { person: string; token: string; prefs: Record<string, boolean> }) =>
  setDoc(doc(db, 'devices', await ready), { ...d, updatedAt: serverTimestamp() })
export const deleteDevice = async () => deleteDoc(doc(db, 'devices', await ready))

// ---------- Admin ----------
export const adminLogin = (password: string) => present('admins', password)
export interface Access { group: string; admin: string }
export const getAccess = async () => (await getDoc(doc(db, 'config', 'access'))).data() as Access
/** Neue Passwörter setzen und das eigene Gerät im selben Zug angemeldet lassen */
export async function saveAccess(a: Access) {
  const uid = await ready
  const batch = writeBatch(db)
  batch.set(doc(db, 'config', 'access'), a)
  batch.set(doc(db, 'members', uid), { password: a.group })
  batch.set(doc(db, 'admins', uid), { password: a.admin })
  await batch.commit()
}
export const adminLogout = async () => deleteDoc(doc(db, 'admins', await ready))
export const newBadgeId = () => doc(badges).id
export const saveBadge = ({ id, ...b }: Badge) => setDoc(doc(badges, id), b)
export const deleteBadge = (id: string) => deleteDoc(doc(badges, id))
