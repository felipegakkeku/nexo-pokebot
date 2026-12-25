import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    controlTopicFor,
    createRemoteBeacon,
    createRemoteKey,
    normalizeRemoteUrl,
    openBeacon,
    sealBeacon,
} from '../src/headless/remote-beacon.mjs';

const vector = JSON.parse(readFileSync(new URL('./fixtures/remote-beacon-vector.json', import.meta.url), 'utf8'));
const URL_A = 'https://aaa-bbb.trycloudflare.com';
const URL_B = 'https://ccc-ddd.trycloudflare.com';
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function harness(t, respond = () => ({ ok: true, status: 200 })) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
    const key = createRemoteKey();
    const posts = [];
    const beacon = createRemoteBeacon({
        topic: 'nexo-pb-x-ctl',
        key,
        now: () => Date.now(),
        fetchImpl: async (url, init) => {
            const body = JSON.parse(init.body);
            posts.push({ url, body, payload: openBeacon(key, body.message) });
            return respond(posts.length);
        },
    });
    t.after(() => beacon.close());
    return { beacon, posts, key };
}

test('vetor compartilhado com o Android abre e fecha igual', () => {
    assert.deepEqual(openBeacon(vector.key, vector.message), vector.payload);
    const iv = Buffer.from(JSON.parse(vector.message).iv, 'base64url');
    assert.equal(sealBeacon(vector.key, vector.payload, { iv }), vector.message);
});

test('chave errada, texto adulterado ou formato estranho devolvem null', () => {
    const box = JSON.parse(vector.message);
    assert.equal(openBeacon(createRemoteKey(), vector.message), null);
    const raw = Buffer.from(box.ct, 'base64url');
    raw[3] ^= 1;
    assert.equal(openBeacon(vector.key, JSON.stringify({ ...box, ct: raw.toString('base64url') })), null);
    for (const bad of ['', '{}', 'null', '[]', JSON.stringify({ ...box, v: 2 }), JSON.stringify({ ...box, ct: 'AA' }), JSON.stringify({ ...box, iv: 'AA' })]) {
        assert.equal(openBeacon(vector.key, bad), null);
    }
    assert.equal(openBeacon('curta', vector.message), null);
    assert.throws(() => sealBeacon('curta', {}));
});

test('cada aviso usa IV novo e a chave tem 32 bytes', () => {
    const key = createRemoteKey();
    assert.equal(Buffer.from(key, 'base64url').length, 32);
    assert.notEqual(sealBeacon(key, { a: 1 }), sealBeacon(key, { a: 1 }));
    assert.equal(controlTopicFor('nexo-pb-x'), 'nexo-pb-x-ctl');
    assert.equal(controlTopicFor(''), '');
});

test('só aceita endereço raiz https da trycloudflare.com', () => {
    assert.equal(normalizeRemoteUrl(`${URL_A}/`), URL_A);
    for (const bad of [
        'http://a.trycloudflare.com', 'https://trycloudflare.com', 'https://api.trycloudflare.com', 'https://a.trycloudflare.com.evil.com',
        'https://evil.com/a.trycloudflare.com', 'https://a.trycloudflare.com:8443', 'https://u:p@a.trycloudflare.com', 'https://a.trycloudflare.com/x',
        'https://a.b.trycloudflare.com', 'javascript:alert(1)', '', null,
    ]) assert.equal(normalizeRemoteUrl(bad), '', String(bad));
});

test('announce publica cifrado no tópico de controle, com prioridade 1 e sem o endereço à vista', async (t) => {
    const { beacon, posts } = harness(t);
    assert.equal((await beacon.announce({ url: URL_A, state: 'on' })).ok, true);
    assert.equal(posts[0].body.topic, 'nexo-pb-x-ctl');
    assert.equal(posts[0].body.priority, 1);
    assert.ok(!JSON.stringify(posts[0].body).includes('trycloudflare'));
    assert.deepEqual(posts[0].payload, { url: URL_A, state: 'on', ts: 1_800_000_000_000 });
    assert.equal((await beacon.announce({ url: URL_A })).skipped, true);
    assert.equal((await beacon.announce({ url: 'https://evil.com' })).ok, false);
    assert.equal(posts.length, 1);
});

test('repete a cada 6 h, troca na hora e para ao desligar, sempre com ts crescente', async (t) => {
    const { beacon, posts } = harness(t);
    await beacon.announce({ url: URL_A });
    t.mock.timers.tick(6 * 3_600_000);
    await flush();
    assert.equal(posts.length, 2);
    await beacon.announce({ url: URL_B });
    await beacon.announce({ url: '', state: 'off' });
    assert.deepEqual(posts.map((p) => p.payload.url), [URL_A, URL_A, URL_B, '']);
    assert.equal(posts[3].payload.state, 'off');
    for (let i = 1; i < posts.length; i++) assert.ok(posts[i].payload.ts > posts[i - 1].payload.ts);
    t.mock.timers.tick(24 * 3_600_000);
    await flush();
    assert.equal(posts.length, 4);
});

test('falha tenta de novo com o endereço mais novo, e close() para tudo', async (t) => {
    const { beacon, posts } = harness(t, (n) => (n <= 2 ? { ok: false, status: 500 } : { ok: true, status: 200 }));
    assert.equal((await beacon.announce({ url: URL_A })).ok, false);
    assert.equal(beacon.getStatus().pending, true);
    await beacon.announce({ url: URL_B });
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(posts.length, 3);
    assert.equal(posts[2].payload.url, URL_B);
    assert.equal(beacon.getStatus().pending, false);
    beacon.close();
    t.mock.timers.tick(24 * 3_600_000);
    await flush();
    assert.equal(posts.length, 3);
    assert.equal((await beacon.announce({ url: URL_A })).ok, false);
});
