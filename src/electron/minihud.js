// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Mini-HUD: janela pequena sempre visível com o resumo das contas.
(function () {
    const $ = (id) => document.getElementById(id);
    const OUTLAND_DEX = {
        2001: 9, 2002: 160, 2003: 154, 2004: 3, 2005: 214, 2006: 123, 2007: 203, 2008: 26,
        2009: 181, 2010: 125, 2011: 148, 2012: 91, 2013: 87, 2014: 124, 2015: 221, 2016: 241,
        2017: 232, 2018: 28, 2019: 76, 2020: 112, 2021: 6, 2022: 157, 2023: 34, 2024: 31,
        2025: 169, 2026: 94, 2027: 200, 2028: 107, 2029: 106, 2030: 237, 2031: 59, 2032: 126,
        2033: 247, 2034: 208, 2035: 40, 2036: 178, 2037: 65, 2038: 97, 2039: 130, 2040: 226,
        2041: 127, 2042: 36, 2043: 210, 2044: 227, 2045: 164, 2046: 18, 2047: 105, 2048: 248,
        2049: 142, 2050: 212, 2051: 149, 2052: 547, 2053: 219, 2054: 454, 2055: 103, 2056: 429,
        2057: 699, 2058: 560,
    };
    const SPECIAL_DEX = { 8017: 1017, 9017: 1017, 12017: 1017, 10001: 9 };
    const resolveDex = (poke) => {
        const direct = Number(poke?.spriteDex);
        if (Number.isInteger(direct) && direct >= 1 && direct <= 1025) return direct;
        let id = Number(poke?.speciesId);
        if (!Number.isInteger(id) || id <= 0) return 0;
        if (id >= 10501 && id <= 10548) id -= 8500;
        if (SPECIAL_DEX[id]) return SPECIAL_DEX[id];
        if (OUTLAND_DEX[id]) return OUTLAND_DEX[id];
        if (id <= 1025) return id;
        const mod = id % 1000;
        return mod >= 1 && mod <= 999 ? mod : 0;
    };
    const spriteUrls = (dex, shiny) => {
        if (!dex) return [];
        const base = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
        return shiny
            ? [`${base}/shiny/${dex}.png`, `${base}/other/home/shiny/${dex}.png`, `${base}/other/official-artwork/shiny/${dex}.png`, `${base}/${dex}.png`]
            : [`${base}/${dex}.png`, `${base}/other/home/${dex}.png`, `${base}/other/official-artwork/${dex}.png`];
    };
    const SPRITE = (poke) => {
        const dex = resolveDex(poke);
        return spriteUrls(dex, Boolean(poke?.shiny))[0] || '';
    };
    const metrics = window.nexoMetrics;
    const fmt = (n) => (metrics ? metrics.fmtCompact(n) : String(Math.round(Number(n || 0))));
    const fmtSigned = (n) => (metrics ? metrics.signedCompact(n) : `${Number(n || 0) >= 0 ? '+' : ''}${fmt(n)}`);
    const normMetrics = (st) => (metrics ? metrics.normalizeAccountMetrics(st) : {
        xpPerHour: Number(st?.xpPerHour || 0),
        netGoldPerHour: Number(st?.netGoldPerHour ?? st?.goldPerHour ?? 0),
        captures: Number(st?.captures || 0),
        kills: Number(st?.kills || 0),
        capturePerKillPct: 0,
        shiniesCaptured: Number(st?.shiniesCaptured || 0),
        shiniesSeen: Number(st?.shiniesSeen || 0),
        shiniesMissed: 0,
        killsPerMin: Number(st?.killsPerMin || 0),
        secPerKill: Number(st?.secPerKill || 0),
    });
    const DEFAULT_ORDER = [1, 2, 3, 4];
    function readAccountOrder() {
        for (const key of ['nexo.gridState', 'nexo.gridLayout']) {
            try {
                const raw = localStorage.getItem(key);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (!Array.isArray(parsed?.order)) continue;
                const valid = [];
                for (const item of parsed.order) {
                    const acc = Number(item);
                    if (DEFAULT_ORDER.includes(acc) && !valid.includes(acc)) valid.push(acc);
                }
                if (valid.length > 0) {
                    for (const acc of DEFAULT_ORDER) {
                        if (!valid.includes(acc)) valid.push(acc);
                    }
                    return valid;
                }
            } catch { /* ignore */ }
        }
        return DEFAULT_ORDER;
    }
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const STATE = {
        connected: ['ok', 'Farmando'], bridge: ['ok', 'Jogo aberto'], connecting: ['info', 'Conectando'],
        standby: ['idle', 'Em espera'], paused: ['warn', 'Pausado'], error: ['err', 'Erro'], disconnected: ['idle', 'Offline'],
    };

    function applyCompactMode(compact) {
        const on = Boolean(compact);
        document.body.classList.toggle('mh-compact', on);
        const btn = $('mhCompact');
        if (btn) btn.setAttribute('aria-pressed', String(on));
        try { localStorage.setItem('nexo.miniHudCompact', on ? '1' : '0'); } catch { /* ignore */ }
    }
    try {
        applyCompactMode(localStorage.getItem('nexo.miniHudCompact') === '1');
    } catch { /* ignore */ }

    let tickSeq = 0;
    async function tick() {
        let snaps = {};
        if (document.visibilityState === 'hidden') return; // só janela realmente escondida (jsdom e prerender seguem desenhando)
        const seq = ++tickSeq;
        // maxAgeMs reaproveita o snapshot que o Hub já montou neste intervalo em vez de forçar outro completo
        try { snaps = await window.pokeHub.getAllSnapshots({ maxAgeMs: 2000 }); } catch { return; }
        if (seq !== tickSeq || !snaps || typeof snaps !== 'object') return;
        const rows = [];
        let totalXp = 0;
        let totalGold = 0;
        let activeCount = 0;
        let totalShinies = 0;
        for (const acc of readAccountOrder()) {
            const s = snaps[acc];
            if (!s) continue;
            const hasSession = Boolean(s.session) || s.status === 'connected' || s.status === 'bridge';
            if (!hasSession) continue;
            const [baseCls, label] = STATE[s.status] || STATE.disconnected;
            const warns = Array.isArray(s.modeWarnings) ? s.modeWarnings : [];
            const hasDanger = warns.some((w) => w?.severity === 'danger');
            const cls = hasDanger ? 'err' : (warns.length > 0 && baseCls === 'ok' ? 'warn' : baseCls);
            const nick = s.trainer?.nick && s.trainer.nick !== '-' ? s.trainer.nick : (s.session?.nick || `Conta ${acc}`);
            const huntName = s.trainer?.huntName && s.trainer.huntName !== '-' ? s.trainer.huntName : '';
            const m = normMetrics(s.stats);
            const running = s.status === 'connected' || s.status === 'bridge';
            totalShinies += m.shiniesCaptured;
            if (running) {
                activeCount += 1;
                totalXp += m.xpPerHour;
                totalGold += m.netGoldPerHour;
            }
            const poke = s.activePokemon;
            const rawHp = Number(poke?.hpPercent);
            const hp = poke && Number.isFinite(rawHp) ? Math.max(0, Math.min(100, rawHp)) : 0;
            const hpCls = hp > 50 ? 'ok' : hp > 20 ? 'mid' : 'low';
            const gold = m.netGoldPerHour;
            const dex = resolveDex(poke);
            const spUrl = SPRITE(poke);
            const inTower = Boolean(s.trainer?.inTower || s.gameIntel?.tower?.inTower);
            const modeHint = inTower
                ? `Torre A${Number(s.gameIntel?.tower?.floor || 1)}`
                : (s.trainer?.noCentro ? 'No Centro' : '');
            const warnTitles = warns.map((w) => w?.title).filter(Boolean).join('\n');
            const tipParts = [
                `Conta ${acc} · ${nick}: ${label}`,
                modeHint,
                huntName ? `Hunt: ${huntName}` : '',
                warnTitles,
            ].filter(Boolean);
            const actBtn = s.status === 'bridge'
                ? `<button type="button" class="mh-act" data-mh-act="focus" data-acc="${acc}" title="Mostrar jogo no Hub" aria-label="Mostrar Conta ${acc} no Hub">↗</button>`
                : `<button type="button" class="mh-act" data-mh-act="${running ? 'pause' : 'start'}" data-acc="${acc}" title="${running ? 'Pausar automação' : 'Retomar automação'}" aria-label="${running ? 'Pausar' : 'Retomar'} Conta ${acc}">${running ? 'Ⅱ' : '▶'}</button>`;
            const accColor = window.nexoIcons?.accountIdentity?.(acc) || window.nexoIcons?.accountAccent?.(acc) || 'azul';
            const metricsHtml = running
                ? `<span class="mh-val" title="XP por hora">${fmt(m.xpPerHour)}</span>
                <span class="mh-val mh-gold ${gold < 0 ? 'neg' : ''}" title="Lucro por hora">${fmtSigned(gold)}</span>
                <span class="mh-val shiny" title="Shinies capturados">${m.shiniesCaptured ? `★${m.shiniesCaptured}` : ''}</span>`
                : `<span class="mh-status-pill ${cls}" title="${esc(label)}">${esc(label)}</span>`;
            rows.push(`<li class="mh-row ${cls}${running ? '' : ' is-idle'}" data-acc="${acc}" data-acc-color="${esc(accColor)}" title="${esc(tipParts.join('\n'))}">
                <button type="button" class="mh-focus-btn" data-mh-focus="${acc}" aria-label="Mostrar Conta ${acc} no Hub">
                    <span class="mh-num" data-acc-color="${esc(accColor)}">${acc}</span>
                    ${poke && spUrl ? `<img class="mh-sprite" alt="" src="${esc(spUrl)}" data-sprite-dex="${dex}" data-sprite-shiny="${poke.shiny ? '1' : '0'}" />` : '<span class="mh-sprite"></span>'}
                    <span class="mh-main"><span class="mh-nick-row"><span class="mh-nick">${esc(nick)}</span>${warns.length > 0 ? `<span class="mh-warn${hasDanger ? ' danger' : ''}" title="${esc(warnTitles || 'Avisos da conta')}">!</span>` : ''}</span>
                      <span class="mh-hp"><i class="${hpCls}" style="width:${hp}%"></i></span></span>
                </button>
                ${metricsHtml}
                ${actBtn}
            </li>`);
        }
        const html = rows.join('') || '<li class="mh-empty">Nenhuma conta conectada. Abra o Hub para conectar.</li>';
        const list = $('mhList');
        if (!list) return;
        if (list.dataset.sig !== html) {
            // Reescrever a lista derruba o foco do teclado: guarda o botão em foco da conta e devolve depois.
            const focused = document.activeElement;
            const focusRow = focused && list.contains(focused) ? focused.closest('.mh-row') : null;
            const focusSel = focused?.closest?.('[data-mh-act]')
                ? '[data-mh-act]'
                : (focused?.closest?.('.mh-focus-btn') ? '.mh-focus-btn' : '');
            list.dataset.sig = html;
            list.innerHTML = html;
            if (focusRow && focusSel) {
                const next = list.querySelector('.mh-row[data-acc="' + focusRow.dataset.acc + '"]');
                const target = next?.querySelector(focusSel);
                target?.focus({ preventScroll: true });
            }
        }
        const total = $('mhTotal');
        const totalText = activeCount > 0
            ? `${fmt(totalXp)} XP/h · ${fmtSigned(totalGold)} ouro/h${totalShinies > 0 ? ` · ★${totalShinies}` : ''}`
            : '';
        if (total.textContent !== totalText) {
            total.textContent = totalText;
            total.title = totalText && `Soma de ${activeCount === 1 ? '1 conta' : `${activeCount} contas`}: ${totalText}`;
        }
    }

    $('mhList').addEventListener('error', (ev) => {
        const img = ev.target;
        if (!img || img.tagName !== 'IMG' || !img.dataset.spriteDex) return;
        const dex = Number(img.dataset.spriteDex);
        const shiny = img.dataset.spriteShiny === '1';
        const urls = spriteUrls(dex, shiny);
        const nextIdx = Number(img.dataset.spriteStep || 0) + 1;
        if (nextIdx < urls.length) {
            img.dataset.spriteStep = String(nextIdx);
            img.src = urls[nextIdx];
        } else {
            img.hidden = true;
        }
    }, true);

    $('mhList').addEventListener('click', async (ev) => {
        const actBtn = ev.target.closest('[data-mh-act]');
        if (actBtn) {
            ev.stopPropagation();
            const acc = Number(actBtn.dataset.acc);
            const act = actBtn.dataset.mhAct;
            if (act === 'focus') {
                void window.pokeHub.showMain(acc);
            } else {
                try {
                    await window.pokeHub.action(acc, act);
                    void tick();
                } catch { /* ignore */ }
            }
            return;
        }
        const focusBtn = ev.target.closest('.mh-focus-btn');
        if (focusBtn) {
            ev.stopPropagation();
            const row = focusBtn.closest('.mh-row');
            const acc = Number(focusBtn.dataset.mhFocus || row?.dataset.acc);
            if (acc) void window.pokeHub.showMain(acc);
            return;
        }
        const row = ev.target.closest('.mh-row');
        if (row) void window.pokeHub.showMain(Number(row.dataset.acc));
    });
    // Teclado: o botão interno .mh-focus-btn recebe foco e aciona a visualização da conta no Hub.
    $('mhList').addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
        const focusBtn = ev.target.closest?.('.mh-focus-btn');
        if (!focusBtn) return;
        ev.preventDefault();
        const row = focusBtn.closest('.mh-row');
        const acc = Number(focusBtn.dataset.mhFocus || row?.dataset.acc);
        if (acc) void window.pokeHub.showMain(acc);
    });
    $('mhCompact')?.addEventListener('click', () => {
        applyCompactMode(!document.body.classList.contains('mh-compact'));
    });
    $('mhOpen').addEventListener('click', () => void window.pokeHub?.showMain?.());
    $('mhClose').addEventListener('click', () => void window.pokeHub?.closeMiniHud?.());
    window.addEventListener('nexo:accent-change', () => void tick());
    window.addEventListener('storage', (ev) => {
        if (ev.key === 'nexo.gridState' || ev.key === 'nexo.gridLayout') void tick();
    });
    void tick();
    const tickTimer = setInterval(tick, 2000);
    window.addEventListener('beforeunload', () => clearInterval(tickTimer));
})();
