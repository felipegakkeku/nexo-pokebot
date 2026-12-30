package com.nexopokebot.mobile

import android.app.ActivityManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Runs the farm daemon (nodejs-mobile) inside the APK. Declared with android:process=":node":
 * node::Start can run only once per process, so stopping = killing this process.
 * No state is shared with MainActivity (different process); the UI probes http://127.0.0.1:17899/.
 */
class NexoFarmService : Service() {

    companion object {
        private const val TAG = "NexoFarmService"
        private const val FARM_NOTIFICATION_ID = 2002
        const val NODE_HOST = "127.0.0.1"
        const val NODE_PORT = 17899
        private const val PROJECT_DIR = "nodejs-project"
        private const val MARKER_FILE = ".nexo-assets-version"
        const val LAST_ERROR_FILE = ".nexo-node-last-error.json"

        /** True when the glue/runtime native libs were packaged in the APK (no loading, safe in any process). */
        fun hasPackagedRuntime(context: android.content.Context): Boolean {
            val libDir = File(context.applicationInfo.nativeLibraryDir)
            if (!File(libDir, "libnode.so").exists() || !File(libDir, "libnexonode.so").exists()) return false
            return try {
                context.assets.list(PROJECT_DIR)?.contains("main.mjs") == true
            } catch (_: Exception) {
                false
            }
        }

        /** O sistema ainda informa os serviços do próprio app, inclusive os de outro processo. */
        @Suppress("DEPRECATION")
        fun isRunning(context: android.content.Context): Boolean {
            return try {
                context.getSystemService(ActivityManager::class.java)
                    ?.getRunningServices(Int.MAX_VALUE)
                    ?.any { it.service.className == NexoFarmService::class.java.name } == true
            } catch (_: Exception) {
                true // na dúvida, não interrompe
            }
        }

        fun start(context: android.content.Context) {
            if (!hasPackagedRuntime(context)) return
            try {
                ContextCompat.startForegroundService(context, Intent(context, NexoFarmService::class.java))
            } catch (e: Exception) {
                Log.w(TAG, "farm não religou: ${e.javaClass.simpleName}")
                Notifications.farmStopped(context)
            }
        }
    }

    private val started = AtomicBoolean(false)
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Notifications.ensureChannels(this)
        val notification = Notifications.service(
            this,
            Notifications.CHANNEL_FARM_SERVICE,
            getString(R.string.farm_status_running)
        )
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    FARM_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(FARM_NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            // O Android 12 ou mais novo pode recusar quando ele mesmo religa o serviço em segundo plano.
            // Sem tratar, o processo cairia e seria religado em sequência.
            Log.w(TAG, "primeiro plano recusado: ${e.javaClass.simpleName}")
            if (started.get()) return START_STICKY // já em primeiro plano: segue farmando
            writeLastError(File(filesDir, "nexo-data"), null, "O Android não deixou o farm continuar em segundo plano.")
            Notifications.farmStopped(this)
            stopSelf()
            return START_NOT_STICKY
        }

        acquireWakeLock()

        // Idempotent: node can only be started once in this process.
        if (started.compareAndSet(false, true)) {
            Thread(null, { runNode() }, "NexoNode", 4L * 1024 * 1024).start()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        releaseWakeLock()
        try {
            // Uma atualização do app pode estar esperando o farm parar
            sendBroadcast(Intent(this, UpdateReceiver::class.java).setAction(AppUpdater.ACTION_FARM_STOPPED))
        } catch (_: Exception) {
            // Sem o aviso, a próxima abertura do app cuida disso
        }
        super.onDestroy()
        // Fresh process on the next start (node::Start is single-shot).
        android.os.Process.killProcess(android.os.Process.myPid())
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

    private fun clearLastError(dataDir: File) {
        try {
            val errFile = File(dataDir, LAST_ERROR_FILE)
            if (errFile.exists()) errFile.delete()
        } catch (_: Exception) {
            // Best-effort cleanup
        }
    }

    private fun writeLastError(dataDir: File, code: Int?, message: String) {
        try {
            val payload = JSONObject().apply {
                put("ts", System.currentTimeMillis())
                put("code", if (code != null) code else JSONObject.NULL)
                put("message", message.take(500))
            }
            File(dataDir, LAST_ERROR_FILE).writeText(payload.toString(), Charsets.UTF_8)
        } catch (_: Exception) {
            // Best-effort error persistence
        }
    }

    private fun runNode() {
        val dataDir = File(filesDir, "nexo-data").apply { mkdirs() }
        try {
            val projectDir = prepareProject()
            val tmpDir = File(cacheDir, "node-tmp").apply { mkdirs() }
            val envVars = arrayOf(
                "HOME=${filesDir.absolutePath}",
                "TMPDIR=${tmpDir.absolutePath}",
                "NEXO_DATA_DIR=${dataDir.absolutePath}",
                "NEXO_MOBILE_HOST=$NODE_HOST",
                "NEXO_MOBILE_PORT=$NODE_PORT"
            )
            val args = arrayOf("node", File(projectDir, "main.mjs").absolutePath)
            clearLastError(dataDir)
            val code = NodeBridge.startNodeWithArguments(args, null, envVars)
            Log.i(TAG, "node exited with code $code")
            if (code != 0) {
                writeLastError(dataDir, code, "Motor local encerrou com código $code")
            }
        } catch (t: Throwable) {
            Log.e(TAG, "node failed to start", t)
            writeLastError(dataDir, null, t.message ?: t.javaClass.simpleName)
        } finally {
            stopSelf()
        }
    }

    /** Copies assets/nodejs-project into filesDir when absent or when the installed build changed. */
    private fun prepareProject(): File {
        val target = File(filesDir, PROJECT_DIR)
        val marker = File(target, MARKER_FILE)
        val version = currentBuildStamp()
        val upToDate = marker.exists() && marker.readText().trim() == version &&
            File(target, "main.mjs").exists()
        if (!upToDate) {
            target.deleteRecursively()
            target.mkdirs()
            copyAssetDir(PROJECT_DIR, target)
            marker.writeText(version)
        }
        return target
    }

    @Suppress("DEPRECATION")
    private fun currentBuildStamp(): String {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
            "$code-${info.versionName}-${info.lastUpdateTime}"
        } catch (_: Exception) {
            "unknown"
        }
    }

    private fun copyAssetDir(assetPath: String, dest: File) {
        val children = assets.list(assetPath) ?: emptyArray()
        if (children.isEmpty()) {
            // plain file
            dest.parentFile?.mkdirs()
            assets.open(assetPath).use { input ->
                dest.outputStream().use { out -> input.copyTo(out) }
            }
            return
        }
        dest.mkdirs()
        for (name in children) {
            copyAssetDir("$assetPath/$name", File(dest, name))
        }
    }
}
