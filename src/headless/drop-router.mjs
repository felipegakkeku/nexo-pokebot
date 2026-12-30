// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Destino dos drops: para cada Pokémon novo que cai no depot, decide entre guardar na coleção,
// anunciar no mercado pela média ou seguir o resto (deixar, vender no depot ou sacrificar), conforme a config.
// Taxas e diária do anúncio seguem o jogo (shared/taxa-mercado.mjs e o diálogo de dias do mercado).
import { isProtectedSpecial, motivosEspecial, liquidoVenda } from './pvp-meta.mjs';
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

/** Regras do mercado vindas do welcome do jogo, com os padrões do cliente quando faltam. */
export function marketRulesOf(welcome) {
    const reg = welcome?.mercado || {};
    const pct = welcome?.economia?.taxaMercadoGoldPct ?? reg.taxaGoldPct;
    const diasMin = Number.isFinite(reg.diasMin) && reg.diasMin >= 1 ? reg.diasMin : 1;
    const diasMaxRaw = Number.isFinite(reg.diasMax) && reg.diasMax >= 1 ? reg.diasMax : 30;
    return {
        taxaGold: (Number.isFinite(pct) && pct >= 0 && pct < 100) ? pct / 100 : TAXA_GOLD_PADRAO,
        diaria: (Number.isFinite(reg.taxaDiaria) && reg.taxaDiaria >= 0) ? reg.taxaDiaria : DIARIA_PADRAO,
        diasMin,
        diasMax: Math.max(diasMin, diasMaxRaw),
        precoMinGold: (Number.isFinite(reg.precoMinGold) && reg.precoMinGold >= 1) ? reg.precoMinGold : PRECO_MIN_GOLD,
    };
}

/** Quanto sobra de um anúncio (gold ou orb): preço menos a taxa de venda e a diária (gold). */
export function netOfListing(price, dias, rules = marketRulesOf(null), moeda = 'gold', tipo = 'pokemon') {
    const r = rules || marketRulesOf(null);
    const p = Math.max(0, Number.isFinite(Number(price)) ? Number(price) : 0);
    const d = Math.max(0, Number.isFinite(Number(dias)) ? Number(dias) : 0);
    if (moeda === 'orb') {
        return liquidoVenda(p, 'orb', tipo);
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
 * @returns {{action:'guardar'|'anunciar'|'vender'|'sacrifice'|'deixar', reason:string, price?:number, dias?:number, net?:number, dailyFeeGold?:number, protectedSpecial?:boolean, motivosEspecial?:string[]}}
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
        const netFinal = netOfListing(Number(fm.price), dias, r, 'gold', 'pokemon');
        const ganho = stoneCostKnown ? netFinal - stoneCost : null;
        if (ganho != null && ganho >= hoje * mult) {
            const pedraTxt = stoneCost ? ` (já tirando ~${fmt(stoneCost)} de pedras)` : '';
            return {
                action: 'guardar',
                reason: `Evoluído até ${best.name} (Nv ${fmt(best.level)}) vende ~${fmt(fm.price)} gold${pedraTxt}; hoje vale ~${fmt(hoje)}.`,
            };
        }
    }
    // Sem a nota de agora ou a da forma final não dá para saber o que ele vale: vender não tem volta.
    if (maxNota < 0 || row.notaUnknown) {
        return { action: 'deixar', reason: 'Ainda não há nota suficiente para avaliar a captura.' };
    }
    const est = row.market;
    const estConfRank = Object.hasOwn(CONFIANCA, est?.confidence) ? CONFIANCA[est.confidence] : 0;
    if (c.dropSellMarket && row.eligible && est?.currency === 'gold'
        && Number.isFinite(Number(est.price)) && Number(est.price) > 0
        && estConfRank >= minConfRank) {
        const pricePctRaw = Number(c.dropPricePct);
        const pricePct = Number.isFinite(pricePctRaw) && pricePctRaw > 0 ? pricePctRaw : 100;
        const price = Math.max(r.precoMinGold, Math.round(Number(est.price) * pricePct / 100));
        const net = netOfListing(price, dias, r, 'gold', 'pokemon');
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
    // Vende bem em gemas: o Nexo só anuncia em gold, então ele fica no Depósito em vez de virar gold do NPC.
    if (c.dropSellMarket && row.eligible && est?.currency === 'orb' && Number(est.price) > 0 && estConfRank >= minConfRank) {
        return { action: 'deixar', reason: `Vendas parecidas saem por ~${fmt(est.price)} gemas: fica no Depósito para você anunciar.` };
    }
    // Duas vendas não bastam para anunciar, mas já indicam que vender ao NPC ou sacrificar pode ser prejuízo sem volta.
    if (c.dropSellMarket && row.eligible && Number(est?.n) === 2
        && (est.currency === 'orb' || netOfListing(Number(est.price), dias, r, 'gold', 'pokemon') > depot)) {
        return { action: 'deixar', reason: 'Só há 2 vendas parecidas: fica no Depósito para você decidir.' };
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
    const reason = !reachesMarket ? 'A nota atual e a evolução normal ficam abaixo de 3,5.'
        : `Não atingiu o critério configurado para a Coleção e não há anúncio mais vantajoso (Depósito: ${fmt(depot)} gold).`;
    return { action: 'deixar', reason };
}

/** Frame do jogo para executar a decisão (sempre bloqueando ações destrutivas em especiais). */
export function frameForDecision(id, d, extra = {}) {
    if (!d) return null;
    const isDestructive = d.action === 'vender' || d.action === 'sacrifice' || d.action === 'sacrificar';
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

/** O sacrifício do jogo aceita até 50 Pokémon por pedido (SACRIFICIO_LOTE_MAX). */
export const SACRIFICE_BATCH_MAX = 50;

/** Sorteia o tamanho do próximo lote do Depósito. Guardar o resultado até o lote sair e sortear outro depois. */
export function rollDropBatchLimits(rand = Math.random) {
    const pick = (lo, hi) => Math.min(hi, lo + Math.floor(Math.max(0, Number(rand()) || 0) * (hi - lo + 1)));
    return { minDrops: pick(8, 15), maxWaitMs: pick(20 * 60_000, 45 * 60_000), maxListings: pick(2, 4) };
}

/**
 * Diz se a fila dos drops já pode sair e em que grupos, para o Depósito ser arrumado de uma vez e não a cada captura.
 * Não envia nada e não altera a fila. Cada item é `{ entry: { id }, d, queuedAt, retryAt? }`; `retryAt` só existe
 * em quem já saiu num lote e falhou, e esse volta sozinho na hora marcada.
 * @param {Array<object>} queue
 * @param {{ nowMs?: number, limits?: { minDrops:number, maxWaitMs:number, maxListings:number }, lastBatchAt?: number, immediate?: boolean, listingsLeft?: number }} [opts]
 *   `lastBatchAt`: quando o lote anterior saiu; anúncio que sobrou dele espera o próximo prazo.
 *   `immediate`: não juntar (ex.: a Auto Venda do jogo está ligada e venderia o que deveria ser guardado).
 *   `listingsLeft`: anúncios que ainda cabem no limite por hora da pessoa.
 * @returns {{ release: boolean, reason: ''|'immediate'|'count'|'wait'|'retry', nextAt: number, steps: Array<{ action: string, items: Array<object> }>, held: Array<object> }}
 *   `steps` na ordem de envio, um pedido por passo; `held` fica na fila; `nextAt` é quando olhar de novo (Infinity: fila vazia).
 */
export function planDropBatch(queue, { nowMs = Date.now(), limits = null, lastBatchAt = 0, immediate = false, listingsLeft = Infinity } = {}) {
    const all = (Array.isArray(queue) ? queue : []).filter((q) => q?.d && q.entry?.id != null);
    const { minDrops = 8, maxWaitMs = 20 * 60_000, maxListings = 2 } = limits || {};
    const retries = all.filter((q) => Number(q.retryAt) > 0);
    const waiting = all.filter((q) => !(Number(q.retryAt) > 0));
    const queuedAt = (q) => Number(q.queuedAt ?? nowMs);
    const dueAt = waiting.reduce((min, q) => Math.min(min, Math.max(queuedAt(q), lastBatchAt) + maxWaitMs), Infinity);
    const fresh = waiting.filter((q) => queuedAt(q) > lastBatchAt).length;

    let reason = '';
    if (waiting.length && immediate) reason = 'immediate';
    else if (fresh >= minDrops) reason = 'count';
    else if (nowMs >= dueAt) reason = 'wait';
    const out = [...retries.filter((q) => Number(q.retryAt) <= nowMs), ...(reason ? waiting : [])];

    const steps = [];
    const sacrifices = [];
    const listingCap = Math.max(0, Math.min(maxListings, listingsLeft));
    const sent = new Set();
    let listings = 0;
    for (const q of out) {
        const { action } = q.d;
        if (action === 'anunciar' && listings >= listingCap) continue;
        if (action === 'anunciar') listings += 1;
        sent.add(q);
        if (action === 'sacrifice' || action === 'sacrificar') sacrifices.push(q);
        else steps.push({ action, items: [q] });
    }
    for (let i = 0; i < sacrifices.length; i += SACRIFICE_BATCH_MAX) {
        steps.push({ action: 'sacrifice', items: sacrifices.slice(i, i + SACRIFICE_BATCH_MAX) });
    }
    // Guardar primeiro: é o que não pode se perder se a conexão cair no meio do lote.
    const order = { guardar: 0, sacrifice: 1, vender: 2, anunciar: 3 };
    steps.sort((a, b) => (order[a.action] ?? 9) - (order[b.action] ?? 9));

    const held = all.filter((q) => !sent.has(q));
    const nextAt = held.reduce((min, q) => {
        const retryAt = Number(q.retryAt) || 0;
        if (retryAt > nowMs) return Math.min(min, retryAt);
        // Já podia sair e ficou só pelo teto de anúncios: tenta de novo no prazo do próximo lote.
        return Math.min(min, reason || retryAt ? nowMs + maxWaitMs : dueAt);
    }, Infinity);
    return { release: steps.length > 0, reason: reason || (steps.length ? 'retry' : ''), nextAt, steps, held };
}

/**
 * Pedido de um passo de `planDropBatch`. No sacrifício, quem ficou protegido ou saiu da conta desde a decisão deixa o
 * grupo sem derrubar os outros.
 * @param {{ action: string, items: Array<object> }} step
 * @param {Map<string, object>} byId Pokémon atuais da conta, pelo id em texto.
 * @returns {{ frame: object|null, items: Array<object> }} `items` são os que realmente entraram no pedido.
 */
export function frameForDropStep(step, byId) {
    const usable = (step?.items || []).filter((q) => {
        const pokemon = byId?.get(String(q.entry.id));
        return pokemon && frameForDecision(q.entry.id, q.d, { pokemon });
    });
    if (!usable.length) return { frame: null, items: [] };
    if (step.action !== 'sacrifice') return { frame: frameForDecision(usable[0].entry.id, usable[0].d), items: [usable[0]] };
    const ids = usable.map((q) => Number(q.entry.id));
    return { frame: frameForDecision(ids, { ...usable[0].d, pokemonIds: ids }), items: usable };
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
        const allowed = ['deixar', 'vender', 'sacrifice', 'sacrificar'];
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
