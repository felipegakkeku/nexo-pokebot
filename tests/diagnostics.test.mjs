import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDiagnostics, cleanText } from '../src/electron/diagnostics.mjs';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTRUdSRURPIn0.c2lnU0VHUkVETw';
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/SEGREDOabcDEF-ghi_123';

test('diagnóstico: traz versão, modo, status e erros sem identificar ninguém', () => {
    const text = buildDiagnostics({
        version: '1.0.57', electron: '43.1.0', windows: '10.0.26300', uptimeSec: 7_500, memoryMb: 1234.4,
        privates: ['Fulano', 'PC-DO-FULANO'],
        accounts: {
            1: {
                status: 'error', embeddedActive: false, lastError: `Sessão expirada de MestreKanto, token: SEGREDO1 em ${HOOK}`,
                trainer: { nick: 'MestreKanto' }, session: { nick: 'MestreKanto', token: JWT, contaId: 998877 }, stats: { uptimeSec: 600 },
                lives: { twitch: { login: 'fulano_ao_vivo' } }, config: { discordWebhook: HOOK, pushTopic: 'nexo-topico' },
                logs: [
                    { ts: 1_700_000_000_000, kind: 'info', text: 'linha comum' },
                    { ts: 1_700_000_001_000, kind: 'error', text: `Falha: ${JWT} cookie=sid SEGREDO; alguem@exemplo.com` },
                    { ts: 1_700_000_002_000, kind: 'error', text: 'C:\\Users\\Fulano\\Desktop\\x.json bloqueado para mestrekanto (fulano_ao_vivo, 998877)' },
                    { ts: 1_700_000_003_000, kind: 'error', text: 'Código de convite AB12CD recusado, ref=QWERTY em https://pokeidle.io/?ref=ZX98YU' },
                ],
            },
            2: { status: 'bridge', embeddedActive: true, stats: { uptimeSec: 4_000 }, logs: [] },
        },
        crashLog: `[2026-12-24T10:00:00.000Z] uncaughtException: MestreKanto caiu em 192.168.0.12 session: abc nexo-topico PC-DO-FULANO\n    at C:/Users/Fulano/app/main.mjs:1:1\n\n`,
    });
    assert.match(text, /Nexo PokeBot 1\.0\.57 · Electron 43\.1\.0 · Windows 10\.0\.26300/);
    assert.match(text, /App aberto há 2 h 5 min · Memória total 1234 MB/);
    assert.match(text, /Conta 1: Modo Eco · erro · sessão de 10 min · último erro: Sessão expirada/);
    assert.match(text, /Conta 2: Jogo aberto · farmando/);
    assert.match(text, /uncaughtException/);
    assert.doesNotMatch(text, /linha comum/);
    assert.doesNotMatch(text, /mestrekanto|segredo|fulano|eyJ|alguem@|webhooks|998877|AB12CD|QWERTY|ZX98YU|nexo-topico|192\.168|session: abc/i);
});

test('diagnóstico: limpeza de texto livre preserva o motivo do erro', () => {
    assert.equal(cleanText('Conexão caiu (código 1006). Tentando de novo em 30 s'), 'Conexão caiu (código 1006). Tentando de novo em 30 s');
    assert.equal(cleanText('chave a1b2c3d4e5f6a7b8c9d0 recusada'), 'chave [oculto] recusada');
    assert.equal(cleanText("{ token: 'SEGREDO', senha: \"SEGREDO\" }"), '{ token: [oculto], senha: [oculto] }');
    assert.ok(cleanText('x '.repeat(500)).length <= 200);
});
