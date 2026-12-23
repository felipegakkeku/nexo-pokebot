// Troca de conta no mesmo slot e conta pausada: nada da conta anterior pode sobrar no motor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function withController(options, run) {
    const dir = mkdtempSync(join(tmpdir(), 'pokebot-switch-'));
    const controller = createHeadlessController({
        cwd: dir,
        token: 'tok-teste',
        nick: 'ContaA',
        disableHeadlessHuntGuide: true,
        disableAdvisor: true,
        fetch: async () => { throw new Error('sem rede no teste'); },
        wsFactory: () => { throw new Error('nao esperado'); },
        ...options,
    });
    const frames = [];
    try {
        const hooks = controller.attachExternalBridge(
            { send: (f) => { frames.push(f); return true; }, close: () => {}, isReady: () => true },
            { waitForWelcome: true },
        );
        const frame = (m) => hooks.onFrame(JSON.stringify(m));
        await run({ controller, frame, frames });
    } finally {
        controller.stop();
        rmSync(dir, { recursive: true, force: true });
    }
}

const welcome = (nick, extra = {}) => ({ t: 'welcome', estado: { cheio: true, nick, level: 20, gold: 0, pokemons: [], items: {}, ...extra } });

test('troca de conta: consulta de voto da conta anterior nao e reaproveitada nem grava na nova', async () => {
    const pending = [];
    const voteFetch = () => new Promise((resolve) => {
        pending.push((votos) => resolve({
            ok: true,
            status: 200,
            json: async () => ({ ativo: true, esperaMs: 3_600_000, votos, url: 'https://idlehub.io/vote/x' }),
        }));
    });
    await withController({ voteFetch }, async ({ controller, frame }) => {
        frame(welcome('ContaA'));
        await wait(0);
        assert.equal(pending.length, 1);
        frame(welcome('ContaB'));
        await wait(0);
        assert.equal(pending.length, 2, 'a conta nova precisa da propria consulta');
        pending[1](7);
        await wait(5);
        pending[0](99);
        await wait(5);
        assert.equal(controller.getSnapshot({ includeHunts: false }).vote.votos, 7);
    });
});

test('troca de conta: a espera da Exp. Share do treinador anterior nao vale para a nova', async () => {
    await withController({}, async ({ controller, frame }) => {
        controller.updateConfig({ trainerEnabled: true, trainerUseExpShare: true, trainerUseHouses: false, trainerUseTeamSlots: false, trainerQueue: [{ pokemonId: 2, targetLevel: 200 }] });
        frame(welcome('ContaA', {
            activeId: 1,
            items: { 70050: 1 },
            pokemons: [
                { id: 1, speciesId: 6, nome: 'Charizard', level: 20, slot: 0, hp: 100, maxHp: 100 },
                { id: 2, speciesId: 1, nome: 'Bulbasaur', level: 5, slot: 1, hp: 100, maxHp: 100 },
            ],
        }));
        await wait(20);
        const before = controller.getSnapshot({ includeHunts: false }).xpTrainer.expShareReadyAt;
        assert.ok(before > 0, 'cenario precisa equipar a Exp. Share');
        frame(welcome('ContaB'));
        await wait(20);
        assert.equal(controller.getSnapshot({ includeHunts: false }).xpTrainer.expShareReadyAt, null);
    });
});

test('conta pausada: o tick que drena os corpos do campo nao roda mais', async () => {
    await withController({}, async ({ controller, frame, frames }) => {
        controller.updateConfig({ restockEnabled: true, preyEnabled: false });
        frame(welcome('ContaA', {
            gold: 0,
            huntSlug: 'rota-1',
            activeId: 1,
            balls: { 1: 500, 2: 500, 3: 500, 4: 500 },
            pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 20, slot: 0, hp: 100, maxHp: 100 }],
        }));
        frame({ t: 'campo.init', slug: 'rota-1', ts: Date.now(), mobs: [] });
        frame({ t: 'campo', ts: Date.now(), mobs: [1, 2, 3].map((slot) => ({ s: slot, n: 'Pidgey', nv: 5, x: true, xr: 60_000 })) });
        await wait(20);
        assert.ok(frames.some((f) => f.t === 'ball.throw'), 'cenario precisa ter corpos para capturar');
        controller.pause();
        const at = controller.getSnapshot({ includeHunts: false }).restockActivity?.at ?? null;
        await wait(1_500);
        assert.equal(controller.getSnapshot({ includeHunts: false }).restockActivity?.at ?? null, at);
    });
});

test('CSV exportado: sai da memoria depois da entrega e marca a hora de cada exportacao', async () => {
    let now = Date.now();
    await withController({ nowFn: () => now }, async ({ controller, frame }) => {
        frame(welcome('ContaA'));
        const csv = () => controller.getSnapshot({ includeHunts: false }).gameIntel.lastCsvExport;
        frame({ t: 'csv', tipo: 'vendas', arquivo: 'vendas.csv', csv: 'a;b\n1;2' });
        const first = csv();
        assert.equal(first.content, 'a;b\n1;2');
        assert.ok(first.at > 0);
        now += 30_000;
        assert.equal(csv().content, 'a;b\n1;2');
        now += 120_000;
        assert.equal(csv().content, '');
        assert.equal(csv().filename, 'vendas.csv');
        frame({ t: 'csv', tipo: 'vendas', arquivo: 'vendas.csv', csv: 'a;b\n3;4' });
        assert.equal(csv().content, 'a;b\n3;4');
        assert.notEqual(csv().at, first.at, 'exportacao do mesmo tamanho precisa parecer nova para a janela');
    });
});
