/**
 * Verschickt Push-Nachrichten. Läuft per GitHub Actions (.github/workflows/notify.yml).
 * ACHTUNG: Die Logs sind öffentlich. Hier nie Namen, Läufe oder Tokens ausgeben.
 *
 * Um das Gratis-Kontingent von Firestore zu schonen, liegt in state/ eine Kopie aller Läufe
 * (ein Dokument je Person). Pro Durchgang werden nur geänderte Läufe gelesen.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import type { Badge } from '../src/badges'
import { bundle, news, type Device, type Note } from '../src/events'
import { inChallenge, isOver, YEAR, type Person, type Run } from '../src/model'
import { finishedMonths, monthName, recap } from '../src/recap'

initializeApp({ projectId: 'running-587cf', ...(process.env.FIRESTORE_EMULATOR_HOST ? {} : { credential: applicationDefault() }) })
const db = getFirestore()
const state = db.collection('state')
const main = state.doc('main')
interface Main { since: number; manual: Record<string, string[]>; recap: string }

async function all<T>(name: string): Promise<T[]> {
  return (await db.collection(name).get()).docs.map((d) => ({ ...d.data(), id: d.id }) as T)
}
const manualOf = (badges: Badge[]) => Object.fromEntries(badges.flatMap((b) => (b.rule.type === 'manual' ? [[b.id, b.rule.people]] : [])))
const visible = (r: Run) => !r.deleted && !r.gone && inChallenge(r)

/** Nur was für die Auswertung nötig ist */
const slim = ({ id, person, start, tz, dist, dur, elev, best, kudos, source }: Run): Run => ({ id, person, start, tz, dist, dur, elev, best, kudos, source })
const saveCopy = (runs: Run[], persons: Iterable<string>) =>
  Promise.all([...new Set(persons)].map((p) => state.doc('runs_' + p).set({ person: p, json: JSON.stringify(runs.filter((r) => r.person === p).map(slim)) })))

const stamp = (docs: FirebaseFirestore.QueryDocumentSnapshot[], from: number) =>
  docs.reduce((a, d) => Math.max(a, (d.data().updatedAt as Timestamp | undefined)?.toMillis() ?? 0), from)

async function run() {
  const now = new Date()
  // Nachts nicht stören: Die Neuigkeiten kommen dann morgens
  if ((now.getHours() < 8 || now.getHours() >= 22) && !process.env.ANY_TIME) return console.log('Nachtruhe')

  const last = finishedMonths()[0] ?? ''
  const snap = await main.get()
  if (!snap.exists) {
    const docs = (await db.collection('runs').get()).docs
    const runs = docs.map((d) => ({ ...d.data(), id: d.id }) as Run).filter(visible)
    await saveCopy(runs, runs.map((r) => r.person))
    await main.set({ since: stamp(docs, 0), manual: manualOf(await all<Badge>('badges')), recap: last } satisfies Main)
    return console.log('Ausgangsstand angelegt')
  }
  const m = snap.data() as Main
  // 2 Minuten Überlappung; doppelt Gelesenes fällt beim Vergleich mit der Kopie heraus
  const docs = (await db.collection('runs').where('updatedAt', '>', Timestamp.fromMillis(m.since - 120000)).get()).docs
  const changed = docs.map((d) => ({ ...d.data(), id: d.id }) as Run)
  const badges = (await all<Badge>('badges')).sort((a, b) => a.order - b.order)
  const manual = manualOf(badges)
  const recapDue = last !== '' && last !== m.recap && now.getHours() >= 9
  const since = stamp(docs, m.since)
  if (since === m.since && JSON.stringify(manual) === JSON.stringify(m.manual) && !recapDue) return console.log('Nichts Neues')

  const people = (await all<Person>('people')).filter((p) => !p.deleted)
  const copies = (await state.where('person', '>', '').get()).docs
  const before = copies.flatMap((d) => JSON.parse(d.data().json) as Run[])
  const touched = new Set(changed.map((r) => r.id))
  const after = [...before.filter((r) => !touched.has(r.id)), ...changed.filter(visible).map(slim)].sort((a, b) => a.start - b.start)

  const notes: Note[] = news(people, badges,
    badges.map((b) => (b.rule.type === 'manual' ? { ...b, rule: { type: 'manual', people: m.manual[b.id] ?? [] } } : b)),
    before, after, now.getTime())
  if (recapDue) {
    if (isOver()) notes.push({ kind: 'recap', title: `Die Challenge ${YEAR} ist vorbei`, body: 'Das Ergebnis steht fest. Schau dir die Auswertung an!', path: '#/final' })
    else {
      const runsOf = new Map(people.map((p) => [p.id, after.filter((r) => r.person === p.id)]))
      notes.push({ kind: 'recap', title: `Euer ${monthName(last)} im Rückblick`, body: recap(last, people, runsOf, badges).text, path: '#/recap/' + last })
    }
  }

  // Erst den Stand sichern, dann senden: lieber einmal keine Nachricht als immer wieder dieselbe
  await saveCopy(after, changed.map((r) => r.person))
  await main.set({ since, manual, recap: recapDue ? last : m.recap } satisfies Main)
  if (notes.length) await send(notes)
  console.log(`${notes.length} Nachrichten erzeugt`)
}

async function send(notes: Note[]) {
  const devices = await all<Device>('devices')
  const jobs = devices.flatMap((d) => bundle(d, notes).map((n) => ({ d, n })))
  if (process.env.DRY_RUN) return console.log(JSON.stringify(jobs.map(({ d, n }) => [d.person, n.title, n.body, n.path]), null, 1))
  const dead = new Set<string>()
  for (let i = 0; i < jobs.length; i += 500) {
    const part = jobs.slice(i, i + 500)
    const res = await getMessaging().sendEach(part.map(({ d, n }) => ({
      token: d.token,
      data: { title: n.title, body: n.body, path: n.path },
      android: { priority: 'high' as const, ttl: 86400000 },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    })))
    res.responses.forEach((r, k) => {
      if (r.success) return
      const code = r.error?.code ?? 'unbekannt'
      console.log('Senden fehlgeschlagen:', code)
      if (code === 'messaging/registration-token-not-registered') dead.add(part[k].d.id)
    })
  }
  await Promise.all([...dead].map((id) => db.collection('devices').doc(id).delete()))
  console.log(`${jobs.length} gesendet, ${dead.size} abgemeldete Geräte entfernt`)
}

run().catch((e: { code?: unknown; name?: string }) => {
  console.error('Abgebrochen:', e.name, e.code ?? '')
  if (process.env.DRY_RUN) console.error(e)
  process.exit(1)
})
