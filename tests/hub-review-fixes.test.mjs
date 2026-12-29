// Regressões da revisão de 29/12: fila de telas, Raid, Resgatar tudo, reserva do Sniper, Torre, Boss e captura em sequência.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { createActionPace } from '../src/headless/action-pace.mjs';
import { decideDrop } from '../src/headless/drop-router.mjs';
import { createHumanPace } from '../src/headless/human-timing.mjs';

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

test('Repor agora não compra de novo o item que esperava a vez de tela entre as contas', (t) => {
    const menuPace = createActionPace({ gapMs: 1500, gapJitterMs: 2600, rand: rng(99) });
    const accounts = [1, 2, 3, 4, 5, 6].map((seed) => account(t, {
        seed, options: { menuPace }, estado: { balls: {}, items: {} },
        config: { restockEnabled: true, targetBalls: 100, minBalls: 25, targetPotions: 100, minPotions: 20, targetRevives: 50, minRevives: 10 },
        onSend(frame, acc) {
            if (frame.t !== 'shop.buy') return;
            setTimeout(() => {
                const stock = frame.kind === 'ball' ? 'balls' : 'items';
                acc.update({ [stock]: { ...acc.state[stock], [frame.id]: (acc.state[stock][frame.id] || 0) + frame.qty } });
            }, 250);
        },
    }));
    for (const acc of accounts) acc.welcome();
    for (let s = 0; s < 60; s++) {
        advance(1000);
        for (const acc of accounts) acc.update();
        if (s === 6) accounts[0].controller.triggerAction('restock');
    }
    for (const acc of accounts) {
        const ids = acc.of('shop.buy').map((f) => `${f.kind}${f.id}`);
        assert.ok(ids.length > 0);
        assert.equal(new Set(ids).size, ids.length, `${acc.state.nick}: ${ids}`);
    }
});

test('Resgatar tudo leva o Sacrifício que esperava a pausa, uma vez só', (t) => {
    const breath = pacedBreath();
    const automation = { sacrificio: { pts: 300, ate: 0 } };
    const acc = account(t, { options: { humanPace: breath.pace }, config: { autoSacrificeRedeem: true, autoSacrificeMinPts: 250 }, estado: { automation } });
    breath.until = Date.now() + 240_000;
    acc.welcome();
    for (let i = 0; i < 330; i++) {
        advance(1000);
        acc.update();
        if (i === 60) {
            assert.equal(acc.of('sacrificio.resgatar').length, 0);
            acc.controller.triggerAction('claim-all');
            automation.sacrificio = { pts: 0, ate: Date.now() + 3_600_000 };
        }
    }
    assert.equal(acc.of('sacrificio.resgatar').length, 1);
    assert.ok(!acc.logs().some((l) => /sem Sacrifício/.test(l)));
});

test('Equipe de Raid salva pela pessoa não é trocada pela automática que esperava', (t) => {
    const breath = pacedBreath();
    const now = Date.now();
    const raid = { edicao: { id: 9, inscricoesDe: now - 7_200_000, inscricoesAte: now + 3_600_000, equipeAte: now + 7_200_000 }, eu: { inscrito: true, equipeIds: [] } };
    const pokemons = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id, speciesId: id, level: 100 + id * 10, slot: id === 1 ? 0 : null, hp: 100, maxHp: 100 }));
    const acc = account(t, { seed: 2, options: { humanPace: breath.pace }, config: { autoRaidTeam: true }, estado: { raid, pokemons } });
    acc.welcome();
    for (let i = 0; i < 330; i++) {
        advance(1000);
        acc.update();
        if (i === 1) breath.until = Date.now() + 240_000;
        if (i === 30) {
            acc.controller.triggerAction('raid-team-save', { pokemonIds: [6, 7, 8] });
            // A resposta do jogo demora: nem assim a automática passa por cima.
            setTimeout(() => { raid.eu.equipeIds = [6, 7, 8]; }, 20_000);
        }
    }
    assert.deepEqual(acc.of('raid.equipe').map((f) => f.pokemonIds), [[6, 7, 8]]);
});

test('Conta trocada no jogo embutido não recebe a fila da conta anterior', (t) => {
    const breath = pacedBreath();
    const acc = account(t, { options: { humanPace: breath.pace }, config: { autoCraftShinyEgg: true }, estado: { items: { 70017: 10 } } });
    acc.welcome();
    breath.until = START + 1e9;
    advance(3_000);
    breath.until = Date.now() + 20_000;
    assert.equal(acc.of('ovoShiny.fabricar').length, 0);
    acc.state = { ...acc.state, id: 77, nick: 'OutraConta', items: {} };
    acc.welcome();
    for (let i = 0; i < 60; i++) { advance(1000); acc.update(); }
    assert.equal(acc.of('ovoShiny.fabricar').length, 0);
});

test('Relógio do PC voltando no tempo não para a fila', (t) => {
    const clock = { shift: 0 };
    const acc = account(t, {
        options: { nowFn: () => Date.now() + clock.shift },
        config: { restockEnabled: true, targetBalls: 100, minBalls: 25, targetPotions: 100, minPotions: 20, targetRevives: 50, minRevives: 10 },
        estado: { balls: {}, items: {} },
    });
    acc.welcome();
    while (!acc.of('shop.buy').length) advance(100);
    clock.shift = -3_600_000;
    advance(30_000);
    assert.ok(acc.of('shop.buy').length >= 2, 'os outros itens saíram');
});

const sniperRule = (over = {}) => ({ id: 'r1', kind: 'item', itemId: 70011, itemName: 'Frag. Chave', currency: 'gold', maxPrice: 1_000_000, maxQty: 5, boughtQty: 0, autoBuy: true, enabled: true, ...over });
const sniperAccount = (t, config = {}) => {
    const acc = account(t, {
        options: { marketBuyWaitMs: 5_000, marketQueryGapMs: 5_000, humanize: false },
        config: { sniperEnabled: true, sniperIntervalSec: 300, sniperRules: [sniperRule()], minGoldReserve: 3_000_000, ...config },
    });
    acc.welcome();
    advance(1_000);
    acc.offer = () => acc.receive({ t: 'market', aba: 'item', itemId: 70011, moeda: 'gold', linhas: [{ id: 'a1', vendedorId: 99, vendedor: 'Loja', preco: 1_000_000, qtd: 1 }] });
    return acc;
};

test('Sniper confere a reserva de gold de novo na hora de comprar', (t) => {
    const ok = sniperAccount(t);
    ok.offer();
    advance(10_000);
    assert.equal(ok.of('market.comprar').length, 1);

    const poor = sniperAccount(t);
    poor.offer();
    advance(1_000);
    poor.update({ gold: 3_500_000 });
    advance(10_000);
    assert.equal(poor.of('market.comprar').length, 0);
    assert.ok(poor.logs().some((l) => /não cobre o preço e a reserva/.test(l)));
    assert.equal(poor.controller.getSnapshot({ includeHunts: false }).sniper.rules[0].pendingQty, 0);
});

test('Mexer nas regras do Sniper não apaga a consulta de Meus anúncios que esperava na fila', (t) => {
    const acc = account(t, {
        options: { marketQueryGapMs: 5_000 },
        config: { sniperEnabled: true, sniperIntervalSec: 300, sniperRules: [sniperRule()], autoExtendListings: true },
    });
    acc.welcome();
    for (let i = 0; i < 60; i++) {
        advance(1_000);
        acc.update();
        acc.controller.updateConfig({ sniperRules: [sniperRule({ maxPrice: 1_000_000 + i })] });
    }
    assert.equal(acc.of('market.meus').length, 1);
});

test('Torre pedida à mão não tira a conta de um boss, Safari, Casa ou Arena Mística', (t) => {
    const acc = account(t, { estado: { items: { 70000: 50 }, boss: { arena: { key: 'x' } } } });
    acc.welcome();
    advance(1_000);
    assert.equal(acc.controller.triggerAction('tower-enter', { alvo: 'auto' }), false);
    advance(5_000);
    assert.equal(acc.of('centro.ir').length, 0);
    assert.ok(acc.logs().some((l) => /outra atividade/.test(l)));
});

test('Captura: vários caídos no chão saem em sequência, sem a reação inteira a cada bola', (t) => {
    const throwsIn = (count) => {
        const acc = account(t, { seed: 3, config: { caidosEnabled: true, useGameAutomations: false }, estado: { automation: { autoBall: false } } });
        acc.welcome();
        const slots = Array.from({ length: count }, (_, i) => i + 1);
        acc.receive({ t: 'campo.init', slug: 'h1', ts: Date.now(), mobs: slots.map((s) => ({ s, p: 41, n: 'Zubat', nv: 10 })) });
        const alive = new Set(slots);
        const drop = (slot) => acc.receive({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', slot, nome: 'Zubat', level: 10 }] });
        slots.forEach(drop);
        for (let i = 0; i < 600; i++) {
            advance(100);
            for (const f of acc.of('ball.throw')) {
                if (!alive.delete(f.slot)) continue;
                acc.receive({ t: 'batalha', ev: [{ k: 'capturado', slot: f.slot, pokemon: { id: 1000 + f.slot, speciesId: 41, level: 10 } }] });
            }
        }
        return acc.of('ball.throw').map((f) => f.at);
    };
    const at = throwsIn(8);
    assert.ok(at.length >= 8, `${at.length} bolas`);
    const gaps = at.slice(1, 6).map((ms, i) => ms - at[i]);
    assert.ok(Math.min(...gaps) >= 800, `pausa entre bolas mantida: ${gaps}`);
    assert.ok(gaps.reduce((a, b) => a + b, 0) / gaps.length < 2_000, `média entre bolas: ${gaps}`);
});

test('Treinador: troca que o jogo nunca conclui não prende a conta no Centro', (t) => {
    const pk = (id, level, slot) => ({ id, speciesId: 1, nome: `P${id}`, level, slot, hp: 100, maxHp: 100 });
    const pokemons = [pk(1, 5000, 0), pk(10, 600, 1), pk(11, 600, 2), pk(12, 600, 3), pk(13, 600, 4), pk(20, 60, null)];
    const acc = account(t, {
        estado: { pokemons, automation: { pokemonTravado: [10, 20] } },
        config: { trainerEnabled: true, trainerUseTeamSlots: true, trainerQueue: [10, 11, 12, 13, 20].map((id) => ({ pokemonId: id, targetLevel: 500 })) },
    });
    acc.welcome();
    let center = false;
    let seconds = 0;
    let trips = 0;
    let read = 0;
    for (let i = 0; i < 1_500; i++) {
        advance(1_000);
        for (; read < acc.sent.length; read++) {
            const { t: type } = acc.sent[read];
            if (type === 'centro.ir') { center = true; trips += 1; }
            if (type === 'hunt.select') center = false;
        }
        if (center) seconds += 1;
        acc.update({ noCentro: center, huntSlug: center ? null : 'h1' }); // team.move nunca tem efeito
    }
    assert.equal(trips, 1, 'não volta ao Centro antes de 30 min');
    assert.ok(seconds > 100 && seconds < 200, `${seconds} s no Centro`);
    assert.equal(acc.logs().filter((l) => /não concluiu a troca de equipe/.test(l)).length, 1);
});

const pokeRule = (over = {}) => sniperRule({ kind: 'pokemon', itemId: undefined, speciesId: 150, speciesName: 'Mewtwo', currency: 'orb', maxPrice: 100, minIv: 80, ...over });
const page = (from, iv, count = 30) => ({ t: 'market', aba: 'vitrine', linhas: Array.from({ length: count }, (_, i) => ({
    tipo: 'pokemon', id: `p${from + i}`, vendedorId: 99, vendedor: 'Loja', preco: 10, moeda: 'orb',
    ficha: { speciesId: 150, nome: 'Mewtwo', level: 100, iv, ivs: { hp: iv, atk: iv, def: iv, spAtk: iv, spDef: iv, speed: iv } },
})) });

test('Sniper: página cheia sem nenhum IV que sirva leva à próxima, até a terceira', (t) => {
    const acc = sniperAccount(t, { sniperRules: [pokeRule()] });
    acc.update({ orbs: 1_000 });
    let answered = 0;
    for (let i = 0; i < 60; i++) {
        advance(1_000);
        const asked = acc.of('market.listar');
        if (asked.length > answered) { acc.receive(page(answered * 100, 1)); answered = asked.length; }
    }
    const asked = acc.of('market.listar');
    assert.deepEqual(asked.map((f) => Number(f.pagina) || 0), [0, 1, 2]);
    assert.ok(asked[1].at - asked[0].at >= 4_900, 'mantém o intervalo entre buscas');
});

test('Sniper: gemas já descontadas pelo jogo não são reservadas de novo na confirmação', (t) => {
    const acc = sniperAccount(t, { sniperRules: [sniperRule({ currency: 'orb', maxPrice: 60, maxQty: 2 })] });
    acc.update({ orbs: 100 });
    const offer = (id) => acc.receive({ t: 'market', aba: 'item', itemId: 70011, moeda: 'orb', linhas: [{ id, vendedorId: 99, vendedor: 'Loja', preco: 50, qtd: 1 }] });
    offer('g1');
    advance(8_000);
    assert.equal(acc.of('market.comprar').length, 1);
    acc.state.orbs = 50;
    acc.receive({ t: 'estado', estado: { orbs: 50 } }); // o saldo novo chega antes da confirmação
    acc.receive({ t: 'batalha', ev: [{ k: 'marketComprado', id: 'g1', qtd: 1 }] });
    advance(8_000);
    offer('g2');
    advance(8_000);
    assert.equal(acc.of('market.comprar').length, 2, 'as 50 gemas que sobraram cobrem a segunda');
});

test('Destino dos drops: só 2 vendas parecidas não anuncia nem manda para o NPC ou sacrifício', () => {
    const row = { id: 1, eligible: true, depot: 100, nota: 3, potential: { nota: 3, name: 'X' }, market: { price: 5_000_000, currency: 'gold', n: 2, confidence: 'baixa' } };
    for (const dropRest of ['vender', 'sacrificar', 'deixar']) {
        const d = decideDrop(row, { dropSellMarket: true, dropRest });
        assert.equal(d.action, 'deixar', `${dropRest}: ${JSON.stringify(d)}`);
    }
});
