import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateShinyBuffHunt, shinyBuffWindows } from '../src/headless/protocol-engine.mjs';

const NOW = 10_000_000;
const config = { shinyBuffHuntEnabled: true, shinyBuffHuntSlug: 'cave-shiny' };
const stateAt = (huntSlug, extra = {}) => ({ huntSlug, items: {}, ...extra });
const withLure = (huntSlug, endsAt) => stateAt(huntSlug, { loja: { boosts: { shiny: endsAt } } });

test('buff de shiny: reconhece Lure, Twitch e Kick', () => {
    assert.deepEqual(shinyBuffWindows(withLure('a', NOW + 60_000), null, NOW), [60_000, 0, 0]);
    const live = { activeBonuses: { twitch: { shiny: 5 } } };
    assert.ok(shinyBuffWindows(stateAt('a'), live, NOW)[1] > 0);
    assert.deepEqual(shinyBuffWindows(stateAt('a'), null, NOW), [0, 0, 0]);
});

test('buff de shiny: vai para a hunt escolhida e volta quando o buff acaba', () => {
    const tracker = {};
    // sem buff e sem retorno pendente: nada
    assert.equal(evaluateShinyBuffHunt({ state: stateAt('normal'), config, tracker, nowMs: NOW }), null);
    // buff ativo: troca e lembra a hunt normal
    const go = evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW });
    assert.deepEqual(go, { slug: 'cave-shiny', phase: 'buff' });
    assert.equal(tracker.shinyBuffReturnSlug, 'normal');
    // dentro do intervalo de nova tentativa: nao repete
    assert.equal(evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW + 5_000 }), null);
    // ja na hunt do buff: nada a fazer
    assert.equal(evaluateShinyBuffHunt({ state: withLure('cave-shiny', NOW + 600_000), config, tracker, nowMs: NOW + 30_000 }), null);
    // buff acabou: volta para a hunt de antes
    const back = evaluateShinyBuffHunt({ state: stateAt('cave-shiny'), config, tracker, nowMs: NOW + 700_000 });
    assert.deepEqual(back, { slug: 'normal', phase: 'return' });
    // ja voltou: limpa
    assert.equal(evaluateShinyBuffHunt({ state: stateAt('normal'), config, tracker, nowMs: NOW + 730_000 }), null);
    assert.equal(tracker.shinyBuffReturnSlug, null);
});

test('buff de shiny: desligada ou sem hunt escolhida nao troca, e nao troca na Torre ou no Centro', () => {
    const buffed = withLure('normal', NOW + 600_000);
    assert.equal(evaluateShinyBuffHunt({ state: buffed, config: { ...config, shinyBuffHuntEnabled: false }, tracker: {}, nowMs: NOW }), null);
    assert.equal(evaluateShinyBuffHunt({ state: buffed, config: { shinyBuffHuntEnabled: true }, tracker: {}, nowMs: NOW }), null);
    assert.equal(evaluateShinyBuffHunt({ state: { ...buffed, torre: { andar: 3 } }, config, tracker: {}, nowMs: NOW }), null);
    assert.equal(evaluateShinyBuffHunt({ state: { ...buffed, noCentro: true }, config, tracker: {}, nowMs: NOW }), null);
});

test('buff de shiny: desligar no meio do buff devolve a hunt original e desiste após tentativas', () => {
    const tracker = {};
    evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW });
    const off = { ...config, shinyBuffHuntEnabled: false };
    assert.deepEqual(evaluateShinyBuffHunt({ state: stateAt('cave-shiny'), config: off, tracker, nowMs: NOW + 25_000 }), { slug: 'normal', phase: 'return' });
    let now = NOW + 25_000;
    let last = null;
    for (let i = 0; i < 10; i++) {
        now += 25_000;
        last = evaluateShinyBuffHunt({ state: stateAt('cave-shiny'), config: off, tracker, nowMs: now });
    }
    assert.equal(last, null);
    assert.equal(tracker.shinyBuffReturnSlug, null);
});

test('buff de shiny: nao confunde pity.expiraEm nem live.ate generico com buff de shiny ativo', () => {
    const pityOnly = stateAt('cave-shiny', { loja: { pityShiny: { expiraEm: NOW + 3_600_000 } } });
    assert.deepEqual(shinyBuffWindows(pityOnly, null, NOW), [0, 0, 0]);
    const genericLiveAte = stateAt('cave-shiny', { twitch: { ate: NOW + 3_600_000 }, kick: { ate: NOW + 3_600_000 } });
    assert.deepEqual(shinyBuffWindows(genericLiveAte, null, NOW), [0, 0, 0]);
    const tracker = { shinyBuffReturnSlug: 'normal' };
    assert.deepEqual(
        evaluateShinyBuffHunt({ state: pityOnly, config, tracker, nowMs: NOW }),
        { slug: 'normal', phase: 'return' },
    );
});

test('buff de shiny: troca feita pelo usuario durante o buff vira a hunt de volta', () => {
    const tracker = {};
    evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW });
    evaluateShinyBuffHunt({ state: withLure('cave-shiny', NOW + 600_000), config, tracker, nowMs: NOW + 5_000 });
    const again = evaluateShinyBuffHunt({ state: withLure('escolhida', NOW + 600_000), config, tracker, nowMs: NOW + 60_000 });
    assert.deepEqual(again, { slug: 'cave-shiny', phase: 'buff' });
    assert.equal(tracker.shinyBuffReturnSlug, 'escolhida');
});

test('buff de shiny: buff acabou e o usuario ja estava em outra hunt, nao e puxado de volta', () => {
    const tracker = {};
    evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW });
    evaluateShinyBuffHunt({ state: withLure('cave-shiny', NOW + 600_000), config, tracker, nowMs: NOW + 5_000 });
    assert.equal(evaluateShinyBuffHunt({ state: stateAt('escolhida'), config, tracker, nowMs: NOW + 700_000 }), null);
    assert.equal(tracker.shinyBuffReturnSlug, null);
});

test('buff de shiny: trocar a hunt de shiny no meio do buff nao perde a hunt de volta', () => {
    const tracker = {};
    evaluateShinyBuffHunt({ state: withLure('normal', NOW + 600_000), config, tracker, nowMs: NOW });
    evaluateShinyBuffHunt({ state: withLure('cave-shiny', NOW + 600_000), config, tracker, nowMs: NOW + 5_000 });
    const next = { ...config, shinyBuffHuntSlug: 'outra-shiny' };
    assert.deepEqual(evaluateShinyBuffHunt({ state: withLure('cave-shiny', NOW + 600_000), config: next, tracker, nowMs: NOW + 60_000 }),
        { slug: 'outra-shiny', phase: 'buff' });
    assert.equal(tracker.shinyBuffReturnSlug, 'normal');
});
