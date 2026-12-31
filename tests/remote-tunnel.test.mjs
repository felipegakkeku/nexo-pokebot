// O programa de conexão é sempre falso aqui: nada é baixado nem executado de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLOUDFLARED, createPublishedLookup, createRemoteTunnel } from '../src/headless/remote-tunnel.mjs';

const CONTENT = Buffer.from('programa falso para teste '.repeat(400));
const BINARY = { version: '9.9.9', url: 'https://exemplo.invalid/cloudflared.exe', size: CONTENT.length, sha256: createHash('sha256').update(CONTENT).digest('hex') };
const URL_A = 'https://aaa-bbb-ccc.trycloudflare.com';
const URL_B = 'https://ddd-eee-fff.trycloudflare.com';
const FAST = {
    downloadStallMs: 200, urlWaitMs: 150, firstCheckMs: 2, verifyEveryMs: 5, verifyWaitMs: 60, checkTimeoutMs: 100,
    healthyEveryMs: 10, unhealthyEveryMs: 5, stableMs: 1000, stopWaitMs: 100, backoffMs: [5, 20], exitReadMs: 5, limitedMs: [80, 5000],
};
const until = async (cond, ms = 3000) => {
    const end = Date.now() + ms;
    while (!cond()) {
        if (Date.now() > end) throw new Error('tempo esgotado');
        await new Promise((r) => setTimeout(r, 2));
    }
};
const answer = (over = {}) => new Response(JSON.stringify({ ok: true, via: 'remote', ...over }), { status: 200 });

function harness(t, { installed = true, content = CONTENT, onSpawn, fetchImpl, timings, ...options } = {}) {
    const dataRoot = mkdtempSync(join(tmpdir(), 'nexo-conexao-'));
    const binDir = join(dataRoot, 'bin');
    const exe = join(binDir, 'cloudflared-9.9.9.exe');
    if (installed) {
        mkdirSync(binDir);
        writeFileSync(exe, content);
    }
    const children = [];
    const states = [];
    const spawnImpl = (path, args, opts) => {
        const child = new EventEmitter();
        Object.assign(child, { pid: 70_000 + children.length, path, args, opts, stderr: new EventEmitter(), killed: false });
        child.kill = () => { if (!child.killed) { child.killed = true; setImmediate(() => child.emit('exit', null)); } };
        children.push(child);
        setImmediate(() => (onSpawn || ((c) => c.stderr.emit('data', `INF |  ${URL_A}  |\n`)))(child, children.length));
        return child;
    };
    const tunnel = createRemoteTunnel({
        dataRoot,
        getTargetPort: () => 45678,
        onState: (s) => states.push(s),
        spawnImpl,
        fetchImpl: fetchImpl || (async () => answer()),
        isPublished: async () => null,
        binary: BINARY,
        timings: { ...FAST, ...timings },
        ...options,
    });
    t.after(async () => {
        await tunnel.stop();
        rmSync(dataRoot, { recursive: true, force: true });
    });
    return { tunnel, children, states, dataRoot, binDir, exe };
}
const stream = (...chunks) => new Response(new ReadableStream({
    start(c) { for (const chunk of chunks) c.enqueue(new Uint8Array(chunk)); c.close(); },
}));

test('o programa fixado é o oficial da Cloudflare, com versão, tamanho e SHA-256', () => {
    assert.equal(CLOUDFLARED.url, `https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED.version}/cloudflared-windows-amd64.exe`);
    assert.match(CLOUDFLARED.sha256, /^[0-9a-f]{64}$/);
    assert.equal(CLOUDFLARED.size, 56006800);
});

test('download confere tamanho e SHA-256, mostra o andamento e não deixa sobra', async (t) => {
    const progress = [];
    const { tunnel, exe, binDir, states } = harness(t, { installed: false, fetchImpl: async () => stream(CONTENT.subarray(0, 4000), CONTENT.subarray(4000)) });
    assert.equal(tunnel.isInstalled(), false);
    assert.deepEqual(await tunnel.install({ onProgress: (p) => progress.push(p.percent) }), { ok: true });
    assert.equal(tunnel.isInstalled(), true);
    assert.deepEqual(readFileSync(exe), CONTENT);
    assert.deepEqual(readdirSync(binDir), ['cloudflared-9.9.9.exe']);
    assert.equal(progress.at(-1), 100);
    assert.deepEqual(states.map((s) => s.status), ['installing', 'off']);
});

test('download errado nunca vira programa: adulterado, curto, longo, HTTP e rede', async (t) => {
    const fake = Buffer.from(CONTENT);
    fake[10] ^= 1;
    const cases = [
        [async () => stream(fake), /não é o oficial/],
        [async () => stream(CONTENT.subarray(0, 100)), /incompleto/],
        [async () => stream(CONTENT, Buffer.from('x')), /maior/],
        [async () => new Response('não', { status: 404 }), /HTTP 404/],
        [async () => { throw new TypeError('fetch failed', { cause: new Error('ENOTFOUND') }); }, /ENOTFOUND/],
        [(_u, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }), /parou no meio/],
    ];
    for (const [fetchImpl, expected] of cases) {
        const { tunnel, binDir, children } = harness(t, { installed: false, fetchImpl });
        const res = await tunnel.install();
        assert.equal(res.ok, false);
        assert.match(res.error, expected);
        assert.deepEqual(readdirSync(binDir), []);
        assert.equal(tunnel.getState().status, 'error');
        assert.equal((await tunnel.start()).status, 'error');
        assert.equal(children.length, 0);
    }
});

test('liga com os parâmetros certos e só fica ligado depois de o endereço responder', async (t) => {
    process.env.TUNNEL_TESTE_NEXO = 'x';
    t.after(() => { delete process.env.TUNNEL_TESTE_NEXO; });
    let tries = 0;
    const urls = [];
    const { tunnel, children, states, exe, binDir } = harness(t, { timings: { verifyWaitMs: 3000 },
        fetchImpl: async (url) => {
            urls.push(url);
            tries += 1;
            if (tries < 4) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
            return answer();
        },
    });
    const state = await tunnel.start();
    assert.equal(state.status, 'on');
    assert.equal(state.url, URL_A);
    assert.equal(children.length, 1);
    const [{ path, args, opts }] = children;
    assert.equal(path, exe);
    assert.deepEqual(args, ['tunnel', '--config', join(binDir, 'cloudflared-vazio.yml'), '--no-autoupdate', '--url', 'http://127.0.0.1:45678']);
    assert.equal(readFileSync(args[2], 'utf8'), '');
    assert.equal(opts.windowsHide, true);
    assert.equal(opts.shell, false);
    assert.equal(opts.env.TUNNEL_TESTE_NEXO, undefined);
    assert.equal(urls[0], `${URL_A}/api/info`);
    assert.deepEqual(states.map((s) => s.status), ['starting', 'on']);
});

test('só aceita endereço exato da trycloudflare.com, mesmo cortado em pedaços', async (t) => {
    const { tunnel } = harness(t, {
        onSpawn: (child) => {
            for (const line of [
                'ERR failed to request https://api.trycloudflare.com/tunnel\n',
                'INF https://aaa.trycloudflare.com.evil.com\n',
                'INF http://sem-https.trycloudflare.com\n',
                'INF https://evil.com/https.trycloudflare.com\n',
                'INF https://user@x.trycloudflare.com https://y.trycloudflare.com:99 https://z.trycloudflare.com/caminho\n',
                'INF |  https://ddd-eee', '-fff.trycloudflare.com  ', '|\n',
            ]) child.stderr.emit('data', line);
        },
    });
    assert.equal((await tunnel.start()).url, URL_B);
});

test('resposta que não é do painel não conta, e a próxima tentativa troca o protocolo', async (t) => {
    let good = false;
    const { tunnel, children, states } = harness(t, { fetchImpl: async () => (good ? answer() : answer({ via: 'lan' })) });
    const first = await tunnel.start();
    assert.equal(first.status, 'retrying');
    assert.match(first.error, /ainda não respondeu/);
    good = true;
    await until(() => tunnel.getState().status === 'on');
    assert.equal(children[0].killed, true);
    assert.ok(!children[0].args.includes('--protocol'));
    assert.deepEqual(children[1].args.slice(4, 6), ['--protocol', 'http2']);
    assert.ok(!states.some((s) => s.status === 'on' && !s.url));
});

const CONNECTED = 'INF Registered tunnel connection protocol=quic\n';
const announceAndConnect = (child) => child.stderr.emit('data', `INF ${URL_A} \n${CONNECTED}`);

test('endereço que demora a entrar no ar fica o mesmo, avisa na tela e só é acessado depois de existir', async (t) => {
    let published = false;
    const hosts = [];
    let fetches = 0;
    const { tunnel, children, states } = harness(t, {
        onSpawn: announceAndConnect,
        timings: { verifyWaitMs: 20, publishNoticeMs: 10, publishEveryMs: 5, publishWaitMs: 5000 },
        isPublished: async (host) => { hosts.push(host); return published; },
        fetchImpl: async () => { fetches += 1; return answer(); },
    });
    assert.equal((await tunnel.start()).status, 'publishing');
    await new Promise((r) => setTimeout(r, 150)); // bem mais que a espera antiga
    assert.equal(tunnel.getState().status, 'publishing');
    assert.equal(tunnel.getState().url, '');
    assert.equal(children.length, 1);
    assert.equal(fetches, 0);
    assert.equal(hosts[0], new URL(URL_A).hostname);
    published = true;
    await until(() => tunnel.getState().status === 'on');
    assert.equal(tunnel.getState().url, URL_A);
    assert.equal(children.length, 1);
    assert.deepEqual(states.map((s) => s.status), ['starting', 'publishing', 'on']);
});

test('endereço que nunca entra no ar é trocado no limite, sem trocar o protocolo que conectou', async (t) => {
    const { tunnel, children, states } = harness(t, {
        onSpawn: announceAndConnect,
        timings: { publishNoticeMs: 5, publishEveryMs: 5, publishWaitMs: 40 },
        isPublished: async () => false,
    });
    await tunnel.start();
    await until(() => children.length === 2);
    assert.match(states.find((s) => s.status === 'retrying').error, /pedir outro/);
    assert.ok(!children[1].args.includes('--protocol'));
});

test('limite de pedidos da Cloudflare: diz o motivo e espera bem mais antes de pedir de novo', async (t) => {
    const { tunnel, children } = harness(t, {
        onSpawn: (child) => {
            child.killed = true;
            child.emit('exit', 1);
            child.stderr.emit('data', 'quick tunnel provisioning failed with status 429'); // sem quebra de linha e depois da saída
        },
    });
    const state = await tunnel.start();
    assert.equal(state.status, 'retrying');
    assert.match(state.error, /excesso de pedidos/);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(children.length, 1);
    await until(() => children.length === 2);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(children.length, 2);
    assert.match(tunnel.getState().error, /excesso de pedidos/);
});

test('desligar enquanto o endereço não entra no ar encerra tudo', async (t) => {
    const { tunnel, children } = harness(t, {
        onSpawn: announceAndConnect,
        timings: { publishNoticeMs: 5, publishWaitMs: 5000 },
        isPublished: async () => false,
    });
    await tunnel.start();
    await tunnel.stop();
    assert.equal(tunnel.getState().status, 'off');
    assert.equal(children[0].killed, true);
});

test('consulta ao DNS oficial separa "ainda não existe" de "não deu para saber"', async () => {
    const asked = [];
    let answerFor = async () => ['104.16.0.1'];
    const makeResolver = () => ({
        servers: null,
        setServers(list) { this.servers = list; },
        resolveNs: async () => ['a.ns', 'b.ns'],
        resolve4(host) {
            if (host === 'a.ns') return Promise.resolve(['1.1.1.10']);
            if (host === 'b.ns') return Promise.reject(new Error('fora'));
            asked.push(this.servers);
            return answerFor();
        },
    });
    const lookup = createPublishedLookup({ makeResolver });
    assert.equal(await lookup('x.trycloudflare.com'), true);
    answerFor = async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); };
    assert.equal(await lookup('x.trycloudflare.com'), false);
    answerFor = async () => { throw Object.assign(new Error('x'), { code: 'ETIMEOUT' }); };
    assert.equal(await lookup('x.trycloudflare.com'), null);
    assert.deepEqual(asked, [['1.1.1.10'], ['1.1.1.10'], ['1.1.1.10']]);
});

test('processo que morre volta sozinho, com o endereço novo', async (t) => {
    const { tunnel, children, states } = harness(t, {
        onSpawn: (child, n) => child.stderr.emit('data', `INF ${n === 1 ? URL_A : URL_B} \n`),
    });
    await tunnel.start();
    children[0].killed = true;
    children[0].emit('exit', 1);
    await until(() => tunnel.getState().url === URL_B && tunnel.getState().status === 'on');
    assert.equal(children.length, 2);
    assert.ok(!children[1].args.includes('--protocol'));
    assert.ok(states.some((s) => s.status === 'retrying'));
});

test('sem endereço no prazo tenta de novo com espera crescente', async (t) => {
    const { tunnel, children } = harness(t, { onSpawn: () => {}, timings: { urlWaitMs: 10 } });
    const state = await tunnel.start();
    assert.equal(state.status, 'retrying');
    assert.match(state.error, /Confira a internet/);
    await until(() => children.length >= 3);
    assert.ok(children[0].killed && children[1].killed);
});

test('endereço morto troca rápido; falha curta de internet mantém o mesmo endereço', async (t) => {
    let mode = 'ok';
    let calls = 0;
    const { tunnel, children } = harness(t, {
        fetchImpl: async () => {
            calls += 1;
            if (mode === 'network') throw new TypeError('fetch failed');
            if (mode === 'dead') return new Response('error 1033', { status: 530 });
            return answer();
        },
    });
    await tunnel.start();
    mode = 'network';
    await until(() => tunnel.getState().status === 'retrying');
    assert.equal(tunnel.getState().url, URL_A);
    mode = 'ok';
    await until(() => tunnel.getState().status === 'on');
    assert.equal(children.length, 1);
    mode = 'dead';
    calls = 0;
    await until(() => children[0].killed);
    assert.ok(calls <= 9);
    mode = 'ok';
    await until(() => children.length === 2 && tunnel.getState().status === 'on');
});

test('programa alterado no disco não roda e é apagado', async (t) => {
    const evil = Buffer.from(CONTENT);
    evil[0] ^= 1;
    const { tunnel, children, exe } = harness(t, { content: evil });
    const state = await tunnel.start();
    assert.equal(state.status, 'error');
    assert.match(state.error, /alterado/);
    assert.equal(children.length, 0);
    assert.equal(existsSync(exe), false);
});

test('confere o programa de novo a cada execução', async (t) => {
    const { tunnel, children, exe } = harness(t);
    await tunnel.start();
    const evil = Buffer.from(CONTENT);
    evil[0] ^= 1;
    writeFileSync(exe, evil);
    children[0].killed = true;
    children[0].emit('exit', 1);
    await until(() => tunnel.getState().status === 'error');
    assert.equal(children.length, 1);
});

test('antivírus bloqueando dá erro claro, sem ficar tentando', async (t) => {
    const { tunnel, children } = harness(t, { onSpawn: (child) => child.emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' })) });
    const state = await tunnel.start();
    assert.equal(state.status, 'error');
    assert.match(state.error, /antivírus/);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(children.length, 1);
    const throwing = harness(t, { spawnImpl: () => { throw new Error('UNKNOWN'); } });
    assert.match((await throwing.tunnel.start()).error, /antivírus/);
});

test('desligar encerra o processo, limpa o registro e não volta', async (t) => {
    const { tunnel, children, binDir, states } = harness(t);
    await tunnel.start();
    assert.equal(JSON.parse(readFileSync(join(binDir, 'cloudflared.pid.json'), 'utf8')).pid, 70_000);
    await tunnel.stop();
    assert.equal(children[0].killed, true);
    assert.equal(existsSync(join(binDir, 'cloudflared.pid.json')), false);
    assert.deepEqual([tunnel.getState().status, tunnel.getState().url], ['off', '']);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(children.length, 1);
    assert.equal(states.at(-1).status, 'off');
    assert.equal((await tunnel.start()).status, 'on');
    assert.equal(children.length, 2);
});

test('desligar durante a abertura ou a espera não deixa processo para trás', async (t) => {
    const opening = harness(t);
    const pending = opening.tunnel.start();
    await opening.tunnel.stop();
    assert.equal((await pending).status, 'off');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(opening.children.every((c) => c.killed));
    const waiting = harness(t, { onSpawn: (child) => child.emit('exit', 1), timings: { backoffMs: [30] } });
    assert.equal((await waiting.tunnel.start()).status, 'retrying');
    await waiting.tunnel.stop();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(waiting.children.length, 1);
});

test('sobra da última vez: só encerra se o PID ainda for exatamente o nosso programa', async (t) => {
    const cases = [
        [(exe) => exe.toUpperCase(), (exe) => exe, true],
        [() => 'C:\\Windows\\System32\\notepad.exe', (exe) => exe, false],
        [() => '', (exe) => exe, false],
        [(exe) => exe, () => 'C:\\outro\\cloudflared.exe', false],
    ];
    for (const [running, saved, shouldKill] of cases) {
        const killed = [];
        let exePath = '';
        const { tunnel, exe, binDir } = harness(t, { inspectProcess: async () => running(exePath), killProcess: (pid) => killed.push(pid) });
        exePath = exe;
        writeFileSync(join(binDir, 'cloudflared.pid.json'), JSON.stringify({ pid: 4321, path: saved(exe) }));
        assert.equal((await tunnel.start()).status, 'on');
        assert.deepEqual(killed, shouldKill ? [4321] : []);
        await tunnel.stop();
    }
});

test('sem o painel ligado não abre conexão', async (t) => {
    const { tunnel, children } = harness(t, { getTargetPort: () => 0 });
    assert.match((await tunnel.start()).error, /painel do celular/);
    assert.equal(children.length, 0);
});

test('desligar no meio do download cancela e volta para desligado, sem erro na tela', async (t) => {
    const { tunnel, binDir, states } = harness(t, {
        installed: false,
        fetchImpl: (_u, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }),
        timings: { downloadStallMs: 5000 },
    });
    const pending = tunnel.install();
    await until(() => tunnel.getState().status === 'installing');
    await tunnel.stop();
    assert.equal((await pending).ok, false);
    assert.deepEqual(states.map((s) => s.status), ['installing', 'off']);
    assert.deepEqual(readdirSync(binDir), []);
});
