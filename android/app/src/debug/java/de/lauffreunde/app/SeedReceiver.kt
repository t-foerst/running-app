package de.lauffreunde.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ElevationGainedRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Length
import kotlinx.coroutines.runBlocking
import java.time.Instant
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import kotlin.concurrent.thread

/**
 * Nur im Debug-Build. Legt Testläufe an oder löscht den neuesten wieder:
 *   adb shell am broadcast -n de.lauffreunde.app/.SeedReceiver --es do add|remove
 */
class SeedReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val pending = goAsync()
        thread {
            try { runBlocking { run(ctx, intent.getStringExtra("do") ?: "add") }; Log.i("Seed", "fertig") }
            catch (e: Exception) { Log.e("Seed", "Fehler", e) }
            pending.finish()
        }
    }

    private suspend fun run(ctx: Context, what: String) {
        val client = HealthConnectClient.getOrCreate(ctx)
        val noon = Instant.now().truncatedTo(ChronoUnit.DAYS).minus(12, ChronoUnit.HOURS)
        if (what == "remove") {
            client.deleteRecords(ExerciseSessionRecord::class, TimeRangeFilter.between(noon.minusSeconds(60), noon.plusSeconds(60)))
            return
        }
        // 12 km, die mittleren Kilometer schneller (5:00 statt 6:00 pro km)
        add(client, noon, List(12) { if (it in 3..8) 300 else 360 }, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING)
        // derselbe Lauf noch einmal, leicht versetzt und ohne eigene Messwerte
        session(client, noon.plusSeconds(30), 3900, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING)
        add(client, noon.minus(1, ChronoUnit.DAYS), List(5) { 330 }, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL)
        // kein Lauf und ein Lauf ohne Distanz: dürfen nicht ankommen
        add(client, noon.minus(2, ChronoUnit.DAYS), List(20) { 180 }, ExerciseSessionRecord.EXERCISE_TYPE_BIKING)
        session(client, noon.minus(3, ChronoUnit.DAYS), 1800, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING)
    }

    private suspend fun session(client: HealthConnectClient, start: Instant, sec: Long, type: Int) {
        client.insertRecords(listOf(ExerciseSessionRecord(
            startTime = start, startZoneOffset = ZoneOffset.ofHours(1), endTime = start.plusSeconds(sec), endZoneOffset = ZoneOffset.ofHours(1),
            metadata = Metadata.manualEntry(), exerciseType = type)))
    }

    private suspend fun add(client: HealthConnectClient, start: Instant, kmTimes: List<Int>, type: Int) {
        val z = ZoneOffset.ofHours(1)
        val records = ArrayList<Record>()
        var t = start
        for (sec in kmTimes) repeat(10) {
            val end = t.plusSeconds(sec / 10L)
            records.add(DistanceRecord(t, z, end, z, Length.meters(100.0), Metadata.manualEntry()))
            records.add(HeartRateRecord(t, z, end, z, listOf(HeartRateRecord.Sample(t, 150)), Metadata.manualEntry()))
            t = end
        }
        records.add(ElevationGainedRecord(start, z, t, z, Length.meters(84.0), Metadata.manualEntry()))
        client.insertRecords(records)
        session(client, start, kmTimes.sum().toLong(), type)
    }
}
