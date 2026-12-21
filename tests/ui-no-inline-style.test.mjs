import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Regra de UI: nada de style= inline fixo nos templates do Hub (vai para classe no styles.css).
 * Valor calculado (ex.: style="width:${pct}%") continua permitido.
 */
test('ui: renderer e renderer.html sem style= inline fixo', () => {
    for (const rel of ['../src/electron/renderer.js', '../src/electron/renderer.html']) {
        const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
        const fixed = src.match(/style="[^"$]*"/g) || [];
        assert.deepEqual(fixed, [], `${rel}: troque por classe utilitaria (.u-*) no styles.css`);
    }
});
