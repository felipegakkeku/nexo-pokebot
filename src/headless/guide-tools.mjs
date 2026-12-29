// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Ferramentas analiticas inspiradas no pokeidleguide.io:
// 1. Calculadora de XP e metas (nivel, evolucao, teto Nv+5, Treinador e Bestiario)
// 2. Precificador Inteligente (faixa P25/P50/P75, liquido, liquidez e tendencia 7d vs 30d)
// 3. Radar de Demanda (Shiny WishList comunitario local pela base de vendas)
// 4. Comparador "Vale a pena?" (ROI 0-10, delta XP/h, Ouro/h, Frag/h e tempo de retorno)

import {
    notaOf,
    ivTotalOf,
    depotValueOf,
    netOrbSale,
    SACRIFICIO_TETO_PONTOS,
    sacrificePointsOf,
} from './economy-advisor.mjs';
import { marketRulesOf, netOfListing } from './drop-router.mjs';
import { planFinalEvolution } from './evolution-plan.mjs';
import { analyzeNativeHunts } from './native-hunt-analyser.mjs';
import { isMegaSpeciesId, ehOuTemMega } from './pvp-meta.mjs';
import { priceKeyOf, priceKindOf } from './price-book.mjs';

const DAY_MS = 86_400_000;
const DEFAULT_XP_K = 61.24;

function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
}

function percentile(sorted, p) {
    if (!sorted.length) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = (sorted.length - 1) * clamp(p, 0, 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    const w = idx - lo;
    return Math.round(sorted[lo] * (1 - w) + sorted[hi] * w);
}

/**
 * Estima o XP necessario para subir do nivel `level` ao `level + 1`.
 * Quando ha referencia real do cliente (`ref.xpNext` e `ref.level`), calibra automaticamente a constante.
 * @param {number} level Nivel atual.
 * @param {{ level?: number, xpNext?: number }|null} [ref] Referencia viva da barra de XP.
 * @returns {number}
 */
export function xpForLevel(level, ref = null) {
    const lvRaw = Number(level);
    const lv = Math.max(1, Number.isFinite(lvRaw) ? Math.floor(lvRaw) : 1);
    const refLv = Number(ref?.level || 0);
    const refNext = Number(ref?.xpNext || 0);
    if (Number.isFinite(refNext) && refNext > 0 && Number.isFinite(refLv) && refLv > 0 && refLv === lv) return Math.round(refNext);
    const k = (Number.isFinite(refNext) && refNext > 0 && Number.isFinite(refLv) && refLv >= 10)
        ? clamp(refNext / (refLv * refLv), 20, 200)
        : DEFAULT_XP_K;
    return Math.max(100, Math.round(k * lv * lv));
}

/**
 * Soma o XP faltante de `(level, curXp)` ate `targetLevel`.
 * @param {number} level Nivel atual.
 * @param {number} targetLevel Nivel alvo.
 * @param {{ curXp?: number, xpNext?: number }|null} [ref] XP atual e teto do nivel atual.
 * @returns {number}
 */
export function xpRemainingToLevel(level, targetLevel, ref = null) {
    const startRaw = Number(level);
    const start = Math.max(1, Number.isFinite(startRaw) ? Math.floor(startRaw) : 1);
    const endRaw = Number(targetLevel);
    if (!Number.isFinite(endRaw)) return 0;
    const end = Math.min(start + 500_000, Math.max(start, Math.floor(endRaw)));
    if (end <= start) return 0;
    const refNext = Number(ref?.xpNext);
    const calRef = Number.isFinite(refNext) && refNext > 0 ? { level: start, xpNext: refNext } : null;
    const firstLevelNeed = xpForLevel(start, calRef);
    const curXpRaw = Number(ref?.curXp || 0);
    const curXp = Math.max(0, Math.min(firstLevelNeed, Number.isFinite(curXpRaw) ? curXpRaw : 0));
    let total = Math.max(0, firstLevelNeed - curXp);
    for (let lv = start + 1; lv < end; lv++) {
        total += xpForLevel(lv, calRef);
    }
    return Math.round(total);
}

/**
 * Calcula projecoes vivas de tempo para proximo nivel, teto Nv+5, evolucao e meta personalizada.
 * @param {object} params Dados do Pokemon ativo e ritmo da sessao.
 * @returns {object}
 */
export function computeXpGoalProjection({
    level = 1,
    curXp = 0,
    xpNext = 0,
    trainerLevel = 0,
    starter = false,
    evolveLevel = 0,
    evolveToName = null,
    xpPerHour = 0,
    targetLevel = 0,
} = {}) {
    const lvRaw = Number(level);
    const lv = Math.max(1, Number.isFinite(lvRaw) ? Math.floor(lvRaw) : 1);
    const xphRaw = Number(xpPerHour);
    const xph = Math.max(0, Number.isFinite(xphRaw) ? xphRaw : 0);
    const ref = { curXp: Number(curXp) || 0, xpNext: Number(xpNext) || 0 };

    const makeGoal = (kind, destLevel, extra = {}) => {
        const destRaw = Number(destLevel);
        if (!Number.isFinite(destRaw)) return null;
        const dest = Math.floor(destRaw);
        if (dest <= lv) return null;
        const xpNeeded = xpRemainingToLevel(lv, dest, ref);
        const etaHours = xph > 0 ? xpNeeded / xph : null;
        const etaMin = etaHours != null ? etaHours * 60 : null;
        return { kind, fromLevel: lv, targetLevel: dest, xpNeeded, etaHours, etaMin, ...extra };
    };

    const nextLevel = makeGoal('next', lv + 1);
    const trLv = Number(trainerLevel);
    const capLevelNum = (!starter && Number.isFinite(trLv) && trLv > 0) ? (Math.floor(trLv) + 5) : 0;
    const cap = capLevelNum > lv ? makeGoal('cap', capLevelNum) : null;
    const evoLv = Number(evolveLevel);
    const evolve = Number.isFinite(evoLv) && evoLv > lv ? makeGoal('evolve', evoLv, { evolveToName: evolveToName || null }) : null;
    const tgtLv = Number(targetLevel);
    const custom = Number.isFinite(tgtLv) && tgtLv > lv ? makeGoal('custom', tgtLv) : null;

    return {
        level: lv,
        xpPerHour: xph,
        xpToNext: nextLevel?.xpNeeded || 0,
        nextLevel,
        cap,
        evolve,
        custom,
    };
}

function resolveCurrencyStats(sales, { nowMs, netOf, preferOrb = false }) {
    if (!sales.length) return null;
    const byCurrency = { gold: [], orb: [] };
    for (const s of sales) {
        if (s.m === 'orb') byCurrency.orb.push(s);
        else byCurrency.gold.push(s);
    }
    const currency = (preferOrb && byCurrency.orb.length > 0) || byCurrency.orb.length > byCurrency.gold.length ? 'orb' : 'gold';
    const list = byCurrency[currency];
    if (!list.length) return null;
    const prices = list.map((s) => Number(s.pr)).filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
    if (!prices.length) return null;

    const minPrice = prices[0];
    const quickSell = percentile(prices, 0.25);
    const fairMedian = percentile(prices, 0.50);
    const maxProfit = percentile(prices, 0.75);
    const maxPrice = prices[prices.length - 1];

    const cutoff7d = nowMs - 7 * DAY_MS;
    const recentPrices = list.filter((s) => Number(s.em) >= cutoff7d).map((s) => Number(s.pr)).filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
    const olderPrices = list.filter((s) => Number(s.em) < cutoff7d).map((s) => Number(s.pr)).filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
    let trendPct = null;
    let trendDir = 'flat';
    if (recentPrices.length >= 2 && olderPrices.length >= 2) {
        const medRec = percentile(recentPrices, 0.5);
        const medOld = percentile(olderPrices, 0.5);
        if (medOld > 0) {
            trendPct = Math.round(((medRec - medOld) / medOld) * 100);
            if (trendPct >= 5) trendDir = 'up';
            else if (trendPct <= -5) trendDir = 'down';
        }
    }

    const netFn = (p) => {
        if (typeof netOf === 'function' && (currency !== 'orb' || netOf.length >= 2)) return netOf(p, currency);
        if (currency === 'orb') return netOrbSale(p, 'pokemon');
        return netOfListing(p, 1, marketRulesOf(null), 'gold', 'pokemon');
    };

    const sampleCount = prices.length;
    const confidence = sampleCount >= 10 ? 'alta' : (sampleCount >= 4 ? 'media' : 'baixa');

    return {
        currency,
        sampleCount,
        confidence,
        minPrice,
        quickSell,
        fairMedian,
        maxProfit,
        maxPrice,
        netQuickSell: netFn(quickSell),
        netMedian: netFn(fairMedian),
        netMaxProfit: netFn(maxProfit),
        trendPct,
        trendDir,
    };
}

/**
 * Precificador Inteligente: estima faixa justa (venda rapida P25, mediana P50, lucro max P75),
 * pagamento liquido apos taxas, liquidez de 7/30 dias e tendencia recente.
 * @param {object} pk Ficha do Pokemon.
 * @param {Map<number, Array>} salesBySpecies Indice `marketBase.salesBySpecies()`.
 * @param {object|null} speciesIndex Resultado de `buildSpeciesIndex()`.
 * @param {object} [options] Opcoes adicionais (`nowMs`, `windowDays`, `netOf`; `light` pula evolucao e vendas parecidas).
 * @returns {object}
 */
export function pricePokemonDetailed(pk, salesBySpecies, speciesIndex = null, options = {}) {
    const nowMs = options.nowMs ?? Date.now();
    const windowDays = options.windowDays ?? 30;
    const cutoff30 = nowMs - windowDays * DAY_MS;
    const cutoff7 = nowMs - 7 * DAY_MS;

    const spId = Number(pk?.speciesId ?? pk?.pokeId) || 0;
    const esp = speciesIndex?.byId?.get(spId) || null;
    const ancestors = speciesIndex?.ancestorsOf?.(spId) || [];
    const nota = notaOf(pk, esp, ancestors);
    const level = Math.max(1, Number(pk?.level ?? pk?.nivel) || 1);
    const shiny = Boolean(pk?.shiny);
    const potencia = Math.max(0, Math.min(5, Math.round(Number(pk?.potencia ?? pk?.pot) || 0)));
    const iv = ivTotalOf(pk);
    const qRaw = Number(pk?.quality ?? pk?.qualidade);
    const quality = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : null;
    const mega = Boolean(pk?.mega || esp?.mega || isMegaSpeciesId(spId));
    const depotValue = esp ? depotValueOf(pk, speciesIndex?.byId?.get(Number(pk?.especieOrigem)) || esp) : null;
    const sacPoints = nota != null ? sacrificePointsOf(nota) : 0;

    const allForSpecies = (salesBySpecies?.get?.(spId) || []).filter((s) => {
        const em = Number(s?.em);
        const pr = Number(s?.pr);
        return s && Boolean(s.sh) === shiny && Number.isFinite(em) && em >= cutoff30 && Number.isFinite(pr) && pr > 0;
    });
    const sales30d = allForSpecies.length;
    const sales7d = allForSpecies.filter((s) => Number(s.em) >= cutoff7).length;
    const liquidity = (sales7d >= 8 || sales30d >= 20)
        ? 'alta'
        : ((sales7d >= 2 || sales30d >= 6) ? 'media' : 'baixa');
    const highDemand = liquidity === 'alta';

    // Isola P5 de P1..P4 para evitar distorção de preço por potência.
    const potPool = potencia === 5
        ? allForSpecies.filter((s) => Number(s.pot) === 5)
        : (potencia >= 1 ? allForSpecies.filter((s) => Number(s.pot) !== 5) : allForSpecies);

    const matchLevel = (s) => (Number(s.lv) || 1) >= level * 0.55 && (Number(s.lv) || 1) <= Math.max(level * 1.75, level + 50);
    const matchPot = (s) => {
        if (!potencia || s.pot == null) return true;
        const sp = Number(s.pot);
        return potencia >= 4 ? sp === potencia : Math.abs(sp - potencia) <= 1;
    };
    const matchNota = (s, tol) => nota == null || s.nota == null || Math.abs(s.nota - nota) <= tol;
    const matchIv = (s, tol) => iv == null || s.iv == null || Math.abs(Number(s.iv) - iv) <= tol;
    const matchQ = (s, tol) => quality == null || s.q == null || Math.abs(Number(s.q) - quality) <= tol;

    let comparable = potPool.filter((s) => matchLevel(s) && matchPot(s) && matchNota(s, 0.6) && matchIv(s, 25) && matchQ(s, 0.2));
    if (comparable.length < 3) {
        comparable = potPool.filter((s) => matchLevel(s) && matchPot(s) && matchNota(s, 1.2));
    }
    if (comparable.length < 3) {
        comparable = potPool.filter((s) => matchLevel(s) && matchPot(s));
    }
    if (comparable.length < 3) {
        comparable = potPool.filter(matchLevel);
    }
    if (comparable.length < 2) {
        comparable = potPool;
    }

    const stats = resolveCurrencyStats(comparable, { nowMs, netOf: options.netOf, preferOrb: shiny });
    const similarSales = stats && !options.light ? closestSales(comparable, stats.currency, { level, iv, quality, nota }) : [];
    let vsDepotPct = null;
    if (stats && stats.currency === 'gold' && depotValue > 0) {
        vsDepotPct = Math.round(((stats.netMedian - depotValue) / depotValue) * 100);
    }

    let finalForm = null;
    let megaForm = null;
    if (esp && speciesIndex && !options.light) {
        try {
            const plan = planFinalEvolution({ ...pk, speciesId: spId, level, shiny, potencia: potencia || 1 }, speciesIndex, {});
            if (plan?.best && plan.best.speciesId !== spId) {
                finalForm = {
                    speciesId: plan.best.speciesId,
                    name: plan.best.name,
                    level: plan.best.level,
                    nota: plan.best.nota ?? null,
                    stones: plan.best.stones || [],
                };
            }
            if (!mega && plan?.bestMega) {
                const bm = plan.bestMega;
                const megaSalesRaw = (salesBySpecies?.get?.(bm.speciesId) || []).filter((s) => {
                    const em = Number(s?.em);
                    const pr = Number(s?.pr);
                    return s && Boolean(s.sh) === shiny && Number.isFinite(em) && em >= cutoff30 && Number.isFinite(pr) && pr > 0;
                });
                const megaPotPool = potencia === 5
                    ? megaSalesRaw.filter((s) => Number(s.pot) === 5)
                    : (potencia >= 1 ? megaSalesRaw.filter((s) => Number(s.pot) !== 5) : megaSalesRaw);
                const megaStats = resolveCurrencyStats(megaPotPool, { nowMs, netOf: options.netOf, preferOrb: shiny });
                megaForm = {
                    speciesId: bm.speciesId,
                    name: bm.name,
                    fromName: bm.fromName,
                    level: bm.level,
                    nota: bm.nota ?? null,
                    bstGain: bm.bstGain ?? 0,
                    market: megaStats,
                };
            }
        } catch { /* sem evolucao */ }
    }
    const canMega = Boolean(!mega && (megaForm || (esp && ehOuTemMega(esp, speciesIndex?.byId))));

    return {
        speciesId: spId,
        name: pk?.name || pk?.nome || esp?.name || `#${spId}`,
        level,
        shiny,
        mega,
        canMega,
        potencia: potencia || 1,
        iv,
        quality,
        nota,
        depotValue,
        sacPoints,
        sacPct: Math.round((sacPoints / SACRIFICIO_TETO_PONTOS) * 100),
        sales7d,
        sales30d,
        liquidity,
        highDemand,
        vsDepotPct,
        finalForm,
        megaForm,
        market: stats,
        similarSales,
    };
}

/**
 * As vendas mais parecidas com o Pokemon avaliado, na moeda do preco: a prova de
 * onde o numero saiu. Distancia por nivel (relativo), qualidade, IV e nota.
 * @returns {Array<{em:number, lv:number, pot:number|null, pr:number, m:string}>}
 */
export function closestSales(sales, currency, { level = 1, iv = null, quality = null, nota = null } = {}, limit = 3) {
    const lv = Math.max(1, Number(level) || 1);
    const dist = (s) => {
        let d = Math.abs((Number(s.lv) || 1) - lv) / lv;
        if (quality != null && s.q != null) d += Math.abs(Number(s.q) - quality) * 2;
        if (iv != null && s.iv != null) d += Math.abs(Number(s.iv) - iv) / 50;
        if (nota != null && s.nota != null) d += Math.abs(Number(s.nota) - nota) / 2;
        return d;
    };
    return (sales || [])
        .filter((s) => (currency === 'orb' ? s.m === 'orb' : s.m !== 'orb'))
        .map((s) => ({ s, d: dist(s) }))
        .sort((a, b) => a.d - b.d || Number(b.s.em) - Number(a.s.em))
        .slice(0, limit)
        .map(({ s }) => ({
            em: Number(s.em),
            lv: Number(s.lv) || 1,
            pot: s.pot != null ? Number(s.pot) : null,
            pr: Number(s.pr),
            m: s.m === 'orb' ? 'orb' : 'gold',
        }));
}

/**
 * Radar de Demanda (estilo Shiny WishList): identifica as especies mais negociadas
 * e com melhor liquidez/tendencia nos ultimos 7 e 30 dias.
 * @param {Map<number, Array>} salesBySpecies Vendas por especie.
 * @param {object|null} speciesIndex Catalogo indexado.
 * @param {object} [options] Opcoes (`nowMs`, `windowDays`, `limit`).
 * @returns {{ topShinies: Array<object>, topNormal: Array<object>, byKey: object }}
 */
export function computeDemandRadar(salesBySpecies, speciesIndex = null, { nowMs = Date.now(), windowDays = 30, limit = 15 } = {}) {
    if (!salesBySpecies || typeof salesBySpecies.entries !== 'function') {
        return { topShinies: [], topNormal: [], byKey: {} };
    }
    const cutoff30 = nowMs - windowDays * DAY_MS;
    const cutoff7 = nowMs - 7 * DAY_MS;
    const buckets = new Map();

    for (const [spId, sales] of salesBySpecies.entries()) {
        for (const s of sales || []) {
            const em = Number(s?.em);
            const pr = Number(s?.pr);
            if (!s || !Number.isFinite(em) || em < cutoff30 || !Number.isFinite(pr) || pr <= 0) continue;
            const sh = s.sh ? 1 : 0;
            const key = `${spId}:${sh}`;
            let b = buckets.get(key);
            if (!b) {
                b = { speciesId: Number(spId), shiny: Boolean(sh), sales7d: 0, sales30d: 0, recentGold: [], recentOrb: [], oldGold: [], oldOrb: [], allGold: [], allOrb: [] };
                buckets.set(key, b);
            }
            b.sales30d++;
            const isRecent = em >= cutoff7;
            if (isRecent) b.sales7d++;
            if (s.m === 'orb') {
                b.allOrb.push(pr);
                if (isRecent) b.recentOrb.push(pr);
                else b.oldOrb.push(pr);
            } else {
                b.allGold.push(pr);
                if (isRecent) b.recentGold.push(pr);
                else b.oldGold.push(pr);
            }
        }
    }

    const entries = [];
    const byKey = {};
    for (const [key, b] of buckets.entries()) {
        const useOrb = b.allOrb.length > b.allGold.length;
        const prices = (useOrb ? b.allOrb : b.allGold).sort((a, c) => a - c);
        const recP = (useOrb ? b.recentOrb : b.recentGold).sort((a, c) => a - c);
        const oldP = (useOrb ? b.oldOrb : b.oldGold).sort((a, c) => a - c);
        const medianPrice = prices.length ? percentile(prices, 0.5) : 0;
        let trendPct = null;
        if (recP.length >= 2 && oldP.length >= 2) {
            const mr = percentile(recP, 0.5);
            const mo = percentile(oldP, 0.5);
            if (mo > 0) trendPct = Math.round(((mr - mo) / mo) * 100);
        }
        const liquidity = (b.sales7d >= 8 || b.sales30d >= 20)
            ? 'alta'
            : ((b.sales7d >= 2 || b.sales30d >= 6) ? 'media' : 'baixa');
        const esp = speciesIndex?.byId?.get?.(b.speciesId) || null;
        const demandScore = b.sales7d * 3 + b.sales30d + (trendPct > 0 ? Math.min(15, trendPct / 4) : 0);
        const row = {
            speciesId: b.speciesId,
            name: esp?.name || `#${b.speciesId}`,
            rarity: esp?.rarity || null,
            shiny: b.shiny,
            sales7d: b.sales7d,
            sales30d: b.sales30d,
            medianPrice,
            currency: useOrb ? 'orb' : 'gold',
            trendPct,
            liquidity,
            highDemand: liquidity === 'alta',
            demandScore: Math.round(demandScore),
        };
        entries.push(row);
        byKey[key] = row;
    }

    entries.sort((a, b) => (b.demandScore - a.demandScore) || (b.sales7d - a.sales7d) || (b.sales30d - a.sales30d));
    const safeLimit = Math.max(0, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 15);
    const topShinies = entries.filter((e) => e.shiny).slice(0, safeLimit);
    const topNormal = entries.filter((e) => !e.shiny).slice(0, safeLimit);
    return { topShinies, topNormal, byKey };
}

function synthesizeCombatPokemon(rawPk, speciesIndex) {
    if (!rawPk) return null;
    const spId = Number(rawPk.speciesId ?? rawPk.pokeId) || 0;
    const esp = speciesIndex?.byId?.get?.(spId) || null;
    if (rawPk.stats && typeof rawPk.stats === 'object') {
        return {
            ...rawPk,
            speciesId: spId,
            level: Math.max(1, Number(rawPk.level ?? rawPk.nivel) || 1),
            tipos: rawPk.tipos || [esp?.type1, esp?.type2].filter(Boolean),
        };
    }
    const level = Math.max(1, Number.isFinite(Number(rawPk.level ?? rawPk.nivel)) ? (Number(rawPk.level ?? rawPk.nivel) || 1) : 1);
    const qRaw = Number(rawPk.quality ?? rawPk.qualidade);
    const quality = clamp(Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 1.2, 0.8, 1.8);
    const potRaw = Number(rawPk.potencia);
    const potencia = clamp(Number.isFinite(potRaw) ? (Math.round(potRaw) || 1) : 1, 1, 5);
    const potBonus = [0, 0.05, 0.1, 0.25, 1][potencia - 1] ?? 0;
    const shinyMult = rawPk.shiny ? 3 : 1;
    const mult = (1 + potBonus) * shinyMult;
    const totalIv = rawPk.iv ?? rawPk.ivTotal ?? (rawPk.ivs ? Object.values(rawPk.ivs).reduce((s, v) => s + (Number.isFinite(Number(v)) ? Number(v) : 0), 0) : 96);
    const totalIvNum = Number.isFinite(Number(totalIv)) ? Number(totalIv) : 96;
    const ivEach = clamp(Math.round(totalIvNum / 6), 1, 32);
    const refino = rawPk.refino && typeof rawPk.refino === 'object' ? rawPk.refino : {};
    const statKeys = [
        ['hp', 'baseHp', 0.95],
        ['atk', 'baseAtk', 0.8],
        ['def', 'baseDef', 0.8],
        ['spAtk', 'baseSpAtk', 0.8],
        ['spDef', 'baseSpDef', 0.8],
        ['speed', 'baseSpeed', 0.95],
    ];
    const stats = {};
    for (const [k, bk, exp] of statKeys) {
        const espBase = Number(esp?.[bk]);
        const refAdd = Number(refino[k]);
        const baseVal = (Number.isFinite(espBase) && espBase > 0 ? espBase : 80) + (Number.isFinite(refAdd) && refAdd > 0 ? refAdd : 0);
        const rawStatIv = Number(rawPk.ivs?.[k]);
        const ivVal = Number.isFinite(rawStatIv) ? rawStatIv : ivEach;
        const scaled = (baseVal + 2 * ivVal) * (quality ** exp) * mult * (0.6 + level * 0.03);
        stats[k] = Math.max(10, Math.round(scaled));
    }
    const rawMaxHp = Number(rawPk.maxHp);
    return {
        ...rawPk,
        speciesId: spId,
        name: rawPk.name || rawPk.nome || esp?.name || `#${spId}`,
        level,
        quality,
        potencia,
        shiny: Boolean(rawPk.shiny),
        tipos: rawPk.tipos || [esp?.type1, esp?.type2].filter(Boolean),
        stats,
        maxHp: Number.isFinite(rawMaxHp) && rawMaxHp > 0 ? rawMaxHp : stats.hp * 4,
    };
}

function summarizeTopHunt(analysisResult) {
    if (!analysisResult) return null;
    const list = analysisResult.byMetric?.xp || analysisResult.ranked || [];
    const safeList = list.filter((r) => !r.unsafe);
    const bestXp = safeList[0] || list[0] || null;
    const bestGold = (analysisResult.byMetric?.ouro || []).find((r) => !r.unsafe) || analysisResult.byMetric?.ouro?.[0] || bestXp;
    const bestShiny = (analysisResult.byMetric?.shiny || []).find((r) => !r.unsafe) || analysisResult.byMetric?.shiny?.[0] || bestXp;
    return {
        bestHuntSlug: bestXp?.slug || null,
        bestHuntName: bestXp?.name || '-',
        bestHuntLevel: bestXp?.level || 0,
        xpH: Number(bestXp?.xpPokemonH || 0),
        goldH: Number(bestGold?.ouroH || 0),
        shinyH: Number(bestShiny?.shinyH || 0),
        fragH: Number(bestXp?.fragH ?? ((bestXp?.killsH || 0) * (bestXp?.eggChance || 0))),
        unsafe: Boolean(bestXp?.unsafe),
    };
}

/**
 * Comparador "Vale a pena?": compara o Pokemon ativo contra um candidato de Mercado/Sniper,
 * simulando o rendimento em XP/h, Ouro/h, Shiny/h e Frag/h + nota de mercado e payback em horas.
 * @param {object} params Parametros de comparacao.
 * @returns {object|null}
 */
export function compareCandidatePokemon({
    activePk = null,
    candidate = null,
    state = null,
    welcome = null,
    speciesIndex = null,
    salesBySpecies = null,
    speciesById = null,
    typeChart = null,
    diaSazonal = null,
    bikeRarity = null,
    captureConfig,
    ballPrices,
    nowMs = Date.now(),
} = {}) {
    if (!candidate) return null;
    const curSynth = synthesizeCombatPokemon(activePk, speciesIndex);
    const candSynth = synthesizeCombatPokemon(candidate, speciesIndex);
    if (!candSynth) return null;

    const allHunts = Array.isArray(welcome?.hunts) ? welcome.hunts : [];
    const trainerLvl = Number(state?.level || 0);
    const unlockedSet = Array.isArray(state?.huntsLiberadas) ? new Set(state.huntsLiberadas.map(String)) : null;
    const eligibleHunts = allHunts.filter((h) => {
        if (!h?.slug) return false;
        if (trainerLvl > 0 && Number(h.nivel || 0) > trainerLvl) return false;
        if (h.requer && unlockedSet && !unlockedSet.has(String(h.slug))) return false;
        return true;
    });

    const spMap = speciesById ?? speciesIndex?.byId ?? welcome?.especies ?? welcome?.speciesById ?? null;
    const chart = typeChart ?? welcome?.tabelaTipos ?? null;
    const seasonal = diaSazonal ?? state?.diaSazonal ?? null;

    const runAnalysis = (pk) => {
        if (!pk || !eligibleHunts.length) return null;
        return analyzeNativeHunts({
            hunts: eligibleHunts,
            activePokemon: pk,
            trainer: state,
            speciesById: spMap,
            typeChart: chart,
            diaSazonal: seasonal,
            bikeRarity,
            captureConfig,
            ballPrices,
            nowMs,
        });
    };

    const curTop = summarizeTopHunt(runAnalysis(curSynth));
    const candTop = summarizeTopHunt(runAnalysis(candSynth));

    const pctDiff = (a, b) => {
        const na = Number.isFinite(Number(a)) ? Number(a) : 0;
        const nb = Number.isFinite(Number(b)) ? Number(b) : 0;
        return na > 0 ? Math.round(((nb - na) / na) * 100) : (nb > 0 ? 100 : 0);
    };
    const xpDeltaPct = curTop && candTop ? pctDiff(curTop.xpH, candTop.xpH) : null;
    const goldDeltaPct = curTop && candTop ? pctDiff(curTop.goldH, candTop.goldH) : null;
    const shinyDeltaPct = curTop && candTop ? pctDiff(curTop.shinyH, candTop.shinyH) : null;
    const fragDeltaPct = curTop && candTop ? pctDiff(curTop.fragH, candTop.fragH) : null;

    const curNota = curSynth ? notaOf(curSynth, speciesIndex?.byId?.get?.(curSynth.speciesId), speciesIndex?.ancestorsOf?.(curSynth.speciesId) || []) : null;
    const pricing = pricePokemonDetailed(candSynth, salesBySpecies, speciesIndex, { nowMs });
    const candNota = pricing.nota;

    const rawAskPrice = Number(candidate.price ?? candidate.preco);
    const askPrice = Number.isFinite(rawAskPrice) && rawAskPrice > 0 ? rawAskPrice : 0;
    const askCurrency = candidate.currency === 'orb' || candidate.moeda === 'orb' ? 'orb' : 'gold';

    let marketFairnessPct = null;
    if (askPrice > 0 && pricing.market && pricing.market.currency === askCurrency && pricing.market.fairMedian > 0) {
        marketFairnessPct = Math.round(((pricing.market.fairMedian - askPrice) / pricing.market.fairMedian) * 100);
    }

    const goldGainPerHour = (curTop && candTop) ? (candTop.goldH - curTop.goldH) : 0;
    const rawPayback = (askPrice > 0 && askCurrency === 'gold' && goldGainPerHour > 0)
        ? Number((askPrice / goldGainPerHour).toFixed(1))
        : null;
    const paybackHours = (rawPayback != null && Number.isFinite(rawPayback)) ? rawPayback : null;

    // Pontuacao ponderada de ROI (0.0 a 10.0)
    let score = 5.0;
    const reasons = [];
    if (xpDeltaPct != null) {
        score += clamp(xpDeltaPct / 20, -2.5, 2.5);
        reasons.push(`XP/h: ${xpDeltaPct >= 0 ? '+' : ''}${xpDeltaPct}%`);
    }
    if (goldDeltaPct != null) {
        score += clamp(goldDeltaPct / 25, -1.5, 1.5);
        reasons.push(`Ouro/h: ${goldDeltaPct >= 0 ? '+' : ''}${goldDeltaPct}%`);
    }
    if (curNota != null && candNota != null) {
        const notaDiff = candNota - curNota;
        score += clamp(notaDiff * 0.7, -1.5, 1.5);
        reasons.push(`Nota: ${candNota.toFixed(1)} vs ${curNota.toFixed(1)}`);
    } else if (candNota != null) {
        score += clamp((candNota - 5) * 0.35, -1.0, 1.5);
        reasons.push(`Nota ${candNota.toFixed(1)}/10`);
    }
    if (marketFairnessPct != null) {
        score += clamp(marketFairnessPct / 25, -1.5, 1.5);
        reasons.push(marketFairnessPct >= 0 ? `${marketFairnessPct}% abaixo da média` : `${-marketFairnessPct}% acima da média`);
    }
    if (paybackHours != null) {
        if (paybackHours <= 24) score += 0.8;
        else if (paybackHours > 240) score -= 0.7;
    }
    if (candTop?.unsafe && !curTop?.unsafe) {
        score -= 1.2;
        reasons.push('Hunt mais arriscada');
    }
    score = Math.round(clamp(score, 0, 10) * 10) / 10;

    const verdict = score >= 8
        ? 'Excelente upgrade'
        : (score >= 6 ? 'Vale a pena' : (score >= 4 ? 'Margem justa' : 'Não compensa'));

    return {
        score,
        verdict,
        current: curSynth ? {
            name: curSynth.name,
            level: curSynth.level,
            nota: curNota,
            ...(curTop || {}),
        } : null,
        candidate: {
            speciesId: candSynth.speciesId,
            name: candSynth.name,
            level: candSynth.level,
            shiny: candSynth.shiny,
            nota: candNota,
            askPrice,
            askCurrency,
            ...(candTop || {}),
        },
        deltas: {
            xpDeltaPct,
            goldDeltaPct,
            shinyDeltaPct,
            fragDeltaPct,
            marketFairnessPct,
        },
        paybackHours,
        pricing,
        reasons,
    };
}

const ITEM_LOT_RE = /^\s*(\d+)\s*[×x]\s*(.+?)\s*$/i;

/**
 * Le a descricao de um lote de item ("44× Venom Stone") e devolve nome e quantidade por lote.
 * @param {string} desc Descricao gravada na venda.
 * @returns {{ name: string, perLot: number }}
 */
export function parseItemLot(desc) {
    const text = String(desc || '').trim();
    const m = text.match(ITEM_LOT_RE);
    if (m) return { name: m[2], perLot: Math.max(1, Number(m[1]) || 1) };
    return { name: text, perLot: 1 };
}

/**
 * Mercado de itens: mais vendidos na janela, com mediana do preco por unidade, faixa P25-P75,
 * volume e tendencia da mediana contra a janela anterior de mesmo tamanho.
 * Ouro e gemas ficam em linhas separadas (o mesmo item pode ser vendido nas duas moedas).
 * @param {(fn: (sale: object) => void) => void} eachSale Percorre as vendas da base local.
 * @param {object} [options] `nowMs`, `days` (1 a 30), `limit`, `names` (id -> nome).
 * @returns {{ days: number, sales: number, rows: Array<object> }}
 */
export function computeItemMarket(eachSale, { nowMs = Date.now(), days = 7, limit = 30, names = {} } = {}) {
    const d = clamp(Math.floor(Number(days)) || 7, 1, 30);
    const cut = nowMs - d * DAY_MS;
    const prevCut = cut - d * DAY_MS;
    const buckets = new Map();
    let total = 0;
    if (typeof eachSale !== 'function') return { days: d, sales: 0, rows: [] };
    eachSale((s) => {
        if (!s || s.t !== 'i') return;
        const em = Number(s.em);
        const pr = Number(s.pr);
        if (!Number.isFinite(em) || em < prevCut || em > nowMs || !Number.isFinite(pr) || pr <= 0) return;
        const lot = parseItemLot(s.d);
        const id = Number(s.id) || 0;
        const name = (id && names[id]) || lot.name || (id ? `#${id}` : '');
        if (!name) return;
        const units = Math.max(1, Number(s.qt) || 1) * lot.perLot;
        const currency = s.m === 'orb' ? 'orb' : 'gold';
        const key = `${id || name.toLowerCase()}|${currency}`;
        let b = buckets.get(key);
        if (!b) {
            b = { id: id || null, name, currency, sales: 0, units: 0, volume: 0, prices: [], prevPrices: [] };
            buckets.set(key, b);
        }
        const unit = pr / units;
        if (em < cut) {
            b.prevPrices.push(unit);
            return;
        }
        total++;
        b.sales++;
        b.units += units;
        b.volume += pr;
        b.prices.push(unit);
    });
    const rows = [];
    for (const b of buckets.values()) {
        if (!b.sales) continue;
        const prices = b.prices.sort((a, c) => a - c);
        const median = percentile(prices, 0.5);
        let trendPct = null;
        if (prices.length >= 3 && b.prevPrices.length >= 3) {
            const prev = percentile(b.prevPrices.sort((a, c) => a - c), 0.5);
            if (prev > 0) trendPct = Math.round(((median - prev) / prev) * 100);
        }
        rows.push({
            id: b.id,
            name: b.name,
            currency: b.currency,
            sales: b.sales,
            units: b.units,
            median,
            p25: percentile(prices, 0.25),
            p75: percentile(prices, 0.75),
            volume: Math.round(b.volume),
            trendPct,
        });
    }
    rows.sort((a, c) => (c.sales - a.sales) || (c.volume - a.volume));
    const safeLimit = clamp(Math.floor(Number(limit)) || 30, 1, 200);
    return { days: d, sales: total, rows: rows.slice(0, safeLimit) };
}

const PRICE_LIST_MINE_MAX = 500;

/**
 * Lista de preços só com nomes. `table`: vendas por espécie e categoria (shiny, P5, normal), com gemas e gold
 * separados. `mine`: Pokémon da Coleção e do Depot que têm venda na categoria deles ou preço anotado.
 * Mega, golpe Z, golpe em área e refino ficam fora da mediana: o preço é do extra, não do Pokémon.
 * @param {object} input `salesBySpecies`, `speciesIndex`, `pokemons`, `locationOf`, `busyIds`, `prices`, `nowMs`, `windowDays`, `netOf`.
 * @returns {{ table: Array<object>, mine: Array<object>, mineTotal: number }}
 */
export function computePriceList({
    salesBySpecies = null, speciesIndex = null, pokemons = [], locationOf = () => 'depot', busyIds = new Set(),
    prices = {}, nowMs = Date.now(), windowDays = 30, netOf = null,
} = {}) {
    const cutoff = nowMs - windowDays * DAY_MS;
    const rows = new Map();
    const nameOf = (id) => speciesIndex?.byId?.get(id)?.name || `#${id}`;
    const rowOf = (speciesId, kind) => {
        const key = priceKeyOf(speciesId, kind);
        if (!rows.has(key)) rows.set(key, { key, speciesId, name: nameOf(speciesId), kind, orb: [], gold: [], lv: [] });
        return rows.get(key);
    };
    for (const [rawId, sales] of salesBySpecies?.entries?.() || []) {
        const speciesId = Number(rawId);
        for (const s of sales || []) {
            const price = Number(s?.pr);
            if (!s || !(Number(s.em) >= cutoff) || !(price > 0) || s.mg || s.zm || s.aoe || s.rf) continue;
            const row = rowOf(speciesId, priceKindOf({ shiny: s.sh, pot: s.pot }));
            (s.m === 'orb' ? row.orb : row.gold).push(price);
            if (Number(s.lv) > 0) row.lv.push(Number(s.lv));
        }
    }
    for (const [id] of speciesIndex?.byId || []) rowOf(Number(id), 'shiny'); // shiny sem venda também pode receber preço
    for (const key of Object.keys(prices)) {
        const [id, kind] = key.split(':');
        rowOf(Number(id), kind);
    }
    const band = (list) => {
        if (!list.length) return null;
        const sorted = [...list].sort((a, b) => a - b);
        return { n: sorted.length, low: Math.round(percentile(sorted, 0.25)), mid: Math.round(percentile(sorted, 0.5)), high: Math.round(percentile(sorted, 0.75)) };
    };
    const byKey = new Map();
    for (const r of rows.values()) {
        const lv = band(r.lv);
        byKey.set(r.key, { key: r.key, speciesId: r.speciesId, name: r.name, kind: r.kind, orb: band(r.orb), gold: band(r.gold), level: lv?.mid ?? null, price: prices[r.key] ?? null });
    }
    const worth = (r) => r.price ?? r.orb?.mid ?? 0;
    const table = [...byKey.values()].sort((a, b) => worth(b) - worth(a) || (b.gold?.mid || 0) - (a.gold?.mid || 0) || a.name.localeCompare(b.name));

    const candidates = [];
    for (const pk of pokemons) {
        const speciesId = Number(pk?.speciesId ?? pk?.pokeId) || 0;
        const location = locationOf(pk);
        if (!speciesId || location === 'equipe' || pk.starter || busyIds.has(String(pk.id))) continue;
        const row = byKey.get(priceKeyOf(speciesId, priceKindOf(pk)));
        if (!row || !(row.orb || row.gold || row.price != null || pk.shiny)) continue;
        candidates.push({ pk, row, location });
    }
    candidates.sort((a, b) => worth(b.row) - worth(a.row) || (b.row.gold?.mid || 0) - (a.row.gold?.mid || 0));
    const mine = candidates.slice(0, PRICE_LIST_MINE_MAX).map(({ pk, row, location }) => {
        const d = pricePokemonDetailed(pk, salesBySpecies, speciesIndex, { nowMs, windowDays, netOf, light: true });
        const m = d.market;
        return {
            id: String(pk.id), key: row.key, name: d.name, kind: row.kind, level: d.level, potencia: d.potencia, nota: d.nota, location, price: row.price,
            market: m ? { currency: m.currency, n: m.sampleCount, low: Math.round(m.quickSell), mid: Math.round(m.fairMedian), high: Math.round(m.maxProfit) } : null,
        };
    });
    const asked = (r) => r.price ?? (r.market?.currency === 'orb' ? r.market.mid : 0);
    mine.sort((a, b) => asked(b) - asked(a) || (b.market?.mid || 0) - (a.market?.mid || 0));
    return { table, mine, mineTotal: candidates.length };
}
