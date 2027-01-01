package com.nexopokebot.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    companion object {
        const val PREFS_NAME = "nexo_mobile_prefs"
        const val KEY_ORIGIN = "origin"
        const val KEY_PAIR_CODE = "pair_code"
        const val KEY_PUSH_TOPIC = "push_topic"
        const val KEY_NTFY_SERVER = "ntfy_server"
        const val DEFAULT_LOCAL_HUB = "http://127.0.0.1:17899/"
        const val ACTION_UPDATES = "com.nexopokebot.mobile.UPDATES"
        private const val KEY_BATTERY_ASKED = "battery_asked"
        private const val KEY_UI_STATE = "ui_state"
        private const val MAX_UI_STATE_CHARS = 8_000
        private const val REQ_PERMISSIONS = 1001
        private const val NATIVE_PAGE_URL = "https://nexo.local/"
        private const val BUSY_RETRY_MS = 8_000L
        private const val APP_BACKGROUND = 0xFF050607.toInt()
    }

    private enum class Screen { NONE, HUB, ONBOARDING, OFFLINE, STARTING, UPDATES }

    /** Resultado da procura pelo PC: um endereço para abrir ou o motivo de não haver nenhum. */
    private class Target(val origin: String?, val reason: RemoteAccess.Reason?)

    private lateinit var prefs: SharedPreferences
    private lateinit var webView: WebView
    private var pairDialog: AlertDialog? = null
    private var batteryDialog: AlertDialog? = null
    private var updateDialog: AlertDialog? = null
    private val ui = Handler(Looper.getMainLooper())
    private val connectExecutor = Executors.newCachedThreadPool()

    // Estado da tela: só a thread principal mexe
    private var screen = Screen.NONE
    private var hubOrigin = ""
    private var offlineReason: RemoteAccess.Reason? = null
    private var pendingPairCode: String? = null
    @Volatile
    private var connectSeq = 0
    private var started = false
    private var openedOnce = false
    private var lastNetwork: Network? = null
    private var updatesFromLocalHub = false

    private val backFromUpdates = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = closeUpdates()
    }

    /** Origem aberta depois de conferida; só ela recebe o token salvo. */
    @Volatile
    private var trustedOrigin = ""

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            ui.post {
                if (network == lastNetwork) return@post
                // Outra rede pode ter outro aparelho no IP do PC: vale de novo só depois de conferir
                if (lastNetwork != null) trustedOrigin = ""
                lastNetwork = network
                reconnectQuietly()
            }
        }

        override fun onLost(network: Network) {
            ui.post {
                if (network != lastNetwork) return@post
                lastNetwork = null
                trustedOrigin = ""
            }
        }
    }

    private val remoteUrlListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == RemoteAccess.PREF_URL || key == RemoteAccess.PREF_STATE) ui.post { reconnectQuietly() }
    }
    private val localStartProbeSeq = AtomicInteger(0)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

        Notifications.ensureChannels(this)
        requestRuntimePermissions()

        val root = FrameLayout(this)
        root.setBackgroundColor(APP_BACKGROUND)
        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(APP_BACKGROUND)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.scheme == "nexobot" && uri.host == "pair") {
                        handlePairUri(uri)
                        return true
                    }
                    if (!isAllowedHubUri(uri)) {
                        if (uri.scheme?.lowercase() in listOf("http", "https")) {
                            try {
                                startActivity(Intent(Intent.ACTION_VIEW, uri))
                            } catch (_: Exception) {
                                // No external handler available
                            }
                        }
                        return true
                    }
                    return false
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                    if (request?.isForMainFrame == true) onHubFailed(request.url)
                }

                override fun onReceivedHttpError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    errorResponse: WebResourceResponse?
                ) {
                    super.onReceivedHttpError(view, request, errorResponse)
                    // A Cloudflare responde 5xx com uma página própria quando o PC sumiu
                    if (request?.isForMainFrame == true && (errorResponse?.statusCode ?: 0) >= 500) {
                        onHubFailed(request.url)
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (screen != Screen.HUB) return
                    askBatteryExemptionOnce()
                    offerUpdate()
                }

                // Sem isto, quando o Android encerra a página para liberar memória o app inteiro cai, e os avisos param
                override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                    ui.post { if (!isDestroyed && !isFinishing) recreate() }
                    return true
                }
            }
            // O padrão recusa câmera e microfone, que o painel não usa, e mantém as caixas de confirmação da página
            webChromeClient = WebChromeClient()
            addJavascriptInterface(NexoAndroidBridge(), "NexoAndroid")
        }

        root.addView(webView)
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, backFromUpdates)

        // Tela recriada pelo Android: o link de conexão já foi tratado e o código dele só vale uma vez
        handleIntent(if (savedInstanceState == null) intent else null)
        NexoPushService.startIfConfigured(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val data = intent.data
        if (data != null && data.scheme == "nexobot" && data.host == "pair") {
            handlePairUri(data)
            return
        }
        if (intent.action == ACTION_UPDATES) {
            openUpdates()
            return
        }
        if (screen == Screen.NONE) connect()
    }

    override fun onStart() {
        super.onStart()
        started = true
        prefs.registerOnSharedPreferenceChangeListener(remoteUrlListener)
        try {
            getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(networkCallback)
        } catch (_: Exception) {
            // Sem aviso de troca de rede: a volta ao app e o botão de tentar de novo cobrem
        }
        if (openedOnce) reconnectQuietly()
        openedOnce = true
        AppUpdater.onScreenShown(this)
    }

    override fun onStop() {
        started = false
        AppUpdater.onScreenHidden(this)
        prefs.unregisterOnSharedPreferenceChangeListener(remoteUrlListener)
        try {
            getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(networkCallback)
        } catch (_: Exception) {
            // Não chegou a ser registrado
        }
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        localStartProbeSeq.incrementAndGet()
        connectSeq++
        ui.removeCallbacksAndMessages(null)
        connectExecutor.shutdownNow()
        pairDialog?.dismiss()
        pairDialog = null
        batteryDialog?.dismiss()
        batteryDialog = null
        updateDialog?.dismiss()
        updateDialog = null
        webView.removeJavascriptInterface("NexoAndroid")
        webView.destroy()
        super.onDestroy()
    }

    private fun handleIntent(intent: Intent?) {
        val data = intent?.data
        if (data != null && data.scheme == "nexobot" && data.host == "pair") {
            handlePairUri(data)
            return
        }
        if (intent?.action == ACTION_UPDATES) openUpdates() else connect()
    }

    private fun isValidHttpUrl(raw: String?, httpsOnly: Boolean = false): String? {
        val clean = raw?.trim()?.trimEnd('/') ?: return null
        if (clean.isEmpty() || clean.any { it.isWhitespace() }) return null
        val parsed = try { Uri.parse(clean) } catch (_: Exception) { return null }
        val scheme = parsed.scheme?.lowercase() ?: return null
        val allowedSchemes = if (httpsOnly) listOf("https") else listOf("http", "https")
        if (scheme !in allowedSchemes) return null
        if (!parsed.userInfo.isNullOrEmpty()) return null
        val host = parsed.host?.lowercase()?.takeIf { it.isNotBlank() } ?: return null
        val port = parsed.port
        if (port != -1 && port !in 1..65535) return null
        return if (port != -1) "$scheme://$host:$port" else "$scheme://$host"
    }

    private fun isAllowedHubUri(uri: Uri?): Boolean {
        if (uri == null) return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        if (scheme !in listOf("http", "https")) return false
        if (host == "127.0.0.1" || host == "localhost") return true
        val origin = originOf(uri)
        return origin.isNotEmpty() && (origin == lanOrigin() || origin == RemoteAccess.currentUrl(this))
    }

    /** Origem em formato único, com a porta padrão omitida, para comparar endereços por igualdade. */
    private fun originOf(uri: Uri?): String {
        val clean = isValidHttpUrl(uri?.toString()) ?: return ""
        return when {
            clean.startsWith("https://") -> clean.removeSuffix(":443")
            else -> clean.removeSuffix(":80")
        }
    }

    private fun isLoopback(origin: String): Boolean =
        Uri.parse(origin).host.let { it == "127.0.0.1" || it == "localhost" }

    /** Endereço do PC no Wi-Fi salvo no pareamento, ou ''. */
    private fun lanOrigin(): String {
        val saved = isValidHttpUrl(prefs.getString(KEY_ORIGIN, null)) ?: return ""
        return originOf(Uri.parse(saved))
    }

    private fun readCurrentWebViewUrl(): String? {
        if (isDestroyed || isFinishing || !::webView.isInitialized) return null
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return try {
                webView.url
            } catch (_: Exception) {
                null
            }
        }
        val latch = CountDownLatch(1)
        var currentUrl: String? = null
        return try {
            runOnUiThread {
                try {
                    if (!isDestroyed && !isFinishing) {
                        currentUrl = webView.url
                    }
                } catch (_: Exception) {
                    currentUrl = null
                } finally {
                    latch.countDown()
                }
            }
            if (latch.await(500, TimeUnit.MILLISECONDS)) currentUrl else null
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun readCurrentWebViewUri(): Uri? {
        val raw = readCurrentWebViewUrl() ?: return null
        return try {
            Uri.parse(raw)
        } catch (_: Exception) {
            null
        }
    }

    private fun isTrustedLocalOnboardingUri(uri: Uri?): Boolean {
        return uri != null &&
            uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals("nexo.local", ignoreCase = true)
    }

    private fun isBridgeCallerAllowed(): Boolean = isAllowedHubUri(readCurrentWebViewUri())

    private fun isBridgeCallerAllowedOrOnboarding(): Boolean {
        val currentUri = readCurrentWebViewUri()
        return isAllowedHubUri(currentUri) || isTrustedLocalOnboardingUri(currentUri)
    }

    private fun handlePairUri(uri: Uri) {
        val origin = isValidHttpUrl(uri.getQueryParameter("origin"))
        if (origin == null) {
            if (screen == Screen.NONE) connect()
            return
        }
        if (isCloudflareHost(origin)) {
            pairDialog?.dismiss()
            pairDialog = AlertDialog.Builder(this)
                .setTitle("Conecte no Wi-Fi primeiro")
                .setMessage("A primeira conexão do app precisa ser feita em casa, no mesmo Wi-Fi do PC. Depois disso ele abre o painel de qualquer lugar.")
                .setPositiveButton("Entendi", null)
                .setOnDismissListener { if (screen == Screen.NONE) connect() }
                .show()
            return
        }
        val pairCode = uri.getQueryParameter("pairCode")?.trim()?.takeIf { it.isNotEmpty() }
            ?: uri.getQueryParameter("pair")?.trim()?.takeIf { it.isNotEmpty() }
        val pushTopic = uri.getQueryParameter("pushTopic")?.trim()
            ?.takeIf { Regex("^[A-Za-z0-9_-]{12,128}$").matches(it) }
        val rawNtfy = uri.getQueryParameter("ntfyServer")
        val ntfyServer = isValidHttpUrl(rawNtfy, httpsOnly = true)

        val summary = buildString {
            append("Conectar a este PC?\n")
            append(origin)
            if (ntfyServer != null) {
                append("\n\nServidor dos avisos:\n")
                append(ntfyServer)
            }
            append("\n\nVocê passa a controlar o farm por aqui e a receber os avisos do PC, inclusive no 4G/5G.")
        }

        pairDialog?.dismiss()
        pairDialog = AlertDialog.Builder(this)
            .setTitle("Conectar ao Nexo PokeBot")
            .setMessage(summary)
            .setPositiveButton("Conectar") { _, _ ->
                prefs.edit().apply {
                    putString(KEY_ORIGIN, origin)
                    remove(KEY_PAIR_CODE)
                    if (pushTopic != null) putString(KEY_PUSH_TOPIC, pushTopic)
                    if (ntfyServer != null) putString(KEY_NTFY_SERVER, ntfyServer)
                    else if (rawNtfy == null) remove(KEY_NTFY_SERVER)
                    apply()
                }
                startNewPairing(pairCode)
            }
            .setNegativeButton("Cancelar") { _, _ ->
                if (screen == Screen.NONE) connect()
            }
            .setOnCancelListener {
                if (screen == Screen.NONE) connect()
            }
            .show()
    }

    private fun isCloudflareHost(origin: String): Boolean {
        val host = Uri.parse(origin).host.orEmpty()
        return host == "trycloudflare.com" || host.endsWith(".trycloudflare.com")
    }

    private fun startNewPairing(pairCode: String?) {
        RemoteAccess.clear(this)
        pendingPairCode = pairCode
        showScreen(Screen.NONE)
        NexoPushService.startIfConfigured(this)
        connect()
    }

    // ---- Escolha do caminho até o PC ----

    /**
     * Procura o PC no Wi-Fi e, se ele não estiver lá, pela internet. `quiet` é a checagem automática (volta ao
     * app, troca de rede, endereço novo): não recarrega um painel que continua valendo nem o troca por uma tela de erro.
     */
    private fun connect(quiet: Boolean = false) {
        if (isDestroyed || isFinishing) return
        val origin = lanOrigin()
        if (origin.isEmpty()) {
            if (screen != Screen.HUB) loadOnboardingPage()
            return
        }
        val seq = ++connectSeq
        if (screen == Screen.NONE) {
            ui.postDelayed({
                if (seq == connectSeq && screen == Screen.NONE) showNativePage(NativePages.searching(), Screen.NONE)
            }, 600L)
        }
        try {
            connectExecutor.execute {
                val target = findTarget(origin)
                ui.post { if (seq == connectSeq && !isDestroyed && !isFinishing) openTarget(target, quiet) }
            }
        } catch (_: Exception) {
            // Tela sendo fechada
        }
    }

    private fun reconnectQuietly() {
        if (!started) return
        when (screen) {
            Screen.OFFLINE -> if (offlineReason != null) connect(quiet = true)
            // Quem abriu o farm deste celular fica nele até escolher sair
            Screen.HUB -> if (!isLoopback(hubOrigin)) connect(quiet = true)
            else -> Unit
        }
    }

    private fun findTarget(origin: String): Target {
        if (isLoopback(origin)) return Target(origin, null)
        val lan = RemoteAccess.probeLan(this, origin)
        if (lan == RemoteAccess.Lan.OK) return Target(origin, null)
        val remote = RemoteAccess.findRemote(this)
        if (remote.url != null) return Target(remote.url, null)
        if (NexoFarmService.hasPackagedRuntime(this) && probeLocalDaemon()) {
            return Target(DEFAULT_LOCAL_HUB.trimEnd('/'), null)
        }
        // Há um Nexo PokeBot nesse endereço, mas com outra chave: código novo no PC ou outro PC
        val reason = if (lan == RemoteAccess.Lan.STRANGER && remote.reason != RemoteAccess.Reason.NO_INTERNET) {
            RemoteAccess.Reason.RECONNECT
        } else {
            remote.reason
        }
        return Target(null, reason ?: RemoteAccess.Reason.PC_DOWN)
    }

    private fun openTarget(target: Target, quiet: Boolean) {
        val origin = target.origin
        if (origin == null) {
            if (quiet && screen == Screen.HUB) return
            showOffline(target.reason ?: RemoteAccess.Reason.PC_DOWN)
            return
        }
        if (!quiet || screen != Screen.HUB) {
            loadHub(origin)
            return
        }
        if (origin == hubOrigin) {
            trustedOrigin = origin
            return
        }
        // O farm deste celular só substitui o painel do PC quando a pessoa pede
        if (isLoopback(origin)) return
        val seq = connectSeq
        webView.evaluateJavascript("!!(window.nexoIsBusy && window.nexoIsBusy())") { busy ->
            if (seq != connectSeq || isDestroyed || isFinishing) return@evaluateJavascript
            if (busy == "true") {
                ui.postDelayed({ if (seq == connectSeq) reconnectQuietly() }, BUSY_RETRY_MS)
            } else {
                loadHub(origin)
            }
        }
    }

    private fun loadHub(origin: String) {
        val pairCode = pendingPairCode.takeIf { origin == lanOrigin() }
        if (pairCode != null) pendingPairCode = null
        val url = Uri.parse("$origin/").buildUpon()
            .apply { if (!pairCode.isNullOrEmpty()) appendQueryParameter("pair", pairCode) }
            .build()
            .toString()
        connectSeq++
        showScreen(Screen.HUB)
        hubOrigin = origin
        trustedOrigin = origin
        webView.loadUrl(url)
    }

    private fun loadLocalHub() = loadHub(DEFAULT_LOCAL_HUB.trimEnd('/'))

    private fun onHubFailed(url: Uri?) {
        // Falha atrasada de uma página que já foi trocada
        if (screen != Screen.HUB || originOf(url) != hubOrigin) return
        if (isLoopback(hubOrigin)) showLocalOffline() else showOffline(RemoteAccess.likelyReason(this))
    }

    private fun showNativePage(html: String, next: Screen) {
        showScreen(next)
        hubOrigin = ""
        trustedOrigin = ""
        // O último parâmetro faz webView.url valer o endereço da tela; sem ele a ponte recusaria os botões
        webView.loadDataWithBaseURL(NATIVE_PAGE_URL, html, "text/html", "UTF-8", NATIVE_PAGE_URL)
    }

    private fun showScreen(next: Screen) {
        screen = next
        backFromUpdates.isEnabled = next == Screen.UPDATES
    }

    // ---- Atualização do app ----

    private fun openUpdates() {
        if (screen != Screen.UPDATES) updatesFromLocalHub = screen == Screen.HUB && isLoopback(hubOrigin)
        connectSeq++
        showNativePage(NativePages.updates(), Screen.UPDATES)
    }

    private fun closeUpdates() {
        showScreen(Screen.NONE)
        if (updatesFromLocalHub) loadLocalHub() else connect()
    }

    /** Chamada na thread da tela a cada mudança da atualização. */
    fun onUpdateChanged() {
        if (isDestroyed || isFinishing) return
        if (screen == Screen.UPDATES) {
            webView.evaluateJavascript("window.nexoUpdateChanged && window.nexoUpdateChanged()", null)
        } else {
            offerUpdate()
        }
    }

    /** Uma vez por versão, com ela já baixada e conferida. */
    private fun offerUpdate() {
        if (!started || screen == Screen.NONE || screen == Screen.UPDATES || screen == Screen.STARTING) return
        if (pairDialog?.isShowing == true || batteryDialog?.isShowing == true || updateDialog?.isShowing == true) return
        val version = AppUpdater.versionToOffer(this) ?: return
        AppUpdater.markOffered(this)
        val message = buildString {
            append("A atualização já foi baixada. O app fecha durante a troca, e depois é só abrir de novo.")
            if (NexoFarmService.isRunning(this@MainActivity)) {
                append("\n\nO farm neste celular pausa durante a troca e volta sozinho.")
            }
            append("\n\n")
            append(
                if (AppUpdater.canBeSilent(this@MainActivity)) {
                    "Se deixar para depois, ela entra sozinha com o app fora da tela e o farm deste celular parado."
                } else {
                    "Para atualizar depois, segure o dedo no ícone do app e toque em Atualizações."
                }
            )
        }
        updateDialog = AlertDialog.Builder(this)
            .setTitle("Versão $version pronta")
            .setMessage(message)
            .setPositiveButton("Atualizar agora") { _, _ ->
                openUpdates()
                AppUpdater.installNow(this)
            }
            .setNegativeButton("Depois", null)
            .show()
    }

    private fun showOffline(reason: RemoteAccess.Reason) {
        if (screen == Screen.OFFLINE && offlineReason == reason) {
            webView.evaluateJavascript("window.nexoRetryDone && window.nexoRetryDone()", null)
            return
        }
        offlineReason = reason
        showNativePage(
            NativePages.offline(reason, lanOrigin(), NexoFarmService.hasPackagedRuntime(this)),
            Screen.OFFLINE
        )
    }

    private fun showLocalOffline() {
        if (screen == Screen.OFFLINE && offlineReason == null) {
            webView.evaluateJavascript("window.nexoRetryDone && window.nexoRetryDone()", null)
            return
        }
        offlineReason = null
        showNativePage(
            NativePages.localOffline(readLastLocalFarmError(), NexoFarmService.hasPackagedRuntime(this)),
            Screen.OFFLINE
        )
    }

    private fun retryLocal() {
        val seq = ++connectSeq
        Thread {
            val ready = probeLocalDaemon()
            ui.post {
                if (seq != connectSeq || isDestroyed || isFinishing) return@post
                if (ready) loadLocalHub() else showLocalOffline()
            }
        }.start()
    }

    private fun probeLocalDaemon(): Boolean {
        return try {
            Socket().use { s ->
                s.connect(
                    InetSocketAddress(NexoFarmService.NODE_HOST, NexoFarmService.NODE_PORT),
                    400
                )
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun loadOnboardingPage() {
        connectSeq++
        showNativePage(NativePages.onboarding(), Screen.ONBOARDING)
    }

    private fun readLastLocalFarmError(): String {
        return try {
            val file = File(File(filesDir, "nexo-data"), NexoFarmService.LAST_ERROR_FILE)
            if (!file.exists()) return ""
            val raw = file.readText(Charsets.UTF_8).trim()
            if (raw.isEmpty()) return ""
            val obj = JSONObject(raw)
            obj.optString("message", raw).trim()
        } catch (_: Exception) {
            ""
        }
    }

    private fun requestRuntimePermissions() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), REQ_PERMISSIONS)
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestBatteryExemption() {
        val pm = getSystemService(PowerManager::class.java)
        if (pm != null && !pm.isIgnoringBatteryOptimizations(packageName)) {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            try {
                startActivity(intent)
            } catch (_: Exception) {
                // Device lacks battery optimization settings activity
            }
        }
    }

    private fun isBatteryExempt(): Boolean =
        getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(packageName) == true

    /** Pergunta uma vez só, com o painel já aberto. Depois o pedido fica na aba Celular do painel. */
    private fun askBatteryExemptionOnce() {
        if (!started || pairDialog?.isShowing == true || batteryDialog?.isShowing == true) return
        if (prefs.getBoolean(KEY_BATTERY_ASKED, false) || prefs.getString(KEY_PUSH_TOPIC, null).isNullOrEmpty()) return
        if (isBatteryExempt()) return
        prefs.edit().putBoolean(KEY_BATTERY_ASKED, true).apply()
        batteryDialog = AlertDialog.Builder(this)
            .setTitle("Receber avisos com a tela apagada")
            .setMessage("O Android pode pausar o app para poupar bateria, e os avisos do PC chegam atrasados. Deixe o Nexo PokeBot funcionar em segundo plano para recebê-los na hora.")
            .setPositiveButton("Permitir") { _, _ -> requestBatteryExemption() }
            .setNegativeButton("Agora não", null)
            .show()
    }

    inner class NexoAndroidBridge {
        @JavascriptInterface
        fun getPushTopic(): String {
            if (!isBridgeCallerAllowed()) return ""
            return prefs.getString(KEY_PUSH_TOPIC, "") ?: ""
        }

        @JavascriptInterface
        fun setPushTopic(topicRaw: String) {
            val clean = topicRaw.trim()
            if (!Regex("^[A-Za-z0-9_-]{12,128}$").matches(clean)) return
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                if (!isBridgeCallerAllowed()) return@runOnUiThread
                prefs.edit().putString(KEY_PUSH_TOPIC, clean).apply()
                NexoPushService.startIfConfigured(this@MainActivity)
            }
        }

        @JavascriptInterface
        fun requestBatteryExemption() {
            if (!isBridgeCallerAllowed()) return
            runOnUiThread { this@MainActivity.requestBatteryExemption() }
        }

        @JavascriptInterface
        fun isBatteryExempt(): Boolean = this@MainActivity.isBatteryExempt()

        /** Recebe da página, aberta no Wi-Fi, o que o PC entregou para uso fora de casa. */
        @JavascriptInterface
        fun saveRemoteAccess(json: String): Boolean {
            if (json.length > 4_000) return false
            val caller = originOf(readCurrentWebViewUri())
            if (caller.isEmpty() || caller != lanOrigin() || caller != trustedOrigin || isLoopback(caller)) return false
            if (!RemoteAccess.save(this@MainActivity, json)) return false
            runOnUiThread { NexoPushService.startIfConfigured(this@MainActivity) }
            return true
        }

        @JavascriptInterface
        fun getHubToken(): String {
            val caller = originOf(readCurrentWebViewUri())
            if (caller.isEmpty() || caller != trustedOrigin || isLoopback(caller)) return ""
            if (caller != lanOrigin() && caller != RemoteAccess.currentUrl(this@MainActivity)) return ""
            return RemoteAccess.credentials(this@MainActivity)?.token.orEmpty()
        }

        @JavascriptInterface
        fun getConnectionMode(): String {
            val caller = originOf(readCurrentWebViewUri())
            return when {
                caller.isEmpty() -> ""
                isLoopback(caller) -> "local"
                caller == lanOrigin() -> "lan"
                caller == RemoteAccess.currentUrl(this@MainActivity) -> "remote"
                else -> ""
            }
        }

        /** Tema, aba e conta abertas: o navegador guarda isso por endereço, e aqui o endereço muda. */
        @JavascriptInterface
        fun setUiState(json: String) {
            if (json.length > MAX_UI_STATE_CHARS || !isBridgeCallerAllowed()) return
            prefs.edit().putString(KEY_UI_STATE, json).apply()
        }

        @JavascriptInterface
        fun getUiState(): String {
            if (!isBridgeCallerAllowed()) return ""
            return prefs.getString(KEY_UI_STATE, "") ?: ""
        }

        @JavascriptInterface
        fun startLocalFarm() {
            if (!isBridgeCallerAllowed()) return
            if (!NexoFarmService.hasPackagedRuntime(this@MainActivity)) return
            val intent = Intent(this@MainActivity, NexoFarmService::class.java)
            ContextCompat.startForegroundService(this@MainActivity, intent)
        }

        @JavascriptInterface
        fun stopLocalFarm() {
            if (!isBridgeCallerAllowed()) return
            stopService(Intent(this@MainActivity, NexoFarmService::class.java))
        }

        /** Probes the loopback daemon (separate :node process). Safe on the JS binder thread. */
        @JavascriptInterface
        fun isLocalFarmRunning(): Boolean = probeLocalDaemon()

        /** Quantas contas o farm deste celular está rodando; -1 quando não dá para saber. */
        @JavascriptInterface
        fun getLocalFarmAccounts(): Int {
            if (!isBridgeCallerAllowed()) return -1
            if (!probeLocalDaemon()) return 0
            var conn: HttpURLConnection? = null
            return try {
                conn = URL("http://${NexoFarmService.NODE_HOST}:${NexoFarmService.NODE_PORT}/api/info")
                    .openConnection() as HttpURLConnection
                conn.connectTimeout = 400
                conn.readTimeout = 1_500
                conn.useCaches = false
                if (conn.responseCode != HttpURLConnection.HTTP_OK) return -1
                val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                JSONObject(text).optInt("farmingAccounts", -1)
            } catch (_: Exception) {
                -1
            } finally {
                conn?.disconnect()
            }
        }

        @JavascriptInterface
        fun openLocalHub() {
            if (!isBridgeCallerAllowed()) return
            runOnUiThread { if (!isDestroyed && !isFinishing) loadLocalHub() }
        }

        @JavascriptInterface
        fun saveHandoffForLocalFarm(payloadJson: String): Boolean {
            if (!isBridgeCallerAllowed()) return false
            return try {
                val obj = JSONObject(payloadJson)
                val bundle = obj.optJSONObject("bundle") ?: return false
                val dataDir = File(filesDir, "nexo-data").apply { mkdirs() }
                File(dataDir, ".pokebot-pending-handoff.json").writeText(bundle.toString(), Charsets.UTF_8)
                val rawUrl = obj.optString("url", "")
                val cleanUrl = isValidHttpUrl(rawUrl)
                val token = obj.optString("token", "").trim()
                if (cleanUrl != null && token.isNotEmpty()) {
                    val peerObj = JSONObject()
                    peerObj.put("url", cleanUrl)
                    peerObj.put("token", token)
                    peerObj.put("pairedAt", System.currentTimeMillis())
                    File(dataDir, ".pokebot-mobile-peer.json").writeText(peerObj.toString(), Charsets.UTF_8)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun pairManual(originRaw: String): Boolean {
            if (!isBridgeCallerAllowedOrOnboarding()) return false
            val cleanOrigin = isValidHttpUrl(originRaw)?.takeIf { !isCloudflareHost(it) } ?: return false
            prefs.edit().apply {
                putString(KEY_ORIGIN, cleanOrigin)
                remove(KEY_PAIR_CODE)
                apply()
            }
            runOnUiThread { if (!isDestroyed && !isFinishing) startNewPairing(null) }
            return true
        }

        @JavascriptInterface
        fun getLastLocalFarmError(): String {
            if (!isBridgeCallerAllowed()) return ""
            return readLastLocalFarmError()
        }

        @JavascriptInterface
        fun hasLocalRuntime(): Boolean {
            return NexoFarmService.hasPackagedRuntime(this@MainActivity)
        }

        @JavascriptInterface
        fun retryLocalHub() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            runOnUiThread { if (started) retryLocal() }
        }

        @JavascriptInterface
        fun startLocalFarmOffline() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            if (!NexoFarmService.hasPackagedRuntime(this@MainActivity)) return
            val intent = Intent(this@MainActivity, NexoFarmService::class.java)
            ContextCompat.startForegroundService(this@MainActivity, intent)
            val seq = localStartProbeSeq.incrementAndGet()
            runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                connectSeq++
                showNativePage(NativePages.localStarting(), Screen.STARTING)
            }
            Thread {
                val deadline = System.currentTimeMillis() + 16_000L
                var ready = false
                while (System.currentTimeMillis() < deadline) {
                    if (isDestroyed || isFinishing || localStartProbeSeq.get() != seq) return@Thread
                    if (probeLocalDaemon()) {
                        ready = true
                        break
                    }
                    try {
                        Thread.sleep(350L)
                    } catch (_: InterruptedException) {
                        return@Thread
                    }
                }
                if (isDestroyed || isFinishing || localStartProbeSeq.get() != seq) return@Thread
                runOnUiThread {
                    if (isDestroyed || isFinishing || localStartProbeSeq.get() != seq) return@runOnUiThread
                    if (screen != Screen.STARTING) return@runOnUiThread
                    if (ready) {
                        loadLocalHub()
                    } else {
                        showLocalOffline()
                    }
                }
            }.start()
        }

        @JavascriptInterface
        fun openAppUpdates() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            runOnUiThread { if (!isDestroyed && !isFinishing) openUpdates() }
        }

        // Daqui até closeAppUpdates só a tela do próprio app chama: o painel vem do PC e não decide instalação

        @JavascriptInterface
        fun getUpdateState(): String =
            if (isTrustedLocalOnboardingUri(readCurrentWebViewUri())) AppUpdater.state(this@MainActivity) else ""

        @JavascriptInterface
        fun setAutoUpdate(on: Boolean) {
            if (!isTrustedLocalOnboardingUri(readCurrentWebViewUri())) return
            AppUpdater.setAuto(this@MainActivity, on)
            runOnUiThread { onUpdateChanged() }
        }

        @JavascriptInterface
        fun setUpdateWifiOnly(on: Boolean) {
            if (isTrustedLocalOnboardingUri(readCurrentWebViewUri())) AppUpdater.setWifiOnly(this@MainActivity, on)
        }

        @JavascriptInterface
        fun checkAppUpdate() {
            if (isTrustedLocalOnboardingUri(readCurrentWebViewUri())) AppUpdater.checkNow(this@MainActivity)
        }

        @JavascriptInterface
        fun installAppUpdate() {
            if (isTrustedLocalOnboardingUri(readCurrentWebViewUri())) AppUpdater.installNow(this@MainActivity)
        }

        @JavascriptInterface
        fun openReleasePage() {
            if (!isTrustedLocalOnboardingUri(readCurrentWebViewUri())) return
            val page = Uri.parse(AppUpdater.releasePage(this@MainActivity))
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, page))
                } catch (_: Exception) {
                    // Celular sem navegador
                }
            }
        }

        @JavascriptInterface
        fun closeAppUpdates() {
            if (!isTrustedLocalOnboardingUri(readCurrentWebViewUri())) return
            runOnUiThread { if (!isDestroyed && !isFinishing && screen == Screen.UPDATES) closeUpdates() }
        }

        @JavascriptInterface
        fun retryHub() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            runOnUiThread { if (started) connect() }
        }

        @JavascriptInterface
        fun openSetup() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            runOnUiThread { if (!isDestroyed && !isFinishing) loadOnboardingPage() }
        }
    }
}
