// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Avisos das automações do próprio PokeIdle: quando uma delas para sozinha, o motivo vem num evento ou fica no estado
// da conta, e aqui ele vira frase. Só leitura: nada é enviado ao jogo.
import { gameAutomation } from './game-automations.mjs';
import { hasActiveVip } from './screen-rules.mjs';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A mesma automação com o mesmo motivo só volta para a Atividade depois disto. */
export const REPEAT_MS = HOUR_MS / 2;
/** Nem toda volta é avisada pelo jogo: uma pausa sem notícia nova sai da lista depois disto. */
export const PAUSE_MAX_MS = DAY_MS;
const MAX_NAMES = 5;
const MAX_NAME_CHARS = 40;

// text = frase da Atividade, depois do nome; short = motivo curto da linha da lista.
// daily: parada normal até a virada do dia do jogo, fora do painel. wait: espera normal, só na linha.
// moment: notícia sem pausa em vigor.
const VIP = { reason: 'vip', text: 'parou porque precisa de VIP ativo.', short: 'precisa de VIP' };
const UNKNOWN = { reason: 'generico', text: 'parou sozinha. Veja o motivo na tela do jogo.', short: 'veja o motivo no jogo' };
const COLLECTION_FULL = 'Coleção cheia';
const NEEDS_COINS = 'faltam Coins';
const REASONS = Object.freeze({
    voltarHunt: {
        semCura: { text: 'parou porque acabaram as poções e os Revives. Compre mais e volte à hunt.', short: 'sem poção e sem Revive' },
        huntForte: { text: 'parou porque o time só está caindo nesta hunt. Escolha uma hunt mais fraca.', short: 'hunt forte demais' },
    },
    boss: {
        desligada: { text: 'foi desligada. Ela para quando os tokens acabam ou quando você vai para uma hunt.', moment: true },
    },
    pvpFila: { desligada: { text: 'foi desligada no jogo.', moment: true } },
    radar: {
        confirmacao: {
            text: 'não comprou porque a conta pede uma confirmação no jogo (identidade, código 2FA ou verificação de humano).',
            short: 'a conta pede confirmação',
        },
    },
    compras: {
        coins: { text: 'parou porque suas Coins chegaram ao mínimo que você mandou guardar.', short: 'Coins no seu limite' },
        teto: { text: 'chegou ao seu limite de gasto do dia. Volta às {hora}.', short: 'limite do dia, volta às {hora}', daily: true },
    },
    chocadeira: {
        coins: { text: 'parou porque faltam Coins para comprar o ovo.', short: NEEDS_COINS },
        teto: { text: 'chegou ao seu limite de ovos comprados no dia. Volta às {hora}.', short: 'limite do dia, volta às {hora}', daily: true },
        colecao: { text: 'parou porque a Coleção está cheia. Libere uma vaga para o próximo ovo.', short: COLLECTION_FULL },
        semOvo: { text: 'parou porque acabou o ovo escolhido.', short: 'sem o ovo escolhido' },
    },
    melhorHunt: {
        semHunt: { text: 'parou porque nenhuma hunt aberta é segura para o Pokémon em campo.', short: 'nenhuma hunt segura' },
        centro: { short: 'você saiu da hunt', wait: true },
        safari: { short: 'espera o Safari acabar', wait: true },
        torre: { short: 'espera a Torre acabar', wait: true },
        boss: { short: 'espera o boss acabar', wait: true },
        mistico: { short: 'espera a Arena Mística acabar', wait: true },
        naMao: { text: 'foi desligada porque você escolheu outra hunt.', moment: true },
    },
    prey: {
        coins: { text: 'parou porque faltam Coins. A próxima roletada da cartela {n} custa {custo}.', short: NEEDS_COINS },
        limite: { text: 'chegou ao seu limite de gasto do dia. Volta às {hora}.', short: 'limite do dia, volta às {hora}', daily: true },
        naOutra: { text: 'parou porque os Pokémon que você quer já estão na outra cartela.', short: 'já na outra cartela' },
        perto: { short: 'perto da virada, volta às {hora}', wait: true },
        dia: { short: 'evita o tipo do dia, volta às {hora}', wait: true },
        erro: { short: 'tenta de novo em um minuto', wait: true },
    },
    anunciar: {
        kyc: { text: 'parou porque o jogo pede a verificação de identidade da conta.', short: 'verifique a conta' },
        tfa: { text: 'parou porque a conta pede o código 2FA em cada venda. Isso se muda no jogo, em Configurações, Segurança.', short: 'pede o código 2FA' },
        captcha: { text: 'parou até você responder à verificação de humano na tela do jogo.', short: 'responda à verificação no jogo' },
        falhou: { text: 'parou porque o RMT não respondeu. O jogo tenta de novo em alguns minutos.', short: 'o RMT não responde' },
    },
    expShare: {
        filaVazia: { text: 'parou porque ninguém da fila pode receber o EXP Share. Quem está com ele continua com ele.', short: 'sem quem receber' },
        colecaoCheia: { text: 'a Coleção está cheia, e {nome} perdeu a vez de receber o EXP Share.', moment: true },
    },
    casa: {
        filaVazia: { text: 'parou porque ninguém da fila pode entrar na Casa. Quem está no posto continua nele.', short: 'sem quem entrar' },
        colecaoCheia: { text: 'a Coleção está cheia, e {nome} perdeu a vez de entrar na Casa.', moment: true },
    },
});

// Avisos que o jogo manda pela chave do texto dele.
const NOTICES = new Map([
    ['autos.vendaParou', ['autoVenda', 'vip']],
    ['autos.bossParou', ['boss', 'vip']],
    ['torre.auto.vipAcabou', ['torre', 'vip']],
    ['radar.contaPede', ['radar', 'confirmacao']],
]);

const two = (value) => String(value).padStart(2, '0');
const hourOf = (ms) => `${two(new Date(ms).getHours())}:${two(new Date(ms).getMinutes())}`;
const money = (value) => (Number(value) || 0).toLocaleString('pt-BR');
// O dia do jogo (limites, Prey) vira às 18h de Brasília, que são 21h UTC.
const nextGameDay = (ms) => (Math.floor((ms + 3 * HOUR_MS) / DAY_MS) + 1) * DAY_MS - 3 * HOUR_MS;

/** Motivo do jogo em frase. Código que o Nexo não conhece vira o texto genérico. */
function describe(id, code, nowMs, vars = {}) {
    const known = REASONS[id];
    const rule = code === 'vip' ? VIP : (typeof code === 'string' && known && Object.hasOwn(known, code) ? { reason: code, ...known[code] } : UNKNOWN);
    const backAt = nextGameDay(nowMs);
    const values = { hora: hourOf(backAt), ...vars };
    const fill = (text) => (text || '').replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '');
    return {
        id, reason: rule.reason, text: `${gameAutomation(id).name}: ${fill(rule.text || rule.short)}`, short: fill(rule.short),
        wait: rule.wait === true, panel: !rule.wait && !rule.daily, moment: rule.moment === true, silentUntil: rule.daily ? backAt : 0,
    };
}

const stopped = (id, code, nowMs, vars) => ({ ...describe(id, code, nowMs, vars), kind: 'parou' });
const worked = (id, kind, reason, text) => ({ id, kind, reason, text: `${gameAutomation(id).name}: ${text}` });
const resumed = (id) => worked(id, 'voltou', 'voltou', 'voltou a funcionar.');

function readPass(e, nowMs) {
    if (e.resgate) {
        const day = Number(e.resgate.degrau);
        return worked('passe', 'feito', 'resgate', day > 0 ? `prêmio do Dia ${day} resgatado.` : 'prêmio resgatado.');
    }
    // A única pausa que o jogo tem para o Passe é a falta de VIP.
    if (e.pausa) return stopped('passe', 'vip', nowMs);
    return e.ativo === true ? resumed('passe') : null;
}

function readBestHunt(e, nowMs) {
    if (e.pausa) return stopped('melhorHunt', e.pausa, nowMs);
    if (e.parou === 'naMao') return stopped('melhorHunt', 'naMao', nowMs);
    return e.foi ? worked('melhorHunt', 'feito', 'troca', 'trocou de hunt.') : null;
}

const cardVars = (index, cost) => ({ n: (Number(index) || 0) + 1, custo: money(cost) });
function readPrey(e, nowMs) {
    if (e.pausa) return stopped('prey', e.pausa, nowMs, cardVars(e.cartela, e.custo));
    // Uma cartela que parou não é a automação parada: quem diz isso é o estado, com as duas.
    return e.fim != null && e.para === 'pronta' ? worked('prey', 'feito', 'pronta', `cartela ${cardVars(e.fim).n} pronta por hoje.`) : null;
}

function readQueue(id, e, nowMs) {
    if (e.tipo === 'entrou' || e.tipo === 'trocas') return worked(id, 'feito', 'troca', 'o próximo da fila entrou.');
    if (e.tipo !== 'filaVazia' && e.tipo !== 'colecaoCheia') return null;
    return stopped(id, e.tipo, nowMs, { nome: typeof e.nome === 'string' && e.nome ? e.nome.slice(0, MAX_NAME_CHARS) : 'um Pokémon' });
}

const readBuyer = (id, done) => (e, nowMs) => {
    if (e.pausa) return stopped(id, e.pausa, nowMs);
    return e[done] ? worked(id, 'feito', done, done === 'anunciou' ? 'anunciou no RMT.' : 'comprou.') : null;
};

const EVENTS = new Map([
    ['autoHuntSemItens', (_e, nowMs) => stopped('voltarHunt', 'semCura', nowMs)],
    ['autoHuntForteDemais', (_e, nowMs) => stopped('voltarHunt', 'huntForte', nowMs)],
    ['hunt', () => resumed('voltarHunt')],
    ['bossAuto', (e, nowMs) => (e.ativo ? resumed('boss') : stopped('boss', 'desligada', nowMs))],
    ['passeAuto', readPass],
    ['comprasAuto', readBuyer('compras', 'comprou')],
    ['chocaAuto', readBuyer('chocadeira', 'comprou')],
    ['anunciar', readBuyer('anunciar', 'anunciou')],
    ['melhorHunt', readBestHunt],
    ['preyAuto', readPrey],
    ['filaXp', (e, nowMs) => readQueue('expShare', e, nowMs)],
    ['filaCasa', (e, nowMs) => readQueue('casa', e, nowMs)],
    ['aviso', (e, nowMs) => (NOTICES.has(e.msg) ? stopped(...NOTICES.get(e.msg), nowMs) : null)],
]);

function readEvent(e, nowMs) {
    if (!e || typeof e !== 'object') return null;
    // A fila PvP avisa na mensagem dela, fora dos eventos de batalha.
    if (e.t === 'pvp') return e.filaAutoDesligada ? stopped('pvpFila', 'desligada', nowMs) : null;
    return EVENTS.get(e.k)?.(e, nowMs) ?? null;
}

/**
 * Traduz um evento do jogo (item de `ev` da batalha, ou a mensagem `pvp` inteira).
 * @returns {{ id: string, kind: 'parou'|'voltou'|'feito', reason: string, text: string } | null} null = não interessa
 */
export function readGameAutomationEvent(e, nowMs = Date.now()) {
    const item = readEvent(e, nowMs);
    return item && { id: item.id, kind: item.kind, reason: item.reason, text: item.text };
}

/** A Prey só está parada quando faltam Coins, ou quando nenhuma cartela em uso tem o que fazer. */
function preyPause(state, live) {
    const cards = Array.isArray(state.automation.preyAuto?.cartelas) ? state.automation.preyAuto.cartelas : [];
    const unlocked = Number(state.automation.preyCartela2) > 0 ? 2 : 1;
    const stops = Array.isArray(live.paradas) ? live.paradas : [];
    const inUse = cards.slice(0, unlocked)
        .map((card, index) => ({ on: Boolean(card?.pokemon?.on || card?.bonus?.on || card?.estrelas?.on), index, stop: stops[index] }))
        .filter((card) => card.on);
    const broke = inUse.find(({ stop }) => stop?.para === 'coins');
    if (broke && !(Math.floor(Number(state.gold)) >= Number(broke.stop.custo))) return ['coins', cardVars(broke.index, broke.stop.custo)];
    if (!inUse.length || !inUse.every(({ stop }) => stop?.para)) return null;
    const stop = inUse.map((card) => card.stop.para).find((para) => para !== 'pronta' && para !== 'coins');
    return stop ? [stop] : null;
}

// Automações que guardam o motivo da pausa no estado da conta: aqui ele aparece e some sem depender de evento.
const LIVE = new Map([
    ['compras', { field: 'comprasAuto', read: (_state, live) => live.pausa && [live.pausa] }],
    ['chocadeira', { field: 'comprasAuto', read: (_state, live) => live.pausaOvo && [live.pausaOvo] }],
    ['melhorHunt', { field: 'huntAuto', read: (_state, live) => live.pausa && [live.pausa] }],
    ['prey', { field: 'preyAuto', read: preyPause }],
    ['anunciar', { field: 'anunciarAuto', read: (_state, live) => live.pausa && [live.pausa] }],
]);

/**
 * Pausas em vigor de uma conta.
 * @param {{ now?: () => number }} [deps] now = hora do servidor do jogo, a mesma do VIP.
 */
export function createGameAutomationAlerts({ now = Date.now } = {}) {
    const pauses = new Map(); // id -> { reason, text, short, wait, panel, at, seenAt, fromState, vipLost }
    const silentUntil = new Map(); // id|motivo -> até quando não repetir na Atividade

    const active = (id) => {
        const pause = pauses.get(id);
        if (pause && now() - pause.seenAt >= PAUSE_MAX_MS) pauses.delete(id);
        return pauses.get(id) ?? null;
    };
    const tell = (item) => {
        const key = `${item.id}|${item.reason}`;
        if (item.wait || now() < (silentUntil.get(key) ?? -Infinity)) return '';
        silentUntil.set(key, Math.max(now() + REPEAT_MS, item.silentUntil));
        return item.text;
    };
    /** Guarda a pausa e diz se ela é nova. */
    const keep = ({ id, reason, text, short, wait, panel }, fromState) => {
        const before = active(id);
        const same = before?.reason === reason;
        const base = same ? before : { at: now(), fromState: false, vipLost: false };
        pauses.set(id, { ...base, reason, text, short, wait, panel, seenAt: now(), fromState: base.fromState || fromState });
        return !same;
    };

    /** Pausa que veio só de evento: a falta de VIP acaba quando o VIP volta, depois de ter caído. */
    const checkVip = (id, vipOn) => {
        const pause = active(id);
        if (pause?.reason !== 'vip' || pause.fromState) return;
        // O VIP pode parecer válido por mais alguns segundos: só conta como volta depois de cair.
        if (!vipOn) pause.vipLost = true;
        else if (pause.vipLost) pauses.delete(id);
    };
    const readLive = (id, state, vipOn) => {
        const { field, read } = LIVE.get(id);
        const found = read(state, state[field]);
        // Sem VIP, os outros motivos guardados no estado já não valem.
        return found && (vipOn || found[0] === 'vip') ? describe(id, found[0], now(), found[1]) : null;
    };

    return {
        /** @returns {{ text: string } | null} texto para a Atividade */
        note(event) {
            const item = readEvent(event, now());
            if (!item) return null;
            const before = active(item.id);
            if (item.kind !== 'parou') {
                // A pausa lida do estado só sai quando o estado disser.
                if (!before || before.fromState) return null;
                pauses.delete(item.id);
                return item.kind === 'voltou' ? { text: item.text } : null;
            }
            if (item.reason === 'desligada' || item.reason === 'naMao') {
                pauses.delete(item.id);
                if (before && !before.wait) return null; // o motivo já foi contado
            } else if (!item.moment) {
                keep(item, false);
            }
            const text = tell(item);
            return text ? { text } : null;
        },
        /**
         * Chamar a cada estado novo, com os itens do retrato: acerta as pausas pelo que a conta mostra agora.
         * @returns {string[]} textos novos para a Atividade
         */
        sync(state, items) {
            const texts = [];
            if (!state?.automation || typeof state.automation !== 'object') return texts;
            const vipOn = hasActiveVip(state, now());
            for (const item of Array.isArray(items) ? items : []) {
                const id = item?.id;
                if (item?.on === false) pauses.delete(id);
                if (item?.on !== true) continue;
                checkVip(id, vipOn);
                const live = LIVE.has(id) ? state[LIVE.get(id).field] : null;
                if (!live || typeof live !== 'object') continue;
                const found = readLive(id, state, vipOn);
                if (found) {
                    const text = keep(found, true) ? tell(found) : '';
                    if (text) texts.push(text);
                } else if (pauses.get(id)?.fromState || pauses.get(id)?.reason !== 'vip') {
                    pauses.delete(id);
                }
            }
            return texts;
        },
        /** Motivo curto para a linha da lista, também das esperas normais; '' sem pausa. */
        reasonOf: (id) => active(id)?.short ?? '',
        /** Pausas em vigor, para o aviso do painel. Espera normal e limite do dia ficam de fora. */
        list: () => [...pauses.keys()].filter((id) => active(id)?.panel).map((id) => {
            const { text, at } = pauses.get(id);
            return { id, name: gameAutomation(id).name, text, at };
        }),
    };
}

function dayAndHour(ms) {
    const date = new Date(ms);
    return `${two(date.getDate())}/${two(date.getMonth() + 1)} às ${hourOf(ms)}`;
}
function joinNames(names) {
    if (names.length > MAX_NAMES) return `${names.slice(0, MAX_NAMES).join(', ')} e mais ${names.length - MAX_NAMES}`;
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
}

/**
 * Aviso de VIP nas últimas 24 h, ou vencido há menos de 24 h, quando há automação ligada que depende dele.
 * O code muda uma vez, do aviso de antes para o de depois do vencimento.
 * @returns {{ code: string, text: string, vipAte: number, names: string[] } | null}
 */
export function vipEnding({ state, items, nowMs = Date.now() } = {}) {
    const vipAte = Number(state?.loja?.vipAte);
    if (!(vipAte > 0) || !(Math.abs(vipAte - nowMs) <= DAY_MS)) return null;
    const names = (Array.isArray(items) ? items : []).filter((item) => item?.vip && item.on === true && item.name).map((item) => String(item.name));
    if (!names.length) return null;
    const one = names.length === 1;
    const when = dayAndHour(vipAte);
    const list = joinNames(names);
    return hasActiveVip(state, nowMs)
        ? { code: `vip-ending-${vipAte}`, text: `O VIP acaba em ${when}. ${one ? 'Vai parar' : 'Vão parar'}: ${list}.`, vipAte, names }
        : { code: `vip-ended-${vipAte}`, text: `O VIP acabou em ${when}. ${one ? 'Parou' : 'Pararam'}: ${list}.`, vipAte, names };
}
