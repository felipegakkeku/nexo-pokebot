import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAccountDownWatch, createCapacityWatch, createRemotePushTopic, createRemotePushNotifier, shouldPushToPhone } from '../src/headless/mobile-push.mjs';

test('createRemotePushTopic generates unique topics with >= 48 hex chars', () => {
    const t1 = createRemotePushTopic();
    const t2 = createRemotePushTopic();

    assert.notEqual(t1, t2);
    assert.match(t1, /^nexo-pb-[0-9a-f]{48}$/);
    assert.match(t2, /^nexo-pb-[0-9a-f]{48}$/);
});

test('notify sends JSON POST to ntfy with UTF-8 title, priority, tags and message', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push({ url, init });
        return { ok: true, status: 200 };
    };

    const notifier = createRemotePushNotifier({
        topic: 'nexo-pb-testtopic',
        serverUrl: 'https://ntfy.sh/',
        fetchImpl: mockFetch,
    });

    const result = await notifier.notify({
        account: 'acc1',
        event: 'disconnect',
        title: '#1 · Gake ★',
        message: 'acc1 perdeu conexao com o servidor.',
        priority: 4,
        tags: ['warning', 'electric_plug'],
    });

    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://ntfy.sh');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json; charset=utf-8');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.topic, 'nexo-pb-testtopic');
    assert.equal(body.title, '#1 · Gake ★');
    assert.equal(body.message, 'acc1 perdeu conexao com o servidor.');
    assert.equal(body.priority, 4);
    assert.deepEqual(body.tags, ['warning', 'electric_plug']);
    assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test('notify deduplicates same account:event within minIntervalMs but allows distinct shiny events', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push({ url, init });
        return { ok: true, status: 200 };
    };

    const notifier = createRemotePushNotifier({
        topic: 'nexo-pb-dedup',
        fetchImpl: mockFetch,
        minIntervalMs: 8000,
    });

    const first = await notifier.notify({
        account: 'acc1',
        event: 'level_up',
        title: 'Level Up',
        message: 'Subiu para nivel 10',
    });
    const second = await notifier.notify({
        account: 'acc1',
        event: 'level_up',
        title: 'Level Up',
        message: 'Subiu para nivel 11',
    });
    const otherAcc = await notifier.notify({
        account: 'acc2',
        event: 'level_up',
        title: 'Level Up',
        message: 'acc2 subiu para nivel 5',
    });

    const shiny1 = await notifier.notify({
        account: 'acc1',
        event: 'shiny_found',
        title: 'Shiny Pikachu',
        message: 'Shiny Pikachu encontrado!',
    });
    const shiny2 = await notifier.notify({
        account: 'acc1',
        event: 'shiny_found',
        title: 'Shiny Rattata',
        message: 'Shiny Rattata encontrado!',
    });

    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(second.skipped, true);
    assert.equal(otherAcc.ok, true);
    assert.equal(shiny1.ok, true);
    assert.equal(shiny2.ok, true);
    assert.equal(calls.length, 4);
});

test('sendTestPush sends a test notification', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push({ url, init });
        return { ok: true, status: 200 };
    };

    const notifier = createRemotePushNotifier({
        topic: 'nexo-pb-test',
        fetchImpl: mockFetch,
    });

    const res = await notifier.sendTestPush();
    assert.equal(res.ok, true);
    assert.equal(calls.length, 1);
    const body = JSON.parse(calls[0].init.body);
    assert.match(body.title, /Nexo PokeBot/);
    assert.equal(body.priority, 3);
});

test('notify never throws on network rejection or timeout', async () => {
    const rejectingFetch = async () => {
        throw new Error('ECONNREFUSED');
    };
    const timeoutFetch = async () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
    };

    const n1 = createRemotePushNotifier({ topic: 't1', fetchImpl: rejectingFetch });
    const r1 = await n1.notify({ account: 'a', event: 'e', message: 'm' });
    assert.equal(r1.ok, false);
    assert.match(r1.error, /ECONNREFUSED/);

    const n2 = createRemotePushNotifier({ topic: 't2', fetchImpl: timeoutFetch });
    const r2 = await n2.notify({ account: 'a', event: 'e', message: 'm' });
    assert.equal(r2.ok, false);
    assert.match(r2.error, /timeout/i);
});

const okResponse = { ok: true, status: 200 };
const failResponse = (status, retryAfter) => ({
    ok: false,
    status,
    headers: { get: (name) => (name === 'retry-after' ? retryAfter ?? null : null) },
});
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
// Relógio falso avançado em passos, deixando as promessas do envio terminarem entre um timer e outro.
async function advance(t, ms) {
    for (let left = ms; left > 0; left -= 1000) {
        t.mock.timers.tick(Math.min(1000, left));
        await flush();
    }
}
function harness(t, respond = () => okResponse, options = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
    const sent = [];
    const notifier = createRemotePushNotifier({
        topic: 'nexo-pb-fila',
        fetchImpl: async (_url, init) => {
            const attempt = { ...JSON.parse(init.body), at: Date.now(), ok: false };
            sent.push(attempt);
            const response = await respond(sent.length);
            attempt.ok = response.ok;
            return response;
        },
        ...options,
    });
    t.after(() => notifier.close());
    return { notifier, sent, delivered: () => sent.filter((m) => m.ok) };
}

test('falha de rede guarda o aviso e tenta de novo com espera crescente', async (t) => {
    const { notifier, sent, delivered } = harness(t, (n) => {
        if (n <= 3) throw new Error('ECONNRESET');
        return okResponse;
    });
    const start = Date.now();
    const first = await notifier.notify({ account: 1, event: 'accWarn', message: 'caiu', priority: 4 });
    assert.equal(first.ok, false);
    assert.equal(first.queued, true);
    assert.equal(notifier.getStatus().pending, 1);
    assert.match(notifier.getStatus().lastError, /ECONNRESET/);
    await advance(t, 60_000);
    assert.deepEqual(sent.map((m) => (m.at - start) / 1000), [0, 5, 15, 35]);
    assert.equal(delivered().length, 1);
    assert.equal(notifier.getStatus().pending, 0);
    assert.equal(notifier.getStatus().lastError, '');
});

test('aviso que falhou chega depois, uma vez só, com a hora do acontecido', async (t) => {
    let down = true;
    const { notifier, delivered } = harness(t, () => (down ? failResponse(503) : okResponse));
    await notifier.notify({ account: 1, event: 'accWarn', title: 'Conta 1', message: 'caiu', priority: 4 });
    await advance(t, 150_000);
    assert.equal(delivered().length, 0);
    down = false;
    await advance(t, 130_000);
    assert.equal(delivered().length, 1);
    assert.match(delivered()[0].message, /^caiu\n\(aconteceu às \d{2}:\d{2}\)$/);
    await advance(t, 600_000);
    assert.equal(delivered().length, 1);
});

test('HTTP 429 respeita o Retry-After e segura também os avisos novos', async (t) => {
    const { notifier, sent } = harness(t, (n) => (n === 1 ? failResponse(429, '40') : okResponse));
    const start = Date.now();
    await notifier.notify({ account: 1, event: 'rareDrop', message: 'a' });
    const second = await notifier.notify({ account: 2, event: 'rareDrop', message: 'b' });
    assert.equal(second.reason, 'waiting_retry');
    await advance(t, 39_000);
    assert.equal(sent.length, 1);
    await advance(t, 5000);
    assert.equal(sent.length, 3);
    assert.ok(sent[1].at - start >= 40_000);
});

test('erro definitivo (HTTP 400) não fica tentando', async (t) => {
    const { notifier, sent } = harness(t, () => failResponse(400));
    const res = await notifier.notify({ account: 1, event: 'x', message: 'a' });
    assert.equal(res.queued, undefined);
    await advance(t, 60_000);
    assert.equal(sent.length, 1);
    assert.equal(notifier.getStatus().dropped, 1);
});

test('repetições viram um aviso só com a contagem, e a espera cresce', async (t) => {
    const { notifier, sent } = harness(t);
    const drop = (message) => notifier.notify({ account: 1, event: 'rareDrop', title: 'Drop raro', message });
    await drop('A');
    for (const message of ['B', 'C', 'D', 'E', 'F']) assert.equal((await drop(message)).reason, 'rate_limited');
    await advance(t, 9000);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].title, 'Drop raro (5 avisos)');
    assert.equal(sent[1].message, 'D\nE\nF\ne mais 2');
    await drop('G');
    await advance(t, 50_000);
    assert.equal(sent.length, 2);
    await advance(t, 12_000);
    assert.equal(sent.length, 3);
    assert.equal(sent[2].message, 'G');
});

test('assunto diferente do mesmo evento não espera o outro', async (t) => {
    const { notifier, sent } = harness(t);
    await notifier.notify({ account: 1, event: 'accWarn', group: 'automation', message: 'estoque' });
    await notifier.notify({ account: 1, event: 'accWarn', group: 'connections', message: 'caiu', priority: 4 });
    assert.deepEqual(sent.map((m) => m.message), ['estoque', 'caiu']);
});

test('orçamento diário guarda margem para avisos importantes e resume os comuns', async (t) => {
    const { notifier, sent } = harness(t, undefined, { dailyBudget: 10, highReserve: 4 });
    for (let i = 0; i < 9; i++) await notifier.notify({ account: i, event: 'rareDrop', title: 'Drop raro', message: `d${i}` });
    assert.equal(sent.length, 6);
    assert.equal((await notifier.notify({ account: 1, event: 'accWarn', title: 'Conta 1', message: 'caiu', priority: 4 })).ok, true);
    assert.equal((await notifier.notify({ account: 1, event: 'shinyCaught', title: 'Shiny', message: 'x', priority: 3 })).ok, true);
    await advance(t, 60 * 60_000 + 2000);
    const digest = sent.at(-1);
    assert.equal(digest.title, 'Resumo: 3 avisos');
    assert.equal(digest.message, 'Drop raro: 3');
    // virou o dia (UTC): os comuns voltam a sair na hora
    await advance(t, 12 * 60 * 60_000);
    assert.equal((await notifier.notify({ account: 7, event: 'vote', message: 'v' })).ok, true);
});

test('fila cheia descarta o comum mais antigo antes do importante, e aviso velho vence', async (t) => {
    let down = true;
    const { notifier, delivered } = harness(t, () => (down ? failResponse(500) : okResponse), { maxQueue: 2, maxAgeMs: 10 * 60_000 });
    await notifier.notify({ account: 1, event: 'accWarn', message: 'importante', priority: 4 });
    await notifier.notify({ account: 1, event: 'rareDrop', message: 'velho' });
    await notifier.notify({ account: 2, event: 'rareDrop', message: 'novo' });
    assert.equal(notifier.getStatus().pending, 2);
    assert.equal(notifier.getStatus().dropped, 1);
    down = false;
    await advance(t, 10_000);
    assert.deepEqual(delivered().map((m) => m.message), ['importante', 'novo']);
    down = true;
    await notifier.notify({ account: 3, event: 'vote', message: 'vence' });
    await advance(t, 15 * 60_000);
    assert.equal(notifier.getStatus().pending, 0);
});

test('aviso de teste mostra a falha na hora e close() para a fila', async (t) => {
    const { notifier, sent } = harness(t, () => failResponse(500));
    const res = await notifier.sendTestPush();
    assert.equal(res.ok, false);
    assert.equal(res.queued, undefined);
    assert.equal(notifier.getStatus().pending, 0);
    await notifier.notify({ account: 1, event: 'x', message: 'a' });
    notifier.close();
    await advance(t, 300_000);
    assert.equal(sent.length, 2);
    assert.equal((await notifier.notify({ event: 'x' })).ok, false);
});

test('celular sempre recebe conta parada, erro e shiny; o resto segue a preferência', () => {
    const off = { osEnabled: false };
    assert.equal(shouldPushToPhone('accWarn', { ...off, section: 'connections' }), true);
    assert.equal(shouldPushToPhone('accWarn', { ...off, section: 'overview' }), true);
    assert.equal(shouldPushToPhone('error', off), true);
    assert.equal(shouldPushToPhone('shinyMiss', off), true);
    assert.equal(shouldPushToPhone('shinyCaught', off), true);
    assert.equal(shouldPushToPhone('accWarn', { ...off, section: 'automation' }), false);
    assert.equal(shouldPushToPhone('rareDrop', off), false);
    assert.equal(shouldPushToPhone('rareDrop', { osEnabled: true }), true);
});

test('vigia de queda: espera, avisa uma vez, ignora oscilação e pausa, e avisa a volta', () => {
    const watch = createAccountDownWatch();
    const MIN = 60_000;
    const on = { status: 'connected', session: { nick: 'a' } };
    const err = { status: 'error', session: { nick: 'a' }, lastError: 'sem rede' };
    assert.equal(watch(1, on, 0), null);
    // oscila sem nunca ficar 1 min estável: conta como a mesma queda
    assert.equal(watch(1, err, 1 * MIN), null);
    assert.equal(watch(1, on, 2 * MIN), null);
    assert.equal(watch(1, { status: 'connecting' }, 2.5 * MIN), null);
    assert.deepEqual(watch(1, err, 4 * MIN), { kind: 'down', minutes: 3, reason: 'sem rede' });
    assert.equal(watch(1, err, 9 * MIN), null);
    assert.equal(watch(1, on, 10 * MIN), null);
    assert.deepEqual(watch(1, on, 11 * MIN), { kind: 'up', minutes: 9 });
    // cai de novo logo depois: segura até passar o intervalo mínimo entre avisos
    assert.equal(watch(1, err, 12 * MIN), null);
    assert.equal(watch(1, err, 16 * MIN), null);
    assert.equal(watch(1, err, 19 * MIN).kind, 'down');

    // pausa de propósito e conta sem sessão nunca avisam
    assert.equal(watch(2, on, 0), null);
    assert.equal(watch(2, { status: 'paused' }, MIN), null);
    assert.equal(watch(2, { status: 'paused' }, 60 * MIN), null);
    assert.equal(watch(3, { status: 'error', session: null }, 0), null);
    assert.equal(watch(3, { status: 'error', session: null }, 60 * MIN), null);
});

test('Coleção quase cheia: um aviso por faixa, sem repetir quando oscila em volta da marca', () => {
    const watch = createCapacityWatch();
    assert.equal(watch(1, 40), false);
    assert.equal(watch(1, 95), true);
    for (const pct of [94.9, 95.1, 94, 96, 91, 97.9]) assert.equal(watch(1, pct), false, `${pct}%`);
    assert.equal(watch(1, 98), true);
    assert.equal(watch(1, 100), true);
    assert.equal(watch(1, 98), false, 'descer de faixa não avisa');
    assert.equal(watch(2, 95), true, 'cada conta tem a própria contagem');
    assert.equal(watch(1, 80), false);
    assert.equal(watch(1, 95), true, 'sobrou espaço e encheu de novo');
});

test('avisos de perda vão ao celular pela preferência de cada tipo, um por episódio', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const tick = main.slice(main.indexOf('function alertTick()'), main.indexOf('function overallTrayState'));
    for (const event of ['depotCapDanger', 'eventClosing', 'gymLost']) {
        assert.equal(tick.split(`pushToPhone('${event}'`).length - 1, 1, event);
        assert.equal(tick.includes(`fireAlert('${event}'`), false, `${event} não pode sair duas vezes`);
        assert.equal(shouldPushToPhone(event, { osEnabled: false }), false, `${event} desligado não vai ao celular`);
        assert.equal(shouldPushToPhone(event, { osEnabled: true }), true);
    }
    // cada envio fica dentro da mesma trava de "já avisei" do aviso do Windows
    assert.match(tick, /if \(capRose\) pushToPhone\('depotCapDanger'/);
    assert.match(tick, /notifiedEvents\.add\(evKey\)[\s\S]{0,900}pushToPhone\('eventClosing'[^\n]+evType\)/);
    assert.match(tick, /base\.gymLossId = gymLoss\.id;[\s\S]{0,300}pushToPhone\('gymLost'/);
    assert.match(tick, /if \(snap\.session\) pushToPhone\('eventClosing'/, 'conta sem login não tem inscrição a perder');
});
