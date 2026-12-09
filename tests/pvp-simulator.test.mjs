// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    GINASIO_ESCALA_FORCA,
    ARENA_NIVEL_CHEIO,
    ARENA_EXPO_GINASIO,
    ARENA_EXPO_GUERRA,
    PODER_ESCALA_NIVEL,
    IV_POR_STAT,
    IV_STATS,
    IV_MIN,
    IV_MAX,
    QUALIDADE_MIN,
    QUALIDADE_MAX,
    POTENCIA_MIN,
    POTENCIA_MAX,
    BONUS_POTENCIA,
    MULT_SHINY_STATS,
    MULT_LENDARIO_STATS,
    EXPO_QUALIDADE,
    REF_BASE,
    TM_ELEMENTAL_POWER,
    TM_ELEMENTAL_POWER_PVP,
    TM_ELEMENTAL_CD_MS,
    ABATES_ZMOVE_INICIAL,
    DANO_DESMORALIZADO,
    nivelNoGinasio,
    nivelNaGuerra,
    hpDeCombateGinasio,
    ivsDeSoma,
    basesComRefino,
    statsNoNivel,
    somaStatsNascimento,
    scoreForca,
    melhorGolpeDoGinasio,
    ratingNoNivel,
    poderNoNivel,
    poderNoGinasio,
    poderNaGuerra,
    poderDePokemon,
    simulatePokemonAtLevel,
    comparePokemonPvpAtLevel,
} from '../src/headless/pvp-simulator.mjs';

const CHARIZARD = {
    pokeId: 6,
    name: 'Charizard',
    type1: 'FIRE',
    type2: 'FLYING',
    baseHp: 78,
    baseAtk: 84,
    baseDef: 78,
    baseSpAtk: 109,
    baseSpDef: 85,
    baseSpeed: 100,
    attacks: [
        { name: 'Scratch', power: 40, type: 'NORMAL', category: 'PHYSICAL', cooldownMs: 1500, learnLevel: 1 },
        { name: 'Flamethrower', power: 90, type: 'FIRE', category: 'SPECIAL', cooldownMs: 2000, learnLevel: 30 },
        { name: 'Overheat', power: 130, type: 'FIRE', category: 'SPECIAL', cooldownMs: 4000, learnLevel: 70 },
    ],
};

const MEGA_CHARIZARD_Y = {
    pokeId: 3006,
    name: 'Mega Charizard Y',
    type1: 'FIRE',
    type2: 'FLYING',
    baseHp: 78,
    baseAtk: 104,
    baseDef: 78,
    baseSpAtk: 159,
    baseSpDef: 115,
    baseSpeed: 100,
    attacks: CHARIZARD.attacks,
};

const MEWTWO = {
    pokeId: 150,
    name: 'Mewtwo',
    rarity: 'LEGENDARY',
    type1: 'PSYCHIC',
    baseHp: 106,
    baseAtk: 110,
    baseDef: 90,
    baseSpAtk: 154,
    baseSpDef: 90,
    baseSpeed: 130,
    attacks: [
        { name: 'Confusion', power: 50, type: 'PSYCHIC', category: 'SPECIAL', cooldownMs: 1800, learnLevel: 1 },
        { name: 'Psystrike', power: 100, type: 'PSYCHIC', category: 'SPECIAL', cooldownMs: 2500, learnLevel: 50 },
    ],
};

test('constantes exportadas conferem com pokeidle.io', () => {
    assert.equal(GINASIO_ESCALA_FORCA, 1e7);
    assert.equal(ARENA_NIVEL_CHEIO, 150);
    assert.equal(ARENA_EXPO_GINASIO, 0.45);
    assert.equal(ARENA_EXPO_GUERRA, 0.20);
    assert.equal(PODER_ESCALA_NIVEL, 10);
    assert.deepEqual(IV_POR_STAT, { min: 1, max: 32 });
    assert.equal(IV_STATS, 6);
    assert.equal(IV_MIN, 6);
    assert.equal(IV_MAX, 192);
    assert.equal(QUALIDADE_MIN, 0.8);
    assert.equal(QUALIDADE_MAX, 1.8);
    assert.equal(POTENCIA_MIN, 1);
    assert.equal(POTENCIA_MAX, 5);
    assert.deepEqual(BONUS_POTENCIA, [0, 0.05, 0.1, 0.25, 1]);
    assert.equal(MULT_SHINY_STATS, 3);
    assert.equal(MULT_LENDARIO_STATS, 4);
    assert.deepEqual(EXPO_QUALIDADE, { hp: 0.95, atk: 0.8, def: 0.8, spAtk: 0.8, spDef: 0.8, speed: 0.95 });
    assert.deepEqual(REF_BASE, { hp: 80, atk: 80, def: 80, spAtk: 80, spDef: 80, speed: 80 });
    assert.equal(TM_ELEMENTAL_POWER, 2800);
    assert.equal(TM_ELEMENTAL_POWER_PVP, 1800);
    assert.equal(TM_ELEMENTAL_CD_MS, 60_000);
    assert.equal(DANO_DESMORALIZADO, 0.9);
});

test('nivelNoGinasio e nivelNaGuerra: linear <= 150 e compressao acima de 150', () => {
    assert.equal(nivelNoGinasio(1), 1);
    assert.equal(nivelNoGinasio(100), 100);
    assert.equal(nivelNoGinasio(150), 150);
    assert.equal(nivelNaGuerra(1), 1);
    assert.equal(nivelNaGuerra(150), 150);

    assert.equal(nivelNoGinasio(1000), 352);
    assert.equal(nivelNaGuerra(1000), Math.round(150 * (1000 / 150) ** 0.20));

    const gym50k = nivelNoGinasio(50000);
    const war50k = nivelNaGuerra(50000);
    assert.equal(gym50k, Math.round(150 * (50000 / 150) ** 0.45));
    assert.equal(war50k, Math.round(150 * (50000 / 150) ** 0.20));
    assert.ok(gym50k < 50000 && gym50k > 150);
    assert.ok(war50k < gym50k && war50k > 150);
});

test('hpDeCombateGinasio respeita piso de 24 e escala 12x', () => {
    assert.equal(hpDeCombateGinasio(1), 24);
    assert.equal(hpDeCombateGinasio(2), 24);
    assert.equal(hpDeCombateGinasio(3), 36);
    assert.equal(hpDeCombateGinasio(250), 3000);
});

test('statsNoNivel calcula IVs, qualidade, potencia, shiny, lendario e refino', () => {
    const refEsp = {
        pokeId: 9999,
        baseHp: 80,
        baseAtk: 80,
        baseDef: 80,
        baseSpAtk: 80,
        baseSpDef: 80,
        baseSpeed: 80,
    };

    const basePk = {
        speciesId: 9999,
        level: 100,
        ivs: { hp: 20, atk: 20, def: 20, spAtk: 20, spDef: 20, speed: 20 },
        quality: 1.0,
        potencia: 1,
        shiny: false,
    };
    const stBase = statsNoNivel(basePk, refEsp, 100);
    assert.deepEqual(stBase, { hp: 120, atk: 120, def: 120, spAtk: 120, spDef: 120, speed: 120 });

    const pkIvTotal = { speciesId: 9999, level: 100, ivTotal: 120, quality: 1.0, potencia: 1 };
    assert.deepEqual(statsNoNivel(pkIvTotal, refEsp, 100), stBase);
    assert.deepEqual(ivsDeSoma(122), { hp: 21, atk: 21, def: 20, spAtk: 20, spDef: 20, speed: 20 });

    const pkQual = { ...basePk, quality: 1.5 };
    const stQual = statsNoNivel(pkQual, refEsp, 100);
    assert.equal(stQual.hp, Math.round(120 * (1.5 ** 0.95)));
    assert.equal(stQual.speed, Math.round(120 * (1.5 ** 0.95)));
    assert.equal(stQual.atk, Math.round(120 * (1.5 ** 0.8)));
    assert.equal(stQual.spDef, Math.round(120 * (1.5 ** 0.8)));

    const pkPot5 = { ...basePk, potencia: 5 };
    const stPot5 = statsNoNivel(pkPot5, refEsp, 100);
    assert.equal(stPot5.hp, 240);

    const pkPot3 = { ...basePk, potencia: 3 };
    assert.equal(statsNoNivel(pkPot3, refEsp, 100).atk, 132);

    const pkShiny = { ...basePk, shiny: true };
    assert.equal(statsNoNivel(pkShiny, refEsp, 100).hp, 360);

    const pkLend = { ...basePk, speciesId: 150 };
    assert.equal(statsNoNivel(pkLend, refEsp, 100).hp, 480);

    const pkRef = { ...basePk, refino: { hp: 10, atk: 15, def: 5, spAtk: 0, spDef: 2 } };
    const basesRef = basesComRefino(refEsp, pkRef.refino);
    assert.deepEqual(basesRef, { hp: 90, atk: 95, def: 85, spAtk: 80, spDef: 82, speed: 80 });
    const stRef = statsNoNivel(pkRef, refEsp, 100);
    assert.equal(stRef.hp, 130);
    assert.equal(stRef.atk, 135);
    assert.equal(stRef.speed, 120);
});

test('melhorGolpeDoGinasio seleciona golpe por learnLevel, STAB e Z-Move PvP vs PvE', () => {
    const emptyEsp = { pokeId: 1, type1: 'NORMAL', attacks: [] };
    const fallback = melhorGolpeDoGinasio(emptyEsp, 10);
    assert.equal(fallback.name, 'Investida');
    assert.equal(fallback.power, 30);

    const stChar = statsNoNivel({ level: 50, iv: 150, quality: 1.4, potencia: 3 }, CHARIZARD, 50);
    const mLv10 = melhorGolpeDoGinasio(CHARIZARD, 10, stChar);
    assert.equal(mLv10.name, 'Scratch');

    const mLv50 = melhorGolpeDoGinasio(CHARIZARD, 50, stChar);
    assert.equal(mLv50.name, 'Flamethrower');

    const mLv80 = melhorGolpeDoGinasio(CHARIZARD, 80, stChar);
    assert.equal(mLv80.name, 'Overheat');

    const zPvp = melhorGolpeDoGinasio(CHARIZARD, 80, stChar, 'FIRE', false, { pvp: true });
    assert.equal(zPvp.name, 'Z-Move FIRE');
    assert.equal(zPvp.power, 1800);
    assert.equal(zPvp.category, 'SPECIAL');
    assert.equal(zPvp.cooldownMs, 60000);
    assert.equal(zPvp.tmElemental, true);

    const zPve = melhorGolpeDoGinasio(CHARIZARD, 80, stChar, 'FIRE', true, { pvp: false });
    assert.equal(zPve.power, 2800);
    assert.equal(zPve.category, 'PHYSICAL');
});

test('poderNoGinasio, poderNaGuerra, poderNoNivel, desmoralizado e poderDePokemon', () => {
    const pkStrong = {
        speciesId: 6,
        level: 1000,
        iv: 180,
        quality: 1.6,
        potencia: 5,
        shiny: true,
    };

    const pGym = poderNoGinasio(pkStrong, CHARIZARD);
    const pWar = poderNaGuerra(pkStrong, CHARIZARD);
    assert.ok(pGym > pWar, 'ginasio (exp 0.45) deve ter poder maior que guerra (exp 0.20) acima de 150');

    const rNormal = ratingNoNivel(pkStrong, CHARIZARD, 352, true);
    const rDesm = ratingNoNivel({ ...pkStrong, desmoralizado: true }, CHARIZARD, 352, true);
    assert.ok(Math.abs(rDesm / rNormal - 0.9) < 1e-12);

    const pkWeakWithTm = {
        speciesId: 6,
        level: 300,
        iv: 120,
        quality: 1.2,
        potencia: 2,
        tmElemental: 'FIRE',
    };
    const espWeakMove = { ...CHARIZARD, attacks: [] };
    const pvpPow = poderNoNivel(pkWeakWithTm, espWeakMove, 200, { pvp: true });
    const pvePow = poderNoNivel(pkWeakWithTm, espWeakMove, 200, { pvp: false });
    assert.ok(pvePow >= pvpPow);
    const rPvp = ratingNoNivel(pkWeakWithTm, espWeakMove, 200, true);
    const rPve = ratingNoNivel(pkWeakWithTm, espWeakMove, 200, false);
    assert.ok(Math.abs(rPve / rPvp - (2800 / 1800)) < 1e-9);

    const refEsp = {
        pokeId: 9998,
        baseHp: 80,
        baseAtk: 80,
        baseDef: 80,
        baseSpAtk: 80,
        baseSpDef: 80,
        baseSpeed: 80,
    };
    const minPk = { speciesId: 9998, level: 1, iv: 6, quality: 0.8, potencia: 1, shiny: false };
    assert.equal(scoreForca(minPk, refEsp), 0);
    assert.equal(poderDePokemon(minPk, refEsp), 1);

    const maxRefPk = { speciesId: 9998, level: 100, iv: 192, quality: 1.8, potencia: 5, shiny: true };
    assert.equal(scoreForca(maxRefPk, refEsp), 1);
    assert.equal(poderDePokemon(maxRefPk, refEsp), 1000);

    const minBirth = somaStatsNascimento({ iv: 6, qualidade: 0.8, potencia: 1, bases: REF_BASE });
    const maxBirth = somaStatsNascimento({ iv: 192, qualidade: 1.8, potencia: 5, shiny: true, bases: REF_BASE });
    assert.ok(maxBirth > minBirth);

    const mewtwoPk = { speciesId: 150, level: 100, iv: 180, quality: 1.6, potencia: 5, shiny: true };
    assert.equal(poderDePokemon(mewtwoPk, MEWTWO), 1000);
    assert.ok(poderNoGinasio(mewtwoPk, MEWTWO) > poderNoGinasio(maxRefPk, refEsp));
});

test('simulatePokemonAtLevel projeta targetLevel, extraRefine, evolveSpecies e overrides', () => {
    const pk = {
        speciesId: 6,
        level: 150,
        iv: 160,
        quality: 1.5,
        potencia: 4,
        shiny: false,
        refino: { hp: 5, atk: 5 },
    };

    const sim = simulatePokemonAtLevel({
        pokemon: pk,
        species: CHARIZARD,
        targetLevel: 1000,
        extraRefine: { hp: 20, spAtk: 30 },
        evolveSpecies: MEGA_CHARIZARD_Y,
        tmElemental: 'FIRE',
        tmFisico: false,
        desmoralizado: false,
    });

    assert.equal(sim.speciesName, 'Charizard');
    assert.equal(sim.targetSpeciesName, 'Mega Charizard Y');
    assert.equal(sim.evolved, true);

    assert.equal(sim.current.level, 150);
    assert.equal(sim.current.pvePower, poderNoNivel(pk, CHARIZARD, 150, { pvp: false }));
    assert.equal(sim.current.pvpLevel, 150);
    assert.equal(sim.current.pvpPower, poderNoGinasio(pk, CHARIZARD));
    assert.equal(sim.current.gymLevel, 150);
    assert.equal(sim.current.warLevel, 150);
    assert.equal(sim.target.level, 1000);
    assert.equal(sim.target.pvpLevel, 352);
    assert.equal(sim.target.gymLevel, 352);
    assert.equal(sim.target.warLevel, nivelNaGuerra(1000));

    assert.ok(sim.target.pvePower > sim.current.pvePower);
    assert.ok(sim.target.pvpPower > sim.current.pvpPower);
    assert.equal(sim.target.pvpPower, sim.target.gymPower);
    assert.ok(sim.target.gymPower > sim.current.gymPower);
    assert.ok(sim.target.warPower > sim.current.warPower);
    assert.equal(sim.target.gymBestMove.name, 'Z-Move FIRE');
    assert.equal(sim.target.gymBestMove.power, 1800);
    assert.equal(sim.target.gymHp, hpDeCombateGinasio(sim.target.gymStats.hp));
    assert.equal(sim.target.warHp, hpDeCombateGinasio(sim.target.warStats.hp));

    assert.equal(sim.deltas.pvePowerDiff, sim.target.pvePower - sim.current.pvePower);
    assert.equal(sim.deltas.pvpPowerDiff, sim.target.pvpPower - sim.current.pvpPower);
    assert.equal(sim.deltas.gymPowerDiff, sim.target.gymPower - sim.current.gymPower);
    assert.equal(sim.deltas.warPowerDiff, sim.target.warPower - sim.current.warPower);
    assert.ok(sim.deltas.pvePowerPct > 0);
    assert.ok(sim.deltas.pvpPowerPct > 0);
    assert.ok(sim.deltas.gymPowerPct > 0);
    assert.ok(sim.deltas.warPowerPct > 0);

    const simSame = simulatePokemonAtLevel({
        pokemon: pk,
        species: CHARIZARD,
        targetLevel: 150,
    });
    assert.equal(simSame.evolved, false);
    assert.equal(simSame.deltas.pvePowerDiff, 0);
    assert.equal(simSame.deltas.pvpPowerDiff, 0);
    assert.equal(simSame.deltas.gymPowerDiff, 0);
    assert.equal(simSame.deltas.warPowerDiff, 0);
});

test('comparePokemonPvpAtLevel compara dois Pokemon e calcula vencedores e razoes', () => {
    const charPk = {
        speciesId: 6,
        level: 200,
        iv: 150,
        quality: 1.4,
        potencia: 3,
        shiny: false,
    };
    const mewPk = {
        speciesId: 150,
        level: 200,
        iv: 170,
        quality: 1.5,
        potencia: 4,
        shiny: false,
    };

    const cmp = comparePokemonPvpAtLevel({
        pokemonA: mewPk,
        speciesA: MEWTWO,
        pokemonB: charPk,
        speciesB: CHARIZARD,
        targetLevel: 1000,
    });

    assert.equal(cmp.winnerPvp, 'A');
    assert.equal(cmp.winnerGym, 'A');
    assert.equal(cmp.winnerWar, 'A');
    assert.equal(cmp.winnerPve, 'A');
    assert.ok(cmp.pvpRatioPct > 100);
    assert.ok(cmp.gymRatioPct > 100);
    assert.ok(cmp.warRatioPct > 100);

    const cmpTie = comparePokemonPvpAtLevel({
        pokemonA: charPk,
        speciesA: CHARIZARD,
        pokemonB: charPk,
        speciesB: CHARIZARD,
        targetLevel: 500,
    });
    assert.equal(cmpTie.winnerPvp, 'tie');
    assert.equal(cmpTie.winnerGym, 'tie');
    assert.equal(cmpTie.winnerWar, 'tie');
    assert.equal(cmpTie.winnerPve, 'tie');
    assert.equal(cmpTie.pvpRatioPct, 100);
    assert.equal(cmpTie.gymRatioPct, 100);
    assert.equal(cmpTie.warRatioPct, 100);
});

test('habilidade TM do inicial (300k abates) usa metade do dano e disco Z-Move mantem dano cheio', () => {
    const starter300k = {
        speciesId: 6,
        level: 200,
        iv: 162,
        quality: 1.6,
        potencia: 2,
        starter: true,
        abatesInicial: ABATES_ZMOVE_INICIAL,
    };
    const simHalf = simulatePokemonAtLevel({
        pokemon: starter300k,
        species: CHARIZARD,
        targetLevel: 500,
    });
    assert.equal(simHalf.target.gymBestMove.name, 'TM FIRE');
    assert.equal(simHalf.target.gymBestMove.power, 900);

    const starterWithDisk = {
        ...starter300k,
        tmElemental: 'FIRE',
    };
    const simFull = simulatePokemonAtLevel({
        pokemon: starterWithDisk,
        species: CHARIZARD,
        targetLevel: 500,
    });
    assert.equal(simFull.target.gymBestMove.name, 'Z-Move FIRE');
    assert.equal(simFull.target.gymBestMove.power, 1800);
    assert.ok(simFull.target.pvpPower > simHalf.target.pvpPower);

    const starterDiskOverride = simulatePokemonAtLevel({
        pokemon: { ...starter300k, zmoveInicial: true },
        species: CHARIZARD,
        targetLevel: 500,
        tmElemental: 'DRAGON',
    });
    assert.equal(starterDiskOverride.target.gymBestMove.name, 'Z-Move DRAGON');
    assert.equal(starterDiskOverride.target.gymBestMove.power, 1800);

    const starterNoTm = simulatePokemonAtLevel({
        pokemon: { ...starter300k, zmoveInicial: true },
        species: CHARIZARD,
        targetLevel: 500,
        tmElemental: null,
    });
    assert.notEqual(starterNoTm.target.gymBestMove.name, 'TM FIRE');
    assert.ok(starterNoTm.target.gymBestMove.power < 900);
});

test('arquivos do simulador e testes nao contem em-dash (U+2014)', () => {
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const rootDir = path.resolve(testDir, '..');
    const files = [
        path.join(rootDir, 'src', 'headless', 'pvp-simulator.mjs'),
        path.join(rootDir, 'tests', 'pvp-simulator.test.mjs'),
    ];
    for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        assert.equal(content.includes('\u2014'), false, `em-dash encontrado em ${file}`);
    }
});
