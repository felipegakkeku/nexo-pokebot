// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Convite para apoiar o projeto: um cartão com corações, raro e fácil de dispensar.
(function (root) {
    const KEY = 'nexo.supportNotice';
    const NICK = 'gake';
    const DAY = 86_400_000;
    const AFTER_OPEN_MS = 20 * 60_000; // deixa a pessoa usar o Hub antes
    const EVERY_MS = 7 * DAY;
    const AFTER_SUPPORT_MS = 30 * DAY; // quem abriu o Apoiar não precisa do lembrete tão cedo
    const LIFE_MS = 30_000;

    // Coração em pixel: k contorno, r cheio, d sombra, w brilho
    const HEART = [
        '..kkk...kkk..',
        '.krrrk.krrrk.',
        'krwwrrkrrrrrk',
        'krwrrrrrrrrrk',
        'krrrrrrrrrrdk',
        'krrrrrrrrrrdk',
        '.krrrrrrrrdk.',
        '..krrrrrrdk..',
        '...krrrrdk...',
        '....krrdk....',
        '.....kdk.....',
        '......k......',
    ];
    const heartSvg = () => `<svg viewBox="0 0 13 12" shape-rendering="crispEdges">${HEART.map((row, y) => [...row]
        .map((c, x) => (c === '.' ? '' : `<rect class="h-${c}" x="${x}" y="${y}" width="1" height="1"/>`)).join('')).join('')}</svg>`;

    function isDue(state, now, openedAt) {
        if (state?.off === true) return false;
        if (now - openedAt < AFTER_OPEN_MS) return false;
        const next = Number(state?.nextAt) || 0;
        // Relógio do PC atrasado depois de gravar não pode calar o convite para sempre
        return next <= now || next - now > AFTER_SUPPORT_MS;
    }

    function read() {
        try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
    }
    function write(patch) {
        const next = { ...read(), ...patch };
        try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
    }
    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text) node.textContent = text;
        return node;
    };

    function show({ stack, openSupport }) {
        if (!stack || stack.querySelector('.support')) return false;
        const card = el('div', 'toast-item support');
        card.setAttribute('role', 'status');

        const art = el('div', 'support-art');
        art.setAttribute('aria-hidden', 'true');
        const big = el('span', 'support-heart');
        big.innerHTML = heartSvg();
        art.append(big);
        for (let i = 1; i <= 5; i += 1) {
            const mini = el('span', `support-mini m${i}`);
            mini.innerHTML = heartSvg();
            art.append(mini);
        }

        const main = el('div', 'toast-main');
        const actions = el('div', 'support-actions');
        const give = el('button', 'btn sm support-go', 'Apoiar');
        const nick = el('button', 'btn sm', 'Copiar nick');
        const later = el('button', 'support-link', 'Agora não');
        const never = el('button', 'support-link', 'Não mostrar mais');
        for (const b of [give, nick, later, never]) b.type = 'button';
        actions.append(give, nick);
        const links = el('div', 'support-links');
        links.append(later, never);
        main.append(
            el('div', 'support-title', 'O Nexo é feito com muito carinho para você!'),
            el('div', 'toast-body', 'Considere apoiar: qualquer valor é super bem-vindo e ajuda a continuar o desenvolvimento do projeto.'),
            el('div', 'support-game', `Prefere pelo jogo? Envie para "${NICK}".`),
            actions,
            links,
        );

        const close = el('button', 'toast-close', '×');
        close.type = 'button';
        close.setAttribute('aria-label', 'Fechar notificação');
        const bar = el('div', 'toast-progress');
        bar.style.animationDuration = `${LIFE_MS}ms`;
        card.classList.add('paused');
        card.append(art, main, close, bar);

        // O tempo só corre com alguém no Hub, e para com o mouse em cima
        let timer = null;
        let left = LIFE_MS;
        let since = 0;
        const dismiss = () => {
            clearTimeout(timer);
            window.removeEventListener('pointermove', run);
            card.classList.add('out');
            setTimeout(() => card.remove(), 240);
        };
        const hold = () => {
            if (!since) return;
            clearTimeout(timer);
            left = Math.max(1500, left - (Date.now() - since));
            since = 0;
            card.classList.add('paused');
        };
        const run = () => {
            if (since || card.matches(':hover, :focus-within')) return;
            since = Date.now();
            card.classList.remove('paused');
            timer = setTimeout(dismiss, left);
        };
        window.addEventListener('pointermove', run);
        card.addEventListener('mouseenter', hold);
        card.addEventListener('focusin', hold);

        give.addEventListener('click', (ev) => { ev.stopPropagation(); dismiss(); openSupport?.(); });
        nick.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(NICK);
                nick.textContent = 'Nick copiado ✓';
            } catch { nick.textContent = NICK; }
            write({ nextAt: Date.now() + AFTER_SUPPORT_MS });
        });
        later.addEventListener('click', dismiss);
        close.addEventListener('click', dismiss);
        never.addEventListener('click', () => { setEnabled(false); dismiss(); });

        write({ nextAt: Date.now() + EVERY_MS });
        stack.append(card);
        return true;
    }

    function setEnabled(on) {
        write(on ? { off: false } : { off: true });
        const box = document.getElementById('cSupportNotice');
        if (box) box.checked = on;
    }

    // `ready` diz se dá para mostrar agora (Hub na tela, sem janela aberta, avisos ligados)
    function start(deps) {
        const openedAt = Date.now();
        const box = document.getElementById('cSupportNotice');
        if (box) {
            box.checked = read().off !== true;
            box.addEventListener('change', () => setEnabled(box.checked));
        }
        document.getElementById('btnPixToggle')?.addEventListener('click', () => write({ nextAt: Date.now() + AFTER_SUPPORT_MS }));
        setInterval(() => {
            if (isDue(read(), Date.now(), openedAt) && deps.ready()) show(deps);
        }, 60_000);
    }

    const api = { isDue, show, start, AFTER_OPEN_MS, EVERY_MS, AFTER_SUPPORT_MS };
    if (typeof window !== 'undefined') window.nexoSupport = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else if (root) root.nexoSupport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
