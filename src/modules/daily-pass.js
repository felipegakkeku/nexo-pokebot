// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Auto-Passe Diário: abre o Passe, resgata se estiver liberado e guarda quando tentar de novo.
// Comportamento idêntico ao da v6.5 (mesma chave de storage, mesmos tempos); só mudou de lugar.
import { SEL } from './selectors.js';

const claim = async (ctx, { force = false } = {}) => {
    const { CONFIG, state, dom, storage, keys, sleep, randomDelay, withModalLock } = ctx;
    if (!CONFIG.dailyPass.enabled && !force) return;

    const { level } = dom.getTrainerHeaderInfo();
    if (!force && level !== null && level < 10) return;

    const nextAllowedMs = parseInt(storage.get(keys.passNext) || '0', 10);
    if (!force && nextAllowedMs > Date.now()) return;

    await withModalLock(
        'Passe',
        async () => {
            if (dom.getVisibleModal()) await dom.closeActiveModal();
            const passBtn = dom.findMenuButtonByImg('passe-') || dom.findClickableByText('Passe');
            if (!passBtn) return;

            passBtn.click();
            try {
                const resgatarBtn = await dom.waitFor(() => dom.$(SEL.passResgatar), 3500);
                if (!resgatarBtn) return;
                await sleep(randomDelay(320, 680));

                if (!resgatarBtn.disabled && dom.isInteractable(resgatarBtn)) {
                    resgatarBtn.click();
                    state.stats.passClaims++;
                    state.lastActionNote = 'Passe Diário resgatado!';
                    await sleep(randomDelay(450, 760));
                }

                const updatedBtn = dom.$(SEL.passResgatar);
                const nextTs = parseInt(updatedBtn?.querySelector(SEL.passRelogio)?.getAttribute('data-ps-relogio') || '0', 10);
                if (nextTs > Date.now()) {
                    const nextOffset = (CONFIG.delays?.uiMaxMs || 0) > 0
                        ? randomDelay(18000, 120000)
                        : 5000;
                    storage.set(keys.passNext, String(nextTs + nextOffset));
                    if (resgatarBtn.disabled) {
                        state.lastActionNote = `Passe já resgatado (${updatedBtn?.textContent?.trim() || ''})`;
                    }
                } else {
                    storage.set(keys.passNext, String(Date.now() + 3600000));
                }
            } finally {
                await dom.closeActiveModal();
            }
        },
        { force }
    );
};

export const dailyPass = {
    id: 'dailyPass',
    everyMs: (ctx) => ctx.CONFIG.dailyPass.checkIntervalMs,
    tick: (ctx) => claim(ctx, { force: false }),
    claim,
};
