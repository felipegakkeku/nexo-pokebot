import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { importSyncBundle } from '../src/headless/mobile-sync.mjs';
import { describeGameAutomations } from '../src/headless/game-automations.mjs';

const NOW = 1_700_000_000_000;
const EVERYTHING_ON = {
    caidosEnabled: true, restockEnabled: true, dailyPassEnabled: true, preyEnabled: true, sniperEnabled: true,
    sniperRules: [{ id: 'r1', kind: 'item', itemId: 1, itemName: 'Poke Ball', maxPrice: 10, enabled: true }],
    pvpQueue: true, autoRaidEnroll: true, autoShowdownEnroll: true, autoTowerEnabled: true, trainerEnabled: true,
    farmObjective: 'topcatch', huntGuideMode: 'auto', advisorEnabled: true, liveEnabled: false,
};
const WELCOME = JSON.stringify({
    t: 'welcome',
    hunts: { floresta: { nome: 'Floresta', nivel: 5 } },
    estado: {
        nick: 'Ash', level: 50, gold: 1_000_000, orbs: 50, activeId: 7, huntSlug: 'floresta',
        balls: { 1: 500 }, items: {}, pvp: { pr: 1600 }, topCatch: { semana: 1 },
        pokemons: [{ id: 7, speciesId: 25, nome: 'Pikachu', level: 40, hp: 10, hpMax: 100, team: true }],
        loja: { vip: true },
        automation: { autoPotion: true, autoBallSemParar: true, filaXp: { on: true, fila: [7] }, autoColecao: { shiny: { on: true } } },
    },
});

function account(t, initialConfig = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'pb-game-autos-'));
    const token = `x.${Buffer.from(JSON.stringify({ nick: 'Ash', exp: NOW + 1e9 })).toString('base64url')}.x`;
    const sockets = [];
    const requests = [];
    const controller = createHeadlessController({
        cwd: dir,
        configPath: join(dir, 'cfg.json'),
        nowFn: () => NOW,
        marketQueryGapMs: 0, // relógio parado: sem isto a fila do Mercado nunca andaria
        disableHeadlessHuntGuide: true,
        disableBrowserProfileSync: true,
        autoApplySupportReferral: true,
        fetch: async (url) => { requests.push(String(url)); return { ok: false, json: async () => ({}) }; },
        voteFetch: async (url) => { requests.push(String(url)); return { ok: false, json: async () => ({}) }; },
        resolveSession: () => ({ nick: 'Ash', token, provedor: 'pokeidle' }),
        wsFactory: () => {
            const ws = { readyState: 1, sent: [], send(raw) { this.sent.push(JSON.parse(raw).t); }, close() { this.readyState = 3; } };
            sockets.push(ws);
            return ws;
        },
        initialConfig: { ...EVERYTHING_ON, ...initialConfig },
    });
    t.after(() => { controller.stop(); rmSync(dir, { recursive: true, force: true }); });
    const sent = [];
    const modes = [];
    const openGame = () => {
        const hooks = controller.attachExternalBridge({
            isReady: () => true, send: (frame) => { sent.push(frame.t); return true; }, close() {},
            setGameAutomations: (on) => modes.push(on),
            readHuntGuide: async () => { sent.push('read-hunt'); return null; },
        });
        hooks.onFrame(WELCOME);
        return hooks;
    };
    return { controller, sockets, requests, sent, modes, openGame, warnings: () => controller.getSnapshot().modeWarnings.map((w) => w.code) };
}

test('vem desligada: a conta segue mandando comandos como antes', (t) => {
    const acc = account(t);
    assert.equal(acc.controller.getSnapshot().config.useGameAutomations, false);
    acc.openGame();
    assert.ok(acc.sent.length > 0, 'as automações do Nexo continuam');
    assert.deepEqual(acc.modes, [false]);
    acc.controller.start();
    acc.sockets[0].onopen?.();
    assert.ok(acc.sockets[0].sent.includes('hello'), 'o Modo Eco continua');
});

test('ligada com o jogo aberto: nada é enviado, nem por botão, e o painel segue lendo', async (t) => {
    const acc = account(t, { useGameAutomations: true });
    const hooks = acc.openGame();
    for (let i = 0; i < 3; i += 1) {
        hooks.onFrame(JSON.stringify({ t: 'estado', estado: { gold: 2_000_000 + i, huntSlug: 'floresta' } }));
        hooks.onFrame(JSON.stringify({ t: 'campo', caidos: [{ id: i + 1, speciesId: 16, level: 5, shiny: true }] }));
    }
    const src = readFileSync(new URL('../src/headless/gui-server.mjs', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('const triggerAction ='));
    const names = [...new Set([...body.matchAll(/name === '([a-z-]+)'/g)].map((m) => m[1]))];
    assert.ok(names.length > 50);
    const local = new Set(['auction-stop', 'cancel-pending-hunt', 'reload-session', 'cancel-login', 'run-lives', 'refresh-lives', 'reset-stats', 'sniper-rule-release']);
    for (const name of names) {
        if (local.has(name)) continue;
        assert.equal(acc.controller.triggerAction(name, { slug: 'floresta', id: 7, pokemonId: 7, tier: 2, itemId: 1, qty: 1 }), false, name);
    }
    assert.equal(acc.controller.setHunt('floresta'), false);
    assert.equal(acc.controller.goCenter(), false);
    assert.equal(await acc.controller.openVote(), false);
    await acc.controller.refreshVoteStatus({ force: true });
    assert.equal((await acc.controller.applySupportReferral('Ash')).ok, false);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(acc.sent, []);
    assert.deepEqual(acc.sockets, []);
    assert.deepEqual(acc.requests.filter((url) => /idlehub|affiliate/.test(url)), []);

    const snap = acc.controller.getSnapshot();
    assert.equal(snap.status, 'bridge');
    assert.equal(snap.trainer.gold, 2_000_002, 'o painel continua atualizando');
    assert.deepEqual(acc.warnings(), []);
    const on = snap.gameAutomations.items.filter((item) => item.on).map((item) => item.id);
    assert.deepEqual(on.sort(), ['autoColecao', 'expShare', 'pocao', 'pokebola']);
    assert.equal(snap.gameAutomations.vip, true);
});

test('ligada sem o jogo aberto: o Modo Eco não conecta em nenhum caminho', (t) => {
    const acc = account(t, { useGameAutomations: true });
    acc.controller.startOnBoot();
    assert.equal(acc.controller.start(), false);
    assert.equal(acc.controller.reconnect(), false);
    assert.equal(acc.controller.attachBrowser({}), false);
    assert.deepEqual(acc.sockets, []);
    assert.equal(acc.controller.getSnapshot().status, 'paused');
    assert.deepEqual(acc.warnings(), ['game-automations-closed']);
});

test('ligar no meio do farm fecha o Modo Eco sem mandar mais nada; desligar devolve o Nexo', (t) => {
    const acc = account(t);
    acc.controller.start();
    const ws = acc.sockets[0];
    ws.onopen?.();
    ws.onmessage?.({ data: WELCOME });
    const before = ws.sent.length;
    acc.controller.updateConfig({ useGameAutomations: true, pvpQueue: false });
    assert.equal(ws.sent.length, before, 'nem o comando de sair da fila');
    assert.equal(ws.readyState, 3);
    assert.equal(acc.controller.getSnapshot().status, 'paused');

    acc.openGame();
    assert.deepEqual(acc.sent, []);
    assert.equal(acc.controller.start(), false, 'Iniciar não derruba o jogo aberto');
    assert.equal(acc.controller.getSnapshot().status, 'bridge');
    acc.controller.updateConfig({ useGameAutomations: false });
    assert.deepEqual(acc.modes, [true, false]);
    assert.ok(acc.sent.length > 0, 'as automações do Nexo voltam na hora');
    acc.sent.length = 0;
    acc.controller.updateConfig({ useGameAutomations: true });
    assert.deepEqual(acc.sent, []);
    assert.equal(acc.modes.at(-1), true);
    assert.equal(acc.controller.getSnapshot().status, 'bridge', 'o jogo aberto continua aberto');
});

test('cópia vinda do celular não desliga a opção nem inicia a conta', (t) => {
    const acc = account(t, { useGameAutomations: true });
    const bundle = (config) => ({ schema: 'nexo-sync-v1', accounts: { 1: { session: null, liveCredentials: null, config } } });
    const map = new Map([[1, acc.controller]]);
    importSyncBundle(map, bundle({ useGameAutomations: false, pvpQueue: false }), { accounts: [1] });
    const config = acc.controller.getSnapshot().config;
    assert.equal(config.useGameAutomations, true);
    assert.equal(config.pvpQueue, false, 'o resto da cópia entra');
    const started = importSyncBundle(map, bundle({ pvpQueue: true }), { accounts: [1], autoStart: true });
    assert.equal(started.ok, false);
    assert.match(started.error, /jogo aberto no PC/);
    assert.deepEqual(acc.sockets, []);
});

test('retrato: sem VIP avisa, e sem jogo ou sem dado não inventa estado', () => {
    const closed = describeGameAutomations({ enabled: true, open: false, state: { automation: { autoPotion: true }, loja: { vip: true } } });
    assert.equal(closed.items.length, 19);
    assert.equal(closed.items.filter((item) => !item.vip).length, 4);
    assert.ok(closed.items.every((item) => item.on === null));
    assert.equal(closed.vip, null);
    const open = describeGameAutomations({ enabled: true, open: true, state: { automation: {}, loja: {} } });
    assert.equal(open.vip, false);
    assert.equal(open.items.find((item) => item.id === 'torre').on, null);
    assert.equal(open.items.find((item) => item.id === 'compras').on, false);
    const novas = describeGameAutomations({
        enabled: true, open: true, state: { automation: { passeAuto: true }, huntAuto: { on: true, por: 'xp' }, preyAuto: { on: false }, loja: { vip: true } },
    }).items;
    assert.deepEqual(['melhorHunt', 'prey', 'passe'].map((id) => novas.find((item) => item.id === id).on), [true, false, true]);
});

function gamePage(gameAutomations) {
    const preload = readFileSync(new URL('../src/electron/webview-preload.cjs', import.meta.url), 'utf8');
    const literal = /const MAIN_WORLD_HOOK = (`[\s\S]*?\n\}\)\(\);`);/.exec(preload)[1];
    const dom = new JSDOM('<body><div id="smk"><button class="fechar"></button></div></body>', { url: 'https://pokeidle.io/app', runScripts: 'outside-only' });
    const { window } = dom;
    const sent = [];
    window.WebSocket = class {
        constructor(url) { this.url = url; this.readyState = 1; this.listeners = []; }
        addEventListener(_type, fn) { this.listeners.push(fn); }
        send(data) { sent.push(data); }
        receive(data) { for (const fn of this.listeners) fn({ data }); }
    };
    window.__pbGameAutomations = gameAutomations;
    window.eval(runInNewContext(literal));
    let clicks = 0;
    window.document.querySelector('.fechar').addEventListener('click', () => { clicks += 1; });
    return { window, sent, clicks: () => clicks, close: () => window.close() };
}

test('página do jogo: em só leitura não envia, não reescreve e não clica', async (t) => {
    const page = gamePage(true);
    t.after(page.close);
    const { window, sent } = page;
    const ws = new window.WebSocket('wss://pokeidle.io/ws');
    const eco = JSON.stringify({ t: 'cliente.economia', ativo: true });
    ws.send(eco);
    assert.equal(window.__pbHubSend('{"t":"ball.throw"}'), false);
    assert.equal(await window.__pbHubReadHunt('xp'), null);
    assert.equal(window.__pbHubResetGameSession().ok, false);
    ws.receive(JSON.stringify({ t: 'mktSorteio', fase: 'fim' }));
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    assert.deepEqual(sent, [eco], 'só o que o próprio jogo mandou, sem alteração');
    assert.equal(window.__pbHubSend('isto não é um comando'), false);
    const click = '{"t":"passe.auto","ativo":true}';
    assert.equal(window.__pbHubSend(click), true, 'clique da pessoa numa automação do jogo');
    assert.deepEqual(sent, [eco, click]);
    assert.equal(page.clicks(), 0);
    assert.equal(window.document.getElementById('pb-hide-smk-style'), null);
});

test('página do jogo: sem a opção continua como era', async (t) => {
    const page = gamePage(false);
    t.after(page.close);
    const { window, sent } = page;
    const ws = new window.WebSocket('wss://pokeidle.io/ws');
    ws.send(JSON.stringify({ t: 'cliente.economia', ativo: true }));
    assert.deepEqual(sent, [JSON.stringify({ t: 'cliente.economia', ativo: true })], 'a economia do jogo passa sem alteração');
    assert.equal(window.__pbHubSend('{"t":"ball.throw"}'), true);
    ws.receive(JSON.stringify({ t: 'mktSorteio', fase: 'fim' }));
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    assert.equal(page.clicks(), 1);
});

test('Auto Coleção desligada no jogo aparece desligada, mesmo com as regras guardadas', () => {
    const read = (autoColecao) => describeGameAutomations({ open: true, state: { automation: { autoColecao } } })
        .items.find((item) => item.id === 'autoColecao').on;
    assert.equal(read({ shiny: { on: true } }), true);
    assert.equal(read({ on: true, shiny: { on: true } }), true);
    assert.equal(read({ on: false, shiny: { on: true } }), false);
    assert.equal(read(null), false);
});
