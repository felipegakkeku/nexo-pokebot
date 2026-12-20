// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Texto sem acento e em minúsculas, para comparar nomes do jogo (cópia do normalizeText do núcleo, sem depender dele).
export const normalizeText = (str) =>
    String(str ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
