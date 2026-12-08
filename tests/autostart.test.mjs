// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
    AUTOSTART_FLAG,
    START_MINIMIZED_FLAG,
    buildAutoStartLoginSettings,
    readStartupPrefs,
    shouldStartHidden,
    writeStartupPrefs,
} from '../src/desktop/autostart.mjs';

test('buildAutoStartLoginSettings quotes unpackaged script path with spaces and toggles minimized flag', () => {
    const scriptPath = 'C:\\Users\\Test User\\Nexo PokeBot\\src\\electron\\main.mjs';
    const normal = buildAutoStartLoginSettings({
        enabled: true,
        startMinimized: false,
        isPackaged: false,
        execPath: 'C:\\Program Files\\Nexo PokeBot\\Nexo PokeBot.exe',
        mainScriptPath: scriptPath,
    });
    assert.equal(normal.openAtLogin, true);
    assert.equal(normal.path, 'C:\\Program Files\\Nexo PokeBot\\Nexo PokeBot.exe');
    assert.deepEqual(normal.args, [`"${scriptPath}"`, AUTOSTART_FLAG]);

    const minimized = buildAutoStartLoginSettings({
        enabled: true,
        startMinimized: true,
        isPackaged: false,
        execPath: 'C:\\Nexo\\electron.exe',
        mainScriptPath: `"${scriptPath}"`,
    });
    assert.deepEqual(minimized.args, [`"${scriptPath}"`, AUTOSTART_FLAG, START_MINIMIZED_FLAG]);

    const packagedOff = buildAutoStartLoginSettings({
        enabled: false,
        startMinimized: true,
        isPackaged: true,
        execPath: 'C:\\Nexo\\Nexo PokeBot.exe',
        mainScriptPath: scriptPath,
    });
    assert.equal(packagedOff.openAtLogin, false);
    assert.deepEqual(packagedOff.args, [AUTOSTART_FLAG, START_MINIMIZED_FLAG]);
});

test('shouldStartHidden requires --start-minimized and active tray support', () => {
    assert.equal(shouldStartHidden([], { hasTray: true }), false);
    assert.equal(shouldStartHidden([AUTOSTART_FLAG], { hasTray: true }), false);
    assert.equal(shouldStartHidden([AUTOSTART_FLAG, START_MINIMIZED_FLAG], { hasTray: true }), true);
    assert.equal(shouldStartHidden([AUTOSTART_FLAG, START_MINIMIZED_FLAG], { hasTray: false }), false);
});

test('readStartupPrefs and writeStartupPrefs round-trip safely in temp folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-autostart-'));
    try {
        const prefsFile = join(dir, 'nested', '.pokebot-startup-prefs.json');
        assert.deepEqual(readStartupPrefs(prefsFile), { startMinimized: false });

        const savedOn = writeStartupPrefs(prefsFile, { startMinimized: true });
        assert.deepEqual(savedOn, { startMinimized: true });
        assert.deepEqual(readStartupPrefs(prefsFile), { startMinimized: true });

        writeFileSync(prefsFile, '{broken-json', 'utf8');
        assert.deepEqual(readStartupPrefs(prefsFile), { startMinimized: false });

        const savedOff = writeStartupPrefs(prefsFile, { startMinimized: false });
        assert.deepEqual(savedOff, { startMinimized: false });
        assert.deepEqual(readStartupPrefs(prefsFile), { startMinimized: false });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('Electron autostart IPC, UI controls, tray order, and i18n keys are wired cleanly', () => {
    const mainSrc = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const preloadSrc = readFileSync(new URL('../src/electron/preload.cjs', import.meta.url), 'utf8');
    const htmlSrc = readFileSync(new URL('../src/electron/renderer.html', import.meta.url), 'utf8');
    const rendererSrc = readFileSync(new URL('../src/electron/renderer.js', import.meta.url), 'utf8');
    const i18nSrc = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const helperSrc = readFileSync(new URL('../src/desktop/autostart.mjs', import.meta.url), 'utf8');

    assert.match(preloadSrc, /getAutoStart:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('hub:autostart-get'\)/);
    assert.match(preloadSrc, /setAutoStart:\s*\(opts\)\s*=>\s*ipcRenderer\.invoke\('hub:autostart-set'/);

    assert.match(mainSrc, /ipcMain\.handle\('hub:autostart-get'/);
    assert.match(mainSrc, /ipcMain\.handle\('hub:autostart-set'/);
    assert.ok(
        mainSrc.indexOf('setupTray();') < mainSrc.indexOf('await createMainWindow();'),
        'setupTray() must initialize before createMainWindow() checks tray availability',
    );

    assert.match(htmlSrc, /id="btnAutoStart"[^>]*role="menuitemcheckbox"/);
    assert.match(htmlSrc, /id="btnAutoStartMin"[^>]*role="menuitemcheckbox"/);
    assert.match(rendererSrc, /btnAutoStart/);
    assert.match(rendererSrc, /btnAutoStartMin/);

    for (const ptLabel of [
        'Iniciar com o Windows',
        'Abrir o Nexo PokeBot automaticamente ao ligar o Windows',
        'Iniciar minimizado na bandeja',
        'Quando iniciar com o Windows, abrir direto na bandeja sem mostrar janela',
    ]) {
        assert.ok(i18nSrc.includes(`'${ptLabel}'`), `Missing i18n entry for ${ptLabel}`);
    }

    assert.equal(helperSrc.includes('\u2014'), false);
    assert.equal(readFileSync(new URL(import.meta.url), 'utf8').includes('\u2014'), false);
});
