import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * Regra de UI: nada de style= inline fixo nos templates do Hub (vai para classe no styles.css).
 * Valor calculado (ex.: style="width:${pct}%") continua permitido.
 */
test('ui: arquivos do Hub sem style= inline fixo', () => {
    const dir = new URL('../src/electron/', import.meta.url);
    const files = readdirSync(dir).filter((f) => /\.(js|html)$/.test(f));
    assert.ok(files.includes('renderer.js'));
    for (const f of files) {
        const rel = `../src/electron/${f}`;
        const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
        const fixed = src.match(/style="[^"$]*"/g) || [];
        assert.deepEqual(fixed, [], `${rel}: troque por classe utilitaria (.u-*) no styles.css`);
    }
});
