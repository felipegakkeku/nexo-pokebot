// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessHuntGuideEvaluator } from '../src/headless/hunt-guide.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

function makeFakeJwt(payload) {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${h}.${p}.sig`;
}

function createMockHuntExtension(dir) {
    const srcDir = join(dir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ name: 'Mock Hunt', version: '1.0.33' }));
    writeFileSync(join(srcDir, 'boot.js'), 'globalThis.__pokeidleHunt = { carregarJogo: async () => ({ mod: {}, especies: new Map() }) };');
    writeFileSync(join(srcDir, 'jogo-bundle.js'), '');
    writeFileSync(join(srcDir, 'game.js'), '');
    writeFileSync(join(srcDir, 'ritmo.js'), '');
    writeFileSync(join(srcDir, 'engine.js'), `
        globalThis.__pokeidleHunt.engine = {
            analisar(pk, ctx, opts) {
                const hasBike = Boolean(ctx?.eu?.bicicleta?.equipada && ctx?.eu?.bicicleta?.equipadaRar && Array.isArray(ctx?.consts?.bicicletas?.raridades));
                const bikeBonus = hasBike && ctx.eu.bicicleta.equipadaRar === 'lendaria' ? 2 : 1;
                const hasBalls = Number(ctx?.eu?.balls?.[4] || 0) > 0;
                const hasGuild = Number(ctx?.eu?.guildBonusPct || 0) > 0;
                const xpFast = 1000 * bikeBonus + (hasBalls ? 10 : 0) + (hasGuild ? 5 : 0);
                const xpSlow = 1400;
                return {
                    linhas: [
                        { slug: 'wormadam', nome: 'Wormadam', nivel: 2000, regiao: 'sinnoh', liberada: true, inviavel: false, xpPokemonH: xpFast, ouroH: 100, shinyH: 0.1 },
                        { slug: 'roserade', nome: 'Roserade', nivel: 3500, regiao: 'sinnoh', liberada: true, inviavel: false, xpPokemonH: xpSlow, ouroH: 90, shinyH: 0.08 },
                        { slug: 'gengar-kanto', nome: 'Gengar', nivel: 500, regiao: 'kanto', liberada: true, inviavel: false, xpPokemonH: 9999, ouroH: 50, shinyH: 0.2 },
                    ].sort((a, b) => b.xpPokemonH - a.xpPokemonH),
                };
            },
        };
    `);
}

test('hunt-guide: repassa bicicleta, welcome.bicicletas, balls, guildBonusPct e regiao (inline e worker)', async () => {
    const extDir = mkdtempSync(join(tmpdir(), 'pih-ext-'));
    try {
        createMockHuntExtension(extDir);
        const welcome = {
            hunts: [
                { slug: 'wormadam', nome: 'Wormadam', nivel: 2000, regiao: 'sinnoh' },
                { slug: 'roserade', nome: 'Roserade', nivel: 3500, regiao: 'sinnoh' },
                { slug: 'gengar-kanto', nome: 'Gengar', nivel: 500, regiao: 'kanto' },
            ],
            bicicletas: { raridades: [{ id: 'lendaria', rotulo: 'Lendária', velocidade: 2.5 }] },
        };
        const baseState = {
            nick: 'BikeTester',
            level: 5000,
            activeId: 7,
            balls: { 4: 50 },
            gold: 100_000,
            guildBonusPct: 12,
            outland: { tier: 2 },
            bicicleta: { equipada: 'b1', equipadaRar: 'lendaria' },
            pokemons: [{ id: 7, speciesId: 6, level: 2450, stats: { hp: 100, atk: 100, def: 100, spAtk: 100, spDef: 100, speed: 100 } }],
        };

        for (const useWorker of [false, true]) {
            const guide = createHeadlessHuntGuideEvaluator({ extensionDir: extDir, useWorker, ...(useWorker ? {} : { fetch: globalThis.fetch }) });
            try {
                const withBike = await guide.evaluate({ welcome, state: baseState, metric: 'xp', region: 'sinnoh' });
                assert.ok(withBike);
                assert.equal(withBike.slug, 'wormadam');
                assert.equal(withBike.value, 2015);
                assert.equal(withBike.source, 'headless');
                assert.deepEqual(withBike.extensionOptions, { selectedRegion: 'sinnoh', appliedRegion: 'sinnoh' });
                assert.equal(withBike.extensionOptions.signature, undefined);

                const withoutBike = await guide.evaluate({
                    welcome,
                    state: { ...baseState, bicicleta: { equipada: null, equipadaRar: null } },
                    metric: 'xp',
                    region: 'sinnoh',
                });
                assert.ok(withoutBike);
                assert.equal(withoutBike.slug, 'roserade');
                assert.equal(withoutBike.value, 1400);
            } finally {
                guide.dispose();
            }
        }
    } finally {
        rmSync(extDir, { recursive: true, force: true });
    }
});

test('gui-server: preserva source extension e selectedRegion ao transicionar de bridge para headless', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pih-transition-'));
    const tok = makeFakeJwt({ nick: 'HeadlessExt', exp: Date.now() + 3_600_000 });
    const sentWs = [];
    const evalCalls = [];
    const controller = createHeadlessController({
        cwd: dir,
        configPath: join(dir, '.pokebot-headless-config.json'),
        sessionFile: join(dir, '.pokebot-session.json'),
        disableBrowserProfileSync: true,
        huntGuideIntervalMs: 15,
        initialConfig: { huntGuideMode: 'auto', huntGuideSource: 'extension', huntGuideMetric: 'xp', liveEnabled: false, ensureNativeAutoHeal: false, restockEnabled: false },
        headlessHuntGuide: {
            isAvailable: () => true,
            evaluate: async (args) => {
                evalCalls.push(args);
                return {
                    slug: 'wormadam',
                    name: 'Wormadam',
                    level: 2000,
                    region: args.region || 'sinnoh',
                    pokemonId: 7,
                    pokemonLevel: 2450,
                    value: 1_720_000_000,
                    unsafe: false,
                    source: 'headless',
                    extensionOptions: { selectedRegion: args.region || '', appliedRegion: args.region || '' },
                };
            },
        },
        resolveSession: () => ({
            nick: 'HeadlessExt',
            token: tok,
            provedor: 'google',
            dispositivo: 'uuid-ext',
            prefs: {},
            payload: { nick: 'HeadlessExt', exp: Date.now() + 3_600_000 },
            source: 'mock',
            cachePath: join(dir, '.pokebot-session.json'),
        }),
        wsFactory: () => {
            const ws = {
                readyState: 1,
                send(raw) { sentWs.push(JSON.parse(raw)); },
                close() { this.readyState = 3; },
            };
            queueMicrotask(() => {
                ws.onopen?.();
                ws.onmessage?.({
                    data: JSON.stringify({
                        t: 'welcome',
                        hunts: [
                            { slug: 'wormadam', nome: 'Wormadam', nivel: 2000, regiao: 'sinnoh' },
                            { slug: 'roserade', nome: 'Roserade', nivel: 3500, regiao: 'sinnoh' },
                        ],
                        estado: {
                            cheio: true,
                            nick: 'HeadlessExt',
                            level: 5000,
                            activeId: 7,
                            huntSlug: 'roserade',
                            bicicleta: { equipada: 'b1', equipadaRar: 'lendaria' },
                            pokemons: [{ id: 7, level: 2450, stats: { hp: 100 } }],
                        },
                    }),
                });
            });
            return ws;
        },
    });

    try {
        const extHooks = controller.attachExternalBridge({
            isReady: () => true,
            send: () => true,
            readHuntGuide: async () => ({
                slug: 'wormadam',
                name: 'Wormadam',
                level: 2000,
                region: 'sinnoh',
                pokemonId: 7,
                pokemonLevel: 2450,
                value: 1_720_000_000,
                unsafe: false,
                extensionOptions: {
                    signature: '{"regiao":"sinnoh"}',
                    selectedRegion: 'sinnoh',
                    appliedRegion: 'sinnoh',
                },
            }),
            close() {},
        });
        extHooks.onFrame(JSON.stringify({
            t: 'welcome',
            hunts: [
                { slug: 'wormadam', nome: 'Wormadam', nivel: 2000, regiao: 'sinnoh' },
                { slug: 'roserade', nome: 'Roserade', nivel: 3500, regiao: 'sinnoh' },
            ],
            estado: {
                cheio: true,
                nick: 'HeadlessExt',
                level: 5000,
                activeId: 7,
                huntSlug: 'wormadam',
                pokemons: [{ id: 7, level: 2450, stats: { hp: 100 } }],
            },
        }));

        for (let i = 0; i < 40 && controller.getSnapshot().huntGuide?.source !== 'extension'; i++) {
            await new Promise((r) => setTimeout(r, 15));
        }
        assert.equal(controller.getSnapshot().huntGuide?.selectedRegion, 'sinnoh');

        extHooks.onDetach();
        assert.equal(controller.start(), true);

        for (let i = 0; i < 60 && !sentWs.some((f) => f.t === 'hunt.select' && f.slug === 'wormadam'); i++) {
            await new Promise((r) => setTimeout(r, 15));
        }
        assert.ok(evalCalls.some((c) => c.region === 'sinnoh'), 'headless deve receber selectedRegion aprendida no bridge');
        assert.equal(controller.getSnapshot().huntGuide?.source, 'extension');
        assert.ok(sentWs.some((f) => f.t === 'hunt.select' && f.slug === 'wormadam'), 'deve enviar hunt.select no headless sem cancelar');
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
});
