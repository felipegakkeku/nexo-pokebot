import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (name) => readFileSync(new URL(`../src/electron/${name}`, import.meta.url), 'utf8');
const helloSrc = read('chat-hello.js');
const section = read('renderer.html').match(/<section class="chat-hello"[\s\S]*?<\/section>/)[0];
const H4 = 4 * 3_600_000;
const T = Date.UTC(2026, 11, 26, 15);
const ch = (platform, channel, live = true) => ({ platform, channel, live });
const settle = () => new Promise((r) => setImmediate(r));

function screen({ saved = null, channels = [ch('twitch', 'a'), ch('kick', 'b'), ch('kick', 'off', false)], remind = true } = {}) {
    const dom = new JSDOM(`<!doctype html><body>${section}</body>`, { runScripts: 'outside-only', url: 'http://localhost/' });
    const w = dom.window;
    const clock = { t: T };
    w.Date.now = () => clock.t;
    let tick = null;
    w.setInterval = (fn) => { tick = fn; return 1; };
    const env = { acc: 1, lv: { hasTwitchToken: true, hasKickToken: true, channels }, opened: [], copied: [], reminded: [], openOk: true, copyOk: true };
    Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { if (!env.copyOk) throw new Error('x'); env.copied.push(s); } } });
    if (saved) w.localStorage.setItem('nexo.chatHello', JSON.stringify(saved));
    w.eval(helloSrc);
    const $ = (id) => w.document.getElementById(id);
    w.nexoHello.start({
        account: () => env.acc,
        lives: (acc) => (acc === 1 ? env.lv : { channels: [] }),
        openChat: async (url, acc) => { env.opened.push([url, acc]); return env.openOk; },
        remind: remind ? (accounts) => env.reminded.push([...accounts]) : null,
    });
    return {
        env, clock, $, api: w.nexoHello,
        write(s) { $('helloText').value = s; $('helloText').dispatchEvent(new w.Event('input')); },
        async click(id) { $(id).click(); await settle(); await settle(); },
        toggle(on) { $('cHelloRemind').checked = on; $('cHelloRemind').dispatchEvent(new w.Event('change')); },
        check: () => tick?.(),
        hasTimer: () => tick !== null,
        saved: () => JSON.parse(w.localStorage.getItem('nexo.chatHello')),
    };
}

test('salve: abre um chat por vez e só avança quando a pessoa diz que enviou', async () => {
    const s = screen();
    assert.equal(s.$('btnHelloGo').disabled, true);
    s.write('  salve, tudo bem?  ');
    await s.click('btnHelloGo');
    assert.deepEqual(s.env.opened, [['https://www.twitch.tv/a', 1]]);
    assert.deepEqual(s.env.copied, ['salve, tudo bem?']);
    assert.match(s.$('helloNote').textContent, /^Chat 1 de 2: a \(Twitch\)\. Cole com Ctrl\+V/);
    assert.equal(s.$('cHelloRemind').disabled, true);
    await s.click('btnHelloGo');
    assert.deepEqual(s.env.opened.at(-1), ['https://kick.com/b', 1]);
    assert.equal(s.$('btnHelloGo').textContent, 'Enviei, terminar');
    await s.click('btnHelloGo');
    assert.equal(s.env.opened.length, 2);
    assert.equal(s.$('helloNote').textContent, 'Pronto: salve enviado em 2 lives.');
    assert.equal(s.$('btnHelloStop').hidden, true);
});

test('salve: abrir, pular ou parar sem enviar não libera o lembrete', async () => {
    const s = screen();
    s.write('oi');
    await s.click('btnHelloGo');
    await s.click('btnHelloSkip');
    assert.equal(s.env.opened.length, 2);
    await s.click('btnHelloStop');
    assert.equal(s.$('cHelloRemind').disabled, true);
    assert.equal(s.api.hasSent(s.saved()), false);
});

test('salve: chat que não abre não conta como enviado e pode tentar de novo', async () => {
    const s = screen();
    s.write('oi');
    s.env.openOk = false;
    await s.click('btnHelloGo');
    assert.match(s.$('helloNote').textContent, /O chat não abriu/);
    s.env.openOk = true;
    s.env.copyOk = false;
    await s.click('btnHelloGo');
    assert.equal(s.env.opened.length, 2);
    assert.match(s.$('helloNote').textContent, /^Chat 1 de 2.*Copie o texto da caixa/);
    assert.equal(s.api.hasSent(s.saved()), false);
});

test('salve: live que fecha no meio sai da fila e quem parou continua de onde estava', async () => {
    const s = screen({ channels: [ch('twitch', 'a'), ch('twitch', 'c'), ch('kick', 'b')] });
    s.write('oi');
    await s.click('btnHelloGo');
    s.env.lv.channels = [ch('twitch', 'a'), ch('twitch', 'c', false), ch('kick', 'b')];
    await s.click('btnHelloGo');
    assert.equal(s.env.opened.at(-1)[0], 'https://kick.com/b');
    await s.click('btnHelloStop');
    await s.click('btnHelloGo');
    assert.equal(s.env.opened.at(-1)[0], 'https://kick.com/b');
});

test('salve: plataforma sem conta conectada fica de fora', () => {
    const { api } = screen();
    const lv = { hasTwitchToken: true, hasKickToken: false, channels: [ch('twitch', 'a'), ch('kick', 'b')] };
    assert.deepEqual(api.liveChannels(lv).map((c) => c.channel), ['a']);
});

test('lembrete do salve: só avisa, de 4 em 4 horas, e espera ter live ao vivo', async () => {
    const s = screen({ channels: [ch('twitch', 'a')] });
    s.write('oi');
    await s.click('btnHelloGo');
    await s.click('btnHelloGo');
    s.toggle(true);
    s.clock.t = T + H4 - 1;
    s.check();
    assert.deepEqual(s.env.reminded, []);
    s.clock.t = T + H4;
    s.env.lv.channels = [ch('twitch', 'a', false)];
    s.check();
    assert.deepEqual(s.env.reminded, []);
    s.env.lv.channels = [ch('twitch', 'a')];
    s.check();
    s.check();
    assert.deepEqual(s.env.reminded, [[1]]);
    assert.equal(s.env.opened.length, 1, 'o lembrete não abre chat nenhum');
    assert.equal(s.$('helloNote').textContent, 'Hora do salve. O texto já está pronto na caixa.');
    s.toggle(false);
    s.clock.t += 3 * H4;
    s.check();
    assert.equal(s.env.reminded.length, 1);
    s.toggle(true);
    s.check();
    assert.equal(s.env.reminded.length, 1, 'religar não avisa na hora');
});

test('lembrete do salve: volta depois de reabrir o Nexo e não duplica em janela destacada', () => {
    const saved = { text: 'oi', remind: true, nextAt: { 1: T - 1 }, sent: {} };
    const s = screen({ saved });
    assert.equal(s.$('helloText').value, 'oi');
    assert.equal(s.$('cHelloRemind').checked, true);
    s.check();
    assert.deepEqual(s.env.reminded, [[1]]);
    assert.equal(screen({ saved, remind: false }).hasTimer(), false);
});

test('salve: todos os textos têm tradução em inglês', () => {
    const dom = new JSDOM('<!doctype html><html lang="pt-BR"><body></body></html>', { runScripts: 'outside-only', url: 'http://localhost/' });
    dom.window.eval(read('i18n.js'));
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const literals = [...helloSrc.matchAll(/'([A-Z0-9][^'\n]*(?: [^'\n]*)+)'/g)].map((m) => m[1]);
    const texts = [...literals, 'Pular', 'Parar', 'Lembrar do salve a cada 4 horas', 'Escreva uma vez, para Twitch e Kick',
        '6 lives ao vivo para mandar salve.', 'Pronto: salve enviado em 6 lives.', 'Próximo lembrete às 19:20.',
        ...['Cole com Ctrl+V e envie.', 'Copie o texto da caixa e envie.', 'O chat não abriu.'].map((end) => `Chat 1 de 6: canal_x (Kick). ${end}`)];
    assert.ok(literals.length >= 8, literals.join('|'));
    for (const text of texts) {
        const en = nexoI18n.t(text);
        assert.notEqual(en, text);
        assert.doesNotMatch(en, /[ãçõáéíóú]|salve|enviad|chat \d de/i, en);
    }
    dom.window.close();
});
