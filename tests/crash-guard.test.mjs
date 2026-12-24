import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrashRecorder, describeError, installCrashGuard } from '../src/electron/crash-guard.mjs';

test('crash-guard: registra, agrupa repeticoes por 60 s e volta a registrar depois', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crash-guard-'));
    const logFile = join(dir, 'sub', 'crash.log');
    let t = 1_000;
    const rec = createCrashRecorder({ logFile, now: () => t });
    const err = new TypeError("Cannot create property '4' on number '0'");
    const first = rec.record('uncaughtException', err);
    assert.equal(first.first, true);
    assert.equal(rec.record('uncaughtException', err), null);
    assert.equal(rec.record('uncaughtException', err), null);
    t += 61_000;
    const again = rec.record('uncaughtException', err);
    assert.equal(again.count, 2);
    const log = readFileSync(logFile, 'utf8');
    assert.match(log, /Cannot create property/);
    assert.match(log, /\+2 repeticoes agrupadas/);
    assert.equal(rec.total, 4);
});

test('crash-guard: rotaciona o log acima do limite', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crash-guard-'));
    const logFile = join(dir, 'crash.log');
    writeFileSync(logFile, 'x'.repeat(2_000));
    const rec = createCrashRecorder({ logFile, maxBytes: 1_000 });
    rec.record('unhandledRejection', new Error('falhou'));
    assert.ok(existsSync(`${logFile}.1`));
    assert.match(readFileSync(logFile, 'utf8'), /falhou/);
});

test('crash-guard: instala tratadores, avisa a UI uma vez e nunca relanca', () => {
    const proc = new EventEmitter();
    const reports = [];
    const guard = installCrashGuard({ processRef: proc, logFile: null, onReport: (r) => { reports.push(r); throw new Error('ui caiu'); } });
    const boom = () => new Error('boom');
    proc.emit('uncaughtException', boom());
    proc.emit('uncaughtException', boom());
    proc.emit('unhandledRejection', 'texto solto');
    assert.equal(reports.length, 2);
    assert.equal(reports[1].kind, 'unhandledRejection');
    guard.dispose();
    assert.equal(proc.listenerCount('uncaughtException'), 0);
});

test('crash-guard: describeError aceita valores que nao sao Error', () => {
    assert.equal(describeError('x').message, 'x');
    assert.equal(describeError({ a: 1 }).message, '{"a":1}');
    const circ = {}; circ.self = circ;
    assert.equal(typeof describeError(circ).message, 'string');
});

test('crash-guard: segredos e dados pessoais nao vao para o log', () => {
    const err = new Error('Failed to parse URL from https://x.io/ws?token=SEGREDO1&a=1 em C:\\Users\\Fulano\\app');
    const obj = { headers: { authorization: 'Bearer SEGREDO2', cookie: 'sid=SEGREDO3; b=2' }, email: 'alguem@exemplo.com', accessToken: 'SEGREDO4' };
    const text = [err, obj, 'Cookie: sid=SEGREDO5; x=1', 'eyJhbGciOi.eyJzdWIiOi.SEGREDO6']
        .map((e) => JSON.stringify(describeError(e))).join('\n');
    assert.doesNotMatch(text, /SEGREDO|Fulano|alguem@/);
    assert.match(text, /a=1/);
});
