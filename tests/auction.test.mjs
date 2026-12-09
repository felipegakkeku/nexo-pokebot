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
