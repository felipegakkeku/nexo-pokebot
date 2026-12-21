import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

/**
 * Varredura dos textos fixos do Hub: todo literal em portugues passado a setText, ou como
 * title/text/label de toast e botoes, precisa sair diferente no ingles. As variaveis de
 * template viram "7" (numero tipico); template aninhado e pulado.
 */
const ALLOW = new Set([]);

test('i18n: textos fixos do renderer tem traducao para o ingles', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const i18n = dom.window.nexoI18n;
    i18n.setLang('en');
    const renderer = ['renderer.js', 'hub-ui.js', 'minihud.js', 'game-viewport.js', 'search-picker.js']
        .map((f) => readFileSync(new URL(`../src/electron/${f}`, import.meta.url), 'utf8')).join('\n');
    const re = /(?:setText\([^,]+,\s*|textContent\s*=\s*|title:\s*|text:\s*|label:\s*)(['`])((?:(?!\1).){4,140})\1/g;
    const found = new Set();
    let m;
    while ((m = re.exec(renderer))) {
        let str = m[2];
        if (m[1] === '`') {
            str = str.replace(/\$\{[^}`]*\}/g, '7');
            if (str.includes('${')) continue;
        }
        if (!/[ãçéêíóôõúà]|\b(de|da|do|para|com|sem|não|nenhum|conta|agora|ainda)\b/i.test(str)) continue;
        found.add(str);
    }
    assert.ok(found.size > 50, `varredura achou poucos textos (${found.size}): o regex quebrou?`);
    const missing = [...found].filter((s) => !ALLOW.has(s) && i18n.t(s) === s);
    assert.deepEqual(missing, [], 'textos sem traducao no ingles');
});
