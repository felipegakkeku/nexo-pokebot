// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O Electron cria "Electron.lnk" no menu Iniciar quando o app roda pelo electron.exe. Esse atalho fica com a
// identidade do Nexo, e o Windows passa a mostrar "Electron" no lugar do nome do app. Aqui ele é retirado.
import { existsSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const STALE_SHORTCUT_NAME = 'Electron.lnk';
const RAW_EXE = 'electron.exe';
const BRANDED_EXE = 'Nexo PokeBot.exe';

const isRawExe = (file) => basename(String(file || '').replaceAll('\\', '/')).toLowerCase() === RAW_EXE;

/**
 * Executável com a marca do Nexo que deve abrir no lugar do electron.exe.
 * @param {string} execPath Executável em uso.
 * @returns {string|null} Caminho do "Nexo PokeBot.exe" ao lado, ou null se já é ele ou se ele não existe.
 */
export function brandedExeFor(execPath) {
    if (!isRawExe(execPath)) return null;
    const branded = join(dirname(execPath), BRANDED_EXE);
    return existsSync(branded) ? branded : null;
}

/**
 * Apaga o atalho antigo, só quando ele é mesmo do Nexo: identidade do app e alvo em um electron.exe.
 * Vale também para o atalho deixado por outra pasta do Nexo, porque a identidade é a mesma.
 * @param {object} options appId do app, execPath em uso, programsDir (menu Iniciar) e readShortcut (shell.readShortcutLink).
 * @returns {boolean} true quando o atalho foi retirado.
 */
export function removeStaleElectronShortcut({ appId, execPath, programsDir, readShortcut }) {
    try {
        const lnk = join(programsDir, STALE_SHORTCUT_NAME);
        if (!existsSync(lnk)) return false;
        const { target = '', appUserModelId = '' } = readShortcut(lnk) || {};
        if (appUserModelId !== appId || !isRawExe(target)) return false;
        // Rodando pelo próprio electron.exe, o Electron criaria o atalho de novo.
        if (isRawExe(execPath)) return false;
        rmSync(lnk);
        return true;
    } catch {
        return false; // só o nome exibido depende disso
    }
}
