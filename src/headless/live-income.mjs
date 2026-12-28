// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Medicao das lives: quantos pontos cada canal rende, separando o que veio de assistir e o que veio de
// caixinha, quanto custam os pacotes e por quanto tempo cada buff ficou ativo. So anota: nenhuma compra
// depende deste arquivo. Um arquivo por conta, com soma por dia.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { writeFileAtomic } from './atomic-write.mjs';

export const LIVE_INCOME_FILE = '.pokebot-live-income.json';
const VERSION = 1;
const KEEP_DAYS = 14;
const KEEP_BUYS = 100;
const SAVE_EVERY_MS = 5 * 60_000;
/** Com muitas lives a volta da Kick da um sinal a cada ~4 min; um buraco maior que isto nao conta como assistido. */
const WATCH_GAP_MS = 8 * 60_000;
/** Logo depois de caixinha ou compra o servidor ainda pode responder o saldo antigo: essa leitura nao vale. */
const SETTLE_MS = 15_000;
/** A Twitch credita com atraso: ganho visto ate este tempo depois do ultimo sinal ainda e de assistir. */
const CREDIT_LAG_MS = 8 * 60_000;
/** Aviso de caixinha clicada fora do ciclo: vale para o ganho recem-lido ou para o proximo. */
const CHEST_NOTE_MS = 10 * 60_000;
/** Bonus da Twitch por assistir a varias transmissoes seguidas: vem de uma vez e nao e ritmo de assistir. */
const TWITCH_STREAKS = [450, 400, 350, 300];
/** O maximo que assistir renderia entre duas leituras, com folga: 20 pontos a cada 5 min, mais dois creditos. */
const watchCeiling = (ms) => 40 + Math.ceil(Math.max(0, ms) / 300_000) * 20;
/** Antes disso a media por hora ainda balanca demais para mostrar. */
export const MIN_RATE_MS = 3_600_000;

const PLATFORMS = ['twitch', 'kick'];
const KINDS = ['shiny', 'captura', 'xp'];
const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
const dayKey = (at) => {
    const d = new Date(at);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const CHANNEL_FIELDS = ['watch', 'chest', 'other', 'chests', 'watchMs', 'spent', 'buys'];
const emptyChannel = () => Object.fromEntries(CHANNEL_FIELDS.map((f) => [f, 0]));
const emptyPlatform = () => ({ onMs: 0, seenMs: 0, active: { shiny: 0, captura: 0, xp: 0 }, byOpen: {} });
const emptyDay = () => ({ channels: {}, twitch: emptyPlatform(), kick: emptyPlatform() });

function cleanDay(raw) {
    const day = emptyDay();
    for (const [key, value] of Object.entries(raw?.channels || {})) {
        if (!/^(twitch|kick):./.test(key)) continue;
        day.channels[key] = Object.fromEntries(CHANNEL_FIELDS.map((f) => [f, num(value?.[f])]));
    }
    for (const platform of PLATFORMS) {
        const src = raw?.[platform] || {};
        day[platform].onMs = num(src.onMs);
        day[platform].seenMs = num(src.seenMs);
        for (const kind of KINDS) day[platform].active[kind] = num(src.active?.[kind]);
        for (const [n, v] of Object.entries(src.byOpen || {})) {
            if (Number(n) > 0) day[platform].byOpen[n] = { ms: num(v?.ms), points: num(v?.points) };
        }
    }
    return day;
}

function load(filePath) {
    const data = { days: {}, prices: {}, buys: [] };
    if (!filePath) return data;
    try {
        const raw = JSON.parse(readFileSync(filePath, 'utf8'));
        if (raw?.version !== VERSION) return data;
        for (const [key, day] of Object.entries(raw.days || {})) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(key)) data.days[key] = cleanDay(day);
        }
        if (raw.prices && typeof raw.prices === 'object') data.prices = raw.prices;
        if (Array.isArray(raw.buys)) data.buys = raw.buys.filter((b) => b && PLATFORMS.includes(b.platform) && num(b.at) > 0).slice(-KEEP_BUYS);
    } catch { /* ausente ou corrompido: comeca a medir de novo */ }
    return data;
}

/**
 * @param {object} [options]
 * @param {string|null} [options.filePath] Arquivo da conta; null mede so em memoria.
 * @param {() => number} [options.now] Relogio.
 */
export function createLiveIncome({ filePath = null, now = Date.now } = {}) {
    const data = load(filePath);
    // Saldos de referencia ficam so em memoria: depois de reabrir, a primeira leitura vira a base, e o que
    // mudou com o Nexo fechado (ou com outra conta conectada) nao entra como ganho.
    const live = new Map();
    const platformSeen = { twitch: 0, kick: 0 };
    const buffSeen = { twitch: 0, kick: 0 };
    let dirty = false;
    let savedAt = now();
    let cached = null;

    const track = (platform, channel) => {
        const key = `${platform}:${String(channel || '').trim().toLowerCase()}`;
        if (!live.has(key)) {
            live.set(key, { platform, points: null, readAt: 0, settledAt: 0, watchedAt: 0, watchStart: 0, pendingChest: 0, pendingAt: 0, lastGain: null });
        }
        return [key, live.get(key)];
    };
    const today = (at) => {
        const key = dayKey(at);
        if (!data.days[key]) {
            data.days[key] = emptyDay();
            for (const old of Object.keys(data.days).sort().slice(0, -KEEP_DAYS)) delete data.days[old];
        }
        return data.days[key];
    };
    const channelDay = (key, at) => (today(at).channels[key] ||= emptyChannel());
    const touch = (at) => {
        dirty = true;
        cached = null;
        if (at - savedAt >= SAVE_EVERY_MS) flush();
    };
    const openNow = (platform, at) => [...live.values()].filter((c) => c.platform === platform && c.watchedAt && at - c.watchedAt <= WATCH_GAP_MS).length;

    /** Saldo lido do servidor. `askedAt` e quando a pergunta saiu, para descartar resposta atrasada. */
    function balance(platform, channel, points, askedAt = now()) {
        if (typeof points !== 'number' || !Number.isFinite(points)) return;
        const [key, c] = track(platform, channel);
        if (c.settledAt && askedAt < c.settledAt + SETTLE_MS) return;
        if (askedAt < c.readAt) return;
        const at = now();
        const before = c.points;
        const previousReadAt = c.readAt;
        c.points = points;
        c.readAt = askedAt;
        if (before === null || points <= before) return;
        let gain = points - before;
        const row = channelDay(key, at);
        if (c.pendingChest && at - c.pendingAt <= CHEST_NOTE_MS) {
            const fromChest = Math.min(gain, c.pendingChest);
            row.chest += fromChest;
            gain -= fromChest;
        }
        c.pendingChest = 0;
        const streak = platform === 'twitch' && gain > watchCeiling(askedAt - previousReadAt) ? TWITCH_STREAKS.find((v) => v <= gain) || 0 : 0;
        row.other += streak;
        gain -= streak;
        if (gain > 0) {
            // So conta como assistir quando o intervalo inteiro entre as duas leituras foi assistido: ponto que
            // entrou com o canal fechado aparece na primeira leitura depois de reabrir e nao e do Nexo.
            const watched = c.watchedAt > 0 && at - c.watchedAt <= CREDIT_LAG_MS && previousReadAt >= c.watchStart - CREDIT_LAG_MS;
            row[watched ? 'watch' : 'other'] += gain;
            c.lastGain = watched ? { amount: gain, at, row } : null;
            const open = openNow(platform, at);
            if (watched && open) (today(at)[platform].byOpen[open] ||= { ms: 0, points: 0 }).points += gain;
        }
        touch(at);
    }

    /** Caixinha resgatada pelo ciclo: o valor ja e certo e o saldo de referencia anda junto. */
    function chest(platform, channel, amount = 50) {
        const at = now();
        const [key, c] = track(platform, channel);
        const row = channelDay(key, at);
        row.chest += amount;
        row.chests += 1;
        if (c.points !== null) c.points += amount;
        c.settledAt = at;
        touch(at);
    }

    /** Caixinha clicada na janela do chat: o saldo so aparece na leitura seguinte, ou ja apareceu na anterior. */
    function chestSeen(platform, channel, amount = 50) {
        const at = now();
        const [key, c] = track(platform, channel);
        channelDay(key, at).chests += 1;
        const recent = c.lastGain;
        if (recent && recent.amount >= amount && at - recent.at <= 60_000) {
            recent.row.watch = Math.max(0, recent.row.watch - amount);
            recent.row.chest += amount;
            c.lastGain = null;
        } else {
            c.pendingChest += amount;
            c.pendingAt = at;
        }
        touch(at);
    }

    /** Compra de buff confirmada. `what` diz o buff e quantos minutos vieram, para o historico curto. */
    function redeem(platform, channel, cost, what = null) {
        const at = now();
        const [key, c] = track(platform, channel);
        const row = channelDay(key, at);
        row.spent += num(cost);
        row.buys += 1;
        if (KINDS.includes(what?.kind)) {
            data.buys.push({ at, platform, channel: key.slice(platform.length + 1), kind: what.kind, minutes: num(what.minutes), cost: num(cost) });
            data.buys.splice(0, data.buys.length - KEEP_BUYS);
        }
        if (c.points !== null) c.points = Math.max(0, c.points - num(cost));
        c.settledAt = at;
        touch(at);
    }

    /** O canal esta sendo assistido agora (ping aceito na Twitch, conexao aberta na Kick). */
    function watching(platform, channel) {
        const at = now();
        const [key, c] = track(platform, channel);
        const gap = c.watchedAt ? at - c.watchedAt : 0;
        if (!c.watchedAt || gap > WATCH_GAP_MS) c.watchStart = at;
        else if (gap > 0) channelDay(key, at).watchMs += gap;
        c.watchedAt = at;
        const since = platformSeen[platform] ? at - platformSeen[platform] : 0;
        if (since > 0 && since <= WATCH_GAP_MS) {
            const p = today(at)[platform];
            p.onMs += since;
            (p.byOpen[openNow(platform, at)] ||= { ms: 0, points: 0 }).ms += since;
        }
        platformSeen[platform] = at;
        touch(at);
    }

    /** Pacotes a venda no canal: { shiny: [{ hours, cost }], ... }. */
    function prices(platform, channel, byKind) {
        const [key] = track(platform, channel);
        const next = {};
        for (const kind of KINDS) if (byKind?.[kind]?.length) next[kind] = byKind[kind];
        if (!Object.keys(next).length || JSON.stringify(data.prices[key]) === JSON.stringify(next)) return;
        data.prices[key] = next;
        touch(now());
    }

    /** Minutos restantes de cada buff: soma o tempo em que cada um esteve ativo. */
    function buffs(platform, remainingMin) {
        const at = now();
        const since = buffSeen[platform] ? at - buffSeen[platform] : 0;
        buffSeen[platform] = at;
        if (since <= 0 || since > WATCH_GAP_MS) return;
        const p = today(at)[platform];
        p.seenMs += since;
        for (const kind of KINDS) if (num(remainingMin?.[kind]) > 0) p.active[kind] += since;
        touch(at);
    }

    /** Outra conta da plataforma foi conectada: os saldos de antes nao servem de referencia. */
    function forget(platform) {
        for (const [key, c] of live) if (c.platform === platform) live.delete(key);
        platformSeen[platform] = 0;
    }

    /** Soma de todos os dias guardados. Taxas por hora so aparecem com pelo menos 1 h medida. */
    function summary() {
        if (cached) return cached;
        const channels = {};
        const platforms = {};
        const days = Object.keys(data.days).sort();
        for (const platform of PLATFORMS) {
            const total = { ...emptyChannel(), ...emptyPlatform() };
            for (const day of Object.values(data.days)) {
                const p = day[platform];
                total.onMs += p.onMs;
                total.seenMs += p.seenMs;
                for (const kind of KINDS) total.active[kind] += p.active[kind];
                for (const [n, v] of Object.entries(p.byOpen)) {
                    const o = (total.byOpen[n] ||= { ms: 0, points: 0 });
                    o.ms += v.ms;
                    o.points += v.points;
                }
                for (const [key, row] of Object.entries(day.channels)) {
                    if (!key.startsWith(`${platform}:`)) continue;
                    const sum = (channels[key] ||= emptyChannel());
                    for (const f of CHANNEL_FIELDS) {
                        sum[f] += row[f];
                        total[f] += row[f];
                    }
                }
            }
            const { onMs, seenMs, active, byOpen } = total;
            platforms[platform] = {
                watch: total.watch, chest: total.chest, other: total.other, chests: total.chests, spent: total.spent, buys: total.buys,
                onMin: Math.floor(onMs / 60_000), seenMin: Math.floor(seenMs / 60_000),
                // Renda completa: o bonus (sequencia, raid) tambem paga buff
                perHour: onMs >= MIN_RATE_MS ? Math.round((total.watch + total.chest + total.other) / (onMs / 3_600_000)) : null,
                activePct: seenMs >= MIN_RATE_MS ? Object.fromEntries(KINDS.map((k) => [k, Math.round((active[k] / seenMs) * 100)])) : null,
                byOpen: Object.entries(byOpen).filter(([, v]) => v.ms >= MIN_RATE_MS)
                    .map(([open, v]) => ({ open: Number(open), perHour: Math.round(v.points / (v.ms / 3_600_000)) })),
            };
        }
        for (const [key, row] of Object.entries(channels)) {
            channels[key] = {
                watch: row.watch, chest: row.chest, other: row.other, chests: row.chests, spent: row.spent,
                watchMin: Math.floor(row.watchMs / 60_000),
                perHour: row.watchMs >= MIN_RATE_MS ? Math.round((row.watch + row.chest + row.other) / (row.watchMs / 3_600_000)) : null,
                prices: data.prices[key] || null,
            };
        }
        cached = { since: days[0] || null, channels, ...platforms };
        return cached;
    }

    /** Canais assistidos agora, como "plataforma:canal". */
    function openChannels(platform) {
        const at = now();
        return new Set([...live].filter(([, c]) => c.platform === platform && c.watchedAt && at - c.watchedAt <= WATCH_GAP_MS).map(([key]) => key));
    }

    /** Ultimas compras, da mais antiga para a mais nova. */
    const history = () => data.buys.map((b) => ({ ...b }));

    function flush() {
        if (!dirty || !filePath) return;
        savedAt = now();
        try {
            mkdirSync(dirname(filePath), { recursive: true });
            writeFileAtomic(filePath, `${JSON.stringify({ version: VERSION, ...data })}\n`, { encoding: 'utf8', mode: 0o600 });
            dirty = false;
        } catch { /* tenta de novo na proxima gravacao; a medicao segue em memoria */ }
    }

    return { balance, chest, chestSeen, redeem, watching, prices, buffs, forget, summary, openChannels, history, flush };
}
