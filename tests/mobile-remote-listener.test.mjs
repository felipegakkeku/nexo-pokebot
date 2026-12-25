// Caminho de fora de casa: o que passa, o que é recusado e o que nunca vaza.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMobileSyncServer, REMOTE_ACTIONS } from '../src/headless/mobile-sync.mjs';
import { createRemoteKey } from '../src/headless/remote-beacon.mjs';

const REMOTE_URL = 'https://um-dois-tres.trycloudflare.com';
const SECRETS = ['tok-sessao', 'tok-twitch', 'dev-twitch', 'tok-kick', 'dev-jogo', 'conta-77', 'Perfil Pessoal', 'tok-fundo'];

function mockController(status = 'connected') {
    const calls = [];
    return {
        calls,
        getRawSession: () => ({ nick: 'Ash', token: 'tok-sessao' }),
        getHunts: () => [],
        getSnapshot: () => ({
            status,
            session: { nick: 'Ash', provedor: 'google', dispositivo: 'dev-jogo', contaId: 'conta-77', token: 'tok-sessao' },
            trainer: { nick: 'Ash', level: 10, tokens: 5 },
            config: { targetBalls: 50, liveTwitchToken: 'tok-twitch', liveTwitchDeviceId: 'dev-twitch', liveKickToken: 'tok-kick', browserProfile: 'Perfil Pessoal' },
            browserProfiles: [{ label: 'Perfil Pessoal' }],
            browserProfileIdentity: 'Perfil Pessoal',
            nested: { list: [{ accessToken: 'tok-fundo', ok: 1 }] },
        }),
        updateConfig: (patch) => calls.push(['config', patch]),
        importSession: () => { calls.push(['importSession']); return { ok: true }; },
        importLiveTokens: () => { calls.push(['importLiveTokens']); return { ok: true }; },
        startLogin: () => { calls.push(['startLogin']); return true; },
        pause: () => calls.push(['pause']),
        reconnect: () => { calls.push(['reconnect']); return true; },
        triggerAction: async (name) => { calls.push(['trigger', name]); return true; },
    };
}

async function setup(t, options = {}) {
    const dataRoot = options.dataRoot || mkdtempSync(join(tmpdir(), 'nexo-remoto-'));
    if (!options.dataRoot) t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
    const ctrl = mockController();
    const logs = [];
    const server = await createMobileSyncServer({
        getControllers: () => new Map([[1, ctrl]]),
        host: '127.0.0.1',
        port: 0,
        dataRoot,
        deviceName: 'PC-DO-TESTE',
        pushTopic: 'nexo-pb-x',
        remoteKey: createRemoteKey(),
        controlTopic: 'nexo-pb-x-ctl',
        persistTokens: true,
        log: (line) => logs.push(line),
        ...options,
    });
    t.after(() => server.close());
    const { port } = await server.startRemoteListener();
    const call = (base) => async (path, { method = 'GET', token, body, headers = {} } = {}) => {
        const res = await fetch(`${base}${path}`, {
            method,
            headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
            body: body ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* página ou script */ }
        return { status: res.status, text, json, headers: res.headers };
    };
    const lan = call(server.url);
    const remote = call(`http://127.0.0.1:${port}`);
    const pairLan = async () => (await lan('/api/pair', { method: 'POST', body: { pin: server.getPairingInfo().pin, label: 'celular' } })).json;
    return { server, lan, remote, remotePort: port, pairLan, ctrl, dataRoot, logs };
}

test('a segunda porta escuta só em 127.0.0.1, é única e fecha junto', async (t) => {
    const { server, remotePort } = await setup(t);
    assert.equal((await server.startRemoteListener()).port, remotePort);
    assert.notEqual(remotePort, server.port);
    await server.close();
    await assert.rejects(fetch(`http://127.0.0.1:${remotePort}/api/info`));
    await assert.rejects(server.startRemoteListener());
});

test('rotas de casa são recusadas no caminho remoto, mesmo com token válido', async (t) => {
    const { remote, pairLan, server } = await setup(t);
    const { token } = await pairLan();
    const { setupCode } = server.getPairingInfo();
    const blocked = [
        ['GET', '/api/local-token'], ['GET', '/api/pairing'], ['GET', '/api/remote-access'], ['GET', '/api/setup/bundle.tar.gz'],
        ['GET', '/celular'], ['GET', `/celular?code=${setupCode}`], ['GET', '/setup'], ['GET', `/setup/${setupCode}`], ['GET', `/s/${setupCode}`],
        ['POST', '/api/sync/handoff-out'], ['POST', '/api/sync/handoff-in'], ['POST', '/api/peer/connect'], ['GET', '/api/peer/status'],
        ['POST', '/api/peer/pull-from-pc'], ['POST', '/api/peer/push-to-pc'], ['POST', '/api/snapshots'], ['GET', '/api/action'],
        ['DELETE', '/api/info'], ['OPTIONS', '/api/action'], ['HEAD', '/'], ['GET', '/rota-nova'], ['GET', '//x/api/local-token'], ['GET', '/api/info/'],
    ];
    for (const [method, path] of blocked) {
        const res = await remote(path, { method, token, ...(method === 'POST' ? { body: { accounts: [1] } } : {}) });
        assert.equal(res.status, 403, `${method} ${path}`);
        if (method !== 'HEAD') assert.equal(res.json.remoteBlocked, true, `${method} ${path}`);
    }
    assert.equal(server.getPairingInfo().setupCode, setupCode);
});

test('cabeçalho forjado não transforma o pedido remoto em local, e o token local não vale lá fora', async (t) => {
    const { lan, remote, remotePort } = await setup(t);
    const local = (await lan('/api/local-token')).json.token;
    assert.equal((await lan('/api/snapshots', { token: local })).status, 200);
    assert.equal((await remote('/api/snapshots', { token: local })).status, 401);
    assert.equal((await remote('/api/snapshots', { headers: { 'X-Nexo-Token': local } })).status, 401);
    // Host e X-Forwarded-For imitando o próprio PC
    const status = await new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: remotePort, path: '/api/local-token', headers: { Host: 'localhost', 'X-Forwarded-For': '127.0.0.1', Via: 'lan' } }, (res) => {
            res.resume();
            resolve(res.statusCode);
        });
        req.on('error', reject);
        req.end();
    });
    assert.equal(status, 403);
});

test('páginas e respostas remotas levam os cabeçalhos de proteção', async (t) => {
    const { remote, lan, pairLan } = await setup(t);
    const { token } = await pairLan();
    for (const [path, opts] of [['/', {}], ['/farm-presets.js', {}], ['/manifest.webmanifest', {}], ['/sw.js', {}], ['/icon.png', {}], ['/api/info', {}], ['/api/snapshots', { token }], ['/nada', {}]]) {
        const { headers, status } = await remote(path, opts);
        assert.ok(status === 200 || path === '/nada', path);
        assert.equal(headers.get('cache-control'), 'no-store', path);
        assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
        assert.equal(headers.get('referrer-policy'), 'no-referrer', path);
        assert.match(headers.get('x-robots-tag'), /noindex/, path);
        assert.match(headers.get('content-security-policy'), /frame-ancestors 'none'/, path);
        assert.doesNotMatch(headers.get('content-security-policy'), /script-src|default-src/, path);
    }
    assert.equal((await lan('/')).headers.get('content-security-policy'), null);
});

test('/api/info diz por onde veio e não revela o nome do PC fora de casa', async (t) => {
    const { lan, remote } = await setup(t);
    const inside = (await lan('/api/info')).json;
    assert.equal(inside.via, 'lan');
    assert.equal(inside.deviceName, 'PC-DO-TESTE');
    const outside = await remote('/api/info');
    assert.equal(outside.json.via, 'remote');
    assert.equal(outside.json.localLoopbackAllowed, false);
    assert.ok(!outside.text.includes('PC-DO-TESTE'));
});

test('prova de identidade: só no Wi-Fi, só com chave e só com desafio válido', async (t) => {
    const key = createRemoteKey();
    let rotated = '';
    const { lan, remote, server } = await setup(t, { remoteKey: key, onCredentialsRotated: ({ remoteKey }) => { rotated = remoteKey; } });
    const challenge = 'desafio_do-app_0123456789';
    const expected = (k) => createHmac('sha256', Buffer.from(k, 'base64url')).update(`nexo-lan-v1:${challenge}`, 'utf8').digest('base64url');
    const first = (await lan(`/api/info?challenge=${challenge}`)).json;
    assert.equal(first.proof, expected(key));
    assert.match(first.proof, /^[A-Za-z0-9_-]{43}$/);
    const plain = (await lan('/api/info')).json;
    for (const bad of ['curto', 'a'.repeat(129), 'com%20espaco%20no%20meio', 'acentua%C3%A7%C3%A3o-comprida', '']) {
        assert.deepEqual((await lan(`/api/info?challenge=${bad}`)).json, plain, bad);
    }
    assert.equal((await remote(`/api/info?challenge=${challenge}`)).json.proof, undefined);
    server.regenerateCredentials();
    const after = (await lan(`/api/info?challenge=${challenge}`)).json;
    assert.notEqual(after.proof, first.proof);
    assert.equal(after.proof, expected(rotated));

    const semChave = await setup(t, { remoteKey: '' });
    assert.equal((await semChave.lan(`/api/info?challenge=${challenge}`)).json.proof, undefined);
});

test('pareamento remoto só com o código do QR, uma vez, e nunca com os 6 números', async (t) => {
    const { remote, server } = await setup(t);
    const { pin, pairCode } = server.getPairingInfo();
    const byPin = await remote('/api/pair', { method: 'POST', body: { pin } });
    assert.equal(byPin.status, 403);
    assert.equal(byPin.json.remoteBlocked, true);
    assert.equal((await remote('/api/pair', { method: 'POST', body: { pin, pairCode: 'errado' } })).status, 401);
    const ok = await remote('/api/pair', { method: 'POST', body: { pairCode } });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.token);
    assert.equal(ok.json.remoteAccess, undefined);
    assert.equal((await remote('/api/snapshots', { token: ok.json.token })).status, 200);
    assert.equal((await remote('/api/pair', { method: 'POST', body: { pairCode } })).status, 401);
});

test('ataque de tentativas não derruba quem já pareou nem o pareamento em casa', async (t) => {
    const { remote, lan, pairLan } = await setup(t);
    const { token } = await pairLan();
    const statuses = [];
    // IP trocado a cada tentativa: a chave auxiliar não ajuda, o limite geral segura
    for (let i = 0; i < 32; i++) {
        statuses.push((await remote('/api/pair', { method: 'POST', body: { pairCode: `x${i}` }, headers: { 'CF-Connecting-IP': `10.0.0.${i}` } })).status);
    }
    assert.equal(statuses[0], 401);
    assert.equal(statuses.at(-1), 429);
    const guesses = [];
    for (let i = 0; i < 25; i++) guesses.push((await remote('/api/snapshots', { token: `falso${i}`, headers: { 'CF-Connecting-IP': '9.9.9.9' } })).status);
    assert.equal(guesses.at(-1), 429);
    assert.equal((await remote('/api/snapshots', { token, headers: { 'CF-Connecting-IP': '9.9.9.9' } })).status, 200);
    assert.ok((await pairLan()).token);
    assert.equal((await lan('/api/snapshots', { token })).status, 200);
});

test('pedido grande demais é recusado antes de ler, e corpo só depois do token', async (t) => {
    const { remote, pairLan, remotePort, ctrl } = await setup(t);
    const { token } = await pairLan();
    const big = { action: 'set-config', config: { x: 'a'.repeat(70 * 1024) } };
    assert.equal((await remote('/api/action', { method: 'POST', token, body: big })).status, 413);
    assert.equal((await remote('/api/pair', { method: 'POST', body: { pairCode: 'a'.repeat(5000) } })).status, 413);
    // sem Content-Length: o limite vale durante a leitura
    const raw = await new Promise((resolve) => {
        const socket = connect(remotePort, '127.0.0.1', () => {
            socket.write(`POST /api/action HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\nTransfer-Encoding: chunked\r\n\r\n`);
            const chunk = 'b'.repeat(16 * 1024);
            for (let i = 0; i < 6; i++) socket.write(`${chunk.length.toString(16)}\r\n${chunk}\r\n`);
        });
        let out = '';
        socket.on('data', (d) => { out += d; });
        socket.on('error', () => {});
        socket.on('close', () => resolve(out));
    });
    assert.ok(!raw.includes('200 OK'));
    assert.deepEqual(ctrl.calls, []);
    // sem token responde 401 sem esperar o corpo terminar
    const early = await new Promise((resolve) => {
        const socket = connect(remotePort, '127.0.0.1', () => socket.write('POST /api/action HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n'));
        socket.once('data', (d) => { resolve(String(d)); socket.destroy(); });
    });
    assert.match(early, /^HTTP\/1\.1 401/);
});

test('ações: as do painel passam; sessão, login, mercado, leilão e desconhecidas não', async (t) => {
    const { remote, lan, pairLan, ctrl } = await setup(t);
    const { token } = await pairLan();
    const act = (via, body) => via('/api/action', { method: 'POST', token, body });
    assert.equal((await act(remote, { account: 1, action: 'claim-all' })).status, 200);
    assert.equal((await act(remote, { account: 1, action: 'pause' })).status, 200);
    assert.equal((await act(remote, { account: 1, action: 'set-config', config: { targetBalls: 80 } })).status, 200);
    assert.equal((await remote('/api/actions/bulk', { method: 'POST', token, body: { action: 'pause-all' } })).status, 200);
    assert.equal((await remote('/api/actions/bulk', { method: 'POST', token, body: { action: 'start' } })).status, 200);
    const before = ctrl.calls.length;
    for (const action of [
        'import-session', 'import-live-tokens', 'login-twitch', 'login-kick', 'login-pokeidle', 'oauth-login', 'cancel-login', 'reload-session',
        'csv-export', 'market-buy', 'auction-bid', 'bag-discard', 'acao-que-nao-existe', '__proto__', 'constructor',
    ]) {
        const res = await act(remote, { account: 1, action, payload: { token: 'x', nick: 'y' } });
        assert.equal(res.status, 403, action);
        assert.equal(res.json.remoteBlocked, true, action);
        assert.ok(!REMOTE_ACTIONS.has(action));
    }
    assert.equal((await remote('/api/actions/bulk', { method: 'POST', token, body: { action: 'login-twitch' } })).status, 403);
    for (const key of ['liveTwitchToken', 'liveTwitchDeviceId', 'liveKickToken', 'browserProfile']) {
        assert.equal((await act(remote, { account: 1, action: 'set-config', config: { targetBalls: 1, [key]: '' } })).status, 403, key);
        assert.equal((await act(remote, { account: 1, action: 'set-config', payload: { config: { [key]: 'x' } } })).status, 403, key);
        assert.equal((await act(remote, { account: 1, action: 'set-config', [key]: 'x' })).status, 403, key);
    }
    assert.equal(ctrl.calls.length, before);
    assert.equal((await act(lan, { account: 1, action: 'login-twitch' })).status, 200);
});

test('nenhuma resposta remota leva token, dispositivo ou perfil do navegador', async (t) => {
    const { remote, pairLan } = await setup(t);
    const { token } = await pairLan();
    const outputs = [
        await remote('/api/snapshots', { token }),
        await remote('/api/snapshots?includeCatalogs=1', { token }),
        await remote('/api/sync/ping', { token }),
        await remote('/api/hunts?account=1', { token }),
        await remote('/api/action', { method: 'POST', token, body: { account: 1, action: 'claim-all' } }),
        await remote('/api/actions/bulk', { method: 'POST', token, body: { action: 'pause-all' } }),
    ];
    for (const { text, status } of outputs) {
        assert.equal(status, 200);
        for (const secret of SECRETS) assert.ok(!text.includes(secret), secret);
    }
    const snap = outputs[0].json.accounts[1];
    assert.equal(snap.session.nick, 'Ash');
    assert.equal(snap.trainer.tokens, 5);
    assert.equal(snap.config.targetBalls, 50);
    assert.deepEqual(outputs[0].json.peer, { configured: false });
});

test('remote-ping é leve e vale nos dois caminhos', async (t) => {
    const { remote, lan, pairLan } = await setup(t);
    const { token } = await pairLan();
    for (const via of [remote, lan]) {
        assert.equal((await via('/api/remote-ping')).status, 401);
        const { json } = await via('/api/remote-ping', { token });
        assert.equal(typeof json.ts, 'number');
        assert.deepEqual({ ...json, ts: 0 }, { ok: true, ts: 0, running: 1, total: 1 });
    }
});

test('remoteAccess só sai no Wi-Fi, com o endereço atual', async (t) => {
    const key = createRemoteKey();
    const { server, lan, pairLan } = await setup(t, { remoteKey: key });
    assert.deepEqual([server.getPairingInfo().remoteUrl, server.getPairingInfo().remotePairUrl, server.getPairingInfo().remoteQrSvg], ['', '', '']);
    const first = await pairLan();
    assert.deepEqual(first.remoteAccess, { key, controlTopic: 'nexo-pb-x-ctl', url: '' });
    server.setRemoteUrl('https://site-do-mal.com');
    assert.equal(server.getPairingInfo().remoteUrl, '');
    server.setRemoteUrl(REMOTE_URL);
    assert.equal((await lan('/api/remote-access')).status, 401);
    assert.equal((await lan('/api/remote-access', { token: first.token })).json.remoteAccess.url, REMOTE_URL);
    const info = server.getPairingInfo();
    assert.equal(info.remotePairUrl, `${REMOTE_URL}/?pair=${info.pairCode}`);
    assert.match(info.remoteQrSvg, /^<svg/);
    await server.stopRemoteListener();
    assert.equal(server.getPairingInfo().remotePairUrl, '');
});

test('aparelho pareado sobrevive ao reinício, e o arquivo guarda só o hash', async (t) => {
    const first = await setup(t);
    const { token } = await first.pairLan();
    const local = (await first.lan('/api/local-token')).json.token;
    await first.server.close();
    const file = join(first.dataRoot, '.pokebot-mobile-tokens.json');
    const saved = readFileSync(file, 'utf8');
    assert.ok(!saved.includes(token));
    assert.ok(!saved.includes(local));
    const parsed = JSON.parse(saved);
    assert.deepEqual(parsed.tokens.map((e) => e.hash), [createHash('sha256').update(token).digest('hex')]);

    const second = await setup(t, { dataRoot: first.dataRoot });
    assert.equal((await second.lan('/api/snapshots', { token })).status, 200);
    assert.equal((await second.remote('/api/snapshots', { token })).status, 200);
    assert.equal((await second.lan('/api/snapshots', { token: local })).status, 401);
    // o hash guardado não serve como senha
    assert.equal((await second.lan('/api/snapshots', { token: parsed.tokens[0].hash })).status, 401);
});

test('gerar novo código derruba os pareados também no arquivo e troca a chave remota', async (t) => {
    const rotations = [];
    const key = createRemoteKey();
    const first = await setup(t, { remoteKey: key, onCredentialsRotated: (e) => rotations.push(e.remoteKey) });
    const { token } = await first.pairLan();
    first.server.regenerateCredentials({ revokeTokens: false });
    assert.equal(rotations.length, 0);
    assert.equal((await first.lan('/api/snapshots', { token })).status, 200);
    first.server.regenerateCredentials();
    assert.equal(rotations.length, 1);
    assert.notEqual(rotations[0], key);
    assert.equal((await first.lan('/api/snapshots', { token })).status, 401);
    assert.equal((await first.pairLan()).remoteAccess.key, rotations[0]);
    await first.server.close();
    const second = await setup(t, { dataRoot: first.dataRoot });
    assert.equal((await second.lan('/api/snapshots', { token })).status, 401);
});

test('validade de 90 dias sem uso, limite de aparelhos e arquivo estragado', async (t) => {
    const DAY = 86_400_000;
    const now = Date.now();
    const dataRoot = mkdtempSync(join(tmpdir(), 'nexo-remoto-'));
    t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
    const file = join(dataRoot, '.pokebot-mobile-tokens.json');
    const sha = (v) => createHash('sha256').update(v).digest('hex');
    const save = (tokens) => writeFileSync(file, JSON.stringify({ v: 1, tokens }));
    save([
        { hash: sha('velho'), createdAt: 0, lastUsedAt: now - 91 * DAY },
        { hash: sha('em-uso'), createdAt: now - 400 * DAY, lastUsedAt: now - 80 * DAY },
        { hash: sha('futuro'), createdAt: now, lastUsedAt: now + 5000 * DAY },
        { hash: 'nao-e-hash', lastUsedAt: now },
        null,
    ]);
    const first = await setup(t, { dataRoot });
    assert.equal((await first.lan('/api/snapshots', { token: 'velho' })).status, 401);
    assert.equal((await first.lan('/api/snapshots', { token: 'em-uso' })).status, 200);
    const read = () => JSON.parse(readFileSync(file, 'utf8')).tokens;
    assert.ok(now - read().find((e) => e.hash === sha('em-uso')).lastUsedAt < DAY);
    assert.ok(read().find((e) => e.hash === sha('futuro')).lastUsedAt <= Date.now());
    await first.server.close();

    save(Array.from({ length: 64 }, (_, i) => ({ hash: sha(`t${i}`), createdAt: now, lastUsedAt: now - (i === 7 ? 10 : 1) * DAY })));
    const second = await setup(t, { dataRoot });
    assert.ok((await second.pairLan()).token);
    assert.equal(read().length, 64);
    assert.ok(!read().some((e) => e.hash === sha('t7')));
    await second.server.close();

    writeFileSync(file, '{quebrado');
    const third = await setup(t, { dataRoot });
    assert.ok(third.logs.some((l) => /parear de novo/.test(l)));
    assert.ok((await third.pairLan()).token);
});

test('sem as opções novas nada é gravado e o pareamento responde como antes', async (t) => {
    const { pairLan, dataRoot, lan } = await setup(t, { persistTokens: false, remoteKey: '', controlTopic: '' });
    const res = await pairLan();
    assert.deepEqual(Object.keys(res).sort(), ['deviceName', 'ok', 'pushTopic', 'role', 'token']);
    assert.equal(existsSync(join(dataRoot, '.pokebot-mobile-tokens.json')), false);
    assert.equal((await lan('/api/remote-access', { token: res.token })).json.remoteAccess, null);
});
