// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    createHuntHistoryStore,
    blendHuntRowWithMeasured,
    levelBucketOf,
    pairKeyOf,
} from '../src/headless/hunt-history.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import {
    applyOptimizedRanking,
    computeBestiaryHuntSynergy,
    computeCollectionHuntSynergy,
    createHeadlessHuntGuideEvaluator,
    describeHuntGuide,
    enrichRankedWithNative,
    OPTIMIZED_METRIC,
} from '../src/headless/hunt-guide.mjs';

const makeRow = (slug, xpH, shinyH, extra = {}) => ({
    slug,
    name: slug,
    level: 50,
    region: 'kanto',
    xpH,
    goldH: 0,
    shinyH,
    fragH: 0,
    hoursPerEgg: null,
    killsH: 0,
    unsafe: false,
    value: xpH,
    ...extra,
});

const makeBase = (ranked) => ({
    slug: ranked[0].slug,
    name: ranked[0].name,
    pokemonId: 1,
    pokemonLevel: 100,
    ranked,
});

test('hunt-history: rejeita amostra curta sem morte e aceita amostra curta com morte/revive', () => {
    const store = createHuntHistoryStore({ persist: false });

    // Sem slug
    assert.equal(store.recordSample({ slug: '', sampleSec: 300, kills: 50 }), false);
    // Curta sem morte (< 120s ou < 15 kills)
    assert.equal(store.recordSample({ slug: 'kanto-1', speciesId: 6, pokemonLevel: 100, sampleSec: 60, kills: 20 }), false);
    assert.equal(store.recordSample({ slug: 'kanto-1', speciesId: 6, pokemonLevel: 100, sampleSec: 180, kills: 10 }), false);
    // Com morte mas < 15s
    assert.equal(store.recordSample({ slug: 'kanto-1', speciesId: 6, pokemonLevel: 100, sampleSec: 10, kills: 2, deaths: 1 }), false);

    // Com morte e >= 15s: aceita imediatamente e marca unsafeMeasured
    assert.equal(store.recordSample({
        slug: 'caverna-perigosa',
        speciesId: 6,
        pokemonLevel: 102,
        sampleSec: 20,
        kills: 3,
        deaths: 1,
    }), true);
    const measuredDanger = store.getMeasuredFor({ slug: 'caverna-perigosa', speciesId: 6, pokemonLevel: 110 });
    assert.ok(measuredDanger);
    assert.equal(measuredDanger.unsafeMeasured, true);
    assert.equal(measuredDanger.fromMapOnly, false);

    // Com revive e >= 15s: tambem marca unsafeMeasured
    assert.equal(store.recordSample({
        slug: 'caverna-revive',
        speciesId: 6,
        pokemonLevel: 100,
        sampleSec: 30,
        kills: 4,
        revives: 1,
    }), true);
    const measuredRev = store.getMeasuredFor({ slug: 'caverna-revive', speciesId: 6, pokemonLevel: 100 });
    assert.equal(measuredRev.unsafeMeasured, true);
});

test('hunt-history: normaliza XP por xpMult, converge por EMA e compartilha byMap entre especies', () => {
    const store = createHuntHistoryStore({ persist: false });
    assert.equal(levelBucketOf(112), 100);
    assert.equal(pairKeyOf(6, 112, 'rota-1'), '6:100:rota-1');

    // Primeira amostra: 600s (1/6 h), 100 kills => 600 kills/h; 120k XP com xpMult=2 => normXpH = 360k/h
    assert.equal(store.recordSample({
        slug: 'rota-1',
        speciesId: 6,
        pokemonLevel: 105,
        sampleSec: 600,
        kills: 100,
        xpEarned: 120_000,
        goldEarned: 20_000,
        goldSpent: 2_000,
        xpMult: 2,
        lootMult: 1,
    }), true);

    const m1 = store.getMeasuredFor({ slug: 'rota-1', speciesId: 6, pokemonLevel: 110, xpMult: 1 });
    assert.ok(m1);
    assert.equal(Math.round(m1.xpH), 360_000);
    assert.equal(Math.round(m1.killsH), 600);
    assert.equal(m1.fromMapOnly, false);

    // Com xpMult=3, escala de volta corretamente para 1.080.000 XP/h
    const m1Boost = store.getMeasuredFor({ slug: 'rota-1', speciesId: 6, pokemonLevel: 110, xpMult: 3 });
    assert.equal(Math.round(m1Boost.xpH), 1_080_000);

    // Segunda amostra mais rapida: 600s, 200 kills => 1200 kills/h; EMA converge entre 600 e 1200
    assert.equal(store.recordSample({
        slug: 'rota-1',
        speciesId: 6,
        pokemonLevel: 108,
        sampleSec: 600,
        kills: 200,
        xpEarned: 120_000,
        xpMult: 1,
    }), true);
    const m2 = store.getMeasuredFor({ slug: 'rota-1', speciesId: 6, pokemonLevel: 100, xpMult: 1 });
    assert.ok(m2.killsH > 600 && m2.killsH < 1200, `Esperava convergencia EMA, veio ${m2.killsH}`);
    assert.ok(m2.confidence > m1.confidence);

    // Outra especie (speciesId 150) consulta o mesmo mapa: cai em byMap com fromMapOnly=true
    const shared = store.getMeasuredFor({ slug: 'rota-1', speciesId: 150, pokemonLevel: 100 });
    assert.ok(shared);
    assert.equal(shared.fromMapOnly, true);
    assert.ok(shared.killsH > 600);
    assert.equal(shared.xpH, 0);
    assert.ok(shared.confidence > 0 && shared.confidence <= 0.30);

    // getBestMeasured ordena por xpH
    store.recordSample({
        slug: 'rota-top',
        speciesId: 6,
        pokemonLevel: 100,
        sampleSec: 600,
        kills: 100,
        xpEarned: 500_000,
        xpMult: 1,
    });
    const best = store.getBestMeasured({ speciesId: 6, pokemonLevel: 115, xpMult: 1, limit: 5 });
    assert.equal(best[0].slug, 'rota-top');
    assert.equal(best[1].slug, 'rota-1');
});

test('hunt-history: compartilha densidade do mapa sem misturar o risco de contas ou do histórico antigo', () => {
    const store = createHuntHistoryStore({ persist: false });
    const hunt = { slug: 'caverna', speciesId: 6, pokemonLevel: 1930 };
    store.recordSample({ ...hunt, sampleSec: 40, kills: 1, revives: 1 });
    store.recordSample({ ...hunt, accountKey: 'ash', sampleSec: 120, kills: 35, deaths: 1 });

    const ash = store.getMeasuredFor({ ...hunt, accountKey: 'ash' });
    const misty = store.getMeasuredFor({ ...hunt, accountKey: 'misty' });
    assert.equal(ash.unsafeMeasured, true);
    assert.equal(misty.unsafeMeasured, false);
    assert.equal(misty.fromMapOnly, true);
    assert.deepEqual(store.getBestMeasured({ ...hunt, accountKey: 'misty' }), []);
    assert.deepEqual(store.getBestMeasured({ ...hunt, accountKey: 'ash' }).map(({ slug }) => slug), ['caverna']);
});

test('hunt-history: persiste e recarrega em pasta temporaria e respeita maxEntries', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-hunt-hist-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const filePath = join(dir, 'hunt-history.json');

    const storeA = createHuntHistoryStore({ filePath, persist: true, maxEntries: 2, debounceMs: 5000 });
    storeA.recordSample({ slug: 'm1', speciesId: 6, pokemonLevel: 50, sampleSec: 300, kills: 50, xpEarned: 50_000, nowMs: 1000 });
    storeA.recordSample({ slug: 'm2', speciesId: 6, pokemonLevel: 50, sampleSec: 300, kills: 60, xpEarned: 60_000, nowMs: 2000 });
    storeA.recordSample({ slug: 'm3', speciesId: 6, pokemonLevel: 50, sampleSec: 300, kills: 70, xpEarned: 70_000, nowMs: 3000 });
    storeA.flush();

    assert.equal(storeA.getSnapshot().byPairCount, 2);

    const storeB = createHuntHistoryStore({ filePath, persist: true });
    assert.equal(storeB.getSnapshot().byPairCount, 2);
    // m1 foi podado do byPair por ser o mais antigo (nowMs=1000)
    const m1Reloaded = storeB.getMeasuredFor({ slug: 'm1', speciesId: 6, pokemonLevel: 50 });
    assert.equal(m1Reloaded.fromMapOnly, true);
    const m3Reloaded = storeB.getMeasuredFor({ slug: 'm3', speciesId: 6, pokemonLevel: 50 });
    assert.equal(m3Reloaded.fromMapOnly, false);
    assert.equal(m3Reloaded.kills, 70);
});

test('hunt-history: amostras seguidas nao adiam a gravacao para sempre', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-hunt-hist-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const filePath = join(dir, 'hunt-history.json');
    const store = createHuntHistoryStore({ filePath, persist: true, debounceMs: 60 });
    for (let i = 0; i < 6; i++) {
        store.recordSample({ slug: `m${i}`, speciesId: 6, pokemonLevel: 50, sampleSec: 300, kills: 50, xpEarned: 50_000, nowMs: 1000 + i });
        await new Promise((r) => setTimeout(r, 25));
    }
    // 6 amostras a cada 25 ms (150 ms no total) com janela de 60 ms: ja gravou sem flush.
    assert.ok(existsSync(filePath), 'gravou dentro da janela mesmo com amostras seguidas');
    store.flush();
});

test('blendHuntRowWithMeasured: mantem teorico com confianca baixa, faz blend alto, recalcula fragH e marca unsafe', () => {
    const baseRow = makeRow('rota-x', 100_000, 10, {
        goldH: 10_000,
        killsH: 500,
        eggChance: 0.002,
        fragH: 1.0,
        hoursPerEgg: 10,
        unsafe: false,
    });

    // Confianca baixa (< 0.08) sem perigo: mantem linha intacta
    const lowSafe = blendHuntRowWithMeasured(baseRow, {
        confidence: 0.05,
        xpH: 200_000,
        goldH: 50_000,
        netGoldH: 40_000,
        killsH: 1000,
        unsafeMeasured: false,
    });
    assert.deepEqual(lowSafe, baseRow);

    // Confianca baixa (< 0.08) com perigo: sobrescreve unsafe -> true
    const lowUnsafe = blendHuntRowWithMeasured(baseRow, {
        confidence: 0.02,
        xpH: 200_000,
        unsafeMeasured: true,
    });
    assert.equal(lowUnsafe.unsafe, true);
    assert.equal(lowUnsafe.unsafeMeasured, true);
    assert.equal(lowUnsafe.xpH, 100_000);

    // Confianca alta (0.5): blend ponderado + recalcula fragH e hoursPerEgg
    const high = blendHuntRowWithMeasured(baseRow, {
        confidence: 0.5,
        xpH: 200_000,
        goldH: 30_000,
        netGoldH: 20_000,
        killsH: 1500,
        unsafeMeasured: true,
        sampleSec: 900,
        fromMapOnly: false,
    });
    assert.equal(high.xpH, 150_000);
    assert.equal(high.goldH, 15_000);
    assert.equal(high.killsH, 1000);
    assert.equal(high.fragH, 2);
    assert.equal(high.hoursPerEgg, 5);
    assert.equal(high.unsafe, true);
    assert.equal(high.measured, true);
    assert.equal(high.measuredConfidence, 50);
});

test('applyOptimizedRanking com context: fusao nativa, bestiario, colecao e compatibilidade sem context', () => {
    // 1. Fusao com nativeResult preserva fragH e hoursPerEgg
    const extRanked = [
        makeRow('h-a', 1000, 1000, { fragH: 0, hoursPerEgg: null }),
        makeRow('h-b', 950, 950, { fragH: 0, hoursPerEgg: null }),
    ];
    const nativeRes = {
        ranked: [
            { slug: 'h-a', fragH: 0.2, hoursPerEgg: 50, eggChance: 0.001, killsH: 200, region: 'kanto' },
            { slug: 'h-b', fragH: 2.0, hoursPerEgg: 5, eggChance: 0.005, killsH: 400, region: 'johto' },
        ],
    };
    const enriched = enrichRankedWithNative(extRanked, nativeRes);
    assert.equal(enriched[1].fragH, 2.0);
    assert.equal(enriched[1].hoursPerEgg, 5);

    const fused = applyOptimizedRanking(makeBase(extRanked), { nativeResult: nativeRes });
    assert.ok(fused);
    const rowB = fused.ranked.find((r) => r.slug === 'h-b');
    assert.equal(rowB.fragH, 2.0);
    assert.equal(rowB.hoursPerEgg, 5);
    assert.ok(rowB.reasons.includes('+Frag'));

    // 2. Bestiario proximo de degrau (24.000/25.000 = 96%) eleva hunt competitiva e popula reasons
    const huntsBySlug = new Map([
        ['h-a', { slug: 'h-a', especies: [{ pokeId: 10, pontos: 10 }] }],
        ['h-b', { slug: 'h-b', especies: [{ pokeId: 25, pontos: 10 }] }],
    ]);
    const synBest = computeBestiaryHuntSynergy(huntsBySlug.get('h-b'), { 25: 24_000 }, 600);
    assert.ok(synBest.bonusPct >= 3);
    assert.equal(synBest.tag?.pct, 96);

    const bestiaryRes = applyOptimizedRanking(
        makeBase([
            makeRow('h-a', 1000, 1000, { killsH: 600 }),
            makeRow('h-b', 960, 960, { killsH: 600 }),
        ]),
        {
            huntsBySlug,
            bestiary: { 25: 24_000 },
        },
    );
    assert.equal(bestiaryRes.slug, 'h-b');
    assert.ok(bestiaryRes.best.reasons.includes('Bestiário 96%'));

    // 3. Colecao/Top Catch eleva hunt competitiva (baseScore >= 55), mas NAO elege mapa fraco (baseScore < 55)
    const colSyn = computeCollectionHuntSynergy(huntsBySlug.get('h-b'), {
        pokedexSet: new Set([10]),
        topCatchKeys: new Set(['10']),
    });
    assert.equal(colSyn.missingDex, 1);
    assert.equal(colSyn.missingTopCatch, 1);
    assert.equal(colSyn.bonusPct, 12);

    const colCompetitive = applyOptimizedRanking(
        makeBase([
            makeRow('h-a', 1000, 1000),
            makeRow('h-b', 920, 920),
        ]),
        {
            huntsBySlug,
            pokedexSet: new Set([10]),
            topCatchKeys: new Set(['10']),
        },
    );
    assert.equal(colCompetitive.slug, 'h-b');
    assert.ok(colCompetitive.best.reasons.includes('Top Catch'));
    assert.ok(colCompetitive.best.reasons.includes('Dex'));

    const colWeak = applyOptimizedRanking(
        makeBase([
            makeRow('h-a', 1000, 1000),
            makeRow('h-b', 400, 400),
        ]),
        {
            huntsBySlug,
            pokedexSet: new Set([10]),
            topCatchKeys: new Set(['10']),
        },
    );
    assert.equal(colWeak.slug, 'h-a');
    const weakRowB = colWeak.ranked.find((r) => r.slug === 'h-b');
    assert.equal(weakRowB.reasons.includes('Top Catch'), false);
    assert.equal(weakRowB.reasons.includes('Dex'), false);

    // 4. Sem context mantem exatamente Math.sqrt(xpPct * capPct) e formato de describeHuntGuide
    const plain = applyOptimizedRanking(makeBase([
        makeRow('so-xp', 1000, 10),
        makeRow('so-captura', 100, 1000),
        makeRow('equilibrado', 800, 800),
    ]));
    assert.equal(plain.slug, 'equilibrado');
    assert.equal(Math.round(plain.value), 80);
    const desc = describeHuntGuide(plain, OPTIMIZED_METRIC);
    assert.match(desc, /otimizado \d+ pts/);
    assert.match(desc, /captura em \d+% do melhor/);
});

test('createHeadlessHuntGuideEvaluator: expoe evaluateNative e aplica modo hybrid com historyStore', async () => {
    const store = createHuntHistoryStore({ persist: false });
    store.recordSample({
        slug: 'rota-2',
        speciesId: 6,
        pokemonLevel: 100,
        sampleSec: 1200,
        kills: 200,
        xpEarned: 300_000,
        xpMult: 1,
    });

    const guide = createHeadlessHuntGuideEvaluator({
        extensionDir: '',
        onlyExtraRoots: true,
        analyzeNativeHunts: () => ({
            ranked: [
                { slug: 'rota-1', name: 'Rota 1', level: 50, region: 'kanto', xpH: 500_000, goldH: 10_000, shinyH: 5, fragH: 0.5, killsH: 400 },
                { slug: 'rota-2', name: 'Rota 2', level: 60, region: 'kanto', xpH: 450_000, goldH: 10_000, shinyH: 5, fragH: 0.8, killsH: 400 },
            ],
        }),
    });
    try {
        assert.equal(typeof guide.evaluateNative, 'function');
        const welcome = {
            hunts: [
                { slug: 'rota-1', nome: 'Rota 1', nivel: 50, regiao: 'kanto', especies: [{ pokeId: 10, pontos: 10 }] },
                { slug: 'rota-2', nome: 'Rota 2', nivel: 60, regiao: 'kanto', especies: [{ pokeId: 25, pontos: 10 }] },
            ],
        };
        const state = {
            level: 200,
            activeId: 1,
            pokemons: [{ id: 1, speciesId: 6, level: 100 }],
        };
        const nat = await guide.evaluateNative({ welcome, state, metric: 'xp' });
        assert.ok(nat);
        assert.equal(nat.source, 'native');

        const hybridXp = await guide.evaluate({
            welcome,
            state,
            metric: 'xp',
            hybrid: true,
            context: {
                historyStore: store,
                activePokemon: { speciesId: 6, level: 100 },
                xpMult: 1,
                lootMult: 1,
            },
        });
        assert.ok(hybridXp);
        assert.equal(hybridXp.slug, 'rota-2');
        assert.equal(hybridXp.best.measured, true);
    } finally {
        guide.dispose();
    }
});

test('hunt-history-hybrid: arquivos criados/editados nao contem em-dash (U+2014)', () => {
    for (const rel of ['src/headless/hunt-history.mjs', 'src/headless/hunt-guide.mjs', 'tests/hunt-history-hybrid.test.mjs']) {
        const content = readFileSync(join(process.cwd(), rel), 'utf8');
        assert.equal(content.includes('\u2014'), false, `${rel} contem em-dash U+2014`);
    }
});

test('recordDrop/getDropLeaders: soma por hunt e taxa so com abates suficientes', () => {
    const store = createHuntHistoryStore({ persist: false });
    store.recordSample({ slug: 'a', sampleSec: 600, kills: 100 });
    store.recordDrop({ slug: 'a', key: 'fire', qty: 1 });
    store.recordDrop({ slug: 'b', key: 'fire', qty: 2 });
    store.recordSample({ slug: 'a', sampleSec: 3600, kills: 900 });
    store.recordDrop({ slug: 'a', key: 'fire', qty: 1 });
    const top = store.getDropLeaders('fire');
    assert.equal(top[0].slug, 'a');
    assert.equal(top[0].qty, 2);
    assert.ok(Math.abs(top[0].per1k - 2.22) < 0.01, `per1k=${top[0].per1k}`);
    assert.deepEqual(top[1], { slug: 'b', qty: 2, per1k: null });
    assert.deepEqual(store.getDropLeaders('nada'), []);
});

test('fechar o app guarda a amostra da hunt em andamento, uma vez só', () => {
    let now = Date.UTC(2026, 11, 23, 12);
    const samples = [];
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        initialConfig: { liveEnabled: false, restockEnabled: false },
        nowFn: () => now,
        huntHistoryStore: { ...createHuntHistoryStore({ persist: false }), recordSample: (s) => samples.push(s) },
    });
    try {
        const bridge = controller.attachExternalBridge({ isReady: () => true, send: () => true, close() {} });
        bridge.onFrame(JSON.stringify({ t: 'welcome', estado: {
            cheio: true, nick: 'Teste', huntSlug: 'kanto-1', activeId: 7, pokemons: [{ id: 7, speciesId: 6, level: 100 }],
        } }));
        now += 130_000;
        bridge.onFrame(JSON.stringify({ t: 'batalha', ev: Array.from({ length: 20 }, () => ({ k: 'morte', quem: 'selvagem' })) }));
        assert.equal(samples.length, 0, 'a janela de 5 min ainda não fechou');
    } finally {
        controller.stop();
        controller.stop();
    }
    assert.equal(samples.length, 1);
    assert.deepEqual([samples[0].slug, samples[0].kills, samples[0].sampleSec], ['kanto-1', 20, 130]);
});

test('hunt-history: arquivo ilegivel volta da copia guardada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-hist-'));
    const filePath = join(dir, 'h.json');
    const pair = { slug: 'boa', speciesId: 6, pokemonLevel: 100 };
    try {
        const a = createHuntHistoryStore({ filePath });
        a.recordSample({ ...pair, sampleSec: 300, kills: 50 });
        a.flush();
        createHuntHistoryStore({ filePath });
        writeFileSync(filePath, '');
        assert.ok(createHuntHistoryStore({ filePath }).getMeasuredFor(pair));
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
