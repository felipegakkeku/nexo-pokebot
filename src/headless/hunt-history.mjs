// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function levelBucketOf(level) {
    return Math.floor(Math.max(0, Number(level) || 0) / 25) * 25;
}

export function pairKeyOf(speciesId, pokemonLevel, slug) {
    return `${Number(speciesId) || 0}:${levelBucketOf(pokemonLevel)}:${String(slug)}`;
}

function scopedPairKey(accountKey, speciesId, pokemonLevel, slug) {
    const pair = pairKeyOf(speciesId, pokemonLevel, slug);
    return accountKey ? `${encodeURIComponent(accountKey)}|${pair}` : pair;
}

/**
 * Cria uma store persistente de historico real por hunt (par especie+faixa+mapa e densidade por mapa).
 * @param {object} [options] Configuracoes de arquivo, persistencia, limite e debounce.
 */
export function createHuntHistoryStore({
    filePath = null,
    persist = true,
    maxEntries = 300,
    debounceMs = 3000,
} = {}) {
    let state = { version: 1, byMap: {}, byPair: {} };
    let writeTimer = null;
    let dirty = false;

    if (persist && filePath && existsSync(filePath)) {
        try {
            const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                state = {
                    version: 1,
                    byMap: parsed.byMap && typeof parsed.byMap === 'object' ? { ...parsed.byMap } : {},
                    byPair: parsed.byPair && typeof parsed.byPair === 'object' ? { ...parsed.byPair } : {},
                };
            }
        } catch {
            // Arquivo ausente ou invalido: inicia estado limpo.
        }
    }

    const writeNow = () => {
        if (!persist || !filePath) {
            dirty = false;
            return;
        }
        try {
            mkdirSync(dirname(filePath), { recursive: true });
            const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
            writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
            renameSync(tmpPath, filePath);
            dirty = false;
        } catch {
            // Falha pontual de escrita nao derruba o loop.
        }
    };

    const scheduleWrite = () => {
        if (!persist || !filePath) return;
        dirty = true;
        if (writeTimer) clearTimeout(writeTimer);
        writeTimer = setTimeout(() => {
            writeTimer = null;
            writeNow();
        }, Math.max(0, Number(debounceMs) || 0));
        if (typeof writeTimer.unref === 'function') writeTimer.unref();
    };

    const flush = () => {
        if (writeTimer) {
            clearTimeout(writeTimer);
            writeTimer = null;
        }
        if (dirty) writeNow();
    };

    const recordSample = ({
        slug,
        accountKey = '',
        speciesId = 0,
        pokemonLevel = 0,
        sampleSec = 0,
        kills = 0,
        xpEarned = 0,
        goldEarned = 0,
        goldSpent = 0,
        captures = 0,
        deaths = 0,
        revives = 0,
        potions = 0,
        xpMult = 1,
        lootMult = 1,
        nowMs = Date.now(),
    } = {}) => {
        if (!slug) return false;
        const sec = Number(sampleSec) || 0;
        const k = Math.max(0, Number(kills) || 0);
        const d = Math.max(0, Number(deaths) || 0);
        const rev = Math.max(0, Number(revives) || 0);
        const hadDanger = (d > 0) || (rev > 0);

        if (!hadDanger && (sec < 120 || k < 15)) return false;
        if (hadDanger && sec < 15) return false;

        const hours = sec / 3600;
        const safeXpMult = Math.max(1, Number(xpMult) || 1);
        const safeLootMult = Math.max(1, Number(lootMult) || 1);

        const killsH = k / hours;
        const normXpH = (Math.max(0, Number(xpEarned) || 0) / hours) / safeXpMult;
        const normGoldH = (Math.max(0, Number(goldEarned) || 0) / hours) / safeLootMult;
        const netGoldH = ((Number(goldEarned) || 0) - (Number(goldSpent) || 0)) / hours;
        const capturesH = Math.max(0, Number(captures) || 0) / hours;
        const deathsH = d / hours;
        const revivesH = rev / hours;
        const potionsPerMin = Math.max(0, Number(potions) || 0) / (sec / 60);

        const slugStr = String(slug);
        const spId = Number(speciesId) || 0;
        const bucket = levelBucketOf(pokemonLevel);
        const key = scopedPairKey(accountKey, spId, pokemonLevel, slugStr);
        const prev = state.byPair[key] || null;
        const prevSec = prev?.sampleSec || 0;
        const w = prev ? Math.min(0.45, sec / (sec + prevSec)) : 1;
        const ema = (oldVal, newVal) => (prev ? (1 - w) * (Number(oldVal) || 0) + w * newVal : newVal);

        const emaDeathsH = ema(prev?.deathsH, deathsH);
        const emaRevivesH = ema(prev?.revivesH, revivesH);
        const ts = Number(nowMs) || Date.now();

        state.byPair[key] = {
            slug: slugStr,
            ...(accountKey ? { accountKey } : {}),
            speciesId: spId,
            levelBucket: bucket,
            killsH: ema(prev?.killsH, killsH),
            normXpH: ema(prev?.normXpH, normXpH),
            normGoldH: ema(prev?.normGoldH, normGoldH),
            netGoldH: ema(prev?.netGoldH, netGoldH),
            capturesH: ema(prev?.capturesH, capturesH),
            deathsH: hadDanger ? Math.max(emaDeathsH, deathsH) : emaDeathsH,
            revivesH: hadDanger ? Math.max(emaRevivesH, revivesH) : emaRevivesH,
            potionsPerMin: ema(prev?.potionsPerMin, potionsPerMin),
            sampleSec: Math.min(7200, prevSec + sec),
            kills: (prev?.kills || 0) + k,
            updatedAt: ts,
        };

        if (!hadDanger || k >= 15) {
            const prevMap = state.byMap[slugStr] || null;
            const prevMapSec = prevMap?.sampleSec || 0;
            const wm = prevMap ? Math.min(0.45, sec / (sec + prevMapSec)) : 1;
            state.byMap[slugStr] = {
                slug: slugStr,
                killsH: prevMap ? (1 - wm) * (Number(prevMap.killsH) || 0) + wm * killsH : killsH,
                sampleSec: Math.min(7200, prevMapSec + sec),
                kills: (prevMap?.kills || 0) + k,
                updatedAt: ts,
            };
        }

        const pairKeys = Object.keys(state.byPair);
        if (pairKeys.length > maxEntries) {
            pairKeys.sort((a, b) => (state.byPair[a]?.updatedAt || 0) - (state.byPair[b]?.updatedAt || 0));
            const excess = pairKeys.length - maxEntries;
            for (let i = 0; i < excess; i++) {
                delete state.byPair[pairKeys[i]];
            }
        }

        scheduleWrite();
        return true;
    };

    const getMeasuredFor = ({
        slug,
        accountKey = '',
        speciesId = 0,
        pokemonLevel = 0,
        xpMult = 1,
        lootMult = 1,
    } = {}) => {
        if (!slug) return null;
        const slugStr = String(slug);
        const entry = state.byPair[scopedPairKey(accountKey, speciesId, pokemonLevel, slugStr)];
        if (entry) {
            const confidence = Math.min(0.75, (entry.sampleSec / 1200) * 0.75) * Math.min(1, entry.kills / 80);
            const unsafeMeasured = (entry.deathsH >= 0.5) || (entry.revivesH >= 0.5);
            return {
                confidence,
                killsH: entry.killsH,
                xpH: entry.normXpH * Math.max(1, Number(xpMult) || 1),
                goldH: entry.normGoldH * Math.max(1, Number(lootMult) || 1),
                netGoldH: entry.netGoldH,
                capturesH: entry.capturesH,
                unsafeMeasured,
                sampleSec: entry.sampleSec,
                kills: entry.kills,
                fromMapOnly: false,
            };
        }
        const m = state.byMap[slugStr];
        if (m && m.kills >= 30) {
            const confidence = Math.min(0.30, (m.sampleSec / 1800) * 0.30) * Math.min(1, m.kills / 120);
            return {
                confidence,
                killsH: m.killsH,
                xpH: 0,
                goldH: 0,
                netGoldH: null,
                capturesH: 0,
                unsafeMeasured: false,
                sampleSec: m.sampleSec,
                kills: m.kills,
                fromMapOnly: true,
            };
        }
        return null;
    };

    const getBestMeasured = ({
        accountKey = '',
        speciesId = 0,
        pokemonLevel = 0,
        xpMult = 1,
        lootMult = 1,
        limit = 10,
    } = {}) => {
        const spId = Number(speciesId) || 0;
        const bucket = levelBucketOf(pokemonLevel);
        const safeXpMult = Math.max(1, Number(xpMult) || 1);
        const safeLootMult = Math.max(1, Number(lootMult) || 1);
        const maxItems = Math.max(0, Number(limit) || 10);
        return Object.values(state.byPair)
            .filter((entry) => entry && (entry.accountKey || '') === accountKey && entry.speciesId === spId && entry.levelBucket === bucket)
            .map((entry) => ({
                slug: entry.slug,
                confidence: Math.min(0.75, (entry.sampleSec / 1200) * 0.75) * Math.min(1, entry.kills / 80),
                killsH: entry.killsH,
                xpH: entry.normXpH * safeXpMult,
                goldH: entry.normGoldH * safeLootMult,
                netGoldH: entry.netGoldH,
                capturesH: entry.capturesH,
                unsafeMeasured: (entry.deathsH >= 0.5) || (entry.revivesH >= 0.5),
                sampleSec: entry.sampleSec,
                kills: entry.kills,
                updatedAt: entry.updatedAt,
            }))
            .sort((a, b) => (b.xpH - a.xpH) || (b.killsH - a.killsH))
            .slice(0, maxItems);
    };

    const getSnapshot = () => ({
        byMapCount: Object.keys(state.byMap).length,
        byPairCount: Object.keys(state.byPair).length,
    });

    return {
        levelBucketOf,
        pairKeyOf,
        recordSample,
        getMeasuredFor,
        getBestMeasured,
        flush,
        getSnapshot,
    };
}

/**
 * Mescla uma linha teorica do ranking de hunts com metricas medidas reais ponderadas por confianca.
 * @param {object} row Linha do ranking de hunts.
 * @param {object|null} measured Dados medidos de getMeasuredFor.
 * @returns {object} Linha ajustada.
 */
export function blendHuntRowWithMeasured(row, measured) {
    if (!row || !measured) return row;
    if (measured.confidence < 0.08) {
        return measured.unsafeMeasured ? { ...row, unsafe: true, unsafeMeasured: true } : row;
    }

    const c = Math.min(0.75, Math.max(0, Number(measured.confidence) || 0));
    const baseXpH = Number(row.xpH) || 0;
    const baseGoldH = Number(row.goldH) || 0;
    const baseKillsH = Number(row.killsH) || 0;

    const xpH = measured.xpH > 0 ? ((1 - c) * baseXpH + c * measured.xpH) : baseXpH;
    const measuredGoldRef = measured.netGoldH != null ? Math.max(0, measured.netGoldH) : measured.goldH;
    const goldH = (!measured.fromMapOnly && measuredGoldRef > 0)
        ? ((1 - c) * baseGoldH + c * measuredGoldRef)
        : baseGoldH;
    const killsH = measured.killsH > 0
        ? ((baseKillsH > 0 ? (1 - c) * baseKillsH : 0) + (baseKillsH > 0 ? c : 1) * measured.killsH)
        : baseKillsH;

    const eggChance = Number(row.eggChance) || 0;
    let fragPatch = {};
    if (eggChance > 0 && killsH > 0) {
        const fragH = Number((killsH * eggChance).toFixed(4));
        const hoursPerEgg = fragH > 0 ? Number((10 / fragH).toFixed(2)) : null;
        fragPatch = { fragH, hoursPerEgg };
    }

    const unsafe = Boolean(row.unsafe || measured.unsafeMeasured);
    return {
        ...row,
        xpH,
        goldH,
        killsH,
        ...fragPatch,
        unsafe,
        ...(measured.unsafeMeasured ? { unsafeMeasured: true } : {}),
        measured: true,
        measuredConfidence: Math.round(c * 100),
        measuredSampleSec: Math.round(measured.sampleSec || 0),
        measuredXpH: Math.round(measured.xpH || 0),
        netGoldH: measured.netGoldH != null ? Math.round(measured.netGoldH) : null,
    };
}
