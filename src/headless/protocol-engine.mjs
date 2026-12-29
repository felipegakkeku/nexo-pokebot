// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { duracaoDoSafariMs, isProtectedSpecial, SAFARI_BONUS_A_CADA, TETO_COLECAO } from './pvp-meta.mjs';
import { recordPvpMatch, evaluatePvpMonitor } from './pvp-monitor.mjs';
import { TORRE_TOKEN_ID, evaluateTowerTeamSwap } from './tower-engine.mjs';
import { OUTLAND_TIERS } from './native-hunt-analyser.mjs';
import { DEFAULT_BALL_PRICES, pickHeadlessBallForCorpse } from './ball-selection.mjs';
import { hasActiveVip } from './screen-rules.mjs';
import { gameOwns } from './game-automations.mjs';
import { HEAL_ITEMS, keepsHealItem, noteHealChanges } from './native-heal.mjs';
import { getHousePokemonIds } from './trainer-sniper.mjs';
import { pvpFormationIds, readPvpFormations, readPvpSlotInUse } from './pvp-formations.mjs';

export { BALL_IDS, DEFAULT_BALL_PRICES, pickHeadlessBallForCorpse } from './ball-selection.mjs';

export const DEFAULT_WS_URL = 'wss://pokeidle.io';
export const DEFAULT_ORIGIN = 'https://pokeidle.io';

export const GATEWAY_ONLY_TYPES = Object.freeze([
    'chat',
    'chat.historico',
    'chat.del',
    'chat.fixadas',
    'chat.fixada',
    'chat.interrompido',
    'chat.aviso',
    'shiny.captura',
    'lendario.captura',
    'drop.raro',
    'mg',
    'pong',
    'sessao.renovada',
]);
const GATEWAY_ONLY_SET = new Set(GATEWAY_ONLY_TYPES);

/**
 * Indica se um tipo de mensagem recebida deve renovar o watchdog da conexao.
 * @param {string} type Tipo `t` do frame WebSocket.
 * @returns {boolean} True quando o frame deve renovar o vigia.
 */
export function renovaOVigia(type) {
    return !GATEWAY_ONLY_SET.has(String(type || ''));
}

/**
 * Calcula o atraso de reconexao com backoff exponencial e jitter,
 * usando janela ampliada no reinicio do servidor (close code 1012).
 * @param {object} [params] Parametros: attempt, code e rand.
 * @returns {number} Atraso em milissegundos.
 */
export function computeReconnectDelay({ attempt = 1, code = 0, rand = Math.random } = {}) {
    const att = Number.isFinite(Number(attempt)) ? Number(attempt) : 1;
    const rawRand = typeof rand === 'function' ? Number(rand()) : Math.random();
    const r = Number.isFinite(rawRand) ? Math.min(1, Math.max(0, rawRand)) : 0.5;
    if (att <= 1) {
        if (code === 1012) return Math.round(1000 + r * 14_000);
        return Math.round(800 + r * 1700);
    }
    const cap = Math.min(30_000, 2000 * (2 ** (att - 2)));
    return Math.round(cap / 2 + r * (cap / 2));
}

export const ITEM_IDS = Object.freeze({
    SMALL_POTION: 200,
    GREAT_POTION: 201,
    ULTRA_POTION: 202,
    HYPER_POTION: 203,
    ULTIMATE_POTION: 204,
    REVIVE: 205,
    MAX_REVIVE: 206,
    GOLDEN_POTION: 70070,
});
export const DEFAULT_ITEM_PRICES = Object.freeze({
    200: 50,
    201: 150,
    202: 400,
    203: 800,
    204: 1500,
    205: 600,
    206: 5000,
    70070: 2500,
});

// Cura de cada poção (HP fixo), conforme /assets/items.json do jogo.
export const POTION_HEAL = Object.freeze({ 200: 60, 201: 150, 202: 400, 203: 1000, 204: 3000 });
// A Golden Potion cura 50% do HP máximo (confirmado pelo usuário) e custa 2500.
export const GOLDEN_HEAL_PCT = 0.5;
const GOLDEN_RECOMMENDED_ABOVE_HP = 3000;
export const POTION_NAMES = Object.freeze({ 200: 'Small Potion', 201: 'Great Potion', 202: 'Ultra Potion', 203: 'Hyper Potion', 204: 'Ultimate Potion', 70070: 'Golden Potion' });

/**
 * Guarda a cura de cada poção vinda do jogo (itensNossos / itensCompraveis do welcome).
 * O jogo informa `healAmount` (HP fixo) ou `healPct` (fração do HP máximo, 1 = cura total).
 * A Golden Potion não está no items.json público; quando o servidor não manda o dado, usa-se
 * a cura de 50% do HP máximo (ver potionHealFor).
 * @param {Array<object>|object} source Lista ou mapa de itens do welcome.
 * @param {object} target Mapa destino { [id]: { amount?: number, pct?: number } }.
 * @returns {void}
 */
export function ingestItemHeal(source, target) {
    if (!source || !target) return;
    const entries = Array.isArray(source) ? source.map((it) => [it?.id, it]) : Object.entries(source);
    for (const [rawId, it] of entries) {
        if (!it || typeof it !== 'object') continue;
        const id = Number(it.id ?? rawId);
        if (!Number.isInteger(id)) continue;
        const amount = Number(it.healAmount);
        const pct = Number(it.healPct);
        if (pct > 0) target[id] = { pct: Math.min(1, pct) };
        else if (amount > 0) target[id] = { amount };
    }
}

/**
 * HP que a poção cura num Pokémon com `maxHp`. Prioriza o dado do servidor, depois a tabela fixa;
 * a Golden Potion, sem dado, cura 50% do HP máximo (GOLDEN_HEAL_PCT).
 * @param {number} id ID da poção.
 * @param {number} maxHp HP máximo do Pokémon ativo.
 * @param {object} [catalog] Catálogo com itemHeal.
 * @returns {number} HP curado.
 */
export function potionHealFor(id, maxHp, catalog = {}) {
    const hp = Number(maxHp);
    const validHp = Number.isFinite(hp) && hp > 0 ? hp : 0;
    const info = catalog?.itemHeal?.[id];
    if (info?.pct > 0) return validHp > 0 ? info.pct * validHp : 0;
    if (info?.amount > 0) return info.amount;
    if (POTION_HEAL[id] > 0) return POTION_HEAL[id];
    if (id === ITEM_IDS.GOLDEN_POTION) return validHp > 0 ? GOLDEN_HEAL_PCT * validHp : 0;
    return 0;
}

/**
 * Recomenda Golden acima de 3000 HP e calcula a melhor relação gold/HP para as demais opções.
 * O jogo so usa a poção quando a vida cai abaixo do limiar, entao faltam (100% - limiar) do HP maximo;
 * o que a poção curar alem disso se perde. Poção que cura menos de 10% do HP nao acompanha o dano
 * (o jogo passa a usar uma por segundo) e so entra se nenhuma outra servir.
 * @param {object} state Estado do jogador (pokemons, activeId, automation.hpLimiar).
 * @param {object} [catalog] Catalogo com itemPrices.
 * @returns {{id:number,name:string,useful:number,goldPerHp:number,maxHp:number,ranked:Array<object>}|null}
 */
export function pickOptimizedPotion(state, catalog = {}) {
    const active = (state?.pokemons || []).find((p) => p?.id != null && String(p.id) === String(state?.activeId));
    const maxHp = Number(active?.maxHp ?? active?.hpMax ?? 0);
    if (!(maxHp > 0)) return null;
    let thr = Number(state?.automation?.hpLimiar);
    if (!Number.isFinite(thr) || thr <= 0) thr = 0.3;
    if (thr > 1) thr /= 100;
    thr = Math.min(0.9, Math.max(0.1, thr));
    const room = (1 - thr) * maxHp;
    const ranked = BUYABLE_POTION_IDS.map((id) => {
        const price = Number(catalog?.itemPrices?.[id] ?? DEFAULT_ITEM_PRICES[id] ?? 0);
        const useful = Math.min(potionHealFor(id, maxHp, catalog), room);
        return { id, name: POTION_NAMES[id], price, useful, goldPerHp: useful > 0 && price > 0 ? price / useful : Infinity, keepsUp: useful >= maxHp * 0.1 };
    }).filter((p) => Number.isFinite(p.goldPerHp));
    if (ranked.length === 0) return null;
    const preferredGolden = (p) => Number(maxHp > GOLDEN_RECOMMENDED_ABOVE_HP && p.id === ITEM_IDS.GOLDEN_POTION && p.keepsUp);
    ranked.sort((a, b) => (preferredGolden(b) - preferredGolden(a))
        || (Number(b.keepsUp) - Number(a.keepsUp)) || (a.goldPerHp - b.goldPerHp) || (b.useful - a.useful));
    const best = ranked[0];
    const reason = preferredGolden(best) ? 'Golden é priorizada acima de 3.000 HP máximo'
        : best.keepsUp ? 'menor custo por HP útil entre as poções que sustentam a cura'
        : 'menor custo por HP útil entre as opções avaliadas, com cura limitada';
    return { id: best.id, name: best.name, useful: best.useful, goldPerHp: best.goldPerHp, maxHp, ranked, reason };
}

/**
 * A restock "mais econômica" vale para qualquer escolha automática de poção: o modo ligado na config ou
 * o "Automático" sem poção marcada nem fixa (antes esse caso caía na Small mesmo com Pokémon de milhares de HP).
 * @param {object} [config] Configuração headless.
 * @returns {boolean} Se a poção deve ser escolhida pelo cálculo de gold por HP.
 */
export function shouldOptimizePotion(config = null) {
    if (config?.potionOptimize) return true;
    const explicit = Number(config?.restockPotionId || 0);
    if (BUYABLE_POTION_IDS.includes(explicit)) return false;
    return normalizePotionIds(config?.preferredPotionIds).length === 0;
}

const nextCooldownAt = (nowMs, baseMs, humanPace, opts) => (
    nowMs + (humanPace?.enabled ? humanPace.cooldown(baseMs, opts) : baseMs)
);
const cooldownReady = (nowMs, lastAt, nextAt, baseMs) => {
    if (nowMs - Number(lastAt || 0) < baseMs) return false;
    if (nextAt != null && nowMs < Number(nextAt)) return false;
    return true;
};

const PVP_RETRY_MS = 15_000;
const PVP_AFTER_MATCH_MS = 20_000; // PVP_ENTRE_PARTIDAS_MS do jogo: o botão Procurar fica travado até lá

// Queda por inatividade do PvP ranqueado: só atinge quem está em 1500 PR ou mais e já passou das 5 partidas
// de posicionamento. O servidor manda o prazo exato em `rank.decaiEm` na resposta completa de `pvp.info`.
export const PVP_ELITE_PR = 1500;
const PVP_PLACEMENT_MATCHES = 5;
const PVP_DECAY_WINDOW_MS = 24 * 3_600_000;
const PVP_INFO_EVERY_MS = 60 * 60_000;
const PVP_INFO_NEAR_MS = 5 * 60_000;
const PVP_INFO_RETRY_MS = 60_000;
export const PVP_KEEP_ALIVE_HOURS = Object.freeze([1, 2, 3, 6, 12]);

/** Horas de folga antes do prazo das 24h em que a conta entra na fila (padrão 6: com 6 h de espera o jogo já aceita qualquer rival). */
export const normalizePvpKeepAliveHours = (value) => (PVP_KEEP_ALIVE_HOURS.includes(Number(value)) ? Number(value) : 6);

const toEpochMs = (value) => {
    if (value == null || value === '') return null;
    const n = typeof value === 'number' ? value : (Number(value) || Date.parse(String(value)));
    return Number.isFinite(n) && n > 0 ? n : null;
};

/** O que sobra do estado do PvP quando a fila é reiniciada: a escalação e o prazo das 24h. */
export function keepPvpBasics(pvp) {
    if (!pvp) return {};
    const out = {};
    for (const k of ['time', 'pendingSaveIds', 'formacoes', 'emUso', 'saveRefusedAt', 'pr', 'escudo', 'decayAt', 'rankAt']) {
        if (pvp[k] !== undefined) out[k] = pvp[k];
    }
    return out;
}

/**
 * Aplica uma mensagem `pvp` do servidor ao estado da fila e devolve o texto para o registro (ou null).
 * @param {object} pvp Estado da fila (mutado): na, waitUntil, wins, losses.
 * @param {object} m Mensagem { t: 'pvp', fila?, filaRecusa?, partida? }.
 * @param {number} nowMs Agora.
 * @param {number} serverNowMs Agora no relógio do servidor (o prazo das 24h é medido nele).
 * @returns {string|null}
 */
export function applyPvpMessage(pvp, m, nowMs = Date.now(), serverNowMs = nowMs, { humanPace = null } = {}) {
    if (!pvp || !m) return null;
    let note = null;
    if (Array.isArray(m.time)) {
        pvp.time = m.time.map(Number).filter(Number.isFinite);
        pvp.timeLoaded = true;
    }
    if (Number(m.regras?.nivelMin) > 0) pvp.nivelMin = Number(m.regras.nivelMin);
    if (m.casas && typeof m.casas === 'object') {
        pvp.casas = { ...m.casas };
    }
    if (m.rank !== undefined) {
        const r = m.rank && typeof m.rank === 'object' ? m.rank : null;
        const placing = r != null && r.partidas != null && Number(r.partidas) < PVP_PLACEMENT_MATCHES;
        pvp.rankAt = nowMs;
        pvp.pr = Number(r?.pontos) || 0;
        pvp.escudo = Number(r?.escudo) || 0;
        pvp.decayAt = pvp.pr >= PVP_ELITE_PR && !placing ? toEpochMs(r?.decaiEm) : null;
    }
    if (Array.isArray(m.timeSalvo)) {
        pvp.time = m.timeSalvo.map(Number).filter(Number.isFinite);
        pvp.timeLoaded = true;
    }
    if (m.casasSalvas && typeof m.casasSalvas === 'object') {
        pvp.casas = { ...m.casasSalvas };
    }
    if (Array.isArray(m.formacoes)) pvp.formacoes = readPvpFormations(m.formacoes);
    if (m.emUso !== undefined) pvp.emUso = readPvpSlotInUse(m.emUso);
    if (m.formacaoOk && m.formacaoOk.acao !== 'nome') {
        pvp.pendingSaveIds = null;
        pvp.saveRefusedAt = 0;
        const active = pvp.formacoes?.find((f) => f.slot === pvp.emUso);
        if (!Array.isArray(m.time) && Array.isArray(m.formacoes) && active) {
            pvp.time = [...active.ids];
            pvp.casas = { ...active.casas };
        }
    }
    if (m.formacaoRecusa) {
        pvp.pendingSaveIds = null;
        pvp.saveRefusedAt = nowMs;
        note = String(m.formacaoRecusa.msg || '').endsWith('Espera')
            ? 'PvP: o jogo não aceitou a formação. Ela só pode ser editada de novo 30 min depois da última mudança.'
            : 'PvP: o jogo não aceitou a formação enviada.';
    }
    if (humanPace?.enabled && (
        m.time !== undefined || m.timeSalvo !== undefined || m.formacoes !== undefined || m.formacaoOk || m.rank !== undefined
    )) {
        pvp.screenReadUntil = Math.max(Number(pvp.screenReadUntil || 0), nowMs + humanPace.pvpScreenReadDelay());
    }
    if (m.fila && typeof m.fila === 'object') {
        const was = Boolean(pvp.na);
        pvp.na = Boolean(m.fila.na);
        if (m.fila.cooldownMs !== undefined) pvp.waitUntil = nowMs + Math.max(0, Number(m.fila.cooldownMs) || 0);
        void was; // entrar na fila já aparece na faixa de PvP: não vira linha de evento
    }
    if (m.filaRecusa) {
        pvp.na = false;
        pvp.keepAliveIn = false;
        pvp.refusal = String(m.filaRecusa.msg || '').slice(0, 160) || null;
        const rest = Number(m.filaRecusa.restaMs) || 0;
        const retryMs = rest > 0
            ? (humanPace?.enabled ? humanPace.cooldown(rest, { minExtra: 0.03, maxExtra: 0.25 }) : rest)
            : (humanPace?.enabled ? humanPace.cooldown(PVP_RETRY_MS, { maxExtra: 0.7 }) : PVP_RETRY_MS);
        pvp.waitUntil = Math.max(Number(pvp.waitUntil || 0), nowMs + retryMs);
        // recusa temporária da fila também não vira evento (a espera já é respeitada acima)
    }
    if (m.partida && typeof m.partida === 'object') {
        const p = m.partida;
        pvp.na = false;
        pvp.keepAliveIn = false;
        pvp.refusal = null;
        if (Number.isFinite(Number(p.pontos)) && p.pontos != null) {
            pvp.pr = Number(p.pontos);
            if (p.escudo != null) pvp.escudo = Number(p.escudo) || 0;
            const placing = p.partidas != null && Number(p.partidas) < PVP_PLACEMENT_MATCHES;
            pvp.decayAt = pvp.pr >= PVP_ELITE_PR && !placing
                ? (toEpochMs(p.criadoEm) ?? serverNowMs) + PVP_DECAY_WINDOW_MS : null;
        } else {
            pvp.rankAt = 0; // sem os pontos novos, pergunta o prazo de novo
            pvp.decayAt = null;
        }
        if (p.venci) pvp.wins = Number(pvp.wins || 0) + 1;
        else pvp.losses = Number(pvp.losses || 0) + 1;
        recordPvpMatch(pvp, p, nowMs);
        const afterMs = humanPace?.enabled ? humanPace.pvpAfterMatch(PVP_AFTER_MATCH_MS) : PVP_AFTER_MATCH_MS;
        pvp.waitUntil = Math.max(Number(pvp.waitUntil || 0), nowMs + afterMs);
        const rival = String((typeof p.oponente === 'object' ? p.oponente?.nick ?? p.oponente?.nome : p.oponente) ?? '?');
        const delta = Number(p.delta) || 0;
        note = `PvP: ${p.venci ? 'venceu' : 'perdeu'} contra ${rival} (${delta >= 0 ? '+' : ''}${delta}). Placar da sessão: ${pvp.wins || 0}V ${pvp.losses || 0}D.`;
    }
    return note;
}

/** Inscrições da Raid abertas: pela janela da edição ou, sem ela, segunda antes das 16h (Brasília). */
export function isRaidEnrollmentOpen(raid, nowMs = Date.now()) {
    const opensAt = raid?.edicao?.inscricoesDe;
    const closesAt = raid?.edicao?.inscricoesAte;
    if (opensAt == null && closesAt == null) {
        const brtNow = new Date(Number(nowMs) - FUSO_BRASILIA_MS);
        return brtNow.getUTCDay() === 1 && brtNow.getUTCHours() < 16;
    }
    return opensAt != null && closesAt != null && nowMs >= Number(opensAt) && nowMs < Number(closesAt);
}

/**
 * Inscrição automática da Raid parada por falta de Boss Token. A própria inscrição gasta o token, então a falta
 * só conta depois que o jogo confirma, com ela já acontecendo, que a conta segue fora da edição.
 * @param {object} tracker Estado da sessão (mutado): raidTokenGoneAt, raidTokenMissing, raidTokenWarnedFor.
 * @param {object} ctx raid (com updatedAt), state, config, nowMs (local) e serverNowMs.
 * @returns {{refresh: boolean, warn: boolean}} refresh = perguntar o estado da Raid; warn = primeira vez nesta edição.
 */
export function checkRaidTokenMissing(tracker, { raid = null, state = null, config = {}, nowMs = Date.now(), serverNowMs = nowMs } = {}) {
    tracker.raidTokenMissing = false;
    const missing = config.autoRaidEnroll === true && raid?.edicao && isRaidEnrollmentOpen(raid, serverNowMs)
        && !(raid.eu?.inscrito ?? raid.inscrito) && state?.items && !(Number(state.items[TORRE_TOKEN_ID]) >= 1);
    if (!missing) {
        tracker.raidTokenGoneAt = null;
        return { refresh: false, warn: false };
    }
    const first = tracker.raidTokenGoneAt == null;
    if (first) tracker.raidTokenGoneAt = nowMs;
    if (!(Number(raid.updatedAt) >= tracker.raidTokenGoneAt)) return { refresh: first, warn: false };
    tracker.raidTokenMissing = true;
    const edition = String(raid.edicao.id ?? raid.edicao.inscricoesAte);
    const warn = tracker.raidTokenWarnedFor !== edition;
    tracker.raidTokenWarnedFor = edition;
    return { refresh: false, warn };
}

/**
 * Mantem a conta na fila do PvP ranqueado: pergunta o estado uma vez e entra de novo depois de cada partida,
 * respeitando a espera que o jogo pede. E o mesmo pedido do botao da fila no painel de PvP do jogo.
 * @param {object} pvp Estado da fila (mutado).
 * @param {object} config Config (pvpQueue).
 * @param {number} nowMs Agora.
 * @param {object} [opts] gameQueue = a fila automática do próprio jogo está valendo: o Nexo só lê.
 * @returns {Array<object>} Acoes a enviar.
 */
export function evaluatePvpQueue(pvp, config, nowMs = Date.now(), { humanPace = null, canQueryInfo = true, gameQueue = false } = {}) {
    if (!pvp || !config?.pvpQueue || pvp.halted) return [];
    if (!pvp.asked) {
        if (!canQueryInfo) return [];
        pvp.asked = true;
        pvp.lastTry = nowMs;
        pvp.nextTryAt = nextCooldownAt(nowMs, PVP_RETRY_MS, humanPace, { maxExtra: 0.7 });
        return [{ t: 'pvp.info', semLadder: 1, soCaixa: 1 }];
    }
    if (gameQueue) return [];
    if (config.pvpAutoTeam && !config.economyPingOnly && pvp.autoTeamReady !== true) return [];
    if (humanPace?.enabled && nowMs < Number(pvp.screenReadUntil || 0)) return [];
    if (pvp.na || nowMs < Number(pvp.waitUntil || 0) || !cooldownReady(nowMs, pvp.lastTry, pvp.nextTryAt, PVP_RETRY_MS)) return [];
    pvp.lastTry = nowMs;
    pvp.nextTryAt = nextCooldownAt(nowMs, PVP_RETRY_MS, humanPace, { maxExtra: 0.7 });
    return [{ t: 'pvp.fila.entrar' }];
}

/**
 * Joga uma partida ranqueada antes de completar 24h sem jogar, para a conta não perder PR por inatividade.
 * Independe de "Ficar na fila": entra quando falta menos que a folga escolhida, joga uma e para.
 * Vale também com a fila parada pelo monitor de derrotas: perder uma partida custa bem menos que a queda.
 * @param {object} pvp Estado da fila (mutado).
 * @param {object} config Config (pvpKeepAlive, pvpKeepAliveHours, pvpQueue, pvpAutoTeam).
 * @param {number} nowMs Agora.
 * @param {number} serverNowMs Agora no relógio do servidor.
 * @param {{ humanPace?: object|null, canQueryInfo?: boolean }} [opts]
 * @returns {{actions: Array<object>, note: string|null}}
 */
export function evaluatePvpKeepAlive(pvp, config, nowMs = Date.now(), serverNowMs = nowMs, { humanPace = null, canQueryInfo = true, gameQueue = false } = {}) {
    const none = { actions: [], note: null };
    if (!pvp || config?.pvpKeepAlive !== true) return none;
    if (config.pvpQueue && !pvp.halted && pvp.na) return none; // a fila normal já vai jogar

    const marginMs = normalizePvpKeepAliveHours(config.pvpKeepAliveHours) * 3_600_000;
    const left = pvp.decayAt != null ? pvp.decayAt - serverNowMs : null;
    const near = left != null && left <= marginMs;
    const age = pvp.rankAt ? nowMs - pvp.rankAt : Infinity;
    let infoWindowMs = near ? PVP_INFO_NEAR_MS : PVP_INFO_EVERY_MS;
    if (humanPace?.enabled && pvp.rankAt) {
        if (pvp.infoWindowFor !== pvp.rankAt || pvp.infoWindowNear !== near || !(pvp.infoWindowMs > 0)) {
            pvp.infoWindowFor = pvp.rankAt;
            pvp.infoWindowNear = near;
            pvp.infoWindowMs = near
                ? humanPace.interval(PVP_INFO_NEAR_MS, { minFactor: 0.85, maxFactor: 1.4, floorMs: 4 * 60_000 })
                : humanPace.interval(PVP_INFO_EVERY_MS, { minFactor: 0.88, maxFactor: 1.32, floorMs: 50 * 60_000 });
        }
        infoWindowMs = pvp.infoWindowMs;
    }
    // Confere o prazo com o servidor antes de entrar: a pessoa pode ter jogado pelo celular ou navegador.
    if (!pvp.na && age > infoWindowMs) {
        if (!canQueryInfo || !cooldownReady(nowMs, pvp.rankAskedAt, pvp.nextRankAskAt, PVP_INFO_RETRY_MS)) return none;
        pvp.rankAskedAt = nowMs;
        pvp.nextRankAskAt = nextCooldownAt(nowMs, PVP_INFO_RETRY_MS, humanPace, { maxExtra: 0.55 });
        pvp.asked = true;
        return { actions: [{ t: 'pvp.info' }], note: null };
    }
    if (!near) {
        if (!pvp.keepAliveIn || !pvp.na) return none;
        pvp.keepAliveIn = false;
        if (gameQueue) return none; // sair da busca desligaria a fila automática do jogo
        pvp.na = false;
        return { actions: [{ t: 'pvp.fila.sair' }], note: null };
    }
    if (config.pvpQueue && !pvp.halted && !gameQueue) return none; // a fila normal entra sozinha
    // Espera a escalação automática, mas não a ponto de perder o prazo: na metade final da folga entra com o time atual.
    if (config.pvpAutoTeam && !config.economyPingOnly && pvp.autoTeamReady !== true && left > marginMs / 2) return none;
    if (humanPace?.enabled && left > 5 * 60_000 && nowMs < Number(pvp.screenReadUntil || 0)) return none;
    if (pvp.na || nowMs < Number(pvp.waitUntil || 0) || !cooldownReady(nowMs, pvp.lastTry, pvp.nextTryAt, PVP_RETRY_MS)) return none;
    pvp.lastTry = nowMs;
    pvp.nextTryAt = nextCooldownAt(nowMs, PVP_RETRY_MS, humanPace, { maxExtra: 0.7 });
    pvp.keepAliveIn = true;
    const first = pvp.keepAliveFor !== pvp.decayAt;
    pvp.keepAliveFor = pvp.decayAt;
    const min = Math.max(0, Math.ceil(left / 60_000));
    return {
        actions: [{ t: 'pvp.fila.entrar' }],
        note: first ? `PvP: faltam ${min} min para completar 24h sem jogar. Entrando na fila para uma partida.` : null,
    };
}

/**
 * Monitor de PvP: depois de cada partida, confere se a sequência de resultados está perigosa
 * (derrotas seguidas, janela ruim ou queda de PR) e, se estiver, para a fila. A fila só volta
 * quando a pessoa desliga e liga "Ficar na fila do PvP ranqueado" (isso zera a sessão).
 * @param {object} pvp Estado da fila (mutado: `halted`, `na`).
 * @param {object} config Config (pvpQueue, pvpMonitor, pvpMonitorLevel).
 * @param {number} nowMs Agora.
 * @returns {{note: string, actions: Array<object>, halted: object}|null} null quando segue na fila.
 */
export function checkPvpMonitor(pvp, config, nowMs = Date.now()) {
    if (!pvp || !config?.pvpQueue || config.pvpMonitor === false || pvp.halted) return null;
    const r = evaluatePvpMonitor(pvp, config.pvpMonitorLevel);
    if (!r.stop) return null;
    const actions = pvp.na ? [{ t: 'pvp.fila.sair' }] : [];
    pvp.na = false;
    pvp.halted = {
        at: nowMs, rule: r.rule, reason: r.reason,
        wins: Number(pvp.wins || 0), losses: Number(pvp.losses || 0), netPr: Number(pvp.netPr || 0),
    };
    const net = Math.round(Number(pvp.netPr || 0));
    return {
        note: `PvP: monitor parou a fila: ${r.reason} Placar ${pvp.wins || 0}V ${pvp.losses || 0}D, saldo ${net >= 0 ? '+' : ''}${net} PR. Desligue e ligue a fila para recomeçar.`,
        actions,
        halted: pvp.halted,
    };
}

export const MYSTIC_BALL_PRIORITY = Object.freeze([5, 4, 3, 2, 1]);
export const CAMPOS_AUTO_SET = Object.freeze([
    'autoBallAteCapturar',
    'autoBallSemParar',
    'autoBall',
    'ballIds',
    'autoRevive',
    'reviveIds',
    'autoPotion',
    'potionIds',
    'hpLimiar',
    'autoVoltarHunt',
    'pvpAutoFila',
]);

const DESLOCAMENTO_SAZONAL_MS = -3 * 3600_000;
const PASSE_NIVEL_MIN = 10;
const PASSE_FUSO_MS = 3 * 3600_000;
const DIA_MS = 86_400_000;

/**
 * Calcula a chave YYYY-MM-DD do dia sazonal do servidor (Brasilia -3h com antecipacao de +6h).
 * @param {number} [nowMs] Timestamp em milissegundos.
 * @returns {string} Data no formato YYYY-MM-DD.
 */
export function getSeasonalDayKey(nowMs = Date.now()) {
    return new Date(Number(nowMs) - DESLOCAMENTO_SAZONAL_MS).toISOString().slice(0, 10);
}

/**
 * Calcula o status atual do Passe Diario de acordo com a regra de shared/passe-batalha.mjs.
 * @param {object} passeRaw Objeto passe do estado do jogador.
 * @param {number} [trainerLevel=1] Nivel do treinador.
 * @param {number} [nowMs] Timestamp atual em milissegundos.
 * @returns {object} Status calculado contendo hoje, degrau, flags VIP e canClaim.
 */
export function computePassStatus(passeRaw, trainerLevel = 1, nowMs = Date.now()) {
    const hoje = Math.floor((Number(nowMs) - PASSE_FUSO_MS) / DIA_MS);
    const ultimoVal = passeRaw?.ultimo;
    const ultimo = ultimoVal != null && typeof ultimoVal !== 'boolean' && ultimoVal !== '' && Number.isSafeInteger(Number(ultimoVal))
        ? Number(ultimoVal)
        : null;
    const degrau = Number(passeRaw?.degrau) || 0;
    const jaPegouHoje = ultimo != null && degrau >= 1 && ultimo === hoje;
    const vipAtivo = (Number(passeRaw?.vipAte) || 0) > Number(nowMs);
    const vipPegouHoje = passeRaw?.ultimoVip != null && Number(passeRaw.ultimoVip) === hoje;
    const vipPendenteHoje = vipAtivo && jaPegouHoje && !vipPegouHoje;
    const canClaim = Number(trainerLevel || 0) >= PASSE_NIVEL_MIN && Boolean(passeRaw) && (!jaPegouHoje || vipPendenteHoje);

    return { hoje, degrau, jaPegouHoje, vipAtivo, vipPendenteHoje, canClaim };
}

/**
 * Cria um mesclador de estado incremental compativel com shared/estado-delta.mjs.
 * @returns {{ merge: (parcial: object) => object|null, getState: () => object|null }} Interface do mesclador.
 */
export function createStateMerger() {
    let campos = null;
    let pokemons = new Map();

    const getState = () => {
        if (!campos) return null;
        return { ...campos, pokemons: [...pokemons.values()] };
    };

    const merge = (parcial) => {
        if (!parcial || typeof parcial !== 'object') return getState();
        const { cheio, pokemons: lista, pkMud, pkFora, dexMud, dexFora, ...resto } = parcial;

        if (cheio || !campos) {
            campos = { ...resto };
            const validList = Array.isArray(lista) ? lista.filter((k) => k && k.id != null) : [];
            pokemons = new Map(validList.map((k) => [k.id, k]));
            if (dexMud && typeof dexMud === 'object') {
                campos.pokedex = { ...(campos.pokedex ?? {}), ...dexMud };
            }
            if (Array.isArray(dexFora) && campos.pokedex && typeof campos.pokedex === 'object') {
                for (const chave of dexFora) delete campos.pokedex[chave];
            }
            return getState();
        }

        Object.assign(campos, resto);

        if (Array.isArray(lista)) {
            pokemons = new Map(lista.filter((k) => k && k.id != null).map((k) => [k.id, k]));
        }
        if (Array.isArray(pkMud)) {
            for (const k of pkMud) {
                if (k && k.id != null) pokemons.set(k.id, k);
            }
        }
        if (Array.isArray(pkFora)) {
            for (const id of pkFora) {
                pokemons.delete(id);
            }
        }

        if ((dexMud && typeof dexMud === 'object') || Array.isArray(dexFora)) {
            campos.pokedex = { ...(campos.pokedex ?? {}), ...(dexMud && typeof dexMud === 'object' ? dexMud : {}) };
            if (Array.isArray(dexFora)) {
                for (const chave of dexFora) {
                    delete campos.pokedex[chave];
                }
            }
        }

        return getState();
    };

    return { merge, getState };
}

export const OUTLAND_DEX_BY_POKE_ID = Object.freeze({
    2001: 9, 2002: 160, 2003: 154, 2004: 3, 2005: 214, 2006: 123, 2007: 203, 2008: 26,
    2009: 181, 2010: 125, 2011: 148, 2012: 91, 2013: 87, 2014: 124, 2015: 221, 2016: 241,
    2017: 232, 2018: 28, 2019: 76, 2020: 112, 2021: 6, 2022: 157, 2023: 34, 2024: 31,
    2025: 169, 2026: 94, 2027: 200, 2028: 107, 2029: 106, 2030: 237, 2031: 59, 2032: 126,
    2033: 247, 2034: 208, 2035: 40, 2036: 178, 2037: 65, 2038: 97, 2039: 130, 2040: 226,
    2041: 127, 2042: 36, 2043: 210, 2044: 227, 2045: 164, 2046: 18, 2047: 105, 2048: 248,
    2049: 142, 2050: 212, 2051: 149, 2052: 547, 2053: 219, 2054: 454, 2055: 103, 2056: 429,
    2057: 699, 2058: 560,
});

const OUTLAND_DEX_BY_BASE_NAME = Object.freeze({
    blastoise: 9, feraligatr: 160, meganium: 154, venusaur: 3, heracross: 214, scyther: 123,
    girafarig: 203, raichu: 26, ampharos: 181, electabuzz: 125, dragonair: 148, cloyster: 91,
    dewgong: 87, jynx: 124, piloswine: 221, miltank: 241, donphan: 232, sandslash: 28,
    golem: 76, rhydon: 112, charizard: 6, typhlosion: 157, nidoking: 34, nidoqueen: 31,
    crobat: 169, gengar: 94, misdreavus: 200, hitmonchan: 107, hitmonlee: 106, hitmontop: 237,
    arcanine: 59, magmar: 126, pupitar: 247, steelix: 208, wigglytuff: 40, xatu: 178,
    alakazam: 65, hypno: 97, gyarados: 130, mantine: 226, pinsir: 127, clefable: 36,
    granbull: 210, skarmory: 227, noctowl: 164, pidgeot: 18, marowak: 105, tyranitar: 248,
    aerodactyl: 142, scizor: 212, dragonite: 149, whimsicott: 547, magcargo: 219, toxicroak: 454,
    exeggutor: 103, mismagius: 429, aurorus: 699, scrafty: 560,
});

const SPECIAL_DEX_BY_POKE_ID = Object.freeze({
    8017: 1017,
    9017: 1017,
    12017: 1017,
    10001: 9,
});

const VARIANT_NAME_PREFIX_RE = /^(?:shiny|mega|alolan|galarian|hisuian|paldean|brave|tribal|ancient|war|furious|charged|magnetic|evil|freezing|psy|heavy|milch|roll|hard|brute|enraged|dark|trickmaster|banshee|taekwondo|enigmatic|magma|toxic)[\s-]+/i;

/**
 * Converte qualquer `speciesId` interno do PokeIdle (Gen 1-9, Hoenn 13xxx, Outland 2001..2058 / 10501..10547,
 * Megas 3xxx / 9xxx / 14xxx e Formas Regionais/Especiais 1479 / 4xxx..12xxx) para o numero da National Dex (1..1025)
 * compativel com o repositorio de sprites da PokeAPI.
 * @param {number|string|null|undefined} speciesId ID interno da especie no PokeIdle.
 * @param {string} [name=''] Nome opcional para fallback (ex.: variantes Outland ou anuncios sem speciesId).
 * @param {Record<string, number>|null} [dexByName=null] Mapa opcional nome normalizado -> National Dex.
 * @returns {number} Numero da National Dex (1..1025) ou 0 se nao resolvido.
 */
export function resolvePokemonSpriteDex(speciesId, name = '', dexByName = null) {
    let id = Number(speciesId);
    if (Number.isInteger(id) && id > 0) {
        if (id >= 10501 && id <= 10548) id -= 8500;
        if (SPECIAL_DEX_BY_POKE_ID[id]) return SPECIAL_DEX_BY_POKE_ID[id];
        if (OUTLAND_DEX_BY_POKE_ID[id]) return OUTLAND_DEX_BY_POKE_ID[id];
        if (id <= 1025) return id;
        const mod = id % 1000;
        if (mod >= 1 && mod <= 999) return mod;
    }
    const raw = String(name || '').trim();
    if (raw) {
        const lower = raw.toLowerCase();
        if (dexByName && dexByName[lower]) return dexByName[lower];
        let stripped = lower;
        for (let i = 0; i < 3; i++) {
            const next = stripped.replace(VARIANT_NAME_PREFIX_RE, '').trim();
            if (next === stripped) break;
            stripped = next;
        }
        if (dexByName && dexByName[stripped]) return dexByName[stripped];
        if (OUTLAND_DEX_BY_BASE_NAME[stripped]) return OUTLAND_DEX_BY_BASE_NAME[stripped];
    }
    return 0;
}

/**
 * Verifica se uma entidade presente em `campo` / `campo.init` representa um Pokemon selvagem de hunt.
 * Exclui treinadores (`tr`), pets de jogadores (`dn`), equipes PvP (`eq`), bonecos (`bn`),
 * pets em treino na casa (`ti`) e NPCs do Centro Medico (`cura`, `tm`, `depot`).
 * @param {object} mob Registro normalizado de mob do rastreador de campo.
 * @returns {boolean} True apenas para mobs selvagens capturaveis.
 */
export function isWildCampoMob(mob) {
    if (!mob || mob.slot == null) return false;
    if (mob.ehTreinador || mob.ehBoneco || mob.emTreino || mob.ehNpc) return false;
    if (mob.dono != null && mob.dono !== '') return false;
    if (mob.equipe != null && mob.equipe !== '') return false;
    return true;
}

/** Shiny selvagem que ainda dá para capturar: de pé, ou caído dentro do prazo. O que já venceu fica no mapa até o jogo limpar. */
export function isCatchableShinyMob(mob, nowMs = Date.now()) {
    return isWildCampoMob(mob) && Boolean(mob.shiny) && (!mob.morto || Number(mob.expiraEm || 0) > nowMs);
}

/** Algum caído pode levar uma bola que a regra da pessoa usaria (teto por bola, tipo escolhido e estoque)? */
export function hasBallForCorpses(corpses, state, config = {}, ballPrices = undefined) {
    return (corpses || []).some((c) => pickHeadlessBallForCorpse(c, state?.balls || {}, config, state?.gold, ballPrices) != null);
}

/**
 * Cria um rastreador dos mobs e caidos presentes no campo atual.
 * @returns {object} Controlador com applyCampoInit, applyCampo, applyBattleEvent, getFallenCorpses, getMobs, getScene e reset.
 */
export function createFieldTracker() {
    const mobs = new Map();
    const recentBattleSlots = [];
    let serverNow = Date.now();
    let scene = { slug: null, centro: false, casa: false, pracaTag: null };

    const pruneRecentSlots = (ts) => {
        for (let i = recentBattleSlots.length - 1; i >= 0; i--) {
            if (ts - recentBattleSlots[i].ts > 15_000) {
                recentBattleSlots.splice(i, 1);
            }
        }
    };

    const recordAttackedSlot = (slot, ts) => {
        pruneRecentSlots(ts);
        const existingIdx = recentBattleSlots.findIndex((item) => item.slot === slot);
        if (existingIdx !== -1) recentBattleSlots.splice(existingIdx, 1);
        recentBattleSlots.push({ slot, ts });
        if (recentBattleSlots.length > 8) recentBattleSlots.shift();
    };

    const consumeFallbackSlot = (ts) => {
        pruneRecentSlots(ts);
        while (recentBattleSlots.length > 0) {
            const candidate = recentBattleSlots.shift();
            if (!candidate) continue;
            const cur = mobs.get(candidate.slot);
            if (cur && cur.morto && Number(cur.expiraEm || 0) > ts) continue;
            return candidate.slot;
        }
        return null;
    };

    const mergeCampoDelta = (m, nowMs) => {
        const rawTs = Number(m?.ts);
        const rawNow = Number(nowMs);
        serverNow = Number.isFinite(rawTs) && rawTs > 0
            ? rawTs
            : (Number.isFinite(rawNow) && rawNow > 0 ? rawNow : serverNow);
        const mobsList = Array.isArray(m?.mobs) ? m.mobs : [];
        for (const b of mobsList) {
            if (!b || b.s == null) continue;
            const prev = mobs.get(b.s) || {};
            const isNewName = b.n !== undefined && b.n !== prev.nome;
            const rawSp = b.p ?? b.pokeId ?? b.speciesId;
            const parsedSp = rawSp != null ? Number(rawSp) : null;
            const explicitSp = parsedSp != null && Number.isFinite(parsedSp) && parsedSp > 0 ? parsedSp : null;
            const isNewSpecies = explicitSp != null && prev.speciesId != null && explicitSp !== prev.speciesId;
            const isRespawn = prev.morto === true && b.x === false;
            const isNewEntity = isNewName || isNewSpecies || isRespawn;
            const rawXr = b.xr !== undefined ? Number(b.xr) : NaN;
            mobs.set(b.s, {
                ...prev,
                slot: b.s,
                speciesId: rawSp != null
                    ? explicitSp
                    : (isNewEntity ? null : (prev.speciesId ?? null)),
                nome: b.n !== undefined ? b.n : (isNewEntity ? '' : prev.nome),
                level: b.nv !== undefined ? b.nv : (isNewEntity ? undefined : prev.level),
                shiny: b.sh !== undefined ? Boolean(b.sh) : (isNewEntity ? false : Boolean(prev.shiny)),
                morto: b.x !== undefined ? Boolean(b.x) : Boolean(prev.morto),
                ehTreinador: b.tr !== undefined ? Boolean(b.tr) : (isNewEntity ? false : Boolean(prev.ehTreinador)),
                dono: b.dn !== undefined ? b.dn : (isNewEntity ? null : (prev.dono ?? null)),
                equipe: b.eq !== undefined ? b.eq : (isNewEntity ? null : (prev.equipe ?? null)),
                ehBoneco: b.bn !== undefined ? Boolean(b.bn) : (isNewEntity ? false : Boolean(prev.ehBoneco)),
                emTreino: (b.ti !== undefined && b.ti !== null && b.ti !== false) ? true : (isNewEntity ? false : Boolean(prev.emTreino)),
                ehNpc: (b.cura || b.tm || b.depot) ? true : (isNewEntity ? false : Boolean(prev.ehNpc)),
                hp: b.hp !== undefined ? b.hp : prev.hp,
                maxHp: b.mhp !== undefined ? b.mhp : prev.maxHp,
                expiraEm: Number.isFinite(rawXr) ? serverNow + rawXr : (b.x === false ? undefined : prev.expiraEm),
            });
        }
        const foraList = Array.isArray(m?.fora) ? m.fora : [];
        for (const slot of foraList) {
            mobs.delete(slot);
        }
    };

    const applyCampo = (m, nowMs) => {
        const msgPracaTag = m?.sl ?? null;
        if (scene.slug != null && msgPracaTag !== scene.pracaTag) {
            return;
        }
        if (scene.slug == null && msgPracaTag != null) {
            scene.pracaTag = msgPracaTag;
            scene.centro = true;
        }
        mergeCampoDelta(m, nowMs);
    };

    const applyCampoInit = (m, nowMs) => {
        mobs.clear();
        recentBattleSlots.length = 0;
        const pracaTag = m?.sl ?? null;
        scene = {
            slug: m?.slug ?? null,
            centro: Boolean(m?.centro || pracaTag != null),
            casa: Boolean(m?.casa),
            pracaTag,
        };
        const rawInitTs = Number(m?.ts);
        const rawInitNow = Number(nowMs);
        serverNow = Number.isFinite(rawInitTs) && rawInitTs > 0
            ? rawInitTs
            : (Number.isFinite(rawInitNow) && rawInitNow > 0 ? rawInitNow : Date.now());
        if (m?.mobs || m?.fora) {
            mergeCampoDelta(m, nowMs);
        }
    };

    const applyBattleEvent = (e, nowMs = Date.now()) => {
        if (!e || typeof e !== 'object') return false;
        const rawTs = Number(nowMs);
        const ts = Number.isFinite(rawTs) ? rawTs : Date.now();
        const kind = e.k || (e.t !== 'batalha' ? e.t : undefined) || e.tipo || e.acao || e.evento;
        if (kind === 'ataque' && e.slot != null) {
            recordAttackedSlot(e.slot, ts);
            return false;
        }
        if (kind === 'morte' && e.quem === 'selvagem' && !e.safari) {
            const slot = e.slot != null ? e.slot : consumeFallbackSlot(ts);
            if (slot == null) return false;
            if (e.slot != null) {
                const idx = recentBattleSlots.findIndex((item) => item.slot === e.slot);
                if (idx !== -1) recentBattleSlots.splice(idx, 1);
            }
            const prev = mobs.get(slot) || {};
            if (prev.morto && Number(prev.expiraEm || 0) > ts) return false;
            const rawEvSp = e.p ?? e.pokeId ?? e.speciesId;
            const parsedEvSp = rawEvSp != null ? Number(rawEvSp) : null;
            const explicitEvSp = parsedEvSp != null && Number.isFinite(parsedEvSp) && parsedEvSp > 0 ? parsedEvSp : null;
            const rawEvXr = Number(e.xr);
            const ttlMs = Number.isFinite(rawEvXr) && rawEvXr > 0 ? rawEvXr : 25_000;
            mobs.set(slot, {
                ...prev,
                slot,
                speciesId: rawEvSp != null
                    ? explicitEvSp
                    : (prev.speciesId ?? null),
                nome: e.nome ?? prev.nome ?? '',
                level: Number(e.level ?? e.nivel ?? prev.level ?? 1) || 1,
                shiny: e.shiny !== undefined ? Boolean(e.shiny) : Boolean(prev.shiny),
                morto: true,
                ehTreinador: false,
                dono: null,
                equipe: null,
                ehBoneco: false,
                emTreino: false,
                ehNpc: false,
                expiraEm: ts + ttlMs,
            });
            return true;
        }
        if (kind === 'bola' || kind === 'capturado' || kind === 'fugiu') {
            if (e.slot != null) {
                mobs.delete(e.slot);
                const idx = recentBattleSlots.findIndex((item) => item.slot === e.slot);
                if (idx !== -1) recentBattleSlots.splice(idx, 1);
            }
        }
        return false;
    };

    const getFallenCorpses = (nowMs = serverNow, prioritizeExpiring = true) => {
        if (scene.centro || scene.casa || scene.pracaTag != null) return [];
        const list = [];
        for (const e of mobs.values()) {
            const resta = (e.expiraEm ?? 0) - nowMs;
            if (e.morto && isWildCampoMob(e) && resta > 0) {
                list.push({
                    slot: e.slot,
                    speciesId: e.speciesId ?? null,
                    nome: e.nome || '',
                    level: Number(e.level) || 1,
                    shiny: Boolean(e.shiny),
                    resta,
                });
            }
        }
        list.sort((a, b) => {
            if (a.shiny !== b.shiny) return a.shiny ? -1 : 1;
            if (prioritizeExpiring) {
                const aExp = a.resta < 6000;
                const bExp = b.resta < 6000;
                if (aExp !== bExp) return aExp ? -1 : 1;
            }
            if (a.level !== b.level) return b.level - a.level;
            return a.resta - b.resta;
        });
        return list;
    };

    const getMobs = () => [...mobs.values()];
    const getScene = () => ({
        ...scene,
        isWild: !scene.centro && !scene.casa && scene.pracaTag == null,
    });
    const reset = () => {
        mobs.clear();
        recentBattleSlots.length = 0;
        scene = { slug: null, centro: false, casa: false, pracaTag: null };
    };

    return { applyCampoInit, applyCampo, applyBattleEvent, getFallenCorpses, getMobs, getScene, reset };
}

/**
 * Calcula os avisos ativos quando alguma configuracao ou estado de economia limita funcoes do bot.
 * @param {object} [params] Estado atual: config, status, mode, economyActive e campoFeedDegraded.
 * @returns {Array<{ code: string, severity: 'danger'|'warn', title: string, detail: string, fixLabel?: string, fixConfig?: object }>}
 */
export function computeModeWarnings({
    config = {},
    status = 'disconnected',
    mode = 'headless',
    economyActive = false,
    campoFeedDegraded = false,
    capStatus = null,
    state = null,
    tracker = null,
} = {}) {
    const warnings = [];
    const cfg = config || {};
    const isOnline = status === 'connected' || status === 'bridge';

    if (cfg.economyPingOnly) {
        warnings.push({
            code: 'economy-ping-only',
            severity: 'danger',
            title: 'Modo Somente Ping ativo: automações pausadas',
            detail: 'Captura, reposição, Passe, Prey e troca de hunt estão pausados. Só a conexão e as lives continuam.',
            fixLabel: 'Religar a captura',
            fixConfig: { economyPingOnly: false, economyMode: 'auto', caidosEnabled: true },
        });
        return warnings;
    }

    if (cfg.caidosEnabled === false) {
        const isCollectionMode = cfg.farmObjective === 'pokedex' || cfg.farmObjective === 'topcatch';
        warnings.push({
            code: 'caidos-disabled',
            severity: isCollectionMode ? 'danger' : 'warn',
            title: isCollectionMode
                ? `Captura automática desligada (${cfg.farmObjective === 'pokedex' ? 'Pokédex' : 'Top Catch'} travado)`
                : 'Captura automática desligada',
            detail: isCollectionMode
                ? 'O modo de coleção precisa da captura automática ligada para registrar espécies e trocar de mapa.'
                : 'O bot não vai lançar Pokébolas em Pokémon caídos nem em Shinies enquanto "Capturar Pokémon caídos" estiver desmarcado.',
            fixLabel: 'Reativar captura',
            fixConfig: { caidosEnabled: true },
        });
    }

    if (cfg.economyMode === 'on' && mode !== 'browser-bridge') {
        warnings.push({
            code: 'server-economy-no-shiny',
            severity: 'warn',
            title: 'Economia do servidor ligada: a captura pode falhar',
            detail: 'Nesta opção o jogo não envia a lista de Pokémon caídos. O bot tenta achar pelos combates e pode perder alguns, inclusive Shiny. O Modo Eco já economiza memória sem precisar dela.',
            fixLabel: 'Desligar a economia do servidor',
            fixConfig: { economyMode: 'auto', caidosEnabled: true },
        });
    } else if (isOnline && cfg.caidosEnabled !== false && (campoFeedDegraded || (economyActive && mode !== 'browser-bridge'))) {
        warnings.push({
            code: 'campo-feed-missing',
            // Com o jogo aberto, quem liga e desliga a economia é a pessoa: o aviso precisa ficar bem à vista.
            ...(mode === 'browser-bridge'
                ? {
                    severity: 'danger',
                    title: 'Desligue o Eco do jogo e ligue só o Eco do Nexo',
                    detail: 'O jogo não está mostrando os Pokémon caídos, e o Nexo pode perder capturas e shinies. Se o Modo Economia estiver ligado na tela do jogo, desligue. Para gastar menos memória, use só o Modo Eco do Nexo.',
                }
                : {
                    severity: 'warn',
                    title: 'Pokémon caídos não aparecem',
                    detail: 'O bot continua capturando pelo que vê nos combates, mas pode perder alguns nesta hunt.',
                    fixLabel: 'Pedir a lista de novo',
                    fixConfig: { economyMode: 'auto', economyPingOnly: false, caidosEnabled: true },
                }),
        });
    }

    // Capacidade do depot / colecao (limite oficial: 5000 por compartimento)
    let capCount = null;
    let capMax = TETO_COLECAO;
    let capPct = null;
    let capWarn = false;
    let capDanger = false;
    let capLabel = 'Depósito';
    if (typeof capStatus === 'number' && Number.isFinite(capStatus)) {
        capCount = capStatus;
    } else if (capStatus && typeof capStatus === 'object') {
        if (capStatus.depot || capStatus.colecao) {
            const dep = capStatus.depot || {};
            const col = capStatus.colecao || {};
            const depPct = Number(dep.pct ?? 0);
            const colPct = Number(col.pct ?? 0);
            const useCol = dep.cap === null || colPct > depPct;
            const target = useCol ? col : dep;
            capLabel = useCol ? 'Coleção' : 'Depósito';
            capCount = Number(target.count ?? 0);
            capMax = Number(target.cap ?? TETO_COLECAO) || TETO_COLECAO;
            capPct = Number(target.pct ?? (capMax > 0 ? (capCount / capMax) * 100 : 0));
            capDanger = Boolean(capStatus.anyDanger || dep.danger || col.danger);
            capWarn = Boolean(capStatus.anyWarn || dep.warn || col.warn);
        } else {
            const rawMax = Number(capStatus.max ?? capStatus.limit ?? capStatus.cap ?? capStatus.totalCap ?? TETO_COLECAO);
            if (Number.isFinite(rawMax) && rawMax > 0) capMax = rawMax;
            const rawCount = capStatus.count ?? capStatus.used ?? capStatus.total ?? capStatus.depotCount ?? capStatus.atual;
            if (rawCount != null && Number.isFinite(Number(rawCount))) capCount = Number(rawCount);
            const rawPct = capStatus.pct ?? capStatus.percent ?? (capStatus.ratio != null ? Number(capStatus.ratio) * 100 : null);
            if (rawPct != null && Number.isFinite(Number(rawPct))) capPct = Number(rawPct);
        }
    } else if (state && typeof state === 'object') {
        const list = Array.isArray(state.pokemons) ? state.pokemons : (Array.isArray(state.colecao) ? state.colecao : null);
        if (list) {
            const travados = new Set((Array.isArray(state.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(String));
            let colCount = 0;
            for (const pk of list) {
                if (!pk || pk.id == null) continue;
                if (travados.has(String(pk.id)) || pk.colecao || pk.travado || pk.location === 'colecao') colCount++;
            }
            capCount = colCount;
            capLabel = 'Coleção';
        }
    }
    if (capPct == null && capCount != null && capMax > 0) {
        capPct = (capCount / capMax) * 100;
    }
    if (capDanger || (capPct != null && capPct >= 95)) {
        warnings.push({
            code: 'depot-cap-danger',
            severity: 'danger',
            title: `${capLabel} quase lotado (${capCount != null ? `${capCount}/${capMax}` : `${Math.round(capPct)}%`})`,
            detail: 'Mais de 95% das vagas ocupadas. Novas capturas podem ser bloqueadas: venda ou sacrifique os que sobram.',
        });
    } else if (capWarn || (capPct != null && capPct >= 90)) {
        warnings.push({
            code: 'depot-cap-warn',
            severity: 'warn',
            title: `${capLabel} enchendo (${capCount != null ? `${capCount}/${capMax}` : `${Math.round(capPct)}%`})`,
            detail: 'Mais de 90% das vagas ocupadas. Libere espaço antes de chegar ao limite.',
        });
    }

    // Revive 205 cura apenas 10% do HP: sem pocao adequada em nivel alto causa ciclo de morte
    const prefPotions = normalizePotionIds(cfg.preferredPotionIds);
    const onlySmallOrEmptyPotions = prefPotions.length === 0 || (prefPotions.length === 1 && prefPotions[0] === ITEM_IDS.SMALL_POTION);
    const activePk = Array.isArray(state?.pokemons)
        ? state.pokemons.find((p) => p && String(p.id) === String(state?.activeId))
        : null;
    const trainerLvl = Number(state?.level || 0);
    const activeLvl = Number(activePk?.level ?? activePk?.nivel ?? 0);
    const activeMaxHp = Number(activePk?.maxHp ?? activePk?.hpMax ?? 0);
    const highLevel = trainerLvl >= 100 || activeLvl >= 100 || activeMaxHp >= 600;
    const reviveIds = Array.isArray(state?.automation?.reviveIds)
        ? state.automation.reviveIds.map(Number)
        : [];
    const usesRevive205 =
        cfg.restockRevive !== false ||
        reviveIds.includes(ITEM_IDS.REVIVE) ||
        Number(state?.items?.[ITEM_IDS.REVIVE] || 0) > 0;
    if (tracker?.recentReviveNoPotion || (!shouldOptimizePotion(cfg) && onlySmallOrEmptyPotions && highLevel && usesRevive205)) {
        warnings.push({
            code: 'revive-low-hp',
            severity: 'warn',
            title: 'Revive sem poção forte',
            detail: 'Em nível alto, sem poção forte o Pokémon revive e cai de novo em seguida. Escolha Hyper ou Ultimate Potion, ou deixe o bot escolher a poção.',
            fixLabel: 'Deixar o bot escolher a poção',
            fixConfig: { potionOptimize: true },
        });
    }

    return warnings;
}

/**
 * Resolve o ID compravel de Pokebola (1 a 4) para restock conforme configuracao e gold.
 * @param {object} [config] Configuracao de preferencia de bola.
 * @param {number} [playerGold=0] Gold atual do jogador.
 * @param {object} [ballPrices] Preços atuais da loja.
 * @returns {number|null} ID da bola alvo (1..4) dentro do teto configurado.
 */
export function resolveRestockBallId(config = {}, playerGold = 0, huntLevel = 0, ballPrices = DEFAULT_BALL_PRICES) {
    const pref = config?.preferredBall || 'auto';
    const id = preferredRestockBallId(pref, config, playerGold, huntLevel);
    const cap = Number(config?.ballMaxGoldPerThrow) || 0;
    const price = Number(ballPrices?.[id] ?? DEFAULT_BALL_PRICES[id]);
    if (cap <= 0 || price <= cap) return id;
    return pickHeadlessBallForCorpse({ level: huntLevel }, { 1: 1, 2: 1, 3: 1, 4: 1 }, config, playerGold, ballPrices);
}

function preferredRestockBallId(pref, config, playerGold, huntLevel) {
    if (pref === 'poke') return 1;
    if (pref === 'great') return 2;
    if (pref === 'super') return 3;
    if (pref === 'ultra' || pref === 'beast') return 4;

    const gold = Number(playerGold || 0);
    if (config?.ballEconomy) return gold >= 50_000 ? 2 : 1;
    if (Number(huntLevel || 0) >= (config?.highLevelUltraThreshold ?? 50) && gold >= 50_000) return 4;
    if (gold >= 2_500_000) return 4;
    if (gold >= 300_000) return 3;
    if (gold >= 50_000) return 2;
    return 1;
}

const MAX_SHOP_BUY_QTY = 9999;
export const INCUBATOR_EGGS = Object.freeze([
    Object.freeze({ id: 'shiny', itemId: 70094, nome: 'Ovo Shiny' }),
    Object.freeze({ id: 'p4', itemId: 70093, nome: 'Mystery Egg P4' }),
    Object.freeze({ id: 'p3', itemId: 70092, nome: 'Mystery Egg P3' }),
    Object.freeze({ id: 'p2', itemId: 70091, nome: 'Mystery Egg P2' }),
]);

export const BUYABLE_POTION_IDS = Object.freeze([
    ITEM_IDS.SMALL_POTION,
    ITEM_IDS.GREAT_POTION,
    ITEM_IDS.ULTRA_POTION,
    ITEM_IDS.HYPER_POTION,
    ITEM_IDS.ULTIMATE_POTION,
    ITEM_IDS.GOLDEN_POTION,
]);
export const POTION_IDS = BUYABLE_POTION_IDS;

/**
 * Normaliza uma lista de IDs de pocoes validas para auto.set (potionIds).
 * @param {unknown} raw Lista ou valor bruto configurado pelo usuario.
 * @returns {number[]} IDs unicos validos de pocoes.
 */
export function normalizePotionIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        const id = Number(item);
        if (POTION_IDS.includes(id) && !seen.has(id)) {
            seen.add(id);
            out.push(id);
        }
    }
    return out;
}

/**
 * Resolve o ID compravel de pocao com base na config explicita ou preferencias nativas (potionIds).
 * @param {object} [state] Estado atual do jogador.
 * @param {object} [config] Configuracao headless (restockPotionId e preferredPotionIds).
 * @returns {number} ID da pocao compravel (200..204 ou 70070, a Golden).
 */
export function resolveRestockPotionId(state = null, config = null, catalog = null) {
    if (shouldOptimizePotion(config)) {
        const best = pickOptimizedPotion(state, catalog || {});
        if (best) return best.id;
    }
    const explicit = Number(config?.restockPotionId || 0);
    if (BUYABLE_POTION_IDS.includes(explicit)) {
        return explicit;
    }
    const configured = normalizePotionIds(config?.preferredPotionIds)
        .filter((id) => BUYABLE_POTION_IDS.includes(id));
    if (configured.length > 0) {
        return configured[0];
    }
    const enabled = Array.isArray(state?.automation?.potionIds)
        ? state.automation.potionIds.map((id) => Number(id)).filter((id) => BUYABLE_POTION_IDS.includes(id))
        : [];
    if (enabled.length === 0 || enabled.includes(ITEM_IDS.SMALL_POTION)) {
        return ITEM_IDS.SMALL_POTION;
    }
    return Math.min(...enabled);
}

/**
 * Calcula o limiar minimo automatico proporcional ao estoque alvo quando o usuario configura um alvo alto.
 * @param {number} target Estoque alvo configurado.
 * @param {number} explicitMin Minimo base configurado.
 * @returns {number} Limiar efetivo (entre explicitMin e target).
 */
export function computeEffectiveRestockMin(target, explicitMin) {
    const cleanTarget = Math.max(0, Math.floor(Number(target || 0)));
    if (cleanTarget <= 0) return 0;
    const cleanMin = Math.max(1, Math.floor(Number(explicitMin || 1)));
    return Math.min(cleanTarget, cleanMin);
}

/**
 * Seleciona a melhor especie da cartela do Prey considerando a hunt atual, a hunt alvo,
 * o ranking seguro do Guia de Hunt, hunts liberadas (nivel/area/objetivo/Outland) e deduplicacao
 * entre as duas cartelas.
 * @param {object} [params] Lista de opcoes, estado, field, catalog, config e otherCartelaPk.
 * @returns {{ pk: number|null, reason: string }} ID escolhido e motivo legivel.
 */
export function selectBestPreySpecies({
    lista,
    state = {},
    field = null,
    catalog = {},
    config = {},
    otherCartelaPk = null,
} = {}) {
    if (!Array.isArray(lista) || lista.length === 0) return { pk: null, reason: 'empty' };
    const candidates = [];
    const seen = new Set();
    for (const item of lista) {
        const rawId = (item && typeof item === 'object') ? (item.pk ?? item.pokeId ?? item.id) : item;
        const id = Number(rawId);
        if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
            seen.add(id);
            candidates.push(id);
        }
    }
    if (candidates.length === 0) return { pk: null, reason: 'empty' };

    const otherPk = otherCartelaPk != null && Number.isFinite(Number(otherCartelaPk))
        ? Number(otherCartelaPk)
        : null;
    const trainerLvl = Number(state?.level || 0);
    const unlockedSlugs = Array.isArray(state?.huntsLiberadas)
        ? new Set(state.huntsLiberadas.map(String))
        : null;
    const isHuntUnlocked = (h) => {
        if (!h || typeof h !== 'object') return false;
        if (trainerLvl > 0 && Number(h.nivel || 0) > trainerLvl) return false;
        if (h.requer && unlockedSlugs && !unlockedSlugs.has(String(h.slug))) return false;
        return true;
    };
    const speciesWeightMap = (hunt) => {
        const map = new Map();
        for (const sp of hunt?.especies || []) {
            if (sp?.pokeId == null) continue;
            const pid = Number(sp.pokeId);
            if (!Number.isInteger(pid) || pid <= 0) continue;
            const w = Number(sp.pontos || 0);
            if (!map.has(pid) || w > map.get(pid)) map.set(pid, w);
        }
        return map;
    };

    // Nivel 1: especies da hunt ativa no momento
    const currentSlug = state?.huntSlug || field?.getScene?.()?.slug || null;
    const currentHunt = currentSlug ? (catalog?.huntsBySlug?.[currentSlug] || null) : null;
    const currentMap = speciesWeightMap(currentHunt);
    const primaryCurId = catalog?.huntSpeciesId != null ? Number(catalog.huntSpeciesId) : null;
    if (Number.isInteger(primaryCurId) && primaryCurId > 0 && !currentMap.has(primaryCurId)) {
        currentMap.set(primaryCurId, 0);
    }
    const curMatches = candidates.filter((id) => currentMap.has(id));
    if (curMatches.length > 0) {
        curMatches.sort((a, b) => {
            const wDiff = (currentMap.get(b) || 0) - (currentMap.get(a) || 0);
            if (wDiff !== 0) return wDiff;
            return Number(b === primaryCurId) - Number(a === primaryCurId);
        });
        return {
            pk: curMatches[0],
            reason: currentHunt?.nome ? `hunt atual (${currentHunt.nome})` : 'hunt atual',
        };
    }

    const onlyCurrent = config?.preySelection === 'current';
    if (onlyCurrent && state?.noCentro !== true) {
        return { pk: null, reason: 'waiting-current' };
    }

    // Nivel 2: hunt alvo configurada (Guia auto, objetivo ou targetHuntSlug)
    if (config?.targetHuntSlug) {
        const targetHunt = catalog?.huntsBySlug?.[config.targetHuntSlug] || null;
        const targetMap = speciesWeightMap(targetHunt);
        const targetMatches = candidates.filter((id) => targetMap.has(id));
        if (targetMatches.length > 0) {
            targetMatches.sort((a, b) => (targetMap.get(b) || 0) - (targetMap.get(a) || 0));
            return {
                pk: targetMatches[0],
                reason: targetHunt?.nome ? `hunt alvo (${targetHunt.nome})` : 'hunt alvo',
            };
        }
    }
    if (onlyCurrent) {
        return { pk: null, reason: 'waiting-current' };
    }

    // Nivel 3: ranking seguro do Guia de Hunt
    if (Array.isArray(catalog?.huntGuideRanked) && catalog.huntGuideRanked.length > 0 && catalog?.huntsBySlug) {
        const byCandidate = new Map();
        catalog.huntGuideRanked.forEach((row, rankIndex) => {
            if (!row?.slug || row.unsafe === true) return;
            const hunt = catalog.huntsBySlug[row.slug];
            if (!isHuntUnlocked(hunt)) return;
            const wMap = speciesWeightMap(hunt);
            for (const id of candidates) {
                if (!wMap.has(id)) continue;
                const prev = byCandidate.get(id);
                const weight = wMap.get(id) || 0;
                if (!prev || rankIndex < prev.rankIndex || (rankIndex === prev.rankIndex && weight > prev.weight)) {
                    byCandidate.set(id, {
                        id,
                        rankIndex,
                        weight,
                        huntName: String(hunt.nome || row.name || row.slug),
                    });
                }
            }
        });
        if (byCandidate.size > 0) {
            const rankedMatches = [...byCandidate.values()].sort((a, b) =>
                (Number(b.id !== otherPk) - Number(a.id !== otherPk)) ||
                (a.rankIndex - b.rankIndex) ||
                (b.weight - a.weight)
            );
            const best = rankedMatches[0];
            return {
                pk: best.id,
                reason: `Guia de Hunt #${best.rankIndex + 1} (${best.huntName})`,
            };
        }
    }

    // Nivel 4: pontuacao sobre todas as hunts liberadas
    if (Array.isArray(catalog?.huntsList) && catalog.huntsList.length > 0) {
        const inOutland = isOutlandContext(state, catalog);
        const currentArea = String(currentHunt?.area || '').toLowerCase();
        const activePk = (state?.pokemons || []).find((p) => p && String(p.id) === String(state?.activeId));
        const activeLvl = Number(activePk?.level || state?.level || 0);
        const speciesById = catalog?.speciesById instanceof Map ? catalog.speciesById : null;
        const typeChart = catalog?.typeChart && typeof catalog.typeChart === 'object' ? catalog.typeChart : null;
        const activeEsp = activePk && speciesById ? speciesById.get(Number(activePk.speciesId || 0)) || null : null;
        const activeTypes = activePk
            ? (Array.isArray(activePk.tipos) && activePk.tipos.length
                ? activePk.tipos
                : [activeEsp?.type1, activeEsp?.type2].filter(Boolean))
            : [];
        const matchupMultFor = (spId) => {
            if (!speciesById || !typeChart || activeTypes.length === 0) return 1;
            const defEsp = speciesById.get(spId);
            if (!defEsp) return 1;
            const defTypes = [defEsp.type1, defEsp.type2].filter(Boolean);
            if (defTypes.length === 0) return 1;
            let best = 0;
            for (const atk of activeTypes) {
                const row = typeChart[String(atk).toUpperCase()] || typeChart[atk] || null;
                let m = 1;
                if (row && typeof row === 'object') {
                    for (const def of defTypes) {
                        const v = row[String(def).toUpperCase()] ?? row[def];
                        if (Number.isFinite(Number(v))) m *= Number(v);
                    }
                }
                if (m > best) best = m;
            }
            return best;
        };
        const objMode = config?.farmObjective || 'off';
        const pokedexSet = objMode === 'pokedex' && state?.pokedex ? getPokedexCapturedSet(state.pokedex) : null;
        const bestiary = objMode === 'bestiary' && state?.bestiario && typeof state.bestiario === 'object'
            ? state.bestiario
            : null;
        const unlockedHunts = catalog.huntsList.filter(isHuntUnlocked);
        const scored = [];

        for (const id of candidates) {
            const matches = [];
            for (const h of unlockedHunts) {
                const sp = (h.especies || []).find((entry) => Number(entry?.pokeId) === id);
                if (sp) matches.push({ hunt: h, weight: Number(sp.pontos || 0) });
            }
            if (matches.length === 0) continue;

            const safePool = activeLvl > 0
                ? matches.filter((m) => Number(m.hunt.nivel || 0) <= activeLvl + 20)
                : matches;
            const pool = safePool.length > 0 ? safePool : matches;
            pool.sort((a, b) => (Number(b.hunt.nivel || 0) - Number(a.hunt.nivel || 0)) || (b.weight - a.weight));
            const rep = pool[0];
            const dexKey = chavePokedex(id);
            const missingPokedex = pokedexSet ? !pokedexSet.has(String(dexKey ?? id)) : false;
            const missingBestiary = bestiary ? readBestiaryKills(bestiary, { key: String(id), pokeId: id }) < 25_000 : false;
            const matchesOutland = inOutland && matches.some((m) =>
                String(m.hunt.area || '').toLowerCase() === 'outland' ||
                String(m.hunt.slug || '').toLowerCase().startsWith('outland')
            );
            const sameArea = Boolean(currentArea) && matches.some((m) =>
                String(m.hunt.area || '').toLowerCase() === currentArea
            );

            scored.push({
                id,
                notDup: otherPk == null || id !== otherPk,
                missingInCollection: missingPokedex || missingBestiary,
                matchesOutland,
                bestLevel: Number(rep.hunt.nivel || 0),
                typeMult: matchupMultFor(id),
                sameArea,
                bestWeight: rep.weight,
                huntName: String(rep.hunt.nome || rep.hunt.slug),
            });
        }

        if (scored.length > 0) {
            scored.sort((a, b) =>
                (Number(b.notDup) - Number(a.notDup)) ||
                (Number(b.missingInCollection) - Number(a.missingInCollection)) ||
                (Number(b.matchesOutland) - Number(a.matchesOutland)) ||
                (b.bestLevel - a.bestLevel) ||
                (b.typeMult - a.typeMult) ||
                (Number(b.sameArea) - Number(a.sameArea)) ||
                (b.bestWeight - a.bestWeight)
            );
            const best = scored[0];
            return {
                pk: best.id,
                reason: `melhor hunt liberada (${best.huntName}, Nv ${best.bestLevel})`,
            };
        }
    }

    // Nivel 5: fallback evitando repetir a outra cartela
    const fallbackId = candidates.find((id) => otherPk == null || id !== otherPk) ?? candidates[0];
    return { pk: fallbackId, reason: 'fallback' };
}

const AUTO_BALL_RESTORE_MAX_TRIES = 5;
// Teto da espera pela cura no Centro: passado isso, volta à hunt mesmo sem a vida cheia aparecer.
const CENTER_HEAL_WAIT_MS = 15_000;
// Vários caídos juntos: uma bola por vez, no ritmo de quem clica um a um na lista.
const BALL_THROW_GAP_MS = 700;

// Espera extra entre tentativas iguais que o jogo não atendeu (a 1ª repetição segue no ritmo normal de cada ação).
const RETRY_STEPS_MS = [0, 2 * 60_000, 10 * 60_000, 30 * 60_000];

/** `mark` resume o que muda quando o jogo atende: com marca nova, a contagem recomeça. */
function retryBlocked(tracker, kind, mark, nowMs) {
    const last = tracker.retries?.[kind];
    if (!last || last.mark !== mark) return false;
    return nowMs - last.at < RETRY_STEPS_MS[Math.min(last.count, RETRY_STEPS_MS.length) - 1];
}

function noteTry(tracker, kind, mark, nowMs) {
    tracker.retries ??= {};
    const previous = tracker.retries[kind]?.mark === mark ? tracker.retries[kind] : null;
    tracker.retries[kind] = { mark, at: nowMs, count: (previous?.count || 0) + 1, previous };
    if (previous?.previous) previous.previous.previous = null; // guarda só as duas últimas
}

function undoTry(tracker, action) {
    if (action?.t === 'auto.set' && tracker.savedAutoBall && tracker.autoBallRestoreTries > 0) tracker.autoBallRestoreTries -= 1;
    const kind = RETRY_KIND[action?.t]?.(action);
    const last = kind && tracker.retries?.[kind];
    if (!last) return;
    if (last.previous) tracker.retries[kind] = last.previous;
    else delete tracker.retries[kind];
}

const RETRY_KIND = {
    'passe.resgatar': () => 'pass',
    'prey.roletar': (action) => `prey${action.cartela}`,
    'prey.escolher': (action) => `prey${action.cartela}`,
    'chocadeira.colocar': () => 'incubator',
    'ovoShiny.fabricar': () => 'shinyEgg',
    'pvp.quest.resgatarTudo': () => 'pvpQuests',
    'mistico.entrar': () => 'mystic',
    'auto.set': () => 'autoSet',
};

// Inscrição que não saiu: tenta de novo em instantes, e não só depois dos 10 min de espera.
const ENROLL_UNSENT_RETRY_MS = 15_000;

// Metas de shared/pvp-quests.mjs, na ordem dos contadores `p`. O bônus é o bit seguinte à última quest.
const PVP_QUEST_GOALS = Object.freeze({
    d: [100, 30, 10, 500_000, 200],
    s: [2_500, 1_000, 100, 100, 100, 10, 100, 50],
});

/**
 * Conta as quests de PvP do dia e da semana prontas e ainda não resgatadas (o que libera "Resgatar tudo" na tela).
 * @param {object|null} quests `eu.pvpQuests` do jogo: { d: { k, p, r }, s: { k, p, r } }.
 * @param {number} nowMs Agora no relógio do servidor.
 * @returns {number}
 */
export function countClaimablePvpQuests(quests, nowMs = Date.now()) {
    const brt = new Date(Number(nowMs) - PASSE_FUSO_MS);
    const day = brt.toISOString().slice(0, 10);
    const week = new Date(brt.getTime() - brt.getUTCDay() * DIA_MS).toISOString().slice(0, 10);
    let ready = 0;
    for (const [period, key] of [['d', day], ['s', week]]) {
        const group = quests?.[period];
        if (group?.k !== key || !Array.isArray(group.p)) continue;
        const done = PVP_QUEST_GOALS[period].map((goal, i) => Number(group.p[i]) >= goal);
        done.push(done.every(Boolean));
        ready += done.filter((ok, i) => ok && !((Number(group.r) >>> i) & 1)).length;
    }
    return ready;
}

/**
 * A ação foi decidida, mas não chegou a sair: não vale como tentativa nem como resposta dada.
 * @param {object} tracker Tracker da conta.
 * @param {object} action Ação que o envio recusou.
 */
export function forgetUnsentAction(tracker, action) {
    if (action?.t === 'mistico.bola') tracker.lastMysticPrazo = null;
    else if (action?.t === 'torre.escolher') tracker.lastTowerChoiceKey = null;
    else if (action?.t === 'torre.entrar' && tracker.autoTowerEntry) tracker.autoTowerEntry.sentAt = 0;
    else if (action?.t === 'boss.entrar') tracker.bossFight = null;
    else if (action?.t === 'mistico.entrar') tracker.pendingTimedEntryUntil = 0; // nextMysticEntryAt segue: Safari e Torre passam na frente
    else if (action?.t === 'raid.inscrever' && tracker.lastRaidEnrollAt) {
        tracker.nextRaidEnrollAt = tracker.lastRaidEnrollAt + ENROLL_UNSENT_RETRY_MS;
        tracker.lastRaidEnrollAt = 0;
    } else if (action?.t === 'showdown.inscrever' && tracker.lastShowdownEnrollAt) {
        tracker.nextShowdownEnrollAt = tracker.lastShowdownEnrollAt + ENROLL_UNSENT_RETRY_MS;
        tracker.lastShowdownEnrollAt = 0;
    }
    undoTry(tracker, action);
}

/**
 * A ação repetida tomou o lugar da igual que ainda esperava na fila (pausa longa): as duas viram um envio só,
 * então contam como uma tentativa.
 * @param {object} tracker Tracker da conta.
 * @param {object} action Ação nova, já contada.
 */
export function forgetReplacedTry(tracker, action) {
    undoTry(tracker, action);
}

/**
 * Voltou de uma queda: o que ainda está aberto no estado novo não foi respondido, então pode ser respondido de novo.
 * Na Arena Mística, só se a bola não saiu da mochila.
 */
export function reopenUnanswered(tracker, state) {
    if (state?.torre?.escolha) tracker.lastTowerChoiceKey = null;
    const thrown = tracker.mysticThrow;
    if (thrown && !thrown.accepted && tracker.lastMysticPrazo === mysticBallDeadline(state)
        && Number(state.balls?.[thrown.ballId] ?? 0) >= thrown.before) tracker.lastMysticPrazo = null;
}

/** Prazo para jogar a única bola da Arena Mística. O jogo manda em mistico.caido; 0 com o lendário de pé ou a bola já jogada. */
export function mysticBallDeadline(state) {
    const arena = state?.mistico;
    if (!arena || arena.arremessou) return 0;
    return Number(arena.caido?.prazo ?? arena.prazo ?? 0) || 0;
}

/** O jogo tirou a conta desta hunt porque o time só caía nela; vale o mesmo 1 h da Melhor hunt do jogo. */
export const HUNT_TOO_STRONG_MS = 3_600_000;

/**
 * Motivo para não voltar sozinho do Centro, igual ao "Voltar à hunt" do jogo: time caiu e não há poção nem Revive,
 * ou o jogo avisou que a hunt é forte demais. O clique da pessoa não passa por aqui.
 * @returns {'itens'|'forte'|null}
 */
export function huntReturnBlock(state, tracker, slug, nowMs = Date.now()) {
    const strong = tracker?.huntTooStrong;
    if (strong && strong.slug === slug && nowMs < strong.until) return 'forte';
    if (!tracker?.returnNeedsCure || !state?.items) return null;
    return hasCureInBag(state) ? null : 'itens';
}

/** Com o "Repor itens" do jogo ligado, o Nexo só compra um tipo de item zerado há este tempo. */
const GAME_RESTOCK_WAIT_MS = 180_000;
/** Com o resgate do Passe do jogo ligado, o Nexo só resgata se o prêmio seguir parado por este tempo. */
const GAME_PASS_WAIT_MS = 600_000;

/** Há quanto tempo a conta está sem nenhuma bola, poção ou Revive (0 quando ainda tem). */
function outOfStockTimes(tracker, state, nowMs) {
    const total = (bag, ids) => ids.reduce((sum, id) => sum + Number(bag?.[id] ?? 0), 0);
    const stock = {
        ball: total(state.balls, Object.keys(DEFAULT_BALL_PRICES)),
        potion: total(state.items, HEALING_POTION_ORDER),
        revive: total(state.items, [ITEM_IDS.REVIVE, ITEM_IDS.MAX_REVIVE]),
    };
    const since = tracker.outOfStockAt ??= {};
    return Object.fromEntries(Object.entries(stock).map(([kind, left]) => {
        since[kind] = left > 0 ? null : (since[kind] ?? nowMs);
        return [kind, since[kind] == null ? 0 : nowMs - since[kind]];
    }));
}

/** Captura do próprio jogo que joga em todo caído: precisa de VIP e de alguma das bolas escolhidas na mochila. */
export function nativeBallCoversAll(state, nowMs = Date.now()) {
    if (!state?.loja?.vip || !hasActiveVip(state, nowMs) || !state.automation?.autoBallSemParar) return false;
    const chosen = state.automation.ballIds;
    if (!Array.isArray(chosen) || !chosen.length || !state.balls) return true;
    return chosen.some((id) => Number(state.balls[id] ?? 0) > 0);
}

/**
 * O que impede gastar os pontos da barra de Sacrificio agora (minimo escolhido, boost ativo com mais de 60 s ou resgate recente).
 * Vale para o resgate automatico e para o "Resgatar tudo".
 * @returns {'pontos'|'boost'|null} null quando pode resgatar
 */
export function sacrificeRedeemBlock(state, config, tracker, nowMs) {
    const chosen = Number(config?.autoSacrificeMinPts);
    const minPts = [50, 125, 250, 500, 1000].includes(chosen) ? chosen : 50;
    if (Number(state?.automation?.sacrificio?.pts || 0) < minPts) return 'pontos';
    const boostAte = Number(state?.automation?.sacrificio?.ate ?? state?.sacrificio?.boostAte ?? 0);
    if (boostAte > nowMs + 60_000 || !cooldownReady(nowMs, tracker?.lastSacrificeRedeemAt, tracker?.nextSacrificeRedeemAt, 60_000)) return 'boost';
    return null;
}

/** O Nexo escolhe a ordem das poções nesta conta (melhor custo ou lista escolhida no Hub). */
const managesPotionOrder = (config) => shouldOptimizePotion(config) || normalizePotionIds(config?.preferredPotionIds).length > 0;
const hasCureInBag = (state) => !state?.items
    || [...HEALING_POTION_ORDER, ITEM_IDS.REVIVE, ITEM_IDS.MAX_REVIVE].some((id) => Number(state.items[id] ?? 0) > 0);

/** O que falta acertar na cura do próprio jogo, respeitando o que a pessoa mudou por lá. */
function planAutoSet({ state, config = {}, catalog = {}, tracker = {} }) {
    const currentPotionIds = Array.isArray(state?.automation?.potionIds) ? state.automation.potionIds.map(Number) : [];
    let preferredPotionIds = normalizePotionIds(config.preferredPotionIds);
    tracker.potionChoice = null;
    if (shouldOptimizePotion(config)) {
        const best = pickOptimizedPotion(state, catalog);
        if (best) {
            tracker.potionChoice = best;
            const base = preferredPotionIds.length > 0 ? preferredPotionIds : currentPotionIds;
            const stockedFallbacks = best.ranked.filter((p) => Number(state.items?.[p.id]) > 0).map((p) => p.id);
            preferredPotionIds = normalizePotionIds([best.id, ...stockedFallbacks, ...base]);
        }
    }
    if (tracker.nativeHealOff?.ordemPocoes) preferredPotionIds = [];
    const turnOn = HEAL_ITEMS.filter((item) => keepsHealItem(config, tracker, item.id)).map((item) => item.field);
    return {
        turnOn,
        preferredPotionIds,
        currentPotionIds,
        needsHeal: Boolean(state?.automation) && turnOn.some((field) => !state.automation[field]),
        needsPotionSync: Boolean(state?.automation) && preferredPotionIds.length > 0
            && preferredPotionIds.join() !== currentPotionIds.join(),
    };
}

function buildAutoSet({ state, tracker, plan }) {
    const payload = { t: 'auto.set' };
    for (const campo of CAMPOS_AUTO_SET) {
        if (state.automation[campo] !== undefined) payload[campo] = state.automation[campo];
    }
    for (const field of plan.turnOn) payload[field] = true;
    if (plan.preferredPotionIds.length > 0) payload.potionIds = [...plan.preferredPotionIds];
    if (tracker.savedAutoBall) {
        payload.autoBallAteCapturar = tracker.savedAutoBall.autoBallAteCapturar;
        payload.autoBallSemParar = tracker.savedAutoBall.autoBallSemParar;
    }
    return payload;
}

/**
 * Monta o pacote da cura de novo na hora do envio. O jogo troca todas as opções de uma vez, então um pacote decidido
 * antes de uma espera na fila apagaria o que a pessoa mudou nesse meio tempo.
 * @returns {object|null} null quando já não há nada a acertar.
 */
export function refreshAutoSet({ state, config = {}, catalog = {}, tracker = {}, nowMs = Date.now() }) {
    if (!state?.automation || state.torre) return null;
    noteHealChanges(tracker, state, { config, managesOrder: managesPotionOrder(config), hasCure: hasCureInBag(state), nowMs });
    const plan = planAutoSet({ state, config, catalog, tracker });
    if (!plan.needsHeal && !plan.needsPotionSync && !tracker.savedAutoBall) return null;
    const payload = buildAutoSet({ state, tracker, plan });
    tracker.potionOrderAsked = payload.potionIds?.map(Number).join();
    return payload;
}

/**
 * Avalia um tick headless e retorna as acoes WebSocket a enviar sem mutar o state.
 * @param {object} params Contexto contendo state, field, catalog, config, tracker, nowMs, forceRestock e humanPace.
 * @returns {Array<object>} Lista ordenada de payloads WS a enviar.
 */
export function evaluateHeadlessTick({
    state,
    field,
    catalog = {},
    config = {},
    tracker = {},
    nowMs = Date.now(),
    forceRestock = false,
    forcePrey = false,
    desiredMissingKeys = null,
    evolutionReadyList = null,
    liveBuffs = null,
    towerInfo = null,
    humanPace = null,
}) {
    if (!state) return [];
    tracker.slotThrownAt ??= {};

    const actions = [];
    const inTower = Boolean(state.torre);
    const pendingTowerEntry = Boolean(tracker?.towerPendingEntry);
    const pendingTrainerSwap = Boolean(tracker?.trainerTeamSwapPending);

    if (!inTower) noteHealChanges(tracker, state, {
        config, managesOrder: managesPotionOrder(config), hasCure: hasCureInBag(state), nowMs,
    });
    const autoSet = planAutoSet({ state, config, catalog, tracker });
    const { needsHeal: needsNativeHeal, needsPotionSync, preferredPotionIds, currentPotionIds } = autoSet;
    // A captura do próprio jogo nunca é desligada. Quem teve a opção desligada por uma versão antiga recebe de volta
    // exatamente o que estava salvo.
    const savedAutoBall = tracker.savedAutoBall;
    if (savedAutoBall && tracker.autoBallRestoreSent && state.automation &&
        savedAutoBall.autoBallAteCapturar === Boolean(state.automation.autoBallAteCapturar) &&
        savedAutoBall.autoBallSemParar === Boolean(state.automation.autoBallSemParar)) {
        tracker.savedAutoBall = null;
        tracker.autoBallRestoreSent = false;
    }
    // O jogo pode recusar o valor antigo (VIP vencido): desiste em vez de reenviar para sempre.
    if (tracker.savedAutoBall && Number(tracker.autoBallRestoreTries || 0) >= AUTO_BALL_RESTORE_MAX_TRIES &&
        nowMs - (tracker.lastAutoSetAt || 0) >= 5_000) {
        tracker.savedAutoBall = null;
        tracker.autoBallRestoreSent = false;
        tracker.autoBallRestoreTries = 0;
    }
    const needsAutoBallRestore = Boolean(state.automation && tracker.savedAutoBall);
    const autoSetCooldownMs = needsPotionSync || needsAutoBallRestore ? 5_000 : 30_000;
    const autoSetNextAt = tracker.lastAutoSetBaseMs === autoSetCooldownMs ? tracker.nextAutoSetAt : null;

    // O jogo pode guardar a lista de poções de outro jeito: com o mesmo pedido sem efeito, recua em vez de repetir a cada 5 s.
    const autoSetMark = JSON.stringify([
        preferredPotionIds, currentPotionIds,
        state.automation?.autoRevive, state.automation?.autoPotion, state.automation?.autoVoltarHunt,
    ]);

    if (!inTower && (needsNativeHeal || needsPotionSync || needsAutoBallRestore) &&
        (needsAutoBallRestore || !retryBlocked(tracker, 'autoSet', autoSetMark, nowMs)) &&
        cooldownReady(nowMs, tracker.lastAutoSetAt, autoSetNextAt, autoSetCooldownMs)) {
        if (needsAutoBallRestore) {
            tracker.autoBallRestoreSent = true;
            tracker.autoBallRestoreTries = Number(tracker.autoBallRestoreTries || 0) + 1;
        }
        const autoPayload = buildAutoSet({ state, tracker, plan: autoSet });
        tracker.lastAutoSetAt = nowMs;
        tracker.lastAutoSetBaseMs = autoSetCooldownMs;
        tracker.nextAutoSetAt = nextCooldownAt(nowMs, autoSetCooldownMs, humanPace, {
            maxExtra: autoSetCooldownMs <= 5_000 ? 0.65 : 0.45,
        });
        tracker.potionOrderAsked = autoPayload.potionIds?.map(Number).join();
        noteTry(tracker, 'autoSet', autoSetMark, nowMs);
        actions.push(autoPayload);
    }

    const ballsOf = (id) => Number(state.balls?.[id] ?? state.balls?.[String(id)] ?? 0);
    if (tracker.mysticThrow && ballsOf(tracker.mysticThrow.ballId) < tracker.mysticThrow.before) tracker.mysticThrow.accepted = true;
    const mysticPrazo = mysticBallDeadline(state);
    if (mysticPrazo > nowMs && tracker.lastMysticPrazo !== mysticPrazo) {
        const mysticBallId = MYSTIC_BALL_PRIORITY.find((id) => ballsOf(id) > 0);
        if (mysticBallId != null) {
            tracker.lastMysticPrazo = mysticPrazo;
            tracker.mysticThrow = { ballId: mysticBallId, before: ballsOf(mysticBallId), accepted: false };
            actions.push({ t: 'mistico.bola', ballId: mysticBallId });
        }
    }

    let hasFieldCatchPriorityLocal = false;
    // O lendário caído da Arena Mística tem uma bola só, e ela sai por mistico.bola.
    if (config.caidosEnabled !== false && field && !state.mistico?.caido) {
        let corpses = field.getFallenCorpses(nowMs, config.prioritizeExpiring !== false);
        const sceneSlug = field.getScene?.()?.slug || state.huntSlug || '';
        const sceneSpecies = Array.isArray(catalog.huntsBySlug?.[sceneSlug]?.especies)
            ? catalog.huntsBySlug[sceneSlug].especies
            : [];
        const sceneIdByName = new Map();
        for (const sp of sceneSpecies) {
            const nm = String(sp?.nome || '').trim().toLowerCase();
            if (nm && sp?.pokeId != null) sceneIdByName.set(nm, Number(sp.pokeId));
        }
        const resolveCorpseSpeciesId = (c) => {
            if (c.speciesId != null && Number.isFinite(Number(c.speciesId)) && Number(c.speciesId) > 0) return c.speciesId;
            const nm = String(c.nome || '').trim().toLowerCase();
            if (!nm) return null;
            if (sceneIdByName.has(nm)) return sceneIdByName.get(nm);
            const catId = catalog.pokemonIdByName?.[nm];
            return catId != null ? catId : null;
        };
        const hasMissingSet = desiredMissingKeys instanceof Set && desiredMissingKeys.size > 0;
        const isDesiredMissing = (c) => {
            if (!hasMissingSet) return false;
            const k = chavePokedex(resolveCorpseSpeciesId(c));
            return k != null && desiredMissingKeys.has(String(k));
        };
        // autoBallAteCapturar do servidor nao lanca em especies ja registradas na Pokedex;
        // so delegamos quando autoBallSemParar esta ativo para nao matar rolagens de Shiny.
        // Em qualquer modo todo caído leva bola: o jogo não diz antes quais são Shiny.
        if (nativeBallCoversAll(state, nowMs)) {
            corpses = corpses.filter((c) => c.shiny === true || isDesiredMissing(c));
        }
        hasFieldCatchPriorityLocal = Boolean(
            field.getMobs?.().some((m) => !m.morto && isCatchableShinyMob(m, nowMs)) ||
            hasBallForCorpses(corpses, state, config, catalog.ballPrices)
        );
        if (hasMissingSet && corpses.length > 1) {
            corpses = [...corpses].sort((a, b) => {
                if (Boolean(a.shiny) !== Boolean(b.shiny)) return a.shiny ? -1 : 1;
                const ma = isDesiredMissing(a);
                const mb = isDesiredMissing(b);
                if (ma !== mb) return ma ? -1 : 1;
                return 0;
            });
        }
        const throwReady = nowMs - (tracker.lastBallThrowAt ?? -Infinity) >= BALL_THROW_GAP_MS
            && (tracker.nextBallThrowAt == null || nowMs >= Number(tracker.nextBallThrowAt));
        const target = throwReady && corpses.find((c) => nowMs - (tracker.slotThrownAt[c.slot] || 0) >= 1200);
        if (target) {
            const ballId = pickHeadlessBallForCorpse(target, state.balls, config, state.gold, catalog.ballPrices);
            if (ballId != null) {
                const thrownKeys = Object.keys(tracker.slotThrownAt);
                if (thrownKeys.length > 64) {
                    for (const k of thrownKeys) {
                        if (nowMs - (tracker.slotThrownAt[k] || 0) > 60_000) {
                            delete tracker.slotThrownAt[k];
                        }
                    }
                }
                tracker.slotThrownAt[target.slot] = nowMs;
                tracker.lastBallThrowAt = nowMs;
                tracker.nextBallThrowAt = nowMs + (humanPace?.enabled
                    ? humanPace.range(820, 1_550, { floorMs: BALL_THROW_GAP_MS })
                    : BALL_THROW_GAP_MS);
                actions.push({ t: 'ball.throw', ballId, slot: target.slot });
            }
        }
    } else if (field) {
        hasFieldCatchPriorityLocal = Boolean(field.getMobs?.().some((m) => isCatchableShinyMob(m, nowMs)));
    }

    if ((forceRestock || config.restockEnabled !== false) && (forceRestock || cooldownReady(nowMs, tracker.lastRestockAt, tracker.nextRestockAt, 10_000))) {
        const rawReserve = Number(config.minGoldReserve ?? 50_000);
        const reserveGold = Number.isFinite(rawReserve) ? Math.max(0, rawReserve) : 50_000;
        const rawGold = Number(state.gold || 0);
        const currentGold = Number.isFinite(rawGold) ? Math.max(0, rawGold) : 0;
        let availableGold = Math.max(0, currentGold - reserveGold);
        const checks = [];
        const gameBuys = !forceRestock && gameOwns(state, 'compras', nowMs);

        const currentHuntLevel = Number(catalog.huntsBySlug?.[state.huntSlug]?.nivel || 0) || 0;
        const ballId = resolveRestockBallId(config, currentGold, currentHuntLevel, catalog.ballPrices);
        const rawBallTarget = Number(config.targetBalls ?? 100);
        const ballTarget = Number.isFinite(rawBallTarget) ? Math.max(0, Math.floor(rawBallTarget)) : 100;
        if (ballTarget > 0 && ballId != null) {
            const curBalls = Number(state.balls?.[ballId] ?? state.balls?.[String(ballId)] ?? 0);
            checks.push({
                kind: 'ball',
                id: ballId,
                current: Number.isFinite(curBalls) ? Math.max(0, curBalls) : 0,
                min: computeEffectiveRestockMin(ballTarget, config.minBalls ?? 25),
                target: ballTarget,
                price: Number(catalog.ballPrices?.[ballId] ?? DEFAULT_BALL_PRICES[ballId] ?? 50),
            });
        }

        const rawPotionTarget = Number(config.targetPotions ?? 100);
        const potionTarget = Number.isFinite(rawPotionTarget) ? Math.max(0, Math.floor(rawPotionTarget)) : 100;
        let potionFallbackFrom = null;
        if (config.restockSmallPotion !== false && potionTarget > 0) {
            let potionId = resolveRestockPotionId(state, config, catalog);
            if (tracker.nativeHealOff?.ordemPocoes && !currentPotionIds.includes(potionId)) {
                // A pessoa escolheu as poções no jogo: comprar outra seria gastar com uma que a cura não usa.
                potionId = currentPotionIds.find((id) => BUYABLE_POTION_IDS.includes(id)) ?? potionId;
            }
            const priceOfPotion = (id) => Number(catalog.itemPrices?.[id] ?? DEFAULT_ITEM_PRICES[id]);
            if (Number(state.items?.[potionId] || 0) === 0 && priceOfPotion(potionId) > availableGold) {
                const fallback = tracker.potionChoice?.ranked.find((p) => p.price <= availableGold);
                if (fallback) {
                    potionFallbackFrom = potionId;
                    potionId = fallback.id;
                }
            }
            const curPotions = Number(state.items?.[potionId] ?? state.items?.[String(potionId)] ?? 0);
            checks.push({
                kind: 'item',
                id: potionId,
                current: Number.isFinite(curPotions) ? Math.max(0, curPotions) : 0,
                min: computeEffectiveRestockMin(potionTarget, config.minPotions ?? 20),
                target: potionTarget,
                price: priceOfPotion(potionId),
            });
        }

        const rawReviveTarget = Number(config.targetRevives ?? 50);
        const reviveTarget = Number.isFinite(rawReviveTarget) ? Math.max(0, Math.floor(rawReviveTarget)) : 50;
        if (config.restockRevive !== false && reviveTarget > 0) {
            const curRevives = Number(state.items?.[ITEM_IDS.REVIVE] ?? state.items?.[String(ITEM_IDS.REVIVE)] ?? 0);
            checks.push({
                kind: 'item',
                id: ITEM_IDS.REVIVE,
                current: Number.isFinite(curRevives) ? Math.max(0, curRevives) : 0,
                min: computeEffectiveRestockMin(reviveTarget, config.minRevives ?? 10),
                target: reviveTarget,
                price: Number(catalog.itemPrices?.[ITEM_IDS.REVIVE] ?? DEFAULT_ITEM_PRICES[ITEM_IDS.REVIVE]),
            });
        }

        if (!gameBuys) tracker.outOfStockAt = null;
        const outOfStockFor = gameBuys ? outOfStockTimes(tracker, state, nowMs) : null;
        // Com pouco gold, primeiro a cura (poção), depois o revive e por ultimo a bola: sem cura o farm morre.
        const restockPriority = (item) => (item.kind === 'ball' ? 2 : item.id === ITEM_IDS.REVIVE ? 1 : 0);
        checks.sort((a, b) => restockPriority(a) - restockPriority(b));
        let boughtAny = false;
        let neededAny = false;
        let blockedByGold = false;
        for (const item of checks) {
            const needsBuy = forceRestock ? item.current < item.target : item.current < item.min;
            if (!needsBuy || !Number.isFinite(item.price) || item.price <= 0) continue;
            // O "Repor itens" do jogo é quem compra. Se mesmo assim acabar tudo, o Nexo não deixa a conta parada.
            if (gameBuys && !(outOfStockFor[item.kind === 'ball' ? 'ball' : (item.id === ITEM_IDS.REVIVE ? 'revive' : 'potion')] >= GAME_RESTOCK_WAIT_MS)) continue;
            const deficit = Math.max(0, item.target - item.current);
            if (deficit <= 0) continue;
            neededAny = true;
            const qty = Math.min(MAX_SHOP_BUY_QTY, deficit, Math.floor(availableGold / item.price));
            if (qty >= 1) {
                availableGold -= qty * item.price;
                boughtAny = true;
                actions.push({ t: 'shop.buy', kind: item.kind, id: item.id, qty });
            } else {
                blockedByGold = true;
            }
        }
        tracker.lastRestockReport = {
            at: nowMs,
            boughtAny,
            neededAny,
            blockedByGold,
            currentGold,
            reserveGold,
            potionFallbackFrom,
            requests: actions.filter((action) => action.t === 'shop.buy'),
        };
        if (boughtAny || forceRestock) {
            tracker.lastRestockAt = nowMs;
            tracker.nextRestockAt = nextCooldownAt(nowMs, 10_000, humanPace, { minExtra: 0.05, maxExtra: 0.7 });
        }
    }

    if (inTower || state.noCentro !== true) {
        tracker.centerHealSinceAt = 0;
        tracker.centerReturnAfterAt = 0;
        tracker.centerReturnWaitSinceAt = 0;
    } else {
        const rawCentroLivre = Number(state.centroLivreEm || 0);
        const centroLivreEm = Number.isFinite(rawCentroLivre) ? rawCentroLivre : 0;
        const canAutoReturn = !pendingTowerEntry && !tracker.bossPendingEntry && !pendingTrainerSwap && !tracker.manualCenter
            && keepsHealItem(config, tracker, 'voltarHunt');
        // Escolher hunt pode desligar a "Melhor hunt" do jogo: com ela valendo, o Nexo só entra se a volta dele falhar.
        const nativeReturnMs = gameOwns(state, 'melhorHunt', nowMs) ? 60_000 : 4_000;
        const huntSlug = canAutoReturn ? (tracker.lastHuntSlug || config.targetHuntSlug) : null;

        // Conta só enquanto a volta é do Nexo: a espera de uma troca de equipe ou de um desafio não entra.
        if (!huntSlug) tracker.centerReturnWaitSinceAt = 0;
        const healTimedOut = Number(tracker.centerReturnWaitSinceAt || 0) > 0
            && nowMs - tracker.centerReturnWaitSinceAt >= CENTER_HEAL_WAIT_MS;

        if (
            humanPace?.enabled
            && nowMs >= centroLivreEm
            && Number(tracker.centerReturnAfterAt || 0) > 0
            && nowMs >= Number(tracker.centerReturnAfterAt)
            && (healTimedOut || teamFullyHealed(state))
            && canAutoReturn
            && huntSlug
            && (!state.automation?.autoVoltarHunt || (tracker.centerHealSinceAt > 0 && nowMs - tracker.centerHealSinceAt >= nativeReturnMs))
            && !huntReturnBlock(state, tracker, huntSlug, nowMs)
        ) {
            tracker.centerReturnAfterAt = 0;
            actions.push({ t: 'hunt.select', slug: huntSlug });
        } else if (
            nowMs >= centroLivreEm &&
            cooldownReady(nowMs, tracker.lastHealAt, tracker.nextHealAt, 5_000)
        ) {
            if (!tracker.centerHealSinceAt) tracker.centerHealSinceAt = nowMs;
            tracker.lastHealAt = nowMs;
            tracker.nextHealAt = nextCooldownAt(nowMs, 5_000, humanPace, { minExtra: 0.06, maxExtra: 0.8 });
            const needsHeal = !teamFullyHealed(state);
            if (needsHeal) actions.push({ t: 'centro.curar' });
            if (canAutoReturn && huntSlug) {
                if (needsHeal && !tracker.centerReturnWaitSinceAt) tracker.centerReturnWaitSinceAt = nowMs;
                const stuckInCenter = nowMs - tracker.centerHealSinceAt >= nativeReturnMs;
                if ((!state.automation?.autoVoltarHunt || stuckInCenter) && !huntReturnBlock(state, tracker, huntSlug, nowMs)) {
                    if (humanPace?.enabled && needsHeal) {
                        tracker.centerReturnAfterAt = nowMs + humanPace.centerReadyPause();
                    } else {
                        tracker.centerReturnAfterAt = 0;
                        actions.push({ t: 'hunt.select', slug: huntSlug });
                    }
                }
            }
        }
    }

    if (config.dailyPassEnabled !== false && state.passe) {
        const passSt = computePassStatus(state.passe, state.level, nowMs);
        const passWindowStart = passSt.hoje * DIA_MS + PASSE_FUSO_MS;
        const passWindowWaiting = Boolean(
            humanPace?.enabled
            && nowMs >= passWindowStart
            && nowMs - passWindowStart < humanPace.dailyWindowOffset('pass', String(passSt.hoje)),
        );
        const mark = JSON.stringify([getSeasonalDayKey(nowMs), state.passe.ultimo, state.passe.degrau, state.passe.vipAte, state.passe.ultimoVip]);
        if (!passSt.canClaim || !gameOwns(state, 'passe', nowMs)) tracker.gamePassSince = null;
        else tracker.gamePassSince ??= nowMs;
        const gameClaims = tracker.gamePassSince != null && nowMs - tracker.gamePassSince < GAME_PASS_WAIT_MS;
        if (
            passSt.canClaim &&
            !gameClaims &&
            !passWindowWaiting &&
            cooldownReady(nowMs, tracker.lastPassAttemptAt, tracker.nextPassAttemptAt, 30_000) &&
            !retryBlocked(tracker, 'pass', mark, nowMs)
        ) {
            tracker.lastPassAttemptAt = nowMs;
            tracker.nextPassAttemptAt = nextCooldownAt(nowMs, 30_000, humanPace, { minExtra: 0.04, maxExtra: 0.6 });
            noteTry(tracker, 'pass', mark, nowMs);
            actions.push({ t: 'passe.resgatar' });
        }
    }

    if (config.pvpQueue && countClaimablePvpQuests(state.pvpQuests, nowMs) > 0) {
        const mark = JSON.stringify([state.pvpQuests.d?.k, state.pvpQuests.d?.r, state.pvpQuests.s?.k, state.pvpQuests.s?.r]);
        if (cooldownReady(nowMs, tracker.lastPvpQuestClaimAt, tracker.nextPvpQuestClaimAt, 30_000) && !retryBlocked(tracker, 'pvpQuests', mark, nowMs)) {
            tracker.lastPvpQuestClaimAt = nowMs;
            tracker.nextPvpQuestClaimAt = nextCooldownAt(nowMs, 30_000, humanPace, { minExtra: 0.04, maxExtra: 0.6 });
            noteTry(tracker, 'pvpQuests', mark, nowMs);
            actions.push({ t: 'pvp.quest.resgatarTudo' });
        }
    }

    if ((forcePrey || (config.preyEnabled !== false && !gameOwns(state, 'prey', nowMs))) && state.automation && (forcePrey || cooldownReady(nowMs, tracker.lastPreyActionAt, tracker.nextPreyActionAt, 15_000))) {
        const dia = getSeasonalDayKey(nowMs);
        const preyWindowStart = Date.parse(`${dia}T00:00:00Z`) + DESLOCAMENTO_SAZONAL_MS;
        const preyWindowWaiting = Boolean(
            !forcePrey
            && humanPace?.enabled
            && Number.isFinite(preyWindowStart)
            && nowMs >= preyWindowStart
            && nowMs - preyWindowStart < humanPace.dailyWindowOffset('prey', dia),
        );
        const liberadas = Number(state.automation.preyCartela2) > 0 ? 2 : 1;
        const prey = state.automation.prey?.dia === dia ? state.automation.prey : { dia, cartelas: [null, null] };

        for (let i = 0; !preyWindowWaiting && i < liberadas; i++) {
            const c = prey.cartelas?.[i] || null;
            const retryKind = `prey${i}`;
            const mark = JSON.stringify([dia, c]);
            if (!forcePrey && retryBlocked(tracker, retryKind, mark, nowMs)) continue; // a outra cartela segue
            if (!c || (!c.bonus && !Array.isArray(c.lista))) {
                tracker.lastPreyActionAt = nowMs;
                tracker.nextPreyActionAt = nextCooldownAt(nowMs, 15_000, humanPace, { minExtra: 0.07, maxExtra: 0.73 });
                noteTry(tracker, retryKind, mark, nowMs);
                actions.push({ t: 'prey.roletar', cartela: i, categoria: 'tudo', dia });
                break;
            }
            if (Array.isArray(c.lista) && c.lista.length > 0 && c.pk == null) {
                if (config.preySelection === 'manual' || config.preyWaitForRanking === true) continue;
                const otherCartela = prey.cartelas?.[1 - i] || null;
                const otherCartelaPk = otherCartela?.pk != null ? Number(otherCartela.pk) : null;
                const pick = selectBestPreySpecies({
                    lista: c.lista,
                    state,
                    field,
                    catalog,
                    config,
                    otherCartelaPk,
                });
                if (pick.pk == null) continue;
                tracker.lastPreyDecision = { cartela: i, pk: pick.pk, reason: pick.reason, at: nowMs };
                tracker.lastPreyActionAt = nowMs;
                tracker.nextPreyActionAt = nextCooldownAt(nowMs, 15_000, humanPace, { minExtra: 0.07, maxExtra: 0.73 });
                noteTry(tracker, retryKind, mark, nowMs);
                actions.push({ t: 'prey.escolher', cartela: i, dia, pk: pick.pk });
                break;
            }
        }
    }

    if (config.incubatorEnabled !== false && !gameOwns(state, 'chocadeira', nowMs) && state.items && cooldownReady(nowMs, tracker.lastIncubatorAt, tracker.nextIncubatorAt, 10_000)) {
        const rawChc = state.chocadeira && typeof state.chocadeira === 'object' ? state.chocadeira : null;
        const totalSlots = Math.max(1, Math.min(6, Math.floor(Number(rawChc?.total)) || 1));
        const usedSlots = new Set(
            (Array.isArray(rawChc?.ovos) ? rawChc.ovos : [])
                .map((o) => Number(o?.slot))
                .filter((s) => Number.isInteger(s) && s >= 0 && s < totalSlots)
        );
        let freeSlot = null;
        for (let s = 0; s < totalSlots; s++) {
            if (!usedSlots.has(s)) {
                freeSlot = s;
                break;
            }
        }
        if (freeSlot !== null) {
            const availableEggs = INCUBATOR_EGGS.filter((e) => Number(state.items[e.itemId] ?? state.items[String(e.itemId)] ?? 0) > 0);
            const egg = availableEggs.find((e) => e.id === config.incubatorFirst) || availableEggs[0];
            const mark = JSON.stringify([getSeasonalDayKey(nowMs), totalSlots, [...usedSlots].sort(), egg?.id]);
            if (egg && !retryBlocked(tracker, 'incubator', mark, nowMs)) {
                tracker.lastIncubatorAt = nowMs;
                tracker.nextIncubatorAt = nextCooldownAt(nowMs, 10_000, humanPace, { minExtra: 0.1, maxExtra: 0.9 });
                noteTry(tracker, 'incubator', mark, nowMs);
                actions.push({ t: 'chocadeira.colocar', slot: freeSlot, ovo: egg.id });
            }
        }
    }

    // Fabricacao automatica de Ovo Shiny (10 fragmentos 70017)
    const eggFragments = Number(state.items?.[70017] || 0);
    const eggDay = getSeasonalDayKey(nowMs);
    if (eggFragments < Number(tracker.retries?.shinyEgg?.fragments || 0)) delete tracker.retries.shinyEgg; // fabricou
    if (
        config.autoCraftShinyEgg !== false &&
        eggFragments >= 10 &&
        cooldownReady(nowMs, tracker.lastShinyEggCraftAt, tracker.nextShinyEggCraftAt, 15_000) &&
        !retryBlocked(tracker, 'shinyEgg', eggDay, nowMs)
    ) {
        tracker.lastShinyEggCraftAt = nowMs;
        tracker.nextShinyEggCraftAt = nextCooldownAt(nowMs, 15_000, humanPace, { minExtra: 0.07, maxExtra: 0.87 });
        noteTry(tracker, 'shinyEgg', eggDay, nowMs);
        tracker.retries.shinyEgg.fragments = eggFragments;
        actions.push({ t: 'ovoShiny.fabricar' });
    }

    // Resgate opt-in de boost de sacrificio (minPts configuravel e sem boost ativo com folga > 60s)
    if (config.autoSacrificeRedeem === true && sacrificeRedeemBlock(state, config, tracker, nowMs) === null) {
        tracker.lastSacrificeRedeemAt = nowMs;
        tracker.nextSacrificeRedeemAt = nextCooldownAt(nowMs, 60_000, humanPace, { minExtra: 0.04, maxExtra: 0.4 });
        actions.push({ t: 'sacrificio.resgatar' });
    }

    const brtNow = new Date(Number(nowMs) - FUSO_BRASILIA_MS);
    const brtDayStartMs = Date.UTC(brtNow.getUTCFullYear(), brtNow.getUTCMonth(), brtNow.getUTCDate()) + FUSO_BRASILIA_MS;
    const raidOpensAt = Number(state.raid?.edicao?.inscricoesDe) || brtDayStartMs;
    const raidClosesAt = Number(state.raid?.edicao?.inscricoesAte) || 0;
    const raidWindowKey = String(state.raid?.edicao?.id ?? raidOpensAt);
    const raidWindowOffset = humanPace?.enabled ? humanPace.dailyWindowOffset('raid', raidWindowKey) : 0;
    const raidWindowWaiting = raidWindowOffset > 0
        && nowMs >= raidOpensAt
        && nowMs - raidOpensAt < raidWindowOffset
        && !(raidClosesAt > 0 && raidClosesAt - nowMs <= raidWindowOffset + 60_000);
    if (
        config.autoRaidEnroll === true &&
        isRaidEnrollmentOpen(state.raid, nowMs) &&
        !raidWindowWaiting &&
        !state.raid?.eu?.inscrito &&
        !state.raid?.inscrito &&
        Number(state.items?.[70000] || 0) >= 1 &&
        cooldownReady(nowMs, tracker.lastRaidEnrollAt, tracker.nextRaidEnrollAt, 600_000)
    ) {
        tracker.lastRaidEnrollAt = nowMs;
        tracker.nextRaidEnrollAt = nextCooldownAt(nowMs, 600_000, humanPace, { minExtra: 0.02, maxExtra: 0.4 });
        actions.push({ t: 'raid.inscrever' });
    }

    const showdown = state.showdown;
    const showdownEdition = showdown?.campeonato;
    const showdownOpens = Number(showdownEdition?.inscricoesDe);
    const showdownCloses = Number(showdownEdition?.inscricoesAte);
    const showdownWindow = showdownEdition
        ? showdownOpens > 0 && showdownCloses > showdownOpens && nowMs >= showdownOpens && nowMs < showdownCloses
        : brtNow.getUTCDay() === 3 && brtNow.getUTCHours() < 20;
    const showdownId = showdownEdition?.id ?? showdown?.abertoId;
    const showdownOpensAt = showdownOpens > 0 ? showdownOpens : brtDayStartMs;
    const showdownWindowKey = String(showdownId ?? showdownOpensAt);
    const showdownWindowOffset = humanPace?.enabled ? humanPace.dailyWindowOffset('showdown', showdownWindowKey) : 0;
    const showdownWindowWaiting = showdownWindowOffset > 0
        && nowMs >= showdownOpensAt
        && nowMs - showdownOpensAt < showdownWindowOffset
        && !(showdownCloses > 0 && showdownCloses - nowMs <= showdownWindowOffset + 60_000);
    if (
        config.autoShowdownEnroll === true &&
        showdownWindow &&
        !showdownWindowWaiting &&
        Number(state.level || 0) >= 100 &&
        showdownId &&
        !(showdown?.eu?.inscrito ?? showdown?.inscrito) &&
        cooldownReady(nowMs, tracker.lastShowdownEnrollAt, tracker.nextShowdownEnrollAt, 600_000)
    ) {
        tracker.lastShowdownEnrollAt = nowMs;
        tracker.nextShowdownEnrollAt = nextCooldownAt(nowMs, 600_000, humanPace, { minExtra: 0.02, maxExtra: 0.4 });
        actions.push({ t: 'showdown.inscrever', id: showdownId });
    }

    // Troca de equipe
    if (inTower) {
        actions.push(...evaluateTowerTeamSwap(state, { towerInfo, catalog, config, tracker, nowMs, humanPace }));
    } else {
        const seasonalActions = evaluateSeasonalTeamSwap(state, catalog, config, tracker, nowMs, { humanPace });
        if (seasonalActions.length > 0) {
            actions.push(...seasonalActions);
        } else {
            actions.push(...evaluateTeamAutoManage(state, catalog, config, tracker, nowMs, { humanPace }));
        }
    }

    // Auto-evolucao de Pokedex e Safari Inteligente
    if (Array.isArray(evolutionReadyList)) {
        actions.push(...evaluateAutoPokedexEvolve(state, evolutionReadyList, config, tracker, nowMs, { humanPace }));
    }
    if (!inTower && !pendingTowerEntry) {
        actions.push(...evaluateAutoOutlandTier(state, config, tracker, nowMs, catalog, { humanPace }));
        const hasCatchPriority = hasFieldCatchPriorityLocal || actions.some((a) => a.t === 'ball.throw');
        const combatLocked = Boolean(
            state.huntSlug && !state.noCentro && !state.casa?.dentro && !state.boss?.arena &&
            Number(state.centroLivreEm || 0) > nowMs
        );
        const mysticTickets = Number(state.items?.[70090]) || 0;
        const mysticRetry = tracker.retries?.mystic;
        if (mysticRetry && (state.mistico || mysticTickets < Number(mysticRetry.tickets || 0))) delete tracker.retries.mystic; // entrou
        if (!combatLocked && !hasCatchPriority && !tracker?.manualCenter && !tracker?.trainerTeamSwapPending && canEnterTimedEvent(state, tracker, nowMs)) {
            const hasMysticBall = MYSTIC_BALL_PRIORITY.some((id) => Number(state.balls?.[id]) > 0);
            // Pedido que o jogo não atendeu espera cada vez mais; enquanto isso, Safari e Torre seguem.
            const mysticReady = nowMs >= Number(tracker.nextMysticEntryAt || 0) && !retryBlocked(tracker, 'mystic', '', nowMs);
            if (config.autoMisticoEnter === true && mysticTickets >= 1 && hasMysticBall && mysticReady) {
                tracker.pendingTimedEntryUntil = nowMs + 30_000;
                tracker.nextMysticEntryAt = nowMs + 30_000;
                noteTry(tracker, 'mystic', '', nowMs);
                tracker.retries.mystic.tickets = mysticTickets;
                actions.push({ t: 'mistico.entrar' });
            } else {
                actions.push(...evaluateAutoSafariSmart(state, liveBuffs, config, tracker, nowMs, { humanPace }));
            }
        }
    }

    return actions;
}

const HEALING_POTION_ORDER = Object.freeze([
    ITEM_IDS.ULTIMATE_POTION,
    ITEM_IDS.HYPER_POTION,
    ITEM_IDS.ULTRA_POTION,
    ITEM_IDS.GREAT_POTION,
    ITEM_IDS.SMALL_POTION,
    ITEM_IDS.GOLDEN_POTION,
]);

function lookupCatalogSpecies(catalog, speciesId) {
    const id = Number(speciesId);
    if (!catalog || !Number.isFinite(id) || id <= 0) return null;
    if (catalog instanceof Map) return catalog.get(id) ?? null;
    const sources = [catalog.speciesById, catalog.byId, catalog.pokemonById];
    for (const src of sources) {
        if (!src) continue;
        if (src instanceof Map && src.has(id)) return src.get(id);
        if (typeof src === 'object') {
            const hit = src[id] ?? src[String(id)];
            if (hit) return hit;
        }
    }
    if (typeof catalog === 'object' && !catalog.huntsBySlug && !catalog.speciesById && !catalog.byId) {
        return catalog[id] ?? catalog[String(id)] ?? null;
    }
    return null;
}

function resolvePokemonTypesForSwap(pk, catalog) {
    const esp = lookupCatalogSpecies(catalog, pk?.speciesId ?? pk?.pokeId);
    const raw = [];
    if (Array.isArray(pk?.tipos) && pk.tipos.length > 0) raw.push(...pk.tipos);
    if (pk?.type1) raw.push(pk.type1);
    if (pk?.type2) raw.push(pk.type2);
    if (esp?.type1) raw.push(esp.type1);
    if (esp?.type2) raw.push(esp.type2);
    if (Array.isArray(esp?.tipos)) raw.push(...esp.tipos);
    return [...new Set(raw.filter(Boolean).map((t) => String(t).toUpperCase()))];
}

function pokemonHpRatio(pk) {
    if (!pk || pk.morto) return 0;
    const maxHp = Number(pk.maxHp ?? pk.hpMax ?? 0);
    if (maxHp <= 0) return pk.hp === 0 ? 0 : 1;
    const hp = Number(pk.hp ?? maxHp);
    return Math.max(0, Math.min(1, hp / maxHp));
}

function isPokemonHealthy(pk) {
    if (!pk || pk.morto) return false;
    const hp = Number(pk.hp);
    if (Number.isFinite(hp) && hp <= 0) return false;
    return pokemonHpRatio(pk) > 0.25;
}

/** Boss, Arena Mística, Torre ou Safari: a equipe que entrou é a escolhida para lá, e a troca de rotina espera sair. */
function inTeamLockedActivity(state) {
    return Boolean(state?.boss?.arena || state?.mistico || state?.torre || state?.safari?.dentro);
}

function isOutlandContext(state, catalog) {
    const slug = String(state?.huntSlug || '').toLowerCase();
    if (state?.outland?.dentro) return true;
    if (slug.startsWith('outland') || slug.includes('outland')) return true;
    const huntInfo = catalog?.huntsBySlug?.[state?.huntSlug];
    return String(huntInfo?.area || '').toLowerCase() === 'outland'
        || String(huntInfo?.regiao || '').toLowerCase() === 'outland';
}

function getTypeEffectiveness(atk, def1, def2, typeChart) {
    if (!typeChart || !atk || !def1) return 1;
    const a = String(atk).toUpperCase();
    const row = typeChart[a] ?? typeChart[atk] ?? {};
    const step = (def) => {
        if (!def) return 1;
        const d = String(def).toUpperCase();
        return Number(row[d] ?? row[def] ?? 1) || 1;
    };
    let mult = step(def1);
    if (def2 && String(def2).toUpperCase() !== String(def1).toUpperCase()) {
        mult *= step(def2);
    }
    return mult;
}

/**
 * Consolida o status da chocadeira (slots ocupados/livres/prontos e ovos na mochila).
 * @param {object|null} state Estado do jogador.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {{ totalSlots: number, usedSlots: number, freeSlots: number, readyCount: number, slots: Array<object>, eggsInBag: { shiny: number, p4: number, p3: number, p2: number, total: number } }}
 */
export function computeIncubatorStatus(state, nowMs = Date.now()) {
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const rawChc = state?.chocadeira ?? state?.incubadora ?? state?.automation?.chocadeira ?? null;
    const chc = rawChc && typeof rawChc === 'object' ? rawChc : null;
    const totalSlots = Math.max(1, Math.min(6, Math.floor(Number(chc?.total ?? chc?.totalSlots ?? 1)) || 1));
    const ovosRaw = Array.isArray(chc?.ovos) ? chc.ovos : (Array.isArray(chc?.slots) ? chc.slots : []);

    const slotsByIdx = new Map();
    for (const o of ovosRaw) {
        if (!o || typeof o !== 'object') continue;
        const slotIdx = Number(o.slot);
        if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx >= totalSlots) continue;
        const finishesAt = Number(o.terminaEm ?? o.ate ?? o.fim ?? o.prontoEm ?? 0) || null;
        const ready = Boolean(o.pronto || o.ready || (finishesAt != null && now >= finishesAt));
        slotsByIdx.set(slotIdx, {
            slot: slotIdx,
            occupied: true,
            ovo: o.ovo ?? o.tipo ?? o.id ?? null,
            ready,
            finishesAt,
            remainingMs: finishesAt != null ? Math.max(0, finishesAt - now) : 0,
        });
    }

    const slots = [];
    let usedSlots = 0;
    let readyCount = 0;
    for (let s = 0; s < totalSlots; s++) {
        const occupied = slotsByIdx.get(s);
        if (occupied) {
            usedSlots++;
            if (occupied.ready) readyCount++;
            slots.push(occupied);
        } else {
            slots.push({ slot: s, occupied: false, ovo: null, ready: false, finishesAt: null, remainingMs: 0 });
        }
    }

    const items = state?.items && typeof state.items === 'object' ? state.items : {};
    const shiny = Math.max(0, Math.floor(Number(items[70094] ?? items['70094'] ?? 0) || 0));
    const p4 = Math.max(0, Math.floor(Number(items[70093] ?? items['70093'] ?? 0) || 0));
    const p3 = Math.max(0, Math.floor(Number(items[70092] ?? items['70092'] ?? 0) || 0));
    const p2 = Math.max(0, Math.floor(Number(items[70091] ?? items['70091'] ?? 0) || 0));

    return {
        totalSlots,
        usedSlots,
        freeSlots: Math.max(0, totalSlots - usedSlots),
        readyCount,
        slots,
        eggsInBag: {
            shiny,
            p4,
            p3,
            p2,
            total: shiny + p4 + p3 + p2,
        },
    };
}

/**
 * Avalia troca de Pokemon ativo para aproveitar o tipo do Dia Sazonal (2x dano e 1/4 recebido)
 * em hunts do Mapa (nao Outland), respeitando teto trainerLevel + 5 (exceto starter) e cooldown de 3s.
 * @param {object} state Estado do jogador.
 * @param {object} [catalog={}] Catalogo de hunts e especies.
 * @param {object} [config={}] Configuracao headless (autoSeasonalSwap).
 * @param {object} [tracker={}] Rastreador mutavel de cooldowns.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {Array<object>} Acoes WS (`team.active`).
 */
export function evaluateSeasonalTeamSwap(state, catalog = {}, config = {}, tracker = {}, nowMs = Date.now(), { humanPace = null } = {}) {
    if (config?.autoSeasonalSwap !== true || !state || !Array.isArray(state.pokemons)) return [];
    if (!state.huntSlug || state.noCentro || state.casa?.dentro || inTeamLockedActivity(state)) return [];
    if (isOutlandContext(state, catalog)) return [];

    const tipoDiaRaw = state.diaSazonal?.tipo ?? catalog?.diaSazonal?.tipo ?? catalog?.seasonalType ?? null;
    if (!tipoDiaRaw) return [];
    const tipoDia = String(tipoDiaRaw).toUpperCase();

    const lastSwap = Math.max(Number(tracker?.lastTeamSwapAt || 0), Number(tracker?.lastSeasonalSwapAt || 0));
    const nextSwap = Math.max(Number(tracker?.nextTeamSwapAt || 0), Number(tracker?.nextSeasonalSwapAt || 0));
    if (!cooldownReady(nowMs, lastSwap, nextSwap || null, 3000)) return [];

    const active = state.pokemons.find((p) => p && String(p.id) === String(state.activeId));
    if (active) {
        const activeTypes = resolvePokemonTypesForSwap(active, catalog);
        if (activeTypes.includes(tipoDia)) {
            if (tracker) tracker.seasonalSwapPending = null;
            return [];
        }
    }

    const huntInfo = catalog?.huntsBySlug?.[state.huntSlug];
    const typeChart = catalog?.typeChart || null;
    const huntMobTypes = [];
    if (typeChart && huntInfo && Array.isArray(huntInfo.especies)) {
        for (const sp of huntInfo.especies) {
            const esp = lookupCatalogSpecies(catalog, sp?.pokeId ?? sp?.speciesId);
            const tList = resolvePokemonTypesForSwap(esp || sp, catalog);
            for (const t of tList) {
                if (!huntMobTypes.includes(t)) huntMobTypes.push(t);
            }
        }
    }

    const trainerLv = Number(state.level || 0);
    const candidates = state.pokemons.filter((p) => {
        if (!p || p.id == null || p.slot == null) return false;
        if (String(p.id) === String(state.activeId)) return false;
        if (!isPokemonHealthy(p)) return false;
        const pkLv = Number(p.level ?? p.nivel ?? 1);
        // Com a gestão de time ligada, quem está no teto seria trocado de volta em seguida.
        const capLv = trainerLv + 5 - (config.autoTeamManage === true ? 1 : 0);
        if (trainerLv > 0 && p.starter !== true && pkLv > capLv) return false;
        const pkTypes = resolvePokemonTypesForSwap(p, catalog);
        if (!pkTypes.includes(tipoDia)) return false;
        if (typeChart && huntMobTypes.length > 0 && Number(huntInfo?.nivel) > 0) {
            const takesSuperEffective = huntMobTypes.some((t) => getTypeEffectiveness(t, pkTypes[0], pkTypes[1], typeChart) >= 2);
            if (takesSuperEffective) {
                const overleveledSafe = pokemonHpRatio(p) > 0.65 &&
                    pkLv >= Number(huntInfo.nivel) * 1.4;
                if (!overleveledSafe) return false;
            }
        }
        return true;
    });

    const seasonalCombatScore = (p) => {
        if (!p) return 0;
        const lv = Math.max(1, Number(p.level ?? p.nivel ?? 1) || 1);
        const isLend = Boolean(p.lendario || p.mitico || p.legendary || p.mythic);
        const pot = Math.max(1, Number(p.potencia || 1) || 1);
        return lv
            * (p.shiny ? 3 : 1)
            * (isLend ? 4 : 1)
            * (1 + (pot - 1) * 0.15)
            * (p.desmoralizado ? 0.9 : 1)
            + (p.tmAoe ? 50 : 0);
    };

    if (candidates.length === 0) {
        if (tracker) tracker.seasonalSwapPending = null;
        return [];
    }
    candidates.sort((a, b) => {
        const diff = seasonalCombatScore(b) - seasonalCombatScore(a);
        if (diff !== 0) return diff;
        const potDiff = (Number(b.potencia || 1) || 1) - (Number(a.potencia || 1) || 1);
        if (potDiff !== 0) return potDiff;
        return (Number(b.quality ?? b.qualidade ?? 1) || 1) - (Number(a.quality ?? a.qualidade ?? 1) || 1);
    });

    const chosen = candidates[0];
    if (active && seasonalCombatScore(chosen) * 1.5 < seasonalCombatScore(active)) {
        if (tracker) tracker.seasonalSwapPending = null;
        return [];
    }
    if (humanPace?.enabled) {
        const dsObj = state.diaSazonal ?? catalog?.diaSazonal ?? null;
        const explicitStart = Number(dsObj?.startsAt ?? dsObj?.inicio);
        const start18 = Math.floor((nowMs - DESLOCAMENTO_SAZONAL_MS) / DIA_MS) * DIA_MS + DESLOCAMENTO_SAZONAL_MS;
        const start00 = Math.floor((nowMs - PASSE_FUSO_MS) / DIA_MS) * DIA_MS + PASSE_FUSO_MS;
        const windowStart = Number.isFinite(explicitStart) && explicitStart > 0
            ? explicitStart
            : Math.max(start18, start00);
        const seasonalKey = `${tipoDia}:${chosen.id}`;
        const winOffset = humanPace.dailyWindowOffset('seasonalDay', `${getSeasonalDayKey(nowMs)}:${windowStart}`);
        if (nowMs >= windowStart && nowMs - windowStart < winOffset) {
            if (tracker) tracker.seasonalSwapPending = { key: seasonalKey, readyAt: windowStart + winOffset };
            return [];
        }
        if (tracker) {
            if (tracker.seasonalSwapPending?.key !== seasonalKey) {
                tracker.seasonalSwapPending = { key: seasonalKey, readyAt: nowMs + humanPace.routineTeamSwapDelay() };
                return [];
            }
            if (nowMs < Number(tracker.seasonalSwapPending.readyAt || 0)) return [];
            tracker.seasonalSwapPending = null;
        }
    }
    if (tracker) {
        tracker.lastTeamSwapAt = nowMs;
        tracker.lastSeasonalSwapAt = nowMs;
        const nextAt = nextCooldownAt(nowMs, 3000, humanPace, { minExtra: 0.17, maxExtra: 1.65 });
        tracker.nextTeamSwapAt = nextAt;
        tracker.nextSeasonalSwapAt = nextAt;
    }
    return [{ t: 'team.active', pokemonId: chosen.id }];
}

/**
 * Gerencia troca automatica do Pokemon ativo ao atingir teto trainerLevel + 5 (exceto starter),
 * em HP <= 25% sem pocao nativa disponivel ou em desvantagem elemental forte quando ha substituto saudavel.
 * @param {object} state Estado do jogador.
 * @param {object} [catalog={}] Catalogo de hunts, especies e tabela de tipos.
 * @param {object} [config={}] Configuracao headless (autoTeamManage).
 * @param {object} [tracker={}] Rastreador mutavel de cooldowns.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {{ humanPace?: object|null }} [opts]
 * @returns {Array<object>} Acoes WS (`team.active`).
 */
export function evaluateTeamAutoManage(state, catalog = {}, config = {}, tracker = {}, nowMs = Date.now(), { humanPace = null } = {}) {
    if (config?.autoTeamManage !== true || !state || !Array.isArray(state.pokemons)) return [];
    if (inTeamLockedActivity(state)) return [];
    if (nowMs - Number(tracker?.lastTeamSwapAt || 0) < 3000) return [];

    const active = state.pokemons.find((p) => p && String(p.id) === String(state.activeId));
    if (!active) return [];

    const trainerLv = Number(state.level || 0);
    const activeLv = Number(active.level ?? active.nivel ?? 1);
    const hitLevelCap = trainerLv > 0 && active.starter !== true && activeLv >= trainerLv + 5;

    const items = state.items && typeof state.items === 'object' ? state.items : {};
    const cfgPotionIds = Array.isArray(state.automation?.potionIds) && state.automation.potionIds.length > 0
        ? state.automation.potionIds.map(Number)
        : HEALING_POTION_ORDER;
    const hasConfiguredPotion = cfgPotionIds.some((id) => Number(items[id] ?? items[String(id)] ?? 0) > 0);
    const nativePotionReady = Boolean(state.automation?.autoPotion && hasConfiguredPotion);
    const lowHpNoPotion = pokemonHpRatio(active) <= 0.25 && !nativePotionReady;
    const hasAnyRevive = Number(items[ITEM_IDS.REVIVE] ?? items[String(ITEM_IDS.REVIVE)] ?? 0) > 0 ||
        Number(items[ITEM_IDS.MAX_REVIVE] ?? items[String(ITEM_IDS.MAX_REVIVE)] ?? 0) > 0;
    const nativeReviveReady = Boolean(state.automation?.autoRevive && hasAnyRevive);
    const deadNoRevive = (active.morto === true || (Number.isFinite(Number(active.hp)) && Number(active.hp) <= 0)) && !nativeReviveReady;

    const huntInfo = catalog?.huntsBySlug?.[state.huntSlug];
    const typeChart = catalog?.typeChart || null;
    const activeTypes = resolvePokemonTypesForSwap(active, catalog);
    let strongDisadvantage = false;
    const huntMobTypes = [];
    if (typeChart && huntInfo && Array.isArray(huntInfo.especies) && activeTypes.length > 0) {
        for (const sp of huntInfo.especies) {
            const esp = lookupCatalogSpecies(catalog, sp?.pokeId ?? sp?.speciesId);
            const tList = resolvePokemonTypesForSwap(esp || sp, catalog);
            for (const t of tList) {
                if (!huntMobTypes.includes(t)) huntMobTypes.push(t);
                if (getTypeEffectiveness(t, activeTypes[0], activeTypes[1], typeChart) >= 2) {
                    strongDisadvantage = true;
                }
            }
        }
    }

    if (
        strongDisadvantage &&
        pokemonHpRatio(active) > 0.65 &&
        Number(huntInfo?.nivel) > 0 &&
        activeLv >= Number(huntInfo.nivel) * 1.4
    ) {
        strongDisadvantage = false;
    }

    if (!hitLevelCap && !lowHpNoPotion && !deadNoRevive && !strongDisadvantage) {
        if (tracker) tracker.routineTeamSwapPending = null;
        return [];
    }

    const emergency = lowHpNoPotion || deadNoRevive;
    if (!emergency && tracker?.nextTeamSwapAt != null && nowMs < Number(tracker.nextTeamSwapAt)) return [];
    const checkMatchup = Boolean(typeChart) && huntMobTypes.length > 0;
    const worstTakenBy = (types) => Math.max(...huntMobTypes.map((mt) => getTypeEffectiveness(mt, types[0], types[1], typeChart)));

    const candidates = state.pokemons.filter((p) => {
        if (!p || p.id == null || p.slot == null) return false;
        if (String(p.id) === String(active.id)) return false;
        if (!isPokemonHealthy(p)) return false;
        const lv = Number(p.level ?? p.nivel ?? 1);
        if (trainerLv > 0 && p.starter !== true) {
            // Só emergência aceita quem está no teto: fora dela a próxima checagem trocaria de volta.
            if (lv > trainerLv + 5 || (!emergency && lv >= trainerLv + 5)) return false;
        }
        if (emergency || !checkMatchup) return true;
        const types = resolvePokemonTypesForSwap(p, catalog);
        const worst = types.length > 0 ? worstTakenBy(types) : null;
        if (strongDisadvantage && !hitLevelCap) return worst != null && worst < 2;
        if (!strongDisadvantage && worst != null && worst >= 2) {
            return pokemonHpRatio(p) > 0.65 && Number(huntInfo?.nivel) > 0 && lv >= Number(huntInfo.nivel) * 1.4;
        }
        return true;
    });

    if (candidates.length === 0) return [];

    const scoreCandidate = (p) => {
        const lv = Number(p.level ?? p.nivel ?? 1);
        let effBonus = 0;
        if (checkMatchup) {
            const pTypes = resolvePokemonTypesForSwap(p, catalog);
            if (pTypes.length > 0) {
                const worstTaken = worstTakenBy(pTypes);
                if (worstTaken <= 0.5) effBonus += 1000;
                else if (worstTaken < 2) effBonus += 400;
                else effBonus -= 500;
            }
        }
        const hpScore = pokemonHpRatio(p) * 100;
        const traitBonus = (p.desmoralizado === true ? -120 : 0)
            + (p.shiny ? 120 : 0)
            + (p.lendario || p.mitico || p.legendary || p.mythic ? 150 : 0)
            + (p.tmAoe ? 80 : 0);
        if (hitLevelCap && !lowHpNoPotion && !deadNoRevive && !strongDisadvantage) {
            // Para treino, prioriza menor nivel abaixo do teto (ou melhor matchup)
            return effBonus + hpScore + traitBonus - lv;
        }
        return effBonus + hpScore + traitBonus + lv + (Number(p.potencia || 1) * 10);
    };

    candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const best = candidates[0];

    if (!emergency && humanPace?.enabled && tracker) {
        const routineKey = `${active.id}:${best.id}:${hitLevelCap ? 'cap' : 'match'}`;
        if (tracker.routineTeamSwapPending?.key !== routineKey) {
            tracker.routineTeamSwapPending = { key: routineKey, readyAt: nowMs + humanPace.routineTeamSwapDelay() };
            return [];
        }
        if (nowMs < Number(tracker.routineTeamSwapPending.readyAt || 0)) return [];
    }
    if (tracker) {
        tracker.routineTeamSwapPending = null;
        tracker.lastTeamSwapAt = nowMs;
        tracker.nextTeamSwapAt = nextCooldownAt(nowMs, 3000, humanPace, { minExtra: 0.17, maxExtra: 1.65 });
    }
    return [{ t: 'team.active', pokemonId: best.id }];
}

/** Ids que a evolução automática não gasta: em campo, na coleção, no PvP, na Raid, na casa ou na fila do Treinador. */
function reservedPokemonIds(state, config, tracker) {
    return new Set([
        state?.activeId,
        ...(state?.automation?.pokemonTravado || []),
        ...(tracker?.pvp?.time || []),
        ...(tracker?.pvp?.pendingSaveIds || []),
        ...pvpFormationIds(tracker?.pvp),
        ...(state?.raid?.eu?.equipeIds || []),
        ...getHousePokemonIds(state),
        ...(config?.raidPinnedIds || []),
        ...(config?.trainerQueue || []).map((q) => q?.pokemonId),
    ].filter((id) => id != null).map(String));
}

/**
 * Escolhe o que evoluir para a Pokédex: na primeira espécie pronta, o exemplar menos valioso que esteja livre.
 * Ativo, equipe, coleção, especiais, anunciados e de teste nunca entram; só com protegidos, não evolui.
 * @param {object} state Estado do jogador.
 * @param {Array<object>} evolutionReadyList Lista produzida por findPokedexEvolutions.
 * @param {object} [config={}] Configuracao headless.
 * @param {object} [tracker={}] Rastreador (evolveRetryAt, pvp).
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @returns {object|null} Item da lista, ou null.
 */
export function pickPokedexEvolution(state, evolutionReadyList, config = {}, tracker = {}, nowMs = Date.now()) {
    const ready = (evolutionReadyList || []).filter(
        (ev) => ev && ev.ready !== false && ev.shiny !== true && ev.pokemonId != null && ev.alvoId != null
            && !(nowMs < Number(tracker?.evolveRetryAt?.[ev.pokemonId] || 0))
    );
    if (ready.length === 0 || !Array.isArray(state?.pokemons)) return ready[0] || null;
    const reserved = reservedPokemonIds(state, config, tracker);
    const byId = new Map(state.pokemons.filter(Boolean).map((pk) => [String(pk.id), pk]));
    const free = ready.filter((ev) => {
        const pk = byId.get(String(ev.pokemonId));
        return pk && pk.slot == null && !pk.anunciado && !pk.ehTeste && !reserved.has(String(pk.id)) && !isProtectedSpecial(pk);
    });
    if (free.length === 0) return null;
    const worthOf = (ev) => {
        const pk = byId.get(String(ev.pokemonId));
        const iv = pk.iv ?? pk.ivTotal ?? Object.values(pk.ivs || {}).reduce((sum, v) => sum + (Number(v) || 0), 0);
        return [pk.potencia ?? pk.pot ?? 1, pk.quality ?? pk.qualidade ?? 1, iv, pk.level ?? pk.nivel ?? 1].map((n) => Number(n) || 0);
    };
    return free.filter((ev) => String(ev.alvoId) === String(free[0].alvoId)).sort((a, b) => {
        const [wa, wb] = [worthOf(a), worthOf(b)];
        return (wa[0] - wb[0]) || (wa[1] - wb[1]) || (wa[2] - wb[2]) || (wa[3] - wb[3]);
    })[0];
}

/**
 * Emite evolucao automatica para registrar especie faltante na Pokedex (cooldown 10s).
 * @param {object} state Estado do jogador.
 * @param {Array<object>} [evolutionReadyList=[]] Lista produzida por findPokedexEvolutions.
 * @param {object} [config={}] Configuracao headless (autoPokedexEvolve).
 * @param {object} [tracker={}] Rastreador mutavel de cooldowns.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {{ humanPace?: object|null }} [opts]
 * @returns {Array<object>} Acoes WS (`pokemon.evoluir`).
 */
export function evaluateAutoPokedexEvolve(state, evolutionReadyList = [], config = {}, tracker = {}, nowMs = Date.now(), { humanPace = null } = {}) {
    if (config?.autoPokedexEvolve !== true || !state) return [];
    if (!Array.isArray(evolutionReadyList) || evolutionReadyList.length === 0) return [];
    if (tracker && !cooldownReady(nowMs, tracker.lastAutoEvolveAt, tracker.nextAutoEvolveAt, 10_000)) return [];

    const candidate = pickPokedexEvolution(state, evolutionReadyList, config, tracker, nowMs);
    if (!candidate) return [];

    if (tracker) {
        tracker.lastAutoEvolveAt = nowMs;
        tracker.nextAutoEvolveAt = nextCooldownAt(nowMs, 10_000, humanPace, { minExtra: 0.08, maxExtra: 0.85 });
    }
    return [{ t: 'pokemon.evoluir', pokemonId: candidate.pokemonId, alvoId: Number(candidate.alvoId) }];
}

/**
 * Sobe automaticamente para o maior tier da Outland desbloqueado pelo nivel do treinador
 * quando em contexto de Outland e `config.autoOutlandTier === true` (cooldown de 30s).
 * @param {object} state Estado do jogador.
 * @param {object} [config={}] Configuracao headless (autoOutlandTier).
 * @param {object} [tracker={}] Rastreador mutavel de cooldowns.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {object} [catalog={}] Catalogo opcional de hunts.
 * @param {{ humanPace?: object|null }} [opts]
 * @returns {Array<object>} Acoes WS (`outland.tier`).
 */
export function evaluateAutoOutlandTier(state, config = {}, tracker = {}, nowMs = Date.now(), catalog = {}, { humanPace = null } = {}) {
    if (config?.autoOutlandTier !== true || !state) return [];
    if (!isOutlandContext(state, catalog)) return [];
    if (tracker && !cooldownReady(nowMs, tracker.lastOutlandTierAt, tracker.nextOutlandTierAt, 30_000)) return [];

    const level = Number(state.level || 0);
    const unlocked = OUTLAND_TIERS.filter((t) => level >= t.nivel);
    const bestTier = unlocked.at(-1) || null;
    if (!bestTier) return [];

    const rawCurrent = Number(state.outland?.tier ?? state.outlandTier ?? state.automation?.outlandTier ?? 101);
    const currentTier = (rawCurrent >= 1 && rawCurrent <= 40) ? (100 + rawCurrent) : (rawCurrent || 101);
    if (!(bestTier.tier > currentTier)) return [];

    if (tracker) {
        tracker.lastOutlandTierAt = nowMs;
        tracker.nextOutlandTierAt = nextCooldownAt(nowMs, 30_000, humanPace, { minExtra: 0.05, maxExtra: 0.65 });
    }
    return [{ t: 'outland.tier', tier: bestTier.tier }];
}

/** Equipe inteira de pé e com a vida cheia. Sem os números na mão, responde que não. */
function teamFullyHealed(state) {
    const team = (Array.isArray(state.pokemons) ? state.pokemons : []).filter((p) => p && p.slot != null);
    return team.length > 0 && team.every((p) => p.morto !== true && Number(p.maxHp) > 0 && Number(p.hp) >= Number(p.maxHp));
}

function canEnterTimedEvent(state, tracker, nowMs) {
    return !state.torre && !tracker?.towerPendingEntry && !tracker?.bossPendingEntry && !state.noCentro &&
        !tracker?.manualCenter && !tracker?.trainerTeamSwapPending &&
        !state.boss?.arena && !state.casa?.dentro && !state.safari?.dentro &&
        !(state.huntSlug && Number(state.centroLivreEm || 0) > nowMs) &&
        !(Number(state.safari?.ate ?? state.safari?.fim ?? state.safari?.prazo ?? 0) > nowMs) &&
        !state.mistico &&
        !(Number(tracker?.pendingTimedEntryUntil) > nowMs);
}

function liveShinyWindow(liveBuffs, state, platform, nowMs) {
    const sources = [liveBuffs?.[platform], state[platform]];
    const liveMinutes = Number(liveBuffs?.activeBonuses?.[platform]?.shiny) || 0;
    // Nao usar p?.ate generico (pode ser validade de XP/Captura e prender o retorno da hunt).
    const expiresAt = Math.max(0, ...sources.map((p) => Number(p?.bonus?.shiny ?? p?.shinyAte) || 0));
    // O snapshot das lives arredonda os minutos para cima.
    if (expiresAt > 0 || liveMinutes > 0) {
        return Math.max(0, expiresAt - nowMs, (liveMinutes - 1) * 60_000);
    }
    const activeFlag = liveBuffs?.[`${platform}Shiny`] === true || sources.some((p) => p?.shiny === true);
    return activeFlag ? Infinity : 0;
}

/**
 * Janelas (ms restantes) dos tres buffs de Shiny: Lure da loja, Twitch e Kick. Infinity = ativo sem prazo conhecido.
 * @param {object} state Estado do jogador.
 * @param {object|null} liveBuffs Status dos buffs de Twitch e Kick.
 * @param {number} nowMs Timestamp atual em ms.
 * @returns {number[]} [lure, twitch, kick].
 */
export function shinyBuffWindows(state, liveBuffs, nowMs) {
    const pity = state?.loja?.pityShiny ?? state?.automation?.pityShiny ?? state?.pityShiny;
    // pity?.expiraEm e o fim da hora do pity, nao do Lure de Shiny.
    const lureEndsAt = Number(state?.loja?.boosts?.shiny ?? state?.loja?.lureAte ??
        pity?.lureExpiraEm ?? pity?.lureAte) || 0;
    const lureWindow = lureEndsAt > 0 ? Math.max(0, lureEndsAt - nowMs) : (state?.loja?.lure ? Infinity : 0);
    return [lureWindow, liveShinyWindow(liveBuffs, state || {}, 'twitch', nowMs), liveShinyWindow(liveBuffs, state || {}, 'kick', nowMs)];
}

const SHINY_BUFF_HUNT_RETRY_MS = 20_000;
const SHINY_BUFF_HUNT_MAX_TRIES = 3;

function clearShinyBuffReturn(tracker) {
    tracker.shinyBuffReturnSlug = null;
    tracker.shinyBuffReached = null;
    tracker.shinyBuffHoldUntil = 0;
    tracker.shinyBuffTries = 0;
}

/**
 * Decide a troca de hunt guiada pelo buff de Shiny: com o buff ativo vai para a hunt escolhida;
 * quando o buff acaba volta para a hunt em que estava. Guarda o estado em `tracker`.
 * @param {object} [params] Contexto.
 * @param {object} params.state Estado do jogador.
 * @param {object|null} [params.liveBuffs] Buffs de Twitch/Kick.
 * @param {object} [params.config] Config (shinyBuffHuntEnabled, shinyBuffHuntSlug).
 * @param {object} [params.tracker] Rastreador mutavel (shinyBuffReturnSlug, tentativas). shinyBuffReached e a hunt
 * de shiny em que a conta entrou; shinyBuffHoldUntil segura a volta logo depois de reabrir o app.
 * @param {number} [params.nowMs] Timestamp atual em ms.
 * @returns {{slug: string, phase: 'buff'|'return'}|null} Hunt a selecionar, ou null.
 */
export function evaluateShinyBuffHunt({ state = null, liveBuffs = null, config = {}, tracker = {}, nowMs = Date.now(), humanPace = null } = {}) {
    if (!state || !tracker) return null;
    const target = typeof config?.shinyBuffHuntSlug === 'string' ? config.shinyBuffHuntSlug : '';
    const enabled = config?.shinyBuffHuntEnabled === true && Boolean(target);
    const current = state.huntSlug || null;
    const buffActive = enabled && shinyBuffWindows(state, liveBuffs, nowMs).some((w) => w > 0);
    let returnSlug = tracker.shinyBuffReturnSlug || null;

    if (!buffActive && !returnSlug) {
        tracker.shinyBuffTries = 0;
        return null;
    }
    if (!canEnterTimedEvent(state, tracker, nowMs)) return null;
    if (returnSlug && target && current === target) tracker.shinyBuffReached = target;
    // Nem a hunt de antes nem a de shiny: o usuario trocou de hunt no meio, e a escolha dele vale.
    if (returnSlug && current && current !== returnSlug && current !== target && current !== tracker.shinyBuffReached) {
        clearShinyBuffReturn(tracker);
        if (!buffActive) return null;
        returnSlug = null;
    }
    if (!cooldownReady(nowMs, tracker.shinyBuffHuntAt, tracker.nextShinyBuffHuntAt, SHINY_BUFF_HUNT_RETRY_MS)) return null;

    if (buffActive) {
        if (!current) return null;
        if (current === target) {
            tracker.shinyBuffTries = 0;
            return null;
        }
        if (!returnSlug) tracker.shinyBuffReturnSlug = current;
        if (Number(tracker.shinyBuffTries || 0) >= SHINY_BUFF_HUNT_MAX_TRIES) return null;
        tracker.shinyBuffTries = Number(tracker.shinyBuffTries || 0) + 1;
        tracker.shinyBuffHuntAt = nowMs;
        tracker.nextShinyBuffHuntAt = nextCooldownAt(nowMs, SHINY_BUFF_HUNT_RETRY_MS, humanPace, { minExtra: 0.05, maxExtra: 0.6 });
        return { slug: target, phase: 'buff' };
    }

    // buff acabou (ou a funcao foi desligada): volta para a hunt de antes
    if (!current || current === returnSlug) {
        clearShinyBuffReturn(tracker);
        return null;
    }
    // Reabriu agora: os bonus das lives ainda estao carregando, "sem buff" pode ser so falta de dado.
    if (enabled && nowMs < Number(tracker.shinyBuffHoldUntil || 0)) return null;
    if (Number(tracker.shinyBuffTries || 0) >= SHINY_BUFF_HUNT_MAX_TRIES + 3) {
        clearShinyBuffReturn(tracker);
        return null;
    }
    tracker.shinyBuffTries = Number(tracker.shinyBuffTries || 0) + 1;
    tracker.shinyBuffHuntAt = nowMs;
    tracker.nextShinyBuffHuntAt = nextCooldownAt(nowMs, SHINY_BUFF_HUNT_RETRY_MS, humanPace, { minExtra: 0.05, maxExtra: 0.6 });
    return { slug: returnSlug, phase: 'return' };
}

/**
 * Entra no Safari em lotes completos de seis compatíveis com a duração dos bônus.
 * @param {object} state Estado do jogador.
 * @param {object|null} [liveBuffs=null] Status dos buffs de Twitch e Kick.
 * @param {object} [config={}] Configuracao headless (autoSafariSmart).
 * @param {object} [tracker={}] Rastreador mutavel de cooldowns.
 * @param {number} [nowMs=Date.now()] Timestamp atual em ms.
 * @param {{ humanPace?: object|null }} [opts]
 * @returns {Array<object>} Acoes WS (`safari.entrar`).
 */
export function evaluateAutoSafariSmart(state, liveBuffs = null, config = {}, tracker = {}, nowMs = Date.now(), { humanPace = null } = {}) {
    if (config?.autoSafariSmart !== true || !state || !canEnterTimedEvent(state, tracker, nowMs)) return [];
    if (tracker && !cooldownReady(nowMs, tracker.lastAutoSafariAt, tracker.nextAutoSafariAt, 300_000)) return [];
    const tickets = Math.max(0, Math.floor(Number(state.items?.[70095]) || 0));
    const reserve = Math.max(0, Math.floor(Number(config.autoSafariReserveTickets) || 0));
    let batch = Math.min(24, Math.floor((tickets - reserve) / SAFARI_BONUS_A_CADA) * SAFARI_BONUS_A_CADA);
    if (batch < SAFARI_BONUS_A_CADA) return [];

    const windows = shinyBuffWindows(state, liveBuffs, nowMs);
    const minBuffs = config.autoSafariRequireAllBuffs === true ? 3 : 1;
    const activeWindows = windows.filter((w) => w > 0);
    if (activeWindows.length < minBuffs) return [];
    const finiteWindows = activeWindows.filter((w) => Number.isFinite(w)).sort((a, b) => b - a);
    let overlap = Infinity;
    if (finiteWindows.length === 0) {
        batch = SAFARI_BONUS_A_CADA;
        overlap = Infinity;
    } else if (minBuffs === 1) {
        if (duracaoDoSafariMs(SAFARI_BONUS_A_CADA) <= finiteWindows[0]) {
            overlap = finiteWindows[0];
        } else if (activeWindows.includes(Infinity)) {
            batch = SAFARI_BONUS_A_CADA;
            overlap = Infinity;
        } else {
            overlap = finiteWindows[0];
        }
    } else {
        overlap = [...activeWindows].sort((a, b) => b - a)[Math.min(minBuffs, activeWindows.length) - 1];
    }
    while (batch >= SAFARI_BONUS_A_CADA && duracaoDoSafariMs(batch) > overlap) {
        batch -= SAFARI_BONUS_A_CADA;
    }
    if (batch < SAFARI_BONUS_A_CADA) return [];

    if (tracker) {
        tracker.lastAutoSafariAt = nowMs;
        tracker.nextAutoSafariAt = nextCooldownAt(nowMs, 300_000, humanPace, { minExtra: 0.04, maxExtra: 0.35 });
        tracker.pendingTimedEntryUntil = nowMs + 30_000;
    }
    return [{ t: 'safari.entrar', tickets: batch }];
}

// ===== Pokedex & Top Catch (protocolo oficial PokeIdle) =====

const FUSO_BRASILIA_MS = 3 * 60 * 60_000;
const SEMANA_MS = 7 * 24 * 60 * 60_000;

export const TOP_CATCH_MILESTONES = Object.freeze([
    Object.freeze({ marco: 10, label: '30m XP' }),
    Object.freeze({ marco: 25, label: '30m PokeXP' }),
    Object.freeze({ marco: 50, label: '1h XP + 1h PokeXP' }),
    Object.freeze({ marco: 100, label: '30m Shiny' }),
    Object.freeze({ marco: 150, label: '30m XP + PokeXP + Shiny' }),
    Object.freeze({ marco: 200, label: '1h XP + PokeXP + Shiny' }),
    Object.freeze({ marco: 300, label: '2h XP + PokeXP + Shiny' }),
    Object.freeze({ marco: 400, label: '12h Shiny' }),
    Object.freeze({ marco: 600, label: '1.000 Beast Balls + 24h Shiny' }),
]);

export const TOP_CATCH_PRIZE_TIERS = Object.freeze([
    Object.freeze({ ate: 1, diamantes: 50, selo: true }),
    Object.freeze({ ate: 10, diamantes: 20, selo: false }),
    Object.freeze({ ate: 100, diamantes: 5, selo: false }),
]);

/**
 * Resolve a chave canonica da Pokedex / Top Catch para um pokeId (identico a shared/pokedex.mjs).
 * @param {number|string|null|undefined} pokeId ID da especie no servidor.
 * @returns {number|null} Chave numerica da Pokedex ou null.
 */
export function chavePokedex(pokeId) {
    const id = Number(pokeId);
    if (!Number.isFinite(id) || id < 1) return null;
    if (id >= 10501 && id <= 10548) return id - 8500;
    if (id >= 2001 && id < 2059) return id;
    if (id >= 13000) return id % 1000;
    return id;
}

/**
 * Calcula a chave YYYY-MM-DD (domingo em Brasilia UTC-3) da semana atual do Top Catch.
 * @param {number} [nowMs=Date.now()] Timestamp do servidor em ms.
 * @returns {string} Data do domingo inicial da semana.
 */
export function getTopCatchWeekKey(nowMs = Date.now()) {
    const brasilia = new Date(Number(nowMs) - FUSO_BRASILIA_MS);
    const desdeDomingo = brasilia.getUTCDay();
    return new Date(Date.UTC(
        brasilia.getUTCFullYear(),
        brasilia.getUTCMonth(),
        brasilia.getUTCDate() - desdeDomingo,
    )).toISOString().slice(0, 10);
}

/**
 * Retorna a janela (inicio, fim, restante em ms) de uma semana do Top Catch.
 * @param {string|null} weekKey Chave YYYY-MM-DD (usa semana atual se vazia).
 * @param {number} [nowMs=Date.now()] Timestamp atual do servidor em ms.
 * @returns {{ week: string, startMs: number, endMs: number, remainingMs: number, ending: boolean }}
 */
export function getTopCatchWeekWindow(weekKey = null, nowMs = Date.now()) {
    const week = typeof weekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(weekKey)
        ? weekKey
        : getTopCatchWeekKey(nowMs);
    const startMs = Date.parse(`${week}T00:00:00Z`) + FUSO_BRASILIA_MS;
    const endMs = startMs + SEMANA_MS;
    const remainingMs = Math.max(0, endMs - Number(nowMs));
    return { week, startMs, endMs, remainingMs, ending: remainingMs <= 0 };
}

/**
 * Calcula o progresso do jogador nos marcos de recompensa do Top Catch.
 * @param {number} count Total de especies capturadas na semana.
 * @param {number} [paidMilestone=0] Ultimo marco ja pago pelo servidor.
 * @returns {object} Progresso detalhado de marcos.
 */
export function getTopCatchMilestoneProgress(count, paidMilestone = 0) {
    const n = Math.max(0, Math.floor(Number(count) || 0));
    let previous = 0;
    let nextObj = null;
    for (const m of TOP_CATCH_MILESTONES) {
        if (n < m.marco) {
            nextObj = m;
            break;
        }
        previous = m.marco;
    }
    const span = nextObj ? Math.max(1, nextObj.marco - previous) : 1;
    const progressPct = nextObj
        ? Math.max(0, Math.min(100, Math.round(((n - previous) / span) * 100)))
        : 100;
    return {
        current: n,
        previous,
        next: nextObj ? nextObj.marco : null,
        nextRewardLabel: nextObj ? nextObj.label : 'Todos os marcos concluídos',
        remainingToNext: nextObj ? Math.max(0, nextObj.marco - n) : 0,
        progressPct,
        paidMilestone: Math.max(0, Math.floor(Number(paidMilestone) || 0)),
        completedAll: !nextObj,
    };
}

/**
 * Calcula a posicao atual do jogador no ranking semanal de Top Catch (identico a tcPosicaoCom).
 * @param {string} nick Nick do treinador.
 * @param {number} count Especies capturadas na semana.
 * @param {number} trainerLevel Nivel do treinador (desempate).
 * @param {Array<object>|null} linhas Linhas de ranking.capturas do servidor.
 * @returns {object|null} Posicao, premio e diferencas.
 */
export function computeTopCatchRankingPosition(nick, count, trainerLevel = 0, linhas = null) {
    if (!Array.isArray(linhas) || linhas.length === 0) return null;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    const lvl = Number(trainerLevel) || 0;
    const lowNick = String(nick || '').toLowerCase();
    const iEu = lowNick ? linhas.findIndex((l) => String(l?.nick || '').toLowerCase() === lowNick) : -1;
    const outros = lowNick ? linhas.filter((l) => String(l?.nick || '').toLowerCase() !== lowNick) : linhas;
    const daLista = iEu >= 0 && (Number(linhas[iEu]?.valor) || 0) === n;
    const acima = daLista
        ? linhas.slice(0, iEu)
        : outros.filter((l) => {
            const v = Number(l?.valor) || 0;
            return v > n || (v === n && (Number(l?.level) || 0) >= lvl);
        });
    const pos = n > 0 ? acima.length + 1 : null;
    const tier = pos != null ? TOP_CATCH_PRIZE_TIERS.find((f) => pos <= f.ate) ?? null : null;
    const aboveEntry = acima.length > 0 ? acima[acima.length - 1] : null;
    const top100Entry = linhas.length >= 100 ? linhas[99] : linhas[linhas.length - 1];
    const top10Entry = linhas.length >= 10 ? linhas[9] : null;
    const top1Entry = linhas[0] || null;
    return {
        pos,
        inPrizeZone: Boolean(tier),
        prize: tier ? { diamantes: tier.diamantes, selo: Boolean(tier.selo) } : null,
        above: aboveEntry ? { nick: aboveEntry.nick || '', count: Number(aboveEntry.valor || 0) } : null,
        top100Cutoff: top100Entry ? Number(top100Entry.valor || 0) : null,
        top10Cutoff: top10Entry ? Number(top10Entry.valor || 0) : null,
        top1Count: top1Entry ? Number(top1Entry.valor || 0) : null,
        totalRanked: linhas.length,
    };
}

/**
 * Extrai o conjunto de chaves de especies ja capturadas (c > 0) na Pokedex do jogador.
 * @param {Record<string, object>|null} pokedex Mapa estado.pokedex.
 * @param {Iterable<string|number>|null} [extraKeys=null] Chaves otimistas capturadas na sessao.
 * @returns {Set<string>} Conjunto de chaves canonicas (string).
 */
export function getPokedexCapturedSet(pokedex, extraKeys = null) {
    const out = new Set();
    if (pokedex && typeof pokedex === 'object') {
        for (const [rawKey, entry] of Object.entries(pokedex)) {
            if (!(Number(entry?.c || 0) > 0)) continue;
            const norm = chavePokedex(rawKey);
            if (norm != null) out.add(String(norm));
        }
    }
    if (extraKeys) {
        for (const k of extraKeys) {
            const norm = chavePokedex(k);
            if (norm != null) out.add(String(norm));
            else if (k != null && String(k)) out.add(String(k));
        }
    }
    return out;
}

/**
 * Lista as especies de uma hunt que ainda nao estao presentes em `capturedSet`.
 * @param {object|null} hunt Entrada da hunt contendo `especies` ou `speciesId`.
 * @param {Set<string>|null} capturedSet Conjunto de chaves ja capturadas.
 * @returns {Array<{ pokeId: number, key: string, name: string }>} Especies faltantes.
 */
export function getHuntMissingSpecies(hunt, capturedSet) {
    if (!hunt || typeof hunt !== 'object') return [];
    const list = Array.isArray(hunt.especies) && hunt.especies.length > 0
        ? hunt.especies
        : (hunt.speciesId != null ? [{ pokeId: hunt.speciesId, nome: hunt.nome || `#${hunt.speciesId}` }] : []);
    const seen = new Set();
    const missing = [];
    for (const sp of list) {
        const rawId = sp?.pokeId ?? sp?.speciesId ?? sp?.id;
        const keyNum = chavePokedex(rawId);
        if (keyNum == null) continue;
        const key = String(keyNum);
        if (seen.has(key)) continue;
        seen.add(key);
        if (!capturedSet || !capturedSet.has(key)) {
            missing.push({
                pokeId: Number(rawId),
                key,
                name: String(sp?.nome || sp?.name || hunt.nome || `#${rawId}`),
            });
        }
    }
    return missing;
}

/**
 * Consolida contadores de Pokedex e Top Catch sobre todas as hunts liberadas pelo nivel do treinador.
 * @param {object} params Contexto com hunts, trainerLevel, pokedex, weeklyCaughtSet e extraPokedexKeys.
 * @returns {{ pokedex: object, topCatch: object }} Resumo de progresso.
 */
export function computeCollectionSummary({
    hunts = [],
    trainerLevel = 0,
    pokedex = null,
    weeklyCaughtSet = null,
    extraPokedexKeys = null,
    unlockedSlugs = null,
} = {}) {
    const dexSet = getPokedexCapturedSet(pokedex, extraPokedexKeys);
    const weekSet = weeklyCaughtSet instanceof Set ? weeklyCaughtSet : null;
    const unlockedSet = Array.isArray(unlockedSlugs) || unlockedSlugs instanceof Set
        ? new Set([...unlockedSlugs].map(String)) // vazia = nenhuma hunt especial liberada; null = ainda não se sabe
        : null;
    const lvl = Number(trainerLevel) || 0;
    const unlockedSpecies = new Set();
    const unlockedDexCaught = new Set();
    const unlockedWeekCaught = new Set();
    let dexPendingHunts = 0;
    let weekPendingHunts = 0;

    for (const h of hunts || []) {
        if (!h || typeof h !== 'object') continue;
        if (h.requer && unlockedSet && h.slug && !unlockedSet.has(String(h.slug))) continue;
        if (lvl > 0 && Number(h.nivel || 0) > lvl) continue;
        const allSp = getHuntMissingSpecies(h, null);
        if (allSp.length === 0) continue;
        let huntMissingDex = false;
        let huntMissingWeek = false;
        for (const sp of allSp) {
            unlockedSpecies.add(sp.key);
            if (dexSet.has(sp.key)) unlockedDexCaught.add(sp.key);
            else huntMissingDex = true;
            if (weekSet) {
                if (weekSet.has(sp.key)) unlockedWeekCaught.add(sp.key);
                else huntMissingWeek = true;
            }
        }
        if (huntMissingDex) dexPendingHunts += 1;
        if (weekSet && huntMissingWeek) weekPendingHunts += 1;
    }

    const unlockedTotal = unlockedSpecies.size;
    const dexCapturedTotal = dexSet.size;
    return {
        pokedex: {
            capturedTotal: dexCapturedTotal,
            unlockedTotal,
            unlockedCaptured: unlockedDexCaught.size,
            unlockedMissing: Math.max(0, unlockedTotal - unlockedDexCaught.size),
            unlockedPendingHunts: dexPendingHunts,
            pct: unlockedTotal > 0 ? Math.round((unlockedDexCaught.size / unlockedTotal) * 100) : 0,
        },
        topCatch: {
            unlockedTotal,
            unlockedCaptured: weekSet ? unlockedWeekCaught.size : 0,
            unlockedMissing: weekSet ? Math.max(0, unlockedTotal - unlockedWeekCaught.size) : unlockedTotal,
            unlockedPendingHunts: weekSet ? weekPendingHunts : 0,
            pct: unlockedTotal > 0 && weekSet ? Math.round((unlockedWeekCaught.size / unlockedTotal) * 100) : 0,
        },
    };
}

const BESTIARY_TIERS = Object.freeze([25_000, 50_000, 100_000]);
const BESTIARY_MAX = 100_000;

function readBestiaryKills(source, sp) {
    if (!source || !sp) return 0;
    const keys = [sp.key, String(sp.pokeId), sp.pokeId, Number(sp.key)];
    let raw = null;
    if (source instanceof Map) {
        for (const k of keys) {
            if (k != null && source.has(k)) {
                raw = source.get(k);
                break;
            }
        }
    } else if (typeof source === 'object') {
        for (const k of keys) {
            if (k != null && Object.prototype.hasOwnProperty.call(source, k)) {
                raw = source[k];
                break;
            }
        }
    }
    if (raw == null) return 0;
    if (typeof raw === 'object') {
        return Math.max(0, Number(raw.abates ?? raw.kills ?? raw.count ?? raw.c ?? 0) || 0);
    }
    return Math.max(0, Number(raw) || 0);
}

const EASY_STAGE_CEILING = Object.freeze({ 20: 2.87, 40: 3.57, 100: 4.47 });

function buildCatalogParentSet(speciesCatalog) {
    const hasParent = new Set();
    if (!speciesCatalog) return hasParent;
    const entries = speciesCatalog instanceof Map
        ? speciesCatalog.values()
        : (speciesCatalog.byId instanceof Map
            ? speciesCatalog.byId.values()
            : Object.values(speciesCatalog));
    for (const esp of entries) {
        const from = Number(esp?.pokeId);
        const to = Number(esp?.evolvesToId);
        if (from > 0 && to > 0 && from !== to) {
            hasParent.add(to);
        }
    }
    return hasParent;
}

function resolveSpeciesCaptureCeiling(sp, speciesCatalog, hasParentSet) {
    if (!sp) return Infinity;
    const pid = Number(sp.pokeId ?? sp.key);
    const esp = lookupCatalogSpecies(speciesCatalog, pid) ?? lookupCatalogSpecies(speciesCatalog, sp.key);
    const rawTeto = Number(esp?.tetoCaptura ?? esp?.captureCeiling ?? esp?.teto ?? sp?.tetoCaptura);
    if (Number.isFinite(rawTeto) && rawTeto > 0) {
        if (rawTeto <= 20) return EASY_STAGE_CEILING[20];
        if (rawTeto <= 40) return EASY_STAGE_CEILING[40];
        if (rawTeto <= 100) return EASY_STAGE_CEILING[100];
        return rawTeto;
    }
    const rawStage = esp?.estagio ?? esp?.stage ?? sp?.estagio ?? sp?.stage;
    if (rawStage != null && Number.isFinite(Number(rawStage))) {
        const st = Number(rawStage);
        if (st <= 0) return EASY_STAGE_CEILING[20];
        if (st === 1) return EASY_STAGE_CEILING[40];
        return EASY_STAGE_CEILING[100];
    }
    if (!esp) return Infinity;
    if (pid >= 2001 && pid < 2059) return EASY_STAGE_CEILING[100];
    const hasEvo = Number(esp.evolvesToId) > 0;
    const hasParent = hasParentSet.has(pid);
    if (!hasParent && hasEvo) return EASY_STAGE_CEILING[20];
    if (hasParent && hasEvo) return EASY_STAGE_CEILING[40];
    return EASY_STAGE_CEILING[100];
}

/**
 * Seleciona a melhor hunt alvo para o modo Completar Pokedex, Top Catch ou Bestiario,
 * combinando especies faltantes com o ranking real do /hunt (xp, ouro, shiny) ou modo rapido (fast).
 * @param {object} params Contexto de selecao.
 * @returns {object} Decisao com targetSlug, targetHunt, metricas e contagem pendente.
 */
export function selectObjectiveHunt({
    mode = 'off',
    focus = 'xp',
    currentSlug = '',
    activeTargetSlug = null,
    rotateAfterCatch = false,
    staleSlugs = null,
    hunts = [],
    trainerLevel = 0,
    activePokemonLevel = 0,
    capturedSet = null,
    huntRanking = null,
    bestiaryMap = null,
    bestiaryCounts = null,
    speciesCatalog = null,
    preferEasyStage = true,
    unlockedSlugs = null,
} = {}) {
    if (mode !== 'pokedex' && mode !== 'topcatch' && mode !== 'bestiary') {
        return { active: false, targetSlug: null, completed: false };
    }
    const unlockedSet = Array.isArray(unlockedSlugs) || unlockedSlugs instanceof Set
        ? new Set([...unlockedSlugs].map(String)) // vazia = nenhuma hunt especial liberada; null = ainda não se sabe
        : null;
    const lvl = Number(trainerLevel) || 0;
    const pkLvl = Number(activePokemonLevel) || lvl || 0;
    const rankMap = new Map();
    if (Array.isArray(huntRanking)) {
        for (const row of huntRanking) {
            if (row?.slug) rankMap.set(String(row.slug), row);
        }
    }
    const hasRank = rankMap.size > 0;
    // No modo 'otimizado' a coluna `value` das linhas já é a pontuação combinada de XP e captura.
    const metricKey = focus === 'ouro' ? 'goldH' : (focus === 'shiny' ? 'shinyH' : (focus === 'otimizado' ? 'value' : 'xpH'));
    const bestiarySource = bestiaryMap ?? bestiaryCounts ?? null;
    const useEasyStage = mode === 'topcatch' && preferEasyStage !== false && speciesCatalog != null;
    const hasParentSet = useEasyStage ? buildCatalogParentSet(speciesCatalog) : new Set();

    const candidates = [];
    let currentCandidate = null;
    const missingSpeciesAll = new Set();

    for (const h of hunts || []) {
        if (!h?.slug) continue;
        if (h.requer && unlockedSet && !unlockedSet.has(String(h.slug))) continue;
        const huntLevel = Number(h.nivel ?? h.level ?? 0) || 0;
        if (lvl > 0 && huntLevel > lvl) continue;
        let missing;
        let bestiaryClosestRemaining = Infinity;
        if (mode === 'bestiary') {
            const allSp = getHuntMissingSpecies(h, null);
            missing = [];
            for (const sp of allSp) {
                const kills = readBestiaryKills(bestiarySource, sp);
                if (kills >= BESTIARY_MAX) continue;
                const nextTier = BESTIARY_TIERS.find((t) => kills < t) ?? BESTIARY_MAX;
                const remainingToTier = Math.max(1, nextTier - kills);
                if (remainingToTier < bestiaryClosestRemaining) {
                    bestiaryClosestRemaining = remainingToTier;
                }
                missing.push({ ...sp, kills, nextTier, remainingToTier });
            }
        } else {
            missing = getHuntMissingSpecies(h, capturedSet);
        }
        if (missing.length === 0) continue;
        for (const sp of missing) missingSpeciesAll.add(sp.key);

        let easyStageCeiling = Infinity;
        if (useEasyStage) {
            for (const sp of missing) {
                const c = resolveSpeciesCaptureCeiling(sp, speciesCatalog, hasParentSet);
                if (c < easyStageCeiling) easyStageCeiling = c;
            }
        }

        const r = rankMap.get(h.slug) || null;
        const metricValue = r ? Number(r[metricKey] ?? r.value ?? 0) : 0;
        const unsafe = r
            ? Boolean(r.unsafe)
            : (pkLvl > 0 && huntLevel > Math.max(pkLvl * 1.15, pkLvl + 15));
        const item = {
            hunt: h,
            slug: h.slug,
            name: h.nome || h.slug,
            level: huntLevel,
            missing,
            bestiaryClosestRemaining,
            easyStageCeiling,
            rankRow: r,
            metricValue,
            unsafe,
        };
        candidates.push(item);
        if (h.slug === currentSlug) currentCandidate = item;
    }

    if (candidates.length === 0) {
        return {
            active: true,
            mode,
            focus,
            completed: true,
            targetSlug: null,
            targetHunt: null,
            currentHasMissing: false,
            currentMissing: [],
            pendingHuntsCount: 0,
            missingSpeciesCount: 0,
            usedHuntGuide: hasRank,
            metricValue: 0,
            unsafe: false,
        };
    }

    const safePool = candidates.filter((c) => !c.unsafe);
    const eligiblePool = safePool.length > 0 ? safePool : candidates;
    // A exclusão da hunt recém-capturada vem antes da preferência por
    // rotas sem estagnação. Assim ainda é possível alternar entre duas hunts.
    const alternatives = mode === 'topcatch' && rotateAfterCatch
        ? eligiblePool.filter((candidate) => candidate.slug !== currentSlug)
        : [];
    const basePool = alternatives.length ? alternatives : eligiblePool;
    const freshPool = staleSlugs instanceof Set && staleSlugs.size > 0
        ? basePool.filter((c) => !staleSlugs.has(c.slug))
        : [];
    const pool = freshPool.length > 0 ? freshPool : basePool;

    const easyCmp = (a, b) => {
        if (!useEasyStage) return 0;
        const ca = Number.isFinite(a.easyStageCeiling) ? a.easyStageCeiling : 999;
        const cb = Number.isFinite(b.easyStageCeiling) ? b.easyStageCeiling : 999;
        return ca - cb;
    };

    if (mode === 'bestiary') {
        pool.sort((a, b) =>
            (a.bestiaryClosestRemaining - b.bestiaryClosestRemaining) ||
            (b.metricValue - a.metricValue) ||
            (b.missing.length - a.missing.length) ||
            (focus === 'fast' ? (a.level - b.level) : (b.level - a.level)) ||
            a.name.localeCompare(b.name)
        );
    } else if (focus === 'fast') {
        pool.sort((a, b) =>
            (a.level - b.level) ||
            easyCmp(a, b) ||
            (b.missing.length - a.missing.length) ||
            (b.metricValue - a.metricValue) ||
            a.name.localeCompare(b.name)
        );
    } else if (hasRank) {
        pool.sort((a, b) =>
            easyCmp(a, b) ||
            (Number(Boolean(b.rankRow)) - Number(Boolean(a.rankRow))) ||
            (b.metricValue - a.metricValue) ||
            (b.missing.length - a.missing.length) ||
            (a.level - b.level)
        );
    } else {
        // Sem ranking, aproveita as hunts de maior nível entre as opções seguras.
        pool.sort((a, b) =>
            easyCmp(a, b) ||
            (b.level - a.level) ||
            (b.missing.length - a.missing.length) ||
            a.name.localeCompare(b.name)
        );
    }

    // Estabilidade: se ja estamos na hunt alvo ativa (e ela segue segura e com especie pendente), termina de capturar antes de trocar.
    let chosen = pool[0];
    if (
        currentCandidate && alternatives.length === 0 &&
        activeTargetSlug &&
        currentCandidate.slug === activeTargetSlug &&
        !(staleSlugs instanceof Set && staleSlugs.has(currentCandidate.slug)) &&
        (!currentCandidate.unsafe || safePool.length === 0)
    ) {
        chosen = currentCandidate;
    }

    return {
        active: true,
        mode,
        focus,
        completed: false,
        targetSlug: chosen.slug,
        targetHunt: chosen.hunt,
        targetName: chosen.name,
        targetLevel: chosen.level,
        currentHasMissing: Boolean(currentCandidate),
        currentMissing: currentCandidate ? currentCandidate.missing : [],
        targetMissing: chosen.missing,
        pendingHuntsCount: candidates.length,
        missingSpeciesCount: missingSpeciesAll.size,
        usedHuntGuide: Boolean(chosen.rankRow),
        metricValue: chosen.metricValue,
        unsafe: chosen.unsafe,
        ...(mode === 'bestiary' ? { bestiaryClosestRemaining: chosen.bestiaryClosestRemaining } : {}),
        ...(mode === 'topcatch' ? { easyStageCeiling: Number.isFinite(chosen.easyStageCeiling) ? chosen.easyStageCeiling : null } : {}),
    };
}
