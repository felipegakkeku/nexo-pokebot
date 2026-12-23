import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import {
    createFieldTracker,
    evaluateHeadlessTick,
    evaluatePostReviveHeal,
    evaluateTeamAutoManage,
    getSeasonalDayKey,
    resolveRestockBallId,
    selectBestPreySpecies,
    ITEM_IDS,
} from '../src/headless/protocol-engine.mjs';

const ROOT = process.cwd();

test('gameplay: modo Pokedex e Top Catch com foco shiny priorizam Shiny caido mesmo fora da lista pendente', () => {
    for (const farmObjective of ['pokedex', 'topcatch']) {
        const field = createFieldTracker();
        const now = 100_000;
        field.applyCampoInit({ slug: 'kanto-1', centro: false }, now);
        field.applyBattleEvent({
            k: 'morte',
            quem: 'selvagem',
            slot: 1,
            nome: 'Bulbasaur',
            p: 1,
            level: 12,
            shiny: false,
            xr: 20_000,
        }, now);
        field.applyBattleEvent({
            k: 'morte',
            quem: 'selvagem',
            slot: 2,
            nome: 'Pidgey',
            p: 16,
            level: 8,
            shiny: true,
            xr: 20_000,
        }, now);

        const state = {
            activeId: 1,
            huntSlug: 'kanto-1',
            gold: 100_000,
            balls: { 1: 50, 2: 50, 3: 50, 4: 50 },
            items: { 200: 50 },
            pokemons: [{ id: 1, hp: 100, maxHp: 100 }],
            automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true, potionIds: [200] },
        };
        const catalog = {
            huntsBySlug: {
                'kanto-1': {
                    slug: 'kanto-1',
                    especies: [
                        { pokeId: 1, nome: 'Bulbasaur' },
                        { pokeId: 16, nome: 'Pidgey' },
                    ],
                },
            },
        };
        const desiredMissingKeys = new Set(['1']); // apenas Bulbasaur falta; Pidgey Shiny ja esta completo

        const actions = evaluateHeadlessTick({
            state,
            field,
            catalog,
            config: {
                farmObjective,
                farmObjectiveFocus: 'shiny',
                caidosEnabled: true,
                restockEnabled: false,
                dailyPassEnabled: false,
                preyEnabled: false,
                incubatorEnabled: false,
                autoCraftShinyEgg: false,
                autoSwapTeam: false,
            },
            tracker: {},
            nowMs: now,
            desiredMissingKeys,
        });

        const throws = actions.filter((a) => a.t === 'ball.throw');
        assert.equal(throws.length, 1, `deve lancar bola no modo ${farmObjective}`);
        assert.equal(throws[0].slot, 2, `deve priorizar o Shiny caido no modo ${farmObjective}`);
    }
});

test('gameplay: auto-Prey reconhece especie secundaria da hunt atual mesmo com preySelection current', () => {
    const now = Date.UTC(2026, 11, 7, 15, 0, 0);
    const dia = '2026-12-07';
    const baseState = {
        activeId: 1,
        level: 50,
        huntSlug: 'cerulean-cave',
        balls: { 1: 50 },
        items: { 200: 50 },
        pokemons: [{ id: 1, hp: 100, maxHp: 100 }],
        automation: {
            autoRevive: true,
            autoPotion: true,
            autoVoltarHunt: true,
            potionIds: [200],
            prey: {
                dia,
                cartelas: [{ lista: [120, 150], pk: null }],
            },
        },
    };
    const catalog = {
        huntSpeciesId: 64, // especie principal diferente da cartela
        huntsBySlug: {
            'cerulean-cave': {
                slug: 'cerulean-cave',
                nivel: 40,
                especies: [
                    { pokeId: 64, nome: 'Kadabra' },
                    { pokeId: 150, nome: 'Mewtwo' },
                ],
            },
        },
        huntsList: [],
    };

    for (const preySelection of ['auto', 'current']) {
        const actions = evaluateHeadlessTick({
            state: baseState,
            field: null,
            catalog,
            config: {
                preyEnabled: true,
                preySelection,
                caidosEnabled: false,
                restockEnabled: false,
                dailyPassEnabled: false,
                incubatorEnabled: false,
                autoCraftShinyEgg: false,
                autoSwapTeam: false,
            },
            tracker: {},
            nowMs: now,
        });

        const pick = actions.find((a) => a.t === 'prey.escolher');
        assert.deepEqual(pick, { t: 'prey.escolher', cartela: 0, dia, pk: 150 });
    }
});

test('gameplay: evaluatePostReviveHeal escolhe pocao economica com potionOptimize e mantem maior no modo padrao', () => {
    const now = 500_000;
    const lowHpState = {
        activeId: 1,
        pokemons: [{ id: 1, hp: 10, maxHp: 100 }],
        items: {
            [ITEM_IDS.SMALL_POTION]: 5,
            [ITEM_IDS.HYPER_POTION]: 2,
        },
    };

    // Modo padrao: maior pocao primeiro (preserva contrato legado)
    assert.deepEqual(
        evaluatePostReviveHeal(lowHpState, { potionOptimize: false }, { lastNormalReviveAt: now - 1000 }, now),
        [{ t: 'item.use', itemId: ITEM_IDS.HYPER_POTION }]
    );

    // Modo otimizado em Pokemon de 100 HP: Small Potion (60 HP / 50g) ja atinge >= 50% do HP maximo
    assert.deepEqual(
        evaluatePostReviveHeal(lowHpState, { potionOptimize: true }, { lastNormalReviveAt: now - 1000 }, now),
        [{ t: 'item.use', itemId: ITEM_IDS.SMALL_POTION }]
    );

    // Modo otimizado em Pokemon de 2000 HP: precisa >= 1000 HP, escolhe Hyper Potion (1000 HP / 800g)
    const highHpState = {
        activeId: 1,
        pokemons: [{ id: 1, hp: 200, maxHp: 2000 }],
        items: {
            [ITEM_IDS.SMALL_POTION]: 5,
            [ITEM_IDS.GREAT_POTION]: 5,
            [ITEM_IDS.HYPER_POTION]: 2,
            [ITEM_IDS.ULTIMATE_POTION]: 1,
        },
    };
    assert.deepEqual(
        evaluatePostReviveHeal(highHpState, { potionOptimize: true }, { lastNormalReviveAt: now - 1000 }, now),
        [{ t: 'item.use', itemId: ITEM_IDS.HYPER_POTION }]
    );
    const goldenState = {
        ...highHpState,
        pokemons: [{ id: 1, hp: 300, maxHp: 3200 }],
        items: { ...highHpState.items, [ITEM_IDS.GOLDEN_POTION]: 1 },
    };
    assert.deepEqual(
        evaluatePostReviveHeal(goldenState, {}, { lastNormalReviveAt: now - 1000 }, now),
        [{ t: 'item.use', itemId: ITEM_IDS.GOLDEN_POTION }]
    );
});

test('hudv1: barra sobre o jogo, Mini-HUD e renderer estao conformes CSP e sem travessao', () => {
    const minihudHtml = fs.readFileSync(path.join(ROOT, 'src/electron/minihud.html'), 'utf8');
    const minihudJs = fs.readFileSync(path.join(ROOT, 'src/electron/minihud.js'), 'utf8');
    const hubUiJs = fs.readFileSync(path.join(ROOT, 'src/electron/hub-ui.js'), 'utf8');
    const rendererHtml = fs.readFileSync(path.join(ROOT, 'src/electron/renderer.html'), 'utf8');

    assert.doesNotMatch(minihudHtml, /\son[a-z]+\s*=/i, 'minihud.html nao pode ter handlers inline');
    assert.ok(minihudHtml.includes('id="mhCompact"'), 'minihud.html precisa do botao compacto');
    assert.ok(minihudJs.includes('data-mh-act='), 'minihud.js precisa de acao rapida por conta');
    assert.ok(minihudJs.includes('nexo.miniHudCompact'), 'minihud.js precisa salvar modo compacto');

    assert.ok(hubUiJs.includes('data-h="hunt"'), 'hub-ui.js precisa do indicador de hunt na .wv-hud');
    assert.ok(hubUiJs.includes('data-h="warn"'), 'hub-ui.js precisa do indicador de avisos na .wv-hud');
    assert.ok(hubUiJs.includes('data-hud-act="restock"'), 'hub-ui.js precisa do botao rapido de restock');
    assert.ok(hubUiJs.includes('data-hud-act="center"'), 'hub-ui.js precisa do botao rapido do Centro');
    assert.ok(hubUiJs.includes('data-hud-act="eco"'), 'hub-ui.js precisa do botao rapido de Eco');

    const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    assert.ok(rendererHtml.includes(`>v${pkgVer}<`), 'renderer.html precisa estar com a versao atualizada');

    assert.ok(!minihudHtml.includes('\u2014'), 'minihud.html sem travessao');
    assert.ok(!minihudJs.includes('\u2014'), 'minihud.js sem travessao');
});

test('prey: desempate no mesmo nivel prioriza vantagem de tipo e preyWaitForRanking aguarda ranking /hunt', () => {
    const typeChart = {
        FIRE: { BUG: 2, GRASS: 2, FLYING: 1 },
        FLYING: { BUG: 2, GRASS: 2, FLYING: 1 },
    };
    const speciesById = new Map([
        [6, { pokeId: 6, type1: 'FIRE', type2: 'FLYING' }],
        [402, { pokeId: 402, type1: 'BUG', type2: null }],
        [193, { pokeId: 193, type1: 'BUG', type2: 'FLYING' }],
        [413, { pokeId: 413, type1: 'BUG', type2: 'GRASS' }],
    ]);
    const huntsList = [
        { slug: 'kricketune', nome: 'Kricketune', nivel: 2000, area: 'sinnoh', especies: [{ pokeId: 402, pontos: 100 }] },
        { slug: 'yanma', nome: 'Yanma', nivel: 2000, area: 'sinnoh', especies: [{ pokeId: 193, pontos: 100 }] },
        { slug: 'wormadam', nome: 'Wormadam', nivel: 2000, area: 'sinnoh', especies: [{ pokeId: 413, pontos: 100 }] },
    ];
    const huntsBySlug = Object.fromEntries(huntsList.map((h) => [h.slug, h]));
    const state = {
        level: 2500,
        activeId: 'c1',
        huntSlug: 'combee',
        pokemons: [{ id: 'c1', speciesId: 6, level: 2450 }],
        automation: { preyCartela2: 0, prey: { dia: getSeasonalDayKey(1_700_000_000_000), cartelas: [{ lista: [402, 193, 413], pk: null }] } },
    };
    const pick = selectBestPreySpecies({
        lista: [402, 193, 413],
        state,
        catalog: { huntsList, huntsBySlug, speciesById, typeChart },
        config: { preySelection: 'unlocked' },
    });
    assert.equal(pick.pk, 413, 'Charizard deve preferir Wormadam (4x) sobre Kricketune (2x) no empate de Nv 2000');

    const held = evaluateHeadlessTick({
        state,
        field: createFieldTracker(),
        catalog: { huntsList, huntsBySlug, speciesById, typeChart },
        config: { preyEnabled: true, preySelection: 'unlocked', preyWaitForRanking: true },
        tracker: {},
        nowMs: 1_700_000_000_000,
    });
    assert.equal(held.some((a) => a.t === 'prey.escolher'), false, 'aguarda o ranking /hunt antes de escolher');
});

test('prey: selectBestPreySpecies evita pegar sempre o primeiro e prioriza hunt atual, alvo, Guia, melhor liberada e deduplicacao', () => {
    const huntsList = [
        { slug: 'rota-1', nome: 'Rota 1', area: 'kanto', nivel: 2, especies: [{ pokeId: 16, nome: 'Pidgey', pontos: 10 }] },
        { slug: 'rota-2', nome: 'Rota 2', area: 'kanto', nivel: 3, especies: [{ pokeId: 19, nome: 'Rattata', pontos: 10 }] },
        { slug: 'monte-prata', nome: 'Monte Prata', area: 'johto', nivel: 120, especies: [{ pokeId: 149, nome: 'Dragonite', pontos: 8 }] },
        { slug: 'snorlax-vale', nome: 'Vale Snorlax', area: 'kanto', nivel: 110, especies: [{ pokeId: 143, nome: 'Snorlax', pontos: 12 }] },
        { slug: 'caverna-vip', nome: 'Caverna Secreta', area: 'johto', nivel: 140, requer: 'chave-secreta', especies: [{ pokeId: 248, nome: 'Tyranitar', pontos: 10 }] },
    ];
    const huntsBySlug = Object.fromEntries(huntsList.map((h) => [h.slug, h]));

    // 1) Modo unlocked sem Guia de Hunt: ignora lista[0] (Pidgey Nv2) e pega Dragonite (Nv120)
    const bestUnlocked = selectBestPreySpecies({
        lista: [16, 19, 149],
        state: { level: 150, activeId: 1, pokemons: [{ id: 1, level: 150 }], huntSlug: 'outra', huntsLiberadas: ['rota-1', 'rota-2', 'monte-prata', 'snorlax-vale'] },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'unlocked' },
    });
    assert.equal(bestUnlocked.pk, 149);
    assert.match(bestUnlocked.reason, /Monte Prata/);

    // 2) Ranking do Guia de Hunt pula hunt unsafe e escolhe a primeira segura ranqueada (#2 Snorlax)
    const bestGuide = selectBestPreySpecies({
        lista: [16, 149, 143],
        state: { level: 150, activeId: 1, pokemons: [{ id: 1, level: 150 }], huntSlug: 'outra', huntsLiberadas: ['rota-1', 'monte-prata', 'snorlax-vale'] },
        catalog: {
            huntsBySlug,
            huntsList,
            huntGuideRanked: [
                { slug: 'monte-prata', unsafe: true },
                { slug: 'snorlax-vale', unsafe: false },
                { slug: 'rota-1', unsafe: false },
            ],
        },
        config: { preySelection: 'unlocked' },
    });
    assert.equal(bestGuide.pk, 143);
    assert.match(bestGuide.reason, /Guia de Hunt #2/);

    // 3) targetHuntSlug prioriza especie da hunt alvo sobre outras hunts liberadas
    const bestTarget = selectBestPreySpecies({
        lista: [149, 19],
        state: { level: 150, activeId: 1, pokemons: [{ id: 1, level: 150 }], huntSlug: 'outra' },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'unlocked', targetHuntSlug: 'rota-2' },
    });
    assert.equal(bestTarget.pk, 19);
    assert.match(bestTarget.reason, /hunt alvo/);

    // 4) Deduplicacao entre Cartela 1 e Cartela 2: evita repetir 149 ja escolhido na outra cartela
    const dedup = selectBestPreySpecies({
        lista: [149, 143],
        state: { level: 150, activeId: 1, pokemons: [{ id: 1, level: 150 }], huntSlug: 'outra' },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'unlocked' },
        otherCartelaPk: 149,
    });
    assert.equal(dedup.pk, 143);

    // 5) Objetivo Pokedex prioriza especie faltante liberada mesmo sendo nivel menor
    const pokedexPick = selectBestPreySpecies({
        lista: [149, 19],
        state: {
            level: 150,
            activeId: 1,
            pokemons: [{ id: 1, level: 150 }],
            huntSlug: 'outra',
            pokedex: { 149: { c: 1 } }, // falta 19 (Rattata)
        },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'unlocked', farmObjective: 'pokedex' },
    });
    assert.equal(pokedexPick.pk, 19);

    // 6) Modo current retorna null quando nenhuma especie esta na hunt atual (e nao envia prey.escolher)
    const waitingCurrent = selectBestPreySpecies({
        lista: [16, 149],
        state: { level: 150, huntSlug: 'snorlax-vale' },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'current' },
    });
    assert.equal(waitingCurrent.pk, null);

    // 7) Hunt trancada com `requer` ausente em huntsLiberadas e ignorada
    const skipLocked = selectBestPreySpecies({
        lista: [248, 16],
        state: {
            level: 150,
            activeId: 1,
            pokemons: [{ id: 1, level: 150 }],
            huntSlug: 'outra',
            huntsLiberadas: ['rota-1'],
        },
        catalog: { huntsBySlug, huntsList },
        config: { preySelection: 'unlocked' },
    });
    assert.equal(skipLocked.pk, 16);
});

test('prey: evaluateHeadlessTick evita duplicar especie da Cartela 1 e nao envia prey.escolher no modo current sem match', () => {
    const now = Date.UTC(2026, 11, 7, 15, 0, 0);
    const dia = '2026-12-07';
    const huntsList = [
        { slug: 'rota-1', nome: 'Rota 1', area: 'kanto', nivel: 5, especies: [{ pokeId: 16, nome: 'Pidgey', pontos: 10 }] },
        { slug: 'snorlax-vale', nome: 'Vale Snorlax', area: 'kanto', nivel: 110, especies: [{ pokeId: 143, nome: 'Snorlax', pontos: 10 }] },
        { slug: 'monte-prata', nome: 'Monte Prata', area: 'johto', nivel: 120, especies: [{ pokeId: 149, nome: 'Dragonite', pontos: 10 }] },
    ];
    const catalog = { huntsBySlug: Object.fromEntries(huntsList.map((h) => [h.slug, h])), huntsList };

    const tracker = {};
    const actionsDedup = evaluateHeadlessTick({
        state: {
            level: 150,
            huntSlug: 'rota-1',
            activeId: 1,
            pokemons: [{ id: 1, level: 150, hp: 100, maxHp: 100 }],
            automation: {
                autoRevive: true,
                autoPotion: true,
                autoVoltarHunt: true,
                preyCartela2: 1,
                prey: {
                    dia,
                    cartelas: [
                        { pk: 149, lista: [149, 16] },
                        { pk: null, lista: [149, 143] },
                    ],
                },
            },
        },
        catalog,
        config: { preyEnabled: true, preySelection: 'unlocked', caidosEnabled: false, restockEnabled: false, dailyPassEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false },
        tracker,
        nowMs: now,
    });
    assert.deepEqual(actionsDedup.find((a) => a.t === 'prey.escolher'), { t: 'prey.escolher', cartela: 1, dia, pk: 143 });
    assert.equal(tracker.lastPreyDecision?.pk, 143);

    const actionsCurrentNoMatch = evaluateHeadlessTick({
        state: {
            level: 150,
            huntSlug: 'rota-1',
            automation: {
                autoRevive: true,
                autoPotion: true,
                autoVoltarHunt: true,
                prey: { dia, cartelas: [{ pk: null, lista: [149, 143] }] },
            },
        },
        catalog,
        config: { preyEnabled: true, preySelection: 'current', caidosEnabled: false, restockEnabled: false, dailyPassEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false },
        tracker: {},
        nowMs: now,
    });
    assert.equal(actionsCurrentNoMatch.some((a) => a.t === 'prey.escolher'), false);
});

test('gameplay: resolveRestockBallId compra Ultra em hunt acima do limiar e mantem modo economico', () => {
    assert.equal(resolveRestockBallId({ preferredBall: 'auto', highLevelUltraThreshold: 50 }, 80_000, 60), 4);
    assert.equal(resolveRestockBallId({ preferredBall: 'auto', highLevelUltraThreshold: 50, ballEconomy: true }, 80_000, 60), 2);
    assert.equal(resolveRestockBallId({ preferredBall: 'auto' }, 10_000), 1);
});

test('gameplay: evaluateTeamAutoManage resgata quando pocao configurada acabou ou quando ativo esta caido sem Revive', () => {
    const now = 900_000;
    const lowHpSwap = evaluateTeamAutoManage(
        {
            level: 100,
            activeId: 1,
            items: { [ITEM_IDS.SMALL_POTION]: 50, [ITEM_IDS.ULTIMATE_POTION]: 0 },
            automation: { autoPotion: true, potionIds: [ITEM_IDS.ULTIMATE_POTION] },
            pokemons: [
                { id: 1, slot: 0, level: 90, hp: 10, maxHp: 100 },
                { id: 2, slot: 1, level: 95, hp: 100, maxHp: 100 },
            ],
        },
        {},
        { autoTeamManage: true },
        {},
        now
    );
    assert.deepEqual(lowHpSwap, [{ t: 'team.active', pokemonId: 2 }]);

    const faintedSwap = evaluateTeamAutoManage(
        {
            level: 100,
            activeId: 1,
            items: { [ITEM_IDS.SMALL_POTION]: 50, [ITEM_IDS.REVIVE]: 0, [ITEM_IDS.MAX_REVIVE]: 0 },
            automation: { autoPotion: true, autoRevive: true, potionIds: [ITEM_IDS.SMALL_POTION] },
            pokemons: [
                { id: 1, slot: 0, level: 90, hp: 0, maxHp: 100, morto: true },
                { id: 2, slot: 1, level: 95, hp: 100, maxHp: 100 },
            ],
        },
        {},
        { autoTeamManage: true },
        {},
        now + 5000
    );
    assert.deepEqual(faintedSwap, [{ t: 'team.active', pokemonId: 2 }]);
});

test('hudv1: filtro de PvP e fila em Eventos recentes, barra de suprimentos, palco Eco e CSS conformes', () => {
    const hubUiJs = fs.readFileSync(path.join(ROOT, 'src/electron/hub-ui.js'), 'utf8');
    const minihudJs = fs.readFileSync(path.join(ROOT, 'src/electron/minihud.js'), 'utf8');
    const stylesCss = fs.readFileSync(path.join(ROOT, 'src/electron/styles.css'), 'utf8');

    assert.ok(hubUiJs.includes('PVP_TEXT_RE'), 'hub-ui.js precisa de PVP_TEXT_RE para classificar fila e monitor de PvP');
    assert.ok(hubUiJs.includes('evToggle'), 'hub-ui.js precisa de checkbox data-ev-toggle no menu Exibir');
    assert.ok(hubUiJs.includes('data-h="inv"'), 'hub-ui.js precisa da pill de suprimentos na .wv-hud');
    assert.ok(hubUiJs.includes('data-h="mode"'), 'hub-ui.js precisa do selo de Torre/Centro na .wv-hud');
    assert.ok(hubUiJs.includes('data-sl-act="restock"'), 'hub-ui.js precisa de acoes rapidas no palco Eco');

    assert.ok(minihudJs.includes('activeCount'), 'minihud.js precisa exibir contagem de contas e shinies no cabecalho');

    assert.ok(stylesCss.includes('.hud-inv'), 'styles.css precisa estilizar .hud-inv');
    assert.ok(stylesCss.includes('.hud-mode'), 'styles.css precisa estilizar .hud-mode');
});

test('shiny: captura nao conta duplicado mesmo quando shiny.captura e batalha capturado chegam em qualquer ordem', () => {
    for (const order of ['shiny-first', 'battle-first']) {
        const t0 = 1_700_400_000_000;
        const controller = createHeadlessController({
            configPath: null,
            disableBrowserProfileSync: true,
            disableHeadlessHuntGuide: true,
            disableVotePolling: true,
            disableAdvisor: true,
            nowFn: () => t0,
            initialConfig: { restockEnabled: false, ensureNativeAutoHeal: false, caidosEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, liveEnabled: false },
        });
        try {
            const hooks = controller.attachExternalBridge({
                isReady: () => true,
                send: () => true,
                close: () => {},
            }, { waitForWelcome: true });

            hooks.onFrame(JSON.stringify({
                t: 'welcome',
                hunts: [{ slug: 'frost-cave', nome: 'Frost Cave', nivel: 90, especies: [{ pokeId: 460, nome: 'Abomasnow' }] }],
                estado: {
                    cheio: true,
                    nick: 'TesterShiny',
                    level: 100,
                    activeId: 1,
                    huntSlug: 'frost-cave',
                    pokemons: [{ id: 1, speciesId: 1, level: 100, hp: 100, maxHp: 100 }],
                },
            }));

            const shinyCapturaFrame = JSON.stringify({
                t: 'shiny.captura',
                nick: 'TesterShiny',
                ovo: false,
                pokemon: { id: 9991, speciesId: 460, nome: 'Abomasnow', level: 88, shiny: true, qualidade: 1.2 },
            });
            const batalhaFrame = JSON.stringify({
                t: 'batalha',
                eventos: [{
                    k: 'capturado',
                    slot: 3,
                    pokemon: { id: 9991, speciesId: 460, nome: 'Abomasnow', level: 88, shiny: true, qualidade: 1.2 },
                }],
            });

            if (order === 'shiny-first') {
                hooks.onFrame(shinyCapturaFrame);
                hooks.onFrame(batalhaFrame);
            } else {
                hooks.onFrame(batalhaFrame);
                hooks.onFrame(shinyCapturaFrame);
            }

            const snap = controller.getSnapshot({ includeHunts: false });
            assert.equal(snap.stats.shiniesCaptured, 1, `shiniesCaptured deve ser 1 (${order})`);
            assert.equal(snap.stats.shiniesSeen, 1, `shiniesSeen deve ser 1 (${order})`);
            assert.equal(snap.ownShinies.length, 1, `ownShinies deve ter 1 ficha (${order})`);
        } finally {
            controller.stop();
        }
    }
});

test('i18n e apoio internacional: traduz PT-BR <-> English no DOM e restaura textos originais', () => {
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/electron/i18n.js'), 'utf8');
    const rendererHtml = fs.readFileSync(path.join(ROOT, 'src/electron/renderer.html'), 'utf8');

    assert.ok(!i18nSrc.includes('\u2014'), 'i18n.js nao pode conter travessao');
    assert.ok(rendererHtml.includes('data-intl-url="https://link.mercadopago.com.br/felipeelesbao"'));
    assert.ok(rendererHtml.includes('id="supportPaneIntl"'));
    assert.ok(rendererHtml.includes('id="btnSupportIntlOpen"'));
    assert.ok(rendererHtml.includes('data-lang-pick="en"'));
    assert.doesNotMatch(rendererHtml, /\son[a-z]+\s*=/i, 'renderer.html nao pode ter handlers inline');

    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>Painel · Nexo PokeBot</title></head><body>
      <span id="acc">Conta 1</span>
      <span id="accSt">Conta 1 · Farmando</span>
      <span id="accChip">2c · Pausado</span>
      <span id="lblColon">Tempo/abate: <b>1,2s</b></span>
      <button id="cfg" title="Configurações">Configurações</button>
      <button id="tabBtn" title="Conta 1 · Gakke (tecla 1)&#10;Farmando · Cerulean Cave&#10;120 mil XP/h · +1,5 mi ouro/h · 2 shiny">Conta 1</button>
      <textarea id="impJson" placeholder="Para trazer do celular para o PC, cole aqui o texto copiado no app."></textarea>
      <button id="eco">Modo Eco</button>
      <span id="sup">Apoiar</span>
      <span id="lv">Abomasnow · Nv 120</span>
      <time id="tm">há 5 min</time>
      <span id="multi">Recebe cada mudança do GitHub assim que sai, sem esperar a Release.
        Essas mudanças não passam pela assinatura do dono; ligue só se acompanha o desenvolvimento.</span>
      <code id="keep" data-no-i18n>Conta 1</code>
      <script>${i18nSrc}</script>
    </body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });

    const { window } = dom;
    const { document, nexoI18n } = window;
    assert.equal(nexoI18n.getLang(), 'pt-BR');
    assert.equal(document.getElementById('acc').textContent, 'Conta 1');
    assert.equal(document.title, 'Painel · Nexo PokeBot');

    nexoI18n.setLang('en');
    assert.equal(document.documentElement.lang, 'en');
    assert.equal(document.title, 'Panel · Nexo PokeBot');
    assert.equal(document.getElementById('acc').textContent, 'Account 1');
    assert.equal(document.getElementById('accSt').textContent, 'Account 1 · Farming');
    assert.equal(document.getElementById('accChip').textContent, '2 acc · Paused');
    assert.equal(document.getElementById('lblColon').textContent, 'Time/kill: 1,2s');
    assert.equal(document.getElementById('cfg').textContent, 'Settings');
    assert.equal(document.getElementById('cfg').getAttribute('title'), 'Settings');
    assert.equal(
        document.getElementById('tabBtn').getAttribute('title'),
        'Account 1 · Gakke (key 1)\nFarming · Cerulean Cave\n120k XP/h · +1,5M gold/h · 2 shiny',
    );
    assert.equal(
        document.getElementById('impJson').getAttribute('placeholder'),
        'To move from the phone to the PC, paste the text copied in the app here.',
    );
    assert.equal(document.getElementById('eco').textContent, 'Eco Mode');
    assert.equal(document.getElementById('sup').textContent, 'Support');
    assert.equal(document.getElementById('lv').textContent, 'Abomasnow · Lv 120');
    assert.equal(document.getElementById('tm').textContent, '5 min ago');
    assert.ok(document.getElementById('multi').textContent.includes('Receives every GitHub change'));
    assert.equal(document.getElementById('keep').textContent, 'Conta 1');

    // Non-DOM confirm & dynamic event helper translations
    assert.equal(
        nexoI18n.t('Volume do alerta: Shiny visto e não capturado'),
        'Alert volume: Shiny seen & missed',
    );
    assert.equal(
        nexoI18n.t('Ativar lances de até 50 Gemas no total para Mewtwo (lote #12)?'),
        'Enable auto-bids up to 50 Gems total for Mewtwo (lot #12)?',
    );
    assert.equal(
        nexoI18n.t('Hunt atual: Cerulean Cave'),
        'Current hunt: Cerulean Cave',
    );

    nexoI18n.setLang('pt-BR');
    assert.equal(document.documentElement.lang, 'pt-BR');
    assert.equal(document.title, 'Painel · Nexo PokeBot');
    assert.equal(document.getElementById('acc').textContent, 'Conta 1');
    assert.equal(document.getElementById('accSt').textContent, 'Conta 1 · Farmando');
    assert.equal(document.getElementById('lblColon').textContent, 'Tempo/abate: 1,2s');
    assert.equal(document.getElementById('cfg').textContent, 'Configurações');
    assert.equal(document.getElementById('cfg').getAttribute('title'), 'Configurações');
    assert.equal(document.getElementById('eco').textContent, 'Modo Eco');
    assert.equal(document.getElementById('lv').textContent, 'Abomasnow · Nv 120');
    assert.equal(document.getElementById('tm').textContent, 'há 5 min');
    assert.equal(
        document.getElementById('impJson').getAttribute('placeholder'),
        'Para trazer do celular para o PC, cole aqui o texto copiado no app.',
    );
});

test('i18n cobertura completa: renderer.html e minihud.html em ingles sem vazamentos em portugues', () => {
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/electron/i18n.js'), 'utf8');
    const stripAllowed = (s) => s
        .replace(/Pok[eé](dex|mon|balls?| Ball)/gi, ' ')
        .replace(/\b(potions?|revives?|items?|manuals?|idioma|local|times?|sessao|chance)\b/gi, ' ');
    const ptLeakRe = /[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]|\b(conta|contas|modo|abrir|fechar|salvar|pausar|iniciar|parar|limpar|buscar|filtrar|selecionar|configurar|prefer[eê]ncias|automa[cç][aã]o|habilitar|ativar|desativar|enviar|copiar|atualizar|todos|todas|nenhum|nenhuma|mostrar|ocultar|painel|grade|aba|abas|evento|eventos|alerta|alertas|som|sons|tema|temas|cor|cores|fundo|borda|tela|janela|hora|horas|dia|dias|semana|moeda|ouro|dinheiro|venda|vender|compra|comprar|leil[aã]o|sacrificar|evoluir|guardar|curar|centro|torre|gin[aá]sio|chefe|chefes|equipe|cole[cç][aã]o|bolsa|mochila|itens|bola|bolas|isca|iscas|captura|capturar|capturado|abate|abates|derrota|derrotas|vit[oó]ria|taxa|chance|regra|regras|filtro|filtros|lista|ordem|ordenar|prioridade|priorizar|lote|lotes|pre[cç]o|lance|oferta|vendedor|comprador|anunciar|resgatar|coletar|pontos|ativo|ativa|inativo|pausado|pausada|parado|rodando|conectado|desconectado|erro|aviso|avisos|resumo|detalhes|detalhado|resumido|compacto|completo|padr[aã]o|personalizado|sempre|nunca|apenas|somente|antes|depois|quando|enquanto|mais|menos|novo|nova|antigo|antiga|atual|anterior|primeira|primeiro|melhor|pior|maior|menor|limite|intervalo|atraso|espera|segundos|minutos|agora|hoje|ontem|aqui|onde|como|qual|quais|quantos|quanto|valor|valores|nome|tipo|tipos|mapa|rota|rotas|caminho|arquivo|pasta|celular|atalho|atalhos|ajuda|sobre|apoie|apoiar|doar|visto|vistos|desligado|ligado|escolher|trocar|mudar|voltar|sair|entrar|usar|ver|gerar|criar|remover|excluir|apagar|editar|recarregar|sincronizar|restaurar|redefinir|aplicar|confirmar|cancelar|aguardando|carregando|conectando|verificando|vazio|vazia|sucesso|falha|falhou|desativado|ativado|pendente|sem |não |só )\b/i;

    for (const file of ['renderer.html', 'minihud.html']) {
        const html = fs.readFileSync(path.join(ROOT, 'src/electron', file), 'utf8');
        const dom = new JSDOM(html, { url: 'http://localhost/' });
        const { window } = dom;
        new Function('window', 'document', 'localStorage', 'MutationObserver', 'CustomEvent', 'NodeFilter', 'HTMLElement', i18nSrc)(
            window, window.document, window.localStorage, window.MutationObserver, window.CustomEvent, window.NodeFilter, window.HTMLElement,
        );
        window.nexoI18n.setLang('en');

        const leaks = [];
        const walker = window.document.createTreeWalker(window.document.body, window.NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
            const p = n.parentElement;
            if (!p || p.closest('script,style,[data-no-i18n],code,kbd,textarea')) continue;
            const text = n.nodeValue.trim().replace(/\s+/g, ' ');
            if (text.length < 2) continue;
            if (ptLeakRe.test(stripAllowed(text))) leaks.push(`${file} TEXT: ${text}`);
        }
        for (const el of window.document.querySelectorAll('*')) {
            if (el.closest('script,style,[data-no-i18n]')) continue;
            for (const attr of ['title', 'placeholder', 'aria-label']) {
                const v = (el.getAttribute(attr) || '').trim().replace(/\s+/g, ' ');
                if (v.length >= 2 && ptLeakRe.test(stripAllowed(v))) leaks.push(`${file} ${attr}: ${v}`);
            }
        }
        assert.deepEqual(leaks, [], `Strings sem traducao em ${file}:\n${leaks.join('\n')}`);
    }
});

test('reset-stats completo limpa logs/capturas/shinies e webview-preload zera sessao e capturas do jogo sem apagar login', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokebot-reset-full-'));
    try {
        const controller = createHeadlessController({
            cachePath: path.join(dir, 'session.json'),
            configPath: null,
            disableBrowserProfileSync: true,
            disableHeadlessHuntGuide: true,
            disableVotePolling: true,
            disableAdvisor: true,
            nowFn: () => 1_700_000_000_000,
            initialConfig: { restockEnabled: false, ensureNativeAutoHeal: false, caidosEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, liveEnabled: false },
        });
        try {
            const hooks = controller.attachExternalBridge({
                isReady: () => true,
                send: () => true,
                close: () => {},
            }, { waitForWelcome: true });
            hooks.onFrame(JSON.stringify({
                t: 'welcome',
                estado: { cheio: true, nick: 'AshReset', level: 50, huntSlug: 'kanto-1', activeId: 1, pokemons: [{ id: 1, nome: 'Pikachu', level: 50, slot: 0 }] },
            }));
            hooks.onFrame(JSON.stringify({
                t: 'batalha',
                eventos: [
                    { k: 'morte', quem: 'selvagem', xp: 500, gold: 100 },
                    { k: 'capturado', pokemon: { id: 99, speciesId: 25, nome: 'Pikachu', level: 20, shiny: true }, colecao: true },
                ],
            }));
            const before = controller.getSnapshot({ includeHunts: false });
            assert.ok(before.logs.length > 0);
            assert.equal(before.ownShinies.length, 1);

            assert.equal(controller.triggerAction('reset-stats', { full: true, clearEvents: true }), true);
            const after = controller.getSnapshot({ includeHunts: false });
            assert.equal(after.stats.kills, 0);
            assert.equal(after.logs.length, 0, 'eventos do Hub devem zerar');
            assert.equal(after.ownShinies.length, 0, 'shinies da sessao devem zerar');
            assert.equal(after.recentCatches.length, 0, 'capturas recentes devem zerar');
            assert.equal(after.collectionCatches.length, 0, 'capturas de colecao devem zerar');
        } finally {
            controller.stop();
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }

    // Valida o hook do webview-preload em JSDOM (pokeidle.io)
    const preloadSrc = fs.readFileSync(path.join(ROOT, 'src', 'electron', 'webview-preload.cjs'), 'utf8');
    const hookMatch = preloadSrc.match(/const MAIN_WORLD_HOOK = `([\s\S]*?)`;/);
    assert.ok(hookMatch, 'MAIN_WORLD_HOOK presente em webview-preload.cjs');
    const dom = new JSDOM(`<!doctype html><html><body>
      <button id="cena-sessao"></button>
      <div id="sessao-painel" class="hidden"><button id="sessao-reset"></button></div>
      <button id="cena-capturas"></button>
      <div id="capturas-painel" class="hidden"><button id="capturas-reset"></button></div>
      <div id="confirmar" class="hidden"><button id="confirmar-sim"></button></div>
    </body></html>`, { url: 'https://pokeidle.io/', runScripts: 'outside-only' });
    try {
        const w = dom.window;
        w.localStorage.setItem('sessao', JSON.stringify({ nick: 'AshReset', token: 'keep-me' }));
        w.localStorage.setItem('id-dispositivo', 'dev-123');
        w.localStorage.setItem('sessao-hunt:ashreset', '{"kills":10}');
        w.localStorage.setItem('capturas-hist:ashreset', '[{"id":99}]');

        let sessClicked = 0;
        let capConfirmed = 0;
        w.document.getElementById('cena-sessao').addEventListener('click', () => {
            w.document.getElementById('sessao-painel').classList.toggle('hidden');
        });
        w.document.getElementById('sessao-reset').addEventListener('click', () => { sessClicked += 1; });
        w.document.getElementById('cena-capturas').addEventListener('click', () => {
            w.document.getElementById('capturas-painel').classList.toggle('hidden');
        });
        w.document.getElementById('capturas-reset').addEventListener('click', () => {
            w.document.getElementById('confirmar').classList.remove('hidden');
        });
        w.document.getElementById('confirmar-sim').addEventListener('click', () => {
            capConfirmed += 1;
            w.document.getElementById('confirmar').classList.add('hidden');
        });

        w.eval(hookMatch[1].replace(/\\\\/g, '\\'));
        const res = w.__pbHubResetGameSession();
        assert.equal(res.ok, true);
        assert.equal(res.sessionReset, true);
        assert.equal(res.capturesReset, true);
        assert.equal(sessClicked, 1);
        assert.equal(capConfirmed, 1);
        assert.equal(w.document.getElementById('sessao-painel').classList.contains('hidden'), true);
        assert.equal(w.document.getElementById('capturas-painel').classList.contains('hidden'), true);

        const storageRes = w.__pbHubClearGameStorageOnly();
        assert.equal(storageRes.ok, true);
        assert.equal(w.localStorage.getItem('sessao-hunt:ashreset'), null);
        assert.equal(w.localStorage.getItem('capturas-hist:ashreset'), null);
        assert.ok(w.localStorage.getItem('sessao'), 'chave de login sessao nunca pode ser apagada');
        assert.equal(w.localStorage.getItem('id-dispositivo'), 'dev-123', 'id-dispositivo preservado');
    } finally {
        dom.window.close();
    }
});

test('audio: __pbSetGameVolume escala HTMLMediaElement.volume mantendo leitura logica', () => {
    const preloadSrc = fs.readFileSync(path.join(ROOT, 'src/electron/webview-preload.cjs'), 'utf8');
    const hookMatch = preloadSrc.match(/const MAIN_WORLD_HOOK = `([\s\S]*?)`;/);
    assert.ok(hookMatch, 'MAIN_WORLD_HOOK presente em webview-preload.cjs');

    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://pokeidle.io/', runScripts: 'outside-only' });
    try {
        const w = dom.window;
        let nativeVol = 1;
        Object.defineProperty(w.HTMLMediaElement.prototype, 'volume', {
            configurable: true,
            get() { return nativeVol; },
            set(v) { nativeVol = Number(v); },
        });
        w.eval(hookMatch[1].replace(/\\\\/g, '\\'));
        assert.equal(typeof w.__pbSetGameVolume, 'function');

        const audio = w.document.createElement('audio');
        audio.volume = 0.7;
        assert.ok(Math.abs(nativeVol - 0.7) < 1e-6);
        assert.ok(Math.abs(audio.volume - 0.7) < 1e-6);

        w.__pbSetGameVolume(0.5);
        assert.ok(Math.abs(nativeVol - 0.35) < 1e-6, 'volume nativo escalado para 0.7 * 0.5 = 0.35');
        assert.ok(Math.abs(audio.volume - 0.7) < 1e-6, 'getter logico preserva 0.7');

        w.__pbSetGameVolume(0);
        assert.equal(nativeVol, 0);
        w.__pbSetGameVolume(1.5);
        assert.ok(Math.abs(nativeVol - 0.7) < 1e-6, 'clamp em 1.0 restaura 0.7');
    } finally {
        dom.window.close();
    }
});

test('cores: accentNotifOnly separa cor de destaque da interface das cores de notificacao por conta', () => {
    const iconsSrc = fs.readFileSync(path.join(ROOT, 'src/electron/icons.js'), 'utf8');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://pokeidle.io/', runScripts: 'outside-only' });
    try {
        const w = dom.window;
        w.eval(iconsSrc);
        const api = w.nexoIcons;
        assert.ok(api, 'window.nexoIcons exposto');
        assert.equal(api.getAccentNotifOnly(), false);

        api.setAccountAccent(1, 'amarelo');
        api.setAccountAccent(2, 'esmeralda');
        assert.equal(api.accountUiAccent(1), 'amarelo');
        assert.equal(api.accountUiAccent(2), 'esmeralda');

        api.setAccentNotifOnly(true);
        api.setUiAccent('rosa');
        assert.equal(api.getAccentNotifOnly(), true);
        assert.equal(api.getUiAccent(), 'rosa');
        assert.equal(api.accountUiAccent(1), 'rosa', 'interface da conta 1 usa cor unificada');
        assert.equal(api.accountUiAccent(2), 'rosa', 'interface da conta 2 usa cor unificada');
        assert.equal(api.accountIdentity(1), 'amarelo', 'notificacoes da conta 1 preservam cor propria');
        assert.equal(api.accountIdentity(2), 'esmeralda', 'notificacoes da conta 2 preservam cor propria');
    } finally {
        dom.window.close();
    }
});
