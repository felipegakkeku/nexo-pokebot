// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Automações do próprio PokeIdle: só leitura do que o jogo informa. O Nexo não liga nem desliga nenhuma delas.

const flag = (value) => (value == null ? false : Boolean(typeof value === 'object' ? value.on : value));
const COLLECTION_RULES = ['lendario', 'shiny', 'pot', 'qual', 'iv', 'nota', 'potencial'];

// read devolve true/false, ou null quando o jogo não informa o estado fora da tela dele.
const GAME_AUTOMATIONS = Object.freeze([
    { id: 'pocao', name: 'Poção', vip: false, read: (s) => flag(s.automation.autoPotion) },
    { id: 'revive', name: 'Revive', vip: false, read: (s) => flag(s.automation.autoRevive) },
    { id: 'voltarHunt', name: 'Voltar à hunt', vip: false, read: (s) => flag(s.automation.autoVoltarHunt) },
    {
        id: 'autoColecao', name: 'Auto Coleção', vip: false,
        read: (s) => COLLECTION_RULES.some((key) => Boolean(s.automation.autoColecao?.[key]?.on)),
    },
    {
        id: 'pokebola', name: 'Pokebola', vip: true,
        read: ({ automation: a }) => Boolean(a.autoBallAteCapturar || a.autoBallSemParar || a.autoBall),
    },
    { id: 'melhorHunt', name: 'Melhor hunt', vip: true, read: (s) => flag(s.huntAuto) },
    { id: 'prey', name: 'Prey automática', vip: true, read: (s) => flag(s.preyAuto) },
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

/** Ações do Hub que não falam com o jogo e continuam valendo com as automações do jogo em uso. */
export const LOCAL_ONLY_ACTIONS = new Set([
    'auction-stop', 'cancel-pending-hunt', 'reload-session', 'cancel-login',
    'run-lives', 'refresh-lives', 'reset-stats', 'sniper-rule-release',
]);

/**
 * Retrato das automações do jogo para a tela do Hub.
 * @param {{ enabled?: boolean, open?: boolean, state?: object|null }} input open = jogo aberto e com dados.
 * @returns {{ enabled: boolean, open: boolean, vip: boolean|null, items: Array<{id: string, name: string, vip: boolean, on: boolean|null}> }}
 */
export function describeGameAutomations({ enabled = false, open = false, state = null } = {}) {
    const ready = Boolean(open && state?.automation && typeof state.automation === 'object');
    return {
        enabled: Boolean(enabled),
        open: Boolean(open),
        vip: open && state?.loja ? Boolean(state.loja.vip) : null,
        items: GAME_AUTOMATIONS.map(({ id, name, vip, read }) => ({ id, name, vip, on: ready ? read(state) : null })),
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
            detail: 'Sem VIP o jogo só libera Poção, Revive, Voltar à hunt e Auto Coleção. As outras 12 automações, como a Pokebola, não funcionam.',
        }];
    }
    return [];
}
