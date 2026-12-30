// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O motor se recupera sozinho: pedido sem resposta vence, recusa repetida espaça, queda no meio de atividade volta à hunt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { evaluateHeadlessTick, forgetUnsentAction, reopenUnanswered } from '../src/headless/protocol-engine.mjs';
import { evaluateAutoTowerEntry } from '../src/headless/tower-engine.mjs';

const START = Date.UTC(2026, 11, 28, 15);
const POKE = { id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 };

function engine(t, { config = {}, estado = {}, ...options } = {}) {
    const clock = { now: START };
    const sent = [];
    let ws = null;
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, nowFn: () => clock.now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, liveEnabled: false, preyEnabled: false, dailyPassEnabled: false, ...config },
        resolveSession: () => ({ nick: 'Ash', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => {
            ws = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); }, close() { this.readyState = 3; } };
            return ws;
        },
        ...options,
    });
    t.after(() => controller.stop());
    const base = { cheio: true, nick: 'Ash', level: 200, gold: 1_000_000, activeId: 1, noCentro: false, huntSlug: 'h1', centroLivreEm: 0,
        balls: { 1: 5000 }, items: { 200: 10, 201: 0, 202: 0, 205: 500 }, automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true }, pokemons: [POKE, { id: 7, speciesId: 25, level: 100 }] };
    const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
    const api = {
        controller, clock, sent, receive,
        of: (type) => sent.filter((f) => f.t === type),
        connect(extra = {}) {
            controller.start();
            ws.onopen();
            receive({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1' }], estado: { ...base, ...estado, ...extra } });
        },
        estado: (patch) => receive({ t: 'estado', estado: patch }),
        drop() { ws.readyState = 3; },
    };
    return api;
}

test('reposição: compra sem resposta não repete antes de 2 min e volta depois', (t) => {
    const acc = engine(t, { config: { restockEnabled: true, targetPotions: 200, minPotions: 100, targetBalls: 100, targetRevives: 10 } });
    acc.connect();
    const potions = () => acc.of('shop.buy').filter((f) => f.kind === 'item' && f.id === 200).length;
    assert.equal(potions(), 1);
    for (let i = 0; i < 11; i += 1) {
        acc.clock.now += 10_000;
        acc.estado({ gold: 1_000_000 });
    }
    assert.equal(potions(), 1, '110 s: ainda esperando, sem compra em dobro');
    for (let i = 0; i < 4; i += 1) {
        acc.clock.now += 20_000;
        acc.estado({ gold: 1_000_000 });
    }
    assert.equal(potions(), 2);
});

test('evolução: sem resposta em 2 min, o próximo pedido é aceito', (t) => {
    const acc = engine(t);
    acc.connect();
    assert.equal(acc.controller.triggerAction('evolve-pokemon', { pokemonId: 7, alvoId: 26 }), true);
    acc.clock.now += 60_000;
    acc.estado({ gold: 1_000_000 });
    assert.equal(acc.controller.triggerAction('evolve-pokemon', { pokemonId: 7, alvoId: 26 }), false);
    acc.clock.now += 61_000;
    acc.estado({ gold: 1_000_000 });
    assert.equal(acc.controller.triggerAction('evolve-pokemon', { pokemonId: 7, alvoId: 26 }), true);
});

test('Torre acabou durante a queda: a conta volta para a hunt em vez de ficar no Centro', (t) => {
    const acc = engine(t);
    acc.connect();
    acc.estado({ torre: { andar: 5, alvo: 10 } });
    acc.drop();
    acc.clock.now += 30_000;
    acc.sent.length = 0;
    acc.connect({ torre: null, noCentro: true, huntSlug: null });
    acc.clock.now += 6_000;
    acc.estado({ noCentro: true });
    assert.ok(acc.of('hunt.select').some((f) => f.slug === 'h1'));
});

test('termos: só avisa quando a versão aceita é mais antiga que a atual', (t) => {
    const acc = engine(t);
    acc.connect();
    const pending = (termosVersao) => {
        acc.receive({ t: 'estado', termosVersao, estado: { gold: 1_000_000 } });
        return acc.controller.getSnapshot().gameIntel.probAlerts.some((a) => a.id === 'terms-pending');
    };
    assert.deepEqual(['2026-12-03', '2026-12-14', '2027-01-05', null].map(pending), [true, false, false, true]);
});

test('recusa repetida: passe espaça 30 s, 2, 10 e 30 min; o que não chegou a sair não conta', () => {
    const tracker = {};
    const state = { level: 200, passe: { ultimo: null, dia: 0 }, automation: {} };
    const at = [];
    for (let s = 0; s < 3 * 3600; s += 5) {
        const actions = evaluateHeadlessTick({ state, config: { restockEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, dailyPassEnabled: true, caidosEnabled: false }, tracker, nowMs: START + s * 1000 });
        if (actions.some((a) => a.t === 'passe.resgatar')) at.push(s);
    }
    const gaps = at.slice(1).map((s, i) => s - at[i]);
    assert.deepEqual(gaps.slice(0, 5), [30, 120, 600, 1800, 1800]);
    const before = tracker.retries.pass.count;
    forgetUnsentAction(tracker, { t: 'passe.resgatar' });
    assert.ok((tracker.retries.pass?.count ?? 0) < before);
});

test('Arena Mística: a bola que não foi aceita volta depois da queda; a aceita não repete', () => {
    const state = { mistico: { prazo: START + 60_000, slot: 'm' }, balls: { 4: 5 }, automation: {} };
    const config = { restockEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, dailyPassEnabled: false };
    for (const [ballsAfter, expected] of [[5, 1], [4, 0]]) {
        const tracker = {};
        const run = (st, ms) => evaluateHeadlessTick({ state: st, config, tracker, nowMs: START + ms }).filter((a) => a.t === 'mistico.bola').length;
        assert.equal(run(state, 0), 1);
        assert.equal(run(state, 1_000), 0);
        const after = { ...state, balls: { 4: ballsAfter } };
        reopenUnanswered(tracker, after);
        assert.equal(run(after, 5_000), expected);
    }
});

test('Caídos juntos: uma bola por vez, com pelo menos 700 ms entre elas', () => {
    const corpses = [1, 2, 3, 4].map((slot) => ({ slot, speciesId: slot }));
    const tracker = {};
    const at = [];
    for (let ms = 0; ms <= 3_000; ms += 50) {
        const thrown = evaluateHeadlessTick({
            state: { balls: { 1: 50 }, gold: 1_000, automation: {} }, field: { getFallenCorpses: () => corpses }, tracker,
            config: { restockEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, dailyPassEnabled: false, preferredBall: 'poke' }, nowMs: START + ms,
        }).filter((a) => a.t === 'ball.throw');
        assert.ok(thrown.length <= 1);
        if (thrown.length) at.push(ms);
    }
    assert.ok(at.length >= 4);
    assert.ok(at.every((ms, i) => i === 0 || ms - at[i - 1] >= 700), String(at));
});

test('Torre: pedido manual espera o combate até 10 min e avisa; a automática descansa após 2 recusas', () => {
    const tracker = { towerPendingEntry: { target: 10, manual: true, requestedAt: START } };
    const wait = (s) => evaluateAutoTowerEntry({ noCentro: false, pokemons: [POKE] }, { towerInfo: { ligada: true }, tracker, nowMs: START + s * 1000, combatLockMs: 1_500 });
    for (let s = 1; s <= 600; s += 1) wait(s);
    assert.ok(tracker.towerPendingEntry);
    wait(601);
    assert.equal(tracker.towerPendingEntry, null);
    assert.equal(tracker.towerNotice, 'Torre Eterna: a entrada agendada no Andar 10 expirou. Peça a entrada de novo.');

    const auto = {};
    let center = false;
    let entries = 0;
    for (let s = 0; s < 3_600; s += 1) {
        const actions = evaluateAutoTowerEntry({ noCentro: center, huntSlug: 'h1', level: 300, items: { 70000: 50 }, pokemons: [POKE] }, {
            towerInfo: { ligada: true, ativa: false, usadaHoje: false, tokens: 50 }, config: { autoTowerEnabled: true, autoTowerTarget: 10 }, tracker: auto, nowMs: START + s * 1000,
        });
        for (const a of actions) {
            if (a.t === 'centro.ir') center = true;
            if (a.t === 'torre.entrar') { entries += 1; center = false; }
        }
    }
    assert.ok(entries >= 2 && entries <= 4, `${entries} entradas em 1 h`);
    assert.equal(auto.towerNotice, 'Torre automática: o jogo recusou a entrada 2 vezes seguidas. Nova tentativa a cada 30 minutos.');
});

function dropEngine(t, { sales = new Map(), actionPace, config = {}, creatures = [{ pokeId: 19, name: 'Rattata', type1: 'NORMAL' }] } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    const link = { online: true };
    const tries = [];
    const clock = { now: START };
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, persistRuntimeState: false,
        nowFn: () => clock.now, actionPace,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, liveEnabled: false, dropRouteEnabled: true, dropRouteMode: 'auto', dropKeepNota: 6, preyEnabled: false, dailyPassEnabled: false, ...config },
        marketBase: {
            readSpeciesCache: () => ({ creatures }),
            annotateNotas() {}, salesBySpecies: () => sales, load() {}, getMedias: () => null, stats: () => ({}), eachSale() {}, syncedRecently: () => true, syncFresh: () => true, markSynced() {}, save() {}, setMedias() {}, ingestHistory: () => 0,
        },
    });
    t.after(() => controller.stop());
    const isDrop = (f) => JSON.stringify(f).includes('55') || JSON.stringify(f).includes('56');
    const hooks = controller.attachExternalBridge({
        isReady: () => true,
        send: (raw) => {
            const frame = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!/^(colecao|pokemon|market|shop)\./.test(frame.t) || !isDrop(frame)) return true;
            tries.push(frame);
            return link.online;
        },
        close() {},
    }, { waitForWelcome: true });
    const receive = (m) => hooks.onFrame(JSON.stringify(m));
    const tick = (ms) => { for (let i = 0; i < ms; i += 500) { clock.now += 500; t.mock.timers.tick(500); } };
    const owned = [POKE, { id: 5, speciesId: 19, level: 5 }];
    const shiny = (id) => ({ id, speciesId: 19, level: 5, shiny: true });
    receive({ t: 'welcome', estado: { cheio: true, nick: 'Drops', gold: 1e9, activeId: 1, pokemons: owned, automation: {} } });
    receive({ t: 'pvp', time: [] });
    controller.getDemandRadar();
    tick(16_000);
    const caught = (...pokemons) => receive({ t: 'batalha', ev: pokemons.map((pokemon) => ({ k: 'capturado', pokemon })) });
    return { link, tries, clock, receive, tick, owned, shiny, caught, controller };
}

test('Destino dos drops: o anúncio espera a vez entre as contas; o anúncio que sumiu da fila não sai', (t) => {
    const turns = [];
    const actionPace = { request: (entry) => { turns.push(entry); return 'queued'; }, cancel() {}, release() {} };
    const sales = new Map([[19, Array.from({ length: 12 }, () => ({ t: 'p', em: START - 3_600_000, sp: 19, lv: 60, sh: 0, pr: 5_000_000, m: 'gold', nota: null }))]]);
    const { tries, receive, tick, owned, caught } = dropEngine(t, { sales, actionPace });
    const drops = [55, 56].map((id) => ({ id, speciesId: 19, level: 60, nota: 3.8 }));
    caught(...drops);
    receive({ t: 'estado', estado: { pokemons: [...owned, ...drops] } });
    tick(20_000);
    assert.equal(tries.length, 0);
    assert.deepEqual(turns.map((entry) => entry.key).sort(), ['anuncio:55', 'anuncio:56']);
    receive({ t: 'estado', estado: { pokemons: [...owned, drops[0]] } });
    const run = (id) => turns.find((entry) => entry.key === `anuncio:${id}`).run(true);
    assert.equal(run(56), false);
    assert.equal(run(55), true);
    assert.deepEqual(tries.map((frame) => frame.t), ['market.criar']);
});

test('Destino dos drops: falha passageira tenta de novo, até 3 vezes', (t) => {
    const { link, tries, receive, tick, owned, shiny, caught } = dropEngine(t);
    link.online = false;
    caught(shiny(55), shiny(56));
    receive({ t: 'estado', estado: { pokemons: [...owned, shiny(55)] } });
    tick(16_000);
    assert.equal(tries.length, 1);
    link.online = true;
    tick(31_000);
    assert.equal(tries.length, 2, 'a segunda tentativa saiu e não se repete');

    link.online = false;
    receive({ t: 'estado', estado: { pokemons: [...owned, shiny(55), shiny(56)] } });
    tick(180_000);
    assert.equal(tries.length, 5, 'desiste depois de 3 falhas');
});

const DROP_SELL = { dropSellMarket: false, dropRest: 'vender' };
const dropsOf = (engine) => engine.controller.getSnapshot({ includeHunts: false }).advisor.drops.recent;

test('Destino dos drops: só vende o que o jogo avisou como captura; comprado, de leilão ou troca fica', (t) => {
    const engine = dropEngine(t, { config: DROP_SELL });
    const { tries, receive, tick, owned, caught } = engine;
    const [drop, bought] = [55, 56].map((id) => ({ id, speciesId: 19, level: 60, nota: 2 }));
    caught(drop);
    receive({ t: 'estado', estado: { pokemons: [...owned, drop, bought] } });
    tick(60_000);
    assert.deepEqual(tries.map((f) => [f.t, f.pokemonId]), [['shop.sellPokemon', 55]]);
    const kept = dropsOf(engine).find((entry) => entry.id === '56');
    assert.equal(kept.action, 'deixar');
    assert.match(kept.reason, /não avisou a captura/);
});

test('Destino dos drops: aviso da captura que chega depois do Pokémon ainda vale', (t) => {
    const { tries, receive, tick, owned, caught } = dropEngine(t, { config: DROP_SELL });
    const drop = { id: 55, speciesId: 19, level: 60, nota: 2 };
    receive({ t: 'estado', estado: { pokemons: [...owned, drop] } });
    tick(8_000);
    caught(drop);
    tick(40_000);
    assert.deepEqual(tries.map((f) => f.t), ['shop.sellPokemon']);
});

test('Destino dos drops: captura avisada sem número vale para um só Pokémon igual', (t) => {
    const { tries, receive, tick, owned, caught } = dropEngine(t, { config: DROP_SELL });
    const drops = [55, 56].map((id) => ({ id, speciesId: 19, level: 60, nota: 2 }));
    caught({ speciesId: 19, level: 60 });
    receive({ t: 'estado', estado: { pokemons: [...owned, ...drops] } });
    tick(60_000);
    assert.equal(tries.length, 1);
});

test('Destino dos drops: sem nota ou com evolução fora do catálogo, não vende nem anuncia', (t) => {
    const creatures = [{ pokeId: 19, name: 'Rattata', type1: 'NORMAL', evolvesToId: 20, evolveLevel: 20 }];
    const engine = dropEngine(t, { config: DROP_SELL, creatures });
    const { tries, receive, tick, owned, caught } = engine;
    const drops = [{ id: 55, speciesId: 19, level: 60, nota: 2 }, { id: 56, speciesId: 999, level: 60 }];
    caught(...drops);
    receive({ t: 'estado', estado: { pokemons: [...owned, ...drops] } });
    tick(60_000);
    assert.deepEqual(tries, []);
    assert.deepEqual(dropsOf(engine).map((entry) => [entry.id, entry.action]).sort(), [['55', 'deixar'], ['56', 'deixar']]);
    assert.ok(dropsOf(engine).every((entry) => /nota suficiente/.test(entry.reason)));
});

test('Destino dos drops: o Pokémon que o Sniper comprou não é mexido, nem para guardar', (t) => {
    const { tries, receive, tick, owned, shiny, controller } = dropEngine(t, { config: {
        sniperEnabled: true,
        sniperRules: [{ id: 'pk', kind: 'pokemon', speciesId: 0, minLevel: 1, maxPrice: 5_000, maxQty: 5, boughtQty: 0, currency: 'gold', autoBuy: true, enabled: true }],
    } });
    receive({ t: 'market', aba: 'vitrine', linhas: [
        { tipo: 'pokemon', id: 900, vendedorId: 88, vendedor: 'Loja', preco: 2_000, moeda: 'gold', ficha: { id: 56, speciesId: 19, level: 5, shiny: true } },
    ] });
    tick(20_000);
    assert.equal(controller.getSnapshot({ includeHunts: false }).sniper.rules[0].pendingQty, 1, 'a compra saiu');
    receive({ t: 'estado', estado: { pokemons: [...owned, shiny(55), shiny(56)] } });
    tick(60_000);
    assert.deepEqual(tries.map((f) => [f.t, f.pokemonId]), [['colecao.mover', 55]]);
});
