// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const AUTOSTART_FLAG = '--autostart';
export const START_MINIMIZED_FLAG = '--start-minimized';

export function isBundledAsarApp(execPath = process.execPath) {
    const raw = String(execPath || '').trim();
    if (!raw) return false;
    try {
        return existsSync(join(dirname(raw), 'resources', 'app.asar'));
    } catch {
        return false;
    }
}

function quoteArgIfNeeded(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^".*"$/.test(raw)) return raw;
    return /\s/.test(raw) ? `"${raw}"` : raw;
}

export function buildAutoStartLoginSettings({
    enabled = false,
    startMinimized = false,
    isPackaged = false,
    execPath = process.execPath,
    mainScriptPath = '',
} = {}) {
    const args = [];
    if (!isPackaged) {
        const quotedMain = quoteArgIfNeeded(mainScriptPath);
        if (quotedMain) args.push(quotedMain);
    }
    args.push(AUTOSTART_FLAG);
    if (startMinimized) {
        args.push(START_MINIMIZED_FLAG);
    }
    return {
        openAtLogin: Boolean(enabled),
        path: String(execPath || ''),
        args,
    };
}

export function shouldStartHidden(argv = [], { hasTray = true } = {}) {
    if (!hasTray || !Array.isArray(argv)) return false;
    return argv.some((arg) => String(arg || '').trim() === START_MINIMIZED_FLAG);
}

export function readStartupPrefs(filePath) {
    if (!filePath) return { autoStart: null, startMinimized: false, keepAwake: false };
    try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        return {
            autoStart: typeof parsed?.autoStart === 'boolean' ? parsed.autoStart : null,
            startMinimized: Boolean(parsed?.startMinimized),
            keepAwake: Boolean(parsed?.keepAwake),
        };
    } catch {
        return { autoStart: null, startMinimized: false, keepAwake: false };
    }
}

export function writeStartupPrefs(filePath, patch = {}) {
    const current = readStartupPrefs(filePath);
    const normalized = {
        autoStart: typeof patch?.autoStart === 'boolean' ? patch.autoStart : current.autoStart,
        startMinimized: typeof patch?.startMinimized === 'boolean' ? patch.startMinimized : current.startMinimized,
        keepAwake: typeof patch?.keepAwake === 'boolean' ? patch.keepAwake : current.keepAwake,
    };
    if (!filePath) return normalized;
    try {
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    } catch {
        // Ignora falha de escrita em disco (prefs em memoria continuam consistentes).
    }
    return normalized;
}
