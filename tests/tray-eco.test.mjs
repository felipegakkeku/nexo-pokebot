import assert from 'node:assert/strict';
import test from 'node:test';
import { TRAY_ECO_DELAY_MS, createTrayEco } from '../src/desktop/tray-eco.mjs';

function setup(t, { enabled = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const s = { enabled, open: new Set([1, 2, 3]), paused: new Set([3]), entered: 0 };
    const eco = createTrayEco({
        isEnabled: () => s.enabled,
        hasGames: () => s.open.size > 0,
        farmingGames: () => [...s.open].filter((a) => !s.paused.has(a)),
        canReopen: (a) => !s.open.has(a) && !s.paused.has(a),
        enter: () => { s.entered += 1; },
    });
    return { s, eco, tick: (ms) => t.mock.timers.tick(ms) };
}

test('eco na bandeja: entra depois do tempo e reabre só o que farmava', (t) => {
    const { s, eco, tick } = setup(t);
    eco.setOnScreen(false);
    tick(TRAY_ECO_DELAY_MS - 1);
    assert.equal(s.entered, 0);
    tick(1);
    assert.equal(s.entered, 1);
    assert.equal(eco.isActive(), true);
    s.open.clear();
    assert.deepEqual(eco.takeReopen(), [], 'nada reabre com o Hub escondido');
    s.paused.add(2); // pausada pelo menu da bandeja enquanto o Hub estava fora
    eco.setOnScreen(true);
    assert.equal(eco.isActive(), false);
    assert.deepEqual(eco.takeReopen(), [1]);
    assert.deepEqual(eco.takeReopen(), [], 'entrega uma vez só');
});

test('eco na bandeja: ida rápida, opção desligada e sem jogo não fecham nada', (t) => {
    const { s, eco, tick } = setup(t);
    eco.setOnScreen(false);
    tick(30_000);
    eco.setOnScreen(true);
    tick(TRAY_ECO_DELAY_MS * 2);
    assert.equal(s.entered, 0);

    s.enabled = false;
    eco.setOnScreen(false);
    tick(TRAY_ECO_DELAY_MS * 2);
    assert.equal(s.entered, 0);

    // Ligada pelo menu com o Hub já na bandeja: começa a contar dali
    s.enabled = true;
    eco.refresh();
    tick(TRAY_ECO_DELAY_MS);
    assert.equal(s.entered, 1);

    eco.setOnScreen(true);
    s.open.clear();
    eco.setOnScreen(false);
    tick(TRAY_ECO_DELAY_MS);
    assert.equal(s.entered, 1);
});

test('eco na bandeja: minimize seguido de hide não reinicia a contagem', (t) => {
    const { s, eco, tick } = setup(t);
    eco.setOnScreen(false);
    tick(40_000);
    eco.setOnScreen(false);
    tick(20_000);
    assert.equal(s.entered, 1);
});
