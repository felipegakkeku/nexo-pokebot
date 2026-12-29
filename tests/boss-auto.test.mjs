import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { bossTeamPenalty, bossTokenReserve } from '../src/headless/boss-auto.mjs';

const START = Date.UTC(2026, 10, 17, 12); // dia zero da rotação: em cada região, posição 1 dá Mega
const TOKEN = 70000;
const team = (level = 700, hp = 100) => [0, 1, 2, 3, 4, 5].map((slot) => ({ id: slot + 1, speciesId: 1, level, slot, hp, maxHp: 100 }));
const ficha = (key, posicao, nivel) => ({ key, posicao, minNivelTreinador: nivel, teamLevel: nivel, equipeIdeal: 6, entrada: { itemId: TOKEN, qtd: 1, nome: 'Boss Token' } });
const BOSSES = [
    ficha('articuno', 0, 300), ficha('moltres', 1, 300), ficha('zapdos', 2, 300),
    ficha('suicune', 0, 650), ficha('entei', 1, 650), ficha('raikou', 2, 650),
];
const quiet = {
    disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, disableAdvisor: true, persistRuntimeState: false,
};

function engine(t, { config = {}, estado = {} } = {}) {
    const clock = { now: START };
    const sent = [];
    let ws = null;
    const controller = createHeadlessController({
        ...quiet, configPath: null, nowFn: () => clock.now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: { restockEnabled: false, preyEnabled: false, dailyPassEnabled: false, liveEnabled: false, targetHuntSlug: 'h1', autoBossEnabled: true, autoBossReserveTokens: 3, ...config },
        resolveSession: () => ({ nick: 'Ash', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => (ws = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); }, close() { this.readyState = 3; } }),
    });
    t.after(() => controller.stop());
    const receive = (m) => ws.onmessage({ data: JSON.stringify(m) });
    controller.start();
    ws.onopen();
    receive({ t: 'welcome', agora: START, hunts: [{ slug: 'h1', nome: 'H1', nivel: 10 }, { slug: 'h2', nome: 'H2', nivel: 20 }], bossesJogaveis: BOSSES,
        bossesCatalogo: BOSSES.map((b) => ({ key: b.key, name: b.key.toUpperCase() })),
        estado: { cheio: true, nick: 'Ash', level: 700, gold: 1000, activeId: 1, noCentro: false, huntSlug: 'h1', centroLivreEm: 0,
            balls: { 1: 500 }, items: { 200: 10, 205: 5, [TOKEN]: 5 }, boss: { vitorias: {} },
            automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true }, pokemons: team(), ...estado } });
    const acc = { controller, clock, sent, receive, of: (k) => sent.filter((f) => f.t === k), estado: (e) => receive({ t: 'estado', estado: e }) };
    acc.pass = (seconds, e = {}) => { for (let i = 0; i < seconds; i += 1) { clock.now += 1_000; acc.estado({ gold: 1000 + (clock.now % 997), ...e }); } };
    acc.logs = () => controller.getSnapshot({ includeHunts: false }).logs.map((l) => l.text);
    /** Entra na arena, luta e volta ao Centro. */
    acc.fight = ({ tokens, win }) => {
        acc.estado({ noCentro: false, huntSlug: null, boss: { arena: { slot: 0 }, vitorias: {} }, items: { 200: 10, 205: 5, [TOKEN]: tokens } });
        acc.pass(20);
        acc.receive({ t: 'batalha', ev: [win ? { k: 'bossMorto', key: 'entei', nome: 'Entei', drops: [] } : { k: 'bossPerdeu', nome: 'Entei' }] });
        acc.estado({ noCentro: true, huntSlug: null, boss: { arena: null, vitorias: {} }, pokemons: team(700, 40) });
    };
    return acc;
}

test('Auto-Boss: vai ao Centro, espera a cura e desafia o boss do prêmio, sem a repetição VIP', (t) => {
    const acc = engine(t);
    acc.pass(3);
    assert.equal(acc.of('centro.ir').length, 1);
    assert.equal(acc.of('boss.entrar').length, 0);
    acc.estado({ noCentro: true, huntSlug: null, pokemons: team(700, 40) });
    acc.pass(8);
    assert.ok(acc.of('centro.curar').length >= 1);
    assert.equal(acc.of('boss.entrar').length, 0, 'equipe ferida não entra');
    assert.equal(acc.of('hunt.select').length, 0, 'a volta à hunt espera');
    acc.estado({ pokemons: team() });
    acc.pass(1);
    assert.deepEqual(acc.of('boss.entrar'), [{ t: 'boss.entrar', key: 'entei' }]);
    assert.equal(acc.of('boss.auto').length, 0);
});

test('Auto-Boss: repete depois da vitória com 10 s de espera, para na reserva e volta à hunt', (t) => {
    const acc = engine(t);
    acc.pass(3);
    acc.estado({ noCentro: true, huntSlug: null });
    acc.pass(1);
    acc.fight({ tokens: 4, win: true });
    acc.estado({ pokemons: team() });
    acc.pass(9);
    assert.equal(acc.of('boss.entrar').length, 1);
    acc.pass(5);
    assert.equal(acc.of('boss.entrar').length, 2);
    acc.fight({ tokens: 3, win: true });
    acc.estado({ pokemons: team() });
    acc.pass(30);
    assert.equal(acc.of('boss.entrar').length, 2, 'sobrou só a reserva');
    assert.deepEqual(acc.of('hunt.select').at(-1), { t: 'hunt.select', slug: 'h1' });
});

test('Auto-Boss: derrota encerra o dia e a conta volta à hunt', (t) => {
    const acc = engine(t, { estado: { items: { 200: 10, 205: 5, [TOKEN]: 50 } } });
    acc.pass(3);
    acc.estado({ noCentro: true, huntSlug: null });
    acc.pass(1);
    acc.fight({ tokens: 49, win: false });
    acc.estado({ pokemons: team() });
    acc.pass(60);
    assert.equal(acc.of('boss.entrar').length, 1);
    assert.ok(acc.of('hunt.select').length > 0);
    assert.ok(acc.logs().some((l) => l.includes('terminou sem vitória')));
    acc.estado({ noCentro: false, huntSlug: 'h1' });
    acc.clock.now = Date.UTC(2026, 10, 17, 21, 0, 5); // passou das 18h
    acc.pass(5);
    assert.equal(acc.of('centro.ir').length, 2);
});

test('Auto-Boss: jogo que não abre a luta é tentado 2 vezes e a conta volta a farmar', (t) => {
    const acc = engine(t);
    acc.pass(3);
    acc.estado({ noCentro: true, huntSlug: null });
    acc.pass(90);
    assert.equal(acc.of('boss.entrar').length, 2);
    assert.ok(acc.of('hunt.select').length > 0);
});

test('Auto-Boss: não age na reserva, com a repetição do jogo ligada nem no Centro escolhido pela pessoa', (t) => {
    const reserve = engine(t, { estado: { items: { 200: 10, [TOKEN]: 3 } } });
    reserve.pass(20);
    assert.equal(reserve.of('centro.ir').length, 0);
    assert.ok(reserve.logs().some((l) => l.includes('tem 3 Boss Tokens e guarda 3')));

    const native = engine(t, { estado: { boss: { auto: true, autoKey: 'raikou', vitorias: {} } } });
    native.pass(20);
    assert.equal(native.of('centro.ir').length + native.of('boss.entrar').length + native.of('boss.auto').length, 0);

    const parked = engine(t, { estado: { noCentro: true, huntSlug: null } });
    parked.pass(20);
    assert.equal(parked.of('boss.entrar').length, 0);
});

test('Auto-Boss: equipe fraca desce de região em vez de apanhar', (t) => {
    const acc = engine(t, { estado: { pokemons: team(400) } });
    acc.pass(3);
    acc.estado({ noCentro: true, huntSlug: null });
    acc.pass(1);
    assert.equal(acc.of('boss.entrar')[0]?.key, 'moltres');
    assert.equal(bossTeamPenalty({ pokemons: team(650) }, BOSSES[3]), 1);
    assert.ok(bossTeamPenalty({ pokemons: team(400) }, BOSSES[3]) > 2);
});

test('Auto-Boss: a reserva é a maior entre a dele, a da Torre e a da Raid', () => {
    assert.equal(bossTokenReserve({}), 10);
    assert.equal(bossTokenReserve({ autoBossReserveTokens: 0 }), 0);
    assert.equal(bossTokenReserve({ autoBossReserveTokens: 0, autoRaidEnroll: true }), 1);
    assert.equal(bossTokenReserve({ autoBossReserveTokens: 2, autoTowerReserveTokens: 7 }), 7);
});

test('Auto-Boss: quem já tinha ligado fica desligado uma vez, com aviso, e pode religar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-boss-'));
    const configPath = join(dir, 'config.json');
    const open = () => createHeadlessController({ ...quiet, cwd: dir, configPath });
    const read = (c) => { const s = c.getSnapshot({ includeHunts: false }); return { on: s.config.autoBossEnabled, reserve: s.config.autoBossReserveTokens, told: s.logs.some((l) => l.text.includes('Auto-Boss foi desligado')) }; };
    try {
        writeFileSync(configPath, JSON.stringify({ autoBossEnabled: true, autoBossPrize: 'tm' }));
        let c = open();
        assert.deepEqual(read(c), { on: false, reserve: 10, told: true });
        c.stop();
        assert.equal(JSON.parse(readFileSync(configPath, 'utf8')).autoBossPrize, 'tm');
        c = open();
        assert.deepEqual(read(c), { on: false, reserve: 10, told: false });
        c.updateConfig({ autoBossEnabled: true });
        c.stop();
        c = open();
        assert.deepEqual(read(c), { on: true, reserve: 10, told: false });
        c.stop();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('Auto-Boss: depois de uma luta aberta pela pessoa também espera o intervalo do jogo', (t) => {
    const acc = engine(t, { estado: { noCentro: false, huntSlug: null, boss: { arena: { slot: 0 }, vitorias: {} } } });
    acc.pass(5);
    acc.estado({ noCentro: true, huntSlug: null, boss: { arena: null, vitorias: {} }, pokemons: team() });
    acc.pass(9);
    assert.equal(acc.of('boss.entrar').length, 0);
    acc.pass(6);
    assert.equal(acc.of('boss.entrar').length, 1);
});
