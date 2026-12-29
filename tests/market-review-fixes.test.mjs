// Revisão do Mercado: Ginásio na fila entre contas, preço com poucas vendas, Leilão coberto na espera e Sniper de Pokémon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGymMessage, createGymAuto, evaluateGymAuto, markGymSent, restartGymAuto } from '../src/headless/gym-auto.mjs';
import { estimatePokemonPrice } from '../src/headless/economy-advisor.mjs';
import { decideDrop } from '../src/headless/drop-router.mjs';
import { createAuctionMonitor } from '../src/headless/auction.mjs';
import { buildPokemonListingFrame, evaluateSniperPokemonListings, nextSniperPokemonPage } from '../src/headless/trainer-sniper.mjs';

const NOW = Date.parse('2026-12-29T15:00:00Z');
const MIN = 60_000;
const H = 60 * MIN;

function gymDecided() {
    const gym = createGymAuto();
    const state = { level: 300, pokemons: [{ id: 1 }] };
    const run = (at) => evaluateGymAuto(gym, { config: { autoGymChallenge: true }, state, nowMs: at });
    run(NOW);
    applyGymMessage(gym, { info: { podeRegistrar: true, nivelMin: 150, ginasios: [
        { tipo: 'FIRE', lider: { poder: 1000 }, souLider: false, meuTime: { pokemonIds: [1], poder: 1500 } },
    ] } }, NOW);
    run(NOW + 1);
    applyGymMessage(gym, { painel: { tipo: 'FIRE', desafioCooldownMs: 0 } }, NOW + 2);
    assert.deepEqual(run(NOW + 3).actions, [{ t: 'ginasio.desafiar', tipo: 'FIRE' }]);
    return { gym, run };
}

test('ginásio: esperar a vez entre contas não gasta a tentativa do dia', () => {
    const { gym, run } = gymDecided();
    assert.equal(run(NOW + 10 * MIN).note, null, 'ainda na fila: não há resposta a esperar');
    assert.equal(applyGymMessage(gym, { recusado: 'x' }, NOW + 10 * MIN), null, 'recusa de outro pedido');
    assert.equal(gym.sent.tipo, 'FIRE');
    assert.equal(restartGymAuto(gym, NOW + 10 * MIN).blocked.FIRE, undefined, 'não saiu: o tipo volta a ficar livre');

    markGymSent(gym, NOW + 11 * MIN);
    assert.equal(gym.blocked.FIRE, NOW + 11 * MIN + 24 * H);
    assert.equal(run(NOW + 12 * MIN).note, null);
    assert.match(run(NOW + 13 * MIN).note.text, /não respondeu/);
});

test('ginásio: o pedido que não saiu libera o próprio tipo mesmo com o estado já trocado', () => {
    const { gym } = gymDecided();
    gym.sent = null;
    gym.blocked.WATER = NOW + H;
    assert.deepEqual(restartGymAuto(gym, NOW, 'FIRE').blocked, { WATER: NOW + H });
});

test('ginásio: pedido perdido na fila não trava o motor nem o tipo', () => {
    const { gym, run } = gymDecided();
    run(NOW + 31 * MIN);
    assert.equal(gym.sent, null);
    assert.equal(gym.blocked.FIRE, undefined);
    assert.deepEqual(run(NOW + 33 * MIN).actions, [{ t: 'ginasio.info' }]);
});

test('preço: duas vendas não sustentam anúncio automático, três sim', () => {
    const pk = { speciesId: 6, level: 100, potencia: 2, iv: 90, quality: 1 };
    const sale = (pr, over = {}) => ({ em: NOW - H, sp: 6, lv: 100, pot: 2, iv: 90, q: 1, nota: 3.6, m: 'gold', pr, ...over });
    const estimate = (rows) => estimatePokemonPrice(pk, 3.6, new Map([[6, rows]]), { nowMs: NOW });
    const decide = (market) => decideDrop({ id: 1, nota: 3, depot: 1_000, eligible: true, potencia: 2, market }, { dropSellMarket: true, dropKeepNota: 9 });

    const two = estimate([sale(9_000_000), sale(11_000_000), sale(50, { m: 'orb' })]);
    assert.deepEqual(two, { price: 10_000_000, currency: 'gold', n: 2, confidence: 'baixa' });
    assert.notEqual(decide(two).action, 'anunciar');

    const three = estimate([sale(9_000_000), sale(10_000_000), sale(11_000_000)]);
    assert.deepEqual([three.n, three.confidence], [3, 'media']);
    assert.equal(decide(three).action, 'anunciar');

    const wider = estimate([sale(9_000_000), sale(11_000_000), sale(50, { m: 'orb' }), sale(13_000_000, { iv: 150 })]);
    assert.deepEqual([wider.price, wider.n, wider.confidence], [11_000_000, 3, 'media'], 'poucas idênticas: usa as parecidas');
});

function auctionArmed(cap = 150) {
    let now = 100_000;
    const holder = { nick: 'Treinador', orbs: 500 };
    const frames = [];
    const lot = { id: 4, fechaEm: now + 120_000, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false };
    const auction = createAuctionMonitor({
        now: () => now, account: () => holder, log() {}, setTimer: () => ({}), clearTimer() {},
        send(frame) { frames.push(frame); return true; },
    });
    auction.onMarket({ aba: 'leilao', linhas: [lot] });
    auction.arm({ id: 4, cap });
    const quote = (over) => auction.onMarket({ aba: 'leilaoLote', lote: { ...lot, ...over } });
    quote();
    return { auction, holder, quote, advance: (ms) => { now += ms; },
        requote(over) { auction.tick(); quote(over); },
        bids: () => frames.filter((f) => f.t === 'leilao.lance').map((f) => f.valor) };
}

test('leilão: lance recusado porque o preço subiu é refeito com o mínimo novo, dentro do teto', () => {
    const a = auctionArmed();
    a.auction.onEvent('erro', { msg: 'leilao.lanceBaixo' });
    assert.ok(a.auction.snapshot().plan, 'espera a cotação nova');
    a.requote({ minimo: 130 });
    assert.deepEqual(a.bids(), [100, 130]);
    a.auction.onEvent('erro', { msg: 'leilao.lanceBaixo' });
    a.requote({ minimo: 151 });
    assert.deepEqual(a.bids(), [100, 130], 'acima do teto não sai');
    assert.equal(a.auction.snapshot().plan, null);
    assert.match(a.auction.snapshot().note, /acima do teto/);
});

test('leilão: recusa sem o preço ter subido para o plano com o motivo do jogo', () => {
    const a = auctionArmed();
    a.auction.onEvent('erro', { msg: 'leilao.x' });
    a.requote({ minimo: 100 });
    assert.deepEqual(a.bids(), [100]);
    assert.equal(a.auction.snapshot().plan, null);
    assert.match(a.auction.snapshot().note, /recusou o lance \(leilao\.x\)/);
});

test('leilão: coberto antes da confirmação reavalia; o saldo livre continua valendo', () => {
    const a = auctionArmed();
    a.auction.onEvent('leilaoSuperado', { loteId: 4 });
    a.advance(10_001);
    a.requote({ minimo: 120 });
    assert.deepEqual(a.bids(), [100, 120]);

    const b = auctionArmed();
    b.auction.onEvent('leilaoSuperado', { loteId: 4 });
    b.advance(10_001);
    b.holder.orbs = 110;
    b.requote({ minimo: 120 });
    assert.deepEqual(b.bids(), [100], 'sem saldo fora da reserva não sai lance');
});

const pokeRule = (over = {}) => ({ id: 'r1', kind: 'pokemon', enabled: true, autoBuy: true, speciesId: 0, speciesName: '', minLevel: 1, maxPrice: 5_000, currency: 'gold', maxQty: 1, boughtQty: 0, ...over });
const offer = (id, ficha) => ({ id, tipo: 'pokemon', preco: 1_000, moeda: 'gold', vendedorId: 88, vendedor: 'Loja', ficha: { level: 50, ...ficha } });
const evaluate = (rules, linhas) => evaluateSniperPokemonListings({ rules, linhas, state: { id: 1, gold: 100_000 }, syncedNowMs: NOW });

test('sniper: nome sem id compara a espécie inteira', () => {
    const buys = (speciesName, ficha, over = {}) => evaluate([pokeRule({ speciesName, ...over })], [offer('a', ficha)]).actions.length;
    assert.equal(buys('Mew', { nome: 'Mewtwo' }), 0);
    assert.equal(buys('Mew', { nome: 'Mewtwo' }, { speciesId: 151 }), 0, 'anúncio sem id da espécie');
    assert.equal(buys('Charizard', { nome: 'Mega Charizard X' }), 0);
    assert.equal(buys('Nidoran♀', { nome: 'Nidoran♂' }), 0);
    assert.equal(buys('Shiny Mew', { nome: 'Mew' }), 0, 'pediu Shiny, o anúncio não é');
    assert.equal(buys('???', { nome: 'Mew' }), 0);

    assert.equal(buys('  mew ', { nome: 'Mew' }), 1);
    assert.equal(buys('Mew', { nome: 'Shiny Mew', shiny: true }), 1);
    assert.equal(buys('Shiny Mew', { nome: 'Mew', shiny: true }), 1);
    assert.equal(buys('flabebe', { nome: 'Flabébé' }), 1);
    assert.equal(buys('Farfetchd', { nome: "Farfetch'd" }), 1);
    assert.equal(buys('ho oh', { nome: 'Ho-Oh' }), 1);
});

test('sniper: página cheia barrada só pelo filtro local pede a seguinte, com teto', () => {
    const rule = pokeRule({ minIv: 150 });
    const query = buildPokemonListingFrame(rule);
    const full = (iv) => Array.from({ length: 30 }, (_, i) => offer(`p${i}`, { speciesId: 6, nome: 'Charizard', iv }));
    const next = (over = {}) => {
        const { linhas = full(100), rules = [rule], query: q = query, ...message } = over;
        return nextSniperPokemonPage({
            message: { aba: 'vitrine', linhas, ...message }, query: q, rules,
            matchedRuleStats: evaluate(rules, linhas).matchedRuleStats,
        });
    };
    assert.deepEqual(next(), { ...query, pagina: 1 });
    assert.deepEqual(next({ query: { ...query, pagina: 1 } }), { ...query, pagina: 2 });
    assert.equal(next({ query: { ...query, pagina: 2 } }), null, 'teto de 3 páginas');
    assert.equal(next({ linhas: full(160) }), null, 'já achou nesta página');
    assert.equal(next({ linhas: full(100).slice(0, 29) }), null, 'última página');
    assert.equal(next({ temMais: false }), null);
    assert.equal(next({ total: 30 }), null);
    assert.deepEqual(next({ linhas: full(100).slice(0, 12), total: 40, porPagina: 12 }), { ...query, pagina: 1 });
    assert.equal(next({ pagina: 4 }), null, 'resposta de outra tela');
    assert.equal(next({ rules: [{ ...rule, enabled: false }] }), null);
    assert.equal(next({ rules: [{ ...rule, boughtQty: 1 }] }), null);
    assert.equal(next({ rules: [{ ...rule, minIv: 0 }] }), null, 'sem filtro local não há o que procurar adiante');
    assert.equal(nextSniperPokemonPage({ message: { linhas: full(100) }, query: null, rules: [rule] }), null);

    const byName = pokeRule({ speciesName: 'Mew' });
    const mewtwo = Array.from({ length: 30 }, (_, i) => offer(`m${i}`, { nome: 'Mewtwo' }));
    assert.equal(next({ rules: [byName], query: buildPokemonListingFrame(byName), linhas: mewtwo })?.pagina, 1);
});
