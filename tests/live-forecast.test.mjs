import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { forecastBuffs, createForecastReader } from '../src/headless/live-forecast.mjs';
import { createLiveIncome } from '../src/headless/live-income.mjs';

const packs = (perHour) => [1, 3, 5, 10].map((hours) => ({ hours, cost: hours * perHour }));
const KICK = { xp: packs(200), captura: packs(500), shiny: packs(1000) };
const TWITCH = { xp: packs(300), captura: packs(500), shiny: packs(1000) };
const base = { smartBalance: true, targetHours: 24, guardThresholdMin: 30 };
const platform = (kinds, prices, perHour, extra = {}) => ({
    kinds, perHour, measuredMin: 2000, livePct: 1, remaining: { xp: 0, captura: 0, shiny: 0 },
    channels: [
        { channel: 'aberta', balance: 100, perHour: 100, earning: true, prices },
        { channel: 'fechada', balance: 300, perHour: null, earning: false, prices },
    ],
    ...extra,
});

test('Kick com XP e captura passa da renda: avisa e diz o que cobre', () => {
    const run = (buffPriority) => forecastBuffs({ liveConfig: { ...base, buffPriority }, platforms: { kick: platform(['xp', 'captura'], KICK, 240) } }).kick;
    const capturaFirst = run(['shiny', 'captura', 'xp']);
    assert.deepEqual(capturaFirst.rows.map((r) => [r.kind, Math.round(r.hoursPerDay * 10) / 10]), [['captura', 11.5], ['xp', 0]]);
    assert.deepEqual([capturaFirst.warning.needed, capturaFirst.warning.kind, capturaFirst.warning.without], [700, 'captura', ['xp']]);
    assert.deepEqual(capturaFirst.warning.hint, { type: 'order', kind: 'xp' });
    // Faltam 400 pontos na live aberta a 240 por hora; o canal fechado não anda
    assert.deepEqual([capturaFirst.rows[0].nextInMin, capturaFirst.rows[0].channel], [100, 'aberta']);
    const xpFirst = run(['xp', 'captura', 'shiny']);
    assert.deepEqual(xpFirst.rows.map((r) => [r.kind, Math.round(r.hoursPerDay * 10) / 10]), [['xp', 24], ['captura', 1.9]]);
    assert.deepEqual([xpFirst.rows[0].nextInMin, xpFirst.rows[0].channel], [0, 'fechada']);
    assert.equal(xpFirst.warning.hint, null);
});

test('Twitch com captura e shiny: captura o dia todo e o resto da renda vira shiny', () => {
    const run = (perHour) => forecastBuffs({ liveConfig: { ...base, buffPriority: ['captura', 'shiny', 'xp'] }, platforms: { twitch: platform(['captura', 'shiny'], TWITCH, perHour, { remaining: { captura: 24 * 60, shiny: 0 } }) } }).twitch;
    const f = run(900);
    assert.deepEqual(f.rows.map((r) => [r.kind, Math.round(r.hoursPerDay * 10) / 10]), [['captura', 24], ['shiny', 9.6]]);
    assert.deepEqual([f.warning.kind, f.warning.without], ['shiny', []]);
    assert.equal(run(1600).warning, null);
    // Live fechada parte do dia: a renda do dia cai junto
    const half = forecastBuffs({ liveConfig: { ...base }, platforms: { twitch: platform(['captura'], TWITCH, 900, { livePct: 0.5 }) } }).twitch;
    assert.equal(Math.round(half.rows[0].hoursPerDay * 10) / 10, 21.6);
});

test('sugere a outra plataforma só quando sai mais barato e cabe lá', () => {
    const run = (kickIncome) => forecastBuffs({
        liveConfig: { ...base, buffPriority: ['shiny', 'captura', 'xp'] },
        platforms: { twitch: platform(['xp', 'shiny'], TWITCH, 900), kick: platform(['xp'], KICK, kickIncome) },
    });
    assert.deepEqual(run(240).twitch.warning.hint, { type: 'cheaper', kind: 'xp', platform: 'kick' });
    assert.equal(run(240).kick.warning, null);
    assert.deepEqual(run(100).twitch.warning.hint, { type: 'order', kind: 'xp' });
});

test('sem um dia medido ou sem preço não aparece número', () => {
    const f = forecastBuffs({ liveConfig: base, platforms: {
        twitch: platform(['shiny'], TWITCH, 900, { measuredMin: 1439 }),
        kick: platform(['xp'], null, 240),
    } });
    assert.deepEqual([f.twitch.status, f.twitch.rows, f.twitch.warning], ['measuring', [], null]);
    assert.deepEqual([f.kick.status, f.kick.rows, f.kick.warning], ['no-price', [], null]);
    assert.deepEqual(forecastBuffs({ platforms: { kick: platform([], KICK, 240) } }), { twitch: null, kick: null });
    const noStatus = forecastBuffs({ liveConfig: base, platforms: { kick: platform(['xp'], KICK, 240, { remaining: null }) } }).kick.rows[0];
    assert.deepEqual([noStatus.nextInMin, noStatus.wait, noStatus.hoursPerDay], [null, 'no-status', 24]);
});

test('o leitor usa a medição da conta e guarda o resultado por 30 s', () => {
    const clock = { t: new Date(2026, 11, 26, 9, 0).getTime() };
    const income = createLiveIncome({ now: () => clock.t });
    income.prices('kick', 'a', KICK);
    income.balance('kick', 'a', 0);
    for (let i = 0; i <= 25 * 60; i++) {
        income.watching('kick', 'a');
        income.buffs('kick', {});
        if (i % 60 === 0) income.balance('kick', 'a', i * 4);
        clock.t += 60_000;
    }
    let reads = 0;
    const read = createForecastReader(income, () => clock.t);
    const view = {
        liveConfig: { ...base, watchKick: true, hasKickToken: true, kickRewards: ['xp', 'captura'], twitchRewards: ['shiny'] },
        tier: 'smart', active: true, channelRewards: {},
        channels: [{ key: 'kick:a', platform: 'kick', channel: 'a', balance: 50, effectiveKinds: ['xp', 'captura'] }],
        remaining: () => { reads += 1; return { xp: 0, captura: 0, shiny: 0 }; },
    };
    const f = read(view);
    assert.deepEqual([f.twitch, f.kick.status, f.kick.warning.kind], [null, 'ok', 'captura']);
    assert.equal(f.kick.rows[0].channel, 'a');
    assert.equal(read(view), f);
    clock.t += 31_000;
    assert.notEqual(read(view), f);
    assert.equal(reads, 2);
    assert.equal(read({ ...view, active: false }), null);
});

test('os textos da previsão saem inteiros em inglês', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    for (const [pt, en] of [
        ['Shiny: próxima em cerca de 2 h · cerca de 9 h por dia', 'Shiny: next in about 2 h · about 9 h a day'],
        ['Captura: próxima a qualquer momento · dá para o dia todo', 'Catch: next at any moment · enough for the whole day'],
        ['Captura: cerca de 1,5 h por dia', 'Catch: about 1.5 h a day'],
        ['XP: sem sobra de pontos', 'XP: no points left over'],
        ['Shiny: próxima quando abrir live · cerca de 30 min por dia', 'Shiny: next when a stream opens · about 30 min a day'],
        ['A renda da Kick cobre só cerca de 11 h por dia de Captura e não sobra para XP.', 'Kick income covers only about 11 h a day of Catch, with nothing left for XP.'],
        ['A renda da Twitch cobre o dia todo de Captura e não sobra para XP e Shiny.', 'Twitch income covers the whole day of Catch, with nothing left for XP and Shiny.'],
        ['XP sai mais barato na Kick.', 'XP is cheaper on Kick.'],
        ['Captura cabe o dia todo se vier primeiro na ordem.', 'Catch fits the whole day if it comes first in the order.'],
        ['Previsão dos buffs: ainda medindo (12h30 de 24h)', 'Buff forecast: still measuring (12h30 of 24h)'],
        ['Assistir 9.410 · caixinhas 14.500 · bônus 11.400\ngasto 33.500 · 37h13 de live', 'Watching 9.410 · chests 14.500 · bonuses 11.400\nspent 33.500 · 37h13 of streams'],
    ]) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});
