package com.nexopokebot.mobile

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class NexoPushService : Service() {

    companion object {
        private const val SERVICE_NOTIFICATION_ID = 2001
        private const val DEFAULT_NTFY_SERVER = "https://ntfy.sh"
    }

    private val running = AtomicBoolean(false)
    private val alertCounter = AtomicInteger(3000)
    private var workerThread: Thread? = null
    @Volatile
    private var activeConn: HttpURLConnection? = null
    @Volatile
    private var activeTopic: String? = null
    @Volatile
    private var activeServer: String? = null
    @Volatile
    private var lastEventId: String? = null
    @Volatile
    private var backoffResetRequested: Boolean = false

    private fun readNtfyServer(prefs: android.content.SharedPreferences): String {
        val raw = (prefs.getString(MainActivity.KEY_NTFY_SERVER, DEFAULT_NTFY_SERVER)
            ?: DEFAULT_NTFY_SERVER).trim().ifBlank { DEFAULT_NTFY_SERVER }.trimEnd('/')
        return if (raw.startsWith("https://", ignoreCase = true)) raw else DEFAULT_NTFY_SERVER
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildServiceNotification("Monitorando alertas 4G/5G...")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                SERVICE_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(SERVICE_NOTIFICATION_ID, notification)
        }

        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE)
        val newTopic = prefs.getString(MainActivity.KEY_PUSH_TOPIC, null)?.trim()
        val newServer = readNtfyServer(prefs)

        if (running.compareAndSet(false, true)) {
            workerThread = Thread(::listenLoop, "NexoPushStream").apply { start() }
        } else if (newTopic != activeTopic || newServer != activeServer) {
            lastEventId = null
            backoffResetRequested = true
            val connToClose = activeConn
            if (connToClose != null) {
                Thread({ try { connToClose.disconnect() } catch (_: Exception) {} }, "NexoPushReset").start()
            }
            workerThread?.interrupt()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        val connToClose = activeConn
        activeConn = null
        if (connToClose != null) {
            Thread({ try { connToClose.disconnect() } catch (_: Exception) {} }, "NexoPushStop").start()
        }
        workerThread?.interrupt()
        workerThread = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun listenLoop() {
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE)
        var backoffMs = 2000L

        while (running.get()) {
            if (backoffResetRequested) {
                backoffResetRequested = false
                backoffMs = 2000L
            }
            val topic = prefs.getString(MainActivity.KEY_PUSH_TOPIC, null)?.trim()
            val server = readNtfyServer(prefs)

            activeTopic = topic
            activeServer = server

            if (topic.isNullOrEmpty()) {
                running.set(false)
                stopSelf()
                break
            }

            var conn: HttpURLConnection? = null
            try {
                val encodedTopic = URLEncoder.encode(topic, "UTF-8").replace("+", "%20")
                val sinceParam = lastEventId?.takeIf { it.isNotBlank() }?.let {
                    "?since=${URLEncoder.encode(it, "UTF-8")}"
                } ?: ""
                val url = URL("$server/$encodedTopic/json$sinceParam")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 90000
                    setRequestProperty("Accept", "application/x-ndjson")
                }
                activeConn = conn

                if (conn.responseCode in 200..299) {
                    backoffMs = 2000L
                    BufferedReader(InputStreamReader(conn.inputStream)).use { reader ->
                        while (running.get()) {
                            val line = reader.readLine() ?: break
                            if (line.isNotBlank()) {
                                handleNtfyLine(line)
                            }
                        }
                    }
                }
            } catch (_: InterruptedException) {
                if (!running.get()) break
            } catch (_: Exception) {
                // Reconnect with exponential backoff on 4G/5G drops
            } finally {
                if (activeConn === conn) {
                    activeConn = null
                }
                conn?.disconnect()
            }

            if (!running.get()) break
            try {
                Thread.sleep(backoffMs)
            } catch (_: InterruptedException) {
                if (!running.get()) break
            }
            backoffMs = (backoffMs * 2).coerceAtMost(30000L)
        }
    }

    private fun handleNtfyLine(rawJson: String) {
        try {
            val json = JSONObject(rawJson)
            val id = json.optString("id", "").trim()
            if (id.isNotEmpty()) {
                lastEventId = id
            }
            if (json.optString("event") != "message") return

            val title = json.optString("title", "Nexo PokeBot")
            val message = json.optString("message", "")
            val priority = json.optInt("priority", 3)

            if (message.isNotBlank()) {
                postAlertNotification(title, message, priority)
            }
        } catch (_: Exception) {
            // Ignore malformed keepalive or partial lines
        }
    }

    private fun postAlertNotification(title: String, message: String, priority: Int) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val compatPriority = when {
            priority >= 4 -> NotificationCompat.PRIORITY_HIGH
            priority <= 2 -> NotificationCompat.PRIORITY_LOW
            else -> NotificationCompat.PRIORITY_DEFAULT
        }

        val notif = NotificationCompat.Builder(this, MainActivity.CHANNEL_ALERTS)
            .setSmallIcon(android.R.drawable.stat_notify_more)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setPriority(compatPriority)
            .setAutoCancel(true)
            .setContentIntent(openAppIntent)
            .build()

        manager.notify(alertCounter.incrementAndGet(), notif)
    }

    private fun buildServiceNotification(text: String): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, MainActivity.CHANNEL_PUSH_SERVICE)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openAppIntent)
            .build()
    }
}
