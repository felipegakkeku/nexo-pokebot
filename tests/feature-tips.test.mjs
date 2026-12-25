// Dicas de recursos desligados: cada uma aparece só quando os dados sustentam, e dado ausente nunca vira dica.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { FEATURE_TIPS_MAX, buildFeatureTips } from '../src/headless/feature-tips.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const NOW = Date.UTC(2026, 11, 23, 15, 0, 0);
const H = 3_600_000;

const team = [{ id: 1, level: 300, slot: 0 }, { id: 2, level: 50, slot: 1 }];
const lives = (over = {}) => ({ enabled: true, hasTwitchToken: false, hasKickToken: false, channels: [], ...over });
const live = (platform) => ({ platform, channel: 'x', live: true, liveKnown: true });
const raid = (over = {}) => ({ eu: { inscrito: true, equipeIds: [] }, edicao: { inscricoesDe: NOW - H, equipeAte: NOW + H }, ...over });
const listing = (over = {}) => ({ id: 9, preco: 1_000_000, expiraEm: NOW + 2 * H, ...over });

// id: [contexto em que aparece, [contextos em que não aparece...], contexto com o dado ausente]
const restockOff = { restockEnabled: false, targetPotions: 40, targetBalls: 100, minGoldReserve: 50_000 };
const CASES = {
    'potion-restock': [
        { config: restockOff, state: { gold: 1e6, items: { 200: 10 } }, stats: { heals: 60 }, hours: 1 },
        [
            { config: { ...restockOff, restockEnabled: true }, state: { gold: 1e6, items: { 200: 10 } }, stats: { heals: 60 }, hours: 1 },
            { config: restockOff, state: { gold: 1e6, items: { 200: 500 } }, stats: { heals: 60 }, hours: 1 },
            { config: restockOff, state: { gold: 40_000, items: { 200: 10 } }, stats: { heals: 60 }, hours: 1 },
            { config: { ...restockOff, targetPotions: 0 }, state: { gold: 1e6, items: { 200: 10 } }, stats: { heals: 60 }, hours: 1 },
            { config: restockOff, state: { gold: 1e6, items: { 200: 1 } }, stats: { heals: 6 }, hours: 0.05 },
        ],
        { config: restockOff, state: { gold: 1e6 }, stats: { heals: 60 }, hours: 1 },
    ],
    'raid-team': [
        { config: { autoRaidTeam: false }, raid: raid() },
        [
            { config: { autoRaidTeam: true }, raid: raid() },
            { config: { autoRaidTeam: false }, raid: raid({ eu: { inscrito: true, equipeIds: [1] } }) },
            { config: { autoRaidTeam: false }, raid: raid({ edicao: { inscricoesDe: NOW - 2 * H, equipeAte: NOW - H } }) },
        ],
        { config: { autoRaidTeam: false }, raid: raid({ edicao: null }) },
    ],
    'ball-restock': [
        { config: restockOff, state: { gold: 1e6, balls: { 1: 30 } }, stats: { ballsThrown: 200 }, hours: 1 },
        [
            { config: restockOff, state: { gold: 1e6, balls: { 1: 900 } }, stats: { ballsThrown: 200 }, hours: 1 },
            { config: { ...restockOff, targetBalls: 0 }, state: { gold: 1e6, balls: { 1: 30 } }, stats: { ballsThrown: 200 }, hours: 1 },
        ],
        { config: restockOff, state: { gold: 1e6 }, stats: { ballsThrown: 200 }, hours: 1 },
    ],
    'listings-renew': [
        { config: { autoExtendListings: false, autoExtendMaxFeePct: 10 }, state: { gold: 1e6 }, listings: [listing()], dailyFee: 500 },
        [
            { config: { autoExtendListings: true, autoExtendMaxFeePct: 10 }, state: { gold: 1e6 }, listings: [listing()], dailyFee: 500 },
            { config: { autoExtendListings: false, autoExtendMaxFeePct: 10 }, state: { gold: 1e6 }, listings: [listing({ expiraEm: NOW + 48 * H })], dailyFee: 500 },
            { config: { autoExtendListings: false, autoExtendMaxFeePct: 10 }, state: { gold: 1e6 }, listings: [listing({ preco: 100 })], dailyFee: 500 },
            { config: { autoExtendListings: false, autoExtendMaxFeePct: 10 }, state: { gold: 100 }, listings: [listing()], dailyFee: 500 },
        ],
        { config: { autoExtendListings: false, autoExtendMaxFeePct: 10 }, state: { gold: 1e6 }, listings: [listing({ expiraEm: undefined })], dailyFee: 500 },
    ],
    'tower-daily': [
        { config: { autoTowerEnabled: false }, state: { items: { 70000: 50 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: false } },
        [
            { config: { autoTowerEnabled: true }, state: { items: { 70000: 50 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: false } },
            { config: { autoTowerEnabled: false }, state: { items: { 70000: 50 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: true } },
            { config: { autoTowerEnabled: false }, state: { items: { 70000: 0 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: false } },
            { config: { autoTowerEnabled: false, autoTowerReserveTokens: 50 }, state: { items: { 70000: 50 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: false } },
            { config: { autoTowerEnabled: false, autoRaidEnroll: true }, state: { items: { 70000: 1 }, pokemons: team, level: 300 }, tower: { ligada: true, ativa: false, usadaHoje: false } },
        ],
        { config: { autoTowerEnabled: false }, state: { items: { 70000: 50 }, pokemons: team, level: 300 }, tower: null },
    ],
    'live-login-twitch': [
        { lives: lives({ channels: [live('twitch')] }) },
        [
            { lives: lives({ hasTwitchToken: true, channels: [live('twitch')] }) },
            { lives: lives({ enabled: false, channels: [live('twitch')] }) },
            { lives: lives({ channels: [{ ...live('twitch'), live: false }] }) },
            { config: { liveWatchTwitch: false }, lives: lives({ channels: [live('twitch')] }) },
        ],
        { lives: lives({ channels: [{ ...live('twitch'), liveKnown: false }] }) },
    ],
    'live-login-kick': [
        { lives: lives({ channels: [live('kick')] }) },
        [
            { lives: lives({ hasKickToken: true, channels: [live('kick')] }) },
            { config: { liveWatchKick: false }, lives: lives({ channels: [live('kick')] }) },
        ],
        { lives: null },
    ],
    'live-enable': [
        { lives: lives({ enabled: false, hasKickToken: true }) },
        [{ lives: lives({ enabled: true, hasKickToken: true }) }, { lives: lives({ enabled: false }) }],
        { lives: {} },
    ],
    'best-gear': [
        { config: { autoOptimizeGear: false }, state: { casa: { lista: [{ id: 5, rar: 'rara', emUso: false }] } } },
        [
            { config: { autoOptimizeGear: true }, state: { casa: { lista: [{ id: 5, rar: 'rara', emUso: false }] } } },
            { config: { autoOptimizeGear: false }, state: { casa: { lista: [{ id: 5, rar: 'rara', emUso: true }] } } },
        ],
        { config: { autoOptimizeGear: false }, state: {} },
    ],
    incubator: [
        { config: { incubatorEnabled: false }, state: { chocadeira: { total: 1, ovos: [] }, items: { 70091: 2 } } },
        [
            { config: { incubatorEnabled: true }, state: { chocadeira: { total: 1, ovos: [] }, items: { 70091: 2 } } },
            { config: { incubatorEnabled: false }, state: { chocadeira: { total: 1, ovos: [{ slot: 0 }] }, items: { 70091: 2 } } },
            { config: { incubatorEnabled: false }, state: { chocadeira: { total: 1, ovos: [] }, items: {} } },
        ],
        { config: { incubatorEnabled: false }, state: { items: { 70091: 2 } } },
    ],
    'shiny-egg-craft': [
        { config: { autoCraftShinyEgg: false }, state: { items: { 70017: 10 } } },
        [{ config: { autoCraftShinyEgg: true }, state: { items: { 70017: 10 } } }, { config: { autoCraftShinyEgg: false }, state: { items: { 70017: 9 } } }],
        { config: { autoCraftShinyEgg: false }, state: {} },
    ],
    'prey-daily': [
        { config: { preyEnabled: false }, state: { automation: { prey: { dia: '2020-01-01', cartelas: [{ pk: 1 }] } } } },
        [
            { config: { preyEnabled: true }, state: { automation: { prey: { dia: '2020-01-01', cartelas: [] } } } },
            { config: { preyEnabled: false }, state: { automation: { prey: { dia: '2026-12-23', cartelas: [{ pk: 1 }] } } } },
        ],
        { config: { preyEnabled: false }, state: { automation: {} } },
    ],
    'exp-share': [
        { config: { trainerEnabled: false }, state: { items: { 70050: 1 }, pokemons: team } },
        [
            { config: { trainerEnabled: true }, state: { items: { 70050: 1 }, pokemons: team } },
            { config: { trainerEnabled: false }, state: { items: { 70050: 0 }, pokemons: team } },
        ],
        { config: { trainerEnabled: false }, state: { pokemons: team } },
    ],
    'outland-tier': [
        { config: { autoOutlandTier: false }, outland: { current: 101, suggested: 103 } },
        [
            { config: { autoOutlandTier: true }, outland: { current: 101, suggested: 103 } },
            { config: { autoOutlandTier: false }, outland: { current: 103, suggested: 103 } },
        ],
        { config: { autoOutlandTier: false }, outland: { current: null, suggested: 103 } },
    ],
};
const ids = (ctx) => buildFeatureTips({ now: NOW, online: true, config: {}, state: {}, stats: {}, hours: 0, ...ctx }).map((t) => t.id);

for (const [id, [on, off, missing]] of Object.entries(CASES)) {
    test(`dica ${id}: aparece quando ajuda, some quando nao ajuda e com dado ausente`, () => {
        assert.deepEqual(ids(on), [id]);
        off.forEach((ctx, i) => assert.ok(!ids(ctx).includes(id), `caso ${i} nao devia sugerir`));
        assert.ok(!ids(missing).includes(id), 'dado ausente virou dica');
        assert.deepEqual(ids({ ...on, online: false }), []);
        assert.deepEqual(ids({ ...on, config: { ...on.config, economyPingOnly: true } }), []);
    });
}

// Junta todos os cenários que aparecem: serve para o limite, a ordem, os alvos e a tradução.
const allTips = Object.values(CASES).flatMap(([on]) => buildFeatureTips({ now: NOW, online: true, config: {}, state: {}, stats: {}, hours: 0, ...on }));

test('dicas: no maximo 5, da mais util para a menos util, uma por controle', () => {
    const merged = { config: {}, state: {}, stats: {} };
    for (const [on] of Object.values(CASES)) {
        for (const [k, v] of Object.entries(on)) {
            if (k === 'state') {
                merged.state = { ...merged.state, ...v, items: { ...merged.state.items, ...v.items } };
            } else if (k === 'config' || k === 'stats') merged[k] = { ...merged[k], ...v };
            else merged[k] = v;
        }
    }
    const out = ids({ ...merged, hours: 1 });
    assert.equal(out.length, FEATURE_TIPS_MAX);
    assert.deepEqual(out, ['potion-restock', 'raid-team', 'listings-renew', 'tower-daily', 'live-enable']);
});

test('dicas: formato, alvo existente na tela e traducao em ingles', () => {
    const html = read('src/electron/renderer.html');
    const dom = new JSDOM(`<!doctype html><html><body><script>${read('src/electron/i18n.js')}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const t = dom.window.nexoI18n;
    t.setLang('en');
    assert.equal(allTips.length, Object.keys(CASES).length);
    for (const tip of allTips) {
        assert.deepEqual(Object.keys(tip).sort(), ['cost', 'id', 'target', 'text', 'title']);
        assert.ok(html.includes(`id="${tip.target}"`), `${tip.target} nao existe na tela`);
        assert.ok(['', 'gold', 'gemas', 'orbs'].includes(tip.cost));
        for (const txt of [tip.title, tip.text]) {
            assert.notEqual(t.t(txt), txt, `sem traducao: ${txt}`);
            assert.ok(!/[—–]/.test(txt + t.t(txt)));
        }
    }
    dom.window.close();
});

test('dicas no snapshot: mesma lista por 60 s, refeita ao mudar a configuracao, vazia fora do ar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-tips-'));
    let now = NOW;
    const controller = createHeadlessController({
        cwd: dir, token: 'tok-teste', nick: 'Dicas', nowFn: () => now,
        disableHeadlessHuntGuide: true, disableAdvisor: true,
        fetch: async () => { throw new Error('sem rede no teste'); },
        wsFactory: () => { throw new Error('nao esperado'); },
    });
    try {
        const tips = (opts = {}) => controller.getSnapshot({ includeHunts: false, ...opts }).featureTips;
        assert.deepEqual(tips(), []);
        controller.updateConfig({ incubatorEnabled: false, autoCraftShinyEgg: false });
        const hooks = controller.attachExternalBridge({ send: () => true, close: () => {}, isReady: () => true }, { waitForWelcome: true });
        const estado = { cheio: true, nick: 'Dicas', level: 20, gold: 0, pokemons: [], items: { 70017: 12 } };
        hooks.onFrame(JSON.stringify({ t: 'welcome', estado }));
        const first = tips();
        assert.deepEqual(first.map((t) => t.id), ['shiny-egg-craft']);
        now += 30_000;
        assert.equal(tips({ lite: true }), first, 'bandeja e Hub usam a mesma lista');
        now += 40_000;
        assert.equal(tips(), first, 'recalculo com resultado igual mantem a referencia');
        controller.updateConfig({ autoCraftShinyEgg: true });
        assert.deepEqual(tips(), [], 'ligar o recurso tira a dica na hora');
        controller.updateConfig({ autoCraftShinyEgg: false });
        assert.equal(tips().length, 1);
        controller.pause();
        assert.deepEqual(tips(), []);
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('dado do jogo em formato inesperado nunca derruba o snapshot', () => {
    const boom = new Proxy({}, { get() { throw new TypeError('formato inesperado'); } });
    const config = { restockEnabled: false, autoOptimizeGear: false, incubatorEnabled: false, preyEnabled: false, autoExtendListings: false, autoTowerEnabled: false, autoRaidTeam: false };
    for (const bad of [boom, 1, 'x', [], [null], { pokemons: 5, items: 7, automation: { prey: 3 } }]) {
        assert.doesNotThrow(() => buildFeatureTips({ now: 1, online: true, config, state: bad, raid: bad, tower: bad, lives: bad, outland: bad, listings: [null, 3, bad], stats: bad, hours: 1 }));
    }
});
