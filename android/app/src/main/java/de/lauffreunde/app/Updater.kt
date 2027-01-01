package de.lauffreunde.app

import android.app.ActivityManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.content.IntentCompat
import androidx.core.content.pm.PackageInfoCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Hält die App über GitHub-Releases aktuell. Android nimmt ein Update nur an, wenn es mit
 * demselben Schlüssel signiert ist wie die installierte App.
 */
object Updater {
    private const val RELEASES = "https://github.com/t-foerst/running-app/releases/"
    private val mutex = Mutex()

    data class Release(val code: Long, val name: String, val apk: String)

    private fun open(url: String): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        c.useCaches = false
        if (c.responseCode != 200) throw IllegalStateException("GitHub antwortet mit Fehler ${c.responseCode}.")
        return c
    }

    fun installed(ctx: Context) = ctx.packageManager.getPackageInfo(ctx.packageName, 0)!!

    /** Neuere Version oder null */
    suspend fun newer(ctx: Context): Release? = withContext(Dispatchers.IO) {
        val json = JSONObject(open(RELEASES + "latest/download/version.json").inputStream.use { it.readBytes().decodeToString() })
        val r = Release(json.getLong("code"), json.getString("name"), json.getString("apk"))
        check(r.apk.startsWith(RELEASES)) { "Unerwartete Download-Adresse." }
        r.takeIf { it.code > PackageInfoCompat.getLongVersionCode(installed(ctx)) }
    }

    /** interactive: Android darf nachfragen, weil die App gerade offen ist */
    suspend fun install(ctx: Context, r: Release, interactive: Boolean) = mutex.withLock {
        withContext(Dispatchers.IO) {
            val installer = ctx.packageManager.packageInstaller
            installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(ctx.packageName)
            // Ab Android 12 darf eine App sich selbst ohne Nachfrage aktualisieren
            if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            val id = installer.createSession(params)
            try {
                installer.openSession(id).use { session ->
                    val c = open(r.apk)
                    val size = c.contentLengthLong
                    session.openWrite("app", 0, size).use { out ->
                        val n = c.inputStream.use { it.copyTo(out) }
                        check(size < 0 || n == size) { "Download unvollständig." }
                        session.fsync(out)
                    }
                    // Beim Herunterladen könnte die App geöffnet worden sein: dann nicht unter den Fingern beenden
                    if (!interactive && inForeground()) { session.abandon(); return@withContext }
                    val intent = Intent(ctx, InstallReceiver::class.java).putExtra("interactive", interactive)
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                    session.commit(PendingIntent.getBroadcast(ctx, id, intent, flags).intentSender)
                }
            } catch (e: Exception) {
                runCatching { installer.abandonSession(id) }
                throw e
            }
        }
    }

    fun inForeground(): Boolean {
        val info = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(info)
        return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE &&
            info.importance != ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE
    }
}

class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val ask = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
            if (ask != null && intent.getBooleanExtra("interactive", false)) ctx.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            else runCatching { ctx.packageManager.packageInstaller.abandonSession(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0)) }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            Log.w("Updater", "Update fehlgeschlagen: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        }
    }
}

/** Sucht alle paar Stunden nach Updates und installiert sie, solange die App nicht offen ist */
class UpdateWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        if (!applicationContext.packageManager.canRequestPackageInstalls() || Updater.inForeground()) return Result.success()
        return try {
            Updater.newer(applicationContext)?.let { Updater.install(applicationContext, it, interactive = false) }
            Result.success()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("Updater", "Suche nach Updates fehlgeschlagen", e)
            if (runAttemptCount < 2) Result.retry() else Result.failure()
        }
    }

    companion object {
        fun schedule(ctx: Context) = WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
            "update", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<UpdateWorker>(6, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build(),
        )
    }
}

@CapacitorPlugin(name = "Updater")
class UpdaterPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    override fun handleOnDestroy() = scope.cancel()

    private fun run(call: PluginCall, block: suspend () -> JSObject?) {
        scope.launch {
            try { call.resolve(block()) } catch (e: Exception) { call.reject(e.message ?: "Unbekannter Fehler", e) }
        }
    }

    @PluginMethod
    fun check(call: PluginCall) = run(call) {
        // Ohne Netz trotzdem Version und Erlaubnis melden
        val newer = runCatching { Updater.newer(context) }.getOrNull()
        JSObject()
            .put("version", Updater.installed(context).versionName)
            .put("available", newer?.name.orEmpty())
            .put("allowed", context.packageManager.canRequestPackageInstalls())
    }

    @PluginMethod
    fun allow(call: PluginCall) {
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
        call.resolve()
    }

    @PluginMethod
    fun install(call: PluginCall) = run(call) {
        Updater.newer(context)?.let { Updater.install(context, it, interactive = true) }
        null
    }
}
