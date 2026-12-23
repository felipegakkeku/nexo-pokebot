import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    ADDRESS_ATTEMPT_MS, applySystemProxy, connectionFailureReason, describeFailure, parseProxyRule,
    prepareNodeNetwork, trustSystemCertificates,
} from '../src/headless/network-setup.mjs';

// Certificado só deste teste (localhost, sem uso fora daqui): faz o papel do antivírus que troca o certificado.
const CERT = `-----BEGIN CERTIFICATE-----
MIIBnDCCAUGgAwIBAgIUDDuYzIilP3DcRtZJ6qBofw6725MwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIyMzIyMDkyM1oYDzIxMjYxMTI5
MjIwOTIzWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAATA0Dqfjb1gjsjjVGy+yEFsh2lX6f0LUzu7fCgalMW5DVFzw69JL6x2
Lz8g1Xow/ewoyfS57U7lhl4zvSjbCO3bo28wbTAdBgNVHQ4EFgQU4Q4/TT1oTR8G
7tZhWDp4+CW9Kx8wHwYDVR0jBBgwFoAU4Q4/TT1oTR8G7tZhWDp4+CW9Kx8wDwYD
VR0TAQH/BAUwAwEB/zAaBgNVHREEEzARgglsb2NhbGhvc3SHBH8AAAEwCgYIKoZI
zj0EAwIDSQAwRgIhAN4TGTPS0Kl1Tnq0XNGfvJfT81s8TkaoExTBo0QArlaPAiEA
1mAk+7vTNILjnSVw8a4Prw/7oZVaiHPoNlL7Gpjfizg=
-----END CERTIFICATE-----`;
const KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg9R387VF6KE9jNm28
Ugb0zvyUaXH3pYPk2EULf6IQUY6hRANCAATA0Dqfjb1gjsjjVGy+yEFsh2lX6f0L
Uzu7fCgalMW5DVFzw69JL6x2Lz8g1Xow/ewoyfS57U7lhl4zvSjbCO3b
-----END PRIVATE KEY-----`;

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const refuse = (server) => server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'));
const failure = (url) => new Promise((done) => {
    const ws = new WebSocket(url);
    ws.onerror = () => done(connectionFailureReason(url));
});

test('certificados do Windows somam aos do Node, sem repetir nem tirar', () => {
    let saved = null;
    const api = (system) => ({
        getCACertificates: (kind) => (kind === 'system' ? system : ['a', 'b']),
        setDefaultCACertificates: (list) => { saved = list; },
    });
    assert.equal(trustSystemCertificates(api(['b', 'c'])), true);
    assert.deepEqual(saved, ['a', 'b', 'c']);
    saved = null;
    assert.equal(trustSystemCertificates(api(['a'])), true);
    assert.equal(saved, null, 'nada novo: não mexe');
    assert.equal(trustSystemCertificates({}), false, 'Node antigo segue com o padrão');
});

test('regra de proxy do Windows vira URL só quando o Node sabe usar', () => {
    assert.equal(parseProxyRule('DIRECT'), '');
    assert.equal(parseProxyRule('PROXY rede.local:8080; DIRECT'), 'http://rede.local:8080');
    assert.equal(parseProxyRule('HTTPS rede.local:443'), 'https://rede.local:443');
    assert.equal(parseProxyRule('SOCKS5 127.0.0.1:1080'), '');
    assert.equal(parseProxyRule('DIRECT; PROXY x:1'), '');
    assert.equal(parseProxyRule(undefined), '');
});

test('proxy entra, troca e sai sem deixar o anterior ligado', () => {
    const log = [];
    const set = (env) => { log.push(env.https_proxy); assert.match(env.no_proxy, /127\.0\.0\.1/); return () => log.push('desfeito'); };
    applySystemProxy('PROXY a:1', set);
    applySystemProxy('PROXY a:1', set);
    applySystemProxy('PROXY b:2', set);
    applySystemProxy('DIRECT', set);
    applySystemProxy('DIRECT', set);
    assert.deepEqual(log, ['http://a:1', 'desfeito', 'http://b:2', 'desfeito']);
});

test('falha do WebSocket diz o motivo em vez de vir vazia', async (t) => {
    prepareNodeNetwork();
    assert.ok(net.getDefaultAutoSelectFamilyAttemptTimeout() >= ADDRESS_ATTEMPT_MS);
    const plain = refuse(http.createServer());
    const secure = refuse(https.createServer({ cert: CERT, key: KEY }));
    const [plainPort, securePort] = [await listen(plain), await listen(secure)];
    t.after(() => { plain.close(); secure.close(); });
    assert.equal(await failure(`ws://127.0.0.1:${plainPort}`), 'o servidor do jogo respondeu HTTP 403');
    assert.match(await failure(`wss://localhost:${securePort}`), /certificado recusado/);
    assert.equal(connectionFailureReason('wss://outro.invalid'), '');
    assert.equal(describeFailure({ code: 'ENOTFOUND' }), 'endereço do jogo não encontrado (internet ou DNS)');
    assert.equal(describeFailure({ code: 'NOVO' }), 'NOVO');
    assert.equal(describeFailure(), '');
});

test('o Hub consulta o proxy do Windows antes das contas e a cada queda', () => {
    const main = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    assert.match(main, /Promise\.race\(\[syncSystemProxy\(\)[\s\S]{0,200}startAccountServer\(acc\)/);
    assert.match(main, /onConnectionLost: \(\) => \{ void syncSystemProxy\(\); \}/);
});

test('todo motivo de falha tem tradução para o inglês', () => {
    const i18n = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const literal = (text) => text.replace(/[()]/g, '\\$&');
    for (const code of ['CERT_X', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH']) {
        const reason = describeFailure({ code });
        assert.notEqual(reason, code);
        assert.ok(i18n.includes(`[/^Erro de conexão com o jogo: ${literal(reason)}$/`), reason);
        assert.ok(i18n.includes(`[/^${literal(reason)}$/`), reason);
    }
});
