// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const AUTOSTART_FLAG = '--autostart';
export const START_MINIMIZED_FLAG = '--start-minimized';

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
    if (!filePath) return { startMinimized: false };
    try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        return {
            startMinimized: Boolean(parsed?.startMinimized),
        };
    } catch {
        return { startMinimized: false };
    }
}

export function writeStartupPrefs(filePath, prefs = {}) {
    const normalized = {
        startMinimized: Boolean(prefs?.startMinimized),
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
