// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Motor puro da Torre Eterna: constantes oficiais (pokeidle.io/shared/torre.mjs),
// calculo de niveis/rotacoes/drops, recomendacao de alvo, reordenacao segura de equipe e entrada diaria.

export const TORRE_ANDARES = 100;
export const TORRE_ALVOS = Object.freeze([10, 20, 30, 40, 50, 60, 100]);
export const TORRE_TOKEN_ID = 70000;
export const TORRE_ACOMPANHANTES = 10;
export const TORRE_CONFIRMAR_ANTES_DO_RESET_MS = 30 * 60_000;
export const MULT_XP_TORRE = 5;
export const MULT_XP_CHEFE = 10;
export const MULT_HP_CHEFE = 2;

export const TORRE_CURA_PCT = 15;
export const TORRE_REVIVE_PCT = 5;
export const TORRE_AOE_RAIO = 1;
export const TORRE_BONUS_DANO_PCT = 10;
export const TORRE_BONUS_DEFESA_PCT = 10;
export const TORRE_BONUS_CAPTURA_PCT = 5;
export const MULT_CAPTURA_TORRE = 1 + TORRE_BONUS_CAPTURA_PCT / 100;
export const MULT_SHINY_TORRE = 1 + TORRE_BONUS_CAPTURA_PCT / 100;

export const TORRE_ESCOLHA_MS = Object.freeze({ chefe: 30_000, comum: 15_000 });
export const OPCOES_ESCOLHA_TORRE = Object.freeze({
    chefe: Object.freeze(['cura', 'reviver', 'aoe']),
    comum: Object.freeze(['dano', 'defesa']),
});
export const ESCOLHA_PADRAO_TORRE = Object.freeze({ chefe: 'cura', comum: 'dano' });
export const opcaoPedePokemonTorre = (opcao) => opcao === 'reviver' || opcao === 'aoe';

export const MOTIVOS_FIM_TORRE = Object.freeze([
    'alvo',
    'topo',
    'derrota',
    'desistiu',
    'saiu',
    'area',
    'dia',
    'erro',
]);

export const ANDAR_100_TORRE = Object.freeze({
    pokeId: 890,
    nivel: 20000,
    nome: 'Eternatus Eternamax',
    tema: 'Veneno/Dragao',
    temaTipos: Object.freeze(['POISON', 'DRAGON']),
});

const ALVOS_SET = new Set(TORRE_ALVOS);
const MOTIVOS_SET = new Set(MOTIVOS_FIM_TORRE);
const DIA_MS = 86_400_000;
const DESLOCAMENTO_SAZONAL_MS = 3 * 3600_000;

export const ROTACAO_TORRE_DIA_ZERO = '2026-12-02';

const passoDaFaixa = (andar) => (
    andar <= 10 ? 40 : andar <= 30 ? 80 : andar <= 60 ? 160 : andar <= 90 ? 220 : 500
);

export const NIVEL_DO_ANDAR = (() => {
    const nivel = [0, 20, 40];
    for (let andar = 3; andar < TORRE_ANDARES; andar++) {
        const passo = passoDaFaixa(andar);
        nivel[andar] = nivel[andar - 1] + (andar % 10 === 0 ? 2 * passo : passo);
    }
    nivel[TORRE_ANDARES] = ANDAR_100_TORRE.nivel;
    return Object.freeze(nivel);
})();

export const andarTorreValido = (n) => Number.isSafeInteger(n) && n >= 1 && n <= TORRE_ANDARES;
export const alvoTorreValido = (n) => Number.isSafeInteger(n) && ALVOS_SET.has(n);
export const motivoFimTorreValido = (m) => typeof m === 'string' && MOTIVOS_SET.has(m);

export function custoDaTorre(alvo) {
    if (!alvoTorreValido(alvo)) return null;
    return alvo === TORRE_ANDARES ? 10 : alvo / 10;
}

export const CUSTOS_TORRE = Object.freeze(
    TORRE_ALVOS.map((alvo) => Object.freeze({ alvo, custo: custoDaTorre(alvo) })),
);

export const nivelDoAndar = (andar) => (andarTorreValido(andar) ? NIVEL_DO_ANDAR[andar] : null);
export const ehAndarDeChefe = (andar) => andarTorreValido(andar) && andar % 10 === 0;

export function tipoDoAndar(andar) {
    if (!andarTorreValido(andar)) return null;
    if (andar === TORRE_ANDARES) return 'topo';
    return andar % 10 === 0 ? 'lendario' : 'comum';
}

export function quantidadeDoAndar(andar) {
    const tipo = tipoDoAndar(andar);
    if (!tipo || tipo === 'topo') return 0;
    if (tipo === 'lendario') return TORRE_ACOMPANHANTES;
    return andar < 30 ? 50 : andar < 60 ? 30 : 20;
}

export const CHANCES_DROP_TORRE = Object.freeze({
    10: Object.freeze({ aoe: 0.01, zmove: 0.01, megaStone: 0.01, megaShiny: 0.005, mystic: 0.000005 }),
    20: Object.freeze({ aoe: 0.02, zmove: 0.02, megaStone: 0.02, megaShiny: 0.0075, mystic: 0.00001 }),
    30: Object.freeze({ aoe: 0.025, zmove: 0.025, megaStone: 0.025, megaShiny: 0.01, mystic: 0.000015 }),
    40: Object.freeze({ aoe: 0.03, zmove: 0.03, megaStone: 0.03, megaShiny: 0.0125, mystic: 0.00002 }),
    50: Object.freeze({ aoe: 0.035, zmove: 0.035, megaStone: 0.035, megaShiny: 0.0175, mystic: 0.000025 }),
    60: Object.freeze({ aoe: 0.045, zmove: 0.045, megaStone: 0.045, megaShiny: 0.0225, mystic: 0.00003 }),
    70: Object.freeze({ aoe: 0.055, zmove: 0.055, megaStone: 0.055, megaShiny: 0.0275, mystic: 0.00004 }),
    80: Object.freeze({ aoe: 0.065, zmove: 0.065, megaStone: 0.065, megaShiny: 0.0325, mystic: 0.00005 }),
    90: Object.freeze({ aoe: 0.075, zmove: 0.075, megaStone: 0.075, megaShiny: 0.0425, mystic: 0.0001 }),
    100: Object.freeze({ aoe: 0.105, zmove: 0.105, megaStone: 0.105, megaShiny: 0.0775, mystic: 0.0005 }),
});

export const ITENS_DROP_TORRE = Object.freeze({
    aoe: Object.freeze({ itemId: 40530, nome: 'AoE TM Disk Piece' }),
    zmove: Object.freeze({ itemId: 59194, nome: 'TM Disk Piece' }),
    megaStone: Object.freeze({ itemId: 70014, nome: 'Mega Stone Fragment' }),
    megaShiny: Object.freeze({ itemId: 70015, nome: 'Mega Shiny Stone Fragment' }),
    mystic: Object.freeze({ itemId: 70090, nome: 'Mystic Ticket' }),
    safari: Object.freeze({ itemId: 70095, nome: 'Safari Ticket' }),
});

export const CHANCE_SAFARI_TICKET_TORRE = 0.005;
export const chanceSafariTicketDoAndar = (andar) => CHANCES_DROP_TORRE[andar]?.megaShiny ?? 0;
const COLUNAS_DROP = Object.freeze(['aoe', 'zmove', 'megaStone', 'megaShiny', 'mystic', 'safari']);

export const DROPS_CHEFE_TORRE = Object.freeze(
    Object.fromEntries(
        Object.entries(CHANCES_DROP_TORRE).map(([andar, c]) => [
            andar,
            Object.freeze(
                COLUNAS_DROP.map((col) => Object.freeze({
                    ...ITENS_DROP_TORRE[col],
                    chance: col === 'safari' ? chanceSafariTicketDoAndar(andar) : c[col],
                })),
            ),
        ]),
    ),
);

export const dropsDoChefeTorre = (andar) => (ehAndarDeChefe(andar) ? DROPS_CHEFE_TORRE[andar] : Object.freeze([]));

export const PREMIOS_SEMANA_TORRE = Object.freeze([
    Object.freeze({ de: 1, ate: 1, diamantes: 50, selo: true }),
    Object.freeze({ de: 2, ate: 10, diamantes: 20 }),
    Object.freeze({ de: 11, ate: 100, diamantes: 5 }),
]);

export function premioDaSemanaTorre(posicao) {
    if (!Number.isSafeInteger(posicao) || posicao < 1) return null;
    const faixa = PREMIOS_SEMANA_TORRE.find((f) => posicao >= f.de && posicao <= f.ate);
    return faixa ? { diamantes: faixa.diamantes, selo: faixa.selo === true } : null;
}

export const MARCOS_TORRE = Object.freeze({
    20: Object.freeze({ titulo: 'aventureiro', looktype: 22001 }),
    60: Object.freeze({ titulo: 'desbravador', looktype: 22002 }),
    100: Object.freeze({ titulo: 'eterno', looktype: 22003 }),
});

export const ANDARES_DE_MARCO = Object.freeze(Object.keys(MARCOS_TORRE).map(Number).sort((a, b) => a - b));

export const NOMES_TITULO_TORRE = Object.freeze({
    aventureiro: 'Aventureiro',
    desbravador: 'Desbravador da Torre',
    eterno: 'O Eterno',
});

export const marcoDoAndar = (andar) => (andarTorreValido(andar) && Object.hasOwn(MARCOS_TORRE, andar) ? MARCOS_TORRE[andar] : null);

function freezeRotation(list) {
    return Object.freeze(
        list.map((rot) => Object.freeze({
            id: rot.id,
            nome: rot.nome,
            chefes: Object.freeze(
                rot.chefes.map((c) => Object.freeze({
                    andar: c.andar,
                    nivel: NIVEL_DO_ANDAR[c.andar],
                    tema: c.tema,
                    temaTipos: Object.freeze([...c.temaTipos]),
                    nomes: Object.freeze([...c.nomes]),
                    ids: Object.freeze([...c.ids]),
                })),
            ),
        })),
    );
}

export const ROTACOES_TORRE = freezeRotation([
    {
        id: 1,
        nome: 'Kanto e Johto',
        chefes: [
            { andar: 10, tema: 'Gelo', temaTipos: ['ICE'], nomes: ['Articuno'], ids: [144] },
            { andar: 20, tema: 'Eletrico', temaTipos: ['ELECTRIC'], nomes: ['Zapdos'], ids: [145] },
            { andar: 30, tema: 'Fogo', temaTipos: ['FIRE'], nomes: ['Moltres'], ids: [146] },
            { andar: 40, tema: 'Eletrico', temaTipos: ['ELECTRIC'], nomes: ['Raikou'], ids: [243] },
            { andar: 50, tema: 'Fogo', temaTipos: ['FIRE'], nomes: ['Entei'], ids: [244] },
            { andar: 60, tema: 'Agua', temaTipos: ['WATER'], nomes: ['Suicune', 'Celebi'], ids: [245, 251] },
            { andar: 70, tema: 'Fogo/Voador', temaTipos: ['FIRE', 'FLYING'], nomes: ['Ho-Oh'], ids: [250] },
            { andar: 80, tema: 'Psiquico/Voador', temaTipos: ['PSYCHIC', 'FLYING'], nomes: ['Lugia'], ids: [249] },
            { andar: 90, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Mewtwo', 'Mew'], ids: [150, 151] },
        ],
    },
    {
        id: 2,
        nome: 'Hoenn',
        chefes: [
            { andar: 10, tema: 'Pedra', temaTipos: ['ROCK'], nomes: ['Regirock'], ids: [377] },
            { andar: 20, tema: 'Gelo', temaTipos: ['ICE'], nomes: ['Regice'], ids: [378] },
            { andar: 30, tema: 'Aco', temaTipos: ['STEEL'], nomes: ['Registeel', 'Jirachi'], ids: [379, 385] },
            { andar: 40, tema: 'Dragao/Psiquico', temaTipos: ['DRAGON', 'PSYCHIC'], nomes: ['Latias'], ids: [380] },
            { andar: 50, tema: 'Dragao/Psiquico', temaTipos: ['DRAGON', 'PSYCHIC'], nomes: ['Latios'], ids: [381] },
            { andar: 60, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Deoxys'], ids: [386] },
            { andar: 70, tema: 'Terra', temaTipos: ['GROUND'], nomes: ['Groudon'], ids: [383] },
            { andar: 80, tema: 'Agua', temaTipos: ['WATER'], nomes: ['Kyogre'], ids: [382] },
            { andar: 90, tema: 'Dragao/Voador', temaTipos: ['DRAGON', 'FLYING'], nomes: ['Rayquaza'], ids: [384] },
        ],
    },
    {
        id: 3,
        nome: 'Sinnoh',
        chefes: [
            { andar: 10, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Uxie'], ids: [480] },
            { andar: 20, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Mesprit', 'Phione'], ids: [481, 489] },
            { andar: 30, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Azelf'], ids: [482] },
            { andar: 40, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Cresselia', 'Darkrai'], ids: [488, 491] },
            { andar: 50, tema: 'Fogo/Aco', temaTipos: ['FIRE', 'STEEL'], nomes: ['Heatran'], ids: [485] },
            { andar: 60, tema: 'Normal', temaTipos: ['NORMAL'], nomes: ['Regigigas'], ids: [486] },
            { andar: 70, tema: 'Agua/Dragao', temaTipos: ['WATER', 'DRAGON'], nomes: ['Palkia', 'Manaphy'], ids: [484, 490] },
            { andar: 80, tema: 'Aco/Dragao', temaTipos: ['STEEL', 'DRAGON'], nomes: ['Dialga'], ids: [483] },
            { andar: 90, tema: 'Fantasma/Dragao', temaTipos: ['GHOST', 'DRAGON'], nomes: ['Giratina', 'Arceus'], ids: [487, 493] },
        ],
    },
    {
        id: 4,
        nome: 'Unova',
        chefes: [
            { andar: 10, tema: 'Aco/Lutador', temaTipos: ['STEEL', 'FIGHTING'], nomes: ['Cobalion'], ids: [638] },
            { andar: 20, tema: 'Pedra/Lutador', temaTipos: ['ROCK', 'FIGHTING'], nomes: ['Terrakion'], ids: [639] },
            { andar: 30, tema: 'Planta/Lutador', temaTipos: ['GRASS', 'FIGHTING'], nomes: ['Virizion', 'Keldeo'], ids: [640, 647] },
            { andar: 40, tema: 'Voador', temaTipos: ['FLYING'], nomes: ['Tornadus'], ids: [641] },
            { andar: 50, tema: 'Eletrico/Voador', temaTipos: ['ELECTRIC', 'FLYING'], nomes: ['Thundurus'], ids: [642] },
            { andar: 60, tema: 'Terra/Voador', temaTipos: ['GROUND', 'FLYING'], nomes: ['Landorus', 'Meloetta'], ids: [645, 648] },
            { andar: 70, tema: 'Dragao/Gelo', temaTipos: ['DRAGON', 'ICE'], nomes: ['Kyurem'], ids: [646] },
            { andar: 80, tema: 'Dragao/Eletrico', temaTipos: ['DRAGON', 'ELECTRIC'], nomes: ['Zekrom', 'Genesect'], ids: [644, 649] },
            { andar: 90, tema: 'Dragao/Fogo', temaTipos: ['DRAGON', 'FIRE'], nomes: ['Reshiram', 'Victini'], ids: [643, 494] },
        ],
    },
    {
        id: 5,
        nome: 'Kalos e Alola',
        chefes: [
            { andar: 10, tema: 'Eletrico/Fada', temaTipos: ['ELECTRIC', 'FAIRY'], nomes: ['Tapu Koko', 'Zeraora'], ids: [785, 807] },
            { andar: 20, tema: 'Psiquico/Fada', temaTipos: ['PSYCHIC', 'FAIRY'], nomes: ['Tapu Lele'], ids: [786] },
            { andar: 30, tema: 'Planta/Fada', temaTipos: ['GRASS', 'FAIRY'], nomes: ['Tapu Bulu'], ids: [787] },
            { andar: 40, tema: 'Agua/Fada', temaTipos: ['WATER', 'FAIRY'], nomes: ['Tapu Fini', 'Volcanion'], ids: [788, 721] },
            { andar: 50, tema: 'Dragao/Terra', temaTipos: ['DRAGON', 'GROUND'], nomes: ['Zygarde', 'Diancie'], ids: [718, 719] },
            { andar: 60, tema: 'Psiquico', temaTipos: ['PSYCHIC'], nomes: ['Necrozma', 'Marshadow'], ids: [800, 802] },
            { andar: 70, tema: 'Fada', temaTipos: ['FAIRY'], nomes: ['Xerneas', 'Magearna'], ids: [716, 801] },
            { andar: 80, tema: 'Sombrio/Voador', temaTipos: ['DARK', 'FLYING'], nomes: ['Yveltal', 'Hoopa'], ids: [717, 720] },
            { andar: 90, tema: 'Psiquico/Aco', temaTipos: ['PSYCHIC', 'STEEL'], nomes: ['Solgaleo', 'Lunala'], ids: [791, 792] },
        ],
    },
    {
        id: 6,
        nome: 'Galar e Paldea',
        chefes: [
            { andar: 10, tema: 'Sombrio/Planta', temaTipos: ['DARK', 'GRASS'], nomes: ['Wo-Chien'], ids: [1001] },
            { andar: 20, tema: 'Sombrio/Gelo', temaTipos: ['DARK', 'ICE'], nomes: ['Chien-Pao'], ids: [1002] },
            { andar: 30, tema: 'Sombrio/Terra', temaTipos: ['DARK', 'GROUND'], nomes: ['Ting-Lu'], ids: [1003] },
            { andar: 40, tema: 'Sombrio/Fogo', temaTipos: ['DARK', 'FIRE'], nomes: ['Chi-Yu'], ids: [1004] },
            { andar: 50, tema: 'Eletrico', temaTipos: ['ELECTRIC'], nomes: ['Regieleki', 'Regidrago'], ids: [894, 895] },
            { andar: 60, tema: 'Gelo', temaTipos: ['ICE'], nomes: ['Glastrier', 'Spectrier'], ids: [896, 897] },
            { andar: 70, tema: 'Lutador', temaTipos: ['FIGHTING'], nomes: ['Zamazenta', 'Kubfu'], ids: [889, 891] },
            { andar: 80, tema: 'Fada', temaTipos: ['FAIRY'], nomes: ['Zacian', 'Calyrex'], ids: [888, 898] },
            { andar: 90, tema: 'Lutador/Dragao', temaTipos: ['FIGHTING', 'DRAGON'], nomes: ['Koraidon', 'Miraidon'], ids: [1007, 1008] },
        ],
    },
]);

export const TORRE_ROTACOES = ROTACOES_TORRE.length;
export const rotacaoTorreValida = (r) => Number.isSafeInteger(r) && r >= 1 && r <= TORRE_ROTACOES;

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
function ehChaveDeDiaTorre(dia) {
    if (typeof dia !== 'string' || !RE_DIA.test(dia)) return false;
    const d = new Date(`${dia}T12:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === dia;
}

const modulo = (n, m) => ((n % m) + m) % m;
const diasDaChave = (dia) => Math.round(Date.parse(`${dia}T00:00:00Z`) / DIA_MS);

/**
 * Calcula a chave YYYY-MM-DD do dia da Torre (vira diariamente as 18:00 BRT / 21:00 UTC).
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {string} Chave YYYY-MM-DD.
 */
export function chaveDoDiaTorre(nowMs = Date.now()) {
    const t = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    return new Date(t + DESLOCAMENTO_SAZONAL_MS).toISOString().slice(0, 10);
}

/**
 * Calcula o timestamp da proxima virada diaria da Torre (18:00 BRT / 21:00 UTC).
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {number} Timestamp Unix em ms.
 */
export function proximaViradaTorre(nowMs = Date.now()) {
    const chave = chaveDoDiaTorre(nowMs);
    const inicio = Date.parse(`${chave}T00:00:00Z`) - DESLOCAMENTO_SAZONAL_MS;
    return inicio + DIA_MS;
}

/**
 * Indica se faltam menos de 30 minutos para a virada das 18h BRT (risco de cortar a subida).
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {boolean} True quando proximo da virada.
 */
export function torrePedeConfirmacao(nowMs = Date.now()) {
    const t = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    return proximaViradaTorre(t) - t < TORRE_CONFIRMAR_ANTES_DO_RESET_MS;
}

export function rotacaoDaChave(dia) {
    if (!ehChaveDeDiaTorre(dia)) return null;
    return 1 + modulo(diasDaChave(dia) - diasDaChave(ROTACAO_TORRE_DIA_ZERO), TORRE_ROTACOES);
}

export function rotacaoDoDia(nowMs = Date.now()) {
    return rotacaoDaChave(chaveDoDiaTorre(nowMs));
}

/**
 * Retorna os chefes e chances de drop de uma rotacao (andares 10..90 + Eternatus no 100).
 * @param {number} rotacao Numero da rotacao (1..6).
 * @returns {{ id: number, nome: string, bosses: Array<object> } | null} Resumo da rotacao.
 */
export function getTowerRotationSummary(rotacao) {
    const r = Number(rotacao);
    if (!rotacaoTorreValida(r)) return null;
    const raw = ROTACOES_TORRE[r - 1];
    const bosses = raw.chefes.map((c) => ({
        ...c,
        drops: dropsDoChefeTorre(c.andar),
    }));
    bosses.push({
        andar: TORRE_ANDARES,
        nivel: ANDAR_100_TORRE.nivel,
        tema: ANDAR_100_TORRE.tema,
        temaTipos: ANDAR_100_TORRE.temaTipos,
        nomes: [ANDAR_100_TORRE.nome],
        ids: [ANDAR_100_TORRE.pokeId],
        drops: dropsDoChefeTorre(TORRE_ANDARES),
    });
    return {
        id: raw.id,
        nome: raw.nome,
        bosses,
    };
}

/**
 * Normaliza o payload `info` recebido no frame `{ t: 'torre', info }`.
 * @param {object} rawInfo Objeto bruto de `m.info`.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {object|null} Estrutura limpa da Torre ou null se invalida.
 */
export function normalizeTowerInfo(rawInfo, nowMs = Date.now()) {
    if (!rawInfo || typeof rawInfo !== 'object') return null;
    const rot = Number(rawInfo.rotacao);
    if (!rotacaoTorreValida(rot)) return null;
    const hoje = rawInfo.hoje && typeof rawInfo.hoje === 'object'
        ? {
            alvo: Number(rawInfo.hoje.alvo) || 0,
            andar: Number(rawInfo.hoje.andar) || 0,
            andarMax: Number(rawInfo.hoje.andarMax) || 0,
            motivo: motivoFimTorreValido(rawInfo.hoje.motivo) ? rawInfo.hoje.motivo : null,
        }
        : null;
    const recAndar = Number(rawInfo.recordeSemana?.andar);
    const rec = rawInfo.recordeSemana && andarTorreValido(recAndar)
        ? {
            andar: recAndar,
            posicao: Number.isSafeInteger(Number(rawInfo.recordeSemana.posicao)) ? Number(rawInfo.recordeSemana.posicao) : null,
            tempoMs: rawInfo.recordeSemana.tempoMs != null
                && Number.isSafeInteger(Number(rawInfo.recordeSemana.tempoMs))
                && Number(rawInfo.recordeSemana.tempoMs) >= 0
                ? Number(rawInfo.recordeSemana.tempoMs)
                : null,
        }
        : null;
    const virada = Number(rawInfo.proximaVirada);
    const rotAmanha = Number(rawInfo.rotacaoAmanha);
    return {
        rotacao: rot,
        rotacaoAmanha: rotacaoTorreValida(rotAmanha) ? rotAmanha : (rot % TORRE_ROTACOES) + 1,
        proximaVirada: Number.isFinite(virada) && virada > 0 ? virada : proximaViradaTorre(nowMs),
        ligada: rawInfo.ligada === true,
        usadaHoje: rawInfo.usadaHoje === true,
        ativa: rawInfo.ativa === true,
        hoje,
        tokens: Math.max(0, Math.floor(Number(rawInfo.tokens) || 0)),
        recordeSemana: rec,
        marcos: (Array.isArray(rawInfo.marcos) ? rawInfo.marcos : [])
            .map(Number)
            .filter((a) => ANDARES_DE_MARCO.includes(a)),
    };
}

/**
 * Calcula o tempo liquido acumulado da subida atual da Torre.
 * @param {object|null} torreState Campo `state.torre`.
 * @param {number} [nowMs=Date.now()] Timestamp sincronizado com o servidor.
 * @returns {number} Tempo em ms.
 */
export function computeTowerElapsedMs(torreState, nowMs = Date.now()) {
    if (!torreState || typeof torreState !== 'object') return 0;
    const base = Math.max(0, Number(torreState.tempoMs) || 0);
    const rawDesde = torreState.trechoEm;
    const desde = Number(rawDesde);
    if (rawDesde != null && rawDesde !== '' && typeof rawDesde !== 'boolean' && Number.isFinite(desde)) {
        const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
        return base + Math.max(0, now - desde);
    }
    return base;
}

/**
 * Recomenda o maior alvo seguro dentro da Torre considerando o nivel da equipe e Boss Tokens disponiveis.
 * @param {object|null} state Estado atual do jogador.
 * @param {number} [availableTokens] Quantidade de Boss Tokens utilizaveis.
 * @returns {number|null} Alvo recomendado (10, 20, 30, 40, 50, 60 ou 100) ou null se sem tokens.
 */
export function suggestSafeTowerTarget(state, availableTokens = null) {
    const rawTokens = availableTokens != null
        ? Number(availableTokens)
        : Number(state?.items?.[TORRE_TOKEN_ID] ?? state?.items?.[String(TORRE_TOKEN_ID)] ?? 0);
    const tokens = Math.max(0, Math.floor(Number.isFinite(rawTokens) ? rawTokens : 0));
    if (tokens < 1) return null;

    const team = (Array.isArray(state?.pokemons) ? state.pokemons : [])
        .filter((p) => p && p.slot != null)
        .map((p) => Number(p.level ?? p.nivel ?? 1))
        .filter((lv) => Number.isFinite(lv) && lv > 0)
        .sort((a, b) => b - a);

    const stateLv = Number(state?.level);
    const topLevel = team[0] ?? (Number.isFinite(stateLv) ? stateLv : 0);
    const topSlice = team.slice(0, 3);
    const avgLevel = topSlice.length > 0
        ? topSlice.reduce((acc, lv) => acc + lv, 0) / topSlice.length
        : topLevel;
    const effLevel = Math.round(topLevel * 0.65 + avgLevel * 0.35);

    let chosen = null;
    for (const alvo of TORRE_ALVOS) {
        const custo = custoDaTorre(alvo);
        if (custo == null || custo > tokens) continue;
        const reqNivel = nivelDoAndar(alvo) || 0;
        if (reqNivel <= effLevel * 1.15) {
            chosen = alvo;
        }
    }
    if (chosen != null) return chosen;
    if (effLevel >= 150 && tokens >= 1) return 10;
    return null;
}

function hpRatioOf(pk) {
    if (!pk || pk.morto) return 0;
    const hp = Number(pk.hp);
    if (Number.isFinite(hp) && hp <= 0) return 0;
    const maxHp = Number(pk.maxHp ?? pk.hpMax ?? 0);
    if (maxHp <= 0) return pk.hp === 0 ? 0 : 1;
    return Math.max(0, Math.min(1, (Number.isFinite(hp) ? hp : maxHp) / maxHp));
}

function lookupSpecies(catalog, speciesId) {
    const id = Number(speciesId);
    if (!catalog || !Number.isFinite(id) || id <= 0) return null;
    const sources = [catalog.speciesById, catalog.byId, catalog.pokemonById];
    for (const src of sources) {
        if (!src) continue;
        if (src instanceof Map && src.has(id)) return src.get(id);
        if (typeof src === 'object') {
            const hit = src[id] ?? src[String(id)];
            if (hit) return hit;
        }
    }
    return null;
}

function resolveTypes(pk, catalog) {
    const esp = lookupSpecies(catalog, pk?.speciesId ?? pk?.pokeId);
    const raw = [];
    if (Array.isArray(pk?.tipos)) raw.push(...pk.tipos);
    if (pk?.type1) raw.push(pk.type1);
    if (pk?.type2) raw.push(pk.type2);
    if (esp?.type1) raw.push(esp.type1);
    if (esp?.type2) raw.push(esp.type2);
    if (Array.isArray(esp?.tipos)) raw.push(...esp.tipos);
    return [...new Set(raw.filter(Boolean).map((t) => String(t).toUpperCase()))];
}

function typeMultiplier(atk, def1, def2, typeChart) {
    if (!typeChart || !atk || !def1) return 1;
    const a = String(atk).toUpperCase();
    const row = typeChart[a] ?? typeChart[atk] ?? null;
    if (!row || typeof row !== 'object') return 1;
    const step = (def) => {
        if (!def) return 1;
        const d = String(def).toUpperCase();
        const raw = row[d] ?? row[def];
        const parsed = Number(raw);
        return raw !== undefined && raw !== null && Number.isFinite(parsed) ? parsed : 1;
    };
    let mult = step(def1);
    if (def2 && String(def2).toUpperCase() !== String(def1).toUpperCase()) {
        mult *= step(def2);
    }
    return mult;
}

function getBossThemeTypesForFloor(andar, rotacao) {
    if (!ehAndarDeChefe(andar)) return [];
    if (andar === TORRE_ANDARES) return [...ANDAR_100_TORRE.temaTipos];
    const r = rotacaoTorreValida(Number(rotacao)) ? Number(rotacao) : 1;
    const chefe = ROTACOES_TORRE[r - 1]?.chefes?.find((c) => c.andar === andar);
    return chefe ? [...chefe.temaTipos] : [];
}

const nextCooldownAt = (nowMs, baseMs, humanPace, opts) => (
    nowMs + (humanPace?.enabled ? humanPace.cooldown(baseMs, opts) : baseMs)
);
const cooldownReady = (nowMs, lastAt, nextAt, baseMs) => {
    if (nowMs - Number(lastAt || 0) < baseMs) return false;
    if (nextAt != null && nowMs < Number(nextAt)) return false;
    return true;
};

/**
 * Gerencia trocas de Pokemon ativo dentro da Torre (onde pocoes e revives sao bloqueados):
 * preserva Pokemon em HP <= 22% antes de cair e prioriza resistencia contra chefes de andar 10..100.
 * @param {object} state Estado do jogador.
 * @param {object} [opts={}] towerInfo, catalog, config, tracker, nowMs e humanPace.
 * @returns {Array<object>} Acoes WS (`team.active`).
 */
export function evaluateTowerTeamSwap(state, { towerInfo = null, catalog = {}, config = {}, tracker = {}, nowMs = Date.now(), humanPace = null } = {}) {
    if (!state?.torre || state.torre.auto || config?.autoTowerTeamSwap === false || !Array.isArray(state.pokemons)) return [];
    const lastSwapAt = Number(tracker?.lastTeamSwapAt || 0);
    if (nowMs - lastSwapAt < 3000) return [];

    const aliveTeam = state.pokemons.filter((p) => p && p.id != null && p.slot != null && hpRatioOf(p) > 0);
    if (aliveTeam.length === 0) return [];

    const activeRaw = state.activeId ?? state.activePokemonId;
    const activeIdStr = activeRaw != null ? String(activeRaw) : null;
    const active = activeIdStr != null
        ? (state.pokemons.find((p) => p && p.id != null && String(p.id) === activeIdStr) || null)
        : null;
    const candidates = active ? aliveTeam.filter((p) => String(p.id) !== String(active.id)) : aliveTeam;
    if (candidates.length === 0) return [];

    const floor = Number(state.torre.andar || 1);
    const rot = towerInfo?.rotacao ?? rotacaoDoDia(nowMs) ?? 1;
    const bossTypes = getBossThemeTypesForFloor(floor, rot);
    const typeChart = catalog?.typeChart || null;

    const activeHp = active ? hpRatioOf(active) : 0;
    const activeDown = !active || activeHp <= 0;
    const nextSwapAt = Number(tracker?.nextTowerSwapAt || (lastSwapAt + 3000));
    if (!activeDown && nowMs < nextSwapAt) return [];
    const activeLowHp = !activeDown && activeHp <= 0.22 && candidates.some((c) => hpRatioOf(c) >= 0.45);

    const worstTakenBy = (pk) => {
        if (!typeChart || bossTypes.length === 0) return 1;
        const pTypes = resolveTypes(pk, catalog);
        if (pTypes.length === 0) return 1;
        return Math.max(...bossTypes.map((bt) => typeMultiplier(bt, pTypes[0], pTypes[1], typeChart)));
    };

    const activeWeakInBoss = !activeDown && bossTypes.length > 0 && typeChart
        ? worstTakenBy(active) >= 2 && candidates.some((c) => hpRatioOf(c) >= 0.5 && worstTakenBy(c) < 2)
        : false;

    if (!activeDown && !activeLowHp && !activeWeakInBoss) return [];

    const scoreCandidate = (pk) => {
        const hpScore = hpRatioOf(pk) * 200;
        const lvRaw = Number(pk.level ?? pk.nivel ?? 1);
        const lv = Math.min(2000, (Number.isFinite(lvRaw) && lvRaw > 0 ? lvRaw : 1) * 0.5);
        const pot = (Number(pk.potencia || 1) || 1) * 15;
        let matchBonus = 0;
        if (bossTypes.length > 0 && typeChart) {
            const worst = worstTakenBy(pk);
            if (worst <= 0.5) matchBonus += 1200;
            else if (worst < 2) matchBonus += 400;
            else matchBonus -= 600;
        }
        return matchBonus + hpScore + lv + pot;
    };

    // Só entra quem resolve o motivo da troca; senão a próxima checagem (3 s) trocaria de novo.
    const healthy = candidates.filter((c) => hpRatioOf(c) >= 0.45);
    const resistant = candidates.filter((c) => hpRatioOf(c) >= 0.5 && worstTakenBy(c) < 2);
    let pool = candidates;
    if (!activeDown) pool = activeWeakInBoss ? resistant : healthy;
    pool.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const chosen = pool[0];
    if (!chosen) return [];

    if (tracker) {
        tracker.lastTeamSwapAt = nowMs;
        tracker.nextTowerSwapAt = nextCooldownAt(nowMs, 3000, humanPace, { minExtra: 0.08, maxExtra: 0.65 });
    }
    return [{ t: 'team.active', pokemonId: chosen.id }];
}

/**
 * Boss Token guardado para a Raid: a inscrição custa 1 do mesmo item que paga a Torre.
 * Vale com a inscrição automática ligada enquanto a conta não está inscrita. Depois que as inscrições
 * fecham, o token volta a ficar guardado, agora para a próxima edição. Sem dado da Raid, guarda.
 * @param {object} [config] Config (autoRaidEnroll).
 * @param {object|null} [raid] Estado da Raid enviado pelo jogo.
 * @param {number} [nowMs] Agora no relógio do servidor.
 * @returns {number} 1 ou 0.
 */
export function raidTokenReserve(config = {}, raid = null, nowMs = Date.now()) {
    if (config?.autoRaidEnroll !== true) return 0;
    const closesAt = Number(raid?.edicao?.inscricoesAte) || 0;
    const enrolled = Boolean(raid?.eu?.inscrito ?? raid?.inscrito);
    return enrolled && !(closesAt > 0 && nowMs >= closesAt) ? 0 : 1;
}

/** Boss Tokens que a Torre automática não gasta: a maior entre a reserva escolhida e a da Raid. */
export function towerTokenReserve(config = {}, raid = null, nowMs = Date.now()) {
    return Math.max(0, Math.floor(Number(config?.autoTowerReserveTokens) || 0), raidTokenReserve(config, raid, nowMs));
}

const TOWER_PENDING_MS = 60_000;
const TOWER_PENDING_MAX_MS = 10 * 60_000;
const AUTO_TOWER_HEAL_WAIT_MS = 30_000; // espera máxima pela cura do Centro antes da subida do dia
const AUTO_TOWER_REFUSAL_MS = 10_000; // sem entrar nesse tempo, o jogo recusou
const AUTO_TOWER_MAX_REFUSALS = 2;
const AUTO_TOWER_REST_MS = 30 * 60_000;

/** Alguém da equipe caído ou sem a vida cheia. Vida ausente não conta, para a conta não ficar presa. */
function towerTeamHurt(state) {
    return (Array.isArray(state.pokemons) ? state.pokemons : []).some((p) => p && p.slot != null
        && (p.morto === true || (p.hp != null && Number(p.maxHp) > 0 && Number(p.hp) < Number(p.maxHp))));
}

/** Conta as recusas seguidas da entrada automática; zera quando a Torre abre ou vira o dia dela. */
function autoTowerResting(tracker, nowMs) {
    const day = chaveDoDiaTorre(nowMs);
    if (tracker.autoTowerEntry?.day !== day) tracker.autoTowerEntry = { day, sentAt: 0, refusals: 0, until: 0, warned: false };
    const auto = tracker.autoTowerEntry;
    if (auto.sentAt && nowMs - auto.sentAt >= AUTO_TOWER_REFUSAL_MS) {
        auto.sentAt = 0;
        auto.refusals += 1;
        if (auto.refusals >= AUTO_TOWER_MAX_REFUSALS) {
            auto.until = nowMs + AUTO_TOWER_REST_MS;
            tracker.towerInfoStale = true;
            if (!auto.warned) {
                auto.warned = true;
                tracker.towerNotice = 'Torre automática: o jogo recusou a entrada 2 vezes seguidas. Nova tentativa a cada 30 minutos.';
            }
        }
    }
    return nowMs < auto.until;
}

/**
 * Orquestra o fluxo de entrada em 2 passos na Torre (ir ao Centro -> entrar com `torre.entrar`),
 * suportando pedido manual (`tracker.towerPendingEntry`) e automacao diaria (`config.autoTowerEnabled`).
 * @param {object} state Estado do jogador.
 * @param {object} [opts={}] towerInfo, raid, config, tracker, nowMs, combatLockMs e hasCatchPriority.
 * @returns {Array<object>} Acoes WS (`centro.ir` ou `torre.entrar`).
 */
export function evaluateAutoTowerEntry(
    state,
    {
        towerInfo = null,
        raid = state?.raid ?? null,
        config = {},
        tracker = {},
        nowMs = Date.now(),
        combatLockMs = 0,
        hasCatchPriority = false,
        humanPace = null,
    } = {},
) {
    if (!state || !tracker) return [];

    if (state.torre) {
        tracker.towerPendingEntry = null;
        tracker.autoTowerEntry = null;
        return [];
    }

    if (tracker.towerPendingEntry) {
        const entry = tracker.towerPendingEntry;
        const requestedAt = Number(entry.requestedAt || 0);
        // O pedido da pessoa não vence enquanto a conta está presa em combate ou captura (até 10 min).
        if (entry.manual === true && state.noCentro !== true && (combatLockMs > 0 || hasCatchPriority)) entry.idleSince = nowMs;
        if (nowMs - Math.max(requestedAt, Number(entry.idleSince || 0)) > TOWER_PENDING_MS || nowMs - requestedAt > TOWER_PENDING_MAX_MS) {
            tracker.towerPendingEntry = null;
            if (entry.manual === true) {
                tracker.towerNotice = `Torre Eterna: a entrada agendada no Andar ${entry.target} expirou. Peça a entrada de novo.`;
            }
        }
    }
    const pending = tracker.towerPendingEntry;
    if (pending && pending.manual !== true && (
        config?.autoTowerEnabled !== true
        || !towerInfo?.ligada
        || towerInfo.ativa
        || towerInfo.usadaHoje
    )) {
        tracker.towerPendingEntry = null;
        return [];
    }
    if (pending) {
        const isManual = pending.manual === true;
        if (state.noCentro === true) {
            if (nowMs < Number(state.centroLivreEm || 0)) return [];
            if (!isManual && towerTeamHurt(state)) {
                pending.healUntil ??= nowMs + AUTO_TOWER_HEAL_WAIT_MS;
                if (nowMs < pending.healUntil) {
                    pending.idleSince = nowMs;
                    return [];
                }
            }
            if (!isManual && humanPace?.enabled) {
                if (!pending.readyAt) {
                    pending.readyAt = nowMs;
                    pending.readyPauseMs = humanPace.centerReadyPause();
                }
                if (nowMs - pending.readyAt < Number(pending.readyPauseMs || 0)) return [];
            }
            const enterReady = isManual
                ? nowMs - Number(tracker.lastTowerEnterSentAt || 0) >= 12_000
                : cooldownReady(nowMs, tracker.lastTowerEnterSentAt, tracker.nextTowerEnterSentAt, 12_000);
            if (!enterReady) return [];
            tracker.lastTowerEnterSentAt = nowMs;
            tracker.nextTowerEnterSentAt = nextCooldownAt(nowMs, 12_000, isManual ? null : humanPace, { maxExtra: 0.55 });
            if (!isManual) {
                tracker.lastAutoTowerTryAt = nowMs;
                tracker.nextAutoTowerTryAt = nextCooldownAt(nowMs, 60_000, humanPace, { maxExtra: 0.45 });
            }
            const target = Number(pending.target);
            tracker.towerPendingEntry = null;
            if (!isManual && tracker.autoTowerEntry) tracker.autoTowerEntry.sentAt = nowMs;
            return alvoTorreValido(target) ? [{ t: 'torre.entrar', alvo: target, auto: false }] : [];
        }
        if (combatLockMs > 0 || hasCatchPriority) return [];
        const centerReady = isManual
            ? nowMs - Number(tracker.lastTowerCenterAt || 0) >= 5_000
            : cooldownReady(nowMs, tracker.lastTowerCenterAt, tracker.nextTowerCenterAt, 5_000);
        if (!centerReady) return [];
        tracker.lastTowerCenterAt = nowMs;
        tracker.nextTowerCenterAt = nextCooldownAt(nowMs, 5_000, isManual ? null : humanPace, { maxExtra: 0.65 });
        return [{ t: 'centro.ir' }];
    }

    if (config?.autoTowerEnabled !== true) return [];
    if (!towerInfo?.ligada || towerInfo.ativa || towerInfo.usadaHoje) return [];
    if (humanPace?.enabled) {
        const towerDay = chaveDoDiaTorre(nowMs);
        const towerDayStart = proximaViradaTorre(nowMs) - DIA_MS;
        const offsetMs = humanPace.dailyWindowOffset('towerDay', towerDay);
        if (nowMs >= towerDayStart && nowMs - towerDayStart < offsetMs) return [];
    }
    if (Number(tracker.pendingTimedEntryUntil) > nowMs || tracker.bossPendingEntry || tracker.trainerTeamSwapPending || tracker?.manualCenter === true) return [];
    if (
        state.boss?.arena
        || state.safari?.dentro
        || Number(state.safari?.ate ?? state.safari?.fim ?? state.safari?.prazo ?? 0) > nowMs
        || state.casa?.dentro
        || state.mistico
    ) {
        return [];
    }
    if (config.autoTowerAvoidNearReset !== false && torrePedeConfirmacao(nowMs)) return [];
    if (autoTowerResting(tracker, nowMs)) return [];
    if (!cooldownReady(nowMs, tracker.lastAutoTowerTryAt, tracker.nextAutoTowerTryAt, 60_000)) return [];

    const hasTeam = Array.isArray(state.pokemons) && state.pokemons.some((p) => p && p.slot != null);
    if (!hasTeam) return [];

    const rawTokensNum = Number(state.items?.[TORRE_TOKEN_ID] ?? towerInfo.tokens ?? 0);
    const rawTokens = Math.max(0, Math.floor(Number.isFinite(rawTokensNum) ? rawTokensNum : 0));
    const usable = Math.max(0, rawTokens - towerTokenReserve(config, raid, nowMs));

    const target = config.autoTowerTarget === 'auto' || !config.autoTowerTarget
        ? suggestSafeTowerTarget(state, usable)
        : Number(config.autoTowerTarget);
    const custo = custoDaTorre(target);
    if (custo == null || usable < custo) return [];

    if (state.noCentro === true) {
        if (nowMs < Number(state.centroLivreEm || 0)) return [];
        if (towerTeamHurt(state)) {
            tracker.towerPendingEntry = { target, manual: false, requestedAt: nowMs, healUntil: nowMs + AUTO_TOWER_HEAL_WAIT_MS };
            return [];
        }
        if (humanPace?.enabled) {
            const pauseMs = humanPace.centerReadyPause();
            if (pauseMs > 0) {
                tracker.towerPendingEntry = { target, manual: false, requestedAt: nowMs, readyAt: nowMs, readyPauseMs: pauseMs };
                return [];
            }
        }
        tracker.lastAutoTowerTryAt = nowMs;
        tracker.nextAutoTowerTryAt = nextCooldownAt(nowMs, 60_000, humanPace, { maxExtra: 0.45 });
        tracker.lastTowerEnterSentAt = nowMs;
        tracker.nextTowerEnterSentAt = nextCooldownAt(nowMs, 12_000, humanPace, { maxExtra: 0.55 });
        tracker.autoTowerEntry.sentAt = nowMs;
        return [{ t: 'torre.entrar', alvo: target, auto: false }];
    }

    if (combatLockMs > 0 || hasCatchPriority) return [];
    tracker.lastAutoTowerTryAt = nowMs;
    tracker.nextAutoTowerTryAt = nextCooldownAt(nowMs, 60_000, humanPace, { maxExtra: 0.45 });
    tracker.lastTowerCenterAt = nowMs;
    tracker.nextTowerCenterAt = nextCooldownAt(nowMs, 5_000, humanPace, { maxExtra: 0.65 });
    tracker.towerPendingEntry = { target, manual: false, requestedAt: nowMs };
    return [{ t: 'centro.ir' }];
}

/**
 * Seleciona e confirma automaticamente a vantagem apos limpar um andar da Torre Eterna.
 * Em andares comuns escolhe entre +10% dano ou -10% dano recebido; apos chefes entre cura, reviver ou AoE 3x3.
 * @param {object|null} state Estado atual do jogador.
 * @param {object} [opts={}] config, tracker, nowMs e waitMs (tempo minimo com a escolha aberta antes de responder).
 * @returns {Array<object>} Acao WS (`torre.escolher`) ou lista vazia.
 */
export function evaluateTowerChoice(state, { config = {}, tracker = {}, nowMs = Date.now(), waitMs = 0 } = {}) {
    // No Automático do jogo, quem escolhe a vantagem é o robô dele.
    if (!state?.torre?.escolha || state.torre.auto || state.noCentro === true || config?.autoTowerChoice === false) return [];
    const esc = state.torre.escolha;
    if (!esc || (esc.tipo !== 'comum' && esc.tipo !== 'chefe')) return [];

    const andar = Number(state.torre.andar) || 0;
    const ate = Number(esc.ate) || 0;
    if (ate > 0 && Number.isFinite(Number(nowMs)) && Number(nowMs) >= ate) return [];
    const key = `${andar}:${ate}`;
    if (tracker && tracker.lastTowerChoiceKey === key) return [];
    if (tracker && waitMs > 0) {
        if (tracker.towerChoiceSeen?.key !== key) tracker.towerChoiceSeen = { key, at: nowMs };
        const closing = ate > 0 && ate - nowMs <= waitMs;
        if (!closing && nowMs - tracker.towerChoiceSeen.at < waitMs) return [];
    }

    const team = (Array.isArray(state.pokemons) ? state.pokemons : [])
        .filter((p) => p && p.id != null && p.slot != null);
    const alive = team.filter((p) => hpRatioOf(p) > 0);
    const dead = team.filter((p) => hpRatioOf(p) <= 0);
    const avgAliveHp = alive.length > 0
        ? alive.reduce((s, p) => s + hpRatioOf(p), 0) / alive.length
        : 0;
    const activeRaw = state.activeId ?? state.activePokemonId;
    const activeIdStr = activeRaw != null ? String(activeRaw) : null;
    const active = (activeIdStr != null ? alive.find((p) => String(p.id) === activeIdStr) : null) || alive[0] || null;

    if (esc.tipo === 'comum') {
        const opcao = avgAliveHp < 0.55 || (active && hpRatioOf(active) < 0.45) ? 'defesa' : 'dano';
        if (tracker) tracker.lastTowerChoiceKey = key;
        return [{ t: 'torre.escolher', opcao }];
    }

    const aoeIds = new Set((Array.isArray(state.torre.aoe) ? state.torre.aoe : []).map(String));
    const pkLevel = (p) => {
        const v = Number(p?.level ?? p?.nivel ?? 0);
        return Number.isFinite(v) ? v : 0;
    };
    const pkPot = (p) => {
        const v = Number(p?.potencia);
        return Number.isFinite(v) && v > 0 ? v : 1;
    };
    const sortByPower = (arr) => [...arr].sort(
        (a, b) => (pkLevel(b) - pkLevel(a)) || (pkPot(b) - pkPot(a)),
    );
    const aliveSorted = sortByPower(alive);
    const aoeCandidates = aliveSorted.filter((p) => !aoeIds.has(String(p.id)));
    const deadCandidates = sortByPower(dead);

    let action;
    if (aoeCandidates.length > 0 && deadCandidates.length === 0 && avgAliveHp >= 0.65) {
        action = { t: 'torre.escolher', opcao: 'aoe', pokemonId: aoeCandidates[0].id };
    } else if (deadCandidates.length > 0 && (
        alive.length <= 2
        || pkLevel(deadCandidates[0]) >= pkLevel(aliveSorted[0])
    )) {
        action = { t: 'torre.escolher', opcao: 'reviver', pokemonId: deadCandidates[0].id };
    } else if (avgAliveHp < 0.85 && alive.length > 0) {
        action = { t: 'torre.escolher', opcao: 'cura' };
    } else if (aoeCandidates.length > 0) {
        action = { t: 'torre.escolher', opcao: 'aoe', pokemonId: aoeCandidates[0].id };
    } else if (deadCandidates.length > 0 && avgAliveHp >= 1) { // com todos cheios, a cura não faria nada
        action = { t: 'torre.escolher', opcao: 'reviver', pokemonId: deadCandidates[0].id };
    } else {
        action = { t: 'torre.escolher', opcao: 'cura' };
    }

    if (tracker) tracker.lastTowerChoiceKey = key;
    return [action];
}
