import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../src/electron/renderer.html', import.meta.url), 'utf8');
const hubUi = readFileSync(new URL('../src/electron/hub-ui.js', import.meta.url), 'utf8');

test('configuracoes: todo card de configuracao tem grupo valido e todo grupo tem botao', () => {
    const pills = new Set([...html.matchAll(/data-settings-group="([a-z]+)"/g)].map((m) => m[1]));
    const cards = [...html.matchAll(/<div class="card"[^>]*data-card="([A-Za-z]+)"[^>]*data-config-group="([a-z]+)"/g)];
    assert.ok(cards.length >= 12, 'cards de configuracao marcados com grupo');
    for (const [, card, group] of cards) assert.ok(pills.has(group), `${card}: grupo ${group} sem botao`);
    for (const pill of pills) assert.ok(cards.some(([, , group]) => group === pill), `grupo ${pill} sem nenhum card`);
});

test('configuracoes: a janela monta todos os cards marcados com grupo', () => {
    const listed = hubUi.match(/CONFIG_CARDS = \[([^\]]+)\]/)[1].match(/'([A-Za-z]+)'/g).map((x) => x.slice(1, -1));
    const marked = [...html.matchAll(/data-card="([A-Za-z]+)"[^>]*data-config-group=/g)].map((m) => m[1]);
    assert.deepEqual([...listed].sort(), [...marked].sort());
});

test('configuracoes: ids dos controles nao se repetem', () => {
    const ids = [...html.matchAll(/\sid="(c[A-Z][A-Za-z0-9]*)"/g)].map((m) => m[1]);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(dup, []);
});

test('configuracoes: parametros dependentes ficam logo apos o interruptor que os liga', () => {
    const pairs = { cRestock: 'cTargetBalls', cPrey: 'cPreySelection', cIncubator: 'cIncubatorFirst', cAutoBossEnabled: 'cAutoBossPrize',
        cAutoSafariSmart: 'cAutoSafariReserveTickets', cAutoTowerEnabled: 'cAutoTowerTarget', cAutoSacrificeRedeem: 'cAutoSacrificeMinPts',
        cPvpQueue: 'cPvpMonitor' };
    for (const [toggle, param] of Object.entries(pairs)) {
        const re = new RegExp(String.raw`id="${toggle}"[^\n]*</label>\s*<div class="dep-block">[\s\S]*?id="${param}"`);
        assert.match(html, re, `${param} deve ficar no bloco dependente de ${toggle}`);
    }
});
