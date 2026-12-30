import test from 'node:test';
import assert from 'node:assert/strict';
import { createBootSteps, createReconnectGate, sharedReconnectGate } from '../src/headless/reconnect-gate.mjs';
import { runHeadlessFarm } from '../src/headless/cli-runner.mjs';

const makeGate = ({ u = 0, enabled = true } = {}) => {
    let t = 1_000_000;
    let seq = 0;
    const timers = new Map();
    const opened = [];
    const gate = createReconnectGate({
        enabled,
        now: () => t,
        rand: typeof u === 'function' ? u : () => u,
        setTimer: (fn, ms) => { seq += 1; timers.set(seq, { fn, at: t + ms }); return seq; },
        clearTimer: (id) => { timers.delete(id); },
    });
    const start = t;
    return {
        gate,
        opened,
        timers,
        ask: (account, opts = {}) => gate.request({ account, run: () => opened.push([account, t - start]), ...opts }),
        setClock: (ms) => { t = start + ms; },
        advance: (ms) => {
            const end = t + ms;
            for (;;) {
                const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                timers.delete(next[0]);
                t = Math.max(t, next[1].at);
                next[1].fn();
            }
            t = end;
        },
    };
};

test('quatro contas que caem juntas voltam uma por vez, na ordem de chegada', () => {
    const { ask, opened, advance, timers } = makeGate({ u: 0.5 });
    assert.equal(ask(1), 0);
    assert.equal(ask(2), 9_500);
    assert.equal(ask(3), 19_000);
    assert.equal(ask(4), 28_500);
    assert.deepEqual(opened, [[1, 0]]);
    advance(60_000);
    assert.deepEqual(opened, [[1, 0], [2, 9_500], [3, 19_000], [4, 28_500]]);
    assert.equal(timers.size, 0);
});

test('a folga fica entre 5 e 14 s, e entre 8 e 20 s com o servidor reiniciando', () => {
    for (const [u, code, gap] of [[0, 0, 5_000], [1, 0, 14_000], [0, 1012, 8_000], [1, 1012, 20_000]]) {
        const { ask } = makeGate({ u });
        ask(1, { code });
        assert.equal(ask(2, { code }), gap);
    }
    const mixed = makeGate({ u: 0 });
    mixed.ask(1, { code: 1012 });
    assert.equal(mixed.ask(2), 8_000, 'a conexão anterior já avisou do reinício');
});

test('uma conta sozinha nunca espera, nem quando reconecta em seguida', () => {
    const { ask, opened, advance } = makeGate();
    ask(1);
    advance(200);
    assert.equal(ask(1, { code: 1012 }), 0);
    assert.deepEqual(opened, [[1, 0], [1, 200]]);
});

test('o clique da pessoa sai na hora, tira o pedido antigo da fila e segura as outras contas', () => {
    const { ask, opened, advance } = makeGate();
    ask(1);
    ask(2);
    ask(3);
    advance(1_000);
    assert.equal(ask(3, { immediate: true }), 0);
    advance(60_000);
    assert.deepEqual(opened, [[1, 0], [3, 1_000], [2, 6_000]]);
});

test('cancelar tira a conta da fila e a próxima não herda a espera dela', () => {
    const { ask, gate, opened, advance, timers } = makeGate();
    ask(1);
    ask(2);
    ask(3);
    assert.equal(gate.cancel(2), true);
    assert.equal(gate.cancel(2), false);
    assert.equal(gate.waitMs(3), 5_000);
    advance(60_000);
    assert.deepEqual(opened, [[1, 0], [3, 5_000]]);
    ask(4);
    ask(5);
    gate.cancel(5);
    assert.equal(timers.size, 0, 'nenhum timer sobra depois do cancelamento');
});

test('pedido repetido da mesma conta vira um só, com a ação mais nova e o mesmo lugar', () => {
    const { ask, gate, opened, advance } = makeGate();
    ask(1);
    ask(2);
    ask(3);
    advance(2_000);
    let fresh = 0;
    assert.equal(gate.request({ account: 2, run: () => { fresh += 1; } }), 3_000);
    advance(60_000);
    assert.equal(fresh, 1);
    assert.deepEqual(opened, [[1, 0], [3, 10_000]]);
});

test('a falha de uma conta não trava as outras, e o relógio voltando não estica a espera', () => {
    const { ask, gate, opened, advance, setClock } = makeGate();
    ask(1);
    gate.request({ account: 2, run: () => { throw new Error('sem rede'); } });
    ask(3);
    advance(30_000);
    assert.deepEqual(opened, [[1, 0], [3, 10_000]]);
    setClock(-3_600_000);
    assert.equal(ask(4), 5_000);
});

test('nos testes o portão compartilhado fica desligado e tudo sai na hora', () => {
    assert.equal(sharedReconnectGate.enabled, false);
    const { ask, opened, timers } = makeGate({ enabled: false });
    ask(1);
    ask(2);
    assert.deepEqual(opened, [[1, 0], [2, 0]]);
    assert.equal(timers.size, 0);
});

test('degraus da abertura: a primeira conta sai na hora e as outras de 6 a 15 s depois da anterior', () => {
    for (const [u, step] of [[0, 6_000], [1, 15_000]]) {
        const next = createBootSteps({ enabled: true, rand: () => u });
        assert.deepEqual([next(), next(), next(), next()], [0, step, 2 * step, 3 * step]);
    }
    const off = createBootSteps({ enabled: false });
    assert.deepEqual([off(), off()], [0, 0]);
});

test('Terminal: ping fixo a cada 25 s, reconexão pelo portão, e a fila é solta ao encerrar', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
    const original = globalThis.WebSocket;
    const sockets = [];
    globalThis.WebSocket = class {
        constructor() { this.readyState = 1; this.sent = []; this.on = {}; sockets.push(this); }
        addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
        send(data) { this.sent.push({ ...JSON.parse(data), at: Date.now() }); }
        close(code = 1000) { this.readyState = 3; this.emit('close', { code }); }
        emit(type, event) { for (const fn of this.on[type] || []) fn(event); }
    };
    const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };
    const requests = [];
    const cancelled = [];
    const reconnectGate = {
        request: (req) => { requests.push(req); if (req.immediate) req.run(); return 0; },
        cancel: (account) => { cancelled.push(account); },
    };
    try {
        const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const jwt = `${part({ alg: 'HS256' })}.${part({ sub: '1', exp: Math.floor(Date.now() / 1000) + 86_400 })}.sig`;
        const done = runHeadlessFarm(['--nick', 'tester', '--token', jwt, '--no-lives', '--duration', '200'],
            { disableBrowserProfileSync: true, humanize: true, reconnectGate });
        await flush();
        assert.equal(requests.length, 1);
        assert.equal(requests[0].immediate, true);
        const [ws] = sockets;
        ws.emit('open', {});
        const openedAt = Date.now();
        for (let i = 0; i < 100; i += 1) {
            t.mock.timers.tick(1_000);
            if (i % 5 === 0) ws.emit('message', { data: '{"t":"campo"}' }); // mantém o vigia de 35 s satisfeito
        }
        assert.deepEqual(ws.sent.filter((f) => f.t === 'ping').map((f) => f.at - openedAt), [25_000, 50_000, 75_000, 100_000]);

        ws.close(1012);
        t.mock.timers.tick(16_000);
        await flush();
        assert.equal(requests.length, 2);
        assert.equal(requests[1].code, 1012);
        assert.equal(requests[1].account, requests[0].account);
        assert.equal(sockets.length, 1, 'não conecta antes da vez');
        requests[1].run();
        assert.equal(sockets.length, 2);

        t.mock.timers.tick(100_000);
        await flush();
        t.mock.timers.tick(5_000);
        assert.equal(await done, 0);
        assert.ok(cancelled.includes(requests[0].account));
    } finally {
        globalThis.WebSocket = original;
    }
});
