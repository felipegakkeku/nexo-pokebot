// Testes de regressao para correcoes HIGH/MEDIUM da auditoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decideDrop } from '../src/headless/drop-router.mjs';
import { evaluateTrainerTeamRotation } from '../src/headless/trainer-sniper.mjs';
import { selectOferendaBatches } from '../src/headless/pvp-meta.mjs';
import { depotValueOf, estimatePokemonPrice } from '../src/headless/economy-advisor.mjs';
import { NodeWebSocket } from '../src/headless/ws-polyfill.mjs';
import { createMobileSyncServer } from '../src/headless/mobile-sync.mjs';
import { pickHeadlessBallForCorpse } from '../src/headless/ball-selection.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function startRawWsServer(onUpgrade) {
    const server = http.createServer();
    const sockets = new Set();
    server.on('upgrade', (req, socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', () => {});
        const key = String(req.headers['sec-websocket-key'] || '');
        const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
        socket.write(
            'HTTP/1.1 101 Switching Protocols\r\n'
            + 'Upgrade: websocket\r\n'
            + 'Connection: Upgrade\r\n'
            + `Sec-WebSocket-Accept: ${accept}\r\n`
            + '\r\n',
        );
        onUpgrade(socket);
    });
    return new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolveListen({
                server,
                url: `ws://127.0.0.1:${addr.port}/ws`,
                close: () => new Promise((r) => {
                    for (const s of sockets) s.destroy();
                    server.closeAllConnections?.();
                    server.close(() => r());
                }),
            });
        });
    });
}

function readNextClientFrame(socket) {
    return new Promise((resolveFrame, rejectFrame) => {
        let buf = Buffer.alloc(0);
        const onData = (chunk) => {
            buf = Buffer.concat([buf, chunk]);
            if (buf.length < 2) return;
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let off = 2;
            if (len === 126) {
                if (buf.length < 4) return;
                len = buf.readUInt16BE(2);
                off = 4;
            } else if (len === 127) {
                if (buf.length < 10) return;
                len = Number(buf.readBigUInt64BE(2));
                off = 10;
            }
            const maskLen = masked ? 4 : 0;
            if (buf.length < off + maskLen + len) return;
            const mask = masked ? buf.subarray(off, off + 4) : null;
            off += maskLen;
            const payload = Buffer.from(buf.subarray(off, off + len));
            if (mask) {
                for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
            }
            cleanup();
            resolveFrame({ opcode, payload });
        };
        const onErr = (err) => {
            cleanup();
            rejectFrame(err);
        };
        const cleanup = () => {
            socket.off('data', onData);
            socket.off('error', onErr);
        };
        socket.on('data', onData);
        socket.on('error', onErr);
    });
}

test('drop-router: decideDrop protege P4+ e nao coage stoneCost ausente/nao-finito para 0', () => {
    const p4 = decideDrop({
        id: 1,
        potencia: 4,
        nota: 1.0,
        depot: 1000,
    });
    assert.equal(p4.action, 'guardar');
    assert.equal(p4.protectedSpecial, true);
    assert.ok(p4.motivosEspecial.includes('p4'));

    const p5 = decideDrop({
        id: 2,
        potencia: 5,
        nota: 1.0,
        depot: 1000,
    });
    assert.equal(p5.action, 'guardar');
    assert.equal(p5.protectedSpecial, true);
    assert.ok(p5.motivosEspecial.includes('p5'));

    const makeRule2Row = (stoneCost) => ({
        id: 3,
        potencia: 1,
        nota: 3.6,
        depot: 1000,
        nowValue: 1000,
        eligible: false,
        potential: {
            name: 'Forma Final',
            level: 60,
            nota: 3.6,
            stoneCost,
            market: { currency: 'gold', price: 1_000_000, confidence: 'alta' },
        },
    });
    const cfg = { dropKeepNota: 5, dropKeepFinalMult: 3, dropSellMarket: false };

    for (const badCost of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
        const res = decideDrop(makeRule2Row(badCost), cfg);
        assert.equal(res.action, 'deixar', `Esperava pular Regra 2 para stoneCost=${String(badCost)}`);
    }

    const validZeroCost = decideDrop(makeRule2Row(0), cfg);
    assert.equal(validZeroCost.action, 'guardar');
});

test('trainer-sniper: shouldReturnToDepot retorna false para potencia >= 4', () => {
    const makeState = (potencia) => ({
        noCentro: true,
        activeId: 1,
        automation: { pokemonTravado: [2, 3, 4, 5, 6] },
        pokemons: [
            { id: 1, slot: 0, speciesId: 25, level: 100, nota: 8.0, potencia: 1 },
            { id: 2, slot: 1, speciesId: 10, level: 20, nota: 2.0, potencia },
            { id: 3, slot: 2, speciesId: 25, level: 80, nota: 6.0, potencia: 1 },
            { id: 4, slot: 3, speciesId: 25, level: 80, nota: 6.0, potencia: 1 },
            { id: 5, slot: 4, speciesId: 25, level: 80, nota: 6.0, potencia: 1 },
            { id: 6, slot: null, speciesId: 25, level: 90, nota: 7.0, potencia: 1 },
        ],
    });
    const cfg = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 200,
    };

    const p4Result = evaluateTrainerTeamRotation({
        state: makeState(4),
        config: cfg,
        tracker: {},
        nowMs: 100_000,
        normalEvolutionNota: () => 2.0,
    });
    assert.equal(
        p4Result.actions.some((a) => a.t === 'colecao.mover' && a.pokemonId === 2 && a.para === 'depot'),
        false,
    );

    const p1Result = evaluateTrainerTeamRotation({
        state: makeState(1),
        config: cfg,
        tracker: {},
        nowMs: 100_000,
        normalEvolutionNota: () => 2.0,
    });
    assert.equal(
        p1Result.actions.some((a) => a.t === 'colecao.mover' && a.pokemonId === 2 && a.para === 'depot'),
        true,
    );
});

test('pvp-meta: selectOferendaBatches ignora anunciado/ehTeste e tipos vazios em monoTypeOnly', () => {
    const valid = [1, 2, 3, 4, 5].map((id) => ({ id, type1: 'FIRE', potencia: 1, level: 10 }));
    assert.equal(selectOferendaBatches(valid).length, 1);

    const withAnunciado = [
        { ...valid[0], anunciado: true },
        ...valid.slice(1),
    ];
    assert.equal(selectOferendaBatches(withAnunciado).length, 0);

    const withTeste = [
        { ...valid[0], ehTeste: true },
        ...valid.slice(1),
    ];
    assert.equal(selectOferendaBatches(withTeste).length, 0);

    const emptyTypes = [10, 11, 12, 13, 14].map((id) => ({ id, potencia: 1, level: 10 }));
    assert.equal(selectOferendaBatches(emptyTypes, null, { monoTypeOnly: true }).length, 0);
    assert.equal(selectOferendaBatches(emptyTypes, null, { monoTypeOnly: false }).length, 1);
});

test('economy-advisor: estimatePokemonPrice e depotValueOf aceitam speciesId/pokeId e level/nivel', () => {
    const esp = { pokeId: 25, huntLevel: 50, sellValue: 10_000 };
    assert.equal(
        depotValueOf({ nivel: 50, qualidade: 1.2 }, esp),
        depotValueOf({ level: 50, quality: 1.2 }, esp),
    );

    const nowMs = Date.now();
    const salesBySpecies = new Map([
        [25, [
            { em: nowMs - 1000, sh: false, lv: 50, pot: 2, nota: 5.0, iv: 120, q: 1.2, m: 'gold', pr: 100_000 },
            { em: nowMs - 2000, sh: false, lv: 52, pot: 2, nota: 5.0, iv: 120, q: 1.2, m: 'gold', pr: 120_000 },
            { em: nowMs - 3000, sh: false, lv: 48, pot: 2, nota: 5.0, iv: 120, q: 1.2, m: 'gold', pr: 110_000 },
        ]],
    ]);

    const fromEn = estimatePokemonPrice(
        { speciesId: 25, level: 50, potencia: 2, iv: 120, quality: 1.2 },
        5.0,
        salesBySpecies,
        { nowMs },
    );
    const fromPt = estimatePokemonPrice(
        { pokeId: 25, nivel: 50, potencia: 2, iv: 120, qualidade: 1.2 },
        5.0,
        salesBySpecies,
        { nowMs },
    );
    assert.deepEqual(fromPt, fromEn);
    assert.equal(fromPt?.price, 110_000);
    assert.equal(fromPt?.currency, 'gold');
});

test('ws-polyfill: RSV invalido -> 1002, payload fragmentado > MAX_PAYLOAD -> 1009, close reason UTF-8 <= 123 bytes', async () => {
    // 1) RSV1 != 0 -> erro de protocolo / close 1002
    const srvRsv = await startRawWsServer((socket) => {
        // FIN=1, RSV1=1, opcode=1 (0xc1), len=2, payload="hi"
        socket.write(Buffer.from([0xc1, 0x02, 0x68, 0x69]));
    });
    try {
        const result = await new Promise((resolveDone) => {
            const ws = new NodeWebSocket(srvRsv.url);
            let sawError = false;
            ws.onerror = () => { sawError = true; };
            ws.onclose = (ev) => resolveDone({ sawError, code: ev.code });
        });
        assert.equal(result.sawError, true);
        assert.equal(result.code, 1002);
    } finally {
        await srvRsv.close();
    }

    // 2) Frame com tamanho > MAX_PAYLOAD na rede -> 1009 + checagem direta do acumulador fragmentado -> 1009
    const srvBig = await startRawWsServer((socket) => {
        const hdr = Buffer.alloc(10);
        hdr[0] = 0x82; // FIN=1, binary
        hdr[1] = 127; // 64-bit length
        hdr.writeBigUInt64BE(BigInt(256 * 1024 * 1024 + 1), 2);
        socket.write(hdr);
    });
    try {
        const result = await new Promise((resolveDone) => {
            const ws = new NodeWebSocket(srvBig.url);
            ws.onerror = () => {};
            ws.onclose = (ev) => resolveDone({ code: ev.code });
        });
        assert.equal(result.code, 1009);
    } finally {
        await srvBig.close();
    }

    const fakeWs = Object.create(NodeWebSocket.prototype);
    let capturedErrCode = null;
    fakeWs._frag = null;
    fakeWs._protocolError = (code) => { capturedErrCode = code; };
    assert.equal(fakeWs._handleFrame(false, 0x1, Buffer.from('a')), true);
    assert.equal(fakeWs._handleFrame(false, 0x0, { length: 256 * 1024 * 1024 }), false);
    assert.equal(capturedErrCode, 1009);

    // 3) Motivo de fechamento UTF-8 multi-byte truncado em <= 123 bytes sem quebrar caractere
    let serverCloseFrame = null;
    const srvUtf8 = await startRawWsServer(async (socket) => {
        serverCloseFrame = await readNextClientFrame(socket);
        socket.end();
    });
    try {
        await new Promise((resolveDone) => {
            const ws = new NodeWebSocket(srvUtf8.url);
            ws.onopen = () => ws.close(1000, 'é'.repeat(80));
            ws.onclose = () => resolveDone();
        });
        assert.ok(serverCloseFrame);
        assert.equal(serverCloseFrame.opcode, 0x8);
        assert.equal(serverCloseFrame.payload.readUInt16BE(0), 1000);
        const reasonBuf = serverCloseFrame.payload.subarray(2);
        assert.ok(reasonBuf.length <= 123);
        const reasonStr = reasonBuf.toString('utf8');
        assert.equal(reasonStr.includes('\uFFFD'), false);
        assert.equal(reasonStr, 'é'.repeat(61));
        assert.equal(reasonBuf.length, 122);
    } finally {
        await srvUtf8.close();
    }
});

test('mobile-sync: normalizePeerUrl rejeita 169.254.169.254 e /celular?code=wrong retorna 429 apos falhas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-audit-ms-'));
    const srv = await createMobileSyncServer({
        getControllers: () => new Map(),
        role: 'pc',
        host: '127.0.0.1',
        port: 0,
        dataRoot: dir,
        deviceName: 'AuditPC',
    });
    try {
        const base = srv.url;
        const localTok = await fetch(`${base}/api/local-token`).then((r) => r.json());
        assert.equal(localTok.ok, true);

        const ssrfRes = await fetch(`${base}/api/peer/connect`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${localTok.token}`,
            },
            body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data', pin: '123456' }),
        });
        assert.equal(ssrfRes.status, 400);
        const ssrfJson = await ssrfRes.json();
        assert.equal(ssrfJson.ok, false);
        assert.match(ssrfJson.error, /endereço do PC no seu Wi-Fi/i);

        for (let i = 0; i < 5; i++) {
            const bad = await fetch(`${base}/celular?code=wrong`);
            assert.equal(bad.status, 200);
        }
        const locked = await fetch(`${base}/celular?code=wrong`);
        assert.equal(locked.status, 429);
    } finally {
        await srv.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('electron/main.mjs: DIRECT_CONTROLLER_ACTIONS inclui auction-list, auction-arm e auction-stop', () => {
    const src = readFileSync('src/electron/main.mjs', 'utf8');
    const match = src.match(/const DIRECT_CONTROLLER_ACTIONS = new Set\(\[([\s\S]*?)\]\);/);
    assert.ok(match, 'DIRECT_CONTROLLER_ACTIONS nao encontrado em src/electron/main.mjs');
    const block = match[1];
    assert.ok(block.includes("'auction-list'"));
    assert.ok(block.includes("'auction-arm'"));
    assert.ok(block.includes("'auction-stop'"));
});

test('ball-selection: seguro quando ballMaxGoldPerThrow ou ballPrices estao ausentes/undefined', () => {
    const corpse = { level: 80, shiny: false };
    const balls = { 1: 10, 4: 5 };

    assert.equal(pickHeadlessBallForCorpse(corpse, balls, {}, 1000, undefined), 4);
    assert.equal(pickHeadlessBallForCorpse(corpse, balls, { ballMaxGoldPerThrow: undefined }, 1000, undefined), 4);
    assert.equal(pickHeadlessBallForCorpse(corpse, balls, { ballMaxGoldPerThrow: 50 }, 1000, {}), 1);
    assert.equal(pickHeadlessBallForCorpse(corpse, balls, { ballMaxGoldPerThrow: 50 }, 1000, undefined), 1);
});

test('regras de UI: eventos sem rotulo "Mais recente" (o destaque visual basta)', () => {
    const hub = readFileSync(new URL('../src/electron/hub-ui.js', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/electron/styles.css', import.meta.url), 'utf8');
    assert.doesNotMatch(hub, />Mais recente</);
    assert.doesNotMatch(css, /ev-latest-label/);
});
test('crash.log: IPC de exibir usa caminho fixo do main e o sino chama a ponte', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const preload = readFileSync(new URL('../src/electron/preload.cjs', import.meta.url), 'utf8');
    const hub = readFileSync(new URL('../src/electron/hub-ui.js', import.meta.url), 'utf8');
    assert.match(main, /ipcHandle\('hub:crash-log-show', \(\) => \{[\s\S]{0,200}?shell\.showItemInFolder\(CRASH_LOG_PATH\)/);
    assert.match(preload, /showCrashLog: \(\) => ipcRenderer\.invoke\('hub:crash-log-show'\)/);
    assert.match(hub, /r\.event === 'error' && !ACCOUNTS\.includes\(r\.acc\)[\s\S]{0,120}showCrashLog/);
});