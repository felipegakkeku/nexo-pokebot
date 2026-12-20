import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { persistCurrentSession } from '../src/modules/telemetry.js';
import { liveRewards, stepKickChannel, resetLiveRateLimits } from '../src/modules/live-rewards.js';
import { normalizeText, parseNumber, parseSignedNumber } from '../src/modules/pure.js';
import { createScheduler } from '../src/modules/scheduler.js';
import { frameForDecision } from '../src/headless/drop-router.mjs';
import { makeConfig, makeState } from './fake-ctx.mjs';

const extractLoadJson = (mockStorage) => {
    const corePath = path.resolve('src/00-core.js');
    const source = fs.readFileSync(corePath, 'utf8');
    const match = source.match(/const loadJson = \(([\s\S]*?)\n    \};/);
    assert.ok(match, 'loadJson definition not found in src/00-core.js');
    const fnSource = `const loadJson = (${match[1]}\n    };\n    return loadJson;`;
    return new Function('localStorage', fnSource)(mockStorage);
};

test('loadJson: valida tipo do retorno contra fallback objeto ou array', () => {
    const store = new Map();
    const loadJson = extractLoadJson({
        getItem: (key) => (store.has(key) ? store.get(key) : null),
    });

    const objFallback = { ok: true };
    const arrFallback = ['default'];

    for (const raw of ['null', '0', '[]']) {
        store.set('k', raw);
        assert.equal(loadJson('k', objFallback), objFallback, `objeto deveria rejeitar ${raw}`);
    }
    store.set('k', '{}');
    assert.deepEqual(loadJson('k', objFallback), {});
    store.set('k', '{"a":1}');
    assert.deepEqual(loadJson('k', objFallback), { a: 1 });

    for (const raw of ['null', '0', '{}']) {
        store.set('k', raw);
        assert.equal(loadJson('k', arrFallback), arrFallback, `array deveria rejeitar ${raw}`);
    }
    store.set('k', '[]');
    assert.deepEqual(loadJson('k', arrFallback), []);
    store.set('k', '[1,2]');
    assert.deepEqual(loadJson('k', arrFallback), [1, 2]);
});

test('telemetry: persistCurrentSession recupera state.history corrompido antes de gravar', () => {
    for (const corrupted of [null, undefined, [], 'corrupted', 42]) {
        const saved = [];
        const ctx = {
            CONFIG: makeConfig(),
            state: makeState({
                history: corrupted,
                session: {
                    regionKey: 'Floresta - nivel 5',
                    targetName: 'Caterpie',
                    targetLevel: 5,
                    markerMeta: null,
                    pokemonName: 'Charmander',
                    pokemonLevel: 16,
                    pokemonTypes: ['FIRE'],
                    startedAt: Date.now() - 60_000,
                    startSnap: null,
                    latestSnap: null,
                    logKills: 5,
                    logXpPoke: 500,
                    logGold: 200,
                    minHpPercent: 100,
                },
            }),
            keys: { history: 'pokeidle_farm_benchmarks_v60' },
            storage: {
                saveJson: (key, val) => saved.push([key, val]),
            },
        };

        const record = persistCurrentSession(ctx, true);
        assert.ok(record, 'deveria retornar o registro persistido');
        assert.equal(typeof ctx.state.history, 'object');
        assert.equal(Array.isArray(ctx.state.history), false);
        assert.equal(ctx.state.history['Charmander__Floresta - nivel 5'], record);
        assert.equal(saved.length, 1);
        assert.equal(saved[0][1], ctx.state.history);
    }
});

test('live-rewards: callbacks onOpen e onClose do Kick WS capturam excecoes sem propagar', async () => {
    resetLiveRateLimits();
    let wsCreated = 0;
    const listeners = {};
    const fakeWs = {
        readyState: 0,
        addEventListener(type, fn) {
            listeners[type] = fn;
        },
        send() {
            throw new Error('ws send failure');
        },
        close() {},
    };

    const jsonRes = (body) => ({
        ok: true,
        status: 200,
        headers: {},
        async json() {
            return body;
        },
    });

    const ctx = {
        CONFIG: {
            live: {
                enabled: true,
                watchKick: true,
                autoRedeem: false,
                rewardTier: 'cheapest',
            },
        },
        state: makeState({ stats: { liveMinutesWatched: 0 } }),
        net: {
            paceMs: 0,
            createWebSocket() {
                wsCreated += 1;
                return fakeWs;
            },
            async fetch(url) {
                if (url.includes('/viewer/v1/token')) return jsonRes({ data: { token: 'viewer-tok' } });
                if (url.includes('/points')) return jsonRes({ data: { points: 100 } });
                if (url.includes('/rewards')) return jsonRes({ data: [] });
                if (url.includes('/me')) return jsonRes({ is_following: true });
                return jsonRes({ id: 123, livestream: { id: 456, is_live: true } });
            },
        },
    };

    try {
        await stepKickChannel(ctx, 'canal-teste', { token: 'auth-tok' });
        assert.equal(wsCreated, 1);
        assert.equal(typeof listeners.open, 'function');
        assert.equal(typeof listeners.close, 'function');

        fakeWs.readyState = 1;
        assert.doesNotThrow(() => listeners.open());
        assert.doesNotThrow(() => listeners.close());

        fakeWs.readyState = 0;
        await stepKickChannel(ctx, 'canal-teste', { token: 'auth-tok', force: true });
        assert.equal(wsCreated, 2, 'onClose deveria ter removido o socket para permitir reconexao');
    } finally {
        liveRewards.dispose(ctx);
        resetLiveRateLimits();
    }
});

test('pure: normalizeText, parseNumber e parseSignedNumber aceitam numeros sem lancar TypeError', () => {
    assert.equal(normalizeText(123), '123');
    assert.equal(normalizeText(null), '');
    assert.equal(parseNumber(42), 42);
    assert.equal(parseNumber(null), null);
    assert.equal(parseSignedNumber(-15), -15);
    assert.equal(parseSignedNumber(99), 99);
});

test('scheduler: rejeita everyMs invalido e isola excecao em onError', async () => {
    const scheduler = createScheduler({
        onError: () => {
            throw new Error('erro no handler');
        },
    });
    assert.throws(() => scheduler.add({ id: 'bad-nan', everyMs: NaN, run: () => {} }), RangeError);
    assert.throws(() => scheduler.add({ id: 'bad-zero', everyMs: 0, run: () => {} }), RangeError);
    assert.throws(() => scheduler.add({ id: 'bad-neg', everyMs: -50, run: () => {} }), RangeError);

    scheduler.add({
        id: 'throws',
        everyMs: 1000,
        runImmediately: true,
        run: () => {
            throw new Error('boom');
        },
    });
    await assert.doesNotReject(() => scheduler.tick());
    scheduler.dispose();
});

test('drop-router: frameForDecision rejeita pokemonId invalido ou nao positivo', () => {
    assert.equal(frameForDecision(NaN, { action: 'guardar' }), null);
    assert.equal(frameForDecision(0, { action: 'vender' }), null);
    assert.equal(frameForDecision(-5, { action: 'anunciar', price: 100, dias: 1 }), null);
    assert.equal(frameForDecision([NaN, 0, -1], { action: 'sacrifice' }), null);
    assert.deepEqual(frameForDecision([NaN, 12, -1], { action: 'sacrifice' }), {
        t: 'sacrificio.sacrificar',
        pokemonIds: [12],
    });
});
