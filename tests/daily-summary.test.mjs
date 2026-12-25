import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildDailySummary, createDailySummary, normalizeSummaryTime, pendingOf } from '../src/headless/daily-summary.mjs';
import { createRemotePushNotifier } from '../src/headless/mobile-push.mjs';
import { createMobilePrefs } from '../src/electron/remote-access.mjs';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const nickOf = (snap, acc) => snap?.session?.nick || `Conta ${acc}`;
const snap = (nick, stats = {}, extra = {}) => ({
    status: 'connected', session: { nick }, trainer: { level: 200 },
    stats: { startedAt: 1, netGold: 0, captures: 0, shiniesCaptured: 0, ...stats }, ...extra,
});

function rig(t, { startAt, prefs = { enabled: true, time: '21:00', ready: true } }) {
    const dir = mkdtempSync(join(tmpdir(), 'pb-summary-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'resumo.json');
    const clock = { now: startAt };
    const sent = [];
    const boot = () => createDailySummary({ path, getPrefs: () => prefs, send: (s) => sent.push(s), now: () => clock.now });
    const r = { path, clock, sent, prefs, summary: boot(), snaps: {} };
    r.reboot = () => { r.summary = boot(); };
    r.run = (until, step = 20_000) => {
        for (; clock.now <= until; clock.now += step) r.summary.tick(r.snaps, nickOf);
    };
    return r;
}

test('soma as contas, mostra o período e sai uma vez só no horário', (t) => {
    const r = rig(t, { startAt: at(24, 19) });
    r.snaps = { 1: snap('Ash'), 2: snap('Misty') };
    r.run(at(24, 20));
    r.snaps = { 1: snap('Ash', { netGold: 12_500, captures: 30, shiniesCaptured: 1 }), 2: snap('Misty', { netGold: -500, captures: 5 }) };
    r.run(at(24, 20, 59));
    assert.equal(r.sent.length, 0);
    r.run(at(24, 23, 59));
    assert.equal(r.sent.length, 1);
    const { title, message } = r.sent[0];
    assert.equal(title, 'Resumo do dia 24/12');
    const lines = message.split('\n');
    assert.equal(lines[0], 'De 24/12 às 19:00 até 24/12 às 21:00.');
    assert.match(lines[1], /^Somando as contas: (3h 59|4h 00)min farmando, ouro líquido \+12.*, 35 capturas, 1 shiny\.$/);
    assert.match(lines[2], /^Ash: .*30 capturas, 1 shiny\.$/);
    assert.match(lines[3], /^Misty: .*ouro líquido -500, 5 capturas, 0 shinies\.$/);
    assert.equal(lines[4], 'Nada pendente.');
    assert.doesNotMatch(title + message, /\u2014/);
});

test('reiniciar o app depois do envio não manda de novo; no dia seguinte conta a partir do último resumo', (t) => {
    const r = rig(t, { startAt: at(24, 20) });
    r.snaps = { 1: snap('Ash', { captures: 10 }) };
    r.run(at(24, 21, 5));
    assert.equal(r.sent.length, 1);
    r.reboot();
    r.snaps = { 1: snap('Ash', { startedAt: 2, captures: 4 }) };
    r.run(at(24, 23, 59));
    assert.equal(r.sent.length, 1);
    r.run(at(25, 21, 5), 30_000);
    assert.equal(r.sent.length, 2);
    assert.match(r.sent[1].message, /^De 24\/12 às 21:00 até 25\/12 às 21:00\.\n/);
    assert.match(r.sent[1].message, /Ash: .*, 4 capturas/, 'só o que veio depois do resumo anterior');
});

test('reiniciar antes do horário guarda a soma e avisa que só o tempo aberto conta', (t) => {
    const r = rig(t, { startAt: at(24, 10) });
    r.snaps = { 1: snap('Ash', { captures: 10, netGold: 100 }) };
    r.run(at(24, 12));
    r.summary.flush();
    r.clock.now = at(24, 18);
    r.reboot();
    r.snaps = { 1: snap('Ash', { startedAt: 2, captures: 3, netGold: 50 }) };
    r.run(at(24, 21, 1));
    assert.equal(r.sent.length, 1);
    assert.match(r.sent[0].message, /^De 24\/12 às 10:00 até 24\/12 às 21:00\.\nO Nexo ficou aberto por (4h 59|5h 00)min nesse período; só esse tempo entra na conta\./);
    assert.match(r.sent[0].message, /ouro líquido \+150, 13 capturas/);
});

test('aberto depois do horário: espera as contas entrarem e envia no mesmo dia; dia perdido não acumula', (t) => {
    const r = rig(t, { startAt: at(24, 10) });
    r.snaps = { 1: snap('Ash', { captures: 10 }) };
    r.run(at(24, 11));
    r.summary.flush();
    r.clock.now = at(24, 22);
    r.reboot();
    r.run(at(24, 22, 1));
    assert.equal(r.sent.length, 0, 'ainda esquentando');
    r.run(at(24, 22, 5));
    assert.equal(r.sent.length, 1);

    const lost = rig(t, { startAt: at(20, 10) });
    lost.snaps = { 1: snap('Ash', { captures: 10 }) };
    lost.run(at(20, 11));
    lost.summary.flush();
    lost.clock.now = at(22, 9);
    lost.reboot();
    lost.snaps = { 1: snap('Ash', { startedAt: 2, captures: 1 }) };
    lost.run(at(22, 21, 1));
    assert.equal(lost.sent.length, 1);
    assert.match(lost.sent[0].message, /^De 22\/12 às 09:00 até 22\/12 às 21:00/);
    assert.match(lost.sent[0].message, /, 1 captura,/);
});

test('desligado, ou com o celular desligado, não envia nada', (t) => {
    for (const patch of [{ enabled: false }, { ready: false }]) {
        const r = rig(t, { startAt: at(24, 20, 30), prefs: { enabled: true, time: '21:00', ready: true, ...patch } });
        r.snaps = { 1: snap('Ash', { captures: 1 }) };
        r.run(at(25, 22));
        assert.equal(r.sent.length, 0);
    }
});

test('ligar com o horário já passado deixa para amanhã; trocar o horário não repete o de hoje', (t) => {
    const r = rig(t, { startAt: at(24, 20), prefs: { enabled: false, time: '21:00', ready: true } });
    r.snaps = { 1: snap('Ash') };
    r.run(at(24, 22));
    r.prefs.enabled = true;
    r.summary.reschedule();
    assert.equal(r.summary.nextIsToday(), false);
    r.run(at(24, 23, 50));
    assert.equal(r.sent.length, 0);
    r.run(at(25, 21, 1), 30_000);
    assert.equal(r.sent.length, 1);
    r.prefs.time = '22:00';
    r.summary.reschedule();
    r.run(at(25, 23), 30_000);
    assert.equal(r.sent.length, 1);
});

test('estatística zerada, vaga sem conta, Centro e PC suspenso não distorcem a soma', (t) => {
    const r = rig(t, { startAt: at(24, 20) });
    r.snaps = { 1: snap('Ash', { startedAt: null }), 2: { status: 'disconnected', session: null, stats: { captures: 0 } }, 3: null };
    r.summary.tick(r.snaps, nickOf);
    r.clock.now += 20_000;
    r.snaps[1] = snap('Ash', { startedAt: null, captures: 2 });
    r.summary.tick(r.snaps, nickOf);
    r.clock.now += 20_000;
    r.snaps[1] = snap('Ash', { startedAt: 5, captures: 3 }); // só ganhou hora de início: segue a mesma contagem
    r.summary.tick(r.snaps, nickOf);
    r.clock.now += 20_000;
    r.snaps[1] = snap('Ash', { startedAt: 9, captures: 1 }); // zerou e recomeçou
    r.summary.tick(r.snaps, nickOf);
    r.clock.now = at(24, 20, 50); // suspenso
    r.snaps[1] = snap('Ash', { startedAt: 9, captures: 1 }, { trainer: { noCentro: true } });
    r.run(at(24, 21, 1));
    assert.match(r.sent[0].message, /Ash: 1 min farmando, .* 4 capturas/);
    assert.doesNotMatch(r.sent[0].message, /Conta [23]|Somando/);
});

test('arquivo ilegível não derruba e sem conta não há aviso', (t) => {
    const r = rig(t, { startAt: at(24, 20) });
    writeFileSync(r.path, '{quebrado');
    r.reboot();
    r.run(at(24, 21, 5));
    assert.equal(r.sent.length, 0);
    assert.equal(buildDailySummary({ since: 1, until: 2, openMs: 1, accounts: {} }), null);
    assert.ok(existsSync(r.path));
});

test('pendências saem só do que o snapshot mostra', () => {
    const now = at(24, 21);
    assert.deepEqual(pendingOf(snap('Ash'), now), []);
    assert.deepEqual(pendingOf(null, now), []);
    assert.deepEqual(pendingOf({ status: 'error', session: null }, now), []);
    assert.deepEqual(pendingOf({ status: 'error', session: {} }, now), ['sem conexão']);
    assert.deepEqual(pendingOf({ status: 'paused', session: {}, autoPause: null }, now), ['pausada']);
    assert.deepEqual(pendingOf({ status: 'paused', session: {}, autoPause: { reason: 'other-place' } }, now), ['parou sozinha']);
    const intel = {
        cap: { colecao: { danger: true, pct: 96.4 } },
        upcomingEvents: { raid: { startsAt: now + 3_600_000, inscrito: false }, showdown: { startsAt: now + 3_600_000, inscrito: true } },
    };
    assert.deepEqual(pendingOf(snap('Ash', {}, { gameIntel: intel, vote: { available: true } }), now), ['Coleção em 96%', 'voto diário', 'inscrição na Raid']);
    const showdown = { upcomingEvents: { showdown: { active: true, inscrito: false }, raid: { startsAt: now + 5 * 86_400_000, inscrito: false } } };
    assert.deepEqual(pendingOf(snap('Ash', {}, { gameIntel: showdown }), now), ['inscrição no Showdown']);
    assert.deepEqual(pendingOf(snap('Ash', {}, { gameIntel: showdown, trainer: { level: 50 } }), now), []);
});

test('preferência: desligado e 21:00 por padrão, horário inválido volta ao padrão, outros campos ficam', (t) => {
    for (const [value, expected] of [['7:05', '07:05'], ['23:59', '23:59'], ['24:00', '21:00'], ['12:60', '21:00'], ['', '21:00'], [null, '21:00']]) {
        assert.equal(normalizeSummaryTime(value), expected);
    }
    const dir = mkdtempSync(join(tmpdir(), 'pb-summary-prefs-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const prefs = createMobilePrefs({ path: join(dir, 'prefs.json') });
    assert.equal(prefs.read().dailySummary, false);
    assert.equal(prefs.read().dailySummaryTime, '21:00');
    prefs.write({ enabled: true, pushTopic: 'assunto' });
    prefs.write({ dailySummary: true, dailySummaryTime: '8:30' });
    const { enabled, pushTopic, dailySummary, dailySummaryTime } = prefs.read();
    assert.deepEqual({ enabled, pushTopic, dailySummary, dailySummaryTime }, { enabled: true, pushTopic: 'assunto', dailySummary: true, dailySummaryTime: '08:30' });
    prefs.write({ dailySummary: 'sim' });
    assert.equal(prefs.read().dailySummary, true, 'valor estranho não muda a opção');
});

test('resumo usa a reserva do dia: não some no meio do agrupamento de avisos comuns', async (t) => {
    const posts = [];
    const notifier = createRemotePushNotifier({
        topic: 'teste', dailyBudget: 2, highReserve: 2, now: () => at(24, 21),
        fetchImpl: async (_url, init) => { posts.push(JSON.parse(init.body)); return { ok: true, status: 200 }; },
    });
    t.after(() => notifier.close());
    assert.equal((await notifier.notify({ event: 'dailySummary', title: 'Comum' })).reason, 'daily_budget');
    assert.equal((await notifier.notify({ event: 'dailySummary', title: 'Resumo', message: 'a\nb', important: true })).ok, true);
    assert.deepEqual(posts.map(({ title, priority }) => [title, priority]), [['Resumo', 3]]);
});

test('tela: opção no cartão Celular, com o próximo envio, e tudo traduzido', async (t) => {
    const electron = new URL('../src/electron/', import.meta.url);
    const read = (file) => readFileSync(new URL(file, electron), 'utf8');
    const html = read('renderer.html');
    const source = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(([, name]) => read(name)).join('\n')
        .replace(/^init\(\);$/m, 'window.rendererReady = init();');
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => errors.push(error));
    const { window } = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only', url: 'https://nexo.test/renderer.html', pretendToBeVisual: true, virtualConsole,
    });
    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    const state = { running: true, accountsSummary: [], dailySummary: { enabled: false, time: '21:00', today: true } };
    const saved = [];
    window.pokeHub = new Proxy({
        getAllSnapshots: async () => ({}),
        getWebviewPreload: async () => '',
        getMobileSyncState: async () => structuredClone(state),
        setDailySummary: async (patch) => {
            saved.push({ ...patch });
            Object.assign(state.dailySummary, patch);
            return { ok: true, state: structuredClone(state) };
        },
    }, { get: (target, key) => target[key] ?? (async () => null) });
    window.eval(source);
    await window.rendererReady;
    const $ = (id) => window.document.getElementById(id);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    const change = async (el) => { el.dispatchEvent(new window.Event('change', { bubbles: true })); await settle(); };
    await settle();
    assert.ok($('settingsMobile').contains($('dailySummaryOn')));
    assert.equal($('dailySummaryOn').checked, false);
    assert.equal($('dailySummaryTime').value, '21:00');
    $('dailySummaryOn').checked = true;
    await change($('dailySummaryOn'));
    $('dailySummaryTime').value = '08:30';
    state.dailySummary.today = false;
    await change($('dailySummaryTime'));
    assert.deepEqual(saved, [{ enabled: true }, { time: '08:30' }]);
    assert.equal($('dailySummaryHint').textContent, 'Próximo resumo: amanhã às 08:30. O Nexo precisa estar aberto.');
    const tr = (text) => { window.nexoI18n.setLang('en'); return window.nexoI18n.t(text); };
    assert.equal(tr('Próximo resumo: amanhã às 08:30. O Nexo precisa estar aberto.'), 'Next summary: tomorrow at 08:30. Nexo must be open.');
    assert.equal(tr('Próximo resumo: hoje às 21:00. O Nexo precisa estar aberto.'), 'Next summary: today at 21:00. Nexo must be open.');
    for (const text of ['Resumo do dia no celular', 'Horário do resumo', 'Para receber, ligue o acesso em Configurar celular.', $('dailySummaryOn').parentElement.querySelector('.toggle-sub').textContent]) {
        assert.doesNotMatch(tr(text), /Resumo|resumo|Para receber|aviso/, text);
    }
});

test('main: resumo ligado ao ciclo de avisos, gravado ao fechar e exposto para a tela', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const preload = readFileSync(new URL('../src/electron/preload.cjs', import.meta.url), 'utf8');
    assert.match(main, /dailySummary\.tick\(snaps, accountNickOf, nowMs\)/);
    assert.match(main, /dailySummary\.flush\(\)/);
    assert.match(main, /ipcHandle\('hub:daily-summary-set'/);
    assert.equal(main.split('dailySummary: getDailySummaryState()').length - 1, 2, 'celular ligado e desligado');
    assert.match(preload, /setDailySummary: \(patch\) => ipcRenderer\.invoke\('hub:daily-summary-set'/);
});
