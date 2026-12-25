import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { createAutoPauseWatch } from '../src/modules/farm-alerts.mjs';

const REASONS = ['other-place', 'game-closed', 'link-failed', 'game-crashed'];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

function account(t, options = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'pb-auto-pause-'));
    let nowMs = 1_700_000_000_000;
    let ws = null;
    const token = `x.${Buffer.from(JSON.stringify({ nick: 'Ash', exp: nowMs + 1e9 })).toString('base64url')}.x`;
    const controller = createHeadlessController({
        cwd: dir,
        configPath: join(dir, 'cfg.json'),
        nowFn: () => nowMs,
        disableHeadlessHuntGuide: true,
        disableBrowserProfileSync: true,
        disableVotePolling: true,
        resolveSession: () => ({ nick: 'Ash', token, provedor: 'pokeidle' }),
        wsFactory: () => {
            ws = { readyState: 1, send() {}, close() { this.readyState = 3; } };
            return ws;
        },
        ...options,
        initialConfig: { huntGuideMode: 'off', farmObjective: 'off', restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, liveEnabled: false, ...options.initialConfig },
    });
    t.after(() => { controller.stop(); rmSync(dir, { recursive: true, force: true }); });
    return {
        controller,
        connect() { controller.start(); ws.onopen?.(); },
        drop(code) { ws.onclose?.({ code }); },
        advance(ms) { nowMs += ms; },
        state() {
            const { status, autoPause } = controller.getSnapshot({ lite: true });
            return [status, autoPause?.reason ?? null];
        },
    };
}

test('jogo aberto em outro lugar (4001) sem standby: pausa com motivo; pausa da pessoa limpa o motivo', (t) => {
    const acc = account(t, { initialConfig: { standbyOn4001: false } });
    acc.connect();
    assert.equal(acc.state()[1], null);
    acc.drop(4001);
    assert.deepEqual(acc.state(), ['paused', 'other-place']);
    assert.equal(acc.controller.getSnapshot().autoPause.at, 1_700_000_000_000);
    acc.connect();
    assert.equal(acc.state()[1], null, 'voltou a farmar');
    acc.drop(4001);
    acc.controller.pause({ byUser: true });
    assert.deepEqual(acc.state(), ['paused', null]);
});

test('4001 com standby ligado volta sozinho e não é parada', (t) => {
    const acc = account(t, { initialConfig: { standbyOn4001: true } });
    acc.connect();
    acc.drop(4001);
    assert.deepEqual(acc.state(), ['standby', null]);
});

test('pausa pedida pela pessoa ou pelo app em nome dela não tem motivo', (t) => {
    const acc = account(t);
    acc.connect();
    acc.controller.pause({ byUser: true });
    assert.deepEqual(acc.state(), ['paused', null]);
    acc.connect();
    acc.controller.pause();
    assert.deepEqual(acc.state(), ['paused', null], 'login, importação e passar para o celular');
});

test('jogo embutido: fechar ou trocar de modo não avisa; queda repetida avisa', (t) => {
    const acc = account(t);
    acc.controller.attachExternalBridge({ send() {}, close() {} }).onDetach();
    assert.deepEqual(acc.state(), ['paused', null]);
    acc.controller.attachExternalBridge({ send() {}, close() {} }).onDetach({ crashed: true });
    assert.deepEqual(acc.state(), ['paused', 'game-crashed']);
});

test('janela do jogo no navegador: fechar e falhar ao ligar têm motivo próprio', async (t) => {
    let hooks = null;
    let fail = false;
    const acc = account(t, {
        browserBridgeFactory: async (opts) => {
            hooks = opts;
            if (fail) throw new Error('sem janela');
            return { close() {}, isReady: () => true, send: () => true };
        },
    });
    acc.controller.attachBrowser({ seedSession: false });
    await tick();
    hooks.onDetach();
    assert.deepEqual(acc.state(), ['paused', 'game-closed']);
    fail = true;
    acc.controller.attachBrowser({ seedSession: false });
    await tick();
    assert.deepEqual(acc.state(), ['paused', 'link-failed']);
});

test('aviso: espera, sai uma vez por parada e nunca na pausa da pessoa', () => {
    const watch = createAutoPauseWatch({ holdMs: 15_000 });
    const paused = (at) => ({ status: 'paused', autoPause: { reason: 'other-place', at } });
    assert.equal(watch(1, paused(1000), 10_000), null, 'ainda na espera');
    const event = watch(1, paused(1000), 16_000);
    assert.equal(event.title, 'A conta parou sozinha');
    assert.equal(event.section, 'connections');
    for (let now = 18_000; now < 3_600_000; now += 60_000) assert.equal(watch(1, paused(1000), now), null);
    assert.ok(watch(2, paused(1000), 16_000), 'cada conta avisa a sua');
    assert.equal(watch(1, { status: 'connected', autoPause: null }, 4_000_000), null);
    assert.ok(watch(1, paused(5_000_000), 5_015_000), 'outra parada avisa de novo');
    assert.equal(watch(3, { status: 'paused', autoPause: null }, 9_000_000), null);
    assert.equal(watch(3, null, 9_000_000), null);
});

test('main: a parada sozinha usa o aviso de conta, no PC e no celular', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    assert.match(main, /const stopped = watchAutoPause\(acc, snap, nowMs\);\s+if \(stopped\) fireAlert\('accWarn'/);
    assert.match(main, /onDetach\(\{ crashed: crashed === true \}\)/);
});

test('i18n: todo motivo tem tradução', (t) => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    t.after(() => dom.window.close());
    dom.window.nexoI18n.setLang('en');
    const seen = new Set();
    for (const reason of REASONS) {
        const { title, text } = createAutoPauseWatch({ holdMs: 0 })(1, { status: 'paused', autoPause: { reason, at: 1 } }, 2);
        const out = dom.window.nexoI18n.t(`${title} · ${text}`);
        assert.match(out, /^The account stopped by itself · [A-Z]/, reason);
        assert.doesNotMatch(out, /[ãçõéí]/, reason);
        seen.add(out);
    }
    assert.equal(seen.size, REASONS.length);
});
