import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';
import { createHeadlessController, parseLiveTokensInput } from '../src/headless/gui-server.mjs';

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

test('parseLiveTokensInput extrai Twitch e Kick de Cookie-Editor JSON, cURL, document.cookie, TSV e token cru', () => {
    const fromJsonArr = parseLiveTokensInput({
        raw: JSON.stringify([
            { name: 'auth-token', value: 'tw_tok_json_1234567890', domain: '.twitch.tv' },
            { name: 'unique_id', value: 'tw_dev_json_99', domain: '.twitch.tv' },
            { name: 'session_token', value: '12345%7Ckick_json_token_abcdef123456', domain: '.kick.com' },
        ]),
    });
    assert.equal(fromJsonArr.twitchToken, 'tw_tok_json_1234567890');
    assert.equal(fromJsonArr.twitchDeviceId, 'tw_dev_json_99');
    assert.equal(fromJsonArr.kickToken, '12345|kick_json_token_abcdef123456');

    const fromCurl = parseLiveTokensInput({
        raw: "curl 'https://gql.twitch.tv/gql' -H 'cookie: unique_id=dev_curl_1; auth-token=tw_curl_tok_9876543210; other=1'",
    });
    assert.equal(fromCurl.twitchToken, 'tw_curl_tok_9876543210');
    assert.equal(fromCurl.twitchDeviceId, 'dev_curl_1');

    const fromTsv = parseLiveTokensInput({
        raw: 'session_token\t998877%7Ckick_tsv_secret_abcdef123456\t.kick.com\t/\n',
    });
    assert.equal(fromTsv.kickToken, '998877|kick_tsv_secret_abcdef123456');

    const bareKick = parseLiveTokensInput({ raw: '445566|kick_bare_token_abcdef123456' });
    assert.equal(bareKick.kickToken, '445566|kick_bare_token_abcdef123456');
    assert.equal(bareKick.twitchToken, '');

    const bareTwitch = parseLiveTokensInput({ raw: 'abcd1234efgh5678ijkl9012mnop34' });
    assert.equal(bareTwitch.twitchToken, 'abcd1234efgh5678ijkl9012mnop34');
    assert.equal(bareTwitch.kickToken, '');

    const prefixedFields = parseLiveTokensInput({
        twitchToken: 'auth-token=tw_prefixed_1234567890;',
        kickToken: 'session_token=112233%7Ckk_prefixed_abcdef123456',
    });
    assert.equal(prefixedFields.twitchToken, 'tw_prefixed_1234567890');
    assert.equal(prefixedFields.kickToken, '112233|kk_prefixed_abcdef123456');
});

test('startLogin(twitch) usa navegador limpo mesmo quando ha perfil externo selecionado', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-audit-gui-'));
    const launches = [];
    const controller = makeTestController(dir, {
        browserProfile: 'chrome:Profile 1',
        browserProfiles: [{ id: 'chrome:Profile 1', name: 'Profile 1', levelDb: join(dir, 'ldb'), exe: 'mock-chrome.exe' }],
        browserLauncher: async (_exe, profileDir, urls, existingProfile, opts) => {
            launches.push({ profileDir, urls, existingProfile, opts });
            return { ok: true };
        },
        cookieReader: async () => ({ twitchToken: 'tw_clean_ext_123456', twitchDeviceId: 'dev_1', kickToken: '' }),
    });
    try {
        const started = controller.startLogin('twitch', { interactive: true });
        assert.equal(started, true);
        for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 25));
            if (controller.getSnapshot().lives?.hasTwitchToken) break;
        }
        assert.equal(launches.length, 1);
        assert.equal(launches[0].existingProfile, null);
        assert.equal(launches[0].opts.waitForExit, true);
        assert.equal(controller.getSnapshot().lives.hasTwitchToken, true);
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});
