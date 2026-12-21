// Niveis ganhos na sessao (ideia mais votada da comunidade): treinador e time, zerando junto com a sessao.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';

setSecretKeyProvider?.(() => Buffer.alloc(32, 7));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('snapshot: levelsGained soma os niveis do time e do treinador desde o inicio da sessao', async () => {
    const token = `${b64({ alg: 'none' })}.${b64({ nick: 'Lv', contaId: 1, provedor: 'google', exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
    const dir = mkdtempSync(join(tmpdir(), 'lv-gained-'));
    let ws;
    const team = (a, b, bench) => [
        { id: 1, speciesId: 4, nome: 'A', level: a, hp: 10, maxHp: 10, slot: 0 },
        { id: 2, speciesId: 7, nome: 'B', level: b, hp: 10, maxHp: 10, slot: 1 },
        { id: 3, speciesId: 1, nome: 'C', level: bench, hp: 10, maxHp: 10 },
    ];
    const controller = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'),
        liveRunner: async () => {}, liveDisposer: () => {},
        resolveSession: () => ({ nick: 'Lv', token, provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'Lv', exp: Date.now() + 3e6 }, source: 'mock', cachePath: join(dir, 's.json') }),
        wsFactory: () => {
            ws = { readyState: 1, send() {}, close() { this.readyState = 3; } };
            queueMicrotask(() => {
                ws.onopen?.();
                ws.onmessage?.({ data: JSON.stringify({ t: 'welcome', hunts: [], estado: { cheio: true, nick: 'Lv', level: 100, gold: 1, activeId: 1, automation: {}, pokemons: team(50, 60, 10) } }) });
            });
            return ws;
        },
    });
    try {
        await controller.start?.();
        await new Promise((r) => setTimeout(r, 300));
        const lv0 = controller.getSnapshot({ includeHunts: false }).stats.levelsGained;
        assert.deepEqual(lv0, { trainer: 0, pokemon: 0 });
        ws.onmessage({ data: JSON.stringify({ t: 'estado', estado: { cheio: true, nick: 'Lv', level: 102, gold: 1, activeId: 1, automation: {}, pokemons: team(53, 61, 40) } }) });
        await new Promise((r) => setTimeout(r, 200));
        const lv1 = controller.getSnapshot({ includeHunts: false }).stats.levelsGained;
        assert.deepEqual(lv1, { trainer: 2, pokemon: 4 }, 'so o time conta (o Pokemon fora do time subiu e ficou de fora)');
        controller.triggerAction('reset-stats');
        const lv2 = controller.getSnapshot({ includeHunts: false }).stats.levelsGained;
        assert.deepEqual(lv2, { trainer: 0, pokemon: 0 }, 'zerar a sessao zera a base');
    } finally {
        await controller.stop?.();
    }
});

test('i18n: niveis ganhos no subtitulo de XP/h tem traducao EN', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    dom.window.nexoI18n.setLang('en');
    assert.equal(dom.window.nexoI18n.t('Treinador 1,2 mi/h · Sessão 3,4 mi · Pokémon +4 nív. · Treinador +2 nív.'),
        'Trainer 1,2M/h · Session 3,4M · Pokémon +4 lv. · Trainer +2 lv.');
    dom.window.close();
});

test('i18n: subtitulo do Lucro/h (sessao e gasto) tem traducao EN', () => {
    const src = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${src}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    dom.window.nexoI18n.setLang('en');
    assert.equal(dom.window.nexoI18n.t('Sessão +3,4 mi · gasto 1 mil'), 'Session +3,4M · spent 1k');
    dom.window.close();
});
