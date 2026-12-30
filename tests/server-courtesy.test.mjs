// Cortesia com o servidor: retomada escalonada, uma tela por vez entre as filas, arenas fechadas e sinal de vida fixo.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';
import { createSharedQueryCache } from '../src/headless/market-base.mjs';
import { createReconnectGate, HANDSHAKE_GAP_MS } from '../src/headless/reconnect-gate.mjs';

const START = 1_800_000_000_000;
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
const rng = (seed) => {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};
const advance = (ms, step = 50) => { for (let r = ms; r > 0; r -= step) mock.timers.tick(Math.min(step, r)); };

function account(t, { seed = 1, config = {}, estado = {}, options = {}, onSend = null } = {}) {
    const sent = [];
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, persistHuntHistory: false, humanize: true, rand: rng(seed), nowFn: () => Date.now(),
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: {
            restockEnabled: false, liveEnabled: false, ensureNativeAutoHeal: false, preyEnabled: false, dailyPassEnabled: false,
            incubatorEnabled: false, autoCraftShinyEgg: false, ...config,
        },
        ...options,
    });
    t.after(() => controller.stop());
    const acc = { controller, sent };
    const hooks = controller.attachExternalBridge({
        isReady: () => true,
        close() {},
        send(raw) {
            const frame = typeof raw === 'string' ? JSON.parse(raw) : raw;
            sent.push({ ...frame, at: Date.now() });
            onSend?.(frame, acc);
            return true;
        },
    }, { waitForWelcome: true });
    acc.receive = (m) => hooks.onFrame(JSON.stringify(m));
    acc.state = {
        cheio: true, id: seed, nick: `Conta${seed}`, level: 200, gold: 5_000_000, activeId: 1, noCentro: false, huntSlug: 'h1', centroLivreEm: 0,
        balls: { 1: 500, 4: 50, 5: 10 }, items: {}, automation: {},
        pokemons: [{ id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 }], ...estado,
    };
    acc.update = (patch = {}) => {
        Object.assign(acc.state, patch);
        acc.receive({ t: 'estado', estado: { ...acc.state, servidorAgora: Date.now() } });
    };
    acc.welcome = () => acc.receive({
        t: 'welcome',
        hunts: ['h1', 'h2'].map((slug) => ({ slug, nome: slug.toUpperCase(), nivel: 10, area: 'kanto', especies: [{ pokeId: 41, nome: 'Zubat' }] })),
        estado: { ...acc.state, servidorAgora: Date.now() },
    });
    acc.of = (type) => sent.filter((f) => f.t === type);
    acc.logs = () => controller.getSnapshot({ lite: true }).logs.map((l) => l.text);
    return acc;
}
/** Ritmo real com a pausa longa controlada pelo teste. */
function pacedBreath(seed = 5) {
    const breath = { until: 0 };
    breath.pace = {
        ...createHumanPace({ enabled: true, rand: rng(seed), now: () => Date.now() }),
        isTakingBreath: () => Date.now() < breath.until,
        breathRemainingMs: () => Math.max(0, breath.until - Date.now()),
    };
    return breath;
}

test('Fim da pausa: a rotina volta entre 5 e 26 s depois, mesmo com o jogo mandando mensagem todo segundo', (t) => {
    for (const seed of [1, 2, 3]) {
        const breath = pacedBreath(seed);
        const automation = { sacrificio: { pts: 300, ate: 0 } };
        const acc = account(t, { seed, options: { humanPace: breath.pace }, config: { autoSacrificeRedeem: true, autoSacrificeMinPts: 250 }, estado: { automation } });
        const end = Date.now() + 120_000;
        breath.until = end;
        acc.welcome();
        for (let i = 0; i < 160; i++) { advance(1000); acc.update(); }
        const [first] = acc.of('sacrificio.resgatar');
        assert.ok(first, 'saiu depois da pausa');
        assert.ok(first.at - end >= 5_000 && first.at - end <= 32_000, `voltou ${first.at - end} ms depois`);
    }
});

test('Pausa não segura a reposição de sobrevivência', (t) => {
    const breath = pacedBreath(4);
    const acc = account(t, { seed: 4, options: { humanPace: breath.pace }, estado: { balls: {}, items: {} },
        config: { restockEnabled: true, targetBalls: 100, minBalls: 25, targetPotions: 100, minPotions: 20 } });
    breath.until = Date.now() + 300_000;
    acc.welcome();
    for (let i = 0; i < 40; i++) { advance(1000); acc.update(); }
    assert.ok(acc.of('shop.buy').length > 0);
});

test('Menus e Mercado dividem a tela: nenhum pedido sai a menos de 700 ms do outro', (t) => {
    const acc = account(t, { seed: 6, config: {
        autoSacrificeRedeem: true, autoSacrificeMinPts: 250, sniperEnabled: true, sniperIntervalSec: 10,
        sniperRules: [{ id: 'r1', kind: 'item', itemId: 200, maxPrice: 1, enabled: true }],
        restockEnabled: false, autoCraftShinyEgg: true,
    }, estado: { automation: { sacrificio: { pts: 300, ate: 0 } }, items: { 70017: 10 } } });
    acc.welcome();
    for (let i = 0; i < 120; i++) { advance(1000); acc.update(); }
    const menus = acc.sent.filter((f) => /^(market|sacrificio|ovoShiny)\./.test(f.t)).sort((a, b) => a.at - b.at);
    assert.ok(new Set(menus.map((f) => f.t.split('.')[0])).size >= 2, menus.map((f) => f.t).join());
    for (let i = 1; i < menus.length; i++) {
        assert.ok(menus[i].at - menus[i - 1].at >= 700, `${menus[i - 1].t} e ${menus[i].t}: ${menus[i].at - menus[i - 1].at} ms`);
    }
});

test('Sniper não consulta o Mercado em rajada no fim da pausa', (t) => {
    const breath = pacedBreath(7);
    const acc = account(t, { seed: 7, options: { humanPace: breath.pace }, config: {
        sniperEnabled: true, sniperIntervalSec: 10, sniperRules: [{ id: 'r1', kind: 'item', itemId: 200, maxPrice: 1, enabled: true }],
    } });
    acc.welcome();
    advance(20_000);
    const end = Date.now() + 120_000;
    breath.until = end;
    const before = acc.of('market.itens').length;
    advance(120_000);
    const during = acc.of('market.itens').length - before;
    assert.ok(during <= 1, `consultas na pausa: ${during}`);
    advance(100_000);
    const next = acc.of('market.itens').find((f) => f.at > end);
    assert.ok(next, 'voltou a consultar');
    assert.ok(next.at - end >= 15_000, `voltou ${next.at - end} ms depois`);
});

test('Queda geral: as contas voltam uma por vez, e o clique em Iniciar não espera a fila', (t) => {
    const reconnectGate = createReconnectGate({ enabled: true, now: () => Date.now(), rand: rng(8) });
    const sockets = [];
    const token = (nick) => `x.${Buffer.from(JSON.stringify({ nick, exp: START + 1e9 })).toString('base64url')}.x`;
    const make = (seed) => {
        const controller = createHeadlessController({
            configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, disableAdvisor: true,
            persistRuntimeState: false, persistHuntHistory: false, humanize: true, rand: rng(seed), nowFn: () => Date.now(), reconnectGate,
            fetch: async () => { throw new Error('sem rede no teste'); }, initialConfig: { liveEnabled: false },
            resolveSession: () => ({ nick: `Conta${seed}`, token: token(`Conta${seed}`), provedor: 'pokeidle' }),
            wsFactory: () => {
                const ws = { at: Date.now(), readyState: 1, send() {}, close() { this.readyState = 3; } };
                sockets.push(ws);
                return ws;
            },
        });
        t.after(() => controller.stop());
        return controller;
    };
    const controllers = [1, 2, 3].map(make);
    controllers.forEach((c) => c.start());
    assert.equal(sockets.length, 3, 'clique em Iniciar conecta na hora');
    advance(1_000);
    const first = [...sockets];
    sockets.length = 0;
    first.forEach((s) => s.onclose?.({ code: 1006 }));
    advance(60_000);
    const times = sockets.map((s) => s.at).sort((a, b) => a - b);
    assert.ok(times.length >= 3, `voltaram ${times.length}`);
    for (let i = 1; i < 3; i++) assert.ok(times[i] - times[i - 1] >= HANDSHAKE_GAP_MS[0] - 100, `${times[i] - times[i - 1]} ms`);
});

const stats = (v) => ({ baseHp: v, baseAtk: v, baseDef: v, baseSpAtk: v, baseSpDef: v, baseSpeed: v });
const WEAK = { quality: 1, potencia: 1, ivs: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } };
const FAIR = { quality: 2, potencia: 3, ivs: { hp: 31, atk: 31, def: 31, spAtk: 31, spDef: 31, speed: 31 } };
const marketBase = () => ({
    readSpeciesCache: () => ({ creatures: [{ pokeId: 19, name: 'Rattata', type1: 'NORMAL', ...stats(40) }] }),
    annotateNotas() {}, salesBySpecies: () => new Map(), load() {}, getMedias: () => null, stats: () => ({}), eachSale() {},
    syncFresh: () => true, markSynced() {}, save() {}, setMedias() {}, ingestHistory: () => 0,
});
function depot(t, seed, config = {}) {
    const team = { id: 1, speciesId: 19, level: 200, slot: 0, hp: 100, maxHp: 100, ...WEAK };
    const acc = account(t, {
        seed, options: { disableAdvisor: false, marketBase: marketBase() }, estado: { pokemons: [team] },
        config: { dropRouteEnabled: true, dropRouteMode: 'auto', dropSellMarket: false, dropKeepNota: 5, dropKeepFinalMult: 99, dropRest: 'sacrifice', ...config },
    });
    acc.welcome();
    acc.receive({ t: 'pvp', time: [1], timeSalvo: [1], na: false });
    acc.run = (ms) => { for (let left = ms; left > 0; left -= 1000) { advance(1000, 250); acc.update(); } };
    acc.catchAll = (ids) => {
        const caught = ids.map((id) => ({ id, speciesId: 19, level: 5, nome: 'Rattata', ...FAIR }));
        acc.receive({ t: 'batalha', ev: caught.map((pokemon) => ({ k: 'capturado', pokemon })) });
        acc.update({ pokemons: [...acc.state.pokemons, ...caught] });
    };
    acc.run(40_000);
    return acc;
}
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);

test('Depósito: 15 drops saem num sacrifício só', (t) => {
    const acc = depot(t, 11);
    acc.catchAll(range(100, 15));
    acc.run(6 * 60_000);
    const frames = acc.of('sacrificio.sacrificar');
    assert.equal(frames.length, 1, `${frames.length} pedidos`);
    assert.deepEqual([...frames[0].pokemonIds].sort((a, b) => a - b), range(100, 15));
});

test('Depósito: poucos drops esperam de 20 a 45 min, e a configuração vale na hora da saída', (t) => {
    const acc = depot(t, 12);
    acc.catchAll([200, 201]);
    acc.run(19 * 60_000);
    assert.equal(acc.of('sacrificio.sacrificar').length, 0, 'ainda juntando');
    acc.run(33 * 60_000);
    assert.deepEqual(acc.of('sacrificio.sacrificar').map((f) => f.pokemonIds.length), [2]);

    const other = depot(t, 13);
    other.catchAll([300, 301]);
    other.run(60_000);
    other.controller.updateConfig({ dropKeepNota: 3.5 });
    other.run(52 * 60_000);
    assert.equal(other.of('sacrificio.sacrificar').length, 0, 'a pessoa passou a guardar todos');
});

test('Sniper: contas no mesmo PC dividem o resumo do Mercado', (t) => {
    const marketQueryCache = createSharedQueryCache({ now: () => Date.now() });
    const rules = [{ id: 'r1', kind: 'item', itemId: 200, maxPrice: 1, enabled: true }];
    const run = (shared) => {
        const accounts = [21, 22, 23].map((seed) => account(t, {
            seed, options: shared ? { marketQueryCache } : {}, config: { sniperEnabled: true, sniperIntervalSec: 60, sniperRules: rules },
            onSend(frame, acc) {
                if (frame.t === 'market.itens') setTimeout(() => acc.receive({ t: 'market', aba: 'itens', resumo: {}, medias: {} }), 300);
            },
        }));
        accounts.forEach((acc) => acc.welcome());
        advance(10 * 60_000, 250);
        const total = accounts.reduce((n, acc) => n + acc.of('market.itens').length, 0);
        accounts.forEach((acc) => acc.controller.stop());
        return total;
    };
    const alone = run(false);
    const together = run(true);
    assert.ok(together >= 5, `consultas divididas: ${together}`);
    assert.ok(together < alone * 0.75, `${together} contra ${alone}`);
});
