import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildMainSyncConfirmPrompt, resolveBootMainSyncDecision } from '../src/desktop/main-sync.mjs';

test('buildMainSyncConfirmPrompt exibe commit curto, resumo e aviso sem assinatura', () => {
    const prompt = buildMainSyncConfirmPrompt({
        sha: 'abcdef1234567890abcdef1234567890abcdef12',
        aheadBy: 3,
        lastMessage: 'fix: ajusta captura na Outland',
    });
    assert.equal(prompt.type, 'question');
    assert.deepEqual(prompt.buttons, ['Aplicar agora', 'Agora não', 'Descartar']);
    assert.equal(prompt.defaultId, 0);
    assert.equal(prompt.cancelId, 1);
    assert.match(prompt.message, /abcdef1/);
    assert.match(prompt.detail, /abcdef1 \(3 commits à frente\)/);
    assert.match(prompt.detail, /fix: ajusta captura na Outland/);
    assert.match(prompt.detail, /Ed25519/);
    assert.equal(prompt.detail.includes('\u2014'), false);

    const fallback = buildMainSyncConfirmPrompt({ sha: '1234567', aheadBy: 0, lastMessage: '' });
    assert.match(fallback.detail, /Sem resumo de commit disponível/);
});

test('resolveBootMainSyncDecision mapeia os botoes da caixa de confirmacao', () => {
    assert.equal(resolveBootMainSyncDecision(0), 'apply');
    assert.equal(resolveBootMainSyncDecision(1), 'defer');
    assert.equal(resolveBootMainSyncDecision(2), 'discard');
    assert.equal(resolveBootMainSyncDecision(-1), 'defer');
    assert.equal(resolveBootMainSyncDecision(undefined), 'defer');
});

test('bootMainSync em main.mjs pede confirmacao antes de aplicar o main no boot', () => {
    const mainSrc = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    assert.match(mainSrc, /if \(stagedMainReady\(ROOT\)\) return await applyStagedMain\(\{ confirmOnBoot: true \}\)/);
    assert.match(mainSrc, /if \(staged\?\.ok\) return await applyStagedMain\(\{ confirmOnBoot: true \}\)/);
});
