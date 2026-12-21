// SPDX-License-Identifier: AGPL-3.0-only
// Benchmark do motor (gui-server) com WebSocket falso: custo de getSnapshot e de cada tipo de frame.
// Uso: npm run bench   (N_PK=1500 npm run bench para uma conta com mais Pokemon)
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..');
const { createHeadlessController } = await import(pathToFileURL(join(root, 'src/headless/gui-server.mjs')).href);
const { setSecretKeyProvider } = await import(pathToFileURL(join(root, 'src/headless/secret-store.mjs')).href);
setSecretKeyProvider?.(() => Buffer.alloc(32, 7));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ nick: 'Bench', contaId: 1, provedor: 'google', exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const dir = mkdtempSync(join(tmpdir(), 'bench-gui-'));
let fakeWs;
const N_PK = Number(process.env.N_PK || 600);
const pokemons = Array.from({ length: N_PK }, (_, i) => ({ id: 1000 + i, speciesId: (i % 400) + 1, nome: `P${i}`, level: 50 + (i % 50), hp: 500, maxHp: 900, shiny: i % 97 === 0, ivs: { hp: 20, atk: 21, def: 22, spa: 23, spd: 24, spe: 25 }, local: i < 6 ? 'equipe' : (i % 3 ? 'depot' : 'colecao') }));
const controller = createHeadlessController({
    cwd: dir, configPath: join(dir, 'cfg.json'),
    liveRunner: async () => {}, liveDisposer: () => {},
    resolveSession: () => ({ nick: 'Bench', token, provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick: 'Bench', exp: Date.now() + 3e6 }, source: 'mock', cachePath: join(dir, 's.json') }),
    wsFactory: () => {
        fakeWs = { readyState: 1, send() {}, close() { this.readyState = 3; } };
        queueMicrotask(() => {
            fakeWs.onopen?.();
            fakeWs.onmessage?.({ data: JSON.stringify({ t: 'welcome', hunts: Array.from({ length: 120 }, (_, i) => ({ slug: `h${i}`, nome: `Hunt ${i}`, nivel: i, especies: [{ pokeId: i + 1, nome: `E${i}`, pontos: 5 }] })), catalogoBolas: [{ id: 1, nome: 'Poke Ball', priceGold: 5 }], estado: { cheio: true, nick: 'Bench', level: 95, gold: 9e6, huntSlug: 'h3', activeId: 1000, balls: { 1: 500 }, items: { 200: 30 }, automation: {}, pokemons } }) });
        });
        return fakeWs;
    },
});
await controller.start?.();
await new Promise((r) => setTimeout(r, 300));
if (!fakeWs) { console.log('sem ws; metodos:', Object.keys(controller)); process.exit(1); }

const results = {};
const quiet = process.env.BENCH_JSON === '1';
const time = (label, n, fn) => {
    for (let i = 0; i < Math.min(50, n); i++) fn(i);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < n; i++) fn(i);
    const us = Number(process.hrtime.bigint() - t0) / 1e3 / n;
    results[label] = us;
    if (!quiet) console.log(`${label.padEnd(44)} ${us.toFixed(1).padStart(9)} us/op`);
    return us;
};
const snapOpts = { includeHunts: false, advisorLists: false, includeCatalogs: false };
time('getSnapshot(hub, completo)', 300, () => controller.getSnapshot(snapOpts));
time('getSnapshot(hub, lite)', 300, () => controller.getSnapshot({ ...snapOpts, lite: true }));
time('getSnapshot() default', 100, () => controller.getSnapshot());
const s = controller.getSnapshot(snapOpts);
results.snapshotKB = JSON.stringify(s).length / 1024;
if (!quiet) console.log('tamanho JSON snapshot hub:', (JSON.stringify(s).length / 1024).toFixed(1), 'KB');
const big = Object.entries(s).map(([k, v]) => [k, JSON.stringify(v ?? null).length]).sort((a, b) => b[1] - a[1]).slice(0, 10);
if (!quiet) console.log('maiores chaves:', big.map(([k, n]) => `${k}=${(n / 1024).toFixed(1)}KB`).join(', '));
let seq = 0;
const killFrame = () => JSON.stringify({ t: 'batalha', ev: [{ k: 'ataque' }, { k: 'morte', quem: 'selvagem', xpPokemon: 500, ouro: 40, drops: [{ itemId: 200, qtd: 1 }] }] });
time('frame batalha (ataque+morte+drop)', 5000, () => fakeWs.onmessage({ data: killFrame() }));
time('frame campo', 5000, () => fakeWs.onmessage({ data: JSON.stringify({ t: 'campo', mobs: [{ slot: 1, p: 16, hp: 100, maxHp: 100, nivel: 10 + (seq++ % 5) }] }) }));
time('frame estado (parcial)', 3000, (i) => fakeWs.onmessage({ data: JSON.stringify({ t: 'estado', gold: 9e6 + i, balls: { 1: 500 - (i % 10) } }) }));
await controller.stop?.();
if (quiet) console.log(JSON.stringify(results));
process.exit(0);
