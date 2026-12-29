// Defeitos achados na revisão do motor: cada teste repete o cenário que dava errado.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as engine from '../src/headless/protocol-engine.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';
import { evaluateAutoTowerEntry } from '../src/headless/tower-engine.mjs';
import { runHeadlessFarm } from '../src/headless/cli-runner.mjs';

const {
    computeModeWarnings, createFieldTracker, evaluateAutoPokedexEvolve, evaluateHeadlessTick,
    evaluateSeasonalTeamSwap, evaluateTeamAutoManage, forgetUnsentAction,
} = engine;

const START = Date.UTC(2026, 11, 2, 15); // quarta, longe das viradas do dia
const QUIET = {
    restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false,
    autoCraftShinyEgg: false, ensureNativeAutoHeal: false,
};
const kinds = (actions) => actions.map((a) => a.t);

// ---------- 1. Centro ----------
const centerState = (hp) => ({
    noCentro: true,
    items: { 204: 5 },
    automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true },
    pokemons: [{ id: 1, slot: 0, hp, maxHp: 100 }],
});
function firstReturn({ hpAt, tracker = { lastHuntSlug: 'kanto-1' }, pace, limitS = 600, patch = () => {} }) {
    for (let s = 0; s < limitS; s++) {
        patch(tracker, s);
        const actions = evaluateHeadlessTick({
            state: hpAt(s), config: { ...QUIET, ensureNativeAutoHeal: true }, tracker, nowMs: START + s * 1000, humanPace: pace,
        });
        if (kinds(actions).includes('hunt.select')) return s;
    }
    return null;
}

test('Centro: com ritmo humano e a cura sem aparecer completa, volta à hunt depois do teto', () => {
    for (const rand of [() => 0.02, () => 0.5, () => 0.98]) {
        const pace = createHumanPace({ enabled: true, rand, accountKey: 'a' });
        const at = firstReturn({ hpAt: () => centerState(99), pace });
        assert.ok(at >= 15 && at <= 30, `voltou em ${at} s`);
    }
});

test('Centro: cura normal volta logo, e sem cura visível nunca antes de 15 s', () => {
    const pace = createHumanPace({ enabled: true, rand: () => 0.5, accountKey: 'a' });
    const normal = firstReturn({ hpAt: (s) => centerState(s < 3 ? 40 : 100), pace });
    assert.ok(normal >= 3 && normal < 15, `voltou em ${normal} s`);
});

test('Centro: o teto respeita a falta de cura na mochila, a parada pedida pela pessoa e a troca do Treinador', () => {
    const pace = createHumanPace({ enabled: true, rand: () => 0.5, accountKey: 'a' });
    const noItems = { ...centerState(0), items: {} };
    assert.equal(firstReturn({ hpAt: () => noItems, pace, tracker: { lastHuntSlug: 'k', returnNeedsCure: true } }), null);
    assert.equal(firstReturn({ hpAt: () => centerState(99), pace, tracker: { lastHuntSlug: 'k', manualCenter: true } }), null);
    // A espera começa quando a troca termina, não quando a conta chegou ao Centro.
    const at = firstReturn({
        hpAt: () => centerState(99), pace, patch: (tracker, s) => { tracker.trainerTeamSwapPending = s < 60 ? { step: 1 } : null; },
    });
    assert.ok(at >= 75 && at <= 95, `voltou em ${at} s`);
});

// ---------- 2. Arena Mística ----------
const mysticState = { items: { 70090: 1, 70095: 6 }, balls: { 3: 5 }, loja: { lure: true }, huntSlug: 'kanto-1', automation: {} };
const mysticConfig = { ...QUIET, autoMisticoEnter: true, autoSafariSmart: true };

test('Místico recusado: os pedidos espaçam cada vez mais e o Safari entra na espera', () => {
    const tracker = {};
    const mystic = [];
    let safariAt = null;
    for (let s = 0; s < 3 * 3600; s += 5) {
        const got = kinds(evaluateHeadlessTick({ state: mysticState, config: mysticConfig, tracker, nowMs: START + s * 1000 }));
        if (got.includes('mistico.entrar')) mystic.push(s);
        if (got.includes('safari.entrar')) safariAt ??= s;
    }
    const gaps = mystic.slice(1).map((s, i) => s - mystic[i]);
    assert.deepEqual(gaps.slice(0, 4), [30, 120, 600, 1800]);
    assert.ok(safariAt > 0 && safariAt <= 120, `Safari em ${safariAt} s`);
});

test('Místico recusado: a Torre automática anda durante a espera', () => {
    const tracker = {};
    const config = { ...QUIET, autoMisticoEnter: true, autoTowerEnabled: true, autoTowerTarget: 10, autoTowerAvoidNearReset: false };
    const state = { ...mysticState, level: 500, items: { 70090: 1, 70000: 500 }, pokemons: [{ id: 1, slot: 0, hp: 10, maxHp: 10 }] };
    let towerAt = null;
    for (let s = 0; s < 300 && towerAt == null; s += 5) {
        const nowMs = START + s * 1000;
        evaluateHeadlessTick({ state, config, tracker, nowMs });
        if (evaluateAutoTowerEntry(state, { towerInfo: { ligada: true }, config, tracker, nowMs }).length) towerAt = s;
    }
    assert.ok(towerAt != null && towerAt <= 120, `Torre em ${towerAt} s`);
});

test('Místico que não saiu solta a trava e não conta tentativa; quem entrou zera a espera', () => {
    const tracker = {};
    const run = (state, s) => kinds(evaluateHeadlessTick({ state, config: mysticConfig, tracker, nowMs: START + s * 1000 }));
    assert.deepEqual(run(mysticState, 0), ['mistico.entrar']);
    forgetUnsentAction(tracker, { t: 'mistico.entrar' });
    assert.equal(Number(tracker.pendingTimedEntryUntil) > START, false);
    assert.equal(tracker.retries.mystic, undefined);
    assert.deepEqual(run(mysticState, 1), ['safari.entrar'], 'o Safari não espera o Místico');
    tracker.pendingTimedEntryUntil = 0;
    assert.deepEqual(run(mysticState, 40), ['mistico.entrar']);
    run({ ...mysticState, items: {}, mistico: { prazo: START + 90_000 } }, 45);
    assert.equal(tracker.retries.mystic, undefined);
});

// ---------- 3. Evolução para a Pokédex ----------
const evolve = (pokemons, extra = {}, { config = {}, tracker = {} } = {}) => evaluateAutoPokedexEvolve(
    { activeId: 1, pokemons, ...extra },
    pokemons.map((pk) => ({ pokemonId: pk.id, alvoId: 20, ready: true })),
    { autoPokedexEvolve: true, ...config }, tracker, START,
)[0]?.pokemonId ?? null;

test('Evolução para a Pokédex gasta o exemplar menos valioso, nunca o ativo nem os protegidos', () => {
    const plain = { speciesId: 19, level: 30, potencia: 1, quality: 1 };
    assert.equal(evolve([
        { ...plain, id: 1, slot: 0 },
        { ...plain, id: 2, slot: 1 },
        { ...plain, id: 3, potencia: 3 },
        { ...plain, id: 4, quality: 1.4 },
        { ...plain, id: 5, quality: 1.1 },
    ]), 5);
    const guarded = [
        { ...plain, id: 1 }, // ativo
        { ...plain, id: 2, slot: 2 },
        { ...plain, id: 3, anunciado: true },
        { ...plain, id: 4, ehTeste: true },
        { ...plain, id: 5, starter: true },
        { ...plain, id: 6, heldItemId: 70050 },
        { ...plain, id: 7 }, // coleção
        { ...plain, id: 8 }, // PvP
        { ...plain, id: 9 }, // fila do Treinador
        { ...plain, id: 10 }, // Raid
    ];
    const extra = { automation: { pokemonTravado: [7] } };
    const ctx = { config: { trainerQueue: [{ pokemonId: 9 }], raidPinnedIds: [10] }, tracker: { pvp: { time: [8] } } };
    assert.equal(evolve(guarded, extra, ctx), null);
    assert.equal(evolve([...guarded, { ...plain, id: 11, quality: 1.5 }], extra, ctx), 11);
});

test('Evolução para a Pokédex: espécie só com protegidos não trava a próxima da lista', () => {
    const pokemons = [{ id: 1, slot: 0 }, { id: 2 }];
    const list = [{ pokemonId: 1, alvoId: 20, ready: true }, { pokemonId: 2, alvoId: 30, ready: true }];
    assert.deepEqual(evaluateAutoPokedexEvolve({ activeId: 1, pokemons }, list, { autoPokedexEvolve: true }, {}, START),
        [{ t: 'pokemon.evoluir', pokemonId: 2, alvoId: 30 }]);
});

// ---------- 4. Troca de equipe ----------
test('Troca de equipe não acontece no Boss, na Arena Mística, na Torre nem no Safari', () => {
    const base = {
        level: 100, activeId: 1, huntSlug: 'kanto-1', diaSazonal: { tipo: 'WATER' },
        pokemons: [
            { id: 1, slot: 0, level: 105, hp: 0, maxHp: 100, morto: true, tipos: ['FIRE'] },
            { id: 2, slot: 1, level: 90, hp: 100, maxHp: 100, tipos: ['WATER'] },
        ],
    };
    const swaps = (state) => [
        evaluateSeasonalTeamSwap(state, {}, { autoSeasonalSwap: true }, {}, START).length,
        evaluateTeamAutoManage(state, {}, { autoTeamManage: true }, {}, START).length,
    ];
    assert.deepEqual(swaps(base), [1, 1]);
    for (const extra of [{ boss: { arena: { key: 'b' } } }, { mistico: { prazo: 1 } }, { torre: { andar: 2 } }, { safari: { dentro: true } }]) {
        assert.deepEqual(swaps({ ...base, ...extra }), [0, 0], JSON.stringify(extra));
    }
});

// ---------- 5 e 7. Prioridade de captura ----------
const fieldWith = (mobs, at = START) => {
    const field = createFieldTracker();
    field.applyCampoInit({ ts: at, slug: 'kanto-1', mobs }, at);
    return field;
};
const entersSafari = ({ balls, config = {}, field, nowMs = START }) => kinds(evaluateHeadlessTick({
    state: { items: { 70095: 6 }, loja: { lure: true }, huntSlug: 'kanto-1', balls, automation: {} },
    config: { ...QUIET, autoSafariSmart: true, ...config }, tracker: {}, field, nowMs,
})).includes('safari.entrar');

test('Caído só segura o Safari quando existe bola que a regra usaria', () => {
    const fallen = () => fieldWith([{ s: 1, n: 'Pidgey', nv: 5, x: true, xr: 25_000 }]);
    assert.equal(entersSafari({ balls: { 1: 10 }, field: fallen() }), false, 'com bola permitida, captura primeiro');
    assert.equal(entersSafari({ balls: { 5: 10 }, field: fallen() }), true, 'só Beast Ball no automático');
    assert.equal(entersSafari({ balls: { 4: 10 }, config: { ballMaxGoldPerThrow: 20 }, field: fallen() }), true, 'só Ultra acima do teto');
    assert.equal(entersSafari({ balls: { 5: 10 }, config: { preferredBall: 'beast' }, field: fallen() }), false);
});

test('Shiny de pé segura o Safari; o que já caiu e venceu, não', () => {
    const mob = { s: 1, n: 'Pidgey', nv: 5, sh: true };
    for (const caidosEnabled of [true, false]) {
        const config = { caidosEnabled };
        const balls = { 1: 10 };
        assert.equal(entersSafari({ balls, config, field: fieldWith([{ ...mob, x: false }]) }), false);
        const dead = fieldWith([{ ...mob, x: true, xr: 5_000 }]);
        assert.equal(entersSafari({ balls, config, field: dead, nowMs: START + 1_000 }), false);
        assert.equal(entersSafari({ balls, config, field: dead, nowMs: START + 6_000 }), true, `caidosEnabled ${caidosEnabled}`);
    }
});

test('Ajudantes de captura para o app: Shiny ainda capturável e bola permitida', () => {
    const live = { slot: 1, shiny: true, morto: false };
    assert.equal(engine.isCatchableShinyMob(live, START), true);
    assert.equal(engine.isCatchableShinyMob({ ...live, morto: true, expiraEm: START + 1 }, START), true);
    assert.equal(engine.isCatchableShinyMob({ ...live, morto: true, expiraEm: START }, START), false);
    assert.equal(engine.isCatchableShinyMob({ ...live, dono: 'x' }, START), false);
    assert.equal(engine.hasBallForCorpses([{ level: 5 }], { balls: { 5: 3 } }, {}), false);
    assert.equal(engine.hasBallForCorpses([{ level: 5, shiny: true }], { balls: { 5: 3 } }, {}), true);
    assert.equal(engine.hasBallForCorpses([], { balls: { 1: 3 } }, {}), false);
});

// ---------- 6. Aviso de poção ----------
test('Aviso "Revive sem poção forte" não aparece quando o bot já escolhe a poção', () => {
    const state = { level: 300, activeId: 1, pokemons: [{ id: 1, level: 200, maxHp: 5000 }], automation: {}, items: {} };
    const warned = (config) => computeModeWarnings({ state, config }).some((w) => w.code === 'revive-low-hp');
    assert.equal(warned({}), false);
    assert.equal(warned({ preferredPotionIds: [200] }), true);
});

// ---------- 8. auto.set ----------
test('auto.set recua quando o jogo guarda a lista de poções de outro jeito e volta quando algo muda', () => {
    const tracker = {};
    const at = [];
    const run = (s, potionIds, preferred) => kinds(evaluateHeadlessTick({
        state: { automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true, potionIds } },
        config: { ...QUIET, preferredPotionIds: preferred }, tracker, nowMs: START + s * 1000,
    })).includes('auto.set');
    for (let s = 0; s < 3600; s += 5) if (run(s, [203], [204, 203])) at.push(s);
    assert.deepEqual(at.slice(0, 4), [0, 5, 125, 725]);
    assert.ok(at.length <= 5, `${at.length} pedidos em 1 h`);
    assert.equal(run(3600, [203], [202, 203]), true, 'escolha nova sai na hora');
});

// ---------- 9 e 10. Pedido que não saiu ----------
test('Inscrição na Raid e no Showdown que não saiu tenta de novo na mesma janela', () => {
    const raid = { edicao: { id: 1, inscricoesDe: START - 1000, inscricoesAte: START + 120_000 } };
    const showdown = { campeonato: { id: 9, inscricoesDe: START - 1000, inscricoesAte: START + 120_000 } };
    const tracker = {};
    const run = (s) => kinds(evaluateHeadlessTick({
        state: { level: 200, items: { 70000: 1 }, raid, showdown }, tracker, nowMs: START + s * 1000,
        config: { ...QUIET, autoRaidEnroll: true, autoShowdownEnroll: true },
    }));
    assert.deepEqual(run(0), ['raid.inscrever', 'showdown.inscrever']);
    assert.deepEqual(run(30), [], 'enviado: espera a resposta');
    forgetUnsentAction(tracker, { t: 'raid.inscrever' });
    forgetUnsentAction(tracker, { t: 'showdown.inscrever', id: 9 });
    assert.deepEqual(run(5), [], 'sem repetir a cada mensagem');
    assert.deepEqual(run(31), ['raid.inscrever', 'showdown.inscrever']);
});

test('Pausa longa: o pedido repetido na fila conta uma vez, e nenhuma se ela for descartada', () => {
    const tracker = {};
    const run = (s) => evaluateHeadlessTick({
        state: { level: 200, passe: { ultimo: null, dia: 0 }, automation: {} },
        config: { ...QUIET, dailyPassEnabled: true }, tracker, nowMs: START + s * 1000,
    }).find((a) => a.t === 'passe.resgatar');
    assert.ok(run(0)); // saiu de verdade
    let queued = run(30);
    assert.equal(tracker.retries.pass.count, 2);
    for (const s of [150, 750, 2550]) {
        const again = run(s);
        if (!again) continue;
        engine.forgetReplacedTry(tracker, again);
        queued = again;
        assert.equal(tracker.retries.pass.count, 2);
    }
    forgetUnsentAction(tracker, queued);
    assert.equal(tracker.retries.pass.count, 1, 'sobra só a que saiu');
});

test('auto.set que não saiu não gasta as tentativas de devolver a captura do jogo', () => {
    const tracker = { savedAutoBall: { autoBallAteCapturar: true, autoBallSemParar: false } };
    const [action] = evaluateHeadlessTick({ state: { automation: {} }, config: QUIET, tracker, nowMs: START });
    assert.equal(action.t, 'auto.set');
    assert.equal(tracker.autoBallRestoreTries, 1);
    forgetUnsentAction(tracker, action);
    assert.equal(tracker.autoBallRestoreTries, 0);
    // Repetido enquanto espera na fila: também não gasta.
    for (let s = 10; s < 100; s += 10) {
        const [again] = evaluateHeadlessTick({ state: { automation: {} }, config: QUIET, tracker, nowMs: START + s * 1000 });
        assert.equal(again?.t, 'auto.set', `${s} s`);
        engine.forgetReplacedTry(tracker, again);
    }
    assert.equal(tracker.autoBallRestoreTries, 0);
    assert.equal(tracker.retries.autoSet, undefined);
});

// ---------- 11. Terminal ----------
async function runCli(script, durationS = 1) {
    const original = globalThis.WebSocket;
    const sockets = [];
    class FakeSocket {
        constructor() {
            this.readyState = 1;
            this.sent = [];
            this.on = {};
            sockets.push(this);
            queueMicrotask(() => this.emit('open', {}));
        }
        addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
        send(data) { this.sent.push(JSON.parse(data)); }
        close(code = 1000) { this.readyState = 3; this.emit('close', { code }); }
        emit(type, event) { for (const fn of this.on[type] || []) fn(event); }
        message(m) { this.emit('message', { data: JSON.stringify(m) }); }
    }
    globalThis.WebSocket = FakeSocket;
    try {
        const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const jwt = `${part({ alg: 'HS256' })}.${part({ sub: '1', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
        const done = runHeadlessFarm(['--nick', 'tester', '--token', jwt, '--no-lives', '--duration', String(durationS)],
            { disableBrowserProfileSync: true, humanize: false });
        await new Promise((r) => setTimeout(r, 40));
        script(sockets[0]);
        return { exit: await done, sockets };
    } finally {
        globalThis.WebSocket = original;
    }
}

test('Terminal: conta ou rede bloqueada pelo jogo encerra em vez de reconectar', async () => {
    const banned = await runCli((ws) => ws.message({ t: 'erro', chave: 'auth.contaBanida' }));
    assert.equal(banned.exit, 1);
    const network = await runCli((ws) => ws.close(4003));
    assert.equal(network.exit, 1);
    assert.equal(network.sockets.length, 1);
});

test('Terminal: quando o jogo pede calma, os comandos automáticos param', async () => {
    const estado = {
        noCentro: true, servidorAgora: Date.now(), automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true },
        pokemons: [{ id: 1, slot: 0, hp: 10, maxHp: 100 }],
    };
    const { sockets } = await runCli((ws) => {
        ws.message({ t: 'erro', chave: 'muitosPedidos' });
        ws.message({ t: 'welcome', estado });
    });
    const sent = sockets[0].sent.map((f) => f.t);
    assert.ok(sent.includes('hello') && sent.includes('cliente.economia'));
    assert.equal(sent.includes('centro.curar'), false);
    const free = await runCli((ws) => ws.message({ t: 'welcome', estado }));
    assert.ok(free.sockets[0].sent.some((f) => f.t === 'centro.curar'));
});
