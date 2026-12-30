// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Fila de conexões das contas abertas neste processo: uma abertura de WebSocket por vez, com folga entre contas.
// Sem ela, uma queda do servidor ou da internet faria todas as contas voltarem juntas, do mesmo endereço.

/** Folga entre a conexão de uma conta e a da próxima. */
export const HANDSHAKE_GAP_MS = Object.freeze([5_000, 14_000]);
/** Folga maior quando o servidor avisou que está reiniciando (close code 1012). */
export const RESTART_GAP_MS = Object.freeze([8_000, 20_000]);
/** Degrau entre as contas na abertura do app. */
export const BOOT_STEP_MS = Object.freeze([6_000, 15_000]);
export const SERVER_RESTART_CODE = 1012;

const unit = (rand) => {
    const raw = Number(rand());
    return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.5;
};
const between = ([lo, hi], u) => Math.round(lo + (hi - lo) * u);

/**
 * Atrasos crescentes para abrir as contas: a primeira sai na hora e cada chamada soma um degrau de 6 a 15 s.
 * @returns {() => number} Atraso da próxima conta, em ms.
 */
export function createBootSteps({ enabled = !process.env.NODE_TEST_CONTEXT, rand = Math.random } = {}) {
    let total = null;
    return () => {
        if (total === null || !enabled) total = 0;
        else total += between(BOOT_STEP_MS, unit(rand));
        return total;
    };
}

/**
 * Portão de conexão por ordem de chegada. Uma conta nunca espera por si mesma: sozinha, reconecta na hora
 * (a espera crescente entre tentativas continua com quem chama).
 */
export function createReconnectGate({
    enabled = !process.env.NODE_TEST_CONTEXT,
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    rand = Math.random,
} = {}) {
    let queue = []; // { account, code, u, run }
    let last = null; // { account, code, at } da última conexão liberada
    let timer = null;

    const gapFor = (entry, previousCode) => {
        const restarting = entry.code === SERVER_RESTART_CODE || previousCode === SERVER_RESTART_CODE;
        return between(restarting ? RESTART_GAP_MS : HANDSHAKE_GAP_MS, entry.u);
    };
    const headWaitMs = () => {
        const entry = queue[0];
        if (!entry || !last || last.account === entry.account) return 0;
        const gap = gapFor(entry, last.code);
        // O teto cobre o relógio do PC voltando no tempo.
        return Math.min(gap, Math.max(0, last.at + gap - now()));
    };
    const open = (entry) => {
        last = { account: entry.account, code: entry.code, at: now() };
        return entry.run();
    };
    const drop = (account) => {
        const before = queue.length;
        queue = queue.filter((entry) => entry.account !== account);
        return queue.length !== before;
    };
    const arm = () => {
        clearTimer(timer);
        timer = null;
        if (!queue.length) return;
        timer = setTimer(() => {
            timer = null;
            if (headWaitMs() <= 0) {
                const entry = queue.shift();
                try { if (entry) open(entry); } catch { /* a falha de uma conta não trava a vez das outras */ }
            }
            arm();
        }, headWaitMs());
        timer?.unref?.();
    };
    const waitMs = (account) => {
        const index = queue.findIndex((entry) => entry.account === account);
        if (index < 0) return 0;
        let total = headWaitMs();
        for (let i = 1; i <= index; i += 1) {
            if (queue[i].account !== queue[i - 1].account) total += gapFor(queue[i], queue[i - 1].code);
        }
        return total;
    };

    return {
        enabled: Boolean(enabled),
        /**
         * Pede a vez para conectar. Com a vez livre (ou `immediate`, para o clique da pessoa), `run` sai na hora,
         * antes de esta função voltar. Um pedido novo da mesma conta substitui o que ela tinha na fila.
         * @param {{ account: any, run: () => any, code?: number, immediate?: boolean }} request `code` é o do fechamento.
         * @returns {number} 0 se já conectou, ou quantos ms faltam para a vez dela.
         */
        request({ account, run, code = 0, immediate = false }) {
            const entry = { account, run, code: Number(code) || 0, u: 0 };
            if (!enabled) {
                run();
                return 0;
            }
            const queued = queue.find((item) => item.account === account);
            if (queued && !immediate) {
                Object.assign(queued, { run, code: entry.code });
                arm();
                return waitMs(account);
            }
            drop(account);
            entry.u = unit(rand);
            queue.push(entry);
            if (immediate || (queue.length === 1 && headWaitMs() <= 0)) {
                drop(account);
                try { open(entry); } finally { arm(); }
                return 0;
            }
            arm();
            return waitMs(account);
        },
        /** Tira a conta da fila: pausa, sessão assumida em outro lugar, stop ou dispose. */
        cancel(account) {
            if (!drop(account)) return false;
            arm();
            return true;
        },
        waitMs,
    };
}

/** O portão de todas as contas deste processo. */
export const sharedReconnectGate = createReconnectGate();
