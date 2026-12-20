// Fuzz dos frames do motor: cada campo que o gui-server le em `m.<campo>` (frames) e `e.<campo>`
// (eventos de batalha) recebe valores de tipo errado. Nenhum pode cair no catch de protecao
// ("Frame ignorado" / "Evento de batalha ignorado") nem escapar como excecao: foi assim que
// `ballUses` virou 0 e derrubou o processo principal ("Cannot create property '4' on number '0'").
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setSecretKeyProvider } from '../src/headless/secret-store.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

setSecretKeyProvider(() => Buffer.alloc(32, 7));

const SRC = readFileSync(new URL('../src/headless/gui-server.mjs', import.meta.url), 'utf8');
const uniq = (re) => [...new Set([...SRC.matchAll(re)].map((x) => x[1]))];
const BAD = [null, 0, -1, 'x', true, [], [null], {}, NaN];

test('fuzz: frames e eventos de batalha com campos de tipo errado nao quebram o motor', async () => {
    const types = uniq(/m\.t === '([a-zA-Z_]+)'/g);
    const kinds = uniq(/kind === '([a-zA-Z_]+)'/g);
    const mFields = uniq(/\bm\.([a-zA-Z_]\w*)/g).filter((f) => f !== 't');
    const eFields = uniq(/\be\.([a-zA-Z_]\w*)/g);
    // Se a extracao quebrar (codigo reescrito), o teste falha em vez de passar sem testar nada.
    assert.ok(types.length >= 15 && kinds.length >= 15 && mFields.length >= 30 && eFields.length >= 20,
        `extracao fraca: ${types.length} tipos, ${kinds.length} eventos, ${mFields.length}/${eFields.length} campos`);

    const dir = mkdtempSync(join(tmpdir(), 'pokebot-fuzz-'));
    const controller = createHeadlessController({
        cwd: dir,
        configPath: join(dir, 'headless-config.json'),
        disableBrowserProfileSync: true,
        fetch: async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' }),
        resolveSession: () => ({
            nick: 'Fuzz', token: 'tok-fuzz', provedor: 'google', dispositivo: 'uuid-fuzz', prefs: {},
            payload: { nick: 'Fuzz', contaId: 77, provedor: 'google', exp: Date.now() + 3_600_000 },
            source: 'mock', cachePath: join(dir, 'sess.json'),
        }),
    });
    const failures = new Map();
    try {
        const bridge = controller.attachExternalBridge({ isReady: () => true, send: () => true, close: () => {} }, { waitForWelcome: true });
        bridge.onFrame(JSON.stringify({
            t: 'welcome',
            hunts: [{ slug: 'h1', nome: 'Hunt', nivel: 1, especies: [{ pokeId: 1, nome: 'E', pontos: 5 }] }],
            catalogoBolas: [{ id: 1, nome: 'Poke Ball', priceGold: 5 }],
            estado: {
                cheio: true, nick: 'Fuzz', level: 90, gold: 1e6, huntSlug: 'h1', activeId: 1000, balls: { 1: 50 }, items: { 200: 3 },
                pokemons: Array.from({ length: 8 }, (_, i) => ({ id: 1000 + i, speciesId: i + 1, nome: `P${i}`, level: 50, hp: 400, maxHp: 800, ivs: {}, local: i < 6 ? 'equipe' : 'depot' })),
            },
        }));
        let logLen = 0;
        const send = (obj, label) => {
            try {
                bridge.onFrame(JSON.stringify(obj));
            } catch (err) {
                failures.set(`lancou: ${err?.message}`, label);
            }
            const logs = controller.getSnapshot({ lite: true }).logs || [];
            for (const l of logs.slice(Math.max(0, logs.length - 3))) {
                const txt = String(l?.text || '');
                if (/ignorado/.test(txt) && !failures.has(txt)) failures.set(txt, label);
            }
            logLen = logs.length;
        };
        for (const t of types) {
            for (const f of mFields) for (const v of BAD) send({ t, [f]: v }, `${t}.${f}=${JSON.stringify(v)}`);
        }
        for (const k of kinds) {
            for (const f of eFields) for (const v of BAD) send({ t: 'batalha', ev: [{ k, [f]: v }] }, `batalha/${k}.${f}=${JSON.stringify(v)}`);
        }
        for (const v of BAD) send({ t: 'batalha', ev: v }, `batalha.ev=${JSON.stringify(v)}`);
        assert.ok(logLen > 0, 'o motor deveria ter registrado algo no log');
    } finally {
        await controller.stop?.();
        rmSync(dir, { recursive: true, force: true });
    }
    const report = [...failures].map(([msg, label]) => `${msg}  <-  ${label}`).join('\n');
    assert.equal(failures.size, 0, `frames que cairam no catch:\n${report}`);
});
