// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'nexo-medida-'));
process.env.NEXO_DATA_DIR = dir;
globalThis.fetch = async () => { throw new Error('rede bloqueada no teste'); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

const { createHeadlessController } = await import('../src/headless/gui-server.mjs');
const { createHuntHistoryStore, blendHuntRowWithMeasured } = await import('../src/headless/hunt-history.mjs');
const { evaluateTeamAutoManage, evaluateSeasonalTeamSwap, evaluateAutoPokedexEvolve, selectObjectiveHunt } = await import('../src/headless/protocol-engine.mjs');
const { evaluateTowerTeamSwap } = await import('../src/headless/tower-engine.mjs');

const PAIR = { slug: 'h', speciesId: 6, pokemonLevel: 100 };
const sample = (store, sec, extra = {}) => store.recordSample({ ...PAIR, sampleSec: sec, kills: sec, ...extra });
const isRisky = (store) => store.getMeasuredFor(PAIR).unsafeMeasured;

test('risco: um revive isolado não condena a hunt, revive de hora em hora sim', () => {
    const novo = createHuntHistoryStore({ persist: false });
    sample(novo, 20, { revives: 1 });
    assert.equal(isRisky(novo), true, 'sem histórico, vale o cuidado');

    const longo = createHuntHistoryStore({ persist: false });
    for (let i = 0; i < 120; i++) sample(longo, 300);
    sample(longo, 20, { revives: 1 });
    assert.equal(isRisky(longo), false);

    const porHora = createHuntHistoryStore({ persist: false });
    for (let h = 0; h < 6; h++) {
        for (let i = 0; i < 12; i++) sample(porHora, 300);
        sample(porHora, 20, { deaths: 1 });
    }
    assert.equal(isRisky(porHora), true);

    const recuperada = createHuntHistoryStore({ persist: false });
    sample(recuperada, 20, { deaths: 1 });
    for (let i = 0; i < 36; i++) sample(recuperada, 300);
    assert.equal(isRisky(recuperada), false);
});

test('gold: prejuízo medido puxa a estimativa para baixo, sem salto entre +1 e -1', () => {
    const blend = (netGoldH, goldH = 1000) => blendHuntRowWithMeasured({ goldH: 100000 }, { confidence: 0.75, goldH, netGoldH }).goldH;
    assert.equal(blend(40000), 55000);
    assert.ok(Math.abs(blend(1) - blend(-1)) < 2);
    assert.equal(blend(-200000), 25000);
    assert.equal(blend(0, 0), 100000, 'sem gold medido fica o teórico');
});

const scenario = async (fn) => {
    let now = Date.UTC(2026, 11, 23, 12);
    const samples = [];
    const c = createHeadlessController({
        configPath: null, cwd: dir, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true,
        disableVotePolling: true, disableAdvisor: true,
        initialConfig: { liveEnabled: false, restockEnabled: false }, nowFn: () => now,
        huntHistoryStore: { ...createHuntHistoryStore({ persist: false }), recordSample: (s) => samples.push(s) },
    });
    const open = () => {
        const b = c.attachExternalBridge({ isReady: () => true, send: () => true, close() {} });
        b.onFrame(JSON.stringify({ t: 'welcome', estado: { cheio: true, nick: 'Teste', huntSlug: 'kanto-1', activeId: 7, pokemons: [{ id: 7, speciesId: 6, level: 100 }] } }));
        return b;
    };
    const battle = (b, ev) => b.onFrame(JSON.stringify({ t: 'batalha', ev }));
    const kills = (n) => Array.from({ length: n }, () => ({ k: 'morte', quem: 'selvagem', ouro: 100 }));
    try { await fn({ c, open, battle, kills, samples, wait: (s) => { now += s * 1000; } }); } finally { c.stop(); }
};

test('amostra termina na pausa e no fechamento do jogo, sem contar o tempo parado', async () => {
    for (const end of ['pause', 'detach']) {
        await scenario(({ c, open, battle, kills, samples, wait }) => {
            const b = open();
            wait(130);
            battle(b, kills(20));
            if (end === 'pause') c.pause(); else b.onDetach();
            wait(3600);
            open();
            assert.deepEqual(samples.map((s) => [s.sampleSec, s.kills]), [[130, 20]], end);
        });
    }
});

test('boss na arena não entra na medida da hunt', async () => {
    await scenario(({ open, battle, samples, wait }) => {
        const b = open();
        wait(10);
        b.onFrame(JSON.stringify({ t: 'estado', estado: { boss: { arena: true } } }));
        wait(30);
        battle(b, [{ k: 'morte', quem: 'jogador' }, { k: 'bossMorto', valor: 500000 }]);
        b.onFrame(JSON.stringify({ t: 'estado', estado: { gold: 5 } }));
        assert.deepEqual(samples, []);
    });
});

test('venda automática da captura entra no lucro, fora do gold de loot', async () => {
    await scenario(({ c, open, battle, kills, samples, wait }) => {
        const b = open();
        wait(130);
        battle(b, kills(20));
        battle(b, Array.from({ length: 4 }, (_, i) => ({ k: 'capturado', pokemon: { id: 100 + i, speciesId: 6, level: 50 }, vendidoAuto: 1250 })));
        c.pause();
        assert.equal(samples[0].goldEarned, 7000);
        assert.equal(samples[0].goldSold, 5000);
    });
});

const typeChart = { FIRE: { GRASS: 2, WATER: 0.5 }, WATER: { FIRE: 2 }, GRASS: {}, NORMAL: {} };
const catalog = { huntsBySlug: { h: { slug: 'h', nivel: 100, especies: [{ pokeId: 4 }] } }, speciesById: new Map([[4, { pokeId: 4, type1: 'FIRE' }]]), typeChart };
const mk = (id, level, tipos, extra = {}) => ({ id, level, tipos, slot: id, hp: 100, maxHp: 100, ...extra });
const countSwaps = (st, evaluate) => {
    const tracker = {};
    let swaps = 0;
    for (let i = 0; i < 10; i++) {
        const a = evaluate(st, tracker, 1e12 + i * 3000)[0];
        if (a) { swaps += 1; st.activeId = a.pokemonId; }
    }
    return swaps;
};

test('trocas de Pokémon não ficam alternando', () => {
    const manage = (s, t, n) => evaluateTeamAutoManage(s, catalog, { autoTeamManage: true }, t, n);
    const team = (pokemons, extra = {}) => ({ level: 100, huntSlug: 'h', activeId: 1, pokemons, ...extra });
    assert.ok(countSwaps(team([mk(1, 105, ['WATER']), mk(2, 60, ['GRASS'])]), manage) <= 1);
    assert.equal(countSwaps(team([mk(1, 105, ['WATER']), mk(2, 60, ['NORMAL'])]), manage), 1);

    const both = (s, t, n) => {
        const a = evaluateSeasonalTeamSwap(s, catalog, { autoSeasonalSwap: true, autoTeamManage: true }, t, n);
        return a.length ? a : manage(s, t, n);
    };
    assert.ok(countSwaps(team([mk(1, 90, ['NORMAL']), mk(2, 105, ['WATER'])], { diaSazonal: { tipo: 'WATER' } }), both) <= 1);

    const tower = (s, t, n) => evaluateTowerTeamSwap(s, { towerInfo: { rotacao: 1 }, catalog, tracker: t, nowMs: n });
    const low = { torre: { andar: 31 }, activeId: 1, pokemons: [mk(1, 500, ['WATER'], { hp: 20 }), mk(2, 2000, ['WATER'], { hp: 20 }), mk(3, 1, ['NORMAL'], { hp: 50 })] };
    assert.equal(countSwaps(low, tower), 1);
    assert.equal(low.activeId, 3);
});

test('lista de hunts liberadas vazia não escolhe hunt trancada', () => {
    const hunts = [
        { slug: 'livre', nivel: 10, especies: [{ pokeId: 1, nome: 'a' }] },
        { slug: 'trancada', nivel: 40, requer: 'missao', especies: [{ pokeId: 4, nome: 'b' }] },
    ];
    const pick = (unlockedSlugs) => selectObjectiveHunt({ mode: 'pokedex', focus: 'xp', hunts, trainerLevel: 50, activePokemonLevel: 50, capturedSet: new Set(), unlockedSlugs }).targetSlug;
    assert.equal(pick([]), 'livre');
    assert.equal(pick(new Set()), 'livre');
});

test('evolução recusada espera e dá a vez ao próximo', () => {
    const list = [{ pokemonId: 1, alvoId: 2 }, { pokemonId: 3, alvoId: 4 }];
    const now = 1e12;
    const pick = (at) => evaluateAutoPokedexEvolve({}, list, { autoPokedexEvolve: true }, { evolveRetryAt: { 1: now + 1000 } }, at)[0].pokemonId;
    assert.equal(pick(now), 3);
    assert.equal(pick(now + 1000), 1);
});
