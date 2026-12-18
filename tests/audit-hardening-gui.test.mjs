import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

setSecretKeyProvider(() => Buffer.alloc(32, 7));

function makeTestController(dir, extra = {}) {
    return createHeadlessController({
        cwd: dir,
        configPath: join(dir, 'headless-config.json'),
        disableBrowserProfileSync: true,
        resolveSession: () => ({
            nick: 'AuditTrainer',
            token: 'tok-audit-1',
            provedor: 'google',
            dispositivo: 'uuid-audit-1',
            prefs: {},
            payload: { nick: 'AuditTrainer', contaId: 99, provedor: 'google', exp: Date.now() + 3_600_000 },
            source: 'mock',
            cachePath: join(dir, 'sess.json'),
        }),
        ...extra,
    });
}

test('reset-stats limpa missedShinies no controlador e no snapshot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-audit-gui-'));
    const controller = makeTestController(dir);
    try {
        const bridge = controller.attachExternalBridge({
            isReady: () => true,
            sendFrame: () => true,
            close: () => {},
        }, { waitForWelcome: true });

        bridge.onFrame(JSON.stringify({
            t: 'welcome',
            estado: {
                cheio: true,
                nick: 'AuditTrainer',
                level: 50,
                gold: 10000,
                huntSlug: 'forest',
            },
        }));

        bridge.onFrame(JSON.stringify({
            t: 'campo.init',
            slug: 'forest',
            mobs: [
                { s: 1, p: 25, n: 'Pikachu', nv: 12, sh: true },
            ],
        }));

        bridge.onFrame(JSON.stringify({
            t: 'campo.init',
            slug: 'forest',
            mobs: [
                { s: 1, p: 4, n: 'Charmander', nv: 13, sh: true },
            ],
        }));

        assert.equal(controller.getMissedShinies().length, 1);
        assert.equal(controller.getSnapshot().missedShinies.length, 1);

        await controller.triggerAction('reset-stats');

        assert.equal(controller.getMissedShinies().length, 0);
        assert.equal(controller.getSnapshot().missedShinies.length, 0);
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('handleBattleEvents suporta msg.evento, e.evento e resiste a eventos e frames malformados', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-audit-gui-'));
    const controller = makeTestController(dir);
    try {
        const bridge = controller.attachExternalBridge({
            isReady: () => true,
            sendFrame: () => true,
            close: () => {},
        }, { waitForWelcome: false });

        bridge.onFrame(JSON.stringify({
            t: 'welcome',
            estado: {
                cheio: true,
                nick: 'AuditTrainer',
                level: 50,
                gold: 10000,
                huntSlug: 'forest',
            },
        }));

        // Fallback msg.evento como objeto
        bridge.onFrame(JSON.stringify({
            t: 'batalha',
            evento: { k: 'ataque' },
        }));
        assert.equal(controller.getSnapshot().stats.attacks, 1);

        // Fallback e.evento na deteccao de kind
        bridge.onFrame(JSON.stringify({
            t: 'batalha',
            evento: 'ataque',
        }));
        assert.equal(controller.getSnapshot().stats.attacks, 2);

        // Array ev com itens invalidos misturados a eventos validos (nao aborta os demais)
        bridge.onFrame(JSON.stringify({
            t: 'batalha',
            ev: [
                null,
                'malformado',
                123,
                { evento: 'ataque' },
                { k: 'bola', ballId: 2 },
            ],
        }));
        const snapAfterBatch = controller.getSnapshot();
        assert.equal(snapAfterBatch.stats.attacks, 3);
        assert.equal(snapAfterBatch.stats.ballsThrown, 1);
        assert.equal(snapAfterBatch.stats.ballUses[2], 1);

        // Frames malformados no onFrame nao derrubam o listener
        assert.doesNotThrow(() => bridge.onFrame('{json_invalido'));
        assert.doesNotThrow(() => bridge.onFrame('null'));
        assert.doesNotThrow(() => bridge.onFrame('123'));
        assert.doesNotThrow(() => bridge.onFrame(JSON.stringify({ t: 'campo.delta', mobs: 'invalido' })));

        // Listener continua operacional apos frames malformados
        bridge.onFrame(JSON.stringify({
            t: 'batalha',
            evento: { k: 'cura' },
        }));
        assert.equal(controller.getSnapshot().stats.heals, 1);
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('onMessage do WebSocket resiste a frames malformados sem derrubar conexao', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-audit-gui-'));
    let fakeWs = null;
    const controller = makeTestController(dir, {
        wsFactory: () => {
            fakeWs = {
                readyState: 1,
                send() {},
                close() { this.readyState = 3; },
            };
            return fakeWs;
        },
    });
    try {
        controller.start();
        assert.ok(fakeWs, 'wsFactory deveria ter criado o socket');
        fakeWs.onopen?.();
        fakeWs.onmessage?.({
            data: JSON.stringify({
                t: 'welcome',
                estado: { cheio: true, nick: 'AuditTrainer', level: 50, gold: 10000 },
            }),
        });

        assert.doesNotThrow(() => fakeWs.onmessage?.({ data: '{quebrado' }));
        assert.doesNotThrow(() => fakeWs.onmessage?.({ data: 'null' }));
        assert.doesNotThrow(() => fakeWs.onmessage?.({ data: JSON.stringify({ t: 'campo.delta', mobs: 42 }) }));

        fakeWs.onmessage?.({
            data: JSON.stringify({
                t: 'batalha',
                evento: { k: 'ataque' },
            }),
        });
        assert.equal(controller.getSnapshot().stats.attacks, 1);
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});
