// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Tabelas fixas copiadas do jogo (pokeidle.io/shared, v1.588.11): sem lógica, só dados para conferir e atualizar.

/** Multiplicador do golpe (linha) contra o tipo do alvo; ausente = 1. Igual à TYPE_CHART do src/00-core.js. */
export const TYPE_CHART = Object.freeze({
    NORMAL:   { ROCK: 0.5, GHOST: 0, STEEL: 0.5 },
    FIRE:     { FIRE: 0.5, WATER: 0.5, GRASS: 2, ICE: 2, BUG: 2, ROCK: 0.5, DRAGON: 0.5, STEEL: 2 },
    WATER:    { FIRE: 2, WATER: 0.5, GRASS: 0.5, GROUND: 2, ROCK: 2, DRAGON: 0.5 },
    ELECTRIC: { WATER: 2, ELECTRIC: 0.5, GRASS: 0.5, GROUND: 0, FLYING: 2, DRAGON: 0.5 },
    GRASS:    { FIRE: 0.5, WATER: 2, GRASS: 0.5, POISON: 0.5, GROUND: 2, FLYING: 0.5, BUG: 0.5, ROCK: 2, DRAGON: 0.5, STEEL: 0.5 },
    ICE:      { FIRE: 0.5, WATER: 0.5, GRASS: 2, ICE: 0.5, GROUND: 2, FLYING: 2, DRAGON: 2, STEEL: 0.5 },
    FIGHTING: { NORMAL: 2, ICE: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, ROCK: 2, GHOST: 0, DARK: 2, STEEL: 2, FAIRY: 0.5 },
    POISON:   { GRASS: 2, POISON: 0.5, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0, FAIRY: 2 },
    GROUND:   { FIRE: 2, ELECTRIC: 2, GRASS: 0.5, POISON: 2, FLYING: 0, BUG: 0.5, ROCK: 2, STEEL: 2 },
    FLYING:   { ELECTRIC: 0.5, GRASS: 2, FIGHTING: 2, BUG: 2, ROCK: 0.5, STEEL: 0.5 },
    PSYCHIC:  { FIGHTING: 2, POISON: 2, PSYCHIC: 0.5, DARK: 0, STEEL: 0.5 },
    BUG:      { FIRE: 0.5, GRASS: 2, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, PSYCHIC: 2, GHOST: 0.5, DARK: 2, STEEL: 0.5, FAIRY: 0.5 },
    ROCK:     { FIRE: 2, ICE: 2, FIGHTING: 0.5, GROUND: 0.5, FLYING: 2, BUG: 2, STEEL: 0.5 },
    GHOST:    { NORMAL: 0, PSYCHIC: 2, GHOST: 2, DARK: 0.5 },
    DRAGON:   { DRAGON: 2, STEEL: 0.5, FAIRY: 0 },
    DARK:     { FIGHTING: 0.5, PSYCHIC: 2, GHOST: 2, DARK: 0.5, FAIRY: 0.5 },
    STEEL:    { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, ICE: 2, ROCK: 2, STEEL: 0.5, FAIRY: 2 },
    FAIRY:    { FIRE: 0.5, FIGHTING: 2, POISON: 0.5, DRAGON: 2, DARK: 2, STEEL: 0.5 },
});

/**
 * Chefe de cada Raid semanal pela segunda-feira da batalha (raid.mjs), até o fim do ciclo atual do sorteio.
 * Um convidado novo no jogo empurra a fila uma semana: ao mudar o EVENTOS_RAID de lá, refazer daqui.
 */
export const RAID_BOSSES = Object.freeze({
    '2026-12-28': { nome: 'Dersin Antamax', tipos: ['NORMAL'], golpes: ['NORMAL', 'DARK'] },
    '2027-01-04': { nome: 'Eevee Gigantamax', tipos: ['NORMAL'], golpes: ['NORMAL', 'DARK'] },
    '2027-01-11': { nome: 'Duraludon Gigantamax', tipos: ['STEEL', 'DRAGON'], golpes: ['DRAGON', 'STEEL'] },
    '2027-01-18': { nome: 'Butterfree Gigantamax', tipos: ['BUG', 'FLYING'], golpes: ['BUG', 'FLYING'] },
    '2027-01-25': { nome: 'Melmetal Gigantamax', tipos: ['STEEL'], golpes: ['STEEL', 'ELECTRIC'] },
    '2027-02-01': { nome: 'Sandaconda Gigantamax', tipos: ['GROUND'], golpes: ['GROUND', 'ROCK'] },
    '2027-02-08': { nome: 'Garbodor Gigantamax', tipos: ['POISON'], golpes: ['POISON', 'GRASS'] },
    '2027-02-15': { nome: 'Orbeetle Gigantamax', tipos: ['BUG', 'PSYCHIC'], golpes: ['PSYCHIC', 'BUG'] },
    '2027-02-22': { nome: 'Drednaw Gigantamax', tipos: ['WATER', 'ROCK'], golpes: ['WATER', 'ROCK'] },
    '2027-03-01': { nome: 'Urshifu Rapid Strike Gigantamax', tipos: ['FIGHTING', 'WATER'], golpes: ['WATER', 'FIGHTING'] },
    '2027-03-08': { nome: 'Hatterene Gigantamax', tipos: ['PSYCHIC', 'FAIRY'], golpes: ['FAIRY', 'PSYCHIC'] },
    '2027-03-15': { nome: 'Appletun Gigantamax', tipos: ['GRASS', 'DRAGON'], golpes: ['GRASS', 'DRAGON'] },
    '2027-03-22': { nome: 'Blastoise Gigantamax', tipos: ['WATER'], golpes: ['WATER', 'STEEL'] },
    '2027-03-29': { nome: 'Grimmsnarl Gigantamax', tipos: ['DARK', 'FAIRY'], golpes: ['DARK', 'FAIRY'] },
    '2027-04-05': { nome: 'Lapras Gigantamax', tipos: ['WATER', 'ICE'], golpes: ['ICE', 'WATER'] },
    '2027-04-12': { nome: 'Machamp Gigantamax', tipos: ['FIGHTING'], golpes: ['FIGHTING', 'ROCK'] },
    '2027-04-19': { nome: 'Eternatus Gigantamax', tipos: ['POISON', 'DRAGON'], golpes: ['DRAGON', 'FIRE'] },
    '2027-04-26': { nome: 'Gengar Gigantamax', tipos: ['GHOST', 'POISON'], golpes: ['GHOST', 'DARK'] },
    '2027-05-03': { nome: 'Kingler Gigantamax', tipos: ['WATER'], golpes: ['WATER', 'BUG'] },
    '2027-05-10': { nome: 'Copperajah Gigantamax', tipos: ['STEEL'], golpes: ['STEEL', 'GROUND'] },
    '2027-05-17': { nome: 'Venusaur Gigantamax', tipos: ['GRASS', 'POISON'], golpes: ['GRASS', 'POISON'] },
    '2027-05-24': { nome: 'Meowth Gigantamax', tipos: ['NORMAL'], golpes: ['NORMAL', 'FAIRY'] },
    '2027-05-31': { nome: 'Rillaboom Gigantamax', tipos: ['GRASS'], golpes: ['GRASS', 'GROUND'] },
});

/** Espécies que têm cada passiva de PvP (pvp-passivas.mjs): lista fixa, quem não está aqui não tem passiva. */
export const ESPECIES_DA_PASSIVA = Object.freeze({
    rocky_helmet: [
        76, 139, 141, 185, 337, 338, 346, 348, 409, 411, 703, 745, 774, 874, 934, 950,
        2019, 4076, 8745, 8774, 9745,
    ],
    rain_dance: [
        55, 87, 99, 119, 171, 184, 186, 195, 199, 211, 222, 224, 226, 272, 279, 321,
        340, 342, 367, 368, 369, 370, 419, 423, 457, 516, 565, 581, 593, 594, 693, 746,
        752, 771, 779, 834, 847, 961, 964, 976, 2013, 2040, 8351,
    ],
    swarm: [
        12, 47, 49, 166, 168, 205, 267, 269, 284, 291, 292, 313, 314, 402, 413, 414,
        416, 542, 558, 589, 596, 617, 632, 666, 738, 743, 900, 918, 920, 954, 8413, 9413,
    ],
    intimidate: [621],
    iron_defense: [437, 681, 707, 863, 879, 966, 968, 8681],
    burn: [78, 219, 324, 514, 555, 631, 741, 776, 2053, 4105, 11351],
    poison: [
        24, 89, 110, 317, 336, 435, 452, 454, 569, 748, 758, 945, 980, 2054, 4089, 5080,
        5110, 5199,
    ],
    freeze: [124, 225, 873, 875, 2014, 4028, 5555, 9351],
    paralyze: [
        101, 311, 312, 417, 479, 523, 587, 695, 702, 777, 836, 871, 877, 923, 939, 941,
        4026, 6101, 8741,
    ],
    leech_seed: [
        45, 182, 189, 192, 275, 286, 332, 357, 421, 455, 512, 547, 549, 556, 591, 598,
        754, 756, 830, 841, 842, 947, 2052, 6549,
    ],
    dig: [28, 51, 105, 232, 344, 618, 750, 867, 2017, 2018, 2047, 4051, 5618],
    confusion: [
        97, 122, 178, 201, 202, 326, 518, 528, 561, 576, 579, 606, 876, 956, 2036, 2038,
        5078, 9741,
    ],
    fear: [426, 429, 442, 563, 709, 711, 770, 778, 972, 2056, 11741],
    rock_smash: [106, 107, 237, 297, 538, 539, 675, 766, 853, 2028, 2029, 2030, 7128, 8128, 9128],
    whirlwind: [22, 83, 85, 164, 277, 441, 521, 663, 733, 823, 845, 931, 962, 973, 2045],
    assurance: [262, 510, 828, 4020, 4053],
    charm: [210, 683, 685, 764, 869, 927, 2043],
    recover: [
        20, 40, 53, 128, 132, 162, 235, 241, 264, 295, 301, 327, 335, 351, 352, 400,
        424, 432, 505, 508, 573, 586, 626, 660, 676, 735, 760, 765, 775, 820, 832, 916,
        925, 2016, 2035,
    ],
});
