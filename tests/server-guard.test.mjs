import assert from 'node:assert/strict';
import test from 'node:test';
import { NETWORK_FULL_WAIT_MS, RATE_MAX_COMMANDS, RATE_WINDOW_MS, accountBlockReason, createServerGuard } from '../src/headless/server-guard.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const clock = () => {
    const c = { t: 1_000_000 };
    c.guard = createServerGuard({ now: () => c.t });
    return c;
};

test('bloqueio da conta ou da rede é reconhecido pela mensagem e pelo código de fechamento', () => {
    assert.equal(accountBlockReason({ key: 'auth.contaBanida' }), 'server-ban');
    assert.equal(accountBlockReason({ key: 'termos.precisaAceite' }), 'server-terms');
    assert.equal(accountBlockReason({ code: 4003 }), 'server-network-ban');
    assert.equal(accountBlockReason({ code: 1006 }), null);
    assert.equal(accountBlockReason({ key: 'toString' }), null);
    assert.equal(accountBlockReason({ key: 'auth.sessaoInvalida' }), null, 'tem a própria releitura da sessão');
});

test('o tempo que o jogo pede vale inteiro, também para o clique da pessoa', () => {
    const c = clock();
    assert.deepEqual(c.guard.noteRefusal({ key: 'hunt.trocaEspera', seconds: 7 }), { code: 'wait', type: 'hunt.select', ms: 7_000, notify: false });
    assert.equal(c.guard.refusal('hunt.select', { automatic: false }).code, 'wait');
    assert.equal(c.guard.refusal('shop.buy'), null, 'as outras ações seguem');
    c.t += 7_000;
    assert.equal(c.guard.refusal('hunt.select'), null);
});

test('recusa repetida recua cada vez mais, só no automático, e a isolada não', () => {
    const c = clock();
    const refuse = () => {
        c.guard.noteSent('passe.resgatar');
        return c.guard.noteRefusal({ key: 'passe.jaPego' });
    };
    assert.equal(refuse(), null);
    assert.equal(refuse(), null);
    const waits = [refuse(), refuse(), refuse(), refuse(), refuse()];
    assert.deepEqual(waits.map((w) => w.ms / 1000), [30, 120, 600, 1800, 1800]);
    assert.deepEqual(waits.map((w) => w.notify), [false, false, true, true, true]);
    assert.equal(c.guard.refusal('passe.resgatar').code, 'hold');
    assert.equal(c.guard.refusal('passe.resgatar', { automatic: false }), null);
    assert.deepEqual(c.guard.active().map((a) => a.type), ['passe.resgatar']);
    c.t += 61 * 60_000;
    assert.equal(c.guard.refusal('passe.resgatar'), null);
    assert.deepEqual(c.guard.active(), []);
});

test('não culpa comando errado nem trata disputa perdida como bloqueio', () => {
    const c = clock();
    c.guard.noteSent('shop.buy');
    c.guard.noteSent('prey.roletar');
    for (let i = 0; i < 9; i += 1) assert.equal(c.guard.noteRefusal({ key: 'x.recusado' }), null, 'dois candidatos: na dúvida, nenhum');
    assert.equal(c.guard.noteRefusal({ key: 'chat.espera', seconds: 30 }), null, 'chat é da pessoa');
    c.t += 5_000;
    c.guard.noteSent('market.comprar');
    for (let i = 0; i < 9; i += 1) assert.equal(c.guard.noteRefusal({ key: 'market.vendido' }), null);
    assert.equal(c.guard.refusal('market.comprar'), null);
});

test('muitas recusas seguidas ou aviso de excesso seguram tudo o que é automático', () => {
    const c = clock();
    for (let i = 0; i < 8; i += 1) {
        c.guard.noteSent('casa.usar');
        c.guard.noteRefusal({ key: `casa.erro${i}` });
    }
    assert.equal(c.guard.refusal('shop.buy').code, 'all');
    assert.equal(c.guard.refusal('shop.buy', { automatic: false }), null);
    assert.equal(c.guard.refusal('ping'), null);
    const d = clock();
    assert.equal(d.guard.noteRefusal({ key: 'captcha.devagar' }).code, 'all');
});

test('teto de comandos automáticos: segura o excesso e libera quando a janela passa', () => {
    const c = clock();
    for (let i = 0; i < RATE_MAX_COMMANDS; i += 1) c.guard.noteSent('shop.buy');
    assert.equal(c.guard.refusal('shop.buy').code, 'rate');
    assert.equal(c.guard.refusal('shop.buy', { automatic: false }), null);
    c.t += RATE_WINDOW_MS;
    assert.equal(c.guard.refusal('shop.buy'), null);
});

test('limite de contas da rede: espera 30 s como a tela, depois 5 min', () => {
    const c = clock();
    assert.equal(c.guard.reconnectWaitMs(1_000), 1_000);
    const waits = Array.from({ length: 11 }, () => {
        c.guard.noteNetworkFull('login.limiteOnlineIp');
        return c.guard.reconnectWaitMs(1_000);
    });
    assert.equal(waits[0], NETWORK_FULL_WAIT_MS);
    assert.equal(waits[10], 5 * 60_000);
});

test('motor: conta suspensa ou rede bloqueada para e não reconecta sozinha', () => {
    for (const [how, reason] of [['erro', 'server-ban'], ['close', 'server-network-ban']]) {
        const sockets = [];
        class FakeSocket {
            constructor() { this.readyState = 1; sockets.push(this); }
            send() {}
            close() { this.readyState = 3; }
        }
        const token = `h.${Buffer.from(JSON.stringify({ nick: 'Trava', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.s`;
        const ctrl = createHeadlessController({
            configPath: null, disableBrowserProfileSync: true, disableHeadlessHuntGuide: true, disableVotePolling: true, disableAdvisor: true,
            wsFactory: () => new FakeSocket(), resolveSession: () => ({ nick: 'Trava', token, prefs: {} }),
        });
        try {
            ctrl.start();
            assert.equal(sockets.length, 1);
            const [socket] = sockets;
            const fire = (name, event) => socket[`on${name}`](event);
            fire('open', {});
            if (how === 'erro') fire('message', { data: JSON.stringify({ t: 'erro', chave: 'auth.contaBanida' }) });
            else fire('close', { code: 4003 });
            const snap = ctrl.getSnapshot({ includeHunts: false });
            assert.equal(snap.status, 'paused');
            assert.equal(snap.autoPause?.reason, reason);
            assert.equal(snap.reconnectAt ?? null, null);
            assert.equal(sockets.length, 1);
            ctrl.start();
            assert.equal(sockets.length, 2, 'a pessoa pode religar');
        } finally {
            ctrl.stop();
        }
    }
});
