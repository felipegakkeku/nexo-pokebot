// Testes unitarios e de resiliencia do runner CLI headless (audit hardening).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCliBattleEvents, runHeadlessFarm } from '../src/headless/cli-runner.mjs';
import { ITEM_IDS, createFieldTracker, createStateMerger } from '../src/headless/protocol-engine.mjs';

function makeStats() {
    return {
        attacks: 0,
        heals: 0,
        revivesUsed: 0,
        playerDeaths: 0,
        kills: 0,
        xpGained: 0,
        goldGained: 0,
        ballsThrown: 0,
        captures: 0,
        shiniesCaptured: 0,
        pongs: 0,
    };
}

function makeTracker() {
    return {
        lastHuntSlug: null,
        lastPlayerDeathAt: 0,
        lastNormalReviveAt: 0,
        postRevivePokemonId: null,
        awaitingPostReviveHp: false,
    };
}

test('applyCliBattleEvents: morte de selvagem usa xpPokemon ?? xp ?? 0', () => {
    const field = createFieldTracker();
    const stats = makeStats();
    const tracker = makeTracker();

    applyCliBattleEvents({
        msg: {
            ev: [
                { k: 'morte', quem: 'selvagem', xpPokemon: 150, ouro: 40 },
                { k: 'morte', quem: 'selvagem', xp: 75, ouro: 10 },
                { k: 'morte', quem: 'selvagem', ouro: 5 },
            ],
        },
        field,
        stats,
        tracker,
        ts: 10_000,
    });

    assert.equal(stats.kills, 3);
    assert.equal(stats.xpGained, 225);
    assert.equal(stats.goldGained, 55);
});

test('applyCliBattleEvents: morte do jogador incrementa playerDeaths e atualiza lastPlayerDeathAt', () => {
    const field = createFieldTracker();
    const stats = makeStats();
    const tracker = makeTracker();

    applyCliBattleEvents({
        msg: { ev: [{ k: 'morte', quem: 'jogador' }] },
        field,
        stats,
        tracker,
        ts: 123_456,
    });

    assert.equal(stats.playerDeaths, 1);
    assert.equal(stats.kills, 0);
    assert.equal(tracker.lastPlayerDeathAt, 123_456);
});

test('applyCliBattleEvents: revive normal e max revive atualizam stats e tracker corretamente', () => {
    const field = createFieldTracker();
    const stats = makeStats();
    const tracker = makeTracker();
    const merger = createStateMerger();
    merger.merge({ activeId: 999 });

    applyCliBattleEvents({
        msg: { ev: [{ k: 'revive', itemId: ITEM_IDS.MAX_REVIVE, pokemonId: 10 }] },
        field,
        stats,
        tracker,
        merger,
        ts: 50_000,
    });

    assert.equal(stats.revivesUsed, 1);
    assert.equal(tracker.lastNormalReviveAt, 0);
    assert.equal(tracker.awaitingPostReviveHp, false);
    assert.equal(tracker.postRevivePokemonId, null);

    applyCliBattleEvents({
        msg: { ev: [{ k: 'revive', itemId: ITEM_IDS.REVIVE, pokemon: { id: 42 } }] },
        field,
        stats,
        tracker,
        merger,
        ts: 60_000,
    });

    assert.equal(stats.revivesUsed, 2);
    assert.equal(tracker.lastNormalReviveAt, 60_000);
    assert.equal(tracker.postRevivePokemonId, '42');
    assert.equal(tracker.awaitingPostReviveHp, true);

    const trackerFallback = makeTracker();
    applyCliBattleEvents({
        msg: { ev: [{ k: 'revive' }] },
        field,
        stats,
        tracker: trackerFallback,
        merger,
        ts: 70_000,
    });

    assert.equal(stats.revivesUsed, 3);
    assert.equal(trackerFallback.lastNormalReviveAt, 70_000);
    assert.equal(trackerFallback.postRevivePokemonId, '999');
    assert.equal(trackerFallback.awaitingPostReviveHp, true);
});

test('applyCliBattleEvents: isola erro por iteracao sem abortar eventos seguintes', () => {
    const stats = makeStats();
    const tracker = makeTracker();
    const throwingField = {
        applyBattleEvent(e) {
            if (e.boom) throw new Error('falha simulada');
            return false;
        },
    };

    applyCliBattleEvents({
        msg: {
            ev: [
                { k: 'ataque', boom: true },
                { k: 'morte', quem: 'selvagem', xp: 30 },
            ],
        },
        field: throwingField,
        stats,
        tracker,
        ts: 80_000,
    });

    assert.equal(stats.attacks, 0);
    assert.equal(stats.kills, 1);
    assert.equal(stats.xpGained, 30);
});

test('runHeadlessFarm: protege handleMessage e onMessage contra frames inesperados sem encerrar o processo', async () => {
    const OriginalWebSocket = globalThis.WebSocket;
    let activeSocket = null;

    class MockWebSocket {
        constructor() {
            this.readyState = 1;
            this.sent = [];
            this.listeners = new Map();
            activeSocket = this;
            queueMicrotask(() => {
                this.emit('open', {});
            });
        }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        send(data) {
            this.sent.push(data);
        }
        close(code = 1000, reason = '') {
            this.readyState = 3;
            this.emit('close', { code, reason });
        }
        emit(type, event) {
            for (const fn of this.listeners.get(type) || []) {
                fn(event);
            }
        }
    }

    globalThis.WebSocket = MockWebSocket;
    try {
        const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
        const payload = Buffer.from(JSON.stringify({ sub: '1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
        const fakeJwt = `${header}.${payload}.sig`;

        const runPromise = runHeadlessFarm(
            ['--nick', 'tester', '--token', fakeJwt, '--no-lives', '--duration', '1'],
            { disableBrowserProfileSync: true }
        );

        await new Promise((r) => setTimeout(r, 40));
        assert.ok(activeSocket, 'MockWebSocket deve ser instanciado');

        // Frame que lanca ao converter para string (Symbol) em onMessage
        activeSocket.emit('message', { data: Symbol('unexpected') });
        // JSON invalido
        activeSocket.emit('message', { data: '{bad-json' });
        // Primitivo JSON
        activeSocket.emit('message', { data: '123' });
        // Frame welcome com estado que forca erro interno se campo for invalido
        activeSocket.emit('message', {
            data: JSON.stringify({
                t: 'welcome',
                estado: { activeId: 1, pokemons: [{ id: 1, hp: 50, maxHp: 100 }] },
            }),
        });
        // Frame campo.init com getter lancando dentro de handleMessage (simulado via objeto malformado)
        activeSocket.emit('message', {
            data: JSON.stringify({ t: 'batalha', ev: [{ k: 'morte', quem: 'jogador' }, { k: 'revive' }] }),
        });
        // Frame pong valido apos frames problematicos
        activeSocket.emit('message', { data: JSON.stringify({ t: 'pong' }) });

        const exitCode = await runPromise;
        assert.equal(exitCode, 0);
    } finally {
        globalThis.WebSocket = OriginalWebSocket;
    }
});
