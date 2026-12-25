import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { recordPvpMatch, computePvpMonitor, evaluatePvpMonitor, normalizePvpMonitorLevel } from '../src/headless/pvp-monitor.mjs';
import { applyPvpMessage, checkPvpMonitor, evaluatePvpKeepAlive, evaluatePvpQueue, keepPvpBasics, normalizePvpKeepAliveHours } from '../src/headless/protocol-engine.mjs';

/** 'W' vence (+13), 'L' perde (-9), como o jogo manda hoje. */
function play(seq, { win = 13, loss = -9 } = {}) {
    const pvp = {};
    let t = 0;
    for (const c of seq.replace(/\s/g, '')) recordPvpMatch(pvp, { venci: c === 'W', delta: c === 'W' ? win : loss }, (t += 1000));
    return pvp;
}

test('monitor de PvP: saldo, pico e sequência de derrotas saem do histórico', () => {
    const pvp = play('WWLL');
    assert.equal(pvp.netPr, 8);
    assert.equal(pvp.peakPr, 26);
    const m = computePvpMonitor(pvp);
    assert.equal(m.games, 4);
    assert.equal(m.lossStreak, 2);
    assert.equal(m.drawdown, 18);
});

test('monitor de PvP: o sinal do delta é corrigido e sem delta vale +13 / -9', () => {
    const pvp = {};
    recordPvpMatch(pvp, { venci: false, delta: 9 }, 1);
    recordPvpMatch(pvp, { venci: true }, 2);
    recordPvpMatch(pvp, { venci: false }, 3);
    assert.deepEqual(pvp.history.map((h) => h.delta), [-9, 13, -9]);
    assert.equal(pvp.netPr, -5);
});

test('monitor de PvP: o ponto de equilíbrio acompanha o PR que o jogo realmente dá', () => {
    const padrao = computePvpMonitor(play('WL'));
    assert.ok(Math.abs(padrao.breakEvenWinRate - 9 / 22) < 0.02);
    // derrotas que tiram muito mais PR do que a vitória dá: equilíbrio sobe bem acima de 50%
    const caro = computePvpMonitor(play('WLWLWLWLWLWL', { win: 10, loss: -20 }));
    assert.ok(caro.breakEvenWinRate > 0.55);
});

test('monitor de PvP: o limite de derrotas seguidas encolhe quanto mais a conta vence', () => {
    const neutro = computePvpMonitor({});
    const vencendo = computePvpMonitor(play('WWWWWWWWWW'));
    const perdendo = computePvpMonitor(play('LLWLLWLLWL'));
    assert.equal(neutro.streakLimit, 5);
    assert.equal(vencendo.streakLimit, 4);
    assert.ok(perdendo.streakLimit > neutro.streakLimit);
    assert.ok(perdendo.streakLimit <= 7);
});

test('monitor de PvP: derrotas seguidas dentro do limite não param a fila', () => {
    assert.equal(evaluatePvpMonitor(play('LLLL')).stop, false);
    assert.equal(evaluatePvpMonitor(play('WLLWLLWLL')).stop, false);
});

test('monitor de PvP: derrotas seguidas acima do limite param a fila', () => {
    const r = evaluatePvpMonitor(play('LLLLL'));
    assert.equal(r.stop, true);
    assert.equal(r.rule, 'sequencia');
    assert.match(r.reason, /5 derrotas seguidas/);
});

test('monitor de PvP: quem vinha ganhando para mais cedo numa sequência ruim', () => {
    const r = evaluatePvpMonitor(play('WWWWWWWWWWLLLL'));
    assert.equal(r.stop, true);
    assert.equal(r.rule, 'sequencia');
    assert.equal(r.metrics.lossStreak, 4);
});

test('monitor de PvP: janela ruim sem sequência longa também para (taxa abaixo do equilíbrio e saldo negativo)', () => {
    const r = evaluatePvpMonitor(play('LLLWLLLWLL'));
    assert.equal(r.stop, true);
    assert.equal(r.rule, 'janela');
});

test('monitor de PvP: janela só vale depois de 6 partidas', () => {
    assert.equal(evaluatePvpMonitor(play('LLWLL')).stop, false);
});

test('monitor de PvP: perda lenta espalhada em muitas partidas para pela queda do pico', () => {
    const r = evaluatePvpMonitor(play('WWLLL'.repeat(9), { win: 10, loss: -9 }));
    assert.equal(r.stop, true);
    assert.equal(r.rule, 'queda');
});

test('monitor de PvP: uma sessão boa com derrotas espalhadas não para', () => {
    assert.equal(evaluatePvpMonitor(play('WWLWWLWLWWLWWLL')).stop, false);
});

test('monitor de PvP: o nível muda a tolerância', () => {
    const quatro = play('LLLL');
    assert.equal(evaluatePvpMonitor(quatro, 'cauteloso').stop, true);
    assert.equal(evaluatePvpMonitor(quatro, 'equilibrado').stop, false);
    assert.equal(evaluatePvpMonitor(play('LLLLL'), 'tolerante').stop, false);
    assert.equal(normalizePvpMonitorLevel('qualquer coisa'), 'equilibrado');
});

test('fila de PvP com monitor: para depois da derrota que passa do limite e não volta sozinha', () => {
    const pvp = {};
    const cfg = { pvpQueue: true, pvpMonitor: true, pvpMonitorLevel: 'equilibrado' };
    let now = 0;
    const lose = () => applyPvpMessage(pvp, { t: 'pvp', partida: { venci: false, oponente: { nick: 'R' }, delta: -9 } }, (now += 60_000));
    for (let i = 0; i < 4; i++) { lose(); assert.equal(checkPvpMonitor(pvp, cfg, now), null); }
    pvp.na = true;
    lose();
    pvp.na = true; // o servidor ainda diz que está na fila
    const stop = checkPvpMonitor(pvp, cfg, now);
    assert.ok(stop);
    assert.match(stop.note, /monitor parou a fila.*5 derrotas seguidas/);
    assert.deepEqual(stop.actions, [{ t: 'pvp.fila.sair' }]);
    assert.equal(pvp.halted.rule, 'sequencia');
    assert.equal(pvp.na, false);
    assert.deepEqual(evaluatePvpQueue(pvp, cfg, now + 600_000), []);
    assert.equal(checkPvpMonitor(pvp, cfg, now + 1), null, 'não dispara duas vezes');
});

test('fila de PvP com monitor desligado ou fila desligada: não interfere', () => {
    const pvp = play('LLLLLLLL');
    assert.equal(checkPvpMonitor(pvp, { pvpQueue: true, pvpMonitor: false }, 1), null);
    assert.equal(checkPvpMonitor(pvp, { pvpQueue: false, pvpMonitor: true }, 1), null);
    assert.equal(pvp.halted, undefined);
    assert.equal(evaluatePvpQueue(pvp, { pvpQueue: true, pvpMonitor: false }, 0)[0].t, 'pvp.info');
});

const H = 3_600_000;
const NOW = 1_800_000_000_000;
const CFG = { pvpKeepAlive: true, pvpKeepAliveHours: 3 };
const comRank = (rank, extra = {}) => {
    const pvp = { ...extra };
    applyPvpMessage(pvp, { t: 'pvp', rank }, NOW, NOW);
    return pvp;
};
const tipos = (r) => r.actions.map((a) => a.t);

test('PvP antes das 24h: entra dentro da folga, joga uma e não volta para a fila', () => {
    const pvp = comRank({ pontos: 1800, partidas: 40, decaiEm: NOW + 5 * H });
    assert.equal(pvp.decayAt, NOW + 5 * H);
    assert.deepEqual(tipos(evaluatePvpKeepAlive(pvp, CFG, NOW + 1000)), [], 'fora da folga não faz nada');

    const t = NOW + 2.5 * H;
    assert.deepEqual(evaluatePvpKeepAlive(pvp, CFG, t).actions, [{ t: 'pvp.info' }], 'confere o prazo antes de entrar');
    applyPvpMessage(pvp, { t: 'pvp', rank: { pontos: 1800, partidas: 40, decaiEm: NOW + 5 * H } }, t, t);
    const entra = evaluatePvpKeepAlive(pvp, CFG, t + 1000);
    assert.deepEqual(tipos(entra), ['pvp.fila.entrar']);
    assert.match(entra.note, /faltam 150 min/);

    applyPvpMessage(pvp, { t: 'pvp', fila: { na: true } }, t + 2000, t + 2000);
    assert.deepEqual(tipos(evaluatePvpKeepAlive(pvp, CFG, t + H / 2)), [], 'na fila só espera');

    const fim = t + H / 2;
    applyPvpMessage(pvp, { t: 'pvp', partida: { venci: false, delta: -9, pontos: 1791, partidas: 41, criadoEm: fim } }, fim, fim);
    assert.equal(pvp.decayAt, fim + 24 * H);
    assert.equal(tipos(evaluatePvpKeepAlive(pvp, CFG, fim + 30_000)).includes('pvp.fila.entrar'), false, 'uma partida basta');
});

test('PvP antes das 24h: não entra abaixo de 1500 PR, em posicionamento ou desligado', () => {
    for (const rank of [{ pontos: 1499, partidas: 40, decaiEm: NOW + H }, { pontos: 1600, partidas: 3, decaiEm: NOW + H }, null]) {
        assert.deepEqual(tipos(evaluatePvpKeepAlive(comRank(rank), CFG, NOW + 1000)), []);
    }
    const alto = { pontos: 1800, partidas: 40, decaiEm: NOW + H };
    assert.deepEqual(tipos(evaluatePvpKeepAlive(comRank(alto), { pvpKeepAlive: false }, NOW + 1000)), []);
});

test('PvP antes das 24h: já jogou por fora sai da fila; recusa do jogo é respeitada', () => {
    const pvp = comRank({ pontos: 1800, partidas: 40, decaiEm: NOW + H });
    assert.deepEqual(tipos(evaluatePvpKeepAlive(pvp, CFG, NOW + 1000)), ['pvp.fila.entrar']);
    applyPvpMessage(pvp, { t: 'pvp', fila: { na: true } }, NOW + 1500, NOW + 1500);
    applyPvpMessage(pvp, { t: 'pvp', rank: { pontos: 1810, partidas: 41, decaiEm: NOW + 24 * H } }, NOW + 2000, NOW + 2000);
    assert.deepEqual(tipos(evaluatePvpKeepAlive(pvp, CFG, NOW + 3000)), ['pvp.fila.sair']);

    const rec = comRank({ pontos: 1800, partidas: 40, decaiEm: NOW + H });
    applyPvpMessage(rec, { t: 'pvp', filaRecusa: { msg: 'Escale 6 Pokémon', restaMs: 120_000 } }, NOW, NOW);
    assert.equal(rec.refusal, 'Escale 6 Pokémon');
    assert.deepEqual(tipos(evaluatePvpKeepAlive(rec, CFG, NOW + 60_000)), []);
    assert.deepEqual(tipos(evaluatePvpKeepAlive(rec, CFG, NOW + 130_000)), ['pvp.fila.entrar']);
});

test('PvP antes das 24h: fila parada pelo monitor ainda joga a partida que segura os pontos', () => {
    const rank = { pontos: 1800, partidas: 40, decaiEm: NOW + H };
    assert.deepEqual(tipos(evaluatePvpKeepAlive(comRank(rank), { ...CFG, pvpQueue: true }, NOW + 1000)), [], 'fila normal cuida');
    assert.deepEqual(tipos(evaluatePvpKeepAlive(comRank(rank, { halted: { rule: 'janela' } }), { ...CFG, pvpQueue: true }, NOW + 1000)), ['pvp.fila.entrar']);
    assert.deepEqual(Object.keys(keepPvpBasics({ time: [1], decayAt: 5, halted: {}, na: true })), ['time', 'decayAt']);
    assert.equal(normalizePvpKeepAliveHours(99), 6);
});

test('PvP antes das 24h no motor: lê o prazo do servidor e entra na fila', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-pvp-'));
    writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ liveEnabled: false, pvpKeepAlive: true, pvpKeepAliveHours: 3 }));
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 86_400;
    const token = `${b64({ alg: 'none' })}.${b64({ nick: 'Teste', contaId: 1, provedor: 'google', exp })}.x`;
    const sent = [];
    let ws;
    const rx = (m) => ws.onmessage?.({ data: JSON.stringify(m) });
    const controller = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'), liveRunner: async () => {}, liveDisposer: () => {},
        fetch: async () => { throw new Error('sem rede'); },
        resolveSession: () => ({ nick: 'Teste', token, provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'Teste', exp }, source: 'mock', cachePath: join(dir, 's.json') }),
        wsFactory: () => {
            ws = {
                readyState: 1,
                close() { this.readyState = 3; },
                send(raw) {
                    const m = JSON.parse(raw);
                    sent.push(m.t);
                    if (m.t === 'pvp.info') queueMicrotask(() => rx({ t: 'pvp', time: [1], rank: { pontos: 1900, partidas: 30, decaiEm: Date.now() + 3_600_000 } }));
                },
            };
            queueMicrotask(() => {
                ws.onopen?.();
                rx({ t: 'welcome', hunts: [], catalogoBolas: [], estado: { cheio: true, nick: 'Teste', level: 100, gold: 1, activeId: 1, balls: {}, items: {}, pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 100, slot: 0 }] } });
            });
            return ws;
        },
    });
    t.after(() => { controller.stop(); rmSync(dir, { recursive: true, force: true }); });
    await controller.start?.();
    for (let i = 0; i < 100 && !sent.includes('pvp.fila.entrar'); i += 1) {
        await new Promise((r) => { setTimeout(r, 100); });
        rx({ t: 'estado', estado: { gold: i + 2 } });
    }
    assert.ok(sent.indexOf('pvp.info') >= 0 && sent.indexOf('pvp.fila.entrar') > sent.indexOf('pvp.info'), sent.join(','));
    assert.equal(sent.filter((x) => x === 'pvp.fila.entrar').length, 1);
    const snap = controller.getSnapshot();
    assert.match(JSON.stringify(snap.log || snap.logs || snap), /para completar 24h sem jogar/);
});
