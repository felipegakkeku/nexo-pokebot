// SPDX-License-Identifier: AGPL-3.0-only
// Alertas de observação. A avaliação não executa ações sobre a conta.

const SAMPLE_MS = 10_000;
const HOLD_MS = 10_000;
const COOLDOWN_MS = 60_000;
const BALLS = { 1: 'Poke Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball' };
const TOKEN_WARN_MS = 2 * 3_600_000;
const FLAGS = ['loss', 'lowStock', 'emptyStock', 'connection', 'blocked', 'tokenExpiry'];

export function normalizeFarmAlerts(value = {}) {
    value ??= {};
    const limit = (key, fallback, min, max) => {
        const raw = value[key];
        const n = raw === '' || raw === null || raw === undefined ? fallback : Number(raw);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    };
    return {
        ...Object.fromEntries(FLAGS.map((key) => [key, value[key] === true])),
        windowMinutes: limit('windowMinutes', 10, 2, 60),
        lossPerHour: limit('lossPerHour', 5_000, 1, 1_000_000_000),
        lowQty: limit('lowQty', 10, 1, 10_000),
    };
}

export function createFarmAlertMonitor() {
    const accounts = new Map();
    return (account, snap, now = Date.now()) => {
        if (!snap) return [];
        const pref = snap.config?.farmAlerts;
        const identity = snap.session?.contaId ?? snap.session?.nick;
        if (!identity || !FLAGS.some((key) => pref?.[key])) {
            accounts.delete(account);
            return [];
        }
        const settings = JSON.stringify(pref);
        let accountState = accounts.get(account);
        if (accountState?.identity !== identity || accountState?.settings !== settings) {
            accountState = { identity, settings, samples: [], alarms: {}, online: false };
            accounts.set(account, accountState);
        }
        const { samples, alarms } = accountState;
        const online = snap.status === 'connected' || snap.status === 'bridge';
        if (online) accountState.online = true;
        const signals = {
            connection: pref.connection && (snap.status === 'error' || (snap.status === 'disconnected' && accountState.online))
                ? { title: 'Falha de conexão', text: snap.lastError || 'A conta perdeu a conexão com o jogo.', section: 'connections' } : null,
        };
        const rawExp = Number(snap.session?.exp || 0);
        const expMs = rawExp > 0 && rawExp < 1e12 ? rawExp * 1000 : rawExp;
        const tokenLeftMs = expMs - now;
        signals.tokenExpiry = pref.tokenExpiry && expMs > 0 && tokenLeftMs <= TOKEN_WARN_MS
            ? {
                title: 'Sessão perto de vencer',
                text: tokenLeftMs <= 0
                    ? 'A sessão já passou da validade. Reabra o jogo no navegador para renovar.'
                    : `A sessão vence em ~${Math.max(1, Math.round(tokenLeftMs / 60_000))} min. Reabra o jogo no navegador para renovar.`,
                section: 'connections',
            } : null;
        const data = snap.farmAlertData;
        const stats = snap.stats;
        if (online && data && stats && snap.lastGameDataAt > 0 && now - snap.lastGameDataAt <= 45_000) {
            const ball = BALLS[data.ballId];
            const qty = data.ballQty;
            const newest = samples.at(-1);
            if (newest && (stats.uptimeSec < newest.uptime || stats.kills < newest.kills || now < newest.at || now - newest.at > SAMPLE_MS * 3)) {
                samples.length = 0;
            }
            if (!samples.length || now - samples.at(-1).at >= SAMPLE_MS) {
                samples.push({ at: now, uptime: stats.uptimeSec, kills: stats.kills, gold: stats.netGold, use: data.ballUse });
            }
            const windowMs = pref.windowMinutes * 60_000;
            const last = samples.at(-1);
            while (samples.length > 1 && samples[1].at <= last.at - windowMs) samples.shift();
            const first = samples[0];
            const middle = samples.find((sample) => sample.at - first.at >= windowMs / 2);
            const use = Number(last.use?.[data.ballId] || 0) - Number(first.use?.[data.ballId] || 0);
            const estimate = use >= 3 && Number.isFinite(qty) && qty >= 0 && last.at - first.at >= 60_000
                ? Math.ceil(qty * (last.at - first.at) / (60_000 * use)) : 0;
            const stockMessage = `${ball} · ${qty}${estimate ? ` · ~${estimate} min` : ''}`;
            signals.lowStock = pref.lowStock && ball && qty > 0 && qty <= pref.lowQty
                ? { title: 'Estoque baixo', text: stockMessage, section: 'automation', stock: data.ballId } : null;
            signals.emptyStock = pref.emptyStock && ball && qty === 0
                ? { title: 'Estoque zerado', text: stockMessage, section: 'automation', stock: data.ballId } : null;
            signals.blocked = pref.blocked && data.restockBlocked
                ? { title: 'Reposição bloqueada', text: 'A reposição está aguardando saldo acima da reserva.', section: 'automation' } : null;
            const rate = (a, b) => (b.at > a.at ? (b.gold - a.gold) * 3_600_000 / (b.at - a.at) : 0);
            // Ambas as metades precisam de atividade e perda, para um gasto pontual não disparar.
            const enough = middle && middle.at > first.at && last.at > middle.at
                && last.at - first.at >= windowMs && last.uptime - first.uptime >= windowMs * .8 / 1000
                && middle.kills - first.kills >= 3 && last.kills - middle.kills >= 3;
            signals.loss = pref.loss && enough && rate(first, middle) <= -pref.lossPerHour && rate(middle, last) <= -pref.lossPerHour
                ? { title: 'Prejuízo no farm', text: `${Math.round(rate(first, last))} gold/h · ${pref.windowMinutes} min`, section: 'automation' } : null;
        } else {
            samples.length = 0;
        }
        const events = [];
        for (const [key, signal] of Object.entries(signals)) {
            const alarm = alarms[key] ??= {};
            if (!signal || !alarm.present || signal.stock !== alarm.stock) {
                alarm.active = false;
                alarm.since = now;
                alarm.stock = signal?.stock;
            }
            alarm.present = Boolean(signal);
            if (!signal) continue;
            alarm.since ??= now;
            if (alarm.since > now) alarm.since = now;
            if (alarm.active || now - alarm.since < HOLD_MS || now - (alarm.lastAt ?? -Infinity) < COOLDOWN_MS) continue;
            Object.assign(alarm, { active: true, lastAt: now });
            events.push(signal);
        }
        return events;
    };
}
