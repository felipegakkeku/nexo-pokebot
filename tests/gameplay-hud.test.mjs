import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    createFieldTracker,
    evaluateHeadlessTick,
    evaluatePostReviveHeal,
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
