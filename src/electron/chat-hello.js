// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Salve nas lives: um texto só para Twitch e Kick. O Nexo copia o texto e abre os chats um por vez; quem cola
// e envia é a pessoa. Nada aqui escreve no chat: o lembrete de 4 horas só avisa.
(function (root) {
    const KEY = 'nexo.chatHello';
    const EVERY_MS = 4 * 3_600_000;
    const SLACK_MS = 5 * 60_000;
    const MAX_TEXT = 500; // limite de mensagem da Twitch e da Kick

    const channelKey = (ch) => `${ch.platform}:${ch.channel}`;
    const channelUrl = (ch) => (ch.platform === 'twitch' ? 'https://www.twitch.tv/' : 'https://kick.com/') + ch.channel;

    /** Lives ao vivo das plataformas em que a conta está conectada. */
    function liveChannels(lv) {
        const list = Array.isArray(lv?.channels) ? lv.channels : [];
        return list.filter((ch) => ch?.live === true && ch.channel
            && (ch.platform === 'twitch' ? lv.hasTwitchToken : lv.hasKickToken) !== false);
    }

    /** Quem ainda não recebeu nas últimas 4 h; se todos já receberam, a volta começa de novo. */
    function pendingChannels(lv, sent, now) {
        const live = liveChannels(lv);
        const left = live.filter((ch) => {
            const at = Number(sent?.[channelKey(ch)]) || 0;
            return at > now || now - at >= EVERY_MS - SLACK_MS;
        });
        return left.length ? left : live;
    }

    /** O lembrete só existe depois de um salve enviado à mão (é ele que grava o nextAt). */
    function isDue(state, acc, now) {
        const next = Number(state?.nextAt?.[acc]) || 0;
        if (state?.remind !== true || !String(state?.text || '').trim() || !next) return false;
        // Relógio do PC que voltou no tempo não pode calar o lembrete
        return next <= now || next - now > EVERY_MS;
    }

    const hasSent = (state) => Object.values(state?.nextAt || {}).some((at) => Number(at) > 0);

    function markSent(state, acc, key, now) {
        const recent = Object.fromEntries(Object.entries(state.sent?.[acc] || {}).filter(([, at]) => now - at < EVERY_MS));
        return {
            ...state,
            sent: { ...state.sent, [acc]: { ...recent, [key]: now } },
            nextAt: { ...state.nextAt, [acc]: now + EVERY_MS },
        };
    }

    function read() {
        try {
            const raw = JSON.parse(localStorage.getItem(KEY));
            return raw && typeof raw === 'object' ? raw : {};
        } catch { return {}; }
    }

    /**
     * @param {object} deps
     * @param {() => number} deps.account Conta aberta na tela.
     * @param {(acc: number) => object} deps.lives Lives da conta.
     * @param {(url: string, acc: number) => Promise<boolean>} deps.openChat Abre o chat oficial da live.
     * @param {((accounts: number[]) => void)|null} deps.remind Aviso do lembrete; null em janela destacada.
     */
    function start(deps) {
        const $ = (id) => document.getElementById(id);
        const ui = { text: $('helloText'), go: $('btnHelloGo'), skip: $('btnHelloSkip'), stop: $('btnHelloStop'), remind: $('cHelloRemind'), note: $('helloNote'), next: $('helloNext') };
        if (!ui.text || !ui.go) return;
        let state = read();
        let busy = false;
        const runs = new Map(); // conta -> volta em andamento
        const done = new Map(); // conta -> quantos salves na volta que terminou
        const due = new Set();

        const save = (next) => {
            state = next;
            try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
        };
        const text = () => ui.text.value.trim();
        const put = (el, value) => { if (el && el.textContent !== value) el.textContent = value; };

        function note(acc, run) {
            if (run) {
                const where = `Chat ${run.index + 1} de ${run.queue.length}: ${run.current.channel} (${run.current.platform === 'twitch' ? 'Twitch' : 'Kick'}).`;
                if (!run.opened) return `${where} O chat não abriu.`;
                return run.copied ? `${where} Cole com Ctrl+V e envie.` : `${where} Copie o texto da caixa e envie.`;
            }
            if (!text()) return 'Escreva o salve para começar.';
            if (due.has(acc)) return 'Hora do salve. O texto já está pronto na caixa.';
            if (done.has(acc)) return done.get(acc) === 1 ? 'Pronto: salve enviado em 1 live.' : `Pronto: salve enviado em ${done.get(acc)} lives.`;
            const n = pendingChannels(deps.lives(acc), state.sent?.[acc], Date.now()).length;
            if (!n) return 'Nenhuma live ao vivo agora.';
            return n === 1 ? '1 live ao vivo para mandar salve.' : `${n} lives ao vivo para mandar salve.`;
        }

        function render() {
            const acc = deps.account();
            const run = runs.get(acc);
            const last = run && run.index + 1 >= run.queue.length;
            put(ui.go, !run ? 'Copiar e abrir o primeiro chat' : !run.opened ? 'Abrir de novo' : last ? 'Enviei, terminar' : 'Enviei, abrir o próximo');
            ui.go.disabled = busy || !text() || (!run && !liveChannels(deps.lives(acc)).length);
            ui.skip.hidden = ui.stop.hidden = !run;
            ui.skip.disabled = ui.stop.disabled = busy;
            put(ui.note, note(acc, run));
            const unlocked = hasSent(state);
            ui.remind.disabled = !unlocked;
            ui.remind.checked = unlocked && state.remind === true;
            const next = Number(state.nextAt?.[acc]) || 0;
            put(ui.next, !unlocked ? 'O lembrete libera depois do primeiro salve enviado.'
                : ui.remind.checked && next > Date.now() ? `Próximo lembrete às ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '');
        }

        async function open(acc, run) {
            busy = true;
            render();
            // O foco sai do Hub quando o navegador abre, então a cópia vem antes
            try { await navigator.clipboard.writeText(text()); run.copied = true; } catch { run.copied = false; }
            try { run.opened = await deps.openChat(channelUrl(run.current), acc) === true; } catch { run.opened = false; }
            busy = false;
            render();
        }

        function advance(acc, run) {
            const live = new Set(liveChannels(deps.lives(acc)).map(channelKey));
            do run.index += 1; while (run.index < run.queue.length && !live.has(channelKey(run.queue[run.index])));
            if (run.index >= run.queue.length) return finish(acc, run);
            run.current = run.queue[run.index];
            return open(acc, run);
        }

        function finish(acc, run) {
            runs.delete(acc);
            if (run.sent) done.set(acc, run.sent);
            render();
        }

        ui.text.maxLength = MAX_TEXT;
        ui.text.value = String(state.text || '').slice(0, MAX_TEXT);
        ui.text.addEventListener('input', () => { save({ ...state, text: ui.text.value }); render(); });
        ui.go.addEventListener('click', () => {
            const acc = deps.account();
            if (busy || !text()) return;
            let run = runs.get(acc);
            if (!run) {
                const queue = pendingChannels(deps.lives(acc), state.sent?.[acc], Date.now());
                if (!queue.length) return;
                run = { queue, index: 0, current: queue[0], sent: 0, opened: false, copied: false };
                runs.set(acc, run);
                done.delete(acc);
                due.delete(acc);
                void open(acc, run);
            } else if (!run.opened) {
                void open(acc, run);
            } else {
                run.sent += 1;
                save(markSent(state, acc, channelKey(run.current), Date.now()));
                void advance(acc, run);
            }
        });
        ui.skip.addEventListener('click', () => {
            const acc = deps.account();
            const run = runs.get(acc);
            if (run && !busy) void advance(acc, run);
        });
        ui.stop.addEventListener('click', () => {
            const acc = deps.account();
            const run = runs.get(acc);
            if (run && !busy) finish(acc, run);
        });
        ui.remind.addEventListener('change', () => {
            const now = Date.now();
            const nextAt = { ...state.nextAt };
            // Religar depois de muito tempo conta 4 h a partir de agora, sem avisar na hora
            for (const acc of Object.keys(nextAt)) if (nextAt[acc] <= now) nextAt[acc] = now + EVERY_MS;
            save({ ...state, remind: ui.remind.checked, nextAt });
            render();
        });

        function check() {
            const now = Date.now();
            // Sem live ao vivo o lembrete espera a próxima abrir
            const hit = Object.keys(state.nextAt || {}).map(Number)
                .filter((acc) => !runs.has(acc) && isDue(state, acc, now) && liveChannels(deps.lives(acc)).length);
            if (hit.length) {
                const nextAt = { ...state.nextAt };
                for (const acc of hit) {
                    nextAt[acc] = now + EVERY_MS;
                    due.add(acc);
                    done.delete(acc);
                }
                save({ ...state, nextAt });
                deps.remind(hit);
            }
            render();
        }
        if (deps.remind) setInterval(check, 60_000);
        api.render = render;
        render();
    }

    const api = { liveChannels, pendingChannels, isDue, hasSent, markSent, channelKey, channelUrl, start, render: () => {}, EVERY_MS };
    if (typeof window !== 'undefined') window.nexoHello = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else if (root) root.nexoHello = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
