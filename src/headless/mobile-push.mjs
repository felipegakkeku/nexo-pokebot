import crypto from 'node:crypto';

const DEFAULT_SERVER_URL = 'https://ntfy.sh';
const DEFAULT_MIN_INTERVAL_MS = 8000;
const REQUEST_TIMEOUT_MS = 5000;

function sanitizeHeaderValue(value, fallback = '') {
    const str = String(value ?? fallback).replace(/[\r\n]+/g, ' ').trim();
    return str || fallback;
}

function isShinyEvent(event) {
    return String(event ?? '').toLowerCase().includes('shiny');
}

export function createRemotePushTopic() {
    return `nexo-pb-${crypto.randomBytes(24).toString('hex')}`;
}

export function createRemotePushNotifier({
    topic,
    serverUrl = DEFAULT_SERVER_URL,
    fetchImpl = fetch,
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
} = {}) {
    const cleanServerUrl = String(serverUrl || DEFAULT_SERVER_URL).replace(/\/+$/, '');
    const cleanTopic = String(topic || '').trim();
    const lastSentByKey = new Map();

    async function notify({
        account = 'default',
        event = 'info',
        title = 'Nexo PokeBot',
        message = '',
        priority = 3,
        tags = [],
    } = {}) {
        if (!cleanTopic) {
            return { ok: false, error: 'Push topic is required' };
        }
        if (typeof fetchImpl !== 'function') {
            return { ok: false, error: 'fetchImpl must be a function' };
        }

        const safeAccount = String(account ?? 'default');
        const safeEvent = String(event ?? 'info');
        const safeTitle = sanitizeHeaderValue(title, 'Nexo PokeBot');
        const safeMessage = String(message ?? '');
        const shiny = isShinyEvent(safeEvent);
        const dedupKey = shiny
            ? `${safeAccount}:${safeEvent}:${safeTitle}:${safeMessage}`
            : `${safeAccount}:${safeEvent}`;

        const now = Date.now();
        const lastSentAt = lastSentByKey.get(dedupKey);
        if (lastSentAt !== undefined && now - lastSentAt < minIntervalMs) {
            return { ok: false, skipped: true, reason: 'rate_limited' };
        }

        const normalizedTags = Array.isArray(tags)
            ? tags.map((tag) => sanitizeHeaderValue(tag)).filter(Boolean).join(',')
            : sanitizeHeaderValue(tags);

        const url = `${cleanServerUrl}/${encodeURIComponent(cleanTopic)}`;
        const headers = {
            'Content-Type': 'text/plain; charset=utf-8',
            Title: safeTitle,
            Priority: String(priority ?? 3),
            Tags: normalizedTags,
        };

        try {
            const response = await fetchImpl(url, {
                method: 'POST',
                headers,
                body: safeMessage,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });

            if (!response || !response.ok) {
                const status = response?.status ?? 0;
                return { ok: false, status, error: `HTTP ${status}` };
            }

            lastSentByKey.set(dedupKey, Date.now());
            return { ok: true, status: response.status };
        } catch (err) {
            return {
                ok: false,
                error: err?.message ? String(err.message) : String(err),
            };
        }
    }

    async function sendTestPush() {
        return notify({
            account: 'system',
            event: `test_push_${Date.now()}`,
            title: 'Nexo PokeBot: Teste de Push',
            message: 'Notificacoes remotas 4G/5G configuradas com sucesso.',
            priority: 3,
            tags: ['white_check_mark', 'bell'],
        });
    }

    return {
        topic: cleanTopic,
        serverUrl: cleanServerUrl,
        notify,
        sendTestPush,
    };
}
