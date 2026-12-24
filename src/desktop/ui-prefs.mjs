// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Cor de fundo de cada tema (o --bg de styles.css). O processo principal usa para pintar a janela antes
// de o renderer carregar o CSS: sem isso a janela abre azul-marinho e pisca antes de virar o tema salvo.
export const THEME_BACKGROUNDS = Object.freeze({
    marinho: '#07131b',
    grafite: '#0b0d10',
    oled: '#000000',
    contraste: '#000000',
    indigo: '#0a0717',
    floresta: '#08100a',
    cobre: '#100b09',
    'meia-noite': '#060915',
    vulcao: '#100708',
    abissal: '#020a0a',
    eclipse: '#0d0711',
});
export const DEFAULT_THEME = 'marinho';

export function normalizeTheme(theme) {
    const key = String(theme || '').trim();
    return Object.hasOwn(THEME_BACKGROUNDS, key) ? key : DEFAULT_THEME;
}

export function themeBackground(theme) {
    return THEME_BACKGROUNDS[normalizeTheme(theme)];
}

// Limite de quadros por segundo do jogo embutido (webview-preload.cjs).
export const DEFAULT_GAME_FPS = 60;
export function normalizeGameFps(fps) {
    return Number(fps) === 30 ? 30 : DEFAULT_GAME_FPS;
}

// Fechar a janela com conta farmando: perguntar, continuar na bandeja ou encerrar (close-flow.mjs).
export const DEFAULT_CLOSE_ACTION = 'ask';
export function normalizeCloseAction(action) {
    return action === 'tray' || action === 'quit' ? action : DEFAULT_CLOSE_ACTION;
}

// Quem vem de uma versão anterior tem "ecoOnTray: false" gravado sem nunca ter escolhido: o arquivo sem esta marca
// recebe o padrão novo uma vez, e daí em diante vale o que a pessoa escolher.
const PREFS_REV = 2;
const defaultPrefs = () => ({
    theme: DEFAULT_THEME, gameFps: DEFAULT_GAME_FPS, ecoOnTray: true, unfocusedLite: true, gameGlow: false, closeAction: DEFAULT_CLOSE_ACTION,
});

export function readUiPrefs(filePath) {
    if (!filePath) return defaultPrefs();
    try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        return {
            theme: normalizeTheme(parsed?.theme),
            gameFps: normalizeGameFps(parsed?.gameFps),
            ecoOnTray: Number(parsed?.rev) >= PREFS_REV ? parsed.ecoOnTray === true : true, // Modo Eco automático na bandeja
            unfocusedLite: parsed?.unfocusedLite !== false, // jogo a 30 quadros com o Nexo sem foco
            gameGlow: parsed?.gameGlow === true, // animações contínuas do jogo
            closeAction: normalizeCloseAction(parsed?.closeAction),
        };
    } catch {
        return defaultPrefs();
    }
}

export function writeUiPrefs(filePath, patch = {}) {
    const current = readUiPrefs(filePath);
    const normalized = {
        theme: patch?.theme === undefined ? current.theme : normalizeTheme(patch.theme),
        gameFps: patch?.gameFps === undefined ? current.gameFps : normalizeGameFps(patch.gameFps),
        ecoOnTray: patch?.ecoOnTray === undefined ? current.ecoOnTray : patch.ecoOnTray === true,
        unfocusedLite: patch?.unfocusedLite === undefined ? current.unfocusedLite : patch.unfocusedLite === true,
        gameGlow: patch?.gameGlow === undefined ? current.gameGlow : patch.gameGlow === true,
        closeAction: patch?.closeAction === undefined ? current.closeAction : normalizeCloseAction(patch.closeAction),
    };
    if (!filePath) return normalized;
    try {
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, `${JSON.stringify({ ...normalized, rev: PREFS_REV }, null, 2)}\n`, 'utf8');
    } catch {
        // Falha de escrita em disco: a janela só abre com o fundo padrão na próxima vez.
    }
    return normalized;
}
