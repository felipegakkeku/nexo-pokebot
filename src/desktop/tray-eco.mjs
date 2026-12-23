// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

// Uma ida rápida à bandeja não fecha nada: o eco só entra depois deste tempo.
export const TRAY_ECO_DELAY_MS = 60_000;

/**
 * Modo Eco automático na bandeja: fecha os jogos embutidos depois de um tempo fora da tela e guarda
 * quais contas reabrir quando o Hub volta.
 * @param {object} deps
 * @param {() => boolean} deps.isEnabled Opção ligada pelo usuário.
 * @param {() => number[]} deps.farmingGames Contas com jogo aberto que estão farmando agora.
 * @param {() => boolean} deps.hasGames Existe algum jogo aberto (inclusive conta pausada).
 * @param {(account: number) => boolean} deps.canReopen A conta ainda pode reabrir (sem jogo e sem pausa).
 * @param {() => void} deps.enter Pede ao Hub para fechar os jogos.
 */
export function createTrayEco({ isEnabled, farmingGames, hasGames, canReopen, enter, delayMs = TRAY_ECO_DELAY_MS }) {
    let onScreen = true;
    let timer = null;
    let active = false;
    let reopen = [];

    const cancel = () => {
        if (timer) clearTimeout(timer);
        timer = null;
    };
    const refresh = () => {
        cancel();
        if (onScreen || active || !isEnabled()) return;
        timer = setTimeout(() => {
            timer = null;
            if (onScreen || !isEnabled() || !hasGames()) return;
            active = true;
            reopen = farmingGames();
            enter();
        }, delayMs);
        timer.unref?.();
    };

    return {
        /** O Hub entrou ou saiu da tela. */
        setOnScreen(value) {
            onScreen = value === true;
            if (onScreen) {
                active = false;
                cancel();
            } else if (!timer) refresh();
        },
        /** A opção mudou (ela é trocada no menu da bandeja, com o Hub já escondido). */
        refresh,
        isActive: () => active,
        /** Contas a reabrir. Entrega uma vez só, e nunca com o Hub ainda escondido. */
        takeReopen() {
            if (!onScreen) return [];
            const list = reopen.filter((acc) => canReopen(acc));
            reopen = [];
            return list;
        },
    };
}
