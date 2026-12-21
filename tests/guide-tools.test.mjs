import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    compareCandidatePokemon,
    computeDemandRadar,
    computeXpGoalProjection,
    pricePokemonDetailed,
    closestSales,
    xpForLevel,
    xpRemainingToLevel,
} from '../src/headless/guide-tools.mjs';
import { buildSpeciesIndex, advisePokemons, estimatePokemonPrice } from '../src/headless/economy-advisor.mjs';
import { planFinalEvolution } from '../src/headless/evolution-plan.mjs';
import { analyzeNativeHunts } from '../src/headless/native-hunt-analyser.mjs';
import { createHeadlessHuntGuideEvaluator, describeHuntGuide } from '../src/headless/hunt-guide.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function sampleSpeciesIndex() {
    return buildSpeciesIndex([
        {
            pokeId: 4, name: 'Charmander', rarity: 'COMMON', type1: 'FIRE',
            baseHp: 39, baseAtk: 52, baseDef: 43, baseSpAtk: 60, baseSpDef: 50, baseSpeed: 65,
            huntLevel: 10, evolvesToId: 6, evolveLevel: 36, priceNpc: 1000, sellValue: 1000,
        },
        {
            pokeId: 6, name: 'Charizard', rarity: 'RARE', type1: 'FIRE', type2: 'FLYING',
            baseHp: 78, baseAtk: 84, baseDef: 78, baseSpAtk: 109, baseSpDef: 85, baseSpeed: 100,
            huntLevel: 100, evolvesToId: 0, evolveLevel: 0, priceNpc: 20_000, sellValue: 20_000,
        },
        {
            pokeId: 150, name: 'Mewtwo', rarity: 'LEGENDARY', type1: 'PSYCHIC',
            baseHp: 106, baseAtk: 110, baseDef: 90, baseSpAtk: 154, baseSpDef: 90, baseSpeed: 130,
            huntLevel: 5000, evolvesToId: 0, evolveLevel: 0, priceNpc: 500_000, sellValue: 500_000,
        },
    ]);
}

function sampleHunts() {
    return [
        { slug: 'rota-1', nome: 'Rota 1', nivel: 50, area: 'mapa', especies: [{ pokeId: 4, pontos: 10 }] },
        { slug: 'monte-brasa', nome: 'Monte Brasa', nivel: 5000, area: 'mapa', especies: [{ pokeId: 6, pontos: 10 }] },
        { slug: 'caverna-ultra', nome: 'Caverna Ultra', nivel: 12000, area: 'mapa', especies: [{ pokeId: 150, pontos: 10 }] },
    ];
}

test('guide-tools: calculadora de XP autocalibrada e metas de nivel, teto Nv+5 e evolucao', () => {
    const calibrated = xpForLevel(1777, { level: 1777, xpNext: 193_379_200 });
    assert.equal(calibrated, 193_379_200);
    assert.ok(xpRemainingToLevel(100, 105, { curXp: 1000, xpNext: 612_400 }) > 0);

    const proj = computeXpGoalProjection({
        level: 30,
        curXp: 0,
        xpNext: 55_116,
        trainerLevel: 35,
        starter: false,
        evolveLevel: 36,
        evolveToName: 'Charizard',
        xpPerHour: 120_000,
        targetLevel: 50,
    });
    assert.equal(proj.cap?.targetLevel, 40);
    assert.equal(proj.evolve?.targetLevel, 36);
    assert.equal(proj.evolve?.evolveToName, 'Charizard');
    assert.equal(proj.custom?.targetLevel, 50);
    assert.ok(proj.nextLevel.etaHours > 0 && proj.cap.etaHours > proj.nextLevel.etaHours);

    const starterProj = computeXpGoalProjection({
        level: 100,
        trainerLevel: 50,
        starter: true,
        xpPerHour: 100_000,
    });
    assert.equal(starterProj.cap, null, 'Starter nao tem teto Nv+5');
});

test('guide-tools: precificador detalhado calcula P25/P50/P75, liquido, liquidez e tendencia', () => {
    const idx = sampleSpeciesIndex();
    const now = 1_700_000_000_000;
    const day = 86_400_000;
    const salesBySpecies = new Map([
        [6, [
            // Vendas antigas (>7d) mais baratas
            { sp: 6, lv: 500, sh: 1, pr: 800_000, m: 'gold', nota: 6.0, em: now - 15 * day },
            { sp: 6, lv: 520, sh: 1, pr: 900_000, m: 'gold', nota: 6.1, em: now - 12 * day },
            { sp: 6, lv: 480, sh: 1, pr: 1_000_000, m: 'gold', nota: 5.9, em: now - 10 * day },
            // Vendas recentes (<=7d) em alta
            { sp: 6, lv: 510, sh: 1, pr: 1_200_000, m: 'gold', nota: 6.0, em: now - 5 * day },
            { sp: 6, lv: 505, sh: 1, pr: 1_300_000, m: 'gold', nota: 6.0, em: now - 4 * day },
            { sp: 6, lv: 495, sh: 1, pr: 1_400_000, m: 'gold', nota: 6.1, em: now - 3 * day },
            { sp: 6, lv: 515, sh: 1, pr: 1_500_000, m: 'gold', nota: 6.0, em: now - 2 * day },
            { sp: 6, lv: 530, sh: 1, pr: 1_600_000, m: 'gold', nota: 6.2, em: now - 1 * day },
            { sp: 6, lv: 500, sh: 1, pr: 1_700_000, m: 'gold', nota: 6.0, em: now - 0.5 * day },
            { sp: 6, lv: 510, sh: 1, pr: 1_800_000, m: 'gold', nota: 6.0, em: now - 0.2 * day },
            { sp: 6, lv: 500, sh: 1, pr: 1_900_000, m: 'gold', nota: 6.0, em: now - 0.1 * day },
        ]],
    ]);

    const priced = pricePokemonDetailed(
        { speciesId: 6, level: 500, shiny: true, nota: 6.0, quality: 1.5 },
        salesBySpecies,
        idx,
        { nowMs: now },
    );
    assert.equal(priced.liquidity, 'alta');
    assert.equal(priced.highDemand, true);
    assert.equal(priced.sales7d, 8);
    assert.equal(priced.sales30d, 11);
    assert.ok(priced.market);
    assert.ok(priced.market.quickSell <= priced.market.fairMedian && priced.market.fairMedian <= priced.market.maxProfit);
    assert.ok(priced.market.netMedian < priced.market.fairMedian);
    assert.equal(priced.market.trendDir, 'up');
    assert.ok(priced.market.trendPct > 0);
});

test('guide-tools: radar de demanda ordena shinies mais procurados e comparador ROI calcula payback', () => {
    const idx = sampleSpeciesIndex();
    const now = 1_700_000_000_000;
    const day = 86_400_000;
    const salesBySpecies = new Map([
        [6, Array.from({ length: 9 }, (_, i) => ({ sp: 6, lv: 500, sh: 1, pr: 1_500_000, m: 'gold', nota: 6.0, em: now - i * 0.5 * day }))],
        [4, Array.from({ length: 3 }, (_, i) => ({ sp: 4, lv: 100, sh: 1, pr: 300_000, m: 'gold', nota: 4.5, em: now - (i + 1) * day }))],
    ]);

    const radar = computeDemandRadar(salesBySpecies, idx, { nowMs: now, limit: 10 });
    assert.equal(radar.topShinies[0].speciesId, 6);
    assert.equal(radar.topShinies[0].highDemand, true);

    const welcome = { hunts: sampleHunts(), especies: Object.fromEntries(idx.byId.entries()) };
    const state = { level: 12000, huntsLiberadas: ['rota-1', 'monte-brasa', 'caverna-ultra'] };
    const activePk = { id: 1, speciesId: 4, level: 40, quality: 1.0, potencia: 1, iv: 60, shiny: false };
    const betterCand = { speciesId: 6, level: 500, quality: 1.5, potencia: 4, iv: 150, shiny: true, price: 800_000, currency: 'gold' };

    const cmp = compareCandidatePokemon({
        activePk,
        candidate: betterCand,
        state,
        welcome,
        speciesIndex: idx,
        salesBySpecies,
        nowMs: now,
    });
    assert.ok(cmp);
    assert.ok(cmp.score >= 6, `Esperava score >= 6 para upgrade claro, veio ${cmp.score}`);
    assert.ok(cmp.deltas.marketFairnessPct > 0);

    const worseCand = { speciesId: 4, level: 5, quality: 0.8, potencia: 1, iv: 10, shiny: false, price: 10_000_000, currency: 'gold' };
    const cmpBad = compareCandidatePokemon({
        activePk: { id: 2, speciesId: 6, level: 500, quality: 1.6, potencia: 5, iv: 170, shiny: true },
        candidate: worseCand,
        state,
        welcome,
        speciesIndex: idx,
        salesBySpecies,
        nowMs: now,
    });
    assert.ok(cmpBad);
    assert.ok(cmpBad.score < 5, `Esperava score baixo para downgrade caro, veio ${cmpBad.score}`);
});

test('guide-tools: analyzeNativeHunts e hunt-guide propagam fragH, hoursPerEgg e suportam metric frag', async () => {
    const idx = sampleSpeciesIndex();
    const hunts = sampleHunts();
    const res = analyzeNativeHunts({
        hunts,
        activePokemon: { id: 1, speciesId: 6, level: 500 },
        speciesById: idx.byId,
    });
    assert.ok(Array.isArray(res.byMetric.frag));
    assert.ok(res.byMetric.frag[0].fragH > 0);
    assert.ok(res.byMetric.frag[0].hoursPerEgg > 0);
    assert.equal(res.byMetric.frag[0].slug, 'caverna-ultra');

    const guide = createHeadlessHuntGuideEvaluator({ extensionDir: '', onlyExtraRoots: true });
    const ev = await guide.evaluate({
        welcome: { hunts, especies: Object.fromEntries(idx.byId.entries()) },
        state: { level: 12000, activeId: 1, huntsLiberadas: ['rota-1', 'monte-brasa', 'caverna-ultra'], pokemons: [{ id: 1, speciesId: 6, level: 500 }] },
        metric: 'frag',
    });
    assert.ok(ev);
    assert.equal(ev.slug, 'caverna-ultra');
    assert.ok(ev.best.fragH > 0);
    assert.ok(ev.ranked[0].fragH > 0);
    assert.ok(describeHuntGuide(ev, 'frag').includes('frag/h'));
    guide.dispose();
});

test('guide-tools: arquivos novos e alterados nao contem travessao (em-dash U+2014)', () => {
    for (const rel of ['src/headless/guide-tools.mjs', 'tests/guide-tools.test.mjs', 'README.md', 'README.en.md', 'assets/github-banner.svg']) {
        const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        assert.ok(!txt.includes('\u2014'), `${rel} contem em-dash`);
    }
    const html = fs.readFileSync(path.join(ROOT, 'src/electron/renderer.html'), 'utf8');
    assert.match(html, /id="gtPriceSpecies"[^>]*list="gtPriceSpeciesList"/);
    assert.match(html, /<datalist id="gtPriceSpeciesList">/);
    assert.match(html, /id="gtCmpSpecies"[^>]*list="gtCmpSpeciesList"/);
    assert.match(html, /<datalist id="gtCmpSpeciesList">/);
});

test('economy-advisor: separa Shiny de Normal, isola P5, considera IV/Qualidade e suporta Mega Evolucao', () => {
    const now = 1_700_600_000_000;
    const idx = buildSpeciesIndex([
        {
            pokeId: 4, name: 'Charmander', rarity: 'COMMON', type1: 'FIRE',
            baseHp: 39, baseAtk: 52, baseDef: 43, baseSpAtk: 60, baseSpDef: 50, baseSpeed: 65,
            huntLevel: 10, evolvesToId: 6, evolveLevel: 36, priceNpc: 1000, sellValue: 1000,
        },
        {
            pokeId: 6, name: 'Charizard', rarity: 'RARE', type1: 'FIRE', type2: 'FLYING',
            baseHp: 78, baseAtk: 84, baseDef: 78, baseSpAtk: 109, baseSpDef: 85, baseSpeed: 100,
            huntLevel: 100, evolvesToId: 0, evolveLevel: 0, priceNpc: 20_000, sellValue: 20_000,
        },
        {
            pokeId: 3006, name: 'Mega Charizard X', rarity: 'RARE', type1: 'FIRE', type2: 'DRAGON',
            baseHp: 78, baseAtk: 130, baseDef: 111, baseSpAtk: 130, baseSpDef: 85, baseSpeed: 100,
            huntLevel: 100, evolvesToId: 0, evolveLevel: 0, priceNpc: 20_000, sellValue: 20_000,
        },
        {
            pokeId: 9006, name: 'Mega Charizard Y', rarity: 'RARE', type1: 'FIRE', type2: 'FLYING',
            baseHp: 78, baseAtk: 104, baseDef: 78, baseSpAtk: 159, baseSpDef: 115, baseSpeed: 100,
            huntLevel: 100, evolvesToId: 0, evolveLevel: 0, priceNpc: 20_000, sellValue: 20_000,
        },
    ]);

    const salesBySpecies = new Map([
        [6, [
            // Normais P1 em gold
            { em: now - 1 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 1, iv: 90, q: 1.0, pr: 120_000, m: 'gold' },
            { em: now - 2 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 1, iv: 95, q: 1.05, pr: 140_000, m: 'gold' },
            { em: now - 3 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 2, iv: 100, q: 1.1, pr: 160_000, m: 'gold' },
            // Normais P5 em gold (muito mais caros)
            { em: now - 1 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 5, iv: 160, q: 1.5, pr: 9_000_000, m: 'gold' },
            { em: now - 2 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 5, iv: 165, q: 1.55, pr: 10_000_000, m: 'gold' },
            { em: now - 3 * 86_400_000, sp: 6, lv: 100, sh: 0, pot: 5, iv: 170, q: 1.6, pr: 11_000_000, m: 'gold' },
            // Shinies em orb (gemas)
            { em: now - 1 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 110, q: 1.1, pr: 1500, m: 'orb' },
            { em: now - 2 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 115, q: 1.15, pr: 1800, m: 'orb' },
            { em: now - 3 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 120, q: 1.2, pr: 2100, m: 'orb' },
            { em: now - 4 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 110, q: 1.1, pr: 5_000_000, m: 'gold' },
            { em: now - 5 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 110, q: 1.1, pr: 5_500_000, m: 'gold' },
            { em: now - 6 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 110, q: 1.1, pr: 6_000_000, m: 'gold' },
            { em: now - 7 * 86_400_000, sp: 6, lv: 100, sh: 1, pot: 2, iv: 110, q: 1.1, pr: 6_500_000, m: 'gold' },
        ]],
        [3006, [
            { em: now - 1 * 86_400_000, sp: 3006, lv: 100, sh: 0, pot: 2, iv: 120, q: 1.2, pr: 2_500_000, m: 'gold' },
            { em: now - 2 * 86_400_000, sp: 3006, lv: 100, sh: 0, pot: 2, iv: 125, q: 1.25, pr: 3_000_000, m: 'gold' },
            { em: now - 3 * 86_400_000, sp: 3006, lv: 100, sh: 0, pot: 2, iv: 130, q: 1.3, pr: 3_500_000, m: 'gold' },
        ]],
    ]);

    // 1. P1 e P5 nunca se misturam
    const p1Est = estimatePokemonPrice({ speciesId: 6, level: 100, shiny: false, potencia: 1, iv: 95, quality: 1.05 }, 2.5, salesBySpecies, { nowMs: now });
    const p5Est = estimatePokemonPrice({ speciesId: 6, level: 100, shiny: false, potencia: 5, iv: 165, quality: 1.55 }, 6.0, salesBySpecies, { nowMs: now });
    assert.equal(p1Est.currency, 'gold');
    assert.equal(p1Est.price, 140_000);
    assert.equal(p5Est.currency, 'gold');
    assert.equal(p5Est.price, 10_000_000);

    // 2. Shiny prefere orb mesmo quando ha mais vendas em gold
    const shDet = pricePokemonDetailed({ speciesId: 6, level: 100, shiny: true, potencia: 2, iv: 115, quality: 1.15 }, salesBySpecies, idx, { nowMs: now });
    assert.equal(shDet.market.currency, 'orb');
    assert.equal(shDet.market.fairMedian, 1800);
    assert.ok(shDet.megaForm, 'Charizard projeta forma Mega');
    assert.ok(shDet.megaForm.speciesId === 3006 || shDet.megaForm.speciesId === 9006);

    // 3. planFinalEvolution projeta Megas a partir de Charmander e Charizard
    const plan = planFinalEvolution({ speciesId: 4, level: 20, iv: 150, quality: 1.4, potencia: 2 }, idx);
    assert.equal(plan.megas.length, 2);
    assert.ok(plan.bestMega.bstGain >= 100);

    // 4. advisePokemons detecta Mega por speciesId (3006), protege status altos no depot e inclui megaPotential
    const advised = advisePokemons({
        pokemons: [
            { id: 'm1', speciesId: 3006, level: 50, iv: 100, quality: 1.0, potencia: 1, shiny: false },
            { id: 'd1', speciesId: 6, level: 20, iv: 170, quality: 1.65, potencia: 4, shiny: false },
        ],
        locationOf: () => 'depot',
        species: idx,
        salesBySpecies,
        nowMs: now,
        planOf: (pk) => planFinalEvolution(pk, idx),
    });
    const megaRow = advised.find((r) => r.id === 'm1');
    const depotHighRow = advised.find((r) => r.id === 'd1');
    assert.equal(megaRow.mega, true);
    assert.equal(megaRow.action, 'manter');
    assert.ok(megaRow.motivosEspecial.includes('mega'));
    assert.equal(depotHighRow.action, 'guardar');
    assert.equal(depotHighRow.iv, 170);
    assert.equal(depotHighRow.potencia, 4);
    assert.ok(depotHighRow.megaPotential, 'Charizard no depot recebe megaPotential');
});

test('advisePokemons: marca a passiva PvP (BST ate 500) para o filtro "Com passiva"', () => {
    const idx = buildSpeciesIndex([
        { pokeId: 4, name: 'Charmander', type1: 'FIRE', bst: 309 },
        { pokeId: 6, name: 'Charizard', type1: 'FIRE', bst: 534 },
    ]);
    const rows = advisePokemons({
        pokemons: [
            { id: 'a', speciesId: 4, level: 10, iv: 50, quality: 1, potencia: 1 },
            { id: 'b', speciesId: 6, level: 10, iv: 50, quality: 1, potencia: 1 },
        ],
        locationOf: () => 'depot',
        species: idx,
        salesBySpecies: new Map(),
        nowMs: Date.now(),
    });
    assert.ok(rows.find((r) => r.id === 'a').passive, 'Charmander (BST 309) tem passiva');
    assert.equal(rows.find((r) => r.id === 'b').passive, null, 'Charizard (BST 534) passa do teto');
});

test('closestSales: devolve as vendas mais parecidas na moeda do preco', () => {
    const now = Date.now();
    const sales = [
        { em: now - 1, lv: 75, pot: 2, q: 1.2, pr: 370, m: 'orb' },
        { em: now - 2, lv: 75, pot: 2, q: 1.2, pr: 150_000_000, m: 'gold' },
        { em: now - 3, lv: 65, pot: 2, q: 1.21, pr: 580_000_000, m: 'gold' },
        { em: now - 4, lv: 300, pot: 2, q: 1.6, pr: 900_000_000, m: 'gold' },
    ];
    const got = closestSales(sales, 'gold', { level: 80, quality: 1.2 }, 2);
    assert.deepEqual(got.map((s) => s.pr), [150_000_000, 580_000_000]);
    assert.ok(got.every((s) => s.m === 'gold'));
    assert.deepEqual(closestSales(sales, 'orb', { level: 80 }).map((s) => s.pr), [370]);
});
