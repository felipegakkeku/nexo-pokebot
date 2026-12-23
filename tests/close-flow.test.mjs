import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildClosePrompt, createCloseFlow, decideClose, isFarmingAccount, isFarmingStatus } from '../src/desktop/close-flow.mjs';

const base = { source: 'window', farming: 2, hasTray: true, closeAction: 'ask', ending: false };
const mainSrc = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const slice = (from, to) => {
    const start = mainSrc.indexOf(from);
    const end = mainSrc.indexOf(to, start);
    assert.ok(start !== -1 && end !== -1, `trecho ausente: ${from}`);
    return mainSrc.slice(start, end);
};
const tick = () => new Promise((r) => setImmediate(r));

test('decideClose: só pergunta com conta farmando, sem escolha lembrada e fora de uma saída', () => {
    const cases = [
        [{}, 'ask'],
        [{ farming: 0 }, 'quit'],
        [{ farming: 0, closeAction: 'tray' }, 'quit'],
        [{ ending: true }, 'quit'],
        [{ ending: true, closeAction: 'tray' }, 'quit'],
        [{ closeAction: 'quit' }, 'quit'],
        [{ closeAction: 'tray' }, 'background'],
        [{ closeAction: 'tray', hasTray: false }, 'ask'],
        [{ hasTray: false }, 'ask'],
        [{ source: 'tray' }, 'ask'],
        [{ source: 'tray', closeAction: 'tray' }, 'quit'],
        [{ source: 'tray', closeAction: 'quit' }, 'quit'],
        [{ source: 'tray', farming: 0 }, 'quit'],
    ];
    for (const [patch, expected] of cases) assert.equal(decideClose({ ...base, ...patch }), expected, JSON.stringify(patch));
    assert.deepEqual(['connected', 'connecting', 'bridge', 'paused', 'standby', 'error', 'disconnected', undefined].map(isFarmingStatus),
        [true, true, true, false, false, false, false, false]);
});

test('pergunta: Esc e Enter mantêm o farm; sem bandeja oferece minimizar e não oferece lembrar', () => {
    const tray = buildClosePrompt({ farming: 1, hasTray: true });
    assert.deepEqual(tray.buttons, ['Continuar na bandeja', 'Encerrar o farm']);
    assert.equal(tray.defaultId, 0);
    assert.equal(tray.cancelId, 0);
    assert.equal(tray.checkboxLabel, 'Lembrar minha escolha');
    assert.match(tray.message, /^Uma conta está/);
    const noTray = buildClosePrompt({ farming: 3, hasTray: false });
    assert.equal(noTray.buttons[0], 'Minimizar');
    assert.equal('checkboxLabel' in noTray, false);
    assert.match(noTray.message, /^3 contas estão/);
    assert.doesNotMatch(JSON.stringify([tray, noTray]), /—/);
});

function setup(patch = {}) {
    const s = { ...base, ...patch, asked: [], remembered: [], kept: 0, quits: 0 };
    s.flow = createCloseFlow({
        getState: () => ({ farming: s.farming, hasTray: s.hasTray, closeAction: s.closeAction, ending: s.ending }),
        ask: (options) => new Promise((resolve, reject) => s.asked.push({ options, resolve, reject })),
        remember: (a) => s.remembered.push(a),
        keepFarming: () => { s.kept += 1; },
        quit: () => { s.quits += 1; },
    });
    return s;
}

test('fluxo: cliques repetidos no X abrem uma pergunta só, e dá para perguntar de novo depois', async () => {
    const s = setup();
    const first = s.flow.request('window');
    void s.flow.request('window');
    void s.flow.request('tray');
    assert.equal(s.asked.length, 1);
    assert.equal(s.flow.isAsking(), true);
    s.asked[0].resolve({ response: 0, checkboxChecked: false });
    await first;
    assert.deepEqual([s.kept, s.quits, s.remembered.length, s.flow.isAsking()], [1, 0, 0, false]);
    const second = s.flow.request('window');
    assert.equal(s.asked.length, 2);
    s.asked[1].resolve({ response: 1, checkboxChecked: true });
    await second;
    assert.deepEqual([s.kept, s.quits, s.remembered], [1, 1, ['quit']]);
});

test('fluxo: lembrar a bandeja, falha do diálogo e saída por outro caminho', async () => {
    const s = setup();
    const p = s.flow.request('window');
    s.asked[0].resolve({ response: 0, checkboxChecked: true });
    await p;
    assert.deepEqual(s.remembered, ['tray']);

    const broken = setup();
    const b = broken.flow.request('window');
    broken.asked[0].reject(new Error('sem diálogo'));
    await b;
    assert.equal(broken.quits, 1, 'o usuário sempre consegue fechar');

    // Atualização chama app.quit() com a pergunta aberta: o diálogo fecha e a resposta não vale
    const upd = setup();
    const u = upd.flow.request('window');
    upd.flow.cancel();
    assert.equal(upd.asked[0].options.signal.aborted, true);
    upd.asked[0].resolve({ response: 0, checkboxChecked: true });
    await u;
    assert.deepEqual([upd.kept, upd.quits, upd.remembered.length], [0, 0, 0]);
});

test('conta caída com nova tentativa marcada ainda conta como farmando', () => {
    const retry = { serverHealth: { reconnectAt: 123 } };
    assert.equal(isFarmingAccount({ status: 'error', gameIntel: retry }), true);
    assert.equal(isFarmingAccount({ status: 'standby' }), true);
    assert.equal(isFarmingAccount({ status: 'connected' }), true);
    assert.equal(isFarmingAccount({ status: 'error', gameIntel: { serverHealth: { reconnectAt: null } } }), false);
    assert.equal(isFarmingAccount({ status: 'paused', gameIntel: retry }), false);
    assert.equal(isFarmingAccount(undefined), false);
});

// Executa os trechos reais do main.mjs com uma janela falsa
function mainHarness({ statuses = {}, tray = true, visible = true, minimized = false } = {}) {
    const s = { calls: [], dialogs: [], handlers: {}, statuses, visible, minimized };
    const win = {
        isDestroyed: () => false,
        isVisible: () => s.visible,
        isMinimized: () => s.minimized,
        hide: () => { s.visible = false; s.calls.push('hide'); },
        minimize: () => s.calls.push('minimize'),
        on: (ev, fn) => { s.handlers[ev] = fn; },
    };
    const ctx = {
        createCloseFlow, isFarmingAccount, Date, Boolean,
        ACCOUNT_IDS: [1, 2, 3, 4],
        accountLiteSnapshot: (acc) => { if (s.statuses[acc] === 'throw') throw new Error('x'); return { status: s.statuses[acc] }; },
        tray: tray ? { isDestroyed: () => false } : null,
        mainWindow: win,
        updateState: { status: 'idle' },
        isQuitting: false,
        closeAction: 'ask',
        setCloseAction: (a) => { ctx.closeAction = a; },
        closeExtraWindows: () => s.calls.push('extras'),
        scheduleEcoHubRelease: () => s.calls.push('release'),
        app: { quit: () => s.calls.push('quit') },
        dialog: { showMessageBox: (...args) => new Promise((resolve) => s.dialogs.push({ owner: args.length > 1 ? args[0] : null, resolve })) },
    };
    runInNewContext(slice('const hasTrayIcon =', '// Eco de RAM: sem jogo'), ctx);
    runInNewContext(slice("    mainWindow.on('close', (ev)", '    mainWindow.webContents.on('), ctx);
    s.ctx = ctx;
    s.win = win;
    s.close = () => {
        const ev = { prevented: false, preventDefault() { this.prevented = true; } };
        s.handlers.close(ev);
        return ev.prevented;
    };
    return s;
}

test('main.mjs: X com conta farmando pergunta e a bandeja usa o hide do minimizar', async () => {
    const s = mainHarness({ statuses: { 1: 'paused', 2: 'connecting', 3: 'throw' } });
    assert.equal(s.close(), true);
    assert.equal(s.close(), true);
    assert.equal(s.dialogs.length, 1);
    assert.equal(s.dialogs[0].owner, s.win);
    assert.deepEqual(s.calls, []);
    s.dialogs[0].resolve({ response: 0, checkboxChecked: false });
    await tick();
    assert.deepEqual(s.calls, ['hide', 'release']);
    assert.equal(s.ctx.isQuitting, false);
});

test('main.mjs: encerrar sai por app.quit sem esperar o renderer nem as outras janelas', async () => {
    const s = mainHarness({ statuses: { 1: 'bridge' } });
    s.close();
    s.dialogs[0].resolve({ response: 1, checkboxChecked: false });
    await tick();
    assert.deepEqual(s.calls, ['hide', 'quit']);
    assert.equal(s.ctx.isQuitting, true);
    // Sem conta farmando: direto, e também por app.quit (janela de live oculta segurava o window-all-closed)
    const idle = mainHarness({ statuses: { 1: 'paused', 2: 'error' } });
    idle.close();
    assert.deepEqual([idle.dialogs.length, idle.calls], [0, ['hide', 'quit']]);
});

test('main.mjs: saída em curso, atualização e desligamento do Windows nunca perguntam', () => {
    const quitting = mainHarness({ statuses: { 1: 'connected' } });
    quitting.ctx.isQuitting = true;
    assert.equal(quitting.close(), false, 'a janela fecha sem ser segurada');
    const updating = mainHarness({ statuses: { 1: 'connected' } });
    updating.ctx.updateState = { status: 'applying' };
    updating.close();
    const shutdown = mainHarness({ statuses: { 1: 'connected' } });
    shutdown.handlers['query-session-end']();
    shutdown.close();
    for (const s of [quitting, updating, shutdown]) assert.equal(s.dialogs.length, 0);
    assert.deepEqual(updating.calls, ['hide', 'quit']);
    assert.deepEqual(shutdown.calls, ['hide', 'quit']);
});

test('main.mjs: sem bandeja minimiza, e janela minimizada não vira dona da pergunta', async () => {
    const s = mainHarness({ statuses: { 1: 'connected' }, tray: false, minimized: true });
    s.close();
    assert.equal(s.dialogs[0].owner, null);
    s.dialogs[0].resolve({ response: 0, checkboxChecked: false });
    await tick();
    assert.deepEqual(s.calls, ['minimize', 'release']);
});

test('main.mjs: bandeja passa pelo fluxo, oferece desfazer e a saída fecha a pergunta', () => {
    assert.match(slice("label: 'Sair do Nexo PokeBot'", ']);'), /closeFlow\.request\('tray'\)/);
    assert.match(slice("label: 'Ao fechar com conta farmando'", "label: 'Passar todas para o Modo Eco'"), /setCloseAction\(action\)/);
    assert.match(slice('const updSig =', 'const sig ='), /closeAction/);
    assert.match(slice("app.on('before-quit'", 'stopAutoChestWatcher();'), /closeFlow\.cancel\(\)/);
    assert.match(slice('function canReleaseHub()', 'function scheduleEcoHubRelease()'), /closeFlow\.isAsking\(\)/);
});

test('main.mjs: desligamento do Windows roda a limpeza do before-quit', () => {
    const s = mainHarness({ statuses: { 1: 'connected' } });
    s.handlers['session-end']();
    assert.deepEqual([s.ctx.isQuitting, s.calls, s.dialogs.length], [true, ['quit'], 0]);
});
