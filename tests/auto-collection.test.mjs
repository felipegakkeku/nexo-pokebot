// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    AUTO_COLLECTION_IV_STATS,
    AUTO_COLLECTION_NOTA_DEFAULT,
    AUTO_COLLECTION_QUALITIES,
    sanitizeAutoCollectionRule,
} from '../src/headless/auto-collection.mjs';

test('sanitizeAutoCollectionRule clamps 0 IVs to PokeIdle floor 1 and rejects invalid options', () => {
    assert.equal(sanitizeAutoCollectionRule(null), null);
    assert.equal(sanitizeAutoCollectionRule([]), null);

    const ruleWithZeroIvs = sanitizeAutoCollectionRule({
        lendario: { on: true },
        shiny: { on: true },
        pot: { on: false, min: 0 },
        qual: { on: true, min: 1.4 },
        iv: {
            on: false,
            min: { hp: 0, atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0 },
        },
        nota: { on: true, min: 8.7554 },
        potencial: { on: false },
    });

    assert.deepEqual(ruleWithZeroIvs.pot, { on: false, min: 4 });
    assert.ok(AUTO_COLLECTION_QUALITIES.includes(ruleWithZeroIvs.qual.min));
    assert.equal(ruleWithZeroIvs.iv.on, false);
    for (const stat of AUTO_COLLECTION_IV_STATS) {
        assert.equal(ruleWithZeroIvs.iv.min[stat], 1);
    }
    assert.deepEqual(ruleWithZeroIvs.nota, { on: true, min: 8.755 });
});

test('sanitizeAutoCollectionRule preserves active IV rule when any stat > 1 and keeps all others >= 1', () => {
    const res = sanitizeAutoCollectionRule({
        qual: { on: true, min: 1.2 },
        iv: {
            on: true,
            min: { hp: 0, atk: 28, def: 0, spAtk: 99, spDef: -5, speed: 0 },
        },
        nota: { on: false, min: 999 },
    });

    assert.equal(res.iv.on, true);
    assert.deepEqual(res.iv.min, { hp: 1, atk: 28, def: 1, spAtk: 32, spDef: 1, speed: 1 });
    assert.ok(AUTO_COLLECTION_QUALITIES.includes(res.qual.min));
    assert.equal(res.nota.min, AUTO_COLLECTION_NOTA_DEFAULT);
});

test('renderer.html auto-collection form omits unsupported qualities and supports fine nota decimals', () => {
    const html = readFileSync(new URL('../src/electron/renderer.html', import.meta.url), 'utf8');
    const selectMatch = html.match(/<select id="acQualidade">([\s\S]*?)<\/select>/);
    assert.ok(selectMatch, '#acQualidade select must exist');
    assert.equal(selectMatch[1].includes('value="1.2"'), false);
    assert.equal(selectMatch[1].includes('value="1.4"'), false);
    assert.match(selectMatch[1], /value="1\.1"/);
    assert.match(selectMatch[1], /value="1\.3"/);
    assert.match(selectMatch[1], /value="1\.5"/);
    assert.match(selectMatch[1], /value="1\.6"/);
    assert.match(html, /id="acNotaMin"[^>]*step="any"/);
    assert.equal(readFileSync(new URL(import.meta.url), 'utf8').includes('\u2014'), false);
    assert.equal(readFileSync(new URL('../src/headless/auto-collection.mjs', import.meta.url), 'utf8').includes('\u2014'), false);
});
