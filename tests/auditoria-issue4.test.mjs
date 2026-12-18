// Regressões da auditoria da issue #4 (módulos de automação, mobile-sync e decisões do motor).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { parseLevel } from '../src/modules/pure.js';
import { findQueueMatch } from '../src/modules/hunt-queue.js';
import { rmtRadar, nameMatchesRule } from '../src/modules/rmt-radar.js';
import { updateSessionReadings } from '../src/modules/telemetry.js';
import { createMobileSyncServer } from '../src/headless/mobile-sync.mjs';

test('parseLevel lê o nível sem juntar outros dígitos do texto', () => {
    assert.equal(parseLevel('Porygon2 Nv 30'), 30);
    assert.equal(parseLevel('Nv 12 · 3/10'), 12);
    assert.equal(parseLevel('Lv.7'), 7);
    assert.equal(parseLevel('45'), 45);
    assert.equal(parseLevel(''), null);
    assert.equal(parseLevel(null), null);
});

test('fila /hunt: "Route 10" não cai em "Route 1"', () => {
    const cands = [
        { regionName: 'Route 1', title: 'Route 1', areaLevel: 2 },
        { regionName: 'Route 10', title: 'Route 10', areaLevel: 25 },
    ];
    assert.equal(findQueueMatch({ name: 'Route 10' }, cands).regionName, 'Route 10');
    assert.equal(findQueueMatch({ name: 'Route 1' }, cands).regionName, 'Route 1');
    // busca parcial continua valendo quando não há igualdade
    assert.equal(findQueueMatch({ name: 'Route 1' }, [cands[1]]).regionName, 'Route 10');
});

test('radar: regra casa palavra inteira ("Mew" não casa "Mewtwo")', () => {
    assert.equal(nameMatchesRule('mewtwo', 'Mew'), false);
    assert.equal(nameMatchesRule('mew', 'Mew'), true);
    assert.equal(nameMatchesRule('pikachu shiny', 'Pikachu'), true);
    assert.equal(nameMatchesRule('mr. mime', 'Mr. Mime'), true);
    assert.equal(nameMatchesRule('x', ''), false);
});

test('radar: compra automática clica uma vez por anúncio, mesmo com duas regras e vários ticks', () => {
    const html = '<div class="cm-card"><span class="cm-nome-txt">Mewtwo</span><div class="cm-rodape"><span class="cm-preco">500</span><button class="cm-btn comprar">Comprar</button></div></div>';
    const doc = new JSDOM(`<div id="modal-titulo">Mercado da Comunidade</div><div id="modal-corpo">${html}</div>`).window.document;
    let clicks = 0;
    for (const b of doc.querySelectorAll('button.cm-btn')) b.click = () => clicks++;
    const ctx = {
        CONFIG: { radar: { enabled: true, soundAlert: false, checkIntervalMs: 1800, alerts: [
            { nome: 'Mew', maxPreco: 1000, moeda: 'coins', autoComprar: true },
            { nome: 'Mewtwo', maxPreco: 1000, moeda: 'coins', autoComprar: true },
            { nome: 'Mewtwo', maxPreco: 900, moeda: 'todas', autoComprar: true },
        ] } },
        state: { running: true, radarNotifiedKeys: new Set(), radarHits: [], lastActionNote: '' },
        dom: { $: (s) => doc.querySelector(s), isVisible: () => true, isInteractable: () => true, playBeep: () => {} },
        storage: { persistPrefs: () => {} },
        hud: { renderAlertList: () => {} },
    };
    rmtRadar.tick(ctx);
    rmtRadar.tick(ctx);
    rmtRadar.tick(ctx);
    assert.equal(clicks, 1);
});

test('telemetria: painel que aparece depois reinicia o relógio da sessão', () => {
    const session = { startedAt: 1000, startSnap: null, latestSnap: null, minHpPercent: 100 };
    updateSessionReadings(session, null, { abates: 5 }, 601000);
    assert.equal(session.startedAt, 601000);
    assert.equal(session.startSnap.abates, 5);
});

test('mobile-sync: corpo JSON que não é objeto volta 400 e não derruba o servidor', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-audit-'));
    const srv = await createMobileSyncServer({
        getControllers: () => new Map(), role: 'pc', host: '127.0.0.1', port: 0, dataRoot: dir, deviceName: 'T',
    });
    try {
        for (const body of ['null', '42', '[1]']) {
            const r = await fetch(`${srv.url}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
            assert.equal(r.status, 400, body);
        }
        const info = await fetch(`${srv.url}/api/info`);
        assert.equal(info.status, 200);
    } finally {
        await srv.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('mobile-sync: gerar novo PIN revoga os aparelhos pareados', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-audit-'));
    const srv = await createMobileSyncServer({
        getControllers: () => new Map(), role: 'pc', host: '127.0.0.1', port: 0, dataRoot: dir, deviceName: 'T',
    });
    try {
        const pin = srv.getPairingInfo().pin;
        const pair = await (await fetch(`${srv.url}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) })).json();
        assert.ok(pair.token);
        const auth = { Authorization: `Bearer ${pair.token}` };
        assert.equal((await fetch(`${srv.url}/api/snapshots`, { headers: auth })).status, 200);
        srv.regenerateCredentials();
        assert.equal((await fetch(`${srv.url}/api/snapshots`, { headers: auth })).status, 401);
    } finally {
        await srv.close();
        rmSync(dir, { recursive: true, force: true });
    }
});
