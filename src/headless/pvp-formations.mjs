// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Formações de PvP do jogo: são sempre 5 vagas, a equipe em campo é uma delas e cada uma só pode ser editada de novo
// 30 minutos depois da última mudança. Trocar para outra formação já montada não tem espera.

export const PVP_FORMATION_SLOTS = 5; // shared/pvp-formacoes.mjs do jogo
export const PVP_FORMATION_EDIT_WAIT_MS = 30 * 60_000;
/** Depois de uma recusa do jogo, a escalação automática só tenta de novo passado este tempo. */
export const PVP_FORMATION_REFUSED_WAIT_MS = 5 * 60_000;

const slotOf = (value) => (Number.isInteger(value) && value >= 1 && value <= PVP_FORMATION_SLOTS ? value : null);
const idsOf = (list) => (Array.isArray(list) ? list.map(Number).filter(Number.isFinite) : []);

/** Lê as formações da mensagem `pvp` do jogo. */
export function readPvpFormations(list) {
    return (Array.isArray(list) ? list : []).filter((f) => slotOf(f?.slot)).map((f) => ({
        slot: f.slot,
        name: String(f.nome || '').trim(),
        ids: idsOf(f.ids),
        casas: f.casas && typeof f.casas === 'object' ? { ...f.casas } : {},
        freeAt: Number(f.livreEm) || 0,
    }));
}

export const readPvpSlotInUse = (value) => slotOf(value);

const sameMembers = (a, b) => {
    const left = new Set(idsOf(a));
    const right = new Set(idsOf(b));
    return left.size === right.size && [...left].every((id) => right.has(id));
};
const sameBoard = (ids, a = {}, b = {}) => ids.every((id) => Number(a?.[id] ?? -1) === Number(b?.[id] ?? -1));

/**
 * Escolhe como a tela do jogo colocaria esta equipe em campo.
 * @param {object|null} pvp Estado do PvP (formacoes, emUso, time).
 * @param {{pokemonIds:Array, casas?:object, anyBoard?:boolean}} team anyBoard = aceita os mesmos Pokémon em outras casas.
 * @param {number} serverNowMs Agora no relógio do servidor.
 * @returns {{kind:'send', frame:object}|{kind:'same'}|{kind:'wait', until:number}|{kind:'unknown'}} unknown = o jogo ainda não informou as formações.
 */
export function planPvpTeam(pvp, { pokemonIds, casas = {}, anyBoard = false }, serverNowMs = Date.now()) {
    const list = pvp?.formacoes;
    if (!Array.isArray(list) || !list.length) return { kind: 'unknown' };
    const ids = idsOf(pokemonIds);
    const free = (f) => f.freeAt <= serverNowMs;
    const matches = (f) => sameMembers(f.ids, ids) && (anyBoard || sameBoard(ids, f.casas, casas));
    const inUse = list.find((f) => f.slot === pvp.emUso) ?? null;
    if (inUse && matches(inUse)) return { kind: 'same' };
    const ready = list.find((f) => f !== inUse && matches(f));
    if (ready) return { kind: 'send', frame: { t: 'pvp.formacao.usar', slot: ready.slot } };
    // Mesma escolha do botão "Editar equipe": a que está em campo ou, sem equipe, a primeira vaga vazia e livre.
    const target = inUse && (pvp.time?.length || free(inUse))
        ? inUse
        : list.find((f) => !f.ids.length && free(f)) ?? inUse;
    if (!target) return { kind: 'wait', until: 0 };
    if (!free(target)) return { kind: 'wait', until: target.freeAt };
    return { kind: 'send', frame: { t: 'pvp.formacao.salvar', slot: target.slot, pokemonIds: ids, casas } };
}

/** Pokémon guardados em qualquer formação: não podem ser vendidos nem sacrificados sem a pessoa pedir. */
export const pvpFormationIds = (pvp) => (pvp?.formacoes || []).flatMap((f) => f.ids);
