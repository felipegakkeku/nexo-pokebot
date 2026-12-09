import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { THEME_BACKGROUNDS, normalizeTheme, readUiPrefs, themeBackground, writeUiPrefs } from '../src/desktop/ui-prefs.mjs';

const css = readFileSync(new URL('../src/electron/styles.css', import.meta.url), 'utf8');
const icons = readFileSync(new URL('../src/electron/icons.js', import.meta.url), 'utf8');

test('fundo de cada tema bate com o --bg do styles.css', () => {
    const themes = /const THEMES = \[([^\]]+)\]/.exec(icons)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
    assert.deepEqual(Object.keys(THEME_BACKGROUNDS).sort(), themes.slice().sort());
    for (const theme of themes) {
        const found = theme === 'marinho'
            ? /:root\s*\{[^}]*?--bg:\s*(#[0-9a-f]{6})/i.exec(css)
            : new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{[^}]*?--bg:\\s*(#[0-9a-f]{6})`, 'i').exec(css);
        assert.ok(found, `--bg do tema ${theme}`);
        assert.equal(THEME_BACKGROUNDS[theme], found[1].toLowerCase(), theme);
    }
});

test('prefs de interface: tema inválido volta ao padrão e a escrita persiste', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-ui-prefs-'));
    try {
        const file = join(dir, 'sub', '.pokebot-ui-prefs.json');
        assert.equal(readUiPrefs(file).theme, 'marinho');
        assert.equal(writeUiPrefs(file, { theme: 'cobre' }).theme, 'cobre');
        assert.equal(readUiPrefs(file).theme, 'cobre');
        assert.equal(writeUiPrefs(file, { theme: 'inexistente' }).theme, 'marinho');
        assert.equal(normalizeTheme('__proto__'), 'marinho');
        assert.equal(themeBackground('oled'), '#000000');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
