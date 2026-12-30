// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { STALE_SHORTCUT_NAME, brandedExeFor, removeStaleElectronShortcut } from '../src/desktop/stale-shortcut.mjs';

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
    // Deixado por outra pasta do Nexo: a identidade é a mesma e o nome errado também
    assert.deepEqual(run(t, { ...ours, target: join(tmpdir(), 'outro', 'electron.exe') }), { removed: true, left: false });
});

test('atalho "Electron" de outro programa, ilegível ou em uso pelo electron.exe fica', (t) => {
    const kept = { removed: false, left: true };
    assert.deepEqual(run(t, { ...ours, target: join(dist, 'outro.exe') }), kept);
    assert.deepEqual(run(t, { ...ours, appUserModelId: 'electron.app.Outro' }), kept);
    assert.deepEqual(run(t, new Error('ilegível')), kept);
    assert.deepEqual(run(t, ours, join(dist, 'electron.exe')), kept);
});

test('sem atalho não faz nada', () => {
    assert.equal(removeStaleElectronShortcut({ appId, execPath, programsDir: join(tmpdir(), 'nao-existe-nexo'), readShortcut: () => ours }), false);
});

test('aberto pelo electron.exe, o app troca para o Nexo PokeBot.exe antes de tocar nos dados', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-exe-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const raw = join(dir, 'electron.exe');
    const branded = join(dir, 'Nexo PokeBot.exe');
    assert.equal(brandedExeFor(raw), null, 'sem o executável da marca, segue pelo electron.exe');
    writeFileSync(branded, 'x');
    assert.equal(brandedExeFor(raw), branded);
    assert.equal(brandedExeFor(branded), null, 'já é o da marca: não pode abrir em laço');
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    assert.ok(main.indexOf('brandedExeFor(process.execPath)') < main.indexOf('prepareDataRoot({'));
});
