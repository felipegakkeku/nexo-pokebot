// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Previsao dos buffs das lives: quando deve sair a proxima compra de cada um e quantas horas por dia a renda
// medida sustenta. E estimativa para a tela; nenhuma compra depende deste arquivo.
import { needsBuffRedeem, normalizeBuffPriority, resolveEffectiveThresholdMin } from '../modules/live-rewards.js';

/** Com menos de um dia medido a renda ainda muda demais para prever. */
export const FORECAST_MIN_MEASURED_MIN = 24 * 60;
/** Passo da conta: o Nexo espera 5 min entre duas compras do mesmo buff. */
const STEP_MIN = 5;
const HORIZON_MIN = 48 * 60;
const CACHE_MS = 30_000;
/** Menos que isto por dia e sobra de arredondamento, nao buff. */
const MIN_HOURS_PER_DAY = 0.25;

const PLATFORMS = ['twitch', 'kick'];
const other = (platform) => (platform === 'kick' ? 'twitch' : 'kick');

const median = (list) => {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    return sorted[Math.floor((sorted.length - 1) / 2)];
};

/** Pontos por hora de buff na plataforma: o melhor pacote de cada canal e, entre os canais, o valor do meio. */
function costPerHour(channels, kind) {
    return median(channels.flatMap((c) => {
        const packs = (c.prices?.[kind] || []).filter((p) => p.hours > 0 && p.cost > 0);
        return packs.length ? [Math.min(...packs.map((p) => p.cost / p.hours))] : [];
    }));
}

/** O pacote que o Nexo compraria com este saldo, ou null se ainda nao da. Segue a escolha de pickRewardForChannel. */
function pickPackage(packs, balance, tier, deficitMin) {
    const hour = /^(\d+)h$/.exec(tier);
    const exact = hour && packs.find((p) => p.hours === Number(hour[1]));
    if (exact) return exact.cost <= balance ? exact : null;
    const affordable = packs.filter((p) => p.cost <= balance);
    if (!affordable.length) return null;
    if (tier === 'largest') return affordable.at(-1);
    if (tier !== 'smart') return packs[0].cost <= balance ? packs[0] : null;
    const deficitHours = Math.max(1, Math.ceil(deficitMin / 60));
    return affordable.filter((p) => p.hours <= deficitHours).at(-1) || affordable[0];
}

/** Anda no tempo com os saldos de agora ate achar a primeira compra de cada buff. */
function simulateFirstBuys({ kinds, channels, remaining, perHour, liveConfig, tier }) {
    const left = Object.fromEntries(kinds.map((k) => [k, Math.max(0, Number(remaining[k]) || 0)]));
    const wallets = channels.filter((c) => typeof c.balance === 'number').map((c) => ({
        channel: c.channel,
        balance: c.balance,
        weight: c.earning ? Math.max(1, Number(c.perHour) || 0) : 0,
        packs: Object.fromEntries(kinds.filter((k) => (c.kinds || kinds).includes(k) && c.prices?.[k]?.length)
            .map((k) => [k, [...c.prices[k]].sort((a, b) => a.cost - b.cost)])),
    }));
    // O que se sabe com seguranca e a renda da plataforma: ela se divide entre as lives abertas agora
    const weights = wallets.reduce((sum, w) => sum + w.weight, 0);
    const first = {};
    for (let t = 0; t <= HORIZON_MIN && Object.keys(first).length < kinds.length; t += STEP_MIN) {
        if (t > 0) {
            for (const k of kinds) left[k] = Math.max(0, left[k] - STEP_MIN);
            if (weights) for (const w of wallets) w.balance += (perHour * w.weight / weights) * (STEP_MIN / 60);
        }
        const bought = new Set();
        for (const w of wallets) {
            for (const kind of kinds) {
                if (!w.packs[kind] || !needsBuffRedeem(left[kind], liveConfig, kind)) continue;
                const deficit = resolveEffectiveThresholdMin(liveConfig, kind) - left[kind];
                const pack = bought.has(kind) ? null : pickPackage(w.packs[kind], w.balance, tier, deficit);
                if (pack) {
                    w.balance -= pack.cost;
                    left[kind] += pack.hours * 60;
                    bought.add(kind);
                    first[kind] ||= { inMin: t, channel: w.channel };
                }
                // Com o gestor ligado, o canal guarda pontos para o buff da frente ate ele bater a meta
                if (liveConfig.smartBalance === true && needsBuffRedeem(left[kind], liveConfig, kind)) break;
            }
        }
    }
    return { first, earning: weights > 0 };
}

/** Reparte a renda entre os buffs: o da frente leva o que precisa para o dia todo, o seguinte fica com a sobra. */
function shareIncome(kinds, costs, perHour, smart) {
    const priced = kinds.filter((k) => costs[k]);
    // Sem o gestor ninguem guarda pontos: o buff mais barato leva primeiro
    const queue = smart ? priced : [...priced].sort((a, b) => costs[a] - costs[b]);
    let rest = perHour;
    const hours = {};
    for (const k of queue) {
        const spend = Math.min(rest, costs[k]);
        const h = (spend / costs[k]) * 24;
        hours[k] = h < MIN_HOURS_PER_DAY ? 0 : h;
        rest -= spend;
    }
    return { hours, queue };
}

/**
 * Previsao dos buffs marcados. Funcao pura.
 * @param {object} input
 * @param {object} input.liveConfig Mesmos campos que as compras usam (smartBalance, targetHours, buffPriority, guardThresholdMin).
 * @param {string} [input.tier] Tamanho de pacote escolhido na conta.
 * @param {Record<string, object|null>} input.platforms Por plataforma: { kinds, measuredMin, livePct, perHour, remaining, channels }.
 *   `channels`: [{ channel, balance, perHour, earning, kinds, prices }]. Plataforma null fica de fora.
 * @returns {Record<string, object|null>} Por plataforma: { status, measuredMin, rows, warning } ou null sem buff marcado.
 */
export function forecastBuffs({ liveConfig = {}, tier = 'smart', platforms = {} } = {}) {
    const order = normalizeBuffPriority(liveConfig.buffPriority);
    const smart = liveConfig.smartBalance === true;
    const facts = Object.fromEntries(PLATFORMS.map((platform) => {
        const p = platforms[platform];
        if (!p?.kinds?.length) return [platform, null];
        const channels = p.channels || [];
        const measured = p.measuredMin >= FORECAST_MIN_MEASURED_MIN && typeof p.perHour === 'number';
        return [platform, {
            ...p, channels, measured,
            kinds: order.filter((k) => p.kinds.includes(k)),
            // Renda por hora do dia inteiro: desconta o tempo sem nenhuma live aberta
            dayPerHour: measured ? p.perHour * Math.min(1, p.livePct ?? 1) : 0,
            costs: Object.fromEntries(order.map((k) => [k, costPerHour(channels, k)])),
        }];
    }));

    return Object.fromEntries(PLATFORMS.map((platform) => {
        const f = facts[platform];
        if (!f) return [platform, null];
        const base = { measuredMin: f.measuredMin || 0, rows: [], warning: null };
        if (!f.measured) return [platform, { ...base, status: 'measuring' }];
        if (!f.kinds.some((k) => f.costs[k])) return [platform, { ...base, status: 'no-price' }];

        const { hours, queue } = shareIncome(f.kinds, f.costs, f.dayPerHour, smart);
        const sim = f.remaining
            ? simulateFirstBuys({ kinds: queue, channels: f.channels, remaining: f.remaining, perHour: f.perHour, liveConfig, tier })
            : null;
        const rows = f.kinds.map((kind) => {
            if (!f.costs[kind]) return { kind, status: 'no-price' };
            const buy = sim?.first[kind];
            const row = { kind, status: 'ok', hoursPerDay: hours[kind], nextInMin: buy ? buy.inMin : null, channel: buy?.channel || null };
            if (!buy) row.wait = !sim ? 'no-status' : sim.earning ? 'far' : 'no-live';
            return row;
        });

        const needed = queue.reduce((sum, k) => sum + f.costs[k], 0);
        let warning = null;
        if (needed > f.dayPerHour) {
            const covered = queue.filter((k) => hours[k] > 0);
            const last = covered.at(-1) || null;
            const o = facts[other(platform)];
            const short = queue.filter((k) => hours[k] < 24);
            // Sugestao so quando muda alguma coisa: preco menor e que cabe na outra plataforma, ou a ordem dos buffs
            const cheaper = short.find((k) => o?.measured && o.costs[k] && o.costs[k] <= f.costs[k] * 0.9 && o.costs[k] <= o.dayPerHour);
            const first = short.find((k) => k !== queue[0] && f.costs[k] <= f.dayPerHour);
            warning = {
                needed: Math.round(needed), income: Math.round(f.dayPerHour),
                kind: last, hoursPerDay: last ? hours[last] : 0, without: queue.filter((k) => hours[k] === 0),
                hint: cheaper ? { type: 'cheaper', kind: cheaper, platform: other(platform) } : first ? { type: 'order', kind: first } : null,
            };
        }
        return [platform, { ...base, status: 'ok', rows, warning }];
    }));
}

/**
 * Liga a previsao ao retrato das lives. O retrato sai varias vezes por minuto e a conta so muda devagar:
 * o resultado vale por 30 s ou ate a configuracao mudar.
 * @param {ReturnType<import('./live-income.mjs').createLiveIncome>} income Medicao da conta.
 */
export function createForecastReader(income, now = Date.now) {
    let cached = null;
    return ({ liveConfig, tier, active, channelRewards, channels, remaining }) => {
        if (!active) return null;
        const key = JSON.stringify([liveConfig, tier, channelRewards]);
        if (cached && cached.key === key && now() - cached.at < CACHE_MS) return cached.value;
        const m = income.summary();
        const view = (platform, watch, token, kinds) => {
            if (!watch || !token) return null;
            const open = income.openChannels(platform);
            return {
                kinds, perHour: m[platform].perHour, measuredMin: m[platform].onMin,
                livePct: m[platform].seenMin > 0 ? m[platform].onMin / m[platform].seenMin : 1,
                remaining: remaining(platform),
                channels: channels.filter((c) => c.platform === platform).map((c) => ({
                    channel: c.channel, balance: c.balance, kinds: c.effectiveKinds, earning: open.has(c.key),
                    perHour: m.channels[c.key]?.perHour ?? null, prices: m.channels[c.key]?.prices || null,
                })),
            };
        };
        const value = forecastBuffs({
            liveConfig, tier,
            platforms: {
                twitch: view('twitch', liveConfig.watchTwitch, liveConfig.hasTwitchToken, liveConfig.twitchRewards),
                kick: view('kick', liveConfig.watchKick, liveConfig.hasKickToken, liveConfig.kickRewards),
            },
        });
        cached = { key, at: now(), value };
        return value;
    };
}
