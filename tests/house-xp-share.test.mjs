import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeHouseXpShare } from '../src/headless/trainer-sniper.mjs';

test('summarizeHouseXpShare: porcentagem por raridade e postos ocupados das casas ativas', () => {
    const state = {
        casa: {
            lista: [
                { id: 1, rar: 'legendary', postos: [{ id: 10 }, { id: 11 }] },
                { id: 2, raridade: 'rara', postos: [null] },
                { id: 3, rar: 'comum', anunciada: true, postos: [{ id: 12 }] },
            ],
        },
    };
    const got = summarizeHouseXpShare(state);
    assert.equal(got.length, 2, 'casa anunciada fica de fora');
    assert.deepEqual(got.map((h) => [h.rarity, h.xpPct, h.slots, h.occupied]), [['lendaria', 100, 2, 2], ['rara', 75, 1, 0]]);
    assert.deepEqual(summarizeHouseXpShare({}), []);
});
