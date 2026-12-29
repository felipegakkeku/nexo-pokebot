import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { SPEND_LEDGER_FILE, checkListingRenewal, createSpendLedger } from '../src/headless/spend-ledger.mjs';

const START = Date.UTC(2026, 11, 10, 15, 0, 0);
const rule = (over = {}) => ({
    id: 'r1', kind: 'item', itemId: 70011, itemName: 'Frag. Chave', currency: 'gold',
    maxPrice: 1_000, maxQty: 5, boughtQty: 0, autoBuy: true, enabled: true, ...over,
});

/** Controlador ligado a um servidor falso; `restart` abre outro na mesma pasta, como um reinicio do app. */
async function openGame(t, { config = {}, estado = {} } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-sniper-'));
    const clock = { now: START };
    let current = null;
    const open = async (initialConfig) => {
        const frames = [];
        let ws = null;
        const controller = createHeadlessController({
            cwd: dir,
            autoLoginOnMissingSession: false,
            disableBrowserProfileSync: true,
            marketQueryGapMs: 0,
            marketBuyWaitMs: 0,
            liveRunner: async () => {},
            liveDisposer: () => {},
            nowFn: () => clock.now,
            resolveSession: () => ({
                nick: 'Gake', token: 'tok-secreto', provedor: 'google', dispositivo: 'uuid-1',
                payload: { nick: 'Gake', contaId: 1, provedor: 'google', exp: START + 90 * 86_400_000 },
                source: 'cache', cachePath: join(dir, 'sess.json'),
            }),
            wsFactory: () => {
                ws = {
                    readyState: 1,
                    send(raw) { frames.push(JSON.parse(raw)); },
                    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); },
                };
                queueMicrotask(() => {
                    ws.onopen?.();
                    ws.onmessage?.({ data: JSON.stringify({
                        t: 'welcome',
                        mercado: { catalogo: [{ id: 70011, nome: 'Frag. Chave', categoria: 'outland' }] },
                        estado: {
                            cheio: true, id: 1, nick: 'Gake', level: 50, gold: 10_000_000, orbs: 1_000, activeId: 10,
                            items: {}, pokemons: [{ id: 10, nome: 'Charizard', level: 200, slot: 0 }], ...estado,
                        },
                    }) });
                });
                return ws;
            },
        });
        if (initialConfig) controller.updateConfig(initialConfig);
        await controller.start();
        await new Promise((r) => setTimeout(r, 30));
        current = {
            controller, frames, setReady: (ready) => { ws.readyState = ready ? 1 : 2; },
            emit: (message) => ws.onmessage?.({ data: JSON.stringify(message) }),
            offer: (linhas, moeda = 'gold') => ws.onmessage?.({ data: JSON.stringify({ t: 'market', aba: 'item', itemId: 70011, moeda, linhas }) }),
            buys: () => frames.filter((f) => f.t === 'market.comprar'),
            bought: (id, qtd) => ws.onmessage?.({ data: JSON.stringify({ t: 'batalha', ev: [{ k: 'marketComprado', id, qtd }] }) }),
            rule: (id = 'r1') => controller.getSnapshot({ includeHunts: false }).sniper.rules.find((r) => r.id === id),
            logs: () => controller.getSnapshot({ includeHunts: false }).logs.map((l) => l.message ?? l.text ?? l.msg),
        };
        return current;
    };
    t.after(async () => {
        await current?.controller.stop();
        rmSync(dir, { recursive: true, force: true });
    });
    const game = await open({ sniperEnabled: true, sniperRules: [rule()], ...config });
    return {
        dir, clock, game,
        restart: async () => { await current.controller.stop(); return open(null); },
    };
}
const listing = (id, preco, qtd = 1) => ({ id, vendedorId: 99, vendedor: 'Loja', preco, qtd });
const sweep = (game) => game.emit({ t: 'estado', estado: { level: 50 } });

test('compra sem resposta sobrevive ao reinicio, pausa so a regra dela e a confirmacao tardia conta uma vez', async (t) => {
    const env = await openGame(t, { config: { sniperRules: [rule(), rule({ id: 'r2', currency: 'orb', maxPrice: 10 })] } });
    env.game.offer([listing('a1', 100, 2)]);
    assert.equal(env.game.buys().length, 1);
    const file = join(env.dir, SPEND_LEDGER_FILE);
    assert.ok(existsSync(file));
    assert.doesNotMatch(readFileSync(file, 'utf8'), /tok-secreto|token/i);

    const again = await env.restart();
    assert.equal(again.rule().pendingQty, 2);
    env.clock.now += 11 * 60_000;
    sweep(again);
    assert.equal(again.rule().held, true);
    assert.equal(again.rule().pendingQty, 2, 'passados 10 min a reserva continua');
    assert.equal(again.logs().filter((m) => /sem resposta da compra/.test(m)).length, 1);

    again.offer([listing('a2', 100, 1)]);
    assert.equal(again.buys().length, 0);
    again.offer([listing('b1', 5, 1)], 'orb');
    assert.equal(again.buys().length, 1, 'a outra regra segue comprando');

    again.bought('a1', 2);
    again.bought('a1', 2);
    assert.equal(again.rule().boughtQty, 2);
    assert.equal(again.rule().held, false);
    again.offer([listing('a3', 100, 9)]);
    assert.equal(again.buys().at(-1).qtd, 3, 'so o que falta para o maximo');
});

test('liberar a regra devolve a reserva e ainda reconhece a confirmacao tardia', async (t) => {
    const env = await openGame(t);
    env.game.offer([listing('a1', 100, 2)]);
    assert.equal(env.game.controller.triggerAction('sniper-rule-release', { ruleId: 'r1' }), false, 'antes de vencer nao libera');
    env.clock.now += 2 * 60_000;
    sweep(env.game);
    assert.equal(env.game.rule().held, true);
    assert.equal(env.game.controller.triggerAction('sniper-rule-release', { ruleId: 'r1' }), true);
    assert.deepEqual([env.game.rule().held, env.game.rule().pendingQty], [false, 0]);
    const again = await env.restart();
    again.bought('a1', 2);
    assert.equal(again.rule().boughtQty, 2);
});

test('varios anuncios: uma compra por busca e a busca se repete para o proximo', async (t) => {
    const env = await openGame(t);
    const queries = () => env.game.frames.filter((f) => f.t === 'market.item').length;
    env.game.offer([listing('a1', 100, 2), listing('a2', 110, 3)]);
    assert.deepEqual(env.game.buys().map((f) => [f.id, f.qtd]), [['a1', 2]]);
    assert.equal(queries(), 1, 'sobrou anuncio: pede a lista de novo');
    env.game.offer([listing('a2', 110, 3)]);
    assert.deepEqual(env.game.buys().map((f) => [f.id, f.qtd]), [['a1', 2], ['a2', 3]]);
    assert.equal(queries(), 1, 'nada mais a comprar: nao repete');
    env.game.bought('a2', 3);
    env.game.bought('a1', 2);
    assert.deepEqual([env.game.rule().boughtQty, env.game.rule().pendingQty], [5, 0]);
});

test('pedido que nao saiu nao reserva nem aparece como enviado', async (t) => {
    const env = await openGame(t);
    env.game.setReady(false);
    env.game.offer([listing('a1', 100, 2)]);
    env.game.setReady(true);
    assert.equal(env.game.rule().pendingQty, 0);
    assert.ok(!env.game.logs().some((m) => /pediu a compra/.test(m)));
});

test('ligar, pausar, criar e apagar regra nao desfaz uma compra ja contada', async (t) => {
    const { game } = await openGame(t);
    game.offer([listing('a1', 100, 2)]);
    game.bought('a1', 2);
    const { controller } = game;
    controller.updateConfig({ sniperRuleEdit: { id: 'r1', autoBuy: false, boughtQty: 0 } });
    controller.updateConfig({ sniperRuleEdit: { id: 'r1', enabled: false } });
    controller.updateConfig({ sniperRuleAdd: rule({ id: 'r2', boughtQty: 4 }) });
    assert.deepEqual([game.rule().boughtQty, game.rule().autoBuy, game.rule().enabled], [2, false, false]);
    assert.equal(game.rule('r2').boughtQty, 0);
    controller.updateConfig({ sniperRuleRemove: 'r2' });
    assert.equal(game.rule('r2'), undefined);
    assert.equal(game.rule().boughtQty, 2);
});

test('livro de gastos ilegivel comeca vazio e avisa', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-ledger-'));
    try {
        const filePath = join(dir, SPEND_LEDGER_FILE);
        writeFileSync(filePath, '{quebrado');
        const seen = [];
        const ledger = createSpendLedger({ filePath, onRecovered: (_path, recovered) => seen.push(recovered) });
        assert.equal(ledger.pending.size, 0);
        assert.deepEqual(seen, [false]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('teto diario: para no limite, avisa uma vez, sobrevive ao reinicio e zera no dia seguinte', async (t) => {
    const env = await openGame(t, { config: { sniperDailyMaxGold: 1_000, sniperRules: [rule({ maxQty: 0 })] } });
    env.game.offer([listing('a1', 300, 9)]);
    assert.equal(env.game.buys()[0].qtd, 3);
    env.game.offer([listing('a2', 300, 1)]);
    env.game.offer([listing('a3', 300, 1)]);
    assert.equal(env.game.buys().length, 1);
    assert.equal(env.game.logs().filter((m) => /teto diário de 1\.000 gold/.test(m)).length, 1);
    env.game.bought('a1', 3);

    const again = await env.restart();
    again.offer([listing('a4', 300, 1)]);
    assert.equal(again.buys().length, 0);
    assert.equal(again.controller.getSnapshot({ includeHunts: false }).sniper.spentToday.gold, 900);
    env.clock.now += 86_400_000;
    again.offer([listing('a5', 300, 1)]);
    assert.equal(again.buys().length, 1);
});

test('teto diario: sorteio perdido devolve o valor e cada moeda tem o seu', async (t) => {
    const { game } = await openGame(t, {
        config: { sniperDailyMaxGold: 500, sniperRules: [rule(), rule({ id: 'r2', currency: 'orb', maxPrice: 10, maxQty: 0 })] },
    });
    game.offer([listing('a1', 500, 1)]);
    game.offer([listing('a2', 500, 1)]);
    game.offer([listing('b1', 10, 50)], 'orb');
    assert.deepEqual(game.buys().map((f) => f.id), ['a1', 'b1']);
    game.emit({ t: 'batalha', ev: [{ k: 'mktSorteio', fase: 'fim', id: 'a1', ok: false, perdeu: true }] });
    game.offer([listing('a3', 500, 1)]);
    assert.equal(game.buys().at(-1).id, 'a3');
});

test('renovacao: para no teto das diarias, avisa uma vez e nao repete o pedido da mesma validade', async (t) => {
    const env = await openGame(t, { config: { sniperEnabled: false, autoExtendListings: true, autoExtendMaxFeePct: 25 } });
    const DAY = 86_400_000;
    let expiraEm = START + 3_600_000;
    const show = (game) => game.emit({ t: 'market', aba: 'meus', linhas: [{ id: 7, preco: 1_000_000, qtd: 1, moeda: 'gold', expiraEm }] });
    const renewals = (game) => game.frames.filter((f) => f.t === 'market.estender').length;
    show(env.game);
    assert.equal(renewals(env.game), 1);
    env.clock.now += 6 * 60_000;
    sweep(env.game);
    assert.equal(renewals(env.game), 1, 'sem lista nova o pedido nao se repete');

    const again = await env.restart();
    for (let i = 0; i < 4; i++) {
        env.clock.now += DAY;
        expiraEm += DAY;
        show(again);
    }
    // Diaria de 100 mil: 1 antes do reinicio e mais 1 cabem em 25% de 1 milhao; a terceira passaria.
    assert.equal(renewals(again), 1);
    assert.equal(again.logs().filter((m) => /Renovação do anúncio #7 parou/.test(m)).length, 1);
});

test('renovacao: regras de repeticao, preco ausente e anuncio em gemas', () => {
    const now = START;
    const base = { listing: { preco: 1_000_000, qtd: 2 }, expiry: now + 1_000, fee: 100_000, maxPct: 25, now };
    const first = checkListingRenewal(base).next;
    assert.deepEqual([first.paid, first.tries], [100_000, 1]);
    const later = now + 6 * 60_000;
    assert.deepEqual(checkListingRenewal({ ...base, previous: first, now: later, listAt: now }), {});
    const retry = checkListingRenewal({ ...base, previous: first, now: later, listAt: later }).next;
    assert.deepEqual([retry.paid, retry.tries], [100_000, 2], 'repetir nao conta outra diaria');
    assert.match(checkListingRenewal({ ...base, previous: { ...retry, tries: 3 }, now: later * 2, listAt: later * 2 }).stop, /não confirmou/);
    assert.match(checkListingRenewal({ ...base, listing: {} }).stop, /preço/);
    const gem = { ...base, listing: { preco: 5, moeda: 'orb' } };
    assert.ok(checkListingRenewal(gem).next);
    assert.match(checkListingRenewal({ ...gem, previous: { ...first, renewals: 7, expiry: now } }).stop, /gemas/);
});

test('Resgatar tudo respeita o minimo de pontos e o boost ativo do Sacrificio', async (t) => {
    const env = await openGame(t, { config: { autoSacrificeMinPts: 250 }, estado: { automation: { sacrificio: { pts: 200 } } } });
    const { game } = env;
    const redeemed = () => game.frames.filter((f) => f.t === 'sacrificio.resgatar').length;
    game.controller.triggerAction('claim-all');
    assert.equal(redeemed(), 0);
    game.controller.updateConfig({ autoSacrificeMinPts: 125 });
    game.emit({ t: 'estado', estado: { automation: { sacrificio: { pts: 200, ate: env.clock.now + 3_600_000 } } } });
    game.controller.triggerAction('claim-all');
    assert.equal(redeemed(), 0);
    game.emit({ t: 'estado', estado: { automation: { sacrificio: { pts: 200, ate: 0 } } } });
    game.controller.triggerAction('claim-all');
    game.controller.triggerAction('claim-all');
    assert.equal(redeemed(), 1, 'dois cliques seguidos nao gastam duas vezes');
});

test('lista antiga de anuncios nao volta por cima da atual', async (t) => {
    const old = { id: 7, preco: 1_000, qtd: 1, moeda: 'gold', expiraEm: START + 3_600_000 };
    const { game } = await openGame(t, { estado: { meusAnuncios: [old] } });
    const total = () => game.controller.getSnapshot({ includeHunts: false }).gameIntel.ownListings.total;
    assert.equal(total(), 1);
    game.emit({ t: 'market', aba: 'meus', linhas: [] });
    sweep(game);
    assert.equal(total(), 0);
});

test('compra confirmada com o disco recusando a config nao libera outra compra nem perde a contagem', async (t) => {
    const { dir, game } = await openGame(t);
    const configFile = join(dir, '.pokebot-headless-config.json');
    assert.ok(existsSync(configFile));
    game.offer([listing('a1', 100, 2)]);
    assert.equal(game.buys().length, 1);

    // Uma pasta no lugar do arquivo faz toda gravacao da config falhar.
    rmSync(configFile);
    mkdirSync(configFile);
    game.bought('a1', 2);
    assert.equal(game.rule().boughtQty, 2);

    game.offer([listing('a2', 100, 1)]);
    assert.equal(game.buys().length, 1, 'sem a contagem no disco nada novo e comprado');
    game.controller.triggerAction('reload-session');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(game.rule().boughtQty, 2, 'reler a config nao devolve a contagem antiga');
    const ledger = JSON.parse(readFileSync(join(dir, SPEND_LEDGER_FILE), 'utf8'));
    assert.equal(ledger.pending.length, 1, 'a reserva continua no arquivo para um reinicio');

    rmSync(configFile, { recursive: true });
    sweep(game);
    assert.equal(JSON.parse(readFileSync(configFile, 'utf8')).sniperRules[0].boughtQty, 2);
    assert.equal(JSON.parse(readFileSync(join(dir, SPEND_LEDGER_FILE), 'utf8')).pending.length, 0);
    game.offer([listing('a3', 100, 1)]);
    assert.equal(game.buys().length, 2, 'com o disco de volta a compra automatica continua');
});

const aviso = (game, msg) => game.emit({ t: 'batalha', ev: [{ k: 'aviso', msg }] });
const lastCheck = (game) => game.frames.filter((f) => f.t === 'market.historicoCompras').at(-1);
const history = (game, linhas, over = {}) => {
    const { seq, pagina } = lastCheck(game);
    game.emit({ t: 'market', aba: 'historicoCompras', seq, pagina, porPagina: 30, total: linhas.length, linhas, ...over });
};
const boughtRow = (em, over = {}) => ({ tipo: 'item', itemId: 70011, qtd: 2, bruto: 200, moeda: 'gold', vendedor: 'Loja', em, ...over });
const spentGold = (game) => game.controller.getSnapshot({ includeHunts: false }).sniper.spentToday.gold;

test('recusa que o jogo manda como aviso libera na hora, com o motivo, e uma confirmacao tardia ainda conta', async (t) => {
    const { game } = await openGame(t);
    game.offer([listing('a1', 100, 2)]);
    assert.equal(spentGold(game), 200);
    aviso(game, 'market.sorteio');
    aviso(game, 'kyc.aprovadoToast');
    assert.equal(game.rule().pendingQty, 2, 'entrar no sorteio nao e recusa');
    aviso(game, 'market.retencao');
    assert.deepEqual([game.rule().pendingQty, game.rule().held, spentGold(game)], [0, false, 0]);
    assert.ok(game.logs().some((m) => /não conseguiu comprar .*ainda está em retenção/.test(m)));
    game.offer([listing('a1', 100, 2)]);
    assert.equal(game.buys().length, 1, 'o mesmo anuncio espera');
    game.offer([listing('a2', 100, 1)]);
    assert.equal(game.buys().length, 2, 'a regra segue comprando');
    game.bought('a1', 2);
    assert.equal(game.rule().boughtQty, 2);
    assert.equal(spentGold(game), 300);
});

test('recusa repetida pelo resultado do sorteio nao devolve o valor duas vezes', async (t) => {
    const { game } = await openGame(t);
    game.offer([listing('a1', 100, 2)]);
    aviso(game, 'market.retencao');
    game.offer([listing('a2', 100, 3)]);
    assert.equal(spentGold(game), 300);
    game.emit({ t: 'batalha', ev: [{ k: 'mktSorteio', id: 'a1', fase: 'fim', ok: false }] });
    assert.equal(spentGold(game), 300);
});

test('Colecao cheia segura so as compras de Pokemon por um tempo', async (t) => {
    const { game, clock } = await openGame(t, { config: { sniperRules: [
        rule({ maxQty: 0 }), rule({ id: 'pk', kind: 'pokemon', speciesId: 0, minLevel: 1, maxPrice: 5_000 }),
    ] } });
    const offerPokemon = (id) => game.emit({ t: 'market', aba: 'vitrine', linhas: [
        { tipo: 'pokemon', id, vendedorId: 88, vendedor: 'Loja', preco: 2_000, moeda: 'gold', ficha: { speciesId: 248, nome: 'Tyranitar', level: 250 } },
    ] });
    offerPokemon('p1');
    assert.deepEqual(game.buys().map((f) => f.id), ['p1']);
    aviso(game, 'teto.compraColecaoCheia');
    assert.ok(game.logs().some((m) => /Coleção está cheia\. A compra automática de Pokémon volta a tentar em 10 min/.test(m)));
    offerPokemon('p2');
    game.offer([listing('a2', 100, 1)]);
    assert.deepEqual(game.buys().map((f) => f.id), ['p1', 'a2'], 'item segue comprando');
    clock.now += 11 * 60_000;
    offerPokemon('p3');
    assert.equal(game.buys().at(-1).id, 'p3');
});

test('sem resposta: confere sozinho no historico, conta a compra feita e libera a que nao aconteceu', async (t) => {
    const env = await openGame(t);
    env.game.offer([listing('a1', 100, 2)]);
    const at = env.clock.now;
    env.clock.now += 2 * 60_000;
    sweep(env.game);
    assert.deepEqual([env.game.rule().held, env.game.rule().checking], [true, true]);
    history(env.game, [boughtRow(at + 1_000)]);
    assert.deepEqual([env.game.rule().boughtQty, env.game.rule().held], [2, false]);

    env.game.offer([listing('a2', 100, 2)]);
    env.clock.now += 2 * 60_000;
    sweep(env.game);
    history(env.game, [boughtRow(at + 1_000)]);
    assert.deepEqual([env.game.rule().boughtQty, env.game.rule().held, env.game.rule().pendingQty], [2, false, 0]);
    env.game.offer([listing('a3', 100, 1)]);
    assert.equal(env.game.buys().length, 3, 'volta a comprar sem ninguem liberar');
});

test('sem resposta: pagina que nao alcanca a compra pede a proxima e, sem conclusao, a pessoa decide', async (t) => {
    const env = await openGame(t);
    env.game.offer([listing('a1', 100, 2)]);
    const at = env.clock.now;
    env.clock.now += 20 * 60_000;
    sweep(env.game);
    history(env.game, [boughtRow(at + 15 * 60_000, { vendedor: 'Outro' })], { total: 90 });
    assert.equal(lastCheck(env.game).pagina, 1);
    assert.equal(env.game.rule().held, true);
    for (let i = 0; i < 12; i++) {
        env.clock.now += 31 * 60_000;
        sweep(env.game);
    }
    assert.deepEqual([env.game.rule().held, env.game.rule().checking], [true, false]);
    assert.equal(env.game.logs().filter((m) => /não deu para confirmar/.test(m)).length, 1);
    assert.equal(env.game.controller.triggerAction('sniper-rule-release', { ruleId: 'r1' }), true);
});

test('avisos do Sniper: cala so o que foi desligado', async (t) => {
    const { game } = await openGame(t, { config: { sniperNotifyFound: false, sniperRules: [rule({ autoBuy: false })] } });
    game.offer([listing('a1', 100, 2)]);
    assert.ok(!game.logs().some((m) => /Sniper encontrou/.test(m)));
    assert.equal(game.controller.getSnapshot({ includeHunts: false }).sniper.recentHits.length, 1);
    game.controller.updateConfig({ sniperNotifyFound: true, sniperNotifyProgress: false, sniperRules: [rule()] });
    game.offer([listing('a2', 100, 1)]);
    assert.ok(!game.logs().some((m) => /pediu a compra/.test(m)));
    game.bought('a2', 1);
    assert.ok(game.logs().some((m) => /Sniper comprou/.test(m)));
});
