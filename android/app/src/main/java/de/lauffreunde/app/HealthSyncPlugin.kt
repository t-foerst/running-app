package de.lauffreunde.app

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Brücke zur Weboberfläche, Gegenstück zu src/native.ts */
@CapacitorPlugin(name = "HealthSync")
class HealthSyncPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var launcher: ActivityResultLauncher<Set<String>>
    private var waiting: PluginCall? = null

    override fun load() {
        launcher = bridge.registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
            val call = waiting
            waiting = null
            if (call != null) answer(call)
        }
        SyncWorker.schedule(context)
        UpdateWorker.schedule(context)
    }

    override fun handleOnDestroy() = scope.cancel()

    private fun answer(call: PluginCall, before: suspend () -> Unit = {}) {
        scope.launch {
            try {
                before()
                call.resolve(state())
            } catch (e: Exception) {
                call.reject(e.message ?: "Unbekannter Fehler", e)
            }
        }
    }

    private suspend fun state(): JSObject {
        val sdk = HealthConnectClient.getSdkStatus(context)
        val ok = sdk == HealthConnectClient.SDK_AVAILABLE
        val client = if (ok) HealthConnectClient.getOrCreate(context) else null
        val granted = client?.permissionController?.getGrantedPermissions().orEmpty()
        val prefs = Syncer.prefs(context)
        return JSObject()
            .put("availability", if (ok) "ok" else if (sdk == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) "update" else "missing")
            .put("canRead", Syncer.canRead(granted))
            .put("background", Syncer.BACKGROUND in granted)
            .put("backgroundSupported", client != null && Syncer.backgroundSupported(client))
            .put("history", Syncer.HISTORY in granted)
            .put("lastSync", prefs.getLong("lastSync", 0))
            .put("lastError", prefs.getString("lastError", ""))
            .put("skipped", prefs.getInt("skipped", 0))
    }

    @PluginMethod
    fun status(call: PluginCall) = answer(call)

    @PluginMethod
    fun connect(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) return answer(call)
        waiting = call
        launcher.launch(Syncer.wanted(HealthConnectClient.getOrCreate(context)))
    }

    @PluginMethod
    fun setPerson(call: PluginCall) {
        Syncer.setPerson(context, call.getString("person").orEmpty(), call.getString("password").orEmpty())
        call.resolve()
    }

    @PluginMethod
    fun sync(call: PluginCall) = answer(call) { Syncer.sync(context, call.getBoolean("full", false) == true) }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val intent = if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE)
            Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
        else Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata"))
        activity.startActivity(intent)
        call.resolve()
    }
}
