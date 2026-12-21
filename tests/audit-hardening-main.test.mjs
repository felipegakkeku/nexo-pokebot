import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const MAIN_PATH = join(process.cwd(), 'src', 'electron', 'main.mjs');
const PRELOAD_PATH = join(process.cwd(), 'src', 'electron', 'webview-preload.cjs');

const mainSrc = readFileSync(MAIN_PATH, 'utf8');
const preloadSrc = readFileSync(PRELOAD_PATH, 'utf8');

function extractSlice(src, startMarker, endMarker) {
    const start = src.indexOf(startMarker);
    assert.ok(start !== -1, `Marcador inicial nao encontrado: ${startMarker}`);
    const end = src.indexOf(endMarker, start);
    assert.ok(end !== -1, `Marcador final nao encontrado: ${endMarker}`);
    return src.slice(start, end);
}

test('ipcOn captura excecao sincrona e rejeicao assincrona sem derrubar o main process', async () => {
    const block = extractSlice(
        mainSrc,
        'const guardIpc = (channel, fn) =>',
        "ipcHandle('hub:jornada-get'",
    );

    const onListeners = new Map();
    const handleListeners = new Map();
    const errors = [];

    const ctx = {
        trustedSender: () => true,
        bootSignalStage: 'hub',
        writeBootSignal: () => {},
        ipcMain: {
            on: (ch, fn) => onListeners.set(ch, fn),
            handle: (ch, fn) => handleListeners.set(ch, fn),
        },
        console: {
            warn: () => {},
            error: (...args) => errors.push(args),
        },
    };

    runInNewContext(
        `${block}
        ipcOn('test:sync-throw', () => { throw new Error('sync boom'); });
        ipcOn('test:async-reject', async () => { throw new Error('async boom'); });
        ipcHandle('test:handle-sync-throw', () => { throw new Error('handle sync boom'); });
        ipcHandle('test:handle-async-reject', async () => { throw new Error('handle async boom'); });
        ipcHandle('test:handle-ok', () => ({ ok: true }));
        `,
        ctx,
    );

    const fakeEvent = { senderFrame: { url: 'file:///hub.html' } };

    // ipcOn: sync throw nao propaga
    assert.doesNotThrow(() => {
        onListeners.get('test:sync-throw')(fakeEvent);
    });

    // ipcOn: async rejection eh tratada via .catch
    assert.doesNotThrow(() => {
        onListeners.get('test:async-reject')(fakeEvent);
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(errors.length, 2);
    assert.match(String(errors[0][0]), /test:sync-throw/);
    assert.match(String(errors[1][0]), /test:async-reject/);

    // ipcHandle: loga e rejeita de forma limpa
    await assert.rejects(
        () => handleListeners.get('test:handle-sync-throw')(fakeEvent),
        /handle sync boom/,
    );
    await assert.rejects(
        () => handleListeners.get('test:handle-async-reject')(fakeEvent),
        /handle async boom/,
    );
    assert.deepEqual({ ...(await handleListeners.get('test:handle-ok')(fakeEvent)) }, { ok: true });
    assert.equal(errors.length, 4);
});

test('loadLiveWatchState rejeita followed quando for array ou nao-objeto', () => {
    const fnSrc = extractSlice(
        mainSrc,
        'function loadLiveWatchState()',
        'function saveLiveWatchState()',
    );

    const runWithRaw = (rawJson) => {
        const ctx = {
            LIVE_WATCH_STATE_PATH: '/tmp/live-watch.json',
            readFileSync: () => JSON.stringify(rawJson),
            readJsonRecovering: () => JSON.parse(JSON.stringify(rawJson)),
            warnStateRecovered: () => {},
        };
        return runInNewContext(`${fnSrc}; loadLiveWatchState();`, ctx);
    };

    const resArray = runWithRaw({ watched: {}, followed: ['chan1'] });
    assert.equal(Array.isArray(resArray.followed), false);
    assert.deepEqual({ ...resArray.followed }, {});

    const resNull = runWithRaw({ watched: {}, followed: null });
    assert.deepEqual({ ...resNull.followed }, {});

    const resValid = runWithRaw({ watched: {}, followed: { '1:chan': 1000 } });
    assert.deepEqual({ ...resValid.followed }, { '1:chan': 1000 });
});

test('hub:auto-col-preview e hub:webview-session usam optional chaining seguro', () => {
    assert.match(
        mainSrc,
        /ipcHandle\('hub:auto-col-preview',\s*\(_ev,\s*\{\s*account,\s*rule\s*\}\s*=\s*\{\}\)\s*=>\s*servers\.get\(Number\(account\)\)\?\.instance\?\.controller\?\.previewAutoCollection\?\.\(rule\)\s*\?\?\s*null\)/,
    );
    assert.match(
        mainSrc,
        /if\s*\(entry\?\.instance\?\.controller\s*&&\s*rawSess\)\s*\{\s*entry\.instance\.controller\.syncWebviewSession\?\.\(rawSess\);/,
    );
});

test('hub:sound-set e hub:sound-reset garantem soundCfg.events como objeto nao-nulo e nao-array', () => {
    const soundBlock = extractSlice(
        mainSrc,
        "ipcHandle('hub:sound-set'",
        "ipcHandle('hub:sound-data'",
    );

    const handlers = new Map();
    const soundCfg = { enabled: true, volume: 0.8, gameVolume: 0.5, events: null };
    const ctx = {
        SOUND_EVENTS: ['shiny', 'boss'],
        soundCfg,
        defaultSoundCfg: () => ({ events: { shiny: { file: null }, boss: { file: null } } }),
        saveSoundCfg: () => {},
        broadcastSoundCfg: () => {},
        publicSoundCfg: () => soundCfg,
        removeSoundFile: () => {},
        setSoundFromLink: async () => ({ ok: true }),
        ipcHandle: (ch, fn) => handlers.set(ch, fn),
    };

    runInNewContext(soundBlock, ctx);

    // soundCfg.events = null nao deve quebrar hub:sound-set
    assert.doesNotThrow(() => {
        handlers.get('hub:sound-set')(null, { event: 'shiny', eventEnabled: false });
    });
    assert.equal(typeof soundCfg.events, 'object');
    assert.equal(Array.isArray(soundCfg.events), false);
    assert.equal(soundCfg.events.shiny.enabled, false);

    // soundCfg.events = [] nao deve quebrar hub:sound-reset
    soundCfg.events = [];
    assert.doesNotThrow(() => {
        handlers.get('hub:sound-reset')(null, { event: 'shiny' });
    });
    assert.equal(typeof soundCfg.events, 'object');
    assert.equal(Array.isArray(soundCfg.events), false);
    assert.ok(soundCfg.events.shiny);
});

test('webview-preload.cjs protege todo o listener message com try/catch', () => {
    const hookMatch = preloadSrc.match(/const MAIN_WORLD_HOOK = `[\s\S]*?`;\r?\n/);
    assert.ok(hookMatch, 'MAIN_WORLD_HOOK deve existir em webview-preload.cjs');
    const hookCode = runInNewContext(`${hookMatch[0]}; MAIN_WORLD_HOOK;`);

    const listeners = {};
    class FakeWS {
        constructor(url) {
            this.url = url;
            this.readyState = 0;
        }
        addEventListener(type, fn) {
            listeners[type] = fn;
        }
    }
    FakeWS.prototype.send = () => {};

    const ctx = {
        window: {
            WebSocket: FakeWS,
            postMessage: () => {
                throw new Error('postMessage failed');
            },
            __pbNeedCampoFeed: false,
        },
        document: {
            querySelector: () => null,
            addEventListener: () => {},
        },
        setTimeout: () => 0,
        clearTimeout: () => {},
        setInterval: () => 0,
        clearInterval: () => {},
    };
    ctx.window.window = ctx.window;

    runInNewContext(hookCode, ctx);

    const sock = new ctx.window.WebSocket('wss://pokeidle.io/ws');
    sock.send('ping');
    assert.equal(typeof listeners.message, 'function');

    // Getter que lanca erro ao acessar ev.data nao deve vazar excecao
    const badEvent = {};
    Object.defineProperty(badEvent, 'data', {
        get() {
            throw new Error('bad event data');
        },
    });
    assert.doesNotThrow(() => listeners.message(badEvent));

    // window.postMessage lancando erro dentro do match de tipo tambem deve ser capturado
    assert.doesNotThrow(() => listeners.message({ data: '{"t":"welcome"}' }));
});
