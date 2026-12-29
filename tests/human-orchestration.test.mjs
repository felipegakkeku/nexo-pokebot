// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Testes integrados de simulacao humana na orquestracao (gui-server, multi-daemon, scheduler e modulos DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { JSDOM } from 'jsdom';

import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';
import { startMultiAccountDaemon } from '../src/headless/multi-daemon.mjs';
import { getTopCatchWeekKey } from '../src/headless/protocol-engine.mjs';
import {
    MARKET_BUY_WAIT_MS,
    MARKET_CANCEL_GAP_MS,
    MARKET_QUERY_GAP_MS,
    TOP_CATCH_SWAP_WAIT_MS,
    TOWER_CHOICE_WAIT_MS,
} from '../src/headless/screen-rules.mjs';
import { createScheduler } from '../src/modules/scheduler.js';
import { miniGames } from '../src/modules/minigames.js';
import { processCaidos } from '../src/modules/capture.js';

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

/** Avanca os timers falsos em passos curtos para que timers encadeados e Date.now() avancem na ordem real. */
function advance(t, totalMs, stepMs = 10) {
    let remaining = Math.max(0, Math.round(totalMs));
    while (remaining > 0) {
        const step = Math.min(stepMs, remaining);
        t.mock.timers.tick(step);
        remaining -= step;
    }
}

/** Cria um controlador conectado via bridge com timers falsos e PRNG deterministico. */
function createHumanAccount(t, {
    seed = 42,
    startNow = 1_800_000_000_000,
    config = {},
    estado = {},
    welcomeExtra = {},
    controllerOptions = {},
    sendWelcome = true,
} = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: startNow });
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
        nick: 'AshHuman',
        level: 200,
        gold: 1_000_000,
        activeId: 1,
        noCentro: false,
        huntSlug: 'h1',
        servidorAgora: startNow,
        centroLivreEm: 0,
        balls: { 1: 500, 4: 50, 5: 10 },
        items: {},
        automation: {},
        pokemons: [{ id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 }],
        ...estado,
    };
    if (sendWelcome) {
        receive({
            t: 'welcome',
            hunts: [{ slug: 'h1', nome: 'H1', nivel: 10, area: 'kanto', especies: [{ pokeId: 41, nome: 'Zubat' }] }],
            ...welcomeExtra,
            estado: baseEstado,
        });
    }
    return {
        controller,
        sent,
        receive,
        baseEstado,
        of: (type) => sent.filter((f) => f.t === type),
        logs: () => controller.getSnapshot({ lite: true }).logs.map((l) => l.text),
    };
}

test('captura humanizada: nao sai em 0ms, Shiny reage mais rapido e corpo que sumiu nao gasta bola', (t) => {
    const acc = createHumanAccount(t, { seed: 101, config: { caidosEnabled: true } });
    advance(t, 5_000); // drena boot inicial
    acc.sent.length = 0;

    // 1) Corpo comum cai: NAO sai em 0ms nem em 150ms, sai apos reacao humana (>200ms)
    const normalAt = Date.now();
    acc.receive({ t: 'campo', ts: normalAt, slug: 'h1', mobs: [{ s: 1, n: 'Zubat', nv: 5, x: true, xr: 25_000 }] });
    assert.equal(acc.of('ball.throw').length, 0, 'captura comum nao pode sair em 0ms');
    advance(t, 150);
    assert.equal(acc.of('ball.throw').length, 0, 'captura comum nao pode sair em 150ms');
    advance(t, 2_000);
    assert.equal(acc.of('ball.throw').length, 1);
    const normalDelay = acc.of('ball.throw')[0]._at - normalAt;
    assert.ok(normalDelay >= 200 && normalDelay <= 1_800, `reacao comum fora da faixa esperada: ${normalDelay}ms`);

    // 2) Corpo some antes do timer disparar: nao joga bola e libera o slot depois
    acc.sent.length = 0;
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [1] });
    advance(t, 2_000);
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', mobs: [{ s: 2, n: 'Zubat', nv: 5, x: true, xr: 25_000 }] });
    assert.equal(acc.of('ball.throw').length, 0);
    advance(t, 100);
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [2] });
    advance(t, 2_500);
    assert.equal(acc.of('ball.throw').length, 0, 'corpo que sumiu antes da reacao nao deve receber bola');

    // Mesmo slot 2 pode ser capturado se outro mob cair ali depois
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', mobs: [{ s: 2, n: 'Zubat', nv: 5, x: true, xr: 25_000 }] });
    advance(t, 2_500);
    assert.equal(acc.of('ball.throw').length, 1, 'slot limpo volta a aceitar captura');

    // 3) Shiny reage mais rapido que media comum e substitui corpo comum pendente
    acc.sent.length = 0;
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [2] });
    advance(t, 2_000);
    const shinySamples = [];
    const normalSamples = [];
    for (let i = 0; i < 6; i += 1) {
        const sNormal = 10 + i * 2;
        const t0 = Date.now();
        acc.receive({ t: 'campo', ts: t0, slug: 'h1', mobs: [{ s: sNormal, n: 'Zubat', nv: 5, x: true, xr: 25_000 }] });
        advance(t, 2_500);
        normalSamples.push(acc.of('ball.throw').at(-1)._at - t0);
        acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [sNormal] });
        advance(t, 2_000);

        const sShiny = sNormal + 1;
        const t1 = Date.now();
        acc.receive({ t: 'campo', ts: t1, slug: 'h1', mobs: [{ s: sShiny, n: 'Pikachu', nv: 5, sh: true, x: true, xr: 25_000 }] });
        advance(t, 2_500);
        shinySamples.push(acc.of('ball.throw').at(-1)._at - t1);
        acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [sShiny] });
        advance(t, 2_000);
    }
    const avgNormal = normalSamples.reduce((a, b) => a + b, 0) / normalSamples.length;
    const avgShiny = shinySamples.reduce((a, b) => a + b, 0) / shinySamples.length;
    assert.ok(avgShiny < avgNormal, `Shiny (${avgShiny.toFixed(0)}ms) deve reagir mais rapido que comum (${avgNormal.toFixed(0)}ms)`);

    // Preempcao: comum cai em slot 30, 80ms depois Shiny cai em slot 31 -> Shiny sai primeiro!
    acc.sent.length = 0;
    const tPreempt = Date.now();
    acc.receive({ t: 'campo', ts: tPreempt, slug: 'h1', mobs: [{ s: 30, n: 'Zubat', nv: 5, x: true, xr: 25_000 }] });
    advance(t, 80);
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', mobs: [{ s: 31, n: 'Mew', nv: 5, sh: true, x: true, xr: 25_000 }] });
    // Avanca ate a bola no Shiny sair e o servidor remover o corpo do Shiny do campo
    for (let step = 0; step < 250 && acc.of('ball.throw').length === 0; step += 1) advance(t, 10);
    assert.equal(acc.of('ball.throw').length, 1, 'Shiny deve disparar primeiro');
    assert.equal(acc.of('ball.throw')[0].slot, 31, 'Shiny deve tomar a frente do corpo comum pendente');
    acc.receive({ t: 'campo', ts: Date.now(), slug: 'h1', fora: [31] });
    advance(t, 5_000);
    const thrown = acc.of('ball.throw');
    assert.ok(thrown.length >= 2, 'ambos devem ser drenados com o Shiny primeiro');
    assert.equal(thrown[0].slot, 31, 'Shiny deve tomar a frente do corpo comum pendente');
    assert.equal(thrown[1].slot, 30, 'corpo comum sai depois pelo drain');
    assert.ok(thrown[1]._at - thrown[0]._at >= 800, 'drain entre corpos respeita intervalo natural');
});

test('Arena Mistica humanizada: reage com atraso natural quando ha folga e sai na hora com prazo apertado', (t) => {
    const acc = createHumanAccount(t, { seed: 202, config: { caidosEnabled: true } });
    advance(t, 5_000);
    acc.sent.length = 0;

    // Com folga de 15s: espera reacao natural (>250ms) e envia antes do prazo
    const t0 = Date.now();
    acc.receive({ t: 'estado', estado: { servidorAgora: t0, mistico: { caido: { prazo: t0 + 15_000 } } } });
    assert.equal(acc.of('mistico.bola').length, 0, 'bola mistica com folga nao sai em 0ms');
    advance(t, 150);
    assert.equal(acc.of('mistico.bola').length, 0);
    advance(t, 2_000);
    assert.equal(acc.of('mistico.bola').length, 1);
    const delay = acc.of('mistico.bola')[0]._at - t0;
    assert.ok(delay >= 250 && delay <= 2_000, `atraso mistico fora da faixa: ${delay}ms`);

    // Com prazo apertado (2.6s): nao atrasa alem do seguro, envia imediatamente
    acc.sent.length = 0;
    const t1 = Date.now();
    acc.receive({ t: 'estado', estado: { servidorAgora: t1, mistico: { caido: { prazo: t1 + 2_600 } } } });
    assert.equal(acc.of('mistico.bola').length, 1, 'prazo apertado envia imediatamente sem arriscar perda');
});

test('SPACED_ACTIONS: mesma tela vs troca de tela gera tempos distintos, prioriza shop.buy e emite logs do Treinador', (t) => {
    const acc = createHumanAccount(t, {
        seed: 303,
        config: {
            restockEnabled: true,
            targetBalls: 600,
            minBalls: 550,
            targetPotions: 100,
            minPotions: 50,
            targetRevives: 0,
            dailyPassEnabled: true,
            autoCraftShinyEgg: true,
            autoSacrificeRedeem: true,
        },
        estado: {
            balls: { 1: 10 },
            items: { 200: 5, 70017: 20 },
            passe: { ultimo: null, dia: 0 },
            automation: { sacrificio: { pts: 5000 } },
        },
    });

    // Startup stagger: nada em 0ms; apos tick de startup, primeira acao espacada ainda aguarda firstSpacedReaction
    assert.equal(acc.sent.length, 0, 'startup humanizado nao envia rajada no ms 0');
    advance(t, 20_000);

    const spacedTypes = new Set(['shop.buy', 'passe.resgatar', 'ovoShiny.fabricar', 'sacrificio.resgatar']);
    const spaced = acc.sent.filter((f) => spacedTypes.has(f.t));
    assert.ok(spaced.length >= 4, `esperava ao menos 4 acoes espacadas, vieram: ${spaced.map((f) => f.t).join(', ')}`);
    assert.equal(spaced[0].t, 'shop.buy', 'reposicao passa na frente');
    assert.equal(spaced[1].t, 'shop.buy', 'segunda compra sai na sequencia da mesma tela');

    const sameScreenGap = spaced[1]._at - spaced[0]._at;
    const crossScreenGap1 = spaced[2]._at - spaced[1]._at;
    const crossScreenGap2 = spaced[3]._at - spaced[2]._at;
    assert.ok(sameScreenGap >= 700, `mesma tela respeita piso de 700ms: ${sameScreenGap}ms`);
    assert.ok(crossScreenGap1 >= 1_470, `troca de tela exige pausa maior: ${crossScreenGap1}ms`);
    assert.ok(crossScreenGap2 >= 1_470, `segunda troca de tela exige pausa maior: ${crossScreenGap2}ms`);
    assert.ok(crossScreenGap1 > sameScreenGap, `troca de tela (${crossScreenGap1}ms) deve ser mais lenta que mesma tela (${sameScreenGap}ms)`);

    // Acao espacada do Treinador (xpshare.escolher) emite o log quando efetivamente enviada
    acc.sent.length = 0;
    acc.controller.updateConfig({
        restockEnabled: false,
        dailyPassEnabled: false,
        autoCraftShinyEgg: false,
        autoSacrificeRedeem: false,
        trainerEnabled: true,
        trainerUseHouses: true,
        trainerUseExpShare: false,
        trainerQueue: [{ pokemonId: 2, name: 'Eevee', speciesId: 133, targetLevel: 100 }],
    });
    acc.receive({
        t: 'estado',
        estado: {
            casa: { lista: [{ id: 10, rar: 'lendaria', emUso: true, postos: [null] }] },
            automation: { pokemonTravado: [2] },
            pokemons: [
                { id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100, nome: 'Carry' },
                { id: 2, speciesId: 133, level: 20, slot: null, hp: 100, maxHp: 100, nome: 'Eevee' },
            ],
        },
    });
    assert.equal(acc.of('xpshare.escolher').length, 0, 'xpshare.escolher entra na fila espacada');
    advance(t, 5_000);
    assert.equal(acc.of('xpshare.escolher').length, 1);
    assert.ok(acc.logs().some((txt) => /Eevee/i.test(txt)), 'log do Treinador emitido quando a acao espacada sai');
});

test('Sniper e Mercado: buscas, compras e cancelamentos variam acima dos pisos sem tempos identicos', (t) => {
    const rules = [1, 2, 3, 4].map((i) => ({
        id: `r${i}`,
        kind: 'item',
        itemId: 70010 + i,
        itemName: `Item ${i}`,
        currency: 'gold',
        maxPrice: 100,
        maxQty: 5,
        autoBuy: true,
        enabled: true,
    }));
    const acc = createHumanAccount(t, {
        seed: 404,
        config: { sniperEnabled: true, sniperRules: rules },
    });
    advance(t, 12_000, 25); // drena startup stagger (sniper faz primeira consulta market.itens)
    acc.sent.length = 0;

    // 1) Resumo dispara 4 buscas market.item: cada gap >= MARKET_QUERY_GAP_MS e variado
    acc.receive({
        t: 'market',
        aba: 'itens',
        resumo: Object.fromEntries([1, 2, 3, 4].map((n) => [70010 + n, { anuncios: 1, minGold: 50 }])),
    });
    advance(t, 45_000, 25);
    const queries = acc.of('market.item');
    assert.equal(queries.length, 4);
    const queryGaps = [];
    for (let i = 1; i < queries.length; i += 1) {
        const g = queries[i]._at - queries[i - 1]._at;
        queryGaps.push(g);
        assert.ok(g >= MARKET_QUERY_GAP_MS, `consulta abaixo do piso de 5s: ${g}ms`);
    }
    assert.ok(new Set(queryGaps).size >= 2, `intervalos de consulta devem variar: ${queryGaps.join(', ')}`);

    // 2) Compras do Sniper: cada compra aguarda >= MARKET_BUY_WAIT_MS e varia entre ofertas
    const buyWaits = [];
    for (let i = 1; i <= 3; i += 1) {
        const offeredAt = Date.now();
        acc.receive({
            t: 'market',
            aba: 'item',
            itemId: 70010 + i,
            moeda: 'gold',
            linhas: [{ id: `lot-${i}`, vendedorId: 9, preco: 50, qtd: 1 }],
        });
        assert.equal(acc.of('market.comprar').length, i - 1, 'compra nao sai em 0ms');
        advance(t, 6_000);
        assert.equal(acc.of('market.comprar').length, i);
        const wait = acc.of('market.comprar')[i - 1]._at - offeredAt;
        assert.ok(wait >= MARKET_BUY_WAIT_MS, `compra abaixo do piso de 2s: ${wait}ms`);
        buyWaits.push(wait);
    }
    assert.ok(new Set(buyWaits).size >= 2, `tempos de compra devem variar: ${buyWaits.join(', ')}`);

    // 3) Cancelamento em lote: intervalos >= MARKET_CANCEL_GAP_MS e variados
    acc.sent.length = 0;
    assert.equal(acc.controller.triggerAction('market-cancel-batch', { ids: [101, 102, 103, 104] }), true);
    advance(t, 20_000);
    const cancels = acc.of('market.cancelar');
    assert.equal(cancels.length, 4);
    const cancelGaps = [];
    for (let i = 1; i < cancels.length; i += 1) {
        const g = cancels[i]._at - cancels[i - 1]._at;
        cancelGaps.push(g);
        assert.ok(g >= MARKET_CANCEL_GAP_MS, `cancelamento abaixo do piso de 1.5s: ${g}ms`);
    }
    assert.ok(new Set(cancelGaps).size >= 2, `intervalos de cancelamento devem variar: ${cancelGaps.join(', ')}`);
});

test('Top Catch e Torre: esperas variam acima dos pisos, Torre respeita prazo e setHunt manual nao sofre atraso artificial', (t) => {
    const startNow = 1_800_000_000_000;
    const week = getTopCatchWeekKey(startNow);
    const hunts = [
        { slug: 'hunt-a', nome: 'Hunt A', area: 'kanto', nivel: 10, especies: [{ pokeId: 10, nome: 'Caterpie' }] },
        { slug: 'hunt-b', nome: 'Hunt B', area: 'kanto', nivel: 12, especies: [{ pokeId: 13, nome: 'Weedle' }] },
        { slug: 'hunt-c', nome: 'Hunt C', area: 'kanto', nivel: 14, especies: [{ pokeId: 16, nome: 'Pidgey' }] },
    ];
    const acc = createHumanAccount(t, {
        seed: 505,
        startNow,
        config: { farmObjective: 'topcatch', farmObjectiveFocus: 'fast', caidosEnabled: true, autoTowerEnabled: true, autoTowerChoice: true },
        welcomeExtra: { hunts },
        estado: {
            huntSlug: 'hunt-a',
            topCatch: { s: week, ini: true, n: 0 },
            dexCapturados: [],
        },
    });
    advance(t, 10_000, 25);
    acc.receive({ t: 'topCatch', s: week, ini: true, e: [], n: 0 });
    advance(t, 2_000);
    acc.sent.length = 0;

    // 1) Top Catch: duas capturas novas consecutivas geram tempos de troca distintos e sempre > TOP_CATCH_SWAP_WAIT_MS
    const catch1At = Date.now();
    acc.receive({ t: 'batalha', eventos: [{ k: 'capturado', pokemon: { speciesId: 10, nome: 'Caterpie', level: 10 } }] });
    advance(t, TOP_CATCH_SWAP_WAIT_MS);
    assert.equal(acc.of('hunt.select').length, 0, 'troca Top Catch nao sai exatamente nos 5.000ms');
    advance(t, 10_000);
    assert.equal(acc.of('hunt.select').length, 1);
    const swap1Ms = acc.of('hunt.select')[0]._at - catch1At;
    assert.ok(swap1Ms > TOP_CATCH_SWAP_WAIT_MS, `troca 1 deve passar dos 5s: ${swap1Ms}ms`);

    // Confirma ida para hunt-b e captura Weedle
    acc.receive({ t: 'estado', estado: { huntSlug: 'hunt-b', servidorAgora: Date.now() } });
    advance(t, 4_000);
    acc.sent.length = 0;
    const catch2At = Date.now();
    acc.receive({ t: 'batalha', eventos: [{ k: 'capturado', pokemon: { speciesId: 13, nome: 'Weedle', level: 12 } }] });
    advance(t, 15_000);
    assert.equal(acc.of('hunt.select').length, 1);
    const swap2Ms = acc.of('hunt.select')[0]._at - catch2At;
    assert.ok(swap2Ms > TOP_CATCH_SWAP_WAIT_MS, `troca 2 deve passar dos 5s: ${swap2Ms}ms`);
    assert.notEqual(swap1Ms, swap2Ms, `tempos de troca Top Catch devem variar: ${swap1Ms}ms vs ${swap2Ms}ms`);

    // Troca MANUAL com combate livre sai na hora (0ms), sem hesitacao automatica
    acc.receive({ t: 'estado', estado: { huntSlug: 'hunt-c', servidorAgora: Date.now(), centroLivreEm: 0 } });
    advance(t, 4_000);
    acc.sent.length = 0;
    assert.equal(acc.controller.setHunt('hunt-a'), true);
    assert.equal(acc.of('hunt.select').length, 1, 'clique manual setHunt responde na hora');

    // 2) Torre: escolha varia entre andares, passa do piso de 3s e respeita prazo apertado
    acc.sent.length = 0;
    const now1 = Date.now();
    acc.receive({ t: 'estado', estado: { servidorAgora: now1, torre: { andar: 1, alvo: 10 } } });
    acc.receive({ t: 'batalha', eventos: [{ k: 'torreLimpo', andar: 1, escolha: { tipo: 'comum', ate: now1 + 25_000 } }] });
    advance(t, TOWER_CHOICE_WAIT_MS);
    assert.equal(acc.of('torre.escolher').length, 0, 'Torre nao escolhe exatamente nos 3.000ms');
    advance(t, 8_000);
    assert.equal(acc.of('torre.escolher').length, 1);
    const floor1Ms = acc.of('torre.escolher')[0]._at - now1;
    assert.ok(floor1Ms > TOWER_CHOICE_WAIT_MS, `andar 1 deve esperar > 3s: ${floor1Ms}ms`);

    // Andar 5 (chefe) com prazo folgado: tambem > 3s e tempo distinto
    acc.sent.length = 0;
    const now2 = Date.now();
    acc.receive({ t: 'estado', estado: { servidorAgora: now2, torre: { andar: 5, alvo: 10 } } });
    acc.receive({ t: 'batalha', eventos: [{ k: 'torreLimpo', andar: 5, escolha: { tipo: 'chefe', ate: now2 + 30_000 } }] });
    advance(t, 12_000);
    assert.equal(acc.of('torre.escolher').length, 1);
    const floor5Ms = acc.of('torre.escolher')[0]._at - now2;
    assert.ok(floor5Ms > TOWER_CHOICE_WAIT_MS, `chefe deve esperar > 3s: ${floor5Ms}ms`);
    assert.notEqual(floor1Ms, floor5Ms, `andares diferentes devem ter tempos distintos: ${floor1Ms}ms vs ${floor5Ms}ms`);

    // Andar 6 com prazo curto (5s): escolhe ANTES do prazo vencer!
    acc.sent.length = 0;
    const now3 = Date.now();
    const tightDeadline = now3 + 5_000;
    acc.receive({ t: 'estado', estado: { servidorAgora: now3, torre: { andar: 6, alvo: 10 } } });
    acc.receive({ t: 'batalha', eventos: [{ k: 'torreLimpo', andar: 6, escolha: { tipo: 'comum', ate: tightDeadline } }] });
    advance(t, 4_800);
    assert.equal(acc.of('torre.escolher').length, 1, 'escolha com prazo curto deve sair antes de vencer');
    assert.ok(acc.of('torre.escolher')[0]._at < tightDeadline, 'escolha deve ocorrer antes do prazo limite');
});

test('Startup pos-welcome: nao dispara rajada em 0ms, espalha requisicoes e cancela em pause/stop', (t) => {
    const startNow = 1_800_000_000_000;
    const week = getTopCatchWeekKey(startNow);
    const acc = createHumanAccount(t, {
        seed: 606,
        startNow,
        config: {
            sniperEnabled: true,
            sniperRules: [{ id: 'r1', kind: 'item', itemId: 70011, currency: 'gold', maxPrice: 100, maxQty: 1, autoBuy: false, enabled: true }],
            dailyPassEnabled: true,
            farmObjective: 'topcatch',
        },
        welcomeExtra: { torre: { ligada: true } },
        estado: {
            passe: { ultimo: null, dia: 0 },
            topCatch: { s: week, ini: true, n: 0 },
        },
    });

    // Em 0ms apos welcome: zero rajada simultanea!
    assert.equal(acc.sent.length, 0, `nao deve disparar comandos no ms 0: ${acc.sent.map((f) => f.t).join(', ')}`);
    advance(t, 500);
    assert.equal(acc.sent.length, 0, 'ainda na janela inicial de aquecimento');

    advance(t, 12_000, 25);
    const types = new Set(acc.sent.map((f) => f.t));
    assert.ok(types.has('torre.info'), 'torre.info enviado apos stagger');
    assert.ok(types.has('topcatch.pedir'), 'topcatch.pedir enviado apos stagger');
    assert.ok(types.has('market.itens'), 'sniper enviado apos stagger');
    assert.ok(types.has('passe.resgatar'), 'tick inicial executado apos stagger');

    const distinctTimes = new Set(acc.sent.map((f) => f._at));
    assert.ok(distinctTimes.size >= 3, `requisicoes de startup devem se espalhar no tempo: ${[...distinctTimes].map((x) => x - startNow).join(', ')}`);

    // Pause logo apos um novo welcome cancela todos os timers de boot pendentes
    acc.sent.length = 0;
    acc.receive({
        t: 'welcome',
        torre: { ligada: true },
        hunts: [{ slug: 'h1', nome: 'H1', nivel: 10, area: 'kanto' }],
        estado: { ...acc.baseEstado, passe: { ultimo: null, dia: 0 }, topCatch: { s: week, ini: true, n: 0 } },
    });
    assert.equal(acc.sent.length, 0);
    acc.controller.pause({ byUser: true });
    advance(t, 15_000, 25);
    assert.equal(acc.sent.length, 0, 'pause deve cancelar todos os timers pendentes de startup');
});

test('scheduler.js com jitterRatio=0.22: varia periodos sem sobreposicao e respeita piso', async () => {
    let now = 10_000;
    const rand = mulberry32(707);
    const s = createScheduler({ now: () => now, jitterRatio: 0.22, rand, onError: () => {} });

    const runTimes = [];
    let releaseSlow = null;
    let slowRuns = 0;
    let slowInFlight = null;
    s.add({ id: 'fast', everyMs: 1_000, run: () => { runTimes.push(now); } });
    s.add({
        id: 'slow',
        everyMs: 200,
        run: () => {
            slowRuns += 1;
            return new Promise((resolveDone) => { releaseSlow = resolveDone; });
        },
    });

    // Avanca passo a passo liberando microtasks entre ticks sem travar na promessa da tarefa lenta
    for (let i = 0; i < 800; i += 1) {
        now += 10;
        const pendingTick = s.tick();
        if (releaseSlow && !slowInFlight) {
            slowInFlight = pendingTick;
        }
        await Promise.resolve();
        await Promise.resolve();
        if (releaseSlow && i === 300) {
            const done = releaseSlow;
            releaseSlow = null;
            done();
            await slowInFlight;
            slowInFlight = null;
        }
    }
    if (releaseSlow) {
        releaseSlow();
        await slowInFlight;
    }
    s.dispose();

    assert.ok(runTimes.length >= 6, `esperava ao menos 6 execucoes, teve ${runTimes.length}`);
    const deltas = [];
    for (let i = 1; i < runTimes.length; i += 1) {
        const d = runTimes[i] - runTimes[i - 1];
        deltas.push(d);
        assert.ok(d >= 780 && d <= 1_230, `periodo jittered fora da faixa esperada: ${d}ms`);
    }
    assert.ok(new Set(deltas).size >= 3, `periodos devem variar com jitterRatio=0.22: ${deltas.join(', ')}`);
    assert.equal(slowRuns, 2, 'tarefa lenta nao pode sobrepor enquanto pendente e roda de novo apos concluir');
});

test('userscript DOM: minigames aguarda leitura com uiMaxMs > 0 e cancela em dispose; capture adiciona variancia com clickMaxMs > 0', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
    const dom = new JSDOM(
        '<div id="mg-tela" data-fase="palpites" data-estagio="1"><div id="mg-barra" data-sig="r1|a"></div>' +
        '<div class="mg-pistas"><div class="mg-tipo-sel FIRE"></div></div>' +
        '<form id="f"><input id="mg-input"><button id="mg-enviar">Enviar</button></form></div>'
    );
    const RealEvent = globalThis.Event;
    globalThis.Event = dom.window.Event;
    t.after(() => { globalThis.Event = RealEvent; });

    let sends = 0;
    dom.window.document.getElementById('mg-enviar').click = () => { sends += 1; };
    const ctx = {
        CONFIG: {
            minigame: { enabled: true, autoGuess: true, autoGuessMaxCandidates: 3, checkIntervalMs: 1200 },
            delays: { uiMinMs: 260, uiMaxMs: 620 },
        },
        state: {
            running: true,
            paused: false,
            dexCatalog: [
                { id: 4, name: 'Charmander', cleanName: 'charmander', types: ['FIRE'], region: 'kanto' },
                { id: 5, name: 'Charmeleon', cleanName: 'charmeleon', types: ['FIRE'], region: 'kanto' },
            ],
            miniGameMatches: [],
            currentMiniGameRoundId: '',
            roundTriedNames: new Set(),
            lastGuessedStageKey: '',
            lastActionNote: '',
        },
        consts: { VALID_TYPES: new Set(['FIRE']), TYPE_ALIASES: { fire: 'FIRE' } },
        randomDelay: () => 900,
        hud: { renderQuizCandidates: () => {} },
        dom: { $: (sel) => dom.window.document.querySelector(sel), isVisible: () => true, isInteractable: () => true },
    };

    miniGames.tick(ctx);
    assert.equal(sends, 0, 'com uiMaxMs > 0, autoGuess nao submete em 0ms');
    t.mock.timers.tick(500);
    assert.equal(sends, 0);
    t.mock.timers.tick(450);
    assert.equal(sends, 1, 'submete apos o tempo de leitura/digitacao');

    // Novo estagio + dispose antes de vencer -> cancela envio
    dom.window.document.getElementById('mg-tela').setAttribute('data-estagio', '2');
    miniGames.tick(ctx);
    assert.equal(sends, 1);
    miniGames.dispose(ctx);
    t.mock.timers.tick(2_000);
    assert.equal(sends, 1, 'dispose cancela chute pendente');

    // capture.js: com clickMaxMs > 0, aplica extraSpacing alem de minThrowIntervalMs
    const prevWin = globalThis.window;
    globalThis.window = { requestAnimationFrame: (fn) => fn() };
    t.after(() => { globalThis.window = prevWin; });
    const btn = { className: 'caido', dataset: {}, textContent: 'Rattata Nv 5', clicks: 0, click() { this.clicks += 1; }, querySelector: () => null };
    const capCtx = {
        CONFIG: {
            caidos: { enabled: true, smartBallSelect: false, buttonSelector: 'button.caido', minThrowIntervalMs: 1200, retryAfterMs: 4500 },
            shinyGuard: { enabled: true, soundAlert: false },
            restock: { enabled: false },
            delays: { clickMinMs: 110, clickMaxMs: 320 },
        },
        state: {
            running: true,
            paused: false,
            modalLockOwner: null,
            throwPending: false,
            lastThrowAt: Date.now() - 200,
            shinyAlertActive: false,
            shinyNotifiedSlots: new Set(),
            stats: { shiniesSpotted: 0, caidosClicked: 0 },
        },
        randomDelay: (lo, hi) => (lo === 0 && hi === 420 ? 300 : 200),
        playBeep: () => {},
        updateHud: () => {},
        dom: {
            $: () => null,
            isInteractable: () => true,
            getInventorySnapshot: () => ({ balls: [10], totalBalls: 10 }),
            getCurrentHunt: () => ({ targetLevel: 5 }),
        },
    };
    processCaidos(capCtx, { querySelectorAll: () => [btn] });
    // baseWait = (1200 + 300) - 200 = 1300; jitter = 200 -> dispara em 1500ms
    t.mock.timers.tick(1_400);
    assert.equal(btn.clicks, 0, 'respeita extraSpacing de captura no DOM');
    t.mock.timers.tick(150);
    assert.equal(btn.clicks, 1);
});

test('multi-daemon: escalona boot das contas 2..4 e cancela timers pendentes em close()', async (t) => {
    const pace = createHumanPace({ enabled: true, rand: mulberry32(808) });
    assert.equal(pace.accountBootOffset(0), 0);
    const o1 = pace.accountBootOffset(1);
    const o2 = pace.accountBootOffset(2);
    const o3 = pace.accountBootOffset(3);
    assert.ok(o1 >= 2_400 && o1 <= 5_800, `offset conta 2 fora da faixa: ${o1}`);
    assert.ok(o2 > o1 && o3 > o2, `offsets devem ser crescentes: ${o1}, ${o2}, ${o3}`);

    const tmpRoot = mkdtempSync(join(tmpdir(), 'nexo-boot-stagger-'));
    t.after(() => {
        try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    });
    const fakeToken = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ nick: 'Bot', exp: Date.now() + 3_600_000 })).toString('base64url')}.sig`;
    writeFileSync(join(tmpRoot, '.pokebot-session.json'), JSON.stringify({ nick: 'Acc1', token: fakeToken }), 'utf8');
    const acc2Dir = join(tmpRoot, '.pokebot-accounts', '2');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(acc2Dir, { recursive: true });
    writeFileSync(join(acc2Dir, '.pokebot-session.json'), JSON.stringify({ nick: 'Acc2', token: fakeToken }), 'utf8');

    const daemon = await startMultiAccountDaemon({
        rootDir: tmpRoot,
        accountIds: [1, 2],
        port: 0,
        autoStart: true,
        staggerBoot: true,
        rand: mulberry32(808),
        disableBrowserProfileSync: true,
        headlessHuntGuide: null,
        log: () => {},
    });
    t.after(() => daemon.close());

    const st1 = daemon.accounts.get(1).instance.controller.getSnapshot({ lite: true, includeHunts: false, advisorLists: false, includeCatalogs: false }).status;
    const st2 = daemon.accounts.get(2).instance.controller.getSnapshot({ lite: true, includeHunts: false, advisorLists: false, includeCatalogs: false }).status;
    assert.notEqual(st1, 'disconnected', 'conta 1 inicia imediatamente no boot');
    assert.equal(st2, 'disconnected', 'conta 2 aguarda o escalonamento de boot');
    await daemon.close();
});

test('invariantes: nenhum arquivo modificado ou criado contem em-dash (U+2014) ou escape de propriedade Unicode', () => {
    const ownedFiles = [
        'src/headless/gui-server.mjs',
        'src/headless/cli-runner.mjs',
        'src/headless/multi-daemon.mjs',
        'src/electron/main.mjs',
        'src/modules/scheduler.js',
        'src/10-utils.js',
        'src/00-core.js',
        'src/89-runtime.js',
        'src/modules/capture.js',
        'src/modules/minigames.js',
        'tests/human-orchestration.test.mjs',
    ];
    const unicodePropRe = new RegExp('\\\\[pP]\\{');
    for (const rel of ownedFiles) {
        const content = readFileSync(resolve(process.cwd(), rel), 'utf8');
        assert.equal(content.includes('\u2014'), false, `${rel} contem travessao U+2014`);
        assert.equal(unicodePropRe.test(content), false, `${rel} contem escape de propriedade Unicode`);
    }
});

test('Torre: consulta forçada na entrada pede o ranking uma vez e não repete torre.info', (t) => {
    const acc = createHumanAccount(t, { seed: 1, welcomeExtra: { torreLigada: true, torre: { ligada: true } } });
    advance(t, 300_000, 50);
    assert.ok(acc.of('torre.info').length <= 2, `torre.info repetido: ${acc.of('torre.info').length}`);
    assert.equal(acc.sent.filter((f) => f.t === 'ranking.pedir' && f.aba === 'torre').length, 1);
});

test('Treinador: respiro no meio da troca não prende a conta no Centro', (t) => {
    let breathUntil = 0;
    const base = createHumanPace({ enabled: true, rand: mulberry32(5), now: () => Date.now() });
    const humanPace = {
        ...base,
        isTakingBreath: () => Date.now() < breathUntil,
        breathRemainingMs: () => Math.max(0, breathUntil - Date.now()),
    };
    const pk = (id, level, slot) => ({ id, speciesId: 1, nome: `P${id}`, level, slot, hp: 100, maxHp: 100 });
    const pokemons = [pk(1, 5000, 0), pk(10, 600, 1), pk(11, 600, 2), pk(12, 600, 3), pk(13, 600, 4), pk(20, 60, null)];
    const automation = { pokemonTravado: [10, 20] };
    const acc = createHumanAccount(t, {
        estado: { pokemons, automation },
        config: {
            trainerEnabled: true,
            trainerUseTeamSlots: true,
            trainerQueue: [10, 11, 12, 13, 20].map((id) => ({ pokemonId: id, targetLevel: 500 })),
        },
        controllerOptions: { humanPace },
    });
    let seen = 0;
    let noCentro = false;
    let centerAt = 0;
    let returnedAt = 0;
    for (let i = 0; i < 90 && !returnedAt; i += 1) {
        advance(t, 1_000, 50);
        for (; seen < acc.sent.length; seen += 1) {
            const f = acc.sent[seen];
            if (f.t === 'centro.ir') {
                noCentro = true;
                centerAt = f._at;
                breathUntil = f._at + 240_000;
            } else if (f.t === 'hunt.select' && centerAt) {
                noCentro = false;
                returnedAt = f._at;
            } else if (f.t === 'team.move') {
                pokemons.find((p) => p.id === f.pokemonId).slot = f.slot;
            }
        }
        acc.receive({ t: 'estado', estado: { ...acc.baseEstado, pokemons, automation, noCentro, huntSlug: noCentro ? null : 'h1', servidorAgora: Date.now() } });
    }
    assert.ok(centerAt > 0, 'a troca precisa ter começado');
    assert.ok(returnedAt > 0 && returnedAt - centerAt < 60_000, 'a conta precisa voltar à hunt antes do fim do respiro');
    assert.equal(pokemons.find((p) => p.id === 20).slot, 1);
});

test('Torre automática pergunta de novo uma vez depois da virada das 18h e entra no dia novo', (t) => {
    const startNow = Date.parse('2026-12-29T20:50:00Z');
    const virada = Date.parse('2026-12-29T21:00:00Z');
    const info = (usadaHoje, proximaVirada) => ({ rotacao: 1, ligada: true, ativa: false, usadaHoje, proximaVirada, tokens: 50 });
    const acc = createHumanAccount(t, {
        seed: 3, startNow,
        config: { autoTowerEnabled: true, autoTowerTarget: 20 },
        estado: { items: { 70000: 50 } },
        welcomeExtra: { torreLigada: true, torre: { ligada: true } },
    });
    const run = (minutes) => {
        for (let i = 0; i < minutes * 12; i += 1) {
            advance(t, 5_000, 50);
            acc.receive({ t: 'estado', estado: { ...acc.baseEstado, servidorAgora: Date.now() } });
        }
    };
    advance(t, 15_000, 50);
    acc.receive({ t: 'torre', info: info(true, virada) });
    const before = acc.of('torre.info').length;
    run(8);
    assert.equal(acc.of('torre.info').length, before, 'antes da virada não pergunta');
    run(20);
    assert.equal(acc.of('torre.info').length, before + 1, 'uma consulta só, mesmo sem resposta');
    assert.equal(acc.of('centro.ir').length, 0);
    acc.receive({ t: 'torre', info: info(false, virada + 86_400_000) });
    run(2);
    assert.ok(acc.of('centro.ir').length >= 1, 'com o dia novo liberado, a entrada começa');
    assert.equal(acc.of('torre.info').length, before + 1);
});
