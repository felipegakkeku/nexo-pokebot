import assert from 'node:assert/strict';
import test from 'node:test';
import {
    MARKET_BUY_WAIT_MS, MARKET_CANCEL_GAP_MS, MARKET_QUERY_GAP_MS, TOWER_CHOICE_WAIT_MS, noteScreenAction, screenRefusal,
} from '../src/headless/screen-rules.mjs';
import { evaluateTowerChoice } from '../src/headless/tower-engine.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const NOW = 1_000_000;
const state = (extra = {}) => ({
    level: 50,
    activeId: 1,
    automation: {},
    loja: {},
    pokemons: [
        { id: 1, slot: 0, hp: 100, level: 50 },
        { id: 2, slot: 1, hp: 100, level: 50 },
        { id: 3, slot: 2, hp: 0, level: 50 },
        { id: 4, slot: null, hp: 100, level: 56 },
        { id: 5, slot: null, hp: 100, level: 90, starter: true },
        { id: 6, slot: null, hp: 100, level: 20, heldItemId: 70050 },
        { id: 7, slot: null, hp: 100, level: 20 },
    ],
    ...extra,
});
const code = (frame, ctx = {}) => screenRefusal(frame, { state: state(), nowMs: NOW, ...ctx })?.code ?? null;

test('regras da tela: item só com botão no jogo e nada de Oferenda', () => {
    assert.equal(code({ t: 'item.use', itemId: 204 }), 'item-sem-botao');
    assert.equal(code({ t: 'item.use', itemId: 70010 }), null);
    for (const t of ['oferenda.girar', 'oferenda.tudo', 'oferenda.protegidos']) assert.equal(code({ t }, { state: null }), 'oferenda');
});

test('regras da tela: troca de Pokémon respeita espera, nível, desmaio e Torre automática', () => {
    const swap = (pokemonId, ctx) => code({ t: 'team.active', pokemonId }, ctx);
    assert.equal(swap(2), null);
    assert.equal(swap(4), 'troca-nivel');
    assert.equal(swap(5), null, 'o inicial não tem trava de nível');
    assert.equal(swap(3), 'troca-caido');
    assert.equal(swap(3, { state: state({ automation: { autoRevive: true } }) }), null);
    assert.equal(swap(3, { state: state({ automation: { autoRevive: true }, torre: { andar: 1 } }) }), 'troca-caido');
    assert.equal(swap(2, { state: state({ torre: { auto: true } }) }), 'troca-torre-auto');

    const marks = {};
    noteScreenAction({ t: 'team.active', pokemonId: 2 }, { state: state(), nowMs: NOW, marks });
    assert.equal(swap(2, { marks, nowMs: NOW + 2_999 }), 'troca-espera');
    assert.equal(swap(2, { marks, nowMs: NOW + 3_000 }), null);
    const fallen = state();
    fallen.pokemons[0].hp = 0;
    assert.equal(swap(2, { marks, nowMs: NOW + 10, state: fallen }), null, 'com o ativo caído a tela não faz esperar');
});

test('regras da tela: 10 s só para mudar a ordem de quem já está na equipe', () => {
    const marks = {};
    noteScreenAction({ t: 'team.move', pokemonId: 7, slot: 3 }, { state: state(), nowMs: NOW, marks });
    assert.equal(code({ t: 'team.move', pokemonId: 1, slot: 1 }, { marks }), null);
    noteScreenAction({ t: 'team.move', pokemonId: 1, slot: 1 }, { state: state(), nowMs: NOW, marks });
    assert.equal(code({ t: 'team.move', pokemonId: 2, slot: 0 }, { marks, nowMs: NOW + 9_999 }), 'ordem-espera');
    assert.equal(code({ t: 'team.move', pokemonId: 2, slot: null }, { marks, nowMs: NOW + 1 }), null);
    assert.equal(code({ t: 'team.move', pokemonId: 2, slot: 0 }, { marks, nowMs: NOW + 10_000 }), null);
});

test('regras da tela: hunt, VIP, venda e verificação do Mercado', () => {
    assert.equal(code({ t: 'hunt.select', slug: 'a' }, { huntLevel: 80 }), 'hunt-nivel');
    assert.equal(code({ t: 'hunt.select', slug: 'a' }, { huntLevel: 50, huntWaitMs: 1 }), 'hunt-espera');
    assert.equal(code({ t: 'hunt.select', slug: 'a' }, { huntLevel: 50 }), null);

    assert.equal(code({ t: 'boss.auto', ativo: true }), 'sem-vip');
    assert.equal(code({ t: 'boss.auto', ativo: false }), null);
    assert.equal(code({ t: 'shop.autoVendaDepot', ativo: true }, { state: state({ loja: { vipAte: NOW - 1 } }) }), 'sem-vip');
    assert.equal(code({ t: 'shop.autoVendaDepot', ativo: true }, { state: state({ loja: { vipAte: NOW + 1 } }) }), null);

    assert.equal(code({ t: 'shop.sellPokemon', pokemonIds: [7] }), null);
    assert.equal(code({ t: 'shop.sellPokemon', pokemonIds: [7, 5] }), 'pokemon-preso');
    assert.equal(code({ t: 'sacrificio.sacrificar', pokemonIds: [6] }), 'pokemon-preso');

    const kyc = (verificado) => ({ state: state({ kyc: { trava: true, verificado } }) });
    assert.equal(code({ t: 'market.comprar', id: 1 }, kyc(false)), 'verificacao');
    assert.equal(code({ t: 'market.comprar', id: 1 }, kyc(true)), null);
    assert.equal(code({ t: 'market.cancelar', id: 1 }, kyc(false)), null, 'cancelar anúncio próprio continua liberado');
});

test('controlador: comando recusado não sai, avisa uma vez e a economia fica com o jogo', () => {
    const sent = [];
    let now = NOW;
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        nowFn: () => now,
        initialConfig: {
            restockEnabled: false, ensureNativeAutoHeal: false, caidosEnabled: true, dailyPassEnabled: false,
            preyEnabled: false, incubatorEnabled: false, liveEnabled: false, dropRest: 'oferenda',
        },
    });
    try {
        const hooks = controller.attachExternalBridge({
            isReady: () => true,
            send: (raw) => { sent.push(typeof raw === 'string' ? JSON.parse(raw) : raw); return true; },
            close: () => {},
        }, { waitForWelcome: true });
        hooks.onFrame(JSON.stringify({ t: 'welcome', estado: { cheio: true, nick: 'Tela', items: { 204: 5, 70010: 1 }, ...state() } }));
        assert.equal(sent.some((f) => f.t === 'cliente.economia'), false, 'com o jogo aberto, a economia é um botão do jogo');
        assert.equal(controller.getSnapshot().config.dropRest, 'deixar');

        // Economia ligada no jogo: chegam mortes, mas a tela não mostra os caídos.
        hooks.onFrame(JSON.stringify({ t: 'estado', estado: { huntSlug: 'rota', balls: { 1: 50 } } }));
        for (let k = 0; k < 4; k++) {
            now += 9_000;
            hooks.onFrame(JSON.stringify({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', slot: k, nome: 'Pidgey', nivel: 5 }] }));
        }
        assert.ok(controller.getSnapshot().modeWarnings.some((w) => w.code === 'campo-feed-missing' && w.severity === 'danger'
            && w.title === 'Desligue o Eco do jogo e ligue só o Eco do Nexo' && /Modo Economia/.test(w.detail) && !w.fixConfig));
        sent.length = 0;
        now += 9_000;
        hooks.onFrame(JSON.stringify({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', slot: 5, nome: 'Pidgey', nivel: 5 }] }));
        assert.equal(sent.some((f) => f.t === 'ball.throw'), true, 'a captura da hunt não para');
        assert.equal(sent.some((f) => f.t === 'cliente.economia'), false);

        sent.length = 0;
        assert.equal(controller.triggerAction('use-item', { itemId: 204 }), false);
        assert.equal(controller.triggerAction('use-item', { itemId: 204 }), false);
        assert.equal(controller.triggerAction('use-item', { itemId: 70010 }), true);
        assert.deepEqual(sent, [{ t: 'item.use', itemId: 70010 }]);
        assert.equal(controller.getSnapshot().logs.filter((log) => /^Item não enviado/.test(log.text)).length, 1);
        now += 60_000;
        controller.triggerAction('use-item', { itemId: 204 });
        assert.equal(controller.getSnapshot().logs.filter((log) => /^Item não enviado/.test(log.text)).length, 2);
    } finally {
        controller.stop();
    }
});

test('regras da tela: fila de PvP, lote sem cotação e código de verificação', () => {
    const queue = { t: 'pvp.fila.entrar' };
    const ready = { state: state({ level: 150 }), pvp: { timeLoaded: true, time: [1] } };
    assert.equal(code(queue, ready), null);
    assert.equal(code(queue), 'pvp-nivel');
    assert.equal(code(queue, { ...ready, pvp: { ...ready.pvp, nivelMin: 200 } }), 'pvp-nivel');
    assert.equal(code(queue, { ...ready, pvp: { timeLoaded: true, time: [] } }), 'pvp-equipe');
    assert.equal(code({ t: 'market.comprarLote' }), 'lote-sem-cotacao');
    const codeNeeded = new Set(['compra']);
    assert.equal(code({ t: 'market.comprar', id: 1 }, { codeNeeded }), 'codigo');
    assert.equal(code({ t: 'market.criar' }, { codeNeeded }), null);
});

test('Torre: a vantagem só é escolhida depois da espera, contada uma vez por escolha', () => {
    const tracker = {};
    const live = { activeId: 1, pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }], torre: { andar: 3, escolha: { tipo: 'comum' } } };
    const choose = (nowMs) => evaluateTowerChoice(live, { config: { autoTowerEnabled: true }, tracker, nowMs, waitMs: TOWER_CHOICE_WAIT_MS }).length;
    assert.deepEqual([choose(NOW), choose(NOW + TOWER_CHOICE_WAIT_MS - 1), choose(NOW + TOWER_CHOICE_WAIT_MS)], [0, 0, 1]);
});

test('Mercado: uma busca por vez, compra depois da espera, cancelamentos separados e parada no código', async () => {
    assert.deepEqual([MARKET_QUERY_GAP_MS, MARKET_BUY_WAIT_MS, MARKET_CANCEL_GAP_MS], [5_000, 2_000, 1_500]);
    const GAP = 120;
    const sent = [];
    const rule = (i) => ({ id: `r${i}`, kind: 'item', itemId: 70010 + i, itemName: `Item ${i}`, currency: 'gold', maxPrice: 100, maxQty: 1, autoBuy: true, enabled: true });
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        marketQueryGapMs: GAP,
        marketBuyWaitMs: GAP,
        marketCancelGapMs: GAP,
        initialConfig: { restockEnabled: false, sniperEnabled: true, sniperRules: [1, 2, 3].map(rule) },
    });
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const times = (t) => sent.filter((f) => f.t === t).map((f) => f.at);
    const spaced = (list) => list.every((at, i) => i === 0 || at - list[i - 1] >= GAP - 20);
    try {
        const hooks = controller.attachExternalBridge({
            isReady: () => true,
            send: (raw) => { sent.push({ ...(typeof raw === 'string' ? JSON.parse(raw) : raw), at: Date.now() }); return true; },
            close: () => {},
        }, { waitForWelcome: true });
        const receive = (m) => hooks.onFrame(JSON.stringify(m));
        const offer = (n, id) => receive({ t: 'market', aba: 'item', itemId: 70010 + n, moeda: 'gold', linhas: [{ id, vendedorId: 9, preco: 50, qtd: 1 }] });
        receive({ t: 'welcome', estado: { cheio: true, id: 1, nick: 'Ritmo', gold: 1_000_000, ...state() } });
        receive({ t: 'market', aba: 'itens', resumo: Object.fromEntries([1, 2, 3].map((n) => [70010 + n, { anuncios: 1, minGold: 50 }])) });
        await sleep(GAP * 5);
        const queries = sent.filter((f) => /^market\.(item|itens|listar)$/.test(f.t)).map((f) => f.at);
        assert.equal(times('market.item').length, 3);
        assert.ok(spaced(queries), 'nenhuma rajada de buscas');

        const offeredAt = Date.now();
        offer(1, 'a1');
        assert.equal(times('market.comprar').length, 0, 'a compra não sai no mesmo instante');
        await sleep(GAP * 2);
        assert.equal(times('market.comprar').length, 1);
        assert.ok(times('market.comprar')[0] - offeredAt >= GAP - 20);

        assert.equal(controller.triggerAction('market-cancel-batch', { ids: [1, 2, 3] }), true);
        await sleep(GAP * 4);
        assert.equal(times('market.cancelar').length, 3);
        assert.ok(spaced(times('market.cancelar')));

        receive({ t: 'batalha', ev: [{ k: 'tfaPedir', acao: 'compra' }] });
        offer(2, 'b1');
        await sleep(GAP * 2);
        assert.equal(times('market.comprar').length, 1, 'com o código pedido, o Nexo para de tentar');
    } finally {
        controller.stop();
    }
});
