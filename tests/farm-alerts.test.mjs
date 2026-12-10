import assert from 'node:assert/strict';
import test from 'node:test';
import { createFarmAlertMonitor, normalizeFarmAlerts } from '../src/modules/farm-alerts.mjs';

const start = 1_000_000;
function snapshot(seconds, options, { gold = 0, stock = 20, account = 'acc', status = 'connected', blocked = false } = {}) {
    return {
        status,
        session: { contaId: account },
        config: { farmAlerts: normalizeFarmAlerts(options) },
        lastGameDataAt: start + seconds * 1000,
        stats: { netGold: gold, uptimeSec: seconds, kills: seconds / 2 },
        farmAlertData: { ballId: 2, ballQty: stock, ballUse: { 2: seconds / 10 }, restockBlocked: blocked },
    };
}

test('alertas desligados por padrão e limites normalizados para perfis antigos', () => {
    assert.deepEqual(normalizeFarmAlerts(), {
        loss: false, lowStock: false, emptyStock: false, connection: false, blocked: false,
        windowMinutes: 10, lossPerHour: 5000, lowQty: 10,
    });
    assert.equal(normalizeFarmAlerts({ windowMinutes: 300 }).windowMinutes, 60);
});

test('prejuízo exige atividade em duas metades, ignora gasto isolado e não atravessa contas', () => {
    const monitor = createFarmAlertMonitor();
    const pref = { loss: true, windowMinutes: 2, lossPerHour: 100 };
    const results = [];
    for (let seconds = 0; seconds <= 180; seconds += 10) {
        const now = start + seconds * 1000;
        const loss = monitor(1, snapshot(seconds, pref, { gold: -seconds * 2 }), now);
        const isolated = monitor(2, snapshot(seconds, pref, { gold: seconds >= 70 ? -500 : 0 }), now);
        assert.equal(isolated.length, 0);
        if (loss.length) results.push([seconds, loss[0].title]);
    }
    assert.deepEqual(results, [[130, 'Prejuízo no farm']]);
});

test('estoque e conexão confirmam espera, deduplicam e podem alertar após recuperação', () => {
    const monitor = createFarmAlertMonitor();
    const pref = { lowStock: true, emptyStock: true, connection: true, blocked: true };
    const step = (at, change) => monitor(1, snapshot(at, pref, change), start + at * 1000);
    assert.deepEqual(step(0, { stock: 2 }), []);
    assert.match(step(10, { stock: 2 })[0].text, /Great Ball · 2/);
    assert.deepEqual(step(30, { stock: 2 }), []);
    assert.deepEqual(step(35, { stock: 20 }), []);
    assert.deepEqual(step(40, { stock: 7 }), []);
    assert.deepEqual(step(55, { stock: 7 }), []);
    assert.equal(step(70, { stock: 7 })[0].title, 'Estoque baixo');
    assert.deepEqual(step(80, { stock: 0, blocked: true }), []);
    assert.deepEqual(step(90, { stock: 0, blocked: true }).map((event) => event.title), ['Estoque zerado', 'Reposição bloqueada']);
    assert.deepEqual(step(100, { status: 'paused' }), []);
    assert.deepEqual(step(110, { status: 'error' }), []);
    assert.equal(step(120, { status: 'error' })[0].section, 'connections');
    assert.deepEqual(step(130, { status: 'connected' }), []);
    assert.deepEqual(step(140, { status: 'error', account: 'different' }), []);
});
