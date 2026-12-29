// Uma automação, um dono: com a do jogo ligada e valendo, o Nexo recua. E a cura que a pessoa desliga no jogo fica desligada.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { describeGameAutomations, gameOwns } from '../src/headless/game-automations.mjs';
import { evaluateHeadlessTick, evaluatePvpKeepAlive, evaluatePvpQueue } from '../src/headless/protocol-engine.mjs';
import { evaluateTrainerPlan } from '../src/headless/trainer-sniper.mjs';
import { evaluateTowerChoice, evaluateTowerTeamSwap } from '../src/headless/tower-engine.mjs';
import { RUNTIME_STATE_FILE } from '../src/headless/runtime-state.mjs';

const START = Date.UTC(2026, 11, 2, 15);
const VIP = { vip: true, vipAte: START + 30 * 86_400_000 };
const NO_VIP = { vip: true, vipAte: START - 1 };
const QUIET = {
    restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false,
    autoCraftShinyEgg: false, ensureNativeAutoHeal: false, caidosEnabled: false, preferredPotionIds: [], potionOptimize: false, restockPotionId: 201,
};
const kinds = (actions) => actions.map((a) => a.t);
// Ligada com VIP: o jogo cuida. Ligada sem VIP, desligada ou com on: false: o Nexo continua.
const OWNER_CASES = [
    ['ligada com VIP', true, VIP, true],
    ['ligada com o VIP vencido', true, NO_VIP, false],
    ['desligada', false, VIP, false],
];

test('gameOwns: exige ligada e VIP valendo; Poção e Voltar à hunt não pedem VIP', () => {
    const state = { automation: { autoPotion: true, reposicao: { on: true }, passeAuto: false }, loja: VIP };
    assert.equal(gameOwns(state, 'compras', START), true);
    assert.equal(gameOwns({ ...state, loja: NO_VIP }, 'compras', START), false);
    assert.equal(gameOwns({ ...state, loja: NO_VIP }, 'pocao', START), true);
    assert.equal(gameOwns(state, 'passe', START), false);
    assert.equal(gameOwns({ ...state, automation: { reposicao: { on: false } } }, 'compras', START), false);
    assert.equal(gameOwns({ loja: VIP }, 'compras', START), false);
    assert.equal(gameOwns(null, 'compras', START), false);
    assert.equal(gameOwns(state, 'nao-existe', START), false);
});

const engineCases = {
    prey: { config: { preyEnabled: true }, on: (v) => ({ preyAuto: { on: v } }), action: 'prey.roletar' },
    chocadeira: { config: { incubatorEnabled: true }, on: (v) => ({ automation: { chocaAuto: { on: v } } }), state: { chocadeira: { total: 1, ovos: [] } }, action: 'chocadeira.colocar' },
    compras: { config: { restockEnabled: true, targetRevives: 20, minRevives: 5 }, on: (v) => ({ automation: { reposicao: { on: v } } }), action: 'shop.buy' },
    passe: { config: { dailyPassEnabled: true }, on: (v) => ({ automation: { passeAuto: v } }), state: { passe: { ultimo: null, degrau: 0 } }, action: 'passe.resgatar' },
};
for (const [id, spec] of Object.entries(engineCases)) {
    for (const [label, on, loja, gameRuns] of OWNER_CASES) {
        test(`${id} do jogo ${label}: o Nexo ${gameRuns ? 'recua' : 'continua'}`, () => {
            const patch = spec.on(on);
            const eggs = { 70091: 1 };
            const state = {
                level: 80, gold: 5_000_000, huntSlug: 'h', balls: { 1: 3 }, items: { 201: 2, 205: 1, ...(id === 'chocadeira' ? eggs : {}) }, loja,
                pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }], ...spec.state, ...patch, automation: { ...patch.automation },
            };
            const actions = evaluateHeadlessTick({ state, config: { ...QUIET, ...spec.config }, tracker: {}, nowMs: START });
            assert.equal(kinds(actions).includes(spec.action), !gameRuns, kinds(actions).join());
        });
    }
}

test('Repor itens do jogo: o Nexo só compra o que ficou zerado por 3 minutos, e o botão manual não espera', () => {
    const state = {
        level: 80, gold: 5_000_000, huntSlug: 'h', balls: { 1: 0 }, items: { 201: 2, 205: 1 }, loja: VIP,
        pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }], automation: { reposicao: { on: true } },
    };
    const tracker = {};
    const config = { ...QUIET, restockEnabled: true };
    const buys = (s, extra = {}) => evaluateHeadlessTick({ state, config, tracker, nowMs: START + s * 1000, ...extra }).filter((a) => a.t === 'shop.buy');
    assert.deepEqual(buys(0), []);
    assert.deepEqual(buys(179), []);
    const late = buys(181);
    assert.deepEqual(late.map((a) => a.kind), ['ball'], 'poção e Revive baixos, mas não zerados, ficam com o jogo');
    state.balls = { 1: 50 };
    assert.deepEqual(buys(200), []);
    state.balls = { 1: 0 };
    assert.deepEqual(buys(210), [], 'a contagem recomeça');
    assert.ok(buys(230, { forceRestock: true }).length >= 2);
});

test('Resgate do Passe do jogo: prêmio parado por 10 minutos sai pelo Nexo', () => {
    const state = { level: 80, items: {}, loja: VIP, pokemons: [], passe: { ultimo: null, degrau: 0 }, automation: { passeAuto: true } };
    const tracker = {};
    const at = (min) => kinds(evaluateHeadlessTick({ state, config: { ...QUIET, dailyPassEnabled: true }, tracker, nowMs: START + min * 60_000 }));
    assert.equal(at(0).includes('passe.resgatar'), false);
    assert.equal(at(9).includes('passe.resgatar'), false);
    assert.equal(at(10.1).includes('passe.resgatar'), true);
});

for (const [label, on, loja, gameRuns] of OWNER_CASES) {
    test(`Treinador com Casa e EXP Share do jogo ${label}`, () => {
        const plan = (automation) => kinds(evaluateTrainerPlan({
            state: {
                activeId: 10, items: { 70050: 1 }, loja, automation, casa: { lista: [{ id: 9, rar: 'lendaria', emUso: true, postos: [null, null] }] },
                pokemons: [10, 20, 30].map((id, slot) => ({ id, speciesId: id, nome: `P${id}`, level: 20, slot, hp: 10, maxHp: 10 })),
            },
            config: { trainerEnabled: true, trainerQueue: [20, 30].map((pokemonId) => ({ pokemonId, targetLevel: 100 })) },
            tracker: {}, nowMs: START,
        }).actions);
        const base = plan({});
        assert.ok(base.includes('xpshare.escolher'), base.join());
        assert.equal(plan({ filaCasa: { on } }).includes('xpshare.escolher'), !gameRuns);
        const noHouse = { trainerUseHouses: false };
        const exp = (automation) => kinds(evaluateTrainerPlan({
            state: { activeId: 10, items: { 70050: 1 }, loja, automation, pokemons: [10, 20].map((id, slot) => ({ id, speciesId: id, nome: `P${id}`, level: 20, slot, hp: 10, maxHp: 10 })) },
            config: { trainerEnabled: true, trainerQueue: [{ pokemonId: 20, targetLevel: 100 }], ...noHouse }, tracker: {}, nowMs: START,
        }).actions);
        assert.equal(exp({ filaXp: { on } }).includes('xpshareheld.equipar'), !gameRuns);
    });
}

test('Torre no Automático do jogo: o Nexo não escolhe vantagem nem troca Pokémon', () => {
    const state = {
        activeId: 1, torre: { andar: 5, escolha: { tipo: 'comum', ate: START + 60_000 } },
        pokemons: [{ id: 1, slot: 0, hp: 1, maxHp: 100, level: 50 }, { id: 2, slot: 1, hp: 100, maxHp: 100, level: 60 }],
    };
    assert.equal(evaluateTowerChoice(state, { nowMs: START }).length, 1);
    const auto = { ...state, torre: { ...state.torre, auto: true } };
    assert.deepEqual(evaluateTowerChoice(auto, { nowMs: START }), []);
    assert.deepEqual(evaluateTowerTeamSwap(auto, { nowMs: START }), []);
});

test('Fila PvP do jogo: o Nexo lê o estado, não entra na fila e não cancela a busca', () => {
    const pvp = {};
    const config = { pvpQueue: true, pvpKeepAlive: true, pvpKeepAliveHours: 3 };
    assert.deepEqual(kinds(evaluatePvpQueue(pvp, config, START, { gameQueue: true })), ['pvp.info']);
    assert.deepEqual(evaluatePvpQueue(pvp, config, START + 600_000, { gameQueue: true }), []);
    assert.deepEqual(kinds(evaluatePvpQueue(pvp, config, START + 600_000)), ['pvp.fila.entrar']);
    const waiting = { na: true, keepAliveIn: true, asked: true, rankAt: START, decayAt: START + 23 * 3_600_000 };
    assert.deepEqual(evaluatePvpKeepAlive({ ...waiting }, { ...config, pvpQueue: false }, START, START, { gameQueue: true }).actions, []);
    assert.deepEqual(kinds(evaluatePvpKeepAlive({ ...waiting }, { ...config, pvpQueue: false }, START, START).actions), ['pvp.fila.sair']);
});

test('volta do Centro: com a Melhor hunt do jogo valendo, o Nexo espera a volta do jogo antes de escolher hunt', () => {
    const run = (huntAuto) => {
        const tracker = { lastHuntSlug: 'h' };
        for (let s = 0; s < 120; s += 1) {
            const actions = evaluateHeadlessTick({
                state: {
                    noCentro: true, items: { 205: 5 }, loja: VIP, huntAuto, automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true, potionIds: [201] },
                    pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }],
                },
                config: { ...QUIET, ensureNativeAutoHeal: true }, tracker, nowMs: START + s * 1000,
            });
            if (kinds(actions).includes('hunt.select')) return s;
        }
        return null;
    };
    assert.ok(run(null) <= 10);
    const held = run({ on: true });
    assert.ok(held >= 60 && held <= 70, `${held}`);
});

test('retrato: diz quem age, o que é dividido e o que a pessoa desligou, também sem o jogo aberto', () => {
    const state = {
        loja: VIP, huntAuto: { on: true },
        automation: { autoPotion: false, autoRevive: true, autoBallSemParar: true, reposicao: { on: true }, radar: { on: true }, passeAuto: false },
    };
    const config = { restockEnabled: true, caidosEnabled: true, sniperEnabled: true, dailyPassEnabled: true, preyEnabled: false, huntGuideMode: 'auto' };
    const shot = describeGameAutomations({ live: true, state, config, healOff: { pocao: true }, nowMs: START });
    const get = (id) => shot.items.find((item) => item.id === id);
    assert.equal(shot.ready, true);
    assert.equal(shot.open, false);
    assert.deepEqual(['compras', 'pokebola', 'radar', 'passe', 'prey', 'melhorHunt', 'revive', 'pocao', 'torre'].map((id) => get(id).owner),
        ['jogo', 'ambos', 'ambos', 'nexo', 'ninguem', 'jogo', 'jogo', 'ninguem', null]);
    assert.match(get('pocao').note, /Desligada por você no jogo/);
    assert.match(get('compras').note, /zerar por 3 minutos/);
    assert.match(get('radar').note, /limites dos dois/);
    const noVip = describeGameAutomations({ live: true, state: { ...state, loja: NO_VIP }, config, nowMs: START });
    assert.equal(noVip.items.find((item) => item.id === 'compras').owner, 'nexo');
    assert.equal(noVip.vip, false);
    const strict = describeGameAutomations({ enabled: true, open: true, state, config, nowMs: START });
    assert.equal(strict.items.find((item) => item.id === 'passe').owner, 'ninguem', 'com as automações do jogo em uso o Nexo não age');
    assert.equal(describeGameAutomations({ live: false, state, config }).ready, false);
});

// ===== Cura sem briga =====
const HEAL_ON = { autoPotion: true, autoRevive: true, autoVoltarHunt: true, potionIds: [201] };
const CURE = { 201: 50, 205: 10 };

function open(t, { dir = mkdtempSync(join(tmpdir(), 'pb-owner-')), config = {}, clock = { now: START }, gap = 0 } = {}) {
    const sent = [];
    const controller = createHeadlessController({
        cwd: dir, configPath: null, persistRuntimeState: true, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true,
        disableAdvisor: true, disableVotePolling: true, actionGapMs: gap,
        fetch: async () => { throw new Error('sem rede no teste'); }, nowFn: () => clock.now,
        initialConfig: { ...QUIET, ensureNativeAutoHeal: true, liveEnabled: false, ...config },
        resolveSession: () => ({ nick: 'Gakke', token: 'tok' }),
        wsFactory: () => { app.socket = { readyState: 1, send: (raw) => sent.push(JSON.parse(raw)), close() { this.readyState = 3; } }; return app.socket; },
    });
    const app = {
        controller, clock, sent, dir,
        receive: (msg) => app.socket.onmessage({ data: JSON.stringify(msg) }),
        state: (estado, seconds = 60) => { clock.now += seconds * 1000; app.receive({ t: 'estado', estado }); },
        sets: () => sent.filter((f) => f.t === 'auto.set'),
        logs: () => controller.getSnapshot().logs.map((l) => l.text),
        off: () => controller.getSnapshot().nativeHeal.items.filter((i) => i.off).map((i) => i.id),
    };
    t.after(() => { controller.stop(); rmSync(dir, { recursive: true, force: true }); });
    controller.start();
    app.socket.onopen();
    return app;
}
const welcome = (app, automation, extra = {}) => app.receive({
    t: 'welcome', estado: { nick: 'Gakke', level: 50, huntSlug: 'h', items: CURE, pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }], automation, ...extra },
});

test('cura: quem já usava continua igual, com o Nexo ligando os três uma vez e registrando na Atividade', (t) => {
    const app = open(t);
    welcome(app, { autoPotion: false, autoRevive: false, autoVoltarHunt: false, potionIds: [201], hpLimiar: 0.4 });
    assert.equal(app.sets().length, 1);
    const frame = app.sets()[0];
    assert.deepEqual([frame.autoPotion, frame.autoRevive, frame.autoVoltarHunt, frame.hpLimiar], [true, true, true, 0.4]);
    assert.ok(app.logs().some((text) => text === 'Cura do jogo: o Nexo ligou Poção.'));
    assert.deepEqual(app.off(), []);
});

test('cura: a pessoa desliga a Poção no jogo e o Nexo não religa, nem depois de reabrir, até ela devolver', (t) => {
    const app = open(t);
    welcome(app, HEAL_ON);
    app.state({ automation: { ...HEAL_ON, autoPotion: false } });
    app.state({ gold: 1 });
    assert.equal(app.sets().length, 0);
    assert.deepEqual(app.off(), ['pocao']);
    assert.ok(app.logs().some((text) => /você desligou Poção no jogo/.test(text)));
    app.controller.stop();
    assert.ok(existsSync(join(app.dir, RUNTIME_STATE_FILE)));
    assert.deepEqual(JSON.parse(readFileSync(join(app.dir, RUNTIME_STATE_FILE), 'utf8')).nativeHeal.off, ['pocao']);
    const again = open(t, { dir: app.dir, clock: app.clock });
    welcome(again, { ...HEAL_ON, autoPotion: false });
    again.state({ gold: 2 });
    assert.equal(again.sets().length, 0);
    assert.equal(again.controller.triggerAction('native-heal-resume', { id: 'pocao' }), true);
    assert.equal(again.sets().at(-1)?.autoPotion, true);
    assert.deepEqual(again.off(), []);
    assert.equal(again.controller.triggerAction('native-heal-resume', { id: 'outra' }), false);
});

test('cura: desligada pelo celular com o Nexo fechado também é respeitada', (t) => {
    const app = open(t);
    welcome(app, HEAL_ON);
    app.controller.stop();
    const again = open(t, { dir: app.dir, clock: app.clock });
    welcome(again, { ...HEAL_ON, autoRevive: false });
    assert.equal(again.sets().length, 0);
    assert.deepEqual(again.off(), ['revive']);
});

test('cura: religar no jogo volta ao normal, e salvar outra opção do Hub não desfaz a escolha', (t) => {
    const app = open(t);
    welcome(app, HEAL_ON);
    app.state({ automation: { ...HEAL_ON, autoRevive: false } });
    app.controller.updateConfig({ ensureNativeAutoHeal: true, keepAutoRevive: true, pvpQueue: false });
    app.state({ gold: 3 });
    assert.deepEqual(app.off(), ['revive']);
    assert.equal(app.sets().length, 0);
    app.state({ automation: HEAL_ON });
    assert.deepEqual(app.off(), []);
    app.state({ automation: { ...HEAL_ON, autoRevive: false } });
    app.controller.updateConfig({ keepAutoRevive: false });
    app.controller.updateConfig({ keepAutoRevive: true });
    app.state({ gold: 4 });
    assert.equal(app.sets().at(-1)?.autoRevive, true, 'desmarcar e marcar no Hub devolve ao Nexo');
});

test('cura: sem poção nem Revive na mochila, o desligamento não conta como escolha da pessoa', (t) => {
    const app = open(t);
    welcome(app, HEAL_ON);
    app.state({ items: { 201: 0, 205: 0 }, automation: { ...HEAL_ON, autoVoltarHunt: false } });
    assert.deepEqual(app.off(), []);
});

test('cura: com um item desmarcado no Hub, o Nexo cuida só dos outros', (t) => {
    const app = open(t, { config: { keepAutoRevive: false } });
    welcome(app, { autoPotion: false, autoRevive: false, autoVoltarHunt: true, potionIds: [201] });
    assert.deepEqual([app.sets()[0].autoPotion, app.sets()[0].autoRevive], [true, false]);
    app.controller.updateConfig({ keepAutoReturn: 0 });
    assert.equal(app.controller.getSnapshot().config.keepAutoReturn, false);
});

test('Voltar à hunt desligada pela pessoa: o Nexo cura no Centro e não tira a conta de lá', () => {
    const tracker = { lastHuntSlug: 'h', nativeHealOff: { voltarHunt: true } };
    const seen = new Set();
    for (let s = 0; s < 300; s += 5) {
        for (const kind of kinds(evaluateHeadlessTick({
            state: { noCentro: true, items: CURE, automation: { ...HEAL_ON, autoVoltarHunt: false }, pokemons: [{ id: 1, slot: 0, hp: 5, maxHp: 100 }] },
            config: { ...QUIET, ensureNativeAutoHeal: true }, tracker, nowMs: START + s * 1000,
        }))) seen.add(kind);
    }
    assert.deepEqual([...seen], ['centro.curar']);
});

test('ordem das poções: a mudança da pessoa fica, e a resposta do jogo ao pedido do Nexo não conta como dela', (t) => {
    const app = open(t, { config: { preferredPotionIds: [203, 201] } });
    welcome(app, { ...HEAL_ON, potionIds: [201] });
    assert.deepEqual(app.sets().at(-1).potionIds, [203, 201]);
    app.state({ automation: { ...HEAL_ON, potionIds: [201, 203] } }, 2); // o jogo guardou do jeito dele
    assert.deepEqual(app.off(), []);
    app.state({ automation: { ...HEAL_ON, potionIds: [203, 201] } }, 30);
    assert.deepEqual(app.off(), []);
    const before = app.sets().length;
    app.state({ automation: { ...HEAL_ON, potionIds: [202] } });
    app.state({ gold: 5 });
    assert.deepEqual(app.off(), ['ordemPocoes']);
    assert.equal(app.sets().length, before);
    app.controller.updateConfig({ preferredPotionIds: [202, 201] });
    assert.deepEqual(app.off(), []);
    app.state({ gold: 6 });
    assert.deepEqual(app.sets().at(-1).potionIds, [202, 201]);
});

test('cura na fila: o pacote sai com o que vale na hora do envio, sem apagar a mudança feita na espera', async (t) => {
    const app = open(t, { gap: 60, clock: { get now() { return Date.now(); }, set now(_) {} }, config: { restockEnabled: true, targetBalls: 100, minBalls: 50 } });
    welcome(app, { autoPotion: true, autoRevive: false, autoVoltarHunt: true, potionIds: [201], hpLimiar: 0.3, pvpAutoFila: false }, { gold: 9_000_000, balls: { 1: 0 } });
    assert.equal(app.sent.filter((f) => f.t === 'shop.buy').length >= 1, true, 'a compra sai antes e a cura espera');
    assert.equal(app.sets().length, 0);
    app.receive({ t: 'estado', estado: { automation: { autoPotion: false, autoRevive: false, autoVoltarHunt: true, potionIds: [201], hpLimiar: 0.7, pvpAutoFila: true } } });
    for (let i = 0; i < 40 && !app.sets().length; i += 1) await new Promise((resolve) => setTimeout(resolve, 25));
    const frame = app.sets()[0];
    assert.deepEqual([frame.autoRevive, frame.autoPotion, frame.hpLimiar, frame.pvpAutoFila], [true, false, 0.7, true]);
});

test('Melhor hunt do jogo valendo: o buff de Shiny não troca a hunt, e o Hub avisa que o jogo assumiu', (t) => {
    const config = { shinyBuffHuntEnabled: true, shinyBuffHuntSlug: 'shiny' };
    const buff = { boosts: { shiny: START + 3_600_000 } };
    const run = (huntAuto) => {
        const app = open(t, { config });
        welcome(app, HEAL_ON, { huntSlug: 'normal', huntAuto, loja: { ...VIP, ...buff } });
        app.state({ gold: 1 });
        return app;
    };
    assert.ok(run({ on: false }).sent.some((f) => f.t === 'hunt.select' && f.slug === 'shiny'));
    const held = run({ on: true });
    assert.equal(held.sent.some((f) => f.t === 'hunt.select'), false);
    assert.equal(held.logs().filter((text) => /^Melhor hunt: a automação do jogo está ligada/.test(text)).length, 1);
    held.state({ huntAuto: { on: false } });
    assert.ok(held.logs().some((text) => /^Melhor hunt: a automação do jogo não está mais valendo/.test(text)));
});
