// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Automações do próprio PokeIdle: só leitura do que o jogo informa. Uma automação, um dono: com a do jogo ligada e
// valendo, o Nexo recua na mesma tarefa. Ligar e desligar no jogo é com game-automation-switch.mjs.
import { hasActiveVip } from './screen-rules.mjs';

const flag = (value) => (value == null ? false : Boolean(typeof value === 'object' ? value.on : value));
const COLLECTION_RULES = ['lendario', 'shiny', 'pot', 'qual', 'iv', 'nota', 'potencial'];

// Melhor hunt e Prey: a escolha fica em automation; o objeto de fora só diz o que ela está fazendo agora.
// read devolve true/false, ou null quando o jogo não informa o estado fora da tela dele.
const GAME_AUTOMATIONS = Object.freeze([
    { id: 'pocao', name: 'Poção', vip: false, read: (s) => flag(s.automation.autoPotion) },
    { id: 'revive', name: 'Revive', vip: false, read: (s) => flag(s.automation.autoRevive) },
    { id: 'voltarHunt', name: 'Voltar à hunt', vip: false, read: (s) => flag(s.automation.autoVoltarHunt) },
    {
        id: 'autoColecao', name: 'Auto Coleção', vip: false,
        // Desligada, o jogo guarda as regras e só manda on: false.
        read: (s) => s.automation.autoColecao?.on !== false && COLLECTION_RULES.some((key) => Boolean(s.automation.autoColecao?.[key]?.on)),
    },
    {
        id: 'pokebola', name: 'Pokebola', vip: true,
        read: ({ automation: a }) => Boolean(a.autoBallAteCapturar || a.autoBallSemParar || a.autoBall),
    },
    { id: 'melhorHunt', name: 'Melhor hunt', vip: true, read: (s) => flag(s.automation.huntAuto ?? s.huntAuto) },
    { id: 'prey', name: 'Prey automática', vip: true, read: (s) => flag(s.automation.preyAuto ?? s.preyAuto) },
    { id: 'compras', name: 'Repor itens', vip: true, read: (s) => flag(s.automation.reposicao) },
    { id: 'expShare', name: 'EXP Share', vip: true, read: (s) => flag(s.automation.filaXp) },
    { id: 'casa', name: 'XP da Casa', vip: true, read: (s) => flag(s.automation.filaCasa) },
    { id: 'chocadeira', name: 'Chocadeira', vip: true, read: (s) => flag(s.automation.chocaAuto) },
    { id: 'autoVenda', name: 'Auto Venda', vip: true, read: (s) => flag(s.automation.autoVendaDepot) },
    { id: 'boss', name: 'Repetir boss', vip: true, read: (s) => Boolean(s.boss?.auto) },
    // Fora da subida, a escolha da Torre só existe dentro da tela do jogo.
    { id: 'torre', name: 'Torre Eterna', vip: true, read: (s) => (s.torre ? Boolean(s.torre.auto) : null) },
    { id: 'pvpFila', name: 'Fila PvP', vip: true, read: (s) => flag(s.automation.pvpAutoFila) },
    { id: 'pvpRodizio', name: 'Rodízio PvP', vip: true, read: (s) => flag(s.automation.pvpRodizio) },
    { id: 'radar', name: 'Radar do RMT', vip: true, read: (s) => flag(s.automation.radar) },
    { id: 'anunciar', name: 'Vender no RMT', vip: true, read: (s) => flag(s.automation.anunciar) },
    { id: 'passe', name: 'Resgate do Passe', vip: true, read: (s) => flag(s.automation.passeAuto) },
]);

export const gameAutomation = (id) => GAME_AUTOMATIONS.find((entry) => entry.id === id) ?? null;

/** Só o liga/desliga de cada automação, para conferir a cada estado do jogo. */
export const gameAutomationSwitches = (state) => GAME_AUTOMATIONS.map(({ id, name, vip, read }) => ({ id, name, vip, on: read(state) }));

/** A automação do jogo está ligada e valendo agora (sem VIP, as que exigem VIP não contam). */
export function gameOwns(state, id, nowMs = Date.now()) {
    const item = gameAutomation(id);
    if (!item || !state?.automation || typeof state.automation !== 'object') return false;
    return item.read(state) === true && (!item.vip || hasActiveVip(state, nowMs));
}

const routesDrops = (c) => c.advisorEnabled !== false && c.dropRouteEnabled === true && c.dropRouteMode === 'auto';
// A mesma tarefa do lado do Nexo, quando está ligada nas opções da conta.
const NEXO_SIDE = Object.freeze({
    pokebola: (c) => c.caidosEnabled !== false,
    melhorHunt: (c) => c.huntGuideMode === 'auto' || Boolean(c.farmObjective && c.farmObjective !== 'off') || c.shinyBuffHuntEnabled === true,
    prey: (c) => c.preyEnabled !== false,
    compras: (c) => c.restockEnabled !== false,
    expShare: (c) => c.trainerEnabled === true && c.trainerUseExpShare !== false,
    casa: (c) => c.trainerEnabled === true && c.trainerUseHouses !== false,
    chocadeira: (c) => c.incubatorEnabled !== false,
    autoVenda: (c) => routesDrops(c),
    boss: (c) => c.autoBossEnabled === true,
    torre: (c) => c.autoTowerChoice !== false,
    pvpFila: (c, { pvpHalted }) => c.pvpQueue === true && !pvpHalted,
    pvpRodizio: (c) => c.pvpAutoTeam === true,
    radar: (c) => c.sniperEnabled === true,
    anunciar: (c) => routesDrops(c) && c.dropSellMarket !== false,
    passe: (c) => c.dailyPassEnabled !== false,
});
// Nestas o Nexo não recua: cada lado faz uma parte, e a tela avisa.
const SHARED = new Set(['pokebola', 'autoVenda', 'radar', 'anunciar']);

const nexoRuns = (id, config, ctx) => Boolean(!config.useGameAutomations && !config.economyPingOnly && NEXO_SIDE[id]?.(config, ctx));

/** Tarefas ligadas no Nexo que estão paradas porque a do jogo está valendo. */
export function gameTakeovers(config, state, nowMs = Date.now()) {
    return GAME_AUTOMATIONS
        .filter(({ id }) => !SHARED.has(id) && nexoRuns(id, config || {}, {}) && gameOwns(state, id, nowMs))
        .map(({ id, name }) => ({ id, name }));
}

function noteFor(id, { owned, nexo, state, config, healOff }) {
    if (healOff?.[id]) return 'Desligada por você no jogo. O Nexo não religa.';
    if (!owned || !nexo) return '';
    if (id === 'pokebola') return state.automation.autoBallSemParar ? 'O Nexo ainda joga em shiny e nos que faltam.' : '';
    if (id === 'compras') return 'Se um item zerar por 3 minutos, o Nexo compra.';
    if (id === 'passe') return 'Se o prêmio não sair em 10 minutos, o Nexo resgata.';
    if (id === 'radar') return 'O Radar e o Sniper podem gastar ao mesmo tempo. Confira os limites dos dois.';
    if (id === 'autoVenda' || id === 'anunciar') return 'O Destino dos drops do Nexo também decide esses Pokémon.';
    if (id === 'pvpFila' && config.pvpMonitor !== false) return 'O monitor de derrotas do Nexo não para a fila do jogo.';
    return '';
}

/** Ações do Hub que não falam com o jogo e continuam valendo com as automações do jogo em uso. */
export const LOCAL_ONLY_ACTIONS = new Set([
    'auction-stop', 'cancel-pending-hunt', 'reload-session', 'cancel-login',
    'run-lives', 'refresh-lives', 'reset-stats', 'sniper-rule-release',
]);

/**
 * Retrato das automações do jogo para a tela do Hub.
 * @param {{ enabled?: boolean, open?: boolean, live?: boolean, state?: object|null, config?: object, pvpHalted?: boolean, healOff?: object|null, nowMs?: number }} input
 *   open = jogo aberto na tela; live = conta conectada, também no Modo Eco; healOff = cura desligada pela pessoa.
 * @returns {{ enabled: boolean, open: boolean, ready: boolean, vip: boolean|null, items: Array<{id: string, name: string, vip: boolean, on: boolean|null, owner: 'jogo'|'nexo'|'ambos'|'ninguem'|null, note: string}> }}
 */
export function describeGameAutomations({
    enabled = false, open = false, live = open, state = null, config = {}, pvpHalted = false, healOff = null, nowMs = Date.now(),
} = {}) {
    const ready = Boolean((open || live) && state?.automation && typeof state.automation === 'object');
    const describe = ({ id, name, vip, read }) => {
        const on = ready ? read(state) : null;
        if (on === null) return { id, name, vip, on, owner: null, note: '' };
        const owned = on && (!vip || hasActiveVip(state, nowMs));
        const nexo = !enabled && nexoRuns(id, config, { pvpHalted });
        const owner = owned ? (nexo && SHARED.has(id) ? 'ambos' : 'jogo') : (nexo ? 'nexo' : 'ninguem');
        return { id, name, vip, on, owner, note: noteFor(id, { owned, nexo, state, config, healOff }) };
    };
    return {
        enabled: Boolean(enabled),
        open: Boolean(open),
        ready,
        vip: (open || live) && state?.loja ? hasActiveVip(state, nowMs) : null,
        items: GAME_AUTOMATIONS.map(describe),
    };
}

/** Avisos do painel enquanto as automações do jogo estão em uso. */
export function gameAutomationWarnings({ enabled, open, vip }) {
    if (!enabled) return [];
    if (!open) {
        return [{
            code: 'game-automations-closed',
            severity: 'warn',
            title: 'Abra o jogo desta conta',
            detail: 'Esta conta usa as automações do jogo, que só funcionam com o PokeIdle aberto. O Modo Eco fica desligado enquanto essa opção estiver ligada.',
        }];
    }
    if (vip === false) {
        return [{
            code: 'game-automations-no-vip',
            severity: 'warn',
            title: 'Conta sem VIP ativo',
            detail: 'Sem VIP o jogo só libera Poção, Revive, Voltar à hunt e Auto Coleção. As outras 15 automações, como a Pokebola, não funcionam.',
        }];
    }
    return [];
}
