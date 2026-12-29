// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Consultor de economia: compara depot, sacrifício e mercado para cada Pokémon fora da equipe
// e avalia a mochila pela média de vendas. As fórmulas seguem as do jogo (sell-value, nota-pokemon
// e sacrificio do pokeidle.io); os preços de mercado vêm da base local de vendas (market-base.mjs).
import {
    isProtectedSpecial,
    motivosEspecial,
    liquidoVenda,
    isMegaSpeciesId,
    ehOuTemMega,
    LENDARIO_OU_MITICO_DEX,
    baseDexFromSpeciesId,
    EVOLUCOES_RAMIFICADAS,
    passivaParaEspecie,
} from './pvp-meta.mjs';
import { formatIntBR } from './format-br.mjs';

export function ivTotalOf(pk) {
    if (!pk || typeof pk !== 'object') return null;
    const direct = pk.iv ?? pk.ivTotal;
    if (direct != null && Number.isFinite(Number(direct))) return Math.round(Number(direct));
    if (pk.ivs && typeof pk.ivs === 'object') {
        const vals = Object.values(pk.ivs).map(Number).filter(Number.isFinite);
        if (vals.length) return Math.round(vals.reduce((s, v) => s + v, 0));
    }
    return null;
}

export function refineTotalOf(pk) {
    if (!pk?.refino || typeof pk.refino !== 'object') return 0;
    return Object.values(pk.refino).reduce((s, v) => {
        const n = Number(v);
        return s + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
    }, 0);
}

function getOrbFeeRate(tipo = 'pokemon', level = 0) {
    if (tipo === 'pokemon') {
        const lv = Math.max(0, Number(level) || 0);
        if (lv <= 500) return 0.13;
        if (lv <= 5000) return 0.10;
        return 0.075;
    }
    return 0.15;
}

export function netOrbSale(total, tipo = 'pokemon', level = 0) {
    const p = Math.max(0, Number(total) || 0);
    if (p <= 0) return 0;
    const lv = Math.max(0, Number(level) || 0);
    if (typeof liquidoVenda === 'function' && (tipo !== 'pokemon' || lv > 0)) {
        const net = Number(liquidoVenda(p, 'orb', tipo, lv));
        if (Number.isFinite(net) && net >= 0) return net;
    }
    return Math.max(0, p - Math.round(p * getOrbFeeRate(tipo, lv)));
}

function getSpecialReasons(pk, esp) {
    if (!pk || typeof pk !== 'object') return [];
    const out = new Set();
    if (typeof motivosEspecial === 'function') {
        const list = motivosEspecial(pk, esp);
        if (Array.isArray(list)) {
            for (const item of list) if (item) out.add(String(item));
        }
    }
    if (typeof isProtectedSpecial === 'function' && isProtectedSpecial(pk, esp) && out.size === 0) {
        out.add('especial');
    }
    if (pk.shiny) out.add('shiny');
    const heldId = Number(pk.heldItemId);
    if (heldId === 70050) out.add('xpshare');
    else if (Number.isFinite(heldId) && heldId > 0) out.add('held');
    if (isLegendary(esp, pk.speciesId ?? pk.pokeId)) out.add('lendario');
    if (pk.mega || esp?.mega || isMegaSpeciesId(pk.speciesId ?? pk.pokeId)) out.add('mega');
    if (Number(pk.level ?? pk.nivel ?? 0) > 100) out.add('nivel > 100');
    const pot = Number(pk.potencia ?? pk.pot);
    if (pot >= 5) out.add('p5');
    else if (pot === 4) out.add('p4');
    if (pk.zmove || pk.zMove || pk.tmElemental) out.add('zmove');
    if (pk.aoe || pk.tmAoe) out.add('aoe');
    if (pk.refino && typeof pk.refino === 'object' && Object.values(pk.refino).some((v) => Number(v) > 0)) {
        out.add('refino');
    }
    return [...out];
}

// ---------- valor no depot (NPC) ----------
const NIVEL_ANCORA = 150;
const OURO_ANCORA = 12_000;
const TETO_PRICE_NPC_VENDA = 500_000;
const ouroDoNivel = (n) => Math.round(OURO_ANCORA * (n / NIVEL_ANCORA) ** 0.6);
const TETO_SELL_POKEMON = ouroDoNivel(2_500);
const PRECO_NPC_FIXO = new Map([[2027, 60_000], [2050, 60_000], [2006, 32_000], [212, 88_000], [3212, 88_000]]);

// Valor de venda das espécies de Hoenn (shared/economia-hoenn.mjs do jogo), agrupado por preço.
const VALOR_NPC_HOENN = Object.fromEntries(Object.entries({
    1848: [273],
    3696: [252, 255, 258],
    4620: [270, 293, 328],
    5544: [280, 287, 304, 363, 371],
    5655: [355],
    7712: [298],
    7992: [253, 256, 259, 274],
    8316: [374],
    9306: [276, 278, 307, 309, 322, 325, 333, 341, 343, 353, 361],
    23811: [261, 262, 271, 272, 277, 288, 334, 335, 354, 356, 357, 359],
    24712: [263, 265, 268, 283, 285, 290, 292, 299, 300, 316, 318, 320, 327, 331, 339, 345, 347, 360, 366, 370],
    26166: [
        254, 257, 260, 275, 279, 281, 282, 294, 295, 296, 302, 303, 305, 306, 308, 310, 311, 312, 313, 314,
        323, 324, 326, 329, 330, 332, 336, 337, 338, 342, 344, 351, 352, 362, 364, 365, 368, 369, 372, 375,
    ],
    28925: [264, 266, 315],
    30240: [269, 284, 286, 291, 297, 301, 317, 319, 321, 340, 346, 348, 358, 367],
    33976: [267],
}).flatMap(([valor, ids]) => ids.map((id) => [id, Number(valor)])));

function valorEconomicoDe(esp) {
    if (!esp) return OURO_ANCORA;
    const hl = Math.max(1, esp.huntLevel ?? 1);
    let sell = esp.sellValue ?? 0;
    let npc = esp.priceNpc ?? 0;
    if ((esp.huntLevel ?? 0) > NIVEL_ANCORA) {
        sell = ouroDoNivel(esp.huntLevel);
        npc = sell;
    }
    if (sell > 0 && sell <= TETO_PRICE_NPC_VENDA) return sell;
    if (sell > TETO_PRICE_NPC_VENDA) return ouroDoNivel(hl);
    if (npc > 0 && npc <= TETO_PRICE_NPC_VENDA) return npc;
    return ouroDoNivel(hl);
}

export function sellValueBaseDe(esp) {
    if (!esp) return Math.min(OURO_ANCORA, TETO_SELL_POKEMON);
    const fixo = PRECO_NPC_FIXO.get(esp.pokeId) ?? VALOR_NPC_HOENN[Number(esp.pokeId)];
    if (fixo != null) return Math.min(fixo, TETO_SELL_POKEMON);
    const valor = valorEconomicoDe(esp);
    const base = (esp.huntLevel ?? 0) > NIVEL_ANCORA ? Math.min(ouroDoNivel(esp.huntLevel), valor) : valor;
    return Math.min(base, TETO_SELL_POKEMON);
}

/** Venda ao NPC: contam a espécie e a qualidade, e shiny vale 10x. O nível não entra no preço. */
export function depotValueOf(pk, esp) {
    const base = sellValueBaseDe(esp);
    const qRaw = Number(pk?.quality ?? pk?.qualidade);
    const q = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 1;
    return Math.max(1, Math.floor(base * q * (pk?.shiny ? 10 : 1)));
}

// ---------- nota (0 a 10) ----------
const STAT_KEYS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
const IV_MIN = 6;
const IV_MAX = 192;
const QUALIDADE_MIN = 0.8;
const QUALIDADE_MAX = 1.8;
const EXPO_QUALIDADE = { hp: 0.95, atk: 0.8, def: 0.8, spAtk: 0.8, spDef: 0.8, speed: 0.95 };
const BONUS_POTENCIA = [0, 0.05, 0.1, 0.25, 1];
const REF_BASE = { hp: 80, atk: 80, def: 80, spAtk: 80, spDef: 80, speed: 80 };
const GANHO_MIN_EVOLUCAO = 0.1;
export const MERCADO_POKEMON_MIN = { level: 50, nota: 3.5 };
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

function ivsDeSoma(soma) {
    const s = limitar(Math.round(Number(soma) || IV_MIN), IV_MIN, IV_MAX);
    const med = Math.floor(s / 6);
    const ivs = Object.fromEntries(STAT_KEYS.map((k) => [k, med]));
    for (let i = 0; i < s - med * 6; i++) ivs[STAT_KEYS[i % 6]]++;
    return ivs;
}

function somaStats({ iv, ivs: ivsRaw, qualidade, potencia, shiny = false, bases }) {
    const b = bases || {};
    const ivs = ivsRaw ?? ivsDeSoma(iv);
    const q = limitar(Number(qualidade) || 1, QUALIDADE_MIN, QUALIDADE_MAX);
    const p = limitar(Math.round(Number(potencia) || 1), 1, 5);
    const mult = (1 + (BONUS_POTENCIA[p - 1] ?? 0)) * (shiny ? 3 : 1);
    let soma = 0;
    for (const k of STAT_KEYS) {
        const baseRaw = Number(b[k]);
        const baseVal = Number.isFinite(baseRaw) && baseRaw > 0 ? baseRaw : REF_BASE[k];
        const ivRaw = Number(ivs[k]);
        const ivVal = Number.isFinite(ivRaw) && ivRaw > 0 ? ivRaw : 1;
        soma += Math.round((baseVal + 2 * ivVal) * (q ** EXPO_QUALIDADE[k]) * mult);
    }
    return soma;
}

const LIMITES_REF = (() => {
    const min = somaStats({ iv: IV_MIN, qualidade: QUALIDADE_MIN, potencia: 1, bases: REF_BASE });
    const max = somaStats({ iv: IV_MAX, qualidade: QUALIDADE_MAX, potencia: 5, shiny: true, bases: REF_BASE });
    return { min: Math.max(1, min), max: Math.max(min + 1, max) };
})();

function scoreRef(args) {
    const { min, max } = LIMITES_REF;
    const s = limitar(somaStats(args) || min, min, max);
    const nota = Math.round(limitar(10 * (Math.log(Math.max(1, s)) - Math.log(min)) / (Math.log(max) - Math.log(min)), 0, 10) * 1000) / 1000;
    return limitar(nota / 10, 0, 1);
}

function notaComBases(args, bases) {
    const min = scoreRef({ iv: IV_MIN, qualidade: QUALIDADE_MIN, potencia: 1, bases });
    const max = Math.max(min, scoreRef({ iv: IV_MAX, qualidade: QUALIDADE_MAX, potencia: 5, shiny: true, bases }));
    const s = limitar(scoreRef({ ...args, bases }) || min, min, max);
    if (max <= min) return 0;
    return Math.round(10 * (s - min) / (max - min) * 1000) / 1000;
}

export const basesDaEspecie = (esp) => (esp ? {
    hp: esp.baseHp, atk: esp.baseAtk, def: esp.baseDef, spAtk: esp.baseSpAtk, spDef: esp.baseSpDef, speed: esp.baseSpeed,
} : null);

function basesComRefino(esp, refino) {
    const r = refino && typeof refino === 'object' ? refino : {};
    const b = basesDaEspecie(esp);
    for (const k of ['hp', 'atk', 'def', 'spAtk', 'spDef']) {
        const add = Number(r[k]);
        const baseRaw = Number(b[k]);
        const base = Number.isFinite(baseRaw) && baseRaw > 0 ? baseRaw : REF_BASE[k];
        b[k] = base + (Number.isFinite(add) && add > 0 ? Math.floor(add) : 0);
    }
    return b;
}

/** Nota do Pokémon como o jogo calcula. Sem IV conhecido devolve null. */
export function notaOf(pk, esp, ancestors = []) {
    if (typeof pk?.nota === 'number' && Number.isFinite(pk.nota)) return pk.nota;
    const iv = pk?.iv ?? pk?.ivTotal ?? (pk?.ivs ? Object.values(pk.ivs).reduce((s, v) => s + (Number(v) || 0), 0) : null);
    if (iv == null || !Number.isFinite(Number(iv)) || !esp) return null;
    const args = {
        iv: Math.round(Number(iv)),
        ivs: pk?.ivs,
        qualidade: Number(pk?.quality ?? pk?.qualidade) || 1,
        potencia: limitar(Number(pk?.potencia) || 1, 1, 5),
        shiny: Boolean(pk?.shiny),
    };
    let nota = notaComBases(args, basesComRefino(esp, pk?.refino));
    for (const { esp: anc, passos } of ancestors) {
        const piso = Math.min(10, notaComBases(args, basesDaEspecie(anc)) + (passos || 1) * GANHO_MIN_EVOLUCAO);
        if (piso > nota) nota = piso;
    }
    return Math.round(nota * 1000) / 1000;
}

const fmtMilesBR = (n, casas) => {
    const num = Number(n);
    if (!Number.isFinite(num)) return (0).toFixed(casas).replace('.', ',');
    try {
        return num.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    } catch {
        const [intPart, decPart] = num.toFixed(casas).split('.');
        const intFmt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return decPart ? `${intFmt},${decPart}` : intFmt;
    }
};

/**
 * Resumo curto de um Pokémon recém-capturado, na mesma ordem e escrita do painel Capturas do jogo
 * ("P2 · IV 129 · Q 1,483 · N 2,538"). Só entram os campos que o jogo mandou; sem nenhum, devolve [].
 * @param {object} pk Pokémon do evento de captura (potencia, iv/ivs, qualidade e nota opcionais).
 * @param {object|null} [esp] Espécie no catálogo, usada para calcular a nota quando o jogo não manda.
 * @param {Array} [ancestors] Linhagem da espécie, para o piso de nota de quem evoluiu.
 * @returns {string[]}
 */
export function capturedRollParts(pk, esp = null, ancestors = []) {
    if (!pk || typeof pk !== 'object') return [];
    const out = [];
    const pot = Number(pk.potencia ?? pk.pot);
    if (Number.isFinite(pot) && pot >= 1) out.push(`P${Math.round(pot)}`);
    const ivs = pk.ivs && typeof pk.ivs === 'object' ? Object.values(pk.ivs).map(Number).filter(Number.isFinite) : [];
    const iv = Number(pk.iv ?? pk.ivTotal ?? (ivs.length ? ivs.reduce((s, v) => s + v, 0) : NaN));
    if (Number.isFinite(iv)) out.push(`IV ${Math.round(iv)}`);
    const q = Number(pk.qualidade ?? pk.quality);
    if (Number.isFinite(q) && q > 0) out.push(`Q ${fmtMilesBR(q, 3)}`);
    const nota = notaOf(pk, esp, ancestors);
    if (nota != null && Number.isFinite(nota)) out.push(`N ${fmtMilesBR(nota, 3)}`);
    return out;
}

// ---------- sacrifício ----------
// Um valor por décimo de nota, de 3,5 a 6,4 (dali em diante enche a barra).
const PONTOS_POR_NOTA = [20, 24, 28, 34, 40, 50, 60, 70, 84, 100, 120, 140, 160, 180, 200,
    220, 250, 280, 310, 340, 380, 420, 470, 520, 580, 640, 720, 800, 900, 1000];
export const SACRIFICIO_TETO_PONTOS = 1000;

export function sacrificePointsOf(nota) {
    if (typeof nota !== 'number' || !Number.isFinite(nota)) return 0;
    const d = Math.floor(Math.round(nota * 1000) / 100);
    if (d < 35) return 0;
    return PONTOS_POR_NOTA[Math.min(d - 35, PONTOS_POR_NOTA.length - 1)];
}

export const isLegendary = (esp, speciesId) => {
    const dex = baseDexFromSpeciesId(speciesId ?? esp?.pokeId);
    return (dex != null && LENDARIO_OU_MITICO_DEX.has(dex))
        || LENDARIO_OU_MITICO_DEX.has(Number(speciesId))
        || esp?.rarity === 'LEGENDARY' || esp?.rarity === 'MYTHIC';
};

// ---------- catálogo de espécies ----------
/** Monta o mapa de espécies e a linhagem (para o piso de nota de quem evoluiu). */
export function buildSpeciesIndex(list) {
    const byId = new Map();
    for (const c of list || []) if (c && Number.isInteger(c.pokeId)) byId.set(c.pokeId, c);
    const parentOf = new Map();
    for (const c of byId.values()) {
        const to = Number(c.evolvesToId) || 0;
        if (to > 0 && to !== c.pokeId && !parentOf.has(to)) parentOf.set(to, c.pokeId);
    }
    for (const [fromRaw, branches] of Object.entries(EVOLUCOES_RAMIFICADAS)) {
        const fromId = Number(fromRaw);
        if (!fromId || !Array.isArray(branches)) continue;
        for (const b of branches) {
            const to = Number(b?.para) || 0;
            if (to > 0 && to !== fromId && !parentOf.has(to)) parentOf.set(to, fromId);
        }
    }
    const ancestorsCache = new Map();
    const ancestorsOf = (id) => {
        if (ancestorsCache.has(id)) return ancestorsCache.get(id);
        const out = [];
        let cur = parentOf.get(id);
        let passos = 1;
        const seen = new Set([id]);
        while (cur != null && !seen.has(cur) && passos <= 4) {
            seen.add(cur);
            const esp = byId.get(cur);
            if (esp) out.push({ esp, passos });
            cur = parentOf.get(cur);
            passos++;
        }
        ancestorsCache.set(id, out);
        return out;
    };
    return { byId, ancestorsOf, size: byId.size };
}

// ---------- preço de mercado pela base local ----------
const median = (arr) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/**
 * Estima o preço de um Pokémon pelas vendas parecidas (mesma espécie, shiny separado, potência,
 * nota, IV, qualidade e nível próximos). Nunca mistura P5 com P1..P4 nem Shiny com Normal.
 * @returns {{price:number, currency:'gold'|'orb', n:number, confidence:'alta'|'media'|'baixa'}|null}
 */
export function estimatePokemonPrice(pk, nota, salesBySpecies, { nowMs = Date.now(), windowDays = 30 } = {}) {
    const sales = salesBySpecies?.get(Number(pk?.speciesId ?? pk?.pokeId)) || [];
    if (!sales.length) return null;
    const cut = nowMs - windowDays * 86_400_000;
    const shiny = Boolean(pk?.shiny);
    const lv = Math.max(1, Number(pk?.level ?? pk?.nivel) || 1);
    const pot = Math.max(0, Math.min(5, Math.round(Number(pk?.potencia ?? pk?.pot) || 0)));
    const iv = ivTotalOf(pk);
    const qRaw = Number(pk?.quality ?? pk?.qualidade);
    const q = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : null;

    const spId = Number(pk?.speciesId ?? pk?.pokeId) || 0;
    const hasZm = Boolean(pk?.zmove || pk?.zMove || pk?.tmElemental);
    const hasAoe = Boolean(pk?.aoe || pk?.tmAoe);
    const hasMg = Boolean(pk?.mega || pk?.isMega || pk?.megaDeDex != null || isMegaSpeciesId(spId));
    const hasRf = refineTotalOf(pk) > 0;
    const saleHasRf = (s) => Boolean(s?.rf && typeof s.rf === 'object' && Object.values(s.rf).some((v) => Number(v) > 0));

    const pool = sales.filter((s) => {
        if (s.em < cut || Boolean(s.sh) !== shiny) return false;
        const sMg = s.mg != null ? Boolean(s.mg) : isMegaSpeciesId(s.sp ?? spId);
        return Boolean(s.zm) === hasZm
            && Boolean(s.aoe) === hasAoe
            && sMg === hasMg
            && saleHasRf(s) === hasRf;
    });
    if (!pool.length) return null;

    // Isola P5 de P1..P4: P5 dobra os status e nunca pode ser precificado por vendas P1..P4.
    const potPool = pot === 5
        ? pool.filter((s) => Number(s.pot) === 5)
        : (pot >= 1 ? pool.filter((s) => Number(s.pot) !== 5) : pool);
    if (!potPool.length) return null;

    const pick = (rows, minSamples = 2) => {
        const byCur = { gold: [], orb: [] };
        for (const r of rows) {
            const pr = Number(r?.pr);
            if (!Number.isFinite(pr) || pr <= 0) continue;
            (byCur[r.m === 'orb' ? 'orb' : 'gold']).push(pr);
        }
        const pref = (shiny && byCur.orb.length > 0) || byCur.orb.length > byCur.gold.length ? 'orb' : 'gold';
        const alt = pref === 'orb' ? 'gold' : 'orb';
        const cur = byCur[pref].length >= minSamples
            ? pref
            : (byCur[alt].length >= minSamples ? alt : pref);
        return { cur, prices: byCur[cur] };
    };

    const okLv = (s) => {
        const slv = Number(s.lv) || 1;
        return slv >= lv * 0.6 && slv <= Math.max(lv * 1.6, lv + 40);
    };
    const okPot = (s) => {
        if (!pot || s.pot == null) return true;
        const sp = Number(s.pot);
        return pot >= 4 ? sp === pot : Math.abs(sp - pot) <= 1;
    };
    const okNota = (s, tol) => nota == null || s.nota == null || Math.abs(s.nota - nota) <= tol;
    const okIv = (s, tol) => iv == null || s.iv == null || Math.abs(Number(s.iv) - iv) <= tol;
    const okQ = (s, tol) => q == null || s.q == null || Math.abs(Number(s.q) - q) <= tol;

    const exact = potPool.filter((s) => okLv(s) && okPot(s) && okNota(s, 0.5) && okIv(s, 25) && okQ(s, 0.2));
    if (exact.length >= 3) {
        const { cur, prices } = pick(exact, 2);
        if (prices.length >= 2) return { price: median(prices), currency: cur, n: prices.length, confidence: prices.length >= 6 ? 'alta' : 'media' };
    }
    const close = potPool.filter((s) => okLv(s) && okPot(s) && okNota(s, 1.0));
    if (close.length >= 3) {
        const { cur, prices } = pick(close, 2);
        if (prices.length >= 2) return { price: median(prices), currency: cur, n: prices.length, confidence: 'media' };
    }
    if (potPool.length >= 3) {
        const { cur, prices } = pick(potPool, 3);
        if (prices.length >= 3) return { price: median(prices), currency: cur, n: prices.length, confidence: 'baixa' };
    }
    return null;
}

// ---------- recomendações ----------
const fmt = (n) => formatIntBR(n);

/**
 * @param {object} p
 * @param {Array<object>} p.pokemons Pokémon da conta (estado do jogo)
 * @param {(pk:object)=>string} p.locationOf 'equipe' | 'colecao' | 'depot'
 * @param {{byId:Map, ancestorsOf:Function}|null} p.species índice de espécies
 * @param {Map<number, Array>} p.salesBySpecies vendas da base local por espécie
 * @param {{pts:number}} p.sacrifice estado da barra de sacrifício
 * @param {Set<string>} p.busyIds Pokémon presos (ativo, casa, Exp. Share, fila do treinador)
 * @param {(pk:object)=>object|null} [p.planOf] plano da forma final (evolution-plan.mjs)
 * @param {(itemId:number)=>number|null} [p.stonePriceOf] preço médio em gold de uma pedra
 * @param {number} [p.keepNota] nota na forma final que já vale guardar na coleção
 * @param {number} [p.keepFinalMult] guardar quando a forma final vende N vezes o que ele vale hoje (0 = desliga)
 * @param {(price:number)=>number} [p.netOf] quanto sobra de um anúncio em gold (taxa e diária)
 */
export function advisePokemons({
    pokemons = [], locationOf, species, salesBySpecies, sacrifice = {}, busyIds = new Set(), nowMs = Date.now(),
    planOf = null, stonePriceOf = () => null, keepNota = MERCADO_POKEMON_MIN.nota, keepFinalMult = 3, netOf = (price) => price,
}) {
    const out = [];
    let sacLeft = Math.max(0, SACRIFICIO_TETO_PONTOS - (Number(sacrifice.pts) || 0));
    const rows = [];
    for (const pk of pokemons) {
        if (!pk || pk.id == null) continue;
        if (pk.anunciado || pk.ehTeste) continue;
        const loc = locationOf ? locationOf(pk) : (pk.slot != null ? 'equipe' : 'depot');
        if (loc === 'equipe') continue;
        const spId = Number(pk.speciesId ?? pk.pokeId) || 0;
        const esp = species?.byId?.get(spId) || null;
        const nota = notaOf(pk, esp, species?.ancestorsOf?.(spId) || []);
        const level = Number(pk.level ?? pk.nivel) || 1;
        const iv = ivTotalOf(pk);
        const qRaw = Number(pk.quality ?? pk.qualidade);
        const quality = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : null;
        const potencia = Math.max(1, Math.min(5, Math.round(Number(pk.potencia ?? pk.pot) || 1)));
        const refineTotal = refineTotalOf(pk);
        const mega = Boolean(pk.mega || esp?.mega || isMegaSpeciesId(spId));
        // O depot paga pela espécie em que foi capturado: evoluir não muda esse valor.
        const origem = (pk.especieOrigem != null && species?.byId?.get(Number(pk.especieOrigem))) || esp;
        const depot = depotValueOf(pk, origem);
        const pts = sacrificePointsOf(nota);
        const legend = isLegendary(esp, spId);
        const specialReasons = getSpecialReasons(pk, esp);
        const protectedSpecial = specialReasons.length > 0;
        const eligible = Boolean(pk.shiny) || potencia === 5 || legend || mega
            || (level >= MERCADO_POKEMON_MIN.level && nota != null && nota >= MERCADO_POKEMON_MIN.nota - 1e-9);
        const market = eligible ? estimatePokemonPrice({ ...pk, level, potencia }, nota, salesBySpecies, { nowMs }) : null;
        const plan = planOf ? planOf(pk) : null;
        const evolveTo = esp && Number(esp.evolvesToId) > 0 && Number(esp.evolveLevel) > 0 && level >= Number(esp.evolveLevel)
            ? species.byId.get(Number(esp.evolvesToId)) || null : null;
        // Evoluir só compensa se o evoluído vende mais no mercado, já tirando o preço da pedra.
        let evolveGain = null;
        if (eligible && !pk.shiny) {
            const evolveCandidates = [];
            const seenCand = new Set();
            const addCand = (espTarget, pedra, hasPlan = false) => {
                if (!espTarget || seenCand.has(espTarget.pokeId)) return;
                seenCand.add(espTarget.pokeId);
                evolveCandidates.push({ espTarget, pedra: pedra || null, hasPlan });
            };
            if (evolveTo) {
                const planFinal = plan?.finals?.find((f) => f.path?.[0] === evolveTo.name) || null;
                addCand(evolveTo, planFinal?.stones?.[0] || null, Boolean(planFinal));
            }
            if (Array.isArray(plan?.finals)) {
                for (const f of plan.finals) {
                    if (!f || Number(f.level) > level) continue;
                    if (Array.isArray(f.path) && f.path.length > 1) continue;
                    const targetEsp = species?.byId?.get(Number(f.speciesId)) || null;
                    if (!targetEsp || targetEsp.pokeId === spId) continue;
                    addCand(targetEsp, f.stones?.[0] || null, true);
                }
            }
            let bestCandNet = -Infinity;
            for (const { espTarget, pedra, hasPlan } of evolveCandidates) {
                const nextPk = { ...pk, level, potencia, speciesId: espTarget.pokeId };
                delete nextPk.nota;
                const nextNota = notaOf(nextPk, espTarget, species.ancestorsOf(espTarget.pokeId));
                const nextMarket = estimatePokemonPrice(nextPk, nextNota, salesBySpecies, { nowMs });
                if (nextMarket?.currency !== 'gold') continue;
                const stoneRaw = pedra?.itemId != null ? stonePriceOf(pedra.itemId) : null;
                const stone = pedra?.itemId != null
                    ? (stoneRaw != null && stoneRaw !== '' && Number.isFinite(Number(stoneRaw)) ? Number(stoneRaw) : null)
                    : (pedra?.tipo == null && hasPlan ? 0 : null);
                const cand = {
                    name: espTarget.name,
                    price: nextMarket.price,
                    n: nextMarket.n,
                    confidence: nextMarket.confidence,
                    stone,
                    stoneName: pedra?.nome || null,
                };
                const candNet = stone != null && nextMarket.confidence !== 'baixa'
                    ? netOf(nextMarket.price) - stone
                    : -Infinity;
                if (!evolveGain || candNet > bestCandNet) {
                    evolveGain = cand;
                    bestCandNet = candNet;
                }
            }
        }
        // Quanto a forma final vale no mercado (so estima se a forma final for elegivel no mercado, nota >= 3.5 ou especial).
        let finalMarket = null;
        const bestPlan = plan?.best;
        if (bestPlan) {
            const finalEligible = Boolean(pk.shiny) || potencia === 5 || legend
                || bestPlan.nota == null || bestPlan.nota >= MERCADO_POKEMON_MIN.nota - 1e-9;
            if (finalEligible) {
                const finalPk = { ...pk, potencia, speciesId: bestPlan.speciesId, level: Math.max(level, bestPlan.level || 0) };
                delete finalPk.nota;
                finalMarket = estimatePokemonPrice(finalPk, bestPlan.nota, salesBySpecies, { nowMs });
            }
        }
        const bestMega = !mega ? (plan?.bestMega || null) : null;
        const canMega = Boolean(!mega && (bestMega || (esp && ehOuTemMega(esp, species?.byId))));
        let megaMarket = null;
        if (bestMega) {
            const megaPk = { ...pk, potencia, speciesId: bestMega.speciesId, level: Math.max(level, bestMega.level || 0), mega: true };
            delete megaPk.nota;
            megaMarket = estimatePokemonPrice(megaPk, bestMega.nota, salesBySpecies, { nowMs });
        }
        rows.push({
            pk, loc, esp, nota, level, iv, quality, potencia, refineTotal, mega, canMega,
            depot, pts, legend, specialReasons, protectedSpecial, eligible, market,
            evolveTo, evolveGain, plan, finalMarket, bestMega, megaMarket,
        });
    }
    // Sacrifício enche uma barra só: os de maior nota usam os pontos primeiro.
    rows.sort((a, b) => (b.pts - a.pts) || (b.depot - a.depot));
    for (const r of rows) {
        const {
            pk, nota, level, iv, quality, potencia, refineTotal, mega, canMega,
            depot, pts, legend, specialReasons, protectedSpecial, eligible, market,
            evolveGain, plan, finalMarket, bestMega, megaMarket,
        } = r;
        const busy = busyIds.has(String(pk.id));
        const best = plan?.best || null;
        const marketNet = market?.currency === 'gold'
            ? netOf(market.price)
            : (market?.currency === 'orb' ? netOrbSale(market.price, 'pokemon', level) : null);
        const marketNetGold = market?.currency === 'gold' ? marketNet : null;
        const marketNetOrb = market?.currency === 'orb' ? marketNet : null;
        // Mesma moeda (gold) dos dois lados: nao misturar marketNetOrb (gemas) com gold.
        const nowValue = Math.max(depot, marketNetGold || 0);
        const finalGain = finalMarket?.currency === 'gold'
            && finalMarket.confidence !== 'baixa'
            && best?.stoneCostKnown
            && Number.isFinite(Number(best.stoneCost))
            ? netOf(finalMarket.price) - Number(best.stoneCost)
            : null;
        // Mesma base (líquido) dos dois lados: nowValue já desconta taxa e diária do anúncio
        const evolveNet = evolveGain
            && evolveGain.stone != null
            && Number.isFinite(Number(evolveGain.stone))
            && evolveGain.confidence !== 'baixa'
            ? netOf(evolveGain.price) - Number(evolveGain.stone)
            : null;
        const maxNota = Math.max(best?.nota ?? -1, nota ?? -1);
        const maxNotaRef = best?.nota != null && best.nota >= (nota ?? -1) ? best : null;
        const reachesMarket = maxNota >= MERCADO_POKEMON_MIN.nota - 1e-9;
        const keepByNota = reachesMarket && maxNota >= keepNota - 1e-9;
        const hasReliableOrbMarket = market?.currency === 'orb' && market.confidence !== 'baixa' && marketNetOrb != null;
        const keepByValue = !hasReliableOrbMarket && reachesMarket && keepFinalMult > 0 && finalGain != null && finalGain >= nowValue * keepFinalMult;
        let action = 'depot';
        let reason = `Depot paga ${fmt(depot)} gold.`;
        const onlyP4Special = specialReasons.length === 1 && specialReasons[0] === 'p4';
        if (protectedSpecial || pk.shiny || legend || potencia >= 4 || mega) {
            if (r.loc === 'depot' && keepByNota && !pk.shiny && !legend && potencia === 4 && !mega && onlyP4Special) {
                action = 'guardar';
                reason = `Potência alta (P4) e nota ${maxNota.toFixed(1)}: vale guardar na coleção.`;
            } else {
                action = 'manter';
                if (pk.shiny && specialReasons.length <= 1) {
                    reason = 'Shiny: separado dos normais, negocie com calma.';
                } else if (mega && specialReasons.length <= 1) {
                    reason = 'Mega Evolução: não vai para depot nem sacrifício.';
                } else if (legend && specialReasons.length <= 1) {
                    reason = 'Lendário ou mítico: não vai para depot nem sacrifício.';
                } else if (potencia >= 5 && specialReasons.length <= 1) {
                    reason = 'Potência máxima (P5): vale olhar o mercado com calma.';
                } else if (potencia === 4 && specialReasons.length <= 1) {
                    reason = 'Potência alta (P4): vale olhar o mercado com calma.';
                } else {
                    reason = `Especial protegido (${specialReasons.join(', ')}): não vai para depot, oferenda nem sacrifício.`;
                }
                if (market) {
                    const netTxt = market.currency === 'orb' && marketNetOrb != null ? ` (líquido ~${fmt(marketNetOrb)} gemas)` : '';
                    reason += ` Vendas parecidas: ~${fmt(market.price)} ${market.currency === 'orb' ? 'gemas' : 'gold'}${netTxt}.`;
                }
                if (bestMega) {
                    reason += ` Pode virar ${bestMega.name}${bestMega.nota != null ? ` (nota ${bestMega.nota.toFixed(1)})` : ''}.`;
                }
            }
        } else if (busy) {
            action = 'manter';
            reason = 'Em uso (ativo, casa, Exp. Share ou fila do Treinador).';
        } else if (r.loc === 'depot' && keepByNota) {
            action = 'guardar';
            if (maxNotaRef) {
                reason = `Na forma final (${maxNotaRef.name}${maxNotaRef.level ? `, Nv ${fmt(maxNotaRef.level)}` : ''}) chega a nota ${maxNota.toFixed(1)}. Vale guardar na coleção para treinar.`;
                if (finalMarket?.currency === 'gold') reason += ` Lá vende ~${fmt(finalMarket.price)} gold.`;
            } else {
                reason = `Nota ${maxNota.toFixed(1)} já na forma final. Vale guardar na coleção.`;
            }
        } else if (r.loc === 'depot' && keepByValue) {
            action = 'guardar';
            const pedraTxt = best.stoneCostKnown && best.stoneCost ? ` (já tirando ~${fmt(best.stoneCost)} de pedras)` : '';
            reason = `Evoluído até ${best.name} (Nv ${fmt(best.level)}) vende ~${fmt(finalMarket.price)} gold${pedraTxt}; hoje vale ~${fmt(nowValue)}.`;
        } else if (!hasReliableOrbMarket && evolveGain && evolveNet != null && evolveNet > nowValue * 1.2) {
            action = 'evoluir';
            const pedraTxt = evolveGain.stone ? ` menos ~${fmt(evolveGain.stone)} da ${evolveGain.stoneName || 'pedra'}` : '';
            reason = `Evoluído para ${evolveGain.name} sai por ~${fmt(evolveGain.price)} gold (${evolveGain.n} vendas)${pedraTxt}. Do jeito que está vale ~${fmt(nowValue)}.`;
        } else if (eligible && marketNetGold != null && market?.confidence !== 'baixa' && marketNetGold >= depot * 1.5) {
            action = 'mercado';
            reason = `Vendas parecidas saem por ~${fmt(market.price)} gold (${market.n} vendas, confiança ${market.confidence}); tirando taxa e diária sobra ~${fmt(marketNetGold)}. Depot paga ${fmt(depot)}.`;
        } else if (eligible && market && market.currency === 'orb' && market.confidence !== 'baixa') {
            action = 'mercado';
            reason = `Vende em gemas: ~${fmt(market.price)} (${market.n} vendas, confiança ${market.confidence}); líquido ~${fmt(marketNetOrb)} após taxa.`;
        } else if (pts > 0 && sacLeft > 0) {
            action = 'sacrificar';
            reason = `+${fmt(pts)} pontos de sacrifício (nota ${nota.toFixed(1)}). Depot pagaria ${fmt(depot)} gold.`;
            sacLeft -= pts;
        } else if (pts > 0) {
            reason = `Barra de sacrifício cheia. Depot paga ${fmt(depot)} gold.`;
        }
        out.push({
            id: pk.id,
            speciesId: Number(pk.speciesId ?? pk.pokeId) || null,
            name: pk.apelido || pk.nome || pk.name || r.esp?.name || `#${pk.id}`,
            level: r.level,
            shiny: Boolean(pk.shiny),
            location: r.loc,
            nota,
            iv,
            quality,
            depot,
            sacPoints: pts,
            market,
            marketNet,
            marketNetOrb,
            eligible,
            legend,
            potencia,
            mega,
            canMega,
            passive: passivaParaEspecie(r.esp)?.nome || null,
            zmove: Boolean(pk.zmove || pk.zMove),
            aoe: Boolean(pk.aoe || pk.tmAoe),
            refino: pk.refino || null,
            refineTotal,
            protectedSpecial,
            motivosEspecial: specialReasons,
            starter: Boolean(pk.starter),
            busy,
            potential: best ? {
                name: best.name, speciesId: best.speciesId, level: best.level, nota: best.nota,
                stones: (best.stones || []).map((x) => x.nome), stoneCost: best.stoneCostKnown ? best.stoneCost : null,
                market: finalMarket,
            } : null,
            megaPotential: bestMega ? {
                name: bestMega.name,
                speciesId: bestMega.speciesId,
                fromName: bestMega.fromName,
                level: bestMega.level,
                nota: bestMega.nota,
                bstGain: bestMega.bstGain,
                market: megaMarket,
            } : null,
            maxNota: maxNota >= 0 ? maxNota : null,
            nowValue,
            action,
            reason,
        });
    }
    const order = { mercado: 0, evoluir: 1, guardar: 2, sacrificar: 3, depot: 4, manter: 5 };
    out.sort((a, b) => (order[a.action] - order[b.action]) || ((b.market?.price || b.depot) - (a.market?.price || a.depot)));
    return out;
}

/**
 * Avalia a mochila pela média de 7 dias do mercado.
 * @param {Record<string, number>} items itemId -> quantidade
 * @param {Record<string, {gold?:{media:number,unidades:number}, orb?:{media:number,unidades:number}}>} medias
 * @param {Set<number>} keepIds itens que o bot consome (bolas, poções, revives)
 */
export function adviseItems({ items = {}, medias = {}, names = {}, keepIds = new Set() }) {
    const out = [];
    for (const [idStr, qtyRaw] of Object.entries(items || {})) {
        const id = Number(idStr);
        const qty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
        if (!Number.isInteger(id) || id <= 0 || !qty) continue;
        const m = medias?.[id] || medias?.[idStr];
        const gAvg = Number(m?.gold?.media);
        const gSold = Number(m?.gold?.unidades || 0);
        const oAvg = Number(m?.orb?.media);
        const oSold = Number(m?.orb?.unidades || 0);
        const gold = Number.isFinite(gAvg) && gAvg > 0 ? { avg: gAvg, sold: Number.isFinite(gSold) ? gSold : 0 } : null;
        const orb = Number.isFinite(oAvg) && oAvg > 0 ? { avg: oAvg, sold: Number.isFinite(oSold) ? oSold : 0 } : null;
        if (!gold && !orb) continue;
        const keep = keepIds.has(id);
        const sold = (gold?.sold || 0) + (orb?.sold || 0);
        const liquidity = sold >= qty ? 'alta' : (sold >= Math.ceil(qty / 4) ? 'media' : 'baixa');
        let action = 'vender';
        let reason = `Saíram ${fmt(sold)} unidades em 7 dias.`;
        if (keep) { action = 'manter'; reason = 'O bot usa este item no farm.'; }
        else if (liquidity === 'baixa') { action = 'aos-poucos'; reason = `Pouca saída (${fmt(sold)} em 7 dias): venda aos poucos para não derrubar o preço.`; }
        const valueGold = gold ? Math.round(gold.avg * qty) : 0;
        const netValueGold = gold ? Math.floor(valueGold * 0.85) : 0;
        const valueOrb = orb ? Math.round(orb.avg * qty) : 0;
        const netValueOrb = orb ? netOrbSale(orb.avg * qty, 'item') : 0;
        out.push({
            id,
            name: names?.[id] || `Item #${id}`,
            qty,
            gold,
            orb,
            valueGold,
            netValueGold,
            valueOrb,
            netValueOrb,
            liquidity,
            action,
            reason,
        });
    }
    out.sort((a, b) => (b.valueGold - a.valueGold) || (b.valueOrb - a.valueOrb));
    return out;
}
