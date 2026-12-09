// Resumo da captura nos Eventos recentes: P, IV, Q e N na escrita do painel Capturas do jogo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedRollParts } from '../src/headless/economy-advisor.mjs';
import { createHeadlessController } from '../src/headless/gui-server.mjs';

const ESP = { pokeId: 390, baseHp: 44, baseAtk: 58, baseDef: 44, baseSpAtk: 58, baseSpDef: 44, baseSpeed: 61 };

test('capturedRollParts: usa o que o jogo mandou, na ordem P, IV, Q, N', () => {
    const parts = capturedRollParts({ potencia: 2, iv: 129, qualidade: 1.483, nota: 2.538 });
    assert.deepEqual(parts, ['P2', 'IV 129', 'Q 1,483', 'N 2,538']);
});

test('capturedRollParts: soma os IVs quando só vêm separados', () => {
    const parts = capturedRollParts({ potencia: 1, ivs: { hp: 20, atk: 20, def: 20, spAtk: 20, spDef: 20, speed: 21 }, qualidade: 1.5, nota: 2.4 });
    assert.deepEqual(parts, ['P1', 'IV 121', 'Q 1,500', 'N 2,400']);
});

test('capturedRollParts: calcula a nota pela espécie quando o jogo não manda', () => {
    const parts = capturedRollParts({ potencia: 3, iv: 100, qualidade: 1.2 }, ESP, []);
    assert.equal(parts.length, 4);
    assert.match(parts[3], /^N \d+,\d{3}$/);
});

test('capturedRollParts: sem dados não inventa nada', () => {
    assert.deepEqual(capturedRollParts({ nome: 'Rattata', level: 5 }), []);
    assert.deepEqual(capturedRollParts(null), []);
    assert.deepEqual(capturedRollParts({ potencia: 4, qualidade: 1.82 }), ['P4', 'Q 1,820']);
});

test('Eventos recentes mostram a venda automática e o valor da captura correta', (t) => {
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        initialConfig: { liveEnabled: false },
    });
    t.after(() => controller.stop());
    const bridge = controller.attachExternalBridge({ isReady: () => true, send: () => true, close() {} });
    const pokemon = { speciesId: 390, nome: 'Chimchar', level: 20, potencia: 1, iv: 103 };
    bridge.onFrame(JSON.stringify({ t: 'batalha', ev: [
        { k: 'capturado', pokemon, vendidoAuto: 1250 },
        { k: 'capturado', pokemon: { ...pokemon, iv: 78 } },
    ] }));

    assert.deepEqual(controller.getSnapshot({ lite: true }).logs
        .filter((entry) => entry.kind === 'catch')
        .map((entry) => entry.text), [
        'Capturado: Chimchar (Nv 20) · Vendido por 1.250 gold · P1 · IV 103',
        'Capturado: Chimchar (Nv 20) · Não vendido · P1 · IV 78',
    ]);
});

test('collectionCatches detecta pokemon capturado enviado para a Colecao sem falso positivo no welcome ou movimentacao manual', (t) => {
    const controller = createHeadlessController({
        configPath: null,
        disableBrowserProfileSync: true,
        disableHeadlessHuntGuide: true,
        disableVotePolling: true,
        disableAdvisor: true,
        initialConfig: { liveEnabled: false },
    });
    t.after(() => controller.stop());
    const bridge = controller.attachExternalBridge({ isReady: () => true, send: () => true, close() {} });

    // Baseline no welcome com id 100 ja travado -> nao dispara
    bridge.onFrame(JSON.stringify({
        t: 'welcome',
        estado: { nick: 'Ash', huntSlug: 'kanto-1', automation: { pokemonTravado: [100] } },
    }));
    assert.deepEqual(controller.getSnapshot({ lite: true }).collectionCatches, []);

    // Mover pokemon antigo (id 999) manualmente para colecao -> nao veio de captura recente, nao dispara
    bridge.onFrame(JSON.stringify({
        t: 'estado',
        estado: { automation: { pokemonTravado: [100, 999] } },
    }));
    assert.deepEqual(controller.getSnapshot({ lite: true }).collectionCatches, []);

    // Captura normal id 501 + estado entrando em pokemonTravado -> registra 1x em collectionCatches e log reward
    bridge.onFrame(JSON.stringify({
        t: 'batalha',
        ev: [{ k: 'capturado', pokemon: { id: 501, speciesId: 390, nome: 'Chimchar', level: 25, potencia: 4, iv: 155, qualidade: 1.65 } }],
    }));
    bridge.onFrame(JSON.stringify({
        t: 'estado',
        estado: { automation: { pokemonTravado: [100, 999, 501] } },
    }));

    // Captura com flag direta naColecao: true (id 502)
    bridge.onFrame(JSON.stringify({
        t: 'batalha',
        ev: [{ k: 'capturado', naColecao: true, pokemon: { id: 502, speciesId: 390, nome: 'Chimchar', level: 26, potencia: 5, iv: 170 } }],
    }));

    const snap = controller.getSnapshot({ lite: true });
    assert.equal(snap.collectionCatches.length, 2);
    assert.equal(snap.collectionCatches[0].pokemonId, 502);
    assert.equal(snap.collectionCatches[1].pokemonId, 501);
    const colLogs = snap.logs.filter((l) => l.kind === 'reward' && l.text.startsWith('Coleção:'));
    assert.equal(colLogs.length, 2);
    assert.ok(colLogs[0].text.includes('Chimchar (Nv 25)'));
    assert.ok(colLogs[1].text.includes('Chimchar (Nv 26)'));
});

test('alerta collectionCatch conectado em main.mjs, hub-ui.js, renderer.html e renderer.js', () => {
    const mainSrc = readFileSync('src/electron/main.mjs', 'utf8');
    const hubSrc = readFileSync('src/electron/hub-ui.js', 'utf8');
    const htmlSrc = readFileSync('src/electron/renderer.html', 'utf8');
    const rendSrc = readFileSync('src/electron/renderer.js', 'utf8');
    assert.ok(mainSrc.includes("'collectionCatch'"));
    assert.ok(mainSrc.includes('collectionCatch: { enabled: true, toast: true, os: true, bell: true }'));
    assert.ok(hubSrc.includes('collectionCatch: { label:'));
    assert.ok(htmlSrc.includes('data-sound-event="collectionCatch"'));
    assert.ok(rendSrc.includes("event: 'collectionCatch'"));
});
