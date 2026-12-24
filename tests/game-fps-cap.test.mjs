import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const preload = readFileSync(new URL('../src/electron/webview-preload.cjs', import.meta.url), 'utf8');
const literal = /const MAIN_WORLD_HOOK = (`[\s\S]*?\n\}\)\(\);`);/.exec(preload)[1];
const hook = runInNewContext(literal);

// Página de mentira com relógio próprio: o monitor bate a `hz` e os timers andam no mesmo relógio.
function createPage({ hz = 164, animations = [], getComputedStyle } = {}) {
    let now = 0;
    let seq = 0;
    let frames = [];
    const timers = new Map();
    const listeners = [];
    const win = {
        getComputedStyle,
        WebSocket: class { send() {} },
        location: { hostname: 'pokeidle.io' },
        localStorage: { getItem: () => null },
        performance: { now: () => now },
        requestAnimationFrame: (cb) => { frames.push(cb); return ++seq; },
        cancelAnimationFrame: () => {},
        addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
        postMessage: () => {},
        setTimeout: (fn, ms = 0) => { timers.set(++seq, { fn, at: now + ms }); return seq; },
        setInterval: (fn, ms) => { timers.set(++seq, { fn, at: now + ms, every: ms }); return seq; },
        clearTimeout: (id) => timers.delete(id),
        clearInterval: (id) => timers.delete(id),
        document: { getAnimations: () => animations.filter((a) => a.playState !== 'idle'), getElementById: () => null, addEventListener: () => {} },
    };
    win.window = win;
    const ctx = runInNewContext(`${hook}\nwindow;`, win);
    return {
        win,
        throttle: (data) => { for (const fn of listeners) fn({ source: ctx, data: { __pbHubCmd: 'throttle', ...data } }); },
        run(ms) {
            const end = now + ms;
            while (now < end) {
                now += 1000 / hz;
                for (const [id, t] of [...timers]) {
                    if (t.at > now || !timers.has(id)) continue;
                    if (t.every) t.at += t.every; else timers.delete(id);
                    t.fn();
                }
                const due = frames;
                frames = [];
                for (const cb of due) cb(now);
            }
        },
    };
}

function countScene(page) {
    const state = { frames: 0 };
    const loop = () => { state.frames += 1; page.win.requestAnimationFrame(loop); };
    page.win.requestAnimationFrame(loop);
    return (ms) => { const before = state.frames; page.run(ms); return state.frames - before; };
}

const fakeAnimation = (iterations) => ({
    playState: 'running',
    currentTime: 0,
    effect: { getTiming: () => ({ iterations }) },
    pause() { this.playState = 'paused'; },
});

test('limite de quadros: 60 num monitor de 164 Hz, 30 quando pedido, e 60 cheios num monitor de 60 Hz', () => {
    const page = createPage();
    const scene = countScene(page);
    const at60 = scene(2000);
    assert.ok(at60 >= 116 && at60 <= 122, `60 qps: ${at60 / 2}`);
    page.throttle({ hidden: false, fps: 30 });
    const at30 = scene(2000);
    assert.ok(at30 >= 58 && at30 <= 62, `30 qps: ${at30 / 2}`);
    const slow = countScene(createPage({ hz: 60 }))(2000);
    assert.ok(slow >= 118, `monitor de 60 Hz nao pode perder quadro: ${slow / 2}`);
});

test('escondido cai para cerca de 5 quadros e volta ao normal ao aparecer', () => {
    const page = createPage();
    const scene = countScene(page);
    scene(500);
    page.throttle({ hidden: true, fps: 60 });
    const hidden = scene(2000);
    assert.ok(hidden >= 9 && hidden <= 12, `escondido: ${hidden / 2}`);
    page.throttle({ hidden: false, fps: 60 });
    const back = scene(2000);
    assert.ok(back >= 114 && back <= 122, `de volta: ${back / 2}`);
});

test('cancelar vale até para um pedido da mesma leva, e um quadro com erro não derruba os outros', () => {
    const page = createPage();
    const ran = [];
    let second = 0;
    page.win.requestAnimationFrame(() => { ran.push('a'); page.win.cancelAnimationFrame(second); });
    second = page.win.requestAnimationFrame(() => ran.push('cancelado'));
    page.win.requestAnimationFrame(() => { throw new Error('quadro ruim'); });
    page.win.requestAnimationFrame(() => ran.push('b'));
    assert.throws(() => page.run(100), /quadro ruim/); // o erro reaparece no console, fora da fila
    assert.deepEqual(ran, ['a', 'b']);
});

test('brilho desligado: cancela as contínuas, menos a que deixa o elemento visível', () => {
    const make = (iterations, base) => ({
        playState: 'running',
        effect: { target: {}, getTiming: () => ({ iterations }) },
        pause() { this.playState = 'paused'; },
        play() { this.playState = 'running'; },
        cancel() { this.playState = 'idle'; },
        base,
    });
    const glow = make(Infinity, 1);
    const reveal = make(Infinity, 0);
    const finite = make(1, 1);
    const all = [glow, reveal, finite];
    const getComputedStyle = (el) => {
        const a = all.find((x) => x.effect.target === el);
        return { visibility: 'visible', opacity: String(a.playState === 'idle' ? a.base : 1) };
    };
    const page = createPage({ animations: all, getComputedStyle });
    page.run(1600);
    assert.deepEqual(all.map((a) => a.playState), ['idle', 'paused', 'running']);
});

test('animações contínuas andam a 12 por segundo, param escondidas, e as que têm fim ficam intactas', () => {
    const endless = fakeAnimation(Infinity);
    const finite = fakeAnimation(1);
    const page = createPage({ animations: [endless, finite] });
    let steps = 0;
    let time = 0;
    Object.defineProperty(endless, 'currentTime', { get: () => time, set: (v) => { time = v; steps += 1; } });
    page.throttle({ hidden: false, glow: true });
    page.run(2000);
    assert.ok(steps >= 22 && steps <= 25, `passos: ${steps}`);
    assert.ok(Math.abs(time - 2000) < 120, `mantem a velocidade original: ${time}`);
    assert.equal(finite.playState, 'running');
    page.throttle({ hidden: true });
    const frozen = time;
    page.run(2000);
    assert.equal(time, frozen);
    page.throttle({ hidden: false });
    page.run(500);
    assert.ok(time > frozen && time < frozen + 600, 'nao salta o tempo que passou escondida');
    // Elemento removido: não ressuscita a animação
    endless.playState = 'idle';
    const last = time;
    page.run(500);
    assert.equal(time, last);
});
