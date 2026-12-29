// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Cura do próprio jogo (Poção, Revive, Voltar à hunt e ordem das poções): o que o Nexo mantém e o que a pessoa
// mudou no jogo. O que ela desliga lá não é religado até ela devolver.

export const HEAL_ITEMS = Object.freeze([
    { id: 'pocao', name: 'Poção', field: 'autoPotion', keep: 'keepAutoPotion' },
    { id: 'revive', name: 'Revive', field: 'autoRevive', keep: 'keepAutoRevive' },
    { id: 'voltarHunt', name: 'Voltar à hunt', field: 'autoVoltarHunt', keep: 'keepAutoReturn' },
]);
export const POTION_ORDER = Object.freeze({ id: 'ordemPocoes', name: 'Ordem das poções' });
const HEAL_IDS = new Set([...HEAL_ITEMS.map((item) => item.id), POTION_ORDER.id]);
/** Resposta do jogo a um pedido do Nexo: dentro deste prazo a mudança na ordem é dele, não da pessoa. */
const ORDER_REPLY_MS = 15_000;

export const isHealId = (id) => HEAL_IDS.has(id);
const isManaged = (config, item) => config?.ensureNativeAutoHeal !== false && config?.[item.keep] !== false;

/** O Nexo deve manter este item ligado agora? */
export const keepsHealItem = (config, tracker, id) => {
    const item = HEAL_ITEMS.find((entry) => entry.id === id);
    return Boolean(item) && isManaged(config, item) && !tracker?.nativeHealOff?.[id];
};

/**
 * Percebe pelo estado do jogo o que a pessoa mudou: item que estava ligado e apareceu desligado, ou ordem das poções
 * trocada sem pedido do Nexo. Vale para qualquer aparelho, porque quem conta é o servidor.
 * @param {object} tracker Mutado: nativeHealOff, nativeHealSeen, potionList, healNews.
 * @param {object} state Estado da conta.
 * @param {object} ctx config, managesOrder (o Nexo escolhe a ordem), hasCure (há poção ou Revive na mochila) e nowMs.
 */
export function noteHealChanges(tracker, state, { config = {}, managesOrder = false, hasCure = true, nowMs = Date.now() } = {}) {
    const automation = state?.automation;
    if (!automation) return;
    const off = tracker.nativeHealOff ??= {};
    const seen = tracker.nativeHealSeen ??= {};
    for (const item of HEAL_ITEMS) {
        if (automation[item.field] == null) continue;
        const on = Boolean(automation[item.field]);
        if (on || !isManaged(config, item)) {
            delete off[item.id];
            seen[item.id] = on;
        } else if (seen[item.id] && hasCure) {
            // Com a mochila sem cura o próprio jogo pode ter parado: isso não é escolha da pessoa.
            seen[item.id] = false;
            off[item.id] = true;
            (tracker.healNews ??= []).push(item.id);
        }
    }
    if (!Array.isArray(automation.potionIds)) return;
    const list = automation.potionIds.map(Number).join();
    const before = tracker.potionList;
    tracker.potionList = list;
    if (!managesOrder) {
        delete off[POTION_ORDER.id];
        return;
    }
    if (before == null || before === list || off[POTION_ORDER.id]) return;
    const replying = nowMs - Number(tracker.potionOrderSentAt ?? -Infinity) < ORDER_REPLY_MS;
    tracker.potionOrderSentAt = null;
    if (replying || list === tracker.potionOrderAsked) return;
    off[POTION_ORDER.id] = true;
    (tracker.healNews ??= []).push(POTION_ORDER.id);
}

/** O pedido saiu agora: a próxima mudança na ordem das poções é a resposta a ele. */
export function noteAutoSetSent(tracker, frame, state, nowMs = Date.now()) {
    if (Array.isArray(frame?.potionIds) && frame.potionIds.map(Number).join() !== (state?.automation?.potionIds || []).map(Number).join()) {
        tracker.potionOrderSentAt = nowMs;
    }
}

/** O que muda no jogo com este pedido, para a Atividade. */
export function describeAutoSet(frame, state) {
    const now = state?.automation || {};
    const on = HEAL_ITEMS.filter((item) => frame?.[item.field] === true && !now[item.field]).map((item) => item.name);
    const order = Array.isArray(frame?.potionIds) && frame.potionIds.map(Number).join() !== (now.potionIds || []).map(Number).join();
    return { on, order };
}

/** Devolve ao Nexo um item que a pessoa tinha mudado no jogo. */
export function resumeHealItem(tracker, id) {
    if (!isHealId(id)) return false;
    if (tracker.nativeHealOff) delete tracker.nativeHealOff[id];
    if (tracker.nativeHealSeen) delete tracker.nativeHealSeen[id];
    tracker.lastAutoSetAt = 0;
    tracker.nextAutoSetAt = 0;
    if (tracker.retries) delete tracker.retries.autoSet;
    return true;
}

export const describeNativeHeal = (tracker) => ({
    items: [...HEAL_ITEMS, POTION_ORDER].map(({ id, name }) => ({ id, name, off: Boolean(tracker?.nativeHealOff?.[id]) })),
});
