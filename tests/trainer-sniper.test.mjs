import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    XP_SHARE_HELD_ID,
    evaluateTrainerPlan,
    evaluateTrainerTeamRotation,
    evaluateTrainerAutoEvolve,
    getHousePokemonIds,
    selectStrongestPvpTeam,
    evaluateAutoPvpTeam,
    evaluateSniperSummary,
    evaluateSniperItemListings,
    buildSniperPokemonQueries,
    evaluateSniperPokemonListings,
} from '../src/headless/trainer-sniper.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { applyPvpMessage, evaluatePvpQueue, evaluateAutoPokedexEvolve } from '../src/headless/protocol-engine.mjs';
import { advisePokemons, buildSpeciesIndex } from '../src/headless/economy-advisor.mjs';
import { planFinalEvolution, findPokedexEvolutions } from '../src/headless/evolution-plan.mjs';
import { buildDropOffering, decideDrop, frameForDecision } from '../src/headless/drop-router.mjs';
import { selectBestRaidTeam } from '../src/headless/pvp-meta.mjs';

test('destino dos drops: só guarda potencial que atinge o Mercado antes da Mega', () => {
    const pokemon = { nota: 2.1, level: 40, depot: 5000, maxNota: 6, potentialMega: { nota: 6 } };
    const belowMarket = decideDrop({ ...pokemon, potential: { nota: 3.49 } });
    assert.equal(belowMarket.action, 'deixar');
    assert.match(belowMarket.reason, /evolução normal.*abaixo de 3,5/);
    assert.equal(decideDrop({ ...pokemon, potential: { nota: 3.5, name: 'Forma final' } }).action, 'guardar');
    assert.equal(decideDrop({ ...pokemon, level: 101 }).action, 'deixar');
    assert.equal(decideDrop({ ...pokemon, shiny: true }).action, 'guardar');
    const species = buildSpeciesIndex([{ pokeId: 1, name: 'Bulbasaur', rarity: 'COMMON', type1: 'GRASS' }]);
    const advice = (nota) => advisePokemons({
        pokemons: [{ id: 10, speciesId: 1, level: 40, nota: 2.1 }],
        species,
        locationOf: () => 'depot',
        planOf: () => ({ best: { name: 'Venusaur', nota }, bestMega: { name: 'Mega Venusaur', nota: 6 } }),
    })[0];
    assert.equal(advice(3.49).action, 'depot');
    assert.equal(advice(3.5).action, 'guardar');
});

test('destino dos drops: monta somente lotes de cinco elegíveis e prefere um único tipo', () => {
    const candidate = (id, nota = 1, fields = {}) => ({ nota, pokemon: { id, level: 40, type1: 'FIRE', ...fields } });
    const four = [1, 2, 3, 4].map((id) => candidate(id));
    const blocked = [candidate(5, null), candidate(6, 3.5), candidate(7, 1, { shiny: true }), candidate(8, 1, { potencia: 4 })];
    assert.equal(buildDropOffering([...four, ...blocked, candidate(4)]), null);
    assert.equal(frameForDecision([1, 2, 3, 4, 4], { action: 'oferenda' }), null);
    assert.deepEqual(buildDropOffering([...four, ...blocked, candidate(9, 0.5, { type1: 'WATER' }), candidate(10, 2)]), {
        t: 'oferenda.girar', pokemonIds: [1, 2, 3, 4, 10],
    });
    assert.deepEqual(buildDropOffering([...four, candidate(9, 0.5, { type1: 'WATER' })]), {
        t: 'oferenda.girar', pokemonIds: [9, 1, 2, 3, 4],
    });
});

test('trainer: escadinha (50 em 50) rotaciona Exp. Share respeitando cooldown de 60s', () => {
    const tracker = {};
    const state = {
        activeId: 10,
        items: { [XP_SHARE_HELD_ID]: 1 },
        automation: { pokemonTravado: [20, 30] },
        pokemons: [
            { id: 10, nome: 'Charizard', level: 500, slot: 0 },
            { id: 20, nome: 'Garchomp', level: 48, heldItemId: null },
            { id: 30, nome: 'Tyranitar', level: 25, heldItemId: null },
        ],
    };
    const config = {
        trainerEnabled: true,
        trainerUseExpShare: true,
        trainerUseHouses: true,
        trainerMode: 'step',
        trainerStepLevels: 50,
        trainerQueue: [
            { pokemonId: 20, targetLevel: 200 },
            { pokemonId: 30, targetLevel: 200 },
        ],
    };

    // Degrau 50: minLvl = 25 -> ceiling = 50. Ambos abaixo de 50; primeiro da fila (20) pega Exp. Share
    const r1 = evaluateTrainerPlan({ state, config, tracker, nowMs: 100_000 });
    assert.deepEqual(r1.actions, [{ t: 'xpshareheld.equipar', pokemonId: 20 }]);

    // Cooldown < 60s: nenhuma acao
    state.items[XP_SHARE_HELD_ID] = 0;
    state.pokemons[1].heldItemId = XP_SHARE_HELD_ID;
    state.pokemons[1].level = 50; // bateu o degrau 50 enquanto 30 ainda esta no 25!
    const tooSoon = evaluateTrainerPlan({ state, config, tracker, nowMs: 130_000 });
    assert.equal(tooSoon.actions.length, 0);

    // Passados 60s: remove Exp. Share de 20 para passar ao 30
    const r2 = evaluateTrainerPlan({ state, config, tracker, nowMs: 165_000 });
    assert.deepEqual(r2.actions, [{ t: 'xpshareheld.remover', pokemonId: 20 }]);

    // Mais 60s: com item na bolsa, equipa no 30
    state.items[XP_SHARE_HELD_ID] = 1;
    state.pokemons[1].heldItemId = null;
    const r3 = evaluateTrainerPlan({ state, config, tracker, nowMs: 226_000 });
    assert.deepEqual(r3.actions, [{ t: 'xpshareheld.equipar', pokemonId: 30 }]);
});

test('trainer: Casa prioriza Equipe/Colecao, rejeita Depot e preserva Pokemon fora da fila', () => {
    const tracker = {};
    const state = {
        activeId: 1,
        items: {},
        automation: { pokemonTravado: [20] },
        casa: {
            lista: [
                { id: 9, rar: 'lendaria', emUso: true, postos: [999, null] }, // 999 esta fora da fila
            ],
        },
        pokemons: [
            { id: 1, nome: 'Charizard', level: 500, slot: 0 },
            { id: 999, nome: 'Mewtwo', level: 100 }, // fora da fila
            { id: 20, nome: 'Garchomp', level: 80 }, // na colecao (travado)
            { id: 30, nome: 'Magikarp', level: 10 }, // no depot (nao entra na casa)
        ],
    };
    const config = {
        trainerEnabled: true,
        trainerUseExpShare: false,
        trainerUseHouses: true,
        trainerMode: 'sequential',
        trainerQueue: [
            { pokemonId: 30, targetLevel: 100 },
            { pokemonId: 20, targetLevel: 200 },
        ],
    };

    const res = evaluateTrainerPlan({ state, config, tracker, nowMs: 50_000 });
    assert.deepEqual(res.actions, [
        { t: 'xpshare.escolher', casaId: 9, slot: 1, pokemonId: 20 },
    ]);
});

test('trainer: quando há postos livres escolhe a Casa com maior XP Share', () => {
    const state = {
        automation: { pokemonTravado: [20] },
        casa: { lista: [
            { id: 1, rar: 'comum', postos: [null] },
            { id: 2, rar: 'lendaria', postos: [null, null] },
        ] },
        pokemons: [{ id: 20, level: 50 }],
    };
    const config = { trainerEnabled: true, trainerQueue: [{ pokemonId: 20, targetLevel: 200 }] };
    assert.deepEqual(evaluateTrainerPlan({ state, config, nowMs: 90_000 }).actions, [
        { t: 'xpshare.escolher', casaId: 2, slot: 0, pokemonId: 20 },
    ]);
});

test('trainer: reconhece os postos com ID ou objeto e preserva reservas em Casa que cairiam no Depósito', () => {
    const state = {
        activeId: 1,
        noCentro: true,
        automation: { pokemonTravado: [3, 6] },
        casa: { lista: [
            { id: 10, postos: [{ id: 2 }] },
            { id: 11 },
            { id: 12, anunciada: true, postos: [4] },
        ] },
        xpShare: { casaId: '11', slots: [9] },
        pokemons: [
            { id: 1, level: 500, slot: 0 },
            { id: 2, level: 100, nota: 1, slot: 1 },
            { id: 3, level: 400, nota: 4, slot: 2 },
            { id: 4, level: 450, nota: 5, slot: 3 },
            { id: 5, level: 450, nota: 6, slot: 4 },
            { id: 6, level: 40, nota: 5 },
        ],
    };
    const config = { trainerEnabled: true, trainerUseTeamSlots: true, trainerTeamPullCollection: true };
    assert.deepEqual(getHousePokemonIds(state), new Set(['2', '9']));
    assert.deepEqual(evaluateTrainerTeamRotation({ state, config, nowMs: 90_000 }).actions, [
        { t: 'team.move', pokemonId: 3, slot: null },
    ]);
});

test('trainer: xpSharePct soma 5% da equipe com 5% Exp. Share (10%), mas casa nao soma equipe', () => {
    const state = {
        activeId: 1,
        items: {},
        casa: { lista: [{ id: 5, rar: 'lendaria', emUso: true, postos: [40] }] },
        pokemons: [
            { id: 1, nome: 'Charizard', level: 500, slot: 0 },
            { id: 10, nome: 'Garchomp', level: 100, slot: 1, heldItemId: null },
            { id: 20, nome: 'Lucario', level: 100, slot: 2, heldItemId: XP_SHARE_HELD_ID },
            { id: 30, nome: 'Snorlax', level: 100, heldItemId: XP_SHARE_HELD_ID },
            { id: 40, nome: 'Dragonite', level: 100, slot: 3, heldItemId: null },
        ],
    };
    const res = evaluateTrainerPlan({
        state,
        config: {
            trainerEnabled: false,
            trainerQueue: [
                { pokemonId: 10, targetLevel: 200 },
                { pokemonId: 20, targetLevel: 200 },
                { pokemonId: 30, targetLevel: 200 },
                { pokemonId: 40, targetLevel: 200 },
            ],
        },
    });
    const byId = new Map(res.summary.queue.map((q) => [q.pokemonId, q.xpSharePct]));
    assert.equal(byId.get(10), 5);
    assert.equal(byId.get(20), 10);
    assert.equal(byId.get(30), 5);
    assert.equal(byId.get(40), 100);
});

test('sniper: consulta somente itens abaixo do teto, respeita reservas, retencao e vendedor proprio', () => {
    const tracker = {};
    const rules = [
        { id: 'r1', itemId: 70011, itemName: 'Frag. Chave', currency: 'gold', maxPrice: 50_000, maxQty: 5, boughtQty: 2, autoBuy: true, enabled: true },
        { id: 'r2', itemId: 100, itemName: 'Fire Stone', currency: 'orb', maxPrice: 10, maxQty: 0, boughtQty: 0, autoBuy: false, enabled: true },
    ];
    const resumo = {
        70011: { anuncios: 3, minGold: 45_000 },
        100: { anuncios: 1, minOrb: 25 }, // acima do teto
    };
    const sumCmds = evaluateSniperSummary({ resumo, rules, nowMs: 10_000, tracker });
    assert.deepEqual(sumCmds, [{ t: 'market.item', itemId: 70011, moeda: 'gold' }]);

    const state = { id: 42, gold: 130_000, orbs: 100 };
    const cfg = { sniperMinGoldReserve: 50_000, sniperMinOrbsReserve: 0 }; // disponivel gold = 80k
    const syncedNowMs = 1_700_000_000_000;
    const linhas = [
        { id: 'a_meu', vendedorId: 42, vendedor: 'Eu', preco: 10_000, qtd: 5 },
        { id: 'a_retido', vendedorId: 88, vendedor: 'Fulano', preco: 20_000, qtd: 2, compravelEm: syncedNowMs + 5_000 },
        { id: 'a_ok', vendedorId: 99, vendedor: 'Beltrano', preco: 35_000, qtd: 10 },
    ];

    const res = evaluateSniperItemListings({
        itemId: 70011,
        moeda: 'gold',
        linhas,
        rules,
        state,
        config: cfg,
        tracker,
        syncedNowMs,
    });
    // Disponivel = 80k -> 80k / 35k = max 2 unidades (mesmo faltando 3 na regra e tendo 10 no anuncio)
    assert.deepEqual(res.actions, [{ t: 'market.comprar', id: 'a_ok', qtd: 2, preco: 35_000, moeda: 'gold', sorteioUi: 1 }]);
    assert.equal(res.purchases[0].qty, 2);
    assert.equal(res.recheckAtMs, syncedNowMs + 5_150);
});

test('gui: bridge WS integra Treinador Exp. Share e Sniper de Itens ponta a ponta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-tr-sn-'));
    try {
        const sentFrames = [];
        let fakeWs = null;
        const controller = createHeadlessController({
            cwd: dir,
            autoLoginOnMissingSession: false,
            disableBrowserProfileSync: true,
            liveRunner: async () => {},
            liveDisposer: () => {},
            resolveSession: () => ({
                nick: 'Gake',
                token: 'tok',
                provedor: 'google',
                dispositivo: 'uuid-test-1',
                payload: { nick: 'Gake', contaId: 1, provedor: 'google', exp: Date.now() + 3_600_000 },
                source: 'cache',
                cachePath: join(dir, 'sess.json'),
            }),
            wsFactory: () => {
                fakeWs = {
                    readyState: 1,
                    send(raw) { sentFrames.push(JSON.parse(raw)); },
                    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); },
                };
                queueMicrotask(() => {
                    fakeWs.onopen?.();
                    fakeWs.onmessage?.({
                        data: JSON.stringify({
                            t: 'welcome',
                            mercado: { catalogo: [{ id: 70011, nome: 'Frag. Chave', categoria: 'outland' }] },
                            estado: {
                                cheio: true,
                                id: 1,
                                nick: 'Gake',
                                level: 50,
                                gold: 200_000,
                                orbs: 50,
                                activeId: 10,
                                items: { 70050: 1 },
                                pokemons: [
                                    { id: 10, nome: 'Charizard', level: 200, slot: 0 },
                                    { id: 20, nome: 'Larvitar', level: 15, heldItemId: null },
                                ],
                                automation: { pokemonTravado: [20] },
                            },
                        }),
                    });
                });
                return fakeWs;
            },
        });
        try {
            await controller.start();
            await new Promise((r) => setTimeout(r, 30));
            controller.updateConfig({
                trainerEnabled: true,
                trainerQueue: [{ pokemonId: 20, targetLevel: 100 }],
                sniperEnabled: true,
                sniperRules: [{
                    id: 'r1',
                    itemId: 70011,
                    itemName: 'Frag. Chave',
                    currency: 'orb',
                    maxPrice: 10,
                    maxQty: 2,
                    autoBuy: true,
                    enabled: true,
                }],
            });
            await new Promise((r) => setTimeout(r, 20));
            assert.ok(sentFrames.some((f) => f.t === 'xpshareheld.equipar' && f.pokemonId === 20));
            assert.ok(sentFrames.some((f) => f.t === 'market.itens'));

            fakeWs.onmessage?.({
                data: JSON.stringify({ t: 'market', aba: 'itens', resumo: { 70011: { anuncios: 1, minOrb: 8 } } }),
            });
            assert.ok(sentFrames.some((f) => f.t === 'market.item' && f.itemId === 70011 && f.moeda === 'orb'));

            fakeWs.onmessage?.({
                data: JSON.stringify({
                    t: 'market',
                    aba: 'item',
                    itemId: 70011,
                    moeda: 'orb',
                    linhas: [{ id: 'lot1', vendedorId: 99, vendedor: 'Seller', preco: 8, qtd: 3 }],
                }),
            });
            assert.ok(sentFrames.some((f) => f.t === 'market.comprar' && f.id === 'lot1' && f.qtd === 2 && f.moeda === 'orb' && f.sorteioUi === 1));
            // Entrar no sorteio ainda não é compra: só conta quando o resultado chega.
            let snap = controller.getSnapshot({ includeHunts: false });
            assert.equal(snap.sniper.rules[0].boughtQty, 0);
            assert.equal(snap.sniper.rules[0].pendingQty, 2);
            assert.equal(snap.sniper.recentHits.length, 1);
            assert.equal(snap.sniper.recentHits[0].status, 'pendente');

            fakeWs.onmessage?.({ data: JSON.stringify({ t: 'batalha', ev: [{ k: 'mktSorteio', fase: 'entrou', id: 'lot1' }] }) });
            snap = controller.getSnapshot({ includeHunts: false });
            assert.equal(snap.sniper.rules[0].boughtQty, 0);
            assert.equal(snap.sniper.recentHits[0].status, 'sorteio');

            fakeWs.onmessage?.({ data: JSON.stringify({ t: 'batalha', ev: [{ k: 'mktSorteio', fase: 'fim', id: 'lot1', ok: true, qtd: 2 }] }) });
            snap = controller.getSnapshot({ includeHunts: false });
            assert.equal(snap.sniper.rules[0].boughtQty, 2);
            assert.equal(snap.sniper.rules[0].pendingQty, 0);
            assert.equal(snap.sniper.recentHits[0].status, 'comprado');
        } finally {
            controller.stop();
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('sniper pokemon: filtra por nivel, especie, shiny, retencao, reserva e anuncio proprio', () => {
    const tracker = {};
    const rules = [
        {
            id: 'pk1',
            kind: 'pokemon',
            speciesId: 0,
            speciesName: '',
            minLevel: 200,
            maxLevel: 500,
            onlyShiny: false,
            currency: 'gold',
            maxPrice: 300_000,
            maxQty: 1,
            boughtQty: 0,
            autoBuy: true,
            enabled: true,
        },
        {
            id: 'pk2',
            kind: 'pokemon',
            speciesId: 150,
            speciesName: 'Mewtwo',
            minLevel: 100,
            maxLevel: 0,
            onlyShiny: true,
            currency: 'orb',
            maxPrice: 50,
            maxQty: 1,
            boughtQty: 0,
            autoBuy: false,
            enabled: true,
        },
    ];

    const queries = buildSniperPokemonQueries({ rules, nowMs: 10_000, tracker, intervalMs: 30_000, force: true });
    assert.equal(queries.length, 2);
    assert.equal(queries[0].t, 'market.listar');
    assert.equal(queries[0].tipo, 'pokemon');
    assert.equal(queries[0].nivelMin, '200');
    assert.equal(queries[0].nivelMax, '500');
    assert.equal(queries[0].precoMax, '300000');
    assert.equal(queries[0].especieId, 0);
    assert.equal(queries[1].soShiny, true);
    assert.equal(queries[1].especieId, 150);

    const queriesCooldown = buildSniperPokemonQueries({ rules, nowMs: 15_000, tracker, intervalMs: 30_000, force: false });
    assert.equal(queriesCooldown.length, 0);

    const state = { id: 7, gold: 400_000, orbs: 100 };
    const cfg = { sniperMinGoldReserve: 150_000, sniperMinOrbsReserve: 0 }; // gold disp = 250k
    const syncedNowMs = 1_700_000_000_000;
    const linhas = [
        { tipo: 'pokemon', id: 'p_meu', vendedorId: 7, vendedor: 'Eu', preco: 100_000, moeda: 'gold', ficha: { speciesId: 6, nome: 'Charizard', level: 300 } },
        { tipo: 'pokemon', id: 'p_lvl_baixo', vendedorId: 11, vendedor: 'Joao', preco: 50_000, moeda: 'gold', ficha: { speciesId: 6, nome: 'Charizard', level: 199 } },
        { tipo: 'pokemon', id: 'p_retido', vendedorId: 12, vendedor: 'Maria', preco: 180_000, moeda: 'gold', compravelEm: syncedNowMs + 6_000, ficha: { speciesId: 149, nome: 'Dragonite', level: 250 } },
        { tipo: 'pokemon', id: 'p_ok', vendedorId: 13, vendedor: 'Lucas', preco: 220_000, moeda: 'gold', ficha: { speciesId: 248, nome: 'Tyranitar', level: 320 } },
        { tipo: 'pokemon', id: 'p_mew_nao_shiny', vendedorId: 14, vendedor: 'Ana', preco: 20, moeda: 'orb', ficha: { speciesId: 150, nome: 'Mewtwo', level: 150, shiny: false } },
        { tipo: 'pokemon', id: 'p_mew_shiny', vendedorId: 15, vendedor: 'Bia', preco: 45, moeda: 'orb', ficha: { speciesId: 150, nome: 'Mewtwo', level: 180, shiny: true } },
    ];

    const res = evaluateSniperPokemonListings({ linhas, rules, state, config: cfg, tracker, syncedNowMs });
    assert.deepEqual(res.actions, [{ t: 'market.comprar', id: 'p_ok', qtd: 1, preco: 220_000, moeda: 'gold', sorteioUi: 1 }]);
    assert.equal(res.purchases.length, 1);
    assert.equal(res.purchases[0].itemName, 'Tyranitar');
    assert.equal(res.purchases[0].level, 320);
    assert.equal(res.recheckAtMs, syncedNowMs + 6_150);
    assert.equal(res.recheckRule?.id, 'pk1');
    // p_mew_shiny disparou alerta (autoBuy: false)
    assert.ok(res.hits.some((h) => h.listingId === 'p_mew_shiny' && h.bought === false && h.shiny === true));
});

test('sniper pokemon: nota decimal, potência e IV são independentes do nível de treino', () => {
    const rule = { id: 'nota', kind: 'pokemon', maxPrice: 90, minNota: 3.5, minPower: 4, minIv: 140 };
    const queries = buildSniperPokemonQueries({
        rules: [rule, { ...rule, id: 'nota4', minNota: 4 }], force: true,
    });
    assert.deepEqual(queries.map(({ notaMin, potenciaMin, nivelMin }) => [notaMin, potenciaMin, nivelMin]),
        [['3.5', '4', '1'], ['4', '4', '1']]);
    const listing = (id, ficha) => ({ id, tipo: 'pokemon', preco: 50, moeda: 'gold', ficha });
    const good = { level: 10, nota: 3.5, potencia: 4, ivs: { hp: 25, atk: 25, def: 25, spAtk: 25, spDef: 25, speed: 25 } };
    const { hits } = evaluateSniperPokemonListings({
        rules: [rule],
        linhas: [
            listing('treinado', { ...good, level: 1000, nota: 3.49 }),
            listing('sem-nota', { ...good, nota: undefined, level: 1000 }),
            listing('p3', { ...good, potencia: 3 }),
            listing('iv-baixo', { ...good, iv: 139 }),
            listing('nota-suficiente', good),
        ],
    });
    assert.deepEqual(hits.map((hit) => hit.listingId), ['nota-suficiente']);
});

test('gui: bridge WS integra Sniper de Pokemon por nivel ponta a ponta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-pk-sn-'));
    try {
        const sentFrames = [];
        let fakeWs = null;
        const controller = createHeadlessController({
            cwd: dir,
            autoLoginOnMissingSession: false,
            disableBrowserProfileSync: true,
            liveRunner: async () => {},
            liveDisposer: () => {},
            resolveSession: () => ({
                nick: 'Gake',
                token: 'tok',
                provedor: 'google',
                dispositivo: 'uuid-test-2',
                payload: { nick: 'Gake', contaId: 1, provedor: 'google', exp: Date.now() + 3_600_000 },
                source: 'cache',
                cachePath: join(dir, 'sess.json'),
            }),
            wsFactory: () => {
                fakeWs = {
                    readyState: 1,
                    send(raw) { sentFrames.push(JSON.parse(raw)); },
                    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); },
                };
                queueMicrotask(() => {
                    fakeWs.onopen?.();
                    fakeWs.onmessage?.({
                        data: JSON.stringify({
                            t: 'welcome',
                            especies: [{ id: 248, nome: 'Tyranitar' }],
                            estado: {
                                cheio: true,
                                id: 1,
                                nick: 'Gake',
                                level: 50,
                                gold: 800_000,
                                orbs: 10,
                                activeId: 10,
                                pokemons: [{ id: 10, speciesId: 6, nome: 'Charizard', level: 200, slot: 0 }],
                            },
                        }),
                    });
                });
                return fakeWs;
            },
        });
        try {
            await controller.start();
            await new Promise((r) => setTimeout(r, 30));
            controller.updateConfig({
                sniperEnabled: true,
                sniperRules: [{
                    id: 'pk_lvl300',
                    kind: 'pokemon',
                    speciesId: 0,
                    speciesName: '',
                    minLevel: 300,
                    maxLevel: 0,
                    onlyShiny: false,
                    currency: 'gold',
                    maxPrice: 500_000,
                    maxQty: 1,
                    autoBuy: true,
                    enabled: true,
                }],
            });
            await new Promise((r) => setTimeout(r, 20));
            assert.ok(sentFrames.some((f) => f.t === 'market.listar' && f.tipo === 'pokemon' && f.nivelMin === '300' && f.precoMax === '500000'));

            fakeWs.onmessage?.({
                data: JSON.stringify({
                    t: 'market',
                    aba: 'vitrine',
                    linhas: [
                        { tipo: 'pokemon', id: 'pk_low', vendedorId: 88, vendedor: 'Seller1', preco: 200_000, moeda: 'gold', ficha: { speciesId: 248, nome: 'Tyranitar', level: 250 } },
                        { tipo: 'pokemon', id: 'pk_hit', vendedorId: 89, vendedor: 'Seller2', preco: 420_000, moeda: 'gold', ficha: { speciesId: 248, nome: 'Tyranitar', level: 350 } },
                    ],
                }),
            });
            assert.ok(sentFrames.some((f) => f.t === 'market.comprar' && f.id === 'pk_hit' && f.qtd === 1 && f.preco === 420_000 && f.moeda === 'gold'));
            assert.equal(controller.getSnapshot({ includeHunts: false }).sniper.rules[0].boughtQty, 0);
            fakeWs.onmessage?.({ data: JSON.stringify({ t: 'batalha', ev: [{ k: 'marketComprado', id: 'pk_hit', descricao: 'Tyranitar' }] }) });
            const snap = controller.getSnapshot({ includeHunts: false });
            assert.equal(snap.sniper.rules[0].boughtQty, 1);
            assert.equal(snap.sniper.recentHits.length, 1);
            assert.equal(snap.sniper.recentHits[0].kind, 'pokemon');
            assert.equal(snap.sniper.recentHits[0].level, 350);

            assert.equal(snap.config.sniperHideLotteryPopup, true);
            assert.equal(snap.sniper.hideLotteryPopup, true);
            controller.updateConfig({ sniperHideLotteryPopup: false });
            const snapOff = controller.getSnapshot({ includeHunts: false });
            assert.equal(snapOff.config.sniperHideLotteryPopup, false);
            assert.equal(snapOff.sniper.hideLotteryPopup, false);
        } finally {
            controller.stop();
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('webview-preload oculta popup Sorteio da Liberacao (#smk/.smk-janela) sem afetar sorteioUi', () => {
    const preloadSrc = readFileSync('src/electron/webview-preload.cjs', 'utf8');
    assert.ok(preloadSrc.includes('__pbSetHideMarketLottery'));
    assert.ok(preloadSrc.includes('pb-hide-smk-style'));
    assert.ok(preloadSrc.includes('.smk-janela'));
    assert.equal(preloadSrc.includes('\u2014'), false);
});

test('trainer: rotacao de equipe vai ao Centro, remove concluidos quando 5 vagas estao cheias, puxa da Colecao, espera centroLivreEm e volta para hunt', () => {
    const tracker = {};
    const state = {
        activeId: 1,
        noCentro: false,
        huntSlug: 'kanto-10',
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 11, 12, 13, 20, 30, 40] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'DoneWeak', level: 200, slot: 1 },
            { id: 11, nome: 'DoneStrong1', level: 500, slot: 2 },
            { id: 12, nome: 'DoneStrong2', level: 600, slot: 3 },
            { id: 13, nome: 'DoneStrong3', level: 700, slot: 4 },
            { id: 20, nome: 'MidCol', level: 80 },
            { id: 30, nome: 'LowCol', level: 20 },
            { id: 40, nome: 'QueueMon', level: 50 },
        ],
    };
    const config = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
        trainerMode: 'sequential',
        trainerQueue: [{ pokemonId: 40, targetLevel: 150 }],
    };

    // Bloqueio em Torre / combate / captura pendente nao envia centro.ir
    assert.deepEqual(evaluateTrainerTeamRotation({ state: { ...state, torre: { andar: 1 } }, config, tracker, nowMs: 10_000 }).actions, []);
    assert.deepEqual(evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 10_000, combatLockMs: 500 }).actions, []);
    assert.deepEqual(evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 10_000, hasCatchPriority: true }).actions, []);

    // Passo 1: fora do Centro -> vai para o Centro
    const step1 = evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 20_000 });
    assert.deepEqual(step1.actions, [{ t: 'centro.ir' }]);
    assert.equal(step1.pending, true);
    assert.equal(tracker.trainerTeamSwapPending?.returnHuntSlug, 'kanto-10');

    // Passo 2: equipe cheia (5/5) e 3 pendentes fora -> remove os 3 concluidos mais fracos (10, 11, 12), preservando 13 (mais forte) e activeId (1)
    state.noCentro = true;
    const step2 = evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 25_000 });
    assert.deepEqual(step2.actions, [
        { t: 'team.move', pokemonId: 10, slot: null },
        { t: 'team.move', pokemonId: 11, slot: null },
        { t: 'team.move', pokemonId: 12, slot: null },
    ]);
    assert.equal(step2.pending, true);

    // Passo 3: 3 slots livres + fila primeiro (40) e Colecao ordenada do menor nivel para o maior (30, depois 20)
    state.pokemons[1].slot = null;
    state.pokemons[2].slot = null;
    state.pokemons[3].slot = null;
    const step3 = evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 27_000 });
    assert.deepEqual(step3.actions, [
        { t: 'team.move', pokemonId: 40, slot: 1 },
        { t: 'team.move', pokemonId: 30, slot: 2 },
        { t: 'team.move', pokemonId: 20, slot: 3 },
    ]);
    assert.equal(step3.pending, true);
    assert.match(step3.logs[0].text, /fila de treino.*Nv 150.*Coleção.*Nv 200/);

    // Passo 4: equipe atualizada (5/5), mas centroLivreEm ainda nao liberou -> aguarda no Centro
    state.pokemons[7].slot = 1;
    state.pokemons[6].slot = 2;
    state.pokemons[5].slot = 3;
    state.centroLivreEm = 30_000;
    const waitStep = evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 29_000 });
    assert.deepEqual(waitStep.actions, []);
    assert.equal(waitStep.pending, true);

    // Passo 5: centroLivreEm passou -> cura e volta para kanto-10
    const step5 = evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 30_500 });
    assert.deepEqual(step5.actions, [{ t: 'centro.curar' }, { t: 'hunt.select', slug: 'kanto-10' }]);
    assert.equal(step5.pending, false);
    assert.equal(tracker.trainerTeamSwapPending, null);

    // Sem loop infinito no modo step quando os 4 slots reservas estao ocupados e um membro atinge o degrau enquanto outro esta atras
    const stepTracker = { trainerTeamSwapPending: { returnHuntSlug: 'kanto-10', requestedAt: 100_000 } };
    const stepState = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 20] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'StepDone', level: 100, slot: 1 },
            { id: 11, nome: 'StepDone2', level: 120, slot: 2 },
            { id: 12, nome: 'StepDone3', level: 130, slot: 3 },
            { id: 13, nome: 'StepDone4', level: 140, slot: 4 },
            { id: 20, nome: 'StepBehind', level: 60 },
        ],
    };
    const stepCfg = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerMode: 'step',
        trainerStepLevels: 50,
        trainerQueue: [
            { pokemonId: 10, targetLevel: 500 },
            { pokemonId: 11, targetLevel: 500 },
            { pokemonId: 12, targetLevel: 500 },
            { pokemonId: 13, targetLevel: 500 },
            { pokemonId: 20, targetLevel: 500 },
        ],
    };
    const s1 = evaluateTrainerTeamRotation({ state: stepState, config: stepCfg, tracker: stepTracker, nowMs: 102_000 });
    assert.deepEqual(s1.actions, [{ t: 'team.move', pokemonId: 10, slot: null }]);
    stepState.pokemons[1].slot = null;
    const s2 = evaluateTrainerTeamRotation({ state: stepState, config: stepCfg, tracker: stepTracker, nowMs: 104_000 });
    assert.deepEqual(s2.actions, [{ t: 'team.move', pokemonId: 20, slot: 1 }]);
    stepState.pokemons[5].slot = 1;
    // Agora 10 nao volta a ser re-adicionado nem removido em loop: devolve para a hunt
    const s3 = evaluateTrainerTeamRotation({ state: stepState, config: stepCfg, tracker: stepTracker, nowMs: 106_000 });
    assert.deepEqual(s3.actions, [{ t: 'centro.curar' }, { t: 'hunt.select', slug: 'kanto-10' }]);
    assert.equal(s3.pending, false);
});

test('trainer: evaluateTrainerAutoEvolve evolui linear com pedra e pula shiny, ramificado ou sem pedra', () => {
    const tracker = {};
    const speciesIndex = new Map([
        [1, { pokeId: 1, name: 'Bulbasaur', type1: 'GRASS', type2: 'POISON', evolvesToId: 2, evolveLevel: 16 }],
        [2, { pokeId: 2, name: 'Ivysaur', type1: 'GRASS', type2: 'POISON', evolvesToId: 3, evolveLevel: 32 }],
        [133, { pokeId: 133, name: 'Eevee', type1: 'NORMAL', evolvesToId: null, evolveLevel: 80 }],
    ]);
    const pedras = { GRASS: { itemId: 103, nome: 'Leaf Stone' }, NORMAL: { itemId: 101, nome: 'Dawn Stone' } };
    const baseCfg = {
        trainerEnabled: true,
        trainerAutoEvolve: true,
        trainerUseTeamSlots: true,
        trainerQueue: [{ pokemonId: 11, targetLevel: 100 }, { pokemonId: 12, targetLevel: 100 }],
    };

    // Sem pedra GRASS -> nada
    const noStone = evaluateTrainerAutoEvolve({
        state: {
            activeId: 1,
            items: { 101: 2 },
            pokemons: [
                { id: 1, speciesId: 2, level: 500, slot: 0 },
                { id: 11, speciesId: 1, level: 20, slot: 1, shiny: false },
                { id: 12, speciesId: 133, level: 90, slot: 2, shiny: false }, // Eevee ramificado
            ],
        },
        config: baseCfg,
        tracker,
        nowMs: 10_000,
        speciesIndex,
        pedras,
    });
    assert.deepEqual(noStone.actions, []);

    // Shiny mesmo com pedra nao evolui automaticamente; nao-shiny linear com pedra evolui
    const res = evaluateTrainerAutoEvolve({
        state: {
            activeId: 1,
            items: { 101: 2, 103: 1 },
            pokemons: [
                { id: 1, speciesId: 2, level: 500, slot: 0 },
                { id: 10, speciesId: 1, level: 30, slot: 1, shiny: true },
                { id: 11, speciesId: 1, level: 20, slot: 2, shiny: false },
                { id: 12, speciesId: 133, level: 90, slot: 3, shiny: false },
            ],
        },
        config: baseCfg,
        tracker,
        nowMs: 20_000,
        speciesIndex,
        pedras,
    });
    assert.deepEqual(res.actions, [{ t: 'pokemon.evoluir', pokemonId: 11, alvoId: 2 }]);
    // Cooldown 8s bloqueia chamada imediata
    assert.deepEqual(evaluateTrainerAutoEvolve({
        state: { activeId: 1, items: { 103: 1 }, pokemons: [{ id: 11, speciesId: 1, level: 20, slot: 2 }] },
        config: baseCfg,
        tracker,
        nowMs: 22_000,
        speciesIndex,
        pedras,
    }).actions, []);
});

test('evolution: findPokedexEvolutions exige Shiny Stone para Shiny e evaluateAutoPokedexEvolve pula Shiny', () => {
    const speciesIndex = new Map([
        [459, { pokeId: 459, name: 'Snover', type1: 'GRASS', type2: 'ICE', evolvesToId: 460, evolveLevel: 3000 }],
        [460, { pokeId: 460, name: 'Abomasnow', type1: 'GRASS', type2: 'ICE' }],
    ]);
    const pedras = { GRASS: { itemId: 76, nome: 'Leaf Stone' } };
    const list = findPokedexEvolutions(
        [{ id: 1, speciesId: 459, name: 'Snover', level: 3200, shiny: true }],
        new Set(),
        speciesIndex,
        { 76: 5 },
        { pedras },
    );
    assert.equal(list.length, 1);
    assert.equal(list[0].shiny, true);
    assert.equal(list[0].stoneNeeded, 'Shiny Leaf Stone');
    assert.equal(list[0].ready, false);

    // Mesmo se marcado ready=true, evaluateAutoPokedexEvolve nunca auto-evolui Shiny
    const actions = evaluateAutoPokedexEvolve(
        { nick: 'gake' },
        [{ ...list[0], ready: true }],
        { autoPokedexEvolve: true },
        {},
        100_000,
    );
    assert.deepEqual(actions, []);
});

test('arquivos do Treinador e notificacao de Colecao nao contem em-dash (U+2014)', () => {
    for (const rel of [
        'src/headless/trainer-sniper.mjs',
        'src/headless/protocol-engine.mjs',
        'src/headless/gui-server.mjs',
        'src/electron/main.mjs',
        'src/electron/hub-ui.js',
        'src/electron/renderer.html',
        'src/electron/renderer.js',
        'src/electron/i18n.js',
        'tests/trainer-sniper.test.mjs',
        'tests/captura-detalhe.test.mjs',
    ]) {
        const content = readFileSync(rel, 'utf8');
        assert.equal(content.includes('\u2014'), false, `em-dash encontrado em ${rel}`);
    }
});

test('trainer: rotacao de equipe no modo degrau (padrao) nao quebra e mantem a fila abaixo do degrau', () => {
    const tracker = {};
    const state = {
        activeId: 1,
        noCentro: true,
        huntSlug: 'kanto-10',
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 40] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'AtStep', level: 100, slot: 1 },
            { id: 40, nome: 'Behind', level: 60 },
        ],
    };
    const config = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: false,
        trainerMode: 'step',
        trainerStepLevels: 50,
        trainerQueue: [
            { pokemonId: 10, targetLevel: 200 },
            { pokemonId: 40, targetLevel: 200 },
        ],
    };
    assert.doesNotThrow(() => evaluateTrainerTeamRotation({ state, config, tracker, nowMs: 20_000 }));
});

test('trainer: a fila aceita Pokémon da Coleção e ignora o Depósito com a busca automática ligada ou desligada', () => {
    const state = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [20] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'NoDeposito', level: 30 },
            { id: 20, nome: 'NaColecao', level: 40 },
        ],
    };
    const config = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
        trainerMode: 'sequential',
        trainerQueue: [{ pokemonId: 10, targetLevel: 150 }, { pokemonId: 20, targetLevel: 150 }],
    };
    const moved = (r) => r.actions.filter((a) => a.t === 'team.move').map((a) => a.pokemonId);

    const on = evaluateTrainerTeamRotation({ state, config, tracker: {}, nowMs: 50_000 });
    assert.deepEqual(moved(on), [20]);

    const off = evaluateTrainerTeamRotation({ state, config: { ...config, trainerTeamPullCollection: false }, tracker: {}, nowMs: 50_000 });
    assert.deepEqual(moved(off), [20]);

    const onlyDepot = { ...config, trainerUseHouses: false, trainerQueue: [{ pokemonId: 10, targetLevel: 150 }] };
    const bag = { ...state, items: { [XP_SHARE_HELD_ID]: 1 } };
    assert.deepEqual(evaluateTrainerPlan({ state: bag, config: onlyDepot, nowMs: 70_000 }).actions, []);
});

test('trainer: nao remove quem bateu a meta quando ha vaga livre ou sem substituto melhor; preenche 5 vagas com os mais fortes', () => {
    // 1) Equipe 5/5 com todos concluidos e ninguem melhor fora -> nao vai ao Centro nem remove ninguem
    const stateFullDone = {
        activeId: 1,
        noCentro: false,
        huntSlug: 'kanto-10',
        automation: { pokemonTravado: [10, 11, 12, 13] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'Done1', level: 250, slot: 1 },
            { id: 11, nome: 'Done2', level: 300, slot: 2 },
            { id: 12, nome: 'Done3', level: 400, slot: 3 },
            { id: 13, nome: 'Done4', level: 500, slot: 4 },
        ],
    };
    const cfg = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
        trainerMode: 'sequential',
        trainerQueue: [],
    };
    const rIdle = evaluateTrainerTeamRotation({ state: stateFullDone, config: cfg, tracker: {}, nowMs: 20_000 });
    assert.deepEqual(rIdle.actions, [], 'nao deve ir ao Centro nem tirar Pokemon concluido sem substituto');
    assert.equal(rIdle.pending, false);

    // 2) Equipe 2/5 (Carry + DoneMon Nv 200) + 1 pendente (Nv 40) + 1 forte (Nv 1500) na Colecao:
    // mantem DoneMon na vaga 1 e coloca os outros nas vagas livres 2 e 3 (sem remover ninguem)
    const stateOpen = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 20, 30] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'DoneMon', level: 200, slot: 1 },
            { id: 20, nome: 'LowPending', level: 40 },
            { id: 30, nome: 'StrongCol', level: 1500, shiny: true, potencia: 5 },
        ],
    };
    const rOpen = evaluateTrainerTeamRotation({ state: stateOpen, config: cfg, tracker: {}, nowMs: 30_000 });
    assert.deepEqual(rOpen.actions, [
        { t: 'team.move', pokemonId: 20, slot: 2 },
        { t: 'team.move', pokemonId: 30, slot: 3 },
    ], 'preenche vagas livres sem remover DoneMon');

    // 3) Equipe 5/5 com 4 concluidos fracos + 1 Shiny P5 Nv 1800 ocioso na Colecao -> troca o mais fraco pelo mais forte e para
    const stateUpgrade = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 11, 12, 13, 99] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'Weak1', level: 200, potencia: 1, slot: 1 },
            { id: 11, nome: 'Weak2', level: 300, potencia: 2, slot: 2 },
            { id: 12, nome: 'Weak3', level: 400, potencia: 2, slot: 3 },
            { id: 13, nome: 'Weak4', level: 500, potencia: 3, slot: 4 },
            { id: 99, nome: 'MegaShiny', level: 1800, shiny: true, potencia: 5, quality: 1.7 },
        ],
    };
    const trUp = { trainerTeamSwapPending: { returnHuntSlug: 'kanto-10', requestedAt: 40_000 } };
    const u1 = evaluateTrainerTeamRotation({ state: stateUpgrade, config: cfg, tracker: trUp, nowMs: 42_000 });
    assert.deepEqual(u1.actions, [{ t: 'team.move', pokemonId: 10, slot: null }]);
    stateUpgrade.pokemons[1].slot = null;
    const u2 = evaluateTrainerTeamRotation({ state: stateUpgrade, config: cfg, tracker: trUp, nowMs: 44_000 });
    assert.deepEqual(u2.actions, [{ t: 'team.move', pokemonId: 99, slot: 1 }]);
    stateUpgrade.pokemons[5].slot = 1;
    // Agora os 4 mais fortes estao no time -> cura e volta para hunt sem ping-pong
    const u3 = evaluateTrainerTeamRotation({ state: stateUpgrade, config: cfg, tracker: trUp, nowMs: 46_000 });
    assert.deepEqual(u3.actions, [{ t: 'centro.curar' }, { t: 'hunt.select', slug: 'kanto-10' }]);
});

test('trainer: treina captura confirmada na Coleção e recompõe a equipe por nota e nível ao atingir a meta', () => {
    const config = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
    };
    const tracker = {};
    const oldReserve = { id: 2, nota: 4.5, level: 210, slot: 1 };
    const capture = { id: 6, nota: 4.5, level: 40, shiny: true, potencia: 5 };
    const depot = { id: 7, nota: 9, level: 40 };
    const state = {
        activeId: 1,
        noCentro: false,
        huntSlug: 'kanto-10',
        automation: { pokemonTravado: [] },
        pokemons: [
            { id: 1, nota: 5.5, level: 5000, slot: 0 },
            oldReserve,
            { id: 3, nota: 4.6, level: 200, slot: 2 },
            { id: 4, nota: 4.7, level: 450, slot: 3 },
            { id: 5, nota: 4.8, level: 500, slot: 4 },
            capture,
            depot,
        ],
    };
    const actionsAt = (nowMs) => evaluateTrainerTeamRotation({ state, config, tracker, nowMs }).actions;

    assert.deepEqual(actionsAt(20_000), [], 'Coleção vazia mantém a equipe na hunt');
    state.automation.pokemonTravado.push(oldReserve.id, capture.id);
    assert.deepEqual(actionsAt(22_000), [{ t: 'centro.ir' }]);
    state.noCentro = true;
    assert.deepEqual(actionsAt(24_000), [{ t: 'team.move', pokemonId: oldReserve.id, slot: null }]);
    oldReserve.slot = null;
    assert.deepEqual(actionsAt(26_000), [{ t: 'team.move', pokemonId: capture.id, slot: 1 }]);
    capture.slot = 1;
    assert.deepEqual(actionsAt(28_000), [{ t: 'centro.curar' }, { t: 'hunt.select', slug: 'kanto-10' }]);
    assert.deepEqual(tracker.teamPreview.training.map(({ id, level, targetLevel }) => ({ id, level, targetLevel })), [
        { id: capture.id, level: 40, targetLevel: 200 },
    ]);
    assert.equal(tracker.teamPreview.farmReserves.at(-1).id, oldReserve.id);
    state.noCentro = false;
    capture.level = 199;
    assert.deepEqual(actionsAt(40_000), []);

    capture.level = 200;
    assert.deepEqual(actionsAt(42_000), [{ t: 'centro.ir' }]);
    state.noCentro = true;
    assert.deepEqual(actionsAt(44_000), [{ t: 'team.move', pokemonId: capture.id, slot: null }]);
    capture.slot = null;
    assert.deepEqual(actionsAt(46_000), [{ t: 'team.move', pokemonId: oldReserve.id, slot: 1 }]);
    oldReserve.slot = 1;
    assert.deepEqual(actionsAt(48_000), [{ t: 'centro.curar' }, { t: 'hunt.select', slug: 'kanto-10' }]);

    state.noCentro = false;
    capture.nota = 4.55;
    assert.deepEqual(actionsAt(60_000), [{ t: 'centro.ir' }], 'nota maior vence mesmo com nível menor');
});

test('pvp: evaluateAutoPvpTeam pede pvp.info, salva os 5 mais fortes preservando casas e evita spam', () => {
    const pvp = {};
    const tracker = {};
    const stats = { hp: 100, atk: 100, def: 100, spAtk: 100, spDef: 100, speed: 100 };
    const speciesCatalog = new Map([[1, { baseStats: stats }], [2, {
        baseStats: { ...stats, hp: 150, spAtk: 160 },
        attacks: [{ power: 130, cooldownMs: 1000, learnLevel: 1 }],
    }], [3, { baseStats: { hp: 20, atk: 20, def: 20, spAtk: 20, spDef: 20, speed: 20 } }]]);
    const state = {
        pokemons: [
            { id: 1, nome: 'MonA', level: 1000, potencia: 4, quality: 1.5, shiny: true },
            { id: 2, nome: 'MonB', level: 900, potencia: 4, quality: 1.4 },
            { id: 3, nome: 'MonC', level: 800, potencia: 3, quality: 1.3 },
            { id: 4, nome: 'MonD', level: 700, potencia: 3, quality: 1.2 },
            { id: 5, nome: 'MonE', level: 2000, potencia: 1, quality: 1.0, stats: { atk: 999_999 } },
            { id: 6, nome: 'MonF', level: 350, potencia: 5, quality: 1.7, shiny: true, naColecao: true },
        ].map((pk) => ({ ...pk, speciesId: pk.id === 6 ? 2 : (pk.id === 5 ? 3 : 1) })),
    };
    const cfg = { pvpAutoTeam: true, pvpQueue: true };
    const evaluate = (nowMs, catalog = speciesCatalog) =>
        evaluateAutoPvpTeam({ state, pvp, config: cfg, tracker, nowMs, speciesCatalog: catalog });

    // Antes de receber pvp.info -> solicita pvp.info completo (sem soCaixa) e bloqueia race com pvpQueue no mesmo tick
    const rInfo = evaluate(50_000);
    assert.deepEqual(rInfo.actions, [{ t: 'pvp.info' }]);
    assert.deepEqual(evaluatePvpQueue(pvp, cfg, 50_000), [], 'pvpQueue nao deve entrar na fila antes da resposta de pvp.info');

    // Servidor devolve time atual [1,2,3,4,5] com casas customizadas para 1 e 2
    applyPvpMessage(pvp, { t: 'pvp', time: [1, 2, 3, 4, 5], casas: { '1': 0, '2': 1 } }, 51_000);
    assert.equal(pvp.timeLoaded, true);
    const partialCatalog = new Map(speciesCatalog);
    partialCatalog.delete(1);
    assert.deepEqual(evaluate(53_000, partialCatalog).actions, []);
    assert.deepEqual(evaluatePvpQueue(pvp, cfg, 100_000), [], 'catálogo parcial não libera a fila');

    // Na fila -> nao salva durante busca de partida
    pvp.na = true;
    assert.deepEqual(evaluate(54_000).actions, []);
    pvp.na = false;

    // Fora da fila -> detecta que MonF (6) e mais forte que MonE (5) e salva top 5 preservando casas 0 e 1
    const rSave = evaluate(110_000);
    assert.equal(rSave.actions.length, 1);
    assert.equal(rSave.actions[0].t, 'pvp.time.salvar');
    assert.deepEqual(rSave.actions[0].pokemonIds.slice().sort((a, b) => a - b), [1, 2, 3, 4, 6]);
    assert.equal(rSave.actions[0].casas['1'], 0, 'preserva casa existente do Pokemon 1');
    assert.equal(rSave.actions[0].casas['2'], 1, 'preserva casa existente do Pokemon 2');
    assert.equal(new Set(Object.values(rSave.actions[0].casas)).size, 5, '5 casas distintas no tabuleiro');
    assert.deepEqual(evaluatePvpQueue(pvp, cfg, 110_000), [], 'aguarda a confirmação da escalação');

    // Servidor confirma timeSalvo -> proxima avaliacao nao envia nada (zero spam)
    applyPvpMessage(pvp, { t: 'pvp', timeSalvo: rSave.actions[0].pokemonIds, casasSalvas: rSave.actions[0].casas }, 111_000);
    const rNoop = evaluate(111_000);
    assert.deepEqual(rNoop.actions, []);
    assert.deepEqual(evaluatePvpQueue(pvp, cfg, 111_000), [{ t: 'pvp.fila.entrar' }]);

    // Sanity check direto em selectStrongestPvpTeam
    const top = selectStrongestPvpTeam(state.pokemons, speciesCatalog);
    assert.equal(top.pokemonIds.length, 5);
    assert.equal(top.pokemonIds[0], 6);

    applyPvpMessage(pvp, { t: 'pvp', time: [], casas: {} }, 145_000);
    state.pokemons.push({ id: 7, speciesId: 99999, nome: 'Forma sem ficha' });
    const withUnknown = evaluate(146_000);
    assert.deepEqual(withUnknown.actions[0].pokemonIds, top.pokemonIds);
    assert.match(withUnknown.logs[0].text, /Sem poder disponível para 1 Pokémon/);

    applyPvpMessage(pvp, { t: 'pvp', time: [1, 2, 3, 4, 7] }, 147_000);
    assert.deepEqual(evaluate(180_000).actions, [], 'preserva um membro salvo cujo poder ainda é desconhecido');
});

test('trainer: troca sempre pelo mais fraco do time (mesmo fora de pokemonTravado) e protege na Colecao antes de remover', () => {
    const cfg = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
        trainerMode: 'sequential',
        trainerQueue: [],
    };

    // 1) Time 5/5 com Dragonite Nv 2000 (travado/concluido) e Pidgey Nv 150 (nao travado):
    // pendente da Colecao (Nv 30) deve tirar o Pidgey (mais fraco), travando-o na Colecao antes do team.move
    const stPending = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 50] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'Dragonite', level: 2000, nota: 7, potencia: 5, shiny: true, slot: 1 },
            { id: 11, nome: 'Tyranitar', level: 1500, nota: 5, potencia: 4, slot: 2 },
            { id: 12, nome: 'Blastoise', level: 1200, nota: 4.5, potencia: 4, slot: 3 },
            { id: 13, nome: 'Pidgey', level: 250, nota: 3.5, potencia: 1, slot: 4 },
            { id: 50, nome: 'Larvitar', level: 30 },
        ],
    };
    const tr1 = {};
    const r1 = evaluateTrainerTeamRotation({ state: stPending, config: cfg, tracker: tr1, nowMs: 10_000 });
    assert.deepEqual(r1.actions, [
        { t: 'colecao.mover', pokemonId: 13, para: 'colecao' },
    ], 'passo 1: protege o mais fraco (Pidgey 13) na Colecao antes de remover da equipe');
    // Apos o servidor confirmar pokemonTravado com 13 -> passo 2 envia team.move(slot: null)
    stPending.automation.pokemonTravado.push(13);
    const r1b = evaluateTrainerTeamRotation({ state: stPending, config: cfg, tracker: tr1, nowMs: 12_000 });
    assert.deepEqual(r1b.actions, [
        { t: 'team.move', pokemonId: 13, slot: null },
    ], 'passo 2: remove Pidgey 13 da equipe somente apos confirmacao na Colecao');

    // 2) Time 5/5 com 4 reservas fora de pokemonTravado, zero pendentes abaixo da meta, e Garchomp Shiny Nv 1900 na Colecao:
    // deve proteger o mais fraco (Snover 13) na Colecao primeiro e so remover apos confirmacao
    const stUpgrade = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [99] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'Tyranitar', level: 1500, nota: 5, potencia: 4, slot: 1 },
            { id: 11, nome: 'Meganium', level: 1400, nota: 4.8, potencia: 3, slot: 2 },
            { id: 12, nome: 'Heracross', level: 1000, nota: 4.5, potencia: 3, slot: 3 },
            { id: 13, nome: 'Snover', level: 500, nota: 3.5, potencia: 1, slot: 4 },
            { id: 99, nome: 'Garchomp', level: 1900, nota: 7.5, potencia: 5, quality: 1.7, shiny: true },
        ],
    };
    const tr2 = {};
    const r2 = evaluateTrainerTeamRotation({ state: stUpgrade, config: cfg, tracker: tr2, nowMs: 20_000 });
    assert.deepEqual(r2.actions, [
        { t: 'colecao.mover', pokemonId: 13, para: 'colecao' },
    ], 'protege reserva nao-travado mais fraco (Snover 13) antes de trocar pelo mais forte da Colecao');

    // 2b) Se o servidor recusar colecao.mover 2 vezes seguidas (cooldown DEPOT_MOVE_RETRY_MS = 5s), para de tentar remover o mesmo reserva (evita loop no Centro)
    const r2Retry = evaluateTrainerTeamRotation({ state: stUpgrade, config: cfg, tracker: tr2, nowMs: 25_000 });
    assert.deepEqual(r2Retry.actions, [{ t: 'colecao.mover', pokemonId: 13, para: 'colecao' }]);
    const r2Skip = evaluateTrainerTeamRotation({ state: stUpgrade, config: cfg, tracker: tr2, nowMs: 31_000 });
    assert.equal(r2Skip.actions.some((a) => a.pokemonId === 13), false, 'apos 2 falhas nao insiste no mesmo reserva nao-travado');

    // 2c) Se a Colecao estiver lotada (3000 travados), nao remove reserva nao-travado para o Depot
    const fullTravados = Array.from({ length: 3000 }, (_, i) => 10_000 + i);
    fullTravados[0] = 99;
    const stFullCol = {
        ...stUpgrade,
        automation: { pokemonTravado: fullTravados },
    };
    const rFullCol = evaluateTrainerTeamRotation({ state: stFullCol, config: cfg, tracker: {}, nowMs: 25_000 });
    assert.deepEqual(rFullCol.actions, [], 'com Colecao cheia (3000) nao remove reserva nao-travado para o Depot');

    // 2d) Pokemon anunciado no mercado ou de teste e ignorado tanto na fila quanto na Colecao
    const stMarket = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [51, 52] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 51, nome: 'ListedMon', level: 20, anunciado: true },
            { id: 52, nome: 'TestMon', level: 20, ehTeste: true },
        ],
    };
    const rMarket = evaluateTrainerTeamRotation({
        state: stMarket,
        config: { ...cfg, trainerQueue: [{ pokemonId: 51, targetLevel: 200 }] },
        tracker: {},
        nowMs: 26_000,
    });
    assert.deepEqual(rMarket.actions, [], 'ignora Pokemon anunciado ou ehTeste na fila e na Colecao');

    // 3) Se na Colecao so tem mais fracos que o time atual (e >= meta), nao faz nada
    const stWeakerCol = {
        activeId: 1,
        noCentro: false,
        huntSlug: 'kanto-10',
        automation: { pokemonTravado: [88] },
        pokemons: [
            { id: 1, nome: 'Carry', level: 5000, slot: 0 },
            { id: 10, nome: 'Tyranitar', level: 1500, potencia: 4, slot: 1 },
            { id: 11, nome: 'Meganium', level: 1400, potencia: 4, slot: 2 },
            { id: 12, nome: 'Heracross', level: 1200, potencia: 4, slot: 3 },
            { id: 13, nome: 'Blastoise', level: 1100, potencia: 4, slot: 4 },
            { id: 88, nome: 'Rattata', level: 250, potencia: 1 },
        ],
    };
    const r3 = evaluateTrainerTeamRotation({ state: stWeakerCol, config: cfg, tracker: {}, nowMs: 30_000 });
    assert.deepEqual(r3.actions, [], 'nao troca quando a Colecao so tem mais fracos que o time atual');
});

test('trainer: prefere nota >= 3.5 e Colecao (nunca Depot), substitui reservas nota < 3.5 e nao trava lixo na Colecao', () => {
    const cfg = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 400,
        trainerMode: 'step',
        trainerQueue: [],
    };

    // 1) Colecao tem Buizel N 0.67 (Nv 40) e Garchomp N 4.8 (Nv 120), alem de Depot N 5.0 (Nv 30):
    // deve puxar Garchomp N 4.8 da Colecao antes do Buizel N 0.67, e nunca puxar do Depot.
    const st1 = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 20] },
        pokemons: [
            { id: 1, nome: 'Venusaur', level: 1796, nota: 3.714, slot: 0 },
            { id: 10, nome: 'BuizelTrash', level: 40, nota: 0.67, potencia: 1 },
            { id: 20, nome: 'GarchompGood', level: 120, nota: 4.8, potencia: 2 },
            { id: 30, nome: 'DepotMon', level: 30, nota: 5.0, potencia: 2 },
        ],
    };
    const r1 = evaluateTrainerTeamRotation({ state: st1, config: cfg, tracker: {}, nowMs: 10_000 });
    assert.deepEqual(r1.actions, [
        { t: 'team.move', pokemonId: 20, slot: 1 },
    ], 'puxa nota >= 3.5 da Colecao e ignora Pokemon fraco ou no Depot');

    // 2) Reserva de nota >= 3.5 ja concluido (>= 400) NUNCA e expulso por um nota < 3.5 da Colecao
    const st2 = {
        activeId: 1,
        noCentro: false,
        huntSlug: 'sinnoh-1',
        automation: { pokemonTravado: [10, 11, 12, 13, 99] },
        pokemons: [
            { id: 1, nome: 'Venusaur', level: 1796, nota: 3.714, slot: 0 },
            { id: 10, nome: 'Good1', level: 450, nota: 4.0, slot: 1 },
            { id: 11, nome: 'Good2', level: 460, nota: 4.2, slot: 2 },
            { id: 12, nome: 'Good3', level: 470, nota: 4.5, slot: 3 },
            { id: 13, nome: 'Good4', level: 480, nota: 5.0, slot: 4 },
            { id: 99, nome: 'BuizelTrash', level: 40, nota: 0.68, potencia: 1 },
        ],
    };
    const r2 = evaluateTrainerTeamRotation({ state: st2, config: cfg, tracker: {}, nowMs: 20_000 });
    assert.deepEqual(r2.actions, [], 'nota < 3.5 da Colecao nao expulsa reservas nota >= 3.5');

    // 3) Equipe cheia com 4 Buizels N < 3.5 (Nv 262..407) + 1 Pokemon N 4.5 (Nv 420) na Colecao:
    // substitui imediatamente o Buizel mais fraco mesmo quando o Buizel tem nivel alto
    const st3 = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [10, 11, 12, 13, 50] },
        pokemons: [
            { id: 1, nome: 'Venusaur', level: 1796, nota: 3.714, slot: 0 },
            { id: 10, nome: 'Buizel1', level: 262, nota: 1.046, potencia: 1, slot: 1 },
            { id: 11, nome: 'Buizel2', level: 400, nota: 0.684, potencia: 1, slot: 2 },
            { id: 12, nome: 'Buizel3', level: 407, nota: 1.426, potencia: 1, slot: 3 },
            { id: 13, nome: 'Buizel4', level: 400, nota: 0.670, potencia: 1, slot: 4 },
            { id: 50, nome: 'GoodCol', level: 150, nota: 4.5, potencia: 2 },
        ],
    };
    const tracker3 = {};
    const rotate3 = (nowMs) => evaluateTrainerTeamRotation({
        state: st3, config: cfg, tracker: tracker3, nowMs, normalEvolutionNota: (pk) => pk.nota,
    });
    const r3 = rotate3(30_000);
    assert.deepEqual(r3.actions, [
        { t: 'colecao.mover', pokemonId: 13, para: 'depot' },
    ], 'muda o destino do Buizel de menor nota antes de liberar a vaga');
    assert.deepEqual(rotate3(32_000).actions, [], 'espera o servidor confirmar o destino');
    st3.automation.pokemonTravado = st3.automation.pokemonTravado.filter((id) => id !== 13);
    assert.deepEqual(rotate3(32_001).actions, [{ t: 'team.move', pokemonId: 13, slot: null }]);
    st3.pokemons.find((pk) => pk.id === 13).slot = null;
    assert.deepEqual(rotate3(34_000).actions, [{ t: 'team.move', pokemonId: 50, slot: 4 }]);

    // 4) Reserva nao-travado com nota < 3.5 (lixo do Depot) sai direto com team.move SEM enviar colecao.mover
    const st4 = {
        activeId: 1,
        noCentro: true,
        centroLivreEm: 0,
        automation: { pokemonTravado: [50] },
        pokemons: [
            { id: 1, nome: 'Venusaur', level: 1796, nota: 3.714, slot: 0 },
            { id: 10, nome: 'Good1', level: 500, nota: 4.5, slot: 1 },
            { id: 11, nome: 'Good2', level: 500, nota: 4.5, slot: 2 },
            { id: 12, nome: 'Good3', level: 500, nota: 4.5, slot: 3 },
            { id: 13, nome: 'BuizelDepotTrash', level: 40, nota: 0.67, potencia: 1, slot: 4 },
            { id: 50, nome: 'GoodCol', level: 120, nota: 4.8, potencia: 2 },
        ],
    };
    const r4 = evaluateTrainerTeamRotation({ state: st4, config: cfg, tracker: {}, nowMs: 40_000 });
    assert.deepEqual(r4.actions, [
        { t: 'team.move', pokemonId: 13, slot: null },
    ], 'nao envia colecao.mover para lixo nota < 3.5 fora da Colecao');

    // 5) advisePokemons + decideDrop com dropKeepFinalMult=10 nao move Buizel N < 3.5 (Floatzel N < 3.5) para Colecao
    const idx = buildSpeciesIndex([
        {
            pokeId: 418, name: 'Buizel', rarity: 'COMMON', type1: 'WATER',
            baseHp: 55, baseAtk: 65, baseDef: 35, baseSpAtk: 60, baseSpDef: 30, baseSpeed: 85,
            huntLevel: 40, evolvesToId: 419, evolveLevel: 26, priceNpc: 5_000, sellValue: 5_000,
        },
        {
            pokeId: 419, name: 'Floatzel', rarity: 'COMMON', type1: 'WATER',
            baseHp: 85, baseAtk: 105, baseDef: 55, baseSpAtk: 85, baseSpDef: 50, baseSpeed: 115,
            huntLevel: 80, evolvesToId: 0, evolveLevel: 0, priceNpc: 10_000, sellValue: 10_000,
        },
    ]);
    const now = 1_700_700_000_000;
    const sales = new Map([
        [419, [
            { em: now - 86_400_000, sp: 419, lv: 80, sh: 0, pot: 1, pr: 400_000, m: 'gold' },
            { em: now - 2 * 86_400_000, sp: 419, lv: 80, sh: 0, pot: 1, pr: 450_000, m: 'gold' },
            { em: now - 3 * 86_400_000, sp: 419, lv: 80, sh: 0, pot: 1, pr: 500_000, m: 'gold' },
        ]],
    ]);
    const rows = advisePokemons({
        pokemons: [{ id: 777, speciesId: 418, level: 40, iv: 60, quality: 1.05, potencia: 1, shiny: false }],
        locationOf: () => 'depot',
        species: idx,
        salesBySpecies: sales,
        nowMs: now,
        planOf: (pk) => planFinalEvolution(pk, idx),
        keepNota: 3.5,
        keepFinalMult: 10,
    });
    const dropDec = decideDrop(rows[0], { dropKeepNota: 3.5, dropKeepFinalMult: 10, dropRest: 'deixar' });
    assert.notEqual(rows[0].action, 'guardar', 'Buizel com forma final nota < 3.5 nao deve sugerir guardar');
    assert.notEqual(dropDec.action, 'guardar', 'dropKeepFinalMult nao deve mover Buizel nota < 3.5 para Colecao');
});

test('trainer: retirada após a meta preserva potencial normal e especiais, e não retira sem confirmação do Depósito', () => {
    const fixture = (extra = {}) => ({
        activeId: 1, noCentro: true, centroLivreEm: 0,
        automation: { pokemonTravado: [2, 6] },
        pokemons: [
            { id: 1, nome: 'Ativo', slot: 0, level: 500, nota: 4 },
            { id: 2, nome: 'Reserva', slot: 1, level: 200, nota: 2.8, ...extra },
            { id: 3, nome: 'Reserva 3', slot: 2, level: 500, nota: 5 },
            { id: 4, nome: 'Reserva 4', slot: 3, level: 500, nota: 5 },
            { id: 5, nome: 'Reserva 5', slot: 4, level: 500, nota: 5 },
            { id: 6, nome: 'Substituto', level: 500, nota: 4.5 },
        ],
    });
    const config = { trainerEnabled: true, trainerUseTeamSlots: true, trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200, trainerQueue: [{ pokemonId: 2, targetLevel: 200 }] };
    const rotate = (state, potential, tracker = {}, nowMs = 20_000) =>
        evaluateTrainerTeamRotation({ state, config, tracker, nowMs, normalEvolutionNota: () => potential }).actions;
    assert.deepEqual(rotate(fixture(), 3.5), [{ t: 'team.move', pokemonId: 2, slot: null }]);
    assert.deepEqual(rotate(fixture({ shiny: true }), 3.2), [{ t: 'team.move', pokemonId: 2, slot: null }]);
    assert.deepEqual(rotate(fixture(), null), [{ t: 'team.move', pokemonId: 2, slot: null }]);

    const state = fixture();
    const tracker = {};
    const depot = [{ t: 'colecao.mover', pokemonId: 2, para: 'depot' }];
    assert.deepEqual(rotate(state, 3.2, tracker), depot);
    assert.deepEqual(rotate(state, 3.2, tracker, 22_000), []);
    assert.deepEqual(rotate(state, 3.2, tracker, 25_000), depot);
    assert.deepEqual(rotate(state, 3.2, tracker, 31_000), [], 'não retira um Pokémon com a Coleção ainda marcada após duas tentativas');
});

test('trainer: auto-treino da Coleção entra depois da fila manual, respeita meta, regras, nota e ignorados', () => {
    const mk = (id, level, extra = {}) => ({ id, speciesId: id, level, ...extra });
    const state = {
        activeId: 99,
        automation: { pokemonTravado: [1, 2, 3, 4, 5, 6] },
        pokemons: [mk(1, 10), mk(2, 10), mk(3, 300), mk(4, 10), mk(5, 10, { anunciado: true }), mk(6, 10), mk(7, 10), mk(99, 10, { slot: 0 })],
        items: {},
        casa: { lista: [{ id: 1, rar: 'comum', postos: [null] }] },
    };
    const base = { trainerEnabled: true, trainerQueue: [{ pokemonId: 1, targetLevel: 50 }] };

    const off = evaluateTrainerPlan({ state, config: base, tracker: {}, nowMs: 1_000_000 });
    assert.deepEqual(off.summary.queue.map((q) => q.idStr), ['1']);

    const on = evaluateTrainerPlan({
        state,
        config: { ...base, trainerAutoCollection: true, trainerAutoTarget: 100, trainerAutoRules: [{ speciesId: 6, targetLevel: 5 }], trainerAutoSkip: [4] },
        tracker: {},
        nowMs: 1_000_000,
    });
    const ids = on.summary.queue.map((q) => q.idStr);
    // manual primeiro; 3 ja passou da meta, 4 foi dispensado, 5 anunciado, 6 ja bateu a regra (Nv 5), 7 e depot
    assert.deepEqual(ids, ['1', '2']);
    assert.equal(on.summary.queue[0].auto, false);
    assert.equal(on.summary.queue[1].auto, true);
    assert.equal(on.summary.queue[1].targetLevel, 100);
    // a Casa recebe o primeiro Pokemon automatico depois do manual
    assert.ok(on.actions.some((a) => a.t === 'xpshare.escolher' && a.pokemonId === 1));
});

test('trainer: team rotation puxa da Coleção, mantém enquanto < alvo e substitui ao atingir trainerAutoTarget', () => {
    const configBase = {
        trainerEnabled: true,
        trainerAutoCollection: true,
        trainerAutoTarget: 100,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: false,
        trainerMode: 'sequential',
        trainerQueue: [],
    };
    const makeState = (pokemons) => ({
        activeId: 1,
        noCentro: true,
        automation: { pokemonTravado: [501, 502] },
        pokemons,
    });

    // Passo 1: slot 1 livre -> puxa 501 da Colecao
    const pullPlan = evaluateTrainerTeamRotation({
        state: makeState([
            { id: 1, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
            { id: 501, nome: 'ColA', level: 20, slot: null, speciesId: 10, nota: 5 },
            { id: 502, nome: 'ColB', level: 30, slot: null, speciesId: 11, nota: 3 },
        ]),
        config: configBase,
        nowMs: 10_000,
    });
    assert.deepEqual(pullPlan.actions, [
        { t: 'team.move', pokemonId: 501, slot: 1 },
        { t: 'team.move', pokemonId: 502, slot: 2 },
    ]);

    // Passo 2: 501 em slot reserva com level < 100 (e 502 agora no slot 2, equipe 3/5) -> mantem 501
    const keepPlan = evaluateTrainerTeamRotation({
        state: makeState([
            { id: 1, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
            { id: 501, nome: 'ColA', level: 50, slot: 1, speciesId: 10, nota: 5 },
            { id: 502, nome: 'ColB', level: 30, slot: 2, speciesId: 11, nota: 3 },
        ]),
        config: configBase,
        nowMs: 20_000,
    });
    assert.equal(keepPlan.actions.some((a) => a.t === 'team.move' && Number(a.pokemonId) === 501 && a.slot === null), false);

    // Passo 3: equipe cheia (5/5) com 501 no alvo (level 100) e 502 na Colecao -> remove 501 e depois puxa 502
    const fullState = {
        activeId: 1,
        noCentro: true,
        automation: { pokemonTravado: [501, 502, 503, 504, 505] },
        pokemons: [
            { id: 1, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
            { id: 501, nome: 'ColA', level: 100, slot: 1, speciesId: 10, nota: 5 },
            { id: 503, nome: 'ColC', level: 40, slot: 2, speciesId: 12, nota: 4 },
            { id: 504, nome: 'ColD', level: 45, slot: 3, speciesId: 13, nota: 4 },
            { id: 505, nome: 'ColE', level: 50, slot: 4, speciesId: 14, nota: 4 },
            { id: 502, nome: 'ColB', level: 30, slot: null, speciesId: 11, nota: 3 },
        ],
    };
    const removePlan = evaluateTrainerTeamRotation({
        state: fullState,
        config: configBase,
        nowMs: 30_000,
    });
    assert.ok(removePlan.actions.some((a) => a.t === 'team.move' && Number(a.pokemonId) === 501 && a.slot === null));

    fullState.pokemons[1].slot = null;
    const addPlan = evaluateTrainerTeamRotation({
        state: fullState,
        config: configBase,
        nowMs: 35_000,
    });
    assert.ok(addPlan.actions.some((a) => a.t === 'team.move' && Number(a.pokemonId) === 502 && a.slot === 1));
});

test('trainer: House e Exp. Share rotacionam quando Pokémon da Coleção atinge trainerAutoTarget', () => {
    const plan = evaluateTrainerPlan({
        state: {
            activeId: 99,
            automation: { pokemonTravado: [601, 602, 603, 604] },
            casa: { lista: [{ id: 1, rar: 'lendaria', postos: [601] }] },
            items: { [XP_SHARE_HELD_ID]: 0 },
            pokemons: [
                { id: 99, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
                { id: 601, nome: 'HouseDone', level: 100, slot: null, speciesId: 20, casa: 1, nota: 5 },
                { id: 602, nome: 'ExpDone', level: 100, slot: 1, speciesId: 21, heldItemId: XP_SHARE_HELD_ID, nota: 4 },
                { id: 603, nome: 'ExpNext', level: 40, slot: 2, speciesId: 22, nota: 3 },
                { id: 604, nome: 'HouseNext', level: 25, slot: null, speciesId: 23, nota: 5 },
            ],
        },
        config: {
            trainerEnabled: true,
            trainerAutoCollection: true,
            trainerAutoTarget: 100,
            trainerQueue: [],
        },
        nowMs: 100_000,
    });
    assert.ok(plan.actions.some((a) => a.t === 'xpshare.escolher' && Number(a.casaId) === 1 && Number(a.pokemonId) === 604));
    assert.ok(plan.actions.some((a) => a.t === 'xpshareheld.remover' && Number(a.pokemonId) === 602));
});

test('trainer: team rotation respeita trainerAutoMinNota via speciesCatalog e não repuxa trainerAutoSkip com trainerTeamPullCollection', () => {
    const speciesCatalog = {
        byId: new Map([
            [10, { pokeId: 10, name: 'StrongCol', hp: 130, atk: 130, def: 130, spa: 130, spd: 130, spe: 130 }],
            [11, { pokeId: 11, name: 'LowNotaCol', hp: 30, atk: 30, def: 30, spa: 30, spd: 30, spe: 30 }],
            [12, { pokeId: 12, name: 'SkippedCol', hp: 130, atk: 130, def: 130, spa: 130, spd: 130, spe: 130 }],
        ]),
    };
    const highIvs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
    const lowIvs = { hp: 5, atk: 5, def: 5, spa: 5, spd: 5, spe: 5 };
    const plan = evaluateTrainerTeamRotation({
        state: {
            activeId: 1,
            noCentro: true,
            automation: { pokemonTravado: [701, 702, 703] },
            pokemons: [
                { id: 1, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
                { id: 701, nome: 'StrongCol', level: 20, slot: null, speciesId: 10, potencia: 5, qualidade: 1.2, ivs: highIvs },
                { id: 702, nome: 'LowNotaCol', level: 20, slot: null, speciesId: 11, potencia: 1, qualidade: 0.8, ivs: lowIvs },
                { id: 703, nome: 'SkippedCol', level: 20, slot: null, speciesId: 12, potencia: 5, qualidade: 1.2, ivs: highIvs },
            ],
        },
        config: {
            trainerEnabled: true,
            trainerAutoCollection: true,
            trainerAutoTarget: 150,
            trainerAutoMinNota: 4.0,
            trainerAutoSkip: ['703'],
            trainerUseTeamSlots: true,
            trainerTeamPullCollection: true,
            trainerMode: 'sequential',
            trainerQueue: [],
        },
        speciesCatalog,
        nowMs: 10_000,
    });
    assert.deepEqual(plan.actions, [{ t: 'team.move', pokemonId: 701, slot: 1 }]);
});

test('trainer: evaluateTrainerAutoEvolve evolui Pokémon de trainerAutoCollection em Casa ou Exp. Share', () => {
    const speciesIndex = new Map([
        [1, { pokeId: 1, name: 'Bulbasaur', type1: 'GRASS', type2: 'POISON', evolvesToId: 2, evolveLevel: 16 }],
        [2, { pokeId: 2, name: 'Ivysaur', type1: 'GRASS', type2: 'POISON', evolvesToId: 3, evolveLevel: 32 }],
    ]);
    const pedras = { GRASS: { itemId: 103, nome: 'Leaf Stone' } };
    const res = evaluateTrainerAutoEvolve({
        state: {
            activeId: 99,
            items: { 103: 2 },
            casa: { lista: [{ id: 1, rar: 'comum', postos: [801] }] },
            automation: { pokemonTravado: [801] },
            pokemons: [
                { id: 99, speciesId: 2, level: 150, slot: 0 },
                { id: 801, nome: 'Bulbasaur', level: 40, slot: null, speciesId: 1, casa: 1, shiny: false },
            ],
        },
        config: {
            trainerEnabled: true,
            trainerAutoEvolve: true,
            trainerAutoCollection: true,
            trainerAutoTarget: 100,
            trainerQueue: [],
        },
        tracker: {},
        nowMs: 20_000,
        speciesIndex,
        pedras,
    });
    assert.deepEqual(res.actions, [{ t: 'pokemon.evoluir', pokemonId: 801, alvoId: 2 }]);
});

test('trainer: Casa e Exp. Share liberam Pokémon da Auto-Coleção quando entra em trainerAutoSkip', () => {
    const plan = evaluateTrainerPlan({
        state: {
            activeId: 99,
            automation: { pokemonTravado: [901, 902, 903, 904] },
            casa: { lista: [{ id: 1, rar: 'lendaria', postos: [901] }] },
            items: { [XP_SHARE_HELD_ID]: 0 },
            pokemons: [
                { id: 99, nome: 'Starter', level: 150, slot: 0, speciesId: 1 },
                { id: 901, nome: 'SkippedHouse', level: 30, slot: null, speciesId: 20, casa: 1, nota: 5 },
                { id: 902, nome: 'SkippedExp', level: 30, slot: 1, speciesId: 21, heldItemId: XP_SHARE_HELD_ID, nota: 5 },
                { id: 903, nome: 'NextExp', level: 20, slot: 2, speciesId: 22, nota: 4 },
                { id: 904, nome: 'NextHouse', level: 20, slot: null, speciesId: 23, nota: 5 },
            ],
        },
        config: {
            trainerEnabled: true,
            trainerAutoCollection: true,
            trainerAutoTarget: 200,
            trainerAutoSkip: ['901', '902'],
            trainerQueue: [],
        },
        nowMs: 100_000,
    });
    assert.ok(plan.actions.some((a) => a.t === 'xpshare.escolher' && Number(a.casaId) === 1 && Number(a.pokemonId) === 904));
    assert.ok(plan.actions.some((a) => a.t === 'xpshareheld.remover' && Number(a.pokemonId) === 902));
});

test('drop-router e raid: decideDrop rejeita sacrifice com nota < 3.5 e selectBestRaidTeam ignora anunciado/ehTeste', () => {
    const dropRes = decideDrop({
        nota: 2.0,
        sacPoints: 0,
        level: 40,
        depot: 1000,
        maxNota: 2.0,
        potential: { nota: 2.0 },
    }, { dropRest: 'sacrifice' });
    assert.equal(dropRes.action, 'deixar');

    const raidTeam = selectBestRaidTeam([
        { id: 1, speciesId: 10, level: 200, potencia: 5, anunciado: true },
        { id: 2, speciesId: 11, level: 200, potencia: 5, ehTeste: true },
        { id: 3, speciesId: 12, level: 150, potencia: 4 },
    ], { maxSlots: 2 });
    assert.deepEqual(raidTeam.pokemonIds, [3]);
});
