// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
(() => {
    // O modo automático usa PC quando a largura cabe no zoom escolhido.
    const desktopMinWidth = 1101;

    window.nexoGameViewport = (slotWidth, slotHeight, scale, preference = 'auto') => {
        if (!(slotWidth > 0 && slotHeight > 0)) return null;

        // Automático: encolhe em telas baixas e cresce (até 135%) quando há altura E largura sobrando,
        // sem deixar o layout de PC (1101 px) cair no modo celular.
        const autoZoom = () => {
            const byHeight = Math.max(0.6, slotHeight / 700);
            if (byHeight <= 1) return Math.round(byHeight * 20) / 20;
            const byWidth = slotWidth / desktopMinWidth;
            return Math.max(1, Math.floor(Math.min(1.35, byHeight, byWidth) * 20 + 1e-9) / 20);
        };
        const zoom = scale > 0 ? scale / 100 : autoZoom();
        const desktopWidth = Math.ceil(desktopMinWidth * zoom);
        const mobile = preference === 'mobile' || (preference === 'auto' && slotWidth < desktopWidth);
        const width = mobile ? slotWidth : Math.max(slotWidth, desktopWidth);
        return { zoom, width, scroll: width > slotWidth, mobile };
    };

    // O parâmetro movel do jogo tem prioridade sobre a sua medição interna.
    // Reavaliar pelo módulo também move os controles para o shell correto.
    async function setGameMobileLayout(mobile) {
        const url = new URL(location.href);
        if (url.origin !== 'https://pokeidle.io' || url.pathname !== '/app') return;
        url.searchParams.set('movel', mobile ? '1' : '0');
        if (url.href !== location.href) history.replaceState(history.state, '', url);
        const { definirPreferenciaMovel } = await import(new URL('/mobile.mjs', url).href);
        if (typeof definirPreferenciaMovel !== 'function') return;
        let pref = null;
        try { pref = localStorage.getItem('cfg-movel'); } catch { pref = null; }
        definirPreferenciaMovel(pref);
    }
    window.nexoGameMobileScript = (mobile) => `(${setGameMobileLayout})(${Boolean(mobile)})`;
})();
