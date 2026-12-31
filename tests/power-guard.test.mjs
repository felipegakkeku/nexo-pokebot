import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPowerScript, createPowerGuard } from '../src/desktop/power-guard.mjs';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const pidsIn = (script) => /foreach \(\$id in @\(([\d,]*)\)\)/.exec(script)[1].split(',').filter(Boolean).map(Number);

function setup(t, { processes, run, ...options }) {
    const calls = [];
    const logs = [];
    const guard = createPowerGuard({
        getProcesses: () => processes, platform: 'win32', delayMs: 2, recheckMs: 10_000, log: (m) => logs.push(m),
        run: async (script) => { const pids = pidsIn(script); calls.push(pids); return run ? run(pids) : pids.join('\r\n'); },
        ...options,
    });
    t.after(() => guard.stop());
    return { guard, calls, logs };
}

test('o script só leva números de processo e recusa a economia sem forçar nada além disso', () => {
    const script = buildPowerScript([1200, '1300', '5; calc', 0, 4, -1, NaN]);
    assert.deepEqual(pidsIn(script), [1200, 1300]);
    assert.match(script, /Control = 5; \$s\.Value = 0/);
    assert.match(script, /-eq 'Idle'/);
});

test('protege cada processo uma vez, inclusive o que aparece depois', async (t) => {
    const processes = [{ pid: 100, creationTime: 1 }, { pid: 200, creationTime: 1 }];
    const { guard, calls } = setup(t, { processes, recheckMs: 5 });
    guard.start();
    await wait(60);
    assert.deepEqual(calls, [[100, 200]]);
    processes.push({ pid: 300, creationTime: 9 });
    processes[0] = { pid: 100, creationTime: 5 }; // o Windows reaproveitou o número
    await wait(60);
    assert.deepEqual(calls, [[100, 200], [100, 300]]);
});

test('ao sair da tela refaz em todos; processo que não aceitou é tentado de novo', async (t) => {
    const processes = [{ pid: 100, creationTime: 1 }, { pid: 200, creationTime: 1 }];
    const { guard, calls } = setup(t, { processes, run: (pids) => String(pids[0]) });
    guard.start();
    await wait(30);
    guard.start();
    await wait(30);
    guard.reapply();
    guard.reapply();
    await wait(30);
    assert.deepEqual(calls, [[100, 200], [200], [100, 200]]);
});

test('PowerShell bloqueado avisa uma vez no log e não fica insistindo', async (t) => {
    const { guard, calls, logs } = setup(t, { processes: [{ pid: 100, creationTime: 1 }], recheckMs: 5, run: () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } });
    guard.start();
    await wait(60);
    assert.equal(calls.length, 1);
    assert.equal(logs.length, 1);
});

test('fora do Windows não faz nada, e parar cancela o que estava marcado', async (t) => {
    const other = setup(t, { processes: [{ pid: 100 }], platform: 'linux' });
    other.guard.start();
    other.guard.reapply();
    const stopped = setup(t, { processes: [{ pid: 100 }] });
    stopped.guard.start();
    stopped.guard.stop();
    await wait(30);
    assert.deepEqual([...other.calls, ...stopped.calls], []);
});
