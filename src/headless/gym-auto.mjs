// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Desafio automático de Ginásio. Usa os mesmos pedidos do painel do jogo (ginasio.info, ginasio.painel e
// ginasio.desafiar) e só o time que a pessoa já salvou naquele ginásio: nunca salva time nem troca a equipe.

const DAY_MS = 24 * 3_600_000;
/** O poder do nosso time precisa passar o do líder por esta folga. */
export const GYM_MIN_EDGE = 1.1;
const GYM_MIN_LEVEL = 150;
const INFO_EVERY_MS = 30 * 60_000;
const NEXT_GYM_MS = 10 * 60_000;
const REPLY_WAIT_MS = 60_000;
// Mesma espera do cliente do jogo pela simulação da luta.
const CHALLENGE_WAIT_MS = 120_000;
const NO_PANEL_RETRY_MS = 3_600_000;
const UNSENT_RETRY_MS = 90_000;
// Desafio que nunca saiu da fila entre contas (a vez se perdeu): larga o pedido em vez de travar o motor.
const UNSENT_MAX_MS = 30 * 60_000;

export const createGymAuto = () => ({ info: null, infoFresh: false, infoArrivedAt: 0, infoReadDelayMs: null, askedAt: 0, nextInfoAt: 0, blocked: {}, panel: null, sent: null });

/**
 * Pedido que não chegou a sair: recomeça pela lista daqui a pouco, sem perder os bloqueios do dia.
 * Só o ginásio do desafio que não saiu volta a ficar livre: `tipo` é o do próprio pedido, porque `gym.sent` pode já
 * ter mudado enquanto ele esperava a vez.
 */
export function restartGymAuto(gym, nowMs = Date.now(), tipo = gym?.sent?.tipo) {
    const blocked = { ...gym?.blocked };
    if (tipo) delete blocked[tipo];
    return { ...createGymAuto(), blocked, nextInfoAt: nowMs + UNSENT_RETRY_MS };
}

/**
 * O desafio saiu de verdade: só daqui em diante contam o prazo de resposta e as 24h do ginásio.
 * @param {object} gym Estado (mutado).
 * @param {number} [nowMs] Hora do envio.
 * @param {string} [tipo] Ginásio do pedido enviado.
 */
export function markGymSent(gym, nowMs = Date.now(), tipo = gym?.sent?.tipo) {
    if (!gym || !tipo) return;
    gym.sent = { tipo, at: nowMs, decidedAt: gym.sent?.decidedAt ?? nowMs };
    gym.blocked[tipo] = nowMs + DAY_MS;
}

/**
 * Melhor ginásio para desafiar: com líder que não somos nós, com time nosso salvo e completo na conta,
 * e com poder pelo menos 10% acima do líder.
 * @param {object} info Resposta de `ginasio.info`.
 * @param {Array<object>} pokemons Pokémon da conta.
 * @param {object} [blocked] Tipo -> horário em que volta a poder ser tentado.
 * @param {number} [nowMs] Agora.
 * @returns {{tipo:string, poder:number, lider:number}|null}
 */
export function pickGymToChallenge(info, pokemons, blocked = {}, nowMs = Date.now()) {
    if (!info?.podeRegistrar || !Array.isArray(info.ginasios)) return null;
    const owned = new Set((pokemons || []).map((p) => String(p?.id)));
    return info.ginasios
        .map((g) => ({ g, tipo: String(g?.tipo || ''), poder: Number(g?.meuTime?.poder) || 0, lider: Number(g?.lider?.poder) || 0 }))
        .filter(({ g, tipo, poder, lider }) => {
            const ids = g?.meuTime?.pokemonIds;
            return tipo && g.lider && !g.souLider && lider > 0 && poder >= lider * GYM_MIN_EDGE
                && Array.isArray(ids) && ids.length > 0 && ids.every((id) => owned.has(String(id)))
                && !(Number(blocked[tipo]) > nowMs);
        })
        .sort((a, b) => b.poder / b.lider - a.poder / a.lider)
        .map(({ tipo, poder, lider }) => ({ tipo, poder, lider }))[0] || null;
}

/**
 * Aplica uma mensagem `ginasio` do servidor e devolve o texto para o registro (ou null).
 * @param {object} gym Estado (mutado).
 * @param {object} m Mensagem { t: 'ginasio', info?, painel?, desafio?, recusado? }.
 * @param {number} [nowMs] Agora.
 * @returns {{kind:string, text:string}|null}
 */
export function applyGymMessage(gym, m, nowMs = Date.now()) {
    if (m.info && typeof m.info === 'object') {
        gym.info = m.info;
        gym.infoFresh = true;
        gym.infoArrivedAt = nowMs;
        gym.infoReadDelayMs = null;
    }
    if (m.painel && gym.panel && m.painel.tipo === gym.panel.tipo) {
        gym.panel.cooldownMs = Math.max(0, Number(m.painel.desafioCooldownMs) || 0);
        gym.panel.arrivedAt = nowMs;
        gym.panel.readDelayMs = null;
    }
    if (m.desafio && typeof m.desafio === 'object') {
        const { tipo, venci, tomouLideranca } = m.desafio;
        gym.blocked[tipo] = nowMs + DAY_MS;
        if (gym.sent?.tipo === tipo) gym.sent = null;
        if (venci) {
            return { kind: 'ok', text: tomouLideranca
                ? `Ginásio ${tipo}: venceu o desafio e assumiu a liderança.`
                : `Ginásio ${tipo}: venceu o desafio, mas não assumiu a liderança.` };
        }
        return { kind: 'info', text: `Ginásio ${tipo}: perdeu o desafio. A próxima tentativa nele abre em 24 horas.` };
    }
    // Desafio ainda na fila entre contas: a recusa é de outro pedido.
    if (m.recusado && gym.sent && gym.sent.at != null) {
        const { tipo } = gym.sent;
        gym.sent = null;
        return { kind: 'warn', text: `Ginásio ${tipo}: o jogo recusou o desafio. O Nexo só tenta de novo nele em 24 horas.` };
    }
    return null;
}

/**
 * Próximo passo do desafio automático: pergunta a lista, confere o prazo no painel do ginásio escolhido e desafia.
 * Um ginásio por vez e no máximo uma tentativa por prazo: o tipo fica bloqueado por 24h já no envio.
 * @param {object} gym Estado (mutado).
 * @param {object} ctx config, state, busy (outra atividade em andamento) e nowMs.
 * @returns {{actions: Array<object>, note: {kind:string, text:string}|null}}
 */
export function evaluateGymAuto(gym, { config = {}, state = null, busy = false, nowMs = Date.now(), humanPace = null, canQueryInfo = true } = {}) {
    const step = (actions = [], note = null) => ({ actions, note });
    if (config.autoGymChallenge !== true || !state) return step();
    if (gym.sent && gym.sent.at == null) {
        if (nowMs - gym.sent.decidedAt >= UNSENT_MAX_MS) Object.assign(gym, restartGymAuto(gym, nowMs));
        return step();
    }
    if (gym.sent) {
        if (nowMs - gym.sent.at < CHALLENGE_WAIT_MS) return step();
        const { tipo } = gym.sent;
        gym.sent = null;
        return step([], { kind: 'warn', text: `Ginásio ${tipo}: o jogo não respondeu ao desafio. O Nexo só tenta de novo nele em 24 horas.` });
    }
    if (busy || Number(state.level || 0) < (Number(gym.info?.nivelMin) || GYM_MIN_LEVEL)) {
        gym.panel = null;
        return step();
    }
    if (gym.panel && gym.panel.cooldownMs === undefined) {
        if (nowMs - gym.panel.at < REPLY_WAIT_MS) return step();
        gym.blocked[gym.panel.tipo] = nowMs + NO_PANEL_RETRY_MS;
        gym.panel = null;
    }
    // A lista é pedida de novo a cada rodada: o líder pode ter mudado desde a última.
    if (nowMs >= gym.nextInfoAt) {
        if (!canQueryInfo) return step();
        gym.nextInfoAt = nowMs + (humanPace?.enabled
            ? humanPace.interval(INFO_EVERY_MS, { minFactor: 0.86, maxFactor: 1.4, floorMs: 24 * 60_000 })
            : INFO_EVERY_MS);
        gym.askedAt = nowMs;
        gym.infoFresh = false;
        gym.infoArrivedAt = 0;
        gym.infoReadDelayMs = null;
        gym.panel = null;
        return step([{ t: 'ginasio.info' }]);
    }
    if (!gym.infoFresh || nowMs - gym.askedAt > REPLY_WAIT_MS * 5) return step();
    if (gym.panel?.cooldownMs > 0) {
        gym.blocked[gym.panel.tipo] = nowMs + gym.panel.cooldownMs;
        gym.panel = null;
        if (humanPace?.enabled) {
            gym.infoArrivedAt = nowMs;
            gym.infoReadDelayMs = null;
        }
    }
    const pick = pickGymToChallenge(gym.info, state.pokemons, gym.blocked, nowMs);
    if (!pick) {
        gym.panel = null;
        return step();
    }
    if (gym.panel?.tipo !== pick.tipo) {
        if (humanPace?.enabled) {
            const arrivedAt = Number(gym.infoArrivedAt || gym.askedAt || nowMs);
            if (gym.infoReadDelayMs == null) gym.infoReadDelayMs = humanPace.gymStepDelay();
            if (nowMs - arrivedAt < Number(gym.infoReadDelayMs || 0)) return step();
        }
        gym.panel = { tipo: pick.tipo, at: nowMs };
        return step([{ t: 'ginasio.painel', tipo: pick.tipo }]);
    }
    if (humanPace?.enabled) {
        const arrivedAt = Number(gym.panel.arrivedAt || gym.panel.at || nowMs);
        if (gym.panel.readDelayMs == null) gym.panel.readDelayMs = humanPace.gymStepDelay();
        if (nowMs - arrivedAt < Number(gym.panel.readDelayMs || 0)) return step();
    }
    gym.panel = null;
    gym.infoFresh = false;
    gym.blocked[pick.tipo] = nowMs + DAY_MS;
    gym.sent = { tipo: pick.tipo, at: null, decidedAt: nowMs }; // `at` só no envio real: a vez entre contas pode demorar
    gym.nextInfoAt = nowMs + (humanPace?.enabled
        ? humanPace.interval(NEXT_GYM_MS, { minFactor: 0.85, maxFactor: 1.65, floorMs: 8 * 60_000 })
        : NEXT_GYM_MS);
    return step([{ t: 'ginasio.desafiar', tipo: pick.tipo }], {
        kind: 'info',
        text: `Ginásio automático: desafiando ${pick.tipo} (poder ${Math.round(pick.poder)} contra ${Math.round(pick.lider)} do líder).`,
    });
}
