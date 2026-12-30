// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import java.net.MalformedURLException
import java.net.URL

/** Regras da atualização do app que não dependem do Android. O que usa rede e instalador fica em AppUpdater. */
internal object UpdateRules {
    const val REPO = "felipegakkeku/nexo-pokebot"
    const val ASSET_NAME = "nexo-pokebot-mobile.apk"
    const val API_URL = "https://api.github.com/repos/$REPO/releases/latest"

    const val CHECK_EVERY_MS = 12L * 60 * 60 * 1000
    const val RETRY_MIN_MS = 60L * 60 * 1000
    const val MAX_APK_BYTES = 200L * 1024 * 1024
    const val MAX_SILENT_TRIES = 3

    private val TAG_RE = Regex("^v?(\\d{1,3})\\.(\\d{1,2})\\.(\\d{1,2})$")
    private val DIGEST_RE = Regex("^sha256:([0-9a-f]{64})$")
    private val DOWNLOAD_HOSTS = setOf(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    )

    /** `sha256` vazio: o GitHub não informou o hash, e o app não instala o que não pode conferir. */
    class Release(val code: Long, val tag: String, val size: Long, val sha256: String) {
        val version: String get() = tag.removePrefix("v")
        val downloadUrl: String get() = "https://github.com/$REPO/releases/download/$tag/$ASSET_NAME"
        val pageUrl: String get() = "https://github.com/$REPO/releases/tag/$tag"
    }

    /** Mesma conta do build.gradle.kts: v1.0.71 vira 10071. Tag fora do formato vira 0. */
    fun versionCodeOf(tag: String): Long {
        val parts = TAG_RE.find(tag)?.groupValues ?: return 0L
        return parts[1].toLong() * 10_000 + parts[2].toLong() * 100 + parts[3].toLong()
    }

    fun digestOf(raw: String): String = DIGEST_RE.find(raw.trim().lowercase())?.groupValues?.get(1).orEmpty()

    /** Vale para o primeiro endereço e para cada redirecionamento. */
    fun isDownloadUrl(raw: String): Boolean {
        val url = try { URL(raw) } catch (_: MalformedURLException) { return false }
        return url.protocol == "https" &&
            url.userInfo == null &&
            (url.port == -1 || url.port == 443) &&
            url.host.lowercase() in DOWNLOAD_HOSTS
    }

    /** 1 h depois da primeira falha seguida, dobrando até 12 h. */
    fun retryDelayMs(fails: Int): Long =
        (RETRY_MIN_MS shl (fails - 1).coerceIn(0, 10)).coerceAtMost(CHECK_EVERY_MS)

    /** Prazo longe demais só acontece quando o relógio do celular voltou no tempo. */
    fun isDue(nowMs: Long, nextAtMs: Long): Boolean =
        nowMs >= nextAtMs || nextAtMs - nowMs > 2 * CHECK_EVERY_MS

    /** O que fazer com a versão já baixada e conferida quando ninguém tocou em atualizar. */
    enum class Step { OFFER, WAIT_FARM, SILENT, NOTIFY }

    fun stepWhenReady(appVisible: Boolean, farmRunning: Boolean, canBeSilent: Boolean, silentTries: Int): Step = when {
        appVisible -> Step.OFFER
        farmRunning -> Step.WAIT_FARM
        canBeSilent && silentTries < MAX_SILENT_TRIES -> Step.SILENT
        else -> Step.NOTIFY
    }
}
