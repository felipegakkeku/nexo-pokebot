// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Simulador puro de nivel, stats, melhor golpe e poder PvE / Arena de Ginasio / Guerra de Guilda
// alinhado as formulas de pokeidle.io (shared/nota-pokemon.mjs, shared/ginasios.mjs,
// shared/refino-stats.mjs e shared/tm-elemental.mjs).

import {
    ARENA_NIVEL_CHEIO,
    ARENA_EXPO_GINASIO,
    ARENA_EXPO_GUERRA,
    effectiveArenaLevel,
    STATS_REFINAVEIS,
    REFINO_TETO_TECNICO,
    motivosEspecial,
} from './pvp-meta.mjs';

export {
    ARENA_NIVEL_CHEIO,
    ARENA_EXPO_GINASIO,
    ARENA_EXPO_GUERRA,
};

export const GINASIO_ESCALA_FORCA = 1e7;
export const PODER_ESCALA_NIVEL = 10;

export const IV_POR_STAT = Object.freeze({ min: 1, max: 32 });
export const IV_STATS = 6;
export const IV_MIN = 6;
export const IV_MAX = 192;

export const QUALIDADE_MIN = 0.8;
export const QUALIDADE_MAX = 1.8;

export const POTENCIA_MIN = 1;
export const POTENCIA_MAX = 5;
export const BONUS_POTENCIA = Object.freeze([0, 0.05, 0.1, 0.25, 1]);

export const MULT_SHINY_STATS = 3;
export const MULT_LENDARIO_STATS = 4;

export const EXPO_QUALIDADE = Object.freeze({
    hp: 0.95,
    atk: 0.8,
    def: 0.8,
    spAtk: 0.8,
    spDef: 0.8,
    speed: 0.95,
});

export const REF_BASE = Object.freeze({
    hp: 80,
    atk: 80,
    def: 80,
    spAtk: 80,
    spDef: 80,
    speed: 80,
});

export const TM_ELEMENTAL_POWER = 2800;
export const TM_ELEMENTAL_POWER_PVP = 1800;
export const TM_ELEMENTAL_CD_MS = 60_000;
export const ABATES_AOE_INICIAL = 150_000;
export const ABATES_ZMOVE_INICIAL = 300_000;
export const FATOR_ZMOVE_INICIAL = 0.5;
export const DANO_DESMORALIZADO = 0.9;

const STAT_KEYS = Object.freeze(['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed']);
const FALLBACK_MOVE = Object.freeze({
    name: 'Investida',
    power: 30,
    cooldownMs: 2000,
    category: 'PHYSICAL',
    type: 'NORMAL',
});

const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

function parseRefinoObj(raw) {
    let obj = raw;
    if (typeof obj === 'string') {
        try {
            obj = JSON.parse(obj);
        } catch {
            obj = null;
        }
    }
    const out = {};
    for (const k of STATS_REFINAVEIS) {
        const val = Math.floor(Number(obj?.[k]) || 0);
        out[k] = val > 0 ? Math.min(REFINO_TETO_TECNICO, val) : 0;
    }
    return out;
}

function mergeRefino(baseRefino, extraRefine) {
    const base = parseRefinoObj(baseRefino);
    if (!extraRefine || typeof extraRefine !== 'object') return base;
    const out = { ...base };
    for (const k of STATS_REFINAVEIS) {
        const add = Math.max(0, Math.floor(Number(extraRefine[k]) || 0));
        out[k] = Math.min(REFINO_TETO_TECNICO, out[k] + add);
    }
    return out;
}

function extractSpeciesTypes(esp) {
    if (!esp || typeof esp !== 'object') return [];
    const raw = [];
    if (esp.type1) raw.push(esp.type1);
    if (esp.type2) raw.push(esp.type2);
    if (esp.tipo1) raw.push(esp.tipo1);
    if (esp.tipo2) raw.push(esp.tipo2);
    if (Array.isArray(esp.tipos)) raw.push(...esp.tipos);
    if (Array.isArray(esp.types)) raw.push(...esp.types);
    return [...new Set(raw.filter(Boolean).map((t) => String(t).toUpperCase()))];
}

function isLendarioOuMitico(pk, esp) {
    const merged = {
        ...(pk && typeof pk === 'object' ? pk : {}),
        speciesId: pk?.speciesId ?? pk?.pokeId ?? esp?.pokeId ?? esp?.speciesId,
        rarity: pk?.rarity ?? esp?.rarity,
        lendario: pk?.lendario ?? esp?.lendario,
        mitico: pk?.mitico ?? esp?.mitico,
        legendary: pk?.legendary ?? esp?.legendary,
        mythic: pk?.mythic ?? esp?.mythic,
    };
    return motivosEspecial(merged).includes('lendario');
}

/**
 * Nivel efetivo na Arena de Ginasio (expoente 0.45 acima de 150).
 * @param {number} level Nivel real do Pokemon.
 * @returns {number}
 */
export function nivelNoGinasio(level) {
    return effectiveArenaLevel(level, 'ginasio');
}

/**
 * Nivel efetivo na Guerra de Guilda (expoente 0.20 acima de 150).
 * @param {number} level Nivel real do Pokemon.
 * @returns {number}
 */
export function nivelNaGuerra(level) {
    return effectiveArenaLevel(level, 'guerra');
}

/**
 * HP de combate na Arena de Ginasio / Guerra: max(24, round(hp * 12)).
 * @param {number} hp Stat HP calculado no nivel de combate.
 * @returns {number}
 */
export function hpDeCombateGinasio(hp) {
    return Math.max(24, Math.round((Number(hp) || 0) * 12));
}

/**
 * Distribui uma soma total de IVs (6..192) de forma uniforme entre os 6 stats.
 * @param {number} soma Soma total de IVs.
 * @returns {{ hp: number, atk: number, def: number, spAtk: number, spDef: number, speed: number }}
 */
export function ivsDeSoma(soma) {
    const s = limitar(Math.round(Number(soma) || IV_MIN), IV_MIN, IV_MAX);
    const med = Math.floor(s / IV_STATS);
    const ivs = Object.fromEntries(STAT_KEYS.map((k) => [k, med]));
    for (let i = 0; i < s - med * IV_STATS; i++) {
        ivs[STAT_KEYS[i % IV_STATS]]++;
    }
    return ivs;
}

/**
 * Retorna os stats base da especie somando o refino aplicado em hp/atk/def/spAtk/spDef.
 * @param {object|null} esp Especie do catalogo.
 * @param {object|string|null} [refino] Mapa de refinos do Pokemon.
 * @returns {{ hp: number, atk: number, def: number, spAtk: number, spDef: number, speed: number }}
 */
export function basesComRefino(esp, refino = null) {
    const r = parseRefinoObj(refino);
    const b = {
        hp: Number(esp?.baseHp ?? esp?.hp ?? esp?.baseStats?.hp ?? 0) || 0,
        atk: Number(esp?.baseAtk ?? esp?.atk ?? esp?.baseStats?.atk ?? 0) || 0,
        def: Number(esp?.baseDef ?? esp?.def ?? esp?.baseStats?.def ?? 0) || 0,
        spAtk: Number(esp?.baseSpAtk ?? esp?.spAtk ?? esp?.baseStats?.spAtk ?? 0) || 0,
        spDef: Number(esp?.baseSpDef ?? esp?.spDef ?? esp?.baseStats?.spDef ?? 0) || 0,
        speed: Number(esp?.baseSpeed ?? esp?.speed ?? esp?.baseStats?.speed ?? 0) || 0,
    };
    for (const k of STATS_REFINAVEIS) {
        b[k] += r[k];
    }
    return b;
}

function resolveIvs(pk) {
    if (pk?.ivs && typeof pk.ivs === 'object') return pk.ivs;
    const total = pk?.iv ?? pk?.ivTotal;
    if (total != null && Number.isFinite(Number(total))) return ivsDeSoma(total);
    return ivsDeSoma(IV_MIN);
}

function resolveRollParams(pk, esp) {
    const ivs = resolveIvs(pk);
    const qualRaw = Number(pk?.quality ?? pk?.qualidade);
    const qual = limitar(Number.isFinite(qualRaw) && qualRaw > 0 ? qualRaw : 1, QUALIDADE_MIN, QUALIDADE_MAX);
    const potRaw = Number(pk?.potencia ?? pk?.pot);
    const pot = limitar(Math.round(Number.isFinite(potRaw) ? potRaw : 1), POTENCIA_MIN, POTENCIA_MAX);
    const shiny = Boolean(pk?.shiny);
    const lendario = isLendarioOuMitico(pk, esp);
    const mult = (1 + (BONUS_POTENCIA[pot - 1] ?? 0))
        * (shiny ? MULT_SHINY_STATS : 1)
        * (lendario ? MULT_LENDARIO_STATS : 1);
    return { ivs, qual, pot, shiny, lendario, mult };
}

/**
 * Calcula os 6 stats do Pokemon no nivel informado.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @param {number} [nivelBruto] Nivel a simular (padrao: pk.level).
 * @returns {{ hp: number, atk: number, def: number, spAtk: number, spDef: number, speed: number }}
 */
export function statsNoNivel(pk, esp, nivelBruto) {
    const nivel = Math.max(1, Number(nivelBruto ?? pk?.level ?? pk?.nivel ?? 1) || 1);
    const bases = basesComRefino(esp, pk?.refino);
    const { ivs, qual, mult } = resolveRollParams(pk, esp);

    const out = {};
    for (const k of STAT_KEYS) {
        const rawIv = ivs?.[k];
        const ivVal = rawIv != null && Number.isFinite(Number(rawIv)) ? Number(rawIv) : 1;
        out[k] = Math.round(
            (bases[k] + 2 * ivVal) * (nivel / 100) * (Math.pow(qual, EXPO_QUALIDADE[k]) * mult)
        );
    }
    return out;
}

/**
 * Soma dos stats de nascimento (nivel 100 equivalente antes da escala de nivel) para scoreForca.
 * @param {object} args Parametros ({ iv, ivs, qualidade, potencia, shiny, lendario, bases }).
 * @returns {number}
 */
export function somaStatsNascimento({
    iv,
    ivs: ivsRaw,
    qualidade,
    potencia,
    shiny = false,
    lendario = false,
    bases = REF_BASE,
} = {}) {
    const rawBases = bases && typeof bases === 'object' ? bases : {};
    const b = {};
    for (const k of STAT_KEYS) {
        const val = rawBases[k];
        b[k] = val != null && Number.isFinite(Number(val)) ? Number(val) : REF_BASE[k];
    }
    const ivs = ivsRaw ?? ivsDeSoma(iv ?? IV_MIN);
    const qual = limitar(Number(qualidade) || 1, QUALIDADE_MIN, QUALIDADE_MAX);
    const pot = limitar(Math.round(Number(potencia) || 1), POTENCIA_MIN, POTENCIA_MAX);
    const mult = (1 + (BONUS_POTENCIA[pot - 1] ?? 0))
        * (shiny ? MULT_SHINY_STATS : 1)
        * (lendario ? MULT_LENDARIO_STATS : 1);

    let soma = 0;
    for (const k of STAT_KEYS) {
        const rawIv = ivs?.[k];
        const ivVal = rawIv != null && Number.isFinite(Number(rawIv)) ? Number(rawIv) : 1;
        soma += Math.round((b[k] + 2 * ivVal) * (Math.pow(qual, EXPO_QUALIDADE[k]) * mult));
    }
    return soma;
}

export const LIMITES_REF_FORCA = Object.freeze((() => {
    const min = somaStatsNascimento({
        iv: IV_MIN,
        qualidade: QUALIDADE_MIN,
        potencia: POTENCIA_MIN,
        shiny: false,
        lendario: false,
        bases: REF_BASE,
    });
    const max = somaStatsNascimento({
        iv: IV_MAX,
        qualidade: QUALIDADE_MAX,
        potencia: POTENCIA_MAX,
        shiny: true,
        lendario: false,
        bases: REF_BASE,
    });
    return { min: Math.max(1, min), max: Math.max(min + 1, max) };
})());

/**
 * Score normalizado em escala logaritmica sobre os limites de REF_BASE (limitado em [0, 1] como no jogo).
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @returns {number}
 */
export function scoreForca(pk, esp) {
    if (!esp) return 0;
    const { ivs, qual, pot, shiny, lendario } = resolveRollParams(pk, esp);
    const bases = basesComRefino(esp, pk?.refino);
    const s = somaStatsNascimento({
        ivs,
        qualidade: qual,
        potencia: pot,
        shiny,
        lendario,
        bases,
    });
    const { min, max } = LIMITES_REF_FORCA;
    if (s <= min) return 0;
    const raw = (Math.log(Math.max(1, s)) - Math.log(min)) / (Math.log(max) - Math.log(min));
    return Math.min(1, Math.max(0, Math.round(raw * 10000) / 10000));
}

export function resolveEffectiveTm(pk, esp = null) {
    if (pk?.tmElemental) {
        return { tmElemental: pk.tmElemental, inicial: pk.zmoveInicial === true };
    }
    const starterKills = Math.floor(Number(pk?.abatesInicial) || 0);
    if (pk?.starter === true && (pk?.zmoveInicial === true || starterKills >= ABATES_ZMOVE_INICIAL)) {
        const tmElemental = extractSpeciesTypes(esp || pk)[0] || null;
        return { tmElemental, inicial: Boolean(tmElemental) };
    }
    return { tmElemental: null, inicial: false };
}

/**
 * Seleciona o melhor golpe disponivel no nivel para combate de ginasio/guerra (incluindo Z-Move TM elemental).
 * @param {object|null} esp Especie do catalogo.
 * @param {number} nivel Nivel efetivo de combate.
 * @param {object|null} [stats=null] Stats calculados no nivel.
 * @param {string|null} [tmElemental=null] Tipo do TM elemental equipado.
 * @param {boolean} [tmFisico=false] Se o TM elemental usa ataque fisico.
 * @param {{ pvp?: boolean, inicial?: boolean }} [opts]
 * @returns {object} Melhor golpe selecionado.
 */
export function melhorGolpeDoGinasio(
    esp,
    nivel,
    stats = null,
    tmElemental = null,
    tmFisico = false,
    { pvp = false, inicial = false } = {}
) {
    const lv = Math.max(1, Number(nivel) || 1);
    const ataques = Array.isArray(esp?.attacks) ? esp.attacks : [];
    const golpes = ataques.filter((a) => a && (a.learnLevel ?? 1) <= lv);
    if (tmElemental) {
        const tmType = String(tmElemental).toUpperCase();
        const fullPower = pvp ? TM_ELEMENTAL_POWER_PVP : TM_ELEMENTAL_POWER;
        golpes.push({
            name: `${inicial === true ? 'TM' : 'Z-Move'} ${tmElemental}`,
            power: inicial === true ? Math.round(fullPower * FATOR_ZMOVE_INICIAL) : fullPower,
            type: tmType,
            category: tmFisico ? 'PHYSICAL' : 'SPECIAL',
            cooldownMs: TM_ELEMENTAL_CD_MS,
            tmElemental: true,
        });
    }
    if (golpes.length === 0) return { ...FALLBACK_MOVE };

    const tipos = extractSpeciesTypes(esp);
    const def = stats
        ? Math.max(1, ((Number(stats.def) || 0) + (Number(stats.spDef) || 0)) / 2 || 1)
        : 1;

    let best = golpes[0];
    let bestScore = -Infinity;
    for (const g of golpes) {
        const gType = String(g.type ?? '').toUpperCase();
        const stab = tipos.includes(gType) ? 1.5 : 1;
        const pwr = Number(g.power ?? 0) || 0;
        let score;
        if (stats) {
            const isSpecial = String(g.category ?? '').toUpperCase() === 'SPECIAL';
            const atk = isSpecial ? (Number(stats.spAtk) || 0) : (Number(stats.atk) || 0);
            score = ((((2 * lv) / 5 + 2) * pwr * (atk / def)) / 50 + 2) * stab;
        } else {
            score = pwr * stab;
        }
        if (score > bestScore) {
            bestScore = score;
            best = g;
        }
    }
    return best;
}

/**
 * Calcula o rating bruto de combate no nivel informado.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @param {number} [nivelBruto] Nivel a avaliar.
 * @param {boolean} [pvp=false] Se aplica potencia PvP ao Z-Move TM.
 * @returns {number}
 */
export function ratingNoNivel(pk, esp, nivelBruto, pvp = false) {
    if (!esp) return 0;
    const nivel = Math.max(1, Number(nivelBruto ?? pk?.level ?? pk?.nivel ?? 1) || 1);
    const st = statsNoNivel(pk, esp, nivel);
    const tmInfo = resolveEffectiveTm(pk, esp);
    const g = melhorGolpeDoGinasio(esp, nivel, st, tmInfo.tmElemental, Boolean(pk?.tmFisico), { pvp, inicial: tmInfo.inicial });
    const atk = Math.max(st.atk, st.spAtk);
    const def = (st.def + st.spDef) / 2;
    const multDesm = pk?.desmoralizado ? DANO_DESMORALIZADO : 1;
    const movePower = Number(g.power ?? 30);
    const moveCd = Number(g.cooldownMs ?? 2000);
    const dps = ((((2 * nivel) / 5 + 2) * (Number.isFinite(movePower) ? movePower : 0) * atk) / 50)
        / (Math.max(400, Number.isFinite(moveCd) ? moveCd : 2000) / 1000)
        * multDesm;
    return dps * hpDeCombateGinasio(st.hp) * def;
}

/**
 * Converte o rating bruto do nivel em poder de combate (escala GINASIO_ESCALA_FORCA = 1e7).
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @param {number} [nivel] Nivel a avaliar.
 * @param {{ pvp?: boolean }} [opts]
 * @returns {number}
 */
export function poderNoNivel(pk, esp, nivel, { pvp = false } = {}) {
    return esp ? Math.max(1, Math.round(ratingNoNivel(pk, esp, nivel, pvp) / GINASIO_ESCALA_FORCA)) : 1;
}

/**
 * Poder que a tela "Equipe da Raid" mostra e soma: nivel real, sem a regra de PvP.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @returns {number|null} null quando faltam os atributos da especie.
 */
export function poderNaRaid(pk, esp) {
    if (!esp || !Object.values(basesComRefino(esp)).every((stat) => Number.isFinite(stat) && stat > 0)) return null;
    return poderNoNivel(pk, esp, pk?.level ?? pk?.nivel);
}

/**
 * Poder efetivo do Pokemon na Arena de Ginasio.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @returns {number}
 */
export function poderNoGinasio(pk, esp) {
    return poderNoNivel(pk, esp, nivelNoGinasio(pk?.level ?? pk?.nivel), { pvp: true });
}

/**
 * Poder efetivo do Pokemon na Guerra de Guilda.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @returns {number}
 */
export function poderNaGuerra(pk, esp) {
    return poderNoNivel(pk, esp, nivelNaGuerra(pk?.level ?? pk?.nivel), { pvp: true });
}

/**
 * Poder geral (PvE / exibicao) do Pokemon com base em nivel * 10 * scoreForca.
 * @param {object|null} pk Dados do Pokemon.
 * @param {object|null} esp Especie do catalogo.
 * @returns {number}
 */
export function poderDePokemon(pk, esp) {
    if (!esp) return 1;
    const level = Math.max(1, Number(pk?.level ?? pk?.nivel ?? 1) || 1);
    const score = scoreForca(pk, esp);
    return Math.max(1, Math.round(level * PODER_ESCALA_NIVEL * score));
}

function buildSnapshot(pk, esp, level) {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    const pkAtLv = { ...(pk || {}), level: lv };
    const rankingPower = poderDePokemon(pkAtLv, esp);
    const pvePower = poderNoNivel(pkAtLv, esp, lv, { pvp: false });
    const pveStats = statsNoNivel(pkAtLv, esp, lv);

    const gymLevel = nivelNoGinasio(lv);
    const gymStats = statsNoNivel(pkAtLv, esp, gymLevel);
    const gymHp = hpDeCombateGinasio(gymStats.hp);
    const tmInfo = resolveEffectiveTm(pkAtLv, esp);
    const gymBestMove = melhorGolpeDoGinasio(
        esp,
        gymLevel,
        gymStats,
        tmInfo.tmElemental,
        Boolean(pkAtLv.tmFisico),
        { pvp: true, inicial: tmInfo.inicial }
    );
    const gymPower = poderNoNivel(pkAtLv, esp, gymLevel, { pvp: true });

    const warLevel = nivelNaGuerra(lv);
    const warStats = statsNoNivel(pkAtLv, esp, warLevel);
    const warHp = hpDeCombateGinasio(warStats.hp);
    const warPower = poderNoNivel(pkAtLv, esp, warLevel, { pvp: true });

    return {
        level: lv,
        rankingPower,
        pvePower,
        pveStats,
        pvpLevel: gymLevel,
        pvpPower: gymPower,
        gymLevel,
        gymPower,
        gymStats,
        gymHp,
        gymBestMove,
        warLevel,
        warPower,
        warStats,
        warHp,
    };
}

function pctDiff(currentVal, targetVal) {
    if (!(currentVal > 0)) return 0;
    return Math.round(((targetVal - currentVal) / currentVal) * 10000) / 100;
}

function speciesDisplayName(esp, pkFallback) {
    if (esp?.name || esp?.nome) return String(esp.name ?? esp.nome);
    if (pkFallback?.name || pkFallback?.nickname) return String(pkFallback.name ?? pkFallback.nickname);
    if (esp?.pokeId != null) return `#${esp.pokeId}`;
    return 'Unknown';
}

function isEvolvedSpecies(species, evolveSpecies) {
    if (!evolveSpecies) return false;
    if (!species) return true;
    const evoId = evolveSpecies.pokeId ?? evolveSpecies.speciesId;
    const spId = species.pokeId ?? species.speciesId;
    if (evoId != null && spId != null) {
        return Number(evoId) !== Number(spId);
    }
    if (evolveSpecies.name != null && species.name != null) {
        return String(evolveSpecies.name) !== String(species.name);
    }
    return evolveSpecies !== species;
}

/**
 * Simula o estado atual do Pokemon e a projecao em targetLevel (com refino adicional, evolucao ou overrides de TM/desmoralizado).
 * @param {object} params
 * @returns {object}
 */
export function simulatePokemonAtLevel({
    pokemon,
    species,
    targetLevel,
    extraRefine = null,
    evolveSpecies = null,
    tmElemental = undefined,
    tmFisico = undefined,
    desmoralizado = undefined,
} = {}) {
    const pk = pokemon && typeof pokemon === 'object' ? { ...pokemon } : {};
    const curLv = Math.max(1, Math.floor(Number(pk.level ?? pk.nivel ?? 1) || 1));
    const projLv = Math.max(1, Math.floor(Number(targetLevel ?? curLv) || curLv));

    const targetSpecies = evolveSpecies || species || null;
    const targetPk = {
        ...pk,
        level: projLv,
        refino: mergeRefino(pk.refino, extraRefine),
        tmElemental: tmElemental !== undefined ? tmElemental : pk.tmElemental,
        ...(tmElemental !== undefined ? { zmoveInicial: false } : {}),
        ...(tmElemental === null ? { abatesInicial: 0 } : {}),
        tmFisico: tmFisico !== undefined ? Boolean(tmFisico) : Boolean(pk.tmFisico),
        desmoralizado: desmoralizado !== undefined ? Boolean(desmoralizado) : Boolean(pk.desmoralizado),
    };
    if (evolveSpecies && (evolveSpecies.pokeId ?? evolveSpecies.speciesId) != null) {
        targetPk.speciesId = evolveSpecies.pokeId ?? evolveSpecies.speciesId;
    }

    const current = buildSnapshot(pk, species || null, curLv);
    const target = buildSnapshot(targetPk, targetSpecies, projLv);

    const deltas = {
        pvePowerDiff: target.pvePower - current.pvePower,
        pvePowerPct: pctDiff(current.pvePower, target.pvePower),
        pvpPowerDiff: target.pvpPower - current.pvpPower,
        pvpPowerPct: pctDiff(current.pvpPower, target.pvpPower),
        gymPowerDiff: target.gymPower - current.gymPower,
        gymPowerPct: pctDiff(current.gymPower, target.gymPower),
        warPowerDiff: target.warPower - current.warPower,
        warPowerPct: pctDiff(current.warPower, target.warPower),
    };

    const speciesName = speciesDisplayName(species, pk);
    const targetSpeciesName = speciesDisplayName(targetSpecies, targetPk);

    return {
        current,
        target,
        deltas,
        speciesName,
        targetSpeciesName,
        evolved: isEvolvedSpecies(species, evolveSpecies),
    };
}

function pickWinner(valA, valB) {
    if (valA > valB) return 'A';
    if (valB > valA) return 'B';
    return 'tie';
}

function ratioPct(valA, valB) {
    if (valB > 0) return Math.round((valA / valB) * 10000) / 100;
    return valA > 0 ? Infinity : 100;
}

/**
 * Compara dois Pokemon simulados no mesmo targetLevel em Ginasio, Guerra de Guilda e PvE.
 * @param {object} params
 * @returns {object}
 */
export function comparePokemonPvpAtLevel({
    pokemonA,
    speciesA,
    pokemonB,
    speciesB,
    targetLevel,
    extraRefineA = null,
    extraRefineB = null,
    evolveSpeciesA = null,
    evolveSpeciesB = null,
    tmElementalA = undefined,
    tmElementalB = undefined,
    tmFisicoA = undefined,
    tmFisicoB = undefined,
    desmoralizadoA = undefined,
    desmoralizadoB = undefined,
    extraRefine = null,
    tmElemental = undefined,
    tmFisico = undefined,
    desmoralizado = undefined,
} = {}) {
    const a = simulatePokemonAtLevel({
        pokemon: pokemonA,
        species: speciesA,
        targetLevel,
        extraRefine: extraRefineA ?? extraRefine,
        evolveSpecies: evolveSpeciesA,
        tmElemental: tmElementalA !== undefined ? tmElementalA : tmElemental,
        tmFisico: tmFisicoA !== undefined ? tmFisicoA : tmFisico,
        desmoralizado: desmoralizadoA !== undefined ? desmoralizadoA : desmoralizado,
    });

    const b = simulatePokemonAtLevel({
        pokemon: pokemonB,
        species: speciesB,
        targetLevel,
        extraRefine: extraRefineB ?? extraRefine,
        evolveSpecies: evolveSpeciesB,
        tmElemental: tmElementalB !== undefined ? tmElementalB : tmElemental,
        tmFisico: tmFisicoB !== undefined ? tmFisicoB : tmFisico,
        desmoralizado: desmoralizadoB !== undefined ? desmoralizadoB : desmoralizado,
    });

    const winnerGym = pickWinner(a.target.gymPower, b.target.gymPower);
    const gymRatioPct = ratioPct(a.target.gymPower, b.target.gymPower);
    return {
        a,
        b,
        winnerPvp: winnerGym,
        winnerGym,
        winnerWar: pickWinner(a.target.warPower, b.target.warPower),
        winnerPve: pickWinner(a.target.pvePower, b.target.pvePower),
        pvpRatioPct: gymRatioPct,
        gymRatioPct,
        warRatioPct: ratioPct(a.target.warPower, b.target.warPower),
    };
}
