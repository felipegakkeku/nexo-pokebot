import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { computePriceList } from '../src/headless/guide-tools.mjs';
import { buildSpeciesIndex } from '../src/headless/economy-advisor.mjs';
import { createPriceBook, priceKindOf } from '../src/headless/price-book.mjs';

const NOW = 1_800_000_000_000;
const venda = (sp, pr, extra = {}) => ({ em: NOW - 86_400_000, sp, lv: 100, sh: 0, pot: 3, pr, m: 'orb', ...extra });
const species = buildSpeciesIndex([{ pokeId: 25, name: 'Pikachu' }, { pokeId: 133, name: 'Eevee' }, { pokeId: 16, name: 'Pidgey' }]);

test('lista de preços: separa shiny, P5 e normal, gemas de gold, e ignora venda com extra', () => {
    const sales = new Map([[25, [
        venda(25, 100, { sh: 1 }), venda(25, 200, { sh: 1 }), venda(25, 300, { sh: 1 }),
        venda(25, 9999, { sh: 1, rf: 5 }), venda(25, 8888, { sh: 1, zm: 1 }),
        venda(25, 50, { pot: 5 }), venda(25, 7000, { m: 'gold' }),
        venda(25, 1, { sh: 1, em: NOW - 40 * 86_400_000 }),
    ]]]);
    const { table } = computePriceList({ salesBySpecies: sales, speciesIndex: species, nowMs: NOW, prices: { '25:p5': 80 } });
    const de = (key) => table.find((r) => r.key === key);
    assert.deepEqual(de('25:shiny').orb, { n: 3, low: 150, mid: 200, high: 250 });
    assert.equal(de('25:p5').orb.mid, 50);
    assert.equal(de('25:p5').price, 80);
    assert.equal(de('25:normal').orb, null);
    assert.equal(de('25:normal').gold.mid, 7000);
    assert.equal(de('133:shiny').orb, null, 'shiny sem venda aparece para receber preço');
    assert.equal(table[0].key, '25:shiny', 'mais caro primeiro');
});

test('lista de preços: mostra só o que está livre na Coleção e no Depot', () => {
    const sales = new Map([[25, [venda(25, 100, { sh: 1 }), venda(25, 200, { sh: 1 }), venda(25, 300, { sh: 1 })]]]);
    const pokemons = [
        { id: 1, speciesId: 25, name: 'Pikachu', level: 100, shiny: true, potencia: 3 },
        { id: 2, speciesId: 25, level: 100, shiny: true, slot: 1 },
        { id: 3, speciesId: 25, level: 100, shiny: true },
        { id: 4, speciesId: 16, level: 5 },
        { id: 5, speciesId: 133, level: 10, shiny: true },
    ];
    const { mine, mineTotal } = computePriceList({
        salesBySpecies: sales, speciesIndex: species, nowMs: NOW, pokemons, busyIds: new Set(['3']),
        locationOf: (pk) => (pk.slot != null ? 'equipe' : (pk.id === 1 ? 'colecao' : 'depot')), prices: { '25:shiny': 250 },
    });
    assert.deepEqual(mine.map((r) => r.id), ['1', '5']);
    assert.equal(mineTotal, 2);
    assert.equal(mine[0].location, 'colecao');
    assert.equal(mine[0].price, 250);
    assert.equal(mine[0].market.currency, 'orb');
    assert.equal(mine[1].market, null);
});

test('caderno de preços: vale para todas as contas, apaga com zero e não aceita lixo', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'nexo-precos-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const a = createPriceBook({ cwd: root });
    const b = createPriceBook({ cwd: join(root, '.pokebot-accounts', '2') });
    assert.equal(a.path, b.path);
    assert.deepEqual(a.set('25:shiny', '1500'), { ok: true, price: 1500 });
    assert.deepEqual(b.all(), { '25:shiny': 1500 });
    for (const [key, price] of [['__proto__', 5], ['25:mega', 5], ['25:shiny:x', 5], ['25:shiny', -1], ['25:shiny', 'abc'], ['25:shiny', 1e12]]) {
        assert.equal(b.set(key, price).ok, false);
    }
    assert.equal(b.set('25:shiny', '').ok, true);
    assert.deepEqual(a.all(), {});

    writeFileSync(a.path, '{quebrado');
    assert.equal(a.set('25:shiny', 10).ok, false);
    assert.equal(readFileSync(a.path, 'utf8'), '{quebrado', 'arquivo ilegível não é sobrescrito');
    assert.equal(priceKindOf({ shiny: true, potencia: 5 }), 'shiny');
});
