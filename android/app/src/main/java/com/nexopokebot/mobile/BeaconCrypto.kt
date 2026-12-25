// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Mesma cifra de src/headless/remote-beacon.mjs. Só Java padrão, para poder ser testada fora do Android. */
internal object BeaconCrypto {
    private const val IV_BYTES = 12
    private const val TAG_BYTES = 16
    private const val PROOF_PREFIX = "nexo-lan-v1:"
    private val AAD = "nexo-remote-v1".toByteArray(Charsets.UTF_8)
    private val KEY_RE = Regex("^[A-Za-z0-9_-]{43}$")
    private val REMOTE_URL_RE = Regex("^https://([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.trycloudflare\\.com)/?$")

    private fun keyBytes(key: String): ByteArray? {
        if (!KEY_RE.matches(key)) return null
        return try {
            Base64.getUrlDecoder().decode(key).takeIf { it.size == 32 }
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    fun isKey(key: String): Boolean = keyBytes(key) != null

    /** Devolve o texto claro ou null quando a chave não é a do PC ou o aviso foi alterado. */
    fun open(key: String, iv: String, ct: String): String? {
        val secret = keyBytes(key) ?: return null
        return try {
            val ivBytes = Base64.getUrlDecoder().decode(iv)
            val body = Base64.getUrlDecoder().decode(ct)
            if (ivBytes.size != IV_BYTES || body.size <= TAG_BYTES) return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(secret, "AES"), GCMParameterSpec(TAG_BYTES * 8, ivBytes))
            cipher.updateAAD(AAD)
            String(cipher.doFinal(body), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    /** Só o endereço raiz https de um subdomínio da trycloudflare.com. Devolve a origem ou null. */
    fun normalizeRemoteUrl(raw: String?): String? {
        val host = REMOTE_URL_RE.find(raw?.trim()?.lowercase() ?: return null)?.groupValues?.get(1) ?: return null
        return if (host == "api.trycloudflare.com") null else "https://$host"
    }

    fun newChallenge(): String {
        val bytes = ByteArray(24).also { SecureRandom().nextBytes(it) }
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    /** O PC de casa prova que conhece a chave; outro aparelho no mesmo IP não consegue. */
    fun lanProofMatches(key: String, challenge: String, proof: String): Boolean {
        val secret = keyBytes(key) ?: return false
        return try {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(secret, "HmacSHA256"))
            val expected = mac.doFinal((PROOF_PREFIX + challenge).toByteArray(Charsets.UTF_8))
            MessageDigest.isEqual(expected, Base64.getUrlDecoder().decode(proof))
        } catch (_: Exception) {
            false
        }
    }
}
