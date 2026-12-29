// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
    BICICLETA_VELOCIDADE,
    CASA_XP_SHARE,
    motivosEspecial,
    isProtectedSpecial,
    findBestBikeUpgrade,
} from '../src/headless/pvp-meta.mjs';
import {
    evaluateSniperItemListings,
    evaluateSniperPokemonListings,
    evaluateGearOptimization,
} from '../src/headless/trainer-sniper.mjs';
import {
    evaluateHeadlessTick,
    evaluateAutoSafariSmart,
    evaluateTeamAutoManage,
    evaluateSeasonalTeamSwap,
    evaluateAutoOutlandTier,
} from '../src/headless/protocol-engine.mjs';
import { fetchSpeciesCatalog, parseGolpesPlanilhasSource, SPECIES_CACHE_VERSION } from '../src/headless/market-base.mjs';
import {
    killsPorHora,
    analyzeNativeHunts,
} from '../src/headless/native-hunt-analyser.mjs';
import { createHeadlessHuntGuideEvaluator } from '../src/headless/hunt-guide.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import '../src/headless/farm-presets.js';

test('preset Farm de Ouro mantém o alvo de bolas zerado mesmo com mínimo manual', (t) => {
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        initialConfig: { targetBalls: 100, minBalls: 75 },
    });
    t.after(() => controller.stop());

    controller.updateConfig(globalThis.nexoFarmPresets.outland.config);
    controller.updateConfig({ minBalls: 15 });
    const { caidosEnabled, targetBalls, minBalls } = controller.getSnapshot().config;
    assert.deepEqual({ caidosEnabled, targetBalls, minBalls }, { caidosEnabled: false, targetBalls: 0, minBalls: 0 });
});

test('audit-fixes: BICICLETA_VELOCIDADE e CASA_XP_SHARE conferem com valores reais e ranking', () => {
    assert.deepEqual(BICICLETA_VELOCIDADE, {
        comum: 1.0,
        incomum: 1.2,
        rara: 1.6,
        epica: 1.8,
        mitica: 2.0,
        lendaria: 2.5,
    });
    assert.deepEqual(CASA_XP_SHARE, {
        comum: { slots: 1, xpPct: 25 },
        incomum: { slots: 1, xpPct: 40 },
        rara: { slots: 1, xpPct: 75 },
        epica: { slots: 1, xpPct: 85 },
        mitica: { slots: 1, xpPct: 100 },
        lendaria: { slots: 2, xpPct: 100 },
    });

    const up = findBestBikeUpgrade(
        [
            { id: 1, raridade: 'mitica' },
            { id: 2, raridade: 'lendaria' },
        ],
        1
    );
    assert.equal(up?.upgrade?.id, 2);
});

test('audit-fixes: motivosEspecial protege starter (inicial) e heldItemId 70050 (xpshare)', () => {
    assert.deepEqual(motivosEspecial({ id: 1, speciesId: 4, level: 5, starter: true }), ['inicial']);
    assert.deepEqual(motivosEspecial({ id: 2, speciesId: 10, level: 5, heldItemId: 70050 }), ['xpshare']);
    assert.equal(isProtectedSpecial({ starter: true }), true);
    assert.equal(isProtectedSpecial({ heldItemId: 70050 }), true);
});

test('audit-fixes: evaluateGearOptimization ranqueia casas por slots*xpPct e troca casa vazia inferior', () => {
    const now = 100_000;
    const freeSlotState = {
        casa: {
            lista: [
                { id: 1, rar: 'comum', emUso: true, postos: [10] },
                { id: 2, rar: 'mitica', emUso: false, postos: [null] },
                { id: 3, rar: 'lendaria', emUso: false, postos: [null, null] },
            ],
        },
    };
    const freeActions = evaluateGearOptimization(freeSlotState, now, {});
    assert.deepEqual(freeActions, [
        { t: 'casa.usar', casaId: 3, usar: true },
        { t: 'casa.usar', casaId: 2, usar: true },
    ]);

    const swapState = {
        casa: {
            lista: [
                { id: 1, rar: 'comum', emUso: true, postos: [null] },
                { id: 2, rar: 'epica', emUso: true, postos: [99] },
                { id: 3, rar: 'rara', emUso: true, postos: [88] },
                { id: 4, rar: 'mitica', emUso: true, postos: [77] },
                { id: 5, rar: 'incomum', emUso: true, postos: [66] },
                { id: 6, rar: 'lendaria', emUso: false, postos: [null, null] },
            ],
        },
    };
    const swapActions = evaluateGearOptimization(swapState, now, {});
    assert.deepEqual(swapActions, [
        { t: 'casa.usar', casaId: 1, usar: false },
        { t: 'casa.usar', casaId: 6, usar: true },
    ]);

    // Nao remove casa ocupada mesmo se inferior a uma inativa
    const occupiedState = {
        casa: {
            lista: [
                { id: 1, rar: 'comum', emUso: true, postos: [10] },
                { id: 2, rar: 'comum', emUso: true, postos: [11] },
                { id: 3, rar: 'comum', emUso: true, postos: [12] },
                { id: 4, rar: 'comum', emUso: true, postos: [13] },
                { id: 5, rar: 'comum', emUso: true, postos: [14] },
                { id: 6, rar: 'lendaria', emUso: false, postos: [null, null] },
            ],
        },
    };
    assert.deepEqual(evaluateGearOptimization(occupiedState, now, {}), []);
});

test('audit-fixes: market.comprar inclui sorteioUi: 1 para itens e pokemon', () => {
    const itemRes = evaluateSniperItemListings({
        itemId: 70011,
        moeda: 'gold',
        linhas: [{ id: 'it1', vendedorId: 2, preco: 1000, qtd: 2 }],
        rules: [{ id: 'r1', itemId: 70011, currency: 'gold', maxPrice: 2000, maxQty: 2, boughtQty: 0, autoBuy: true, enabled: true }],
        state: { id: 1, gold: 100_000 },
        syncedNowMs: 1_000_000,
    });
    assert.equal(itemRes.actions[0]?.sorteioUi, 1);

    const pkRes = evaluateSniperPokemonListings({
        linhas: [{ tipo: 'pokemon', id: 'pk1', vendedorId: 2, preco: 5000, moeda: 'gold', ficha: { speciesId: 25, level: 50 } }],
        rules: [{ id: 'r2', kind: 'pokemon', currency: 'gold', maxPrice: 10000, minLevel: 10, maxQty: 1, boughtQty: 0, autoBuy: true, enabled: true }],
        state: { id: 1, gold: 100_000 },
        syncedNowMs: 1_000_000,
    });
    assert.equal(pkRes.actions[0]?.sorteioUi, 1);
});

test('audit-fixes: autoSacrificeMinPts respeita limiar e boost restante <= 60s', () => {
    const now = 500_000;
    const baseCfg = { autoSacrificeRedeem: true, autoSacrificeMinPts: 250, restockEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, incubatorEnabled: false, dailyPassEnabled: false, autoCraftShinyEgg: false };

    const below = evaluateHeadlessTick({
        state: { automation: { sacrificio: { pts: 200, ate: 0 } } },
        config: baseCfg,
        tracker: {},
        nowMs: now,
    });
    assert.equal(below.some((a) => a.t === 'sacrificio.resgatar'), false);

    const activeLong = evaluateHeadlessTick({
        state: { automation: { sacrificio: { pts: 300, ate: now + 90_000 } } },
        config: baseCfg,
        tracker: {},
        nowMs: now,
    });
    assert.equal(activeLong.some((a) => a.t === 'sacrificio.resgatar'), false);

    const ready = evaluateHeadlessTick({
        state: { automation: { sacrificio: { pts: 250, ate: now + 45_000 } } },
        config: baseCfg,
        tracker: {},
        nowMs: now,
    });
    assert.equal(ready.some((a) => a.t === 'sacrificio.resgatar'), true);
});

test('audit-fixes: evaluateAutoSafariSmart relaxa para 1 buff por padrao e exige 3 quando autoSafariRequireAllBuffs=true', () => {
    const now = Date.UTC(2026, 11, 4, 10);
    const hours = (n) => n * 3_600_000;
    const oneBuffState = {
        items: { 70095: 24 },
        loja: { boosts: { shiny: now + hours(10) } },
    };
    // 10h comporta 12 tickets (14 * 0.5h = 7h <= 10h; 21 * 0.5h = 10.5h > 10h)
    assert.deepEqual(
        evaluateAutoSafariSmart(oneBuffState, null, { autoSafariSmart: true }, {}, now),
        [{ t: 'safari.entrar', tickets: 12 }]
    );
    assert.deepEqual(
        evaluateAutoSafariSmart(oneBuffState, null, { autoSafariSmart: true, autoSafariRequireAllBuffs: true }, {}, now),
        []
    );
    // Mix de janela Infinity (Twitch) e janela finita (Lure 10h) usa 10h em vez de travar em 6
    assert.deepEqual(
        evaluateAutoSafariSmart(oneBuffState, { twitchShiny: true }, { autoSafariSmart: true }, {}, now),
        [{ t: 'safari.entrar', tickets: 12 }]
    );
});

test('audit-fixes: evaluateTeamAutoManage protege overleveled contra strongDisadvantage e pontua tracos', () => {
    const now = 300_000;
    const typeChart = { GRASS: { WATER: 2, FIRE: 0.5 }, FIRE: { GRASS: 2, WATER: 0.5 } };
    const catalog = {
        typeChart,
        huntsBySlug: { 'viridian-grass': { nivel: 100, especies: [{ pokeId: 1 }] } },
        speciesById: { 1: { type1: 'GRASS' } },
    };

    // Ativo Nv 150 >= 100 * 1.4 e HP 80% > 65%: nao troca apenas por strongDisadvantage
    const overleveledState = {
        level: 200,
        huntSlug: 'viridian-grass',
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, level: 150, hp: 80, maxHp: 100, tipos: ['WATER'] },
            { id: 2, slot: 1, level: 120, hp: 100, maxHp: 100, tipos: ['FIRE'] },
        ],
    };
    assert.deepEqual(evaluateTeamAutoManage(overleveledState, catalog, { autoTeamManage: true }, {}, now), []);

    // HP <= 65% com desvantagem volta a trocar e scoreCandidate prefere shiny/lendario/aoe sobre desmoralizado
    const vulnerableState = {
        level: 200,
        huntSlug: 'viridian-grass',
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, level: 150, hp: 50, maxHp: 100, tipos: ['WATER'] },
            { id: 2, slot: 1, level: 130, hp: 100, maxHp: 100, tipos: ['FIRE'], desmoralizado: true },
            { id: 3, slot: 2, level: 125, hp: 100, maxHp: 100, tipos: ['FIRE'], shiny: true, tmAoe: true },
        ],
    };
    assert.deepEqual(
        evaluateTeamAutoManage(vulnerableState, catalog, { autoTeamManage: true }, {}, now),
        [{ t: 'team.active', pokemonId: 3 }]
    );
});

test('audit-fixes: evaluateSeasonalTeamSwap nao troca carry forte por sazonal fraco', () => {
    const now = 400_000;
    const state = {
        level: 1000,
        huntSlug: 'kanto-1',
        activeId: 1,
        diaSazonal: { tipo: 'GRASS' },
        pokemons: [
            { id: 1, slot: 0, level: 500, shiny: true, potencia: 5, hp: 100, maxHp: 100, tipos: ['FIRE'] },
            { id: 2, slot: 1, level: 10, hp: 100, maxHp: 100, tipos: ['GRASS'] },
        ],
    };
    assert.deepEqual(
        evaluateSeasonalTeamSwap(state, { huntsBySlug: { 'kanto-1': { area: 'mapa' } } }, { autoSeasonalSwap: true }, {}, now),
        []
    );
});

test('audit-fixes: evaluateAutoOutlandTier sobe tier na Outland com cooldown de 30s', () => {
    const now = 600_000;
    const tracker = {};
    const state = {
        level: 1500,
        huntSlug: 'outland-1',
        outland: { dentro: true, tier: 101 },
    };
    assert.deepEqual(
        evaluateAutoOutlandTier(state, { autoOutlandTier: true }, tracker, now),
        [{ t: 'outland.tier', tier: 106 }]
    );
    assert.deepEqual(
        evaluateAutoOutlandTier(state, { autoOutlandTier: true }, tracker, now + 10_000),
        []
    );
    assert.deepEqual(
        evaluateAutoOutlandTier({ ...state, huntSlug: 'kanto-1', outland: { dentro: false, tier: 101 } }, { autoOutlandTier: true }, {}, now),
        []
    );
});

test('audit-fixes: native-hunt-analyser suporta sacrificio, sacrificioShiny, bike 1.0..2.5, Outland mult e TTK', () => {
    const nowMs = 1_700_000_000_000;
    const hunt = { slug: 'viridian', especies: [{ pokeId: 10, pontos: 10 }] };
    assert.ok(killsPorHora(hunt, { bikeSpeed: 2.5 }) > killsPorHora(hunt, { bikeSpeed: 1.0 }));

    const speciesById = new Map([
        [10, { pokeId: 10, type1: 'BUG', baseHp: 45, baseAtk: 30, baseDef: 35, baseSpAtk: 20, baseSpDef: 20, baseSpeed: 45 }],
        [95, { pokeId: 95, type1: 'ROCK', type2: 'GROUND', baseHp: 160, baseAtk: 45, baseDef: 160, baseSpAtk: 30, baseSpDef: 45, baseSpeed: 70 }],
        [2001, { pokeId: 2001, type1: 'WATER', baseHp: 79, baseAtk: 83, baseDef: 100, baseSpAtk: 85, baseSpDef: 105, baseSpeed: 78 }],
    ]);
    const typeChart = {
        FIRE: { BUG: 2, ROCK: 0.5 },
    };

    const baseRes = analyzeNativeHunts({
        hunts: [{ slug: 'out-1', nivel: 500, area: 'outland', especies: [{ pokeId: 2001, pontos: 10 }] }],
        trainer: { level: 1000, outland: { tier: 101 } },
        speciesById,
        nowMs,
    });
    const sacRes = analyzeNativeHunts({
        hunts: [{ slug: 'out-1', nivel: 500, area: 'outland', especies: [{ pokeId: 2001, pontos: 10 }] }],
        trainer: {
            level: 1000,
            outland: { tier: 106 },
            automation: {
                sacrificio: { ate: nowMs + 60_000 },
                sacrificioShiny: { ate: nowMs + 60_000 },
            },
        },
        speciesById,
        nowMs,
    });
    // Outland tier 106 (mult 1.5) * sac (1.2) * sacShiny (1.2) => muito maior XP e ouro
    assert.ok(sacRes.ranked[0].xpPokemonH > baseRes.ranked[0].xpPokemonH * 2);
    assert.ok(sacRes.ranked[0].ouroH > baseRes.ranked[0].ouroH * 1.5);

    // TTK: mapa 1-hit super efetivo vence mapa resistido lento mesmo com nivel um pouco maior
    const fastVsSlow = analyzeNativeHunts({
        hunts: [
            { slug: 'fast-bug', nivel: 80, area: 'kanto', especies: [{ pokeId: 10, pontos: 10 }] },
            { slug: 'slow-rock', nivel: 120, area: 'kanto', especies: [{ pokeId: 95, pontos: 10 }] },
        ],
        activePokemon: {
            id: 1,
            speciesId: 6,
            level: 100,
            tipos: ['FIRE'],
            stats: { hp: 300, atk: 120, def: 150, spAtk: 220, spDef: 150, speed: 150 },
            golpes: [{ type: 'FIRE', category: 'SPECIAL', power: 90, cooldownMs: 1800 }],
        },
        speciesById,
        typeChart,
        nowMs,
    });
    assert.equal(fastVsSlow.byMetric.xp[0].slug, 'fast-bug');

    const aoeRes = analyzeNativeHunts({
        hunts: [{ slug: 'fast-bug', nivel: 80, area: 'kanto', especies: [{ pokeId: 10, pontos: 10 }] }],
        activePokemon: {
            id: 1,
            speciesId: 6,
            level: 100,
            tipos: ['FIRE'],
            tmAoe: true,
            stats: { hp: 300, atk: 120, def: 150, spAtk: 220, spDef: 150, speed: 150 },
        },
        speciesById,
        typeChart,
        nowMs,
    });
    assert.ok(aoeRes.ranked[0].killsH > fastVsSlow.ranked.find((x) => x.slug === 'fast-bug').killsH);
});

test('audit-fixes: hunt-guide invalida cache por buffs/equipamentos e repassa preySpawnExtra', async () => {
    const calls = [];
    const guide = createHeadlessHuntGuideEvaluator({
        extensionDir: '',
        onlyExtraRoots: true,
        analyzeNativeHunts: (params) => {
            calls.push(params);
            return analyzeNativeHunts(params);
        },
    });
    try {
        const welcome = {
            hunts: [{ slug: 'kanto-1', nome: 'Kanto 1', nivel: 10, area: 'kanto', especies: [{ pokeId: 10, pontos: 10 }] }],
            especies: { 10: { pokeId: 10, type1: 'BUG', baseHp: 45, baseDef: 35, baseSpDef: 20 } },
        };
        const baseState = {
            nick: 'Tester',
            level: 100,
            activeId: 1,
            bicicletas: { equipadaId: 1, lista: [{ id: 1, raridade: 'comum' }, { id: 2, raridade: 'lendaria' }] },
            outland: { tier: 101 },
            automation: {
                prey: { dia: '2026-12-08', cartelas: [{ bonus: 'spawn', pk: 10, est: 3 }] },
                sacrificio: { ate: 0 },
                sacrificioShiny: { ate: 0 },
            },
            pokemons: [{ id: 1, speciesId: 6, level: 50, desmoralizado: false }],
        };

        await guide.evaluate({ welcome, state: baseState, metric: 'xp' });
        assert.equal(calls.length, 1);
        assert.deepEqual(calls[0].preySpawnExtra, { 10: 3 });

        // Mesmo estado usa cache
        await guide.evaluate({ welcome, state: baseState, metric: 'xp' });
        assert.equal(calls.length, 1);

        // Trocar bicicleta invalida cache
        await guide.evaluate({
            welcome,
            state: { ...baseState, bicicletas: { ...baseState.bicicletas, equipadaId: 2 } },
            metric: 'xp',
        });
        assert.equal(calls.length, 2);

        // Mudar outland.tier invalida cache
        await guide.evaluate({
            welcome,
            state: { ...baseState, outland: { tier: 105 } },
            metric: 'xp',
        });
        assert.equal(calls.length, 3);

        // Mudar sacrificioShiny invalida cache
        await guide.evaluate({
            welcome,
            state: {
                ...baseState,
                automation: { ...baseState.automation, sacrificioShiny: { ate: Date.now() + 60_000 } },
            },
            metric: 'xp',
        });
        assert.equal(calls.length, 4);

        // Mudar desmoralizado invalida cache
        await guide.evaluate({
            welcome,
            state: { ...baseState, pokemons: [{ id: 1, speciesId: 6, level: 50, desmoralizado: true }] },
            metric: 'xp',
        });
        assert.equal(calls.length, 5);
    } finally {
        guide.dispose();
    }
});

test('audit-fixes: sacrificioShiny nao duplica multiplicador quando bonusXp do servidor ja vem calculado', () => {
    const nowMs = 1_700_000_000_000;
    const hunts = [{ slug: 'viridian', nivel: 100, area: 'mapa', especies: [{ pokeId: 10, pontos: 10 }] }];
    const base = analyzeNativeHunts({
        hunts,
        trainer: { level: 200, bonusXp: { pk: 2, tr: 2 } },
        nowMs,
    });
    const withSacShiny = analyzeNativeHunts({
        hunts,
        trainer: {
            level: 200,
            bonusXp: { pk: 2, tr: 2 },
            automation: { sacrificioShiny: { ate: nowMs + 60_000 } },
        },
        nowMs,
    });
    assert.equal(Math.round(withSacShiny.ranked[0].xpPokemonH), Math.round(base.ranked[0].xpPokemonH));
    assert.ok(withSacShiny.ranked[0].ouroH >= base.ranked[0].ouroH);
});

test('audit-fixes: fetchSpeciesCatalog preserva attacks slim, overrides, golpes-planilhas e SPECIES_CACHE_VERSION >= 4', async () => {
    assert.ok(SPECIES_CACHE_VERSION >= 4);
    const mockFetch = async (url) => {
        const u = String(url);
        if (u.endsWith('/assets/creatures.json')) {
            return {
                ok: true,
                json: async () => ({
                    creatures: [{
                        pokeId: 6,
                        name: 'Charizard',
                        baseHp: 78,
                        description: 'Ignorado no cache',
                        attacks: [{ name: 'Flamethrower', power: 90, type: 'FIRE', category: 'SPECIAL', cooldownMs: 2000, learnLevel: 30, extra: 'drop' }],
                    }],
                }),
            };
        }
        if (u.endsWith('/assets/creatures-formas.json')) {
            return {
                ok: true,
                json: async () => ({
                    creatures: [{
                        pokeId: 459,
                        name: 'Snover',
                        baseHp: 60,
                        baseAtk: 62,
                        baseDef: 50,
                        baseSpAtk: 62,
                        baseSpDef: 60,
                        baseSpeed: 40,
                    }],
                }),
            };
        }
        if (u.endsWith('/assets/creatures-audit-overrides.json')) {
            return {
                ok: true,
                json: async () => ({
                    overrides: [{ pokeId: 6, baseHp: 85 }],
                }),
            };
        }
        if (u.endsWith('/shared/golpes-planilhas.mjs')) {
            return {
                ok: true,
                text: async () => `
const GOLPES_ANTIGOS = {
  459: [['Powder Snow', 'ICE', 'SPECIAL', 40]],
};
const GOLPES_NOVOS = {
  459: [['Ice Time', 'ICE', 'PHYSICAL', 600], ['Mega Punch', 'NORMAL', 'PHYSICAL', 500, MEGA]],
};
const TABELAS = [GOLPES_ANTIGOS, GOLPES_NOVOS];
`,
            };
        }
        return { ok: false };
    };
    const cat = await fetchSpeciesCatalog(mockFetch);
    assert.equal(cat.creatures.length, 2);
    const char = cat.creatures.find((c) => c.pokeId === 6);
    assert.equal(char.description, undefined);
    assert.equal(char.baseHp, 85);
    assert.deepEqual(char.attacks, [{
        name: 'Flamethrower',
        power: 90,
        type: 'FIRE',
        category: 'SPECIAL',
        cooldownMs: 2000,
        learnLevel: 30,
    }]);
    const snover = cat.creatures.find((c) => c.pokeId === 459);
    assert.equal(snover.attacks.length, 2);
    assert.equal(snover.attacks[0].name, 'Ice Time');
    assert.equal(snover.attacks[0].power, 600);
    assert.equal(snover.attacks[0].cooldownMs, 60_000);
    assert.equal(snover.attacks[1].cooldownMs, 30_000);

    const parsedDirect = parseGolpesPlanilhasSource(`
export const GOLPES_EX = {
  150: [["King's Strike", 'PSYCHIC', 'SPECIAL', 120]],
};
const TABELAS = [GOLPES_EX];
`);
    assert.equal(parsedDirect.get(150)[0].name, "King's Strike");
    assert.equal(parsedDirect.get(150)[0].cooldownMs, 31_200);
});

test('audit-fixes: centro medico volta para tracker.lastHuntSlug e nao para targetHuntSlug antigo', () => {
    const now = 500_000;
    const state = {
        noCentro: true,
        centroLivreEm: 0,
        huntSlug: null,
        automation: { autoVoltarHunt: false },
        pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }],
    };
    const tracker = { lastHuntSlug: 'johto-5', manualCenter: false };
    const actions = evaluateHeadlessTick({
        state,
        catalog: { huntsBySlug: {}, huntsList: [] },
        config: { huntGuideMode: 'off', farmObjective: 'off', targetHuntSlug: 'kanto-10', ensureNativeAutoHeal: true },
        tracker,
        nowMs: now,
    });
    assert.deepEqual(actions.filter((a) => a.t === 'hunt.select'), [{ t: 'hunt.select', slug: 'johto-5' }]);
});

test('audit-fixes: updateConfig grava config mesmo se arquivo existente estiver somente leitura', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cfg-ro-'));
    t.after(() => {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    });
    const configPath = path.join(dir, '.pokebot-headless-config.json');
    fs.writeFileSync(configPath, JSON.stringify({ targetBalls: 50 }, null, 2) + '\n', 'utf8');
    fs.chmodSync(configPath, 0o444);

    const controller = createHeadlessController({
        cwd: dir,
        configPath,
        disableHeadlessHuntGuide: true,
        persistHuntHistory: false,
        resolveSession: () => ({ ok: false, error: 'none', prefs: {} }),
    });
    t.after(() => controller.stop());

    controller.updateConfig({ targetBalls: 123 });
    const saved = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    assert.equal(saved.targetBalls, 123);
});

test('audit-fixes: arquivos modificados e novo teste nao contem em-dash (U+2014)', () => {
    const files = [
        'src/headless/pvp-meta.mjs',
        'src/headless/trainer-sniper.mjs',
        'src/headless/protocol-engine.mjs',
        'src/headless/native-hunt-analyser.mjs',
        'src/headless/hunt-guide.mjs',
        'src/headless/market-base.mjs',
        'tests/audit-fixes.test.mjs',
    ];
    for (const rel of files) {
        const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
        assert.equal(content.includes('\u2014'), false, `${rel} contains em-dash U+2014`);
    }
});

test('audit-fixes: catálogo que veio pela metade é marcado; arquivo que não existe (404) não conta', async () => {
    const serve = (failing) => async (url) => {
        const hit = Object.entries(failing).find(([part]) => url.includes(part));
        if (hit?.[1] === 'rede') throw new Error('sem rede');
        if (hit) return { ok: false, status: hit[1] };
        return { ok: true, json: async () => ({ creatures: [{ pokeId: 19, name: 'Rattata' }], items: [] }), text: async () => '' };
    };
    assert.equal((await fetchSpeciesCatalog(serve({}))).incomplete, false);
    assert.equal((await fetchSpeciesCatalog(serve({ 'creatures-novos': 404 }))).incomplete, false);
    assert.equal((await fetchSpeciesCatalog(serve({ 'creatures-novos': 503 }))).incomplete, true);
    assert.equal((await fetchSpeciesCatalog(serve({ 'audit-overrides': 'rede' }))).incomplete, true);
});
