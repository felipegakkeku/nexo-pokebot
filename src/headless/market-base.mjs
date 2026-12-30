// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Base local de mercado: vendas reais do histórico global do jogo, médias de 7 dias dos itens e o
// catálogo de espécies, guardados no PC e compartilhados entre as contas (pasta raiz do Hub).
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { isMegaSpeciesId } from './pvp-meta.mjs';

export const MARKET_BASE_FILE = '.pokebot-market-base.json';
export const SPECIES_CACHE_FILE = '.pokebot-species-cache.json';
/** Arquivo pequeno com a hora da última leitura do mercado: as contas consultam sem abrir a base inteira. */
export const MARKET_SYNC_FILE = '.pokebot-market-sync.json';
export const MARKET_WINDOW_DAYS = 30;
/** Validade de uma leitura do histórico do Mercado, dividida entre todas as contas: de 45 a 90 min. */
export const MARKET_SYNC_VALID_MS = Object.freeze([45 * 60_000, 90 * 60_000]);
export function rollSyncValidity(rand = Math.random) {
    const [lo, hi] = MARKET_SYNC_VALID_MS;
    return Math.round(lo + Math.min(1, Math.max(0, Number(rand()) || 0)) * (hi - lo));
}

/**
 * Respostas iguais para todo mundo (o resumo `market.itens`) divididas entre as contas do processo: uma pede, as
 * outras aproveitam. Nada de carteira, anúncio próprio ou compra entra aqui.
 */
export function createSharedQueryCache({ now = Date.now, maxEntries = 16, claimMs = 15_000 } = {}) {
    const entries = new Map(); // chave -> { value, at, owner, claimedAt }
    const entryOf = (key) => {
        let entry = entries.get(key);
        if (!entry) {
            entry = { value: undefined, at: -Infinity, owner: null, claimedAt: -Infinity };
            entries.set(key, entry);
            while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
        }
        return entry;
    };
    const age = (from) => {
        const ms = now() - from;
        return ms >= 0 ? ms : Infinity; // relógio do PC voltou: não confia no que está guardado
    };
    return {
        /** 'fresh' traz a resposta guardada; 'wait': outra conta já pediu; 'ask': esta conta pede agora. */
        request(key, owner, maxAgeMs) {
            const entry = entryOf(key);
            if (age(entry.at) < maxAgeMs) return { status: 'fresh', value: entry.value, at: entry.at };
            if (entry.owner !== null && entry.owner !== owner && age(entry.claimedAt) < claimMs) return { status: 'wait' };
            entry.owner = owner;
            entry.claimedAt = now();
            return { status: 'ask' };
        },
        put(key, value) {
            Object.assign(entryOf(key), { value, at: now(), owner: null, claimedAt: -Infinity });
        },
        /** Conta que caiu, pausou ou desistiu: outra pode pedir na hora. */
        release(owner) {
            for (const entry of entries.values()) if (entry.owner === owner) entry.owner = null;
        },
        clear: () => entries.clear(),
    };
}

/** O cache de todas as contas deste processo. */
export const sharedMarketQueries = createSharedQueryCache();
export function resolveMaxSales(env = process.env) {
    const raw = Number(env?.NEXO_MARKET_MAX_SALES);
    if (Number.isFinite(raw) && raw > 0) return Math.max(1_000, Math.min(50_000, Math.floor(raw)));
    if (env?.NEXO_MOBILE_DAEMON === '1' || env?.NEXO_ECO === '1') return 10_000;
    return 50_000;
}
const MAX_SALES = resolveMaxSales();

/** Pasta raiz compartilhada (fora de .pokebot-accounts/<n>). */
export function resolveSharedRoot(cwd) {
    const abs = resolve(cwd || process.cwd());
    const parent = dirname(abs);
    return basename(parent) === '.pokebot-accounts' ? dirname(parent) : abs;
}

const warnedUnreadable = new Set();

/** Avisa uma unica vez por arquivo quando ele existe mas nao pode ser lido (JSON corrompido), em vez de virar "sem dados" em silencio. */
function warnUnreadable(path, err) {
    if (err?.code === 'ENOENT' || warnedUnreadable.has(path)) return;
    warnedUnreadable.add(path);
    console.warn(`[market-base] arquivo ilegivel, tratado como vazio: ${path} (${err?.message || err})`);
}

function readJson(path) {
    try {
        return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
    } catch (err) {
        warnUnreadable(path, err);
        return null;
    }
}

async function readJsonAsync(path) {
    try {
        return JSON.parse(await readFile(path, 'utf8'));
    } catch (err) {
        warnUnreadable(path, err);
        return null;
    }
}

async function mtimeOfAsync(path) {
    try {
        return (await stat(path)).mtimeMs;
    } catch {
        return 0;
    }
}

function isSortedByEm(arr) {
    for (let i = 1; i < arr.length; i++) {
        if ((arr[i]?.em || 0) < (arr[i - 1]?.em || 0)) return false;
    }
    return true;
}

const mtimeOf = (path) => {
    try {
        return statSync(path).mtimeMs;
    } catch {
        return 0;
    }
};

function writeJsonAtomic(path, data) {
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, path);
}

const ivSum = (f) => {
    const iv = f?.iv ?? f?.ivTotal ?? (f?.ivs ? Object.values(f.ivs).reduce((s, v) => s + (Number(v) || 0), 0) : null);
    return iv == null || !Number.isFinite(Number(iv)) ? null : Math.round(Number(iv));
};

/**
 * Chave de venda em numero (hash de 53 bits: FNV-1a de 32 + djb2 de 21) no lugar do texto.
 * Com 50 mil vendas a chave em texto custava ~11 MB de heap; o numero cabe no proprio objeto.
 * Chance de colisao com 50 mil vendas: perto de 1 em 7 milhoes, e o pior caso e perder uma venda.
 * @param {string|number} key
 * @returns {number}
 */
export function saleKey(key) {
    if (typeof key === 'number') return key;
    const str = String(key ?? '');
    let h = 2166136261;
    let g = 5381;
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        h = Math.imul(h ^ c, 16777619);
        g = Math.imul(g, 33) ^ c;
    }
    return (h >>> 0) * 2097152 + ((g >>> 0) & 2097151);
}

/** Bases gravadas antes do hash trazem `k` em texto: converte no lugar ao ler do disco. */
function normalizeSaleKeys(sales) {
    for (let i = 0; i < sales.length; i++) {
        const s = sales[i];
        if (s && typeof s.k === 'string') s.k = saleKey(s.k);
    }
    return sales;
}

/** Converte uma linha do histórico global do jogo numa venda compacta. Depósito e saque ficam de fora. */
export function compactSale(l) {
    if (!l || (l.tipo !== 'pokemon' && l.tipo !== 'item')) return null;
    const em = Number(l.em);
    const pr = Number(l.bruto ?? l.preco ?? l.price ?? l.valor);
    if (!Number.isFinite(em) || em <= 0 || !Number.isFinite(pr) || pr <= 0) return null;
    const m = l.moeda === 'orb' ? 'orb' : 'gold';
    if (l.tipo === 'pokemon') {
        const f = l.ficha || {};
        const sp = Number(f.speciesId ?? f.pokeId ?? l.speciesId ?? l.pokeId) || 0;
        if (!sp) return null;
        const isShiny = Boolean(f.shiny || l.shiny);
        const isMega = Boolean(isMegaSpeciesId(sp) || f.mega || l.mega);
        const hasZmove = Boolean(f.zmove || f.zMove || f.tmElemental);
        const hasAoe = Boolean(f.aoe || f.tmAoe);
        return {
            k: saleKey(`p|${em}|${l.pokemonId ?? f.id ?? sp}|${pr}|${l.vendedor ?? ''}`),
            t: 'p', em, sp, lv: Number(f.level ?? f.nivel) || 1, sh: isShiny ? 1 : 0,
            iv: ivSum(f), q: Number(f.quality ?? f.qualidade) || null, pot: Number(f.potencia ?? f.pot ?? f.power) || null,
            ...(isMega ? { mg: 1 } : {}),
            ...(hasZmove ? { zm: 1 } : {}),
            ...(hasAoe ? { aoe: 1 } : {}),
            ...(f.refino ? { rf: f.refino } : {}),
            pr, m,
        };
    }
    const id = Number(l.itemId ?? l.item?.id) || 0;
    const qtRaw = Number(l.qtd);
    const qt = Math.max(1, Number.isFinite(qtRaw) ? qtRaw : 1);
    return {
        k: saleKey(`i|${em}|${id || l.descricao || ''}|${pr}|${qt}|${l.vendedor ?? ''}`),
        t: 'i', em, id: id || null, d: id ? undefined : String(l.descricao || '').slice(0, 60),
        qt, pr, m,
    };
}

export function createMarketBase({ cwd, nowFn = Date.now } = {}) {
    const root = resolveSharedRoot(cwd);
    const basePath = join(root, MARKET_BASE_FILE);
    const speciesPath = join(root, SPECIES_CACHE_FILE);
    const syncPath = join(root, MARKET_SYNC_FILE);
    let data = { v: 1, lastSyncAt: 0, syncBy: null, medias: null, sales: [] };
    let keys = new Set();
    let dirty = false;
    let version = 0;
    let loaded = false;
    let diskMtime = 0; // mtime da base na última vez que lemos ou gravamos

    const invalidateCaches = () => {
        bySpeciesCache = null;
        statsCache = null;
    };

    const prune = () => {
        if (!isSortedByEm(data.sales)) {
            data.sales.sort((a, b) => (a.em || 0) - (b.em || 0));
        }
        const cut = nowFn() - MARKET_WINDOW_DAYS * 86_400_000;
        const n = data.sales.length;
        if (n > 0 && n <= MAX_SALES && data.sales[0]?.em >= cut && keys.size === n) return;
        const kept = [];
        for (let i = 0; i < n; i++) {
            const s = data.sales[i];
            if (s && s.em >= cut) kept.push(s);
        }
        data.sales = kept.length > MAX_SALES ? kept.slice(-MAX_SALES) : kept;
        const nextKeys = new Set();
        for (let i = 0; i < data.sales.length; i++) nextKeys.add(data.sales[i].k);
        keys = nextKeys;
        invalidateCaches();
    };

    const mergeLoadedDisk = (disk, mt) => {
        loaded = true;
        diskMtime = mt;
        if (disk && Array.isArray(disk.sales)) {
            const validDiskSales = normalizeSaleKeys(disk.sales.filter((s) => s && s.k && Number.isFinite(Number(s.em))));
            let nextSales;
            if (data.sales.length === 0) {
                nextSales = isSortedByEm(validDiskSales) ? validDiskSales : [...validDiskSales].sort((a, b) => (a.em || 0) - (b.em || 0));
            } else {
                const merged = new Map();
                for (let i = 0; i < validDiskSales.length; i++) {
                    const s = validDiskSales[i];
                    merged.set(s.k, s);
                }
                for (let i = 0; i < data.sales.length; i++) {
                    const s = data.sales[i];
                    if (s && !merged.has(s.k)) merged.set(s.k, s);
                }
                const mergedValues = [...merged.values()];
                nextSales = isSortedByEm(mergedValues) ? mergedValues : mergedValues.sort((a, b) => (a.em || 0) - (b.em || 0));
            }
            data = {
                ...data,
                ...disk,
                lastSyncAt: Math.max(Number(disk.lastSyncAt) || 0, data.lastSyncAt || 0),
                medias: (disk.medias?.em || 0) >= (data.medias?.em || 0) ? disk.medias : data.medias,
                sales: nextSales,
            };
            prune();
            version++;
            invalidateCaches();
        }
        // O horario da ultima sincronizacao mora no arquivo pequeno (a base nao e regravada so por ele).
        const side = readJson(syncPath);
        if (Number(side?.lastSyncAt) > (data.lastSyncAt || 0)) {
            data.lastSyncAt = Number(side.lastSyncAt);
            data.syncBy = side.syncBy ?? data.syncBy ?? null;
        }
        return data;
    };

    /** Lê a base do disco uma vez; chamadas seguintes só releem se outro processo gravou depois. */
    const load = ({ force = false } = {}) => {
        const mt = mtimeOf(basePath);
        if (loaded && !force && mt === diskMtime) return data;
        return mergeLoadedDisk(readJson(basePath), mt);
    };

    let loadingPromise = null;
    const loadAsync = async ({ force = false } = {}) => {
        if (loadingPromise && !force) return loadingPromise;
        const p = (async () => {
            const mt = await mtimeOfAsync(basePath);
            if (loaded && !force && mt === diskMtime) return data;
            const disk = await readJsonAsync(basePath);
            return mergeLoadedDisk(disk, mt);
        })().finally(() => {
            if (loadingPromise === p) loadingPromise = null;
        });
        loadingPromise = p;
        return p;
    };

    const save = () => {
        if (!dirty) return false;
        try {
            // Só junta com o disco se outro processo gravou desde a nossa última leitura.
            const mt = mtimeOf(basePath);
            const disk = mt && mt !== diskMtime ? readJson(basePath) : null;
            if (disk && Array.isArray(disk.sales)) {
                for (const s of normalizeSaleKeys(disk.sales)) {
                    if (s && s.k && Number.isFinite(Number(s.em)) && !keys.has(s.k)) {
                        data.sales.push(s);
                        keys.add(s.k);
                    }
                }
                if (!isSortedByEm(data.sales)) data.sales.sort((a, b) => (a.em || 0) - (b.em || 0));
                if ((disk.medias?.em || 0) > (data.medias?.em || 0)) data.medias = disk.medias;
                data.lastSyncAt = Math.max(Number(disk.lastSyncAt) || 0, data.lastSyncAt);
            }
            prune();
            writeJsonAtomic(basePath, data);
            diskMtime = mtimeOf(basePath);
            dirty = false;
            return true;
        } catch {
            return false;
        }
    };

    /** @returns {number} quantas vendas novas entraram */
    const ingestHistory = (linhas) => {
        let added = 0;
        let prevTailEm = data.sales.length ? (data.sales[data.sales.length - 1]?.em || 0) : -Infinity;
        let needsSort = false;
        for (const l of linhas || []) {
            const s = compactSale(l);
            if (!s || keys.has(s.k)) continue;
            const em = s.em || 0;
            if (em < prevTailEm) needsSort = true;
            prevTailEm = em;
            data.sales.push(s);
            keys.add(s.k);
            added++;
        }
        if (added) {
            if (data.sales.length > MAX_SALES + 2_000) prune();
            else if (needsSort) data.sales.sort((a, b) => (a.em || 0) - (b.em || 0));
            dirty = true;
            version++;
            invalidateCaches();
        }
        return added;
    };

    const setMedias = (medias, dias = 7) => {
        if (!medias || typeof medias !== 'object' || Array.isArray(medias)) return;
        const dRaw = Number(dias);
        data.medias = { em: nowFn(), dias: Number.isFinite(dRaw) && dRaw > 0 ? dRaw : 7, itens: medias };
        dirty = true;
        version++;
        invalidateCaches();
    };

    let syncValidMs = 0;
    /** `validMs`: por quanto tempo esta leitura serve a todas as contas (ver `rollSyncValidity`). */
    const markSynced = (who, { validMs = 0 } = {}) => {
        data.lastSyncAt = nowFn();
        data.syncBy = who ?? null;
        syncValidMs = Math.max(0, Number(validMs) || 0);
        // Nao marca a base como suja: o horario vai no arquivo pequeno. Regravar 8+ MB so pelo
        // horario travava o processo principal e criava um pico de memoria a cada sincronizacao.
        try {
            writeJsonAtomic(syncPath, { lastSyncAt: data.lastSyncAt, syncBy: data.syncBy, ...(syncValidMs ? { validMs: syncValidMs } : {}) });
        } catch {
            // sem o arquivo pequeno, vale o horário em memória
        }
    };

    /** Outra conta sincronizou há pouco? Aí esta pula a rodada. Lê só o arquivo pequeno. */
    const syncedRecently = (ms) => {
        const side = readJson(syncPath);
        const last = Math.max(Number(side?.lastSyncAt) || 0, data.lastSyncAt || 0);
        return nowFn() - last < ms;
    };

    /** A última leitura, desta ou de outra conta, ainda está dentro do prazo gravado com ela? */
    const syncFresh = (fallbackMs = MARKET_SYNC_VALID_MS[0]) => {
        const side = readJson(syncPath);
        const fromDisk = (Number(side?.lastSyncAt) || 0) >= (data.lastSyncAt || 0);
        const last = fromDisk ? Number(side?.lastSyncAt) || 0 : data.lastSyncAt;
        const valid = Number(fromDisk ? side?.validMs : syncValidMs) || fallbackMs;
        const age = nowFn() - last;
        // Horário no futuro (relógio do PC corrigido) não segura a próxima leitura.
        return age > -60_000 && age < Math.min(valid, MARKET_SYNC_VALID_MS[1]);
    };

    let bySpeciesCache = null;
    let bySpeciesVersion = -1;
    const salesBySpecies = () => {
        if (bySpeciesCache && bySpeciesVersion === version) return bySpeciesCache;
        const map = new Map();
        for (const s of data.sales) {
            if (s.t !== 'p') continue;
            if (!map.has(s.sp)) map.set(s.sp, []);
            map.get(s.sp).push(s);
        }
        bySpeciesCache = map;
        bySpeciesVersion = version;
        return map;
    };

    let statsCache = null;
    let statsVersion = -1;
    const stats = () => {
        if (statsCache && statsVersion === version && statsCache.lastSyncAt === (data.lastSyncAt || 0)) return statsCache;
        let pokemon = 0;
        let item = 0;
        let oldest = 0;
        for (const s of data.sales) {
            if (s.t === 'p') pokemon++;
            else item++;
            if (!oldest || s.em < oldest) oldest = s.em;
        }
        statsCache = { total: data.sales.length, pokemon, item, oldest, lastSyncAt: data.lastSyncAt || 0, mediasAt: data.medias?.em || 0 };
        statsVersion = version;
        return statsCache;
    };

    const readSpeciesCache = () => readJson(speciesPath);
    const readSpeciesCacheAsync = () => readJsonAsync(speciesPath);
    const writeSpeciesCache = (catalogData) => {
        try {
            writeJsonAtomic(speciesPath, { v: SPECIES_CACHE_VERSION, em: nowFn(), creatures: catalogData.creatures || [], itemNames: catalogData.itemNames || {} });
            return true;
        } catch {
            return false;
        }
    };

    return {
        basePath,
        speciesPath,
        get loaded() { return loaded; },
        load,
        loadAsync,
        save,
        ingestHistory,
        setMedias,
        markSynced,
        syncedRecently,
        syncFresh,
        salesBySpecies,
        stats,
        /** Percorre as vendas sem copiar a lista (poupa memoria no processo principal). */
        eachSale: (fn) => { for (const s of data.sales) fn(s); },
        hasKey: (k) => keys.has(saleKey(k)),
        getMedias: () => data.medias,
        get version() { return version; },
        readSpeciesCache,
        readSpeciesCacheAsync,
        writeSpeciesCache,
        /** Nota das vendas é calculada depois, quando o catálogo de espécies chega. */
        annotateNotas: (notaFn) => {
            let changed = 0;
            for (const s of data.sales) {
                if (s.t !== 'p' || s.nota !== undefined) continue;
                const n = notaFn(s);
                if (n === undefined) continue;
                // Quando IV existe mas notaFn devolve null (ex.: especie ausente no catalogo),
                // mantem undefined para tentar novamente quando o catalogo completo carregar.
                if (n === null && s.iv != null && Number.isFinite(Number(s.iv))) continue;
                s.nota = n == null ? null : n;
                changed++;
            }
            if (changed) {
                version++;
                invalidateCaches();
            }
            return changed;
        },
    };
}

export const SPECIES_CACHE_VERSION = 5;
const sharedBases = new Map();
/**
 * Uma base só por pasta dentro do mesmo processo: as 4 contas do Hub rodam juntas no processo principal,
 * então dividem a mesma memória e a mesma leitura do disco.
 */
export function getSharedMarketBase({ cwd, nowFn = Date.now } = {}) {
    const key = join(resolveSharedRoot(cwd), MARKET_BASE_FILE);
    if (!sharedBases.has(key)) sharedBases.set(key, createMarketBase({ cwd, nowFn }));
    return sharedBases.get(key);
}

const SPECIES_FIELDS = ['pokeId', 'name', 'rarity', 'type1', 'type2', 'baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed',
    'huntLevel', 'evolvesToId', 'evolveLevel', 'priceNpc', 'sellValue', 'mega', 'megaDeDex'];

const BASE_STAT_OVERRIDE_KEYS = ['baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed'];

function slimAttackEntry(a) {
    return {
        name: a?.name || 'Attack',
        power: Number(a?.power) || 0,
        type: a?.type || null,
        category: a?.category || 'PHYSICAL',
        cooldownMs: Number(a?.cooldownMs) || 0,
        learnLevel: Number(a?.learnLevel) || 1,
    };
}

function calcCooldownFromPower(power) {
    const p = Number(power);
    const norm = Number.isFinite(p) && p > 15 ? p : 15;
    const seg = norm <= 100
        ? 10 + ((norm - 15) * 20) / 85
        : 30 + ((norm - 100) * 30) / 500;
    return Math.round(seg * 10) * 100;
}

function findMatchingBracket(src, openIdx, openCh, closeCh) {
    let depth = 0;
    let quote = null;
    for (let i = openIdx; i < src.length; i++) {
        const ch = src[i];
        if (quote) {
            if (ch === '\\') { i += 1; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"') { quote = ch; continue; }
        if (ch === openCh) depth += 1;
        else if (ch === closeCh) {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/** Interpreta shared/golpes-planilhas.mjs sem eval, respeitando a ordem de sobreposicao em TABELAS. */
export function parseGolpesPlanilhasSource(source) {
    const out = new Map();
    if (typeof source !== 'string' || !source) return out;

    const tableOrder = [];
    const tabelasMatch = source.match(/const\s+TABELAS\s*=\s*\[([\s\S]*?)\]/);
    if (tabelasMatch) {
        for (const m of tabelasMatch[1].matchAll(/\b(GOLPES_[A-Z0-9_]+)\b/g)) {
            tableOrder.push(m[1]);
        }
    }

    const tablesByName = new Map();
    const rxTableHead = /(?:export\s+)?const\s+(GOLPES_[A-Z0-9_]+)\s*=\s*\{/g;
    for (const m of source.matchAll(rxTableHead)) {
        const openBrace = m.index + m[0].length - 1;
        const closeBrace = findMatchingBracket(source, openBrace, '{', '}');
        if (closeBrace !== -1) {
            tablesByName.set(m[1], source.slice(openBrace + 1, closeBrace));
        }
    }
    const orderedBodies = tableOrder.length
        ? tableOrder.map((name) => tablesByName.get(name)).filter(Boolean)
        : [...tablesByName.values()];

    const rxEntryStart = /(?:^|[\s,{])(\d+)\s*:\s*\[/g;
    const rxTuple = /\[\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*,\s*(['"])([A-Z]+)\3\s*,\s*(['"])([A-Z]+)\5\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*([A-Z0-9_]+)\s*)?\]/g;
    for (const body of orderedBodies) {
        rxEntryStart.lastIndex = 0;
        let em;
        while ((em = rxEntryStart.exec(body)) !== null) {
            const pokeId = Number(em[1]);
            const openBracket = em.index + em[0].length - 1;
            const closeBracket = findMatchingBracket(body, openBracket, '[', ']');
            if (closeBracket === -1) break;
            rxEntryStart.lastIndex = closeBracket + 1;
            if (!Number.isInteger(pokeId) || pokeId <= 0) continue;
            const entryBody = body.slice(openBracket + 1, closeBracket);
            const moves = [];
            for (const tm of entryBody.matchAll(rxTuple)) {
                const power = Number(tm[7]);
                const isMega = tm[8] === 'MEGA';
                moves.push({
                    name: tm[2].replace(/\\(['"\\])/g, '$1'),
                    type: tm[4],
                    category: tm[6],
                    power,
                    cooldownMs: isMega ? 30_000 : calcCooldownFromPower(power),
                    learnLevel: 1,
                });
            }
            if (moves.length > 0) out.set(pokeId, moves);
        }
    }
    return out;
}

/** Baixa os catálogos públicos do jogo (espécies e nomes de itens) só com os campos que o consultor usa. */
export async function fetchSpeciesCatalog(fetchImpl, origin = 'https://pokeidle.io') {
    const files = ['/assets/creatures.json', '/assets/creatures-novos.json', '/assets/creatures-outland-novos.json', '/assets/creatures-formas.json'];
    const byId = new Map();
    let incomplete = false; // um arquivo que existe não veio: faltam espécies ou status
    for (const f of files) {
        try {
            const r = await fetchImpl(`${origin}${f}`);
            if (!r?.ok) {
                if (r?.status !== 404) incomplete = true;
                continue;
            }
            const j = await r.json();
            for (const c of j?.creatures || []) {
                if (!c || !Number.isInteger(c.pokeId) || byId.has(c.pokeId)) continue;
                const slim = {};
                for (const k of SPECIES_FIELDS) if (c[k] !== undefined) slim[k] = c[k];
                if (Array.isArray(c.attacks) && c.attacks.length) {
                    slim.attacks = c.attacks.map(slimAttackEntry);
                }
                byId.set(c.pokeId, slim);
            }
        } catch {
            incomplete = true;
        }
    }
    try {
        const r = await fetchImpl(`${origin}/assets/creatures-audit-overrides.json`);
        if (r?.ok) {
            const j = await r.json();
            for (const o of j?.overrides || []) {
                const c = byId.get(Number(o?.pokeId));
                if (!c) continue;
                for (const k of BASE_STAT_OVERRIDE_KEYS) {
                    if (typeof o[k] === 'number') c[k] = o[k];
                }
                if (Array.isArray(o.attacks)) c.attacks = o.attacks.map(slimAttackEntry);
            }
        } else if (r?.status !== 404) incomplete = true;
    } catch {
        incomplete = true;
    }
    try {
        const r = await fetchImpl(`${origin}/shared/golpes-planilhas.mjs`);
        if (r?.ok && typeof r.text === 'function') {
            const sheetMoves = parseGolpesPlanilhasSource(await r.text());
            for (const [pokeId, moves] of sheetMoves) {
                const c = byId.get(pokeId);
                if (c) c.attacks = moves;
            }
        }
    } catch {
        // segue com attacks dos JSONs base se a planilha falhar
    }
    const itemNames = {};
    try {
        const r = await fetchImpl(`${origin}/assets/items.json`);
        if (r?.ok) {
            const j = await r.json();
            for (const it of j?.items || []) if (it && Number.isInteger(it.id) && it.name) itemNames[it.id] = String(it.name);
        }
    } catch {
        // sem nomes, o consultor usa os do catálogo do mercado
    }
    return { creatures: [...byId.values()], itemNames, incomplete };
}
