import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { NodeWebSocket, installWebSocketPolyfill } from '../src/headless/ws-polyfill.mjs';
import { startMobileDaemon } from '../src/headless/mobile-daemon.mjs';

// Sem isto, a conta 1 do farm de teste acha a sessão do navegador de quem roda os testes e entra no jogo com ela
const emptyHome = mkdtempSync(join(tmpdir(), 'nexo-sem-navegador-'));
for (const name of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) process.env[name] = emptyHome;
after(() => rmSync(emptyHome, { recursive: true, force: true }));

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(opcode, payload, fin = true) {
    const len = payload.length;
    let h;
    if (len < 126) h = Buffer.from([(fin ? 0x80 : 0) | opcode, len]);
    else if (len < 65536) { h = Buffer.alloc(4); h[0] = (fin ? 0x80 : 0) | opcode; h[1] = 126; h.writeUInt16BE(len, 2); }
    else { h = Buffer.alloc(10); h[0] = (fin ? 0x80 : 0) | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); }
    return Buffer.concat([h, payload]);
}

function parseClient(buf) {
    // retorna frames completos (mascarados) e o resto
    const frames = [];
    for (;;) {
        if (buf.length < 2) break;
        const fin = (buf[0] & 0x80) !== 0;
        const opcode = buf[0] & 0xf;
        assert.ok(buf[1] & 0x80, 'cliente deve mascarar');
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + 4 + len) break;
        const mask = buf.subarray(off, off + 4);
        const p = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
        frames.push({ fin, opcode, payload: p });
        buf = buf.subarray(off + 4 + len);
    }
    return { frames, rest: buf };
}

async function startServer(onFrame) {
    const seen = { headers: null };
    const server = http.createServer();
    server.on('upgrade', (req, socket) => {
        seen.headers = req.headers;
        const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        let rest = Buffer.alloc(0);
        socket.on('data', (d) => {
            const r = parseClient(Buffer.concat([rest, d]));
            rest = r.rest;
            for (const f of r.frames) onFrame(f, socket);
        });
        socket.on('error', () => {});
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { server, seen, url: `ws://127.0.0.1:${server.address().port}/x?y=1` };
}

const echo = (f, socket) => {
    if (f.opcode === 1) socket.write(frame(1, f.payload));
    else if (f.opcode === 9) socket.write(frame(10, f.payload));
    else if (f.opcode === 8) { socket.write(frame(8, f.payload)); socket.end(); }
};

function once(ws, type) {
    return new Promise((resolve) => ws.addEventListener(type, resolve, { once: true }));
}

test('handshake, headers, echo texto e close', async () => {
    const { server, seen, url } = await startServer(echo);
    try {
        const ws = new NodeWebSocket(url, { headers: { Origin: 'https://pokeidle.io', 'User-Agent': 'UA-Test' } });
        assert.equal(ws.readyState, 0);
        await once(ws, 'open');
        assert.equal(ws.readyState, 1);
        assert.equal(seen.headers.origin, 'https://pokeidle.io');
        assert.equal(seen.headers['user-agent'], 'UA-Test');
        const msg = once(ws, 'message');
        ws.send('ola ção');
        assert.equal((await msg).data, 'ola ção');
        const closed = once(ws, 'close');
        ws.close(1000, 'bye');
        const ev = await closed;
        assert.equal(ev.code, 1000);
        assert.equal(ws.readyState, 3);
    } finally { server.close(); }
});

test('mensagens grandes (>64KB, length 64-bit) e 16-bit', async () => {
    const { server, url } = await startServer(echo);
    try {
        const ws = new NodeWebSocket(url);
        await once(ws, 'open');
        for (const size of [200, 70000, 300000]) {
            const text = 'a'.repeat(size);
            const msg = once(ws, 'message');
            ws.send(text);
            assert.equal((await msg).data.length, size);
        }
        ws.close();
        await once(ws, 'close');
    } finally { server.close(); }
});

test('mensagem fragmentada do servidor', async () => {
    const { server, url } = await startServer((f, socket) => {
        if (f.opcode === 1) {
            socket.write(frame(1, Buffer.from('par'), false));
            socket.write(frame(9, Buffer.from('p')));
            socket.write(frame(0, Buffer.from('te '), false));
            socket.write(frame(0, Buffer.from('final'), true));
        }
    });
    try {
        const ws = new NodeWebSocket(url);
        await once(ws, 'open');
        const msg = once(ws, 'message');
        ws.send('go');
        assert.equal((await msg).data, 'parte final');
        ws.close();
    } finally { server.close(); }
});

test('ping do servidor recebe pong mascarado', async () => {
    let gotPong;
    const pong = new Promise((r) => { gotPong = r; });
    const { server, url } = await startServer((f, socket) => {
        if (f.opcode === 10) gotPong(f.payload.toString());
        else if (f.opcode === 1) socket.write(frame(9, Buffer.from('hb')));
    });
    try {
        const ws = new NodeWebSocket(url);
        await once(ws, 'open');
        ws.send('trigger');
        assert.equal(await pong, 'hb');
        ws.close();
    } finally { server.close(); }
});

test('close iniciado pelo servidor com codigo e motivo', async () => {
    const { server, url } = await startServer((f, socket) => {
        if (f.opcode === 1) {
            const p = Buffer.concat([Buffer.from([0x0f, 0xa0]), Buffer.from('fim')]);
            socket.write(frame(8, p));
        } else if (f.opcode === 8) socket.end();
    });
    try {
        const ws = new NodeWebSocket(url);
        await once(ws, 'open');
        const closed = once(ws, 'close');
        ws.send('x');
        const ev = await closed;
        assert.equal(ev.code, 4000);
        assert.equal(ev.reason, 'fim');
    } finally { server.close(); }
});

test('Sec-WebSocket-Accept invalido gera error e close', async () => {
    const server = http.createServer();
    server.on('upgrade', (req, socket) => {
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: errado\r\n\r\n');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
        const ws = new NodeWebSocket(`ws://127.0.0.1:${server.address().port}/`);
        const err = once(ws, 'error');
        const closed = once(ws, 'close');
        await err;
        assert.equal((await closed).code, 1006);
        assert.equal(ws.readyState, 3);
    } finally { server.close(); }
});

test('conexao recusada emite error e close', async () => {
    const ws = new NodeWebSocket('ws://127.0.0.1:1/');
    const closed = once(ws, 'close');
    await once(ws, 'error');
    await closed;
    assert.equal(ws.readyState, 3);
});

test('installWebSocketPolyfill respeita global existente', () => {
    const original = globalThis.WebSocket;
    try {
        globalThis.WebSocket = undefined;
        assert.equal(installWebSocketPolyfill(), true);
        assert.equal(globalThis.WebSocket, NodeWebSocket);
        assert.equal(installWebSocketPolyfill(), false);
    } finally { globalThis.WebSocket = original; }
});

test('mobile-daemon: consome .pokebot-pending-handoff.json no boot e remove o arquivo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-handoff-'));
    const pendingPath = join(dir, '.pokebot-pending-handoff.json');
    writeFileSync(pendingPath, JSON.stringify({
        schema: 'nexo-sync-v1',
        accounts: { 1: { config: { trainerAutoTarget: 123 } } },
    }));
    const inst = await startMobileDaemon({
        dataDir: dir,
        host: '127.0.0.1',
        port: 0,
        accountPort: 0,
        autoStart: false,
        openBrowser: false,
        log: () => {},
    });
    try {
        assert.equal(existsSync(pendingPath), false);
        assert.ok(inst.pullResult?.ok);
        const snap = inst.daemon.accounts.get(1).instance.controller.getSnapshot({ lite: true });
        assert.equal(snap.config.trainerAutoTarget, 123);
    } finally {
        await inst.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

const waitUntil = async (check, ms = 5000) => {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    return check();
};

test('mobile-daemon: com o farm já ligado, as contas vindas do PC entram e a que não sobe volta ao PC', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-handoff-vivo-'));
    const pendingPath = join(dir, '.pokebot-pending-handoff.json');
    const asked = [];
    const pc = http.createServer((req, res) => {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
            asked.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(raw) });
            res.end('{"ok":true}');
        });
    });
    await new Promise((r) => pc.listen(0, '127.0.0.1', r));
    const inst = await startMobileDaemon({
        dataDir: dir,
        host: '127.0.0.1',
        port: 0,
        accountPort: 0,
        autoStart: false,
        openBrowser: false,
        log: () => {},
    });
    assert.equal(inst.daemon.accounts.get(1).instance.controller.getRawSession(), null, 'o teste não pode usar conta real');
    const ctrl = (acc) => inst.daemon.accounts.get(acc).instance.controller;
    try {
        writeFileSync(join(dir, '.pokebot-mobile-peer.json'), JSON.stringify({
            url: `http://127.0.0.1:${pc.address().port}`,
            token: 'tok-pc',
        }));
        writeFileSync(pendingPath, JSON.stringify({
            schema: 'nexo-sync-v1',
            pausedAccounts: [1],
            accounts: { 1: { config: { trainerAutoTarget: 321 } } },
        }));
        assert.ok(await waitUntil(() => !existsSync(pendingPath)), 'o farm ligado não leu as contas');
        assert.equal(ctrl(1).getSnapshot({ lite: true }).config.trainerAutoTarget, 321);
        assert.ok(await waitUntil(() => asked.length > 0), 'a conta sem sessão não voltou ao PC');
        assert.deepEqual(asked, [{ url: '/api/action', auth: 'Bearer tok-pc', account: 1, action: 'reconnect' }]);

        // Gravação pela metade: espera o resto em vez de jogar as contas fora
        const full = JSON.stringify({ schema: 'nexo-sync-v1', accounts: { 2: { config: { trainerAutoTarget: 77 } } } });
        writeFileSync(pendingPath, full.slice(0, 30));
        await fetch(inst.pairing.localUrl).then((r) => r.text());
        assert.equal(existsSync(pendingPath), true);
        writeFileSync(pendingPath, full);
        await fetch(inst.pairing.localUrl).then((r) => r.text());
        assert.equal(ctrl(2).getSnapshot({ lite: true }).config.trainerAutoTarget, 77);

        // Entrega cancelada pela tela: some sem mexer nas contas
        writeFileSync(pendingPath, '{}');
        await fetch(inst.pairing.localUrl).then((r) => r.text());
        assert.equal(existsSync(pendingPath), false);
        assert.equal(ctrl(2).getSnapshot({ lite: true }).config.trainerAutoTarget, 77);
    } finally {
        await inst.close();
        await new Promise((r) => pc.close(r));
        rmSync(dir, { recursive: true, force: true });
    }
});

test('nodejs-mobile: arquivos do bundle mobile não usam escapes Unicode \\p{...}/\\P{...}', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    for (const dir of ['src/headless', 'src/modules']) {
        for (const entry of readdirSync(dir)) {
            if (!entry.endsWith('.mjs') && !entry.endsWith('.js')) continue;
            const src = readFileSync(join(dir, entry), 'utf8');
            assert.doesNotMatch(src, /\\[pP]\{/, `${dir}/${entry} contem escape \\p{...} incompatível com nodejs-mobile sem ICU`);
        }
    }
});
