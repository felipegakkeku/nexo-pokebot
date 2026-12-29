// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O que fazer quando o servidor do jogo bloqueia, recusa ou pede para esperar. Aqui só se recua:
// nada tenta de novo mais cedo, procura o limite ou contorna o bloqueio.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Avisos em que a tela do jogo fecha a conexão e não tenta de novo sozinha (ALERTAS_DO_SOCKET do jogo). */
const ACCOUNT_BLOCKS = Object.freeze({
    'auth.contaBanida': 'server-ban',
    'auth.ipBanido': 'server-network-ban',
    'auth.provedorBanido': 'server-network-ban',
    'auth.contaExcluida': 'server-login',
    'auth.precisaLogin': 'server-login',
    'conta.saiuDeTodos': 'server-login',
    'login.precisaNick': 'server-login',
    'termos.precisaAceite': 'server-terms',
});
const NETWORK_FULL = new Set(['login.limiteOnlineIp', 'login.limiteOnlineIpLista']);
export const CLOSE_NETWORK_BANNED = 4003;
export const NETWORK_FULL_WAIT_MS = 30 * SECOND; // mesma espera da tela do jogo
const NETWORK_FULL_LONG_WAIT_MS = 5 * MINUTE;
const NETWORK_FULL_SHORT_TRIES = 10;

/** Recusas que dizem de qual comando falam. */
const KEY_COMMANDS = Object.freeze({
    'hunt.trocaEspera': 'hunt.select',
    'ev.trocaPokemonEspera': 'team.active',
    'boss.esperaProximo': 'boss.entrar',
    'gin.desafioEspera': 'ginasio.desafiar',
    'prey.devagar': 'prey.roletar',
    'market.emSorteio': null, // perder a vez num anúncio disputado é normal
    'colecao.espere': null, // vale só para aquele Pokémon
    'ev.ordemEquipeEspera': null, // vale só para a ordem, já conferida em screen-rules
});
const SLOW_DOWN = /devagar|muitas(Tentativas|Cobrancas)|muitosPedidos|[eE]spera|[eE]spere/;
const TOO_MANY = /(^|\.)(captcha\.devagar|muitasTentativas|muitosPedidos)$/;
const FROM_CHAT = /^(chat|amigos|comercio|guild|conta|kyc|diamantes|afiliados|pf|praca)\./;
/** Disputa com outros jogadores: perder é resultado, não bloqueio. */
const CONTESTED = new Set(['market.comprar', 'leilao.lance']);
/** Consultas e sinais da conexão: não explicam uma recusa. */
const isPassive = (type) => /^(ping|cliente\.|ranking\.)|\.(info|pedir|historicoGlobal|medias|mensal|buscar|formacoes)$/.test(type);

const ATTRIBUTION_MS = 3 * SECOND;
const FORGET_MS = 30 * MINUTE;
const REPEATS_TO_HOLD = 3;
export const HOLD_STEPS_MS = Object.freeze([30 * SECOND, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE]);
const NOTIFY_FROM_MS = 10 * MINUTE;
const MAX_TIMED_WAIT_MS = 24 * 60 * MINUTE;
const BURST_WINDOW_MS = MINUTE;
const BURST_REFUSALS = 8;
export const RATE_WINDOW_MS = 10 * SECOND;
export const RATE_MAX_COMMANDS = 30;

const stepOf = (count) => HOLD_STEPS_MS[Math.min(Math.max(count, 1), HOLD_STEPS_MS.length) - 1];

/** @returns {string|null} motivo da pausa quando o jogo bloqueou a conta ou a rede */
export function accountBlockReason({ key = '', code = 0 } = {}) {
    if (Number(code) === CLOSE_NETWORK_BANNED) return 'server-network-ban';
    return Object.hasOwn(ACCOUNT_BLOCKS, key) ? ACCOUNT_BLOCKS[key] : null;
}

/** Guarda por conta: comandos enviados, recusas recebidas e esperas em vigor. */
export function createServerGuard({ now = Date.now } = {}) {
    let sent = []; // { type, at, auto }
    let refusals = [];
    const waits = new Map(); // tempo exato que o jogo pediu: vale para todos os envios
    const holds = new Map(); // recuo do Nexo depois de recusas seguidas: só para o automático
    let allUntil = 0;
    let allCount = 0;
    let networkFullTries = 0;
    let networkFull = false;

    const waitMs = (type) => Math.max(0, (waits.get(type) ?? 0) - now());
    const holdOf = (type) => {
        const hold = holds.get(type);
        if (hold && now() - Math.max(hold.until, hold.at) > FORGET_MS) {
            holds.delete(type);
            return null;
        }
        return hold ?? null;
    };
    const raiseHold = (type, key) => {
        const count = (holdOf(type)?.count ?? 0) + 1;
        const ms = stepOf(count);
        holds.set(type, { count, key, at: now(), until: now() + ms });
        return ms;
    };
    const holdAll = () => {
        if (now() - allUntil > FORGET_MS) allCount = 0;
        allCount += 1;
        const ms = stepOf(allCount + 1);
        allUntil = now() + ms;
        refusals = [];
        return ms;
    };
    const guessCommand = () => {
        const recent = new Set(sent.filter((s) => now() - s.at <= ATTRIBUTION_MS && !isPassive(s.type)).map((s) => s.type));
        return recent.size === 1 ? [...recent][0] : null;
    };

    return {
        waitMs,
        /** Comando dos últimos 3 s, quando só houve um tipo; as consultas não contam. */
        recentCommand: guessCommand,
        /** @returns {{code:'wait'|'hold'|'all'|'rate', ms:number}|null} motivo para não enviar agora */
        refusal(type, { automatic = true } = {}) {
            if (type === 'ping') return null;
            const wait = waitMs(type);
            if (wait > 0) return { code: 'wait', ms: wait };
            if (!automatic) return null;
            if (allUntil > now()) return { code: 'all', ms: allUntil - now() };
            const hold = holdOf(type);
            if (hold && hold.until > now()) return { code: 'hold', ms: hold.until - now() };
            const recent = sent.filter((s) => s.auto && now() - s.at < RATE_WINDOW_MS);
            if (recent.length >= RATE_MAX_COMMANDS) return { code: 'rate', ms: recent[0].at + RATE_WINDOW_MS - now() };
            return null;
        },
        noteSent(type, { automatic = true } = {}) {
            if (type === 'ping') return;
            sent = sent.filter((s) => now() - s.at < RATE_WINDOW_MS);
            sent.push({ type, at: now(), auto: automatic });
        },
        /**
         * Recusa do servidor (mensagem `erro`).
         * @returns {{code:'wait'|'hold'|'all', type:string|null, ms:number, notify:boolean}|null} o que passou a esperar
         */
        noteRefusal({ key = '', seconds = null } = {}) {
            if (!key || FROM_CHAT.test(key) || key.startsWith('auth.') || NETWORK_FULL.has(key)) return null;
            if (TOO_MANY.test(key)) return { code: 'all', type: null, ms: holdAll(), notify: true };
            const known = Object.hasOwn(KEY_COMMANDS, key);
            const type = known ? KEY_COMMANDS[key] : guessCommand();
            if (!type) return null;
            const secs = Number(seconds);
            if (secs > 0) {
                const ms = Math.min(secs * SECOND, MAX_TIMED_WAIT_MS);
                waits.set(type, now() + ms);
                return { code: 'wait', type, ms, notify: false };
            }
            if (SLOW_DOWN.test(key)) {
                const ms = raiseHold(type, key);
                return { code: 'hold', type, ms, notify: ms >= NOTIFY_FROM_MS };
            }
            if (CONTESTED.has(type)) return null;
            refusals = refusals.filter((r) => now() - r.at < FORGET_MS);
            refusals.push({ type, key, at: now() });
            if (refusals.filter((r) => now() - r.at < BURST_WINDOW_MS).length >= BURST_REFUSALS) {
                return { code: 'all', type: null, ms: holdAll(), notify: true };
            }
            const same = refusals.filter((r) => r.type === type && r.key === key).length;
            if (same < REPEATS_TO_HOLD) return null;
            const ms = raiseHold(type, key);
            return { code: 'hold', type, ms, notify: ms >= NOTIFY_FROM_MS };
        },
        /** Limite de contas por rede: a conexão espera pelo menos o que a tela do jogo espera. */
        noteNetworkFull(key) {
            if (!NETWORK_FULL.has(key)) return false;
            networkFull = true;
            return true;
        },
        reconnectWaitMs(baseMs) {
            if (!networkFull) return baseMs;
            networkFull = false;
            networkFullTries += 1;
            return Math.max(baseMs, networkFullTries > NETWORK_FULL_SHORT_TRIES ? NETWORK_FULL_LONG_WAIT_MS : NETWORK_FULL_WAIT_MS);
        },
        noteWelcome() {
            networkFull = false;
            networkFullTries = 0;
        },
        /** Pausas longas em vigor, para a tela mostrar. */
        active() {
            const list = [...holds.keys()].map((type) => ({ type, ...holdOf(type) }))
                .filter((h) => h.until > now() && stepOf(h.count) >= NOTIFY_FROM_MS)
                .map(({ type, until }) => ({ type, until }));
            if (allUntil > now()) list.unshift({ type: null, until: allUntil });
            return list;
        },
    };
}
