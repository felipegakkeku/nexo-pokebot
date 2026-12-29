import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { evaluateHeadlessTick } from '../src/headless/protocol-engine.mjs';
import { screenRefusal } from '../src/headless/screen-rules.mjs';

const START = Date.UTC(2026, 11, 28, 15);
const AUTO = { autoRevive: true, autoPotion: true, autoVoltarHunt: true };
const POKE = { id: 1, speciesId: 1, level: 200, slot: 0, hp: 100, maxHp: 100 };
const SEM_CURA = { 200: 0, 201: 0, 202: 0, 205: 0 };
const OFF = { restockEnabled: false, preyEnabled: false, dailyPassEnabled: false, caidosEnabled: true };

function engine(t, { config = {}, estado = {} } = {}) {
    const clock = { now: START };
    const sent = [];
    let ws = null;
    const controller = createHeadlessController({
        configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, nowFn: () => clock.now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { ...OFF, liveEnabled: false, targetHuntSlug: 'h1', ...config },
        resolveSession: () => ({ nick: 'Ash', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => (ws = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); }, close() { this.readyState = 3; } }),
    });
    t.after(() => controller.stop());
    const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
    controller.start();
    ws.onopen();
    receive({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1', nivel: 10 }, { slug: 'h2', nome: 'H2', nivel: 20 }],
        estado: { cheio: true, nick: 'Ash', level: 200, gold: 1000, activeId: 1, noCentro: false, huntSlug: 'h1', centroLivreEm: 0,
            balls: { 1: 500 }, items: { 200: 10, 205: 5 }, automation: AUTO, pokemons: [POKE], ...estado } });
    return { controller, clock, sent, receive, of: (k) => sent.filter((f) => f.t === k), estado: (e) => receive({ t: 'estado', estado: e }) };
}
/** Time cai e a conta fica 60 s no Centro. */
function cair(acc, { evento = null, items = null } = {}) {
    acc.receive({ t: 'batalha', ev: [{ k: 'morte', quem: 'jogador' }] });
    acc.clock.now += 1_000;
    acc.estado({ noCentro: true, huntSlug: null, ...(items ? { items } : {}) });
    if (evento) acc.receive({ t: 'batalha', ev: [{ k: evento }] });
    for (let i = 0; i < 12; i += 1) { acc.clock.now += 5_000; acc.estado({ gold: 1000 + i }); }
}

test('volta do Centro: sem poção e sem Revive a conta espera, e volta quando a cura chega', (t) => {
    const acc = engine(t);
    cair(acc, { items: SEM_CURA });
    assert.equal(acc.of('hunt.select').length, 0);
    acc.clock.now += 6_000;
    acc.estado({ items: { 200: 50 } });
    assert.deepEqual(acc.of('hunt.select').at(-1), { t: 'hunt.select', slug: 'h1' });
});

test('volta do Centro: com cura volta como antes', (t) => {
    const acc = engine(t);
    cair(acc);
    assert.ok(acc.of('hunt.select').length > 0);
});

test('volta do Centro: hunt forte demais não recebe a conta de volta; o clique da pessoa vale', (t) => {
    const acc = engine(t);
    cair(acc, { evento: 'autoHuntForteDemais' });
    assert.equal(acc.of('hunt.select').length, 0);
    assert.equal(acc.controller.triggerAction('hunt', { slug: 'h1' }) || acc.controller.setHunt?.('h1'), true);
    assert.equal(acc.of('hunt.select').length, 1);
});

test('Centro: equipe já curada não pede cura de novo; machucada pede', () => {
    const run = (hp) => {
        const tracker = { manualCenter: true };
        let n = 0;
        for (let s = 0; s < 3600; s += 5) {
            n += evaluateHeadlessTick({ state: { noCentro: true, automation: AUTO, pokemons: [{ ...POKE, hp }] }, config: OFF, tracker, nowMs: START + s * 1000 })
                .filter((a) => a.t === 'centro.curar').length;
        }
        return n;
    };
    assert.equal(run(100), 0);
    assert.equal(run(40), 720);
});

test('Arena Mística: joga a bola pelo prazo do caído, não manda hunt.select lá dentro e volta para a hunt no fim', (t) => {
    const acc = engine(t);
    acc.estado({ huntSlug: null, mistico: { speciesId: 150, nome: 'Mewtwo', slot: 'm' } });
    assert.equal(screenRefusal({ t: 'hunt.select', slug: 'h2' }, { state: { level: 200, mistico: { slot: 'm' } } })?.code, 'arena-aberta');
    acc.clock.now += 60_000;
    acc.estado({ mistico: { speciesId: 150, nome: 'Mewtwo', slot: 'm', caido: { speciesId: 150, prazo: acc.clock.now + 25_000 } } });
    acc.estado({ gold: 1001 });
    assert.deepEqual(acc.of('mistico.bola'), [{ t: 'mistico.bola', ballId: 1 }]);
    acc.clock.now += 5_000;
    acc.estado({ mistico: null, noCentro: true });
    acc.clock.now += 6_000;
    acc.estado({ gold: 1002 });
    acc.clock.now += 6_000;
    acc.estado({ gold: 1003 });
    assert.ok(acc.of('hunt.select').some((f) => f.slug === 'h1'));
});

/** Quatro caem no mesmo golpe enquanto a troca espera o fim do combate. Devolve o que saiu, na ordem. */
async function ondaCaida(t, { manual, config = {}, balls = { 1: 500 } }) {
    const clock = { now: START };
    const sent = [];
    let frame;
    const controller = createHeadlessController({
        configPath: null, autoLoadSession: false, disableHeadlessHuntGuide: true, disableBrowserProfileSync: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, huntGuideIntervalMs: 30_000, nowFn: () => clock.now,
        initialConfig: { ...OFF, huntGuideMode: manual ? 'off' : 'auto', targetHuntSlug: 'h1', liveEnabled: false, ensureNativeAutoHeal: false, ...config },
        resolveSession: () => ({ nick: 'Ash' }),
        browserBridgeFactory: async (o) => {
            frame = (m) => o.onFrame(JSON.stringify(m));
            return { close() {}, isReady: () => true, send(a) { sent.push({ ...a, em: clock.now - START }); return true; },
                readHuntGuide: async () => ({ slug: 'h2', name: 'H2', level: 20, pokemonId: 1, pokemonLevel: 200, value: 5000, unsafe: false, extensionOptions: { signature: 'x' } }) };
        },
    });
    t.after(() => controller.stop());
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    controller.attachBrowser({ waitForWelcome: true, seedSession: false });
    for (let i = 0; i < 100 && !frame; i += 1) await wait(10);
    frame({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1', nivel: 10 }, { slug: 'h2', nome: 'H2', nivel: 20 }],
        estado: { cheio: true, nick: 'Ash', level: 200, activeId: 1, noCentro: false, huntSlug: 'h1', servidorAgora: START, centroLivreEm: START + 3000, balls, automation: AUTO, pokemons: [POKE] } });
    const mobs = (caidos, fora = new Set()) => [1, 2, 3, 4].filter((n) => !fora.has(`s${n}`)).map((n) => ({ s: `s${n}`, n: 'Zubat', speciesId: 41, nv: 20, ...(caidos ? { x: true, xr: 25_000 } : { hp: 100, hpMax: 100 }) }));
    frame({ t: 'campo.init', slug: 'h1', ts: clock.now, mobs: mobs(false) });
    if (manual) controller.setHunt('h2');
    for (let i = 0; i < 100 && controller.getSnapshot({ includeHunts: false }).trainer.pendingHuntSlug !== 'h2'; i += 1) await wait(30);
    clock.now += 3_100;
    frame({ t: 'campo.init', slug: 'h1', ts: clock.now, mobs: mobs(true) });
    let limpos = 0;
    for (let i = 0; i < 100 && !sent.some((a) => a.t === 'hunt.select'); i += 1) {
        await wait(100);
        clock.now += 100;
        // Pegando ou falhando, o caído some do campo depois da bola.
        const fora = new Set(sent.filter((a) => a.t === 'ball.throw').map((a) => a.slot));
        if (fora.size !== limpos) { limpos = fora.size; frame({ t: 'campo.init', slug: 'h1', ts: clock.now, mobs: mobs(true, fora) }); }
        frame({ t: 'estado', estado: { gold: i, servidorAgora: clock.now } });
    }
    return sent.filter((a) => a.t === 'ball.throw' || a.t === 'hunt.select');
}
test('Troca automática de hunt: cada caído leva a primeira bola antes', async (t) => {
    const out = await ondaCaida(t, { manual: false });
    const antes = out.slice(0, out.findIndex((a) => a.t === 'hunt.select'));
    assert.equal(new Set(antes.map((a) => a.slot)).size, 4);
    assert.equal(out.at(-1).slug, 'h2');
});
test('Caído que nenhuma bola permitida pega não segura a troca automática de hunt', async (t) => {
    // Só Ultra na mochila, acima do teto de ouro por bola.
    const out = await ondaCaida(t, { manual: false, balls: { 4: 500 }, config: { ballMaxGoldPerThrow: 20 } });
    assert.deepEqual(out.map((a) => a.t), ['hunt.select']);
    assert.ok(out[0].em < 6_000, `saiu em ${out[0].em} ms`);
});
test('Troca de hunt pedida pela pessoa não espera os caídos', async (t) => {
    const out = await ondaCaida(t, { manual: true });
    assert.ok(out.length <= 3);
    assert.equal(out.at(-1).slug, 'h2');
});

/** Conta com troca automática para h2 já agendada, esperando `livre` ms. */
async function comTrocaAgendada(t, livre) {
    const clock = { now: START };
    const sent = [];
    let frame;
    const controller = createHeadlessController({
        configPath: null, autoLoadSession: false, disableHeadlessHuntGuide: true, disableBrowserProfileSync: true, disableVotePolling: true,
        disableAdvisor: true, persistRuntimeState: false, huntGuideIntervalMs: 30_000, nowFn: () => clock.now,
        initialConfig: { ...OFF, huntGuideMode: 'auto', targetHuntSlug: 'h1', liveEnabled: false, ensureNativeAutoHeal: false },
        resolveSession: () => ({ nick: 'Ash' }),
        browserBridgeFactory: async (o) => {
            frame = (m) => o.onFrame(JSON.stringify(m));
            return { close() {}, isReady: () => true, send(a) { sent.push(a); return true; },
                readHuntGuide: async () => ({ slug: 'h2', name: 'H2', level: 20, pokemonId: 1, pokemonLevel: 200, value: 5000, unsafe: false, extensionOptions: { signature: 'x' } }) };
        },
    });
    t.after(() => controller.stop());
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    controller.attachBrowser({ waitForWelcome: true, seedSession: false });
    for (let i = 0; i < 100 && !frame; i += 1) await wait(10);
    frame({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1', nivel: 10 }, { slug: 'h2', nome: 'H2', nivel: 20 }],
        estado: { cheio: true, nick: 'Ash', level: 200, activeId: 1, noCentro: false, huntSlug: 'h1', servidorAgora: START, centroLivreEm: START + livre,
            balls: { 1: 500 }, items: { 200: 5 }, automation: AUTO, pokemons: [POKE] } });
    const campo = (caido) => frame({ t: 'campo.init', slug: 'h1', ts: clock.now, mobs: [{ s: 's1', n: 'Zubat', speciesId: 41, nv: 20, ...(caido ? { x: true, xr: 25_000 } : { hp: 100, hpMax: 100 }) },
        // Outro de pé segura o combate até a troca ser liberada.
        ...(clock.now < START + livre ? [{ s: 's2', n: 'Zubat', speciesId: 41, nv: 20, hp: 100, hpMax: 100 }] : [])] });
    campo(false);
    const pendente = () => controller.getSnapshot({ includeHunts: false }).trainer.pendingHuntSlug;
    for (let i = 0; i < 100 && pendente() !== 'h2'; i += 1) await wait(30);
    assert.equal(pendente(), 'h2');
    return { controller, clock, sent, frame, campo, wait, estado: (e) => frame({ t: 'estado', estado: { servidorAgora: clock.now, ...e } }) };
}
test('troca automática agendada antes da queda não tira do Centro a conta sem cura', async (t) => {
    const acc = await comTrocaAgendada(t, 3_000);
    acc.frame({ t: 'batalha', ev: [{ k: 'morte', quem: 'jogador' }] });
    acc.clock.now += 1_000;
    acc.estado({ noCentro: true, huntSlug: null, items: SEM_CURA });
    for (let i = 0; i < 20; i += 1) { await acc.wait(60); acc.clock.now += 1_000; acc.estado({ gold: i }); }
    assert.equal(acc.sent.filter((f) => f.t === 'hunt.select').length, 0);
});
test('caído novo no mesmo lugar de um que já levou bola também leva a dele antes da troca', async (t) => {
    const acc = await comTrocaAgendada(t, 15_000);
    acc.clock.now += 2_000;
    acc.campo(true);
    acc.estado({ gold: 1 });
    await acc.wait(200);
    assert.equal(acc.sent.filter((f) => f.t === 'ball.throw').length, 1);
    acc.clock.now += 3_000;
    acc.campo(false);
    acc.clock.now = START + 15_010;
    acc.campo(true);
    for (let i = 0; i < 100 && !acc.sent.some((f) => f.t === 'hunt.select'); i += 1) { await acc.wait(100); acc.clock.now += 100; acc.estado({ gold: 100 + i }); }
    assert.deepEqual(acc.sent.map((f) => f.t).filter((k) => k === 'ball.throw' || k === 'hunt.select'), ['ball.throw', 'ball.throw', 'hunt.select']);
});
test('dentro da arena, escolher uma hunt avisa a pessoa em vez de não fazer nada', (t) => {
    const acc = engine(t, { estado: { mistico: { speciesId: 150, slot: 'm' } } });
    assert.equal(acc.controller.setHunt('h2'), false);
    assert.equal(acc.of('hunt.select').length, 0);
    assert.match(JSON.stringify(acc.controller.getSnapshot({ includeHunts: false })), /Conta dentro da arena/);
});
