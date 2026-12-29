// SPDX-License-Identifier: AGPL-3.0-only
// Livro de gastos automaticos de uma conta: compras do Sniper que ainda nao tiveram resposta, quanto
// ja saiu hoje e quanto cada anuncio proprio ja pagou de diaria. Fica em disco para um reinicio ou uma
// queda no meio do sorteio nao fazer o app gastar de novo. Nao guarda token nem sessao.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJsonRecovering, writeFileAtomic } from './atomic-write.mjs';

export const SPEND_LEDGER_FILE = '.pokebot-sniper-pending.json';

const DAY_MS = 24 * 3_600_000;
const FUSO_BRASILIA_MS = 3 * 3_600_000;
// Compra ja liberada pelo usuario (ou de regra apagada) so fica para reconhecer uma confirmacao tardia.
const RELEASED_KEEP_MS = 7 * DAY_MS;
const FEES_KEEP_MS = 45 * DAY_MS;

const PURCHASE_FIELDS = [
    'ts', 'kind', 'ruleId', 'listingId', 'listingIds', 'listingQty', 'itemId', 'itemName', 'speciesId',
    'level', 'shiny', 'qty', 'wonQty', 'price', 'total', 'currency', 'seller', 'status', 'operationId',
];

/** Dia de Brasilia (AAAA-MM-DD) do instante informado. */
export function spendDayKey(nowMs) {
    return new Date(Number(nowMs) - FUSO_BRASILIA_MS).toISOString().slice(0, 10);
}

/** Valor reservado por uma compra (o lote traz o total; a avulsa, preco vezes quantidade). */
export function purchaseAmount(purchase) {
    const total = Number(purchase?.total ?? Number(purchase?.price) * Number(purchase?.qty ?? 1));
    return Number.isFinite(total) && total > 0 ? Math.ceil(total) : 0;
}

const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : null);
const positive = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);

function readEntry(raw) {
    const src = plainObject(raw?.purchase);
    if (!src || src.listingId == null || !(Number(src.qty) > 0)) return null;
    const purchase = {};
    for (const key of PURCHASE_FIELDS) if (src[key] !== undefined) purchase[key] = src[key];
    purchase.listingIds = Array.isArray(src.listingIds) && src.listingIds.length ? src.listingIds : undefined;
    purchase.bought = false;
    purchase.pending = true;
    return {
        purchase,
        expireAt: positive(raw.expireAt),
        expired: raw.expired === true,
        released: raw.released === true,
        releasedAt: positive(raw.releasedAt),
        announced: raw.announced === true,
        refunded: raw.refunded === true, // o jogo recusou: o valor já voltou para o teto do dia
        owner: typeof raw.owner === 'string' ? raw.owner : '',
        day: typeof raw.day === 'string' ? raw.day : '',
        balanceRefreshed: false,
    };
}

const RENEWAL_RETRY_MS = 5 * 60_000;
const RENEWAL_MAX_TRIES = 3;
const RENEWAL_BLIND_MS = 20 * 3_600_000;
// A diaria e em gold e nao ha cotacao confiavel de gema: anuncio em gemas para por numero de renovacoes.
const GEM_LISTING_MAX_RENEWALS = 7;

/**
 * Decide se o anuncio pode pagar mais uma diaria.
 * @returns {{ next?: object, stop?: string }} `next` e a linha nova do livro; `stop` e o motivo de parar de vez;
 * vazio quando o pedido desta validade ja foi feito e ainda nao ha o que repetir.
 */
export function checkListingRenewal({ listing, expiry, previous = null, fee, maxPct, now, listAt = 0 }) {
    const row = previous || { paid: 0, renewals: 0, expiry: null, at: 0, tries: 0 };
    const until = expiry != null && Number.isFinite(Number(expiry)) ? Number(expiry) : null;
    if (row.tries > 0) {
        const renewed = until != null && row.expiry != null ? until > row.expiry : listAt > row.at && now - row.at >= RENEWAL_BLIND_MS;
        if (!renewed) {
            // Repete so com uma lista nova do jogo mostrando que a validade nao mudou; a diaria ja esta contada.
            const unchanged = until != null && row.expiry != null && listAt > row.at && now - row.at >= RENEWAL_RETRY_MS;
            if (!unchanged) return {};
            if (row.tries >= RENEWAL_MAX_TRIES) return { stop: `o jogo não confirmou depois de ${RENEWAL_MAX_TRIES} pedidos.` };
            return { next: { ...row, at: now, tries: row.tries + 1 } };
        }
    }
    const isGem = String(listing?.moeda ?? listing?.currency ?? 'gold').toLowerCase() === 'orb';
    const value = Number(listing?.preco ?? listing?.price) * Math.max(1, Number(listing?.qtd ?? listing?.qty) || 1);
    if (!(value > 0)) return { stop: 'o jogo não informou o preço.' };
    if (isGem && row.renewals >= GEM_LISTING_MAX_RENEWALS) {
        return { stop: `já foram ${GEM_LISTING_MAX_RENEWALS} renovações, o limite para anúncio em gemas.` };
    }
    if (!isGem && row.paid + fee > value * maxPct / 100) return { stop: `as diárias passariam de ${maxPct}% do preço.` };
    return { next: { paid: row.paid + fee, renewals: row.renewals + 1, expiry: until, at: now, tries: 1, warned: false } };
}

/**
 * @param {{ filePath?: string|null, onRecovered?: (path: string, recovered: boolean) => void }} [options]
 * filePath nulo deixa tudo so em memoria.
 */
export function createSpendLedger({ filePath = null, onRecovered } = {}) {
    /** @type {Map<string, object>} compra sem resposta, pela chave do primeiro anuncio */
    const pending = new Map();
    /** @type {Map<string, { paid: number, renewals: number, expiry: number|null, at: number, tries: number, warned: boolean }>} */
    const fees = new Map();
    let spent = { day: '', gold: 0, orb: 0 };
    let lastWritten = '';

    const serialize = () => JSON.stringify({
        v: 1,
        spent,
        pending: [...pending.values()].map(({ purchase, balanceRefreshed, ...entry }) => {
            void balanceRefreshed;
            const slim = {};
            for (const key of PURCHASE_FIELDS) if (purchase[key] !== undefined) slim[key] = purchase[key];
            return { ...entry, purchase: slim };
        }),
        fees: Object.fromEntries(fees),
    });

    if (filePath && existsSync(filePath)) {
        let data = null;
        try {
            data = plainObject(readJsonRecovering(filePath, { onRecovered: () => onRecovered?.(filePath, true) }));
        } catch {
            onRecovered?.(filePath, false);
        }
        for (const raw of Array.isArray(data?.pending) ? data.pending : []) {
            const entry = readEntry(raw);
            if (entry) pending.set(String(entry.purchase.listingId), entry);
        }
        for (const [id, raw] of Object.entries(plainObject(data?.fees) || {})) {
            if (!plainObject(raw)) continue;
            fees.set(id, {
                paid: positive(raw.paid),
                renewals: Math.floor(positive(raw.renewals)),
                expiry: raw.expiry == null ? null : positive(raw.expiry),
                at: positive(raw.at),
                tries: Math.floor(positive(raw.tries)),
                warned: raw.warned === true,
            });
        }
        const savedSpent = plainObject(data?.spent);
        if (typeof savedSpent?.day === 'string') {
            spent = { day: savedSpent.day, gold: positive(savedSpent.gold), orb: positive(savedSpent.orb) };
        }
    }
    lastWritten = serialize();

    /** Grava so quando algo mudou. @returns {boolean} false quando o disco recusou */
    const save = () => {
        const content = serialize();
        if (content === lastWritten) return true;
        if (filePath) {
            try {
                mkdirSync(dirname(filePath), { recursive: true });
                writeFileAtomic(filePath, `${content}\n`, { encoding: 'utf8', mode: 0o600 });
            } catch {
                return false;
            }
        }
        lastWritten = content;
        return true;
    };

    const spentOn = (nowMs) => {
        const day = spendDayKey(nowMs);
        return spent.day === day ? spent : { day, gold: 0, orb: 0 };
    };
    const charge = (nowMs, currency, amount) => {
        const today = spentOn(nowMs);
        spent = { ...today, [currency]: today[currency] + amount };
        return spent.day;
    };
    /** Devolve ao dia em que foi contado; se o dia ja virou, nao ha o que devolver. */
    const refund = (day, currency, amount) => {
        if (day && day === spent.day) spent = { ...spent, [currency]: Math.max(0, spent[currency] - amount) };
    };

    const prune = (nowMs) => {
        for (const [key, entry] of pending) {
            if (entry.released && nowMs - (entry.releasedAt || 0) > RELEASED_KEEP_MS) pending.delete(key);
        }
        for (const [id, row] of fees) if (nowMs - row.at > FEES_KEEP_MS) fees.delete(id);
    };

    return { pending, fees, save, spentOn, charge, refund, prune };
}
