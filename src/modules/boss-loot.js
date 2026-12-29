// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Bosses + Auto-Loot. Dois módulos no mesmo arquivo porque têm períodos diferentes:
//   bosses   (60 s)  -> abre a lista de bosses e entra no primeiro que bate com CONFIG.boss.priority
//   bossLoot (3 s)   -> clica em "OK" na tela de loot do boss
// Comportamento idêntico ao da v6.5; só mudou de lugar.
import { normalizeText } from './pure.js';

const SEL_LOCAL = {
    lootOk: '#boss-loot-ok',
    rcBox: '#recompensa:not(.hidden)',
    rcMistico: '#recompensa.rc-mistico:not(.hidden)',
    mstBestBall: '.mst-bolas button.mst-bola.melhor:not([disabled])',
    mstAnyBall: '.mst-bolas button.mst-bola:not([disabled])',
    rcTodos: '#rc-todos:not([hidden])',
    rcOk: '#rc-ok',
    bossList: '#boss-lista',
    bossItems: 'button.boss-item:not([data-key="@raid"])',
    modalBody: '#modal-corpo',
    challengeBtn: 'button.boss-desafiar',
    bossName: '.boss-nome',
};

export const dismissBossLoot = ({ CONFIG, state, dom }) => {
    if (!state.running || !CONFIG.boss.autoDismissLoot) return;

    const okBtn = dom.$(SEL_LOCAL.lootOk);
    if (okBtn && dom.isInteractable(okBtn)) {
        okBtn.click();
        state.lastActionNote = 'Loot de Boss coletado!';
        return;
    }

    const pickInteractable = (...sels) => {
        for (const sel of sels) {
            const el = dom.$(sel);
            if (el && dom.isInteractable(el)) return el;
        }
        return null;
    };

    const misticoBox = dom.$(SEL_LOCAL.rcMistico);
    if (misticoBox && dom.isVisible(misticoBox)) {
        const ballBtn = pickInteractable(SEL_LOCAL.mstBestBall, SEL_LOCAL.mstAnyBall, SEL_LOCAL.rcOk);
        if (ballBtn) {
            ballBtn.click();
            state.stats.mysticBallsThrown = (state.stats.mysticBallsThrown || 0) + 1;
            state.lastActionNote = 'Bola lançada no Mítico!';
            return;
        }
    }

    const rcBox = dom.$(SEL_LOCAL.rcBox);
    if (rcBox && dom.isVisible(rcBox)) {
        const dismissBtn = pickInteractable(SEL_LOCAL.rcTodos, SEL_LOCAL.rcOk);
        if (dismissBtn) {
            dismissBtn.click();
            state.lastActionNote = 'Loot de Boss coletado!';
        }
    }
};

export const bossMatchesPriority = (detailEl, priority) => {
    if (priority === 'qualquer') return true;
    const html = (detailEl?.innerHTML || '').toLowerCase();
    const txt = normalizeText(detailEl?.textContent || '');
    if (priority === 'mega') return html.includes('fragmento-mega') || txt.includes('mega');
    if (priority === 'tm') return html.includes('tm_disk') || html.includes('zmove') || /\btm\b/.test(txt);
    if (priority === 'tickets') return html.includes('mystic-ticket') || html.includes('safari-ticket') || txt.includes('ticket');
    return true;
};

export const checkBosses = async (ctx, { force = false } = {}) => {
    const { CONFIG, state, dom, sleep, randomDelay, withModalLock } = ctx;
    const prio = CONFIG.boss.priority;
    if (prio === 'off' && !force) return;
    if (!force && Date.now() - state.lastBossCheckAt < CONFIG.boss.checkIntervalMs) return;

    await withModalLock(
        'Bosses',
        async () => {
            state.lastBossCheckAt = Date.now();
            let entered = false;
            try {
                if (dom.getVisibleModal()) await dom.closeActiveModal();
                const bossBtn = dom.findMenuButtonByImg('boss-cabeca') || dom.findMenuButtonByImg('menu-bosses');
                if (!bossBtn) return;
                bossBtn.click();

                const listEl = await dom.waitFor(() => dom.$(SEL_LOCAL.bossList), 3500);
                if (!listEl) return;
                await sleep(randomDelay(240, 380));

                const items = Array.from(listEl.querySelectorAll(SEL_LOCAL.bossItems)).filter(dom.isInteractable);
                for (const item of items) {
                    if (!state.running) break;
                    item.click();
                    await sleep(randomDelay(220, 340));
                    if (!state.running) break;

                    const modalBody = dom.$(SEL_LOCAL.modalBody);
                    const challengeBtn = modalBody?.querySelector(SEL_LOCAL.challengeBtn);
                    if (!challengeBtn || challengeBtn.disabled || !dom.isInteractable(challengeBtn)) continue;

                    if (!bossMatchesPriority(modalBody, prio === 'off' ? 'qualquer' : prio)) continue;

                    const bossName = modalBody.querySelector(SEL_LOCAL.bossName)?.textContent?.trim() || 'Boss';
                    await sleep(randomDelay(280, 520));
                    if (!state.running) break;
                    challengeBtn.click();
                    await dom.confirmModalDialog(['desafiar', 'entrar', 'confirmar', 'sim']);
                    state.stats.bossEntries++;
                    state.lastActionNote = `Entrou no Boss: ${bossName}`;
                    entered = true;
                    state.modalDoBot = dom.getVisibleModal();
                    break;
                }

                if (!entered) {
                    state.lastActionNote = `Bosses (${prio}): nenhum disponível agora`;
                }
            } finally {
                if (!entered) await dom.closeActiveModal();
            }
        },
        { force }
    );
};

export const bosses = {
    id: 'bosses',
    everyMs: 60000,
    tick: (ctx) => checkBosses(ctx, { force: false }),
    check: checkBosses,
};

export const bossLoot = {
    id: 'bossLoot',
    everyMs: 3000,
    tick: (ctx) => dismissBossLoot(ctx),
    dismiss: dismissBossLoot,
};
