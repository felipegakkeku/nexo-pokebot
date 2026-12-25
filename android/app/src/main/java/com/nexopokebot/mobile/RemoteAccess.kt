// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Acesso ao painel do PC fora de casa: guarda o que o PC entregou no Wi-Fi, lê o endereço atual
 * que ele anuncia (cifrado) e descobre qual caminho responde. Tudo aqui roda no processo principal;
 * as funções que usam a rede não podem ser chamadas na thread da tela.
 */
internal object RemoteAccess {
    const val PREF_URL = "remote_url"
    const val PREF_STATE = "remote_state"
    private const val PREF_TS = "remote_ts"
    private const val PREF_SECRET = "remote_secret"

    private const val TAG = "RemoteAccess"
    private const val KEYSTORE = "AndroidKeyStore"
    private const val KEY_ALIAS = "nexo_remote_v1"
    private const val MAX_BODY_BYTES = 512 * 1024
    private const val DAY_MS = 24L * 60 * 60 * 1000
    private val TOKEN_RE = Regex("^[A-Za-z0-9._-]{16,256}$")
    val TOPIC_RE = Regex("^[A-Za-z0-9_-]{12,140}$")

    class Credentials(val token: String, val key: String, val controlTopic: String)

    /** Por que o painel do PC não abriu; cada caso tem a sua tela. */
    enum class Reason { NO_INTERNET, NOT_SET_UP, REMOTE_OFF, PC_DOWN, RECONNECT }

    enum class Lan { OK, NO_ANSWER, STRANGER }
    enum class Ping { OK, REJECTED, DOWN, UNKNOWN }
    enum class Refresh { READ, WRONG_KEY, UNREACHABLE }

    class Route(val url: String?, val reason: Reason?)

    private class Beacon(val url: String, val state: String, val ts: Long)
    private class Reply(val code: Int, val body: String)

    @Volatile
    private var cached: Credentials? = null

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)

    // ---- O que o PC entregou no pareamento ----

    @Synchronized
    fun credentials(context: Context): Credentials? {
        cached?.let { return it }
        val stored = prefs(context).getString(PREF_SECRET, null) ?: return null
        val plain = unseal(stored) ?: return null
        return try {
            parseCredentials(JSONObject(plain)).also { cached = it }
        } catch (_: Exception) {
            null
        }
    }

    private fun parseCredentials(json: JSONObject): Credentials? {
        val token = json.optString("token", "").trim()
        val key = json.optString("key", "").trim()
        val topic = json.optString("controlTopic", "").trim()
        if (!TOKEN_RE.matches(token) || !BeaconCrypto.isKey(key) || !TOPIC_RE.matches(topic)) return null
        return Credentials(token, key, topic)
    }

    /** Recebe {"token","key","controlTopic","url"} da página aberta no Wi-Fi. */
    @Synchronized
    fun save(context: Context, rawJson: String): Boolean {
        val json = try { JSONObject(rawJson) } catch (_: Exception) { return false }
        val next = parseCredentials(json) ?: return false
        val old = credentials(context)
        val url = BeaconCrypto.normalizeRemoteUrl(json.optString("url", "")).orEmpty()
        val editor = prefs(context).edit()
        if (old == null || old.token != next.token || old.key != next.key || old.controlTopic != next.controlTopic) {
            val plain = JSONObject()
                .put("token", next.token)
                .put("key", next.key)
                .put("controlTopic", next.controlTopic)
                .toString()
            editor.putString(PREF_SECRET, seal(plain))
            if (old?.key != next.key) editor.remove(PREF_TS)
        }
        editor.putString(PREF_URL, url)
            .putString(PREF_STATE, if (url.isEmpty()) "off" else "on")
            .apply()
        cached = next
        return true
    }

    /** Ao parear de novo, a chave antiga não vale mais e impediria o PC de ser reconhecido. */
    @Synchronized
    fun clear(context: Context) {
        cached = null
        prefs(context).edit()
            .remove(PREF_SECRET).remove(PREF_URL).remove(PREF_STATE).remove(PREF_TS)
            .apply()
    }

    /** Endereço de fora de casa em uso, ou '' quando está desligado. */
    fun currentUrl(context: Context): String {
        val p = prefs(context)
        if (p.getString(PREF_STATE, "") != "on") return ""
        return BeaconCrypto.normalizeRemoteUrl(p.getString(PREF_URL, "")).orEmpty()
    }

    // ---- Anúncio cifrado do PC ----

    private fun decode(key: String, message: String): Beacon? {
        return try {
            val box = JSONObject(message)
            if (box.optInt("v") != 1) return null
            val plain = BeaconCrypto.open(key, box.optString("iv", ""), box.optString("ct", "")) ?: return null
            val json = JSONObject(plain)
            val state = json.optString("state", "")
            val url = BeaconCrypto.normalizeRemoteUrl(json.optString("url", "")).orEmpty()
            val ts = json.optLong("ts", 0L)
            if (state != "on" && state != "off") return null
            if (state == "on" && url.isEmpty()) return null
            // Data muito à frente travaria os anúncios seguintes, que precisam ser mais novos.
            if (ts <= 0L || ts > System.currentTimeMillis() + DAY_MS) return null
            Beacon(url, state, ts)
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    private fun accept(context: Context, beacon: Beacon): Boolean {
        val p = prefs(context)
        if (beacon.ts <= p.getLong(PREF_TS, 0L)) return false
        p.edit()
            .putLong(PREF_TS, beacon.ts)
            .putString(PREF_STATE, beacon.state)
            .putString(PREF_URL, beacon.url)
            .apply()
        return true
    }

    /** Anúncio que chegou pelo serviço de avisos. */
    fun acceptMessage(context: Context, message: String): Boolean {
        val credentials = credentials(context) ?: return false
        val beacon = decode(credentials.key, message) ?: return false
        return accept(context, beacon)
    }

    /** Lê os anúncios guardados pelo ntfy (12 h) e fica com o mais recente. */
    fun refreshBeacon(context: Context): Refresh {
        val credentials = credentials(context) ?: return Refresh.READ
        val reply = try {
            get("${NexoPushService.ntfyServer(prefs(context))}/${credentials.controlTopic}/json?poll=1&since=12h", 10_000)
        } catch (_: Exception) {
            return Refresh.UNREACHABLE
        }
        var newest: Beacon? = null
        var lastReadable = true
        for (line in reply.body.lineSequence()) {
            if (line.isBlank()) continue
            val message = try {
                val json = JSONObject(line)
                if (json.optString("event") != "message") continue
                json.optString("message", "")
            } catch (_: Exception) {
                continue
            }
            val beacon = decode(credentials.key, message)
            lastReadable = beacon != null
            if (beacon != null && beacon.ts > (newest?.ts ?: 0L)) newest = beacon
        }
        if (!lastReadable) return Refresh.WRONG_KEY
        newest?.let { accept(context, it) }
        return Refresh.READ
    }

    // ---- Qual caminho responde ----

    fun hasInternet(context: Context): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return true
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /**
     * Confere se quem responde no IP salvo é o PC pareado: em outro Wi-Fi pode haver outro aparelho nele.
     * Sem chave salva (servidor antigo ou pareamento ainda não feito) basta responder como o Nexo PokeBot.
     */
    fun probeLan(context: Context, origin: String): Lan {
        val credentials = credentials(context)
        val challenge = BeaconCrypto.newChallenge()
        val json = try {
            val reply = get("$origin/api/info?challenge=$challenge", 4000, connectTimeoutMs = 1500)
            if (reply.code != 200) return Lan.NO_ANSWER
            JSONObject(reply.body)
        } catch (_: Exception) {
            return Lan.NO_ANSWER
        }
        if (!json.optBoolean("ok") || json.optString("role", "").isEmpty()) return Lan.NO_ANSWER
        if (credentials == null) return Lan.OK
        val proven = BeaconCrypto.lanProofMatches(credentials.key, challenge, json.optString("proof", ""))
        return if (proven) Lan.OK else Lan.STRANGER
    }

    fun pingRemote(url: String, token: String): Ping {
        return try {
            val reply = get("$url/api/remote-ping", 8000, token)
            when {
                reply.code == 200 && JSONObject(reply.body).optBoolean("ok") -> Ping.OK
                reply.code == 401 -> Ping.REJECTED
                reply.code == 429 -> Ping.UNKNOWN
                else -> Ping.DOWN
            }
        } catch (_: Exception) {
            Ping.DOWN
        }
    }

    /** Tenta o endereço conhecido e, se ele não responder, o que o PC anunciou por último. */
    fun findRemote(context: Context): Route {
        val credentials = credentials(context)
        if (!hasInternet(context)) return Route(null, Reason.NO_INTERNET)
        if (credentials == null) return Route(null, Reason.NOT_SET_UP)
        val known = currentUrl(context)
        if (known.isNotEmpty()) {
            when (pingRemote(known, credentials.token)) {
                Ping.OK, Ping.UNKNOWN -> return Route(known, null)
                Ping.REJECTED -> return Route(null, Reason.RECONNECT)
                Ping.DOWN -> Unit
            }
        }
        val refresh = refreshBeacon(context)
        if (refresh == Refresh.UNREACHABLE) return Route(null, Reason.NO_INTERNET)
        if (refresh == Refresh.WRONG_KEY) return Route(null, Reason.RECONNECT)
        val announced = currentUrl(context)
        if (announced.isEmpty()) return Route(null, Reason.REMOTE_OFF)
        if (announced != known) {
            when (pingRemote(announced, credentials.token)) {
                Ping.OK, Ping.UNKNOWN -> return Route(announced, null)
                Ping.REJECTED -> return Route(null, Reason.RECONNECT)
                Ping.DOWN -> Unit
            }
        }
        return Route(null, Reason.PC_DOWN)
    }

    /** Motivo provável sem consultar a rede, para quando a página falha ao abrir. */
    fun likelyReason(context: Context): Reason = when {
        !hasInternet(context) -> Reason.NO_INTERNET
        credentials(context) == null -> Reason.NOT_SET_UP
        currentUrl(context).isEmpty() -> Reason.REMOTE_OFF
        else -> Reason.PC_DOWN
    }

    private fun get(url: String, timeoutMs: Int, token: String? = null, connectTimeoutMs: Int = timeoutMs): Reply {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = connectTimeoutMs
            conn.readTimeout = timeoutMs
            conn.useCaches = false
            conn.instanceFollowRedirects = false
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            val code = conn.responseCode
            if (code !in 200..299) return Reply(code, "")
            val out = ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val buffer = ByteArray(8192)
                while (out.size() < MAX_BODY_BYTES) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                }
            }
            return Reply(code, String(out.toByteArray(), Charsets.UTF_8))
        } finally {
            conn.disconnect()
        }
    }

    // ---- Android Keystore ----

    private fun keystoreKey(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    private fun seal(plain: String): String {
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, keystoreKey())
            val body = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            "ks1:${encode(cipher.iv)}:${encode(body)}"
        } catch (e: Exception) {
            // Há aparelhos com Keystore defeituoso; a pasta privada do app já fica fora do backup.
            Log.w(TAG, "Keystore indisponível: ${e.javaClass.simpleName}")
            "raw:${encode(plain.toByteArray(Charsets.UTF_8))}"
        }
    }

    private fun unseal(stored: String): String? {
        return try {
            val parts = stored.split(":")
            if (parts[0] == "raw") return String(decodeB64(parts[1]), Charsets.UTF_8)
            if (parts[0] != "ks1") return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, decodeB64(parts[1])))
            String(cipher.doFinal(decodeB64(parts[2])), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    private fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun decodeB64(text: String): ByteArray = Base64.decode(text, Base64.NO_WRAP)
}
