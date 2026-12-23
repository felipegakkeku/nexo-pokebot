import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

setSecretKeyProvider(() => Buffer.alloc(32, 7));
const jwt = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

function setup(t, extra = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-conexao-'));
    const sockets = [];
    const token = jwt({ nick: 'Gake', contaId: 1, exp: 4_000_000_000 });
    const controller = createHeadlessController({
        cwd: dir,
        autoLoginOnMissingSession: false,
        disableBrowserProfileSync: true,
        liveRunner: async () => {},
        liveDisposer: () => {},
        fetch: async () => { throw new Error('sem rede no teste'); },
        resolveSession: () => ({
            nick: 'Gake', token, provedor: 'google', dispositivo: 'uuid-1', prefs: {},
            payload: { nick: 'Gake', contaId: 1, exp: 4_000_000_000 }, source: 'cache', cachePath: join(dir, 'sess.json'),
        }),
        wsFactory: () => {
            const ws = { readyState: 1, send() {}, close() { this.readyState = 3; } };
            sockets.push(ws);
            return ws;
        },
        ...extra,
    });
    t.after(async () => {
        await controller.stop();
        rmSync(dir, { recursive: true, force: true });
    });
    return {
        dir, controller, sockets, token,
        emit: (msg) => sockets.at(-1).onmessage({ data: JSON.stringify(msg) }),
        snap: () => controller.getSnapshot({ includeHunts: false }),
    };
}
const welcome = { t: 'welcome', estado: { cheio: true, id: 1, nick: 'Gake', level: 50, gold: 1, items: {}, pokemons: [] } };

test('servidor que aceita e fecha em seguida faz a espera crescer; o welcome zera a contagem', async (t) => {
    const env = setup(t);
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, Math.min(Number(ms) || 0, 1), ...args);
    t.after(() => { globalThis.setTimeout = realSetTimeout; });
    const delays = [];
    t.mock.method(Math, 'random', () => 1);
    await env.controller.start();
    for (let i = 0; i < 5; i++) {
        while (env.sockets.length <= i) await new Promise((r) => realSetTimeout(r, 2));
        const before = Date.now();
        env.sockets[i].onopen();
        if (i === 4) env.emit(welcome);
        env.sockets[i].onclose({ code: 1006 });
        delays.push(Math.round((env.snap().gameIntel.serverHealth.reconnectAt - before) / 500) * 500);
    }
    assert.deepEqual(delays, [2_500, 2_000, 4_000, 8_000, 2_500]);
});

test('token renovado de outra conta aberta no navegador nao entra na sessao salva desta', async (t) => {
    const env = setup(t);
    await env.controller.start();
    env.sockets[0].onopen();
    env.emit(welcome);
    env.emit({ t: 'sessao.renovada', token: jwt({ nick: 'Outra', contaId: 2 }) });
    assert.equal(env.controller.getRawSession().token, env.token);
    assert.throws(() => readFileSync(join(env.dir, 'sess.json')), { code: 'ENOENT' });

    const renewed = jwt({ nick: 'NickNovo', contaId: 1 });
    env.emit({ t: 'sessao.renovada', token: renewed });
    assert.equal(env.controller.getRawSession().token, renewed, 'mesma conta, mesmo com nick trocado, continua renovando');
    env.emit({ t: 'sessao.renovada', token: 'formato-novo' });
    assert.equal(env.controller.getRawSession().token, 'formato-novo', 'sem dono legivel vale o comportamento de sempre');
});

test('disco recusando a config nao interrompe a troca de hunt em andamento', async (t) => {
    const env = setup(t);
    await env.controller.start();
    env.sockets[0].onopen();
    env.emit({ ...welcome, hunts: [{ slug: 'forest', nome: 'Forest' }, { slug: 'cave', nome: 'Cave' }] });
    env.controller.updateConfig({ targetHuntSlug: 'forest' });
    const configFile = join(env.dir, '.pokebot-headless-config.json');
    rmSync(configFile);
    mkdirSync(configFile); // uma pasta no lugar do arquivo faz toda gravação falhar

    const confirm = (slug) => {
        env.emit({ t: 'estado', estado: { huntSlug: slug, noCentro: false } });
        assert.equal(env.snap().config.targetHuntSlug, slug);
    };
    assert.equal(env.controller.setHunt('cave'), true);
    confirm('cave');
    assert.equal(env.controller.setHunt('forest'), true);
    confirm('forest');
    const warns = env.snap().logs.filter((l) => /Não foi possível salvar a configuração/.test(l.text));
    assert.equal(warns.length, 1, 'um aviso só, sem repetir a cada troca');
});
