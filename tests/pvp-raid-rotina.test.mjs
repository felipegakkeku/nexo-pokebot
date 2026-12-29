import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPvpMessage, countClaimablePvpQuests, createStateMerger, evaluateHeadlessTick, evaluatePvpQueue } from '../src/headless/protocol-engine.mjs';
import { selectBestRaidTeam } from '../src/headless/pvp-meta.mjs';
import { poderNaRaid } from '../src/headless/pvp-simulator.mjs';

test('fila de PvP espera os 20 s da tela entre partidas', () => {
    const pvp = { asked: true, na: true, lastTry: 0, results: [] };
    const now = 1_000_000;
    applyPvpMessage(pvp, { t: 'pvp', partida: { id: 1, venci: true, pontos: 900, delta: 10 } }, now);
    assert.deepEqual(evaluatePvpQueue(pvp, { pvpQueue: true }, now + 19_999), []);
    assert.deepEqual(evaluatePvpQueue(pvp, { pvpQueue: true }, now + 20_000), [{ t: 'pvp.fila.entrar' }]);
});

test('time da Raid segue o poder que a tela soma', () => {
    const esp = { type1: 'NORMAL', baseHp: 100, baseAtk: 100, baseDef: 100, baseSpAtk: 100, baseSpDef: 100, baseSpeed: 100 };
    const catalog = new Map([[20, { pokeId: 20, ...esp }]]);
    const pk = (id, level, extra = {}) => ({ id, speciesId: 20, level, potencia: 1, quality: 1, iv: 96, ...extra });
    const list = [pk(1, 1000), pk(2, 600, { shiny: true }), { id: 3, speciesId: 777, level: 9000 }];
    assert.deepEqual(selectBestRaidTeam(list, catalog, 3, [], null, poderNaRaid).pokemonIds, [2, 1, 3]);
    assert.deepEqual(selectBestRaidTeam(list, catalog, 2, [3], null, poderNaRaid).pokemonIds, [3, 2]);
});

test('quests de PvP prontas são resgatadas uma vez, no dia e na semana certos', () => {
    const now = Date.UTC(2026, 11, 28, 15, 0, 0); // segunda, 12h de Brasília
    const quests = { tipo: 'FIRE', d: { k: '2026-12-28', p: [100, 30, 9, 0, 0], r: 1 }, s: { k: '2026-12-27', p: [0, 0, 100, 0, 0, 0, 0, 0], r: 0 } };
    assert.equal(countClaimablePvpQuests(quests, now), 2);
    assert.equal(countClaimablePvpQuests(quests, now + 86_400_000), 1);
    assert.equal(countClaimablePvpQuests({ d: { k: '2026-12-28', p: [100, 30, 10, 500000, 200], r: 31 } }, now), 1); // só o bônus
    assert.equal(countClaimablePvpQuests(null, now), 0);
    const run = (state, tracker, at, cfg = { pvpQueue: true }) => evaluateHeadlessTick({ state, config: cfg, tracker, nowMs: at }).filter((a) => a.t.startsWith('pvp.quest'));
    const tracker = {};
    const state = { level: 50, pvpQuests: quests };
    assert.deepEqual(run(state, tracker, now), [{ t: 'pvp.quest.resgatarTudo' }]);
    assert.deepEqual(run(state, tracker, now + 10_000), []);
    assert.deepEqual(run(state, {}, now, { pvpQueue: false }), []);
    quests.d.r = 3; quests.s.r = 4;
    assert.deepEqual(run(state, tracker, now + 60_000), []);
});
