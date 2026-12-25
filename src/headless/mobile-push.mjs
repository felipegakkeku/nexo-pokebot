// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Avisos no celular pelo ntfy: envia na hora e, se a rede ou o limite do serviço barrar, guarda e tenta de novo.
import crypto from 'node:crypto';

const DEFAULT_SERVER_URL = 'https://ntfy.sh';
const DEFAULT_MIN_INTERVAL_MS = 8000;
const REQUEST_TIMEOUT_MS = 10_000;
// O mesmo aviso repetido em sequência espera cada vez mais, para uma conexão oscilando não virar spam.
const REPEAT_WAITS_MS = [0, 60_000, 5 * 60_000, 15 * 60_000];
const REPEAT_RESET_MS = 30 * 60_000;
const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 2 * 60_000;
const LIMITED_RETRY_MAX_MS = 30 * 60_000;
const QUEUE_GAP_MS = 1000;
const QUEUE_MAX = 60;
const QUEUE_MAX_AGE_MS = 3 * 60 * 60_000;
const LATE_NOTICE_MS = 2 * 60_000;
const MESSAGE_MAX_CHARS = 1500;
// O ntfy.sh gratuito aceita cerca de 250 mensagens por dia (UTC). A sobra fica para resumos e para o anúncio do endereço.
const DAILY_BUDGET = 230;
const DAILY_HIGH_RESERVE = 90;
const DIGEST_MS = 60 * 60_000;
const DIGEST_KEY = '__resumo';

function sanitizeHeaderValue(value, fallback = '') {
    const str = String(value ?? fallback).replace(/[\r\n]+/g, ' ').trim();
    return str || fallback;
}

function isShinyEvent(event) {
    return String(event ?? '').toLowerCase().includes('shiny');
}

const errorText = (err) => (err?.message ? String(err.message) : String(err));
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function createRemotePushTopic() {
    return `nexo-pb-${crypto.randomBytes(24).toString('hex')}`;
}

/**
 * O celular decide sozinho o que recebe: conta parada, erro e shiny vão sempre. O resto segue a
 * preferência "Windows" que a pessoa já escolheu para aquele aviso.
 */
export function shouldPushToPhone(event, { section = '', osEnabled = true } = {}) {
    if (event === 'error' || isShinyEvent(event)) return true;
    if (event === 'accWarn' && (section === 'connections' || section === 'overview')) return true;
    return osEnabled !== false;
}

/**
 * Avisa quando uma conta que deveria estar farmando ficou fora do ar, e quando ela voltou.
 * Queda curta não avisa, e só conta como volta depois de um tempo estável, então oscilar dá um aviso só.
 */
export function createAccountDownWatch({ downMs = 3 * 60_000, stableMs = 60_000, cooldownMs = 15 * 60_000 } = {}) {
    const accounts = new Map();
    return (account, snap, now = Date.now()) => {
        if (!snap) return null;
        const st = accounts.get(account) || { known: false, downAt: 0, upAt: 0, notified: false, lastAt: -Infinity };
        accounts.set(account, st);
        const online = snap.status === 'connected' || snap.status === 'bridge';
        if (online || snap.session) st.known = true;
        if (online) {
            st.upAt ||= now;
            if (now - st.upAt < stableMs) return null;
            const offlineMs = st.downAt ? st.upAt - st.downAt : 0;
            const wasNotified = st.notified;
            Object.assign(st, { downAt: 0, notified: false });
            return wasNotified ? { kind: 'up', minutes: Math.max(1, Math.round(offlineMs / 60_000)) } : null;
        }
        st.upAt = 0;
        // Pausada, ou aberta por você em outro lugar: parada de propósito.
        if (!['error', 'disconnected', 'connecting'].includes(snap.status)) {
            Object.assign(st, { downAt: 0, notified: false });
            return null;
        }
        if (!st.known) return null;
        st.downAt ||= now;
        if (st.notified || now - st.downAt < downMs || now - st.lastAt < cooldownMs) return null;
        Object.assign(st, { notified: true, lastAt: now });
        return { kind: 'down', minutes: Math.max(1, Math.round((now - st.downAt) / 60_000)), reason: String(snap.lastError || '') };
    };
}

/**
 * Coleção quase cheia: um aviso por faixa (95, 98 e 100%). Capturar e vender em volta da marca não repete;
 * só volta a avisar depois de sobrar espaço de verdade.
 */
export function createCapacityWatch({ rearmPct = 90 } = {}) {
    const warned = new Map();
    return (account, pct) => {
        const value = Number(pct) || 0;
        const band = value >= 100 ? 100 : (value >= 98 ? 98 : (value >= 95 ? 95 : 0));
        if (value < rearmPct) warned.delete(account);
        if (band <= (warned.get(account) || 0)) return false;
        warned.set(account, band);
        return true;
    };
}

export function createRemotePushNotifier({
    topic,
    serverUrl = DEFAULT_SERVER_URL,
    fetchImpl = fetch,
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
    retryBaseMs = RETRY_BASE_MS,
    dailyBudget = DAILY_BUDGET,
    highReserve = DAILY_HIGH_RESERVE,
    digestMs = DIGEST_MS,
    maxQueue = QUEUE_MAX,
    maxAgeMs = QUEUE_MAX_AGE_MS,
    now = () => Date.now(),
} = {}) {
    const cleanServerUrl = String(serverUrl || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '') || DEFAULT_SERVER_URL;
    const cleanTopic = String(topic || '').trim();
    const lastSentByKey = new Map(); // chave -> { at, streak }
    const pending = new Map(); // chave -> aviso esperando a vez
    const inFlight = new Set();
    let digest = null;
    let timer = null;
    let draining = false;
    let closed = false;
    let failures = 0;
    let blockedUntil = 0;
    let lastAttemptAt = 0;
    let day = '';
    let sentToday = 0;
    let dropped = 0;
    let lastSentAt = 0;
    let lastError = '';
    let lastErrorAt = 0;

    const pruneSent = (at) => {
        if (lastSentByKey.size <= 200) return;
        for (const [k, sent] of lastSentByKey) if (at - sent.at >= REPEAT_RESET_MS) lastSentByKey.delete(k);
        while (lastSentByKey.size > 500) lastSentByKey.delete(lastSentByKey.keys().next().value);
    };

    const rollDay = (at) => {
        const today = new Date(at).toISOString().slice(0, 10);
        if (today === day) return;
        day = today;
        sentToday = 0;
    };

    const overBudget = (high, at) => {
        rollDay(at);
        return sentToday >= (high ? dailyBudget : dailyBudget - highReserve);
    };

    const readyAt = (key) => {
        const sent = lastSentByKey.get(key);
        if (!sent) return 0;
        return sent.at + Math.max(minIntervalMs, REPEAT_WAITS_MS[Math.min(sent.streak, REPEAT_WAITS_MS.length - 1)]);
    };

    function schedule() {
        clearTimeout(timer);
        timer = null;
        if (closed) return;
        let next = digest ? digest.dueAt : Infinity;
        for (const entry of pending.values()) next = Math.min(next, entry.dueAt);
        if (next === Infinity) return;
        next = Math.max(next, blockedUntil, lastAttemptAt + QUEUE_GAP_MS);
        timer = setTimeout(() => { void drain(); }, Math.max(0, next - now()));
        timer.unref?.();
    }

    function enqueue(entry, dueAt) {
        const waiting = pending.get(entry.key);
        if (waiting) {
            // O aviso que voltou da rede é mais antigo que o que já esperava: as falas dele vêm antes.
            const [older, newer] = entry.firstAt < waiting.firstAt ? [entry, waiting] : [waiting, entry];
            pending.set(entry.key, {
                ...newer,
                count: older.count + newer.count,
                messages: [...new Set([...older.messages, ...newer.messages])].slice(-3),
                priority: Math.max(older.priority, newer.priority),
                high: older.high || newer.high,
                firstAt: older.firstAt,
                dueAt: Math.min(waiting.dueAt, dueAt),
            });
            return;
        }
        if (pending.size >= maxQueue) {
            // Cheia: sai o aviso comum mais antigo; só depois os importantes.
            const victim = [...pending.values()].sort((a, b) => Number(a.high) - Number(b.high) || a.firstAt - b.firstAt)[0];
            if (victim.high && !entry.high) {
                dropped += entry.count;
                return;
            }
            pending.delete(victim.key);
            dropped += victim.count;
        }
        pending.set(entry.key, { ...entry, dueAt });
    }

    function addToDigest(entry, at) {
        digest ||= { counts: new Map(), high: false, firstAt: at, dueAt: at + digestMs };
        digest.counts.set(entry.title, (digest.counts.get(entry.title) || 0) + entry.count);
        digest.high ||= entry.high;
    }

    function takeDigest() {
        const lines = [...digest.counts].sort((a, b) => b[1] - a[1]);
        const total = lines.reduce((sum, [, count]) => sum + count, 0);
        const shown = lines.slice(0, 8).map(([title, count]) => (count > 1 ? `${title}: ${count}` : title));
        if (lines.length > shown.length) shown.push(`e mais ${lines.length - shown.length} tipos`);
        const entry = {
            key: DIGEST_KEY,
            title: `Resumo: ${total} ${total === 1 ? 'aviso' : 'avisos'}`,
            messages: [shown.join('\n')],
            count: 1,
            priority: digest.high ? 4 : 3,
            high: digest.high,
            tags: [],
            firstAt: digest.firstAt,
            isDigest: true,
        };
        digest = null;
        return entry;
    }

    function buildPayload(entry, at) {
        const lines = [...entry.messages];
        const hidden = entry.count - lines.length;
        if (hidden > 0) lines.push(`e mais ${hidden}`);
        if (!entry.isDigest && at - entry.firstAt >= LATE_NOTICE_MS) lines.push(`(aconteceu às ${hhmm(entry.firstAt)})`);
        return {
            topic: cleanTopic,
            title: entry.count > 1 ? `${entry.title} (${entry.count} avisos)` : entry.title,
            message: lines.join('\n').slice(0, MESSAGE_MAX_CHARS),
            priority: entry.priority,
            ...(entry.tags.length ? { tags: entry.tags } : {}),
        };
    }

    async function post(entry) {
        try {
            const response = await fetchImpl(cleanServerUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify(buildPayload(entry, now())),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (response?.ok) return { ok: true, status: response.status };
            const status = response?.status ?? 0;
            const rawRetry = response?.headers?.get?.('retry-after');
            const seconds = Number(rawRetry);
            const retryAfterMs = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(rawRetry) - now();
            return { ok: false, status, error: `HTTP ${status}`, retryAfterMs: retryAfterMs > 0 ? retryAfterMs : 0 };
        } catch (err) {
            return { ok: false, error: errorText(err) };
        }
    }

    async function deliver(entry, { retry = true } = {}) {
        inFlight.add(entry.key);
        const { retryAfterMs = 0, ...result } = await post(entry);
        inFlight.delete(entry.key);
        const at = now();
        lastAttemptAt = at;
        if (result.ok) {
            rollDay(at);
            sentToday += 1;
            failures = 0;
            blockedUntil = 0;
            lastSentAt = at;
            lastError = '';
            const previous = lastSentByKey.get(entry.key);
            lastSentByKey.delete(entry.key);
            lastSentByKey.set(entry.key, { at, streak: previous && at - previous.at < REPEAT_RESET_MS ? previous.streak + 1 : 0 });
        } else {
            lastError = result.error;
            lastErrorAt = at;
            const retriable = !result.status || result.status === 408 || result.status === 429 || result.status >= 500;
            if (retry && retriable && !closed) {
                failures += 1;
                const cap = result.status === 429 ? LIMITED_RETRY_MAX_MS : RETRY_MAX_MS;
                blockedUntil = at + Math.max(retryAfterMs, Math.min(cap, retryBaseMs * 2 ** Math.min(failures - 1, 20)));
                enqueue(entry, at);
                result.queued = true;
            } else if (retry) {
                dropped += entry.count;
            }
        }
        schedule();
        return result;
    }

    async function drain() {
        if (draining || closed) return;
        draining = true;
        try {
            const at = now();
            for (const [key, entry] of pending) {
                if (at - entry.firstAt <= maxAgeMs) continue;
                pending.delete(key);
                dropped += entry.count;
            }
            if (at < blockedUntil) return;
            const due = [...pending.values()]
                .filter((entry) => entry.dueAt <= at)
                .sort((a, b) => Number(b.high) - Number(a.high) || a.firstAt - b.firstAt)[0];
            if (due) {
                pending.delete(due.key);
                if (!due.isDigest && overBudget(due.high, at)) addToDigest(due, at);
                else await deliver(due);
            } else if (digest && digest.dueAt <= at) {
                await deliver(takeDigest());
            }
        } finally {
            draining = false;
            schedule();
        }
    }

    /** `group` separa assuntos do mesmo evento, para um não segurar o outro. `important` usa a reserva do dia sem mudar o toque. */
    async function notify({
        account = 'default',
        event = 'info',
        group = '',
        title = 'Nexo PokeBot',
        message = '',
        priority = 3,
        tags = [],
        force = false,
        important = false,
    } = {}) {
        if (closed) return { ok: false, error: 'closed' };
        if (!cleanTopic) return { ok: false, error: 'Push topic is required' };
        if (typeof fetchImpl !== 'function') return { ok: false, error: 'fetchImpl must be a function' };

        const safeEvent = String(event ?? 'info');
        const safeTitle = sanitizeHeaderValue(title, 'Nexo PokeBot');
        const safeMessage = String(message ?? '');
        const shiny = isShinyEvent(safeEvent);
        const numPriority = Number(priority);
        const safePriority = Number.isFinite(numPriority) ? Math.min(5, Math.max(1, Math.round(numPriority))) : 3;
        const at = now();
        const entry = {
            key: `${account ?? 'default'}:${safeEvent}:${group}${shiny ? `:${safeTitle}:${safeMessage}` : ''}`,
            title: safeTitle,
            messages: [safeMessage],
            count: 1,
            priority: safePriority,
            high: shiny || important || safePriority >= 4,
            tags: (Array.isArray(tags) ? tags : String(tags ?? '').split(',')).map((tag) => sanitizeHeaderValue(tag)).filter(Boolean),
            firstAt: at,
        };
        if (force) return deliver(entry, { retry: false });

        pruneSent(at);
        if (overBudget(entry.high, at)) {
            addToDigest(entry, at);
            schedule();
            return { ok: false, skipped: true, queued: true, reason: 'daily_budget' };
        }
        const dueAt = inFlight.has(entry.key) ? at + minIntervalMs : readyAt(entry.key);
        if (dueAt > at || blockedUntil > at || pending.has(entry.key)) {
            enqueue(entry, Math.max(at, dueAt));
            schedule();
            return { ok: false, skipped: true, queued: true, reason: blockedUntil > at ? 'waiting_retry' : 'rate_limited' };
        }
        return deliver(entry);
    }

    // Quem aperta o botão está olhando a tela: tenta na hora e mostra a falha, sem ir para a fila.
    async function sendTestPush() {
        return notify({
            account: 'system',
            event: `test_push_${now()}`,
            title: 'Nexo PokeBot: aviso de teste',
            message: 'Os avisos do PC estão chegando neste celular, dentro e fora de casa.',
            priority: 3,
            tags: ['white_check_mark', 'bell'],
            force: true,
        });
    }

    function getStatus() {
        rollDay(now());
        return {
            lastSentAt,
            lastError,
            lastErrorAt,
            pending: pending.size + (digest ? 1 : 0),
            dropped,
            sentToday,
            dailyBudget,
            retryAt: pending.size && blockedUntil > now() ? blockedUntil : 0,
        };
    }

    function close() {
        closed = true;
        clearTimeout(timer);
        timer = null;
        pending.clear();
        digest = null;
    }

    return {
        topic: cleanTopic,
        serverUrl: cleanServerUrl,
        notify,
        sendTestPush,
        getStatus,
        close,
    };
}
