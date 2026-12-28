import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { createLiveIncome } from '../src/headless/live-income.mjs';
import { stepTwitchChannel, stepKickChannel, listRewardPackages, resetLiveRateLimits } from '../src/modules/live-rewards.js';

const MIN = 60_000;
const START = new Date(2026, 11, 26, 9, 0).getTime();

function setup(options = {}) {
    const clock = { t: START };
    const income = createLiveIncome({ now: () => clock.t, ...options });
    /** Assiste por N minutos, com um sinal por minuto. */
    const watch = (minutes, channels = ['a'], platform = 'twitch') => {
        for (let i = 0; i < minutes; i++) {
            clock.t += MIN;
            for (const ch of channels) income.watching(platform, ch);
        }
    };
    return { clock, income, watch };
}

test('separa o que veio de assistir do que veio de caixinha e calcula por hora', () => {
    const { income, watch } = setup();
    income.watching('twitch', 'a');
    income.balance('twitch', 'A', 1000);
    watch(30);
    income.balance('twitch', 'a', 1060);
    income.chest('twitch', 'a', 50);
    watch(30);
    income.balance('twitch', 'a', 1170);
    const s = income.summary();
    assert.deepEqual([s.twitch.watch, s.twitch.chest, s.twitch.chests, s.twitch.onMin, s.twitch.perHour], [120, 50, 1, 60, 170]);
    assert.equal(s.channels['twitch:a'].perHour, 170);
});

test('antes de uma hora medida não mostra média', () => {
    const { income, watch } = setup();
    income.watching('twitch', 'a');
    income.balance('twitch', 'a', 0);
    watch(59);
    income.balance('twitch', 'a', 300);
    assert.equal(income.summary().twitch.perHour, null);
});

test('compra não vira ganho nem perda, mesmo com saldo antigo chegando depois', () => {
    const { income, clock, watch } = setup();
    income.watching('twitch', 'a');
    income.balance('twitch', 'a', 5000);
    watch(2);
    const askedBefore = clock.t;
    clock.t += 1000;
    income.redeem('twitch', 'a', 3000);
    income.balance('twitch', 'a', 5000, askedBefore);
    clock.t += 5000;
    income.balance('twitch', 'a', 5000);
    watch(1);
    income.balance('twitch', 'a', 2010);
    const s = income.summary().twitch;
    assert.deepEqual([s.spent, s.buys, s.watch, s.other], [3000, 1, 10, 0]);
});

test('ponto que entra sem o Nexo assistir fica separado de assistir', () => {
    const { income, clock } = setup();
    income.balance('twitch', 'a', 100);
    clock.t += 30 * MIN;
    income.balance('twitch', 'a', 400);
    assert.deepEqual([income.summary().twitch.watch, income.summary().twitch.other], [0, 300]);
});

test('ponto que entrou com a live fechada não vira assistir quando ela reabre', () => {
    for (const platform of ['twitch', 'kick']) {
        const { income, clock, watch } = setup();
        income.watching(platform, 'a');
        income.balance(platform, 'a', 100);
        watch(5, ['a'], platform);
        income.balance(platform, 'a', 110);
        clock.t += 10 * 60 * MIN;
        // Na Kick o sinal de assistindo chega antes da leitura do saldo; na Twitch, depois.
        if (platform === 'kick') income.watching(platform, 'a');
        income.balance(platform, 'a', 900);
        watch(5, ['a'], platform);
        income.balance(platform, 'a', 920);
        const s = income.summary()[platform];
        assert.deepEqual([platform, s.watch, s.other], [platform, 30, 790]);
    }
});

test('bônus de sequência da Twitch não conta como ritmo de assistir', () => {
    const { income, watch } = setup();
    for (const p of ['twitch', 'kick']) { income.watching(p, 'a'); income.balance(p, 'a', 1000); }
    watch(5);
    income.balance('twitch', 'a', 1460);
    watch(5, ['a'], 'kick');
    income.balance('kick', 'a', 1460);
    const s = income.summary();
    assert.deepEqual([s.twitch.watch, s.twitch.other, s.kick.watch], [10, 450, 460]);
    // Leitura rara com ganho grande, mas possível só assistindo: continua sendo assistir
    watch(120);
    income.balance('twitch', 'a', 1460 + 330);
    const total = income.summary().twitch;
    assert.equal(total.watch, 340);
    // A renda por hora mostrada inclui o bônus
    assert.equal(total.perHour, Math.round(790 / (total.onMin / 60)));
});

test('caixinha clicada no chat é descontada da leitura anterior ou da seguinte', () => {
    const { income, watch } = setup();
    income.watching('twitch', 'a');
    income.balance('twitch', 'a', 100);
    watch(5);
    income.chestSeen('twitch', 'a');
    watch(1);
    income.balance('twitch', 'a', 160);
    assert.deepEqual([income.summary().twitch.watch, income.summary().twitch.chest], [10, 50]);
    watch(1);
    income.balance('twitch', 'a', 220);
    income.chestSeen('twitch', 'a');
    assert.deepEqual([income.summary().twitch.watch, income.summary().twitch.chest, income.summary().twitch.chests], [20, 100, 2]);
});

test('buraco sem sinal não conta como tempo assistido e trocar de conta zera a referência', () => {
    const { income, clock, watch } = setup();
    income.watching('twitch', 'a');
    watch(10);
    clock.t += 3 * 60 * MIN;
    income.watching('twitch', 'a');
    assert.equal(income.summary().twitch.onMin, 10);
    income.balance('twitch', 'a', 100);
    income.forget('twitch');
    income.balance('twitch', 'a', 90_000);
    assert.equal(income.summary().twitch.watch, 0);
});

test('compara o rendimento por quantidade de lives abertas', () => {
    const { income, watch } = setup();
    income.watching('twitch', 'a');
    income.balance('twitch', 'a', 0);
    watch(70, ['a']);
    income.balance('twitch', 'a', 350);
    watch(80, ['a', 'b']);
    income.balance('twitch', 'a', 1150);
    const { byOpen } = income.summary().twitch;
    assert.deepEqual(byOpen.map((o) => o.open), [1, 2]);
    assert.ok(byOpen[1].perHour > byOpen[0].perHour);
});

test('mede por quanto tempo cada buff ficou ativo', () => {
    const { income, clock } = setup();
    for (let i = 0; i <= 120; i++) {
        income.buffs('twitch', { shiny: 0, captura: i <= 60 ? 30 : 0, xp: 90 });
        clock.t += MIN;
    }
    assert.deepEqual(income.summary().twitch.activePct, { shiny: 0, captura: 50, xp: 100 });
});

test('grava, lê de volta e guarda só 14 dias; arquivo estragado não derruba', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-income-'));
    const filePath = join(dir, 'x.json');
    try {
        const { income, clock, watch } = setup({ filePath });
        for (let d = 0; d < 20; d++) {
            income.watching('twitch', 'a');
            watch(2);
            clock.t += 24 * 60 * MIN;
        }
        income.prices('twitch', 'a', { shiny: [{ hours: 1, cost: 500 }] });
        income.flush();
        assert.equal(Object.keys(JSON.parse(readFileSync(filePath, 'utf8')).days).length, 14);
        const again = createLiveIncome({ filePath, now: () => clock.t }).summary();
        assert.equal(again.twitch.onMin, 28);
        assert.deepEqual(again.channels['twitch:a'].prices, { shiny: [{ hours: 1, cost: 500 }] });
        writeFileSync(filePath, '{quebrado');
        assert.equal(createLiveIncome({ filePath }).summary().since, null);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('guarda as últimas 100 compras com o buff e lê arquivo antigo sem histórico', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-income-'));
    const filePath = join(dir, 'x.json');
    try {
        writeFileSync(filePath, JSON.stringify({ version: 1, days: { '2026-12-25': { channels: { 'kick:a': { watch: 5 } } } }, prices: {} }));
        const { income, clock } = setup({ filePath });
        assert.deepEqual([income.history(), income.summary().kick.watch], [[], 5]);
        income.redeem('kick', 'A', 50);
        for (let i = 1; i <= 105; i++) {
            clock.t += MIN;
            income.redeem('kick', 'A', 200 + i, { kind: 'xp', minutes: 60 });
        }
        income.flush();
        const again = createLiveIncome({ filePath, now: () => clock.t }).history();
        assert.equal(again.length, 100);
        assert.deepEqual(again.at(-1), { at: clock.t, platform: 'kick', channel: 'a', kind: 'xp', minutes: 60, cost: 305 });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('o ciclo da Twitch e o da Kick alimentam a medição sem fazer compra', async () => {
    resetLiveRateLimits();
    const calls = [];
    const income = Object.fromEntries(['balance', 'prices', 'chest', 'watching', 'redeem'].map((n) => [n, (...a) => calls.push([n, ...a.slice(0, 3)])]));
    const json = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
    const bodies = [];
    const ctx = {
        CONFIG: { live: { watchTwitch: false, watchKick: false, autoClaimChest: true, autoRedeem: false, rewardType: 'shiny' } },
        state: { running: true, stats: {}, liveStatus: { twitch: {}, kick: {} }, liveGameData: {}, liveIncome: income },
        net: {
            paceMs: { twitch: 0, kick: 0 },
            fetch: async (url, opts) => {
                bodies.push(String(opts?.body || url));
                if (/claimCommunityPoints/.test(opts?.body)) return json({ data: { claimCommunityPoints: { claim: { id: 'c1' } } } });
                if (/gql/.test(url)) {
                    return json({ data: { currentUser: { id: '1' }, user: { id: '2', stream: { id: '3' }, channel: {
                        self: { communityPoints: { balance: 700, availableClaim: { id: 'c1' } } },
                        communityPointsSettings: { customRewards: [{ id: 'r', title: 'Shiny 3h', prompt: 'PokeIdle', cost: 900, isEnabled: true }] },
                    } } } });
                }
                if (/\/points$/.test(url)) return json({ data: { points: 40 } });
                if (/\/rewards/.test(url)) return json({ data: [{ id: 'k', title: 'Captura (1h)', description: 'PokeIdle', cost: 300, is_enabled: true }] });
                return json({ id: 9, livestream: null });
            },
        },
    };
    await stepTwitchChannel(ctx, 'canal', { token: 't' });
    await stepKickChannel(ctx, 'canal', { token: 't', force: true });
    assert.deepEqual(calls, [
        ['balance', 'twitch', 'canal', 700],
        ['prices', 'twitch', 'canal', { shiny: [{ hours: 3, cost: 900 }] }],
        ['chest', 'twitch', 'canal', 50],
        ['balance', 'kick', 'canal', 40],
        ['prices', 'kick', 'canal', { captura: [{ hours: 1, cost: 300 }] }],
    ]);
    assert.ok(!bodies.some((b) => /redeemCommunityPoints|\/redeem/.test(b)));
    assert.deepEqual(listRewardPackages(null), {});
});

test('os textos do rendimento saem inteiros em inglês', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    for (const [pt, en] of [
        ['364 pts por hora', '364 pts per hour'],
        ['medindo há 42 min', 'measuring for 42 min'],
        ['Assistir 4.210 · caixinhas 2.650 · gasto 6.000 · 18h50 de live', 'Watching 4.210 · chests 2.650 · spent 6.000 · 18h50 of streams'],
        ['Buffs ativos: Shiny 8% · Captura 91% · XP 97%', 'Buffs active: Shiny 8% · Catch 91% · XP 97%'],
        ['Só de assistir: 4 abertas 180/h · 9 abertas 236/h', 'Watching only: 4 open 180/h · 9 open 236/h'],
        ['Assistir 9 · caixinhas 6 · 14h00 de live\nPacotes de Captura: 1h por 500, 3h por 1.400', 'Watching 9 · chests 6 · 14h00 of streams\nCatch packs: 1h for 500, 3h for 1.400'],
    ]) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});
