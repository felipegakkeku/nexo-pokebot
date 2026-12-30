// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Motor puro para Treinador Automático (Exp. Share 70050 e Casas) e Sniper do Mercado da Comunidade (Gold/Gemas).
import { taxaOrbDaVenda, findBestBikeUpgrade, CASA_XP_SHARE, passivaParaEspecie, TETO_COLECAO, isMegaSpeciesId, motivosEspecial } from './pvp-meta.mjs';
import { basesComRefino, poderNoGinasio } from './pvp-simulator.mjs';
import { notaOf, MERCADO_POKEMON_MIN } from './economy-advisor.mjs';
import { evolutionTargets, stoneTypeFor, OUTLAND_POKE_MIN, OUTLAND_POKE_MAX } from './evolution-plan.mjs';
import { formatIntBR } from './format-br.mjs';
import { gameOwns } from './game-automations.mjs';
import { PVP_FORMATION_REFUSED_WAIT_MS, planPvpTeam } from './pvp-formations.mjs';

const nextCooldownAt = (nowMs, baseMs, humanPace, opts) => (
    nowMs + (humanPace?.enabled ? humanPace.cooldown(baseMs, opts) : baseMs)
);
const cooldownReady = (nowMs, lastAt, nextAt, baseMs) => {
    if (nowMs - Number(lastAt || 0) < baseMs) return false;
    if (nextAt != null && nowMs < Number(nextAt)) return false;
    return true;
};

export const TRAINER_PREFERRED_MIN_NOTA = MERCADO_POKEMON_MIN.nota;

export const XP_SHARE_HELD_ID = 70050;
export const XP_SHARE_HELD_COOLDOWN_MS = 60_000;
export const TEAM_PASSIVE_XP_SHARE_PCT = 5;
export const HELD_XP_SHARE_PCT = 5;
export const MAX_TEAM_SLOTS = 5;
export const TEAM_ROTATION_COOLDOWN_MS = 10_000;
const TEAM_SWAP_STUCK_TEXT = 'Treinador: o jogo não concluiu a troca de equipe em 2 minutos. A próxima tentativa é em 30 minutos.';
const TEAM_SWAP_STUCK_REST_MS = 30 * 60_000; // o jogo não aceitou a troca em 2 min de Centro: descansa antes de tentar de novo
// Tempo na fila de envio não conta no limite da troca, até este teto: uma fila travada não prende a conta no Centro.
const TEAM_SWAP_QUEUE_GRACE_MS = 5 * 60_000;
export const TEAM_MOVE_COOLDOWN_MS = 1_200;
const DEPOT_MOVE_RETRY_MS = 5_000;
export const TRAINER_EVOLVE_COOLDOWN_MS = 8_000;
export const HOUSE_SWAP_COOLDOWN_MS = 5_000;
export const PVP_AUTO_TEAM_SIZE = 5;
export const PVP_AUTO_TEAM_COOLDOWN_MS = 30_000;
export const PVP_AUTO_TEAM_INFO_RETRY_MS = 30_000;
/** Ganho mínimo de poder para trocar uma equipe de PvP completa: menos que isso só gastaria a espera de 30 min do jogo. */
export const PVP_AUTO_TEAM_MIN_GAIN = 0.04;
export const TAXA_GOLD_MERCADO = 0.15;
export const MAX_CASAS_ATIVAS = 5;
const SIX_HOURS_MS = 6 * 3600_000;
const PVP_AUTO_FRONT_TILES = Object.freeze([2, 3, 1, 4, 0, 5]);
const PVP_AUTO_BACK_TILES = Object.freeze([17, 18, 16, 15, 14, 19, 20, 21, 23, 24, 22, 25]);
const PVP_DEFENSIVE_PASSIVES = new Set(['iron_defense', 'rocky_helmet', 'recover', 'intimidate']);

function lookupSpeciesFromCatalog(speciesCatalog, speciesId) {
    const id = Number(speciesId);
    if (!speciesCatalog || !(id > 0)) return null;
    if (speciesCatalog instanceof Map) return speciesCatalog.get(id) || null;
    if (speciesCatalog.byId instanceof Map) return speciesCatalog.byId.get(id) || null;
    return speciesCatalog[id] || speciesCatalog[String(id)] || null;
}

function resolveTrainerNota(pk, speciesCatalog = null) {
    if (!pk || typeof pk !== 'object') return null;
    if (typeof pk.nota === 'number' && Number.isFinite(pk.nota)) return pk.nota;
    const spId = Number(pk.speciesId ?? pk.pokeId ?? 0) || 0;
    const esp = lookupSpeciesFromCatalog(speciesCatalog, spId);
    if (!esp) return null;
    const ancestors = typeof speciesCatalog?.ancestorsOf === 'function'
        ? speciesCatalog.ancestorsOf(Number(esp.pokeId))
        : [];
    return notaOf(pk, esp, ancestors);
}

/**
 * Classifica qualidade para prioridade do Treinador:
 * tier 0 = nota >= 3.5 ou especial (shiny/mega/P4+/Z-Move/AoE/refino);
 * tier 1 = nota indisponivel (neutro);
 * tier 2 = nota < 3.5 e nao especial (baixa prioridade, nunca expulsa tier 0 nem vai forcado para Colecao).
 */
const AUTO_COLLECTION_MAX = 60;

function trainerQualityInfo(pk, speciesCatalog = null) {
    const nota = resolveTrainerNota(pk, speciesCatalog);
    const spId = Number(pk?.speciesId ?? pk?.pokeId ?? 0) || 0;
    const isSpecial = Boolean(
        pk?.shiny
        || pk?.mega
        || isMegaSpeciesId(spId)
        || Number(pk?.potencia) >= 4
        || pk?.zmove
        || pk?.zMove
        || pk?.aoe
        || pk?.tmAoe
        || (pk?.refino && typeof pk.refino === 'object' && Object.values(pk.refino).some((v) => Number(v) > 0)),
    );
    const tier = isSpecial || (nota != null && nota >= TRAINER_PREFERRED_MIN_NOTA - 1e-9)
        ? 0
        : (nota == null ? 1 : 2);
    return { tier, nota, isSpecial };
}

/**
 * Calcula a força de PvP pela fórmula da arena quando os atributos da espécie estão disponíveis.
 * @param {object|null} pk Objeto do Pokemon.
 * @param {Map|object|null} [speciesCatalog=null] Catalogo de especies.
 * @returns {number|null}
 */
export function estimatePokemonPvpPower(pk, speciesCatalog = null) {
    if (!pk || typeof pk !== 'object') return null;
    const spId = Number(pk.speciesId ?? pk.pokeId ?? 0) || 0;
    const esp = lookupSpeciesFromCatalog(speciesCatalog, spId);
    if (!esp || !Object.values(basesComRefino(esp)).every((stat) => Number.isFinite(stat) && stat > 0)) return null;
    const power = poderNoGinasio(pk, esp);
    return Number.isFinite(power) ? power : null;
}

/**
 * Calcula a taxa efetiva de venda no mercado: em Orbs por faixa de preco para Pokemon (13% / 10% / 7.5%),
 * 15% em Orbs para itens e 15% em gold.
 * @param {number} price Preco unitario/total da venda.
 * @param {'gold'|'orb'} [moeda='gold'] Moeda do anuncio.
 * @param {'pokemon'|'item'} [tipo='pokemon'] Tipo do anuncio.
 * @returns {number} Aliquota decimal (ex.: 0.15, 0.13, 0.10, 0.075).
 */
export function getMarketFeeRate(price, moeda = 'gold', tipo = 'pokemon') {
    const p = Number(price);
    if (moeda === 'orb' && Number.isFinite(p) && p > 0) {
        if (typeof taxaOrbDaVenda === 'function') {
            const feeOrbs = Number(taxaOrbDaVenda(p, tipo));
            if (Number.isFinite(feeOrbs) && feeOrbs >= 0) {
                return feeOrbs / p;
            }
        }
        return 0.15;
    }
    return TAXA_GOLD_MERCADO;
}

/**
 * Resolve o local atual de um Pokémon no formato oficial do PokeIdle.
 * @param {object|null} pk Objeto do Pokémon em state.pokemons.
 * @param {object|null} [state] Estado do jogador contendo automation.pokemonTravado.
 * @returns {'equipe'|'colecao'|'depot'} Localização do Pokémon.
 */
export function getPokemonLocation(pk, state = null) {
    if (!pk || typeof pk !== 'object') return 'depot';
    if (pk.slot != null) return 'equipe';
    return lockedIdSet(state?.automation?.pokemonTravado).has(Number(pk.id)) ? 'colecao' : 'depot';
}

// A lista de travados chega inteira do jogo: um Set por lista, refeito se ela mudar de tamanho.
const lockedSets = new WeakMap();
const NO_LOCKED = new Set();
function lockedIdSet(list) {
    if (!Array.isArray(list)) return NO_LOCKED;
    const hit = lockedSets.get(list);
    if (hit && hit.size === list.length) return hit.ids;
    const ids = new Set(list.map(Number));
    lockedSets.set(list, { size: list.length, ids });
    return ids;
}

/**
 * Lista as casas ativas e disponíveis para treino (não anunciadas e em uso).
 * @param {object|null} state Estado atual do jogador.
 * @returns {Array<object>} Casas em uso.
 */
export function getActiveHouses(state = null) {
    const list = state?.casa?.lista;
    if (!Array.isArray(list)) return [];
    return list.filter((c) => c && !c.anunciada && c.emUso !== false);
}

function getHouseSlots(casa, state) {
    const postos = Array.isArray(casa?.postos) ? casa.postos : null;
    const share = state?.xpShare;
    const currentSlots = casa?.id != null && share?.casaId != null && String(share.casaId) === String(casa.id) && Array.isArray(share.slots)
        ? share.slots
        : null;
    const slots = postos ?? currentSlots;
    if (slots) return slots.map((entry) => (entry && typeof entry === 'object' ? entry.id : entry) ?? null);
    const cap = Math.max(0, Number(casa?.slots ?? casa?.postosQtd ?? 0) || 0);
    return Array.from({ length: cap }, () => null);
}

export function getHousePokemonIds(state, houses = getActiveHouses(state)) {
    return new Set(houses
        .flatMap((casa) => getHouseSlots(casa, state))
        .filter((id) => id != null)
        .map(String));
}

function trainerLevel(pk) {
    return Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1);
}

/**
 * Monta os itens "automaticos" do treino: Pokemon que estao na Colecao e ainda nao bateram a meta.
 * Entram depois da fila manual, sem ocupar o teto de 40 itens da fila.
 * @param {object} params Contexto com pokemons, state, config, manualIds (Set) e speciesCatalog.
 * @returns {Array<object>} Itens no formato da fila, com auto: true.
 */
function resolveAutoCollectionTarget(pk, config = {}) {
    const defaultTarget = Math.max(2, Math.min(10000, Math.floor(Number(config?.trainerAutoTarget || 200) || 200)));
    const skip = new Set((Array.isArray(config?.trainerAutoSkip) ? config.trainerAutoSkip : []).map(String));
    const idStr = pk?.id != null ? String(pk.id) : '';
    if (!idStr || skip.has(idStr) || pk?.anunciado || pk?.ehTeste) {
        return { targetLevel: defaultTarget, skipped: true };
    }
    const speciesId = pk.speciesId ?? pk.pokeId ?? null;
    let targetLevel = defaultTarget;
    for (const r of Array.isArray(config?.trainerAutoRules) ? config.trainerAutoRules : []) {
        const sp = Number(r?.speciesId);
        const lv = Math.floor(Number(r?.targetLevel));
        if (Number.isFinite(sp) && Number.isFinite(lv) && lv >= 2 && sp === Number(speciesId)) {
            targetLevel = Math.min(10000, lv);
            break;
        }
    }
    return { targetLevel, skipped: false };
}

export function collectAutoCollectionQueue({ pokemons = [], state = null, config = {}, manualIds = new Set(), speciesCatalog = null } = {}) {
    if (config?.trainerAutoCollection !== true) return [];
    const minNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
    const travadosSet = new Set(
        (Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(Number),
    );
    const activeId = state?.activeId ?? state?.activePokemonId;
    const activeIdStr = activeId != null ? String(activeId) : null;
    const out = [];
    for (const pk of pokemons) {
        if (!pk || pk.id == null) continue;
        const idStr = String(pk.id);
        if (idStr === activeIdStr) continue;
        if (manualIds.has(idStr)) continue;
        if (!travadosSet.has(Number(pk.id))) continue;
        const { targetLevel, skipped } = resolveAutoCollectionTarget(pk, config);
        if (skipped) continue;
        const speciesId = pk.speciesId ?? pk.pokeId ?? null;
        const level = Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1);
        if (level >= targetLevel) continue;
        const nota = resolveTrainerNota(pk, speciesCatalog);
        if (minNota > 0 && (nota == null || nota < minNota)) continue;
        out.push({ pokemonId: pk.id, speciesId, targetLevel, auto: true, _nota: nota ?? 0, _level: level });
    }
    out.sort((a, b) => (b._nota - a._nota) || (b._level - a._level) || (Number(a.pokemonId) - Number(b.pokemonId)));
    return out.slice(0, AUTO_COLLECTION_MAX).map(({ _nota, _level, ...item }) => item);
}

/**
 * Avalia o plano de treino automático para Exp. Share (70050) e Casas de XP.
 * Sempre retorna resumo completo para a HUD; só gera ações quando config.trainerEnabled === true.
 * @param {object} params Contexto contendo state, config, tracker, nowMs e catalog.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, summary: object }}
 */
function pruneTimestampRecord(obj, nowMs, maxAgeMs, maxKeys = 200) {
    if (!obj || typeof obj !== 'object') return;
    const keys = Object.keys(obj);
    if (keys.length <= maxKeys) return;
    for (const k of keys) {
        if (nowMs - (Number(obj[k]) || 0) > maxAgeMs) delete obj[k];
    }
    const remaining = Object.keys(obj);
    if (remaining.length > maxKeys) {
        remaining.sort((a, b) => (Number(obj[a]) || 0) - (Number(obj[b]) || 0));
        const dropCount = remaining.length - maxKeys;
        for (let i = 0; i < dropCount; i++) delete obj[remaining[i]];
    }
}

export function evaluateTrainerPlan({
    state = null,
    config = {},
    tracker = {},
    nowMs = Date.now(),
    catalog = {},
    speciesCatalog = null,
    humanPace = null,
} = {}) {
    tracker.houseSlotAt ??= {};
    tracker.houseSlotNextAt ??= {};
    pruneTimestampRecord(tracker.houseSlotAt, nowMs, 600_000);
    pruneTimestampRecord(tracker.houseSlotNextAt, nowMs, 600_000);

    const actions = [];
    const logs = [];
    const pokemons = Array.isArray(state?.pokemons) ? state.pokemons : [];
    const byId = new Map();
    for (const pk of pokemons) {
        if (pk && pk.id != null) byId.set(String(pk.id), pk);
    }

    const expShareBag = Math.max(
        0,
        Number(state?.items?.[XP_SHARE_HELD_ID] ?? state?.items?.[String(XP_SHARE_HELD_ID)] ?? 0) || 0
    );
    const equippedExpShare = pokemons.filter((p) => Number(p?.heldItemId) === XP_SHARE_HELD_ID);
    const houses = getActiveHouses(state);

    const houseSlots = [];
    const inHouseIds = new Set();
    const houseByPokemonId = new Map();
    for (const casa of houses) {
        const rawRar = String(casa?.rar ?? casa?.raridade ?? casa?.rarity ?? '').trim().toLowerCase();
        const casaRarity = Object.hasOwn(HOUSE_RARITY_ALIAS, rawRar) ? HOUSE_RARITY_ALIAS[rawRar] : (rawRar || 'comum');
        const postos = getHouseSlots(casa, state);
        for (let slotIdx = 0; slotIdx < postos.length; slotIdx++) {
            const occupantId = postos[slotIdx];
            const occupantStr = occupantId != null ? String(occupantId) : null;
            if (occupantStr) {
                inHouseIds.add(occupantStr);
                houseByPokemonId.set(occupantStr, { casaId: casa.id, slot: slotIdx, rarity: casaRarity });
            }
            houseSlots.push({
                casaId: casa.id,
                rarity: casaRarity,
                slot: slotIdx,
                occupantId: occupantId ?? null,
            });
        }
    }

    const manualQueue = Array.isArray(config?.trainerQueue) ? config.trainerQueue : [];
    const manualIds = new Set(manualQueue.filter((q) => q && q.pokemonId != null).map((q) => String(q.pokemonId)));
    const rawQueue = [
        ...manualQueue,
        ...collectAutoCollectionQueue({ pokemons, state, config, manualIds, speciesCatalog }),
    ];
    const mode = config?.trainerMode === 'sequential' ? 'sequential' : 'step';
    const stepLevels = Math.max(5, Math.min(1000, Math.floor(Number(config?.trainerStepLevels || 50) || 50)));
    const activeId = state?.activeId ?? state?.activePokemonId;
    const activeIdStr = activeId != null ? String(activeId) : null;

    const queueItems = [];
    for (let idx = 0; idx < rawQueue.length; idx++) {
        const raw = rawQueue[idx];
        if (!raw || raw.pokemonId == null) continue;
        const idStr = String(raw.pokemonId);
        const pk = byId.get(idStr) || null;
        const speciesId = pk?.speciesId ?? pk?.pokeId ?? raw.speciesId ?? null;
        const resolvedName = pk?.apelido || pk?.nome || pk?.name || raw.name || (speciesId != null ? catalog?.pokemonNames?.[speciesId] : '') || `#${idStr}`;
        const level = pk ? Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1) : null;
        const targetLevel = Math.max(2, Math.min(10000, Math.floor(Number(raw.targetLevel || 200) || 200)));
        const hasExpShare = pk ? Number(pk.heldItemId) === XP_SHARE_HELD_ID : false;
        const houseSlot = houseByPokemonId.get(idStr) || null;
        const inHouse = Boolean(pk && inHouseIds.has(idStr));
        const isActive = Boolean(pk && activeIdStr === idStr);
        const done = pk ? level >= targetLevel : false;
        const location = pk ? getPokemonLocation(pk, state) : 'missing';
        const qi = pk ? trainerQualityInfo(pk, speciesCatalog) : { tier: 1, nota: null, isSpecial: false };
        const xpSharePct = inHouse
            ? (Number(CASA_XP_SHARE?.[houseSlot?.rarity]?.xpPct) || 25)
            : ((location === 'equipe' && !isActive ? TEAM_PASSIVE_XP_SHARE_PCT : 0) + (hasExpShare ? HELD_XP_SHARE_PCT : 0));

        queueItems.push({
            order: idx,
            auto: raw.auto === true,
            pokemonId: pk ? pk.id : raw.pokemonId,
            idStr,
            name: resolvedName,
            speciesId,
            shiny: Boolean(pk?.shiny),
            level,
            targetLevel,
            location,
            nota: qi.nota,
            qualityTier: qi.tier,
            hasExpShare,
            inHouse,
            houseSlot,
            xpSharePct,
            isActive,
            done,
            missing: !pk,
            eligible: Boolean(pk && !pk.anunciado && !pk.ehTeste && location !== 'depot' && !isActive && !done),
            stepGoal: targetLevel,
        });
    }

    const queueById = new Map(queueItems.map((q) => [q.idStr, q]));
    const pendingEligible = queueItems.filter((q) => q.eligible);

    let currentStepCeiling = null;
    if (mode === 'step' && pendingEligible.length > 0) {
        const minLvl = Math.min(...pendingEligible.map((q) => q.level));
        currentStepCeiling = (Math.floor(minLvl / stepLevels) + 1) * stepLevels;
        for (const q of pendingEligible) {
            q.stepGoal = Math.min(q.targetLevel, currentStepCeiling);
        }
    }

    const prioritizedPending = [...pendingEligible].sort((a, b) => {
        if (mode === 'step') {
            const aBehind = a.level < a.stepGoal ? 0 : 1;
            const bBehind = b.level < b.stepGoal ? 0 : 1;
            if (aBehind !== bBehind) return aBehind - bBehind;
        }
        return a.order - b.order;
    });

    const assignFreeHouseIds = new Set();
    if (config?.trainerEnabled === true && state) {
        // 1) Alocacao nas Casas (somente Equipe e Colecao, sem Exp. Share Held)
        if (config?.trainerUseHouses !== false && houseSlots.length > 0 && !gameOwns(state, 'casa', nowMs)) {
            const byHouseXp = (a, b) => (CASA_XP_SHARE[b.rarity]?.xpPct ?? 25) - (CASA_XP_SHARE[a.rarity]?.xpPct ?? 25);
            const houseEligible = () =>
                prioritizedPending.filter(
                    (q) => q.location !== 'depot' && !q.hasExpShare && !q.inHouse && !assignFreeHouseIds.has(q.idStr)
                );

            for (const slotInfo of [...houseSlots].sort(byHouseXp)) {
                const slotKey = `${slotInfo.casaId}:${slotInfo.slot}`;
                if (!cooldownReady(nowMs, tracker.houseSlotAt[slotKey], tracker.houseSlotNextAt[slotKey], HOUSE_SWAP_COOLDOWN_MS)) continue;

                const occStr = slotInfo.occupantId != null ? String(slotInfo.occupantId) : null;
                if (occStr != null) {
                    let occQueue = queueById.get(occStr);
                    if (!occQueue && config?.trainerAutoCollection === true) {
                        const occPk = byId.get(occStr) || null;
                        const isTravado = occPk && (Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).some((id) => Number(id) === Number(occPk.id));
                        if (isTravado) {
                            const { targetLevel, skipped } = resolveAutoCollectionTarget(occPk, config);
                            const occLevel = Math.max(1, Number(occPk.level ?? occPk.nivel ?? 1) || 1);
                            const occActiveId = state?.activeId ?? state?.activePokemonId;
                            const occActive = occActiveId != null && String(occActiveId) === occStr;
                            const minNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
                            const occNota = resolveTrainerNota(occPk, speciesCatalog);
                            const belowMinNota = minNota > 0 && (occNota == null || occNota < minNota);
                            const stepGoal = currentStepCeiling != null ? Math.min(targetLevel, currentStepCeiling) : targetLevel;
                            occQueue = {
                                name: trainerPokemonLabel(occPk, catalog),
                                level: occLevel,
                                targetLevel,
                                isActive: occActive,
                                done: skipped || belowMinNota || occLevel >= targetLevel,
                                stepGoal,
                            };
                        }
                    }
                    // Nunca remove Pokemon que nao pertence a fila gerenciada
                    if (!occQueue) continue;

                    const behindCandidates = houseEligible().filter((q) => mode !== 'step' || q.level < q.stepGoal);
                    const hitStep = mode === 'step' && occQueue.level >= occQueue.stepGoal && behindCandidates.length > 0;
                    const replacement = behindCandidates[0] || houseEligible()[0] || null;
                    const shouldVacate = occQueue.isActive || ((occQueue.done || hitStep) && replacement != null);
                    if (!shouldVacate) continue;

                    tracker.houseSlotAt[slotKey] = nowMs;
                    tracker.houseSlotNextAt[slotKey] = nextCooldownAt(nowMs, HOUSE_SWAP_COOLDOWN_MS, humanPace, { minExtra: 0.1, maxExtra: 1.2 });
                    actions.push({
                        t: 'xpshare.escolher',
                        casaId: slotInfo.casaId,
                        slot: slotInfo.slot,
                        pokemonId: replacement ? replacement.pokemonId : null,
                    });
                    if (replacement) {
                        assignFreeHouseIds.add(replacement.idStr);
                        replacement.inHouse = true;
                        logs.push({
                            kind: 'ok',
                            text: `Treinador: Casa #${slotInfo.casaId} trocou ${occQueue.name} (Nv ${occQueue.level}) por ${replacement.name} (Nv ${replacement.level} -> alvo Nv ${replacement.targetLevel}).`,
                        });
                    } else {
                        logs.push({
                            kind: 'ok',
                            text: `Treinador: ${occQueue.name} atingiu Nv ${occQueue.level}, liberando posto na Casa #${slotInfo.casaId}.`,
                        });
                    }
                    occQueue.inHouse = false;
                } else {
                    const candidate = houseEligible()[0] || null;
                    if (!candidate) continue;
                    tracker.houseSlotAt[slotKey] = nowMs;
                    tracker.houseSlotNextAt[slotKey] = nextCooldownAt(nowMs, HOUSE_SWAP_COOLDOWN_MS, humanPace, { minExtra: 0.1, maxExtra: 1.2 });
                    assignFreeHouseIds.add(candidate.idStr);
                    candidate.inHouse = true;
                    actions.push({
                        t: 'xpshare.escolher',
                        casaId: slotInfo.casaId,
                        slot: slotInfo.slot,
                        pokemonId: candidate.pokemonId,
                    });
                    logs.push({
                        kind: 'ok',
                        text: `Treinador: ${candidate.name} entrou na Casa #${slotInfo.casaId} (Nv ${candidate.level} -> alvo Nv ${candidate.targetLevel}).`,
                    });
                }
            }
        }

        // 2) Alocacao de Exp. Share (70050) com cooldown oficial de 60s
        const expShareReady = cooldownReady(nowMs, tracker.lastExpShareAt, tracker.nextExpShareAt, XP_SHARE_HELD_COOLDOWN_MS);
        if (config?.trainerUseExpShare !== false && expShareReady && !gameOwns(state, 'expShare', nowMs)) {
            const byExpPref = (a, b) =>
                ((a.qualityTier ?? 1) - (b.qualityTier ?? 1))
                || (a.order - b.order);
            const expEligible = prioritizedPending
                .filter((q) => !q.hasExpShare && !q.inHouse && !assignFreeHouseIds.has(q.idStr))
                .sort(byExpPref);
            const behindExpEligible = expEligible.filter((q) => mode !== 'step' || q.level < q.stepGoal);

            let swappedOrRemoved = false;
            for (const pk of equippedExpShare) {
                const pkStr = String(pk.id);
                let q = queueById.get(pkStr);
                if (!q && config?.trainerAutoCollection === true) {
                    const isTravado = (Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).some((id) => Number(id) === Number(pk.id));
                    if (isTravado) {
                        const { targetLevel, skipped } = resolveAutoCollectionTarget(pk, config);
                        const pkLevel = Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1);
                        const pkActiveId = state?.activeId ?? state?.activePokemonId;
                        const pkActive = pkActiveId != null && String(pkActiveId) === pkStr;
                        const minNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
                        const pkNota = resolveTrainerNota(pk, speciesCatalog);
                        const belowMinNota = minNota > 0 && (pkNota == null || pkNota < minNota);
                        const stepGoal = currentStepCeiling != null ? Math.min(targetLevel, currentStepCeiling) : targetLevel;
                        q = {
                            name: trainerPokemonLabel(pk, catalog),
                            level: pkLevel,
                            targetLevel,
                            isActive: pkActive,
                            done: skipped || belowMinNota || pkLevel >= targetLevel,
                            stepGoal,
                        };
                    }
                }
                if (!q) continue;
                const hitStepWait = mode === 'step' && q.level >= q.stepGoal && expShareBag === 0 && behindExpEligible.length > 0;
                if (q.isActive || ((q.done || hitStepWait) && expEligible.length > 0)) {
                    tracker.lastExpShareAt = nowMs;
                    tracker.nextExpShareAt = nextCooldownAt(nowMs, XP_SHARE_HELD_COOLDOWN_MS, humanPace, { minExtra: 0.035, maxExtra: 0.46 });
                    actions.push({ t: 'xpshareheld.remover', pokemonId: pk.id });
                    logs.push({
                        kind: 'ok',
                        text: q.done
                            ? `Treinador: ${q.name} atingiu o alvo Nv ${q.targetLevel}, removendo Exp. Share.`
                            : `Treinador: ${q.name} concluiu o degrau Nv ${q.level}, removendo Exp. Share para revezamento.`,
                    });
                    swappedOrRemoved = true;
                    break;
                }
            }

            if (!swappedOrRemoved && expShareBag >= 1 && expEligible.length > 0) {
                const next = behindExpEligible[0] || expEligible[0];
                tracker.lastExpShareAt = nowMs;
                tracker.nextExpShareAt = nextCooldownAt(nowMs, XP_SHARE_HELD_COOLDOWN_MS, humanPace, { minExtra: 0.035, maxExtra: 0.46 });
                actions.push({ t: 'xpshareheld.equipar', pokemonId: next.pokemonId });
                logs.push({
                    kind: 'ok',
                    text: `Treinador: Exp. Share equipado em ${next.name} (Nv ${next.level} -> alvo Nv ${next.targetLevel}).`,
                });
            }
        }
    }

    const totalHouseSlots = houseSlots.length;
    const occupiedHouseSlots = houseSlots.filter((s) => s.occupantId != null).length;
    const summary = {
        enabled: Boolean(config?.trainerEnabled),
        mode,
        stepLevels,
        currentStepCeiling,
        expShareBag,
        expShareEquipped: equippedExpShare.length,
        expShareTotal: expShareBag + equippedExpShare.length,
        houseCount: houses.length,
        houseSlotsTotal: totalHouseSlots,
        houseSlotsOccupied: occupiedHouseSlots,
        pendingCount: pendingEligible.length,
        doneCount: queueItems.filter((q) => q.done).length,
        nextExpShare: prioritizedPending.find((q) => !q.hasExpShare && !q.inHouse)?.name ?? null,
        queue: queueItems,
    };

    return { actions, logs, summary };
}

/** Equipe inteira de pé e com a vida cheia. Vida desconhecida conta como precisando de cura. */
export function teamFullyHealed(state) {
    const team = (Array.isArray(state?.pokemons) ? state.pokemons : []).filter((p) => p && p.slot != null);
    return team.length > 0 && team.every((p) => p.morto !== true && Number(p.maxHp) > 0 && Number(p.hp) >= Number(p.maxHp));
}

function trainerPokemonLabel(pk, catalog = {}) {
    if (!pk) return '#?';
    const spId = pk.speciesId ?? pk.pokeId ?? null;
    return String(pk.apelido || pk.nome || pk.name || (spId != null ? catalog?.pokemonNames?.[spId] : '') || `#${pk.id}`);
}

/**
 * Rotaciona automaticamente os ate 4 slots reservas da Equipe (5% XP passivo gratis; 10% com Exp. Share),
 * puxando da fila ou da Colecao (travados): vai ao Centro/Depot, remove quem ja bateu a meta,
 * preenche os slots livres, cura (se alguém precisar) e retorna para a hunt anterior. Nunca toca no Pokemon ativo (`activeId`).
 * `pendingMoves`: quantas trocas (`team.move`/`colecao.mover`) ainda esperam a vez de sair. Enquanto houver alguma, a conta
 * fica no Centro: curar ou voltar antes faria a troca chegar fora dele.
 * @param {object} [params]
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, pending: boolean }}
 */
export function evaluateTrainerTeamRotation({
    state = null,
    config = {},
    tracker = {},
    nowMs = Date.now(),
    catalog = {},
    speciesCatalog = null,
    normalEvolutionNota = () => null,
    combatLockMs = 0,
    hasCatchPriority = false,
    manualCenter = false,
    towerPendingEntry = false,
    lastHuntSlug = null,
    humanPace = null,
    pendingMoves = 0,
} = {}) {
    if (!state || config?.trainerEnabled !== true || config?.trainerUseTeamSlots !== true) {
        tracker.trainerTeamSwapPending = null;
        tracker.teamPreview = null;
        return { actions: [], logs: [], pending: false };
    }

    if (
        state.torre ||
        towerPendingEntry ||
        tracker?.towerPendingEntry ||
        state.boss?.arena ||
        state.safari?.dentro ||
        state.casa?.dentro ||
        Number(state.mistico?.prazo || 0) > nowMs
    ) {
        return { actions: [], logs: [], pending: Boolean(tracker?.trainerTeamSwapPending) };
    }

    let movesWaiting = state.noCentro === true && Number(pendingMoves) > 0;
    if (tracker.trainerTeamSwapPending) {
        const swap = tracker.trainerTeamSwapPending;
        if (swap.queuedAt != null) swap.queuedMs = Number(swap.queuedMs || 0) + Math.max(0, nowMs - swap.queuedAt);
        if (Number(swap.queuedMs || 0) >= TEAM_SWAP_QUEUE_GRACE_MS) {
            swap.queuedMs = TEAM_SWAP_QUEUE_GRACE_MS;
            movesWaiting = false;
        }
        swap.queuedAt = movesWaiting ? nowMs : null;
        const elapsedPending = nowMs - Number(swap.requestedAt || 0) - Number(swap.queuedMs || 0);
        const timeoutLimit = state.noCentro === true ? 120_000 : 60_000;
        if (elapsedPending > timeoutLimit) {
            // No Centro, largar o pedido recomeçaria a mesma troca sem fim: desiste dela e volta para a hunt.
            tracker.trainerTeamSwapPending = state.noCentro === true && !tracker.trainerTeamSwapPending.gaveUp
                ? { ...tracker.trainerTeamSwapPending, requestedAt: nowMs, queuedMs: 0, queuedAt: null, gaveUp: true }
                : null;
        }
    }

    const pokemons = Array.isArray(state.pokemons) ? state.pokemons : [];
    const activeIdRaw = state.activeId ?? state.activePokemonId;
    const activeId = activeIdRaw != null ? String(activeIdRaw) : null;
    const activePk = activeId != null
        ? pokemons.find((p) => p && p.id != null && p.slot != null && String(p.id) === activeId) || null
        : null;
    if (!activePk) {
        tracker.teamPreview = null;
        return { actions: [], logs: [], pending: Boolean(tracker?.trainerTeamSwapPending) };
    }

    const byId = new Map();
    for (const pk of pokemons) {
        if (pk && pk.id != null) byId.set(String(pk.id), pk);
    }

    const inHouseIds = getHousePokemonIds(state);

    const travadosSet = new Set(
        (Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(Number),
    );
    const manualQueue = Array.isArray(config?.trainerQueue) ? config.trainerQueue : [];
    const manualIds = new Set(manualQueue.map((item) => String(item?.pokemonId)));
    const autoQueue = collectAutoCollectionQueue({ pokemons, state, config, manualIds, speciesCatalog });
    const rawQueue = autoQueue.length > 0 ? [...manualQueue, ...autoQueue] : manualQueue;
    const mode = config?.trainerMode === 'sequential' ? 'sequential' : 'step';
    const stepLevels = Math.max(5, Math.min(1000, Math.floor(Number(config?.trainerStepLevels || 50) || 50)));
    const teamTargetLv = Math.max(2, Math.min(10000, Math.floor(Number(config?.trainerTeamTargetLevel || 200) || 200)));

    const queueEntries = [];
    const queuedIdSet = new Set();
    for (let idx = 0; idx < rawQueue.length; idx++) {
        const raw = rawQueue[idx];
        if (!raw || raw.pokemonId == null) continue;
        const idStr = String(raw.pokemonId);
        queuedIdSet.add(idStr);
        const pk = byId.get(idStr) || null;
        if (!pk || pk.anunciado || pk.ehTeste || idStr === activeId || inHouseIds.has(idStr)) continue;
        if (pk.slot == null && !travadosSet.has(Number(pk.id))) continue;
        const level = trainerLevel(pk);
        const targetLevel = Math.max(2, Math.min(10000, Math.floor(Number(raw.targetLevel || 200) || 200)));
        const done = level >= targetLevel;
        queueEntries.push({
            order: idx,
            pokemonId: pk.id,
            idStr,
            name: trainerPokemonLabel(pk, catalog),
            level,
            targetLevel,
            stepGoal: targetLevel,
            done,
            pk,
        });
    }

    const pendingQueue = queueEntries.filter((q) => !q.done);
    if (mode === 'step' && pendingQueue.length > 0) {
        const minLvl = Math.min(...pendingQueue.map((q) => q.level));
        const ceiling = (Math.floor(minLvl / stepLevels) + 1) * stepLevels;
        for (const q of pendingQueue) {
            q.stepGoal = Math.min(q.targetLevel, ceiling);
        }
    }

    const behindQueueExists = pendingQueue.some((q) => q.level < q.stepGoal);
    const activeQueueEntries = mode === 'step' && behindQueueExists
        ? pendingQueue.filter((q) => q.level < q.stepGoal)
        : pendingQueue;
    const queueById = new Map(queueEntries.map((q) => [q.idStr, q]));

    const prioritizedQueue = [...activeQueueEntries].sort((a, b) => a.order - b.order);

    const qualCache = new Map();
    const qualOf = (pk) => {
        const k = String(pk?.id ?? '');
        if (qualCache.has(k)) return qualCache.get(k);
        const info = trainerQualityInfo(pk, speciesCatalog);
        qualCache.set(k, info);
        return info;
    };
    const valuable = (pk) => {
        const nota = qualOf(pk).nota;
        return (nota ?? -1) >= TRAINER_PREFERRED_MIN_NOTA
            || motivosEspecial(pk).some((reason) => ['shiny', 'lendario', 'p5', 'mega'].includes(reason))
            || (normalEvolutionNota(pk) ?? -1) >= TRAINER_PREFERRED_MIN_NOTA;
    };
    const shouldReturnToDepot = (pk) => {
        const queued = queueById.get(String(pk.id));
        if (queued && !queued.done) return false;
        const { nota } = qualOf(pk);
        if (nota == null || nota >= TRAINER_PREFERRED_MIN_NOTA - 1e-9) return false;
        if (Number(pk?.potencia) >= 4) return false;
        if (Number(pk?.heldItemId) > 0) return false;
        if (motivosEspecial(pk).some((reason) => reason !== 'nivel > 100')) return false;
        const potential = normalEvolutionNota(pk);
        return Number.isFinite(potential) && potential < TRAINER_PREFERRED_MIN_NOTA - 1e-9;
    };
    const byNota = (a, b) => (qualOf(b).nota ?? -1) - (qualOf(a).nota ?? -1);
    const byFarmRank = (a, b) => byNota(a, b) || (trainerLevel(b) - trainerLevel(a));

    const preferredCollectionPool = [];
    if (config.trainerTeamPullCollection === true && config.trainerAutoCollection !== true) {
        for (const pk of pokemons) {
            if (!pk || pk.id == null || pk.anunciado || pk.ehTeste) continue;
            const idStr = String(pk.id);
            if (idStr === activeId || inHouseIds.has(idStr) || queuedIdSet.has(idStr)) continue;
            if (!travadosSet.has(Number(pk.id))) continue;
            const level = trainerLevel(pk);
            if (level >= teamTargetLv) continue;
            if (qualOf(pk).nota != null && !valuable(pk)) continue;
            preferredCollectionPool.push({
                pokemonId: pk.id,
                idStr,
                name: trainerPokemonLabel(pk, catalog),
                level,
                targetLevel: teamTargetLv,
                pk,
            });
        }
        preferredCollectionPool.sort((a, b) =>
            byNota(a.pk, b.pk)
            || (a.level - b.level)
            || (Number(a.pokemonId) - Number(b.pokemonId)));
    }

    const pendingPool = [...prioritizedQueue, ...preferredCollectionPool];
    const pendingDesiredIds = new Set(pendingPool.slice(0, MAX_TEAM_SLOTS - 1).map((c) => c.idStr));

    const reserveTeam = pokemons
        .filter((p) => p && p.id != null && p.slot != null && String(p.id) !== activeId)
        .sort((a, b) => Number(a.slot) - Number(b.slot));
    const reserveIdSet = new Set(reserveTeam.map((p) => String(p.id)));

    const offTeamPending = pendingPool.filter(
        (c) => pendingDesiredIds.has(c.idStr) && !reserveIdSet.has(c.idStr),
    );

    // Completa a equipe de farm com os melhores da Colecao disponiveis.
    const offTeamFallback = [];
    const seenFallback = new Set();
    for (const pk of pokemons) {
        if (!pk || pk.id == null || pk.anunciado || pk.ehTeste) continue;
        const idStr = String(pk.id);
        if (idStr === activeId || inHouseIds.has(idStr) || pendingDesiredIds.has(idStr) || reserveIdSet.has(idStr)) continue;
        if (seenFallback.has(idStr)) continue;
        const inQueue = queuedIdSet.has(idStr);
        const inCol = travadosSet.has(Number(pk.id));
        if (!inCol || (!inQueue && config.trainerTeamPullCollection !== true)) continue;
        if (config.trainerAutoCollection === true && !inQueue) {
            const { skipped } = resolveAutoCollectionTarget(pk, config);
            if (skipped) continue;
            const autoMinNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
            const pkNota = qualOf(pk).nota;
            if (autoMinNota > 0 && (pkNota == null || pkNota < autoMinNota)) continue;
        }
        if (shouldReturnToDepot(pk)) continue;
        if (!inQueue && qualOf(pk).nota != null && !valuable(pk)) continue;
        seenFallback.add(idStr);
        offTeamFallback.push({
            pokemonId: pk.id,
            idStr,
            name: trainerPokemonLabel(pk, catalog),
            level: trainerLevel(pk),
            pk,
        });
    }
    offTeamFallback.sort((a, b) => byFarmRank(a.pk, b.pk));

    const describeReserve = (pk) => ({ id: pk.id, name: trainerPokemonLabel(pk, catalog), level: trainerLevel(pk) });
    const pendingById = new Map(pendingPool.map((candidate) => [candidate.idStr, candidate]));
    const training = reserveTeam.flatMap((pk) => {
        const candidate = pendingById.get(String(pk.id));
        return candidate ? [{ ...describeReserve(pk), targetLevel: candidate.targetLevel }] : [];
    });
    tracker.teamPreview = {
        training,
        farmReserves: training.length ? [...reserveTeam, ...offTeamFallback.map(({ pk }) => pk)]
            .sort(byFarmRank).slice(0, MAX_TEAM_SLOTS - 1).map(describeReserve) : [],
    };

    const keptReserves = [];
    const inHouseReserves = [];
    const finishedManagedReserves = [];
    const displaceableReserves = [];
    const otherReserves = [];

    for (const pk of reserveTeam) {
        const idStr = String(pk.id);
        const lv = trainerLevel(pk);
        const holdingXpShare = Number(pk.heldItemId) === XP_SHARE_HELD_ID;
        const qEntry = queueById.get(idStr);
        if (inHouseIds.has(idStr)) {
            // Só libera a vaga se o Pokémon continuar elegível para a Casa pela Coleção.
            if (travadosSet.has(Number(pk.id))) inHouseReserves.push(pk);
            else keptReserves.push(pk);
            continue;
        }
        if (qEntry) {
            const hitStep = mode === 'step' && behindQueueExists && lv >= qEntry.stepGoal;
            if (qEntry.done || hitStep) {
                finishedManagedReserves.push(pk);
            } else if (pendingDesiredIds.has(idStr) || holdingXpShare) {
                keptReserves.push(pk);
            } else {
                displaceableReserves.push(pk);
            }
            continue;
        }
        if (pendingDesiredIds.has(idStr)) {
            keptReserves.push(pk);
            continue;
        }
        if (config.trainerAutoCollection === true && travadosSet.has(Number(pk.id))) {
            const { targetLevel, skipped } = resolveAutoCollectionTarget(pk, config);
            const autoMinNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
            const pkNota = qualOf(pk).nota;
            const belowMinNota = autoMinNota > 0 && (pkNota == null || pkNota < autoMinNota);
            if (skipped || belowMinNota || lv >= targetLevel) {
                finishedManagedReserves.push(pk);
                continue;
            }
        }
        if (config.trainerTeamPullCollection === true && travadosSet.has(Number(pk.id)) && lv < teamTargetLv) {
            if (holdingXpShare) keptReserves.push(pk);
            else if (qualOf(pk).nota != null && !valuable(pk)) finishedManagedReserves.push(pk);
            else displaceableReserves.push(pk);
            continue;
        }
        if (config.trainerTeamPullCollection === true && travadosSet.has(Number(pk.id)) && lv >= teamTargetLv) {
            finishedManagedReserves.push(pk);
            continue;
        }
        if (holdingXpShare) keptReserves.push(pk);
        else otherReserves.push(pk);
    }

    const byWeakestFirst = (a, b) => byFarmRank(b, a);
    if (tracker.colecaoLockAttempts && typeof tracker.colecaoLockAttempts === 'object') {
        for (const [k, info] of Object.entries(tracker.colecaoLockAttempts)) {
            const at = Number(info?.at || 0);
            const confirmed = travadosSet.has(Number(k)) === (info?.para !== 'depot');
            if (confirmed || (at > 0 && nowMs - at >= 300_000)) {
                delete tracker.colecaoLockAttempts[k];
            }
        }
    }
    const colFreeSlots = Math.max(0, TETO_COLECAO - travadosSet.size);
    const lockAttempts = tracker.colecaoLockAttempts && typeof tracker.colecaoLockAttempts === 'object'
        ? tracker.colecaoLockAttempts
        : {};
    const needsCollectionProtect = (p) =>
        config.trainerTeamPullCollection === true && !travadosSet.has(Number(p.id)) && valuable(p);
    const needsDepotUnlock = (p) => !inHouseIds.has(String(p.id))
        && travadosSet.has(Number(p.id)) && shouldReturnToDepot(p);
    const canRemove = (p) => {
        if (needsCollectionProtect(p)) return colFreeSlots > 0 && Number(lockAttempts[String(p.id)]?.count || 0) < 2;
        if (needsDepotUnlock(p)) return Number(lockAttempts[String(p.id)]?.count || 0) < 2;
        return config.trainerTeamPullCollection !== true || travadosSet.has(Number(p.id)) || qualOf(p).nota != null;
    };
    const nonPendingEvictable = [...finishedManagedReserves, ...otherReserves].filter(canRemove).sort(byWeakestFirst);
    const upgradeableReserves = config.trainerTeamPullCollection === true
        ? nonPendingEvictable
        : finishedManagedReserves.filter(canRemove).sort(byWeakestFirst);

    const freeSlots = [0, 1, 2, 3, 4].filter(
        (s) => s !== Number(activePk.slot) && !reserveTeam.some((p) => Number(p.slot) === s),
    );

    const toRemove = [];
    const toAdd = [];

    if (offTeamPending.length > 0) {
        // Prioridade 1: so remove alguem da equipe se nao houver vaga livre suficiente entre as 5 posicoes.
        // Evita remover um reserva forte concluido antes de um reserva mais fraco fora da Colecao.
        const maxReservable = Math.max(0, (MAX_TEAM_SLOTS - 1) - keptReserves.length);
        const neededRemovals = Math.max(0, Math.min(offTeamPending.length, maxReservable) - freeSlots.length);
        if (neededRemovals > 0) {
            const evictable = [
                ...inHouseReserves.filter(canRemove),
                ...[...nonPendingEvictable, ...displaceableReserves.filter(canRemove)].sort(byWeakestFirst),
            ];
            toRemove.push(...evictable.slice(0, neededRemovals));
        }
        if (freeSlots.length > 0) {
            const addPending = offTeamPending.slice(0, freeSlots.length);
            toAdd.push(...addPending);
            const leftFree = freeSlots.length - toAdd.length;
            if (leftFree > 0 && offTeamFallback.length > 0) {
                toAdd.push(...offTeamFallback.slice(0, leftFree));
            }
        }
    } else if (freeSlots.length > 0) {
        // Sem pendentes abaixo da meta, mas ha vaga vazia na equipe de 5: preenche com os melhores da Colecao/fila.
        if (offTeamFallback.length > 0) {
            toAdd.push(...offTeamFallback.slice(0, freeSlots.length));
        }
    } else if (upgradeableReserves.length > 0 && offTeamFallback.length > 0) {
        // Na equipe de farm, nota decide a troca e nivel desempata.
        const pairs = Math.min(upgradeableReserves.length, offTeamFallback.length);
        for (let i = 0; i < pairs; i++) {
            const cur = upgradeableReserves[i];
            const cand = offTeamFallback[i];
            if (byFarmRank(cand.pk, cur) < 0) {
                toRemove.push(cur);
            } else {
                break;
            }
        }
    }

    const needsSwap = toRemove.length > 0 || toAdd.length > 0;
    const rotationReason = offTeamPending.length > 0
        ? 'há Pokémon da fila de treino ou da Coleção abaixo da meta'
        : 'completar a equipe de farm por nota, com nível como desempate';

    if (state.noCentro !== true) {
        if (!needsSwap) {
            tracker.trainerTeamSwapPending = null;
            return { actions: [], logs: [], pending: false };
        }
        if (combatLockMs > 0 || hasCatchPriority || !cooldownReady(nowMs, tracker.lastTeamRotationTripAt, tracker.nextTeamRotationTripAt, TEAM_ROTATION_COOLDOWN_MS)) {
            return { actions: [], logs: [], pending: false };
        }
        const returnHuntSlug = state.huntSlug || config.targetHuntSlug || tracker.lastHuntSlug || null;
        tracker.trainerTeamSwapPending = { returnHuntSlug, requestedAt: nowMs };
        tracker.lastTeamRotationTripAt = nowMs;
        tracker.nextTeamRotationTripAt = nextCooldownAt(nowMs, TEAM_ROTATION_COOLDOWN_MS, humanPace, { minExtra: 0.1, maxExtra: 0.8 });
        return {
            actions: [{ t: 'centro.ir' }],
            logs: [{ kind: 'ok', text: `Treinador: ida ao Centro solicitada · ${rotationReason}.` }],
            pending: true,
        };
    }

    if (movesWaiting) return { actions: [], logs: [], pending: true };

    if (manualCenter && !tracker.trainerTeamSwapPending) {
        return { actions: [], logs: [], pending: false };
    }

    if (!needsSwap && !tracker.trainerTeamSwapPending) {
        return { actions: [], logs: [], pending: false };
    }

    const lockReady = (p) => {
        const info = lockAttempts[String(p.id)];
        if (!info) return true;
        return cooldownReady(nowMs, info.at, info.nextAt, DEPOT_MOVE_RETRY_MS);
    };

    const gaveUp = tracker.trainerTeamSwapPending?.gaveUp === true;
    let blockedRemove = gaveUp;
    if (!gaveUp && toRemove.length > 0) {
        if (!cooldownReady(nowMs, tracker.lastTeamMoveSentAt, tracker.nextTeamMoveSentAt, TEAM_MOVE_COOLDOWN_MS)) {
            return { actions: [], logs: [], pending: true };
        }
        const toUnlock = toRemove.filter(needsDepotUnlock);
        if (toUnlock.length > 0) {
            const readyAll = toUnlock.filter(lockReady);
            if (!readyAll.length) return { actions: [], logs: [], pending: true };
            const ready = humanPace?.enabled ? readyAll.slice(0, 1) : readyAll;
            tracker.lastTeamMoveSentAt = nowMs;
            tracker.nextTeamMoveSentAt = nextCooldownAt(nowMs, TEAM_MOVE_COOLDOWN_MS, humanPace, { minExtra: 0.17, maxExtra: 1.58 });
            tracker.colecaoLockAttempts ??= {};
            for (const p of ready) {
                const key = String(p.id);
                tracker.colecaoLockAttempts[key] = {
                    count: (lockAttempts[key]?.count ?? 0) + 1,
                    at: nowMs,
                    nextAt: nextCooldownAt(nowMs, DEPOT_MOVE_RETRY_MS, humanPace, { minExtra: 0.1, maxExtra: 0.9 }),
                    para: 'depot',
                };
            }
            const names = ready.map((p) => trainerPokemonLabel(p, catalog)).join(', ');
            return {
                actions: ready.map((p) => ({ t: 'colecao.mover', pokemonId: p.id, para: 'depot' })),
                logs: [{ kind: 'ok', text: `Treinador: envio de ${names} ao Depósito solicitado · nota atual e evolução normal abaixo de 3,5.` }],
                pending: true,
            };
        }
        if (config.trainerTeamPullCollection === true) {
            const needLock = toRemove.filter((p) => needsCollectionProtect(p)).slice(0, colFreeSlots);
            if (needLock.length > 0) {
                const readyLockAll = needLock.filter(lockReady);
                if (!readyLockAll.length) return { actions: [], logs: [], pending: true };
                const readyLock = humanPace?.enabled ? readyLockAll.slice(0, 1) : readyLockAll;
                tracker.lastTeamMoveSentAt = nowMs;
                tracker.nextTeamMoveSentAt = nextCooldownAt(nowMs, TEAM_MOVE_COOLDOWN_MS, humanPace, { minExtra: 0.17, maxExtra: 1.58 });
                tracker.colecaoLockAttempts ??= {};
                for (const p of readyLock) {
                    const k = String(p.id);
                    tracker.colecaoLockAttempts[k] = {
                        count: Number(tracker.colecaoLockAttempts[k]?.count || 0) + 1,
                        at: nowMs,
                        nextAt: nextCooldownAt(nowMs, DEPOT_MOVE_RETRY_MS, humanPace, { minExtra: 0.1, maxExtra: 0.9 }),
                        para: 'colecao',
                    };
                }
                const lockNames = readyLock.map((p) => trainerPokemonLabel(p, catalog)).join(', ');
                return {
                    actions: readyLock.map((p) => ({ t: 'colecao.mover', pokemonId: p.id, para: 'colecao' })),
                    logs: [{ kind: 'ok', text: `Treinador: envio de ${lockNames} à Coleção solicitado · proteger a reserva antes de abrir vaga na equipe.` }],
                    pending: true,
                };
            }
        }
        const readyRemoveAll = config.trainerTeamPullCollection === true
            ? toRemove.filter((p) => !needsCollectionProtect(p))
            : toRemove;
        const readyRemove = humanPace?.enabled ? readyRemoveAll.slice(0, 1) : readyRemoveAll;
        if (readyRemove.length > 0) {
            tracker.lastTeamMoveSentAt = nowMs;
            tracker.nextTeamMoveSentAt = nextCooldownAt(nowMs, TEAM_MOVE_COOLDOWN_MS, humanPace, { minExtra: 0.17, maxExtra: 1.58 });
            const names = readyRemove.map((p) => trainerPokemonLabel(p, catalog)).join(', ');
            return {
                actions: readyRemove.map((p) => ({ t: 'team.move', pokemonId: p.id, slot: null })),
                logs: [{ kind: 'ok', text: `Treinador: retirada de ${names} solicitada · ${rotationReason}.` }],
                pending: true,
            };
        }
        if (!tracker.trainerTeamSwapPending) {
            return { actions: [], logs: [], pending: false };
        }
        // Nenhum desbloqueio ou retirada pode avancar (ex.: Colecao cheia ou tentativas esgotadas):
        // interrompe a troca com cooldown e cai direto em cura + retorno para a hunt.
        blockedRemove = true;
    }

    if (!blockedRemove && toAdd.length > 0 && freeSlots.length > 0) {
        if (!cooldownReady(nowMs, tracker.lastTeamMoveSentAt, tracker.nextTeamMoveSentAt, TEAM_MOVE_COOLDOWN_MS)) {
            return { actions: [], logs: [], pending: true };
        }
        tracker.lastTeamMoveSentAt = nowMs;
        tracker.nextTeamMoveSentAt = nextCooldownAt(nowMs, TEAM_MOVE_COOLDOWN_MS, humanPace, { minExtra: 0.17, maxExtra: 1.58 });
        const batchAdd = humanPace?.enabled ? toAdd.slice(0, 1) : toAdd;
        const actions = batchAdd.map((c, idx) => ({ t: 'team.move', pokemonId: c.pokemonId, slot: freeSlots[idx] }));
        const entries = batchAdd.map((c) => {
            const name = `${c.name} (Nv ${c.level})`;
            if (!pendingDesiredIds.has(c.idStr)) return `${name} para farm por nota e nível`;
            const source = queuedIdSet.has(c.idStr) ? 'fila de treino' : 'Coleção';
            return `${name} da ${source} para treinar até Nv ${c.stepGoal ?? c.targetLevel}`;
        }).join(' · ');
        return {
            actions,
            logs: [{ kind: 'ok', text: `Treinador: escalação solicitada · ${entries}.` }],
            pending: true,
        };
    }

    if (nowMs < Number(state.centroLivreEm || 0)) {
        return { actions: [], logs: [], pending: true };
    }

    const returnSlug = tracker.trainerTeamSwapPending?.returnHuntSlug || lastHuntSlug || tracker.lastHuntSlug || config.targetHuntSlug || null;
    const healed = teamFullyHealed(state);
    if (humanPace?.enabled && returnSlug) {
        if (!tracker.trainerTeamSwapPending) {
            tracker.trainerTeamSwapPending = { returnHuntSlug: returnSlug, requestedAt: nowMs };
        }
        const swapPending = tracker.trainerTeamSwapPending;
        if (!swapPending.healSentAt && !healed) {
            swapPending.healSentAt = nowMs;
            swapPending.returnAfterAt = nowMs + humanPace.range(1_000, 2_500, { floorMs: 1_000 });
            swapPending.blockedRemove = blockedRemove;
            return {
                actions: [{ t: 'centro.curar' }],
                logs: [],
                pending: true,
            };
        }
        if (nowMs < Number(swapPending.returnAfterAt || 0)) {
            return { actions: [], logs: [], pending: true };
        }
        const wasBlocked = blockedRemove || Boolean(swapPending.blockedRemove);
        tracker.trainerTeamSwapPending = null;
        tracker.lastTeamRotationTripAt = nowMs;
        tracker.nextTeamRotationTripAt = gaveUp ? nowMs + TEAM_SWAP_STUCK_REST_MS
            : nextCooldownAt(nowMs, TEAM_ROTATION_COOLDOWN_MS, humanPace, { minExtra: 0.1, maxExtra: 0.8 });
        return {
            actions: [{ t: 'hunt.select', slug: returnSlug }],
            logs: [{
                kind: wasBlocked ? 'warn' : 'ok',
                text: gaveUp ? TEAM_SWAP_STUCK_TEXT : wasBlocked
                    ? 'Treinador: troca abortada (Coleção sem vaga ou tentativas esgotadas), voltando para a hunt.'
                    : 'Treinador: equipe trocada, voltando para a hunt.',
            }],
            pending: false,
        };
    }

    tracker.trainerTeamSwapPending = null;
    tracker.lastTeamRotationTripAt = nowMs;
    tracker.nextTeamRotationTripAt = gaveUp ? nowMs + TEAM_SWAP_STUCK_REST_MS
        : nextCooldownAt(nowMs, TEAM_ROTATION_COOLDOWN_MS, humanPace, { minExtra: 0.1, maxExtra: 0.8 });
    const actions = healed ? [] : [{ t: 'centro.curar' }];
    if (returnSlug) actions.push({ t: 'hunt.select', slug: returnSlug });
    return {
        actions,
        logs: [{
            kind: blockedRemove ? 'warn' : 'ok',
            text: gaveUp ? TEAM_SWAP_STUCK_TEXT : blockedRemove
                ? (returnSlug
                    ? 'Treinador: troca abortada (Coleção sem vaga ou tentativas esgotadas), voltando para a hunt.'
                    : 'Treinador: troca abortada no Centro (Coleção sem vaga ou tentativas esgotadas).')
                : (returnSlug
                    ? 'Treinador: equipe trocada, voltando para a hunt.'
                    : 'Treinador: equipe de treino atualizada no Centro.'),
        }],
        pending: false,
    };
}

function pvpAutoTankScore(pk, esp, speciesCatalog) {
    const st = pk?.stats || {};
    const hp = Number(st.hp) || (Number(esp?.baseHp) || 60) * 2;
    const def = Number(st.def) || Number(esp?.baseDef) || 60;
    const spDef = Number(st.spDef) || Number(esp?.baseSpDef) || 60;
    const atk = Number(st.atk) || Number(esp?.baseAtk) || 60;
    const spAtk = Number(st.spAtk) || Number(esp?.baseSpAtk) || 60;
    const spd = Number(st.speed) || Number(esp?.baseSpeed) || 60;
    const passive = passivaParaEspecie(esp || pk, speciesCatalog);
    const defensive = Boolean(
        passive && (
            PVP_DEFENSIVE_PASSIVES.has(passive.id)
            || (Number(passive.bonusDefPct) || 0) > 0
            || (Number(passive.curaHpPct) || 0) > 0
            || (Number(passive.reducaoDanoInimigoPct) || 0) > 0
            || (Number(passive.reflexoPct) || 0) > 0
        ),
    );
    return (defensive ? 250 : 0) + ((hp + def + spDef) - (Math.max(atk, spAtk) + spd * 0.5) * 0.35);
}

/**
 * Seleciona os ate 5 Pokemons mais fortes da conta para o PvP (poder oficial `poderNoGinasio`),
 * preservando casas validas ja posicionadas no tabuleiro e alocando novos membros por perfil tanque/ataque.
 * @param {Array<object>} [pokemons=[]] Lista de Pokemons da conta.
 * @param {Map|object|null} [speciesCatalog=null] Catalogo de especies.
 * @param {Record<string, number>} [currentCasas={}] Casas atuais no tabuleiro PvP (0..29).
 * @param {number} [maxSlots=PVP_AUTO_TEAM_SIZE] Maximo de vagas no PvP (padrao 5).
 * @returns {{ pokemonIds: Array<number|string>, casas: Record<string, number>, members: Array<object>, totalPower: number, unknownIds: Array<string> }}
 */
export function selectStrongestPvpTeam(pokemons = [], speciesCatalog = null, currentCasas = {}, maxSlots = PVP_AUTO_TEAM_SIZE) {
    const limit = Math.max(1, Math.min(PVP_AUTO_TEAM_SIZE, Math.floor(Number(maxSlots) || PVP_AUTO_TEAM_SIZE)));
    const list = Array.isArray(pokemons) ? pokemons : [];
    const seen = new Set();
    const scored = [];
    const unknownIds = [];
    for (const pk of list) {
        if (!pk || pk.id == null || pk.anunciado || pk.ehTeste) continue;
        const idStr = String(pk.id);
        if (seen.has(idStr)) continue;
        seen.add(idStr);
        const spId = Number(pk.speciesId ?? pk.pokeId ?? 0) || 0;
        const esp = lookupSpeciesFromCatalog(speciesCatalog, spId);
        const power = estimatePokemonPvpPower(pk, speciesCatalog);
        if (power === null) {
            unknownIds.push(idStr);
            continue;
        }
        const level = Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1);
        scored.push({
            id: pk.id,
            idStr,
            speciesId: spId,
            name: String(pk.apelido || pk.nome || pk.name || esp?.name || `#${pk.id}`),
            level,
            power,
            tankScore: pvpAutoTankScore(pk, esp, speciesCatalog),
        });
    }
    scored.sort((a, b) => (b.power - a.power) || (b.level - a.level) || (Number(b.id) - Number(a.id)));
    const chosen = scored.slice(0, limit);
    if (chosen.length === 0) {
        return { pokemonIds: [], casas: {}, members: [], totalPower: 0, unknownIds };
    }

    const casas = {};
    const usedTiles = new Set();
    const unplaced = [];
    const curMap = currentCasas && typeof currentCasas === 'object' ? currentCasas : {};
    for (const m of chosen) {
        const rawTile = curMap[m.idStr];
        const tile = rawTile != null ? Number(rawTile) : NaN;
        if (Number.isInteger(tile) && tile >= 0 && tile <= 29 && !usedTiles.has(tile)) {
            casas[m.idStr] = tile;
            usedTiles.add(tile);
        } else {
            unplaced.push(m);
        }
    }

    const targetFront = chosen.length >= 4 ? 2 : 1;
    let frontPlaced = Object.values(casas).filter((t) => t >= 0 && t <= 5).length;
    unplaced.sort((a, b) => (b.tankScore - a.tankScore) || (b.power - a.power));
    const pickFree = (pool) => pool.find((t) => !usedTiles.has(t));
    for (const m of unplaced) {
        const wantFront = frontPlaced < targetFront;
        const tile = wantFront
            ? (pickFree(PVP_AUTO_FRONT_TILES) ?? pickFree(PVP_AUTO_BACK_TILES))
            : (pickFree(PVP_AUTO_BACK_TILES) ?? pickFree(PVP_AUTO_FRONT_TILES));
        if (tile !== undefined) {
            casas[m.idStr] = tile;
            usedTiles.add(tile);
            if (tile >= 0 && tile <= 5) frontPlaced += 1;
        }
    }

    const pokemonIds = chosen.map((m) => m.id);
    const totalPower = chosen.reduce((s, m) => s + m.power, 0);
    return { pokemonIds, casas, members: chosen, totalPower, unknownIds };
}

/**
 * Mantem a escalacao salva do PvP sempre atualizada com os 5 Pokemons mais fortes da conta.
 * Pede `pvp.info` uma vez antes de salvar para conhecer o time atual e nao envia enquanto na fila.
 * Equipe completa e válida só muda com ganho de poder acima de `PVP_AUTO_TEAM_MIN_GAIN`; incompleta ou inválida muda sempre.
 * Formação dentro dos 30 min de espera do jogo não segura a fila: a conta segue com a equipe que já está em campo.
 * @param {object} [params]
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}> }}
 */
export function evaluateAutoPvpTeam({
    state = null,
    pvp = null,
    config = {},
    tracker = {},
    nowMs = Date.now(),
    serverNowMs = nowMs,
    speciesCatalog = null,
    humanPace = null,
    canQueryInfo = true,
} = {}) {
    if (!state || config?.pvpAutoTeam !== true || config?.economyPingOnly === true) {
        return { actions: [], logs: [] };
    }
    if (!pvp?.timeLoaded) {
        if (pvp) {
            pvp.autoTeamReady = false;
            pvp.autoTeamStatus = { phase: 'loading', members: [] };
        }
        if (canQueryInfo && cooldownReady(nowMs, tracker.lastPvpAutoTeamInfoAt, tracker.nextPvpAutoTeamInfoAt, PVP_AUTO_TEAM_INFO_RETRY_MS)) {
            tracker.lastPvpAutoTeamInfoAt = nowMs;
            tracker.nextPvpAutoTeamInfoAt = nextCooldownAt(nowMs, PVP_AUTO_TEAM_INFO_RETRY_MS, humanPace, { minExtra: 0.07, maxExtra: 0.6 });
            if (pvp) {
                pvp.asked = true;
                pvp.lastTry = nowMs;
                pvp.nextTryAt = nextCooldownAt(nowMs, 15_000, humanPace, { maxExtra: 0.7 });
            }
            return { actions: [{ t: 'pvp.info' }], logs: [] };
        }
        return { actions: [], logs: [] };
    }
    if (pvp.na) {
        return { actions: [], logs: [] };
    }
    pvp.autoTeamReady = false;
    const pokemons = Array.isArray(state.pokemons) ? state.pokemons : [];
    const curCasas = pvp.casas && typeof pvp.casas === 'object' ? pvp.casas : (state?.pvp?.casas || {});
    const best = selectStrongestPvpTeam(pokemons, speciesCatalog, curCasas, PVP_AUTO_TEAM_SIZE);
    const curIds = (Array.isArray(pvp.time) ? pvp.time : []).map(String);
    const waitingForPower = best.unknownIds.length > 0 && (
        best.pokemonIds.length < PVP_AUTO_TEAM_SIZE || curIds.some((id) => best.unknownIds.includes(id))
    );
    if (waitingForPower || best.pokemonIds.length === 0) {
        pvp.autoTeamStatus = { phase: waitingForPower ? 'catalog' : 'empty', members: [] };
        return { actions: [], logs: [] };
    }
    const proposed = best.members.map(({ id, name, power }) => ({ id, name, power }));
    pvp.autoTeamStatus = { phase: 'pending', members: proposed };

    const eligibleById = new Map();
    for (const pk of pokemons) {
        if (pk && pk.id != null && !pk.anunciado && !pk.ehTeste) eligibleById.set(String(pk.id), pk);
    }
    const curValid = curIds.filter((id) => eligibleById.has(id));
    const bestSet = new Set(best.pokemonIds.map(String));
    const sameTeam = curIds.length === best.pokemonIds.length
        && new Set(curIds).size === curIds.length
        && curIds.every((id) => bestSet.has(id));
    if (sameTeam) {
        pvp.autoTeamReady = true;
        pvp.autoTeamStatus = { phase: 'confirmed', members: proposed };
        return { actions: [], logs: [] };
    }

    const curPower = curValid.reduce((s, id) => s + estimatePokemonPvpPower(eligibleById.get(id), speciesCatalog), 0);
    const missingOrStale = curValid.length !== best.pokemonIds.length
        || curIds.length !== curValid.length || new Set(curIds).size !== curIds.length;
    if (!missingOrStale && best.totalPower <= curPower * (1 + PVP_AUTO_TEAM_MIN_GAIN)) {
        pvp.autoTeamReady = true;
        const members = curValid.map((id) => {
            const pk = eligibleById.get(id);
            const esp = lookupSpeciesFromCatalog(speciesCatalog, pk.speciesId ?? pk.pokeId);
            return { id: pk.id, name: pk.apelido || pk.nome || pk.name || esp?.name || `#${id}`, power: estimatePokemonPvpPower(pk, speciesCatalog) };
        }).sort((a, b) => b.power - a.power);
        pvp.autoTeamStatus = { phase: 'confirmed', members };
        return { actions: [], logs: [] };
    }

    const canPlayNow = curValid.length > 0;
    // Com o Rodízio do jogo ligado, quem troca a formação é ele: editar aqui apagaria as que a pessoa montou.
    const rotation = state.automation?.pvpRodizio;
    if (rotation && (typeof rotation === 'object' ? rotation.on : true)) {
        pvp.autoTeamReady = canPlayNow;
        pvp.autoTeamStatus = { phase: 'rotation', members: [] };
        return { actions: [], logs: [] };
    }
    if (nowMs - Number(pvp.saveRefusedAt || -Infinity) < PVP_FORMATION_REFUSED_WAIT_MS) {
        pvp.autoTeamReady = canPlayNow;
        pvp.autoTeamStatus = { phase: 'locked', members: proposed };
        return { actions: [], logs: [] };
    }
    const plan = planPvpTeam(pvp, { pokemonIds: best.pokemonIds, casas: best.casas, anyBoard: true }, serverNowMs);
    if (plan.kind === 'wait') {
        pvp.autoTeamReady = canPlayNow;
        pvp.autoTeamStatus = { phase: 'locked', until: plan.until || null, members: proposed };
        return { actions: [], logs: [] };
    }
    if (plan.kind === 'same') {
        pvp.autoTeamReady = canPlayNow;
        return { actions: [], logs: [] };
    }
    if (plan.kind === 'unknown') {
        const askedAt = Number(tracker.lastPvpFormationsAt || 0);
        // Sem resposta, joga com a equipe atual em vez de travar a fila.
        pvp.autoTeamReady = canPlayNow && askedAt > 0 && nowMs - askedAt >= PVP_AUTO_TEAM_INFO_RETRY_MS;
        if (askedAt && nowMs - askedAt < PVP_FORMATION_REFUSED_WAIT_MS) return { actions: [], logs: [] };
        if (humanPace?.enabled && nowMs < Number(pvp.screenReadUntil || 0)) return { actions: [], logs: [] };
        if (!canQueryInfo) return { actions: [], logs: [] };
        tracker.lastPvpFormationsAt = nowMs;
        return { actions: [{ t: 'pvp.formacoes' }], logs: [] };
    }
    if (humanPace?.enabled && nowMs < Number(pvp.screenReadUntil || 0)) {
        return { actions: [], logs: [] };
    }
    if (!cooldownReady(nowMs, tracker.lastPvpAutoTeamAt, tracker.nextPvpAutoTeamAt, PVP_AUTO_TEAM_COOLDOWN_MS)) {
        return { actions: [], logs: [] };
    }
    // Dois envios sem resposta contam como recusa: joga com a equipe atual e tenta de novo depois.
    const key = JSON.stringify(plan.frame);
    tracker.pvpAutoTeamTries = tracker.pvpAutoTeamKey === key ? Number(tracker.pvpAutoTeamTries || 0) + 1 : 1;
    tracker.pvpAutoTeamKey = key;
    if (tracker.pvpAutoTeamTries > 2) {
        tracker.pvpAutoTeamKey = null;
        pvp.saveRefusedAt = nowMs;
        pvp.autoTeamReady = canPlayNow;
        pvp.autoTeamStatus = { phase: 'locked', members: proposed };
        return { actions: [], logs: [] };
    }
    tracker.lastPvpAutoTeamAt = nowMs;
    tracker.nextPvpAutoTeamAt = nextCooldownAt(nowMs, PVP_AUTO_TEAM_COOLDOWN_MS, humanPace, { minExtra: 0.07, maxExtra: 0.6 });
    const names = best.members.map((m) => m.name).join(', ');
    return {
        actions: [plan.frame],
        logs: [{
            kind: 'info',
            text: `PvP: escalação enviada com os ${best.pokemonIds.length} maiores poderes de arena (${names}).`
                + (best.unknownIds.length ? ` Sem poder disponível para ${best.unknownIds.length} Pokémon do elenco.` : ''),
        }],
    };
}

/**
 * Evolui automaticamente Pokemons nao-shiny da fila ou dos slots reservas da equipe
 * quando possuem evolucao linear unica, nivel minimo atingido e pedra disponivel na mochila.
 * @param {object} [params]
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}> }}
 */
export function evaluateTrainerAutoEvolve({
    state = null,
    config = {},
    tracker = {},
    nowMs = Date.now(),
    speciesIndex = null,
    pedras = null,
    humanPace = null,
} = {}) {
    if (!state || config?.trainerEnabled !== true || config?.trainerAutoEvolve !== true || !speciesIndex) {
        return { actions: [], logs: [] };
    }
    if (!cooldownReady(nowMs, tracker.lastTrainerEvolveAt, tracker.nextTrainerEvolveAt, TRAINER_EVOLVE_COOLDOWN_MS)) {
        return { actions: [], logs: [] };
    }

    const byId = speciesIndex instanceof Map ? speciesIndex : speciesIndex?.byId;
    if (!(byId instanceof Map)) return { actions: [], logs: [] };

    const pedrasMap = pedras || speciesIndex?.pedras || null;
    const bag = state.items && typeof state.items === 'object' ? state.items : {};
    const bagEmpty = Object.keys(bag).length === 0;
    const pokemons = Array.isArray(state.pokemons) ? state.pokemons : [];
    const activeIdRaw = state.activeId ?? state.activePokemonId;
    const activeId = activeIdRaw != null ? String(activeIdRaw) : null;

    const candidateIds = new Set(
        (Array.isArray(config.trainerQueue) ? config.trainerQueue : [])
            .map((q) => (q?.pokemonId != null ? String(q.pokemonId) : null))
            .filter(Boolean),
    );
    if (config.trainerAutoCollection === true) {
        for (const item of collectAutoCollectionQueue({ pokemons, state, config, manualIds: candidateIds, speciesCatalog: speciesIndex })) {
            if (item?.pokemonId != null) candidateIds.add(String(item.pokemonId));
        }
        const inHouseIds = getHousePokemonIds(state);
        const travadosSet = new Set(
            (Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(Number),
        );
        for (const p of pokemons) {
            if (!p || p.id == null) continue;
            const idStr = String(p.id);
            if (candidateIds.has(idStr) || !travadosSet.has(Number(p.id))) continue;
            const inHouseOrExp = inHouseIds.has(idStr) || Number(p.heldItemId) === XP_SHARE_HELD_ID;
            if (!inHouseOrExp) continue;
            const { skipped } = resolveAutoCollectionTarget(p, config);
            if (!skipped) candidateIds.add(idStr);
        }
    }
    if (config.trainerUseTeamSlots === true) {
        const minNota = Math.max(0, Number(config?.trainerAutoMinNota || 0) || 0);
        for (const p of pokemons) {
            if (!p || p.id == null || p.slot == null || String(p.id) === activeId) continue;
            if (Number(p.heldItemId) > 0) continue;
            if (minNota > 0) {
                const nota = resolveTrainerNota(p, speciesIndex);
                if (nota == null || nota < minNota) continue;
            }
            candidateIds.add(String(p.id));
        }
    }
    if (candidateIds.size === 0) return { actions: [], logs: [] };

    for (const pk of pokemons) {
        if (!pk || pk.id == null || !candidateIds.has(String(pk.id))) continue;
        if (pk.anunciado || pk.ehTeste) continue;
        if (getPokemonLocation(pk, state) === 'depot') continue;
        if (activeId != null && String(pk.id) === activeId) continue;
        if (pk.shiny === true) continue;

        const rawSpId = Number(pk.speciesId ?? pk.pokeId) || 0;
        if (
            (rawSpId >= OUTLAND_POKE_MIN && rawSpId <= OUTLAND_POKE_MAX)
            || isMegaSpeciesId(rawSpId)
            || pk.mega
            || pk.isMega
        ) {
            continue;
        }
        const esp = byId.get(rawSpId) || null;
        if (!esp) continue;

        const targets = evolutionTargets(esp, byId);
        if (targets.length !== 1) continue;

        const target = targets[0];
        const reqLevel = Math.max(0, Number(target.nivel) || 0);
        const curLevel = Math.max(1, Number(pk.level ?? pk.nivel ?? 1) || 1);
        if (curLevel < reqLevel) continue;

        const stoneType = stoneTypeFor(esp, target.esp);
        if (stoneType) {
            const pedraInfo = pedrasMap ? (pedrasMap[stoneType] ?? null) : null;
            const stoneItemId = pedraInfo?.itemId ?? target.esp?.stoneItemId ?? esp.stoneItemId ?? null;
            let hasStone = false;
            if (stoneItemId != null) {
                hasStone = Number(bag[stoneItemId] ?? bag[String(stoneItemId)] ?? 0) >= 1;
            } else if (bag[stoneType] !== undefined) {
                hasStone = Number(bag[stoneType] || 0) >= 1;
            } else if (bagEmpty) {
                hasStone = false;
            } else {
                hasStone = false;
            }
            if (!hasStone) continue;
        }

        const fromName = String(pk.apelido || pk.nome || pk.name || esp.name || `#${rawSpId}`);
        const toName = String(target.esp?.name || `#${target.pokeId}`);
        tracker.lastTrainerEvolveAt = nowMs;
        tracker.nextTrainerEvolveAt = nextCooldownAt(nowMs, TRAINER_EVOLVE_COOLDOWN_MS, humanPace, { minExtra: 0.065, maxExtra: 1.0 });
        return {
            actions: [{ t: 'pokemon.evoluir', pokemonId: pk.id, alvoId: Number(target.pokeId) }],
            logs: [{ kind: 'ok', text: `Treinador: evoluindo ${fromName} (Nv ${curLevel}) para ${toName}.` }],
        };
    }

    return { actions: [], logs: [] };
}

/**
 * Verifica no resumo de mercado (aba 'itens') quais regras de sniper tiveram menor preco <= alvo
 * e retorna comandos market.item respeitando cooldown de consulta por par item/moeda.
 * @param {object} params Contexto com resumo, rules, nowMs e tracker.
 * @returns {Array<{ t: 'market.item', itemId: number, moeda: 'gold'|'orb' }>} Comandos de consulta.
 */
export function evaluateSniperSummary({
    resumo = {},
    rules = [],
    nowMs = Date.now(),
    tracker = {},
    budget = {},
    onDailyCap = null,
} = {}) {
    tracker.itemQueryAt ??= {};
    pruneTimestampRecord(tracker.itemQueryAt, nowMs, 300_000);
    if (!resumo || typeof resumo !== 'object' || !Array.isArray(rules) || rules.length === 0) {
        return [];
    }

    const commands = [];
    const seenPair = new Set();

    for (const rule of rules) {
        if (!rule || rule.enabled === false || rule.kind === 'pokemon') continue;
        const itemId = Number(rule.itemId);
        if (!Number.isInteger(itemId) || itemId <= 0) continue;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty ?? rule.qty ?? 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(rule.boughtQty || 0) || 0));
        if (maxQty > 0 && boughtQty >= maxQty) continue;

        const maxPrice = Number(rule.maxPrice);
        if (!Number.isFinite(maxPrice) || maxPrice <= 0) continue;

        const moeda = rule.currency === 'orb' ? 'orb' : 'gold';
        const pairKey = `${itemId}:${moeda}`;
        if (seenPair.has(pairKey)) continue;

        const entry = resumo[itemId] || resumo[String(itemId)] || null;
        if (!entry || !entry.anuncios) continue;

        const minPrice = moeda === 'orb' ? entry.minOrb : entry.minGold;
        if (typeof minPrice !== 'number' || !Number.isFinite(minPrice) || minPrice <= 0 || minPrice > maxPrice) {
            continue;
        }
        // Regra que compra e não tem com que pagar nem o mais barato: abrir o item não serviria para nada.
        const { free = Infinity, daily = Infinity } = budget[moeda] || {};
        if (rule.autoBuy && Math.min(free, daily) < minPrice) {
            if (free >= minPrice) onDailyCap?.(moeda);
            continue;
        }

        if (nowMs - (tracker.itemQueryAt[pairKey] || 0) < 5_000) continue;
        tracker.itemQueryAt[pairKey] = nowMs;
        seenPair.add(pairKey);
        commands.push({ t: 'market.item', itemId, moeda });
    }

    return commands;
}

function isOwnMarketListing(listing, state) {
    if (!listing || typeof listing !== 'object') return false;
    if (listing.eu === true || listing.meu === true) return true;
    if (state?.id != null && listing.vendedorId != null && String(listing.vendedorId) === String(state.id)) {
        return true;
    }
    const ownNick = typeof state?.nick === 'string' ? state.nick.trim().toLowerCase() : '';
    const sellerNick = typeof listing.vendedor === 'string' ? listing.vendedor.trim().toLowerCase() : '';
    if (ownNick && sellerNick && ownNick === sellerNick) {
        return true;
    }
    return false;
}

/**
 * Avalia os anuncios detalhados de um item no Mercado da Comunidade e decide alertas/compras
 * respeitando preco maximo, saldo disponivel acima das reservas, retencao e posse do anuncio.
 * @param {object} params Contexto com itemId, moeda, linhas, rules, state, config, tracker, syncedNowMs.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, hits: Array<object>, purchases: Array<object>, moreToBuy: boolean }}
 */
export function evaluateSniperItemListings({
    itemId,
    moeda = 'gold',
    linhas = [],
    rules = [],
    state = null,
    config = {},
    tracker = {},
    syncedNowMs = Date.now(),
    dailyLeft = {},
} = {}) {
    tracker.alertedListings ??= new Map();
    tracker.attemptedListings ??= new Map();
    tracker.retentionNotified ??= new Map();

    const cleanId = Number(itemId);
    const currency = moeda === 'orb' ? 'orb' : 'gold';
    const currencyLabel = currency === 'orb' ? 'gemas' : 'gold';

    const activeRules = (Array.isArray(rules) ? rules : []).filter((r) => {
        if (!r || r.enabled === false || r.kind === 'pokemon') return false;
        if (Number(r.itemId) !== cleanId) return false;
        if ((r.currency === 'orb' ? 'orb' : 'gold') !== currency) return false;
        const maxQty = Math.max(0, Math.floor(Number(r.maxQty ?? r.qty ?? 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0));
        return maxQty === 0 || boughtQty < maxQty;
    }).sort((a, b) => (b.autoBuy ? 1 : 0) - (a.autoBuy ? 1 : 0));

    if (activeRules.length === 0 || !Array.isArray(linhas) || linhas.length === 0) {
        return { actions: [], logs: [], hits: [], purchases: [], moreToBuy: false };
    }

    const sortedListings = [...linhas].sort((a, b) => Number(a?.preco || 0) - Number(b?.preco || 0));
    const reserve = currency === 'orb'
        ? Math.max(0, Math.floor(Number(config?.sniperMinOrbsReserve || 0) || 0))
        : Math.max(0, Math.floor(Number(config?.sniperMinGoldReserve || 0) || 0));
    const rawBalanceVal = Number(currency === 'orb' ? (state?.orbs ?? 0) : (state?.gold ?? 0));
    const rawBalance = Number.isFinite(rawBalanceVal) ? Math.floor(rawBalanceVal) : 0;
    const freeBalance = Math.max(0, rawBalance - reserve);
    let availableBalance = Math.min(freeBalance, dailyLeft[currency] ?? Infinity);
    // Saldo que so o teto diario segura: serve para avisar quando e ele que impede a compra.
    const heldByDailyCap = freeBalance - availableBalance;
    let dailyCapHit = null;

    const actions = [];
    const logs = [];
    const hits = [];
    const purchases = [];
    let moreToBuy = false; // sobrou anúncio para comprar: uma compra por consulta, como na tela

    // Evita crescimento infinito dos mapas de controle
    if (tracker.alertedListings.size > 200) {
        for (const [k, ts] of tracker.alertedListings) {
            if (syncedNowMs - ts > 600_000) tracker.alertedListings.delete(k);
        }
    }
    if (tracker.attemptedListings.size > 200) {
        for (const [k, ts] of tracker.attemptedListings) {
            if (syncedNowMs - ts > 120_000) tracker.attemptedListings.delete(k);
        }
    }
    // retentionNotified guarda o fim da retenção de cada anúncio: os que já passaram saem (sessão longa)
    if (tracker.retentionNotified?.size > 200) {
        for (const [k, ate] of tracker.retentionNotified) {
            if (Number(ate) <= syncedNowMs) tracker.retentionNotified.delete(k);
        }
    }

    const simulatedBought = new Map(activeRules.map((r) => [r, Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0))]));

    for (const listing of sortedListings) {
        if (!listing || listing.id == null) continue;
        const price = Number(listing.preco);
        const qtyAvail = Math.max(0, Math.floor(Number(listing.qtd || 0) || 0));
        if (!Number.isFinite(price) || price <= 0 || qtyAvail <= 0) continue;
        if (isOwnMarketListing(listing, state)) {
            continue;
        }

        const rule = activeRules.find((r) => {
            const ruleMax = Number(r.maxPrice);
            if (!Number.isFinite(ruleMax) || ruleMax <= 0 || price > ruleMax) return false;
            const maxQty = Math.max(0, Math.floor(Number(r.maxQty ?? r.qty ?? 0) || 0));
            const curBought = simulatedBought.get(r) || 0;
            return maxQty === 0 || curBought < maxQty;
        });
        if (!rule) continue;

        const itemLabel = rule.itemName || `Item #${cleanId}`;
        const compravelEm = Number(listing.compravelEm || 0);
        if (compravelEm > syncedNowMs) {
            if (tracker.retentionNotified.get(String(listing.id)) !== compravelEm) {
                tracker.retentionNotified.set(String(listing.id), compravelEm);
                const waitSec = Math.max(1, Math.ceil((compravelEm - syncedNowMs) / 1000));
                logs.push({
                    kind: 'info',
                    text: `Sniper: ${itemLabel} por ${formatIntBR(price)} ${currencyLabel} em retenção (libera em ${waitSec}s).`,
                });
            }
            continue;
        }

        if (!rule.autoBuy) {
            const prevAlertTs = tracker.alertedListings.get(String(listing.id)) || 0;
            if (syncedNowMs - prevAlertTs >= 120_000) {
                tracker.alertedListings.set(String(listing.id), syncedNowMs);
                const hit = {
                    ts: syncedNowMs,
                    listingId: listing.id,
                    itemId: cleanId,
                    itemName: itemLabel,
                    qty: qtyAvail,
                    price,
                    currency,
                    seller: listing.vendedor || 'Desconhecido',
                    bought: false,
                };
                hits.push(hit);
                logs.push({
                    kind: 'reward',
                    text: `Sniper encontrou: ${itemLabel} x${qtyAvail} por ${formatIntBR(price)} ${currencyLabel} (${hit.seller}).`,
                });
            }
            continue;
        }

        if (tracker.pendingListings?.has(String(listing.id))) continue;
        const prevAttempt = tracker.attemptedListings.get(String(listing.id)) || 0;
        if (syncedNowMs - prevAttempt < 30_000) continue;

        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty ?? rule.qty ?? 0) || 0));
        const curBought = simulatedBought.get(rule) || 0;
        const remNeed = maxQty > 0 ? Math.max(0, maxQty - curBought) : qtyAvail;
        const maxAfford = Math.floor(availableBalance / price);
        const buyQty = Math.min(qtyAvail, remNeed, maxAfford);
        if (remNeed > 0 && maxAfford < 1 && availableBalance + heldByDailyCap >= price) dailyCapHit = currency;

        if (buyQty >= 1 && purchases.length) {
            moreToBuy = true;
            continue;
        }
        if (buyQty >= 1) {
            availableBalance -= buyQty * price;
            simulatedBought.set(rule, curBought + buyQty);
            tracker.attemptedListings.set(String(listing.id), syncedNowMs);

            actions.push({
                t: 'market.comprar',
                id: listing.id,
                qtd: buyQty,
                preco: price,
                moeda: currency,
                sorteioUi: 1,
            });
            const purchase = {
                ts: syncedNowMs,
                ruleId: rule.id,
                listingId: listing.id,
                itemId: cleanId,
                itemName: itemLabel,
                qty: buyQty,
                price,
                currency,
                seller: listing.vendedor || 'Desconhecido',
                bought: false,
                pending: true,
                status: 'pendente',
            };
            purchase.operationId = `sniper:${purchase.listingId}:${syncedNowMs}`;
            purchases.push(purchase);
            hits.push(purchase);
            logs.push({
                kind: 'info',
                operationId: purchase.operationId,
                text: `Sniper pediu a compra: ${itemLabel} x${buyQty} por ${formatIntBR(price)} ${currencyLabel} (${purchase.seller}). Aguardando o resultado.`,
            });
        }
    }

    return { actions, logs, hits, purchases, moreToBuy, dailyCapHit };
}

/**
 * Monta o payload oficial `market.listar` para consultar uma regra de snipe de Pokémon.
 * @param {object} rule Regra de Pokémon configurada na HUD.
 * @returns {object} Payload pronto para envio no WebSocket.
 */
export function buildPokemonListingFrame(rule) {
    const speciesId = Math.max(0, Math.floor(Number(rule?.speciesId || 0) || 0));
    const speciesName = typeof rule?.speciesName === 'string' ? rule.speciesName.trim() : '';
    const minLevel = Math.max(1, Math.floor(Number(rule?.minLevel || 1) || 1));
    const maxLevel = Math.max(0, Math.floor(Number(rule?.maxLevel || 0) || 0));
    const maxPrice = Math.max(1, Math.floor(Number(rule?.maxPrice || 1) || 1));
    return {
        t: 'market.listar',
        tipo: 'pokemon',
        moeda: rule?.currency === 'orb' ? 'orb' : 'gold',
        busca: speciesId === 0 && speciesName ? speciesName : '',
        ordem: 'baratos',
        criterios: [],
        elementos: [],
        tiposUnidos: true,
        categoria: '',
        soShiny: Boolean(rule?.onlyShiny),
        soP5: false,
        soMega: false,
        soLendario: false,
        soTmElemental: false,
        soTmAoe: false,
        semOutland: false,
        nivelMin: String(minLevel),
        nivelMax: maxLevel > 0 ? String(maxLevel) : '',
        notaMin: Number(rule?.minNota) > 0 ? String(rule.minNota) : '',
        potenciaMin: Number(rule?.minPower) > 0 ? String(rule.minPower) : '',
        precoMin: '',
        precoMax: String(maxPrice),
        pagina: 0,
        especieId: speciesId,
    };
}

/**
 * Gera comandos `market.listar` deduplicados para as regras ativas de Pokémon no Sniper.
 * @param {object} params Contexto com rules, nowMs, tracker, intervalMs e force.
 * @returns {Array<object>} Comandos `market.listar` (máximo 5 por rodada).
 */
export function buildSniperPokemonQueries({
    rules = [],
    nowMs = Date.now(),
    tracker = {},
    intervalMs = 30_000,
    force = false,
    humanPace = null,
} = {}) {
    tracker.pokeQueryAt ??= {};
    tracker.nextPokeQueryAt ??= {};
    pruneTimestampRecord(tracker.pokeQueryAt, nowMs, 300_000);
    pruneTimestampRecord(tracker.nextPokeQueryAt, nowMs, 300_000);
    if (!Array.isArray(rules) || rules.length === 0) return [];

    const cooldownMs = Math.max(8_000, Number(intervalMs) || 30_000);
    const effectiveCooldown = Math.max(1_000, cooldownMs - 500);
    const minHumanInterval = Math.max(8_000, Math.round(cooldownMs * 0.85));
    const candidates = [];
    const seen = new Set();

    for (const rule of rules) {
        if (!rule || rule.kind !== 'pokemon' || rule.enabled === false) continue;
        const maxPrice = Number(rule.maxPrice || 0);
        if (!Number.isFinite(maxPrice) || maxPrice <= 0) continue;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty ?? rule.qty ?? 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(rule.boughtQty || 0) || 0));
        if (maxQty > 0 && boughtQty >= maxQty) continue;

        const currency = rule.currency === 'orb' ? 'orb' : 'gold';
        const speciesId = Math.max(0, Math.floor(Number(rule.speciesId || 0) || 0));
        const speciesNameLow = String(rule.speciesName || '').trim().toLowerCase();
        const minLevel = Math.max(1, Math.floor(Number(rule.minLevel || 1) || 1));
        const maxLevel = Math.max(0, Math.floor(Number(rule.maxLevel || 0) || 0));
        const onlyShiny = rule.onlyShiny ? 1 : 0;
        const frame = buildPokemonListingFrame(rule);
        const key = JSON.stringify([currency, speciesId, speciesNameLow, minLevel, maxLevel, maxPrice, onlyShiny, frame.notaMin, frame.potenciaMin]);
        if (seen.has(key)) continue;

        const lastAt = Number(tracker.pokeQueryAt[key] || 0);
        const nextAt = tracker.nextPokeQueryAt[key];
        const isReady = nextAt != null
            ? nowMs >= Number(nextAt)
            : nowMs - lastAt >= effectiveCooldown;
        if (!force && !isReady) continue;
        seen.add(key);
        candidates.push({ key, lastAt, frame });
    }

    candidates.sort((a, b) => a.lastAt - b.lastAt);
    const commands = [];
    for (const item of candidates.slice(0, 5)) {
        tracker.pokeQueryAt[item.key] = nowMs;
        if (humanPace?.enabled) {
            tracker.nextPokeQueryAt[item.key] = nowMs + humanPace.interval(cooldownMs, {
                minFactor: 0.85,
                maxFactor: 1.45,
                floorMs: minHumanInterval,
                pauseChance: 0.08,
                pauseMaxFactor: 1.85,
            });
        } else {
            delete tracker.nextPokeQueryAt[item.key];
        }
        commands.push(item.frame);
    }

    return commands;
}

/** Páginas do Mercado consultadas por regra em cada rodada quando o filtro local descarta a página inteira. */
export const SNIPER_POKEMON_MAX_PAGES = 3;
// Tamanho de página do histórico do jogo, usado só quando a resposta não informa paginação.
const MARKET_PAGE_SIZE = 30;

/**
 * Próxima página da mesma busca, quando a atual veio cheia e nada passou no que só o Nexo filtra (IV mínimo e nome
 * inteiro da espécie). Só monta o pedido: a fila do Mercado é quem respeita o intervalo entre consultas.
 * @param {object} params
 * @param {object} params.message Resposta `vitrine` do jogo.
 * @param {object|null} params.query Pedido `market.listar` que gerou a resposta.
 * @param {Array<object>} params.rules Regras do Sniper.
 * @param {object} [params.matchedRuleStats] Devolvido por `evaluateSniperPokemonListings` para esta página.
 * @param {number} [params.maxPages] Teto de páginas por busca.
 * @returns {object|null}
 */
export function nextSniperPokemonPage({ message, query, rules = [], matchedRuleStats = {}, maxPages = SNIPER_POKEMON_MAX_PAGES } = {}) {
    if (query?.t !== 'market.listar' || !Array.isArray(message?.linhas) || !message.linhas.length) return null;
    const page = Math.max(0, Math.floor(Number(query.pagina) || 0));
    if (page + 1 >= maxPages) return null;
    if (message.pagina != null && Number(message.pagina) !== page) return null; // resposta de outra tela
    const perPage = Number(message.porPagina) || MARKET_PAGE_SIZE;
    const total = message.total != null ? Number(message.total) : NaN;
    const hasMore = typeof message.temMais === 'boolean'
        ? message.temMais
        : (Number.isFinite(total) ? (page + 1) * perPage < total : message.linhas.length >= perPage);
    if (!hasMore) return null;
    const sameSearch = JSON.stringify({ ...query, pagina: 0 });
    const blockedLocally = (Array.isArray(rules) ? rules : []).some((rule) => {
        if (!rule || rule.kind !== 'pokemon' || rule.enabled === false) return false;
        const maxQty = Math.max(0, Math.floor(Number(rule.maxQty ?? rule.qty ?? 0) || 0));
        if (maxQty > 0 && Number(rule.boughtQty || 0) >= maxQty) return false;
        const localFilter = Number(rule.minIv) > 0 || (!(Number(rule.speciesId) > 0) && String(rule.speciesName || '').trim() !== '');
        return localFilter && !Object.hasOwn(matchedRuleStats, rule.id)
            && JSON.stringify(buildPokemonListingFrame(rule)) === sameSearch;
    });
    return blockedLocally ? { ...query, pagina: page + 1 } : null;
}

/** Compara o nome inteiro da espécie, sem acento, caixa nem pontuação. "Shiny" no nome vira exigência de ser Shiny. */
function speciesNameMatches(wanted, found, isShiny) {
    const read = (name) => {
        const full = String(name || '')
            .normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9♀♂]+/g, ' ')
            .trim();
        const base = full.replace(/^shiny | shiny$/g, '');
        return { base, shiny: base !== full };
    };
    const a = read(wanted);
    const b = read(found);
    return a.base !== '' && a.base === b.base && (!a.shiny || isShiny || b.shiny);
}

function pokemonMatchesSniperRule(rule, { currency, price, level, speciesId, pokeName, isShiny, nota, power, iv }) {
    const ruleCurrency = rule.currency === 'orb' ? 'orb' : 'gold';
    if (ruleCurrency !== currency) return false;
    const maxPrice = Number(rule.maxPrice);
    if (!Number.isFinite(maxPrice) || maxPrice <= 0 || price > maxPrice) return false;

    const minLevel = Math.max(1, Math.floor(Number(rule.minLevel || 1) || 1));
    const maxLevel = Math.max(0, Math.floor(Number(rule.maxLevel || 0) || 0));
    if (level < minLevel) return false;
    if (maxLevel > 0 && level > maxLevel) return false;
    if (rule.onlyShiny && !isShiny) return false;
    if (Number(rule.minNota) > 0 && !(nota >= Number(rule.minNota))) return false;
    if (Number(rule.minPower) > 0 && !(power >= Number(rule.minPower))) return false;
    if (Number(rule.minIv) > 0 && !(iv >= Number(rule.minIv))) return false;

    const wantedSpeciesId = Math.max(0, Math.floor(Number(rule.speciesId || 0) || 0));
    const wantedName = String(rule.speciesName || '').trim();
    const sameName = () => speciesNameMatches(wantedName, pokeName, isShiny);
    if (wantedSpeciesId > 0) {
        if (speciesId > 0) {
            if (speciesId !== wantedSpeciesId) return false;
        } else if (!sameName()) {
            return false;
        }
    } else if (wantedName && !sameName()) {
        return false;
    }

    return true;
}

/**
 * Avalia anúncios de Pokémon retornados na vitrine (`aba === 'vitrine'`) contra as regras
 * configuradas por nível, espécie opcional, shiny opcional, reservas e retenção.
 * @param {object} params Contexto com linhas, rules, state, config, tracker e syncedNowMs.
 * @returns {{ actions: Array<object>, logs: Array<{kind: string, text: string}>, hits: Array<object>, purchases: Array<object>, moreRule: object|null, matchedRuleStats: object }}
 */
export function evaluateSniperPokemonListings({
    linhas = [],
    rules = [],
    state = null,
    config = {},
    tracker = {},
    syncedNowMs = Date.now(),
    species = null,
    dailyLeft = {},
} = {}) {
    tracker.alertedListings ??= new Map();
    tracker.attemptedListings ??= new Map();
    tracker.retentionNotified ??= new Map();

    const activeRules = (Array.isArray(rules) ? rules : []).filter((r) => {
        if (!r || r.kind !== 'pokemon' || r.enabled === false) return false;
        const maxQty = Math.max(0, Math.floor(Number(r.maxQty ?? r.qty ?? 0) || 0));
        const boughtQty = Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0));
        return maxQty === 0 || boughtQty < maxQty;
    }).sort((a, b) => (b.autoBuy ? 1 : 0) - (a.autoBuy ? 1 : 0));

    if (activeRules.length === 0 || !Array.isArray(linhas) || linhas.length === 0) {
        return {
            actions: [],
            logs: [],
            hits: [],
            purchases: [],
            moreRule: null,
            matchedRuleStats: {},
        };
    }

    const pokeListings = linhas
        .filter((a) => a && a.tipo === 'pokemon' && a.id != null)
        .sort((a, b) => Number(a.preco || 0) - Number(b.preco || 0));

    const goldReserve = Math.max(0, Math.floor(Number(config?.sniperMinGoldReserve || 0) || 0));
    const orbReserve = Math.max(0, Math.floor(Number(config?.sniperMinOrbsReserve || 0) || 0));
    const rawGold = Number(state?.gold ?? 0);
    const rawOrbs = Number(state?.orbs ?? 0);
    const freeByCurrency = {
        gold: Math.max(0, (Number.isFinite(rawGold) ? Math.floor(rawGold) : 0) - goldReserve),
        orb: Math.max(0, (Number.isFinite(rawOrbs) ? Math.floor(rawOrbs) : 0) - orbReserve),
    };
    const availableByCurrency = {
        gold: Math.min(freeByCurrency.gold, dailyLeft.gold ?? Infinity),
        orb: Math.min(freeByCurrency.orb, dailyLeft.orb ?? Infinity),
    };
    let dailyCapHit = null;

    if (tracker.alertedListings.size > 200) {
        for (const [k, ts] of tracker.alertedListings) {
            if (syncedNowMs - ts > 600_000) tracker.alertedListings.delete(k);
        }
    }
    if (tracker.attemptedListings.size > 200) {
        for (const [k, ts] of tracker.attemptedListings) {
            if (syncedNowMs - ts > 120_000) tracker.attemptedListings.delete(k);
        }
    }
    // retentionNotified guarda o fim da retenção de cada anúncio: os que já passaram saem (sessão longa)
    if (tracker.retentionNotified?.size > 200) {
        for (const [k, ate] of tracker.retentionNotified) {
            if (Number(ate) <= syncedNowMs) tracker.retentionNotified.delete(k);
        }
    }

    const actions = [];
    const logs = [];
    const hits = [];
    const purchases = [];
    const matchedRuleStats = {};
    let moreRule = null; // sobrou anúncio para comprar: uma compra por consulta, como na tela

    const simulatedBought = new Map(activeRules.map((r) => [r, Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0))]));
    const needsNota = activeRules.some((rule) => Number(rule.minNota) > 0);

    for (const listing of pokeListings) {
        const price = Number(listing.preco || 0);
        if (!Number.isFinite(price) || price <= 0) continue;
        if (isOwnMarketListing(listing, state)) {
            continue;
        }

        const ficha = listing.ficha && typeof listing.ficha === 'object' ? listing.ficha : {};
        const level = Math.max(0, Math.floor(Number(ficha.level ?? ficha.nivel ?? listing.level ?? listing.nivel ?? 0) || 0));
        const speciesId = Math.max(0, Math.floor(Number(ficha.speciesId ?? ficha.pokeId ?? listing.speciesId ?? listing.especieId ?? 0) || 0));
        const spObj = species instanceof Map
            ? species.get(speciesId)
            : (species?.byId instanceof Map
                ? species.byId.get(speciesId)
                : (species && typeof species === 'object' ? (species[speciesId] ?? species[String(speciesId)] ?? null) : null));
        const pokeName = String(ficha.nome || ficha.name || listing.nome || listing.name || spObj?.name || (speciesId > 0 ? `#${speciesId}` : 'Pokémon'));
        const isShiny = Boolean(ficha.shiny ?? listing.shiny);
        const power = Number(ficha.potencia ?? ficha.pot ?? ficha.power ?? listing.potencia ?? listing.power);
        const ivValues = Object.values(ficha.ivs || {});
        const iv = Number(ficha.ivTotal ?? ficha.iv ??
            (ivValues.length === 6 && ivValues.every((value) => Number.isFinite(Number(value)))
                ? ivValues.reduce((sum, value) => sum + Number(value), 0) : NaN));
        const suppliedNota = ficha.nota ?? listing.nota;
        const spAncestors = typeof species?.ancestorsOf === 'function' ? species.ancestorsOf(speciesId) : [];
        const nota = suppliedNota != null
            ? Number(suppliedNota)
            : needsNota && Number.isFinite(iv) && spObj
                ? notaOf({ ...ficha, iv }, spObj, spAncestors) ?? NaN
                : NaN;
        const currency = listing.moeda === 'orb' ? 'orb' : 'gold';
        const currencyLabel = currency === 'orb' ? 'gemas' : 'gold';

        let matchedRule = null;
        for (const r of activeRules) {
            if (!pokemonMatchesSniperRule(r, { currency, price, level, speciesId, pokeName, isShiny, nota, power, iv })) continue;
            const prevStat = Object.hasOwn(matchedRuleStats, r.id) ? matchedRuleStats[r.id] : undefined;
            if (!prevStat || price < prevStat.minPrice) {
                matchedRuleStats[r.id] = { minPrice: price, bestLevel: level };
            }
            const maxQty = Math.max(0, Math.floor(Number(r.maxQty ?? r.qty ?? 0) || 0));
            const curBought = simulatedBought.get(r) || 0;
            if (maxQty > 0 && curBought >= maxQty) continue;
            matchedRule = r;
            break;
        }
        if (!matchedRule) continue;

        const shinyTag = isShiny ? '★ ' : '';
        const compravelEm = Number(listing.compravelEm || 0);
        if (compravelEm > syncedNowMs) {
            if (tracker.retentionNotified.get(String(listing.id)) !== compravelEm) {
                tracker.retentionNotified.set(String(listing.id), compravelEm);
                const waitSec = Math.max(1, Math.ceil((compravelEm - syncedNowMs) / 1000));
                logs.push({
                    kind: 'info',
                    text: `Sniper Pokémon: ${shinyTag}${pokeName} Nv ${level} por ${formatIntBR(price)} ${currencyLabel} em retenção (libera em ${waitSec}s).`,
                });
            }
            continue;
        }

        const seller = listing.vendedor || 'Desconhecido';
        if (!matchedRule.autoBuy) {
            const prevAlertTs = tracker.alertedListings.get(String(listing.id)) || 0;
            if (syncedNowMs - prevAlertTs >= 120_000) {
                tracker.alertedListings.set(String(listing.id), syncedNowMs);
                const hit = {
                    ts: syncedNowMs,
                    kind: 'pokemon',
                    listingId: listing.id,
                    speciesId,
                    itemName: pokeName,
                    level,
                    shiny: isShiny,
                    qty: 1,
                    price,
                    currency,
                    seller,
                    bought: false,
                };
                hits.push(hit);
                logs.push({
                    kind: 'reward',
                    text: `Sniper Pokémon encontrou: ${shinyTag}${pokeName} Nv ${level} por ${formatIntBR(price)} ${currencyLabel} (${seller}).`,
                });
            }
            continue;
        }

        if (tracker.pendingListings?.has(String(listing.id))) continue;
        const prevAttempt = tracker.attemptedListings.get(String(listing.id)) || 0;
        if (syncedNowMs - prevAttempt < 30_000) continue;
        if (availableByCurrency[currency] < price) {
            if (freeByCurrency[currency] >= price) dailyCapHit = currency;
            continue;
        }

        if (purchases.length) {
            moreRule ??= matchedRule;
            continue;
        }
        availableByCurrency[currency] -= price;
        freeByCurrency[currency] -= price;
        const curBought = simulatedBought.get(matchedRule) || 0;
        simulatedBought.set(matchedRule, curBought + 1);
        tracker.attemptedListings.set(String(listing.id), syncedNowMs);

        actions.push({
            t: 'market.comprar',
            id: listing.id,
            qtd: 1,
            preco: price,
            moeda: currency,
            sorteioUi: 1,
        });
        const purchase = {
            ts: syncedNowMs,
            kind: 'pokemon',
            ruleId: matchedRule.id,
            listingId: listing.id,
            pokemonId: ficha.id ?? listing.pokemonId ?? null,
            speciesId,
            itemName: pokeName,
            level,
            shiny: isShiny,
            qty: 1,
            price,
            currency,
            seller,
            bought: false,
            pending: true,
            status: 'pendente',
        };
        purchase.operationId = `sniper:${purchase.listingId}:${syncedNowMs}`;
        purchases.push(purchase);
        hits.push(purchase);
        logs.push({
            kind: 'info',
            operationId: purchase.operationId,
            text: `Sniper Pokémon pediu a compra: ${shinyTag}${pokeName} Nv ${level} por ${formatIntBR(price)} ${currencyLabel} (${seller}). Aguardando o resultado.`,
        });
    }

    return { actions, logs, hits, purchases, moreRule, matchedRuleStats, dailyCapHit };
}

/**
 * Avalia os proprios anuncios no mercado e retorna comandos `market.estender` (1 dia)
 * para anuncios com menos de 6 horas restantes quando `autoExtend` estiver ativo.
 * @param {Array<object>} [listings=[]] Anuncios proprios no mercado.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {{ autoExtend?: boolean }} [opts={}] Opcoes de controle.
 * @returns {Array<{ t: 'market.estender', id: number|string, dias: number }>}
 */
export function evaluateOwnListingsExtension(listings = [], nowMs = Date.now(), { autoExtend = false } = {}) {
    if (!autoExtend || !Array.isArray(listings) || listings.length === 0) return [];
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const actions = [];
    for (const listing of listings) {
        if (!listing || listing.id == null) continue;
        if (listing.vendido || listing.encerrado || listing.ativo === false) continue;
        if (listing.tipo != null && listing.tipo !== 'pokemon') continue; // na tela, só Pokémon tem estadia

        let remainingMs = null;
        const expiresAt = listing.expiraEm ?? listing.terminaEm ?? listing.fimEm ?? listing.vencimento;
        if (expiresAt != null && Number.isFinite(Number(expiresAt))) {
            remainingMs = Number(expiresAt) - now;
        } else if (listing.restaMs != null && Number.isFinite(Number(listing.restaMs))) {
            remainingMs = Number(listing.restaMs);
        } else if (listing.restanteMs != null && Number.isFinite(Number(listing.restanteMs))) {
            remainingMs = Number(listing.restanteMs);
        } else if (listing.horasRestantes != null && Number.isFinite(Number(listing.horasRestantes))) {
            remainingMs = Number(listing.horasRestantes) * 3600_000;
        }

        if (remainingMs != null && remainingMs > 0 && remainingMs < SIX_HOURS_MS) {
            actions.push({ t: 'market.estender', id: listing.id, dias: 1 });
        }
    }
    return actions;
}

const HOUSE_RARITY_ALIAS = Object.freeze({
    common: 'comum',
    uncommon: 'incomum',
    rare: 'rara',
    epic: 'epica',
    legendary: 'lendaria',
    mythic: 'mitica',
});

/**
 * Quanto da XP da batalha cada casa ativa repassa, por raridade, e quantos postos estao ocupados.
 * A XP/h de cada casa sai disso vezes a XP/h medida do ativo.
 * @returns {Array<{id:*, name:string, rarity:string, xpPct:number, slots:number, occupied:number}>}
 */
export function summarizeHouseXpShare(state) {
    return getActiveHouses(state).map((casa) => {
        const rawRar = String(casa?.rar ?? casa?.raridade ?? casa?.rarity ?? '').trim().toLowerCase();
        const rarity = Object.hasOwn(HOUSE_RARITY_ALIAS, rawRar) ? HOUSE_RARITY_ALIAS[rawRar] : rawRar;
        const meta = Object.hasOwn(CASA_XP_SHARE, rarity) ? CASA_XP_SHARE[rarity] : null;
        const slotIds = getHouseSlots(casa, state);
        return {
            id: casa?.id ?? null,
            name: String(casa?.nome || casa?.name || rarity || `Casa #${casa?.id ?? '?'}`),
            rarity,
            xpPct: Number(meta?.xpPct) || 0,
            slots: Math.max(slotIds.length, Number(meta?.slots) || 1),
            occupied: slotIds.filter((id) => id != null).length,
        };
    });
}

function getHouseRankScore(casa) {
    const rawRar = String(casa?.rar ?? casa?.raridade ?? casa?.rarity ?? '').trim().toLowerCase();
    const rar = Object.hasOwn(HOUSE_RARITY_ALIAS, rawRar) ? HOUSE_RARITY_ALIAS[rawRar] : rawRar;
    const meta = CASA_XP_SHARE && typeof CASA_XP_SHARE === 'object' && Object.hasOwn(CASA_XP_SHARE, rar) ? CASA_XP_SHARE[rar] : undefined;
    if (typeof meta === 'number') return meta;
    if (meta && typeof meta === 'object') {
        const slots = Number(meta.slots ?? meta.postos ?? casa?.slots ?? casa?.postosQtd ?? casa?.postos?.length ?? 1) || 1;
        const xpPct = Number(meta.xpPct ?? meta.xp ?? meta.bonus ?? 0) || 0;
        if (xpPct > 0) return slots * xpPct;
    }
    const order = { lendaria: 5, mitica: 4, epica: 3.5, rara: 3, incomum: 2, comum: 1 };
    const rank = Object.hasOwn(order, rar) ? order[rar] : 0;
    return rank * 100 + Number(casa?.slots ?? casa?.postosQtd ?? casa?.postos?.length ?? 0);
}

/**
 * Avalia melhoria automatica de equipamentos: equipa bicicleta superior (`bicicleta.equipar`)
 * e ativa casas vagas ate o limite de 5 casas (`casa.usar`) quando `autoOptimizeGear` estiver ativo.
 * @param {object|null} state Estado atual do jogador.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {object} [tracker={}] Rastreador de cooldowns.
 * @param {{ autoOptimizeGear?: boolean }} [options={}] Configuracao opcional.
 * @returns {Array<object>} Acoes a enviar.
 */
export function evaluateGearOptimization(state, nowMs = Date.now(), tracker = {}, options = {}) {
    if (!state || typeof state !== 'object') return [];
    const autoFlag = options?.autoOptimizeGear ?? tracker?.autoOptimizeGear ?? state?.autoOptimizeGear;
    if (autoFlag === false) return [];

    const actions = [];

    // 1) Bicicleta melhor disponivel
    const bikeList = Array.isArray(state?.bicicletas?.lista)
        ? state.bicicletas.lista
        : (Array.isArray(state?.bicicletas) ? state.bicicletas : (Array.isArray(state?.bikes) ? state.bikes : []));
    const equippedBikeId = state?.bicicletas?.equipadaId
        ?? state?.bicicleta?.id
        ?? state?.bicicletaId
        ?? bikeList.find((b) => b?.equipada)?.id
        ?? null;

    if (typeof findBestBikeUpgrade === 'function' && bikeList.length > 0 && nowMs - (tracker.lastBikeOptimizeAt || 0) >= 30_000) {
        const bestBike = findBestBikeUpgrade(bikeList, equippedBikeId);
        const nextBikeId = bestBike?.upgrade?.id ?? bestBike?.bicicletaId ?? bestBike?.id ?? bestBike?.bikeId ?? null;
        if (nextBikeId != null && String(nextBikeId) !== String(equippedBikeId)) {
            tracker.lastBikeOptimizeAt = nowMs;
            actions.push({ t: 'bicicleta.equipar', bicicletaId: nextBikeId });
        }
    }

    // 2) Casas vagas (ate 5 casas ativas) e troca de casas vazias inferiores
    const casas = Array.isArray(state?.casa?.lista) ? state.casa.lista : [];
    if (casas.length > 0 && nowMs - (tracker.lastHouseOptimizeAt || 0) >= 30_000) {
        const activeHouses = casas.filter((c) => c && !c.anunciada && c.emUso !== false);
        const freeSlots = Math.max(0, MAX_CASAS_ATIVAS - activeHouses.length);
        const inactive = casas
            .filter((c) => c && !c.anunciada && c.emUso === false && c.id != null)
            .sort((a, b) => getHouseRankScore(b) - getHouseRankScore(a));
        if (freeSlots > 0) {
            const toActivate = inactive.slice(0, freeSlots);
            if (toActivate.length > 0) {
                tracker.lastHouseOptimizeAt = nowMs;
                for (const casa of toActivate) {
                    actions.push({ t: 'casa.usar', casaId: casa.id, usar: true });
                }
            }
        } else if (inactive.length > 0) {
            const bestInactive = inactive[0];
            const emptyActive = activeHouses
                .filter((c) => c.id != null
                    && (Array.isArray(c.postos) || String(state?.xpShare?.casaId) === String(c.id))
                    && getHouseSlots(c, state).filter((id) => id != null).length === 0)
                .sort((a, b) => getHouseRankScore(a) - getHouseRankScore(b));
            const worstEmptyActive = emptyActive[0];
            if (worstEmptyActive && getHouseRankScore(worstEmptyActive) < getHouseRankScore(bestInactive)) {
                tracker.lastHouseOptimizeAt = nowMs;
                actions.push({ t: 'casa.usar', casaId: worstEmptyActive.id, usar: false });
                actions.push({ t: 'casa.usar', casaId: bestInactive.id, usar: true });
            }
        }
    }

    return actions;
}
