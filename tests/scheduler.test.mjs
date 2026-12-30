import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler } from '../src/modules/scheduler.js';

// Relógio e timer falsos: o teste controla o tempo, sem esperar
const makeClock = () => {
    let t = 1000;
    let cb = null;
    let dueAt = Infinity;
    return {
        now: () => t,
        advance: (ms) => { t += ms; },
        deps: { now: () => t, setTimeoutFn: (fn, ms) => { cb = fn; dueAt = t + ms; return 1; }, clearTimeoutFn: () => { cb = null; }, onError: () => {} },
        hasTimer: () => cb !== null,
        sleepMs: () => (cb ? dueAt - t : null),
        // Anda até o timer armado e o dispara, como o navegador faria.
        fire: () => { const fn = cb; t = Math.max(t, dueAt); cb = null; fn(); },
    };
};

test('roda a tarefa só quando o período vence', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let runs = 0;
    s.add({ id: 'a', everyMs: 1000, run: () => { runs++; } });
    await s.tick();
    assert.equal(runs, 0);
    clock.advance(1000);
    await s.tick();
    assert.equal(runs, 1);
    await s.tick(); // mesma hora: não repete
    assert.equal(runs, 1);
    clock.advance(1000);
    await s.tick();
    assert.equal(runs, 2);
});

test('não sobrepõe: se a rodada anterior ainda roda, pula', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let runs = 0;
    let release;
    s.add({ id: 'lenta', everyMs: 100, run: () => { runs++; return new Promise((r) => { release = r; }); } });
    clock.advance(100);
    const first = s.tick();
    clock.advance(100);
    await s.tick(); // a primeira ainda não terminou
    assert.equal(runs, 1);
    release();
    await first;
    clock.advance(100);
    const next = s.tick();
    assert.equal(runs, 2);
    release();
    await next;
});

test('uma tarefa que falha não derruba as outras nem a si mesma', async () => {
    const clock = makeClock();
    const errors = [];
    const s = createScheduler({ ...clock.deps, onError: (id) => errors.push(id) });
    let ok = 0;
    s.add({ id: 'ruim', everyMs: 100, run: () => { throw new Error('x'); } });
    s.add({ id: 'boa', everyMs: 100, run: () => { ok++; } });
    clock.advance(100);
    await s.tick();
    clock.advance(100);
    await s.tick();
    assert.deepEqual(errors, ['ruim', 'ruim']);
    assert.equal(ok, 2);
});

test('prioridade maior começa primeiro quando vencem juntas', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    const order = [];
    s.add({ id: 'baixa', everyMs: 100, priority: 0, run: () => { order.push('baixa'); } });
    s.add({ id: 'alta', everyMs: 100, priority: 5, run: () => { order.push('alta'); } });
    clock.advance(100);
    await s.tick();
    assert.deepEqual(order, ['alta', 'baixa']);
});

test('pausa global e enabled() seguram a tarefa sem perder o ritmo', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let on = false;
    let runs = 0;
    s.add({ id: 'a', everyMs: 100, enabled: () => on, run: () => { runs++; } });
    clock.advance(100);
    await s.tick();
    assert.equal(runs, 0, 'desabilitada');
    on = true;
    s.pause();
    clock.advance(100);
    await s.tick();
    assert.equal(runs, 0, 'pausada');
    s.resume();
    await s.tick();
    assert.equal(runs, 1);
});

test('dispose para o timer e descarta as tarefas', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let runs = 0;
    s.add({ id: 'a', everyMs: 100, run: () => { runs++; } });
    s.start();
    assert.equal(clock.hasTimer(), true);
    s.dispose();
    assert.equal(clock.hasTimer(), false);
    clock.advance(500);
    await s.tick();
    assert.equal(runs, 0);
    assert.deepEqual(s.list(), []);
});

test('dorme até a próxima tarefa em vez de acordar a cada 100 ms', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    const runs = [];
    s.add({ id: 'a', everyMs: 1000, run: () => { runs.push(clock.now()); } });
    s.add({ id: 'b', everyMs: 2500, run: () => { runs.push(clock.now()); } });
    assert.equal(clock.hasTimer(), false, 'antes do start não há timer');
    s.start();
    assert.equal(clock.sleepMs(), 1000);
    let wakes = 0;
    while (clock.now() < 6000) { clock.fire(); wakes += 1; await Promise.resolve(); }
    assert.deepEqual(runs, [2000, 3000, 3500, 4000, 5000, 6000, 6000]);
    assert.ok(wakes <= 7, `acordou ${wakes} vezes`);
    s.dispose();
    assert.equal(clock.hasTimer(), false);
});

test('tarefa adicionada depois do start adianta o timer, e o piso de 100 ms vale', () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    s.start();
    assert.equal(clock.hasTimer(), false, 'sem tarefa não há por que acordar');
    s.add({ id: 'longa', everyMs: 60_000, run: () => {} });
    assert.equal(clock.sleepMs(), 5000, 'teto do sono');
    s.add({ id: 'curta', everyMs: 700, run: () => {} });
    assert.equal(clock.sleepMs(), 700);
    s.add({ id: 'ja', everyMs: 700, runImmediately: true, run: () => {} });
    assert.equal(clock.sleepMs(), 100);
});

test('pausar solta o timer, retomar arma de novo e a tarefa vencida sai uma vez', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let runs = 0;
    s.add({ id: 'a', everyMs: 1000, run: () => { runs++; } });
    s.start();
    s.pause();
    assert.equal(clock.hasTimer(), false);
    clock.advance(10_000);
    s.resume();
    assert.equal(clock.sleepMs(), 100);
    clock.fire();
    await Promise.resolve();
    assert.equal(runs, 1, 'sem rajada das rodadas perdidas');
    assert.equal(clock.sleepMs(), 1000);
});

test('tarefa em andamento não mantém o timer acordado e volta quando termina', async () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    let release;
    let runs = 0;
    s.add({ id: 'lenta', everyMs: 200, run: () => { runs++; return new Promise((r) => { release = r; }); } });
    s.start();
    clock.fire();
    assert.equal(runs, 1);
    assert.equal(clock.hasTimer(), false);
    clock.advance(5000);
    release();
    await new Promise((r) => setImmediate(r));
    assert.equal(clock.sleepMs(), 100);
    clock.fire();
    assert.equal(runs, 2);
    release();
});

test('enabled() que lança não para o agendador', () => {
    const clock = makeClock();
    const s = createScheduler(clock.deps);
    s.add({ id: 'a', everyMs: 500, enabled: () => { throw new Error('x'); }, run: () => {} });
    s.start();
    assert.throws(() => clock.fire(), /x/);
    assert.equal(clock.sleepMs(), 500);
});
