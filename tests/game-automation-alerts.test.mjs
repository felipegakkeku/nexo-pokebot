// Avisos das automações do jogo: cada parada vira uma frase, sem repetir, e a pausa some quando a automação volta.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PAUSE_MAX_MS, REPEAT_MS, createGameAutomationAlerts, readGameAutomationEvent, vipEnding } from '../src/headless/game-automation-alerts.mjs';
import { describeGameAutomations } from '../src/headless/game-automations.mjs';

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
// 14/11/2023 22:13 UTC: a próxima virada do jogo é no dia seguinte, às 21h UTC (18h de Brasília).
const RESET = Date.UTC(2023, 10, 15, 21);
const RESET_HOUR = `${String(new Date(RESET).getHours()).padStart(2, '0')}:${String(new Date(RESET).getMinutes()).padStart(2, '0')}`;
const VIP_ON = { vipAte: NOW + 90 * 24 * HOUR };
/** Uma automação ligada, com o motivo guardado no estado da conta. */
const live = (extra, loja = VIP_ON) => ({ gold: 0, loja, automation: {}, ...extra });
const on = (id) => [{ id, on: true, owner: 'jogo' }];
const read = (event) => {
    const item = readGameAutomationEvent(event);
    return item && [item.id, item.kind, item.reason];
};
function setup() {
    const clock = { now: NOW };
    return { clock, alerts: createGameAutomationAlerts({ now: () => clock.now }) };
}

test('paradas com motivo confirmado no jogo', () => {
    assert.deepEqual(read({ k: 'autoHuntSemItens' }), ['voltarHunt', 'parou', 'semCura']);
    assert.deepEqual(read({ k: 'autoHuntForteDemais' }), ['voltarHunt', 'parou', 'huntForte']);
    assert.deepEqual(read({ k: 'passeAuto', pausa: 'x' }), ['passe', 'parou', 'vip']);
    assert.deepEqual(read({ k: 'aviso', msg: 'autos.vendaParou' }), ['autoVenda', 'parou', 'vip']);
    assert.deepEqual(read({ k: 'aviso', msg: 'autos.bossParou' }), ['boss', 'parou', 'vip']);
    assert.deepEqual(read({ k: 'aviso', msg: 'torre.auto.vipAcabou' }), ['torre', 'parou', 'vip']);
    assert.deepEqual(read({ k: 'aviso', msg: 'radar.contaPede' }), ['radar', 'parou', 'confirmacao']);
    assert.deepEqual(read({ k: 'bossAuto', ativo: false }), ['boss', 'parou', 'desligada']);
    assert.deepEqual(read({ t: 'pvp', filaAutoDesligada: true }), ['pvpFila', 'parou', 'desligada']);
});

test('voltas e resultados normais', () => {
    assert.deepEqual(read({ k: 'hunt', nome: 'Floresta' }), ['voltarHunt', 'voltou', 'voltou']);
    assert.deepEqual(read({ k: 'bossAuto', ativo: true }), ['boss', 'voltou', 'voltou']);
    assert.deepEqual(read({ k: 'passeAuto', ativo: true }), ['passe', 'voltou', 'voltou']);
    assert.equal(readGameAutomationEvent({ k: 'passeAuto', resgate: { degrau: 5, premios: [] } }).text, 'Resgate do Passe: prêmio do Dia 5 resgatado.');
    assert.equal(readGameAutomationEvent({ k: 'passeAuto', resgate: true }).text, 'Resgate do Passe: prêmio resgatado.');
});

test('motivos que vêm no evento de cada automação', () => {
    const cases = [
        [{ k: 'comprasAuto', pausa: 'coins' }, 'compras', 'coins'], [{ k: 'comprasAuto', pausa: 'teto' }, 'compras', 'teto'],
        [{ k: 'chocaAuto', pausa: 'colecao' }, 'chocadeira', 'colecao'], [{ k: 'chocaAuto', pausa: 'semOvo' }, 'chocadeira', 'semOvo'],
        [{ k: 'melhorHunt', pausa: 'vip' }, 'melhorHunt', 'vip'], [{ k: 'melhorHunt', parou: 'naMao' }, 'melhorHunt', 'naMao'],
        [{ k: 'preyAuto', pausa: 'vip' }, 'prey', 'vip'], [{ k: 'anunciar', pausa: 'captcha' }, 'anunciar', 'captcha'],
        [{ k: 'filaXp', tipo: 'filaVazia', nome: 'Pikachu', nivel: 50 }, 'expShare', 'filaVazia'],
        [{ k: 'filaCasa', tipo: 'colecaoCheia', nome: 'Pikachu' }, 'casa', 'colecaoCheia'],
        [{ k: 'comprasAuto', pausa: 'novidade' }, 'compras', 'generico'], [{ k: 'anunciar', pausa: { x: 1 } }, 'anunciar', 'generico'],
        [{ k: 'chocaAuto', pausa: 'constructor' }, 'chocadeira', 'generico'],
    ];
    for (const [event, id, reason] of cases) {
        assert.deepEqual(read(event), [id, 'parou', reason]);
        assert.doesNotMatch(readGameAutomationEvent(event).text, /[{}]|undefined|NaN/);
    }
    const text = (event) => readGameAutomationEvent(event, NOW).text;
    assert.equal(text({ k: 'preyAuto', pausa: 'coins', cartela: 1, custo: 2500000 }), 'Prey automática: parou porque faltam Coins. A próxima roletada da cartela 2 custa 2.500.000.');
    assert.equal(text({ k: 'comprasAuto', pausa: 'teto' }), `Repor itens: chegou ao seu limite de gasto do dia. Volta às ${RESET_HOUR}.`);
    assert.equal(text({ k: 'filaXp', tipo: 'colecaoCheia', nome: 'x'.repeat(90) }), `EXP Share: a Coleção está cheia, e ${'x'.repeat(40)} perdeu a vez de receber o EXP Share.`);
    assert.equal(text({ k: 'comprasAuto', pausa: 'novidade' }), 'Repor itens: parou sozinha. Veja o motivo na tela do jogo.');
});

test('resultado normal de cada automação não vira aviso', () => {
    const { alerts } = setup();
    for (const event of [
        { k: 'comprasAuto', comprou: [['ball:1', 5]], custo: 10 }, { k: 'chocaAuto', comprou: 'p1', custo: 10 }, { k: 'anunciar', anunciou: 7, qtd: 1 },
        { k: 'melhorHunt', foi: 'floresta', por: 'xp' }, { k: 'preyAuto', fim: 0, para: 'pronta', c: {} },
        { k: 'filaXp', tipo: 'entrou', id: 7 }, { k: 'filaCasa', tipo: 'trocas', trocas: [] },
    ]) {
        assert.equal(readGameAutomationEvent(event).kind, 'feito');
        assert.equal(alerts.note(event), null);
    }
    for (const event of [
        { k: 'comprasAuto', cfg: {} }, { k: 'melhorHunt', lista: [], por: 'xp' }, { k: 'anunciar', recusou: 7, motivo: 'aberto' },
        { k: 'preyAuto', fim: 0, para: 'limite' }, { k: 'filaXp', tipo: 'salvo', n: 1 }, { k: 'filaXp', tipo: 'recusa', msg: 'x' },
        { t: 'pvp', rodizioOk: { ligado: false } }, { t: 'pvp', rodizioGirou: { slot: 1 } },
    ]) assert.equal(readGameAutomationEvent(event), null);
});

test('ruído e payload malformado viram null, sem erro', () => {
    const odd = [
        undefined, null, 0, 'x', [], {}, { k: null }, { k: 7 }, { k: {} }, { k: '__proto__', pausa: 1 }, { k: 'constructor', pausa: 1 },
        { k: 'aviso' }, { k: 'aviso', msg: {} }, { k: 'aviso', msg: 'radar.naoComprou' }, { k: 'passeAuto' }, { k: 'passeAuto', ativo: false },
        { k: 'autoVendaDepot', ativo: false }, { t: 'pvp' }, { t: 'batalha', ev: null }, { k: 'ataque' },
    ];
    const { alerts } = setup();
    for (const event of odd) {
        assert.equal(readGameAutomationEvent(event), null);
        assert.equal(alerts.note(event), null);
    }
    for (const items of [undefined, null, 'x', {}, [null, 3, {}, { id: 'passe' }]]) assert.deepEqual(alerts.sync(live({}), items), []);
    for (const state of [undefined, null, 'x', {}, { automation: 1 }]) assert.deepEqual(alerts.sync(state, on('compras')), []);
    for (const junk of [null, 1, 'x', [], {}, { paradas: 'x' }, { paradas: [null, 3, {}] }]) {
        for (const automation of [{}, { preyAuto: { cartelas: 'x' } }, { preyAuto: { cartelas: [null, {}, { pokemon: { on: true } }] }, preyCartela2: 1 }]) {
            const state = live({ automation, comprasAuto: junk, huntAuto: junk, preyAuto: junk, anunciarAuto: junk });
            assert.deepEqual(alerts.sync(state, ['compras', 'chocadeira', 'melhorHunt', 'prey', 'anunciar'].flatMap(on)), []);
        }
    }
    assert.deepEqual(alerts.list(), []);
    assert.equal(alerts.reasonOf('nada'), '');
});

test('o mesmo motivo não se repete em menos de 30 minutos', () => {
    const { clock, alerts } = setup();
    assert.match(alerts.note({ k: 'autoHuntSemItens' }).text, /^Voltar à hunt: parou porque acabaram/);
    clock.now += REPEAT_MS - 1;
    assert.equal(alerts.note({ k: 'autoHuntSemItens' }), null);
    assert.match(alerts.note({ k: 'autoHuntForteDemais' }).text, /hunt mais fraca/, 'outro motivo é outra notícia');
    clock.now += 1;
    assert.ok(alerts.note({ k: 'autoHuntSemItens' }));
});

test('a pausa aparece na lista e some quando a automação volta a agir', () => {
    const { alerts } = setup();
    const { text } = alerts.note({ k: 'autoHuntSemItens' });
    assert.equal(alerts.reasonOf('voltarHunt'), 'sem poção e sem Revive');
    assert.deepEqual(alerts.list(), [{ id: 'voltarHunt', name: 'Voltar à hunt', text, at: NOW }]);
    assert.deepEqual(alerts.note({ k: 'hunt', nome: 'Floresta' }), { text: 'Voltar à hunt: voltou a funcionar.' });
    assert.equal(alerts.reasonOf('voltarHunt'), '');
    assert.equal(alerts.note({ k: 'hunt', nome: 'Floresta' }), null, 'troca normal de hunt não é notícia');

    alerts.note({ k: 'passeAuto', pausa: true });
    assert.equal(alerts.note({ k: 'passeAuto', resgate: { degrau: 2 } }), null, 'resultado normal não vira aviso');
    assert.deepEqual(alerts.list(), []);
});

test('automação desligada não fica como pausa', () => {
    const { alerts } = setup();
    assert.match(alerts.note({ k: 'bossAuto', ativo: false }).text, /^Repetir boss: foi desligada/);
    assert.deepEqual(alerts.list(), []);
    alerts.note({ k: 'aviso', msg: 'autos.bossParou' });
    assert.equal(alerts.note({ k: 'bossAuto', ativo: false }), null, 'o motivo já foi contado');
    alerts.note({ k: 'filaXp', tipo: 'filaVazia' });
    alerts.sync(live({}), [{ id: 'expShare', on: null }]);
    assert.equal(alerts.reasonOf('expShare'), 'sem quem receber', 'sem retrato, nada muda');
    alerts.sync(live({}), on('expShare'));
    assert.equal(alerts.list().length, 1, 'continuar ligada não diz que voltou');
    alerts.sync(live({}), [{ id: 'expShare', on: false }]);
    assert.deepEqual(alerts.list(), []);
});

test('pausa por VIP some só depois de o VIP cair e voltar', () => {
    const { alerts } = setup();
    alerts.note({ k: 'passeAuto', pausa: true });
    alerts.sync(live({}), on('passe'));
    assert.equal(alerts.reasonOf('passe'), 'precisa de VIP');
    alerts.sync(live({}, { vipAte: NOW - 1 }), on('passe'));
    assert.equal(alerts.reasonOf('passe'), 'precisa de VIP');
    alerts.sync(live({}), on('passe'));
    assert.equal(alerts.reasonOf('passe'), '');
});

test('pausa sem notícia nova sai da lista em um dia', () => {
    const { clock, alerts } = setup();
    alerts.note({ k: 'comprasAuto', pausa: 1 });
    clock.now += PAUSE_MAX_MS - 1;
    alerts.note({ k: 'comprasAuto', pausa: 1 });
    clock.now += PAUSE_MAX_MS - 1;
    assert.equal(alerts.list().length, 1);
    clock.now += 1;
    assert.deepEqual(alerts.list(), []);
    assert.equal(alerts.reasonOf('compras'), '');
});

test('o motivo do estado aparece, não se repete e some sozinho', () => {
    const { clock, alerts } = setup();
    const paused = live({ comprasAuto: { pausa: 'coins', pausaOvo: 'colecao' } });
    const items = [...on('compras'), ...on('chocadeira')];
    assert.deepEqual(alerts.sync(paused, items), [
        'Repor itens: parou porque suas Coins chegaram ao mínimo que você mandou guardar.',
        'Chocadeira: parou porque a Coleção está cheia. Libere uma vaga para o próximo ovo.',
    ]);
    assert.equal(alerts.reasonOf('compras'), 'Coins no seu limite');
    assert.equal(alerts.list().length, 2);
    clock.now += 2 * REPEAT_MS;
    assert.deepEqual(alerts.sync(paused, items), [], 'a mesma pausa continua: nada novo');
    assert.equal(alerts.note({ k: 'comprasAuto', comprou: [] }), null);
    assert.equal(alerts.reasonOf('compras'), 'Coins no seu limite', 'quem tira a pausa é o estado');
    alerts.sync(live({ comprasAuto: { pausa: '', pausaOvo: null } }), items);
    assert.deepEqual(alerts.list(), []);
    assert.equal(alerts.sync(paused, items).length, 2, 'parou de novo depois de meia hora');
    alerts.sync(live({ comprasAuto: {} }), items);
    assert.deepEqual(alerts.sync(paused, items), [], 'vai e volta em menos de meia hora não repete');
    assert.equal(alerts.list().length, 2);
});

test('a mesma pausa por evento e por estado gera um texto só', () => {
    const paused = live({ anunciarAuto: { pausa: 'kyc' } });
    const event = { k: 'anunciar', pausa: 'kyc' };
    const first = setup().alerts;
    assert.ok(first.note(event));
    assert.deepEqual(first.sync(paused, on('anunciar')), []);
    const second = setup().alerts;
    assert.equal(second.sync(paused, on('anunciar')).length, 1);
    assert.equal(second.note(event), null);
    second.sync(live({ anunciarAuto: {} }), on('anunciar'));
    assert.deepEqual(second.list(), []);
});

test('automação desligada ou sem VIP não mostra o motivo guardado no estado', () => {
    const { alerts } = setup();
    const state = { comprasAuto: { pausa: 'teto' } };
    assert.deepEqual(alerts.sync(live(state), [{ id: 'compras', on: false }]), []);
    assert.deepEqual(alerts.sync(live(state, { vipAte: NOW - 1 }), on('compras')), []);
    assert.equal(alerts.reasonOf('compras'), '');
    assert.equal(alerts.sync(live({ comprasAuto: { pausa: 'vip' } }, { vipAte: NOW - 1 }), on('compras')).length, 1);
    assert.equal(alerts.reasonOf('compras'), 'precisa de VIP');
    alerts.sync(live({ comprasAuto: {} }), on('compras'));
    assert.equal(alerts.reasonOf('compras'), '');
});

test('Melhor hunt: espera normal fica só na linha', () => {
    const { alerts } = setup();
    for (const pausa of ['centro', 'safari', 'torre', 'boss', 'mistico']) {
        assert.deepEqual(alerts.sync(live({ huntAuto: { pausa } }), on('melhorHunt')), []);
        assert.notEqual(alerts.reasonOf('melhorHunt'), '');
        assert.deepEqual(alerts.list(), []);
    }
    assert.equal(alerts.note({ k: 'melhorHunt', parou: 'naMao' }).text, 'Melhor hunt: foi desligada porque você escolheu outra hunt.');
    assert.equal(alerts.reasonOf('melhorHunt'), '');
    assert.equal(alerts.sync(live({ huntAuto: { pausa: 'semHunt' } }), on('melhorHunt')).length, 1);
    assert.equal(alerts.list().length, 1);
});

test('limite do dia: uma vez na Atividade até a virada, e fora do painel', () => {
    const { clock, alerts } = setup();
    const paused = live({ comprasAuto: { pausa: 'teto' } });
    const free = live({ comprasAuto: {} });
    assert.equal(alerts.sync(paused, on('compras')).length, 1);
    assert.equal(alerts.reasonOf('compras'), `limite do dia, volta às ${RESET_HOUR}`);
    assert.deepEqual(alerts.list(), []);
    clock.now = RESET - 1;
    alerts.sync(free, on('compras'));
    assert.deepEqual(alerts.sync(paused, on('compras')), []);
    clock.now = RESET;
    alerts.sync(free, on('compras'));
    assert.equal(alerts.sync(paused, on('compras')).length, 1);
});

test('Prey: só para quando faltam Coins ou quando nenhuma cartela em uso tem o que fazer', () => {
    const card = (used) => ({ pokemon: { on: used }, bonus: { on: false }, estrelas: { on: false } });
    const reason = (paradas, { gold = 0, second = true, used = [true, true] } = {}) => {
        const { alerts } = setup();
        const state = live({ gold, automation: { preyAuto: { on: true, cartelas: used.map(card) }, preyCartela2: second ? 1 : 0 }, preyAuto: { paradas } });
        const texts = alerts.sync(state, on('prey'));
        return [alerts.reasonOf('prey'), texts.length];
    };
    const limit = `limite do dia, volta às ${RESET_HOUR}`;
    assert.deepEqual(reason([{ para: 'coins', custo: 500 }, null], { gold: 499 }), ['faltam Coins', 1]);
    assert.deepEqual(reason([{ para: 'coins', custo: 500 }, null], { gold: 500 }), ['', 0], 'já dá para pagar');
    assert.deepEqual(reason([{ para: 'limite', quadrado: 'bonus' }, null]), ['', 0], 'a outra cartela segue');
    assert.deepEqual(reason([{ para: 'limite' }, { para: 'pronta' }]), [limit, 1]);
    assert.deepEqual(reason([{ para: 'pronta' }, { para: 'pronta' }]), ['', 0], 'pronta não é pausa');
    assert.deepEqual(reason([{ para: 'limite' }, null], { second: false }), [limit, 1], 'cartela 2 bloqueada não conta');
    assert.deepEqual(reason([{ para: 'limite' }, null], { used: [true, false] }), [limit, 1], 'cartela sem uso não conta');
    assert.deepEqual(reason([{ para: 'erro' }, { para: 'perto' }]), ['tenta de novo em um minuto', 0]);
});

test('VIP acabando: diz quando e quais param, com code estável', () => {
    const vipAte = NOW + 24 * HOUR;
    const state = { loja: { vipAte }, automation: { autoPotion: true, passeAuto: true, filaXp: { on: true } } };
    const { items } = describeGameAutomations({ open: true, state, nowMs: NOW });
    const first = vipEnding({ state, items, nowMs: NOW });
    assert.deepEqual(first.names, ['EXP Share', 'Resgate do Passe'], 'Poção não exige VIP');
    assert.match(first.text, /^O VIP acaba em \d\d\/\d\d às \d\d:\d\d\. Vão parar: EXP Share e Resgate do Passe\.$/);
    assert.equal(first.vipAte, vipAte);
    assert.equal(vipEnding({ state, items, nowMs: vipAte - 1 }).code, first.code);
    assert.equal(vipEnding({ state, items, nowMs: NOW - 1 }), null, 'mais de 24 h');

    const ended = vipEnding({ state, items, nowMs: vipAte });
    assert.match(ended.text, /^O VIP acabou em .+ Pararam: /);
    assert.notEqual(ended.code, first.code);
    assert.equal(vipEnding({ state, items, nowMs: vipAte + 24 * HOUR + 1 }), null);
});

test('VIP acabando: um nome, muitos nomes, nenhum e dados ruins', () => {
    const state = { loja: { vipAte: NOW + HOUR } };
    const some = (count) => Array.from({ length: count }, (_, i) => ({ id: `a${i}`, name: `A${i}`, vip: true, on: true }));
    assert.match(vipEnding({ state, items: some(1), nowMs: NOW }).text, /Vai parar: A0\.$/);
    const many = vipEnding({ state, items: some(9), nowMs: NOW });
    assert.match(many.text, /Vão parar: A0, A1, A2, A3, A4 e mais 4\.$/);
    assert.equal(many.names.length, 9);
    assert.equal(vipEnding({ state, items: [{ name: 'Poção', vip: false, on: true }, { name: 'Boss', vip: true, on: false }, null], nowMs: NOW }), null);
    for (const input of [undefined, {}, { state: null, items: some(1) }, { state: { loja: { vip: true } }, items: some(1) }, { state: { loja: { vipAte: 'x' } }, items: some(1) }, { state, items: 'x', nowMs: NOW }]) {
        assert.equal(vipEnding(input), null);
    }
});
