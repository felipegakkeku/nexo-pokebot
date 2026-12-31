// "Usar fora de casa": preferências, ligação das peças e tela, sem Electron, sem rede e sem programa de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate, setTimeout as sleep } from 'node:timers/promises';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createMobilePrefs, createRemoteAccess } from '../src/electron/remote-access.mjs';
import { createRemoteKey } from '../src/headless/remote-beacon.mjs';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';

const URL_A = 'https://aaa-bbb.trycloudflare.com';
const URL_B = 'https://ccc-ddd.trycloudflare.com';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function tempPrefs(t) {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-prefs-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, '.pokebot-mobile-prefs.json');
    return { path, prefs: createMobilePrefs({ path }), raw: () => JSON.parse(readFileSync(path, 'utf8')) };
}

function harness(t, { installed = true, running = true } = {}) {
    const { prefs } = tempPrefs(t);
    prefs.write({ enabled: true, pushTopic: 'nexo-pb-x', remoteKey: createRemoteKey() });
    const events = [];
    const server = {
        startRemoteListener: async () => { events.push('porta'); return { port: 4567 }; },
        stopRemoteListener: async () => { events.push('fecha-porta'); },
        setRemoteUrl: (url) => events.push(`url:${url}`),
    };
    let current = running ? server : null;
    let tunnelState = { status: 'off', url: '', error: '' };
    let deps;
    let finishInstall;
    const tunnel = {
        isInstalled: () => installed,
        getState: () => tunnelState,
        install: ({ onProgress }) => new Promise((done) => {
            events.push('baixa');
            tunnelState = { status: 'installing', url: '', error: '' };
            onProgress({ percent: 40 });
            finishInstall = (ok) => { installed = ok; done({ ok }); };
        }),
        start: async () => { events.push(`conecta:${deps.getTargetPort()}`); },
        stop: async () => { events.push('desconecta'); finishInstall?.(false); tunnelState = { status: 'off', url: '', error: '' }; },
        checkNow: () => events.push('confere'),
    };
    const remote = createRemoteAccess({
        dataRoot: 'x',
        getServer: () => current,
        prefs,
        createTunnel: (d) => { deps = d; return tunnel; },
        createBeacon: ({ topic, key }) => ({
            announce: async ({ url, state }) => { events.push(`aviso:${state}:${url}:${topic}:${key === prefs.read().remoteKey}`); },
            close: () => events.push('fecha-aviso'),
        }),
    });
    const report = (status, url = '', error = '') => { tunnelState = { status, url, error }; deps.onState(tunnelState); };
    return { remote, prefs, events, report, finishInstall: (ok) => finishInstall(ok), setServer: (s) => { current = s; } };
}

test('gravar uma preferência não perde as outras, e a chave fica cifrada no disco', (t) => {
    setSecretKeyProvider(() => Buffer.alloc(32, 7));
    t.after(() => setSecretKeyProvider(null));
    const { path, prefs, raw } = tempPrefs(t);
    assert.deepEqual(prefs.read(), { enabled: false, pushTopic: '', remoteEnabled: false, remoteKey: '', dailySummary: false, dailySummaryTime: '21:00' });
    writeFileSync(path, JSON.stringify({ enabled: true, pushTopic: 'nexo-pb-x', campoNovo: 5 }));
    const key = createRemoteKey();
    prefs.write({ remoteKey: key });
    prefs.write({ remoteEnabled: true });
    prefs.write({ enabled: false });
    prefs.write({ pushTopic: '', remoteKey: 'invalida' });
    assert.deepEqual(prefs.read(), { enabled: false, pushTopic: 'nexo-pb-x', remoteEnabled: true, remoteKey: key, dailySummary: false, dailySummaryTime: '21:00' });
    assert.equal(raw().campoNovo, 5);
    assert.match(raw().remoteKey, /^nexo-enc:/);
    assert.ok(!readFileSync(path, 'utf8').includes(key));
    writeFileSync(path, '[]');
    assert.equal(prefs.read().enabled, false);
});

test('ligar baixa, abre a porta restrita, conecta e avisa o celular; desligar desfaz tudo', async (t) => {
    const { remote, prefs, events, report, finishInstall } = harness(t, { installed: false });
    assert.equal(remote.enable().ok, true);
    await setImmediate();
    assert.equal(prefs.read().remoteEnabled, true);
    assert.deepEqual([remote.getState().status, remote.getState().percent, remote.getState().downloadMB], ['installing', 40, 56]);
    finishInstall(true);
    await setImmediate();
    assert.deepEqual(events, ['baixa', 'porta', 'conecta:4567']);
    events.length = 0;
    report('on', URL_A);
    report('retrying');
    report('on', URL_B);
    await setImmediate();
    assert.deepEqual(events, [`url:${URL_A}`, `aviso:on:${URL_A}:nexo-pb-x-ctl:true`, 'url:', `url:${URL_B}`, `aviso:on:${URL_B}:nexo-pb-x-ctl:true`]);
    events.length = 0;
    await remote.disable();
    await setImmediate();
    assert.equal(prefs.read().remoteEnabled, false);
    assert.deepEqual([...events].sort(), ['aviso:off::nexo-pb-x-ctl:true', 'desconecta', 'fecha-aviso', 'fecha-porta'].sort());
});

test('desligar no meio do download não abre porta nem conecta', async (t) => {
    const { remote, events } = harness(t, { installed: false });
    remote.enable();
    await setImmediate();
    await remote.disable();
    await setImmediate();
    assert.ok(!events.includes('porta'));
    assert.ok(!events.some((e) => e.startsWith('conecta') || e.startsWith('aviso:')));
});

test('abrir o app volta como estava, sem baixar nada sozinho, e fechar mantém a preferência', async (t) => {
    const off = harness(t);
    off.remote.resume();
    await setImmediate();
    assert.deepEqual(off.events, []);

    const on = harness(t, { installed: false });
    on.prefs.write({ remoteEnabled: true });
    on.remote.resume();
    await setImmediate();
    assert.deepEqual(on.events, ['porta', 'conecta:4567']);
    on.report('on', URL_A);
    await on.remote.shutdown({ waitFarewell: true });
    assert.ok(on.events.some((e) => e.startsWith('aviso:off')));
    assert.equal(on.prefs.read().remoteEnabled, true);

    const noServer = harness(t, { running: false });
    assert.equal(noServer.remote.enable().ok, false);
    assert.equal(noServer.prefs.read().remoteEnabled, false);
});

test('revogar os aparelhos troca a chave e avisa de novo com a nova', async (t) => {
    const { remote, prefs, events, report } = harness(t);
    remote.enable();
    await setImmediate();
    report('on', URL_A);
    events.length = 0;
    const next = createRemoteKey();
    remote.rotateKey(next);
    assert.equal(prefs.read().remoteKey, next);
    assert.deepEqual(events, ['fecha-aviso', `aviso:on:${URL_A}:nexo-pb-x-ctl:true`]);
});

test('main.mjs e preload.cjs: canais ligados, regra do celular e encerramento junto com o app', () => {
    const main = read('src/electron/main.mjs');
    const preload = read('src/electron/preload.cjs');
    for (const [method, channel] of [['startRemoteAccess', 'hub:remote-access-start'], ['stopRemoteAccess', 'hub:remote-access-stop'], ['testMobilePush', 'hub:mobile-push-test']]) {
        assert.ok(preload.includes(`${method}: () => ipcRenderer.invoke('${channel}')`), method);
        assert.ok(main.includes(`ipcHandle('${channel}'`), channel);
    }
    assert.match(main, /persistTokens: true/);
    assert.match(main, /shouldPushToPhone\(event, \{ section/);
    assert.match(main, /before-quit[\s\S]*closing\.push\(remoteAccess\.shutdown\(\{ waitFarewell: true \}\)\)/);
    // Abrir o app não espera a conexão de fora de casa
    assert.doesNotMatch(main, /await remoteAccess\.resume/);
    for (const file of ['src/electron/remote-access.mjs', 'src/headless/remote-tunnel.mjs']) assert.doesNotMatch(read(file), /from 'electron'/);
});

test('textos novos sem travessão nem palavra técnica na tela', () => {
    const html = read('src/electron/renderer.html');
    const box = html.slice(html.indexOf('id="mobileRemoteBox"'), html.indexOf('id="mobileAccSummary"'));
    assert.ok(box.length > 500);
    assert.doesNotMatch(box.replace(/<[^>]+>/g, ' '), /\u2014|tunnel|túnel|daemon|endpoint/i);
    for (const file of ['src/electron/remote-access.mjs', 'src/headless/remote-tunnel.mjs', 'src/headless/remote-beacon.mjs', 'src/headless/mobile-push.mjs']) {
        assert.ok(!read(file).includes('\u2014'), file);
    }
});

async function mountHub(t, { remote, english = false }) {
    const html = read('src/electron/renderer.html');
    const source = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(([, name]) => read(`src/electron/${name}`)).join('\n')
        .replace(/^init\(\);$/m, 'window.rendererReady = init();');
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (err) => errors.push(err.message));
    const { window } = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only', url: 'https://nexo.test/renderer.html', pretendToBeVisual: true, virtualConsole,
    });
    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    const calls = [];
    const state = { running: true, pin: '123456', remote, remoteQrSvg: '', remotePairUrl: '', accountsSummary: [] };
    window.pokeHub = new Proxy({
        getAllSnapshots: async () => ({}),
        getWebviewPreload: async () => '',
        getMobileSyncState: async () => structuredClone(state),
        startRemoteAccess: async () => { calls.push('liga'); state.remote.enabled = true; state.remote.status = 'starting'; return { ok: true, state: structuredClone(state) }; },
        stopRemoteAccess: async () => { calls.push('desliga'); state.remote.enabled = false; state.remote.status = 'off'; return { ok: true, state: structuredClone(state) }; },
        allowMobileFirewall: async () => { calls.push('libera'); Object.assign(state, { firewall: state.nextFirewall ?? state.firewall }); return { ok: state.firewall === 'open', reason: state.denyReason, state: structuredClone(state) }; },
        testMobilePush: async () => { calls.push('teste'); return { ok: true }; },
    }, { get: (target, key) => target[key] ?? (async () => null) });
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function (value = '') { this.returnValue = value; this.open = false; this.dispatchEvent(new window.Event('close')); };
    window.eval(source);
    await window.rendererReady;
    if (english) window.nexoI18n.setLang('en');
    const $ = (selector) => window.document.querySelector(selector);
    const click = async (selector) => { $(selector).click(); await sleep(20); };
    const show = async (patch) => { Object.assign(state, patch); await click('#btnMobileSync'); };
    await click('#btnMobileSync');
    return { $, click, show, calls, state, window };
}
const visible = (node) => !node.classList.contains('hidden');

test('tela: pede confirmação para baixar, mostra cada estado e o QR Code, e desliga', async (t) => {
    const { $, click, show, calls } = await mountHub(t, { remote: { enabled: false, installed: false, status: 'off', url: '', error: '', downloadMB: 56 } });
    assert.ok(visible($('#mobileRemoteBox')));
    assert.equal($('#mobileRemotePill').textContent, 'Desligado');
    assert.match($('#mobileRemoteBox').textContent, /O jogo continua usando a internet da sua casa/);

    await click('#btnMobileRemoteToggle');
    const message = $('#nxConfirmMsg').textContent;
    assert.match(message, /56 MB/);
    assert.match(message, /github\.com\/cloudflare/);
    await click('[data-nx-confirm="cancel"]');
    assert.deepEqual(calls, []);
    await click('#btnMobileRemoteToggle');
    await click('[data-nx-confirm="ok"]');
    assert.deepEqual(calls, ['liga']);
    assert.equal($('#mobileRemotePill').textContent, 'Conectando');
    assert.equal($('#btnMobileRemoteToggle').textContent, 'Desligar fora de casa');

    const remote = { enabled: true, installed: true, status: 'installing', percent: 37, url: '', error: '', downloadMB: 56 };
    await show({ remote });
    assert.equal($('#mobileRemotePill').textContent, 'Baixando 37%');
    await show({ remote: { ...remote, status: 'on', url: URL_A }, remoteQrSvg: '<svg/>', remotePairUrl: `${URL_A}/?pair=abc` });
    assert.equal($('#mobileRemotePill').textContent, 'Ligado');
    assert.ok(visible($('#mobileRemotePair')));
    assert.match($('#mobileRemoteQr').getAttribute('src'), /^data:image\/svg/);
    assert.equal($('#mobileRemoteUrlVal').textContent, `${URL_A}/?pair=abc`);
    assert.match($('#mobileRemotePair').textContent, /O endereço muda quando o PC reinicia/);
    await show({ remote: { ...remote, status: 'retrying', error: 'O endereço parou de responder.' } });
    assert.equal($('#mobileRemotePill').textContent, 'Tentando de novo');
    assert.equal(visible($('#mobileRemotePair')), false);
    assert.equal(visible($('#btnMobileRemoteRetry')), false);
    await show({ remote: { ...remote, status: 'error', error: 'Falta baixar o programa de conexão. Desligue e ligue de novo para baixar.' } });
    assert.equal($('#mobileRemotePill').textContent, 'Erro');
    assert.match($('#mobileRemoteMsg').textContent, /Desligue e ligue de novo/);
    assert.ok(visible($('#btnMobileRemoteRetry')));

    await click('#btnMobilePushTest');
    await click('#btnMobileRemoteToggle');
    assert.deepEqual(calls, ['liga', 'teste', 'desliga']);
    await show({ running: false });
    assert.equal(visible($('#mobileRemoteBox')), false);
});

test('tela: firewall bloqueando mostra o aviso e o botão, que só some quando o Windows libera', async (t) => {
    const { $, click, show, calls, state } = await mountHub(t, { remote: { enabled: false, installed: true, status: 'off' } });
    assert.equal(visible($('#mobileFirewallBox')), false);
    for (const firewall of ['unknown', 'open']) {
        await show({ firewall });
        assert.equal(visible($('#mobileFirewallBox')), false, firewall);
    }
    await show({ firewall: 'blocked' });
    assert.ok(visible($('#mobileFirewallBox')));
    assert.match($('#mobileFirewallBox').textContent, /O Windows está bloqueando o celular/);

    state.denyReason = 'denied';
    await click('#btnMobileFirewallAllow');
    assert.match($('#toastStack').textContent, /escolha Sim/);
    assert.ok(visible($('#mobileFirewallBox')));
    assert.equal($('#btnMobileFirewallAllow').disabled, false);
    state.nextFirewall = 'open';
    await click('#btnMobileFirewallAllow');
    assert.match($('#toastStack').textContent, /Celular liberado no Windows/);
    assert.equal(visible($('#mobileFirewallBox')), false);
    assert.deepEqual(calls, ['libera', 'libera']);

    // Recusa total: liberar não adiantaria, então explica sem oferecer o botão.
    await show({ firewall: 'locked' });
    assert.ok(visible($('#mobileFirewallBox')));
    assert.equal(visible($('#btnMobileFirewallAllow')), false);
    await show({ running: false });
    assert.equal(visible($('#mobileFirewallBox')), false);
});

test('tela em inglês: nenhum texto novo fica em português', async (t) => {
    const source = read('src/electron/renderer.js');
    const block = source.slice(source.indexOf('const FIREWALL_VIEW'), source.indexOf('function renderMobileSyncModal'));
    const texts = [...block.matchAll(/(?:label|msg|title|confirmLabel): '([^']+)'/g)].map((m) => m[1]);
    texts.push(...[...block.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]));
    texts.push(...[...read('src/headless/remote-tunnel.mjs').matchAll(/^ {4}\w+: '([^']+\.)',$/gm)].map((m) => m[1]));
    const html = read('src/electron/renderer.html');
    const doc = new JSDOM(html.slice(html.indexOf('<section class="mobile-remote'), html.indexOf('<div class="mobile-acc-grid"'))).window.document;
    for (const node of doc.querySelectorAll('h4, button, p, .mobile-lbl')) if (node.textContent.trim()) texts.push(node.textContent.trim());
    texts.push('Liberar o celular', 'Celular liberado no Windows. Leia o QR Code de novo.', ...[...block.matchAll(/^ {4}(?:denied|'still-blocked'|failed): '([^']+)',$/gm)].map((m) => m[1]));
    texts.push('Baixando 37%', 'Tamanho: 56 MB. Origem: github.com/cloudflare.', 'Não foi possível baixar o programa de conexão: HTTP 404.');
    assert.ok(texts.length > 25, String(texts.length));
    const { window } = await mountHub(t, { remote: { enabled: false, installed: true, status: 'off' }, english: true });
    for (const text of texts) if (text !== 'Celular') assert.notEqual(window.nexoI18n.t(text), text, text);
});
