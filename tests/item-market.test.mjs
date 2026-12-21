// Mercado de itens (aba Itens das ferramentas de mercado): mediana por unidade, faixa P25-P75 e tendencia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeItemMarket, parseItemLot } from '../src/headless/guide-tools.mjs';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const feed = (sales) => (fn) => sales.forEach(fn);
const item = (d, pr, daysAgo, extra = {}) => ({ t: 'i', em: NOW - daysAgo * DAY, id: null, d, qt: 1, pr, m: 'gold', ...extra });

test('parseItemLot: le a quantidade do lote e o nome', () => {
    assert.deepEqual(parseItemLot('44× Venom Stone'), { name: 'Venom Stone', perLot: 44 });
    assert.deepEqual(parseItemLot('3x Boss Token'), { name: 'Boss Token', perLot: 3 });
    assert.deepEqual(parseItemLot('Key Fragment'), { name: 'Key Fragment', perLot: 1 });
});

test('computeItemMarket: preco por unidade, quartis, moedas separadas e ordem por vendas', () => {
    const sales = [
        item('10× Fire Stone', 800_000, 1), // 80 mil por unidade
        item('2× Fire Stone', 180_000, 2), // 90 mil
        item('1× Fire Stone', 70_000, 3), // 70 mil
        item('Boss Token', 7, 1, { m: 'orb' }),
        item('Boss Token', 48_000_000, 1),
        { t: 'p', em: NOW - DAY, sp: 25, pr: 1000, m: 'gold' }, // Pokemon fica de fora
        item('1× Fire Stone', 999_999, 20), // fora da janela de 7 dias
    ];
    const r = computeItemMarket(feed(sales), { nowMs: NOW, days: 7 });
    assert.equal(r.sales, 5);
    const fire = r.rows[0];
    assert.equal(fire.name, 'Fire Stone');
    assert.equal(fire.sales, 3);
    assert.equal(fire.units, 13);
    assert.equal(fire.median, 80_000);
    assert.equal(fire.p25, 75_000);
    assert.equal(fire.p75, 85_000);
    assert.equal(fire.volume, 1_050_000);
    const tokens = r.rows.filter((x) => x.name === 'Boss Token').map((x) => x.currency).sort();
    assert.deepEqual(tokens, ['gold', 'orb']);
});

test('computeItemMarket: tendencia compara com a janela anterior de mesmo tamanho', () => {
    const sales = [];
    for (let i = 0; i < 4; i++) sales.push(item('Leaf Stone', 100_000, 1.5 + i * 0.1)); // janela anterior (1 a 2 dias)
    for (let i = 0; i < 4; i++) sales.push(item('Leaf Stone', 120_000, 0.2 + i * 0.1)); // ultimo dia
    const r = computeItemMarket(feed(sales), { nowMs: NOW, days: 1 });
    assert.equal(r.rows[0].trendPct, 20);
    const sem = computeItemMarket(feed(sales.slice(4)), { nowMs: NOW, days: 1 });
    assert.equal(sem.rows[0].trendPct, null);
});

test('computeItemMarket: entrada invalida e janela fora da faixa', () => {
    assert.deepEqual(computeItemMarket(null), { days: 7, sales: 0, rows: [] });
    assert.equal(computeItemMarket(feed([]), { days: 999 }).days, 30);
    assert.equal(computeItemMarket(feed([]), { days: 0 }).days, 7);
});
