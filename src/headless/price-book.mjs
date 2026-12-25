// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Caderno de preços: quanto a pessoa quer cobrar, em gemas, por espécie e categoria. Vale para todas as contas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from './atomic-write.mjs';
import { resolveSharedRoot } from './market-base.mjs';

export const PRICE_BOOK_FILE = '.pokebot-price-book.json';
export const PRICE_KINDS = Object.freeze(['shiny', 'p5', 'normal']);
export const MAX_PRICE_GEMS = 10_000_000;

/** Categoria de preço: shiny vale por si; depois P5; o resto é normal. */
export const priceKindOf = (pk) => (pk?.shiny ? 'shiny' : (Number(pk?.potencia ?? pk?.pot) === 5 ? 'p5' : 'normal'));
export const priceKeyOf = (speciesId, kind) => `${Number(speciesId) || 0}:${kind}`;

const isKey = (key) => {
    const [id, kind, rest] = String(key || '').split(':');
    return rest === undefined && /^[1-9]\d{0,5}$/.test(id) && PRICE_KINDS.includes(kind);
};
const cleanPrice = (value) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n > 0 && n <= MAX_PRICE_GEMS ? n : null;
};

/** O arquivo é relido a cada uso porque cada conta pode rodar em um processo separado. */
export function createPriceBook({ cwd = process.cwd() } = {}) {
    const path = join(resolveSharedRoot(cwd), PRICE_BOOK_FILE);
    const read = () => {
        let raw;
        try { raw = readFileSync(path, 'utf8'); } catch (err) {
            if (err?.code === 'ENOENT') return {};
            throw err;
        }
        const out = {};
        for (const [key, value] of Object.entries(JSON.parse(raw)?.prices || {})) {
            const price = cleanPrice(value);
            if (isKey(key) && price != null) out[key] = price;
        }
        return out;
    };
    return {
        path,
        all: () => { try { return read(); } catch { return {}; } },
        /** Preço vazio ou zero apaga a anotação. Arquivo ilegível não é sobrescrito. */
        set(key, value) {
            if (!isKey(key)) return { ok: false, error: 'Pokémon inválido' };
            const empty = value == null || value === '' || Number(value) === 0;
            const price = empty ? null : cleanPrice(value);
            if (!empty && price == null) return { ok: false, error: 'Preço inválido' };
            try {
                const prices = read();
                if (price == null) delete prices[key];
                else prices[key] = price;
                writeFileAtomic(path, `${JSON.stringify({ v: 1, prices }, null, 2)}\n`, 'utf8');
                return { ok: true, price };
            } catch {
                return { ok: false, error: 'Não foi possível salvar o preço' };
            }
        },
    };
}
