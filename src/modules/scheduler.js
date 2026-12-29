// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Agendador central: um laço só (tickMs) que dispara tarefas quando chega a hora de cada uma.
// Cada tarefa tem período, prioridade (maior começa primeiro quando várias vencem juntas) e uma trava
// própria: se a rodada anterior ainda não terminou, a próxima é pulada (sem sobreposição).
// Relógio e timers são injetáveis para testar sem esperar.
export const createScheduler = ({
    now = () => Date.now(),
    setIntervalFn = (fn, ms) => setInterval(fn, ms),
    clearIntervalFn = (id) => clearInterval(id),
    tickMs = 100,
    jitterRatio = 0,
    rand = Math.random,
    onError = (id, err) => console.error(`[PokeBot] tarefa "${id}" falhou:`, err),
} = {}) => {
    const tasks = new Map();
    let timer = null;
    let paused = false;
    let disposed = false;
    const ratio = Number.isFinite(Number(jitterRatio)) && Number(jitterRatio) > 0
        ? Math.min(0.5, Number(jitterRatio))
        : 0;
    const nextDelay = (period) => {
        if (ratio <= 0) return period;
        const raw1 = typeof rand === 'function' ? Number(rand()) : Math.random();
        const raw2 = typeof rand === 'function' ? Number(rand()) : Math.random();
        const r1 = Number.isFinite(raw1) ? Math.min(0.9999999, Math.max(0, raw1)) : 0.5;
        const r2 = Number.isFinite(raw2) ? Math.min(0.9999999, Math.max(0, raw2)) : 0.5;
        const jittered = period * (1 + (((r1 + r2) / 2) * 2 - 1) * ratio);
        return Math.round(Math.max(50, period * 0.5, jittered));
    };

    const add = ({ id, everyMs, run, priority = 0, enabled = () => true, runImmediately = false }) => {
        if (disposed) return false;
        if (tasks.has(id)) throw new Error(`tarefa duplicada: ${id}`);
        const period = Number(everyMs);
        if (!Number.isFinite(period) || period <= 0) {
            throw new RangeError(`everyMs inválido para tarefa "${id}": ${everyMs}`);
        }
        tasks.set(id, { id, everyMs: period, run, priority, enabled, busy: false, nextAt: now() + (runImmediately ? 0 : nextDelay(period)) });
        return true;
    };

    const remove = (id) => tasks.delete(id);

    const runTask = async (task) => {
        task.busy = true;
        try {
            await task.run();
        } catch (err) {
            try {
                onError(task.id, err);
            } catch {
                // evita unhandled rejection se onError também falhar
            }
        } finally {
            task.busy = false;
        }
    };

    // Dispara o que venceu; devolve uma Promise que termina quando essas rodadas acabam (útil nos testes)
    const tick = () => {
        if (disposed || paused) return Promise.resolve();
        const t = now();
        const due = [...tasks.values()]
            .filter((task) => !task.busy && task.nextAt <= t)
            .sort((a, b) => b.priority - a.priority || a.nextAt - b.nextAt);
        const started = [];
        for (const task of due) {
            task.nextAt = t + nextDelay(task.everyMs);
            if (!task.enabled()) continue;
            started.push(runTask(task));
        }
        return Promise.all(started);
    };

    const start = () => {
        if (disposed || timer !== null) return;
        timer = setIntervalFn(tick, tickMs);
    };

    const dispose = () => {
        disposed = true;
        if (timer !== null) clearIntervalFn(timer);
        timer = null;
        tasks.clear();
    };

    return {
        add,
        remove,
        tick,
        start,
        dispose,
        pause: () => { paused = true; },
        resume: () => { paused = false; },
        isPaused: () => paused,
        list: () => [...tasks.keys()],
    };
};
