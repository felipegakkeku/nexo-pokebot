// Botões das automações do jogo: um comando por clique, quem confirma é o estado do jogo e nada se repete sozinho.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { FAILED_NOTE, SWITCH_FRAMES } from '../src/headless/game-automation-switch.mjs';

const START = Date.UTC(2026, 11, 2, 15);
const VIP = { vip: true, vipAte: START + 30 * 86_400_000 };
const AUTO = {
    autoBallAteCapturar: false, autoBallSemParar: false, ballIds: [3, 1], autoPotion: true, potionIds: [201], hpLimiar: 0.4,
    autoRevive: true, reviveIds: [205], autoVoltarHunt: true, pvpAutoFila: false, autoVendaDepot: false, passeAuto: false,
    autoColecao: { on: false, shiny: { on: true }, qual: { on: true, min: 1.42 } },
};
const SWITCH_LOGS = /^(Automação do jogo|O jogo (não confirmou|recusou)|Para mudar)/;

function open(t, { automation = {}, extra = {}, config = {}, bridge = false, replyMs = 5_000, catalog = null } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'pb-switch-'));
    const clock = { now: START };
    const sent = [];
    let socket;
    const controller = createHeadlessController({
        cwd: dir, configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableAdvisor: true,
        disableVotePolling: true, actionGapMs: 0, gameSwitchReplyMs: replyMs, gameSwitchGapMs: 0, commandCatalog: catalog, nowFn: () => clock.now,
        fetch: async () => { throw new Error('sem rede no teste'); },
        initialConfig: {
            restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false,
            ensureNativeAutoHeal: true, caidosEnabled: false, preferredPotionIds: [], potionOptimize: false, liveEnabled: false, ...config,
        },
        resolveSession: () => ({ nick: 'Gakke', token: 'tok' }),
        wsFactory: () => { socket = { readyState: 1, send: (raw) => sent.push(JSON.parse(raw)), close() { this.readyState = 3; } }; return socket; },
    });
    let receive;
    if (bridge) {
        const hooks = controller.attachExternalBridge({ isReady: () => true, send: (f) => { sent.push(f); return true; }, close() {}, setGameAutomations() {}, readHuntGuide: async () => null });
        receive = (msg) => hooks.onFrame(JSON.stringify(msg));
    } else {
        controller.start();
        socket.onopen();
        receive = (msg) => socket.onmessage({ data: JSON.stringify(msg) });
    }
    t.after(() => { controller.stop(); rmSync(dir, { recursive: true, force: true }); });
    const now = { ...AUTO, ...automation };
    receive({
        t: 'welcome', estado: {
            nick: 'Gakke', level: 50, huntSlug: 'h', items: { 201: 50, 205: 10 }, balls: { 1: 5 }, loja: VIP,
            pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }], automation: now, ...extra,
        },
    });
    sent.length = 0;
    return {
        controller, clock, sent, receive,
        click: (id, on, more = {}) => controller.triggerAction('game-auto-set', { id, on, ...more }),
        reply: (patch) => { clock.now += 1_000; receive({ t: 'estado', estado: { automation: Object.assign(now, patch) } }); },
        state: (estado) => { clock.now += 1_000; receive({ t: 'estado', estado }); },
        item: (id) => controller.getSnapshot().gameAutomations.items.find((entry) => entry.id === id),
        logs: () => controller.getSnapshot().logs.map((l) => l.text).filter((text) => SWITCH_LOGS.test(text)),
        frames: () => sent.filter((f) => SWITCH_FRAMES.has(f.t)),
    };
}

test('Fila PvP: um auto.set com tudo o que já valia, espera sem otimismo e confirmação pelo estado', (t) => {
    const app = open(t);
    assert.equal(app.click('pvpFila', true), true);
    assert.deepEqual(app.frames(), [{
        t: 'auto.set', autoBallAteCapturar: false, autoBallSemParar: false, ballIds: [3, 1], autoRevive: true, reviveIds: [205],
        autoPotion: true, potionIds: [201], hpLimiar: 0.4, autoVoltarHunt: true, pvpAutoFila: true,
    }]);
    assert.deepEqual([app.item('pvpFila').on, app.item('pvpFila').control.pending, app.item('pvpFila').control.pendingOn], [false, true, true]);
    assert.equal(app.click('pvpFila', true), false, 'clique duplo');
    assert.equal(app.frames().length, 1);
    app.reply({ pvpAutoFila: true });
    assert.deepEqual([app.item('pvpFila').on, app.item('pvpFila').control.pending], [true, false]);
    assert.deepEqual(app.logs(), ['Automação do jogo ligada: Fila PvP.']);
});

test('dois cliques seguidos: o segundo pacote leva o primeiro junto', (t) => {
    const app = open(t);
    app.click('revive', false);
    app.click('voltarHunt', false);
    assert.deepEqual(app.frames().map((f) => [f.autoRevive, f.autoVoltarHunt]), [[false, true], [false, false]]);
});

test('Poção desligada pelo botão: o Nexo não religa, nem com a mochila sem cura; ligar de novo devolve', (t) => {
    const app = open(t, { extra: { items: {} } });
    app.click('pocao', false);
    app.reply({ autoPotion: false });
    for (let i = 0; i < 5; i += 1) { app.clock.now += 60_000; app.state({ gold: i }); }
    assert.equal(app.frames().length, 1);
    assert.deepEqual(app.controller.getSnapshot().nativeHeal.items.filter((i) => i.off).map((i) => i.id), ['pocao']);
    assert.equal(app.controller.getSnapshot().logs.some((l) => /você desligou Poção no jogo/.test(l.text)), false, 'sem linha repetida');
    app.click('pocao', true);
    app.reply({ autoPotion: true });
    assert.deepEqual(app.controller.getSnapshot().nativeHeal.items.filter((i) => i.off), []);
});

test('com clique esperando resposta, a cura automática não manda pacote com o valor antigo', (t) => {
    const app = open(t);
    app.click('pvpFila', true);
    app.clock.now += 120_000;
    app.reply({ autoRevive: false, potionIds: [202] });
    app.controller.triggerAction('native-heal-resume', { id: 'revive' });
    assert.equal(app.frames().length, 1);
    app.reply({ pvpAutoFila: true });
    app.clock.now += 120_000;
    app.controller.triggerAction('native-heal-resume', { id: 'revive' });
    assert.deepEqual([app.frames().length, app.frames().at(-1).autoRevive, app.frames().at(-1).pvpAutoFila], [2, true, true]);
});

test('Pokebola: os dois modos, troca de modo e desligar', (t) => {
    const app = open(t);
    const modes = () => { const f = app.frames().at(-1); return [f.autoBallAteCapturar, f.autoBallSemParar, f.ballIds]; };
    assert.equal(app.click('pokebola', true), false, 'sem modo não vai');
    assert.equal(app.click('pokebola', true, { mode: 'captura' }), true);
    assert.deepEqual(modes(), [true, false, [3, 1]]);
    app.reply({ autoBallAteCapturar: true });
    assert.equal(app.item('pokebola').control.mode, 'captura');
    app.click('pokebola', true, { mode: 'semParar' });
    assert.equal(app.item('pokebola').control.pending, true, 'já ligada no outro modo não conta como resposta');
    app.state({ gold: 1 });
    assert.equal(app.item('pokebola').control.pending, true);
    app.reply({ autoBallAteCapturar: false, autoBallSemParar: true });
    assert.deepEqual([app.item('pokebola').control.pending, app.item('pokebola').control.mode], [false, 'semParar']);
    app.click('pokebola', false);
    assert.deepEqual(modes(), [false, false, [3, 1]]);
});

test('Auto Venda e Auto Coleção só ligam com confirmação; desligar é direto e a regra fica guardada inteira', (t) => {
    const app = open(t);
    assert.equal(app.click('autoVenda', true), false);
    assert.equal(app.click('autoColecao', true), false);
    assert.deepEqual(app.frames(), []);
    app.click('autoVenda', true, { confirm: true });
    app.receive({ t: 'batalha', ev: [{ k: 'autoVendaDepot', ativo: true }] });
    assert.deepEqual([app.item('autoVenda').on, app.item('autoVenda').control.pending], [true, false]);
    app.click('autoVenda', false);
    app.click('autoColecao', true, { confirm: true });
    assert.deepEqual(app.frames(), [
        { t: 'shop.autoVendaDepot', ativo: true }, { t: 'shop.autoVendaDepot', ativo: false },
        { t: 'shop.autoColecao', regra: { ...AUTO.autoColecao, on: true } },
    ]);
    const semRegra = open(t, { automation: { autoColecao: { on: true, shiny: { on: false } } } });
    assert.match(semRegra.item('autoColecao').control.blocked, /^Marque as regras/);
    assert.equal(semRegra.click('autoColecao', true, { confirm: true }), false);
});

test('boss, Torre e Passe: comando de cada um e o que falta para mudar', (t) => {
    const app = open(t);
    assert.equal(app.item('boss').control.blocked, 'Escolha o boss no cartão de Bosses.');
    assert.equal(app.item('torre').control.blocked, 'Só dá para mudar durante a subida.');
    assert.equal(app.click('boss', true), false);
    assert.equal(app.click('torre', true), false);
    app.state({ boss: { autoKey: 'mewtwo', auto: false }, torre: { andar: 3, auto: false } });
    assert.equal(app.click('boss', true), true);
    assert.equal(app.click('torre', true), true);
    assert.equal(app.click('passe', true), true);
    assert.deepEqual(app.frames(), [
        { t: 'boss.auto', ativo: true, key: 'mewtwo' }, { t: 'torre.modo', auto: true }, { t: 'passe.auto', ativo: true },
    ]);
    app.state({ boss: { autoKey: 'mewtwo', auto: true }, torre: { andar: 3, auto: true } });
    app.receive({ t: 'batalha', ev: [{ k: 'passeAuto', ativo: true }] });
    assert.deepEqual(['boss', 'torre', 'passe'].map((id) => [app.item(id).on, app.item(id).control.pending]), Array(3).fill([true, false]));
});

test('sem VIP: as livres mudam, as do VIP não ligam, e desligar sempre pode', (t) => {
    const app = open(t, { automation: { passeAuto: true }, extra: { loja: { vip: true, vipAte: START - 1 } } });
    assert.equal(app.item('pvpFila').control.blocked, 'Precisa de VIP ativo.');
    for (const id of ['pvpFila', 'autoVenda']) assert.equal(app.click(id, true, { confirm: true }), false);
    assert.equal(app.click('pokebola', true, { mode: 'semParar' }), false);
    assert.deepEqual(app.frames(), []);
    assert.equal(app.item('passe').control.blocked, '');
    assert.equal(app.click('passe', false), true);
    assert.equal(app.click('pocao', false), true);
});

test('silêncio do jogo: avisa, mostra o estado real e não repete', async (t) => {
    const app = open(t, { replyMs: 20 });
    app.click('pvpFila', true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    app.state({ gold: 1 });
    assert.equal(app.frames().length, 1);
    assert.deepEqual([app.item('pvpFila').on, app.item('pvpFila').control.pending, app.item('pvpFila').note], [false, false, FAILED_NOTE]);
    assert.deepEqual(app.logs(), ['O jogo não confirmou a mudança em Fila PvP. Nada foi repetido.']);
    app.clock.now += 121_000;
    assert.notEqual(app.item('pvpFila').note, FAILED_NOTE);
});

test('recusa do jogo: vale para o clique só quando o comando é o dele', (t) => {
    const app = open(t);
    app.clock.now += 5_000; // longe das consultas da entrada
    app.click('passe', true);
    app.receive({ t: 'erro', chave: 'passe.nivelBaixo' });
    assert.equal(app.item('passe').control.pending, false);
    assert.ok(app.logs().includes('O jogo recusou a mudança em Resgate do Passe.'));
    app.clock.now += 10_000;
    app.click('pocao', false);
    app.click('pvpFila', true);
    app.receive({ t: 'erro', chave: 'auto.qualquer' });
    assert.deepEqual([app.item('pocao').control.pending, app.item('pvpFila').control.pending], [true, true], 'dois auto.set: não dá para saber qual');
});

test('com as automações do jogo em uso, só o clique passa', (t) => {
    const app = open(t, { bridge: true, config: { useGameAutomations: true } });
    app.state({ automation: { ...AUTO, autoPotion: false } });
    assert.deepEqual(app.sent, []);
    assert.equal(app.controller.triggerAction('auto-venda-depot', { ativo: true }), false);
    assert.equal(app.click('pvpFila', true), true);
    assert.deepEqual(app.sent.map((f) => f.t), ['auto.set']);
});

test('sem conexão, sem automação conhecida ou sem configuração no jogo: nada sai', (t) => {
    const app = open(t);
    for (const id of ['radar', 'compras', 'pvpRodizio', 'nada', '__proto__']) assert.equal(app.click(id, true, { confirm: true }), false, id);
    assert.equal(app.item('radar').control.blocked, 'Marque uma busca no cartão do Radar.');
    assert.equal(app.click('pocao', 'sim'), false);
    app.controller.pause();
    assert.equal(app.click('pocao', false), false);
    assert.equal(app.item('pocao').control, null);
    assert.deepEqual(app.frames(), []);
});

test('a página do jogo libera a mesma lista de comandos', () => {
    const preload = readFileSync(new URL('../src/electron/webview-preload.cjs', import.meta.url), 'utf8');
    const list = /const SWITCH_FRAMES = \[([^\]]+)\]/.exec(preload)[1].match(/[\w.]+/g);
    assert.deepEqual(list.sort(), [...SWITCH_FRAMES].sort());
});

const CARDS = { cartelas: [{ pokemon: { on: true, ids: [25], soMelhores: true, limite: 3 }, bonus: { on: false }, estrelas: { on: false } }, {}] };
const QUEUE = { on: false, alvo: 100, fila: [7, 9], alvos: { 7: 60 }, nunca: [3] };
const NINE = [
    { id: 'melhorHunt', field: 'huntAuto', saved: { on: false, por: 'ouro' }, frame: { t: 'hunt.auto', on: true, por: 'ouro' }, echo: 'melhorHunt' },
    { id: 'prey', field: 'preyAuto', saved: { on: false, horas: 4, pularDia: true, ...CARDS }, frame: { t: 'prey.auto', on: true, horas: 4, pularDia: true, ...CARDS }, echo: 'preyAuto' },
    { id: 'compras', field: 'reposicao', saved: { on: false, itens: { 201: { on: true, min: 10, max: 90 } }, piso: 5, teto: 9 }, frame: { t: 'compras.auto', on: true, itens: { 201: { on: true, min: 10, max: 90 } }, piso: 5, teto: 9 }, echo: 'comprasAuto' },
    { id: 'chocadeira', field: 'chocaAuto', saved: { on: false, ovo: 'comum', comprar: true, piso: 1, max: 2 }, frame: { t: 'chocadeira.auto', on: true, ovo: 'comum', comprar: true, piso: 1, max: 2 }, echo: 'chocaAuto' },
    { id: 'expShare', field: 'filaXp', saved: QUEUE, frame: { t: 'xpfila.salvar', n: 1, ...QUEUE, on: true } },
    { id: 'casa', field: 'filaCasa', saved: QUEUE, frame: { t: 'casafila.salvar', n: 1, ...QUEUE, on: true } },
    { id: 'radar', field: 'radar', saved: { on: false, som: true, buscas: [{ id: 1, on: true, comprar: 2 }] }, frame: { t: 'radar.salvar', radar: { on: true, som: true, buscas: [{ id: 1, on: true, comprar: 2 }] } }, confirm: 'radar' },
    { id: 'anunciar', field: 'anunciar', saved: { on: false, itens: [{ itemId: 5, guardar: 1, lote: 2, preco: 10, moeda: 'gold' }] }, frame: { t: 'anunciar.auto', on: true, itens: [{ itemId: 5, guardar: 1, lote: 2, preco: 10, moeda: 'gold' }] }, echo: 'anunciar', confirm: 'anuncio' },
];
for (const { id, field, saved, frame, echo, confirm = '' } of NINE) {
    test(`${id}: manda a configuração gravada no jogo, só com o liga/desliga trocado`, (t) => {
        const app = open(t, { automation: { [field]: saved } });
        assert.equal(app.item(id).control.confirm, confirm);
        if (confirm) {
            assert.equal(app.click(id, true), false, 'sem a confirmação nada sai');
            assert.deepEqual(app.frames(), []);
        }
        assert.equal(app.click(id, true, { confirm: true }), true);
        const { n, ...sent } = app.frames()[0];
        const { n: wanted, ...expected } = frame;
        assert.deepEqual(sent, expected);
        assert.equal(Number.isInteger(n), wanted !== undefined);
        assert.equal(app.item(id).on, false, 'quem diz se valeu é o jogo');
        if (echo) app.receive({ t: 'batalha', ev: [{ k: echo, cfg: { ...saved, on: true } }] });
        else app.reply({ [field]: { ...saved, on: true } });
        assert.deepEqual([app.item(id).on, app.item(id).control.pending], [true, false]);
    });

    test(`${id}: sem VIP não liga, mas desliga`, (t) => {
        const off = open(t, { automation: { [field]: saved }, extra: { loja: { vip: false } } });
        assert.equal(off.click(id, true, { confirm: true }), false);
        assert.deepEqual(off.frames(), []);
        const on = open(t, { automation: { [field]: { ...saved, on: true } }, extra: { loja: { vip: false } } });
        assert.equal(on.click(id, false), true, 'desligar não pede confirmação nem VIP');
        assert.equal(on.frames().length, 1);
    });
}

test('Radar que só avisa não pede confirmação', (t) => {
    const app = open(t, { automation: { radar: { on: false, buscas: [{ id: 1, on: true }, { id: 2, on: false, comprar: 3 }] } } });
    assert.equal(app.item('radar').control.confirm, '');
    assert.equal(app.click('radar', true), true);
});

test('Rodízio PvP: usa o que o jogo informou; sem isso só dá para desligar', (t) => {
    const app = open(t, { automation: { pvpRodizio: false } });
    assert.equal(app.click('pvpRodizio', true), false);
    assert.deepEqual(app.logs(), ['Automação do jogo não mudada (Rodízio PvP): abra o cartão do Rodízio no jogo uma vez.']);
    app.receive({ t: 'pvp', rodizio: { on: false, modo: 'fixo', ordem: [2, 1], derrotas: 3 } });
    assert.equal(app.click('pvpRodizio', true), true);
    assert.deepEqual(app.frames(), [{ t: 'pvp.rodizio', ligado: true, modo: 'fixo', ordem: [2, 1], derrotas: 3 }]);
    app.receive({ t: 'pvp', rodizioOk: { ligado: true, slot: 2 } });
    assert.equal(app.item('pvpRodizio').on, true);
    assert.equal(app.click('pvpRodizio', false), true);
    assert.deepEqual(app.frames()[1], { t: 'pvp.rodizio', ligado: false });
    app.receive({ t: 'pvp', rodizioRecusa: { msg: 'x' } });
    assert.equal(app.item('pvpRodizio').note, FAILED_NOTE);
});

test('recusa do jogo no evento da própria automação encerra a espera', (t) => {
    const app = open(t, { automation: { filaXp: QUEUE, huntAuto: { on: false, por: 'xp' } } });
    app.click('expShare', true);
    app.click('melhorHunt', true);
    app.receive({ t: 'batalha', ev: [{ k: 'filaXp', tipo: 'recusa', msg: 'x' }] });
    assert.deepEqual([app.item('expShare').control.pending, app.item('melhorHunt').control.pending], [false, true]);
});

const tick = () => new Promise((done) => { setTimeout(done, 10); });
const apply = (app, changes, more = {}) => app.controller.triggerAction('game-auto-apply', { changes, ...more });
const progress = (app) => app.controller.getSnapshot().gameAutomations.apply;

test('várias mudanças: uma por vez, na ordem, e a próxima só depois da resposta', async (t) => {
    const app = open(t);
    assert.equal(progress(app), null);
    assert.equal(apply(app, [{ id: 'pocao', on: false }, { id: 'passe', on: true }, { id: 'revive', on: true }]), true);
    assert.equal(apply(app, [{ id: 'pocao', on: true }]), false, 'uma aplicação por vez');
    await tick();
    assert.deepEqual(app.frames().map((f) => f.t), ['auto.set']);
    assert.deepEqual(progress(app), { total: 3, done: 0, failed: [], running: true });
    app.reply({ autoPotion: false });
    await tick();
    assert.deepEqual(app.frames().map((f) => f.t), ['auto.set', 'passe.auto']);
    app.reply({ passeAuto: true });
    await tick();
    assert.deepEqual(progress(app), { total: 3, done: 3, failed: [], running: false }, 'o que já estava certo não gera comando');
    assert.equal(app.frames().length, 2);
});

test('várias mudanças: Auto Coleção sem resposta impede a Auto Venda, e o resto segue', async (t) => {
    const app = open(t, { replyMs: 20 });
    apply(app, [{ id: 'autoColecao', on: true }, { id: 'passe', on: true }, { id: 'autoVenda', on: true }], { confirm: true });
    await new Promise((done) => { setTimeout(done, 40); });
    assert.deepEqual(app.frames().map((f) => f.t), ['shop.autoColecao', 'passe.auto']);
    app.reply({ passeAuto: true });
    await tick();
    assert.deepEqual(progress(app), { total: 3, done: 3, failed: ['Auto Coleção', 'Auto Venda'], running: false });
});

test('várias mudanças: sem confirmação a venda não sai; pedido estranho é recusado inteiro', async (t) => {
    const app = open(t);
    for (const bad of [null, [], [{ id: 'boss', on: true }], [{ id: 'passe', on: true }, { id: 'nada', on: true }], [{ id: 'passe', on: true }, { id: 'passe', on: false }]]) {
        assert.equal(apply(app, bad, { confirm: true }), false);
    }
    assert.equal(progress(app), null);
    apply(app, [{ id: 'autoVenda', on: true }]);
    await tick();
    assert.deepEqual(app.frames(), []);
    assert.deepEqual(progress(app).failed, ['Auto Venda']);
});

test('comando que sumiu do jogo não sai e avisa; na dúvida ou com campo diferente, sai', (t) => {
    const found = { 'passe.auto': 'missing' };
    const catalog = { status: (type) => found[type] ?? 'unknown', fieldIssue: (frame) => (frame.t === 'shop.autoVendaDepot' ? { type: frame.t, missing: ['ativo'], added: [] } : null) };
    const app = open(t, { catalog });
    const logs = () => app.controller.getSnapshot().logs.map((l) => l.text).filter((text) => text.includes('a ação "'));
    assert.equal(app.click('passe', true), false);
    assert.deepEqual(app.frames(), []);
    assert.deepEqual(logs(), ['O jogo não tem mais a ação "passe.auto". O Nexo não enviou o comando.']);
    assert.equal(app.item('passe').control.pending, false);
    assert.equal(app.click('pocao', false), true);
    assert.equal(app.click('autoVenda', true, { confirm: true }), true);
    assert.deepEqual(app.frames().map((f) => f.t), ['auto.set', 'shop.autoVendaDepot']);
    assert.equal(logs().length, 2);
});

const texts = (app, pattern) => app.controller.getSnapshot().logs.map((l) => l.text).filter((text) => pattern.test(text));

test('automação que para sozinha: motivo na Atividade e na linha, e some quando volta', (t) => {
    const app = open(t, { automation: { reposicao: { on: true, itens: { 201: { on: true } } } } });
    assert.equal(app.item('compras').paused, '');
    app.state({ comprasAuto: { pausa: 'coins' } });
    app.state({ comprasAuto: { pausa: 'coins' } });
    assert.notEqual(app.item('compras').paused, '');
    assert.equal(texts(app, /^Repor itens: /).length, 1);
    app.state({ comprasAuto: { pausa: null } });
    assert.equal(app.item('compras').paused, '');
});

test('desligar pelo botão não vira aviso de parada; o jogo desligando sozinho vira', (t) => {
    const boss = (on) => ({ boss: { auto: on, autoKey: 'b1' } });
    const app = open(t, { extra: boss(true) });
    app.click('boss', false);
    app.receive({ t: 'batalha', ev: [{ k: 'bossAuto', ativo: false }] });
    app.state(boss(false));
    app.receive({ t: 'batalha', ev: [{ k: 'bossAuto', ativo: false }] });
    assert.equal(texts(app, /^Repetir boss: /).length, 0);
    app.clock.now += 60_000;
    app.state(boss(true));
    app.receive({ t: 'batalha', ev: [{ k: 'bossAuto', ativo: false }] });
    assert.equal(texts(app, /^Repetir boss: /).length, 1);
});

test('time caindo na hunt: um aviso só, o do Nexo, e o motivo na linha', (t) => {
    const app = open(t);
    app.receive({ t: 'batalha', ev: [{ k: 'autoHuntForteDemais' }] });
    assert.equal(texts(app, /só cai em|time só está caindo/).length, 1);
    assert.equal(app.item('voltarHunt').paused, 'hunt forte demais');
});

test('VIP acabando em 24 h: aviso no painel e uma vez na Atividade, só com o que vai parar', (t) => {
    const app = open(t, { automation: { passeAuto: true }, extra: { loja: { vip: true, vipAte: START + 5 * 3_600_000 } } });
    const warnings = () => app.controller.getSnapshot().modeWarnings.filter((w) => w.title.startsWith('VIP'));
    assert.deepEqual(warnings().map((w) => w.title), ['VIP perto de acabar']);
    assert.match(warnings()[0].detail, /Vai parar: Resgate do Passe\.$/);
    for (let i = 0; i < 3; i += 1) { app.clock.now += 120_000; app.state({ gold: i }); }
    assert.equal(texts(app, /^O VIP acaba/).length, 1);
    const far = open(t, { automation: { passeAuto: true } });
    assert.equal(far.controller.getSnapshot().modeWarnings.some((w) => w.title.startsWith('VIP')), false);
});
