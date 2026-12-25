// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Anuncia ao celular o endereço remoto atual do painel. O endereço muda a cada abertura, então ele vai
// cifrado (AES-256-GCM) num tópico de controle do ntfy: quem ler o tópico sem a chave não descobre o PC.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const DEFAULT_SERVER_URL = 'https://ntfy.sh';
const AAD = Buffer.from('nexo-remote-v1', 'utf8');
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const REQUEST_TIMEOUT_MS = 8000;
// O ntfy guarda a mensagem por 12 h: repetir a cada 6 h mantém sempre uma cópia disponível.
const REANNOUNCE_MS = 6 * 60 * 60_000;
const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 15 * 60_000;
const REMOTE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.trycloudflare\.com$/;

/** Só aceita o endereço raiz https de um subdomínio da trycloudflare.com. Devolve a origem ou ''. */
export function normalizeRemoteUrl(raw) {
    let parsed;
    try {
        parsed = new URL(String(raw || ''));
    } catch {
        return '';
    }
    if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) return '';
    if ((parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search || parsed.hash) return '';
    if (!REMOTE_HOST_RE.test(parsed.hostname) || parsed.hostname === 'api.trycloudflare.com') return '';
    return parsed.origin;
}

function keyBuffer(key) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key)) return null;
    const buf = Buffer.from(key, 'base64url');
    return buf.length === KEY_BYTES ? buf : null;
}

export function isRemoteKey(key) {
    return keyBuffer(key) !== null;
}

export function createRemoteKey() {
    return randomBytes(KEY_BYTES).toString('base64url');
}

export function controlTopicFor(pushTopic) {
    const clean = String(pushTopic || '').trim();
    return clean ? `${clean}-ctl` : '';
}

/** `iv` só existe para o vetor de teste: em uso normal cada aviso ganha um IV aleatório. */
export function sealBeacon(key, payload, { iv = randomBytes(IV_BYTES) } = {}) {
    const secret = keyBuffer(key);
    if (!secret) throw new Error('Chave de acesso remoto inválida.');
    const cipher = createCipheriv('aes-256-gcm', secret, iv);
    cipher.setAAD(AAD);
    const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final(), cipher.getAuthTag()]);
    return JSON.stringify({ v: 1, iv: Buffer.from(iv).toString('base64url'), ct: body.toString('base64url') });
}

export function openBeacon(key, text) {
    const secret = keyBuffer(key);
    if (!secret) return null;
    try {
        const box = JSON.parse(String(text));
        if (box?.v !== 1 || typeof box.iv !== 'string' || typeof box.ct !== 'string') return null;
        const iv = Buffer.from(box.iv, 'base64url');
        const raw = Buffer.from(box.ct, 'base64url');
        if (iv.length !== IV_BYTES || raw.length <= TAG_BYTES) return null;
        const decipher = createDecipheriv('aes-256-gcm', secret, iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(AAD);
        decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
        const plain = Buffer.concat([decipher.update(raw.subarray(0, raw.length - TAG_BYTES)), decipher.final()]);
        const payload = JSON.parse(plain.toString('utf8'));
        return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
    } catch {
        return null;
    }
}

export function createRemoteBeacon({
    topic,
    key,
    serverUrl = DEFAULT_SERVER_URL,
    fetchImpl = fetch,
    now = Date.now,
    reannounceMs = REANNOUNCE_MS,
    retryBaseMs = RETRY_BASE_MS,
} = {}) {
    const cleanServerUrl = String(serverUrl || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '') || DEFAULT_SERVER_URL;
    const cleanTopic = String(topic || '').trim();
    let current = null; // { url, state } mais recente; um anúncio novo substitui o que ainda não saiu
    let timer = null;
    let failures = 0;
    let revision = 0;
    let lastTs = 0;
    let closed = false;
    let lastSentAt = 0;
    let lastError = '';

    function schedule(ms) {
        clearTimeout(timer);
        timer = null;
        if (closed) return;
        timer = setTimeout(() => { void publish(); }, ms);
        timer.unref?.();
    }

    async function publish() {
        clearTimeout(timer);
        timer = null;
        if (closed || !current) return { ok: false, error: 'closed' };
        const mine = revision;
        // O celular só aceita ts maior que o último: nunca repetir nem voltar, mesmo se o relógio do PC recuar.
        lastTs = Math.max(lastTs + 1, now());
        let result;
        let waitMs = 0;
        try {
            const response = await fetchImpl(cleanServerUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify({
                    topic: cleanTopic,
                    message: sealBeacon(key, { url: current.url, state: current.state, ts: lastTs }),
                    priority: 1,
                }),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (response?.ok) {
                result = { ok: true, status: response.status };
            } else {
                const status = response?.status ?? 0;
                waitMs = Math.max(0, Number(response?.headers?.get?.('retry-after')) || 0) * 1000;
                result = { ok: false, status, error: `HTTP ${status}` };
            }
        } catch (err) {
            result = { ok: false, error: err?.message ? String(err.message) : String(err) };
        }
        if (mine !== revision || closed) return result; // já existe anúncio mais novo cuidando dos timers
        if (result.ok) {
            failures = 0;
            lastSentAt = now();
            lastError = '';
            // "Desligado" não precisa ser repetido: sem anúncio novo o celular já não usa o endereço.
            if (current.state === 'on') schedule(reannounceMs);
        } else {
            failures += 1;
            lastError = result.error;
            schedule(Math.max(waitMs, Math.min(RETRY_MAX_MS, retryBaseMs * 2 ** (failures - 1))));
        }
        return result;
    }

    async function announce({ url = '', state = 'on' } = {}) {
        if (closed) return { ok: false, error: 'closed' };
        if (!cleanTopic) return { ok: false, error: 'topic is required' };
        if (!isRemoteKey(key)) return { ok: false, error: 'invalid key' };
        const cleanState = state === 'off' ? 'off' : 'on';
        const cleanUrl = normalizeRemoteUrl(url);
        if (cleanState === 'on' && !cleanUrl) return { ok: false, error: 'invalid url' };
        if (cleanState === 'on' && current?.state === 'on' && current.url === cleanUrl && lastSentAt && !lastError) {
            return { ok: true, skipped: true };
        }
        current = { url: cleanUrl, state: cleanState };
        revision += 1;
        failures = 0;
        return publish();
    }

    function close() {
        closed = true;
        clearTimeout(timer);
        timer = null;
    }

    function getStatus() {
        return {
            url: current?.url || '',
            state: current?.state || 'off',
            lastSentAt,
            lastError,
            pending: Boolean(current && lastError),
        };
    }

    return { announce, close, getStatus };
}
