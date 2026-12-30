import assert from 'node:assert/strict';
import test from 'node:test';
import { createHatchedEggs, normalFinalNota } from '../src/headless/hatched-eggs.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const START = Date.UTC(2026, 11, 28, 15);
const stats = (v) => ({ baseHp: v, baseAtk: v, baseDef: v, baseSpAtk: v, baseSpDef: v, baseSpeed: v });
const creatures = [
    { pokeId: 6, name: 'Charizard', type1: 'FIRE', ...stats(60) },
    { pokeId: 3006, name: 'Mega Charizard X', type1: 'FIRE', mega: true, ...stats(255) },
    { pokeId: 19, name: 'Rattata', type1: 'NORMAL', evolvesToId: 20, evolveLevel: 20, ...stats(40) },
    { pokeId: 20, name: 'Raticate', type1: 'NORMAL', ...stats(60) },
    { pokeId: 21, name: 'Spearow', type1: 'NORMAL', evolvesToId: 22, evolveLevel: 20, ...stats(40) },
];
const weak = { quality: 1, potencia: 1, ivs: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } };
const strong = { quality: 1.6, potencia: 5, ivs: { hp: 32, atk: 32, def: 32, spAtk: 32, spDef: 32, speed: 32 } };

test('nota final: usa a última evolução normal e nunca a mega', () => {
    assert.equal(normalFinalNota({ nota: 2, best: { nota: 3.6 }, finals: [{}], bestMega: { nota: 9 } }), 3.6);
    assert.equal(normalFinalNota({ nota: 2, best: null, finals: [], bestMega: { nota: 9 } }), 2);
    assert.equal(normalFinalNota({ nota: 2, best: { nota: null }, finals: [{}] }), null);
    assert.equal(normalFinalNota(null), null);
});

test('nascido de ovo: 3,5 exato fica, ocupado espera, sem resposta tenta no máximo 2 vezes', () => {
    const eggs = createHatchedEggs();
    const ask = (nowMs, over = {}) => eggs.next({
        pokemons: [{ id: 1 }], locked: new Set(['1']), busy: new Set(), notaOf: () => 2, isProtected: () => false, nowMs, ...over,
    })?.pk.id ?? null;
    eggs.note(1, 0);
    assert.equal(ask(0, { busy: new Set(['1']) }), null);
    assert.equal(ask(0), 1);
    eggs.sent(1, 0);
    assert.equal(ask(1_000), null);
    assert.equal(ask(30_000), 1);
    eggs.sent(1, 30_000);
    assert.equal(ask(60_000), null);
    assert.equal(eggs.size, 0);
    eggs.note(1, 0);
    assert.equal(ask(0, { notaOf: () => 3.5 }), null);
    assert.equal(eggs.size, 0);
});

async function run(t, config = {}) {
    let now = START;
    let ws = null;
    const sent = [];
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, persistRuntimeState: false,
        nowFn: () => now, fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, liveEnabled: false, preyEnabled: false, dailyPassEnabled: false, trainerEnabled: false, ...config },
        resolveSession: () => ({ nick: 'Ash', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => (ws = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); }, close() { this.readyState = 3; } }),
        marketBase: {
            readSpeciesCache: () => ({ creatures }), annotateNotas() {}, salesBySpecies: () => new Map(), load() {}, getMedias: () => null,
            stats: () => ({}), eachSale() {}, syncedRecently: () => true, syncFresh: () => true, markSynced() {}, save() {}, setMedias() {}, ingestHistory: () => 0,
        },
    });
    t.after(() => controller.stop());
    const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
    controller.start();
    ws.onopen();
    const active = { id: 1, speciesId: 6, level: 200, slot: 0, hp: 100, maxHp: 100 };
    receive({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1' }], estado: { cheio: true, nick: 'Ash', level: 200, gold: 1e6, activeId: 1, noCentro: false, huntSlug: 'h1', balls: {}, items: {}, automation: {}, pokemons: [active] } });
    const born = [
        { id: 10, speciesId: 19, level: 1, ...weak }, // sai
        { id: 11, speciesId: 19, level: 1, ...strong }, // nota boa
        { id: 12, speciesId: 19, level: 1, shiny: true, ...weak }, // shiny
        { id: 13, speciesId: 21, level: 1, ...weak }, // evolução fora do catálogo
        { id: 14, speciesId: 6, level: 1, ...weak }, // sai: só a mega seria boa
        { id: 15, speciesId: 19, level: 1, ...weak }, // capturado, não veio de ovo
    ];
    for (const pk of born.slice(0, 5)) receive({ t: 'batalha', ev: [{ k: 'ovoChocou', slot: 0, ovo: 'p2', pokemon: pk }] });
    const estado = { pokemons: [active, ...born], automation: { pokemonTravado: born.map((pk) => pk.id) } };
    for (let i = 0; i < 12; i += 1) {
        now += 3_000;
        receive({ t: 'estado', estado });
        await new Promise((resolve) => setImmediate(resolve));
    }
    return sent.filter((f) => f.t === 'colecao.mover');
}

test('motor: só o nascido de ovo com nota final baixa vai da Coleção para o Depósito', async (t) => {
    const moves = await run(t);
    assert.deepEqual([...new Set(moves.map((f) => f.pokemonId))].sort(), [10, 14]);
    assert.ok(moves.every((f) => f.para === 'depot'));
});

test('motor: com a opção desligada, ninguém sai da Coleção', async (t) => {
    assert.deepEqual(await run(t, { incubatorDropLowNota: false }), []);
});
