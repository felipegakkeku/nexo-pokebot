// Desafio automático de Ginásio: escolha, prazo de 24h, recusas e o caminho completo no motor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { applyGymMessage, createGymAuto, evaluateGymAuto, markGymSent, pickGymToChallenge, restartGymAuto } from '../src/headless/gym-auto.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const NOW = Date.parse('2026-12-08T15:00:00Z');
const MIN = 60_000;
const H = 60 * MIN;
const ON = { autoGymChallenge: true };
const state = { level: 300, pokemons: [{ id: 1 }, { id: 2 }] };
const gin = (tipo, meu, lider, over = {}) => ({ tipo, lider: { playerId: 9, nick: 'Rival', poder: lider }, souLider: false, meuTime: { pokemonIds: [1, 2], poder: meu }, ...over });
const info = (...ginasios) => ({ ginasios, podeRegistrar: true, nivelMin: 150 });
const tipos = (r) => r.actions.map((a) => `${a.t}${a.tipo ? `:${a.tipo}` : ''}`);

test('escolhe o ginásio com mais folga e recusa os casos arriscados', () => {
    const pick = (i, pokemons = state.pokemons, blocked = {}) => pickGymToChallenge(i, pokemons, blocked, NOW)?.tipo ?? null;
    assert.equal(pick(info(gin('FIRE', 1200, 1000), gin('WATER', 1500, 1000))), 'WATER');
    assert.equal(pick(info(gin('FIRE', 1100, 1000))), 'FIRE', 'exatamente 10% acima');
    assert.equal(pick(info(gin('FIRE', 1090, 1000))), null, 'menos de 10% acima');
    assert.equal(pick(info(gin('FIRE', 1500, 1000, { souLider: true }))), null, 'já é nosso');
    assert.equal(pick(info(gin('FIRE', 1500, 1000, { lider: null }))), null, 'sem líder');
    assert.equal(pick(info(gin('FIRE', 1500, 1000, { meuTime: null }))), null, 'sem time salvo');
    assert.equal(pick(info(gin('FIRE', 1500, 1000, { meuTime: { pokemonIds: [], poder: 1500 } }))), null, 'time vazio');
    assert.equal(pick(info(gin('FIRE', 1500, 0))), null, 'poder do líder desconhecido');
    assert.equal(pick(info(gin('FIRE', 1500, 1000)), [{ id: 1 }]), null, 'Pokémon do time saiu da conta');
    assert.equal(pick({ ...info(gin('FIRE', 1500, 1000)), podeRegistrar: false }), null);
    assert.equal(pick(info(gin('FIRE', 1500, 1000)), state.pokemons, { FIRE: NOW + 1 }), null, 'dentro do prazo');
    assert.equal(pick(null), null);
});

test('pergunta a lista, confere o prazo no painel, desafia uma vez e espera 24h', () => {
    const gym = createGymAuto();
    const run = (at, over = {}) => evaluateGymAuto(gym, { config: ON, state, nowMs: at, ...over });
    const lista = info(gin('FIRE', 1500, 1000));
    assert.deepEqual(tipos(run(NOW)), ['ginasio.info']);
    assert.deepEqual(tipos(run(NOW + 1)), [], 'espera a lista');
    applyGymMessage(gym, { t: 'ginasio', info: lista }, NOW + 2);
    assert.deepEqual(tipos(run(NOW + 3)), ['ginasio.painel:FIRE']);
    assert.deepEqual(tipos(run(NOW + 4)), [], 'espera o painel');
    applyGymMessage(gym, { t: 'ginasio', painel: { tipo: 'WATER', desafioCooldownMs: 0 } }, NOW + 5);
    assert.deepEqual(tipos(run(NOW + 6)), [], 'painel de outro ginásio não vale');
    applyGymMessage(gym, { t: 'ginasio', painel: { tipo: 'FIRE', desafioCooldownMs: 0 } }, NOW + 7);
    const go = run(NOW + 8);
    assert.deepEqual(go.actions, [{ t: 'ginasio.desafiar', tipo: 'FIRE' }]);
    assert.match(go.note.text, /desafiando FIRE \(poder 1500 contra 1000 do líder\)/);
    const nota = applyGymMessage(gym, { t: 'ginasio', desafio: { tipo: 'FIRE', venci: false } }, NOW + 9);
    assert.match(nota.text, /perdeu o desafio/);

    let sent = [];
    for (let at = NOW + MIN; at < NOW + 24 * H; at += MIN) {
        const r = tipos(run(at));
        sent = sent.concat(r);
        if (r.includes('ginasio.info')) applyGymMessage(gym, { info: lista }, at + 1);
        if (r.includes('ginasio.painel:FIRE')) applyGymMessage(gym, { painel: { tipo: 'FIRE' } }, at + 1);
    }
    assert.equal(sent.some((x) => x !== 'ginasio.info'), false, 'nenhuma tentativa dentro das 24h');
    assert.ok(sent.length <= 50, `pergunta a lista no máximo a cada 30 min (${sent.length})`);
});

test('prazo aberto no servidor bloqueia o desafio até vencer', () => {
    const gym = createGymAuto();
    const run = (at) => tipos(evaluateGymAuto(gym, { config: ON, state, nowMs: at }));
    run(NOW);
    applyGymMessage(gym, { info: info(gin('FIRE', 1500, 1000), gin('WATER', 1200, 1000)) }, NOW);
    assert.deepEqual(run(NOW + 1), ['ginasio.painel:FIRE']);
    applyGymMessage(gym, { painel: { tipo: 'FIRE', desafioCooldownMs: 5 * H } }, NOW + 1);
    assert.deepEqual(run(NOW + 2), ['ginasio.painel:WATER'], 'passa para o próximo ginásio');
    applyGymMessage(gym, { painel: { tipo: 'WATER', desafioCooldownMs: H } }, NOW + 3);
    assert.deepEqual(run(NOW + 4), []);
    assert.equal(gym.blocked.FIRE, NOW + 2 + 5 * H);
});

test('recusa e falta de resposta contam como tentativa; desligado ou ocupado não envia nada', () => {
    const ateDesafiar = () => {
        const gym = createGymAuto();
        const run = (at, over = {}) => evaluateGymAuto(gym, { config: ON, state, nowMs: at, ...over });
        run(NOW);
        applyGymMessage(gym, { info: info(gin('FIRE', 1500, 1000)) }, NOW);
        run(NOW + 1);
        applyGymMessage(gym, { painel: { tipo: 'FIRE', desafioCooldownMs: 0 } }, NOW + 1);
        return { gym, run };
    };
    const a = ateDesafiar();
    a.run(NOW + 2);
    markGymSent(a.gym, NOW + 2);
    assert.match(applyGymMessage(a.gym, { recusado: 'x' }, NOW + 3).text, /recusou/);
    assert.equal(a.gym.blocked.FIRE, NOW + 2 + 24 * H);
    assert.equal(applyGymMessage(a.gym, { recusado: 'x' }, NOW + 4), null, 'recusa de outro pedido não vira aviso');

    const b = ateDesafiar();
    b.run(NOW + 2);
    markGymSent(b.gym, NOW + 2);
    assert.equal(b.run(NOW + MIN).note, null);
    assert.match(b.run(NOW + 3 * MIN).note.text, /não respondeu/);
    assert.ok(b.gym.blocked.FIRE > NOW + 23 * H);

    const c = ateDesafiar();
    assert.deepEqual(tipos(c.run(NOW + 2, { busy: true })), []);
    assert.deepEqual(tipos(c.run(NOW + 3)), ['ginasio.painel:FIRE'], 'depois de ocupada, confere o prazo de novo');

    const novo = (over) => tipos(evaluateGymAuto(createGymAuto(), { config: ON, state, nowMs: NOW, ...over }));
    assert.deepEqual(novo({ config: {} }), []);
    assert.deepEqual(novo({ config: { autoGymChallenge: 'sim' } }), []);
    assert.deepEqual(novo({ busy: true }), []);
    assert.deepEqual(novo({ state: { ...state, level: 149 } }), []);
    assert.deepEqual(novo({ state: null }), []);
});

test('textos do desafio de Ginásio têm tradução EN', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const out = (m) => nexoI18n.t(applyGymMessage(Object.assign(createGymAuto(), { sent: { tipo: 'FIRE', at: 0 } }), m, NOW).text);
    assert.equal(out({ desafio: { tipo: 'FIRE', venci: true, tomouLideranca: true } }), 'FIRE Gym: won the challenge and took the lead.');
    assert.equal(out({ desafio: { tipo: 'FIRE', venci: true } }), 'FIRE Gym: won the challenge, but did not take the lead.');
    assert.equal(out({ desafio: { tipo: 'FIRE' } }), 'FIRE Gym: lost the challenge. The next attempt there opens in 24 hours.');
    assert.equal(out({ recusado: 'x' }), 'FIRE Gym: the game refused the challenge. Nexo only tries it again in 24 hours.');
    assert.equal(nexoI18n.t('Ginásio FIRE: o jogo não respondeu ao desafio. O Nexo só tenta de novo nele em 24 horas.'), 'FIRE Gym: the game did not answer the challenge. Nexo only tries it again in 24 hours.');
    assert.equal(nexoI18n.t('Ginásio automático: desafiando FIRE (poder 1500 contra 1000 do líder).'), "Automatic Gym: challenging FIRE (power 1500 against the leader's 1000).");
    assert.equal(nexoI18n.t('Ginásio FIRE liberado'), 'FIRE Gym unlocked', 'regra antiga preservada');
});

async function motor(t, cfg) {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-gym-'));
    writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ liveEnabled: false, ...cfg }));
    const sent = [];
    let ws;
    const rx = (m) => ws.onmessage?.({ data: JSON.stringify(m) });
    const ctrl = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'), disableHeadlessHuntGuide: true, liveRunner: async () => {}, liveDisposer: () => {},
        fetch: async () => { throw new Error('sem rede'); },
        resolveSession: () => ({ nick: 'Teste', token: 'tok', provedor: 'pokeidle' }),
        wsFactory: () => {
            ws = {
                readyState: 1,
                close() { this.readyState = 3; },
                send(raw) {
                    const m = JSON.parse(raw);
                    sent.push(m);
                    const reply = {
                        'ginasio.info': { info: info(gin('FIRE', 1500, 1000)) },
                        'ginasio.painel': { painel: { tipo: m.tipo, desafioCooldownMs: 0 } },
                        'ginasio.desafiar': { desafio: { tipo: m.tipo, venci: true, tomouLideranca: true, replay: { grande: 'REPLAY' } } },
                    }[m.t];
                    if (reply) setTimeout(() => rx({ t: 'ginasio', ...reply }), 2);
                },
            };
            return ws;
        },
    });
    t.after(() => { ctrl.stop(); rmSync(dir, { recursive: true, force: true }); });
    await ctrl.start();
    ws.onopen?.();
    rx({ t: 'welcome', hunts: [], catalogoBolas: [], estado: { cheio: true, nick: 'Teste', level: 300, gold: 1, activeId: 1, balls: {}, items: {}, pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 100, slot: 0 }, { id: 2, speciesId: 4, nome: 'Charmander', level: 50 }] } });
    for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => { setTimeout(r, 40); });
        rx({ t: 'estado', estado: { gold: i + 2 } });
    }
    return { ctrl, sent };
}

test('no motor: desafia uma vez, registra o resultado e não mexe em time nenhum', async (t) => {
    const { ctrl, sent } = await motor(t, { autoGymChallenge: true });
    assert.deepEqual(sent.filter((m) => m.t.startsWith('ginasio')), [
        { t: 'ginasio.info' }, { t: 'ginasio.painel', tipo: 'FIRE' }, { t: 'ginasio.desafiar', tipo: 'FIRE' },
    ]);
    assert.equal(sent.some((m) => /salvar|equipe/.test(m.t)), false);
    const snap = JSON.stringify(ctrl.getSnapshot());
    assert.match(snap, /Ginásio FIRE: venceu o desafio e assumiu a liderança/);
    assert.equal(snap.includes('REPLAY'), false);
    await ctrl.triggerAction('gym-challenge', { tipo: 'water' });
    assert.deepEqual(sent.filter((m) => m.t === 'ginasio.desafiar').at(-1), { t: 'ginasio.desafiar', tipo: 'WATER' });
});

test('no motor: desligado por padrão e ligado só com true', async (t) => {
    const { ctrl, sent } = await motor(t, {});
    assert.equal(sent.some((m) => m.t.startsWith('ginasio')), false);
    const cfg = () => ctrl.getSnapshot({ includeHunts: false }).config.autoGymChallenge;
    assert.equal(cfg(), false);
    ctrl.updateConfig({ autoGymChallenge: 'x' });
    assert.equal(cfg(), false);
    ctrl.updateConfig({ autoGymChallenge: true });
    assert.equal(cfg(), true);
});

test('desafio que não saiu preserva os outros bloqueios do dia e espera antes de perguntar de novo', () => {
    const gym = Object.assign(createGymAuto(), { blocked: { WATER: NOW + 5 * H, FIRE: NOW + 24 * H }, sent: { tipo: 'FIRE', at: NOW } });
    const next = restartGymAuto(gym, NOW);
    assert.deepEqual(next.blocked, { WATER: NOW + 5 * H });
    assert.equal(next.sent, null);
    const run = (at) => tipos(evaluateGymAuto(next, { config: ON, state, nowMs: at }));
    assert.deepEqual(run(NOW + 1_000), []);
    assert.deepEqual(run(NOW + 2 * MIN), ['ginasio.info']);
});
