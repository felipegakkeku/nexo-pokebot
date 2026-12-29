// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O que aconteceu com uma compra do Sniper quando o jogo não confirma: lê a recusa que veio como `aviso`
// e procura a compra no histórico de compras do próprio jogo.

const MINUTE = 60_000;
export const COLLECTION_FULL_HOLD_MS = 10 * MINUTE;
export const HISTORY_MAX_PAGES = 5;
/** Espera antes de cada nova consulta ao histórico; acabou a lista, a decisão fica com a pessoa. */
export const HISTORY_RETRY_MS = Object.freeze([0, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE]);
// O relógio da compra é o do servidor; a folga cobre a leitura antes do envio e o sorteio.
const BEFORE_MS = MINUTE;
const AFTER_MS = 5 * MINUTE;

const KEY = /^[a-z][\w-]*(?:\.[\w-]+)+$/i;
// Só as recusas de compra: `market.sorteio`, por exemplo, diz que o pedido entrou no sorteio.
const REFUSALS = Object.freeze({
    'teto.compraColecaoCheia': 'a sua Coleção está cheia',
    'market.retencao': 'o anúncio ainda está em retenção',
    'market.emSorteio': 'o anúncio já estava em sorteio',
    'market.sorteioPerdeu': 'outro jogador levou no sorteio',
    'market.sorteioSemGemas': 'faltaram gemas para entrar no sorteio',
    'market.sorteioSemCoins': 'faltou gold para entrar no sorteio',
    'market.loteInvalido': 'o jogo não aceitou a quantidade',
    'market.estadiaSaiu': 'o anúncio já saiu do Mercado',
});
const ABOUT_PURCHASE = /an[úu]ncio|\bcompra|\bvendido|\bcoins?\b|\bgold\b|\bgemas?\b|\bsaldo\b/i;
const SUCCESS = /sucesso|realizad|comprou|confirmad/i;

/**
 * Lê um aviso do jogo como recusa de compra.
 * @returns {{ reason: string, sure: boolean, holdMs: number }|null} `sure` falso: é texto solto, que também
 * serve para outro comando, então só vale se a compra foi o único pedido recente. `holdMs`: nenhuma compra de
 * Pokémon passa até a pessoa abrir espaço, então as próximas esperam.
 */
export function readPurchaseRefusal(msg) {
    const text = typeof msg === 'string' ? msg.trim() : '';
    if (Object.hasOwn(REFUSALS, text)) {
        return { reason: REFUSALS[text], sure: true, holdMs: text === 'teto.compraColecaoCheia' ? COLLECTION_FULL_HOLD_MS : 0 };
    }
    if (!text || KEY.test(text) || !ABOUT_PURCHASE.test(text) || SUCCESS.test(text)) return null;
    return { reason: text.slice(0, 160).replace(/\.+$/, ''), sure: false, holdMs: 0 };
}

const timeOf = (row) => {
    const em = Number(row?.em);
    return Number.isFinite(em) && em > 0 ? em : Date.parse(row?.em);
};
const lower = (value) => String(value ?? '').trim().toLowerCase();

/** Unidades que a linha do histórico confirma para esta compra; 0 quando a linha é de outra compra. */
function confirmedQty(row, purchase) {
    const at = timeOf(row);
    const since = at - Number(purchase.ts);
    if (!(since >= -BEFORE_MS && since <= AFTER_MS)) return 0;
    if ((row.tipo === 'pokemon') !== (purchase.kind === 'pokemon')) return 0;
    if ((row.moeda === 'orb') !== (purchase.currency === 'orb')) return 0;
    if (row.vendedor && purchase.seller && lower(row.vendedor) !== lower(purchase.seller)) return 0;
    if (row.itemId != null && purchase.itemId != null && Number(row.itemId) !== Number(purchase.itemId)) return 0;
    const species = row.ficha?.speciesId;
    if (species != null && purchase.speciesId != null && Number(species) !== Number(purchase.speciesId)) return 0;
    // O valor da linha pode vir por unidade ou somado.
    const qty = Number(row.qtd) || 1;
    const units = Number(row.bruto) === Number(purchase.price) ? qty : Number(row.bruto) / Number(purchase.price);
    if (!Number.isInteger(units) || units < 1 || units > Math.max(1, Number(purchase.qty) || 1)) return 0;
    return units;
}

/**
 * Procura as compras numa página do histórico (mais recentes primeiro).
 * @param {Array<object>} purchases compras sem resposta
 * @returns {{ found: Map<object, number>, missing: object[], older: object[] }} `missing` não aconteceu;
 * `older` é anterior ao que esta página mostra
 */
export function checkPurchases(message, purchases) {
    const rows = Array.isArray(message?.linhas) ? message.linhas : [];
    const times = rows.map(timeOf);
    const readable = times.every((at) => Number.isFinite(at) && at > 0);
    const total = Number(message?.total);
    const perPage = Number(message?.porPagina) || 30;
    const lastPage = message?.total != null && Number.isFinite(total)
        && ((Number(message.pagina) || 0) + 1) * perPage >= total;
    const oldest = rows.length ? Math.min(...times) : Infinity;
    const used = new Set();
    const out = { found: new Map(), missing: [], older: [] };
    for (const purchase of purchases) {
        const index = rows.findIndex((row, i) => !used.has(i) && confirmedQty(row, purchase) > 0);
        if (index >= 0) {
            used.add(index);
            out.found.set(purchase, confirmedQty(rows[index], purchase));
        } else if (readable && (lastPage || oldest < Number(purchase.ts) - BEFORE_MS)) out.missing.push(purchase);
        else out.older.push(purchase);
    }
    return out;
}
