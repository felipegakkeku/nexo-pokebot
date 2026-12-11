// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Cor de fundo de cada tema (o --bg de styles.css). O processo principal usa para pintar a janela antes
// de o renderer carregar o CSS: sem isso a janela abre azul-marinho e pisca antes de virar o tema salvo.
export const THEME_BACKGROUNDS = Object.freeze({
    marinho: '#0c1420',
    grafite: '#0e0f12',
    oled: '#000000',
    contraste: '#000000',
    indigo: '#0a0a18',
    floresta: '#08110d',
    cobre: '#191517',
    'meia-noite': '#070a12',
    vulcao: '#110b0c',
    abissal: '#040e13',
    eclipse: '#120a16',
});
export const DEFAULT_THEME = 'marinho';

export function normalizeTheme(theme) {
    const key = String(theme || '').trim();
    return Object.hasOwn(THEME_BACKGROUNDS, key) ? key : DEFAULT_THEME;
}

export function themeBackground(theme) {
    return THEME_BACKGROUNDS[normalizeTheme(theme)];
}

export function readUiPrefs(filePath) {
    if (!filePath) return { theme: DEFAULT_THEME };
    try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        return { theme: normalizeTheme(parsed?.theme) };
    } catch {
        return { theme: DEFAULT_THEME };
    }
}

export function writeUiPrefs(filePath, patch = {}) {
    const current = readUiPrefs(filePath);
    const normalized = {
        theme: patch?.theme === undefined ? current.theme : normalizeTheme(patch.theme),
    };
    if (!filePath) return normalized;
    try {
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    } catch {
        // Falha de escrita em disco: a janela só abre com o fundo padrão na próxima vez.
    }
    return normalized;
}
