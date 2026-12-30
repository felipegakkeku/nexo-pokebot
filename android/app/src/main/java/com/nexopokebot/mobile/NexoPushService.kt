// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

/**
 * Mantém uma conexão com o ntfy para receber os avisos do farm e o endereço atual do PC, e de tempos em
 * tempos confere se o PC continua respondendo.
 */
class NexoPushService : Service() {

    companion object {
        private const val TAG = "NexoPushService"
        private const val ACTION_HEARTBEAT = "com.nexopokebot.mobile.HEARTBEAT"
        private const val SERVICE_NOTIFICATION_ID = 2001
        private const val DEFAULT_NTFY_SERVER = "https://ntfy.sh"

        private const val PREF_LAST_ID = "push_last_id"
        private const val PREF_LAST_TOPIC = "push_last_topic"
        private const val PREF_SINCE = "push_since"
        private const val PREF_RECENT_IDS = "push_recent_ids"
        private const val PREF_PC_FAILS = "pc_ping_fails"
        private const val PREF_PC_DOWN = "pc_down_notified"
        private const val MAX_RECENT_IDS = 60

        private const val BACKOFF_MIN_MS = 2_000L
        private const val BACKOFF_MAX_MS = 5 * 60_000L
        private const val STABLE_STREAM_MS = 60_000L
        private const val RATE_LIMIT_MIN_MS = 60_000L
        private const val RATE_LIMIT_MAX_MS = 30 * 60_000L
        private const val HEARTBEAT_MS = 15 * 60_000L
        private const val PC_CHECK_MS = 12 * 60_000L
        private const val PC_RETRY_MS = 2 * 60_000L
        private const val PC_FAILS_TO_ALERT = 3

        fun ntfyServer(prefs: SharedPreferences): String {
            val raw = prefs.getString(MainActivity.KEY_NTFY_SERVER, null)?.trim()?.trimEnd('/').orEmpty()
            return if (raw.startsWith("https://", ignoreCase = true)) raw else DEFAULT_NTFY_SERVER
        }

        private fun pushTopic(prefs: SharedPreferences): String? =
            prefs.getString(MainActivity.KEY_PUSH_TOPIC, null)?.trim()?.takeIf { RemoteAccess.TOPIC_RE.matches(it) }

        fun startIfConfigured(context: Context) {
            val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            if (pushTopic(prefs) == null) return
            try {
                ContextCompat.startForegroundService(context, Intent(context, NexoPushService::class.java))
            } catch (e: Exception) {
                // O Android 12 ou mais novo pode recusar em segundo plano; ao abrir o app ele volta.
                Log.w(TAG, "serviço de avisos não iniciou: ${e.javaClass.simpleName}")
            }
        }
    }

    private lateinit var prefs: SharedPreferences
    private val running = AtomicBoolean(false)
    private val restartRequested = AtomicBoolean(false)
    private val wake = Semaphore(0)
    private val pcChecking = AtomicBoolean(false)
    private val pcExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var activeConn: HttpURLConnection? = null
    @Volatile
    private var activeTarget = ""
    @Volatile
    private var lastStartId = 0
    @Volatile
    private var nextPcCheckAt = 0L
    @Volatile
    private var statusText = ""
    private var knownNetwork: Network? = null
    private var networkPrimed = false

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val changed = networkPrimed && network != knownNetwork
            networkPrimed = true
            knownNetwork = network
            // A conexão antiga morre calada ao trocar de rede: sem isto, os avisos esperariam o prazo de leitura.
            if (changed) restartStream() else wake.release()
        }

        override fun onLost(network: Network) {
            if (network == knownNetwork) knownNetwork = null
        }
    }

    override fun onCreate() {
        super.onCreate()
        prefs = getSharedPreferences(MainActivity.PREFS_NAME, MODE_PRIVATE)
        statusText = getString(R.string.push_status_connecting)
        Notifications.ensureChannels(this)
        try {
            getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(networkCallback)
        } catch (e: Exception) {
            Log.w(TAG, "sem aviso de troca de rede: ${e.javaClass.simpleName}")
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStartId = startId
        try {
            val notification = Notifications.pushService(this, statusText)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(SERVICE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(SERVICE_NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            Log.w(TAG, "primeiro plano recusado: ${e.javaClass.simpleName}")
            stopSelf()
            return START_NOT_STICKY
        }

        scheduleHeartbeat()
        AppUpdater.tick(this)
        if (running.compareAndSet(false, true)) {
            nextPcCheckAt = SystemClock.elapsedRealtime() + PC_RETRY_MS
            Thread(::listenLoop, "NexoPushStream").start()
        } else if (streamTarget() != activeTarget) {
            restartStream()
        } else {
            wake.release()
            checkPcIfDue()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        try {
            getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(networkCallback)
        } catch (_: Exception) {
            // Não chegou a ser registrado
        }
        getSystemService(AlarmManager::class.java)?.cancel(heartbeatIntent())
        closeStream()
        wake.release()
        pcExecutor.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    // ---- Conexão com o ntfy ----

    private fun heartbeatIntent(): PendingIntent = PendingIntent.getForegroundService(
        this,
        1,
        Intent(this, NexoPushService::class.java).setAction(ACTION_HEARTBEAT),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /** Com o processador dormindo as esperas da thread param; o alarme garante uma nova tentativa. */
    private fun scheduleHeartbeat() {
        getSystemService(AlarmManager::class.java)?.setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + HEARTBEAT_MS,
            heartbeatIntent()
        )
    }

    private fun streamTarget(): String {
        val topic = pushTopic(prefs) ?: return ""
        val control = RemoteAccess.credentials(this)?.controlTopic
        val topics = if (control == null || control == topic) topic else "$topic,$control"
        return "${ntfyServer(prefs)}/$topics"
    }

    private fun closeStream() {
        val conn = activeConn ?: return
        Thread({ try { conn.disconnect() } catch (_: Exception) {} }, "NexoPushClose").start()
    }

    private fun restartStream() {
        restartRequested.set(true)
        closeStream()
        wake.release()
    }

    private fun pause(ms: Long) {
        try {
            wake.tryAcquire(ms, TimeUnit.MILLISECONDS)
            wake.drainPermits()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }

    /** Espera pedida pelo ntfy: nem a troca de rede nem abrir o app encurtam. */
    private fun pauseFirm(ms: Long) {
        val until = SystemClock.elapsedRealtime() + ms
        while (running.get()) {
            val left = until - SystemClock.elapsedRealtime()
            if (left <= 0) return
            pause(left)
        }
    }

    private fun listenLoop() {
        var backoffMs = BACKOFF_MIN_MS
        var beaconRead = false
        while (running.get()) {
            val target = streamTarget()
            activeTarget = target
            if (target.isEmpty()) {
                val startId = lastStartId
                running.set(false)
                stopSelf(startId) // um pedido mais novo mantém o serviço vivo
                return
            }
            forgetIdsOfOtherTopic()
            restartRequested.set(false)

            if (!RemoteAccess.hasInternet(this)) {
                setStatus(R.string.push_status_offline)
                pause(BACKOFF_MAX_MS)
                backoffMs = BACKOFF_MIN_MS
                continue
            }

            if (!beaconRead) beaconRead = RemoteAccess.refreshBeacon(this) != RemoteAccess.Refresh.UNREACHABLE
            val startedAt = SystemClock.elapsedRealtime()
            val rateLimitMs = stream(target)
            if (!running.get()) return
            if (rateLimitMs > 0) {
                pauseFirm(rateLimitMs)
                continue
            }
            if (restartRequested.get()) {
                backoffMs = BACKOFF_MIN_MS
                pause(500L)
                continue
            }
            if (SystemClock.elapsedRealtime() - startedAt >= STABLE_STREAM_MS) backoffMs = BACKOFF_MIN_MS
            checkPcIfDue()
            pause(backoffMs + Random.nextLong(backoffMs / 2))
            backoffMs = (backoffMs * 2).coerceAtMost(BACKOFF_MAX_MS)
        }
    }

    /** Fica lendo até a conexão cair. Devolve quanto esperar quando o ntfy pede calma (429), senão 0. */
    private fun stream(target: String): Long {
        var conn: HttpURLConnection? = null
        try {
            // Sem aviso recebido ainda, retoma a partir de quando este tópico foi configurado
            val since = prefs.getString(PREF_LAST_ID, null) ?: prefs.getLong(PREF_SINCE, 0L).toString()
            conn = URL("$target/json?since=$since").openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout = 90_000 // o ntfy manda um sinal a cada 45 s
            conn.setRequestProperty("Accept", "application/x-ndjson")
            activeConn = conn
            if (restartRequested.get() || !running.get()) return 0L
            val code = conn.responseCode
            if (code == 429) {
                val asked = conn.getHeaderField("Retry-After")?.trim()?.toLongOrNull() ?: 0L
                return (asked * 1000L).coerceIn(RATE_LIMIT_MIN_MS, RATE_LIMIT_MAX_MS)
            }
            if (code !in 200..299) return 0L
            setStatus(R.string.push_status_listening)
            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                while (running.get()) {
                    val line = reader.readLine() ?: break
                    if (line.isNotBlank()) handleLine(line)
                    checkPcIfDue()
                }
            }
        } catch (_: Exception) {
            // Queda de rede: o laço tenta de novo com espera crescente
        } finally {
            activeConn = null
            conn?.disconnect()
        }
        return 0L
    }

    private fun handleLine(raw: String) {
        val json = try { JSONObject(raw) } catch (_: Exception) { return }
        // Só mensagens: os sinais "open" e "keepalive" têm id próprio, que o ntfy não aceita como ponto de retomada.
        if (json.optString("event") != "message") return
        val id = json.optString("id", "").trim().takeIf { Regex("^[A-Za-z0-9_-]{1,64}$").matches(it) }
        val recent = prefs.getString(PREF_RECENT_IDS, null)?.split(',')?.filter { it.isNotEmpty() }.orEmpty()
        if (id == null || id !in recent) deliver(json, id)
        if (id != null) {
            prefs.edit()
                .putString(PREF_LAST_ID, id)
                .putString(PREF_RECENT_IDS, (recent - id + id).takeLast(MAX_RECENT_IDS).joinToString(","))
                .apply()
        }
    }

    private fun deliver(json: JSONObject, id: String?) {
        val message = json.optString("message", "")
        if (message.isBlank()) return
        if (json.optString("topic") == RemoteAccess.credentials(this)?.controlTopic) {
            if (RemoteAccess.acceptMessage(this, message)) {
                prefs.edit().remove(PREF_PC_FAILS).apply()
                // Endereço novo leva alguns segundos para começar a responder
                nextPcCheckAt = SystemClock.elapsedRealtime() + 30_000L
            }
            return
        }
        val sentAt = json.optLong("time", 0L) * 1000L
        Notifications.alert(
            this,
            id ?: "sem-id-${message.hashCode()}",
            json.optString("title", "").ifBlank { getString(R.string.app_name) },
            message,
            json.optInt("priority", 3),
            if (sentAt > 0L) sentAt else System.currentTimeMillis()
        )
    }

    private fun forgetIdsOfOtherTopic() {
        val topic = pushTopic(prefs)
        if (prefs.getString(PREF_LAST_TOPIC, null) == topic) return
        prefs.edit()
            .putString(PREF_LAST_TOPIC, topic)
            .putLong(PREF_SINCE, System.currentTimeMillis() / 1000L)
            .remove(PREF_LAST_ID)
            .remove(PREF_RECENT_IDS)
            .apply()
    }

    private fun setStatus(textRes: Int) {
        val text = getString(textRes)
        if (text == statusText || !running.get()) return
        statusText = text
        getSystemService(NotificationManager::class.java)
            ?.notify(SERVICE_NOTIFICATION_ID, Notifications.pushService(this, text))
    }

    // ---- O PC parou de responder? ----

    /** Pega carona nos sinais do ntfy e no alarme, em vez de acordar o aparelho só para isto. */
    private fun checkPcIfDue() {
        if (!running.get() || SystemClock.elapsedRealtime() < nextPcCheckAt) return
        if (!pcChecking.compareAndSet(false, true)) return
        try {
            pcExecutor.execute {
                val lock = getSystemService(PowerManager::class.java)
                    ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NexoPokeBot::PcCheck")
                try {
                    lock?.acquire(60_000L)
                    nextPcCheckAt = SystemClock.elapsedRealtime() + checkPc()
                } catch (e: Exception) {
                    nextPcCheckAt = SystemClock.elapsedRealtime() + PC_CHECK_MS
                    Log.w(TAG, "checagem do PC falhou: ${e.javaClass.simpleName}")
                } finally {
                    pcChecking.set(false)
                    try { if (lock?.isHeld == true) lock.release() } catch (_: Exception) {}
                }
            }
        } catch (_: Exception) {
            pcChecking.set(false) // serviço encerrando
        }
    }

    /** Devolve em quanto tempo conferir de novo. */
    private fun checkPc(): Long {
        val credentials = RemoteAccess.credentials(this)
        val url = RemoteAccess.currentUrl(this)
        if (credentials == null || url.isEmpty()) {
            // Desligado de propósito não é queda
            if (prefs.getBoolean(PREF_PC_DOWN, false)) Notifications.clearPcStatus(this)
            prefs.edit().remove(PREF_PC_FAILS).remove(PREF_PC_DOWN).apply()
            return PC_CHECK_MS
        }
        if (!RemoteAccess.hasInternet(this)) return PC_CHECK_MS

        val ping = RemoteAccess.pingRemote(url, credentials.token)
        if (ping == RemoteAccess.Ping.UNKNOWN) return PC_CHECK_MS
        var alive = ping != RemoteAccess.Ping.DOWN
        if (!alive) {
            // Sem resposta do ntfy, quem está sem internet é o celular
            if (RemoteAccess.refreshBeacon(this) == RemoteAccess.Refresh.UNREACHABLE) return PC_CHECK_MS
            if (RemoteAccess.currentUrl(this) != url) return 30_000L
            val lan = prefs.getString(MainActivity.KEY_ORIGIN, null)
            alive = lan != null && RemoteAccess.probeLan(this, lan) == RemoteAccess.Lan.OK
        }

        val wasDown = prefs.getBoolean(PREF_PC_DOWN, false)
        if (alive) {
            prefs.edit().remove(PREF_PC_FAILS).remove(PREF_PC_DOWN).apply()
            if (wasDown) Notifications.pcStatus(this, getString(R.string.pc_back_title), getString(R.string.pc_back_text))
            return PC_CHECK_MS
        }
        if (wasDown) return PC_CHECK_MS
        val fails = prefs.getInt(PREF_PC_FAILS, 0) + 1
        if (fails < PC_FAILS_TO_ALERT) {
            prefs.edit().putInt(PREF_PC_FAILS, fails).apply()
            return PC_RETRY_MS
        }
        prefs.edit().remove(PREF_PC_FAILS).putBoolean(PREF_PC_DOWN, true).apply()
        Notifications.pcStatus(this, getString(R.string.pc_down_title), getString(R.string.pc_down_text))
        return PC_CHECK_MS
    }
}
