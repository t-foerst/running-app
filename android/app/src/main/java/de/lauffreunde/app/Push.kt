package de.lauffreunde.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

private const val CHANNEL = "news"
private const val PATH = "path"

/** Zeigt Nachrichten von server/notify.ts an */
class PushService : FirebaseMessagingService() {
    // Ohne Erlaubnis verwirft Android die Nachricht von selbst
    @SuppressLint("MissingPermission")
    override fun onMessageReceived(message: RemoteMessage) {
        val title = message.data["title"] ?: return
        val body = message.data["body"].orEmpty()
        val id = (title + body).hashCode()
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_news), NotificationManager.IMPORTANCE_DEFAULT))
        val open = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(PATH, message.data["path"])
        NotificationManagerCompat.from(this).notify(id, NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(getColor(R.color.ic_launcher_background))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build())
    }
}

@CapacitorPlugin(name = "Push", permissions = [Permission(alias = "post", strings = [Manifest.permission.POST_NOTIFICATIONS])])
class PushPlugin : Plugin() {
    @PluginMethod
    fun token(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("post") != PermissionState.GRANTED) requestPermissionForAlias("post", call, "asked")
        else fetch(call)
    }

    @PermissionCallback
    private fun asked(call: PluginCall) {
        if (getPermissionState("post") == PermissionState.GRANTED) fetch(call)
        else call.reject("Benachrichtigungen sind blockiert. Erlaube sie in den Android-Einstellungen der App.")
    }

    private fun fetch(call: PluginCall) {
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { call.resolve(JSObject().put("token", it)) }
            .addOnFailureListener { call.reject("Push-Dienst nicht erreichbar: ${it.message}", it) }
    }

    /** Gibt die Zielseite genau einmal heraus */
    @PluginMethod
    fun opened(call: PluginCall) {
        val path = activity.intent?.getStringExtra(PATH).orEmpty()
        activity.intent?.removeExtra(PATH)
        call.resolve(JSObject().put("path", path))
    }

    override fun handleOnNewIntent(intent: Intent) {
        if (!intent.hasExtra(PATH)) return
        activity.intent = intent
        notifyListeners("open", JSObject())
    }
}
