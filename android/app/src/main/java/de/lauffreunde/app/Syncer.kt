package de.lauffreunde.app

import android.content.Context
import androidx.core.content.edit
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ElevationGainedRecord
import androidx.health.connect.client.records.ExerciseSegment
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import kotlin.reflect.KClass

/** Liest Läufe aus Health Connect und schreibt neue oder geänderte nach Firestore. */
object Syncer {
    private val exercise = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    private val distance = HealthPermission.getReadPermission(DistanceRecord::class)
    private val elevation = HealthPermission.getReadPermission(ElevationGainedRecord::class)
    private val heart = HealthPermission.getReadPermission(HeartRateRecord::class)
    const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
    const val HISTORY = HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY

    /** Jahr der Challenge, Gegenstück zu YEAR in src/model.ts */
    private const val YEAR = 2027

    private val mutex = Mutex()

    fun prefs(ctx: Context) = ctx.getSharedPreferences("sync", Context.MODE_PRIVATE)!!
    /** Lauf-Kennung -> Stand, der zuletzt übertragen wurde */
    private fun sent(ctx: Context) = ctx.getSharedPreferences("sent", Context.MODE_PRIVATE)!!

    fun canRead(granted: Set<String>) = exercise in granted && distance in granted

    private fun has(client: HealthConnectClient, feature: Int) =
        client.features.getFeatureStatus(feature) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
    fun backgroundSupported(client: HealthConnectClient) = has(client, HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND)

    fun wanted(client: HealthConnectClient) = buildSet {
        addAll(listOf(exercise, distance, elevation, heart))
        if (backgroundSupported(client)) add(BACKGROUND)
        if (has(client, HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY)) add(HISTORY)
    }

    fun setPerson(ctx: Context, person: String, password: String) {
        prefs(ctx).edit { putString("password", password) }
        if (prefs(ctx).getString("person", "") == person) return
        prefs(ctx).edit { putString("person", person); putBoolean("pendingFull", true); remove("lastError"); putLong("lastSync", 0) }
        sent(ctx).edit { clear() }
    }

    /**
     * @param force alles neu lesen und übertragen. Sonst nur die letzten 30 Tage, wobei
     *   unveränderte ältere Läufe übersprungen werden.
     */
    suspend fun sync(ctx: Context, force: Boolean) = mutex.withLock {
        try {
            doSync(ctx, force)
            prefs(ctx).edit { putLong("lastSync", System.currentTimeMillis()); putString("lastError", "") }
        } catch (e: TimeoutCancellationException) {
            prefs(ctx).edit { putString("lastError", "Keine Verbindung zur Datenbank.") }
            throw IllegalStateException("Keine Verbindung zur Datenbank.")
        } catch (e: CancellationException) {
            throw e
        } catch (e: FirebaseFirestoreException) {
            val denied = e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED
            val text = if (denied) "Zugriff abgelehnt. Wurde das Gruppenpasswort geändert?" else e.message ?: e.code.name
            prefs(ctx).edit { putString("lastError", text); if (denied) remove("joined") }
            throw IllegalStateException(text, e)
        } catch (e: Exception) {
            prefs(ctx).edit { putString("lastError", e.message ?: e.javaClass.simpleName) }
            throw e
        }
    }

    private suspend fun doSync(ctx: Context, force: Boolean) {
        val prefs = prefs(ctx)
        val sent = sent(ctx)
        val person = prefs.getString("person", "").orEmpty()
        if (person.isEmpty()) return
        val client = HealthConnectClient.getOrCreate(ctx)
        val granted = client.permissionController.getGrantedPermissions()
        if (!canRead(granted)) return
        val device = prefs.getString("device", null)
            ?: UUID.randomUUID().toString().also { prefs.edit { putString("device", it) } }

        // Bricht ein vollständiger Abgleich ab (z. B. Abfragelimit), macht der nächste dort weiter
        val wide = force || prefs.getBoolean("pendingFull", true)
        prefs.edit { putBoolean("pendingFull", wide) }
        // Nur das Jahr der Challenge einlesen, in Ortszeit
        val zone = ZoneId.systemDefault()
        val first = LocalDate.of(YEAR, 1, 1).atStartOfDay(zone).toInstant()
        val now = minOf(Instant.now(), LocalDate.of(YEAR + 1, 1, 1).atStartOfDay(zone).toInstant())
        if (now <= first) return
        val recent = maxOf(first, Instant.now().minus(Duration.ofDays(29)))
        if (recent >= now && !wide) return
        val since = if (wide) first else recent

        val sessions = readAll(client, ExerciseSessionRecord::class, TimeRangeFilter.between(since, now), emptySet())
            .filter {
                it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING ||
                    it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
            }
            .filter { it.startTime >= first && it.startTime < now }

        join(prefs)

        val current = HashSet<String>()
        val queue = ArrayList<Triple<String, String, Map<String, Any?>>>()
        var skipped = 0
        suspend fun flush() {
            if (queue.isEmpty()) return
            write(queue.map { it.first to it.third })
            sent.edit { queue.forEach { putString(it.first, it.second) } }
            queue.clear()
        }
        for (group in groupOverlapping(sessions).asReversed()) {
            val mark = group.joinToString(";") { "${it.metadata.id}@${it.metadata.lastModifiedTime.toEpochMilli()}" }
            // Distanz und Puls treffen manchmal erst nach dem Lauf ein, daher Frisches immer neu prüfen
            val settled = group.all { it.endTime.isBefore(now.minus(Duration.ofDays(3))) }
            val known = group.map { docId(person, it) }.firstOrNull { sent.getString(it, null)?.startsWith("$mark|") == true }
            if (known != null && settled && !force) { current.add(known); continue }

            val best = group.mapNotNull { s -> details(client, granted, s)?.let { s to it } }
                .maxWithOrNull(compareBy({ "best" in it.second }, { it.second["dist"] as Double }))
            if (best == null) { skipped++; continue }
            val id = docId(person, best.first)
            current.add(id)
            val state = "$mark|${best.second.hashCode()}"
            if (!force && sent.getString(id, null) == state) continue
            queue.add(Triple(id, state, best.second + mapOf(
                "person" to person, "source" to "hc", "device" to device, "gone" to false,
                "updatedAt" to FieldValue.serverTimestamp(),
            )))
            if (queue.size >= 20) flush()
        }
        flush()

        // Was in Health Connect verschwunden ist, hier ausblenden. Ohne Verlaufs-Erlaubnis
        // sind alte Läufe unsichtbar, aber nicht gelöscht: dann nur die letzten Wochen prüfen.
        val checkFrom = if (wide && HISTORY in granted) first else recent
        val gone = sent.all.keys.filter {
            it !in current && it.substringAfterLast('_').toLong() > checkFrom.epochSecond + 86400
        }
        gone.chunked(100).forEach { ids ->
            write(ids.map { it to mapOf("gone" to true, "updatedAt" to FieldValue.serverTimestamp()) })
            sent.edit { ids.forEach { remove(it) } }
        }
        prefs.edit {
            putBoolean("pendingFull", false)
            putInt("skipped", skipped)
        }
    }

    /** Der native Teil hat eine eigene anonyme Anmeldung und muss sich selbst ausweisen */
    private suspend fun join(prefs: android.content.SharedPreferences) = withTimeout(60_000) {
        val auth = FirebaseAuth.getInstance()
        val uid = (auth.currentUser ?: auth.signInAnonymously().await().user!!).uid
        val password = prefs.getString("password", "").orEmpty()
        check(password.isNotEmpty()) { "Bitte zuerst das Gruppenpasswort eingeben." }
        if (prefs.getString("joined", "") != "$uid|$password") {
            FirebaseFirestore.getInstance().collection("members").document(uid).set(mapOf("password" to password)).await()
            prefs.edit { putString("joined", "$uid|$password") }
        }
    }

    private fun docId(person: String, s: ExerciseSessionRecord) = "${person}_hc_${s.startTime.epochSecond}"

    private suspend fun write(docs: List<Pair<String, Map<String, Any?>>>) {
        val db = FirebaseFirestore.getInstance()
        val batch = db.batch()
        // merge: Notiz, Applaus und Löschmarke bleiben erhalten
        docs.forEach { (id, data) -> batch.set(db.collection("runs").document(id), data, SetOptions.merge()) }
        withTimeout(60_000) { batch.commit().await() }
    }

    /** Derselbe Lauf kommt oft aus mehreren Apps (Uhr, Strava, ...): zeitlich Überlappendes gehört zusammen */
    fun groupOverlapping(sessions: List<ExerciseSessionRecord>): List<List<ExerciseSessionRecord>> =
        overlapGroups(sessions, { it.startTime.epochSecond }, { it.endTime.epochSecond })

    fun <T> overlapGroups(items: List<T>, start: (T) -> Long, end: (T) -> Long): List<List<T>> {
        val groups = ArrayList<MutableList<T>>()
        for (x in items.sortedBy(start)) {
            val hit = groups.lastOrNull()?.takeIf { g ->
                g.any { y ->
                    val shared = minOf(end(x), end(y)) - maxOf(start(x), start(y))
                    shared * 2 > minOf(end(x) - start(x), end(y) - start(y))
                }
            }
            if (hit != null) hit.add(x) else groups.add(mutableListOf(x))
        }
        return groups
    }

    /** Werte eines Laufs oder null, wenn keine brauchbare Distanz vorliegt */
    private suspend fun details(client: HealthConnectClient, granted: Set<String>, s: ExerciseSessionRecord): Map<String, Any?>? {
        val range = TimeRangeFilter.between(s.startTime, s.endTime)
        val origin = setOf(s.metadata.dataOrigin)
        // Selbst summieren: Die Summen von Health Connect zählen nur Apps, die in der
        // Prioritätenliste des Nutzers stehen, und wären sonst unbemerkt leer.
        val pieces = Efforts.clean(readAll(client, DistanceRecord::class, range, origin).map {
            Piece(seconds(s.startTime, it.startTime), seconds(s.startTime, it.endTime), it.distance.inMeters)
        })
        // Manche Apps legen nur das Training an, die Distanz kommt von einer anderen
        val dist = pieces.sumOf { it.meters }.takeIf { it >= 50 }
            ?: client.aggregate(AggregateRequest(setOf(DistanceRecord.DISTANCE_TOTAL), range))[DistanceRecord.DISTANCE_TOTAL]?.inMeters
            ?: return null
        val elev = if (elevation !in granted) null else
            Efforts.clean(readAll(client, ElevationGainedRecord::class, range, origin).map {
                Piece(seconds(s.startTime, it.startTime), seconds(s.startTime, it.endTime), it.elevation.inMeters)
            }).sumOf { it.meters }.takeIf { it > 0 }
        val beats = setOf(HeartRateRecord.BPM_AVG, HeartRateRecord.BPM_MAX)
        val pulse = if (heart !in granted) null else
            client.aggregate(AggregateRequest(beats, range, origin)).takeIf { it[HeartRateRecord.BPM_AVG] != null }
                ?: client.aggregate(AggregateRequest(beats, range))
        val paused = s.segments.filter {
            it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE || it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST
        }.sumOf { Duration.between(it.startTime, it.endTime).seconds }
        val dur = Duration.between(s.startTime, s.endTime).seconds - paused
        if (dist < 50 || dist > 500_000 || dur < 10 || dur > 604_800) return null

        val best = Efforts.best(pieces, dist)
        val tz = (s.startZoneOffset ?: ZoneId.systemDefault().rules.getOffset(s.startTime)).totalSeconds / 60
        return buildMap {
            put("start", s.startTime.toEpochMilli())
            put("tz", tz)
            put("dist", Math.round(dist).toDouble())
            put("dur", dur)
            put("app", s.metadata.dataOrigin.packageName)
            elev?.let { put("elev", Math.round(it)) }
            pulse?.get(HeartRateRecord.BPM_AVG)?.let { put("hr", it) }
            pulse?.get(HeartRateRecord.BPM_MAX)?.let { put("hrMax", it) }
            if (best.isNotEmpty()) put("best", best)
        }
    }

    private fun seconds(a: Instant, b: Instant) = Duration.between(a, b).toMillis() / 1000.0

    private suspend fun <T : Record> readAll(client: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter, origin: Set<DataOrigin>): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val page = client.readRecords(ReadRecordsRequest(type, range, origin, pageToken = token))
            out.addAll(page.records)
            token = page.pageToken
        } while (!token.isNullOrEmpty())
        return out
    }
}
