// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.content.IntentCompat
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.text.DateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Atualização do app pelas Releases do GitHub: procura, baixa, confere e instala. Roda só no processo
 * principal, porque o SharedPreferences não é seguro entre processos; o farm (:node) avisa por broadcast.
 */
@SuppressLint("StaticFieldLeak") // a tela é solta no onStop
internal object AppUpdater {
    const val ACTION_STATUS = "com.nexopokebot.mobile.UPDATE_STATUS"
    const val ACTION_FARM_STOPPED = "com.nexopokebot.mobile.FARM_STOPPED"

    private const val TAG = "AppUpdater"
    private const val PREFS_NAME = "nexo_update_prefs"
    private const val KEY_AUTO = "auto"
    private const val KEY_WIFI_ONLY = "wifi_only"
    private const val KEY_ETAG = "etag"
    private const val KEY_NEXT_CHECK = "next_check_at"
    private const val KEY_CHECK_FAILS = "check_fails"
    private const val KEY_CHECKED_AT = "checked_at"
    private const val KEY_CODE = "release_code"
    private const val KEY_TAG = "release_tag"
    private const val KEY_SIZE = "release_size"
    private const val KEY_SHA = "release_sha256"
    private const val KEY_OTHER_KEY = "other_key_sha256"
    private const val KEY_DOWNLOAD_FAILS = "download_fails"
    private const val KEY_NEXT_DOWNLOAD = "next_download_at"
    private const val KEY_SILENT_TRIES = "silent_tries"
    private const val KEY_NEXT_SILENT = "next_silent_at"
    private const val KEY_NOTICED = "noticed"
    private const val KEY_OFFERED = "offered_code"
    private const val KEY_SESSION = "session_id"
    private const val KEY_SESSION_AT = "session_at"
    private const val KEY_RESUME_FARM = "resume_farm"

    private const val USER_AGENT = "Nexo-PokeBot-Android"
    private const val MAX_JSON_BYTES = 1024 * 1024
    private const val MAX_REDIRECTS = 5
    private const val AFTER_LEAVING_MS = 3 * 60_000L
    private const val CONFIRM_WAIT_MS = 30 * 60_000L
    private const val WAKE_LIMIT_MS = 15 * 60_000L

    /** AUTO: tudo o que está no prazo. READY: só instala o que já foi baixado. CHECK e INSTALL: a pessoa pediu. */
    private enum class Ask { AUTO, READY, CHECK, INSTALL }
    private enum class Phase { IDLE, CHECKING, DOWNLOADING, INSTALLING }

    /** Falha com texto para a pessoa. */
    private class UpdateException(message: String) : Exception(message)

    private val worker = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private val routineQueued = AtomicBoolean(false)
    private val installQueued = AtomicBoolean(false)

    @Volatile
    private var screen: MainActivity? = null
    @Volatile
    private var phase = Phase.IDLE
    @Volatile
    private var progress = 0
    @Volatile
    private var note = ""

    private var afterLeaving: Runnable? = null

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun isAuto(p: SharedPreferences): Boolean = p.getBoolean(KEY_AUTO, true)

    // ---- Chamadas do resto do app ----

    fun onScreenShown(activity: MainActivity) {
        screen = activity
        afterLeaving?.let { ui.removeCallbacks(it) }
        afterLeaving = null
        launch(activity, Ask.AUTO)
    }

    /** Fora da tela a troca não atrapalha ninguém; a espera cobre quem só foi ver outra coisa e volta. */
    fun onScreenHidden(activity: MainActivity) {
        if (screen !== activity) return
        screen = null
        val app = activity.applicationContext
        val later = Runnable { if (screen == null) launch(app, Ask.AUTO) }
        afterLeaving = later
        ui.postDelayed(later, AFTER_LEAVING_MS)
    }

    /** Pega carona no alarme do serviço de avisos; os prazos daqui é que decidem se há algo a fazer. */
    fun tick(context: Context) = launch(context, Ask.AUTO)

    fun checkNow(context: Context) = launch(context, Ask.CHECK)

    fun installNow(context: Context) = launch(context, Ask.INSTALL)

    fun setAuto(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_AUTO, on).apply()
        if (on) launch(context, Ask.AUTO)
    }

    fun setWifiOnly(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_WIFI_ONLY, on).apply()
        if (!on) launch(context, Ask.AUTO)
    }

    /** Versão pronta que ainda não foi oferecida na tela, ou null. */
    fun versionToOffer(context: Context): String? {
        val p = prefs(context)
        val release = pending(context) ?: return null
        if (phase != Phase.IDLE || !isAuto(p) || sessionActive(p)) return null
        if (p.getLong(KEY_OFFERED, 0L) == release.code || blockText(p, release) != null) return null
        return if (readyApk(context, release) != null) release.version else null
    }

    fun markOffered(context: Context) {
        val release = pending(context) ?: return
        prefs(context).edit().putLong(KEY_OFFERED, release.code).apply()
    }

    fun releasePage(context: Context): String =
        pending(context)?.pageUrl ?: "https://github.com/${UpdateRules.REPO}/releases/latest"

    /** Só no Android 12 ou mais novo, e depois que a pessoa liberou o app para instalar. */
    fun canBeSilent(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false
        return try {
            context.packageManager.canRequestPackageInstalls()
        } catch (_: Exception) {
            false
        }
    }

    /** O que a tela de atualizações mostra. */
    fun state(context: Context): String {
        val p = prefs(context)
        val release = pending(context)
        val blocked = release?.let { blockText(p, it) }
        val current = phase
        val checkedAt = p.getLong(KEY_CHECKED_AT, 0L)
        val version = release?.version.orEmpty()
        val text = when {
            current == Phase.CHECKING -> "Procurando versão nova..."
            current == Phase.DOWNLOADING -> "Baixando a versão $version: $progress%"
            current == Phase.INSTALLING -> "Preparando a versão $version..."
            sessionActive(p) ->
                "Instalando a versão $version. Se o Android pedir, confirme. O app fecha durante a troca: depois é só abrir de novo."
            note.isNotEmpty() -> note
            blocked != null -> blocked
            release != null -> buildString {
                append("A versão $version ")
                append(if (readyApk(context, release) != null) "está pronta para instalar." else "saiu (${megabytes(release.size)} MB).")
                if (NexoFarmService.isRunning(context)) {
                    append(" O farm neste celular pausa durante a troca e volta sozinho.")
                }
            }
            checkedAt > 0L -> "Você está com a versão mais nova. Última procura: ${formatDate(checkedAt)}."
            else -> "O app ainda não procurou versão nova."
        }
        return JSONObject()
            .put("installed", installedInfo(context).versionName.orEmpty())
            .put("auto", isAuto(p))
            .put("wifiOnly", p.getBoolean(KEY_WIFI_ONLY, true))
            .put("busy", current != Phase.IDLE)
            .put("text", text)
            .put("canInstall", release != null && blocked == null)
            .put("openPage", blocked != null)
            .toString()
    }

    /** O celular reiniciou: o farm que estava ligado antes já não está. */
    fun onBoot(context: Context) {
        prefs(context).edit().remove(KEY_RESUME_FARM).remove(KEY_SESSION).remove(KEY_SESSION_AT).apply()
    }

    fun onAppReplaced(context: Context) {
        val p = prefs(context)
        val byUs = p.contains(KEY_SESSION)
        val resumeFarm = p.getBoolean(KEY_RESUME_FARM, false)
        p.edit().remove(KEY_RESUME_FARM).remove(KEY_SESSION).remove(KEY_SESSION_AT).apply()
        cleanup(context, pending(context))
        if (resumeFarm) NexoFarmService.start(context)
        if (byUs) {
            Notifications.appUpdated(context, installedInfo(context).versionName.orEmpty())
        }
    }

    /** `done` precisa vir em poucos segundos: quem chama é um receiver. Por isso READY não usa a rede. */
    fun onFarmStopped(context: Context, done: () -> Unit) {
        val app = context.applicationContext
        // O serviço avisa pouco antes de encerrar o próprio processo
        ui.postDelayed({
            // Com uma atualização pedida na fila, a espera passaria do prazo do receiver
            if (NexoFarmService.isRunning(app) || installQueued.get()) {
                done()
            } else {
                prefs(app).edit().remove(KEY_RESUME_FARM).apply()
                launch(app, Ask.READY, done)
            }
        }, 3_000L)
    }

    fun onInstallStatus(context: Context, intent: Intent) {
        val p = prefs(context)
        val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        // Resposta de uma tentativa que já foi trocada por outra
        if (id == -1 || id != p.getInt(KEY_SESSION, -1)) return
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_SUCCESS -> return // o MY_PACKAGE_REPLACED cuida do resto
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                if (confirm != null) {
                    askConfirmation(context, p, confirm)
                    return
                }
                endSession(context, p, id)
                note = "O Android não abriu a confirmação. Tente de novo."
            }
            else -> {
                Log.w(TAG, "instalação recusada: $status")
                endSession(context, p, id)
                note = when (status) {
                    PackageInstaller.STATUS_FAILURE_ABORTED -> "A instalação foi cancelada. Quando quiser, toque em Atualizar agora."
                    PackageInstaller.STATUS_FAILURE_STORAGE -> "Falta espaço no celular para instalar a versão nova."
                    PackageInstaller.STATUS_FAILURE_BLOCKED -> "O Android bloqueou a instalação neste aparelho. Baixe pela página da versão."
                    else -> "O Android recusou a instalação. Tente de novo ou baixe pela página da versão."
                }
            }
        }
        notifyScreen()
    }

    private fun askConfirmation(context: Context, p: SharedPreferences, confirm: Intent) {
        val activity = screen
        if (activity != null) {
            try {
                activity.startActivity(confirm)
                notifyScreen()
                return
            } catch (e: Exception) {
                Log.w(TAG, "confirmação não abriu: ${e.javaClass.simpleName}")
            }
        }
        // Do fundo o Android não deixa abrir tela: a confirmação espera um toque na notificação
        val release = pending(context) ?: return
        p.edit().putString(KEY_NOTICED, "${release.code}:ready").putInt(KEY_SILENT_TRIES, UpdateRules.MAX_SILENT_TRIES).apply()
        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        Notifications.appUpdate(context, release.version, R.string.update_confirm, confirm)
    }

    private fun endSession(context: Context, p: SharedPreferences, id: Int) {
        p.edit().remove(KEY_SESSION).remove(KEY_SESSION_AT).remove(KEY_RESUME_FARM).apply()
        try {
            context.packageManager.packageInstaller.abandonSession(id)
        } catch (_: Exception) {
            // O sistema já encerrou a sessão
        }
    }

    // ---- Trabalho em segundo plano ----

    private fun launch(context: Context, ask: Ask, done: () -> Unit = {}) {
        val app = context.applicationContext
        val queued = if (ask == Ask.INSTALL) installQueued else routineQueued
        if (!queued.compareAndSet(false, true)) {
            done()
            return
        }
        worker.execute {
            val lock = app.getSystemService(PowerManager::class.java)
                ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NexoPokeBot::Update")
            val byPerson = ask == Ask.CHECK || ask == Ask.INSTALL
            try {
                lock?.acquire(WAKE_LIMIT_MS)
                if (byPerson) note = ""
                work(app, ask)
            } catch (e: Exception) {
                Log.w(TAG, "atualização não concluída: ${e.javaClass.simpleName}")
                if (byPerson) {
                    note = (e as? UpdateException)?.message
                        ?: "Não deu para atualizar agora. Confira a internet e tente de novo."
                }
            } finally {
                phase = Phase.IDLE
                queued.set(false)
                try { if (lock?.isHeld == true) lock.release() } catch (_: Exception) {}
                notifyScreen()
                done()
            }
        }
    }

    private fun work(app: Context, ask: Ask) {
        val p = prefs(app)
        val auto = isAuto(p)
        val checkDue = UpdateRules.isDue(System.currentTimeMillis(), p.getLong(KEY_NEXT_CHECK, 0L))
        if (ask == Ask.CHECK || (ask == Ask.AUTO && auto && checkDue)) check(app, p, ask == Ask.CHECK)

        val release = pending(app)
        cleanup(app, release)
        if (release == null) return
        val byPerson = ask == Ask.INSTALL
        if (!byPerson && !auto) return
        if (blockText(p, release) != null) {
            noticeOnce(app, p, release, "blocked", R.string.update_blocked)
            return
        }

        val apk = readyApk(app, release) ?: obtain(app, p, release, ask) ?: return
        if (byPerson) {
            install(app, p, release, apk)
            return
        }
        if (sessionActive(p)) return
        val step = UpdateRules.stepWhenReady(
            screen != null,
            NexoFarmService.isRunning(app),
            canBeSilent(app),
            p.getInt(KEY_SILENT_TRIES, 0)
        )
        when (step) {
            UpdateRules.Step.OFFER -> Unit // a tela pergunta quando receber o aviso de fim
            UpdateRules.Step.WAIT_FARM -> noticeOnce(app, p, release, "farm", R.string.update_waiting_farm)
            UpdateRules.Step.NOTIFY -> noticeOnce(app, p, release, "ready", R.string.update_ready)
            UpdateRules.Step.SILENT -> {
                val now = System.currentTimeMillis()
                if (!UpdateRules.isDue(now, p.getLong(KEY_NEXT_SILENT, 0L))) return
                p.edit()
                    .putInt(KEY_SILENT_TRIES, p.getInt(KEY_SILENT_TRIES, 0) + 1)
                    .putLong(KEY_NEXT_SILENT, now + UpdateRules.CHECK_EVERY_MS)
                    .apply()
                install(app, p, release, apk)
            }
        }
    }

    /** Baixa e confere, respeitando prazos e a escolha do Wi-Fi. null: ficou para depois ou não serve. */
    private fun obtain(app: Context, p: SharedPreferences, release: UpdateRules.Release, ask: Ask): File? {
        if (ask == Ask.READY) return null
        if (ask != Ask.INSTALL) {
            if (!RemoteAccess.hasInternet(app)) return null
            if (p.getBoolean(KEY_WIFI_ONLY, true) && !onWifi(app)) {
                noticeOnce(app, p, release, "available", R.string.update_available)
                return null
            }
            if (!UpdateRules.isDue(System.currentTimeMillis(), p.getLong(KEY_NEXT_DOWNLOAD, 0L))) return null
        }
        val apk = try {
            download(app, release).also { inspect(app, it, release) }
        } catch (e: Exception) {
            val fails = p.getInt(KEY_DOWNLOAD_FAILS, 0) + 1
            p.edit()
                .putInt(KEY_DOWNLOAD_FAILS, fails)
                .putLong(KEY_NEXT_DOWNLOAD, System.currentTimeMillis() + UpdateRules.retryDelayMs(fails))
                .apply()
            throw e
        }
        p.edit().remove(KEY_DOWNLOAD_FAILS).remove(KEY_NEXT_DOWNLOAD).apply()
        if (blockText(p, release) != null) {
            noticeOnce(app, p, release, "blocked", R.string.update_blocked)
            return null
        }
        return apk
    }

    // ---- Procura ----

    private fun check(app: Context, p: SharedPreferences, byPerson: Boolean) {
        if (!RemoteAccess.hasInternet(app)) {
            if (byPerson) note = "O celular está sem internet."
            return
        }
        phase = Phase.CHECKING
        notifyScreen()
        val now = System.currentTimeMillis()
        try {
            fetchRelease(p)
            p.edit()
                .remove(KEY_CHECK_FAILS)
                .putLong(KEY_CHECKED_AT, now)
                .putLong(KEY_NEXT_CHECK, now + UpdateRules.CHECK_EVERY_MS)
                .apply()
        } catch (e: Exception) {
            Log.w(TAG, "procura falhou: ${e.javaClass.simpleName}")
            val fails = p.getInt(KEY_CHECK_FAILS, 0) + 1
            p.edit()
                .putInt(KEY_CHECK_FAILS, fails)
                .putLong(KEY_NEXT_CHECK, now + UpdateRules.retryDelayMs(fails))
                .apply()
            if (byPerson) note = "Não deu para falar com o GitHub agora. Tente de novo mais tarde."
        } finally {
            phase = Phase.IDLE
        }
    }

    private fun fetchRelease(p: SharedPreferences) {
        val conn = URL(UpdateRules.API_URL).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 15_000
            conn.readTimeout = 20_000
            conn.useCaches = false
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "application/vnd.github+json")
            conn.setRequestProperty("User-Agent", USER_AGENT)
            p.getString(KEY_ETAG, null)?.let { conn.setRequestProperty("If-None-Match", it) }
            val code = conn.responseCode
            if (code == HttpURLConnection.HTTP_NOT_MODIFIED) return
            if (code != HttpURLConnection.HTTP_OK) throw IOException("HTTP $code")
            val release = parseRelease(JSONObject(readText(conn.inputStream)))
            val editor = p.edit().putString(KEY_ETAG, conn.getHeaderField("ETag"))
            if (release == null) {
                editor.remove(KEY_CODE).remove(KEY_TAG).remove(KEY_SIZE).remove(KEY_SHA)
            } else {
                if (release.sha256 != p.getString(KEY_SHA, "")) {
                    editor.remove(KEY_DOWNLOAD_FAILS).remove(KEY_NEXT_DOWNLOAD)
                        .remove(KEY_SILENT_TRIES).remove(KEY_NEXT_SILENT)
                }
                editor.putLong(KEY_CODE, release.code)
                    .putString(KEY_TAG, release.tag)
                    .putLong(KEY_SIZE, release.size)
                    .putString(KEY_SHA, release.sha256)
            }
            editor.apply()
        } finally {
            conn.disconnect()
        }
    }

    private fun readText(stream: InputStream): String = stream.use { input ->
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            out.write(buffer, 0, read)
            if (out.size() > MAX_JSON_BYTES) throw IOException("resposta grande demais")
        }
        String(out.toByteArray(), Charsets.UTF_8)
    }

    /** null quando a Release não traz um APK do repositório certo. */
    private fun parseRelease(json: JSONObject): UpdateRules.Release? {
        if (json.optBoolean("draft") || json.optBoolean("prerelease")) return null
        val tag = json.optString("tag_name", "").trim()
        val code = UpdateRules.versionCodeOf(tag)
        val assets = json.optJSONArray("assets")
        if (code <= 0L || assets == null) return null
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            if (asset.optString("name", "") != UpdateRules.ASSET_NAME) continue
            val size = asset.optLong("size", 0L)
            val release = UpdateRules.Release(code, tag, size, UpdateRules.digestOf(asset.optString("digest", "")))
            val url = asset.optString("browser_download_url", "")
            if (size <= 0L || size > UpdateRules.MAX_APK_BYTES) return null
            return if (url.equals(release.downloadUrl, ignoreCase = true)) release else null
        }
        return null
    }

    /** Versão mais nova que a instalada, segundo a última procura. */
    private fun pending(context: Context): UpdateRules.Release? {
        val p = prefs(context)
        val code = p.getLong(KEY_CODE, 0L)
        val tag = p.getString(KEY_TAG, null) ?: return null
        if (code <= PackageInfoCompat.getLongVersionCode(installedInfo(context))) return null
        return UpdateRules.Release(code, tag, p.getLong(KEY_SIZE, 0L), p.getString(KEY_SHA, null).orEmpty())
    }

    /** Por que esta versão não pode ser instalada por aqui, ou null. */
    private fun blockText(p: SharedPreferences, release: UpdateRules.Release): String? = when {
        release.sha256.isEmpty() ->
            "A versão ${release.version} saiu, mas o app não tem como conferir o arquivo. Baixe pela página da versão."
        release.sha256 == p.getString(KEY_OTHER_KEY, null) ->
            "A versão ${release.version} tem outra assinatura: desinstale o app e instale de novo uma única vez, pela página da versão. " +
                "Se você farma neste celular, devolva as contas ao PC antes, porque desinstalar apaga os dados do app."
        else -> null
    }

    // ---- Arquivo ----

    private fun updatesDir(context: Context): File = File(context.cacheDir, "updates")

    private fun baseName(release: UpdateRules.Release): String = "nexo-${release.code}-${release.sha256.take(12)}"

    private fun readyApk(context: Context, release: UpdateRules.Release): File? =
        File(updatesDir(context), "${baseName(release)}.apk").takeIf { it.length() == release.size }

    private fun cleanup(context: Context, keep: UpdateRules.Release?) {
        val files = updatesDir(context).listFiles() ?: return
        for (file in files) {
            if (keep == null || !file.name.startsWith(baseName(keep))) file.delete()
        }
    }

    private fun download(app: Context, release: UpdateRules.Release): File {
        val dir = updatesDir(app)
        dir.mkdirs()
        val part = File(dir, "${baseName(release)}.part")
        val apk = File(dir, "${baseName(release)}.apk")
        if (part.length() > release.size) part.delete()
        // O arquivo, a cópia que o instalador guarda e as bibliotecas extraídas
        if (dir.usableSpace < release.size * 4 - part.length()) {
            throw UpdateException("Falta espaço no celular: a atualização precisa de ${megabytes(release.size * 4)} MB livres.")
        }
        progress = 0
        phase = Phase.DOWNLOADING
        notifyScreen()
        if (part.length() < release.size) fetchApk(release, part)
        if (part.length() != release.size) throw IOException("download incompleto")
        if (sha256Of(part) != release.sha256) {
            part.delete()
            throw UpdateException("O arquivo baixado não confere com o da versão. Tente de novo mais tarde.")
        }
        if (!part.renameTo(apk)) throw IOException("não renomeou")
        return apk
    }

    /** Continua de onde parou. Os redirecionamentos são seguidos à mão para conferir cada endereço. */
    private fun fetchApk(release: UpdateRules.Release, part: File) {
        var address = release.downloadUrl
        repeat(MAX_REDIRECTS + 1) {
            if (!UpdateRules.isDownloadUrl(address)) throw UpdateException("O download saiu do GitHub e foi cancelado.")
            val url = URL(address)
            val conn = url.openConnection() as HttpURLConnection
            try {
                conn.connectTimeout = 15_000
                conn.readTimeout = 30_000
                conn.useCaches = false
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("User-Agent", USER_AGENT)
                conn.setRequestProperty("Accept-Encoding", "identity")
                val have = part.length()
                if (have > 0L) conn.setRequestProperty("Range", "bytes=$have-")
                val code = conn.responseCode
                if (code in 301..303 || code == 307 || code == 308) {
                    val next = conn.getHeaderField("Location") ?: throw IOException("redirecionamento vazio")
                    address = URL(url, next).toString()
                    return@repeat
                }
                val resumed = code == HttpURLConnection.HTTP_PARTIAL &&
                    conn.getHeaderField("Content-Range").orEmpty().startsWith("bytes $have-")
                if (code != HttpURLConnection.HTTP_OK && !resumed) throw IOException("HTTP $code")
                saveBody(conn.inputStream, part, resumed, release.size)
                return
            } finally {
                conn.disconnect()
            }
        }
        throw IOException("redirecionamentos demais")
    }

    private fun saveBody(stream: InputStream, part: File, append: Boolean, limit: Long) {
        var total = if (append) part.length() else 0L
        stream.use { input ->
            FileOutputStream(part, append).use { out ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    total += read
                    if (total > limit) throw IOException("arquivo maior que o anunciado")
                    out.write(buffer, 0, read)
                    val percent = (total * 100 / limit).toInt()
                    if (percent != progress) {
                        progress = percent
                        notifyScreen()
                    }
                }
            }
        }
    }

    // ---- Conferência do pacote ----

    @Suppress("DEPRECATION")
    private fun signatureFlags(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            // O Android 9 só lê a assinatura de um arquivo quando a opção antiga também é pedida
            PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
        } else {
            PackageManager.GET_SIGNATURES
        }

    private fun installedInfo(context: Context, flags: Int = 0): PackageInfo =
        context.packageManager.getPackageInfo(context.packageName, flags)

    @Suppress("DEPRECATION")
    private fun signersOf(info: PackageInfo): Set<String> {
        val current = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners else null
        val signers = if (current != null && current.isNotEmpty()) current else info.signatures
        val found = mutableSetOf<String>()
        signers?.forEach { found.add(hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray()))) }
        return found
    }

    /** Pacote errado apaga o arquivo e lança. Só a assinatura diferente fica anotada, para explicar na tela. */
    private fun inspect(app: Context, apk: File, release: UpdateRules.Release) {
        val flags = signatureFlags()
        val installed = installedInfo(app, flags)
        val fresh = app.packageManager.getPackageArchiveInfo(apk.absolutePath, flags)
        val code = if (fresh == null) 0L else PackageInfoCompat.getLongVersionCode(fresh)
        val expected = fresh != null &&
            fresh.packageName == app.packageName &&
            code == release.code &&
            code > PackageInfoCompat.getLongVersionCode(installed)
        val freshSigners = if (fresh == null) emptySet<String>() else signersOf(fresh)
        if (!expected || freshSigners.isEmpty()) {
            apk.delete()
            throw UpdateException("O arquivo baixado não é a versão esperada do app. Baixe pela página da versão.")
        }
        if (freshSigners != signersOf(installed)) {
            apk.delete()
            prefs(app).edit().putString(KEY_OTHER_KEY, release.sha256).apply()
        }
    }

    // ---- Instalação ----

    private fun install(app: Context, p: SharedPreferences, release: UpdateRules.Release, apk: File) {
        phase = Phase.INSTALLING
        notifyScreen()
        inspect(app, apk, release)
        if (blockText(p, release) != null) return

        val installer = app.packageManager.packageInstaller
        // Primeiro esquece a sessão antiga: a resposta do abandono dela não pode parecer a da nova
        p.edit().remove(KEY_SESSION).remove(KEY_SESSION_AT).commit()
        for (old in installer.mySessions) {
            try { installer.abandonSession(old.sessionId) } catch (_: Exception) {}
        }

        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(app.packageName)
        params.setSize(release.size)
        params.setInstallReason(PackageManager.INSTALL_REASON_USER)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                val digest = MessageDigest.getInstance("SHA-256")
                session.openWrite("nexo.apk", 0L, release.size).use { out ->
                    apk.inputStream().use { input ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            digest.update(buffer, 0, read)
                            out.write(buffer, 0, read)
                        }
                    }
                    session.fsync(out)
                }
                if (hex(digest.digest()) != release.sha256) {
                    apk.delete()
                    throw UpdateException("O arquivo da atualização mudou no celular. Tente de novo.")
                }
                // commit() e não apply(): o sistema encerra este processo no meio da troca
                p.edit()
                    .putInt(KEY_SESSION, id)
                    .putLong(KEY_SESSION_AT, System.currentTimeMillis())
                    .putBoolean(KEY_RESUME_FARM, NexoFarmService.isRunning(app))
                    .commit()
                session.commit(statusIntent(app, id).intentSender)
            }
        } catch (e: Exception) {
            endSession(app, p, id)
            throw e
        }
    }

    /** Mutável porque é o sistema que escreve o resultado nele; o destino é fixo e não exportado. */
    private fun statusIntent(app: Context, id: Int): PendingIntent {
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(
            app,
            id,
            Intent(app, UpdateReceiver::class.java).setAction(ACTION_STATUS),
            PendingIntent.FLAG_UPDATE_CURRENT or mutable
        )
    }

    /** Já entregue ao Android, esperando a troca ou a confirmação da pessoa. */
    private fun sessionActive(p: SharedPreferences): Boolean {
        if (!p.contains(KEY_SESSION)) return false
        val age = System.currentTimeMillis() - p.getLong(KEY_SESSION_AT, 0L)
        return age >= 0L && age < CONFIRM_WAIT_MS
    }

    // ---- Apoio ----

    private fun noticeOnce(app: Context, p: SharedPreferences, release: UpdateRules.Release, kind: String, textRes: Int) {
        val key = "${release.code}:$kind"
        // Com o app aberto, a própria tela conta a novidade
        if (screen != null || p.getString(KEY_NOTICED, null) == key) return
        p.edit().putString(KEY_NOTICED, key).apply()
        Notifications.appUpdate(app, release.version, textRes)
    }

    private fun onWifi(context: Context): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    private fun notifyScreen() {
        ui.post { screen?.onUpdateChanged() }
    }

    private fun sha256Of(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return hex(digest.digest())
    }

    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(Locale.ROOT, it) }

    private fun megabytes(bytes: Long): Long = (bytes + 1024 * 1024 - 1) / (1024 * 1024)

    private fun formatDate(ms: Long): String =
        DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT, Locale("pt", "BR")).format(Date(ms))
}

/** Recebe a resposta do instalador do Android e o aviso de que o farm deste celular parou. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            AppUpdater.ACTION_STATUS -> AppUpdater.onInstallStatus(context, intent)
            AppUpdater.ACTION_FARM_STOPPED -> {
                val result = goAsync()
                AppUpdater.onFarmStopped(context) { result.finish() }
            }
        }
    }
}
