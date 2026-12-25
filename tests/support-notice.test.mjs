import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const box = { module: { exports: {} } };
vm.runInNewContext(readFileSync(new URL('../src/electron/support-notice.js', import.meta.url), 'utf8'), box);
const { isDue, AFTER_OPEN_MS, EVERY_MS, AFTER_SUPPORT_MS } = box.module.exports;
const T = Date.UTC(2026, 11, 25);
const opened = T - AFTER_OPEN_MS;

test('convite de apoio: espera o Hub ficar aberto um tempo', () => {
    assert.equal(isDue({}, T, opened), true);
    assert.equal(isDue({}, T, opened + 1000), false);
});

test('convite de apoio: uma vez por semana e nunca se a pessoa desligou', () => {
    assert.equal(isDue({ nextAt: T + EVERY_MS }, T, opened), false);
    assert.equal(isDue({ nextAt: T + EVERY_MS }, T + EVERY_MS, opened), true);
    assert.equal(isDue({ off: true, nextAt: 0 }, T, opened), false);
});

test('convite de apoio: relógio que voltou no tempo não cala o convite', () => {
    assert.equal(isDue({ nextAt: T + AFTER_SUPPORT_MS }, T, opened), false);
    assert.equal(isDue({ nextAt: T + 400 * 86_400_000 }, T, opened), true);
});
