// Avisos que o main e o motor geram em tempo de execucao: cada um precisa da traducao EN (regra i18n 100%).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const i18nSrc = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');

test('i18n: avisos de crash.log e de config ilegivel tem traducao EN', () => {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['Erro interno registrado, clique para ver o crash.log: boom: x is not a function',
            'Internal error logged, click to view crash.log: boom: x is not a function'],
        ['A configuração salva estava ilegível e voltou ao padrão. Cópia guardada em C:\\dados\\headless-config.json.ilegivel.',
            'The saved settings were unreadable and went back to defaults. Copy kept at C:\\dados\\headless-config.json.ilegivel.'],
        ['A configuração salva estava ilegível e foi recuperada da última cópia boa. O arquivo estragado ficou em C:\\dados\\headless-config.json.ilegivel.',
            'The saved settings were unreadable and were restored from the last good copy. The broken file was kept at C:\\dados\\headless-config.json.ilegivel.'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});
