import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuctionMonitor } from '../src/headless/auction.mjs';

function fixture() {
    let now = 100_000;
    const holder = { nick: 'Treinador', orbs: 500 };
    const endsAt = now + 90_000;
    const frames = [];
    const auction = createAuctionMonitor({
        now: () => now,
        account: () => holder,
        log() {},
        send(frame) { frames.push(frame); return true; },
    });
    const lot = { id: 4, fechaEm: endsAt, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false };
    auction.onMarket({ aba: 'leilao', linhas: [lot] });
    const quote = (changes) => auction.onMarket({ aba: 'leilaoLote', lote: { ...lot, ...changes } });
    return { auction, holder, quote, frames, advance: (ms) => { now += ms; },
        bids: () => frames.filter((frame) => frame.t === 'leilao.lance') };
}

test('leilão: oferta somente no lote autorizado, pelo mínimo e até o teto total', () => {
    const { auction, quote, bids } = fixture();
    try {
        assert.equal(auction.arm({ id: 4, cap: 120 }), true);
        assert.equal(auction.arm({ id: 4, cap: 999 }), false);
        quote({ id: 5 });
        assert.deepEqual(bids(), []);
        quote();
        quote();
        assert.deepEqual(bids(), [{ t: 'leilao.lance', id: 4, valor: 100 }]);
        auction.onEvent('leilaoLance', { id: 4, valor: 100 });
        auction.tick();
        quote({ minimo: 100 });
        assert.equal(bids().length, 1);
        auction.tick();
        quote({ minimo: 105, souLider: true });
        assert.equal(bids().length, 1);
        auction.tick();
        quote({ minimo: 120 });
        assert.equal(bids().at(-1).valor, 120);
        auction.onEvent('leilaoLance', { id: 4, valor: 120 });
        auction.tick();
        quote({ minimo: 121 });
        assert.equal(bids().length, 2);
        assert.equal(auction.snapshot().plan, null);
    } finally {
        auction.stop();
    }
});

test('leilão: não repete oferta sem confirmação e invalida o plano se a conta mudar', () => {
    const { auction, holder, quote, advance, bids } = fixture();
    try {
        auction.arm({ id: 4, cap: 150 });
        quote();
        advance(10_001);
        auction.tick();
        quote({ minimo: 110 });
        assert.equal(bids().length, 1);
        assert.match(auction.snapshot().note, /sem confirmação/);
        auction.arm({ id: 4, cap: 150 });
        holder.nick = 'Outra conta';
        quote({ minimo: 110 });
        assert.equal(auction.snapshot().plan, null);
        assert.equal(bids().length, 1);
    } finally {
        auction.stop();
    }
});

test('leilão dos banidos: aceita lotes de casa, bicicleta e Mystic Ticket sem ficha completa', () => {
    let now = 200_000;
    const endsAt = now + 72 * 3_600_000;
    const frames = [];
    const auction = createAuctionMonitor({
        now: () => now,
        account: () => ({ nick: 'Treinador', orbs: 1000 }),
        log() {},
        send(frame) { frames.push(frame); return true; },
    });
    auction.onMarket({
        aba: 'leilao',
        linhas: [
            { id: 10, tipo: 'casa', fechaEm: endsAt, ficha: { nome: 'Casa Lendaria', raridade: 'lendaria', numero: 42 }, minimo: 50, souLider: false },
            { id: 11, tipo: 'bicicleta', fechaEm: endsAt, ficha: { nome: 'Bicicleta Mitica', raridade: 'mitica', numero: 7 }, minimo: 30, souLider: false },
            { id: 12, tipo: 'item', fechaEm: endsAt, ficha: { nome: 'Mystic Ticket', itemId: 70090 }, minimo: 20, souLider: true },
        ],
    });
    const snap = auction.snapshot();
    assert.equal(snap.lots.length, 3);
    assert.equal(snap.lots[0].name, 'Casa Lendaria #42');
    assert.equal(snap.lots[0].kind, 'casa');
    assert.equal(snap.lots[1].name, 'Bicicleta Mitica #7');
    assert.equal(snap.lots[1].kind, 'bicicleta');
    assert.equal(snap.lots[2].name, 'Mystic Ticket');
    assert.equal(snap.lots[2].kind, 'item');
    assert.equal(auction.arm({ id: 10, cap: 80 }), true);
    auction.onMarket({ aba: 'leilaoLote', lote: { id: 10, tipo: 'casa', fechaEm: endsAt, minimo: 50, souLider: false } });
    assert.deepEqual(frames.filter((f) => f.t === 'leilao.lance'), [{ t: 'leilao.lance', id: 10, valor: 50 }]);
    auction.stop();
});

test('leilão: nome da conta ausente por um instante não abandona o plano armado', () => {
    const timers = [];
    const holder = { nick: 'Treinador', orbs: 500 };
    const frames = [];
    const auction = createAuctionMonitor({
        now: () => 100_000,
        account: () => holder,
        log() {},
        setTimer: (fn) => { timers.push(fn); return fn; },
        clearTimer: (fn) => { const i = timers.indexOf(fn); if (i >= 0) timers.splice(i, 1); },
        send(frame) { frames.push(frame); return true; },
    });
    auction.onMarket({ aba: 'leilao', linhas: [{ id: 4, fechaEm: 190_000, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false }] });
    assert.equal(auction.arm({ id: 4, cap: 150 }), true);
    holder.nick = '';
    timers.shift()();
    assert.equal(timers.length, 1, 'a sondagem precisa continuar agendada');
    holder.nick = 'Treinador';
    const before = frames.length;
    timers.shift()();
    assert.equal(frames.length, before + 1);
    auction.stop();
});

test('leilão: a vez fica com a conta até o lance sair e volta se ele for cancelado', () => {
    const timers = [];
    const frames = [];
    let skipped = 0;
    const holder = { nick: 'Treinador', orbs: 500 };
    const auction = createAuctionMonitor({
        now: () => 100_000,
        account: () => holder,
        log() {},
        humanPace: { enabled: true, auctionPollMs: () => 5_000, auctionBidDelay: () => 1_500 },
        onBidSkipped: () => { skipped += 1; },
        setTimer: (fn, ms) => { const entry = { fn, ms }; timers.push(entry); return entry; },
        clearTimer: (entry) => { const i = timers.indexOf(entry); if (i >= 0) timers.splice(i, 1); },
        send(frame) { frames.push(frame); return true; },
    });
    const lot = { id: 4, fechaEm: 190_000, ficha: { nome: 'Pikachu' }, minimo: 100, souLider: false };
    const fireBid = () => { const i = timers.findIndex((entry) => entry.ms === 1_500); timers.splice(i, 1)[0].fn(); };
    const quote = () => auction.onMarket({ aba: 'leilaoLote', lote: lot });
    auction.onMarket({ aba: 'leilao', linhas: [lot] });
    auction.arm({ id: 4, cap: 150 });
    quote();
    assert.equal(auction.bidScheduled(), true);
    assert.equal(skipped, 0);
    fireBid();
    assert.equal(auction.bidScheduled(), false);
    assert.equal(frames.at(-1).t, 'leilao.lance');
    assert.equal(skipped, 0, 'lance enviado não conta como desistência');
    auction.stop();

    auction.onEvent('erro', { msg: 'leilao.x' });
    auction.arm({ id: 4, cap: 150 });
    quote();
    holder.orbs = 10;
    fireBid();
    assert.equal(skipped, 1, 'sem saldo na hora: devolve a vez');
    auction.stop();
});
