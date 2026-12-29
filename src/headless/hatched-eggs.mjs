// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

export const HATCHED_MIN_NOTA = 3.5;
const WAIT_COLLECTION_MS = 10 * 60_000;
const RETRY_MS = 30_000;
const MAX_TRIES = 2;

/** Nota na última evolução normal, sem contar mega. Quem já é a última forma usa a nota de agora. */
export function normalFinalNota(plan) {
    const nota = plan?.best?.nota ?? (plan && !plan.finals?.length ? plan.nota : null);
    return Number.isFinite(nota) ? nota : null;
}

/** Guarda quem nasceu de ovo nesta sessão e aponta quem deve sair da Coleção. Só olha os nascidos, nunca o resto da conta. */
export function createHatchedEggs() {
    const eggs = new Map();
    return {
        get size() { return eggs.size; },
        note(id, nowMs) { if (id != null) eggs.set(String(id), { at: nowMs, tries: 0, nextAt: 0 }); },
        clear() { eggs.clear(); },
        sent(id, nowMs) {
            const egg = eggs.get(String(id));
            if (egg) { egg.tries += 1; egg.nextAt = nowMs + RETRY_MS; }
        },
        next({ pokemons, locked, busy, notaOf, isProtected, nowMs }) {
            const byId = new Map((pokemons || []).filter(Boolean).map((pk) => [String(pk.id), pk]));
            for (const [id, egg] of eggs) {
                const pk = byId.get(id);
                if (!pk || !locked.has(id)) {
                    if (egg.tries > 0 || nowMs - egg.at > WAIT_COLLECTION_MS) eggs.delete(id);
                    continue;
                }
                const nota = notaOf(pk);
                if (nota == null || nota >= HATCHED_MIN_NOTA - 1e-9 || isProtected(pk) || (egg.tries >= MAX_TRIES && nowMs >= egg.nextAt)) {
                    eggs.delete(id);
                    continue;
                }
                if (pk.slot != null || pk.anunciado || busy.has(id) || nowMs < egg.nextAt) continue;
                return { pk, nota };
            }
            return null;
        },
    };
}
