// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findSessions, isolatedEnv, lowerDrive } from '../scripts/testar-abertura.mjs';

test('teste de abertura: nada da pessoa chega à cópia', () => {
    const dir = join(tmpdir(), 'nexo-abertura-x');
    const source = {
        Path: 'C:\\Windows', UserProfile: 'C:\\Users\\alguem', LOCALAPPDATA: 'C:\\Users\\alguem\\AppData\\Local', APPDATA: 'C:\\a', TEMP: 'C:\\t', Tmp: 'C:\\t',
        POKEIDLE_NICK: 'gake', POKEIDLE_TOKEN: 'segredo', NEXO_DATA_DIR: 'C:\\dados', NEXO_ECO: '1', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--x', NODE_TEST_CONTEXT: 'child',
    };
    const env = isolatedEnv(source, dir);
    assert.equal(env.Path, 'C:\\Windows');
    for (const key of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'NEXO_DATA_DIR']) assert.ok(env[key].startsWith(dir), key);
    const names = Object.keys(env).map((key) => key.toUpperCase());
    assert.equal(new Set(names).size, names.length, 'nome repetido com outra caixa traria a pasta real de volta');
    for (const key of ['POKEIDLE_NICK', 'POKEIDLE_TOKEN', 'NEXO_ECO', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT']) assert.equal(key in env, false, key);
    assert.equal(source.POKEIDLE_TOKEN, 'segredo');
});

test('teste de abertura: acha sessão importada em qualquer conta', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-sessao-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.deepEqual(findSessions(dir), []);
    assert.deepEqual(findSessions(join(dir, 'nao-existe')), []);
    mkdirSync(join(dir, '.pokebot-accounts', '2'), { recursive: true });
    mkdirSync(join(dir, 'Session Storage'));
    writeFileSync(join(dir, '.pokebot-accounts', '2', '.pokebot-session.json'), '{}');
    assert.deepEqual(findSessions(dir), [join('.pokebot-accounts', '2', '.pokebot-session.json')]);
});

test('teste de abertura: troca só a letra do disco', () => {
    assert.equal(lowerDrive('C:\\App\\Main.mjs'), 'c:\\App\\Main.mjs');
    assert.equal(lowerDrive('d:\\X'), 'd:\\X');
});
