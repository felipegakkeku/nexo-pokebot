// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Envio enxuto dos snapshots para a tela do Hub.
// A cada 1,25 s a tela pede o snapshot das 4 contas, e a maior parte dele (guia de jogo, Treinador de XP,
// lives, configuração) é idêntica ao do tique anterior. A tela diz o que já tem (`have`, por conta e por
// bloco, com o hash que recebeu); o que não mudou volta como `{ __same: 1 }` e a tela reaproveita o bloco
// que já guarda. Sem estado no processo principal: janela recarregada ou outra janela manda `have` vazio e
// recebe tudo.

// Blocos menores que isto vão sempre inteiros: não compensa nem calcular o hash.
export const MIN_DELTA_BLOCK_BYTES = 192;
// Peso aproximado do marcador `{"__same":1}` mais a chave que o carrega.
const STUB_BYTES = 12;

/** Hash curto (FNV-1a 32 bits) do texto do bloco, com o tamanho junto para afastar colisão. */
export function hashText(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return `${(h >>> 0).toString(36)}.${text.length.toString(36)}`;
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Blocos compostos que misturam listas grandes e quase estáticas (channels, availablePokemons,
// modeFormations, tower.ranking, tiers, podiums) com contadores que mudam a cada tique
// (decayRemainingMs, remainingMs, elapsedMs, activeBonuses). Partir estes contêineres evita
// reenviar dezenas de KB quando apenas um contador interno muda.
// sniper: catálogo e regras quase estáticos + contadores que mudam a cada compra/checagem.
const SPLIT_TOP_KEYS = new Set(['gameIntel', 'lives', 'xpTrainer', 'collection', 'drops', 'sniper']);
const SPLIT_GAME_INTEL_KEYS = new Set(['pvpMeta', 'tower', 'raidDetail', 'outlandTier', 'gyms', 'bikesAndHouses', 'bestiary']);

/**
 * Monta o que vai pelo IPC: cada bloco grande que a tela já tem (mesmo hash) vira `{ __same: 1 }`.
 * `gameIntel` é partido em sub-blocos porque é lá que mora a maior parte do peso estático.
 * Cada conta devolve `__h` com o hash de todos os blocos grandes, para a tela pedir de novo na rodada seguinte.
 * Não altera os snapshots recebidos (eles são compartilhados com os alertas e a bandeja).
 * @param {Record<string, object>} snapshots Snapshots por conta.
 * @param {Record<string, Record<string, string>>} [have] Hashes que a tela já tem, por conta e por bloco.
 * @param {{ cache?: WeakMap<object, { textLength: number, hash: string | null }> }} [options] Cache opcional por referência para objetos imutáveis.
 * @returns {{ payload: Record<string, object>, fullBytes: number, shippedBytes: number }}
 */
export function shipSnapshots(snapshots, have = {}, { cache } = {}) {
    const payload = {};
    let fullBytes = 0;
    let shippedBytes = 0;
    for (const [acc, snap] of Object.entries(snapshots || {})) {
        if (!isPlainObject(snap)) {
            payload[acc] = snap;
            continue;
        }
        const known = isPlainObject(have?.[acc]) ? have[acc] : {};
        const hashes = {};
        const ship = (path, value) => {
            if (value === undefined) return value;
            if (value === null) {
                const bytes = 4 + path.length + 4;
                fullBytes += bytes;
                shippedBytes += bytes;
                return value;
            }
            const t = typeof value;
            if (t === 'boolean') {
                const bytes = (value ? 4 : 5) + path.length + 4;
                fullBytes += bytes;
                shippedBytes += bytes;
                return value;
            }
            if (t === 'number') {
                const len = Number.isFinite(value) ? String(value).length : 4;
                const bytes = len + path.length + 4;
                fullBytes += bytes;
                shippedBytes += bytes;
                return value;
            }
            let textLength;
            let hash = null;
            const cached = cache && t === 'object' ? cache.get(value) : null;
            if (cached) {
                textLength = cached.textLength;
                hash = cached.hash;
            } else {
                const text = JSON.stringify(value);
                if (text === undefined) return value;
                textLength = text.length;
                if (textLength >= MIN_DELTA_BLOCK_BYTES) hash = hashText(text);
                if (cache && t === 'object') cache.set(value, { textLength, hash });
            }
            const bytes = textLength + path.length + 4;
            fullBytes += bytes;
            if (hash === null) {
                shippedBytes += bytes;
                return value;
            }
            hashes[path] = hash;
            if (Object.hasOwn(known, path) && known[path] === hash) {
                shippedBytes += STUB_BYTES + path.length;
                return { __same: 1 };
            }
            shippedBytes += bytes;
            return value;
        };
        const out = {};
        for (const [key, value] of Object.entries(snap)) {
            if (SPLIT_TOP_KEYS.has(key) && isPlainObject(value)) {
                const sub = {};
                for (const [subKey, subValue] of Object.entries(value)) {
                    if (key === 'gameIntel' && SPLIT_GAME_INTEL_KEYS.has(subKey) && isPlainObject(subValue)) {
                        const leaf = {};
                        for (const [leafKey, leafValue] of Object.entries(subValue)) {
                            leaf[leafKey] = ship(`gameIntel.${subKey}.${leafKey}`, leafValue);
                        }
                        sub[subKey] = leaf;
                    } else {
                        sub[subKey] = ship(`${key}.${subKey}`, subValue);
                    }
                }
                out[key] = sub;
            } else {
                out[key] = ship(key, value);
            }
        }
        out.__h = hashes;
        payload[acc] = out;
    }
    return { payload, fullBytes, shippedBytes };
}
