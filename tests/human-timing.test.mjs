// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Testes completos do motor de ritmo humano nos modulos puros (com PRNG deterministico e relogio falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
    createHumanPace,
    humanRange,
    humanSpread,
    sampleHumanUnit,
    screenGroupOf,
} from '../src/headless/human-timing.mjs';
import {
    ACCOUNT_GAP_JITTER_MS,
    ACCOUNT_GAP_MS,
    createActionPace,
} from '../src/headless/action-pace.mjs';
import { createAuctionMonitor } from '../src/headless/auction.mjs';
import { evaluateAutoBoss } from '../src/headless/boss-auto.mjs';
import {
    applyGymMessage,
    createGymAuto,
    evaluateGymAuto,
} from '../src/headless/gym-auto.mjs';
import {
    TORRE_TOKEN_ID,
    evaluateAutoTowerEntry,
    evaluateTowerTeamSwap,
} from '../src/headless/tower-engine.mjs';
import {
    applyPvpMessage,
    createFieldTracker,
    evaluateAutoOutlandTier,
    evaluateAutoPokedexEvolve,
    evaluateAutoSafariSmart,
    evaluateHeadlessTick,
    evaluatePvpKeepAlive,
    evaluatePvpQueue,
    evaluateSeasonalTeamSwap,
    evaluateShinyBuffHunt,
    evaluateTeamAutoManage,
} from '../src/headless/protocol-engine.mjs';
import {
    HOUSE_SWAP_COOLDOWN_MS,
    TRAINER_EVOLVE_COOLDOWN_MS,
    XP_SHARE_HELD_COOLDOWN_MS,
    buildSniperPokemonQueries,
    evaluateAutoPvpTeam,
    evaluateTrainerAutoEvolve,
    evaluateTrainerPlan,
    evaluateTrainerTeamRotation,
} from '../src/headless/trainer-sniper.mjs';

/** PRNG deterministico (Mulberry32) para testes reproduziveis sem flakiness. */
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Relogio falso com fila de timers para testar agendamentos sem sleep real. */
function makeFakeClock(start = 1_800_000_000_000) {
    let now = start;
    let nextId = 1;
    const timers = new Map();
    const scheduled = [];

    const setTimer = (fn, ms) => {
        const delay = Math.max(0, Number(ms) || 0);
        const id = nextId++;
        const entry = { id, fn, at: now + delay, delay, unref() {} };
        timers.set(id, entry);
        scheduled.push({ id, delay, at: entry.at });
        return entry;
    };
    const clearTimer = (handle) => {
        if (!handle) return;
        const id = typeof handle === 'object' ? handle.id : handle;
        timers.delete(id);
    };
    const advance = (ms) => {
        const target = now + ms;
        for (;;) {
            let earliest = null;
            for (const entry of timers.values()) {
                if (entry.at <= target && (!earliest || entry.at < earliest.at || (entry.at === earliest.at && entry.id < earliest.id))) {
                    earliest = entry;
                }
            }
            if (!earliest) break;
            timers.delete(earliest.id);
            now = Math.max(now, earliest.at);
            earliest.fn();
        }
        now = target;
    };

    return {
        now: () => now,
        setTimer,
        clearTimer,
        advance,
        pendingCount: () => timers.size,
        scheduled,
    };
}

test('human-timing: distribuicao tem variancia real, respeita pisos/tetos e gera deriva distinta entre contas', () => {
    const rand = mulberry32(101);
    const units = Array.from({ length: 400 }, () => sampleHumanUnit(rand));
    assert.ok(units.every((u) => u >= 0 && u <= 1));
    assert.ok(new Set(units.map((u) => u.toFixed(3))).size > 100);
    const mean = units.reduce((a, b) => a + b, 0) / units.length;
    assert.ok(mean > 0.25 && mean < 0.72, `media inesperada: ${mean}`);

    const ranged = Array.from({ length: 300 }, () => humanRange(1_000, 3_000, {
        rand,
        tempo: 1.3,
        floorMs: 1_200,
        ceilingMs: 3_200,
    }));
    assert.ok(ranged.every((v) => v >= 1_200 && v <= 3_200));
    assert.ok(new Set(ranged).size > 80);

    const spreaded = Array.from({ length: 300 }, () => humanSpread(10_000, {
        minFactor: 0.85,
        maxFactor: 1.4,
        floorMs: 9_000,
        ceilingMs: 18_000,
        pauseChance: 0.12,
        pauseMaxFactor: 1.9,
        rand,
        tempo: 1.1,
    }));
    assert.ok(spreaded.every((v) => v >= 9_000 && v <= 18_000));
    assert.ok(new Set(spreaded).size > 80);

    // Deriva de tempo por conta: contas diferentes caminham com ritmos proprios e derivam no tempo
    let nowA = 1_000_000;
    let nowB = 1_000_000;
    const paceA = createHumanPace({ enabled: true, rand: mulberry32(7), now: () => nowA });
    const paceB = createHumanPace({ enabled: true, rand: mulberry32(999), now: () => nowB });
    const t0A = paceA.tempo();
    const t0B = paceB.tempo();
    assert.notEqual(t0A, t0B);

    const drifted = new Set([t0A.toFixed(4)]);
    for (let i = 0; i < 12; i += 1) {
        nowA += 100_000;
        const val = paceA.tempo();
        assert.ok(val >= 0.86 && val <= 1.34);
        drifted.add(val.toFixed(4));
    }
    assert.ok(drifted.size >= 5, 'tempo deve derivar ao longo da sessao');

    // Em NODE_TEST_CONTEXT o padrao e desligado, preservando determinismo
    const defaultPace = createHumanPace();
    assert.equal(defaultPace.enabled, false);
    assert.equal(defaultPace.cooldown(5_000), 5_000);
    assert.equal(defaultPace.centerReadyPause(), 0);
    assert.equal(defaultPace.gymStepDelay(), 0);
    assert.equal(screenGroupOf('ginasio.painel'), 'gym');
    assert.equal(screenGroupOf('leilao.lance'), 'market');
});

test('action-pace: com gapJitterMs > 0, contas 1..4 saem sempre >= 5000ms e com intervalos variados', () => {
    const clock = makeFakeClock();
    const pace = createActionPace({
        gapMs: ACCOUNT_GAP_MS,
        gapJitterMs: ACCOUNT_GAP_JITTER_MS,
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        rand: mulberry32(42),
    });

    const times = [];
    const accounts = ['c1', 'c2', 'c3', 'c4', 'c1', 'c2', 'c3', 'c4'];
    accounts.forEach((acc, idx) => {
        pace.request({
            account: acc,
            key: `k${idx}`,
            run: () => {
                times.push({ acc, at: clock.now() });
                return true;
            },
        });
    });

    clock.advance(120_000);
    assert.equal(times.length, accounts.length);

    const gaps = [];
    for (let i = 1; i < times.length; i += 1) {
        const diff = times[i].at - times[i - 1].at;
        gaps.push(diff);
        assert.ok(diff >= ACCOUNT_GAP_MS, `intervalo abaixo do piso: ${diff}ms`);
        assert.ok(diff <= ACCOUNT_GAP_MS + ACCOUNT_GAP_JITTER_MS, `intervalo acima do teto: ${diff}ms`);
    }
    assert.ok(new Set(gaps).size >= 4, `intervalos devem variar: ${gaps.join(', ')}`);
});

test('auction: com humanPace ativo, polling varia e acelera no minuto final; lance aguarda delay humano e cancela em stop/interrupt', () => {
    const clock = makeFakeClock(1_800_000_000_000);
    const holder = { nick: 'Ash', orbs: 1_000 };
    const frames = [];
    const pace = createHumanPace({ enabled: true, rand: mulberry32(123), now: clock.now });
    const endsAt = clock.now() + 5 * 60_000;
    const lot = { id: 7, fechaEm: endsAt, ficha: { nome: 'Mewtwo' }, minimo: 100, souLider: false };

    const auction = createAuctionMonitor({
        send: (f) => { frames.push({ ...f, at: clock.now() }); return true; },
        account: () => holder,
        now: clock.now,
        log() {},
        humanPace: pace,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
    });

    auction.onMarket({ aba: 'leilao', linhas: [lot] });
    assert.equal(auction.arm({ id: 7, cap: 300 }), true);
    assert.equal(frames.filter((f) => f.t === 'leilao.lote').length, 1);

    // Sem resposta, deixa o polling rodar varias vezes longe do minuto final
    const farDelays = [];
    for (let i = 0; i < 6; i += 1) {
        const lastDelay = clock.scheduled.at(-1).delay;
        farDelays.push(lastDelay);
        clock.advance(lastDelay);
    }
    assert.ok(farDelays.every((d) => d >= 12_000), `polling normal abaixo do piso: ${farDelays}`);
    assert.ok(new Set(farDelays).size >= 3, `polling normal nao variou: ${farDelays}`);

    // Entra no minuto final: polling acelera
    const jumpToLastMin = Math.max(0, (endsAt - 45_000) - clock.now());
    clock.advance(jumpToLastMin);
    const nearDelays = [];
    for (let i = 0; i < 3; i += 1) {
        const lastDelay = clock.scheduled.at(-1).delay;
        nearDelays.push(lastDelay);
        clock.advance(lastDelay);
    }
    assert.ok(nearDelays.every((d) => d >= 5_000 && d <= 15_000), `polling minuto final fora da faixa: ${nearDelays}`);

    // Recebe cotacao: lance NAO sai no mesmo ms, aguarda delay humano e sai depois
    const bidsBefore = frames.filter((f) => f.t === 'leilao.lance').length;
    auction.onMarket({ aba: 'leilaoLote', lote: { ...lot, minimo: 150, souLider: false } });
    assert.equal(frames.filter((f) => f.t === 'leilao.lance').length, bidsBefore, 'lance deve aguardar delay humano');
    clock.advance(400);
    assert.equal(frames.filter((f) => f.t === 'leilao.lance').length, bidsBefore);
    clock.advance(4_000);
    const bidsAfter = frames.filter((f) => f.t === 'leilao.lance');
    assert.equal(bidsAfter.length, bidsBefore + 1);
    assert.equal(bidsAfter.at(-1).valor, 150);

    // Confirma lance, dispara nova cotacao e interrompe antes do bidTimer disparar: cancela limpo
    auction.onEvent('leilaoLance', { id: 7, valor: 150 });
    auction.tick();
    auction.onMarket({ aba: 'leilaoLote', lote: { ...lot, minimo: 180, souLider: false } });
    assert.ok(clock.pendingCount() >= 2, 'poll + bidTimer ativos');
    auction.interrupt('queda de conexao');
    assert.equal(clock.pendingCount(), 0, 'interrupt deve limpar poll e bidTimer');
    clock.advance(10_000);
    assert.equal(frames.filter((f) => f.t === 'leilao.lance').length, bidsBefore + 1);

    // Testa tambem stop() limpando bidTimer (com prazo folgado para garantir bidDelay > 0)
    const lot2 = { id: 8, fechaEm: clock.now() + 120_000, ficha: { nome: 'Rayquaza' }, minimo: 190, souLider: false };
    auction.onMarket({ aba: 'leilao', linhas: [lot2] });
    assert.equal(auction.arm({ id: 8, cap: 300 }), true);
    auction.onMarket({ aba: 'leilaoLote', lote: lot2 });
    assert.ok(clock.pendingCount() >= 2, 'poll + bidTimer ativos antes de stop');
    auction.stop();
    assert.equal(clock.pendingCount(), 0, 'stop deve limpar poll e bidTimer');
    clock.advance(10_000);
    assert.equal(frames.filter((f) => f.t === 'leilao.lance').length, bidsBefore + 1);
});

test('boss-auto: pausa natural pos-cura no Centro e intervalo entre lutas >= 11s e variado', () => {
    const start = Date.UTC(2026, 10, 17, 12);
    let now = start;
    const pace = createHumanPace({ enabled: true, rand: mulberry32(55), now: () => now });
    const team = [0, 1, 2, 3, 4, 5].map((slot) => ({ id: slot + 1, speciesId: 1, level: 700, slot, hp: 100, maxHp: 100 }));
    const bossRotation = {
        dayKey: '2026-11-17',
        regions: [{
            region: 'johto',
            nivelMin: 650,
            bosses: [{ key: 'entei', prize: 'mega', posicao: 1, minNivelTreinador: 650, teamLevel: 650, equipeIdeal: 6, entrada: { itemId: 70000, qtd: 1 } }],
        }],
    };
    const baseState = {
        level: 700,
        noCentro: true,
        centroLivreEm: 0,
        items: { 70000: 30 },
        boss: { vitorias: {} },
        pokemons: team,
    };
    const config = { autoBossEnabled: true, autoBossReserveTokens: 2, autoBossPrize: 'mega' };
    const tracker = {};

    // Primeira entrada no Centro: aguarda centerReadyPause antes de mandar boss.entrar
    const firstTry = evaluateAutoBoss(baseState, { bossRotation, config, tracker, nowMs: now, humanPace: pace });
    assert.deepEqual(firstTry, [], 'deve pausar ao ficar pronto no Centro');
    assert.ok(tracker.bossPendingEntry?.readyPauseMs >= 1_050);
    now += tracker.bossPendingEntry.readyPauseMs - 10;
    assert.deepEqual(evaluateAutoBoss(baseState, { bossRotation, config, tracker, nowMs: now, humanPace: pace }), []);
    now += 10;
    const enter1 = evaluateAutoBoss(baseState, { bossRotation, config, tracker, nowMs: now, humanPace: pace });
    assert.deepEqual(enter1, [{ t: 'boss.entrar', key: 'entei' }]);

    // Coleta varios intervalos entre lutas consecutivas: todos >= 11s e variados
    const waits = [];
    for (let i = 0; i < 6; i += 1) {
        // Entrou na arena
        now += 1_000;
        evaluateAutoBoss({ ...baseState, noCentro: false, boss: { arena: { slot: 0 }, vitorias: { entei: i } } }, {
            bossRotation, config, tracker, nowMs: now, humanPace: pace,
        });
        // Luta termina com vitoria
        now += 20_000;
        tracker.bossWonAt = now;
        const endAt = now;
        const post = evaluateAutoBoss({ ...baseState, boss: { arena: null, vitorias: { entei: i + 1 } } }, {
            bossRotation, config, tracker, nowMs: now, humanPace: pace,
        });
        assert.deepEqual(post, []);
        const waitMs = tracker.bossFight?.waitMs;
        assert.ok(waitMs >= 11_000, `waitMs abaixo de 11s: ${waitMs}`);
        waits.push(waitMs);

        // Antes de waitMs, nao desafia
        now = endAt + waitMs - 100;
        assert.deepEqual(evaluateAutoBoss({ ...baseState, boss: { arena: null, vitorias: { entei: i + 1 } } }, {
            bossRotation, config, tracker, nowMs: now, humanPace: pace,
        }), []);

        // Passado waitMs + pausa no Centro, desafia de novo
        now = endAt + waitMs;
        evaluateAutoBoss({ ...baseState, boss: { arena: null, vitorias: { entei: i + 1 } } }, {
            bossRotation, config, tracker, nowMs: now, humanPace: pace,
        });
        now += (tracker.bossPendingEntry?.readyPauseMs || 0) + 10;
        const nextEnter = evaluateAutoBoss({ ...baseState, boss: { arena: null, vitorias: { entei: i + 1 } } }, {
            bossRotation, config, tracker, nowMs: now, humanPace: pace,
        });
        assert.deepEqual(nextEnter, [{ t: 'boss.entrar', key: 'entei' }]);
    }
    assert.ok(new Set(waits).size >= 4, `intervalos entre lutas devem variar: ${waits.join(', ')}`);
});

test('gym-auto: pausa de leitura entre info -> painel -> desafiar e intervalos variaveis', () => {
    let now = Date.parse('2026-12-08T15:00:00Z');
    const pace = createHumanPace({ enabled: true, rand: mulberry32(77), now: () => now });
    const gym = createGymAuto();
    const state = { level: 300, pokemons: [{ id: 1 }, { id: 2 }] };
    const config = { autoGymChallenge: true };
    const info = {
        podeRegistrar: true,
        nivelMin: 150,
        ginasios: [
            { tipo: 'FIRE', lider: { playerId: 9, nick: 'Rival', poder: 1000 }, souLider: false, meuTime: { pokemonIds: [1, 2], poder: 1500 } },
        ],
    };

    const s1 = evaluateGymAuto(gym, { config, state, nowMs: now, humanPace: pace });
    assert.deepEqual(s1.actions, [{ t: 'ginasio.info' }]);
    const firstNextInfoGap = gym.nextInfoAt - now;
    assert.ok(firstNextInfoGap >= 24 * 60_000 && firstNextInfoGap <= 45 * 60_000, `nextInfoAt fora da faixa: ${firstNextInfoGap}`);
    assert.notEqual(firstNextInfoGap, 30 * 60_000);

    // Info chega: nao abre painel no mesmo ms
    now += 100;
    applyGymMessage(gym, { t: 'ginasio', info }, now);
    const s2 = evaluateGymAuto(gym, { config, state, nowMs: now + 200, humanPace: pace });
    assert.deepEqual(s2.actions, [], 'deve ler a lista antes de abrir o painel');
    assert.ok(gym.infoReadDelayMs >= 1_500);

    // Passada a pausa de leitura da lista, abre o painel
    now += gym.infoReadDelayMs + 10;
    const s3 = evaluateGymAuto(gym, { config, state, nowMs: now, humanPace: pace });
    assert.deepEqual(s3.actions, [{ t: 'ginasio.painel', tipo: 'FIRE' }]);

    // Painel chega: nao desafia no mesmo ms
    now += 100;
    applyGymMessage(gym, { t: 'ginasio', painel: { tipo: 'FIRE', desafioCooldownMs: 0 } }, now);
    const s4 = evaluateGymAuto(gym, { config, state, nowMs: now + 200, humanPace: pace });
    assert.deepEqual(s4.actions, [], 'deve ler o painel antes de desafiar');
    assert.ok(gym.panel.readDelayMs >= 1_500);

    // Passada a pausa de leitura do painel, desafia e agenda proximo intervalo variavel
    now += gym.panel.readDelayMs + 10;
    const s5 = evaluateGymAuto(gym, { config, state, nowMs: now, humanPace: pace });
    assert.deepEqual(s5.actions, [{ t: 'ginasio.desafiar', tipo: 'FIRE' }]);
    const postChallengeGap = gym.nextInfoAt - now;
    assert.ok(postChallengeGap >= 8 * 60_000, `NEXT_GYM_MS abaixo do piso: ${postChallengeGap}`);
    assert.notEqual(postChallengeGap, 10 * 60_000);
});

test('tower-engine: entrada automatica pausa no Centro, entrada manual sai imediata e troca de time varia', () => {
    let now = Date.parse('2026-12-02T15:00:00Z');
    const pace = createHumanPace({ enabled: true, rand: mulberry32(88), now: () => now });
    const towerInfo = { ligada: true, usadaHoje: false, ativa: false, tokens: 10, rotacao: 1 };
    const stateHunt = {
        level: 2500,
        huntSlug: 'kanto-1',
        noCentro: false,
        items: { [TORRE_TOKEN_ID]: 10 },
        pokemons: [{ id: 1, slot: 0, level: 2500, hp: 1000, maxHp: 1000 }],
    };

    // Entrada automatica: vai ao Centro, depois pausa centerReadyPause antes de torre.entrar
    const autoTracker = {};
    const step1 = evaluateAutoTowerEntry(stateHunt, {
        towerInfo, config: { autoTowerEnabled: true, autoTowerTarget: 20 }, tracker: autoTracker, nowMs: now, humanPace: pace,
    });
    assert.deepEqual(step1, [{ t: 'centro.ir' }]);
    assert.ok(autoTracker.nextAutoTowerTryAt > now + 60_000);

    now += 2_000;
    const centerState = { ...stateHunt, noCentro: true, centroLivreEm: 0 };
    const step2Wait = evaluateAutoTowerEntry(centerState, {
        towerInfo, config: { autoTowerEnabled: true, autoTowerTarget: 20 }, tracker: autoTracker, nowMs: now, humanPace: pace,
    });
    assert.deepEqual(step2Wait, [], 'entrada automatica deve pausar no Centro');
    const pauseMs = autoTracker.towerPendingEntry.readyPauseMs;
    assert.ok(pauseMs >= 1_050);

    now += pauseMs;
    const step2Go = evaluateAutoTowerEntry(centerState, {
        towerInfo, config: { autoTowerEnabled: true, autoTowerTarget: 20 }, tracker: autoTracker, nowMs: now, humanPace: pace,
    });
    assert.deepEqual(step2Go, [{ t: 'torre.entrar', alvo: 20, auto: false }]);

    // Entrada MANUAL: sai imediatamente no Centro sem pausa artificial
    const manualTracker = { towerPendingEntry: { target: 20, manual: true, requestedAt: now } };
    const manualGo = evaluateAutoTowerEntry(centerState, {
        towerInfo, config: { autoTowerEnabled: false }, tracker: manualTracker, nowMs: now, humanPace: pace,
    });
    assert.deepEqual(manualGo, [{ t: 'torre.entrar', alvo: 20, auto: false }]);

    // Troca de time na Torre: rotina usa cooldown > 3s variado; ativo caido sai no piso de 3s sem atraso extra
    const swapTracker = {};
    const swapCooldowns = [];
    for (let i = 0; i < 5; i += 1) {
        now += 10_000;
        const lowState = {
            torre: { andar: 12, alvo: 20 },
            activeId: 1,
            pokemons: [
                { id: 1, slot: 0, hp: 180, maxHp: 1000, level: 1500 },
                { id: 2, slot: 1, hp: 900, maxHp: 1000, level: 1400 },
            ],
        };
        const res = evaluateTowerTeamSwap(lowState, { towerInfo, tracker: swapTracker, nowMs: now, humanPace: pace });
        assert.deepEqual(res, [{ t: 'team.active', pokemonId: 2 }]);
        const cd = swapTracker.nextTowerSwapAt - now;
        assert.ok(cd >= 3_240, `cooldown de troca de rotina muito curto: ${cd}`);
        swapCooldowns.push(cd);
    }
    assert.ok(new Set(swapCooldowns).size >= 3, `cooldowns devem variar: ${swapCooldowns.join(', ')}`);

    // Entre 3000ms e nextTowerSwapAt: rotina bloqueia, mas ativo caido troca imediatamente
    const lastSwap = swapTracker.lastTeamSwapAt;
    const betweenAt = lastSwap + 3_050;
    assert.ok(betweenAt < swapTracker.nextTowerSwapAt);
    const routineBlocked = evaluateTowerTeamSwap({
        torre: { andar: 12, alvo: 20 },
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, hp: 180, maxHp: 1000, level: 1500 },
            { id: 2, slot: 1, hp: 900, maxHp: 1000, level: 1400 },
        ],
    }, { towerInfo, tracker: swapTracker, nowMs: betweenAt, humanPace: pace });
    assert.deepEqual(routineBlocked, []);

    const downImmediate = evaluateTowerTeamSwap({
        torre: { andar: 12, alvo: 20 },
        activeId: 1,
        pokemons: [
            { id: 1, slot: 0, hp: 0, maxHp: 1000, level: 1500 },
            { id: 2, slot: 1, hp: 900, maxHp: 1000, level: 1400 },
        ],
    }, { towerInfo, tracker: swapTracker, nowMs: betweenAt, humanPace: pace });
    assert.deepEqual(downImmediate, [{ t: 'team.active', pokemonId: 2 }]);
});

test('protocol-engine: PvP pos-partida >= 20s variado, separacao centro.curar vs hunt.select e cooldowns variaveis', () => {
    let now = Date.UTC(2026, 11, 8, 15, 0, 0);
    const pace = createHumanPace({ enabled: true, rand: mulberry32(314), now: () => now });

    // 1) PvP pos-partida >= 20s e variado + retry variavel na fila
    const pvpWaits = [];
    for (let i = 0; i < 6; i += 1) {
        const pvp = { asked: true, na: true };
        applyPvpMessage(pvp, { partida: { venci: true, pontos: 1550, partidas: 10, delta: 12, oponente: 'Blue' } }, now, now, { humanPace: pace });
        const wait = pvp.waitUntil - now;
        assert.ok(wait >= 20_000, `espera pos-PvP abaixo do piso de 20s: ${wait}`);
        pvpWaits.push(wait);
        now += 60_000;
    }
    assert.ok(new Set(pvpWaits).size >= 4, `esperas pos-PvP devem variar: ${pvpWaits.join(', ')}`);

    const pvpQ = { asked: false };
    assert.deepEqual(evaluatePvpQueue(pvpQ, { pvpQueue: true }, now, { humanPace: pace }), [{ t: 'pvp.info', semLadder: 1, soCaixa: 1 }]);
    assert.ok(pvpQ.nextTryAt > now + 15_000);
    // Antes de nextTryAt nao entra na fila
    assert.deepEqual(evaluatePvpQueue(pvpQ, { pvpQueue: true }, now + 15_100, { humanPace: pace }), []);
    assert.deepEqual(evaluatePvpQueue(pvpQ, { pvpQueue: true }, pvpQ.nextTryAt, { humanPace: pace }), [{ t: 'pvp.fila.entrar' }]);

    // Keep-alive usa janelas de info variaveis
    const pvpKa = { rankAt: now, decayAt: now + 12 * 3_600_000 };
    evaluatePvpKeepAlive(pvpKa, { pvpKeepAlive: true, pvpKeepAliveHours: 6 }, now + 1000, now + 1000, { humanPace: pace });
    assert.ok(pvpKa.infoWindowMs >= 50 * 60_000 && pvpKa.infoWindowMs !== 60 * 60_000);

    // 2) Centro -> centro.curar separado de hunt.select com pausa natural
    const centerTracker = { lastHuntSlug: 'kanto-1' };
    const injuredCenter = {
        noCentro: true,
        centroLivreEm: 0,
        automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: false },
        pokemons: [{ id: 1, slot: 0, hp: 40, maxHp: 100 }],
    };
    const tickHeal = evaluateHeadlessTick({
        state: injuredCenter,
        config: { restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: true },
        tracker: centerTracker,
        nowMs: now,
        humanPace: pace,
    });
    assert.deepEqual(tickHeal.filter((a) => a.t === 'centro.curar' || a.t === 'hunt.select').map((a) => a.t), ['centro.curar'], 'nao deve mandar hunt.select no mesmo ms que centro.curar');
    assert.ok(centerTracker.centerReturnAfterAt > now + 1_000);
    assert.ok(centerTracker.nextHealAt > now + 5_000);

    // Equipe ja curou, mas ainda antes de centerReturnAfterAt -> aguarda
    const healedCenter = { ...injuredCenter, pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100 }] };
    const tickWait = evaluateHeadlessTick({
        state: healedCenter,
        config: { restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: true },
        tracker: centerTracker,
        nowMs: now + 500,
        humanPace: pace,
    });
    assert.deepEqual(tickWait.filter((a) => a.t === 'hunt.select'), []);

    // Passada a pausa natural, volta a hunt
    const tickReturn = evaluateHeadlessTick({
        state: healedCenter,
        config: { restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: true },
        tracker: centerTracker,
        nowMs: centerTracker.centerReturnAfterAt,
        humanPace: pace,
    });
    assert.deepEqual(tickReturn.filter((a) => a.t === 'hunt.select'), [{ t: 'hunt.select', slug: 'kanto-1' }]);

    // 3) Cooldowns variaveis: restock, prey, pass, incubator, shinyEgg, ball throw, evolve, outland, safari, shinyBuffHunt
    const field = createFieldTracker();
    field.applyCampoInit({
        ts: now,
        slug: 'kanto-1',
        mobs: [
            { s: 1, n: 'Pidgey', p: 16, nv: 5, x: true, xr: 25_000 },
            { s: 2, n: 'Rattata', p: 19, nv: 5, x: true, xr: 25_000 },
        ],
    }, now);
    const t = {};
    const richState = {
        level: 1500,
        gold: 5_000_000,
        huntSlug: 'outland-1',
        outland: { dentro: true, tier: 101 },
        noCentro: false,
        balls: { 1: 5 },
        items: { 200: 1, 205: 1, 70091: 1, 70017: 20, 70095: 12 },
        chocadeira: { total: 2, ovos: [] },
        passe: { ultimo: null, degrau: 0 },
        loja: { boosts: { shiny: now + 10 * 3_600_000 } },
        automation: { autoRevive: true, autoPotion: true, autoVoltarHunt: true, prey: { dia: '1999-01-01', cartelas: [null] } },
        // Quem evolui para a Pokédex é o de fora da equipe.
        pokemons: [{ id: 1, slot: 0, hp: 100, maxHp: 100, level: 100 }, { id: 3, slot: null, hp: 100, maxHp: 100, level: 50 }],
    };
    const tickAll = evaluateHeadlessTick({
        state: richState,
        field,
        catalog: { huntsBySlug: { 'outland-1': { area: 'outland', nivel: 500 } } },
        config: {
            caidosEnabled: true,
            restockEnabled: true,
            dailyPassEnabled: true,
            preyEnabled: true,
            incubatorEnabled: true,
            autoCraftShinyEgg: true,
            autoPokedexEvolve: true,
            autoOutlandTier: true,
            autoSafariSmart: true,
            ensureNativeAutoHeal: false,
        },
        tracker: t,
        nowMs: now,
        evolutionReadyList: [{ pokemonId: 3, alvoId: 2, ready: true, shiny: false }],
        humanPace: pace,
    });
    const types = new Set(tickAll.map((a) => a.t));
    assert.ok(types.has('ball.throw'));
    assert.ok(types.has('shop.buy'));
    assert.ok(types.has('passe.resgatar'));
    assert.ok(types.has('prey.roletar'));
    assert.ok(types.has('chocadeira.colocar'));
    assert.ok(types.has('ovoShiny.fabricar'));
    assert.ok(types.has('pokemon.evoluir'));
    assert.ok(types.has('outland.tier'));
    assert.equal(types.has('safari.entrar'), false, 'nao entra no Safari com captura pendente');

    assert.ok(t.nextBallThrowAt >= now + 820, `ball throw gap deve usar humanPace: ${t.nextBallThrowAt - now}`);
    assert.ok(t.nextRestockAt > now + 10_000);
    assert.ok(t.nextPassAttemptAt > now + 30_000);
    assert.ok(t.nextPreyActionAt > now + 15_000);
    assert.ok(t.nextIncubatorAt > now + 10_000);
    assert.ok(t.nextShinyEggCraftAt > now + 15_000);
    assert.ok(t.nextAutoEvolveAt > now + 10_000);
    assert.ok(t.nextOutlandTierAt > now + 30_000);

    // Segundo caido aguarda nextBallThrowAt (nao sai em 700ms cravados)
    const tickBallWait = evaluateHeadlessTick({
        state: richState,
        field,
        config: { caidosEnabled: true, restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, ensureNativeAutoHeal: false },
        tracker: t,
        nowMs: now + 750,
        humanPace: pace,
    });
    assert.deepEqual(tickBallWait.filter((a) => a.t === 'ball.throw'), []);

    // Sem caidos pendentes no campo, entra no Safari e grava nextAutoSafariAt > 300s
    const cleanField = createFieldTracker();
    cleanField.applyCampoInit({ ts: now, slug: 'outland-1', mobs: [] }, now);
    const tickSafari = evaluateHeadlessTick({
        state: richState,
        field: cleanField,
        catalog: { huntsBySlug: { 'outland-1': { area: 'outland', nivel: 500 } } },
        config: { caidosEnabled: false, restockEnabled: false, dailyPassEnabled: false, preyEnabled: false, incubatorEnabled: false, autoCraftShinyEgg: false, autoSafariSmart: true, ensureNativeAutoHeal: false },
        tracker: t,
        nowMs: now,
        humanPace: pace,
    });
    assert.ok(tickSafari.some((a) => a.t === 'safari.entrar'));
    assert.ok(t.nextAutoSafariAt > now + 300_000);

    // Chamada direta nas funcoes isoladas tambem respeita next*At
    assert.deepEqual(evaluateAutoPokedexEvolve(richState, [{ pokemonId: 3, alvoId: 2, ready: true }], { autoPokedexEvolve: true }, t, now + 10_100, { humanPace: pace }), []);
    assert.deepEqual(evaluateAutoOutlandTier(richState, { autoOutlandTier: true }, t, now + 30_100, {}, { humanPace: pace }), []);
    assert.deepEqual(evaluateAutoSafariSmart(richState, null, { autoSafariSmart: true }, t, now + 300_100, { humanPace: pace }), []);

    const sbTracker = {};
    const sbMove = evaluateShinyBuffHunt({
        state: { huntSlug: 'kanto-1', loja: { lure: true } },
        config: { shinyBuffHuntEnabled: true, shinyBuffHuntSlug: 'shiny-hunt' },
        tracker: sbTracker,
        nowMs: now,
        humanPace: pace,
    });
    assert.deepEqual(sbMove, { slug: 'shiny-hunt', phase: 'buff' });
    assert.ok(sbTracker.nextShinyBuffHuntAt > now + 20_000);

    // Team auto-manage: rotina aguarda pausa de percepcao (1.2-3.8s) e depois cooldown natural (3.5-8s); emergencia sai no piso de 3s
    const tmTracker = {};
    const capState = {
        level: 100,
        huntSlug: 'kanto-1',
        activeId: 1,
        items: { 200: 10, 205: 5 },
        automation: { autoPotion: true, autoRevive: true, potionIds: [200] },
        pokemons: [
            { id: 1, slot: 0, level: 105, hp: 100, maxHp: 100, tipos: ['FIRE'] },
            { id: 2, slot: 1, level: 80, hp: 100, maxHp: 100, tipos: ['WATER'] },
        ],
    };
    assert.deepEqual(evaluateTeamAutoManage(capState, {}, { autoTeamManage: true }, tmTracker, now, { humanPace: pace }), [], 'troca de rotina por teto de nivel nao sai em 0ms');
    assert.ok(tmTracker.routineTeamSwapPending?.readyAt >= now + 1_200, 'pausa de percepcao >= 1.2s');
    const routineReadyAt = tmTracker.routineTeamSwapPending.readyAt;
    assert.deepEqual(evaluateTeamAutoManage(capState, {}, { autoTeamManage: true }, tmTracker, routineReadyAt, { humanPace: pace }), [{ t: 'team.active', pokemonId: 2 }]);
    assert.ok(tmTracker.nextTeamSwapAt >= routineReadyAt + 3_500);
    assert.deepEqual(evaluateTeamAutoManage(capState, {}, { autoTeamManage: true }, tmTracker, routineReadyAt + 3_100, { humanPace: pace }), [], 'rotina respeita cooldown natural');
    const emergencyState = {
        ...capState,
        items: {},
        pokemons: [
            { id: 1, slot: 0, level: 80, hp: 10, maxHp: 100, tipos: ['FIRE'] },
            { id: 2, slot: 1, level: 80, hp: 100, maxHp: 100, tipos: ['WATER'] },
        ],
    };
    assert.deepEqual(evaluateTeamAutoManage(emergencyState, {}, { autoTeamManage: true }, tmTracker, routineReadyAt + 3_100, { humanPace: pace }), [{ t: 'team.active', pokemonId: 2 }], 'emergencia nao sofre lentidao alem dos 3s');

    // Sazonal tambem aguarda pausa de percepcao e usa cooldown natural
    const seaTracker = {};
    const seaState = {
        level: 200,
        huntSlug: 'kanto-1',
        activeId: 1,
        diaSazonal: { tipo: 'WATER' },
        pokemons: [
            { id: 1, slot: 0, level: 100, hp: 100, maxHp: 100, tipos: ['FIRE'] },
            { id: 2, slot: 1, level: 100, hp: 100, maxHp: 100, tipos: ['WATER'] },
        ],
    };
    assert.deepEqual(evaluateSeasonalTeamSwap(seaState, { huntsBySlug: { 'kanto-1': { area: 'mapa' } } }, { autoSeasonalSwap: true }, seaTracker, now, { humanPace: pace }), [], 'troca sazonal de rotina nao sai em 0ms');
    assert.ok(seaTracker.seasonalSwapPending?.readyAt >= now + 1_200, 'pausa de percepcao sazonal >= 1.2s');
    const seaReadyAt = seaTracker.seasonalSwapPending.readyAt;
    assert.deepEqual(evaluateSeasonalTeamSwap(seaState, { huntsBySlug: { 'kanto-1': { area: 'mapa' } } }, { autoSeasonalSwap: true }, seaTracker, seaReadyAt, { humanPace: pace }), [{ t: 'team.active', pokemonId: 2 }]);
    assert.ok(seaTracker.nextSeasonalSwapAt >= seaReadyAt + 3_500);
});

test('trainer-sniper: rotacao move 1 Pokemon por vez e separa cura do retorno; casas, Exp. Share, evolve, PvP e sniper variam', () => {
    let now = 2_000_000;
    const pace = createHumanPace({ enabled: true, rand: mulberry32(2026), now: () => now });

    // 1) Rotacao de equipe com 3 candidatos: move 1 por vez quando humanPace.enabled e separa centro.curar de hunt.select
    const rotTracker = { trainerTeamSwapPending: { returnHuntSlug: 'kanto-2', requestedAt: now } };
    const baseRotConfig = {
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerQueue: [
            { pokemonId: 2, targetLevel: 100 },
            { pokemonId: 3, targetLevel: 100 },
            { pokemonId: 4, targetLevel: 100 },
        ],
    };
    const makeCenterState = (slots) => ({
        noCentro: true,
        centroLivreEm: 0,
        activeId: 1,
        automation: { pokemonTravado: [2, 3, 4] },
        pokemons: [
            { id: 1, slot: 0, level: 500, hp: 100, maxHp: 100, nome: 'Carry' },
            { id: 2, slot: slots[2] ?? null, level: 10, hp: 100, maxHp: 100, nome: 'A' },
            { id: 3, slot: slots[3] ?? null, level: 10, hp: 100, maxHp: 100, nome: 'B' },
            { id: 4, slot: slots[4] ?? null, level: 10, hp: 100, maxHp: 100, nome: 'C' },
        ],
    });

    const add1 = evaluateTrainerTeamRotation({ state: makeCenterState({}), config: baseRotConfig, tracker: rotTracker, nowMs: now, humanPace: pace });
    assert.equal(add1.actions.length, 1, 'deve mover apenas 1 Pokemon por vez');
    assert.equal(add1.actions[0].t, 'team.move');
    assert.equal(add1.actions[0].pokemonId, 2);
    assert.ok(rotTracker.nextTeamMoveSentAt > now + 1_200);

    // Antes de nextTeamMoveSentAt, nao move o proximo
    const addWait = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1 }), config: baseRotConfig, tracker: rotTracker, nowMs: now + 1_250, humanPace: pace });
    assert.deepEqual(addWait.actions, []);

    now = rotTracker.nextTeamMoveSentAt;
    const add2 = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1 }), config: baseRotConfig, tracker: rotTracker, nowMs: now, humanPace: pace });
    assert.equal(add2.actions.length, 1);
    assert.equal(add2.actions[0].pokemonId, 3);

    now = rotTracker.nextTeamMoveSentAt;
    const add3 = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1, 3: 2 }), config: baseRotConfig, tracker: rotTracker, nowMs: now, humanPace: pace });
    assert.equal(add3.actions.length, 1);
    assert.equal(add3.actions[0].pokemonId, 4);

    // Todos escalados -> envia primeiro centro.curar (pending: true), depois pausa 1-2.5s, depois hunt.select
    now = rotTracker.nextTeamMoveSentAt;
    const finish1 = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1, 3: 2, 4: 3 }), config: baseRotConfig, tracker: rotTracker, nowMs: now, humanPace: pace });
    assert.deepEqual(finish1.actions, [{ t: 'centro.curar' }]);
    assert.equal(finish1.pending, true);
    const retAfter = rotTracker.trainerTeamSwapPending.returnAfterAt;
    assert.ok(retAfter >= now + 1_000 && retAfter <= now + 3_500);

    const finishMid = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1, 3: 2, 4: 3 }), config: baseRotConfig, tracker: rotTracker, nowMs: now + 500, humanPace: pace });
    assert.deepEqual(finishMid.actions, []);
    assert.equal(finishMid.pending, true);

    const finish2 = evaluateTrainerTeamRotation({ state: makeCenterState({ 2: 1, 3: 2, 4: 3 }), config: baseRotConfig, tracker: rotTracker, nowMs: retAfter, humanPace: pace });
    assert.deepEqual(finish2.actions, [{ t: 'hunt.select', slug: 'kanto-2' }]);
    assert.equal(finish2.pending, false);
    assert.ok(rotTracker.nextTeamRotationTripAt > retAfter + 10_000);

    // 2) Casas e Exp. Share: cooldowns variaveis acima do piso
    const planTracker = {};
    const planState = {
        activeId: 1,
        items: { 70050: 1 },
        automation: { pokemonTravado: [2, 3] },
        casa: { lista: [{ id: 10, rar: 'lendaria', emUso: true, postos: [null] }] },
        pokemons: [
            { id: 1, slot: 0, level: 500, nome: 'Carry' },
            { id: 2, slot: null, level: 20, nome: 'HouseMon' },
            { id: 3, slot: null, level: 20, nome: 'ShareMon' },
        ],
    };
    const planCfg = {
        trainerEnabled: true,
        trainerUseHouses: true,
        trainerUseExpShare: true,
        trainerQueue: [
            { pokemonId: 2, targetLevel: 100 },
            { pokemonId: 3, targetLevel: 100 },
        ],
    };
    const planRes = evaluateTrainerPlan({ state: planState, config: planCfg, tracker: planTracker, nowMs: now, humanPace: pace });
    assert.ok(planRes.actions.some((a) => a.t === 'xpshare.escolher'));
    assert.ok(planRes.actions.some((a) => a.t === 'xpshareheld.equipar'));
    assert.ok(planTracker.houseSlotNextAt['10:0'] > now + HOUSE_SWAP_COOLDOWN_MS);
    assert.ok(planTracker.nextExpShareAt > now + XP_SHARE_HELD_COOLDOWN_MS);

    // 3) Auto-evolve do treinador usa cooldown natural
    const evoTracker = {};
    const speciesIndex = new Map([
        [1, { pokeId: 1, name: 'Bulbasaur', evolvesToId: 2, evolvesAtLevel: 16 }],
        [2, { pokeId: 2, name: 'Ivysaur' }],
    ]);
    const evoRes = evaluateTrainerAutoEvolve({
        state: {
            activeId: 99,
            automation: { pokemonTravado: [10] },
            items: {},
            pokemons: [{ id: 10, speciesId: 1, level: 20, slot: null }],
        },
        config: { trainerEnabled: true, trainerAutoEvolve: true, trainerQueue: [{ pokemonId: 10, targetLevel: 100 }] },
        tracker: evoTracker,
        nowMs: now,
        speciesIndex,
        humanPace: pace,
    });
    assert.equal(evoRes.actions.length, 1);
    assert.ok(evoTracker.nextTrainerEvolveAt > now + TRAINER_EVOLVE_COOLDOWN_MS);

    // 4) Auto-PvP team usa cooldown natural ao pedir pvp.info
    const pvpTeamTracker = {};
    const pvpObj = { timeLoaded: false };
    const pvpTeamRes = evaluateAutoPvpTeam({
        state: { pokemons: [] },
        pvp: pvpObj,
        config: { pvpAutoTeam: true },
        tracker: pvpTeamTracker,
        nowMs: now,
        humanPace: pace,
    });
    assert.deepEqual(pvpTeamRes.actions, [{ t: 'pvp.info' }]);
    assert.ok(pvpTeamTracker.nextPvpAutoTeamInfoAt > now + 30_000);

    // 5) buildSniperPokemonQueries desfasa regras diferentes com spread natural >= max(8s, interval * 0.85)
    const sniperTracker = {};
    const rules = [
        { id: 'r1', kind: 'pokemon', enabled: true, currency: 'gold', speciesId: 25, maxPrice: 50_000 },
        { id: 'r2', kind: 'pokemon', enabled: true, currency: 'gold', speciesId: 150, maxPrice: 500_000 },
        { id: 'r3', kind: 'pokemon', enabled: true, currency: 'orb', speciesId: 6, maxPrice: 50 },
    ];
    const q1 = buildSniperPokemonQueries({ rules, nowMs: now, tracker: sniperTracker, intervalMs: 30_000, humanPace: pace });
    assert.equal(q1.length, 3);
    const nextTimes = Object.values(sniperTracker.nextPokeQueryAt);
    assert.equal(nextTimes.length, 3);
    const minAllowed = now + Math.max(8_000, Math.round(30_000 * 0.85));
    assert.ok(nextTimes.every((ts) => ts >= minAllowed), `consulta sniper abaixo do piso: ${nextTimes}`);
    assert.ok(new Set(nextTimes).size >= 2, `regras devem ser desfasadas entre si: ${nextTimes}`);
});

test('invariantes do repositorio: arquivos do motor humano nao contem em-dash (U+2014) nem Unicode property escapes', () => {
    const files = [
        'src/headless/human-timing.mjs',
        'src/headless/action-pace.mjs',
        'src/headless/auction.mjs',
        'src/headless/boss-auto.mjs',
        'src/headless/gym-auto.mjs',
        'src/headless/tower-engine.mjs',
        'src/headless/protocol-engine.mjs',
        'src/headless/trainer-sniper.mjs',
        'tests/human-timing.test.mjs',
    ];
    const unicodePropRe = new RegExp('\\\\[pP]\\{');
    for (const rel of files) {
        const content = readFileSync(resolve(process.cwd(), rel), 'utf8');
        assert.equal(content.includes('\u2014'), false, `Em-dash U+2014 encontrado em ${rel}`);
        assert.equal(unicodePropRe.test(content), false, `Unicode property escape encontrado em ${rel}`);
    }
});
