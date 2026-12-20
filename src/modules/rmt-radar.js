// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Radar RMT: varre o Mercado da Comunidade aberto, destaca ofertas dentro dos alertas e (se pedido) compra.
// Comportamento idêntico ao da v6.5; só mudou de lugar.
import { normalizeText, parseNumber } from './pure.js';

const SEL_LOCAL = {
    modalTitulo: '#modal-titulo',
    modalCorpo: '#modal-corpo',
    card: '.cm-card',
    cardNome: '.cm-nome-txt',
    cardPreco: '.cm-rodape .cm-preco',
    cardComprar: 'button.cm-btn.comprar',
    itemLinha: 'button.cmi-linha',
    itemNome: '.cmi-nome b',
    itemPrecos: '.cmi-precos .cmi-de:not(.nada) .cm-preco',
    gemaImg: 'img[src*="moeda-gema"]',
};

// "mew" casa "Mew" e "Mew Shiny", mas não "Mewtwo": a regra tem de aparecer como palavra(s) inteira(s)
export const nameMatchesRule = (normName, ruleName) => {
    const needle = normalizeText(ruleName);
    if (!needle) return false;
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`).test(normName);
};

const MAX_RADAR_KEYS = 600;

const formatIntBR = (value) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    try {
        return num.toLocaleString('pt-BR');
    } catch {
        const rounded = Math.round(num);
        const sign = rounded < 0 ? '-' : '';
        return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }
};

export const parseRmtPriceEl = (priceEl) => {
    if (!priceEl) return null;
    const isGems =
        Boolean(priceEl.classList?.contains?.('orb')) ||
        Boolean(priceEl.querySelector?.(SEL_LOCAL.gemaImg));
    const value = parseNumber(priceEl.textContent);
    if (!value || value <= 0) return null;
    return { value, currency: isGems ? 'gemas' : 'coins' };
};

const scan = (ctx) => {
    const { CONFIG, state, dom } = ctx;
    if (!state.running || !CONFIG.radar.enabled || CONFIG.radar.alerts.length === 0) return;

    const title = normalizeText(dom.$(SEL_LOCAL.modalTitulo)?.textContent);
    if (!title.includes('mercado da comunidade')) return;

    const corpo = dom.$(SEL_LOCAL.modalCorpo);
    if (!corpo || !dom.isVisible(corpo)) return;

    const hits = [];
    // Chaves de anúncios já vistos: limpa em sessões longas para o Set não crescer para sempre
    if (state.radarNotifiedKeys.size > MAX_RADAR_KEYS) state.radarNotifiedKeys.clear();

    corpo.querySelectorAll(SEL_LOCAL.card).forEach((card) => {
        if (!dom.isVisible(card)) return;
        const nameText = card.querySelector(SEL_LOCAL.cardNome)?.textContent?.trim() || '';
        const priceInfo = parseRmtPriceEl(card.querySelector(SEL_LOCAL.cardPreco));
        if (!nameText || !priceInfo) return;

        const normName = normalizeText(nameText);
        for (const rule of CONFIG.radar.alerts) {
            if (!rule || typeof rule !== 'object') continue;
            if (!nameMatchesRule(normName, rule.nome)) continue;
            if (rule.moeda !== 'todas' && rule.moeda !== priceInfo.currency) continue;
            const maxPreco = Number(rule.maxPreco);
            if (!Number.isFinite(maxPreco) || maxPreco <= 0 || priceInfo.value > maxPreco) continue;

            card.style.outline = '2px solid #22c55e';
            card.style.boxShadow = '0 0 12px rgba(34,197,94,0.55)';

            const hitKey = `pk_${normName}_${priceInfo.value}_${priceInfo.currency}`;
            hits.push({ nome: nameText, preco: priceInfo.value, moeda: priceInfo.currency });

            if (!state.radarNotifiedKeys.has(hitKey)) {
                state.radarNotifiedKeys.add(hitKey);
                if (CONFIG.radar.soundAlert) dom.playBeep(960, 0.18);
                state.lastActionNote = `RMT! ${nameText} por ${formatIntBR(priceInfo.value)} ${priceInfo.currency}`;
            }

            // Uma tentativa de compra por anúncio (nome+preço+moeda): antes clicava a cada tick de 1,8 s
            // enquanto o card estivesse visível, e de novo para cada regra que casasse.
            const buyKey = `buy_${hitKey}`;
            if (rule.autoComprar && !state.radarNotifiedKeys.has(buyKey)) {
                const buyBtn = card.querySelector(SEL_LOCAL.cardComprar);
                if (buyBtn && dom.isInteractable(buyBtn) && !buyBtn.classList?.contains?.('cm-retido')) {
                    state.radarNotifiedKeys.add(buyKey);
                    buyBtn.click();
                    state.lastActionNote = `Compra RMT: ${nameText}`;
                }
            }
            break; // uma regra por card
        }
    });

    corpo.querySelectorAll(SEL_LOCAL.itemLinha).forEach((row) => {
        if (!dom.isVisible(row)) return;
        const itemName = row.querySelector(SEL_LOCAL.itemNome)?.textContent?.trim() || '';
        if (!itemName) return;

        const normName = normalizeText(itemName);
        const priceNodes = Array.from(row.querySelectorAll(SEL_LOCAL.itemPrecos));

        for (const pNode of priceNodes) {
            const priceInfo = parseRmtPriceEl(pNode);
            if (!priceInfo) continue;

            for (const rule of CONFIG.radar.alerts) {
                if (!rule || typeof rule !== 'object') continue;
                if (!nameMatchesRule(normName, rule.nome)) continue;
                if (rule.moeda !== 'todas' && rule.moeda !== priceInfo.currency) continue;
                const maxPreco = Number(rule.maxPreco);
                if (!Number.isFinite(maxPreco) || maxPreco <= 0 || priceInfo.value > maxPreco) continue;

                row.style.outline = '2px solid #22c55e';
                row.style.boxShadow = '0 0 12px rgba(34,197,94,0.55)';

                const hitKey = `it_${normName}_${priceInfo.value}_${priceInfo.currency}`;
                hits.push({ nome: itemName, preco: priceInfo.value, moeda: priceInfo.currency });

                if (!state.radarNotifiedKeys.has(hitKey)) {
                    state.radarNotifiedKeys.add(hitKey);
                    if (CONFIG.radar.soundAlert) dom.playBeep(960, 0.18);
                    state.lastActionNote = `RMT Item! ${itemName} por ${formatIntBR(priceInfo.value)} ${priceInfo.currency}`;
                }
            }
        }
    });

    state.radarHits = hits;
};

const addAlert = ({ CONFIG, storage, hud }, { nome, maxPreco, moeda = 'coins', autoComprar = false }) => {
    const cleanName = String(nome || '').trim();
    const price = Number(maxPreco);
    if (!cleanName || !Number.isFinite(price) || price <= 0) return false;
    CONFIG.radar.alerts.push({
        nome: cleanName,
        maxPreco: price,
        moeda: normalizeText(moeda) || 'coins',
        autoComprar: Boolean(autoComprar),
    });
    storage.persistPrefs();
    hud.renderAlertList();
    return true;
};

const removeAlert = ({ CONFIG, storage, hud }, index) => {
    if (!Number.isInteger(index) || index < 0 || index >= CONFIG.radar.alerts.length) return;
    CONFIG.radar.alerts.splice(index, 1);
    storage.persistPrefs();
    hud.renderAlertList();
};

export const rmtRadar = {
    id: 'rmtRadar',
    everyMs: (ctx) => ctx.CONFIG.radar.checkIntervalMs,
    tick: scan,
    addAlert,
    removeAlert,
};
