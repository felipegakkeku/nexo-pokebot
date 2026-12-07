import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    createFieldTracker,
    evaluateHeadlessTick,
    evaluatePostReviveHeal,
    evaluateTeamAutoManage,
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

    assert.ok(rendererHtml.includes('>v1.0.26<'), 'renderer.html precisa estar com a versao atualizada');

    assert.ok(!minihudHtml.includes('\u2014'), 'minihud.html sem travessao');
    assert.ok(!minihudJs.includes('\u2014'), 'minihud.js sem travessao');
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
    assert.ok(hubUiJs.includes('wv-ev-pvp-toggle'), 'hub-ui.js precisa do botao de ocultar PvP em Eventos recentes');
    assert.ok(hubUiJs.includes('evToggle'), 'hub-ui.js precisa de checkbox data-ev-toggle no menu Exibir');
    assert.ok(hubUiJs.includes('data-h="inv"'), 'hub-ui.js precisa da pill de suprimentos na .wv-hud');
    assert.ok(hubUiJs.includes('data-h="mode"'), 'hub-ui.js precisa do selo de Torre/Centro na .wv-hud');
    assert.ok(hubUiJs.includes('data-sl-act="restock"'), 'hub-ui.js precisa de acoes rapidas no palco Eco');

    assert.ok(minihudJs.includes('activeCount'), 'minihud.js precisa exibir contagem de contas e shinies no cabecalho');

    assert.ok(stylesCss.includes('.wv-ev-pvp-toggle'), 'styles.css precisa estilizar .wv-ev-pvp-toggle');
    assert.ok(stylesCss.includes('.hud-inv'), 'styles.css precisa estilizar .hud-inv');
    assert.ok(stylesCss.includes('.hud-mode'), 'styles.css precisa estilizar .hud-mode');
});
