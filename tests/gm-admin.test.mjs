import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    isOwnerAvailable,
    readGmStats,
    sendGmAviso,
    startGmServer,
    syncGmTunnel,
} from '../src/desktop/gm-admin.mjs';
import { verifyAvisoEnvelope } from '../src/desktop/avisos.mjs';

function makeTempEnv() {
    const base = mkdtempSync(join(tmpdir(), 'nexo-gm-test-'));
    const cfgDir = join(base, 'cfg');
    const dadosDir = join(base, 'dados');
    const rootDir = join(base, 'repo');
    mkdirSync(cfgDir, { recursive: true });
    mkdirSync(dadosDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString('utf8');
    const pubB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    return { base, cfgDir, dadosDir, rootDir, privPem, pubB64, publicKey };
}

test('gm-admin: sem chave privada ou com chave diferente, painel GM fica desabilitado e bloqueado', async () => {
    const env = makeTempEnv();
    try {
        assert.equal(isOwnerAvailable({ cfgDir: env.cfgDir, expectedPublicKey: env.pubB64 }), false);
        const stEmpty = await readGmStats({ cfgDir: env.cfgDir, rootDir: env.rootDir, expectedPublicKey: env.pubB64, probeServer: false });
        assert.deepEqual(stEmpty, { enabled: false });

        const sendDenied = await sendGmAviso({ texto: 'Oi' }, { cfgDir: env.cfgDir, rootDir: env.rootDir, expectedPublicKey: env.pubB64 });
        assert.equal(sendDenied.ok, false);

        const syncDenied = syncGmTunnel({ cfgDir: env.cfgDir, rootDir: env.rootDir, expectedPublicKey: env.pubB64 });
        assert.equal(syncDenied.ok, false);

        // Chave privada de outro par Ed25519 nao deve liberar acesso
        const other = generateKeyPairSync('ed25519');
        writeFileSync(join(env.cfgDir, 'aviso-chave.pem'), other.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'utf8');
        assert.equal(isOwnerAvailable({ cfgDir: env.cfgDir, expectedPublicKey: env.pubB64 }), false);
    } finally {
        rmSync(env.base, { recursive: true, force: true });
    }
});

test('gm-admin: le contador de conexoes, historico de 7 dias, tunel e ultimos avisos', async () => {
    const env = makeTempEnv();
    try {
        writeFileSync(join(env.cfgDir, 'aviso-chave.pem'), env.privPem, 'utf8');
        const tunnelLog = join(env.dadosDir, 'tunnel.log');
        writeFileSync(tunnelLog, 'INF |  https://novo-tunel-teste.trycloudflare.com  |\n', 'utf8');
        writeFileSync(join(env.cfgDir, 'avisos.json'), JSON.stringify({
            publicar: 'http://localhost:3334',
            tunnelLog,
        }), 'utf8');
        writeFileSync(join(env.rootDir, 'avisos-servidor.json'), JSON.stringify({
            servidor: 'https://tunel-antigo.trycloudflare.com',
        }), 'utf8');
        writeFileSync(join(env.dadosDir, 'nexo-avisos-uso.json'), JSON.stringify({
            agora: 7,
            atualizado: '2026-12-10T03:50:00.000Z',
            dias: {
                '2026-12-08': { pico: 5, unicos: 4, conexoes: 18 },
                '2026-12-09': { pico: 9, unicos: 6, conexoes: 31 },
            },
        }), 'utf8');
        writeFileSync(join(env.dadosDir, 'nexo-avisos.json'), JSON.stringify([
            { payload: JSON.stringify({ id: 'a1', titulo: 'Update', texto: 'Nova versao no ar', tipo: 'ok', ts: 1000 }), sig: 'x', at: 1000 },
            { payload: JSON.stringify({ id: 'a2', titulo: 'Evento', texto: 'Double XP agora', tipo: 'info', ts: 2000 }), sig: 'y', at: 2000 },
        ]), 'utf8');

        assert.equal(isOwnerAvailable({ cfgDir: env.cfgDir, expectedPublicKey: env.pubB64 }), true);

        const st = await readGmStats({
            cfgDir: env.cfgDir,
            rootDir: env.rootDir,
            expectedPublicKey: env.pubB64,
            fetchImpl: async () => ({ status: 404 }),
            probeServer: true,
        });
        assert.equal(st.enabled, true);
        assert.equal(st.serverOnline, true);
        assert.equal(st.agora, 7);
        assert.equal(st.dias.length, 2);
        assert.equal(st.dias[0].dia, '2026-12-09');
        assert.equal(st.totais7d.picoMax, 9);
        assert.equal(st.totais7d.conexoesSoma, 49);
        assert.equal(st.tunnelDesincronizado, true);
        assert.equal(st.tunnelAtual, 'https://novo-tunel-teste.trycloudflare.com');
        assert.equal(st.ultimosAvisos.length, 2);
        assert.equal(st.ultimosAvisos[0].id, 'a2');
    } finally {
        rmSync(env.base, { recursive: true, force: true });
    }
});

test('gm-admin: sendGmAviso assina com Ed25519 verificavel, sincroniza tunel e valida entradas', async () => {
    const env = makeTempEnv();
    try {
        writeFileSync(join(env.cfgDir, 'aviso-chave.pem'), env.privPem, 'utf8');
        const tunnelLog = join(env.dadosDir, 'tunnel.log');
        writeFileSync(tunnelLog, 'INF |  https://tunel-fresh.trycloudflare.com  |\n', 'utf8');
        writeFileSync(join(env.cfgDir, 'avisos.json'), JSON.stringify({
            publicar: 'http://localhost:3334',
            tunnelLog,
        }), 'utf8');
        writeFileSync(join(env.rootDir, 'avisos-servidor.json'), JSON.stringify({
            servidor: 'https://tunel-velho.trycloudflare.com',
        }), 'utf8');

        const opts = { cfgDir: env.cfgDir, rootDir: env.rootDir, expectedPublicKey: env.pubB64 };
        assert.equal((await sendGmAviso({ texto: '   ' }, opts)).ok, false);
        assert.equal((await sendGmAviso({ texto: 'Oi', link: 'http://insecure.com' }, opts)).ok, false);
        assert.equal((await sendGmAviso({ texto: 'Oi', ate: '10/12/2026' }, opts)).ok, false);

        const gitCalls = [];
        let posted = null;
        const res = await sendGmAviso(
            { titulo: 'Aviso GM', texto: 'Servidor reiniciando em 5 min', tipo: 'aviso', link: 'https://github.com/felipegakkeku/nexo-pokebot' },
            {
                ...opts,
                runGit: (args) => gitCalls.push(args),
                fetchImpl: async (url, init) => {
                    posted = { url, body: JSON.parse(init.body) };
                    return { ok: true, status: 200, json: async () => ({ ok: true, conectados: 12 }) };
                },
            },
        );
        assert.equal(res.ok, true);
        assert.equal(res.conectados, 12);
        assert.equal(res.tunnelAtualizado, true);
        assert.equal(gitCalls.length, 3);
        assert.equal(posted.url, 'http://localhost:3334/api/nexo/avisos');

        const pubKeyObj = createPublicKey({ key: Buffer.from(env.pubB64, 'base64'), format: 'der', type: 'spki' });
        const verified = verifyAvisoEnvelope(posted.body, pubKeyObj);
        assert.ok(verified, 'envelope assinado deve validar em verifyAvisoEnvelope');
        assert.equal(verified.titulo, 'Aviso GM');
        assert.equal(verified.texto, 'Servidor reiniciando em 5 min');
        assert.equal(verified.tipo, 'aviso');
    } finally {
        rmSync(env.base, { recursive: true, force: true });
    }
});

test('gm-admin: startGmServer inicia containers docker, valida servidor e sincroniza novo tunel', async () => {
    const env = makeTempEnv();
    try {
        const denied = await startGmServer({ cfgDir: env.cfgDir, rootDir: env.rootDir, expectedPublicKey: env.pubB64, waitMs: 0 });
        assert.equal(denied.ok, false);

        writeFileSync(join(env.cfgDir, 'aviso-chave.pem'), env.privPem, 'utf8');
        const tunnelLog = join(env.dadosDir, 'tunnel.log');
        writeFileSync(tunnelLog, 'INF |  https://tunel-antigo.trycloudflare.com  |\n', 'utf8');
        writeFileSync(join(env.cfgDir, 'avisos.json'), JSON.stringify({
            publicar: 'http://localhost:3334',
            tunnelLog,
        }), 'utf8');
        writeFileSync(join(env.rootDir, 'avisos-servidor.json'), JSON.stringify({
            servidor: 'https://tunel-antigo.trycloudflare.com',
        }), 'utf8');

        const dockerCalls = [];
        const gitCalls = [];
        const res = await startGmServer({
            cfgDir: env.cfgDir,
            rootDir: env.rootDir,
            expectedPublicKey: env.pubB64,
            waitMs: 0,
            runDocker: (args) => {
                dockerCalls.push(args);
                writeFileSync(tunnelLog, 'INF |  https://tunel-novo-gm.trycloudflare.com  |\n', 'utf8');
            },
            runGit: (args) => gitCalls.push(args),
            fetchImpl: async () => ({ status: 404 }),
        });
        assert.equal(res.ok, true);
        assert.equal(res.serverOnline, true);
        assert.equal(res.tunnelAtualizado, true);
        assert.equal(res.servidor, 'https://tunel-novo-gm.trycloudflare.com');
        assert.deepEqual(dockerCalls, [['start', 'pokenex-server', 'pokenex-tunnel']]);
        assert.equal(gitCalls.length, 3);
    } finally {
        rmSync(env.base, { recursive: true, force: true });
    }
});

test('gm-admin: arquivos do Painel GM nao contem em-dash (U+2014)', () => {
    const files = [
        'src/desktop/gm-admin.mjs',
        'tests/gm-admin.test.mjs',
    ];
    for (const f of files) {
        const content = readFileSync(f, 'utf8');
        assert.equal(content.includes('\u2014'), false, `${f} nao deve conter em-dash`);
    }
});
