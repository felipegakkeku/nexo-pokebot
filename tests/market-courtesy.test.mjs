import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuctionMonitor } from '../src/headless/auction.mjs';
import { createHumanPace, createWindowRegistry, WINDOW_ACCOUNT_GAP_MS } from '../src/headless/human-timing.mjs';
import { frameForDropStep, planDropBatch, rollDropBatchLimits, SACRIFICE_BATCH_MAX } from '../src/headless/drop-router.mjs';
import { createMarketBase, createSharedQueryCache, MARKET_SYNC_VALID_MS, rollSyncValidity } from '../src/headless/market-base.mjs';

const MIN = 60_000;
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;

test('leilão: com o ritmo ligado o lance nunca sai na hora, e sem prazo para a espera ele não sai', () => {
    const pace = createHumanPace({ enabled: true, rand: mulberry32(1) });
    for (const left of [2_100, 3_000, 3_500, 6_000, 10_000, 20_000, 5 * MIN, Infinity]) {
        for (const d of times(200, () => pace.auctionBidDelay(left))) {
            assert.ok(d >= 900, `${left}: ${d}`);
            assert.ok(d < left, `${left}: ${d} passa do fim`);
        }
    }
    assert.ok(times(200, () => pace.auctionBidDelay(9_000)).every((d) => d <= 1_600), 'no fim a espera fica em 0,9 a 1,6 s');
    assert.ok(times(50, () => pace.auctionBidDelay(1_200)).every((d) => d === null));
    assert.equal(createHumanPace({ enabled: false }).auctionBidDelay(500), 0, 'desligado segue como era');
});

test('leilão: a consulta acompanha o prazo e nunca passa por cima da janela final', () => {
    const pace = createHumanPace({ enabled: true, rand: mulberry32(2) });
    const at = (left) => times(300, () => pace.auctionPollMs(15_000, left));
    for (const left of [31 * MIN, 60 * MIN, 24 * 60 * MIN]) {
        assert.ok(at(left).every((d) => d >= 4 * MIN && d <= 12 * MIN), `faltando ${left / MIN} min`);
    }
    assert.ok(new Set(at(24 * 60 * MIN)).size > 100, 'contas com o mesmo lote não consultam juntas');
    const means = [60, 20, 10, 4, 1.5, 0.8].map((m) => avg(at(m * MIN)));
    for (let i = 1; i < means.length; i++) assert.ok(means[i] < means[i - 1], `acelera até o fim: ${means.map(Math.round)}`);
    assert.ok(at(50_000).every((d) => d <= 15_000), 'passo do fim intacto');

    for (const start of [24 * 60 * MIN, 45 * MIN, 7 * MIN]) {
        for (let run = 0; run < 100; run++) {
            let left = start;
            let polls = 0;
            let final = 0;
            while (left > 0) {
                left -= pace.auctionPollMs(15_000, left);
                polls += 1;
                if (left > 1_300 && left <= MIN) final += 1;
            }
            assert.ok(final >= 2, `só ${final} consultas no último minuto`);
            if (start === 45 * MIN) assert.ok(polls < 60, `${polls} consultas em 45 min`);
        }
    }
});

function auctionRig({ endsIn, bidDelay, orbs = 500 }) {
    const timers = [];
    const frames = [];
    const horizons = [];
    let clock = 1_000_000;
    const lot = { id: 4, fechaEm: clock + endsIn, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false };
    const auction = createAuctionMonitor({
        now: () => clock,
        account: () => ({ nick: 'Treinador', orbs }),
        log() {},
        humanPace: {
            enabled: true,
            auctionPollMs: (_base, left) => { horizons.push(left); return 5_000; },
            auctionBidDelay: () => bidDelay,
        },
        setTimer: (fn, ms) => { const entry = { fn, ms }; timers.push(entry); return entry; },
        clearTimer: (entry) => { const i = timers.indexOf(entry); if (i >= 0) timers.splice(i, 1); },
        send(frame) { frames.push(frame); return true; },
    });
    auction.onMarket({ aba: 'leilao', linhas: [lot] });
    auction.arm({ id: 4, cap: 150 });
    return { auction, timers, frames, horizons, lot, advance: (ms) => { clock += ms; } };
}

test('leilão: sem tempo para o lance, nada é enviado e a consulta para', () => {
    const rig = auctionRig({ endsIn: 1_200, bidDelay: null });
    rig.auction.onMarket({ aba: 'leilaoLote', lote: rig.lot });
    assert.deepEqual(rig.frames.map((f) => f.t), ['leilao.lote']);
    assert.equal(rig.timers.length, 0, 'sem nova tentativa');
    assert.equal(rig.auction.bidScheduled(), false);
    assert.equal(rig.auction.snapshot().plan, null);
    assert.match(rig.auction.snapshot().note, /faltou tempo/);
});

test('leilão: espera longa só com a cotação resolvida; lance sai no mínimo', () => {
    const endsIn = 3 * 60 * MIN;
    const leading = auctionRig({ endsIn, bidDelay: 1_000 });
    assert.ok(leading.horizons.at(-1) <= 90_000, 'esperando resposta: passo curto');
    leading.auction.onMarket({ aba: 'leilaoLote', lote: { ...leading.lot, souLider: true } });
    assert.equal(leading.horizons.at(-1), endsIn);
    assert.equal(leading.timers.length, 1, 'uma consulta agendada, não duas');
    leading.auction.stop();

    const poor = auctionRig({ endsIn, bidDelay: 1_000, orbs: 5 });
    poor.auction.onMarket({ aba: 'leilaoLote', lote: poor.lot });
    assert.equal(poor.horizons.at(-1), endsIn, 'sem saldo também não insiste');
    poor.auction.stop();

    const bidding = auctionRig({ endsIn, bidDelay: 1_000 });
    bidding.auction.onMarket({ aba: 'leilaoLote', lote: bidding.lot });
    bidding.timers.find((t) => t.ms === 1_000).fn();
    assert.deepEqual(bidding.frames.at(-1), { t: 'leilao.lance', id: 4, valor: 100 });
    bidding.auction.stop();
});

test('Sniper: respeita o intervalo com movimento e chega a 3 a 5 min com o Mercado parado', () => {
    const pace = createHumanPace({ enabled: true, rand: mulberry32(3) });
    const at = (step, idleRounds) => times(300, () => pace.sniperCycleMs(step, { idleRounds }));
    for (const step of [10_000, 30_000, 120_000, 300_000]) {
        assert.ok(at(step, 0).every((d) => d >= step), `${step}: nunca abaixo do configurado`);
        assert.ok(at(step, 40).every((d) => d >= Math.max(step, 3 * MIN)));
    }
    assert.ok(at(30_000, 40).every((d) => d <= 5 * MIN));
    assert.ok(avg(at(30_000, 0)) < 45_000, 'zerado volta ao passo configurado');
    const means = [0, 4, 8, 13, 15, 20].map((idle) => avg(at(30_000, idle)));
    for (let i = 1; i < means.length; i++) assert.ok(means[i] > means[i - 1], `sobe aos poucos: ${means.map(Math.round)}`);
    assert.ok(new Set(at(300_000, 40)).size > 100, 'intervalo no máximo ainda separa as contas');
});

test('janela do dia: contas do mesmo processo ficam a pelo menos 25 s umas das outras', () => {
    for (let seed = 1; seed <= 60; seed++) {
        const windowRegistry = createWindowRegistry();
        const paces = times(8, (i) => createHumanPace({ enabled: true, rand: mulberry32(seed * 100 + i), accountKey: `conta-${i}`, windowRegistry }));
        for (const kind of ['pass', 'towerDay', 'seasonalDay']) {
            const offsets = paces.map((p) => p.dailyWindowOffset(kind, 'dia-1'));
            const sorted = [...offsets].sort((a, b) => a - b);
            for (let i = 1; i < sorted.length; i++) {
                assert.ok(sorted[i] - sorted[i - 1] >= WINDOW_ACCOUNT_GAP_MS[0], `${kind}: ${sorted}`);
            }
            assert.ok(sorted[0] >= 18_000 && sorted.at(-1) <= 8 * MIN, `${kind}: ${sorted}`);
            assert.deepEqual(paces.map((p) => p.dailyWindowOffset(kind, 'dia-1')), offsets, 'estável na mesma janela');
        }
    }
});

test('janela do dia: conta que reconecta mantém o lugar e o registro não cresce sem fim', () => {
    const windowRegistry = createWindowRegistry({ maxWindows: 5 });
    const open = (seed) => createHumanPace({ enabled: true, rand: mulberry32(seed), accountKey: 'Ash', windowRegistry });
    const first = open(1);
    assert.equal(open(2).dailyWindowOffset('pass', 'd'), first.dailyWindowOffset('pass', 'd'));
    for (let day = 0; day < 200; day++) first.dailyWindowOffset('prey', `d${day}`);
    assert.equal(windowRegistry.size(), 5);
    assert.equal(createHumanPace({ enabled: false, windowRegistry }).dailyWindowOffset('pass', 'd'), 0);
});

const drop = (id, action, queuedAt, extra = {}) => ({ entry: { id }, d: { action, price: 10, dias: 1 }, queuedAt, ...extra });
const LIMITS = { minDrops: 8, maxWaitMs: 20 * MIN, maxListings: 2 };

test('lote do Depósito: limites sorteados dentro da faixa', () => {
    const rand = mulberry32(4);
    for (const l of times(500, () => rollDropBatchLimits(rand))) {
        assert.ok(l.minDrops >= 8 && l.minDrops <= 15);
        assert.ok(l.maxWaitMs >= 20 * MIN && l.maxWaitMs <= 45 * MIN);
        assert.ok(l.maxListings >= 2 && l.maxListings <= 4);
    }
    assert.deepEqual(rollDropBatchLimits(() => 1), { minDrops: 15, maxWaitMs: 45 * MIN, maxListings: 4 });
});

test('lote do Depósito: junta, solta por quantidade ou por tempo e agrupa o sacrifício', () => {
    const t0 = 1_000_000;
    const few = times(3, (i) => drop(i + 1, 'sacrifice', t0 + i));
    const wait = planDropBatch(few, { nowMs: t0 + 5 * MIN, limits: LIMITS });
    assert.equal(wait.release, false);
    assert.equal(wait.nextAt, t0 + 20 * MIN);
    assert.equal(wait.held.length, 3);
    assert.equal(planDropBatch(few, { nowMs: wait.nextAt, limits: LIMITS }).reason, 'wait');
    assert.equal(planDropBatch(few, { nowMs: t0 + 1_000, limits: LIMITS, immediate: true }).reason, 'immediate');

    const many = [
        ...times(4, (i) => drop(10 + i, 'anunciar', t0)), drop(20, 'vender', t0),
        ...times(3, (i) => drop(30 + i, 'sacrifice', t0)), drop(40, 'guardar', t0),
    ];
    const before = structuredClone(many);
    const plan = planDropBatch(many, { nowMs: t0 + 1, limits: LIMITS });
    assert.deepEqual(plan.steps.map((s) => [s.action, s.items.length]),
        [['guardar', 1], ['sacrifice', 3], ['vender', 1], ['anunciar', 1], ['anunciar', 1]]);
    assert.deepEqual(plan.held.map((q) => q.entry.id), [12, 13]);
    assert.deepEqual(many, before, 'não mexe na fila');
    assert.deepEqual(planDropBatch([], {}), { release: false, reason: '', nextAt: Infinity, steps: [], held: [] });
});

test('lote do Depósito: anúncio que sobrou espera o próximo lote e o limite por hora vale', () => {
    const t0 = 1_000_000;
    const queue = times(12, (i) => drop(i + 1, 'anunciar', t0));
    const first = planDropBatch(queue, { nowMs: t0 + MIN, limits: LIMITS });
    assert.equal(first.steps.length, 2);
    const lastBatchAt = t0 + MIN;
    assert.equal(first.nextAt, lastBatchAt + 20 * MIN);
    const soon = planDropBatch(first.held, { nowMs: lastBatchAt + 15_000, limits: LIMITS, lastBatchAt });
    assert.equal(soon.release, false, 'dez parados não furam o teto do lote');
    assert.equal(planDropBatch(first.held, { nowMs: soon.nextAt, limits: LIMITS, lastBatchAt }).steps.length, 2);
    const full = planDropBatch(queue, { nowMs: t0 + 1, limits: LIMITS, listingsLeft: 0 });
    assert.equal(full.release, false);
    assert.ok(Number.isFinite(full.nextAt) && full.nextAt > t0 + 1, 'volta a olhar sem depender de drop novo');
});

test('lote do Depósito: quem falhou volta na hora marcada, sem soltar os outros', () => {
    const t0 = 1_000_000;
    const queue = [drop(1, 'vender', t0, { retryAt: t0 + 30_000 }), drop(2, 'vender', t0 + 1)];
    const early = planDropBatch(queue, { nowMs: t0 + 10, limits: LIMITS });
    assert.equal(early.release, false);
    assert.equal(early.nextAt, t0 + 30_000);
    const due = planDropBatch(queue, { nowMs: t0 + 30_000, limits: LIMITS });
    assert.equal(due.reason, 'retry');
    assert.deepEqual(due.steps.flatMap((s) => s.items.map((q) => q.entry.id)), [1]);
    assert.deepEqual(due.held.map((q) => q.entry.id), [2]);
});

test('lote do Depósito: o pedido em grupo deixa de fora quem foi protegido, anunciado ou já saiu', () => {
    const t0 = 1;
    const plan = planDropBatch(times(120, (i) => drop(i + 1, 'sacrifice', t0)), { nowMs: 2, limits: LIMITS });
    assert.deepEqual(plan.steps.map((s) => s.items.length), [SACRIFICE_BATCH_MAX, SACRIFICE_BATCH_MAX, 20]);
    const step = { action: 'sacrifice', items: [1, 2, 3, 4].map((id) => drop(id, 'sacrifice', t0)) };
    const byId = new Map([['1', { id: 1 }], ['2', { id: 2, anunciado: true }], ['3', { id: 3, ehTeste: true }]]);
    const { frame, items } = frameForDropStep(step, byId);
    assert.deepEqual(frame, { t: 'sacrificio.sacrificar', pokemonIds: [1] });
    assert.deepEqual(items.map((q) => q.entry.id), [1]);
    assert.deepEqual(frameForDropStep(step, new Map()), { frame: null, items: [] });
    assert.deepEqual(frameForDropStep({ action: 'guardar', items: [drop(1, 'guardar', t0)] }, byId).frame,
        { t: 'colecao.mover', pokemonId: 1, para: 'colecao' });
});

test('Mercado: uma conta pergunta o resumo e as outras aproveitam a resposta', () => {
    let clock = 0;
    const cache = createSharedQueryCache({ now: () => clock, claimMs: 15_000, maxEntries: 2 });
    assert.equal(cache.request('itens', 'a', 30_000).status, 'ask');
    assert.equal(cache.request('itens', 'b', 30_000).status, 'wait');
    clock = 1_000;
    cache.put('itens', { 1: { minGold: 5 } });
    assert.deepEqual(cache.request('itens', 'b', 30_000), { status: 'fresh', value: { 1: { minGold: 5 } }, at: 1_000 });
    clock = 31_000;
    assert.equal(cache.request('itens', 'b', 30_000).status, 'ask', 'vencido');
    clock += 15_000;
    assert.equal(cache.request('itens', 'a', 30_000).status, 'ask', 'pedido sem resposta não trava as outras');
    cache.release('a');
    assert.equal(cache.request('itens', 'b', 30_000).status, 'ask', 'conta que caiu devolve a vez');
    clock = 500;
    assert.equal(cache.request('itens', 'b', 30_000).status, 'ask', 'relógio voltou');
    cache.put('x', 1);
    cache.put('y', 2);
    assert.equal(cache.request('itens', 'c', 30_000).status, 'ask', 'chaves antigas saem');
});

test('Advisor: a leitura vale de 45 a 90 min para todas as contas da pasta', () => {
    const rand = mulberry32(5);
    assert.ok(times(300, () => rollSyncValidity(rand)).every((ms) => ms >= MARKET_SYNC_VALID_MS[0] && ms <= MARKET_SYNC_VALID_MS[1]));
    const cwd = mkdtempSync(join(tmpdir(), 'nexo-mcortesia-'));
    try {
        let clock = 1_700_000_000_000;
        const mine = createMarketBase({ cwd, nowFn: () => clock });
        const other = createMarketBase({ cwd, nowFn: () => clock });
        assert.equal(mine.syncFresh(), false, 'nunca lido');
        mine.markSynced('a', { validMs: 70 * MIN });
        clock += 69 * MIN;
        assert.ok(mine.syncFresh() && other.syncFresh(), 'o prazo vai junto no arquivo');
        clock += 2 * MIN;
        assert.ok(!mine.syncFresh() && !other.syncFresh());
        mine.markSynced('a');
        clock += 44 * MIN;
        assert.ok(other.syncFresh(), 'sem prazo gravado vale o mínimo de 45 min');
        clock += 2 * MIN;
        assert.equal(other.syncFresh(), false);
        mine.markSynced('a', { validMs: 60 * MIN });
        clock -= 5 * 60 * MIN;
        assert.equal(other.syncFresh(), false, 'horário no futuro não segura a leitura');
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
