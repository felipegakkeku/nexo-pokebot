// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Destino dos drops: para cada Pokémon novo que cai no depot, decide entre guardar na coleção,
// anunciar no mercado pela média ou seguir o resto (deixar, vender no depot, sacrificar ou oferenda), conforme a config.
// Taxas e diária do anúncio seguem o jogo (shared/taxa-mercado.mjs e o diálogo de dias do mercado).
import { isProtectedSpecial, motivosEspecial, liquidoVenda, selectOferendaBatches } from './pvp-meta.mjs';
import { AUTO_COLLECTION_NOTA_DEFAULT } from './auto-collection.mjs';
import { formatIntBR } from './format-br.mjs';

export const TAXA_GOLD_PADRAO = 0.15;
export const DIARIA_PADRAO = 100_000;
export const PRECO_MIN_GOLD = Math.ceil(1 / (1 - TAXA_GOLD_PADRAO));
const CONFIANCA = { baixa: 0, media: 1, alta: 2 };
const fmt = (n) => formatIntBR(n);

export const DROP_DEFAULTS = Object.freeze({
    dropRouteEnabled: false,
    dropRouteMode: 'sugerir',
    dropKeepNota: AUTO_COLLECTION_NOTA_DEFAULT,
    dropKeepFinalMult: 3,
    dropSellMarket: true,
    dropPricePct: 100,
    dropListDays: 1,
    dropMinProfitPct: 50,
    dropMinConfidence: 'media',
    dropRest: 'deixar',
    dropMaxListingsHour: 6,
});

function resolveOrbFeeRate(tipo = 'pokemon', level = 0) {
    if (tipo === 'pokemon') {
        const lv = Math.max(0, Number(level) || 0);
        if (lv <= 500) return 0.13;
        if (lv <= 5000) return 0.10;
        return 0.075;
    }
    return 0.15;
}

/** Regras do mercado vindas do welcome do jogo, com os padrões do cliente quando faltam. */
export function marketRulesOf(welcome) {
    const reg = welcome?.mercado || {};
    const pct = welcome?.economia?.taxaMercadoGoldPct ?? reg.taxaGoldPct;
    const diasMin = Number.isFinite(reg.diasMin) && reg.diasMin >= 1 ? reg.diasMin : 1;
    const diasMaxRaw = Number.isFinite(reg.diasMax) && reg.diasMax >= 1 ? reg.diasMax : 30;
    return {
        taxaGold: (Number.isFinite(pct) && pct >= 0 && pct < 100) ? pct / 100 : TAXA_GOLD_PADRAO,
        taxaOrb: (price, tipo = 'pokemon', level = 0) => {
            void price;
            return resolveOrbFeeRate(tipo, level);
        },
        diaria: (Number.isFinite(reg.taxaDiaria) && reg.taxaDiaria >= 0) ? reg.taxaDiaria : DIARIA_PADRAO,
        diasMin,
        diasMax: Math.max(diasMin, diasMaxRaw),
        precoMinGold: (Number.isFinite(reg.precoMinGold) && reg.precoMinGold >= 1) ? reg.precoMinGold : PRECO_MIN_GOLD,
    };
}

/** Quanto sobra de um anúncio (gold ou orb): preço menos a taxa de venda e a diária (gold). */
export function netOfListing(price, dias, rules = marketRulesOf(null), moeda = 'gold', tipo = 'pokemon', level = 0) {
    const r = rules || marketRulesOf(null);
    const p = Math.max(0, Number.isFinite(Number(price)) ? Number(price) : 0);
    const d = Math.max(0, Number.isFinite(Number(dias)) ? Number(dias) : 0);
    const lv = Math.max(0, Number.isFinite(Number(level)) ? Number(level) : 0);
    if (moeda === 'orb') {
        if (typeof liquidoVenda === 'function' && (tipo !== 'pokemon' || lv > 0)) {
            const net = Number(liquidoVenda(p, 'orb', tipo, lv));
            if (Number.isFinite(net) && net >= 0) return net;
        }
        return Math.max(0, p - Math.round(p * resolveOrbFeeRate(tipo, lv)));
    }
    const dailyFeeGold = (Number(r.diaria) || 0) * d;
    return Math.floor(p * (1 - r.taxaGold)) - dailyFeeGold;
}

function getSpecialBlockReasons(row) {
    if (!row || typeof row !== 'object') return [];
    const out = new Set();
    if (Array.isArray(row.motivosEspecial)) {
        for (const m of row.motivosEspecial) if (m) out.add(String(m));
    }
    if (typeof motivosEspecial === 'function') {
        const list = motivosEspecial(row);
        if (Array.isArray(list)) {
            for (const m of list) if (m) out.add(String(m));
        }
    }
    if (row.protectedSpecial || (typeof isProtectedSpecial === 'function' && isProtectedSpecial(row))) {
        if (out.size === 0) out.add('especial');
    }
    if (row.shiny) out.add('shiny');
    const heldId = Number(row.heldItemId);
    if (heldId === 70050) out.add('xpshare');
    else if (Number.isFinite(heldId) && heldId > 0) out.add('held');
    if (row.legend || row.lendario) out.add('lendario');
    const pot = Number(row.potencia ?? row.pot);
    if (pot >= 5 || row.p5) out.add('p5');
    else if (pot === 4) out.add('p4');
    if (row.mega) out.add('mega');
    if (Number(row.level ?? row.nivel ?? 0) > 100) out.add('nivel > 100');
    if (row.zmove || row.zMove || row.tmElemental) out.add('zmove');
    if (row.aoe || row.tmAoe) out.add('aoe');
    if (row.refino && typeof row.refino === 'object' && Object.values(row.refino).some((v) => Number(v) > 0)) {
        out.add('refino');
    }
    return [...out];
}

/**
 * Decide o destino de um Pokémon já avaliado pelo consultor (uma linha de advisePokemons).
 * @returns {{action:'guardar'|'anunciar'|'vender'|'sacrifice'|'oferenda'|'deixar', reason:string, price?:number, dias?:number, net?:number, dailyFeeGold?:number, protectedSpecial?:boolean, motivosEspecial?:string[]}}
 */
export function decideDrop(row, cfg = {}, rules = marketRulesOf(null)) {
    const c = { ...DROP_DEFAULTS, ...cfg };
    const r = rules || marketRulesOf(null);
    if (!row) return { action: 'deixar', reason: 'Sem dados.' };
    if (row.anunciado || row.ehTeste) {
        return { action: 'deixar', protectedSpecial: true, reason: 'Pokémon anunciado ou de teste.' };
    }
    const specialReasons = getSpecialBlockReasons(row);
    const pot = Number(row?.potencia ?? row?.pot ?? row?.pokemon?.potencia ?? row?.pokemon?.pot);
    if (specialReasons.some((reason) => ['shiny', 'lendario', 'p5', 'p4', 'mega'].includes(reason)) || (Number.isFinite(pot) && pot >= 4)) {
        const reasons = Number.isFinite(pot) && pot >= 4 && !specialReasons.includes('p5') && !specialReasons.includes('p4')
            ? [...specialReasons, `p${Math.floor(pot)}`]
            : specialReasons;
        return {
            action: 'guardar',
            protectedSpecial: true,
            motivosEspecial: reasons,
            reason: `Especial protegido (${reasons.join(', ')}): vai para a coleção.`,
        };
    }
    const depot = Math.max(0, Number.isFinite(Number(row.depot)) ? Number(row.depot) : 0);
    const best = row.potential;
    // Regra 1 (sozinha basta): nota máxima. Vale a da forma final ou a de agora, quando ele já é a forma final.
    const bestNota = best?.nota != null && Number.isFinite(Number(best.nota)) ? Number(best.nota) : -1;
    const rowNota = row.nota != null && Number.isFinite(Number(row.nota)) ? Number(row.nota) : -1;
    const maxNota = Math.max(bestNota, rowNota);
    const keepNotaCfg = Number.isFinite(Number(c.dropKeepNota)) ? Number(c.dropKeepNota) : AUTO_COLLECTION_NOTA_DEFAULT;
    const reachesMarket = maxNota >= AUTO_COLLECTION_NOTA_DEFAULT - 1e-9;
    if (reachesMarket && maxNota >= keepNotaCfg - 1e-9) {
        const viaFinal = bestNota >= 0 && bestNota >= maxNota - 1e-9;
        return {
            action: 'guardar',
            reason: viaFinal
                ? `Na forma final (${best.name}${best.level ? `, Nv ${fmt(best.level)}` : ''}) chega a nota ${maxNota.toFixed(1)}.`
                : `Nota ${maxNota.toFixed(1)} já na forma final.`,
        };
    }
    const daysRaw = Number(c.dropListDays);
    const dias = Math.max(r.diasMin, Math.min(r.diasMax, Math.round(Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 1)));
    const dailyFeeGold = (Number(r?.diaria) || 0) * Math.max(0, Number(dias) || 0);
    // Regra 2 (independente da nota): valor da forma final.
    // A forma final vende muito mais do que ele vale hoje, mesmo pagando as pedras: guarda para treinar.
    const fm = best?.market;
    const minConfRank = Object.hasOwn(CONFIANCA, c.dropMinConfidence) ? CONFIANCA[c.dropMinConfidence] : 1;
    const fmConfRank = Object.hasOwn(CONFIANCA, fm?.confidence) ? CONFIANCA[fm.confidence] : 0;
    const mult = Number.isFinite(Number(c.dropKeepFinalMult)) ? Number(c.dropKeepFinalMult) : 0;
    if (mult > 0 && bestNota >= AUTO_COLLECTION_NOTA_DEFAULT - 1e-9 && fm?.currency === 'gold'
        && Number.isFinite(Number(fm.price)) && Number(fm.price) > 0
        && fmConfRank >= minConfRank) {
        const nowValRaw = Number(row.nowValue);
        const hoje = Math.max(1, (Number.isFinite(nowValRaw) && nowValRaw > 0 ? nowValRaw : depot) || 1);
        const rawStoneCost = best.stoneCost;
        const stoneCostKnown = rawStoneCost != null && Number.isFinite(Number(rawStoneCost)) && Number(rawStoneCost) >= 0;
        const stoneCost = stoneCostKnown ? Number(rawStoneCost) : null;
        const netFinal = netOfListing(Number(fm.price), dias, r, 'gold', 'pokemon', best.level ?? row.level ?? row.nivel);
        const ganho = stoneCostKnown ? netFinal - stoneCost : null;
        if (ganho != null && ganho >= hoje * mult) {
            const pedraTxt = stoneCost ? ` (já tirando ~${fmt(stoneCost)} de pedras)` : '';
            return {
                action: 'guardar',
                reason: `Evoluído até ${best.name} (Nv ${fmt(best.level)}) vende ~${fmt(fm.price)} gold${pedraTxt}; hoje vale ~${fmt(hoje)}.`,
            };
        }
    }
    const est = row.market;
    const estConfRank = Object.hasOwn(CONFIANCA, est?.confidence) ? CONFIANCA[est.confidence] : 0;
    if (c.dropSellMarket && row.eligible && est?.currency === 'gold'
        && Number.isFinite(Number(est.price)) && Number(est.price) > 0
        && estConfRank >= minConfRank) {
        const pricePctRaw = Number(c.dropPricePct);
        const pricePct = Number.isFinite(pricePctRaw) && pricePctRaw > 0 ? pricePctRaw : 100;
        const price = Math.max(r.precoMinGold, Math.round(Number(est.price) * pricePct / 100));
        const net = netOfListing(price, dias, r, 'gold', 'pokemon', row.level ?? row.nivel);
        const minProfitRaw = Number(c.dropMinProfitPct);
        const minProfitPct = Number.isFinite(minProfitRaw) && minProfitRaw >= 0 ? minProfitRaw : 0;
        const alvo = Math.round(depot * (1 + minProfitPct / 100));
        if (net >= alvo) {
            return {
                action: 'anunciar', price, dias, net, dailyFeeGold,
                reason: `Vendas parecidas saem por ~${fmt(est.price)} gold. Anúncio a ${fmt(price)} por ${dias} dia(s) deixa ~${fmt(net)} limpo; depot paga ${fmt(depot)}.`,
            };
        }
    }
    if (specialReasons.length) return { action: 'deixar', protectedSpecial: true, reason: 'Pokémon protegido permanece no Depot.' };
    if (c.dropRest === 'vender') {
        return { action: 'vender', reason: `Nada melhor que o depot: vende por ${fmt(depot)} gold.` };
    }
    if (c.dropRest === 'sacrifice' || c.dropRest === 'sacrificar') {
        const rowNota = Number(row?.nota);
        if (Number(row?.sacPoints || 0) <= 0 || !Number.isFinite(rowNota) || rowNota < AUTO_COLLECTION_NOTA_DEFAULT - 1e-9) {
            return { action: 'deixar', reason: 'Sacrifício exige nota atual >= 3,5.' };
        }
        return { action: 'sacrifice', reason: `Segue para sacrifício (depot pagaria ${fmt(depot)} gold).` };
    }
    if (c.dropRest === 'oferenda') {
        if (maxNota < 0 || maxNota >= AUTO_COLLECTION_NOTA_DEFAULT) {
            return { action: 'deixar', reason: 'Oferenda automática exige nota conhecida abaixo de 3,5.' };
        }
        return { action: 'oferenda', reason: `Aguarda lote 5/5 para oferenda (depot pagaria ${fmt(depot)} gold).` };
    }
    const reason = maxNota < 0 ? 'Ainda não há nota suficiente para avaliar a captura.'
        : !reachesMarket ? 'A nota atual e a evolução normal ficam abaixo de 3,5.'
        : `Não atingiu o critério configurado para a Coleção e não há anúncio mais vantajoso (Depósito: ${fmt(depot)} gold).`;
    return { action: 'deixar', reason };
}

export function isDropOfferingCandidate({ pokemon, nota }, maxNota = AUTO_COLLECTION_NOTA_DEFAULT) {
    return pokemon?.id != null && Number.isFinite(nota) && nota >= 0 && nota < maxNota
        && Number(pokemon.potencia ?? 1) < 4 && getSpecialBlockReasons(pokemon).length === 0;
}

export function buildDropOffering(candidates, maxNota = AUTO_COLLECTION_NOTA_DEFAULT) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const ordered = candidates
        .filter((candidate) => isDropOfferingCandidate(candidate, maxNota))
        .sort((a, b) => a.nota - b.nota)
        .map(({ pokemon }) => pokemon);
    const distinct = [...new Map(ordered.map((pk) => [String(pk.id), pk])).values()];
    const batch = selectOferendaBatches(distinct)[0] ?? selectOferendaBatches(distinct, null, { monoTypeOnly: false })[0];
    return batch ? frameForDecision(batch.pokemonIds, { action: 'oferenda' }, { pokemons: batch.pokemons }) : null;
}

/** Frame do jogo para executar a decisão (sempre bloqueando ações destrutivas em especiais). */
export function frameForDecision(id, d, extra = {}) {
    if (!d) return null;
    const isDestructive = d.action === 'vender' || d.action === 'sacrifice' || d.action === 'sacrificar' || d.action === 'oferenda';
    if (isDestructive) {
        if (d.protectedSpecial || d.anunciado || d.ehTeste) return null;
        if (extra?.pokemon && (extra.pokemon.anunciado || extra.pokemon.ehTeste || getSpecialBlockReasons(extra.pokemon).length > 0)) return null;
        if (Array.isArray(extra?.pokemons) && extra.pokemons.some((p) => p?.anunciado || p?.ehTeste || getSpecialBlockReasons(p).length > 0)) return null;
        if (d.pokemon && (d.pokemon.anunciado || d.pokemon.ehTeste || getSpecialBlockReasons(d.pokemon).length > 0)) return null;
    }
    const pokemonId = Array.isArray(id) ? Number(id[0]) : Number(id);
    if (d.action === 'guardar') {
        if (!Number.isInteger(pokemonId) || pokemonId <= 0) return null;
        return { t: 'colecao.mover', pokemonId, para: 'colecao' };
    }
    if (d.action === 'vender') {
        if (!Number.isInteger(pokemonId) || pokemonId <= 0) return null;
        return { t: 'shop.sellPokemon', pokemonId };
    }
    if (d.action === 'sacrifice' || d.action === 'sacrificar') {
        const rawIds = Array.isArray(d.pokemonIds)
            ? d.pokemonIds
            : (Array.isArray(id) ? id : [pokemonId]);
        const ids = rawIds.map(Number).filter((x) => Number.isInteger(x) && x > 0);
        if (ids.length === 0) return null;
        return { t: 'sacrificio.sacrificar', pokemonIds: ids };
    }
    if (d.action === 'oferenda') {
        const ids = Array.isArray(d.pokemonIds)
            ? d.pokemonIds.map(Number).filter(Number.isFinite)
            : (Array.isArray(id)
                ? id.map(Number).filter(Number.isFinite)
                : (Array.isArray(extra?.oferendaBatch) ? extra.oferendaBatch.map(Number).filter(Number.isFinite) : []));
        const distinctIds = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
        if (distinctIds.length < 5) return null;
        return { t: 'oferenda.girar', pokemonIds: distinctIds.slice(0, 5) };
    }
    if (d.action === 'anunciar') {
        if (!Number.isInteger(pokemonId) || pokemonId <= 0) return null;
        return {
            t: 'market.criar',
            tipo: 'pokemon',
            pokemonId,
            casaId: null,
            bicicletaId: null,
            qtd: 1,
            preco: d.price,
            moeda: d.moeda === 'orb' ? 'orb' : 'gold',
            dias: d.dias,
        };
    }
    return null;
}

/** Normaliza o patch de config do destino dos drops (só as chaves presentes). */
export function normalizeDropPatch(patch, next) {
    if (!patch || typeof patch !== 'object' || !next || typeof next !== 'object') return next;
    const num = (k, min, max, step = 1) => {
        if (!Object.hasOwn(patch, k) || patch[k] === undefined) return;
        const n = Number(patch[k]);
        if (Number.isFinite(n)) next[k] = Math.max(min, Math.min(max, Math.round(n / step) * step));
    };
    if (patch.dropRouteEnabled !== undefined) next.dropRouteEnabled = Boolean(patch.dropRouteEnabled);
    if (patch.dropSellMarket !== undefined) next.dropSellMarket = Boolean(patch.dropSellMarket);
    if (patch.dropRouteMode !== undefined) next.dropRouteMode = patch.dropRouteMode === 'auto' ? 'auto' : 'sugerir';
    if (patch.dropRest !== undefined) {
        const allowed = ['deixar', 'vender', 'sacrifice', 'sacrificar', 'oferenda'];
        next.dropRest = allowed.includes(patch.dropRest) ? patch.dropRest : 'deixar';
    }
    if (patch.dropMinConfidence !== undefined) {
        next.dropMinConfidence = ['baixa', 'media', 'alta'].includes(patch.dropMinConfidence) ? patch.dropMinConfidence : 'media';
    }
    num('dropKeepNota', AUTO_COLLECTION_NOTA_DEFAULT, 10, 0.1);
    if (Number.isFinite(next.dropKeepNota)) next.dropKeepNota = Math.round(next.dropKeepNota * 10) / 10;
    num('dropPricePct', 50, 200);
    num('dropKeepFinalMult', 0, 50, 0.5);
    num('dropListDays', 1, 30);
    num('dropMinProfitPct', 0, 1000);
    num('dropMaxListingsHour', 0, 60);
    return next;
}
