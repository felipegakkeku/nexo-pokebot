import assert from 'node:assert/strict';
import test from 'node:test';
import { MIN_DELTA_BLOCK_BYTES, hashText, shipSnapshots } from '../src/electron/snapshot-delta.mjs';
import { createPerfSampler } from '../src/electron/perf-meter.mjs';

const big = (tag, n = 200) => Array.from({ length: n }, (_, i) => ({ id: i, nome: `${tag}-${i}` }));

function makeSnap(extra = {}) {
    return {
        status: 'connected',
        trainer: { nick: 'A' },
        config: big('cfg'),
        gameIntel: { guide: big('guide'), tiny: { ok: true } },
        ...extra,
    };
}

test('shipSnapshots: primeiro envio vai inteiro e devolve os hashes dos blocos grandes em __h', () => {
    const snaps = { 1: makeSnap() };
    const { payload, fullBytes, shippedBytes } = shipSnapshots(snaps, {});
    assert.deepEqual(payload[1].config, snaps[1].config);
    assert.deepEqual(payload[1].gameIntel.guide, snaps[1].gameIntel.guide);
    assert.deepEqual(Object.keys(payload[1].__h).sort(), ['config', 'gameIntel.guide']);
    assert.equal(payload[1].__h.config, hashText(JSON.stringify(snaps[1].config)));
    assert.equal(shippedBytes, fullBytes);
});

test('shipSnapshots: bloco que a tela já tem volta como marcador e o envio encolhe', () => {
    const snaps = { 1: makeSnap() };
    const first = shipSnapshots(snaps, {});
    const second = shipSnapshots(snaps, { 1: first.payload[1].__h });
    assert.deepEqual(second.payload[1].config, { __same: 1 });
    assert.deepEqual(second.payload[1].gameIntel.guide, { __same: 1 });
    // Blocos pequenos nunca viram marcador.
    assert.deepEqual(second.payload[1].trainer, { nick: 'A' });
    assert.deepEqual(second.payload[1].gameIntel.tiny, { ok: true });
    assert.equal(second.fullBytes, first.fullBytes);
    assert.ok(second.shippedBytes < second.fullBytes / 5, `enviado ${second.shippedBytes} de ${second.fullBytes}`);
});

test('shipSnapshots: hash diferente, conta desconhecida ou have vazio reenviam o bloco', () => {
    const snaps = { 1: makeSnap(), 2: makeSnap() };
    const first = shipSnapshots(snaps, {});
    const stale = { 1: { ...first.payload[1].__h, config: 'velho.1' }, 3: first.payload[1].__h };
    const out = shipSnapshots(snaps, stale).payload;
    assert.deepEqual(out[1].config, snaps[1].config, 'hash que não bate reenvia');
    assert.deepEqual(out[1].gameIntel.guide, { __same: 1 }, 'o outro bloco continua igual');
    assert.deepEqual(out[2].config, snaps[2].config, 'conta que a tela não tem vai inteira');
    assert.deepEqual(shipSnapshots(snaps, undefined).payload[1].config, snaps[1].config);
    assert.deepEqual(shipSnapshots(snaps, { 1: 'lixo' }).payload[1].config, snaps[1].config);
});

test('shipSnapshots: não altera os snapshots de entrada e não marca blocos abaixo do mínimo', () => {
    const snaps = { 1: makeSnap() };
    const before = JSON.stringify(snaps);
    const first = shipSnapshots(snaps, {});
    shipSnapshots(snaps, { 1: first.payload[1].__h });
    assert.equal(JSON.stringify(snaps), before);
    assert.ok(!('trainer' in first.payload[1].__h));
    assert.ok(JSON.stringify(snaps[1].trainer).length < MIN_DELTA_BLOCK_BYTES);
});

test('shipSnapshots: valor que não é objeto e snapshot inválido passam como estão', () => {
    const { payload } = shipSnapshots({ 1: null, 2: 'x', 3: { status: 'ok', nada: undefined } }, {});
    assert.equal(payload[1], null);
    assert.equal(payload[2], 'x');
    assert.equal(payload[3].status, 'ok');
    assert.deepEqual(shipSnapshots(null).payload, {});
});

test('perf-meter: recordShipped alimenta o p95 do tamanho enviado e o tamanho cheio', () => {
    const sampler = createPerfSampler();
    try {
        assert.equal(sampler.read().values.snapshotKb, null);
        for (let i = 0; i < 19; i++) sampler.recordShipped(20 * 1024, 160 * 1024);
        sampler.recordShipped(150 * 1024, 160 * 1024); // um reenvio completo não pesa no p95
        const out = sampler.read();
        assert.equal(out.values.snapshotKb, 20);
        assert.equal(out.snapshotFullKb, 160);
        sampler.recordShipped(Number.NaN, Number.NaN);
        assert.equal(sampler.read().values.snapshotKb, 20, 'valor inválido é ignorado');
    } finally {
        sampler.stop();
    }
});
