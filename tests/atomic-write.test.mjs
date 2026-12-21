import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJsonRecovering, sweepStaleTemps, writeFileAtomic } from '../src/headless/atomic-write.mjs';

const withDir = (fn) => {
    const dir = mkdtempSync(join(tmpdir(), 'atomic-write-'));
    try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const locked = () => Object.assign(new Error('locked'), { code: 'EPERM' });

test('atomic-write: troca o conteudo e nao deixa temporario', () => withDir((dir) => {
    const file = join(dir, 'a.json');
    writeFileSync(file, '{"v":1}');
    writeFileAtomic(file, '{"v":2}', 'utf8');
    assert.equal(readFileSync(file, 'utf8'), '{"v":2}');
    assert.deepEqual(readdirSync(dir), ['a.json']);
}));

test('atomic-write: falha ao escrever o temporario preserva o arquivo antigo inteiro', () => withDir((dir) => {
    const file = join(dir, 'a.json');
    writeFileSync(file, '{"v":1}');
    const fsImpl = { writeFileSync: () => { throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' }); } };
    assert.throws(() => writeFileAtomic(file, '{"v":2}', 'utf8', fsImpl), /disco cheio/);
    assert.equal(readFileSync(file, 'utf8'), '{"v":1}');
    assert.deepEqual(readdirSync(dir), ['a.json']);
}));

test('atomic-write: destino travado (EPERM duas vezes) cai na escrita direta e limpa o temporario', () => withDir((dir) => {
    const file = join(dir, 'a.json');
    writeFileSync(file, '{"v":1}');
    let renames = 0;
    writeFileAtomic(file, '{"v":3}', 'utf8', { renameSync: () => { renames += 1; throw locked(); } });
    assert.equal(renames, 2);
    assert.equal(readFileSync(file, 'utf8'), '{"v":3}');
    assert.deepEqual(readdirSync(dir), ['a.json']);
}));

test('atomic-write: EPERM so na primeira tentativa resolve no rename seguinte', () => withDir((dir) => {
    const file = join(dir, 'a.json');
    let first = true;
    writeFileAtomic(file, 'ok', 'utf8', { renameSync: (a, b) => { if (first) { first = false; throw locked(); } renameSync(a, b); } });
    assert.equal(readFileSync(file, 'utf8'), 'ok');
    assert.equal(existsSync(`${file}.${process.pid}.tmp`), false);
}));

test('atomic-write: erro de rename que nao e trava sobe e nao deixa temporario', () => withDir((dir) => {
    const file = join(dir, 'a.json');
    assert.throws(() => writeFileAtomic(file, 'x', 'utf8', { renameSync: () => { throw Object.assign(new Error('xdev'), { code: 'EXDEV' }); } }), /xdev/);
    assert.deepEqual(readdirSync(dir), []);
}));

test('config ilegivel: motor sobe com padrao, guarda copia .ilegivel e avisa no log', async () => {
    const { setSecretKeyProvider } = await import('../src/headless/secret-store.mjs');
    const { createHeadlessController } = await import('../src/headless/gui-server.mjs');
    setSecretKeyProvider(() => Buffer.alloc(32, 7));
    await withDirAsync(async (dir) => {
        const configPath = join(dir, 'headless-config.json');
        writeFileSync(configPath, '{"autoCapture": true, "trunc');
        const controller = createHeadlessController({
            cwd: dir, configPath, disableBrowserProfileSync: true,
            resolveSession: () => ({ nick: 'C', token: 't', provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'C', exp: Date.now() + 3_600_000 }, source: 'mock', cachePath: join(dir, 's.json') }),
        });
        try {
            assert.equal(readFileSync(`${configPath}.ilegivel`, 'utf8'), '{"autoCapture": true, "trunc');
            assert.ok((controller.getSnapshot({ lite: true }).modeWarnings || []).some((w) => w.code === 'config-reset'), 'aviso no sino');
            const logs = controller.getSnapshot({ lite: true }).logs || [];
            assert.ok(logs.some((l) => /ilegível e voltou ao padrão/.test(String(l.text))), 'aviso no log');
        } finally {
            await controller.stop?.();
        }
    });
});

async function withDirAsync(fn) {
    const dir = mkdtempSync(join(tmpdir(), 'atomic-write-'));
    try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('config ilegivel com copia boa: recupera do .bak, restaura o principal e avisa', async () => {
    const { setSecretKeyProvider } = await import('../src/headless/secret-store.mjs');
    const { createHeadlessController } = await import('../src/headless/gui-server.mjs');
    setSecretKeyProvider(() => Buffer.alloc(32, 7));
    const session = (dir) => () => ({ nick: 'C', token: 't', provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'C', exp: Date.now() + 3_600_000 }, source: 'mock', cachePath: join(dir, 's.json') });
    await withDirAsync(async (dir) => {
        const configPath = join(dir, 'headless-config.json');
        writeFileSync(configPath, JSON.stringify({ economyMode: 'on' }));
        const first = createHeadlessController({ cwd: dir, configPath, disableBrowserProfileSync: true, resolveSession: session(dir) });
        await first.stop?.();
        assert.equal(JSON.parse(readFileSync(`${configPath}.bak`, 'utf8')).economyMode, 'on', 'carga boa grava a copia');
        writeFileSync(configPath, '{"economyMode": "on", "tru');
        const second = createHeadlessController({ cwd: dir, configPath, disableBrowserProfileSync: true, resolveSession: session(dir) });
        try {
            assert.equal(second.getSnapshot({ lite: true }).config?.economyMode, 'on');
            assert.ok((second.getSnapshot({ lite: true }).modeWarnings || []).some((w) => w.code === 'config-recovered'), 'aviso no sino');
            assert.equal(JSON.parse(readFileSync(configPath, 'utf8')).economyMode, 'on', 'principal restaurado');
            assert.equal(readFileSync(`${configPath}.ilegivel`, 'utf8'), '{"economyMode": "on", "tru');
            const logs = second.getSnapshot({ lite: true }).logs || [];
            assert.ok(logs.some((l) => /recuperada da última cópia boa/.test(String(l.text))));
        } finally {
            await second.stop?.();
        }
    });
});

test('writeFileAtomic: apaga temporario orfao de outro pid e preserva o resto', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aw-sweep-'));
    try {
        const target = join(dir, 'estado.json');
        writeFileSync(`${target}.999999.tmp`, 'lixo');
        writeFileSync(`${target}.bak`, 'copia');
        writeFileSync(join(dir, 'outro.json.123.tmp'), 'de outro alvo');
        writeFileSync(`${target}.abc.tmp`, 'nao e pid');
        writeFileAtomic(target, '{"ok":1}');
        assert.equal(existsSync(`${target}.999999.tmp`), false, 'orfao removido');
        assert.equal(readFileSync(target, 'utf8'), '{"ok":1}');
        for (const keep of [`${target}.bak`, join(dir, 'outro.json.123.tmp'), `${target}.abc.tmp`]) assert.ok(existsSync(keep), keep);
        writeFileSync(`${target}.888888.tmp`, 'lixo novo');
        writeFileAtomic(target, '{"ok":2}');
        assert.ok(existsSync(`${target}.888888.tmp`), 'varre so na primeira gravacao do alvo');
        assert.equal(sweepStaleTemps(target), 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('readJsonRecovering: grava .bak na leitura boa e restaura dele quando o alvo quebra', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aw-rec-'));
    try {
        const target = join(dir, 'som.json');
        writeFileSync(target, '{"volume":0.4}');
        assert.deepEqual(readJsonRecovering(target), { volume: 0.4 });
        assert.equal(readFileSync(`${target}.bak`, 'utf8'), '{"volume":0.4}');
        writeFileSync(target, '{"volume":0.');
        const seen = [];
        assert.deepEqual(readJsonRecovering(target, { onRecovered: (f) => seen.push(f) }), { volume: 0.4 });
        assert.deepEqual(seen, [target]);
        assert.equal(readFileSync(target, 'utf8'), '{"volume":0.4}', 'alvo restaurado');
        assert.equal(readFileSync(`${target}.ilegivel`, 'utf8'), '{"volume":0.');
        const other = join(dir, 'lives.json');
        writeFileSync(other, 'quebrado');
        assert.throws(() => readJsonRecovering(other), SyntaxError, 'sem .bak lanca como antes');
        assert.throws(() => readJsonRecovering(join(dir, 'nao-existe.json')), /ENOENT/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
