// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { buildWindowsApplyScript, updateBlocker } from '../src/desktop/updater.mjs';

const FILES = ['src/a/1.mjs', 'src/m/lock.mjs', 'src/z/9.mjs', 'assets/x.txt', 'package.json'];
const ps = (args) => spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true });

// share: 'None' trava também a leitura (cópia de rollback falha); 'Read' deixa copiar e falha só na troca.
async function applyUpdate(share) {
    const base = mkdtempSync(join(tmpdir(), 'nexo-apply-'));
    const app = join(base, 'App ção');
    const stage = join(base, 'stage');
    const log = join(base, 'log.txt');
    for (const [root, version] of [[app, '1.0.50'], [stage, '1.0.57']]) {
        for (const d of ['src/a', 'src/m', 'src/z', 'assets', 'dist']) mkdirSync(join(root, d), { recursive: true });
        for (const f of FILES) writeFileSync(join(root, f), JSON.stringify({ version, pad: version === '1.0.50' ? '' : 'novo' }));
        copyFileSync('C:/Windows/System32/where.exe', join(root, 'Nexo PokeBot.exe'));
    }
    mkdirSync(join(base, 'tmp'));
    writeFileSync(join(app, '.pokebot-session.json'), 'FALSA');
    const script = join(base, 'apply.ps1');
    writeFileSync(script, `\uFEFF${buildWindowsApplyScript({ stageRoot: stage, appDir: app, launchExe: join(app, 'Nexo PokeBot.exe'), tempRoot: join(base, 'tmp'), logPath: log })}`);
    let lock = null;
    if (share) {
        lock = ps(['-Command', `$f=[IO.File]::Open('${join(app, 'src/m/lock.mjs')}','Open','Read','${share}'); 'ok'; Start-Sleep 90`]);
        await new Promise((done) => { lock.stdout.once('data', done); });
    }
    try {
        const code = await new Promise((done) => { ps(['-File', script]).once('exit', done); });
        if (lock) { const gone = new Promise((done) => { lock.once('exit', done); }); lock.kill(); await gone; }
        return {
            code,
            versions: [...new Set(FILES.map((f) => JSON.parse(readFileSync(join(app, f), 'utf8')).version))],
            log: readFileSync(log, 'utf8'),
            rollback: existsSync(join(app, '.pokebot-rollback')),
            session: readFileSync(join(app, '.pokebot-session.json'), 'utf8'),
        };
    } finally {
        lock?.kill();
        rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
}

test('atualização: arquivo preso nunca deixa versões misturadas e o app sempre reabre', { skip: process.platform !== 'win32' }, async () => {
    const [ok, noBackup, midway] = await Promise.all([applyUpdate(null), applyUpdate('None'), applyUpdate('Read')]);
    assert.deepEqual([ok.code, ok.versions, ok.rollback], [0, ['1.0.57'], true]);
    assert.deepEqual([noBackup.code, noBackup.versions, noBackup.rollback], [1, ['1.0.50'], false]);
    assert.match(noBackup.log, /nada foi alterado/);
    assert.deepEqual([midway.code, midway.versions, midway.rollback], [1, ['1.0.50'], false]);
    assert.match(midway.log, /Versao anterior restaurada/);
    for (const r of [ok, noBackup, midway]) {
        assert.match(r.log, /Relancado/);
        assert.equal(r.session, 'FALSA');
    }
});

test('atualização: confere escrita e espaço antes de baixar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-room-'));
    const disk = (bytes) => () => ({ bavail: bytes, bsize: 1 });
    try {
        assert.equal(updateBlocker({ rootDir: dir, assetSize: 100, statfs: disk(400) }), null);
        assert.match(updateBlocker({ rootDir: dir, assetSize: 100, statfs: disk(399) }), /espaço/);
        assert.match(updateBlocker({ rootDir: join(dir, 'nao-existe') }), /gravar/);
        assert.equal(updateBlocker({ rootDir: dir, assetSize: 100, statfs: () => { throw new Error('x'); } }), null);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
