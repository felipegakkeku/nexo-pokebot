import assert from 'node:assert/strict';
import test from 'node:test';
import { planPvpTeam, pvpFormationIds, readPvpFormations } from '../src/headless/pvp-formations.mjs';
import { applyPvpMessage, evaluatePvpQueue } from '../src/headless/protocol-engine.mjs';
import { screenRefusal } from '../src/headless/screen-rules.mjs';
import { evaluateAutoPvpTeam } from '../src/headless/trainer-sniper.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const NOW = 10_000_000;
const MIN = 60_000;
const slots = (given = {}) => [1, 2, 3, 4, 5].map((slot) => ({ slot, nome: '', ids: [], casas: {}, livreEm: 0, ...given[slot] }));
const pvpWith = (given, emUso = 1) => {
    const pvp = {};
    applyPvpMessage(pvp, { t: 'pvp', time: given[emUso]?.ids ?? [], casas: {}, emUso, formacoes: slots(given) }, NOW);
    return pvp;
};
const team = { pokemonIds: [1, 2], casas: { 1: 0, 2: 1 } };

test('formações: edita a que está em campo, usa a que já está pronta e espera os 30 min', () => {
    assert.deepEqual(planPvpTeam({}, team, NOW), { kind: 'unknown' });
    assert.deepEqual(planPvpTeam(pvpWith({ 1: { ids: [3] } }), team, NOW),
        { kind: 'send', frame: { t: 'pvp.formacao.salvar', slot: 1, ...team } });
    assert.deepEqual(planPvpTeam(pvpWith({ 1: { ids: [3], livreEm: NOW + 5 * MIN } }), team, NOW), { kind: 'wait', until: NOW + 5 * MIN });
    // Trocar para uma pronta não tem espera, mesmo com as duas travadas para edição.
    const locked = { livreEm: NOW + 5 * MIN };
    const pvp = pvpWith({ 1: { ids: [3], ...locked }, 4: { ids: [2, 1], casas: team.casas, ...locked } });
    assert.deepEqual(planPvpTeam(pvp, team, NOW), { kind: 'send', frame: { t: 'pvp.formacao.usar', slot: 4 } });
    assert.equal(planPvpTeam(pvpWith({ 1: { ids: [1, 2], casas: team.casas } }), team, NOW).kind, 'same');
    assert.equal(planPvpTeam(pvpWith({ 1: { ids: [1, 2], casas: { 1: 5, 2: 6 } } }), team, NOW).kind, 'send', 'mudou só de casa');
    // Sem equipe e com a atual travada, vai para a primeira vaga vazia.
    assert.equal(planPvpTeam(pvpWith({ 1: { ids: [], ...locked } }), team, NOW).frame.slot, 2);
    assert.deepEqual(pvpFormationIds(pvp), [3, 2, 1]);
    assert.deepEqual(readPvpFormations([{ slot: 9 }, null]), []);
});

test('formações: a tela recusa edição travada e dois envios seguidos', () => {
    const pvp = pvpWith({ 1: { ids: [3], livreEm: NOW + MIN } });
    const code = (frame, extra = {}) => screenRefusal(frame, { state: { pokemons: [] }, nowMs: NOW, pvp, ...extra })?.code ?? null;
    assert.equal(code({ t: 'pvp.formacao.salvar', slot: 1 }), 'formacao-30min');
    assert.equal(code({ t: 'pvp.formacao.salvar', slot: 2 }), null);
    assert.equal(code({ t: 'pvp.formacao.usar', slot: 1 }), null);
    assert.equal(code({ t: 'pvp.formacao.usar', slot: 2 }, { marks: { pvpFormationAt: NOW - 1_000 } }), 'formacao-espera');
});

const species = new Map([[1, { baseStats: { hp: 90, atk: 90, def: 90, spAtk: 90, spDef: 90, speed: 90 } }]]);
const config = { pvpAutoTeam: true, pvpQueue: true };
const roster = (automation = {}) => ({
    automation, pokemons: [1, 2, 3, 4, 5, 6].map((id) => ({ id, speciesId: 1, nome: `P${id}`, level: 100 * id, potencia: 1, quality: 1 })),
});
const auto = (pvp, tracker, nowMs, state = roster()) => evaluateAutoPvpTeam({ state, pvp, config, tracker, nowMs, serverNowMs: nowMs, speciesCatalog: species }).actions;

test('escalação automática: espera do jogo, recusa e Rodízio não travam a fila', () => {
    const weak = { ids: [1, 2, 3, 4, 5] };
    const locked = pvpWith({ 1: { ...weak, livreEm: NOW + 10 * MIN } });
    locked.asked = true;
    assert.deepEqual(auto(locked, {}, NOW), []);
    assert.deepEqual(locked.autoTeamStatus.until, NOW + 10 * MIN);
    assert.deepEqual(evaluatePvpQueue(locked, config, NOW), [{ t: 'pvp.fila.entrar' }]);
    assert.equal(auto(locked, {}, NOW + 11 * MIN)[0].t, 'pvp.formacao.salvar');

    const rotating = pvpWith({ 1: weak });
    assert.deepEqual(auto(rotating, {}, NOW, roster({ pvpRodizio: { on: true } })), []);
    assert.equal(rotating.autoTeamReady, true);

    const refused = pvpWith({ 1: weak });
    const tracker = {};
    assert.equal(auto(refused, tracker, NOW).length, 1);
    assert.equal(refused.autoTeamReady, false, 'aguarda a resposta do jogo');
    refused.pendingSaveIds = [6];
    assert.match(applyPvpMessage(refused, { t: 'pvp', formacaoRecusa: { msg: 'pvp.formErroEspera', slot: 1 } }, NOW + 1_000), /30 min/);
    assert.equal(refused.pendingSaveIds, null);
    assert.deepEqual(auto(refused, tracker, NOW + MIN), []);
    assert.equal(refused.autoTeamReady, true);
    assert.equal(auto(refused, tracker, NOW + 6 * MIN).length, 1);
});

test('escalação automática: sem resposta do jogo, envia duas vezes e segue com a equipe atual', () => {
    const pvp = pvpWith({ 1: { ids: [1, 2, 3, 4, 5] } });
    const tracker = {};
    const sent = [0, 1, 2, 3].flatMap((i) => auto(pvp, tracker, NOW + i * MIN));
    assert.equal(sent.length, 2);
    assert.equal(pvp.autoTeamReady, true);

    const unknown = {};
    applyPvpMessage(unknown, { t: 'pvp', time: [1, 2, 3, 4, 5] }, NOW);
    const other = {};
    assert.deepEqual(auto(unknown, other, NOW), [{ t: 'pvp.formacoes' }]);
    assert.equal(unknown.autoTeamReady, false);
    assert.deepEqual(auto(unknown, other, NOW + MIN), []);
    assert.equal(unknown.autoTeamReady, true);
});

test('confirmação do jogo atualiza a equipe em campo', () => {
    const pvp = pvpWith({ 1: { ids: [1] } });
    pvp.pendingSaveIds = [6];
    applyPvpMessage(pvp, { t: 'pvp', emUso: 3, formacaoOk: { acao: 'usar', slot: 3 }, formacoes: slots({ 3: { ids: [6, 5] } }) }, NOW);
    assert.deepEqual(pvp.time, [6, 5]);
    assert.equal(pvp.pendingSaveIds, null);
});

test('conta nova: o que mexe com outros jogadores vem desligado', () => {
    const controller = createHeadlessController({ configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, disableAdvisor: true });
    try {
        const cfg = controller.getSnapshot({ includeHunts: false }).config;
        const off = ['pvpQueue', 'pvpKeepAlive', 'pvpAutoTeam', 'sniperEnabled', 'autoGymChallenge', 'autoRaidEnroll', 'autoRaidTeam', 'autoBossEnabled', 'autoTowerEnabled', 'dropRouteEnabled'];
        assert.deepEqual(off.filter((key) => cfg[key] !== false), []);
    } finally {
        controller.stop();
    }
});
