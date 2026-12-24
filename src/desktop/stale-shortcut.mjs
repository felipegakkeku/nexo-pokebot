// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O Electron cria "Electron.lnk" no menu Iniciar quando o app roda pelo electron.exe. Esse atalho fica com a
// identidade do Nexo, e o Windows passa a mostrar "Electron" no lugar do nome do app. Aqui ele é retirado.
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const STALE_SHORTCUT_NAME = 'Electron.lnk';

/**
 * Apaga o atalho antigo, só quando ele é mesmo do Nexo: identidade do app e alvo no electron.exe desta pasta.
 * @param {object} options appId do app, execPath em uso, programsDir (menu Iniciar) e readShortcut (shell.readShortcutLink).
 * @returns {boolean} true quando o atalho foi retirado.
 */
export function removeStaleElectronShortcut({ appId, execPath, programsDir, readShortcut }) {
    try {
        const lnk = join(programsDir, STALE_SHORTCUT_NAME);
        if (!existsSync(lnk)) return false;
        const { target = '', appUserModelId = '' } = readShortcut(lnk) || {};
        const own = join(dirname(resolve(execPath)), 'electron.exe').toLowerCase();
        if (appUserModelId !== appId || !target || resolve(target).toLowerCase() !== own) return false;
        // Rodando pelo próprio electron.exe, o Electron criaria o atalho de novo.
        if (resolve(execPath).toLowerCase() === own) return false;
        rmSync(lnk);
        return true;
    } catch {
        return false; // só o nome exibido depende disso
    }
}
