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
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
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
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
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
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                        } catch (_: Exception) {
                            // No external handler available
                        }
                        return true
                    }
                    return false
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    val req = request ?: return
                    if (isAllowedHubUri(req.origin)) {
                        req.grant(req.resources)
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
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        updateBatteryButtonVisibility()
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
        if (clean.isEmpty()) return null
        val parsed = try { Uri.parse(clean) } catch (_: Exception) { return null }
        val scheme = parsed.scheme?.lowercase()
        val host = parsed.host
        val allowedSchemes = if (httpsOnly) listOf("https") else listOf("http", "https")
        if (scheme !in allowedSchemes || host.isNullOrBlank()) return null
        return clean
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

    private fun handlePairUri(uri: Uri) {
        val origin = isValidHttpUrl(uri.getQueryParameter("origin")) ?: return
        val pairCode = uri.getQueryParameter("pairCode")?.trim()?.takeIf { it.isNotEmpty() }
            ?: uri.getQueryParameter("pair")?.trim()?.takeIf { it.isNotEmpty() }
        val pushTopic = uri.getQueryParameter("pushTopic")?.trim()
            ?.takeIf { Regex("^[A-Za-z0-9_-]{12,128}$").matches(it) }
        val ntfyServer = isValidHttpUrl(uri.getQueryParameter("ntfyServer"), httpsOnly = true)

        val summary = buildString {
            append("Conectar ao servidor:\n")
            append(origin)
            if (ntfyServer != null) {
                append("\n\nServidor Push:\n")
                append(ntfyServer)
            }
        }

        AlertDialog.Builder(this)
            .setTitle("Parear Nexo PokeBot")
            .setMessage(summary)
            .setPositiveButton("Conectar") { _, _ ->
                prefs.edit().apply {
                    putString(KEY_ORIGIN, origin)
                    remove(KEY_PAIR_CODE)
                    if (pushTopic != null) putString(KEY_PUSH_TOPIC, pushTopic)
                    if (ntfyServer != null) putString(KEY_NTFY_SERVER, ntfyServer)
                    apply()
                }
                ensurePushServiceIfConfigured()
                loadHubUrl(pairCode)
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun loadHubUrl(oneTimePairCode: String? = null) {
        val origin = isValidHttpUrl(prefs.getString(KEY_ORIGIN, null))
        val baseUrl = if (origin != null) {
            "$origin/"
        } else {
            DEFAULT_LOCAL_HUB
        }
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
            startActivity(intent)
        }
    }

    private fun updateBatteryButtonVisibility() {
        val pm = getSystemService(PowerManager::class.java)
        val ignoring = pm?.isIgnoringBatteryOptimizations(packageName) == true
        batteryBtn.visibility = if (ignoring) View.GONE else View.VISIBLE
    }

    inner class NexoAndroidBridge {
        @JavascriptInterface
        fun getPushTopic(): String = prefs.getString(KEY_PUSH_TOPIC, "") ?: ""

        @JavascriptInterface
        fun requestBatteryExemption() {
            runOnUiThread { this@MainActivity.requestBatteryExemption() }
        }

        @JavascriptInterface
        fun startLocalFarm() {
            val intent = Intent(this@MainActivity, NexoFarmService::class.java)
            ContextCompat.startForegroundService(this@MainActivity, intent)
        }

        @JavascriptInterface
        fun stopLocalFarm() {
            stopService(Intent(this@MainActivity, NexoFarmService::class.java))
        }
    }
}
