package com.nexopokebot.mobile

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class NexoFarmService : Service() {

    companion object {
        private const val FARM_NOTIFICATION_ID = 2002
    }

    private val running = AtomicBoolean(false)
    private var wakeLock: PowerManager.WakeLock? = null
    private var daemonProcess: Process? = null
    private var workerThread: Thread? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildNotification("Farm autonomo ativo em segundo plano")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                FARM_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(FARM_NOTIFICATION_ID, notification)
        }

        acquireWakeLock()

        if (running.compareAndSet(false, true)) {
            workerThread = Thread(::runLocalDaemon, "NexoFarmDaemon").apply { start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running.set(false)
        val proc = daemonProcess
        daemonProcess = null
        if (proc != null) {
            Thread({
                try {
                    proc.destroy()
                    if (!proc.waitFor(1500L, TimeUnit.MILLISECONDS) && proc.isAlive) {
                        proc.destroyForcibly()
                    }
                } catch (_: Exception) {
                    // Ignore process cleanup error
                }
            }, "NexoFarmStop").start()
        }
        workerThread?.interrupt()
        workerThread = null
        releaseWakeLock()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    @Synchronized
    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        wakeLock = pm.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "NexoPokeBot::FarmWakeLock"
        ).apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    @Synchronized
    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Exception) {
            // Ignore already-released wake lock
        }
        wakeLock = null
    }

    private fun runLocalDaemon() {
        val runtimeDir = File(filesDir, "runtime")
        val nodeBin = File(runtimeDir, "node")
        val daemonScript = File(runtimeDir, "mobile-daemon.mjs")

        if (!nodeBin.exists() || !daemonScript.exists()) {
            running.set(false)
            releaseWakeLock()
            stopSelf()
            return
        }

        var drainThread: Thread? = null
        try {
            if (!nodeBin.canExecute()) {
                nodeBin.setExecutable(true)
            }
            val process = ProcessBuilder(
                nodeBin.absolutePath,
                daemonScript.absolutePath,
                "--pull-on-boot"
            )
                .directory(runtimeDir)
                .redirectErrorStream(true)
                .start()
            daemonProcess = process
            drainThread = Thread({
                try {
                    BufferedReader(InputStreamReader(process.inputStream)).use { reader ->
                        while (reader.readLine() != null) {
                            // Drain stdout/stderr to avoid pipe buffer deadlock
                        }
                    }
                } catch (_: Exception) {
                    // Stream closed on process exit
                }
            }, "NexoFarmDrain").apply {
                isDaemon = true
                start()
            }
            process.waitFor()
        } catch (_: InterruptedException) {
            daemonProcess?.destroy()
        } catch (_: Exception) {
            // Daemon exited or failed to start
        } finally {
            drainThread?.interrupt()
            daemonProcess = null
            running.set(false)
            releaseWakeLock()
            stopSelf()
        }
    }

    private fun buildNotification(text: String): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, MainActivity.CHANNEL_FARM_SERVICE)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openAppIntent)
            .build()
    }
}
