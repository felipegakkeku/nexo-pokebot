// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Testes de curadoria anti-automacao e das 5 camadas de macro-comportamento humano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    createActionPace,
    MENU_ACCOUNT_GAP_MS,
    MENU_ACCOUNT_GAP_JITTER_MS,
    sharedMenuPace,
} from '../src/headless/action-pace.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import {
    applyPvpMessage,
    evaluateHeadlessTick,
    evaluatePvpQueue,
    evaluateSeasonalTeamSwap,
    evaluateTeamAutoManage,
    getSeasonalDayKey,
} from '../src/headless/protocol-engine.mjs';
import { evaluateAutoBoss } from '../src/headless/boss-auto.mjs';
import { evaluateAutoTowerEntry } from '../src/headless/tower-engine.mjs';
import { evaluateAutoPvpTeam } from '../src/headless/trainer-sniper.mjs';
import { JSDOM } from 'jsdom';
import { teamSeason } from '../src/modules/team-season.js';
import { dailyPass } from '../src/modules/daily-pass.js';

/** PRNG deterministico (Mulberry32) para testes reproduziveis sem flakiness. */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function advance(t, totalMs, stepMs = 20) {
    let remaining = Math.max(0, Math.round(totalMs));
    while (remaining > 0) {
        const step = Math.min(stepMs, remaining);
        t.mock.timers.tick(step);
        remaining -= step;
    }
}

/** Cria uma conta headless conectada via bridge com relogio falso ja habilitado ou sob demanda. */
function attachHumanAccount(t, {
    seed = 42,
    startNow = 1_800_000_000_000,
    enableTimers = true,
    nick = 'AshCurado',
    config = {},
    estado = {},
    welcomeExtra = {},
    controllerOptions = {},
    sendWelcome = true,
} = {}) {
    if (enableTimers) {
        t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: startNow });
    }
    const sent = [];
    const rand = mulberry32(seed);
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        persistRuntimeState: false,
        persistHuntHistory: false,
        humanize: true,
        rand,
        nowFn: () => Date.now(),
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: {
            restockEnabled: false,
            liveEnabled: false,
            ensureNativeAutoHeal: false,
            preyEnabled: false,
            dailyPassEnabled: false,
            incubatorEnabled: false,
            autoCraftShinyEgg: false,
            ...config,
        },
        ...controllerOptions,
    });
    t.after(() => controller.stop());
    const hooks = controller.attachExternalBridge({
        isReady: () => true,
        send: (raw) => {
            const frame = typeof raw === 'string' ? JSON.parse(raw) : raw;
            sent.push({ ...frame, _at: Date.now() });
            return true;
        },
        close: () => {},
    }, { waitForWelcome: true });
    const receive = (m) => hooks.onFrame(JSON.stringify(m));
    const baseEstado = {
        cheio: true,
        id: 1,
        nick,
        level: 200,
        gold: 1_000_000,
        activeId: 1,
        noCentro: false,
        huntSlug: 'h1',
        servidorAgora: Date.now(),
        centroLivreEm: 0,
        balls: { 1: 500, 4: 50, 5: 10 },
        items: {},
        automation: {},
        pokemons: [{ id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100, nome: 'Bulbasaur' }],
        ...estado,
    };
    if (sendWelcome) {
        receive({
            t: 'welcome',
            hunts: [
                { slug: 'h1', nome: 'H1', nivel: 10, area: 'kanto', especies: [{ pokeId: 41, nome: 'Zubat' }] },
                { slug: 'h2', nome: 'H2', nivel: 10, area: 'kanto', especies: [{ pokeId: 25, nome: 'Pikachu' }] },
                { slug: 'h3', nome: 'H3', nivel: 10, area: 'kanto', especies: [{ pokeId: 133, nome: 'Eevee' }] },
            ],
            ...welcomeExtra,
            estado: baseEstado,
        });
    }
    return {
        controller,
        sent,
        receive,
        of: (type) => sent.filter((f) => f.t === type),
        logs: () => controller.getSnapshot({ lite: true }).logs.map((l) => l.text),
    };
}

test('Ponto 1: sem reacoes em 0ms em autoRaidTeam, prey.escolher, Sniper market.item e showdown.info', (t) => {
    // Segunda-feira 10:00 BRT = 2026-12-07T13:00:00Z (dentro da janela de equipe da Raid, horas apos abertura)
    const mon10Brt = Date.UTC(2026, 11, 7, 13, 0, 0);
    const acc = attachHumanAccount(t, {
        seed: 701,
        startNow: mon10Brt,
        config: {
            autoRaidTeam: true,
            autoShowdownEnroll: true,
            preyEnabled: false,
            preySelection: 'hunt',
            sniperEnabled: true,
            sniperRules: [{
                id: 'r1', kind: 'item', itemId: 70011, itemName: 'Item 1',
                currency: 'gold', maxPrice: 100, maxQty: 5, autoBuy: true, enabled: true,
            }],
        },
        controllerOptions: { marketQueryGapMs: 0 },
        estado: {
            raid: {
                edicao: {
                    id: 'raid-w1',
                    inscricoesDe: Date.UTC(2026, 11, 7, 3, 0, 0),
                    equipeAte: Date.UTC(2026, 11, 7, 19, 0, 0),
                },
                eu: { inscrito: true, equipeIds: [] },
            },
            pokemons: [
                { id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100, potencia: 5, quality: 5 },
                { id: 2, speciesId: 2, level: 180, slot: 1, hp: 100, maxHp: 100, potencia: 4, quality: 4 },
            ],
        },
    });

    // 1) autoRaidTeam nao sai em 0ms apos welcome/tick: aguarda pausa de escalacao (>= 1.8s)
    advance(t, 5_000, 20);
    // Drena startup tick e verifica que raid.equipe nao saiu em 0ms do tick
    advance(t, 8_000, 20);
    const raidEquipes = acc.of('raid.equipe');
    assert.equal(raidEquipes.length, 1, 'autoRaidTeam deve enviar escalacao');
    assert.ok(raidEquipes[0]._at - mon10Brt >= 2_400, `raid.equipe nao deve sair instantaneo: ${raidEquipes[0]._at - mon10Brt}ms`);

    // 2) prey.escolher apos receber a grade de 9 Pokemon aguarda leitura natural (>= 2.0s)
    acc.sent.length = 0;
    const preyOfferAt = Date.now();
    const dia = getSeasonalDayKey(preyOfferAt);
    acc.receive({
        t: 'estado',
        estado: {
            servidorAgora: preyOfferAt,
            automation: {
                potionIds: [200],
                prey: {
                    dia,
                    cartelas: [{ lista: [41, 25, 133, 1, 2, 3, 4, 5, 6], pk: null }],
                },
            },
        },
    });
    acc.controller.updateConfig({ preyEnabled: true, preySelection: 'unlocked' });
    assert.equal(acc.of('prey.escolher').length, 0, 'prey.escolher nao pode sair em 0ms');
    advance(t, 1_500, 20);
    assert.equal(acc.of('prey.escolher').length, 0, 'prey.escolher deve ler a grade de 9 Pokemon (>= 2.0s)');
    advance(t, 6_000, 20);
    assert.equal(acc.of('prey.escolher').length, 1, 'prey.escolher sai apos leitura natural');
    const preyWait = acc.of('prey.escolher')[0]._at - preyOfferAt;
    assert.ok(preyWait >= 2_000, `prey.escolher muito rapido: ${preyWait}ms`);

    // 3) Sniper market.item apos market.itens aguarda leitura do resumo (>= 1.2s) mesmo com marketQueryGapMs=0
    acc.sent.length = 0;
    const summaryAt = Date.now();
    acc.receive({
        t: 'market',
        aba: 'itens',
        resumo: { 70011: { anuncios: 1, minGold: 50 } },
    });
    assert.equal(acc.of('market.item').length, 0, '1o market.item nao pode sair em 0ms');
    advance(t, 900, 20);
    assert.equal(acc.of('market.item').length, 0, '1o market.item deve aguardar leitura (>= 1.2s)');
    advance(t, 4_000, 20);
    assert.equal(acc.of('market.item').length, 1);
    const itemWait = acc.of('market.item')[0]._at - summaryAt;
    assert.ok(itemWait >= 1_200, `leitura de resumo do sniper muito rapida: ${itemWait}ms`);

    // 4) showdown lista -> showdown.info nao sai em 0ms
    acc.sent.length = 0;
    const sdAt = Date.now();
    acc.receive({
        t: 'showdown',
        lista: [{ id: 'sd-1', inscricoesDe: sdAt - 60_000, inscricoesAte: sdAt + 3_600_000 }],
    });
    assert.equal(acc.of('showdown.info').length, 0, 'showdown.info de follow-up nao sai em 0ms');
    advance(t, 4_000, 20);
    const sdSent = acc.of('showdown.info').filter((f) => f.id === 'sd-1');
    assert.equal(sdSent.length, 1);
    assert.ok(sdSent[0]._at - sdAt >= 900, `showdown.info muito rapido: ${sdSent[0]._at - sdAt}ms`);
});

test('Ponto 1: sortHatchedEggs e 1o drop do Drop Router (dropPumpTimer) nao saem em 0ms', (t) => {
    const stats = (v) => ({ baseHp: v, baseAtk: v, baseDef: v, baseSpAtk: v, baseSpDef: v, baseSpeed: v });
    const creatures = [
        { pokeId: 19, name: 'Rattata', type1: 'NORMAL', evolvesToId: 20, evolveLevel: 20, ...stats(40) },
        { pokeId: 20, name: 'Raticate', type1: 'NORMAL', ...stats(60) },
    ];
    const weak = { quality: 1, potencia: 1, ivs: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } };
    const acc = attachHumanAccount(t, {
        seed: 711,
        config: {
            dropRouteEnabled: true,
            dropRouteMode: 'auto',
            dropSellMarket: false,
            dropKeepNota: 4.5,
            dropKeepFinalMult: 99,
            dropRest: 'vender',
            incubatorDropLowNota: true,
        },
        controllerOptions: {
            disableAdvisor: false,
            actionGapMs: 700,
            marketBase: {
                readSpeciesCache: () => ({ creatures }),
                annotateNotas() {},
                salesBySpecies: () => new Map(),
                load() {},
                getMedias: () => null,
                stats: () => ({}),
                eachSale() {},
                syncedRecently: () => true, syncFresh: () => true,
                markSynced() {},
                save() {},
                setMedias() {},
                ingestHistory: () => 0,
            },
        },
        estado: {
            pokemons: [{ id: 1, speciesId: 19, level: 200, slot: 0, hp: 100, maxHp: 100, ...weak }],
        },
    });

    // Drena startup + carrega catalogo e baseline do Drop Router + informa pvp.timeLoaded
    acc.receive({ t: 'pvp', time: [1], timeSalvo: [1], na: false });
    advance(t, 40_000, 100);
    acc.sent.length = 0;

    // 1) sortHatchedEggs: ovo chocado com nota baixa entra na fila espacada (NAO sai em 0ms!)
    const hatchedPk = { id: 10, speciesId: 19, level: 1, nome: 'Rattata', ...weak };
    const hatchAt = Date.now();
    acc.receive({ t: 'batalha', ev: [{ k: 'ovoChocou', slot: 0, ovo: 'p2', pokemon: hatchedPk }] });
    acc.receive({
        t: 'estado',
        estado: {
            servidorAgora: hatchAt,
            pokemons: [
                { id: 1, speciesId: 19, level: 200, slot: 0, hp: 100, maxHp: 100, ...weak },
                hatchedPk,
            ],
            automation: { pokemonTravado: [10] },
        },
    });
    assert.equal(acc.of('colecao.mover').length, 0, 'sortHatchedEggs nao pode enviar colecao.mover em 0ms');
    advance(t, 4_000, 20);
    const moves = acc.of('colecao.mover');
    assert.equal(moves.length, 1, 'sortHatchedEggs envia colecao.mover apos reacao humana');
    assert.equal(moves[0].pokemonId, 10);
    assert.ok(moves[0]._at - hatchAt >= 350, `sortHatchedEggs muito rapido: ${moves[0]._at - hatchAt}ms`);

    // 2) dropPumpTimer: 1o drop novo no depot aguarda dropFirstReactionDelay (1.2s-3.6s) antes de vender/guardar
    acc.sent.length = 0;
    const dropPk = { id: 20, speciesId: 19, level: 5, nome: 'Rattata', ...weak };
    acc.receive({ t: 'batalha', ev: [{ k: 'capturado', pokemon: dropPk }] });
    acc.receive({
        t: 'estado',
        estado: {
            servidorAgora: Date.now(),
            pokemons: [
                { id: 1, speciesId: 19, level: 200, slot: 0, hp: 100, maxHp: 100, ...weak },
                dropPk,
            ],
            automation: { pokemonTravado: [], autoVendaDepot: true }, // com a Auto Venda do jogo ligada o Deposito nao junta lote
        },
    });
    // Deixa o dropTimer disparar runDropRouting sem ainda atingir 1.2s de reacao
    let queuedAt = null;
    for (let step = 0; step < 300; step += 1) {
        advance(t, 100, 20);
        if (acc.controller.getSnapshot({ lite: true }).advisor?.drops?.queued > 0 || acc.of('shop.sellPokemon').length > 0) {
            queuedAt = Date.now();
            break;
        }
    }
    assert.ok(queuedAt != null, 'drop deve ser enfileirado pelo Drop Router');
    assert.equal(acc.of('shop.sellPokemon').length, 0, '1o drop recem-enfileirado nao pode sair em 0ms');
    advance(t, 5_000, 20);
    const dropFramesAfter = acc.of('shop.sellPokemon');
    assert.equal(dropFramesAfter.length, 1, '1o drop sai apos pausa natural de reacao');
    assert.ok(dropFramesAfter[0]._at - queuedAt >= 1_000, `1o drop saiu rapido demais: ${dropFramesAfter[0]._at - queuedAt}ms`);
});

test('Ponto 1: trocas automaticas de hunt aguardam 2.0-5.5s (manual 0ms), PvP aguarda leitura da tela e team.active de rotina pausa', (t) => {
    const acc = attachHumanAccount(t, {
        seed: 702,
        config: {
            farmObjective: 'pokedex',
            shinyBuffHuntEnabled: true,
            shinyBuffHuntSlug: 'h3',
            pvpQueue: true,
            pvpAutoTeam: false,
        },
        estado: {
            huntSlug: 'h1',
            pokedex: { 41: { c: 1 } }, // h1 ja completa (Zubat #41), precisa ir para h2 (Pikachu #25)
        },
    });

    // Drena startup, observa que troca automatica de Pokedex nao sai no ms 0 do estado
    advance(t, 1_000, 20);
    acc.sent.length = 0;
    const trigAt = Date.now();
    acc.receive({ t: 'estado', estado: { servidorAgora: trigAt, huntSlug: 'h1', pokedex: { 41: { c: 1 } } } });
    assert.equal(acc.of('hunt.select').length, 0, 'troca automatica de Pokedex nao sai em 0ms');
    advance(t, 1_500, 20);
    assert.equal(acc.of('hunt.select').length, 0, 'troca automatica de Pokedex aguarda >= 2.0s');
    advance(t, 6_000, 20);
    const autoSwaps = acc.of('hunt.select');
    assert.equal(autoSwaps.length, 1);
    assert.equal(autoSwaps[0].slug, 'h2');
    assert.ok(autoSwaps[0]._at - trigAt >= 2_000, `troca automatica muito rapida: ${autoSwaps[0]._at - trigAt}ms`);

    // Troca MANUAL do usuario continua 0ms!
    acc.sent.length = 0;
    assert.equal(acc.controller.setHunt('h3'), true);
    assert.equal(acc.of('hunt.select').length, 1, 'clique manual setHunt sai imediatamente em 0ms');
    assert.equal(acc.of('hunt.select')[0].slug, 'h3');

    // PvP: apos o cooldown inicial de pvp.info, ao receber pvp, pvp.fila.entrar aguarda 1.2s-3.6s de leitura de tela e desperta sozinho
    advance(t, 30_000, 50);
    acc.sent.length = 0;
    const pvpAt = Date.now();
    acc.receive({ t: 'pvp', time: [1], timeSalvo: [1], na: false, formacoes: [{ id: 1, nome: 'A', ids: [1] }] });
    assert.equal(acc.of('pvp.fila.entrar').length, 0, 'pvp.fila.entrar nao sai em 0ms apos pvp.info');
    advance(t, 900, 20);
    assert.equal(acc.of('pvp.fila.entrar').length, 0, 'pvp.fila.entrar respeita leitura de tela (>= 1.2s)');
    advance(t, 5_000, 20);
    const pvpEnters = acc.of('pvp.fila.entrar');
    assert.equal(pvpEnters.length, 1, 'pvp.fila.entrar desperta sozinho apos pausa de leitura');
    assert.ok(pvpEnters[0]._at - pvpAt >= 1_200, `entrada na fila PvP muito rapida: ${pvpEnters[0]._at - pvpAt}ms`);

    // evaluateAutoPvpTeam tambem respeita screenReadUntil
    let now = 5_000_000;
    const pace = createHumanPace({ enabled: true, rand: mulberry32(703), now: () => now });
    const pvpObj = {};
    applyPvpMessage(pvpObj, { formacoes: [{ id: 1, ids: [1] }], time: [1] }, now, now, { humanPace: pace });
    assert.ok(pvpObj.screenReadUntil >= now + 1_200);
    assert.deepEqual(evaluatePvpQueue({ ...pvpObj, asked: true, na: false }, { pvpQueue: true }, now + 500, { humanPace: pace }), []);
    const autoPvpBlocked = evaluateAutoPvpTeam({
        state: {
            pokemons: [1, 2, 3, 4, 5].map((id) => ({ id, speciesId: id, level: 200, potencia: 5, quality: 5 })),
        },
        pvp: pvpObj,
        config: { pvpAutoTeam: true },
        tracker: {},
        nowMs: now + 500,
        serverNowMs: now + 500,
        humanPace: pace,
    });
    assert.deepEqual(autoPvpBlocked.actions, [], 'pvp.formacao.* aguarda leitura de tela antes de salvar');
});

test('Ponto 2: sem rajadas sincronas de consultas de painel dentro de um unico tick', (t) => {
    const acc = attachHumanAccount(t, {
        seed: 704,
        config: {
            autoRaidEnroll: true,
            autoShowdownEnroll: true,
            autoGymChallenge: true,
            pvpQueue: true,
            farmObjective: 'topcatch',
        },
        welcomeExtra: { torre: { ligada: true } },
        estado: {
            pvp: { pr: 1500 },
            topCatch: { semana: '2027-01-11' },
        },
    });

    advance(t, 30_000, 20);
    const panelTypes = new Set([
        'raid.info', 'showdown.info', 'pvp.mensal', 'torre.info',
        'ranking.pedir', 'topcatch.pedir', 'ginasio.info', 'pvp.info',
    ]);
    const panelFrames = acc.sent.filter((f) => panelTypes.has(f.t));
    assert.ok(panelFrames.length >= 4, `esperava multiplas consultas de painel, vieram: ${panelFrames.map((f) => f.t).join(', ')}`);

    for (let i = 1; i < panelFrames.length; i += 1) {
        const gap = panelFrames[i]._at - panelFrames[i - 1]._at;
        assert.ok(
            gap >= 1_400,
            `consultas de painel sairam em rajada (${panelFrames[i - 1].t} -> ${panelFrames[i].t} em ${gap}ms)`,
        );
    }
});

test('Ponto 3: 4 contas na virada das 18h/00h BRT e abertura de Raid/Showdown tem tempos organicos distintos; tarde nao atrasa', () => {
    // 00:00:01 BRT de 2026-12-07 (segunda) = 2026-12-07T03:00:01Z
    const midnightBrt = Date.UTC(2026, 11, 7, 3, 0, 1);
    // 18:00:01 BRT de 2026-12-07 = 2026-12-07T21:00:01Z
    const sixPmBrt = Date.UTC(2026, 11, 7, 21, 0, 1);
    // 14:00:00 BRT de 2026-12-07 (horas depois das viradas)
    const afternoonBrt = Date.UTC(2026, 11, 7, 17, 0, 0);

    const accounts = ['Conta1', 'Conta2', 'Conta3', 'Conta4'].map((nick, i) => ({
        nick,
        pace: createHumanPace({ enabled: true, rand: mulberry32(800 + i * 31), now: () => midnightBrt, accountKey: nick }),
    }));

    const passReady = [];
    const preyReady = [];
    const bossReady = [];
    const towerReady = [];
    const seasonalReady = [];

    for (const { pace } of accounts) {
        // 00:00:01 BRT -> Passe Diario espera deslocamento unico da conta
        const passState = { level: 50, passe: { ultimo: null, degrau: 0 } };
        const passTracker = {};
        assert.deepEqual(evaluateHeadlessTick({
            state: passState,
            config: { dailyPassEnabled: true, restockEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
            tracker: passTracker,
            nowMs: midnightBrt,
            humanPace: pace,
        }), [], 'Passe nao deve disparar no 1o segundo da meia-noite');

        let tPass = null;
        for (let s = 5; s <= 200; s += 5) {
            const acts = evaluateHeadlessTick({
                state: passState,
                config: { dailyPassEnabled: true, restockEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
                tracker: passTracker,
                nowMs: midnightBrt + s * 1_000,
                humanPace: pace,
            });
            if (acts.some((a) => a.t === 'passe.resgatar')) { tPass = s; break; }
        }
        assert.ok(tPass != null && tPass >= 20 && tPass <= 185, `Passe fora da faixa organica: ${tPass}s`);
        passReady.push(tPass);

        // 18:00:01 BRT -> Prey, Auto-Boss, Torre Eterna e Sazonal tambem se separam por conta
        const preyTracker = {};
        const preyState = { automation: { prey: { dia: '2026-12-06', cartelas: [null] } } };
        assert.deepEqual(evaluateHeadlessTick({
            state: preyState,
            config: { preyEnabled: true, dailyPassEnabled: false, restockEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
            tracker: preyTracker,
            nowMs: sixPmBrt,
            humanPace: pace,
        }), [], 'Prey nao dispara no 1o segundo das 18h BRT');
        // forcePrey ignora o deslocamento!
        const forcedPrey = evaluateHeadlessTick({
            state: preyState,
            config: { preyEnabled: true, dailyPassEnabled: false, restockEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
            tracker: {},
            nowMs: sixPmBrt,
            forcePrey: true,
            humanPace: pace,
        });
        assert.ok(forcedPrey.some((a) => a.t === 'prey.roletar'), 'forcePrey manual nao sofre deslocamento');
        preyReady.push(pace.dailyWindowOffset('prey', '2026-12-07'));

        // Auto-Boss na virada das 18h BRT
        const bossTracker = {};
        const bossDayKey = getSeasonalDayKey(sixPmBrt);
        const bossActs = evaluateAutoBoss({
            noCentro: false, huntSlug: 'h1', level: 200, gold: 100_000,
            pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100, level: 200 }],
        }, {
            bossRotation: {
                dayKey: bossDayKey,
                nextAt: sixPmBrt - 1_000 + 86_400_000,
                bosses: [{ key: 'kanto', aberto: true, ativo: true, premioDisponivel: true }],
            },
            config: { autoBossEnabled: true, autoBossReserveGold: 0 },
            tracker: bossTracker,
            nowMs: sixPmBrt,
            humanPace: pace,
        });
        assert.deepEqual(bossActs, [], 'Auto-Boss nao dispara no 1o segundo das 18h BRT');
        bossReady.push(pace.dailyWindowOffset('bossDay', bossDayKey));

        // Auto-Torre na virada das 18h BRT (manual continua imediato!)
        const towerState = { noCentro: false, huntSlug: 'h1', level: 200, pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }] };
        const towerInfo = { ligada: true, tentouHoje: false, alvoPadrao: 10 };
        const autoTower = evaluateAutoTowerEntry(towerState, {
            towerInfo,
            config: { autoTowerEnabled: true },
            tracker: {},
            nowMs: sixPmBrt,
            humanPace: pace,
        });
        assert.deepEqual(autoTower, [], 'Auto-Torre nao dispara no 1o segundo das 18h BRT');
        const manualTower = evaluateAutoTowerEntry({ ...towerState, noCentro: true, centroLivreEm: 0 }, {
            towerInfo,
            config: { autoTowerEnabled: false },
            tracker: { towerPendingEntry: { manual: true, target: 20, requestedAt: sixPmBrt } },
            nowMs: sixPmBrt,
            humanPace: pace,
        });
        assert.ok(manualTower.some((a) => a.t === 'torre.entrar'), 'Torre manual nunca atrasa pelo dailyWindowOffset');
        towerReady.push(pace.dailyWindowOffset('towerDay', '2026-12-08'));

        // Raid (segunda 00:00:01 BRT) e Showdown (quarta 00:00:01 BRT) tambem se separam entre contas
        const raidEnroll = evaluateHeadlessTick({
            state: {
                level: 200,
                items: { 70095: 5 },
                raid: { edicao: { id: 'r1', inscricoesDe: midnightBrt - 1_000, inscricoesAte: midnightBrt + 16 * 3_600_000 }, eu: { inscrito: false } },
            },
            config: { autoRaidEnroll: true, dailyPassEnabled: false, restockEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
            tracker: {},
            nowMs: midnightBrt,
            humanPace: pace,
        });
        assert.equal(raidEnroll.some((a) => a.t === 'raid.inscrever'), false, 'Raid nao inscreve no 1o segundo da abertura');
        const wedMidnightBrt = Date.UTC(2026, 11, 9, 3, 0, 1);
        const sdEnroll = evaluateHeadlessTick({
            state: {
                level: 200,
                showdown: { campeonato: { id: 'sd1', inscricoesDe: wedMidnightBrt - 1_000, inscricoesAte: wedMidnightBrt + 16 * 3_600_000 }, eu: { inscrito: false } },
            },
            config: { autoShowdownEnroll: true, dailyPassEnabled: false, restockEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
            tracker: {},
            nowMs: wedMidnightBrt,
            humanPace: pace,
        });
        assert.equal(sdEnroll.some((a) => a.t === 'showdown.inscrever'), false, 'Showdown nao inscreve no 1o segundo da abertura');

        // Sazonal na virada
        const seaActs = evaluateSeasonalTeamSwap({
            level: 200, huntSlug: 'h1', activeId: 1, diaSazonal: { tipo: 'WATER' },
            pokemons: [
                { id: 1, slot: 0, level: 100, hp: 100, maxHp: 100, tipos: ['FIRE'] },
                { id: 2, slot: 1, level: 100, hp: 100, maxHp: 100, tipos: ['WATER'] },
            ],
        }, { huntsBySlug: { h1: { area: 'mapa' } } }, { autoSeasonalSwap: true }, {}, sixPmBrt, { humanPace: pace });
        assert.deepEqual(seaActs, [], 'Troca sazonal nao dispara no 1o segundo das 18h BRT');
        seasonalReady.push(pace.dailyWindowOffset('seasonalDay', '2026-12-07'));
    }

    assert.ok(new Set(passReady).size >= 3, `4 contas devem espalhar o Passe: ${passReady.join(', ')}`);
    assert.ok(new Set(preyReady).size === 4, `4 contas devem espalhar a Prey: ${preyReady.join(', ')}`);
    assert.ok(new Set(bossReady).size === 4, `4 contas devem espalhar o Boss: ${bossReady.join(', ')}`);
    assert.ok(new Set(towerReady).size === 4, `4 contas devem espalhar a Torre: ${towerReady.join(', ')}`);
    assert.ok(new Set(seasonalReady).size === 4, `4 contas devem espalhar o Sazonal: ${seasonalReady.join(', ')}`);

    // Conectando horas depois (14:00 BRT): ZERO atraso de dailyWindowOffset!
    const latePass = evaluateHeadlessTick({
        state: { level: 50, passe: { ultimo: null, degrau: 0 } },
        config: { dailyPassEnabled: true, restockEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
        tracker: {},
        nowMs: afternoonBrt,
        humanPace: accounts[0].pace,
    });
    assert.ok(latePass.some((a) => a.t === 'passe.resgatar'), 'conectando horas depois da virada nao deve aguardar offset');
});

test('Ponto 4 e 5: manutencao embaralhada por rajada (com shop.buy e auto.set primeiro) e micro-distracao segura de 7% em captura', (t) => {
    // Ponto 4: 12 sessoes com diferentes seeds -> ordem dos menus de manutencao varia, shop.buy e auto.set sempre na frente
    const maintOrders = new Set();
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
    for (let i = 0; i < 12; i += 1) {
        const acc = attachHumanAccount(t, {
            seed: 900 + i * 17,
            enableTimers: false,
            config: {
                restockEnabled: true,
                targetBalls: 600,
                minBalls: 550,
                targetPotions: 0,
                targetRevives: 0,
                ensureNativeAutoHeal: true,
                dailyPassEnabled: true,
                preyEnabled: true,
                incubatorEnabled: true,
                autoCraftShinyEgg: true,
                autoSacrificeRedeem: true,
            },
            estado: {
                balls: { 1: 10 },
                items: { 70091: 1, 70017: 20 },
                chocadeira: { total: 1, ovos: [] },
                passe: { ultimo: null, dia: 0 },
                automation: {
                    autoRevive: false,
                    autoPotion: true,
                    prey: { dia: '1999-01-01', cartelas: [null] },
                    sacrificio: { pts: 5000 },
                },
            },
        });
        advance(t, 45_000, 50);
        const interesting = acc.sent
            .map((f) => f.t)
            .filter((type) => [
                'shop.buy', 'auto.set', 'passe.resgatar', 'prey.roletar',
                'chocadeira.colocar', 'ovoShiny.fabricar', 'sacrificio.resgatar',
            ].includes(type));
        assert.ok(interesting.length >= 6, `esperava acoes de sobrevivencia + manutencao: ${interesting.join(',')}`);
        assert.equal(interesting[0], 'shop.buy', 'shop.buy sempre em 1o lugar');
        assert.equal(interesting[1], 'auto.set', 'auto.set sempre antes da manutencao');
        const maintOnly = interesting.slice(2);
        maintOrders.add(maintOnly.join('>'));
        acc.controller.stop();
    }
    assert.ok(maintOrders.size >= 4, `ordem de manutencao deve variar entre rajadas, vieram apenas ${maintOrders.size} permutacoes`);

    // Ponto 5: micro-distracao (~7%) so em corpos comuns com >12s; Shiny e expiring nunca > 800ms
    const pace = createHumanPace({ enabled: true, rand: mulberry32(999) });
    let normalDistractions = 0;
    for (let i = 0; i < 400; i += 1) {
        const dNormal = pace.captureReaction({ shiny: false, expiring: false, remainingMs: 25_000 });
        assert.ok(dNormal >= 200 && dNormal <= 2_800, `reacao normal fora da faixa: ${dNormal}`);
        if (dNormal >= 1_400) normalDistractions += 1;

        const dShiny = pace.captureReaction({ shiny: true, expiring: false, remainingMs: 25_000 });
        assert.ok(dShiny <= 850, `Shiny nao deve sofrer micro-distracao: ${dShiny}ms`);

        const dExpiring = pace.captureReaction({ shiny: false, expiring: true, remainingMs: 25_000 });
        assert.ok(dExpiring <= 850, `corpo acabando nao deve sofrer micro-distracao: ${dExpiring}ms`);

        const dShort = pace.captureReaction({ shiny: false, expiring: false, remainingMs: 9_000 });
        assert.ok(dShort <= 1_750, `corpo com <=12s restantes nao deve sofrer micro-distracao longa: ${dShort}ms`);
    }
    assert.ok(normalDistractions >= 12 && normalDistractions <= 65, `taxa de micro-distracao (~7%) fora da faixa: ${normalDistractions}/400`);
});

test('Camada Macro 1: Sniper adaptativo desacelera em mercado parado e reseta ao achar oferta ou editar regra', (t) => {
    const pace = createHumanPace({ enabled: true, rand: mulberry32(1101) });
    const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const normal = Array.from({ length: 40 }, () => pace.sniperCycleMs(30_000, { idleRounds: 0 }));
    const slow = Array.from({ length: 40 }, () => pace.sniperCycleMs(30_000, { idleRounds: 4 }));
    const idle = Array.from({ length: 80 }, () => pace.sniperCycleMs(30_000, { idleRounds: 7 }));

    assert.ok(avg(slow) > avg(normal) * 1.25, `3..5 rodadas vazias deve desacelerar (${avg(slow).toFixed(0)} vs ${avg(normal).toFixed(0)})`);
    assert.ok(avg(idle) > avg(slow) * 1.2, `>=6 rodadas vazias deve desacelerar mais (${avg(idle).toFixed(0)} vs ${avg(slow).toFixed(0)})`);
    assert.ok(idle.every((d) => d <= 180_000), 'respeita teto maximo do sniper adaptativo');
    assert.ok(idle.some((d) => d <= 45_000), 'mantem chance ocasional (~8%) de checar mais cedo');

    // Integracao no gui-server: 8 rodadas vazias desaceleram e hit reseta
    const acc = attachHumanAccount(t, {
        seed: 1102,
        config: {
            sniperEnabled: true,
            sniperIntervalSec: 20,
            sniperRules: [{
                id: 'r1', kind: 'item', itemId: 70011, itemName: 'Item 1',
                currency: 'gold', maxPrice: 100, maxQty: 5, autoBuy: true, enabled: true,
            }],
        },
    });
    advance(t, 650_000, 100);
    const scans = acc.of('market.itens');
    assert.ok(scans.length >= 10, `esperava ao menos 10 rodadas de sniper, vieram ${scans.length}`);
    const scanGaps = [];
    for (let i = 1; i < scans.length; i += 1) scanGaps.push(scans[i]._at - scans[i - 1]._at);
    const avgEarly = avg(scanGaps.slice(0, 3));
    const avgLate = avg(scanGaps.slice(-4));
    assert.ok(avgLate > avgEarly * 1.35, `sniper parado deve desacelerar no controller (${avgEarly.toFixed(0)}ms -> ${avgLate.toFixed(0)}ms)`);

    // Editar regra reseta idleRounds e reinicia no ritmo normal
    acc.sent.length = 0;
    acc.controller.updateConfig({ sniperIntervalSec: 20, sniperRules: [{
        id: 'r1', kind: 'item', itemId: 70011, itemName: 'Item 1',
        currency: 'gold', maxPrice: 120, maxQty: 5, autoBuy: true, enabled: true,
    }] });
    advance(t, 80_000, 100);
    const afterEdit = acc.of('market.itens');
    assert.ok(afterEdit.length >= 3, 'editar regra reseta desaceleracao e volta ao ritmo normal');
    const avgAfterEdit = avg([afterEdit[1]._at - afterEdit[0]._at, afterEdit[2]._at - afterEdit[1]._at]);
    assert.ok(avgAfterEdit < avgLate, `intervalo apos edicao (${avgAfterEdit.toFixed(0)}ms) volta a ser menor que mercado parado (${avgLate.toFixed(0)}ms)`);
});

test('Camada Macro 2: respiro natural segura menus nao urgentes, mas NUNCA atrasa captura, Shiny, shop.buy, Torre ou clique manual', (t) => {
    let fakeNow = 1_800_000_000_000;
    const pace = createHumanPace({ enabled: true, rand: mulberry32(1201), now: () => fakeNow, accountKey: 'AshBreath' });

    // Nos primeiros 30 min nunca entra em respiro
    for (let m = 0; m < 30; m += 1) {
        fakeNow += 60_000;
        assert.equal(pace.isTakingBreath(), false, `respiro nao deve abrir aos ${m} min`);
    }
    // Ate 110 min encontra a janela de respiro (2-5 min escalado pela conta)
    let breathStart = null;
    for (let m = 30; m <= 115; m += 1) {
        fakeNow += 60_000;
        if (pace.isTakingBreath()) { breathStart = fakeNow; break; }
    }
    assert.ok(breathStart != null, 'deve abrir janela de respiro entre 45 e 90 min');
    const rem = pace.breathRemainingMs();
    assert.ok(rem >= 60_000 && rem <= 6 * 60_000, `duracao do respiro fora da faixa: ${rem}ms`);

    // Integracao no gui-server com humanPace injetado em estado de respiro ativo
    const startAt = 1_800_000_000_000;
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: startAt });
    const sharedPace = createHumanPace({ enabled: true, rand: mulberry32(1202), now: () => Date.now(), accountKey: 'MistyBreath' });
    const acc = attachHumanAccount(t, {
        seed: 1202,
        enableTimers: false,
        controllerOptions: { humanPace: sharedPace, towerChoiceWaitMs: 0 },
        config: {
            caidosEnabled: true,
            restockEnabled: true,
            targetBalls: 500,
            minBalls: 450,
            targetPotions: 0,
            targetRevives: 0,
            dailyPassEnabled: true,
            autoCraftShinyEgg: true,
            autoGymChallenge: true,
            sniperEnabled: true,
            sniperRules: [{ id: 'r1', kind: 'item', itemId: 70011, currency: 'gold', maxPrice: 100, maxQty: 5, autoBuy: true, enabled: true }],
        },
        estado: {
            balls: { 1: 500 },
            items: { 70017: 20 },
            passe: { ultimo: '2027-01-15', dia: 1 },
        },
    });
    advance(t, 12_000, 50);

    // Avanca o relogio ate entrar exatamente no respiro da conta
    let enteredBreath = false;
    for (let step = 0; step < 120; step += 1) {
        advance(t, 60_000, 2_000);
        if (sharedPace.isTakingBreath() && sharedPace.breathRemainingMs() > 30_000) {
            enteredBreath = true;
            break;
        }
    }
    assert.equal(enteredBreath, true, 'conta deve entrar em respiro natural');
    acc.sent.length = 0;

    // Dispara estado com manutencao (Passe + Ovo Shiny) + sobrevivencia (falta de bola -> shop.buy) + Shiny no campo + escolha da Torre
    const nowBreath = Date.now();
    acc.receive({
        t: 'estado',
        estado: {
            servidorAgora: nowBreath,
            balls: { 1: 10 },
            items: { 70017: 20 },
            passe: { ultimo: null, dia: 0 },
            torre: { andar: 5, alvo: 10, escolha: { tipo: 'comum', ate: nowBreath + 25_000, opcoes: ['dano', 'hp'] } },
        },
    });
    acc.receive({
        t: 'campo',
        ts: nowBreath,
        slug: 'h1',
        mobs: [{ s: 9, n: 'Mew', nv: 5, sh: true, x: true, xr: 25_000 }],
    });
    advance(t, 8_000, 20);

    // Durante o respiro: sobrevivencia, Shiny e Torre FUNCIONAM normalmente; manutencao e Ginasio ficam segurados!
    assert.ok(acc.of('ball.throw').some((f) => f.slot === 9), 'Shiny NUNCA e segurado pelo respiro');
    assert.ok(acc.of('shop.buy').length >= 1, 'shop.buy (sobrevivencia) NUNCA e segurado pelo respiro');
    assert.ok(acc.of('torre.escolher').length >= 1, 'torre.escolher NUNCA e segurado pelo respiro');
    assert.equal(acc.of('passe.resgatar').length, 0, 'Passe aguarda o fim do respiro');
    assert.equal(acc.of('ovoShiny.fabricar').length, 0, 'Ovo Shiny aguarda o fim do respiro');
    assert.equal(acc.of('ginasio.info').length, 0, 'Ginasio aguarda o fim do respiro');

    // Clique manual tambem sai na hora durante o respiro!
    acc.receive({ t: 'estado', estado: { servidorAgora: Date.now(), torre: null } });
    assert.equal(acc.controller.setHunt('h2'), true);
    assert.ok(acc.of('hunt.select').some((f) => f.slug === 'h2'), 'clique manual NUNCA espera o respiro');

    // Fim do respiro: manutencao volta a sair sozinha!
    const remMs = sharedPace.breathRemainingMs();
    advance(t, remMs + 45_000, 100); // os menus voltam escalonados, 5 a 25 s depois da pausa
    assert.ok(acc.of('passe.resgatar').length >= 1, 'Passe retoma automaticamente apos fim do respiro');
    assert.ok(acc.of('ovoShiny.fabricar').length >= 1, 'Ovo Shiny retoma automaticamente apos fim do respiro');
});

test('Camada Macro 3: sharedMenuPace separa menus entre 2 contas por 1.5s-4.1s sem bloquear conta unica nem capturas', (t) => {
    assert.equal(MENU_ACCOUNT_GAP_MS, 1_500);
    assert.equal(MENU_ACCOUNT_GAP_JITTER_MS, 2_600);
    assert.equal(typeof sharedMenuPace.request, 'function');

    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
    const menuPace = createActionPace({
        gapMs: MENU_ACCOUNT_GAP_MS,
        gapJitterMs: MENU_ACCOUNT_GAP_JITTER_MS,
        rand: mulberry32(1301),
        now: () => Date.now(),
    });

    // Conta unica nunca espera por si mesma
    const accSolo = Symbol('solo');
    const soloTimes = [];
    menuPace.request({ account: accSolo, key: 'k1', run: () => { soloTimes.push(Date.now()); return true; } });
    menuPace.request({ account: accSolo, key: 'k2', run: () => { soloTimes.push(Date.now()); return true; } });
    assert.equal(soloTimes.length, 2);
    assert.equal(soloTimes[1] - soloTimes[0], 0, 'conta unica nao espera no sharedMenuPace');

    // Duas contas no gui-server dividindo o mesmo menuPace
    const sharedMenu = createActionPace({
        gapMs: MENU_ACCOUNT_GAP_MS,
        gapJitterMs: MENU_ACCOUNT_GAP_JITTER_MS,
        rand: mulberry32(1302),
        now: () => Date.now(),
    });
    const accA = attachHumanAccount(t, {
        seed: 1303,
        enableTimers: false,
        nick: 'ContaA',
        controllerOptions: { menuPace: sharedMenu, actionGapMs: 700 },
        config: { dailyPassEnabled: true, caidosEnabled: true },
        estado: { passe: { ultimo: null, dia: 0 } },
    });
    const accB = attachHumanAccount(t, {
        seed: 1303, // mesmo seed de proposito para tentar coincidir sem o sharedMenuPace!
        enableTimers: false,
        nick: 'ContaB',
        controllerOptions: { menuPace: sharedMenu, actionGapMs: 700 },
        config: { dailyPassEnabled: true, caidosEnabled: true },
        estado: { passe: { ultimo: null, dia: 0 } },
    });

    // Captura em ContaB cai bem no instante do menu de ContaA e nao fica travada pelo menuPace
    advance(t, 15_000, 20);
    const passA = accA.of('passe.resgatar');
    const passB = accB.of('passe.resgatar');
    assert.equal(passA.length, 1);
    assert.equal(passB.length, 1);
    const crossGap = Math.abs(passB[0]._at - passA[0]._at);
    assert.ok(crossGap >= MENU_ACCOUNT_GAP_MS, `duas contas clicaram em menu muito perto: ${crossGap}ms`);

    // Captura de ContaB funciona independente de menuPace
    const tCatch = Date.now();
    accB.receive({ t: 'campo', ts: tCatch, slug: 'h1', mobs: [{ s: 5, n: 'Zubat', nv: 5, sh: true, x: true, xr: 25_000 }] });
    advance(t, 1_500, 20);
    assert.equal(accB.of('ball.throw').length, 1, 'captura nao e bloqueada por menuPace');
});

test('Camada Macro 4: cadencia estavel por conta (accountKey/setAccountKey) consistente entre reinicios', () => {
    let now = 1_800_000_000_000;
    const p1a = createHumanPace({ enabled: true, rand: mulberry32(1), now: () => now, accountKey: 'GakeMain' });
    const p1b = createHumanPace({ enabled: true, rand: mulberry32(999), now: () => now, accountKey: 'gakemain' });
    const p2 = createHumanPace({ enabled: true, rand: mulberry32(2), now: () => now, accountKey: 'AltFarmer2' });
    const p3 = createHumanPace({ enabled: true, rand: mulberry32(3), now: () => now, accountKey: 'AltFarmer3' });

    assert.equal(p1a.tempoAnchor(), p1b.tempoAnchor(), 'mesma conta deve manter mesma ancora entre reinicios');
    assert.ok(p1a.tempoAnchor() >= 0.91 && p1a.tempoAnchor() <= 1.17, `ancora fora de [0.91, 1.17]: ${p1a.tempoAnchor()}`);
    assert.ok(new Set([p1a.tempoAnchor(), p2.tempoAnchor(), p3.tempoAnchor()]).size === 3, 'contas distintas tem ancoras proprias');

    // setAccountKey atualiza ancora quando o nick chega no welcome
    const pLate = createHumanPace({ enabled: true, rand: mulberry32(55), now: () => now });
    pLate.setAccountKey('AltFarmer2');
    assert.equal(pLate.tempoAnchor(), p2.tempoAnchor());

    // Deriva Ornstein-Uhlenbeck oscila ao redor da ancora da propria conta
    const slowPace = createHumanPace({ enabled: true, rand: mulberry32(77), now: () => now, accountKey: 'SlowProfileTest' });
    const samples = [];
    for (let i = 0; i < 60; i += 1) {
        now += 120_000;
        samples.push(slowPace.tempo());
    }
    const avgTempo = samples.reduce((a, b) => a + b, 0) / samples.length;
    assert.ok(Math.abs(avgTempo - slowPace.tempoAnchor()) < 0.08, `deriva deve orbitar ancora (${avgTempo.toFixed(3)} vs ${slowPace.tempoAnchor()})`);
});

test('Camada Macro 5: teto silencioso de rotina (~8/60s -> amortecedor 2.5s-6.5s) e intervalo minimo 90-180s entre trocas automaticas de hunt', (t) => {
    // Parte A: teto brando de rotina (8 acoes de manutencao em 60s -> 9a sofre amortecedor >= 2.5s; shop.buy nao!)
    const acc = attachHumanAccount(t, {
        seed: 1501,
        config: {
            restockEnabled: false,
            trainerEnabled: true,
            trainerUseHouses: true,
            trainerUseExpShare: false,
            trainerQueue: Array.from({ length: 10 }, (_, idx) => ({
                pokemonId: 10 + idx,
                name: `Pk${idx}`,
                speciesId: 133,
                targetLevel: 100,
            })),
        },
        controllerOptions: { actionGapMs: 700 },
        estado: {
            casa: { lista: [{ id: 10, rar: 'mitica', emUso: true, postos: Array(10).fill(null) }] },
            automation: { pokemonTravado: Array.from({ length: 10 }, (_, idx) => 10 + idx) },
            pokemons: [
                { id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100, nome: 'Carry' },
                ...Array.from({ length: 10 }, (_, idx) => ({
                    id: 10 + idx, speciesId: 133, level: 20, slot: null, hp: 100, maxHp: 100, nome: `Pk${idx}`,
                })),
            ],
        },
    });
    advance(t, 50_000, 25);
    const placements = acc.of('xpshare.escolher');
    assert.ok(placements.length >= 10, `esperava 10 xpshare.escolher, vieram ${placements.length}`);
    // As 8 primeiras sao na mesma tela (~700-1540ms); a 9a e a 10a batem no teto brando (>= 2.5s)
    const gap9 = placements[8]._at - placements[7]._at;
    const gap10 = placements[9]._at - placements[8]._at;
    assert.ok(gap9 >= 2_500, `9a acao de rotina deve receber amortecedor >= 2.5s: ${gap9}ms`);
    assert.ok(gap10 >= 2_500, `10a acao de rotina deve receber amortecedor >= 2.5s: ${gap10}ms`);

    // Parte B: intervalo minimo (90s-180s) entre trocas automaticas de hunt de rotina (excluindo shinybuff e manual)
    acc.sent.length = 0;
    acc.controller.updateConfig({
        trainerEnabled: false,
        farmObjective: 'pokedex',
        shinyBuffHuntEnabled: true,
        shinyBuffHuntSlug: 'h3',
    });
    acc.receive({ t: 'estado', estado: { servidorAgora: Date.now(), huntSlug: 'h1', pokedex: { 41: { c: 1 } } } });
    advance(t, 10_000, 50);
    const firstSwap = acc.of('hunt.select').filter((f) => f.slug === 'h2');
    assert.equal(firstSwap.length, 1, '1a troca automatica de rotina sai apos leitura natural');

    // Completa h2 imediatamente (captura Pikachu #25): 2a troca para h3 aguarda >= 90s!
    const afterFirstAt = firstSwap[0]._at;
    acc.receive({ t: 'estado', estado: { servidorAgora: Date.now(), huntSlug: 'h2', pokedex: { 41: { c: 1 }, 25: { c: 1 } } } });
    advance(t, 60_000, 100);
    assert.equal(acc.of('hunt.select').filter((f) => f.slug === 'h3').length, 0, 'nao pode pular de mapa novamente antes de 90s');

    // Avanca ate 195s -> 2a troca sai naturalmente
    advance(t, 140_000, 100);
    const secondSwap = acc.of('hunt.select').filter((f) => f.slug === 'h3');
    assert.equal(secondSwap.length, 1, '2a troca sai apos intervalo minimo natural');
    const swapGap = secondSwap[0]._at - afterFirstAt;
    assert.ok(swapGap >= 90_000, `intervalo entre trocas automaticas de rotina muito curto: ${swapGap}ms`);

    // Shiny buff e setHunt manual NAO sao bloqueados pelo cooldown de 90-180s!
    acc.sent.length = 0;
    assert.equal(acc.controller.setHunt('h1'), true);
    assert.equal(acc.of('hunt.select').length, 1, 'setHunt manual ignora intervalo de rotina');
});

test('Ponto 7: modulos DOM (team-season e daily-pass) aplicam jitter natural com CONFIG.delays.uiMaxMs > 0', async () => {
    // team-season: timeout de verificacao varia entre 1450..2150ms (nao fica 1600 fixo) quando uiMaxMs > 0
    const html = '<div id="time">'
        + '<div class="poke-linha ativo" data-id="a" title="FIRE · poder 50"><div class="pl-info"><span class="pl-nome">Charmander<span class="pl-lv">Nv 20</span></span></div><div class="mini-hp"><i style="width:100%"></i></div></div>'
        + '<div class="poke-linha" data-id="b" title="WATER · poder 30"><div class="pl-info"><span class="pl-nome">Squirtle<span class="pl-lv">Nv 15</span></span></div><div class="mini-hp"><i style="width:100%"></i></div></div>'
        + '</div>';
    const doc = new JSDOM(html).window.document;
    const pending = [];
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (cb, ms) => { pending.push({ cb, ms }); return 0; };
    try {
        const teamCtx = {
            CONFIG: {
                delays: { uiMaxMs: 400 },
                team: { mode: 'sazonal', checkIntervalMs: 4000, swapCooldownMs: 12000, failedSwapBackoffMs: 60000, unsafeBackoffMs: 180000, maxGapBelowHunt: 0, minTrainPower: 2, minTrainHpPercent: 75, rescueHpPercent: 55 },
            },
            state: { running: true, paused: false, modalLockOwner: null, lastTeamSwapAt: 0, teamSwapPotionSnap: null, failedSwapUntil: {}, unsafeTrainUntil: {}, stats: { teamSwaps: 0 }, lastActionNote: '' },
            consts: { VALID_TYPES: new Set(['FIRE', 'WATER', 'GRASS']), ESPERA_TROCA_ATIVO_MS: 3250 },
            randomDelay: (min, max) => Math.round((min + max) / 2 + 123),
            dom: {
                $: (sel) => doc.querySelector(sel),
                getDirectText: (el) => (el ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : ''),
                isVisible: () => true,
                isInSpecialArena: () => false,
                getActivePokemon: () => ({ name: 'Charmander', level: 20, hpPercent: 100, power: 50, types: ['FIRE'] }),
                getCurrentHunt: () => null,
                getTrainerHeaderInfo: () => ({ level: 30 }),
                getSeasonalDayType: () => 'WATER',
                readNativeSessionPanel: () => null,
            },
        };
        teamSeason.tick(teamCtx);
        assert.equal(pending.length, 1);
        assert.notEqual(pending[0].ms, 1600, 'com uiMaxMs > 0 timeout nao deve ser 1600ms fixo');
        assert.ok(pending[0].ms >= 1450 && pending[0].ms <= 2150);
        assert.ok(teamCtx.state.nextTeamSwapAt > teamCtx.state.lastTeamSwapAt + 12000, 'cooldown de rotina inclui folga natural');
    } finally {
        globalThis.setTimeout = realSetTimeout;
    }

    // daily-pass: rollover com uiMaxMs > 0 espalha passNext (nao fica +5000 fixo)
    const nextReset = Date.now() + 3 * 3600 * 1000;
    const saved = {};
    const resgatar = {
        disabled: false,
        click: () => {},
        textContent: ' 03:12:00 ',
        querySelector: () => ({ getAttribute: () => String(nextReset) }),
    };
    const passCtx = {
        CONFIG: { delays: { uiMaxMs: 400 }, dailyPass: { enabled: true, checkIntervalMs: 60000 } },
        state: { stats: { passClaims: 0 }, lastActionNote: '' },
        sleep: async () => {},
        randomDelay: (min, max) => Math.round((min + max) / 2),
        withModalLock: async (_label, fn) => fn(),
        keys: { passNext: 'k' },
        storage: { get: () => '0', set: (k, v) => { saved[k] = v; } },
        dom: {
            $: () => resgatar,
            getVisibleModal: () => null,
            closeActiveModal: async () => {},
            findMenuButtonByImg: () => ({ click: () => {} }),
            findClickableByText: () => null,
            waitFor: async (fn) => fn(),
            isInteractable: () => true,
            getTrainerHeaderInfo: () => ({ level: 20 }),
        },
    };
    await dailyPass.claim(passCtx, { force: false });
    assert.ok(Number(saved.k) >= nextReset + 18_000, `passNext deve incluir deslocamento natural: ${saved.k}`);
});

test('Invariantes estaticos: ZERO em-dash (U+2014) e ZERO escapes Unicode property em todos os arquivos tocados', () => {
    const unicodePropRe = new RegExp('\\\\[pP]\\{');
    const files = [
        'src/headless/human-timing.mjs',
        'src/headless/action-pace.mjs',
        'src/headless/gui-server.mjs',
        'src/headless/protocol-engine.mjs',
        'src/headless/boss-auto.mjs',
        'src/headless/gym-auto.mjs',
        'src/headless/tower-engine.mjs',
        'src/headless/trainer-sniper.mjs',
        'src/headless/cli-runner.mjs',
        'src/headless/auction.mjs',
        'src/headless/multi-daemon.mjs',
        'src/modules/team-season.js',
        'src/modules/hatchery.js',
        'src/modules/auto-evolve.js',
        'src/modules/prey.js',
        'src/modules/daily-pass.js',
        'src/modules/restock.js',
        'src/modules/boss-loot.js',
        'src/modules/capture.js',
        'src/modules/minigames.js',
        'src/modules/scheduler.js',
        'tests/human-timing.test.mjs',
        'tests/human-orchestration.test.mjs',
        'tests/human-curation.test.mjs',
    ];
    for (const rel of files) {
        const content = readFileSync(resolve(process.cwd(), rel), 'utf8');
        assert.equal(content.includes('\u2014'), false, `em-dash U+2014 encontrado em ${rel}`);
        assert.equal(unicodePropRe.test(content), false, `escape Unicode property encontrado em ${rel}`);
    }
});
