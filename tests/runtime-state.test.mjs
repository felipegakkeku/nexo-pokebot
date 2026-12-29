// Estado por conta que sobrevive ao reinicio: pausa do usuario, hunt de retorno do buff de Shiny,
// opcoes nativas de bola guardadas pelo objetivo de colecao, e o aviso de lance desligado por queda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController, startGuiServer } from '../src/headless/gui-server.mjs';
import { createRuntimeStateStore, RUNTIME_STATE_FILE } from '../src/headless/runtime-state.mjs';
import { listLegacyDataItems } from '../src/headless/data-dir.mjs';

const HOUR = 3_600_000;

const opened = new Set();
function withDir(fn) {
    return async () => {
        const dir = mkdtempSync(join(tmpdir(), 'pokebot-runtime-'));
        try { await fn(dir, join(dir, RUNTIME_STATE_FILE)); } finally {
            for (const controller of opened) controller.stop(); // falha no meio nao deixa timer preso
            opened.clear();
            rmSync(dir, { recursive: true, force: true });
        }
    };
}

// Cada chamada e uma "abertura do app": controlador novo na mesma pasta de dados.
function open(dir, { nick = 'Gakke', clock = { now: 1_800_000_000_000 }, config = {} } = {}) {
    const sockets = [];
    const controller = createHeadlessController({
        cwd: dir,
        configPath: null,
        persistRuntimeState: true,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableAdvisor: true,
        disableVotePolling: true,
        fetch: async () => { throw new Error('sem rede no teste'); },
        nowFn: () => clock.now,
        initialConfig: { restockEnabled: false, ensureNativeAutoHeal: false, liveEnabled: false, ...config },
        resolveSession: () => ({ nick, token: 'tok' }),
        wsFactory: () => {
            const socket = {
                readyState: 1,
                sent: [],
                send(frame) { this.sent.push(JSON.parse(frame)); },
                close() { this.readyState = 3; },
            };
            sockets.push(socket);
            return socket;
        },
    });
    opened.add(controller);
    const last = () => sockets.at(-1);
    return {
        controller,
        clock,
        sockets,
        get socket() { return last(); },
        receive: (msg) => last().onmessage({ data: JSON.stringify(msg) }),
        welcome(estado) {
            last().onopen();
            this.receive({ t: 'welcome', estado: { nick, items: {}, pokemons: [], ...estado } });
        },
        estado(estado) { this.receive({ t: 'estado', estado }); },
        sent: (t) => last().sent.filter((m) => m.t === t),
        logs: () => controller.getSnapshot().logs.map((l) => l.text),
        status: () => controller.getSnapshot().status,
        close: () => controller.stop(),
    };
}

test('arquivo: ausente, corrompido, de outra versao ou de outro nick le vazio', withDir((dir, file) => {
    const empty = { nick: 'gakke', pausedByUser: false, shinyReturn: null, savedAutoBall: null, dropListTimes: [], nativeHeal: { off: [], seen: [] } };
    const read = () => createRuntimeStateStore({ filePath: file }).get('Gakke');
    assert.deepEqual(read(), empty);
    for (const raw of ['{ quebrado', 'null', '[]', '{"version":99,"nick":"gakke","pausedByUser":true}',
        '{"version":1,"nick":"outro","pausedByUser":true}',
        '{"version":1,"nick":"gakke","pausedByUser":"sim","shinyReturn":{"slug":7},"savedAutoBall":{"autoBallSemParar":1}}']) {
        writeFileSync(file, raw);
        assert.deepEqual(read(), empty, raw);
    }
}));

test('arquivo: grava so quando muda e a migracao da pasta antiga o reconhece', withDir((dir, file) => {
    let now = 1_800_000_000_000;
    const store = createRuntimeStateStore({ filePath: file, now: () => now });
    store.clearPause();
    store.setSavedAutoBall('Gakke', null);
    store.setShinyReturn('Gakke', null);
    assert.equal(existsSync(file), false);
    store.setShinyReturn('Gakke', { slug: 'normal', target: 'shiny' });
    const first = readFileSync(file, 'utf8');
    const { mtimeMs } = statSync(file);
    for (let i = 0; i < 100; i++) { now += 1_000; store.setShinyReturn('GAKKE ', { slug: 'normal', target: 'shiny' }); }
    assert.equal(statSync(file).mtimeMs, mtimeMs);
    assert.equal(readFileSync(file, 'utf8'), first);
    now += HOUR;
    store.setShinyReturn('Gakke', { slug: 'normal', target: 'shiny' });
    assert.notEqual(readFileSync(file, 'utf8'), first);
    assert.deepEqual(listLegacyDataItems(dir), [RUNTIME_STATE_FILE]);
}));

test('arquivo: falha de gravacao nao derruba e mantem o estado em memoria', withDir((dir) => {
    const errors = [];
    const blocker = join(dir, 'arquivo');
    writeFileSync(blocker, 'x');
    const store = createRuntimeStateStore({ filePath: join(blocker, 'sub.json'), onError: (e) => errors.push(e) });
    store.setPausedByUser('Gakke');
    assert.equal(errors.length, 1);
    assert.equal(store.get('Gakke').pausedByUser, true);
}));

test('pausa do usuario vale na abertura seguinte e so um pedido explicito a desfaz', withDir((dir) => {
    let app = open(dir);
    app.controller.start();
    app.welcome({ huntSlug: 'normal' });
    app.controller.pause({ byUser: true });
    app.close();

    for (let i = 0; i < 2; i++) {
        app = open(dir);
        assert.equal(app.controller.startOnBoot(), false);
        assert.equal(app.sockets.length, 0);
        assert.equal(app.status(), 'paused');
        assert.ok(app.logs().some((l) => l.startsWith('A conta segue pausada')));
        app.close();
    }

    app = open(dir);
    app.controller.startOnBoot();
    assert.equal(app.controller.start(), true);
    app.close();
    app = open(dir);
    assert.equal(app.controller.startOnBoot(), true);
    assert.equal(app.sockets.length, 1);
    app.close();
}));

test('abrir o jogo embutido desfaz a pausa; fechar o app com ele aberto volta farmando', withDir((dir) => {
    let app = open(dir);
    app.controller.start();
    app.controller.pause({ byUser: true });
    const hooks = app.controller.attachExternalBridge({ isReady: () => true, send: () => true, close() {} });
    hooks.onFrame(JSON.stringify({ t: 'welcome', estado: { nick: 'Gakke', huntSlug: 'normal' } }));
    hooks.onDetach();
    assert.equal(app.status(), 'paused');
    app.close();
    app = open(dir);
    assert.equal(app.controller.startOnBoot(), true);
    app.close();
}));

test('pausa por handoff, login ou sessao rejeitada nao vira pausa do usuario', withDir((dir) => {
    let app = open(dir);
    app.controller.start();
    app.controller.pause();
    assert.ok(!app.logs().some((l) => l.includes('pausado pelo usuário')));
    app.controller.start();
    app.socket.onopen();
    app.receive({ t: 'erro', chave: 'auth.sessaoInvalida' });
    app.close();
    app = open(dir);
    assert.equal(app.controller.startOnBoot(), true);
    app.close();
}));

test('pausa nao passa para outro login na mesma conta', withDir((dir) => {
    let app = open(dir);
    app.controller.start();
    app.controller.pause({ byUser: true });
    app.close();
    app = open(dir, { nick: 'Outro' });
    assert.equal(app.controller.startOnBoot(), true);
    app.close();
}));

test('servidor local: a acao Pausar conta como pausa do usuario no autostart', withDir(async (dir, file) => {
    const srv = await startGuiServer({
        port: 0, cwd: dir, configPath: null, persistRuntimeState: true, autoStart: false,
        disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableAdvisor: true, disableVotePolling: true,
        resolveSession: () => ({ nick: 'Gakke', token: 'tok' }),
        wsFactory: () => ({ readyState: 1, send() {}, close() {} }),
    });
    try {
        srv.controller.start();
        const res = await fetch(`${srv.url}/api/action`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-nexo-token': srv.token },
            body: JSON.stringify({ action: 'pause' }),
        });
        assert.equal(res.status, 200);
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).pausedByUser, true);
    } finally {
        await srv.close();
    }
}));

const SHINY = { shinyBuffHuntEnabled: true, shinyBuffHuntSlug: 'shiny' };
const buff = (clock, ms = HOUR) => ({ loja: { boosts: { shiny: clock.now + ms } } });

// Deixa a conta na hunt de shiny com o retorno gravado, e fecha o app.
function closeDuringBuff(dir, clock) {
    const app = open(dir, { clock, config: SHINY });
    app.controller.start();
    app.welcome({ huntSlug: 'normal', ...buff(clock) });
    assert.deepEqual(app.sent('hunt.select').at(-1), { t: 'hunt.select', slug: 'shiny' });
    clock.now += 30_000;
    app.estado({ huntSlug: 'shiny' });
    app.close();
}

test('buff de Shiny: reabriu com o buff ativo e volta para a hunt de antes quando ele acaba', withDir((dir) => {
    const clock = { now: 1_800_000_000_000 };
    closeDuringBuff(dir, clock);
    clock.now += 600_000;
    const app = open(dir, { clock, config: SHINY });
    app.controller.startOnBoot();
    app.welcome({ huntSlug: 'shiny', ...buff(clock) });
    clock.now += HOUR + 1_000;
    app.estado({ huntSlug: 'shiny', loja: { boosts: { shiny: 0 } } });
    assert.deepEqual(app.sent('hunt.select').at(-1), { t: 'hunt.select', slug: 'normal' });
    app.close();
}));

test('buff de Shiny: na reabertura espera os bonus carregarem antes de voltar', withDir((dir) => {
    const clock = { now: 1_800_000_000_000 };
    closeDuringBuff(dir, clock);
    const app = open(dir, { clock, config: SHINY });
    app.controller.startOnBoot();
    app.welcome({ huntSlug: 'shiny' });
    assert.equal(app.sent('hunt.select').length, 0);
    clock.now += 121_000;
    app.estado({ huntSlug: 'shiny' });
    assert.deepEqual(app.sent('hunt.select').at(-1), { t: 'hunt.select', slug: 'normal' });
    app.close();
}));

for (const [label, wait, hunt] of [
    ['o usuario trocou de hunt com o app fechado', 60_000, 'escolhida'],
    ['o retorno ficou velho', 7 * HOUR, 'shiny'],
]) {
    test(`buff de Shiny: retorno descartado quando ${label}`, withDir((dir, file) => {
        const clock = { now: 1_800_000_000_000 };
        closeDuringBuff(dir, clock);
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).shinyReturn.slug, 'normal');
        clock.now += wait;
        const app = open(dir, { clock, config: SHINY });
        app.controller.startOnBoot();
        app.welcome({ huntSlug: hunt });
        clock.now += 200_000;
        app.estado({ huntSlug: hunt });
        assert.equal(app.sent('hunt.select').length, 0);
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).shinyReturn, null);
        app.close();
    }));
}

const auto = (ate, sem) => ({ automation: { autoBallAteCapturar: ate, autoBallSemParar: sem } });
const TOPCATCH = { farmObjective: 'topcatch', caidosEnabled: true };
const OFF = { farmObjective: 'off', caidosEnabled: true };

// Versões anteriores desligavam a captura do jogo no Top Catch e guardavam a opção da pessoa no disco.
function savedByOldVersion(dir, clock, file) {
    const app = open(dir, { clock, config: TOPCATCH });
    app.controller.start();
    app.welcome({ huntSlug: 'normal', ...auto(true, false) });
    assert.equal(app.sent('auto.set').length, 0, 'o Top Catch não desliga mais a captura do jogo');
    app.close();
    const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, nick: 'gakke' };
    writeFileSync(file, JSON.stringify({ ...saved, savedAutoBall: { autoBallAteCapturar: true, autoBallSemParar: false } }));
}

test('Top Catch: a opcao guardada por uma versao anterior volta uma unica vez', withDir((dir, file) => {
    const clock = { now: 1_800_000_000_000 };
    savedByOldVersion(dir, clock, file);
    const app = open(dir, { clock, config: TOPCATCH });
    app.controller.startOnBoot();
    app.welcome({ huntSlug: 'normal', ...auto(false, false) });
    const restore = app.sent('auto.set').at(-1);
    assert.equal(restore.autoBallAteCapturar, true);
    assert.equal(restore.autoBallSemParar, false);
    app.estado(auto(true, false));
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).savedAutoBall, null);
    clock.now += 60_000;
    app.estado(auto(false, false));
    assert.equal(app.sent('auto.set').length, 1);
    app.close();
}));

test('Top Catch: opcao religada pelo usuario com o app fechado nao e sobrescrita', withDir((dir, file) => {
    const clock = { now: 1_800_000_000_000 };
    savedByOldVersion(dir, clock, file);
    const app = open(dir, { clock, config: OFF });
    app.controller.startOnBoot();
    app.welcome({ huntSlug: 'normal', ...auto(false, true) });
    assert.equal(app.sent('auto.set').length, 0);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).savedAutoBall, null);
    app.close();
}));

test('troca de login no jogo embutido nao leva a opcao de bola da conta anterior', withDir((dir) => {
    const app = open(dir, { config: TOPCATCH });
    app.controller.start();
    app.welcome({ huntSlug: 'normal', ...auto(true, false) });
    app.controller.updateConfig({ farmObjective: 'off' });
    app.socket.sent.length = 0;
    app.clock.now += 60_000;
    app.receive({ t: 'welcome', estado: { nick: 'Outro', huntSlug: 'normal', items: {}, pokemons: [], ...auto(false, false) } });
    assert.equal(app.sent('auto.set').length, 0);
    app.close();
}));

function armAuction(app) {
    app.controller.start();
    app.welcome({ huntSlug: 'normal', orbs: 500 });
    app.receive({ t: 'market', aba: 'leilao', linhas: [{ id: 4, fechaEm: app.clock.now + HOUR, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false }] });
    assert.equal(app.controller.triggerAction('auction-arm', { id: 4, cap: 150 }), true);
}

test('leilao: queda desliga o lance com log e aviso, e a reconexao nao rearma', withDir((dir) => {
    const app = open(dir);
    armAuction(app);
    app.socket.onclose({ code: 1006 });
    const { auction } = app.controller.getSnapshot();
    assert.equal(auction.plan, null);
    assert.equal(auction.lastDrop.id, 1);
    assert.match(auction.lastDrop.text, /Pikachu.*a conexão com o jogo caiu/);
    assert.ok(app.logs().includes(auction.lastDrop.text));
    app.controller.reconnect();
    app.welcome({ huntSlug: 'normal', orbs: 500 });
    assert.equal(app.controller.getSnapshot().auction.plan, null);
    assert.equal(app.controller.getSnapshot().auction.lastDrop.id, 1);
    app.close();
}));

test('leilao: pausa pedida pelo usuario desliga o lance sem alerta', withDir((dir) => {
    const app = open(dir);
    armAuction(app);
    app.controller.pause({ byUser: true });
    const { auction } = app.controller.getSnapshot();
    assert.equal(auction.plan, null);
    assert.equal(auction.lastDrop, null);
    assert.ok(app.logs().some((l) => l.includes('a conta foi pausada')));
    app.close();
}));

test('Hub: a abertura respeita a pausa e os botoes de pausar a gravam', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const boot = main.slice(main.indexOf('async function startAccountServer'), main.indexOf('const MOBILE_PREFS_PATH'));
    assert.match(boot, /controller\.startOnBoot\(\)/);
    assert.doesNotMatch(boot, /controller\.start\(\)/);
    assert.equal(main.split('pause({ byUser: true })').length - 1, 2);
    const handoff = main.slice(main.indexOf('async function releaseAccountsForMobileHandoff'), main.indexOf('async function startPcMobileSyncServer'));
    assert.doesNotMatch(handoff, /byUser/);
    assert.match(main, /auctionDrop\?\.id > base\.auctionDropId[\s\S]{0,200}fireAlert\('accWarn'/);
});

test('Destino dos drops: o limite de anuncios por hora continua valendo depois de reabrir', withDir((dir, file) => {
    const clock = { now: 1_800_000_000_000 };
    const store = () => createRuntimeStateStore({ filePath: file, now: () => clock.now });
    const first = store();
    first.noteDropListed('Gakke');
    clock.now += 10 * 60_000;
    first.noteDropListed('Gakke');
    assert.equal(store().dropListTimes('gakke').length, 2);
    assert.equal(store().dropListTimes('Outro').length, 0);
    clock.now += 51 * 60_000;
    assert.equal(store().dropListTimes('Gakke').length, 1);
}));
