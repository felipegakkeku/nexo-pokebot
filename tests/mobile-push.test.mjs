import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemotePushTopic, createRemotePushNotifier } from '../src/headless/mobile-push.mjs';

test('createRemotePushTopic generates unique topics with >= 48 hex chars', () => {
    const t1 = createRemotePushTopic();
    const t2 = createRemotePushTopic();

    assert.notEqual(t1, t2);
    assert.match(t1, /^nexo-pb-[0-9a-f]{48}$/);
    assert.match(t2, /^nexo-pb-[0-9a-f]{48}$/);
});

test('notify sends POST to ntfy topic with Title, Priority, Tags and text body', async () => {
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
        title: 'Conta desconectada',
        message: 'acc1 perdeu conexao com o servidor.',
        priority: 4,
        tags: ['warning', 'electric_plug'],
    });

    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://ntfy.sh/nexo-pb-testtopic');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.body, 'acc1 perdeu conexao com o servidor.');
    assert.equal(calls[0].init.headers.Title, 'Conta desconectada');
    assert.equal(calls[0].init.headers.Priority, '4');
    assert.equal(calls[0].init.headers.Tags, 'warning,electric_plug');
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
    assert.match(calls[0].init.headers.Title, /Nexo PokeBot/);
    assert.equal(calls[0].init.headers.Priority, '3');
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
