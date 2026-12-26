import test from 'node:test';
import assert from 'node:assert/strict';
import { keepTwitchWatching, liveRewards, stepTwitchChannel } from '../src/modules/live-rewards.js';

const MIN = 60_000;

function setup(t, { channels = ['a'], live = () => true } = {}) {
    liveRewards.dispose();
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 26, 15) });
    const pings = [];
    const gql = [];
    const watched = [];
    const ctx = {
        CONFIG: { live: { enabled: true, watchTwitch: true, twitchToken: 'tok' } },
        state: {
            running: true, liveGameData: null, liveStatus: { twitch: {}, kick: {} }, stats: {},
            liveIncome: { watching: (_p, ch) => watched.push(ch), balance() {}, prices() {}, chest() {}, redeem() {} },
        },
        net: {
            fetch: async (url, opts = {}) => {
                if (url === 'https://gql.twitch.tv/gql') {
                    const p = JSON.parse(opts.body);
                    gql.push(p.operationName || p.variables.login);
                    if (p.operationName) return { ok: true, status: 200, json: async () => ({ data: {} }) };
                    const { login } = p.variables;
                    return { ok: true, status: 200, json: async () => ({ data: { currentUser: { id: 'u' }, user: {
                        id: `id-${login}`, stream: live(login) ? { id: 'br', game: null } : null,
                        channel: { self: { communityPoints: { balance: 10 } }, communityPointsSettings: { customRewards: [] } },
                    } } }) };
                }
                if (opts.method === 'POST') { pings.push(Date.now()); return { ok: true, status: 204, text: async () => '' }; }
                if (url.startsWith('https://www.twitch.tv/')) return { ok: true, status: 200, text: async () => '"spade_url":"https://spade.twitch.test/x"' };
                return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
            },
        },
    };
    t.after(() => liveRewards.dispose(ctx));
    const visit = async () => { for (const ch of channels) await stepTwitchChannel(ctx, ch, { token: ctx.CONFIG.live.twitchToken }); };
    return { ctx, pings, gql, watched, visit, wait: (ms) => t.mock.timers.tick(ms) };
}

test('lives: com a volta lenta, cada live da Twitch segue recebendo o sinal por minuto, sem consulta extra', async (t) => {
    const channels = Array.from({ length: 12 }, (_, i) => `c${i}`);
    const s = setup(t, { channels });
    await s.visit();
    const queries = s.gql.length;
    // Volta de ~220 s: a tela dá um passo a cada 55 s e nenhuma visita nova acontece no meio
    for (let i = 0; i < 3; i += 1) {
        s.wait(55_000);
        await keepTwitchWatching(s.ctx);
    }
    assert.equal(s.pings.length, 12 * 4);
    assert.equal(s.watched.filter((c) => c === 'c7').length, 4);
    assert.equal(s.gql.length, queries, 'o sinal não passa pela fila de consultas da Twitch');
});

test('lives: o sinal nunca sai duas vezes no mesmo minuto', async (t) => {
    const s = setup(t);
    await s.visit();
    s.wait(20_000);
    await keepTwitchWatching(s.ctx);
    await s.visit();
    assert.equal(s.pings.length, 1);
    s.wait(40_000);
    await Promise.all([keepTwitchWatching(s.ctx), keepTwitchWatching(s.ctx), s.visit()]);
    assert.equal(s.pings.length, 2);
});

test('lives: o sinal para quando a live acaba, sai da lista, a conta troca ou a pessoa desliga', async (t) => {
    let on = true;
    const s = setup(t, { live: () => on });
    const after = async (change) => {
        on = true;
        s.ctx.CONFIG.live.twitchToken = 'tok';
        s.ctx.CONFIG.live.watchTwitch = true;
        s.wait(MIN);
        await s.visit();
        const before = s.pings.length;
        await change();
        s.wait(MIN);
        await keepTwitchWatching(s.ctx);
        return s.pings.length - before;
    };
    assert.equal(await after(() => {}), 1);
    assert.equal(await after(async () => { on = false; await s.visit(); }), 0);
    assert.equal(await after(() => { delete s.ctx.state.liveStatus.twitch.a; }), 0);
    assert.equal(await after(() => { s.ctx.CONFIG.live.twitchToken = 'outro'; }), 0);
    assert.equal(await after(() => { s.ctx.CONFIG.live.watchTwitch = false; }), 0);
    assert.equal(await after(() => { s.wait(11 * MIN); }), 0);
});
