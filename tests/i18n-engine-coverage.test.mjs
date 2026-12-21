// Catraca do i18n do motor: todo texto fixo de pushLog e de avisos (title/detail) precisa sair em EN.
// Os que ainda nao tem traducao ficam em fixtures/i18n-engine-pendentes.json. Texto novo sem traducao
// faz o teste falhar; pendente que ja traduz tambem (tire da lista). A lista so pode encolher.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const SOURCES = ['src/headless/gui-server.mjs', 'src/headless/protocol-engine.mjs'];
const PENDING_FILE = 'tests/fixtures/i18n-engine-pendentes.json';
const LITERAL = /(pushLog\('[a-z]+',\s*|\b(?:title|detail):\s*)('(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;
const LOOKS_PT = /[ãçéêóõáíú]|\b(o|a|de|da|do|não|com|para)\b/i;
const SAMPLES = ['7', 'Gakke', 'Pikachu'];

function engineTexts() {
    const out = new Set();
    for (const f of SOURCES) {
        for (const m of read(f).matchAll(LITERAL)) {
            // Template aninhado (`${x ? `...` : ''}`) corta o literal no `${` que ficou aberto.
            const lit = m[2].slice(1, -1).replace(/\$\{[^}]*$/, '').trimEnd();
            if (/[a-zà-ú]{3}/i.test(lit) && LOOKS_PT.test(lit)) out.add(lit);
        }
    }
    return [...out];
}

test('i18n do motor: texto novo de log/aviso tem EN; pendentes so encolhem', () => {
    const dom = new JSDOM(`<!doctype html><html><body><script>${read('src/electron/i18n.js')}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const t = dom.window.nexoI18n;
    t.setLang('en');
    const translates = (lit) => SAMPLES.some((v) => {
        const s = lit.replace(/\$\{[^}]*\}/g, v).replace(/\\'/g, "'");
        return t.t(s) !== s;
    });
    const pending = new Set(JSON.parse(read(PENDING_FILE)));
    const texts = engineTexts();
    const fresh = texts.filter((lit) => !pending.has(lit) && !translates(lit));
    const done = texts.filter((lit) => pending.has(lit) && translates(lit));
    const gone = [...pending].filter((lit) => !texts.includes(lit));
    dom.window.close();
    assert.deepEqual(fresh, [], `Texto do motor sem traducao EN (adicione em src/electron/i18n.js):\n${fresh.join('\n')}`);
    assert.deepEqual(done, [], `Ja traduz, tire de ${PENDING_FILE}:\n${done.join('\n')}`);
    assert.deepEqual(gone, [], `Nao existe mais no motor, tire de ${PENDING_FILE}:\n${gone.join('\n')}`);
});
