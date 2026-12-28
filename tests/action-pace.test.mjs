// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Ritmo das ações: intervalo entre contas para o que mexe com outros jogadores, uma ação por vez nas telas do jogo,
// e a espera enquanto a pessoa resolve a verificação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_GAP_MS, createActionPace } from '../src/headless/action-pace.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { getTopCatchWeekKey } from '../src/headless/protocol-engine.mjs';

function clocked() {
    const clock = { now: 1_800_000_000_000, timers: [] };
    clock.pace = createActionPace({
        now: () => clock.now,
        setTimer: (fn, ms) => { const timer = { fn, at: clock.now + ms }; clock.timers.push(timer); return timer; },
        clearTimer: (timer) => { clock.timers = clock.timers.filter((entry) => entry !== timer); },
    });
    clock.advance = (ms) => {
        const end = clock.now + ms;
        for (;;) {
            const next = clock.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            clock.timers = clock.timers.filter((t) => t !== next);
            clock.now = Math.max(clock.now, next.at);
            next.fn();
        }
        clock.now = end;
    };
    return clock;
}

test('ritmo: uma conta só não espera; outra conta sai 5 s depois, por ordem de chegada, com o PvP urgente na frente', () => {
    assert.equal(ACCOUNT_GAP_MS, 5_000);
    const c = clocked();
    const start = c.now;
    const out = [];
    const ask = (account, key, extra) => c.pace.request({ account, key, run: () => { out.push([account, key, c.now - start]); return true; }, ...extra });
    assert.deepEqual([ask('a', 'sniper'), ask('a', 'leilao'), ask('a', 'pvp')], ['sent', 'sent', 'sent']);
    assert.deepEqual([ask('b', 'sniper'), ask('c', 'ginasio'), ask('d', 'pvp', { urgent: true })], ['queued', 'queued', 'queued']);
    c.advance(4_999);
    assert.equal(out.length, 3);
    c.advance(20_000);
    assert.deepEqual(out.slice(3), [['d', 'pvp', 5_000], ['b', 'sniper', 10_000], ['c', 'ginasio', 15_000]]);
});

test('ritmo: o que não vale mais sai sem gastar a vez, e a vez segurada vence ou volta', () => {
    const c = clocked();
    const start = c.now;
    const out = [];
    const send = (name) => () => { out.push([name, c.now - start]); return true; };
    c.pace.request({ account: 'a', key: 'x', run: send('a') });
    let dropped = 0;
    c.pace.request({ account: 'b', key: 'x', run: () => false, onDrop: () => { dropped += 1; } });
    c.pace.request({ account: 'c', key: 'x', run: send('c') });
    c.advance(5_000);
    assert.equal(dropped, 1);
    assert.deepEqual(out.at(-1), ['c', 5_000]);

    // b confere o anúncio com a vez guardada; quando a resposta chega, sai na hora.
    c.pace.request({ account: 'b', key: 'sniper', run: () => 'hold' });
    c.advance(5_000);
    assert.equal(c.pace.request({ account: 'a', key: 'x', run: send('a2') }), 'queued');
    assert.equal(c.pace.request({ account: 'b', key: 'sniper', run: send('b') }), 'sent');
    c.advance(5_000);
    assert.deepEqual(out.slice(-2), [['b', 10_000], ['a2', 15_000]]);

    // Sem resposta, a vez vence sozinha; conta cancelada não sai mais.
    c.pace.request({ account: 'b', key: 'sniper', run: () => 'hold' });
    c.pace.request({ account: 'c', key: 'x', run: send('c2') });
    c.pace.request({ account: 'd', key: 'x', run: send('d') });
    c.pace.cancel('c');
    c.advance(17_000);
    assert.deepEqual(out.at(-1), ['d', 32_000]);
    assert.equal(out.some(([name]) => name === 'c2'), false);
});

function account(t, id, { now = () => Date.now(), config = {}, estado = {}, ...options } = {}) {
    const sent = [];
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, marketBuyWaitMs: 0, marketQueryGapMs: 0, nowFn: now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, liveEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, dailyPassEnabled: false, ...config },
        ...options,
    });
    t.after(() => controller.stop());
    const hooks = controller.attachExternalBridge({
        isReady: () => true,
        send: (raw) => { sent.push(typeof raw === 'string' ? JSON.parse(raw) : raw); return true; },
        close: () => {},
    }, { waitForWelcome: true });
    const receive = (m) => hooks.onFrame(JSON.stringify(m));
    const base = { cheio: true, id, nick: `Conta${id}`, level: 200, gold: 1_000_000, activeId: 1, noCentro: false, huntSlug: 'h1',
        balls: { 1: 500 }, items: {}, automation: {}, pokemons: [{ id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 }] };
    receive({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1' }], estado: { ...base, ...estado } });
    return { controller, sent, receive, of: (type) => sent.filter((f) => f.t === type), logs: () => controller.getSnapshot().logs.map((l) => l.text) };
}

test('Sniper em duas contas: a segunda espera a vez, busca o anúncio de novo e só compra se ainda valer', (t) => {
    const c = clocked();
    const sniper = { sniperEnabled: true, sniperRules: [{ id: 'r1', kind: 'item', itemId: 70011, currency: 'gold', maxPrice: 100, maxQty: 9, autoBuy: true, enabled: true }] };
    const open = (id) => account(t, id, { now: () => c.now, config: sniper, actionPace: c.pace });
    const [one, two] = [open(1), open(2)];
    const offer = (acc, id, preco = 50) => acc.receive({ t: 'market', aba: 'item', itemId: 70011, moeda: 'gold', linhas: id ? [{ id, vendedorId: 9, preco, qtd: 1 }] : [] });
    offer(one, 'a1');
    assert.deepEqual(one.of('market.comprar').map((f) => f.id), ['a1']);
    offer(two, 'b1');
    assert.equal(two.of('market.comprar').length, 0);
    const searches = two.of('market.item').length;
    c.advance(5_000);
    assert.equal(two.of('market.comprar').length, 0, 'chegou a vez: primeiro confere');
    assert.equal(two.of('market.item').length, searches + 1);
    offer(two, 'b1');
    assert.deepEqual(two.of('market.comprar').map((f) => f.id), ['b1']);

    // O anúncio sumiu enquanto a conta 1 esperava: nada é comprado e a vez volta.
    offer(one, 'a2');
    c.advance(5_000);
    offer(one, null);
    assert.equal(one.of('market.comprar').length, 1);
    assert.equal(c.pace.request({ account: 'outra', key: 'x', run: () => true }), 'sent');
});

test('Leilão: na vez atrasada o lance sai com o mínimo atual', (t) => {
    const c = clocked();
    const acc = account(t, 1, { now: () => c.now, actionPace: c.pace, estado: { orbs: 500 } });
    const endsAt = c.now + 3_600_000;
    const lot = { id: 4, fechaEm: endsAt, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false };
    acc.receive({ t: 'market', aba: 'leilao', linhas: [lot] });
    c.pace.request({ account: 'outra', key: 'x', run: () => true });
    assert.equal(acc.controller.triggerAction('auction-arm', { id: 4, cap: 150 }), true);
    acc.receive({ t: 'market', aba: 'leilaoLote', lote: lot });
    assert.equal(acc.of('leilao.lance').length, 0);
    c.advance(5_000);
    assert.equal(acc.of('leilao.lote').length, 2, 'cotação nova antes do lance');
    acc.receive({ t: 'market', aba: 'leilaoLote', lote: { ...lot, minimo: 120 } });
    assert.deepEqual(acc.of('leilao.lance'), [{ t: 'leilao.lance', id: 4, valor: 120 }]);
});

test('PvP: entrar na fila espera a vez entre as contas; consultar não', (t) => {
    const c = clocked();
    const acc = account(t, 1, { now: () => c.now, actionPace: c.pace, config: { pvpQueue: true } });
    acc.receive({ t: 'estado', estado: { gold: 1 } });
    assert.ok(acc.of('pvp.info').length >= 1, 'consulta na hora');
    c.advance(20_000);
    c.pace.request({ account: 'outra', key: 'x', run: () => true });
    acc.receive({ t: 'estado', estado: { gold: 2 } });
    assert.equal(acc.of('pvp.fila.entrar').length, 0);
    c.advance(5_000);
    assert.equal(acc.of('pvp.fila.entrar').length, 1);
});

test('Top Catch: a troca espera a vez depois dos 5 s da captura; em outro modo a troca não entra na fila', (t) => {
    for (const farmObjective of ['topcatch', 'pokedex']) {
        const c = clocked();
        const acc = account(t, 1, { now: () => c.now, actionPace: c.pace, config: { farmObjective, farmObjectiveFocus: 'fast', caidosEnabled: true } });
        const hunt = (slug, nivel, pokeId, nome) => ({ slug, nome: slug, area: 'kanto', nivel, especies: [{ pokeId, nome }] });
        const week = getTopCatchWeekKey(c.now);
        acc.receive({ t: 'welcome', hunts: [hunt('hunt-a', 10, 10, 'Caterpie'), hunt('hunt-b', 12, 13, 'Weedle')],
            estado: { cheio: true, id: 1, nick: 'Conta1', level: 50, activeId: 1, huntSlug: 'hunt-a', noCentro: false, servidorAgora: c.now, centroLivreEm: 0,
                balls: { 1: 50 }, bestiario: {}, dexCapturados: [], topCatch: { semana: week, ini: true, n: 0 }, pokemons: [{ id: 1, level: 50, hp: 100, maxHp: 100 }] } });
        acc.receive({ t: 'topCatch', s: week, ini: true, e: [], n: 0 });
        acc.sent.length = 0;
        acc.receive({ t: 'batalha', eventos: [{ k: 'capturado', pokemon: { speciesId: 10, nome: 'Caterpie', level: 10 } }] });
        if (farmObjective === 'pokedex') {
            // Só confere que o modo comum não toma a vez de ninguém.
            assert.equal(c.pace.request({ account: 'outra', key: 'x', run: () => true }), 'sent');
            continue;
        }
        c.advance(5_100);
        c.pace.request({ account: 'outra', key: 'x', run: () => true });
        acc.receive({ t: 'estado', estado: { servidorAgora: c.now } });
        assert.equal(acc.of('hunt.select').length, 0, 'os 5 s da captura passaram, mas outra conta acabou de agir');
        c.advance(5_000);
        assert.deepEqual(acc.of('hunt.select').map((f) => f.slug), ['hunt-b']);
    }
});

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('Telas do jogo: ações que podem esperar saem uma por vez, sem repetir, e a bola não espera', async (t) => {
    const at = [];
    const acc = account(t, 1, {
        actionGapMs: 60,
        config: { restockEnabled: true, targetPotions: 200, minPotions: 100, targetBalls: 100, targetRevives: 10, minRevives: 5, dailyPassEnabled: true, autoCraftShinyEgg: true, autoSacrificeRedeem: true, caidosEnabled: true },
        estado: { items: { 200: 5, 70017: 20 }, passe: { ultimo: null, dia: 0 }, automation: { sacrificio: { pts: 5000 } } },
    });
    const spaced = () => acc.sent.filter((f) => ['shop.buy', 'passe.resgatar', 'ovoShiny.fabricar', 'sacrificio.resgatar', 'auto.set'].includes(f.t));
    assert.equal(spaced().length, 1);
    assert.equal(spaced()[0].t, 'shop.buy', 'reposição primeiro');
    acc.receive({ t: 'campo', slug: 'h1', mobs: [{ s: 1, n: 'Zubat', nv: 5, x: true, xr: 60_000 }] });
    assert.equal(acc.of('ball.throw').length, 1, 'captura na hora');
    for (let i = 0; i < 12; i += 1) {
        at.push(spaced().length);
        await sleep(30);
        acc.receive({ t: 'estado', estado: { gold: 1_000_000 } });
    }
    assert.ok(at.every((count, i) => i === 0 || count - at[i - 1] <= 1), `sem rajada: ${at}`);
    const keys = spaced().map((f) => [f.t, f.kind, f.id].join());
    assert.equal(new Set(keys).size, keys.length, 'nenhuma repetida');
    assert.ok(new Set(spaced().map((f) => f.t)).size >= 3, keys.join(' '));
});

test('Verificação do jogo: avisa uma vez, segura o que pode esperar, mantém a captura e solta no captcha.ok', (t) => {
    let now = 1_800_000_000_000;
    const acc = account(t, 1, { now: () => now, config: { caidosEnabled: true } });
    acc.receive({ t: 'captcha.pedir' });
    acc.receive({ t: 'captcha.pedir' });
    const warned = () => acc.logs().filter((text) => text.startsWith('O jogo pediu uma verificação de pessoa.')).length;
    assert.equal(warned(), 1);
    assert.ok(acc.controller.getSnapshot().gameIntel.probAlerts.some((a) => a.id === 'human-check' && a.level === 'danger'));
    acc.controller.updateConfig({ dailyPassEnabled: true });
    now += 60_000;
    acc.receive({ t: 'estado', estado: { passe: { ultimo: null, dia: 0 } } });
    acc.receive({ t: 'campo', slug: 'h1', mobs: [{ s: 1, n: 'Zubat', nv: 5, x: true, xr: 60_000 }] });
    assert.equal(acc.of('passe.resgatar').length, 0);
    assert.equal(acc.of('ball.throw').length, 1);
    assert.equal(acc.sent.some((f) => String(f.t).startsWith('captcha')), false, 'o Nexo nunca responde');
    acc.receive({ t: 'captcha.ok' });
    now += 60_000;
    acc.receive({ t: 'estado', estado: { passe: { ultimo: null, dia: 0 } } });
    assert.equal(acc.of('passe.resgatar').length, 1);
    assert.equal(acc.controller.getSnapshot().gameIntel.probAlerts.some((a) => a.id === 'human-check'), false);
});
