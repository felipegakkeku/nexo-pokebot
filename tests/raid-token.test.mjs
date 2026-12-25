// Boss Token guardado para a Raid: reserva da Torre automática e aviso de token faltando.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TORRE_TOKEN_ID, evaluateAutoTowerEntry, raidTokenReserve, towerTokenReserve } from '../src/headless/tower-engine.mjs';
import { checkRaidTokenMissing } from '../src/headless/protocol-engine.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const NOW = Date.parse('2026-12-07T13:00:00Z'); // segunda, 10h em Brasília
const H = 3_600_000;
const edicao = { id: 7, inscricoesDe: NOW - H, inscricoesAte: NOW + H };
const ON = { autoRaidEnroll: true };

test('reserva da Raid: 1 token até a conta se inscrever, e a maior das duas reservas vale', () => {
    assert.equal(raidTokenReserve({}, { edicao }, NOW), 0, 'inscrição automática desligada');
    assert.equal(raidTokenReserve(ON, null, NOW), 1, 'sem dado da Raid guarda');
    assert.equal(raidTokenReserve(ON, { edicao }, NOW), 1);
    assert.equal(raidTokenReserve(ON, { edicao, eu: { inscrito: true } }, NOW), 0, 'inscrito: o token já foi gasto');
    assert.equal(raidTokenReserve(ON, { inscrito: true }, NOW), 0);
    assert.equal(raidTokenReserve(ON, { edicao, eu: { inscrito: true } }, NOW + 2 * H), 1, 'próxima edição');
    assert.equal(towerTokenReserve({ ...ON, autoTowerReserveTokens: 3 }, { edicao }, NOW), 3);
    assert.equal(towerTokenReserve({ ...ON, autoTowerReserveTokens: 0 }, { edicao }, NOW), 1);
    assert.equal(towerTokenReserve({ autoTowerReserveTokens: 'x' }, { edicao }, NOW), 0);
});

test('Torre automática não gasta o token da Raid', () => {
    const entra = (tokens, config, raid) => evaluateAutoTowerEntry({
        level: 2500, noCentro: true, centroLivreEm: 0, items: { [TORRE_TOKEN_ID]: tokens },
        pokemons: [{ id: 1, slot: 0, level: 2500, hp: 1000, maxHp: 1000 }],
    }, {
        towerInfo: { ligada: true, usadaHoje: false, ativa: false, tokens },
        raid, config: { autoTowerEnabled: true, autoTowerTarget: 20, ...config }, tracker: {}, nowMs: NOW,
    }).some((a) => a.t === 'torre.entrar');
    assert.equal(entra(2, {}, { edicao }), true, 'sem inscrição automática nada muda');
    assert.equal(entra(2, ON, { edicao }), false);
    assert.equal(entra(3, ON, { edicao }), true);
    assert.equal(entra(2, ON, { edicao, eu: { inscrito: true } }), true);
    assert.equal(entra(3, { ...ON, autoTowerReserveTokens: 1 }, { edicao }), true, 'as reservas não se somam');
});

test('token faltando: avisa uma vez por edição, só depois de o jogo confirmar', () => {
    const check = (tracker, over = {}) => checkRaidTokenMissing(tracker, {
        raid: { edicao, updatedAt: NOW - 1000 }, state: { items: {} }, config: ON, nowMs: NOW, ...over,
    });
    const tracker = {};
    assert.deepEqual(check(tracker), { refresh: true, warn: false }, 'primeiro pergunta de novo');
    assert.deepEqual(check(tracker), { refresh: false, warn: false });
    assert.equal(tracker.raidTokenMissing, false);
    const raid = { edicao, updatedAt: NOW + 10 };
    assert.deepEqual(check(tracker, { raid }), { refresh: false, warn: true });
    assert.equal(tracker.raidTokenMissing, true);
    assert.equal(check(tracker, { raid }).warn, false, 'uma vez só');
    check(tracker, { raid, state: { items: { [TORRE_TOKEN_ID]: 1 } } });
    assert.equal(tracker.raidTokenMissing, false);
    check(tracker, { raid });
    assert.equal(check(tracker, { raid }).warn, false, 'mesma edição não avisa de novo');
    assert.equal(check(tracker, { raid: { edicao: { ...edicao, id: 8 }, updatedAt: NOW + 20 } }).warn, true, 'edição nova avisa');
});

test('token faltando: casos em que não avisa', () => {
    const cases = {
        'inscrição automática desligada': { config: {} },
        'já inscrito (o token foi gasto na inscrição)': { raid: { edicao, eu: { inscrito: true }, updatedAt: NOW } },
        'inscrições fechadas': { serverNowMs: NOW + 2 * H },
        'sem edição': { raid: { updatedAt: NOW } },
        'inventário desconhecido': { state: {} },
        'tem token': { state: { items: { [TORRE_TOKEN_ID]: 1 } } },
    };
    for (const [name, over] of Object.entries(cases)) {
        const tracker = {};
        const out = checkRaidTokenMissing(tracker, { raid: { edicao, updatedAt: NOW }, state: { items: {} }, config: ON, nowMs: NOW, ...over });
        assert.deepEqual([out, tracker.raidTokenMissing], [{ refresh: false, warn: false }, false], name);
    }
});

test('no motor: aviso de token da Raid no registro e na lista de avisos', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-raid-'));
    writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ liveEnabled: false, autoRaidEnroll: true }));
    const sent = [];
    let ws;
    const rx = (m) => ws.onmessage?.({ data: JSON.stringify(m) });
    const raidMsg = () => ({ t: 'raid', edicao: { id: 9, inscricoesDe: Date.now() - H, inscricoesAte: Date.now() + H }, eu: { inscrito: false } });
    const ctrl = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'), disableHeadlessHuntGuide: true, liveRunner: async () => {}, liveDisposer: () => {},
        fetch: async () => { throw new Error('sem rede'); },
        resolveSession: () => ({ nick: 'Teste', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => {
            ws = {
                readyState: 1,
                close() { this.readyState = 3; },
                send(raw) {
                    const m = JSON.parse(raw);
                    sent.push(m.t);
                    if (m.t === 'raid.info') setTimeout(() => rx(raidMsg()), 5);
                },
            };
            return ws;
        },
    });
    t.after(() => { ctrl.stop(); rmSync(dir, { recursive: true, force: true }); });
    await ctrl.start();
    ws.onopen?.();
    rx({ t: 'welcome', hunts: [], catalogoBolas: [], estado: { cheio: true, nick: 'Teste', level: 100, gold: 1, activeId: 1, balls: {}, items: {}, pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 100, slot: 0 }] } });
    const alerta = () => (ctrl.getSnapshot().gameIntel?.probAlerts || []).filter((a) => a.id === 'raid-token-missing').length;
    for (let i = 0; i < 60 && !alerta(); i += 1) {
        await new Promise((r) => { setTimeout(r, 50); });
        rx({ t: 'estado', estado: { gold: i + 2 } });
    }
    assert.equal(alerta(), 1);
    assert.equal(sent.includes('raid.inscrever'), false);
    for (let i = 0; i < 5; i += 1) rx({ t: 'estado', estado: { gold: 100 + i } });
    const snap = ctrl.getSnapshot();
    assert.equal((snap.log || snap.logs).filter((l) => /falta 1 Boss Token/.test(JSON.stringify(l))).length, 1);
});
