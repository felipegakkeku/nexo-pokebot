// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

const FARMING_STATUSES = new Set(['connected', 'connecting', 'bridge']);
export const isFarmingStatus = (status) => FARMING_STATUSES.has(status);
/** Farmando, ou caída e com nova tentativa marcada: fechar o app também encerra esse farm. */
export const isFarmingAccount = (snap) => isFarmingStatus(snap?.status) || snap?.status === 'standby'
    || (snap?.status !== 'paused' && Boolean(snap?.gameIntel?.serverHealth?.reconnectAt));

/**
 * O que fazer quando pedem para fechar.
 * @param {object} state
 * @param {'window'|'tray'} state.source X da janela ou "Sair" da bandeja (ação explícita).
 * @param {number} state.farming Contas farmando agora.
 * @param {boolean} state.hasTray Existe ícone de bandeja para onde ir.
 * @param {'ask'|'tray'|'quit'} state.closeAction Escolha lembrada ('ask' = nenhuma).
 * @param {boolean} state.ending O app já está saindo: atualização, desligamento do Windows, app.quit.
 * @returns {'quit'|'background'|'ask'}
 */
export function decideClose({ source, farming, hasTray, closeAction, ending }) {
    if (ending || !farming || closeAction === 'quit') return 'quit';
    if (closeAction === 'tray') {
        if (source === 'tray') return 'quit';
        // Sem ícone não há menu para desfazer a escolha: volta a perguntar em vez de prender a pessoa
        if (hasTray) return 'background';
    }
    return 'ask';
}

const QUIT_BUTTON = 1;

/** Opções do dialog.showMessageBox. Esc, X do diálogo e Enter ficam na opção que mantém o farm. */
export function buildClosePrompt({ farming, hasTray }) {
    return {
        type: 'question',
        title: 'Nexo PokeBot',
        message: farming === 1 ? 'Uma conta está farmando agora.' : `${farming} contas estão farmando agora.`,
        detail: hasTray
            ? 'Na bandeja o farm continua sem a janela. Encerrar fecha o Nexo PokeBot e para todas as contas.'
            : 'Com a janela minimizada o farm continua. Encerrar fecha o Nexo PokeBot e para todas as contas.',
        buttons: [hasTray ? 'Continuar na bandeja' : 'Minimizar', 'Encerrar o farm'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        // A escolha lembrada se desfaz no menu da bandeja: sem ela, não oferece lembrar
        ...(hasTray ? { checkboxLabel: 'Lembrar minha escolha' } : {}),
    };
}

/**
 * Pedido de fechar, com no máximo uma pergunta aberta.
 * @param {object} deps
 * @param {() => object} deps.getState Estado para decideClose, sem o source.
 * @param {(options: object) => Promise<{response: number, checkboxChecked?: boolean}>} deps.ask Abre o diálogo.
 * @param {(closeAction: 'tray'|'quit') => void} deps.remember Guarda a escolha.
 * @param {() => void} deps.keepFarming Tira a janela da tela sem parar as contas.
 * @param {() => void} deps.quit Encerra o app.
 */
export function createCloseFlow({ getState, ask, remember, keepFarming, quit }) {
    let pending = null;

    async function request(source) {
        const state = getState();
        const decision = decideClose({ ...state, source });
        if (decision === 'quit') return quit();
        if (decision === 'background') return keepFarming();
        if (pending) return undefined;

        const abort = new AbortController();
        pending = abort;
        let answer;
        try {
            answer = await ask({ ...buildClosePrompt(state), signal: abort.signal });
        } catch {
            answer = { response: QUIT_BUTTON }; // o diálogo não abriu: o pedido foi fechar, então fecha
        } finally {
            pending = null;
        }
        if (abort.signal.aborted) return undefined;
        const quitting = answer?.response === QUIT_BUTTON;
        if (answer?.checkboxChecked && state.hasTray) remember(quitting ? 'quit' : 'tray');
        return quitting ? quit() : keepFarming();
    }

    return {
        request,
        isAsking: () => pending !== null,
        /** O app está saindo por outro caminho: fecha a pergunta e ignora a resposta. */
        cancel: () => pending?.abort(),
    };
}
