// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

export const AUTO_COLLECTION_POTS = [2, 3, 4, 5];
export const AUTO_COLLECTION_QUALITIES = [1.1, 1.3, 1.5, 1.6];
export const AUTO_COLLECTION_IV_STATS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
export const AUTO_COLLECTION_IV_MIN = 1;
export const AUTO_COLLECTION_IV_MAX = 32;
export const AUTO_COLLECTION_NOTA_DEFAULT = 3.5;

export function snapAutoCollectionQuality(value, fallback = 1.5) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    let best = AUTO_COLLECTION_QUALITIES[0];
    let bestDiff = Math.abs(num - best);
    for (const candidate of AUTO_COLLECTION_QUALITIES) {
        const diff = Math.abs(num - candidate);
        if (diff < bestDiff) {
            best = candidate;
            bestDiff = diff;
        }
    }
    return best;
}

export function sanitizeAutoCollectionRule(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    const potCandidate = Math.round(Number(raw.pot?.min));
    const potMin = AUTO_COLLECTION_POTS.includes(potCandidate) ? potCandidate : 4;

    const qualRaw = Number(raw.qual?.min);
    const qualMin = Number.isFinite(qualRaw) && qualRaw > 0
        ? snapAutoCollectionQuality(qualRaw, 1.5)
        : 1.5;

    const ivMin = {};
    for (const stat of AUTO_COLLECTION_IV_STATS) {
        const parsed = Math.trunc(Number(raw.iv?.min?.[stat]));
        ivMin[stat] = Number.isFinite(parsed)
            ? Math.min(AUTO_COLLECTION_IV_MAX, Math.max(AUTO_COLLECTION_IV_MIN, parsed))
            : AUTO_COLLECTION_IV_MIN;
    }
    const ivOn = Boolean(raw.iv?.on) && Object.values(ivMin).some((v) => v > AUTO_COLLECTION_IV_MIN);

    const notaInput = raw.nota?.min;
    const notaRaw = notaInput != null && notaInput !== '' ? Number(notaInput) : NaN;
    const notaMin = Number.isFinite(notaRaw) && notaRaw >= 0 && notaRaw <= 10
        ? Math.round(notaRaw * 1000) / 1000
        : AUTO_COLLECTION_NOTA_DEFAULT;

    return {
        lendario: { on: Boolean(raw.lendario?.on) },
        shiny: { on: Boolean(raw.shiny?.on) },
        pot: { on: Boolean(raw.pot?.on), min: potMin },
        qual: { on: Boolean(raw.qual?.on), min: qualMin },
        iv: { on: ivOn, min: ivMin },
        nota: { on: Boolean(raw.nota?.on), min: notaMin },
        potencial: { on: Boolean(raw.potencial?.on) },
    };
}
