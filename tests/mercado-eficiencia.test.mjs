import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { decideDrop } from '../src/headless/drop-router.mjs';
import { evaluateOwnListingsExtension, evaluateSniperSummary, getPokemonLocation } from '../src/headless/trainer-sniper.mjs';

const START = Date.UTC(2026, 11, 28, 15);

function engine(t, { config = {}, estado = {} } = {}) {
    const clock = { now: START };
    const sent = [];
    let ws = null;
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, marketQueryGapMs: 0, nowFn: () => clock.now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, preyEnabled: false, dailyPassEnabled: false, liveEnabled: false, ...config },
        resolveSession: () => ({ nick: 'Ash', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => (ws = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); }, close() { this.readyState = 3; } }),
    });
    t.after(() => controller.stop());
    const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
    controller.start();
    ws.onopen();
    receive({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1', nivel: 10 }],
        estado: { cheio: true, nick: 'Ash', level: 200, gold: 1e7, activeId: 1, huntSlug: 'h1',
            pokemons: [{ id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 }], ...estado } });
    /** Passa `minutos`, com um estado novo do jogo a cada 30 s. */
    const passar = (minutos) => {
        for (let i = 0; i < minutos * 2; i += 1) { clock.now += 30_000; receive({ t: 'estado', estado: { gold: 1e7 + i, servidorAgora: clock.now } }); }
    };
    return { passar, of: (k) => sent.filter((f) => f.t === k) };
}

test('renovação automática: consulta "Meus anúncios" uma vez por hora', (t) => {
    const acc = engine(t, { config: { autoExtendListings: true }, estado: { teto: { anunciadosDepot: 2, anunciadosColecao: 0 } } });
    acc.passar(50);
    assert.equal(acc.of('market.meus').length, 1);
    acc.passar(60);
    assert.equal(acc.of('market.meus').length, 2);
});

test('renovação automática: desligada ou sem nada anunciado não consulta', (t) => {
    const off = engine(t, { estado: { teto: { anunciadosDepot: 2, anunciadosColecao: 0 } } });
    const empty = engine(t, { config: { autoExtendListings: true }, estado: { teto: { anunciadosDepot: 0, anunciadosColecao: 0 } } });
    for (const acc of [off, empty]) {
        acc.passar(90);
        assert.equal(acc.of('market.meus').length, 0);
    }
});

test('renovação automática: só Pokémon tem diária', () => {
    const soon = { preco: 1_000_000, moeda: 'gold', expiraEm: START + 60_000 };
    const ids = (tipo) => evaluateOwnListingsExtension([{ id: 7, tipo, ...soon }], START, { autoExtend: true }).length;
    assert.ok(ids('pokemon') > 0);
    assert.equal(ids('item'), 0);
});

test('Sniper: não abre item sem saldo ou acima do teto do dia; regra só de aviso continua abrindo', () => {
    const rule = { id: 'r1', itemId: 70011, itemName: 'Frag.', currency: 'gold', maxPrice: 50_000, maxQty: 0, boughtQty: 0, autoBuy: true, enabled: true };
    const run = (over, budget) => {
        const caps = [];
        const cmds = evaluateSniperSummary({ resumo: { 70011: { anuncios: 3, minGold: 45_000 } }, rules: [{ ...rule, ...over }], nowMs: 10_000, tracker: {}, budget, onDailyCap: (c) => caps.push(c) });
        return [cmds.length, caps];
    };
    assert.deepEqual(run({}, { gold: { free: 45_000, daily: Infinity } }), [1, []]);
    assert.deepEqual(run({}, { gold: { free: 44_999, daily: Infinity } }), [0, []]);
    assert.deepEqual(run({}, { gold: { free: 1e6, daily: 10_000 } }), [0, ['gold']]);
    assert.deepEqual(run({ autoBuy: false }, { gold: { free: 0, daily: 0 } }), [1, []]);
});

test('Destino dos drops: quem vende em gemas fica no Depósito em vez de virar gold ou sacrifício', () => {
    const row = { nota: 2, level: 50, depot: 5_000, sacPoints: 5, eligible: true, market: { price: 300, currency: 'orb', confidence: 'alta' } };
    for (const dropRest of ['vender', 'sacrificar']) {
        const on = decideDrop(row, { dropSellMarket: true, dropRest });
        assert.equal(on.action, 'deixar');
        assert.match(on.reason, /300 gemas/);
        assert.doesNotMatch(decideDrop(row, { dropSellMarket: false, dropRest }).reason, /gemas/);
    }
});

test('Pokémon travado: lista nova do mesmo tamanho não usa a resposta da antiga', () => {
    const state = { automation: { pokemonTravado: [1, 2] } };
    assert.equal(getPokemonLocation({ id: 1 }, state), 'colecao');
    assert.equal(getPokemonLocation({ id: 3 }, state), 'depot');
    state.automation.pokemonTravado = [2, 3];
    assert.equal(getPokemonLocation({ id: 1 }, state), 'depot');
    assert.equal(getPokemonLocation({ id: 3 }, state), 'colecao');
});
