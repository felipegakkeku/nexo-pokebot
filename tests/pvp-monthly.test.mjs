// Top PvP Mensal: o Hub pede a vaga ao servidor e mostra o premio em gemas da faixa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';
import { summarizePvpMonthly } from '../src/headless/pvp-meta.mjs';

setSecretKeyProvider?.(() => Buffer.alloc(32, 7));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const FAIXAS = [
    { de: 1, ate: 50, porPosicao: 29573, bp: 2500 },
    { de: 51, ate: 300, porPosicao: 8000, bp: 3000 },
    { de: 301, ate: 2000, porPosicao: 900, bp: 4500 },
];

test('summarizePvpMonthly: premio da faixa, faixa acima, partidas que faltam', () => {
    const a = summarizePvpMonthly({ mes: '2026-12', faixas: FAIXAS, partidasMin: 30, eu: { vaga: 120, pontos: 30000, validas: 40 } });
    assert.equal(a.vaga, 120);
    assert.equal(a.premio, 8000);
    assert.deepEqual(a.faixaAcima, { ate: 50, premio: 29573 });
    assert.equal(a.premiados, 2000);
    assert.equal(a.faltamPartidas, 0);
    const b = summarizePvpMonthly({ faixas: FAIXAS, partidasMin: 30, eu: { pontos: 900, validas: 12, motivo: 'partidas' } });
    assert.equal(b.vaga, null);
    assert.equal(b.premio, 0);
    assert.equal(b.faltamPartidas, 18);
    assert.equal(summarizePvpMonthly({ erro: true }), null);
    assert.equal(summarizePvpMonthly(null), null);
});

test('controller: pede pvp.mensal para quem tem PR e expoe a vaga em pvpMeta.monthly', async () => {
    const token = `${b64({ alg: 'none' })}.${b64({ nick: 'Pv', contaId: 1, provedor: 'google', exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
    const dir = mkdtempSync(join(tmpdir(), 'pvp-mensal-'));
    let ws;
    const sent = [];
    const controller = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'),
        liveRunner: async () => {}, liveDisposer: () => {},
        resolveSession: () => ({ nick: 'Pv', token, provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'Pv', exp: Date.now() + 3e6 }, source: 'mock', cachePath: join(dir, 's.json') }),
        wsFactory: () => {
            ws = { readyState: 1, send(d) { sent.push(String(d)); }, close() { this.readyState = 3; } };
            queueMicrotask(() => {
                ws.onopen?.();
                ws.onmessage?.({ data: JSON.stringify({ t: 'welcome', hunts: [], estado: { cheio: true, nick: 'Pv', level: 100, gold: 1, activeId: 1, automation: {}, pvp: { pr: 1500 }, pokemons: [{ id: 1, speciesId: 4, nome: 'A', level: 50, hp: 10, maxHp: 10, slot: 0 }] } }) });
            });
            return ws;
        },
    });
    try {
        await controller.start?.();
        await new Promise((r) => setTimeout(r, 300));
        ws.onmessage({ data: JSON.stringify({ t: 'estado', estado: { cheio: true, nick: 'Pv', level: 100, gold: 1, activeId: 1, automation: {}, pvp: { pr: 1500 }, pokemons: [{ id: 1, speciesId: 4, nome: 'A', level: 50, hp: 10, maxHp: 10, slot: 0 }] } }) });
        await new Promise((r) => setTimeout(r, 300));
        const asked = sent.filter((s) => s.includes('"pvp.mensal"'));
        assert.equal(asked.length, 1, 'pede uma vez e respeita o intervalo de 15 min');
        ws.onmessage({ data: JSON.stringify({ t: 'pvpMensal', mes: '2026-12', faixas: FAIXAS, partidasMin: 30, eu: { vaga: 40, pontos: 34000, validas: 90 } }) });
        const monthly = controller.getSnapshot({ includeHunts: false }).gameIntel?.pvpMeta?.monthly;
        assert.equal(monthly?.vaga, 40);
        assert.equal(monthly?.premio, 29573);
        assert.equal(monthly?.faixaAcima, null);
    } finally {
        await controller.stop?.();
    }
});
