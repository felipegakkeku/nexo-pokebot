// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { STALE_SHORTCUT_NAME, removeStaleElectronShortcut } from '../src/desktop/stale-shortcut.mjs';

const dist = join(tmpdir(), 'nexo-dist');
const appId = 'com.nexo.pokebot';
const execPath = join(dist, 'Nexo PokeBot.exe');
const ours = { target: join(dist, 'electron.exe'), appUserModelId: appId };

function run(t, details, exe = execPath) {
    const programsDir = mkdtempSync(join(tmpdir(), 'nexo-lnk-'));
    t.after(() => rmSync(programsDir, { recursive: true, force: true }));
    const lnk = join(programsDir, STALE_SHORTCUT_NAME);
    writeFileSync(lnk, 'x');
    const readShortcut = () => { if (details instanceof Error) throw details; return details; };
    return { removed: removeStaleElectronShortcut({ appId, execPath: exe, programsDir, readShortcut }), left: existsSync(lnk) };
}

test('atalho "Electron" do próprio Nexo é retirado', (t) => {
    assert.deepEqual(run(t, ours), { removed: true, left: false });
});

test('atalho "Electron" de outro programa, ilegível ou em uso pelo electron.exe fica', (t) => {
    const kept = { removed: false, left: true };
    assert.deepEqual(run(t, { ...ours, target: join(tmpdir(), 'outro', 'electron.exe') }), kept);
    assert.deepEqual(run(t, { ...ours, appUserModelId: 'electron.app.Outro' }), kept);
    assert.deepEqual(run(t, new Error('ilegível')), kept);
    assert.deepEqual(run(t, ours, join(dist, 'electron.exe')), kept);
});

test('sem atalho não faz nada', () => {
    assert.equal(removeStaleElectronShortcut({ appId, execPath, programsDir: join(tmpdir(), 'nao-existe-nexo'), readShortcut: () => ours }), false);
});
