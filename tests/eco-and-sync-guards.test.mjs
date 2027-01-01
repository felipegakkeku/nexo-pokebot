// Testes de guarda para resolveMaxSales, /api/snapshots?lite=1 e rollback de btnModeAssumeMobile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { resolveMaxSales } from '../src/headless/market-base.mjs';
import { createMobileSyncServer } from '../src/headless/mobile-sync.mjs';

const htmlPath = path.resolve(process.cwd(), 'src/headless/mobile-hub.html');
const rawHtml = fs.readFileSync(htmlPath, 'utf8');

test('resolveMaxSales: clamp, fallback, eco/daemon flags e precedencia', () => {
    assert.equal(resolveMaxSales({ NEXO_MARKET_MAX_SALES: '500' }), 1000);
    assert.equal(resolveMaxSales({ NEXO_MARKET_MAX_SALES: '99999' }), 50000);
    assert.equal(resolveMaxSales({ NEXO_MARKET_MAX_SALES: 'abc' }), 50000);
    assert.equal(resolveMaxSales({ NEXO_MARKET_MAX_SALES: 'abc', NEXO_ECO: '1' }), 10000);
    assert.equal(resolveMaxSales({ NEXO_ECO: '1' }), 10000);
    assert.equal(resolveMaxSales({ NEXO_MOBILE_DAEMON: '1' }), 10000);
    assert.equal(resolveMaxSales({}), 50000);
    assert.equal(resolveMaxSales({ NEXO_MARKET_MAX_SALES: '2500', NEXO_ECO: '1' }), 2500);
});

test('/api/snapshots: contrato ?lite=1 e exigencia de autenticacao', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-sync-lite-'));
    const calls = [];
    const ctrl1 = {
        getSnapshot: (opts) => {
            calls.push(opts);
            return {
                version: '1.0.26',
                status: 'connected',
                trainer: { nick: 'Ash', level: 42, gold: 1000 },
                config: {},
            };
        },
    };
    const controllers = new Map([[1, ctrl1]]);

    const srv = await createMobileSyncServer({
        getControllers: () => controllers,
        role: 'mobile',
        host: '127.0.0.1',
        port: 0,
        dataRoot: dir,
        deviceName: 'LiteTestDevice',
    });

    t.after(async () => {
        await srv.close();
        rmSync(dir, { recursive: true, force: true });
    });

    const base = srv.url;

    const unauth = await fetch(`${base}/api/snapshots?lite=1`);
    assert.equal(unauth.status, 401);
    assert.equal(calls.length, 0);

    const tokenRes = await fetch(`${base}/api/local-token`).then((r) => r.json());
    assert.equal(tokenRes.ok, true);
    const headers = { Authorization: `Bearer ${tokenRes.token}` };

    const checkQuery = async (query, expected) => {
        calls.length = 0;
        const res = await fetch(`${base}/api/snapshots${query}`, { headers });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.ok, true);
        assert.equal(calls.length, 1);
        assert.deepEqual(calls[0], expected);
    };

    await checkQuery('?lite=1', {
        includeHunts: false,
        advisorLists: false,
        includeCatalogs: false,
        lite: true,
    });
    await checkQuery('', {
        includeHunts: false,
        advisorLists: true,
        includeCatalogs: false,
        lite: false,
    });
    await checkQuery('?lite=0', {
        includeHunts: false,
        advisorLists: true,
        includeCatalogs: false,
        lite: false,
    });
    await checkQuery('?lite=true', {
        includeHunts: false,
        advisorLists: true,
        includeCatalogs: false,
        lite: false,
    });
});

const fakeBundle = (session = { nick: 'Teste', token: 'token-falso' }) => ({
    schema: 'nexo-sync-v1',
    accounts: { 1: { session, config: { caidosEnabled: true } } },
});

function createAssumeMobileDom({
    handoffResponse = { ok: true, pausedAccounts: [1, 2], bundle: fakeBundle() },
    saveResult = true,
    farmRunning = false,
    lastError = '',
    failActionAccounts = [],
    inApp = true,
    execCopy = null,
} = {}) {
    const actionCalls = [];
    const steps = [];
    const saved = [];
    const downloads = [];
    const patchedHtml = rawHtml
        .replace('<script src="/farm-presets.js"></script>', '<script>window.nexoFarmPresets = {};</script>');

    const dom = new JSDOM(patchedHtml, {
        url: 'http://127.0.0.1:3000/',
        runScripts: 'dangerously',
        beforeParse(win) {
            const origSetTimeout = win.setTimeout.bind(win);
            win.setTimeout = (fn, ms, ...args) => origSetTimeout(fn, ms === 400 ? 0 : ms, ...args);
            win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
            win.URL.createObjectURL = () => 'blob:teste';
            win.URL.revokeObjectURL = () => {};
            win.HTMLAnchorElement.prototype.click = function click() { downloads.push(this.download); };
            if (execCopy) win.document.execCommand = execCopy;
            if (inApp) win.NexoAndroid = {
                hasLocalRuntime: () => true,
                saveHandoffForLocalFarm: (json) => {
                    saved.push(JSON.parse(json));
                    steps.push('save');
                    return saveResult;
                },
                stopLocalFarm: () => { steps.push('stop'); },
                startLocalFarm: () => {},
                isLocalFarmRunning: () => farmRunning,
                openLocalHub: () => { steps.push('open'); },
                getLastLocalFarmError: () => lastError,
            };
            win.fetch = async (url, init = {}) => {
                const u = String(url);
                if (u === '/api/info') {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({ ok: true, role: 'pc', deviceName: 'TestPC', authRequired: false }),
                    };
                }
                if (u === '/api/local-token') {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({ ok: true, token: 'test-token', role: 'pc', deviceName: 'TestPC' }),
                    };
                }
                if (u.startsWith('/api/snapshots')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({
                            ok: true,
                            role: 'pc',
                            deviceName: 'TestPC',
                            accounts: {},
                            accountsSummary: [],
                        }),
                    };
                }
                if (u.startsWith('/api/hunts')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({ ok: true, hunts: [] }),
                    };
                }
                if (u === '/api/sync/handoff-out') {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => handoffResponse,
                    };
                }
                if (u === '/api/action') {
                    const body = init.body ? JSON.parse(init.body) : {};
                    actionCalls.push(body);
                    steps.push(`volta-${body.account}`);
                    if (failActionAccounts.includes(body.account)) {
                        throw new Error(`rollback failed for ${body.account}`);
                    }
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({ ok: true }),
                    };
                }
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ ok: true }),
                };
            };
        },
    });

    const toasts = () => [...dom.window.document.querySelectorAll('#toastHost .toast')].map((el) => el.textContent);
    return { dom, actionCalls, steps, saved, downloads, toasts };
}

async function flushAsync(turns = 10) {
    for (let i = 0; i < turns; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
    }
}

async function waitForButtonEnabled(btn, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (btn.disabled && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15));
    }
    await flushAsync(3);
}

test('btnModeAssumeMobile: rollback quando saveHandoffForLocalFarm retorna false', async (t) => {
    const { dom, actionCalls } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [1, 3], bundle: fakeBundle() },
        saveResult: false,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(actionCalls, [
        { account: 1, action: 'reconnect', payload: {} },
        { account: 3, action: 'reconnect', payload: {} },
    ]);
});

test('btnModeAssumeMobile: rollback quando startLocalFarm expira (timeout)', async (t) => {
    const { dom, actionCalls } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [2, 4], bundle: fakeBundle() },
        saveResult: true,
        farmRunning: false,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    const btn = dom.window.document.getElementById('btnModeAssumeMobile');
    btn.click();
    await waitForButtonEnabled(btn);

    assert.deepEqual(actionCalls, [
        { account: 2, action: 'reconnect', payload: {} },
        { account: 4, action: 'reconnect', payload: {} },
    ]);
});

test('btnModeAssumeMobile: fallback para accounts quando pausedAccounts ausente', async (t) => {
    const { dom, actionCalls } = createAssumeMobileDom({
        handoffResponse: { ok: true, accounts: [1, 2], bundle: fakeBundle() },
        saveResult: false,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(actionCalls, [
        { account: 1, action: 'reconnect', payload: {} },
        { account: 2, action: 'reconnect', payload: {} },
    ]);
});

test('btnModeAssumeMobile: ignora entradas invalidas (0, NaN, -1)', async (t) => {
    const { dom, actionCalls } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [0, 'NaN', -1, 2, null, 4], bundle: fakeBundle() },
        saveResult: false,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(actionCalls, [
        { account: 2, action: 'reconnect', payload: {} },
        { account: 4, action: 'reconnect', payload: {} },
    ]);
});

test('btnModeAssumeMobile: erro em uma conta nao bloqueia rollback das demais', async (t) => {
    const { dom, actionCalls } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [1, 2, 3], bundle: fakeBundle() },
        saveResult: false,
        failActionAccounts: [2],
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(actionCalls, [
        { account: 1, action: 'reconnect', payload: {} },
        { account: 2, action: 'reconnect', payload: {} },
        { account: 3, action: 'reconnect', payload: {} },
    ]);
});

test('btnModeAssumeMobile: sem conta conectada no PC, nada vai para o celular e o PC volta a farmar', async (t) => {
    const { dom, steps, toasts } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [1], bundle: fakeBundle(null) },
        farmRunning: true,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(steps, ['volta-1']);
    assert.ok(toasts().some((text) => text.startsWith('Nenhuma conta está conectada no PC')));
});

test('btnModeAssumeMobile: entrega leva as contas pausadas e abre o farm do celular', async (t) => {
    const { dom, steps, saved } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [1], bundle: fakeBundle() },
        farmRunning: true,
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    dom.window.document.getElementById('btnModeAssumeMobile').click();
    await flushAsync(8);

    assert.deepEqual(steps, ['save', 'open']);
    assert.deepEqual(saved[0].bundle.pausedAccounts, [1]);
    assert.equal(saved[0].bundle.accounts[1].session.token, 'token-falso');
});

test('btnModeAssumeMobile: se o farm não abre, a entrega é cancelada antes de devolver as contas ao PC', async (t) => {
    const { dom, steps, saved } = createAssumeMobileDom({
        handoffResponse: { ok: true, pausedAccounts: [2, 4], bundle: fakeBundle() },
    });
    t.after(() => dom.window.close());

    await flushAsync(6);
    const btn = dom.window.document.getElementById('btnModeAssumeMobile');
    btn.click();
    await waitForButtonEnabled(btn);

    assert.deepEqual(steps, ['save', 'save', 'stop', 'volta-2', 'volta-4']);
    assert.deepEqual(saved[1], { bundle: {} });
});

const LAST_RESORT = 'Não deu para copiar sozinho. O texto está no campo abaixo: selecione tudo e copie.';
for (const [name, button, options, expected] of [
    ['app sem área de transferência não diz que salvou', 'btnExportBundle', { inApp: true }, { toast: LAST_RESORT, files: 0 }],
    ['app copia pelo campo de texto', 'btnExportBundle', { inApp: true, execCopy: () => true }, { toast: 'Contas copiadas.', files: 0 }],
    ['navegador baixa o arquivo', 'btnExportBundle', { inApp: false }, { toast: 'Cópia das contas salva.', files: 1 }],
    ['copiar sem conseguir avisa', 'btnPcQuickExport', { inApp: false }, { toast: LAST_RESORT, files: 0 }],
]) {
    test(`cópia das contas: ${name}`, async (t) => {
        const { dom, downloads, toasts } = createAssumeMobileDom({
            handoffResponse: { ok: true, pausedAccounts: [], bundle: fakeBundle() },
            ...options,
        });
        t.after(() => dom.window.close());

        await flushAsync(6);
        dom.window.document.getElementById(button).click();
        await flushAsync(6);

        assert.deepEqual(toasts(), [expected.toast]);
        assert.equal(downloads.length, expected.files);
        assert.match(dom.window.document.getElementById('bundleInput').value, /token-falso/);
    });
}
