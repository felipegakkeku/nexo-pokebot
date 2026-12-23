import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDetachedSoundCommand, createDetachedSoundPlayer, detachedSoundVolume } from '../src/electron/detached-sound.mjs';

test('detached-sound: volume geral x evento, limitado a 0..1', () => {
    assert.equal(detachedSoundVolume({ volume: 0.5, events: { shiny: { volume: 0.5 } } }, 'shiny'), 0.25);
    assert.equal(detachedSoundVolume({}, 'shiny'), 0.8);
    assert.equal(detachedSoundVolume({ volume: 3 }, 'x'), 1);
    assert.equal(detachedSoundVolume({ volume: 'abc', events: { x: { volume: -1 } } }, 'x'), 0);
});

test('detached-sound: caminho com aspas vira literal seguro; quebra de linha recusa', () => {
    const [exe, args] = buildDetachedSoundCommand("C:\\sons\\it's.mp3", 0.5);
    assert.equal(exe, 'powershell.exe');
    const script = args.at(-1);
    assert.match(script, /\[Uri\]'C:\\sons\\it''s\.mp3'/);
    assert.match(script, /\$p\.Volume = 0\.50/);
    assert.equal(buildDetachedSoundCommand('a\nb.mp3', 1), null);
    assert.equal(buildDetachedSoundCommand('', 1), null);
});

test('detached-sound: um som por intervalo e nada fora do Windows', () => {
    let t = 0;
    const calls = [];
    const play = createDetachedSoundPlayer({ spawnImpl: (...a) => { calls.push(a); return { on() {}, unref() {} }; }, platform: 'win32', now: () => t });
    t = 5000;
    assert.equal(play('C:\\a.mp3', 1), true);
    assert.equal(play('C:\\a.mp3', 1), false, 'dentro do intervalo');
    t += 2000;
    assert.equal(play('C:\\a.mp3', 1), true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0][2].windowsHide, true);
    const linux = createDetachedSoundPlayer({ spawnImpl: () => assert.fail('nao deve chamar'), platform: 'linux' });
    assert.equal(linux('/a.mp3', 1), false);
});

test('eco de RAM: a janela do Hub so e liberada na bandeja, sem jogo, mini-HUD ou janela destacada', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('function canReleaseHub()'), src.indexOf('function scheduleEcoHubRelease()'));
    for (const need of ['popoutWindows.size', 'miniHudWindow', 'Boolean(tray)', '!isQuitting', '!hasEmbeddedGame()', '!mainWindow.isVisible()']) {
        assert.ok(body.includes(need), `canReleaseHub sem ${need}`);
    }
    // Mini-HUD e janela destacada seguram a liberação: ao fechar, a contagem recomeça
    const closed = src.split("win.on('closed', () => {").slice(1).map((part) => part.slice(0, part.indexOf('});')));
    for (const release of ['popoutWindows.delete(key);', 'miniHudWindow = null;']) {
        assert.ok(closed.some((part) => part.includes(release) && part.includes('scheduleEcoHubRelease()')), release);
    }
    assert.match(src, /if \(hubReleasedByEco\) void playSoundWithoutHub\(event\);/, 'alerta toca sem a janela');
    assert.match(src, /hubReleasedByEco = false;\s*\n\s*setHubEcoTotal\(false\);/, 'recriar a janela zera o estado');
});
