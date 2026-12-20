// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

export const BALL_IDS = Object.freeze({ POKE: 1, GREAT: 2, SUPER: 3, ULTRA: 4, BEAST: 5 });
export const DEFAULT_BALL_PRICES = Object.freeze({ 1: 5, 2: 20, 3: 50, 4: 130 });

const SHINY_BALL_ORDERS = {
    best: [5, 4, 3, 2, 1],
    beast: [5, 4, 3, 2, 1],
    ultra: [4, 3, 2, 1, 5],
    super: [3, 4, 2, 1, 5],
    great: [2, 3, 4, 1, 5],
    poke: [1, 2, 3, 4, 5],
};

const NORMAL_BALL_ORDERS = {
    ultra: [4, 3, 2, 1],
    super: [3, 2, 1, 4],
    great: [2, 1, 3, 4],
    poke: [1, 2, 3, 4],
    beast: [5, 4, 3, 2, 1],
};

/**
 * Escolhe o ID da melhor Pokebola disponivel no inventario para capturar um caido.
 * @param {object} corpse Alvo caido contendo shiny e level.
 * @param {object} [balls] Mapa de quantidades por ballId.
 * @param {object} [config] Preferencias de captura (shinyBall, preferredBall, highLevelUltraThreshold).
 * @param {number} [playerGold=0] Gold atual do jogador para modo auto.
 * @returns {number|null} ID da bola selecionada ou null se sem estoque.
 */
export function pickHeadlessBallForCorpse(corpse, balls = {}, config = {}, playerGold = 0, ballPrices = DEFAULT_BALL_PRICES) {
    let order;
    // O PokeIdle sorteia o shiny no proprio arremesso (o brilho so aparece quando a bola sai e,
    // se ela nao fecha, o shiny vai embora com o corpo). Por isso um caido nunca chega aqui marcado
    // como shiny pelo feed de campo: a bola que pega o shiny e a bola comum, escolhida abaixo.
    // O ramo shiny fica so como defesa caso o servidor um dia passe a marcar antes.
    if (corpse?.shiny) {
        const shinyBall = config?.shinyBall || 'best';
        order = Object.hasOwn(SHINY_BALL_ORDERS, shinyBall) ? SHINY_BALL_ORDERS[shinyBall] : SHINY_BALL_ORDERS.best;
    } else if (config?.preferredBall === 'beast') {
        order = NORMAL_BALL_ORDERS.beast;
    } else if (!config?.ballEconomy && (Number(corpse?.level) || 0) >= (config?.highLevelUltraThreshold != null && config.highLevelUltraThreshold !== '' && Number.isFinite(Number(config.highLevelUltraThreshold)) ? Number(config.highLevelUltraThreshold) : 50)) {
        // Padrao: Ultra em todo caido de nivel alto, porque o shiny sai no arremesso e bola forte segura mais.
        order = NORMAL_BALL_ORDERS.ultra;
    } else {
        const pref = config?.preferredBall || 'auto';
        if (pref === 'auto' || !Object.hasOwn(NORMAL_BALL_ORDERS, pref)) {
            const goldRaw = Number(playerGold);
            const gold = Number.isFinite(goldRaw) ? goldRaw : 0;
            if (config?.ballEconomy) order = gold >= 50_000 ? [2, 1, 3, 4] : [1, 2, 3, 4];
            else if (gold >= 2_500_000) order = [4, 3, 2, 1];
            else if (gold >= 300_000) order = [3, 2, 1, 4];
            else if (gold >= 50_000) order = [2, 1, 3, 4];
            else order = [1, 2, 3, 4];
        } else {
            order = NORMAL_BALL_ORDERS[pref];
        }
    }

    const maxPriceRaw = Number(config?.ballMaxGoldPerThrow);
    const maxPrice = Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? maxPriceRaw : 0;
    for (const id of order) {
        const price = Number(ballPrices?.[id] ?? DEFAULT_BALL_PRICES[id]);
        if (!corpse?.shiny && maxPrice > 0 && (!Number.isFinite(price) || price > maxPrice)) continue;
        const qty = Number(balls?.[id] ?? balls?.[String(id)] ?? 0);
        if (Number.isFinite(qty) && qty > 0) {
            return id;
        }
    }
    return null;
}
