import assert from 'node:assert/strict';
import test from 'node:test';
import { screenRefusal } from '../src/headless/screen-rules.mjs';
import { applyPvpMessage } from '../src/headless/protocol-engine.mjs';
import {
    PVP_AUTO_TEAM_MIN_GAIN, estimatePokemonPvpPower, evaluateAutoPvpTeam, evaluateTrainerTeamRotation,
} from '../src/headless/trainer-sniper.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';

const code = (frame, state) => screenRefusal(frame, { state: { level: 500, automation: {}, loja: {}, ...state }, nowMs: 1_000_000 })?.code ?? null;

test('regras da tela: na Torre, a hunt só troca com a saída confirmada', () => {
    const hunt = { t: 'hunt.select', slug: 'a' };
    assert.equal(code(hunt, { torre: { andar: 3 }, noCentro: false }), 'torre-aberta');
    assert.equal(code(hunt, { torre: { andar: 3 } }), 'torre-aberta');
    assert.equal(code({ ...hunt, sairDaTorre: true }, { torre: { andar: 3 } }), null);
    assert.equal(code(hunt, { torre: { andar: 3 }, noCentro: true }), null, 'no Centro a tela não pede confirmação');
    assert.equal(code(hunt, { torre: null }), null);
});

test('regras da tela: entrar ou sair da equipe só no Centro; ordem vale em qualquer lugar', () => {
    const pokemons = [{ id: 1, slot: 0, hp: 1 }, { id: 2, slot: 1, hp: 1 }, { id: 7, slot: null, hp: 1 }];
    const move = (pokemonId, slot, noCentro) => code({ t: 'team.move', pokemonId, slot }, { pokemons, noCentro });
    assert.equal(move(7, 2, false), 'equipe-fora-do-centro');
    assert.equal(move(2, null, false), 'equipe-fora-do-centro');
    assert.equal(move(7, 2, true), null);
    assert.equal(move(2, null, true), null);
    assert.equal(move(7, 2, undefined), null, 'sem o campo no estado, não recusa');
    assert.equal(move(2, 0, false), null, 'ordem não depende do Centro');
});

test('regras da tela: Boss e Torre não ganham trava que a tela não tem', () => {
    for (const t of ['boss.entrar', 'torre.entrar']) assert.equal(code({ t }, { noCentro: false }), null);
});

const rotConfig = { trainerEnabled: true, trainerUseTeamSlots: true, trainerQueue: [{ pokemonId: 2, targetLevel: 100 }] };
const rotState = ({ slot = null, hp = 100 } = {}) => ({
    noCentro: true,
    centroLivreEm: 0,
    activeId: 1,
    automation: { pokemonTravado: [2] },
    pokemons: [
        { id: 1, slot: 0, level: 500, hp, maxHp: 100, nome: 'Carry' },
        { id: 2, slot, level: 10, hp: 100, maxHp: 100, nome: 'A' },
    ],
});
const swapTracker = (requestedAt = 0) => ({ trainerTeamSwapPending: { returnHuntSlug: 'kanto-2', requestedAt } });
const rotate = (tracker, nowMs, opts, extra = {}) => evaluateTrainerTeamRotation({ state: rotState(opts), config: rotConfig, tracker, nowMs, ...extra });

test('Centro: com troca na fila, nem cura nem volta para a hunt', () => {
    for (const enabled of [false, true]) {
        const humanPace = createHumanPace({ enabled, rand: () => 0.5, now: () => 0 });
        const tracker = swapTracker();
        const held = rotate(tracker, 5_000, { slot: 1, hp: 40 }, { pendingMoves: 1, humanPace });
        assert.deepEqual([held.actions, held.pending], [[], true]);
        const next = rotate(tracker, 6_000, { slot: 1, hp: 40 }, { pendingMoves: 0, humanPace });
        assert.equal(next.actions[0].t, 'centro.curar');
    }
});

test('Centro: equipe com a vida cheia volta direto, sem pedir cura', () => {
    for (const enabled of [false, true]) {
        const humanPace = createHumanPace({ enabled, rand: () => 0.5, now: () => 0 });
        const tracker = swapTracker();
        assert.deepEqual(rotate(tracker, 5_000, { slot: 1 }, { humanPace }).actions, [{ t: 'hunt.select', slug: 'kanto-2' }]);
        assert.equal(tracker.trainerTeamSwapPending, null);
    }
});

test('Centro: o tempo na fila não conta no limite de 2 min da troca', () => {
    const tracker = swapTracker();
    rotate(tracker, 1_000, {}, { pendingMoves: 1 });
    const late = rotate(tracker, 200_000, {}, { pendingMoves: 1 });
    assert.deepEqual([late.actions, late.pending], [[], true]);
    assert.notEqual(tracker.trainerTeamSwapPending.gaveUp, true);
    assert.deepEqual(rotate(tracker, 201_000, {}).actions, [{ t: 'team.move', pokemonId: 2, slot: 1 }]);
    // O jogo não aceita e a fila está livre: aí o limite de 2 min vale.
    const gone = rotate(tracker, 330_000, {});
    assert.deepEqual(gone.actions, [{ t: 'hunt.select', slug: 'kanto-2' }]);
    assert.match(gone.logs[0].text, /não concluiu a troca/);
});

test('Centro: fila travada não prende a conta para sempre', () => {
    const tracker = swapTracker();
    let back = null;
    for (let now = 0; now <= 15 * 60_000 && !back; now += 10_000) {
        const res = rotate(tracker, now, {}, { pendingMoves: 1 });
        if (res.actions.some((a) => a.t === 'hunt.select')) back = now;
    }
    assert.ok(back > 5 * 60_000 && back < 9 * 60_000, `voltou em ${back}`);
});

const base = (v) => ({ baseStats: { hp: v, atk: v, def: v, spAtk: v, spDef: v, speed: v } });
const species = new Map([[1, base(90)], [2, base(93)], [3, base(200)]]);
const pvpRun = (sixthSpecies, ids) => {
    const pokemons = [1, 2, 3, 4, 5, 6].map((id) => ({
        id, speciesId: id === 6 ? sixthSpecies : 1, nome: `P${id}`, level: 500, potencia: 1, quality: 1,
    }));
    const formacoes = [1, 2, 3, 4, 5].map((slot) => ({ slot, nome: '', ids: slot === 1 ? ids : [], casas: {}, livreEm: 0 }));
    const pvp = {};
    applyPvpMessage(pvp, { t: 'pvp', time: ids, casas: {}, emUso: 1, formacoes }, 1_000_000);
    const { actions } = evaluateAutoPvpTeam({
        state: { automation: {}, pokemons }, pvp, config: { pvpAutoTeam: true, pvpQueue: true }, tracker: {},
        nowMs: 1_000_000, serverNowMs: 1_000_000, speciesCatalog: species,
    });
    const power = (id) => estimatePokemonPvpPower(pokemons[id - 1], species);
    return { pvp, types: actions.map((a) => a.t), gain: (power(6) - power(1)) / (5 * power(1)) };
};

test('PvP: ganho pequeno não mexe na equipe; ganho grande, vaga ou Pokémon que saiu, sim', () => {
    assert.ok(PVP_AUTO_TEAM_MIN_GAIN >= 0.03 && PVP_AUTO_TEAM_MIN_GAIN <= 0.05);
    const full = [1, 2, 3, 4, 5];
    const small = pvpRun(2, full);
    assert.ok(small.gain > 0 && small.gain < PVP_AUTO_TEAM_MIN_GAIN, `ganho ${small.gain}`);
    assert.deepEqual(small.types, []);
    assert.equal(small.pvp.autoTeamReady, true);
    assert.equal(small.pvp.autoTeamStatus.phase, 'confirmed');
    assert.deepEqual(small.pvp.autoTeamStatus.members.map((m) => m.id).sort(), full, 'mostra a equipe que ficou');

    const big = pvpRun(3, full);
    assert.ok(big.gain > PVP_AUTO_TEAM_MIN_GAIN, `ganho ${big.gain}`);
    assert.deepEqual(big.types, ['pvp.formacao.salvar']);
    for (const ids of [[1, 2, 3, 4], [1, 2, 3, 4, 99]]) assert.deepEqual(pvpRun(2, ids).types, ['pvp.formacao.salvar'], `${ids}`);
});
