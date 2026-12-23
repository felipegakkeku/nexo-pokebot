import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { createFarmAlertMonitor, farmIdleReason, normalizeFarmAlerts } from '../src/modules/farm-alerts.mjs';

const start = 1_000_000;
function snapshot(seconds, options, { gold = 0, stock = 20, account = 'acc', status = 'connected', blocked = false } = {}) {
    return {
        status,
        session: { contaId: account },
        config: { farmAlerts: normalizeFarmAlerts(options) },
        lastGameDataAt: start + seconds * 1000,
        stats: { netGold: gold, uptimeSec: seconds, kills: seconds / 2 },
        farmAlertData: { ballId: 2, ballQty: stock, ballUse: { 2: seconds / 10 }, restockBlocked: blocked },
    };
}

test('só o farm parado vem ligado por padrão e limites normalizados para perfis antigos', () => {
    assert.deepEqual(normalizeFarmAlerts(), {
        loss: false, lowStock: false, emptyStock: false, connection: false, blocked: false, tokenExpiry: false,
        windowMinutes: 10, lossPerHour: 5000, lowQty: 10, idle: true, idleMinutes: 8,
    });
    assert.equal(normalizeFarmAlerts({ loss: true }).idle, true, 'config salva sem o campo já nasce com o alerta ligado');
    assert.equal(normalizeFarmAlerts({ idle: false }).idle, false);
    assert.equal(normalizeFarmAlerts({ idleMinutes: 1 }).idleMinutes, 3);
    assert.equal(normalizeFarmAlerts({ windowMinutes: 300 }).windowMinutes, 60);
});

test('prejuízo exige atividade em duas metades, ignora gasto isolado e não atravessa contas', () => {
    const monitor = createFarmAlertMonitor();
    const pref = { loss: true, windowMinutes: 2, lossPerHour: 100 };
    const results = [];
    for (let seconds = 0; seconds <= 180; seconds += 10) {
        const now = start + seconds * 1000;
        const loss = monitor(1, snapshot(seconds, pref, { gold: -seconds * 2 }), now);
        const isolated = monitor(2, snapshot(seconds, pref, { gold: seconds >= 70 ? -500 : 0 }), now);
        assert.equal(isolated.length, 0);
        if (loss.length) results.push([seconds, loss[0].title]);
    }
    assert.deepEqual(results, [[130, 'Prejuízo no farm']]);
});

test('estoque e conexão confirmam espera, deduplicam e podem alertar após recuperação', () => {
    const monitor = createFarmAlertMonitor();
    const pref = { lowStock: true, emptyStock: true, connection: true, blocked: true };
    const step = (at, change) => monitor(1, snapshot(at, pref, change), start + at * 1000);
    assert.deepEqual(step(0, { stock: 2 }), []);
    assert.match(step(10, { stock: 2 })[0].text, /Great Ball · 2/);
    assert.deepEqual(step(30, { stock: 2 }), []);
    assert.deepEqual(step(35, { stock: 20 }), []);
    assert.deepEqual(step(40, { stock: 7 }), []);
    assert.deepEqual(step(55, { stock: 7 }), []);
    assert.equal(step(70, { stock: 7 })[0].title, 'Estoque baixo');
    assert.deepEqual(step(80, { stock: 0, blocked: true }), []);
    assert.deepEqual(step(90, { stock: 0, blocked: true }).map((event) => event.title), ['Estoque zerado', 'Reposição bloqueada']);
    assert.deepEqual(step(100, { status: 'paused' }), []);
    assert.deepEqual(step(110, { status: 'error' }), []);
    assert.equal(step(120, { status: 'error' })[0].section, 'connections');
    assert.deepEqual(step(130, { status: 'connected' }), []);
    assert.deepEqual(step(140, { status: 'error', account: 'different' }), []);
});

test('sessão perto de vencer avisa uma vez, só com a opção ligada, e some após renovar', () => {
    const monitor = createFarmAlertMonitor();
    const nowSec = start / 1000;
    const snap = (expSec, on = true) => ({
        status: 'connected',
        session: { contaId: 'acc', exp: expSec },
        config: { farmAlerts: normalizeFarmAlerts({ tokenExpiry: on }) },
    });
    assert.equal(monitor('acc', snap(nowSec + 3 * 3600, true), start).length, 0);
    assert.equal(monitor('acc', snap(nowSec + 3600, true), start).length, 0);
    const events = monitor('acc', snap(nowSec + 3600, true), start + 11_000);
    assert.equal(events.length, 1);
    assert.equal(events[0].title, 'Sessão perto de vencer');
    assert.equal(monitor('acc', snap(nowSec + 3600, true), start + 12_000).length, 0);
    assert.equal(monitor('acc', snap(nowSec + 3600, false), start + 90_000).length, 0);
});

function idleRunner(options) {
    const monitor = createFarmAlertMonitor();
    let now = start;
    const fired = [];
    // Avança em passos de 2 s, como o ciclo de avisos do app.
    const run = (seconds, { kills = 0, reason = 'center', status = 'connected', pref = options, stale = false } = {}) => {
        const before = fired.length;
        for (let i = 0; i < seconds; i += 2) {
            now += 2000;
            fired.push(...monitor(1, {
                status, session: { contaId: 'acc' }, config: { farmAlerts: normalizeFarmAlerts(pref) },
                farmIdle: reason, lastGameDataAt: stale ? now - 300_000 : now, stats: { kills },
            }, now));
        }
        return fired.slice(before);
    };
    return run;
}

test('farm parado avisa uma vez por episódio, com o motivo, e rearma ao abater', () => {
    const run = idleRunner({});
    assert.deepEqual(run(470, { kills: 5 }), [], 'nada antes de 8 min');
    const [event] = run(20, { kills: 5 });
    assert.deepEqual(event, { title: 'Farm parado', text: 'Parada no Centro · sem abates há 8 min', section: 'overview' });
    assert.deepEqual(run(3600, { kills: 5 }), [], 'uma vez só no episódio');
    assert.deepEqual(run(3600, { kills: 5, reason: 'noKills' }), [], 'mudar o motivo não repete');
    assert.deepEqual(run(3600, { kills: 5, pref: { loss: true } }), [], 'salvar os alertas não repete');
    assert.deepEqual(run(400, { kills: 6, reason: 'noKills' }), []);
    assert.match(run(100, { kills: 6, reason: 'noKills' })[0].text, /^Na hunt, mas sem abates/);
});

test('farm parado: conta abatendo, pausada, em atividade ou desligado não avisa', () => {
    const farming = idleRunner({});
    for (let kills = 1; kills < 100; kills++) assert.deepEqual(farming(60, { kills, reason: 'noKills' }), []);
    assert.deepEqual(idleRunner({})(3600, { reason: null }), []);
    assert.deepEqual(idleRunner({})(3600, { status: 'paused' }), []);
    assert.deepEqual(idleRunner({})(3600, { status: 'connecting' }), []);
    assert.deepEqual(idleRunner({})(3600, { stale: true }), [], 'jogo sem dados = reconectando');
    assert.deepEqual(idleRunner({ idle: false })(3600), []);
    const restarted = idleRunner({});
    restarted(400);
    restarted(10, { status: 'paused' });
    assert.deepEqual(restarted(400), [], 'iniciar de novo recomeça a contagem');
});

test('farm parado: quedas curtas de conexão não zeram a contagem', () => {
    const run = idleRunner({ idleMinutes: 8 });
    const events = [];
    for (let i = 0; i < 4; i++) {
        events.push(...run(180), ...run(4, { status: 'error' }), ...run(4, { status: 'connecting' }));
    }
    assert.equal(events.length, 1);
});

test('motivo do farm parado: atividades e ida escolhida ao Centro ficam de fora', () => {
    const hunt = { huntSlug: 'kanto-1', noCentro: false };
    const alive = [{ hp: 0 }, { hp: 10 }];
    assert.equal(farmIdleReason({ state: { noCentro: true } }), 'center');
    assert.equal(farmIdleReason({ state: { noCentro: true }, centerChosen: true }), null);
    assert.equal(farmIdleReason({ state: { noCentro: false } }), 'noHunt');
    assert.equal(farmIdleReason({ state: hunt, team: [{ hp: 0 }, { hp: 0 }] }), 'fainted');
    assert.equal(farmIdleReason({ state: hunt, team: alive }), 'noKills');
    assert.equal(farmIdleReason({ state: hunt, team: [{ id: 1 }] }), 'noKills', 'HP ausente não é desmaio');
    assert.equal(farmIdleReason({ state: hunt, inActivity: true }), null);
    assert.equal(farmIdleReason({ state: hunt, arenaAt: 1_000_000, now: 1_060_000 }), null);
    assert.equal(farmIdleReason({ state: null }), null);
});

test('controlador: reconectar já no Centro conta como parada; ir ao Centro de propósito não', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-farm-idle-'));
    let nowMs = 1_700_000_000_000;
    const sent = [];
    let ws = null;
    const token = `x.${Buffer.from(JSON.stringify({ nick: 'Ash', exp: nowMs + 1e9 })).toString('base64url')}.x`;
    // Config de antes deste alerta: tem farmAlerts, mas sem o campo novo.
    writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ farmAlerts: { loss: true } }));
    const controller = createHeadlessController({
        cwd: dir,
        configPath: join(dir, 'cfg.json'),
        nowFn: () => nowMs,
        disableHeadlessHuntGuide: true,
        disableBrowserProfileSync: true,
        disableVotePolling: true,
        initialConfig: { huntGuideMode: 'off', farmObjective: 'off', restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, liveEnabled: false },
        resolveSession: () => ({ nick: 'Ash', token, provedor: 'pokeidle' }),
        wsFactory: () => {
            ws = { readyState: 1, send(raw) { sent.push(JSON.parse(String(raw))); }, close() { this.readyState = 3; } };
            return ws;
        },
    });
    const sendIn = (obj) => ws.onmessage?.({ data: JSON.stringify(obj) });
    const welcome = (estado) => {
        controller.start();
        ws.onopen?.();
        sendIn({ t: 'welcome', hunts: [{ slug: 'h1', nome: 'H1' }], estado: { cheio: true, nick: 'Ash', level: 50, centroLivreEm: 0, ...estado } });
    };
    const reason = () => controller.getSnapshot({ lite: true }).farmIdle;
    try {
        welcome({ noCentro: false, huntSlug: 'h1' });
        assert.equal(controller.getSnapshot().config.farmAlerts.idle, true);
        assert.equal(reason(), 'noKills');
        // Morreu com a conexão caída e voltou depois de 15 s, já no Centro.
        nowMs += 40_000;
        sent.length = 0;
        welcome({ noCentro: true, huntSlug: null });
        assert.equal(reason(), 'center');
        nowMs += 6000;
        sendIn({ t: 'estado', estado: { noCentro: true } });
        assert.equal(sent.some((f) => f.t === 'hunt.select'), false, 'segue parada no Centro, só avisa');
        assert.equal(controller.getSnapshot({ lite: true }).trainer.huntSlug, 'h1', 'a volta usa a última hunt');
        assert.equal(controller.setHunt('h1'), true);
        sendIn({ t: 'estado', estado: { noCentro: false, huntSlug: 'h1' } });
        assert.equal(reason(), 'noKills');
        // Ida pelo jogo ou pelo botão: escolha da pessoa, inclusive depois de reconectar.
        nowMs += 60_000;
        assert.equal(controller.triggerAction('go-center'), true);
        sendIn({ t: 'estado', estado: { noCentro: true, huntSlug: null } });
        assert.equal(reason(), null);
        welcome({ noCentro: true, huntSlug: null });
        assert.equal(reason(), null);
        sendIn({ t: 'estado', estado: { noCentro: false, huntSlug: 'h1', boss: { arena: { slot: 1 } } } });
        assert.equal(reason(), null, 'Boss não conta');
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});

const i18nSrc = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
function english(t) {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    t.after(() => dom.window.close());
    dom.window.nexoI18n.setLang('en');
    return dom.window.nexoI18n.t;
}

test('i18n: farm parado tem tradução em todos os motivos', (t) => {
    const tr = english(t);
    assert.equal(tr('Farm parado · Parada no Centro · sem abates há 8 min'), 'Farm stopped · Idle at the Center · no kills for 8 min');
    assert.equal(tr('Farm parado · Conectada, mas fora de hunt · sem abates há 8 min'), 'Farm stopped · Connected, but not in a hunt · no kills for 8 min');
    assert.equal(tr('Farm parado · Sem Pokémon vivo na equipe · sem abates há 8 min'), 'Farm stopped · No Pokémon alive in the team · no kills for 8 min');
    assert.equal(tr('Farm parado · Na hunt, mas sem abates · sem abates há 12 min'), 'Farm stopped · In a hunt, but no kills · no kills for 12 min');
});

test('falha de conexão avisa uma vez por queda, mesmo com várias tentativas de reconectar', () => {
    const monitor = createFarmAlertMonitor();
    let at = 0;
    const run = (seconds, status) => {
        const events = [];
        for (let i = 0; i < seconds; i += 2, at += 2) events.push(...monitor(1, snapshot(at, { connection: true }, { status }), start + at * 1000));
        return events;
    };
    run(10, 'connected');
    const outage = [];
    for (let i = 0; i < 20; i++) outage.push(...run(26, 'error'), ...run(4, 'connecting'));
    assert.equal(outage.length, 1);
    run(30, 'connected');
    assert.equal(run(30, 'error').length, 1, 'outra queda avisa de novo');
});

test('sessão rejeitada pelo jogo (snapshot sem sessão) ainda gera o aviso de conexão', () => {
    const monitor = createFarmAlertMonitor();
    const pref = { connection: true };
    monitor(1, snapshot(0, pref), start);
    const rejected = (at) => ({ ...snapshot(at, pref, { status: 'error' }), session: null, lastError: 'auth.sessaoInvalida' });
    assert.deepEqual(monitor(1, rejected(2), start + 2000), []);
    const events = monitor(1, rejected(14), start + 14_000);
    assert.deepEqual(events.map(({ title, text }) => [title, text]), [['Falha de conexão', 'auth.sessaoInvalida']]);
    assert.deepEqual(createFarmAlertMonitor()(1, rejected(14), start), [], 'conta sem login não avisa');
});

test('i18n: textos da sessão perto de vencer têm tradução', (t) => {
    const tr = english(t);
    assert.equal(tr('Sessão perto de vencer · A sessão vence em ~95 min. Reabra o jogo no navegador para renovar.'),
        'Session about to expire · The session expires in ~95 min. Reopen the game in the browser to renew it.');
    assert.equal(tr('Sessão perto de vencer · A sessão já passou da validade. Reabra o jogo no navegador para renovar.'),
        'Session about to expire · The session has already expired. Reopen the game in the browser to renew it.');
});
