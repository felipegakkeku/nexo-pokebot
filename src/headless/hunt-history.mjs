// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DANGER_WINDOW_SEC = 4 * 3600;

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
    debounceMs = 15_000,
} = {}) {
    let state = { version: 1, byMap: {}, byPair: {}, byDrop: {} };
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
                    byDrop: parsed.byDrop && typeof parsed.byDrop === 'object' ? { ...parsed.byDrop } : {},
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
        // Janela fixa, sem reiniciar: com 4 contas mandando amostra a cada poucos segundos, um debounce
        // que reinicia adiava a gravacao para sempre. Assim grava no maximo 1x por janela; o flush cobre a saida.
        if (writeTimer) return;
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
        goldSold = 0,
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
        const finite = (v, fb = 0) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : fb;
        };
        const sec = finite(sampleSec, 0);
        if (sec <= 0) return false;
        const k = Math.max(0, finite(kills, 0));
        const d = Math.max(0, finite(deaths, 0));
        const rev = Math.max(0, finite(revives, 0));
        const hadDanger = (d > 0) || (rev > 0);

        if (!hadDanger && (sec < 120 || k < 15)) return false;
        if (hadDanger && sec < 15) return false;

        const hours = sec / 3600;
        const safeXpMult = Math.max(1, finite(xpMult, 1));
        const safeLootMult = Math.max(1, finite(lootMult, 1));

        const killsH = k / hours;
        const normXpH = (Math.max(0, finite(xpEarned, 0)) / hours) / safeXpMult;
        // Venda de captura entra no líquido, mas não é loot: o bônus de loot não vale para ela.
        const normGoldH = (Math.max(0, finite(goldEarned, 0) - finite(goldSold, 0)) / hours) / safeLootMult;
        const netGoldH = (finite(goldEarned, 0) - finite(goldSpent, 0)) / hours;
        const capturesH = Math.max(0, finite(captures, 0)) / hours;
        const potionsPerMin = Math.max(0, finite(potions, 0)) / (sec / 60);

        const slugStr = String(slug);
        const spId = finite(speciesId, 0);
        const bucket = levelBucketOf(pokemonLevel);
        const key = scopedPairKey(accountKey, spId, pokemonLevel, slugStr);
        const prev = state.byPair[key] || null;
        const prevSec = Math.max(0, finite(prev?.sampleSec, 0));
        const w = prev ? Math.min(0.45, sec / (sec + prevSec)) : 1;
        const ema = (oldVal, newVal) => (prev ? (1 - w) * finite(oldVal, 0) + w * newVal : newVal);

        // Risco pela contagem nas últimas horas: um revive isolado em 20 s não vira "180 por hora".
        const prevDangerSec = Math.max(0, finite(prev?.dangerSec, prevSec));
        const dangerKeep = Math.min(1, DANGER_WINDOW_SEC / (prevDangerSec + sec));
        const dangerSec = (prevDangerSec + sec) * dangerKeep;
        const deathsN = Math.max(0, finite(prev?.deathsN, 0)) * dangerKeep + d;
        const revivesN = Math.max(0, finite(prev?.revivesN, 0)) * dangerKeep + rev;
        const tsRaw = Number(nowMs);
        const ts = Number.isFinite(tsRaw) ? tsRaw : Date.now();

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
            deathsH: deathsN / (dangerSec / 3600),
            revivesH: revivesN / (dangerSec / 3600),
            dangerSec,
            deathsN,
            revivesN,
            potionsPerMin: ema(prev?.potionsPerMin, potionsPerMin),
            sampleSec: Math.min(7200, prevSec + sec),
            kills: (prev?.kills || 0) + k,
            updatedAt: ts,
        };

        if (!hadDanger || k >= 15) {
            const prevMap = state.byMap[slugStr] || null;
            const prevMapSec = Math.max(0, finite(prevMap?.sampleSec, 0));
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
        const finite = (v, fb = 0) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : fb;
        };
        const slugStr = String(slug);
        const entry = state.byPair[scopedPairKey(accountKey, speciesId, pokemonLevel, slugStr)];
        if (entry) {
            const sampleSec = Math.max(0, finite(entry.sampleSec, 0));
            const kills = Math.max(0, finite(entry.kills, 0));
            const confidence = Math.min(0.75, (sampleSec / 1200) * 0.75) * Math.min(1, kills / 80);
            const unsafeMeasured = (finite(entry.deathsH, 0) >= 0.5) || (finite(entry.revivesH, 0) >= 0.5);
            return {
                confidence,
                killsH: Math.max(0, finite(entry.killsH, 0)),
                xpH: Math.max(0, finite(entry.normXpH, 0)) * Math.max(1, finite(xpMult, 1)),
                goldH: Math.max(0, finite(entry.normGoldH, 0)) * Math.max(1, finite(lootMult, 1)),
                netGoldH: Number.isFinite(Number(entry.netGoldH)) ? Number(entry.netGoldH) : null,
                capturesH: Math.max(0, finite(entry.capturesH, 0)),
                unsafeMeasured,
                sampleSec,
                kills,
                fromMapOnly: false,
            };
        }
        const m = state.byMap[slugStr];
        if (m && finite(m.kills, 0) >= 30) {
            const sampleSec = Math.max(0, finite(m.sampleSec, 0));
            const kills = Math.max(0, finite(m.kills, 0));
            const confidence = Math.min(0.30, (sampleSec / 1800) * 0.30) * Math.min(1, kills / 120);
            return {
                confidence,
                killsH: Math.max(0, finite(m.killsH, 0)),
                xpH: 0,
                goldH: 0,
                netGoldH: null,
                capturesH: 0,
                unsafeMeasured: false,
                sampleSec,
                kills,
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
        const safeAccountKey = String(accountKey || '');
        const safeXpMult = Math.max(1, Number.isFinite(Number(xpMult)) ? Number(xpMult) : 1);
        const safeLootMult = Math.max(1, Number.isFinite(Number(lootMult)) ? Number(lootMult) : 1);
        const maxItems = limit == null ? 10 : Math.max(0, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 10);
        return Object.values(state.byPair)
            .filter((entry) => entry && (entry.accountKey || '') === safeAccountKey && entry.speciesId === spId && entry.levelBucket === bucket)
            .map((entry) => {
                const sampleSec = Math.max(0, Number(entry.sampleSec) || 0);
                const kills = Math.max(0, Number(entry.kills) || 0);
                return {
                    slug: entry.slug,
                    confidence: Math.min(0.75, (sampleSec / 1200) * 0.75) * Math.min(1, kills / 80),
                    killsH: Number.isFinite(Number(entry.killsH)) ? Number(entry.killsH) : 0,
                    xpH: (Number.isFinite(Number(entry.normXpH)) ? Number(entry.normXpH) : 0) * safeXpMult,
                    goldH: (Number.isFinite(Number(entry.normGoldH)) ? Number(entry.normGoldH) : 0) * safeLootMult,
                    netGoldH: Number.isFinite(Number(entry.netGoldH)) ? Number(entry.netGoldH) : null,
                    capturesH: Number.isFinite(Number(entry.capturesH)) ? Number(entry.capturesH) : 0,
                    unsafeMeasured: (Number(entry.deathsH) >= 0.5) || (Number(entry.revivesH) >= 0.5),
                    sampleSec,
                    kills,
                    updatedAt: entry.updatedAt,
                };
            })
            .sort((a, b) => (b.xpH - a.xpH) || (b.killsH - a.killsH))
            .slice(0, maxItems);
    };

    /**
     * Soma um drop (pedra, fragmento) na hunt em que caiu. Guarda tambem os abates da hunt no
     * primeiro registro, para a taxa por 1000 abates contar so o periodo medido.
     * Teto: 80 itens x 40 hunts (sai a hunt com menos drops).
     */
    const recordDrop = ({ slug, key, qty = 1 } = {}) => {
        if (!slug || !key) return false;
        const q = Math.max(1, Math.floor(Number(qty) || 1));
        const k = String(key);
        let byHunt = state.byDrop[k];
        if (!byHunt) {
            if (Object.keys(state.byDrop).length >= 80) return false;
            byHunt = state.byDrop[k] = {};
        }
        const s = String(slug);
        const cur = byHunt[s];
        if (cur) cur.q += q;
        else {
            const slugs = Object.keys(byHunt);
            if (slugs.length >= 40) {
                let minSlug = slugs[0];
                for (const x of slugs) if (byHunt[x].q < byHunt[minSlug].q) minSlug = x;
                delete byHunt[minSlug];
            }
            byHunt[s] = { q, k0: Math.max(0, Number(state.byMap[s]?.kills) || 0) };
        }
        scheduleWrite();
        return true;
    };

    /**
     * Hunts onde o drop mais caiu. per1k so quando ha >= 300 abates medidos desde o primeiro drop.
     * @returns {{ slug: string, qty: number, per1k: number|null }[]}
     */
    const getDropLeaders = (key, max = 3) => {
        const byHunt = state.byDrop[String(key)];
        if (!byHunt) return [];
        return Object.entries(byHunt).map(([slug, v]) => {
            const kills = Math.max(0, (Number(state.byMap[slug]?.kills) || 0) - (Number(v.k0) || 0));
            return { slug, qty: v.q, per1k: kills >= 300 ? Number(((v.q / kills) * 1000).toFixed(2)) : null };
        }).sort((a, b) => ((b.per1k ?? -1) - (a.per1k ?? -1)) || (b.qty - a.qty)).slice(0, max);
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
        recordDrop,
        getDropLeaders,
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
    const rawConf = Number(measured.confidence);
    const safeConf = Number.isFinite(rawConf) ? rawConf : 0;
    if (safeConf < 0.08) {
        return measured.unsafeMeasured ? { ...row, unsafe: true, unsafeMeasured: true } : row;
    }

    const pos = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const c = Math.min(0.75, Math.max(0, safeConf));
    const baseXpH = pos(row.xpH);
    const baseGoldH = pos(row.goldH);
    const baseKillsH = pos(row.killsH);

    const mXpH = pos(measured.xpH);
    const mGoldH = pos(measured.goldH);
    const mKillsH = pos(measured.killsH);
    const netGoldNum = measured.netGoldH != null ? Number(measured.netGoldH) : NaN;
    const netGoldFinite = Number.isFinite(netGoldNum) ? netGoldNum : null;

    const xpH = mXpH > 0 ? ((1 - c) * baseXpH + c * mXpH) : baseXpH;
    const measuredGoldRef = netGoldFinite != null ? Math.max(0, netGoldFinite) : mGoldH;
    // Prejuízo medido também conta (puxa para baixo). Zero sem gold nenhum é falta de dado: fica o teórico.
    const hasMeasuredGold = !measured.fromMapOnly && (mGoldH > 0 || (netGoldFinite != null && netGoldFinite !== 0));
    const goldH = hasMeasuredGold
        ? ((1 - c) * baseGoldH + c * measuredGoldRef)
        : baseGoldH;
    const killsH = mKillsH > 0
        ? ((baseKillsH > 0 ? (1 - c) * baseKillsH : 0) + (baseKillsH > 0 ? c : 1) * mKillsH)
        : baseKillsH;

    const eggChance = pos(row.eggChance);
    let fragPatch = {};
    if (eggChance > 0 && killsH > 0) {
        const fragH = Number((killsH * eggChance).toFixed(4));
        const hoursPerEgg = (Number.isFinite(fragH) && fragH > 0) ? Number((10 / fragH).toFixed(2)) : null;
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
        measuredSampleSec: Math.round(pos(measured.sampleSec)),
        measuredXpH: Math.round(mXpH),
        netGoldH: netGoldFinite != null ? Math.round(netGoldFinite) : null,
    };
}
