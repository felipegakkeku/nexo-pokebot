package com.nexopokebot.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.CountDownLatch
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
        const val CHANNEL_ALERTS = "nexo_push_alerts"
        const val CHANNEL_PUSH_SERVICE = "nexo_push_service"
        const val CHANNEL_FARM_SERVICE = "nexo_farm_service"
        private const val REQ_PERMISSIONS = 1001
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var webView: WebView
    private lateinit var batteryBtn: Button
    private var pairDialog: AlertDialog? = null
    private val localStartProbeSeq = AtomicInteger(0)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

        createNotificationChannels()
        requestRuntimePermissions()

        val root = FrameLayout(this)
        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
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
                    if (request?.isForMainFrame == true) {
                        val failingUrl = request.url?.toString().orEmpty()
                        val origin = isValidHttpUrl(failingUrl)
                            ?: isValidHttpUrl(prefs.getString(KEY_ORIGIN, null))
                            ?: DEFAULT_LOCAL_HUB
                        loadOfflinePage(origin)
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    val req = request ?: return
                    if (!isAllowedHubUri(req.origin)) {
                        req.deny()
                        return
                    }
                    val allowed = req.resources
                        ?.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                        ?.toTypedArray()
                    if (allowed != null && allowed.isNotEmpty()) {
                        req.grant(allowed)
                    } else {
                        req.deny()
                    }
                }
            }
            addJavascriptInterface(NexoAndroidBridge(), "NexoAndroid")
        }

        batteryBtn = Button(this).apply {
            text = getString(R.string.battery_exempt_btn)
            alpha = 0.88f
            setOnClickListener { requestBatteryExemption() }
        }
        val btnParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.END
            setMargins(24, 24, 24, 24)
        }

        root.addView(webView)
        root.addView(batteryBtn, btnParams)
        setContentView(root)

        updateBatteryButtonVisibility()
        handleIntent(intent)
        ensurePushServiceIfConfigured()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val data = intent.data
        if (data != null && data.scheme == "nexobot" && data.host == "pair") {
            handlePairUri(data)
            return
        }
        if (webView.url == null) {
            loadHubUrl()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        updateBatteryButtonVisibility()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        localStartProbeSeq.incrementAndGet()
        pairDialog?.dismiss()
        pairDialog = null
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
        loadHubUrl()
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
        val savedOrigin = prefs.getString(KEY_ORIGIN, null) ?: return false
        val savedUri = try { Uri.parse(savedOrigin) } catch (_: Exception) { return false }
        val savedHost = savedUri.host?.lowercase() ?: return false
        val savedScheme = savedUri.scheme?.lowercase() ?: return false
        val uriPort = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
        val savedPort = if (savedUri.port != -1) savedUri.port else if (savedScheme == "https") 443 else 80
        return scheme == savedScheme && host == savedHost && uriPort == savedPort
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
            if (webView.url == null) loadHubUrl()
            return
        }
        val pairCode = uri.getQueryParameter("pairCode")?.trim()?.takeIf { it.isNotEmpty() }
            ?: uri.getQueryParameter("pair")?.trim()?.takeIf { it.isNotEmpty() }
        val pushTopic = uri.getQueryParameter("pushTopic")?.trim()
            ?.takeIf { Regex("^[A-Za-z0-9_-]{12,128}$").matches(it) }
        val rawNtfy = uri.getQueryParameter("ntfyServer")
        val ntfyServer = isValidHttpUrl(rawNtfy, httpsOnly = true)

        val summary = buildString {
            append("Conectar ao servidor:\n")
            append(origin)
            if (ntfyServer != null) {
                append("\n\nServidor Push 4G/5G:\n")
                append(ntfyServer)
            }
            append("\n\nAo confirmar e aceitar as permissoes, voce ativa o controle remoto, alertas 4G/5G e a transferencia para farmar apenas pelo celular.")
        }

        pairDialog?.dismiss()
        pairDialog = AlertDialog.Builder(this)
            .setTitle("Parear Nexo PokeBot")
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
                ensurePushServiceIfConfigured()
                loadHubUrl(pairCode)
            }
            .setNegativeButton("Cancelar") { _, _ ->
                if (webView.url == null) loadHubUrl()
            }
            .setOnCancelListener {
                if (webView.url == null) loadHubUrl()
            }
            .show()
    }

    private fun loadHubUrl(oneTimePairCode: String? = null) {
        val origin = isValidHttpUrl(prefs.getString(KEY_ORIGIN, null))
        if (origin == null) {
            loadOnboardingPage()
            return
        }
        val baseUrl = "$origin/"
        val finalUrl = if (!oneTimePairCode.isNullOrEmpty()) {
            Uri.parse(baseUrl).buildUpon()
                .appendQueryParameter("pair", oneTimePairCode)
                .build()
                .toString()
        } else {
            baseUrl
        }
        webView.loadUrl(finalUrl)
    }

    private fun loadLocalHub() {
        webView.loadUrl(DEFAULT_LOCAL_HUB)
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

    private fun loadLocalStartingPage() {
        val html = """
            <!doctype html>
            <html lang="pt-BR">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
              <style>
                :root{color-scheme:dark;--bg:#050607;--card:#121418;--line:#232732;--txt:#f3f4f6;--muted:#9ca3af;--pri:#38bdf8;}
                *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
                body{margin:0;padding:calc(28px + env(safe-area-inset-top,0px)) 16px calc(76px + env(safe-area-inset-bottom,0px));font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;background:radial-gradient(circle at 50% 0%,rgba(56,189,248,.12),transparent 55%),var(--bg);color:var(--txt);line-height:1.45}
                .wrap{max-width:460px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
                .card{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--pri);border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:11px;box-shadow:0 14px 36px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.05)}
                .badge{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:rgba(56,189,248,.14);border:1px solid rgba(56,189,248,.4);color:#7dd3fc;width:fit-content}
                h1{margin:0;font-size:1.15rem;font-weight:800;letter-spacing:-.2px}
                p{margin:0;font-size:.86rem;color:var(--muted)}
                .spinner{width:28px;height:28px;border:3px solid rgba(56,189,248,.22);border-top-color:var(--pri);border-radius:50%;animation:spin .85s linear infinite}
                @keyframes spin{to{transform:rotate(360deg)}}
              </style>
            </head>
            <body>
              <div class="wrap">
                <div class="card">
                  <span class="badge">MOTOR LOCAL</span>
                  <div class="spinner" aria-hidden="true"></div>
                  <h1>Iniciando motor local...</h1>
                  <p>Aguardando o Hub local ficar pronto neste aparelho. Isso leva alguns segundos na primeira inicializacao.</p>
                </div>
              </div>
            </body>
            </html>
        """.trimIndent()
        webView.loadDataWithBaseURL("https://nexo.local/", html, "text/html", "UTF-8", null)
    }

    private fun escapeHtml(raw: String): String = raw
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    private fun loadOnboardingPage() {
        val html = """
            <!doctype html>
            <html lang="pt-BR">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
              <style>
                :root{color-scheme:dark;--bg:#050607;--bg-elev:#0b0c0c;--card:#121418;--card-2:#181b21;--line:#232732;--txt:#f3f4f6;--muted:#9ca3af;--pri:#38bdf8;--ok:#10b981;--warn:#f59e0b;}
                *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
                body{margin:0;padding:calc(18px + env(safe-area-inset-top,0px)) 16px calc(76px + env(safe-area-inset-bottom,0px));font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;background:radial-gradient(circle at 50% 0%,rgba(56,189,248,.12),transparent 55%),var(--bg);color:var(--txt);line-height:1.45}
                .wrap{max-width:480px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
                .card{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--pri);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:11px;box-shadow:0 14px 36px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.05)}
                .card.sec{border-top:1px solid var(--line)}
                h1{margin:0;font-size:1.2rem;font-weight:800;letter-spacing:-.2px}
                h2{margin:0;font-size:1rem;font-weight:800;letter-spacing:-.1px}
                .badge{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);color:#6ee7b7;width:fit-content}
                .warn-box{padding:11px 12px;border-radius:10px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.4);color:#fde68a;font-size:.82rem}
                ol{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:.88rem;color:var(--txt)}
                li b{color:#fff}
                label{font-size:.8rem;color:var(--muted);display:flex;flex-direction:column;gap:5px;font-weight:600}
                input{width:100%;min-height:46px;padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg-elev);color:var(--txt);font-size:16px;outline:none;transition:border-color .15s ease}
                input:focus{border-color:var(--pri)}
                .btn{width:100%;min-height:48px;border:1px solid #0ea5e9;border-radius:11px;background:#0369a1;color:#fff;font-weight:700;font-size:.95rem;cursor:pointer;transition:transform .08s ease,opacity .12s ease}
                .btn:active{transform:scale(.98)}
                .err{color:#fca5a5;font-size:.82rem;min-height:1.1em}
              </style>
            </head>
            <body>
              <div class="wrap">
                <div class="card">
                  <span class="badge">APP INSTALADO COM SUCESSO</span>
                  <h1>Agora sincronize com o PC</h1>
                  <ol>
                    <li>No <b>Hub do PC</b> (mesmo Wi-Fi), clique em <b>Celular</b> e depois em <b>Ligar servidor Celular</b>.</li>
                    <li>Aponte a camera do celular para o <b>QR Code</b> e toque em <b>Passo 2: Sincronizar no App instalado</b>.</li>
                    <li>Confirme o pareamento e aceite as permissoes (notificacoes e bateria) para ativar <b>controle remoto</b>, <b>alertas 4G/5G</b> e <b>farm apenas pelo celular</b>.</li>
                  </ol>
                  <div class="warn-box"><b>Importante:</b> siga os passos ate o fim. So instalar o APK nao conecta suas contas automaticamente.</div>
                </div>
                <div class="card sec">
                  <h2>Ou conecte digitando a URL do PC</h2>
                  <label>URL local na rede Wi-Fi (mostrada no Hub do PC)
                    <input id="urlInput" type="url" placeholder="http://192.168.0.10:17910" autocomplete="off" />
                  </label>
                  <p style="margin:0;font-size:.8rem;color:var(--muted);">O PIN de 6 digitos sera pedido na proxima tela.</p>
                  <button class="btn" type="button" onclick="submitPair()">Conectar ao PC</button>
                  <div class="err" id="errMsg"></div>
                </div>
              </div>
              <script>
                function submitPair() {
                  var u = document.getElementById('urlInput').value.trim();
                  var err = document.getElementById('errMsg');
                  if (!u) { err.textContent = 'Informe a URL local do PC.'; return; }
                  if (!window.NexoAndroid || !window.NexoAndroid.pairManual(u)) {
                    err.textContent = 'URL invalida. Use o formato http://IP:PORTA mostrado no Hub.';
                  }
                }
              </script>
            </body>
            </html>
        """.trimIndent()
        webView.loadDataWithBaseURL("https://nexo.local/", html, "text/html", "UTF-8", null)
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

    private fun loadOfflinePage(origin: String) {
        val safeOrigin = escapeHtml(origin)
        val isLocalOrigin = origin.trimEnd('/') == DEFAULT_LOCAL_HUB.trimEnd('/')
        val hasRuntime = NexoFarmService.hasPackagedRuntime(this)
        val lastErr = if (isLocalOrigin) readLastLocalFarmError() else ""
        val errBlock = if (lastErr.isNotEmpty()) {
            """<div class="err-box"><b>Ultimo erro:</b> ${escapeHtml(lastErr)}</div>"""
        } else {
            ""
        }
        val bodyContent = if (isLocalOrigin) {
            """
                  <span class="badge">MOTOR LOCAL</span>
                  <h1>Motor local iniciando ou parou</h1>
                  <p>Nao foi possivel conectar ao Hub local em:</p>
                  <code>$safeOrigin</code>
                  $errBlock
                  <p id="retryHint">Tentando reconectar automaticamente...</p>
                  <button class="btn pri" type="button" onclick="retryLocalNow()">Tentar novamente</button>
                  ${if (hasRuntime) """<button class="btn sec" type="button" onclick="NexoAndroid.startLocalFarmOffline()">Reiniciar motor local</button>""" else ""}
                  <button class="btn sec" type="button" onclick="NexoAndroid.openSetup()">Sincronizar outro PC</button>
            """.trimIndent()
        } else {
            """
                  <span class="badge">CONEXAO INTERROMPIDA</span>
                  <h1>Servidor do PC indisponivel</h1>
                  <p>Nao foi possivel conectar em:</p>
                  <code>$safeOrigin</code>
                  <p>Verifique se o <b>Hub do PC</b> esta aberto com <b>Ligar servidor Celular</b> ativo e se os dois aparelhos estao no mesmo Wi-Fi. Se voce estiver fora de casa no 4G/5G, os alertas de notificacao continuam chegando em segundo plano.</p>
                  <button class="btn pri" type="button" onclick="NexoAndroid.retryHub()">Tentar novamente</button>
                  ${if (hasRuntime) """<button class="btn sec" type="button" onclick="NexoAndroid.startLocalFarmOffline()">Iniciar farm local no celular</button>""" else ""}
                  <button class="btn sec" type="button" onclick="NexoAndroid.openSetup()">Sincronizar outro PC</button>
            """.trimIndent()
        }
        val localRetryScript = if (isLocalOrigin) {
            """
              <script>
                (function () {
                  var delays = [2000, 4000, 8000, 15000];
                  var idx = 0;
                  var timer = null;
                  var hint = document.getElementById('retryHint');
                  function schedule() {
                    var ms = delays[Math.min(idx, delays.length - 1)];
                    idx++;
                    if (hint) hint.textContent = 'Nova tentativa automatica em ' + Math.round(ms / 1000) + 's...';
                    timer = setTimeout(function () {
                      if (window.NexoAndroid && NexoAndroid.retryLocalHub) NexoAndroid.retryLocalHub();
                    }, ms);
                  }
                  window.retryLocalNow = function () {
                    if (timer) clearTimeout(timer);
                    if (window.NexoAndroid && NexoAndroid.retryLocalHub) NexoAndroid.retryLocalHub();
                  };
                  schedule();
                })();
              </script>
            """.trimIndent()
        } else {
            ""
        }
        val html = """
            <!doctype html>
            <html lang="pt-BR">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
              <style>
                :root{color-scheme:dark;--bg:#050607;--bg-elev:#0b0c0c;--card:#121418;--card-2:#181b21;--line:#232732;--txt:#f3f4f6;--muted:#9ca3af;--pri:#38bdf8;--warn:#f59e0b;}
                *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
                body{margin:0;padding:calc(24px + env(safe-area-inset-top,0px)) 16px calc(76px + env(safe-area-inset-bottom,0px));font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;background:radial-gradient(circle at 50% 0%,rgba(245,158,11,.1),transparent 55%),var(--bg);color:var(--txt);line-height:1.45}
                .wrap{max-width:460px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
                .card{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--warn);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:11px;box-shadow:0 14px 36px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.05)}
                .badge{display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;font-size:.72rem;font-weight:700;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.4);color:#fcd34d;width:fit-content}
                h1{margin:0;font-size:1.15rem;font-weight:800;letter-spacing:-.2px}
                p{margin:0;font-size:.86rem;color:var(--muted)}
                code{background:var(--bg-elev);border:1px solid var(--line);padding:8px 10px;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.8rem;color:#7dd3fc;word-break:break-all}
                .err-box{background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.4);border-radius:8px;padding:9px 10px;font-size:.8rem;color:#fca5a5;word-break:break-word}
                .btn{width:100%;min-height:48px;border-radius:11px;font-weight:700;font-size:.94rem;cursor:pointer;transition:transform .08s ease}
                .btn:active{transform:scale(.98)}
                .pri{background:#0369a1;border:1px solid #0ea5e9;color:#fff}
                .sec{background:var(--card-2);color:var(--txt);border:1px solid var(--line)}
              </style>
            </head>
            <body>
              <div class="wrap">
                <div class="card">
                  $bodyContent
                </div>
              </div>
              $localRetryScript
            </body>
            </html>
        """.trimIndent()
        webView.loadDataWithBaseURL("https://nexo.local/", html, "text/html", "UTF-8", null)
        if (!isLocalOrigin && hasRuntime) {
            Thread {
                if (probeLocalDaemon()) {
                    runOnUiThread { if (!isDestroyed && !isFinishing) loadLocalHub() }
                }
            }.start()
        }
    }

    private fun ensurePushServiceIfConfigured() {
        val pushTopic = prefs.getString(KEY_PUSH_TOPIC, null)
        if (!pushTopic.isNullOrEmpty()) {
            val intent = Intent(this, NexoPushService::class.java)
            ContextCompat.startForegroundService(this, intent)
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return

        val alertsChannel = NotificationChannel(
            CHANNEL_ALERTS,
            getString(R.string.push_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        )
        val pushServiceChannel = NotificationChannel(
            CHANNEL_PUSH_SERVICE,
            getString(R.string.push_service_channel_name),
            NotificationManager.IMPORTANCE_LOW
        )
        val farmServiceChannel = NotificationChannel(
            CHANNEL_FARM_SERVICE,
            getString(R.string.farm_service_channel_name),
            NotificationManager.IMPORTANCE_LOW
        )

        manager.createNotificationChannel(alertsChannel)
        manager.createNotificationChannel(pushServiceChannel)
        manager.createNotificationChannel(farmServiceChannel)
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
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.CAMERA)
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

    private fun updateBatteryButtonVisibility() {
        val pm = getSystemService(PowerManager::class.java)
        val ignoring = pm?.isIgnoringBatteryOptimizations(packageName) == true
        batteryBtn.visibility = if (ignoring) View.GONE else View.VISIBLE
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
                ensurePushServiceIfConfigured()
            }
        }

        @JavascriptInterface
        fun requestBatteryExemption() {
            runOnUiThread { this@MainActivity.requestBatteryExemption() }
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
            val cleanOrigin = isValidHttpUrl(originRaw) ?: return false
            prefs.edit().apply {
                putString(KEY_ORIGIN, cleanOrigin)
                remove(KEY_PAIR_CODE)
                apply()
            }
            runOnUiThread {
                ensurePushServiceIfConfigured()
                loadHubUrl(null)
            }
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
            runOnUiThread { if (!isDestroyed && !isFinishing) loadLocalHub() }
        }

        @JavascriptInterface
        fun startLocalFarmOffline() {
            if (!isBridgeCallerAllowedOrOnboarding()) return
            if (!NexoFarmService.hasPackagedRuntime(this@MainActivity)) return
            val intent = Intent(this@MainActivity, NexoFarmService::class.java)
            ContextCompat.startForegroundService(this@MainActivity, intent)
            val seq = localStartProbeSeq.incrementAndGet()
            runOnUiThread {
                if (!isDestroyed && !isFinishing) loadLocalStartingPage()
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
                    if (ready) {
                        loadLocalHub()
                    } else {
                        loadOfflinePage(DEFAULT_LOCAL_HUB)
                    }
                }
            }.start()
        }

        @JavascriptInterface
        fun retryHub() {
            runOnUiThread { loadHubUrl() }
        }

        @JavascriptInterface
        fun openSetup() {
            runOnUiThread { loadOnboardingPage() }
        }
    }
}
