import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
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

test('cada tema define --bt-ink literal sem ciclo com --bg e respeita data-fx=off nos fundos', () => {
    const themes = /const THEMES = \[([^\]]+)\]/.exec(icons)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
    assert.equal(/--bt-ink:\s*var\(/i.test(css), false);
    for (const theme of themes) {
        const block = theme === 'marinho'
            ? /:root\s*\{([^}]*)\}/.exec(css)?.[1] || ''
            : new RegExp(`:root\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1] || '';
        const ink = /--bt-ink:\s*(#[0-9a-f]{6})\b/i.exec(block)?.[1]?.toLowerCase();
        assert.ok(ink, `--bt-ink hex literal em ${theme}`);
        assert.equal(ink, THEME_BACKGROUNDS[theme], `--bt-ink de ${theme} bate com --bg`);
    }
    const bareBgRules = css.split(/\r?\n/).filter((line) => /^\s*:root\[data-bg\]/.test(line));
    assert.deepEqual(bareBgRules, [], 'regras :root[data-bg] que sobrescrevem superfícies precisam de :not([data-fx="off"])');
});

test('todos os temas têm um fundo próprio e respeitam um fundo salvo', (t) => {
    const { window } = new JSDOM('', { runScripts: 'outside-only', url: 'https://nexo.test/' });
    t.after(() => window.close());
    window.localStorage.setItem('nexo.fx', 'off');
    window.localStorage.setItem('nexo.theme', 'eclipse');
    window.eval(icons);

    const { nexoIcons } = window;
    assert.equal(nexoIcons.getTheme(), 'eclipse');
    assert.equal(nexoIcons.getBackdrop(), 'eclipse');
    nexoIcons.setTheme('abissal');
    assert.equal(window.localStorage.getItem('nexo.theme'), 'abissal');
    assert.equal(nexoIcons.getBackdrop(), 'abissal');
    nexoIcons.setBackdrop('liso');
    nexoIcons.setTheme('eclipse');
    assert.equal(nexoIcons.getBackdrop(), 'liso');
    nexoIcons.setBackdrop('abissal');
    nexoIcons.setTheme('floresta');
    assert.equal(nexoIcons.getBackdrop(), 'abissal');
    nexoIcons.setBackdrop('tema');
    assert.equal(nexoIcons.getBackdropPick(), 'tema');
    assert.equal(nexoIcons.getBackdrop(), 'planta');
    nexoIcons.setTheme('eclipse');
    assert.equal(nexoIcons.getBackdrop(), 'eclipse');
    nexoIcons.setTheme('marinho');
    assert.equal(nexoIcons.getBackdrop(), 'oceano');
    nexoIcons.setTheme('grafite');
    assert.equal(nexoIcons.getBackdrop(), 'aco');
    nexoIcons.setTheme('oled');
    assert.equal(nexoIcons.getBackdrop(), 'sombrio');
    nexoIcons.setTheme('contraste');
    assert.equal(nexoIcons.getBackdrop(), 'gelo');
    const defaults = nexoIcons.THEMES.map((theme) => {
        nexoIcons.setTheme(theme);
        return nexoIcons.getBackdrop();
    });
    assert.ok(!defaults.includes('liso'));
    assert.equal(new Set(defaults).size, nexoIcons.THEMES.length);
});

test('brasões restauram preferências por conta e ignoram símbolos inválidos', (t) => {
    const { window } = new JSDOM('', { runScripts: 'outside-only', url: 'https://nexo.test/' });
    t.after(() => window.close());
    window.localStorage.setItem('nexo.fx', 'off');
    window.localStorage.setItem('nexo.crestByAcc', JSON.stringify({ 2: 'cometa', 3: 'inexistente' }));
    window.eval(icons);
    const { nexoIcons, document } = window;
    assert.equal(nexoIcons.getAccountCrest(2), 'cometa');
    assert.equal(nexoIcons.getAccountCrest(3), 'gota');
    assert.equal(document.documentElement.style.getPropertyValue('--account-crest-2'), 'var(--px-crest-cometa)');
    window.localStorage.setItem('nexo.crestByAcc', JSON.stringify({ 2: 'anel' }));
    window.dispatchEvent(new window.StorageEvent('storage', { key: 'nexo.crestByAcc' }));
    assert.equal(nexoIcons.getAccountCrest(2), 'anel');
});
