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

test('shipSnapshots: parte contêineres compostos (lives, xpTrainer, gameIntel.pvpMeta) para isolar contadores voláteis', () => {
    const channels = big('channel', 80);
    const availablePokemons = big('poke', 100);
    const modeFormations = { ginasio: big('gym', 40), guerra: big('war', 40) };
    const s1 = {
        status: 'connected',
        lives: { channels, activeBonuses: { twitch: { xp: 120 } } },
        xpTrainer: { availablePokemons, expShareReadyAt: 1000 },
        gameIntel: {
            pvpMeta: {
                modeFormations,
                rankIntel: { pr: 2200, decayRemainingMs: 86_000_000 },
            },
        },
    };
    const first = shipSnapshots({ 1: s1 }, {});
    const s2 = {
        status: 'connected',
        lives: { channels, activeBonuses: { twitch: { xp: 119 } } },
        xpTrainer: { availablePokemons, expShareReadyAt: 2000 },
        gameIntel: {
            pvpMeta: {
                modeFormations,
                rankIntel: { pr: 2200, decayRemainingMs: 85_998_750 },
            },
        },
    };
    const second = shipSnapshots({ 1: s2 }, { 1: first.payload[1].__h });
    assert.deepEqual(second.payload[1].lives.channels, { __same: 1 });
    assert.deepEqual(second.payload[1].xpTrainer.availablePokemons, { __same: 1 });
    assert.deepEqual(second.payload[1].gameIntel.pvpMeta.modeFormations, { __same: 1 });
    assert.equal(second.payload[1].lives.activeBonuses.twitch.xp, 119);
    assert.equal(second.payload[1].xpTrainer.expShareReadyAt, 2000);
    assert.equal(second.payload[1].gameIntel.pvpMeta.rankIntel.decayRemainingMs, 85_998_750);
    assert.ok(second.shippedBytes < second.fullBytes / 10, `enviado ${second.shippedBytes} de ${second.fullBytes}`);
});

test('shipSnapshots: ação seguida de poll mantém __h e evita reenvio completo de gameIntel e xpTrainer', () => {
    const guide = big('guide', 150);
    const availablePokemons = big('poke', 150);
    const cfgBefore = big('cfg-before', 60);
    const cfgAfter = big('cfg-after', 60);
    const initial = {
        1: {
            status: 'connected',
            config: cfgBefore,
            xpTrainer: { availablePokemons, expShareReadyAt: 1000 },
            gameIntel: { guide, tiny: { ok: true } },
        },
    };
    const firstPoll = shipSnapshots(initial, {});
    const afterActionSnap = {
        1: {
            status: 'connected',
            config: cfgAfter,
            xpTrainer: { availablePokemons, expShareReadyAt: 1000 },
            gameIntel: { guide, tiny: { ok: true } },
        },
    };

    // Ação com have: blocos grandes inalterados vêm como __same e __h volta atualizado.
    const actionWithHave = shipSnapshots(afterActionSnap, { 1: firstPoll.payload[1].__h });
    assert.deepEqual(actionWithHave.payload[1].config, cfgAfter);
    assert.deepEqual(actionWithHave.payload[1].xpTrainer.availablePokemons, { __same: 1 });
    assert.deepEqual(actionWithHave.payload[1].gameIntel.guide, { __same: 1 });
    assert.ok(actionWithHave.payload[1].__h?.config);
    assert.equal(actionWithHave.payload[1].__h['gameIntel.guide'], firstPoll.payload[1].__h['gameIntel.guide']);

    // Ação sem have: ainda devolve __h para o próximo poll não reenviar tudo.
    const actionWithoutHave = shipSnapshots(afterActionSnap, {});
    assert.ok(actionWithoutHave.payload[1].__h?.config);
    assert.ok(actionWithoutHave.payload[1].__h?.['xpTrainer.availablePokemons']);
    assert.ok(actionWithoutHave.payload[1].__h?.['gameIntel.guide']);

    // Poll logo após a ação não reenvia gameIntel, xpTrainer nem o config recém-alterado.
    const nextPoll = shipSnapshots(afterActionSnap, { 1: actionWithHave.payload[1].__h });
    assert.deepEqual(nextPoll.payload[1].config, { __same: 1 });
    assert.deepEqual(nextPoll.payload[1].xpTrainer.availablePokemons, { __same: 1 });
    assert.deepEqual(nextPoll.payload[1].gameIntel.guide, { __same: 1 });
    assert.ok(nextPoll.shippedBytes < nextPoll.fullBytes / 5, `enviado ${nextPoll.shippedBytes} de ${nextPoll.fullBytes}`);
});
