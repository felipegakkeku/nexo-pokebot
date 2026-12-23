// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { Worker } from 'node:worker_threads';
import { blendHuntRowWithMeasured } from './hunt-history.mjs';
import { bestiaryProgress } from './pvp-meta.mjs';
import { formatCompactBR } from './format-br.mjs';

const WORKER_URL = new URL('./hunt-guide-worker.mjs', import.meta.url);
const NATIVE_ANALYSER_URL = new URL('./native-hunt-analyser.mjs', import.meta.url);
const EVAL_CACHE_TTL_MS = 5 * 60_000;
const MAX_EVAL_CACHE = 64;
const getIdleWorkerMs = () => (process.env.NEXO_ECO === '1' ? 30_000 : 90_000);

let cachedNativeAnalyser = null;
async function getNativeHuntAnalyser() {
    if (cachedNativeAnalyser) return cachedNativeAnalyser;
    try {
        const mod = await import('./native-hunt-analyser.mjs');
        if (typeof mod?.analyzeNativeHunts === 'function') {
            cachedNativeAnalyser = mod.analyzeNativeHunts;
            return cachedNativeAnalyser;
        }
    } catch {
        // Modulo nativo indisponivel neste ambiente.
    }
    return null;
}

export const HUNT_EXTENSION_ID = 'mhnplloljgchpfpcpbhmcokmnefodjnh';

const HUNT_REQUIRED_FILES = [
    'src/boot.js',
    'src/jogo-bundle.js',
    'src/game.js',
    'src/ritmo.js',
    'src/engine.js',
];

const SEASONAL_TYPES = new Set([
    'NORMAL', 'FIRE', 'WATER', 'ELECTRIC', 'GRASS', 'ICE', 'FIGHTING', 'POISON',
    'GROUND', 'FLYING', 'PSYCHIC', 'BUG', 'ROCK', 'GHOST', 'DRAGON', 'DARK', 'STEEL', 'FAIRY',
]);

function compareVersionNames(a, b) {
    const pa = String(a || '').split(/[._-]/).map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b || '').split(/[._-]/).map((n) => Number.parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const diff = (pb[i] || 0) - (pa[i] || 0);
        if (diff !== 0) return diff;
    }
    return String(b || '').localeCompare(String(a || ''));
}

export function isValidHuntExtensionVersionDir(dir) {
    return Boolean(dir) &&
        existsSync(join(dir, 'manifest.json')) &&
        HUNT_REQUIRED_FILES.every((rel) => existsSync(join(dir, rel)));
}

function findLatestVersionUnderExtIdDir(extIdDir) {
    if (!extIdDir || !existsSync(extIdDir)) return null;
    if (isValidHuntExtensionVersionDir(extIdDir)) return resolve(extIdDir);
    let entries;
    try {
        entries = readdirSync(extIdDir, { withFileTypes: true });
    } catch {
        return null;
    }
    const versions = entries
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(compareVersionNames);
    for (const ver of versions) {
        const candidate = join(extIdDir, ver);
        if (isValidHuntExtensionVersionDir(candidate)) return resolve(candidate);
    }
    return null;
}

/**
 * Localiza a pasta da extensao "/hunt for PokeIdle" instalada no Chrome/Edge ou nos perfis do bot.
 * @param {object} [options] Caminhos extras e cwd para busca ou teste.
 * @returns {string|null} Caminho absoluto da versao mais recente encontrada ou null.
 */
export function findHuntExtensionDir(options = {}) {
    const envDir = options.extensionDir ?? process.env.POKEBOT_HUNT_EXT_DIR;
    if (envDir) {
        const direct = findLatestVersionUnderExtIdDir(envDir);
        if (direct) return direct;
    }

    const roots = [];
    if (Array.isArray(options.extraRoots)) {
        roots.push(...options.extraRoots);
    }
    if (!options.onlyExtraRoots) {
        const baseCwd = options.cwd || process.cwd();
        const localAppData = options.localAppData || process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
        roots.push(
            // cópia que o próprio Hub baixa da Chrome Web Store (hunt-ext-install.mjs)
            join(baseCwd, '.pokebot-hunt-ext'),
            join(localAppData, 'Google', 'Chrome', 'User Data'),
            join(localAppData, 'Microsoft', 'Edge', 'User Data'),
            join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
            join(baseCwd, '.pokebot-browser-profile'),
            join(baseCwd, '.pokebot-accounts', '2', '.pokebot-browser-profile'),
            join(baseCwd, '.pokebot-accounts', '3', '.pokebot-browser-profile'),
            join(baseCwd, '.pokebot-accounts', '4', '.pokebot-browser-profile'),
        );
    }

    const candidates = [];
    for (const root of roots) {
        if (!root || !existsSync(root)) continue;
        const direct = findLatestVersionUnderExtIdDir(root);
        if (direct) {
            candidates.push({ dir: direct, version: direct.split(/[\\/]/).pop() });
            continue;
        }
        let profiles;
        try {
            profiles = readdirSync(root, { withFileTypes: true })
                .filter((e) => e.isDirectory() && (e.name === 'Default' || e.name.startsWith('Profile ')))
                .map((e) => e.name);
        } catch {
            continue;
        }
        for (const prof of profiles) {
            const found = findLatestVersionUnderExtIdDir(join(root, prof, 'Extensions', HUNT_EXTENSION_ID));
            if (found) {
                candidates.push({ dir: found, version: found.split(/[\\/]/).pop() });
            }
        }
    }

    candidates.sort((a, b) => compareVersionNames(a.version, b.version));
    return candidates[0]?.dir || null;
}

function buildEvalCacheKey(welcome, state, activePk, metric, region, captureConfig, ballPrices, speciesById) {
    const now = Date.now();
    const twBonus = state?.twitch?.bonus || {};
    const kkBonus = state?.kick?.bonus || {};
    const boosts = state?.loja?.boosts || {};
    const bonusXpPartesFlags = Array.isArray(state?.bonusXp?.partes)
        ? state.bonusXp.partes.map((p) => (!(Number(p?.ate) > 0) || Number(p.ate) > now) ? 1 : 0).join('')
        : '';
    const activeFlags = [
        Number(twBonus.xp) > now ? 1 : 0,
        Number(twBonus.captura) > now ? 1 : 0,
        Number(twBonus.shiny) > now ? 1 : 0,
        Number(kkBonus.xp) > now ? 1 : 0,
        Number(kkBonus.captura) > now ? 1 : 0,
        Number(kkBonus.shiny) > now ? 1 : 0,
        (state?.loja?.vip === true || Number(state?.loja?.vipAte) > now) ? 1 : 0,
        Number(boosts.xp) > now ? 1 : 0,
        Number(boosts.pokexp) > now ? 1 : 0,
        Number(boosts.loot) > now ? 1 : 0,
        Number(boosts.shiny) > now ? 1 : 0,
        Number(boosts.captura ?? boosts.capture) > now ? 1 : 0,
        Number(state?.guild?.boostAte) > now ? 1 : 0,
        Number(state?.automation?.sacrificio?.ate ?? state?.sacrificio?.boostAte ?? 0) > now ? 1 : 0,
        Number(state?.automation?.sacrificioShiny?.ate ?? 0) > now ? 1 : 0,
        Number(state?.evento?.terminaEm) > now ? 1 : 0,
        bonusXpPartesFlags,
    ].join('');
    const spSource = speciesById ?? welcome?.especies ?? welcome?.speciesById ?? null;
    const spCount = spSource instanceof Map
        ? spSource.size
        : (Array.isArray(spSource)
            ? spSource.length
            : (spSource && typeof spSource === 'object' ? Object.keys(spSource).length : null));
    const bikeList = Array.isArray(state?.bicicletas?.lista)
        ? state.bicicletas.lista
        : (Array.isArray(state?.bicicletas) ? state.bicicletas : []);
    const eqBikeId = state?.bicicletas?.equipadaId ?? state?.bicicleta?.id ?? state?.bicicletaId ?? '';
    const eqBikeObj = state?.bicicleta
        || (eqBikeId !== '' ? bikeList.find((b) => b && String(b.id) === String(eqBikeId)) : null)
        || bikeList.find((b) => b?.equipada)
        || null;
    const eqBikeRar = eqBikeObj?.equipadaRar ?? eqBikeObj?.rar ?? eqBikeObj?.raridade ?? eqBikeObj?.rarity ?? '';
    return JSON.stringify([
        metric,
        region || '',
        state?.nick || '',
        state?.level || 0,
        state?.diaSazonal?.tipo || '',
        activeFlags,
        state?.twitch?.pct ?? 0,
        state?.kick?.pct ?? 0,
        state?.loja?.atrasados ? [state.loja.atrasados.mult ?? null, state.loja.atrasados.multDepoisDoTeto ?? null, state.loja.atrasados.alvo ?? null] : null,
        captureConfig?.caidosEnabled,
        captureConfig?.preferredBall,
        captureConfig?.highLevelUltraThreshold,
        captureConfig?.ballEconomy,
        captureConfig?.ballMaxGoldPerThrow,
        [50_000, 300_000, 2_500_000].findIndex((threshold) => Number(state?.gold || 0) < threshold),
        state?.balls == null ? null : [1, 2, 3, 4, 5].map((id) => Number(state.balls[id] || 0) > 0),
        state?.automation?.autoBallSemParar,
        state?.automation?.ballIds,
        ballPrices,
        spCount,
        state?.bicicleta?.equipada ?? '',
        eqBikeId,
        eqBikeRar,
        state?.guildBonusPct ?? 0,
        state?.outland?.tier ?? state?.outlandTier ?? '',
        welcome?.hunts?.length || 0,
        Array.isArray(state?.huntsLiberadas) ? state.huntsLiberadas.join('|') : '',
        state?.automation?.prey?.dia || '',
        state?.automation?.prey?.cartelas || null,
        state?.ginasiosPodio ?? state?.podio ?? null,
        state?.bonusXp ?? null,
        state?.evento ?? null,
        activePk.id,
        activePk.speciesId,
        activePk.level,
        activePk.stats,
        activePk.ivs || null,
        activePk.ivSpeed ?? null,
        activePk.maxHp ?? null,
        activePk.potencia ?? null,
        activePk.shiny ? 1 : 0,
        activePk.mega ? 1 : 0,
        activePk.starter ? 1 : 0,
        activePk.abatesInicial ?? null,
        activePk.tmAoe || null,
        activePk.desmoralizado ? 1 : 0,
        activePk.tipos || null,
        activePk.golpes || activePk.moves || activePk.attacks || null,
    ]);
}

function compactStateForWorker(state, activePk) {
    return {
        nick: state.nick,
        level: state.level,
        activeId: state.activeId,
        huntSlug: state.huntSlug,
        diaSazonal: state.diaSazonal,
        huntsLiberadas: state.huntsLiberadas,
        pokedex: state.pokedex,
        podio: state.podio,
        ginasiosPodio: state.ginasiosPodio,
        ginasios: state.ginasios,
        bonusXp: state.bonusXp,
        evento: state.evento,
        bestiario: state.bestiario,
        loja: state.loja,
        twitch: state.twitch,
        kick: state.kick,
        sacrificio: state.sacrificio,
        guild: state.guild,
        guildBonusPct: state.guildBonusPct,
        buffs: state.buffs,
        automation: state.automation,
        bicicleta: state.bicicleta,
        bicicletaId: state.bicicletaId,
        bicicletas: state.bicicletas,
        balls: state.balls,
        gold: state.gold,
        outland: state.outland,
        outlandTier: state.outlandTier,
        pokemons: [activePk],
    };
}

/**
 * Cria um avaliador /hunt 100% headless usando Worker thread (zero travamento na UI) + cache por assinatura.
 * Faz fallback automatico para vm inline apenas quando options.fetch customizado e fornecido (testes).
 * @param {object} [options] Opcoes de diretorio da extensao, useWorker e fetch customizado para testes.
 * @returns {{ isAvailable: () => boolean, getExtensionDir: () => string|null, evaluate: (params: object) => Promise<object|null>, dispose: () => void }}
 */
export function createHeadlessHuntGuideEvaluator(options = {}) {
    let resolvedExtDir = null;
    let runtimePromise = null;
    let worker = null;
    let disposed = false;
    let idleTimer = null;
    let nextReqId = 1;
    let nextWelcomeId = 1;
    const pending = new Map();
    let sentWelcomes = new WeakMap();
    const evalCache = new Map();
    const inFlight = new Map();
    const fetchFn = options.fetch || globalThis.fetch;
    const useWorker = options.useWorker !== false && !options.fetch;

    const getExtensionDir = () => {
        if (resolvedExtDir && isValidHuntExtensionVersionDir(resolvedExtDir)) return resolvedExtDir;
        resolvedExtDir = findHuntExtensionDir(options);
        return resolvedExtDir;
    };

    const clearIdleTimer = () => {
        if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
        }
    };

    const scheduleIdleTerminate = () => {
        clearIdleTimer();
        if (!worker || disposed || pending.size > 0) return;
        idleTimer = setTimeout(() => {
            idleTimer = null;
            if (!worker || pending.size > 0) return;
            const w = worker;
            worker = null;
            sentWelcomes = new WeakMap();
            w.terminate().catch(() => {});
        }, getIdleWorkerMs());
        idleTimer.unref?.();
    };

    const failPendingWorker = (err) => {
        clearIdleTimer();
        for (const [, p] of pending) {
            if (p.timer) clearTimeout(p.timer);
            p.reject(err);
        }
        pending.clear();
        sentWelcomes = new WeakMap();
        worker = null;
    };

    const ensureWorker = (extDir) => {
        if (worker) return worker;
        const w = new Worker(WORKER_URL, { workerData: { extDir } });
        w.unref();
        w.on('message', (msg) => {
            const p = pending.get(msg?.id);
            if (!p) return;
            pending.delete(msg.id);
            if (p.timer) clearTimeout(p.timer);
            if (msg.cacheMiss) {
                p.onCacheMiss?.();
                return;
            }
            if (msg.error) p.reject(new Error(msg.error));
            else p.resolve(msg.result ?? null);
            if (worker === w && pending.size === 0) scheduleIdleTerminate();
        });
        w.on('error', (err) => {
            if (worker !== w) return;
            failPendingWorker(err);
        });
        w.on('exit', (code) => {
            if (worker !== w) return;
            clearIdleTimer();
            if (pending.size > 0) {
                failPendingWorker(new Error(`Worker /hunt encerrado (${code})`));
            } else {
                sentWelcomes = new WeakMap();
                worker = null;
            }
        });
        worker = w;
        return worker;
    };

    const workerTimeoutMs = Math.max(1000, Number(options.workerTimeoutMs) || 60_000);

    const evaluateInWorker = (extDir, { welcome, state, activePk, metric, region }, retried = false) => new Promise((resolvePromise, rejectPromise) => {
        if (disposed) {
            resolvePromise(null);
            return;
        }
        clearIdleTimer();
        const w = ensureWorker(extDir);
        const id = nextReqId++;
        const existingKey = sentWelcomes.get(welcome);
        let welcomeKey = existingKey;
        let welcomePayload = null;
        if (!welcomeKey) {
            welcomeKey = `w-${nextWelcomeId++}`;
            sentWelcomes.set(welcome, welcomeKey);
            welcomePayload = {
                hunts: welcome.hunts ?? [],
                tabelaTipos: welcome.tabelaTipos,
                ampliacaoHunt: welcome.ampliacaoHunt,
                multHpSelvagem: welcome.multHpSelvagem,
                multDanoSelvagem: welcome.multDanoSelvagem,
                tiposBoost: welcome.tiposBoost,
                catalogoBolas: welcome.catalogoBolas,
                captura: welcome.captura,
                chanceShiny: welcome.chanceShiny,
                shinyLooks: welcome.shinyLooks,
                bicicletas: welcome.bicicletas,
            };
        }
        const timer = setTimeout(() => {
            if (!pending.has(id)) return;
            pending.delete(id);
            if (!existingKey) sentWelcomes.delete(welcome);
            const timeoutErr = new Error(`Worker /hunt timeout (${workerTimeoutMs}ms)`);
            if (worker === w) {
                failPendingWorker(timeoutErr);
                w.terminate().catch(() => {});
            }
            rejectPromise(timeoutErr);
        }, workerTimeoutMs);
        timer.unref?.();
        pending.set(id, {
            timer,
            resolve: resolvePromise,
            reject: rejectPromise,
            onCacheMiss: () => {
                sentWelcomes.delete(welcome);
                if (retried || disposed) {
                    resolvePromise(null);
                    return;
                }
                evaluateInWorker(extDir, { welcome, state, activePk, metric, region }, true).then(resolvePromise, rejectPromise);
            },
        });
        try {
            w.postMessage({
                id,
                extDir,
                welcomeKey,
                welcome: welcomePayload,
                state: compactStateForWorker(state, activePk),
                metric,
                region,
            });
        } catch (err) {
            clearTimeout(timer);
            pending.delete(id);
            if (!existingKey) sentWelcomes.delete(welcome);
            if (pending.size === 0) scheduleIdleTerminate();
            rejectPromise(err);
        }
    });

    const ensureRuntime = async () => {
        const extDir = getExtensionDir();
        if (!extDir) return null;
        if (!runtimePromise) {
            runtimePromise = (async () => {
                const sandbox = {
                    console,
                    fetch: fetchFn,
                    URL,
                    URLSearchParams,
                    performance: globalThis.performance || { now: () => Date.now() },
                    setTimeout,
                    clearTimeout,
                    Intl,
                    location: { origin: 'https://pokeidle.io', href: 'https://pokeidle.io/app' },
                    document: { querySelector: () => null },
                };
                sandbox.globalThis = sandbox;
                sandbox.self = sandbox;
                sandbox.window = sandbox;
                const ctx = vm.createContext(sandbox);
                for (const rel of HUNT_REQUIRED_FILES) {
                    const filePath = join(extDir, rel);
                    const code = readFileSync(filePath, 'utf8');
                    vm.runInContext(code, ctx, { filename: filePath });
                }
                const PIH = sandbox.__pokeidleHunt;
                if (!PIH?.carregarJogo || !PIH?.engine?.analisar) {
                    throw new Error('Motor /hunt invalido na extensao local.');
                }
                const game = await PIH.carregarJogo();
                return { PIH, game };
            })().catch((err) => {
                runtimePromise = null;
                throw err;
            });
        }
        return runtimePromise;
    };

    const evaluateInline = async ({ welcome, state, activePk, metric, region }) => {
        const loaded = await ensureRuntime();
        if (!loaded) return null;
        const { PIH, game } = loaded;
        const tipoRaw = state?.diaSazonal?.tipo;
        const tipoDoDia = SEASONAL_TYPES.has(tipoRaw) ? tipoRaw : null;

        const ctx = {
            mod: game.mod,
            especies: game.especies,
            hunts: welcome.hunts ?? [],
            consts: {
                tabelaTipos: welcome.tabelaTipos,
                ampliacaoHunt: welcome.ampliacaoHunt,
                multHpSelvagem: welcome.multHpSelvagem,
                multDanoSelvagem: welcome.multDanoSelvagem,
                tiposBoost: welcome.tiposBoost,
                catalogoBolas: welcome.catalogoBolas,
                captura: welcome.captura,
                chanceShiny: welcome.chanceShiny,
                shinyLooks: welcome.shinyLooks,
                bicicletas: welcome.bicicletas,
            },
            eu: state,
            ritmo: PIH.ritmo ?? null,
            mapaVisto: () => null,
            ritmoMedido: () => null,
        };

        const result = PIH.engine.analisar(activePk, ctx, {
            ordem: metric,
            soLiberadas: true,
            regiao: region || '',
            tipoDoDia,
        });
        const eligible = (result?.linhas || []).filter((row) => row.liberada && !row.inviavel);
        const regional = region ? eligible.filter((row) => row.regiao === region) : null;
        const pool = regional?.length ? regional : eligible;
        const isSafe = (row) => !row.umHit && !(Number(row.mortesH || 0) >= 0.5);
        const best = pool.find(isSafe) || pool[0];
        if (!best?.slug) return null;

        const value = { xp: best.xpPokemonH, ouro: best.ouroH, shiny: best.shinyH }[metric];
        if (!Number.isFinite(value) || value <= 0) return null;
        const ranked = pool
            .filter((row) => row?.slug)
            .map((row) => {
                const safeNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
                const rawVal = Number({ xp: row.xpPokemonH, ouro: row.ouroH, shiny: row.shinyH }[metric]);
                const rawHours = row.hoursPerEgg != null ? Number(row.hoursPerEgg) : NaN;
                return {
                    slug: String(row.slug),
                    name: String(row.nome || row.slug),
                    level: safeNum(row.nivel),
                    region: String(row.regiao || ''),
                    value: Number.isFinite(rawVal) ? rawVal : 0,
                    xpH: safeNum(row.xpPokemonH),
                    goldH: safeNum(row.ouroH),
                    shinyH: safeNum(row.shinyH),
                    fragH: safeNum(row.fragH),
                    hoursPerEgg: Number.isFinite(rawHours) ? rawHours : null,
                    killsH: safeNum(row.killsH ?? row.abatesH),
                    unsafe: Boolean(row.umHit || Number(row.mortesH || 0) >= 0.5),
                };
            });
        return {
            slug: best.slug,
            name: best.nome,
            pokemonId: activePk.id,
            pokemonLevel: activePk.level,
            level: best.nivel,
            region: best.regiao,
            value,
            unsafe: Boolean(best.umHit || Number(best.mortesH || 0) >= 0.5),
            extensionOptions: {
                selectedRegion: typeof region === 'string' ? region : '',
                appliedRegion: regional?.length ? region : '',
            },
            ranked,
            source: 'headless',
        };
    };

    const normalizeNativeResult = (raw, { activePk, metric, region, huntsBySlug }) => {
        if (!raw || typeof raw !== 'object') return null;
        const rawList = Array.isArray(raw)
            ? raw
            : (Array.isArray(raw.byMetric?.[metric])
                ? raw.byMetric[metric]
                : (Array.isArray(raw.ranked) ? raw.ranked : (Array.isArray(raw.linhas) ? raw.linhas : [])));
        const metricKey = metric === 'ouro' ? 'goldH' : (metric === 'shiny' ? 'shinyH' : (metric === 'frag' ? 'fragH' : 'xpH'));
        const safeNum = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
        const allMapped = rawList
            .filter((row) => row && row.slug)
            .map((row) => {
                const huntMeta = huntsBySlug?.get(String(row.slug)) || null;
                const xpH = safeNum(row.xpH ?? row.xpPokemonH);
                const goldH = safeNum(row.goldH ?? row.ouroH);
                const shinyH = safeNum(row.shinyH);
                const killsH = safeNum(row.killsH ?? row.abatesH);
                const eggChance = safeNum(row.eggChance);
                const fragRaw = row.fragH != null ? Number(row.fragH) : killsH * eggChance;
                const fragH = Number.isFinite(fragRaw) ? fragRaw : 0;
                const rawHpe = row.hoursPerEgg != null ? Number(row.hoursPerEgg) : NaN;
                const hoursPerEgg = Number.isFinite(rawHpe) ? rawHpe : (fragH > 0 ? Number((10 / fragH).toFixed(2)) : null);
                const valCandidate = row.value != null ? Number(row.value) : Number({ xp: xpH, ouro: goldH, shiny: shinyH, frag: fragH }[metric]);
                const val = Number.isFinite(valCandidate) ? valCandidate : 0;
                return {
                    slug: String(row.slug),
                    name: String(row.name || row.nome || huntMeta?.nome || row.slug),
                    level: safeNum(row.level ?? row.nivel ?? huntMeta?.nivel),
                    region: String(row.region ?? row.regiao ?? huntMeta?.regiao ?? ''),
                    value: val,
                    xpH,
                    goldH,
                    shinyH,
                    fragH,
                    hoursPerEgg,
                    killsH,
                    eggStep: row.eggStep ?? null,
                    eggChance,
                    stoneChance: safeNum(row.stoneChance),
                    unsafe: Boolean(row.unsafe || row.umHit || Number(row.mortesH || 0) >= 0.5),
                };
            });
        const regional = region ? allMapped.filter((r) => r.region === region) : null;
        const ranked = regional?.length ? regional : allMapped;
        const bestRaw = (!Array.isArray(raw) && !region && raw.best)
            ? raw.best
            : (ranked.find((r) => !r.unsafe) || ranked[0] || null);
        if (!bestRaw?.slug) return null;
        const bestXpH = safeNum(bestRaw.xpH ?? bestRaw.xpPokemonH);
        const bestGoldH = safeNum(bestRaw.goldH ?? bestRaw.ouroH);
        const bestShinyH = safeNum(bestRaw.shinyH);
        const bestFragRaw = bestRaw.fragH != null ? Number(bestRaw.fragH) : (safeNum(bestRaw.killsH) * safeNum(bestRaw.eggChance));
        const bestFragH = Number.isFinite(bestFragRaw) ? bestFragRaw : 0;
        const bestValRaw = bestRaw.value != null ? Number(bestRaw.value)
            : (bestRaw[metricKey] != null ? Number(bestRaw[metricKey]) : Number({ xp: bestXpH, ouro: bestGoldH, shiny: bestShinyH, frag: bestFragH }[metric]));
        const bestValue = Number.isFinite(bestValRaw) ? bestValRaw : 0;
        if (bestValue <= 0) return null;
        const bestHpeRaw = bestRaw.hoursPerEgg != null ? Number(bestRaw.hoursPerEgg) : NaN;
        const best = {
            slug: String(bestRaw.slug),
            name: String(bestRaw.name || bestRaw.nome || bestRaw.slug),
            level: safeNum(bestRaw.level ?? bestRaw.nivel),
            region: String(bestRaw.region ?? bestRaw.regiao ?? ''),
            value: bestValue,
            xpH: bestXpH,
            goldH: bestGoldH,
            shinyH: bestShinyH,
            fragH: bestFragH,
            hoursPerEgg: Number.isFinite(bestHpeRaw) ? bestHpeRaw : (bestFragH > 0 ? Number((10 / bestFragH).toFixed(2)) : null),
            unsafe: Boolean(bestRaw.unsafe || bestRaw.umHit || Number(bestRaw.mortesH || 0) >= 0.5),
        };
        return {
            slug: best.slug,
            name: best.name,
            pokemonId: raw.pokemonId ?? activePk.id,
            pokemonLevel: raw.pokemonLevel ?? activePk.level,
            level: best.level,
            region: best.region,
            value: best.value,
            unsafe: best.unsafe,
            metric,
            best,
            ranked,
            source: 'native',
        };
    };

    const evaluateNative = async ({ welcome, state, activePk = null, metric = 'xp', region = '', captureConfig, ballPrices, speciesById } = {}) => {
        if (!welcome || !state) return null;
        const resolvedPk = activePk || (state.pokemons || []).find((pk) => pk && String(pk.id) === String(state.activeId));
        if (!resolvedPk?.id) return null;
        const analyser = typeof options.analyzeNativeHunts === 'function'
            ? options.analyzeNativeHunts
            : await getNativeHuntAnalyser();
        if (!analyser) return null;

        const allHunts = Array.isArray(welcome.hunts) ? welcome.hunts : [];
        const huntsBySlug = new Map(allHunts.filter((h) => h?.slug).map((h) => [String(h.slug), h]));
        const trainerLvl = Number(state.level || 0);
        const unlockedSet = Array.isArray(state.huntsLiberadas) ? new Set(state.huntsLiberadas.map(String)) : null;
        const eligibleHunts = allHunts.filter((h) => {
            if (!h?.slug) return false;
            if (trainerLvl > 0 && Number(h.nivel || 0) > trainerLvl) return false;
            if (h.requer && unlockedSet && !unlockedSet.has(String(h.slug))) return false;
            return true;
        });

        const bikeList = Array.isArray(state.bicicletas?.lista)
            ? state.bicicletas.lista
            : (Array.isArray(state.bicicletas) ? state.bicicletas : []);
        const equippedBikeId = state.bicicletas?.equipadaId ?? state.bicicleta?.id ?? state.bicicletaId ?? null;
        const equippedBike = state.bicicleta
            || (equippedBikeId != null ? bikeList.find((b) => b && String(b.id) === String(equippedBikeId)) : null)
            || bikeList.find((b) => b?.equipada)
            || null;
        const bikeRarity = equippedBike?.rar ?? equippedBike?.raridade ?? equippedBike?.rarity ?? null;

        const preySpawnExtra = {};
        const cartelas = state?.automation?.prey?.cartelas;
        if (Array.isArray(cartelas)) {
            const spawnByEst = [1, 2, 3, 4, 5];
            for (const c of cartelas) {
                if (!c || c.bonus !== 'spawn' || c.pk == null) continue;
                const est = Math.max(1, Math.min(5, Math.floor(Number(c.est ?? c.estrelas ?? 1) || 1)));
                const pkId = Number(c.pk);
                if (Number.isFinite(pkId)) {
                    preySpawnExtra[pkId] = (preySpawnExtra[pkId] || 0) + (spawnByEst[est - 1] || 1);
                }
            }
        }

        const raw = analyser({
            hunts: eligibleHunts,
            activePokemon: resolvedPk,
            trainer: state,
            speciesById: speciesById ?? options.speciesById ?? welcome.especies ?? welcome.speciesById ?? null,
            typeChart: welcome.tabelaTipos ?? null,
            diaSazonal: state.diaSazonal ?? null,
            bikeRarity,
            preySpawnExtra,
            captureConfig,
            ballPrices,
        });
        return normalizeNativeResult(raw, { activePk: resolvedPk, metric, region, huntsBySlug });
    };

    const evaluateMetric = async ({ welcome, state, metric = 'xp', region = '', captureConfig, ballPrices, speciesById, preferNative = false } = {}) => {
        if (!welcome || !state) return null;
        const activePk = (state.pokemons || []).find((pk) => pk && String(pk.id) === String(state.activeId));
        if (!activePk?.id) return null;
        const extDir = getExtensionDir();
        const canRunExtension = Boolean(!preferNative && extDir && activePk.stats && metric !== 'frag' && metric !== 'shiny');

        const cacheKey = `${buildEvalCacheKey(welcome, state, activePk, metric, region, captureConfig, ballPrices, speciesById)}:${preferNative ? 'n' : 'e'}`;
        const now = Date.now();
        const cached = evalCache.get(cacheKey);
        if (cached && now - cached.at < EVAL_CACHE_TTL_MS) {
            return cached.result;
        }
        if (inFlight.has(cacheKey)) {
            return inFlight.get(cacheKey);
        }

        const run = (async () => {
            let res = null;
            if (canRunExtension) {
                if (useWorker) {
                    try {
                        res = await evaluateInWorker(extDir, { welcome, state, activePk, metric, region });
                    } catch {
                        if (disposed) return null;
                        res = await evaluateInline({ welcome, state, activePk, metric, region });
                    }
                } else {
                    res = await evaluateInline({ welcome, state, activePk, metric, region });
                }
            }
            if (!res) {
                res = await evaluateNative({ welcome, state, activePk, metric, region, captureConfig, ballPrices, speciesById });
            }
            if (evalCache.size >= MAX_EVAL_CACHE) {
                const oldest = evalCache.keys().next().value;
                evalCache.delete(oldest);
            }
            evalCache.set(cacheKey, { at: Date.now(), result: res });
            return res;
        })().finally(() => {
            inFlight.delete(cacheKey);
        });

        inFlight.set(cacheKey, run);
        return run;
    };

    // "Otimizado" nao existe no motor do /hunt: roda o ranking de XP (que ja traz XP/h e Shiny/h de
    // cada mapa) e recombina as duas colunas em applyOptimizedRanking.
    const evaluate = async (args = {}) => {
        if (args.metric === OPTIMIZED_METRIC) {
            const base = await evaluateMetric({ ...args, metric: 'xp' });
            if (!base) return null;
            if (!args.context) return applyOptimizedRanking(base);
            let nativeResult = args.context.nativeResult || null;
            if (!nativeResult && base.source !== 'native' && args.welcome && args.state) {
                nativeResult = await evaluateNative({
                    ...args,
                    metric: 'xp',
                });
            }
            return applyOptimizedRanking(base, { ...args.context, nativeResult });
        }

        const base = await evaluateMetric(args);
        if (!base || args.hybrid !== true) return base;

        let rows = Array.isArray(base.ranked) ? base.ranked : [];
        if (base.source !== 'native' && args.welcome && args.state) {
            const nativeResult = await evaluateNative({
                ...args,
                metric: args.metric || 'xp',
            });
            if (nativeResult) {
                rows = enrichRankedWithNative(rows, nativeResult);
            }
        }

        const ctx = args.context;
        if (ctx && ctx.useHistory !== false && ctx.historyStore) {
            const activePk = ctx.activePokemon
                || (args.state?.pokemons || []).find((pk) => pk && String(pk.id) === String(args.state?.activeId))
                || null;
            if (activePk) {
                rows = rows.map((row) => blendHuntRowWithMeasured(
                    row,
                    ctx.historyStore.getMeasuredFor({
                        slug: row.slug,
                        accountKey: ctx.accountKey,
                        speciesId: activePk.speciesId,
                        pokemonLevel: activePk.level,
                        xpMult: ctx.xpMult || 1,
                        lootMult: ctx.lootMult || 1,
                    }),
                ));
            }
        }

        const metric = args.metric || 'xp';
        const metricKey = metric === 'ouro' ? 'goldH' : (metric === 'shiny' ? 'shinyH' : (metric === 'frag' ? 'fragH' : 'xpH'));
        const ranked = rows
            .map((row) => {
                const rawVal = Number(row[metricKey] ?? row.value ?? 0);
                return { ...row, value: Number.isFinite(rawVal) ? rawVal : 0 };
            })
            .sort((a, b) => (b.value - a.value) || ((Number(b.xpH) || 0) - (Number(a.xpH) || 0)) || ((Number(a.level) || 0) - (Number(b.level) || 0)));
        const best = ranked.find((r) => !r.unsafe) || ranked[0] || null;
        if (!best) return base;
        return {
            ...base,
            slug: best.slug,
            name: best.name,
            level: best.level,
            region: best.region,
            value: best.value,
            unsafe: best.unsafe,
            best,
            ranked,
        };
    };

    const dispose = () => {
        disposed = true;
        clearIdleTimer();
        const w = worker;
        failPendingWorker(new Error('Evaluator disposed'));
        if (w) {
            w.terminate().catch(() => {});
        }
        inFlight.clear();
        evalCache.clear();
    };

    return {
        isAvailable: () => Boolean(getExtensionDir() || cachedNativeAnalyser || typeof options.analyzeNativeHunts === 'function' || existsSync(NATIVE_ANALYSER_URL)),
        getExtensionDir,
        evaluateNative,
        evaluate,
        dispose,
    };
}

export async function readHuntGuideInPage(metric) {
    const guide = globalThis.__pokeidleHunt;
    const calc = guide?.calculo;
    if (!guide?.engine?.analisar || !guide.carregarJogo || !calc?.pronto?.()) return null;

    const pokemon = calc.pkAtivo();
    const game = await guide.carregarJogo();
    if (!pokemon?.id || calc.pkAtivo()?.id !== pokemon.id) return null;
    const opts = calc.opcoes();
    const result = guide.engine.analisar(pokemon, calc.contexto(game, pokemon), {
        ...opts, ordem: metric, soLiberadas: true,
    });
    const eligible = (result?.linhas || []).filter((row) => row.liberada && !row.inviavel);
    const regional = opts.regiao && eligible.filter((row) => row.regiao === opts.regiao);
    const pool = regional?.length ? regional : eligible;
    const isSafe = (row) => !row.umHit && !(Number(row.mortesH || 0) >= 0.5);
    const best = pool.find(isSafe) || pool[0];
    if (!best?.slug) return null;
    const value = { xp: best.xpPokemonH, ouro: best.ouroH, shiny: best.shinyH }[metric];
    if (!Number.isFinite(value) || value <= 0) return null;
    const ranked = pool
        .filter((row) => row?.slug)
        .map((row) => ({
            slug: String(row.slug),
            name: String(row.nome || row.slug),
            level: Number(row.nivel || 0),
            region: String(row.regiao || ''),
            value: Number({ xp: row.xpPokemonH, ouro: row.ouroH, shiny: row.shinyH }[metric] || 0),
            xpH: Number(row.xpPokemonH || 0),
            goldH: Number(row.ouroH || 0),
            shinyH: Number(row.shinyH || 0),
            unsafe: Boolean(row.umHit || Number(row.mortesH || 0) >= 0.5),
        }));
    return {
        slug: best.slug,
        name: best.nome,
        pokemonId: pokemon.id,
        pokemonLevel: pokemon.level,
        level: best.nivel,
        region: best.regiao,
        value,
        unsafe: Boolean(best.umHit || Number(best.mortesH || 0) >= 0.5),
        extensionOptions: {
            signature: JSON.stringify(Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))),
            selectedRegion: typeof opts.regiao === 'string' ? opts.regiao : '',
            appliedRegion: regional?.length ? opts.regiao : '',
        },
        ranked,
    };
}

export const OPTIMIZED_METRIC = 'otimizado';

/**
 * Mescla colunas nativas (fragmentos, ovos, pedras, abates/h e regiao) em um ranking existente.
 * @param {Array<object>} ranked Lista de linhas de hunts.
 * @param {object|null} nativeResult Resultado retornado por evaluateNative/analyzeNativeHunts.
 * @returns {Array<object>} Lista enriquecida.
 */
export function enrichRankedWithNative(ranked, nativeResult) {
    if (!Array.isArray(ranked)) return [];
    const nativeList = Array.isArray(nativeResult?.ranked) ? nativeResult.ranked : [];
    if (nativeList.length === 0) return ranked;
    const bySlug = new Map(nativeList.filter((r) => r?.slug).map((r) => [String(r.slug), r]));
    if (bySlug.size === 0) return ranked;

    return ranked.map((row) => {
        if (!row?.slug) return row;
        const nat = bySlug.get(String(row.slug));
        if (!nat) return row;
        return {
            ...row,
            shinyH: Number.isFinite(nat.shinyH) ? nat.shinyH : row.shinyH,
            fragH: Number(row.fragH) > 0 ? Number(row.fragH) : Number(nat.fragH || 0),
            hoursPerEgg: row.hoursPerEgg != null ? row.hoursPerEgg : (nat.hoursPerEgg ?? null),
            eggChance: Number(row.eggChance) > 0 ? Number(row.eggChance) : Number(nat.eggChance || 0),
            eggStep: row.eggStep ?? nat.eggStep ?? null,
            stoneChance: Number(row.stoneChance) > 0 ? Number(row.stoneChance) : Number(nat.stoneChance || 0),
            killsH: Number(row.killsH) > 0 ? Number(row.killsH) : Number(nat.killsH || 0),
            region: row.region || nat.region || '',
        };
    });
}

function readBestiaryKills(bestiaryMap, pokeId) {
    if (!bestiaryMap) return 0;
    const raw = bestiaryMap instanceof Map
        ? (bestiaryMap.get(pokeId) ?? bestiaryMap.get(String(pokeId)))
        : (bestiaryMap[pokeId] ?? bestiaryMap[String(pokeId)]);
    if (typeof raw === 'number') return Math.max(0, raw);
    if (raw && typeof raw === 'object') {
        return Math.max(0, Number(raw.abates ?? raw.kills ?? raw.count ?? raw.c ?? 0) || 0);
    }
    return 0;
}

/**
 * Calcula sinergia de Bestiario de uma hunt com base na proximidade do proximo degrau.
 * @param {object} hunt Definicao da hunt com especies.
 * @param {object|Map|null} bestiaryMap Mapa de abates por speciesId.
 * @param {number} [killsH=0] Ritmo estimado de abates por hora na hunt.
 * @returns {{ bonusMult: number, bonusPct: number, tag: object|null }}
 */
export function computeBestiaryHuntSynergy(hunt, bestiaryMap, killsH = 0) {
    if (!hunt?.especies?.length || !bestiaryMap) {
        return { bonusMult: 1, bonusPct: 0, tag: null };
    }
    const safeKillsH = Number.isFinite(Number(killsH)) && Number(killsH) > 0 ? Number(killsH) : 0;
    const totalPontos = hunt.especies.reduce((acc, e) => acc + Math.max(0, Number(e?.pontos) || 0), 0);
    const denom = totalPontos > 0 ? totalPontos : hunt.especies.length;
    let bestPct = 0;
    let bestEntry = null;

    for (const esp of hunt.especies) {
        const pokeId = Number(esp?.pokeId);
        if (!Number.isFinite(pokeId)) continue;
        const pontos = totalPontos > 0 ? Math.max(0, Number(esp?.pontos) || 0) : 1;
        const share = denom > 0 ? (pontos / denom) : 0;
        const kills = readBestiaryKills(bestiaryMap, pokeId);
        const prog = bestiaryProgress(kills, safeKillsH > 0 ? (safeKillsH / 60) * share : 0);
        if (!prog.next || !Number.isFinite(prog.pct)) continue;
        const hasEta = prog.etaMin != null && Number.isFinite(prog.etaMin) && prog.etaMin <= 360;
        if (prog.pct >= 45 || hasEta) {
            const bpWeight = prog.next.bp >= 50 ? 1.0 : (prog.next.bp >= 15 ? 0.8 : 0.65);
            const pctFactor = Math.max(0, (prog.pct - 30) / 70);
            const etaBoost = hasEta
                ? Math.max(0, (360 - prog.etaMin) / 360) * 0.6
                : 0;
            const rawPct = Math.min(15, Math.round((pctFactor * 11 + etaBoost * 8) * bpWeight * 10) / 10);
            if (rawPct > bestPct) {
                bestPct = rawPct;
                bestEntry = { pokeId, prog };
            }
        }
    }

    return {
        bonusMult: 1 + bestPct / 100,
        bonusPct: bestPct,
        tag: bestEntry && bestPct >= 2
            ? {
                speciesId: bestEntry.pokeId,
                pct: Math.round(bestEntry.prog.pct),
                remaining: bestEntry.prog.killsRemaining,
                nextTier: bestEntry.prog.next.abates,
                bp: bestEntry.prog.next.bp,
            }
            : null,
    };
}

function setContainsSpecies(collection, pokeId) {
    if (!collection) return false;
    if (collection instanceof Set) {
        return collection.has(pokeId) || collection.has(String(pokeId)) || collection.has(Number(pokeId));
    }
    if (Array.isArray(collection)) {
        return collection.includes(pokeId) || collection.includes(String(pokeId)) || collection.includes(Number(pokeId));
    }
    if (typeof collection === 'object') {
        return Boolean(collection[pokeId] || collection[String(pokeId)]);
    }
    return false;
}

/**
 * Calcula sinergia de colecao (Pokedex e Top Catch) para uma hunt.
 * @param {object} hunt Definicao da hunt com especies.
 * @param {object} [options] Conjuntos pokedexSet e topCatchKeys.
 * @returns {{ missingDex: number, missingTopCatch: number, bonusPct: number, bonusMult: number }}
 */
function normalizePokedexKey(pokeId) {
    const id = Number(pokeId);
    if (!Number.isFinite(id) || id < 1) return null;
    if (id >= 10501 && id <= 10548) return id - 8500;
    if (id >= 2001 && id < 2059) return id;
    if (id >= 13000) return id % 1000;
    return id;
}

export function computeCollectionHuntSynergy(hunt, { pokedexSet = null, topCatchKeys = null } = {}) {
    if (!hunt?.especies?.length) {
        return { missingDex: 0, missingTopCatch: 0, bonusPct: 0, bonusMult: 1 };
    }
    let missingDex = 0;
    let missingTopCatch = 0;
    for (const esp of hunt.especies) {
        const pokeId = Number(esp?.pokeId);
        if (!Number.isFinite(pokeId)) continue;
        const dexKey = esp?.key ?? normalizePokedexKey(pokeId) ?? pokeId;
        if (pokedexSet && !setContainsSpecies(pokedexSet, dexKey) && !setContainsSpecies(pokedexSet, pokeId)) missingDex++;
        if (topCatchKeys && !setContainsSpecies(topCatchKeys, dexKey) && !setContainsSpecies(topCatchKeys, pokeId)) missingTopCatch++;
    }
    const bonusPct = Math.min(12, (missingTopCatch > 0 ? 8 : 0) + (missingDex > 0 ? 6 : 0));
    return {
        missingDex,
        missingTopCatch,
        bonusPct,
        bonusMult: 1 + bonusPct / 100,
    };
}

/**
 * Reordena um ranking de hunts pelo modo "otimizado": o melhor XP/h junto com a maior captura/h.
 * Sem context, mantém a media geometrica pura de XP/h e captura/h (0 a 100).
 * Com context, aplica motor hibrido (nativo + historico real + ouro/frag + bestiario + colecao).
 * @param {object} result Resultado do ranking de XP (com `ranked`: linhas com xpH, shinyH e unsafe).
 * @param {object|null} [context=null] Contexto opcional do motor hibrido.
 * @returns {object|null} Mesmo formato, com `metric: 'otimizado'` e `value` em pontos.
 */
export function applyOptimizedRanking(result, context = null) {
    let rows = Array.isArray(result?.ranked) ? result.ranked.filter((row) => row?.slug) : [];
    if (rows.length === 0) return null;

    const posNum = (v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : 0;
    };

    if (!context || typeof context !== 'object') {
        let maxXp = 0;
        let maxCap = 0;
        for (const row of rows) {
            const x = posNum(row.xpH);
            const c = posNum(row.shinyH);
            if (x > maxXp) maxXp = x;
            if (c > maxCap) maxCap = c;
        }
        if (maxXp <= 0) return null;
        const ranked = rows
            .map((row) => {
                const xpPct = (posNum(row.xpH) / maxXp) * 100;
                const capPct = maxCap > 0 ? (posNum(row.shinyH) / maxCap) * 100 : 100;
                return { ...row, value: Math.sqrt(xpPct * capPct), xpPct, capPct };
            })
            .sort((a, b) => (b.value - a.value) || (posNum(b.xpH) - posNum(a.xpH)) || ((Number(a.level) || 0) - (Number(b.level) || 0)));
        const best = ranked.find((row) => !row.unsafe) || ranked[0];
        if (!(best.value > 0)) return null;
        return {
            ...result,
            slug: best.slug,
            name: best.name,
            level: best.level,
            region: best.region,
            value: best.value,
            unsafe: best.unsafe,
            metric: OPTIMIZED_METRIC,
            best,
            ranked,
        };
    }

    if (context.nativeResult) {
        rows = enrichRankedWithNative(rows, context.nativeResult);
    }
    if (context.useHistory !== false && context.historyStore && context.activePokemon) {
        rows = rows.map((row) => blendHuntRowWithMeasured(
            row,
            context.historyStore.getMeasuredFor({
                slug: row.slug,
                accountKey: context.accountKey,
                speciesId: context.activePokemon.speciesId,
                pokemonLevel: context.activePokemon.level,
                xpMult: context.xpMult || 1,
                lootMult: context.lootMult || 1,
            }),
        ));
    }

    let maxXp = 0;
    let maxCap = 0;
    let maxGold = 0;
    let maxFrag = 0;
    for (const row of rows) {
        const x = posNum(row.xpH);
        const c = posNum(row.shinyH);
        const g = posNum(row.goldH);
        const f = posNum(row.fragH);
        if (x > maxXp) maxXp = x;
        if (c > maxCap) maxCap = c;
        if (g > maxGold) maxGold = g;
        if (f > maxFrag) maxFrag = f;
    }
    if (maxXp <= 0) return null;

    const ranked = rows
        .map((row) => {
            const xpH = posNum(row.xpH);
            const shinyH = posNum(row.shinyH);
            const goldH = posNum(row.goldH);
            const fragH = posNum(row.fragH);
            const xpPct = (xpH / maxXp) * 100;
            const capPct = maxCap > 0 ? (shinyH / maxCap) * 100 : 100;
            const goldPct = maxGold > 0 ? (goldH / maxGold) * 100 : 0;
            const fragPct = maxFrag > 0 ? (fragH / maxFrag) * 100 : 0;
            const geom = Math.sqrt(xpPct * capPct);
            const goldW = maxGold > 0 ? 0.14 : 0;
            const fragW = maxFrag > 0 ? 0.08 : 0;
            const coreW = 1 - goldW - fragW;
            const baseScore = coreW * geom + goldW * goldPct + fragW * fragPct;

            const huntObj = context.huntsBySlug instanceof Map
                ? context.huntsBySlug.get(row.slug)
                : context.huntsBySlug?.[row.slug];
            const bestiarySyn = (context.useBestiary !== false && huntObj && context.bestiary)
                ? computeBestiaryHuntSynergy(huntObj, context.bestiary, posNum(row.killsH))
                : { bonusMult: 1, bonusPct: 0, tag: null };
            const colSyn = (context.useCollection !== false && huntObj && baseScore >= 55 && (context.pokedexSet || context.topCatchKeys))
                ? computeCollectionHuntSynergy(huntObj, {
                    pokedexSet: context.pokedexSet,
                    topCatchKeys: context.topCatchKeys,
                })
                : { missingDex: 0, missingTopCatch: 0, bonusPct: 0, bonusMult: 1 };

            const value = Math.min(125, baseScore * bestiarySyn.bonusMult * colSyn.bonusMult);
            const reasons = [];
            if (row.measured) reasons.push('Medido');
            if (bestiarySyn.tag && bestiarySyn.bonusPct >= 3) {
                reasons.push(`Bestiário ${bestiarySyn.tag.pct}%`);
            }
            if (colSyn.missingTopCatch > 0) reasons.push('Top Catch');
            if (colSyn.missingDex > 0) reasons.push('Dex');
            if (fragH > 0 && fragPct >= 60) reasons.push('+Frag');

            return {
                ...row,
                value,
                xpPct,
                capPct,
                goldPct,
                fragPct,
                bestiaryTag: bestiarySyn.tag,
                reasons,
            };
        })
        .sort((a, b) => (b.value - a.value) || (posNum(b.xpH) - posNum(a.xpH)) || ((Number(a.level) || 0) - (Number(b.level) || 0)));

    const best = ranked.find((row) => !row.unsafe) || ranked[0];
    if (!(best.value > 0)) return null;
    return {
        ...result,
        slug: best.slug,
        name: best.name,
        level: best.level,
        region: best.region,
        value: best.value,
        unsafe: best.unsafe,
        metric: OPTIMIZED_METRIC,
        best,
        ranked,
    };
}

export function describeHuntGuide(result, metric) {
    if (!result) return '';
    const safeVal = Number.isFinite(Number(result.value)) ? Number(result.value) : 0;
    if (metric === OPTIMIZED_METRIC) {
        const best = result.best || result;
        const xpVal = Number.isFinite(Number(best.xpH)) ? Number(best.xpH) : 0;
        const capVal = Number.isFinite(Number(best.capPct)) ? Number(best.capPct) : 0;
        return `${result.name} · Nv ${result.level} · otimizado ${Math.round(safeVal)} pts (${formatCompactBR(xpVal)} XP/h, captura em ${Math.round(capVal)}% do melhor)`;
    }
    if (metric === 'frag') {
        const fragVal = safeVal > 0 ? safeVal : 0;
        const hEgg = fragVal > 0 ? formatCompactBR(10 / fragVal) : '?';
        return `${result.name} · Nv ${result.level} · ${fragVal.toFixed(2).replace('.', ',')} frag/h (~${hEgg} h/Ovo)`;
    }
    const rate = metric === 'shiny'
        ? (safeVal > 0 ? `1 shiny a cada ${formatCompactBR(1 / safeVal)} h (estimativa)` : '1 shiny a cada ? h (estimativa)')
        : `${formatCompactBR(safeVal)} ${metric === 'xp' ? 'XP/h' : 'gold/h'}`;
    return `${result.name} · Nv ${result.level} · ${rate}`;
}
