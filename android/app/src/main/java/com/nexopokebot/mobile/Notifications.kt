// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

internal object Notifications {
    const val CHANNEL_FARM_SERVICE = "nexo_farm_service"
    private const val CHANNEL_PUSH_SERVICE = "nexo_push_service"
    private const val CHANNEL_URGENT = "nexo_alerts_urgent"
    private const val CHANNEL_FARM = "nexo_alerts_farm"
    private const val CHANNEL_INFO = "nexo_alerts_info"
    private const val CHANNEL_PC = "nexo_pc_status"
    private const val CHANNEL_UPDATE = "nexo_app_update"
    // Canal único das versões antigas: a importância de um canal não muda depois de criado.
    private const val CHANNEL_LEGACY = "nexo_push_alerts"

    private const val GROUP_ALERTS = "nexo_alerts"
    private const val ID_ALERT = 3000
    private const val ID_SUMMARY = 3001
    private const val ID_PC_STATUS = 3002
    private const val ID_UPDATE = 3003
    private const val ID_FARM_STOPPED = 3004
    private const val MAX_VISIBLE_ALERTS = 20

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        fun channel(id: String, nameRes: Int, importance: Int) =
            NotificationChannel(id, context.getString(nameRes), importance)
        manager.createNotificationChannels(
            listOf(
                channel(CHANNEL_URGENT, R.string.channel_urgent, NotificationManager.IMPORTANCE_HIGH),
                channel(CHANNEL_PC, R.string.channel_pc, NotificationManager.IMPORTANCE_HIGH),
                channel(CHANNEL_FARM, R.string.channel_farm, NotificationManager.IMPORTANCE_DEFAULT),
                channel(CHANNEL_UPDATE, R.string.channel_update, NotificationManager.IMPORTANCE_DEFAULT),
                channel(CHANNEL_INFO, R.string.channel_info, NotificationManager.IMPORTANCE_LOW),
                channel(CHANNEL_PUSH_SERVICE, R.string.push_service_channel_name, NotificationManager.IMPORTANCE_LOW),
                channel(CHANNEL_FARM_SERVICE, R.string.farm_service_channel_name, NotificationManager.IMPORTANCE_LOW)
            )
        )
        manager.deleteNotificationChannel(CHANNEL_LEGACY)
    }

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    private fun base(context: Context, channel: String, title: String, text: String) =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_nexo)
            .setColor(0xFF0EA5E9.toInt())
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openApp(context))

    /** Notificação fixa que o Android exige enquanto um serviço fica ligado. */
    fun service(context: Context, channel: String, text: String): Notification =
        base(context, channel, context.getString(R.string.app_name), text)
            .setOngoing(true)
            .setShowWhen(false)
            .build()

    fun pushService(context: Context, text: String): Notification = service(context, CHANNEL_PUSH_SERVICE, text)

    /** `tag` é o id do aviso: o mesmo aviso entregue duas vezes ocupa um lugar só. */
    fun alert(context: Context, tag: String, title: String, message: String, priority: Int, whenMs: Long) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = when {
            priority >= 4 -> CHANNEL_URGENT
            priority <= 2 -> CHANNEL_INFO
            else -> CHANNEL_FARM
        }
        manager.activeNotifications
            .filter { it.id == ID_ALERT }
            .sortedByDescending { it.postTime }
            .drop(MAX_VISIBLE_ALERTS - 1)
            .forEach { manager.cancel(it.tag, it.id) }
        manager.notify(
            tag,
            ID_ALERT,
            base(context, channel, title, message)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setWhen(whenMs)
                .setShowWhen(true)
                .setGroup(GROUP_ALERTS)
                .setAutoCancel(true)
                .build()
        )
        manager.notify(
            ID_SUMMARY,
            base(context, CHANNEL_FARM, context.getString(R.string.app_name), context.getString(R.string.alerts_summary))
                .setGroup(GROUP_ALERTS)
                .setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setAutoCancel(true)
                .build()
        )
    }

    fun pcStatus(context: Context, title: String, message: String) {
        context.getSystemService(NotificationManager::class.java)?.notify(
            ID_PC_STATUS,
            base(context, CHANNEL_PC, title, message)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setAutoCancel(true)
                .build()
        )
    }

    /** `tap` é a confirmação do Android; sem ela o toque abre a tela de atualizações do app. */
    fun appUpdate(context: Context, version: String, textRes: Int, tap: Intent? = null) {
        val target = tap ?: Intent(context, MainActivity::class.java)
            .setAction(MainActivity.ACTION_UPDATES)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val open = PendingIntent.getActivity(
            context,
            if (tap == null) 1 else 2,
            target,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val text = context.getString(textRes)
        ensureChannels(context)
        context.getSystemService(NotificationManager::class.java)?.notify(
            ID_UPDATE,
            base(context, CHANNEL_UPDATE, context.getString(R.string.update_title, version), text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
        )
    }

    fun appUpdated(context: Context, version: String) {
        ensureChannels(context)
        context.getSystemService(NotificationManager::class.java)?.notify(
            ID_UPDATE,
            base(context, CHANNEL_INFO, context.getString(R.string.updated_title, version), context.getString(R.string.updated_text))
                .setAutoCancel(true)
                .build()
        )
    }

    fun farmStopped(context: Context) {
        val text = context.getString(R.string.farm_stopped_text)
        ensureChannels(context)
        context.getSystemService(NotificationManager::class.java)?.notify(
            ID_FARM_STOPPED,
            base(context, CHANNEL_URGENT, context.getString(R.string.farm_stopped_title), text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .build()
        )
    }

    fun clearPcStatus(context: Context) {
        context.getSystemService(NotificationManager::class.java)?.cancel(ID_PC_STATUS)
    }
}
