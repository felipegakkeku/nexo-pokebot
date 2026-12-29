// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// De onde veio o Pokémon novo do Depósito. Compra no Mercado, leilão e troca também caem lá, então o Destino dos
// drops só se desfaz do que o jogo avisou como captura (ou ovo chocado) nesta conta.

const MAX_CAUGHT = 5_000;
const LOOSE_TTL_MS = 10 * 60_000;

const looseKey = (pk) => `${Number(pk?.speciesId ?? pk?.pokeId) || 0}|${Number(pk?.level ?? pk?.nivel) || 0}|${pk?.shiny ? 1 : 0}`;

export function createDropOrigin() {
    const caught = new Set();
    let loose = []; // avisos de captura sem o número do Pokémon: cada um vale para um só

    return {
        note(pokemon, nowMs) {
            if (!pokemon || typeof pokemon !== 'object') return;
            if (pokemon.id != null) {
                caught.add(String(pokemon.id));
                if (caught.size > MAX_CAUGHT) caught.delete(caught.values().next().value);
                return;
            }
            loose = loose.filter((item) => nowMs - item.at < LOOSE_TTL_MS).slice(-499);
            loose.push({ key: looseKey(pokemon), at: nowMs });
        },
        isCaught(pokemon, nowMs) {
            const id = String(pokemon?.id);
            if (caught.has(id)) return true;
            const key = looseKey(pokemon);
            const index = loose.findIndex((item) => item.key === key && nowMs - item.at < LOOSE_TTL_MS);
            if (index < 0) return false;
            loose.splice(index, 1);
            caught.add(id);
            return true;
        },
        clear() {
            caught.clear();
            loose = [];
        },
    };
}
