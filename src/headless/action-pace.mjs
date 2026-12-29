// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Ritmo comum às contas abertas neste app, só para o que mexe com outros jogadores (Mercado, Leilão, PvP,
// Ginásio e troca de hunt no Top Catch). Uma conta sozinha nunca espera por si mesma.

import { sampleHumanUnit } from './human-timing.mjs';

/** Intervalo minimo entre a ação de uma conta e a de outra conta. */
export const ACCOUNT_GAP_MS = 5_000;
/** Folga humana adicional sorteada acima do piso entre contas diferentes. */
export const ACCOUNT_GAP_JITTER_MS = 3_800;
/** Intervalo minimo entre cliques de menu/manutencao de contas diferentes (simula foco de aba unico). */
export const MENU_ACCOUNT_GAP_MS = 1_500;
/** Folga humana adicional para foco de menu entre contas diferentes (total 1.5s a 4.1s). */
export const MENU_ACCOUNT_GAP_JITTER_MS = 2_600;
// Tempo máximo que uma conta segura a vez enquanto confere no jogo se a ação ainda vale.
const TURN_HOLD_MS = 12_000;

/**
 * Fila única por ordem de chegada; `urgent` passa na frente. `run(delayed)` executa a ação e devolve true se enviou,
 * false se ela não vale mais (a vez passa sem gastar o intervalo) ou 'hold' para segurar a vez enquanto confere;
 * depois disso o mesmo pedido (account + key) sai na hora, ou `release` devolve a vez.
 */
export function createActionPace({
    gapMs = ACCOUNT_GAP_MS,
    gapJitterMs = process.env.NODE_TEST_CONTEXT ? 0 : ACCOUNT_GAP_JITTER_MS,
    holdMs = TURN_HOLD_MS,
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    rand = Math.random,
} = {}) {
    const jitter = Math.max(0, Number(gapJitterMs) || 0);
    let queue = [];
    let last = null; // { account, at, gapMs } da última ação enviada
    let held = null; // { account, key, until }
    let timer = null;
    let running = false;

    const holds = (account, key) => Boolean(held && held.account === account && held.key === key);
    const waitMs = (account) => {
        if (held && now() >= held.until) held = null;
        if (held) return held.account === account ? 0 : Math.max(0, held.until - now());
        // O teto cobre o relógio do PC voltando no tempo.
        const currentGap = last?.gapMs ?? gapMs;
        return last && last.account !== account ? Math.min(currentGap, Math.max(0, last.at + currentGap - now())) : 0;
    };
    const attempt = (entry, delayed) => {
        running = true;
        let result = false;
        try { result = entry.run(delayed); } finally { running = false; }
        if (result === 'hold') {
            held = { account: entry.account, key: entry.key, until: now() + holdMs };
            return 'held';
        }
        if (holds(entry.account, entry.key)) held = null;
        if (result !== true) {
            entry.onDrop?.();
            return 'dropped';
        }
        const nextGap = gapMs + (jitter > 0 ? Math.round(sampleHumanUnit(rand) * jitter) : 0);
        last = { account: entry.account, at: now(), gapMs: nextGap };
        return 'sent';
    };
    const pump = () => {
        if (running) return;
        clearTimer(timer);
        timer = null;
        while (queue.length) {
            const index = Math.max(0, queue.findIndex((entry) => entry.urgent));
            const wait = waitMs(queue[index].account);
            if (wait > 0) {
                timer = setTimer(pump, wait);
                timer?.unref?.();
                return;
            }
            const [entry] = queue.splice(index, 1);
            try { attempt(entry, true); } catch { /* a falha de uma conta não trava a vez das outras */ }
        }
    };

    return {
        /** @returns {'sent'|'queued'|'dropped'|'held'} */
        request({ account, key, run, urgent = false, onDrop = null }) {
            const wait = waitMs(account);
            if (!running && (holds(account, key) || (!queue.length && wait === 0))) {
                const result = attempt({ account, key, run, onDrop }, false);
                pump();
                return result;
            }
            const same = queue.find((entry) => entry.account === account && entry.key === key);
            if (same) Object.assign(same, { run, onDrop, urgent: same.urgent || urgent });
            else queue.push({ account, key, run, urgent, onDrop });
            pump();
            return 'queued';
        },
        /** Devolve a vez segurada sem gastar o intervalo. */
        release(account, key) {
            if (!holds(account, key)) return;
            held = null;
            pump();
        },
        /** Tira da fila tudo da conta (ou só um tipo): queda, pausa ou opção desligada. */
        cancel(account, key = null) {
            const out = (entry) => entry.account === account && (key === null || entry.key === key);
            const gone = queue.filter(out);
            queue = queue.filter((entry) => !out(entry));
            if (held?.account === account && (key === null || held.key === key)) held = null;
            for (const entry of gone) entry.onDrop?.();
            pump();
        },
    };
}

/** O ritmo de todas as contas deste processo. */
export const sharedActionPace = createActionPace({
    gapJitterMs: process.env.NODE_TEST_CONTEXT ? 0 : ACCOUNT_GAP_JITTER_MS,
});

/** Ritmo de foco de tela para menus/manutencao entre contas diferentes (uma conta sozinha nunca espera). */
export const sharedMenuPace = createActionPace({
    gapMs: MENU_ACCOUNT_GAP_MS,
    gapJitterMs: process.env.NODE_TEST_CONTEXT ? 0 : MENU_ACCOUNT_GAP_JITTER_MS,
});
