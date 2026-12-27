// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
const { ipcRenderer, webFrame } = require('electron');

const MAIN_WORLD_HOOK = `(() => {
    if (window.__pbHubHooked) return;
    window.__pbHubHooked = true;

    const NativeWS = window.WebSocket;
    const isPokeWsUrl = (u) => {
        try {
            return /pokeidle\\.io/i.test(String(u || ''));
        } catch {
            return false;
        }
    };

    window.__pbNeedCampoFeed = true;

    const PB_WS_TYPES = new Set([
        'pong',
        'diaSazonal',
        'garantiaLure',
        'bestiarioDegrau',
        'ginasio',
        'raid',
        'showdown',
        'campeonato',
        'raid.info',
        'raid.fichas',
        'treino',
        'treino.resultado',
        'wiki.economia',
        'guild.bossRaid',
        'guild',
        'csv',
        'csv.dados',
        'csv.pronto',
        'pokemon.evoluir',
        'pokemon.mega',
        'tm.aplicar',
        'pokemon.refinar',
        'pokemon.reduzirNivel',
        'ranking.ficha',
        'shiny.captura',
        'drop.raro',
        'topCatch',
        'ranking',
        'torre',
        'votoCreditado',
        'sessao.renovada',
        'welcome',
        'estado',
        'campo.init',
        'campo',
        'batalha',
        'pvp',
        'market',
        'erro',
        'leilao',
        'leilao.lote',
        'mktSorteio',
    ]);

    const origSend = NativeWS.prototype.send;
    const bindSocket = (sock) => {
        try {
            if (!sock || sock.__pbBound || !isPokeWsUrl(sock.url)) return;
            sock.__pbBound = true;
            window.__pbGameWs = sock;
            sock.addEventListener('message', (ev) => {
                try {
                    if (typeof ev.data !== 'string' || !ev.data.startsWith('{')) return;
                    const head = ev.data.length > 256 ? ev.data.slice(0, 256) : ev.data;
                    const typeMatch = head.match(/"t"\\s*:\\s*"([^"]+)"/) || (ev.data.length > 256 ? ev.data.match(/"t"\\s*:\\s*"([^"]+)"/) : null);
                    if (typeMatch && PB_WS_TYPES.has(typeMatch[1])) {
                        window.postMessage({ __pbHub: 'ws-frame', data: ev.data }, '*');
                    }
                    if (ev.data.includes('"mktSorteio"') && ev.data.includes('"fim"')) {
                        try {
                            const parsed = JSON.parse(ev.data);
                            const hasEnd = (o) => o && (o.t === 'mktSorteio' || o.k === 'mktSorteio') && o.fase === 'fim';
                            if (hasEnd(parsed) || (Array.isArray(parsed?.eventos) && parsed.eventos.some(hasEnd))) {
                                scheduleCloseMarketLottery();
                            }
                        } catch {}
                    }
                } catch {}
            });
            if (!window.__pbGameAutomations && window.__pbNeedCampoFeed !== false && sock.readyState === 1) {
                try {
                    origSend.call(sock, JSON.stringify({ t: 'cliente.economia', ativo: false }));
                } catch {}
            }
        } catch {}
    };

    NativeWS.prototype.send = function (data) {
        bindSocket(this);
        try {
            if (
                !window.__pbGameAutomations &&
                window.__pbNeedCampoFeed !== false &&
                isPokeWsUrl(this?.url) &&
                typeof data === 'string' &&
                data.includes('"cliente.economia"') &&
                data.includes('true')
            ) {
                const parsed = JSON.parse(data);
                if (parsed && parsed.t === 'cliente.economia' && parsed.ativo === true) {
                    // Mantem o Modo Economia visual do jogo (canvas desligado / 0% GPU),
                    // mas preserva o feed leve de caidos no servidor para o Auto-Catch lancar Pokebolas.
                    if (!this.__pbEcoNotified) {
                        this.__pbEcoNotified = true;
                        window.postMessage({ __pbHub: 'game-eco-preserved' }, '*');
                    }
                    return origSend.call(this, JSON.stringify({ t: 'cliente.economia', ativo: false }));
                }
            }
        } catch {}
        return origSend.apply(this, arguments);
    };

    window.__pbSetNeedCampoFeed = (need) => {
        const next = Boolean(need);
        const prev = window.__pbNeedCampoFeed !== false;
        window.__pbNeedCampoFeed = next;
        if (next && !prev && !window.__pbGameAutomations && window.__pbGameWs && window.__pbGameWs.readyState === 1) {
            try {
                origSend.call(window.__pbGameWs, JSON.stringify({ t: 'cliente.economia', ativo: false }));
            } catch {}
        }
    };

    window.__pbHideMarketLottery = true;
    const applyHideMarketLottery = () => {
        try {
            const hide = !window.__pbGameAutomations && window.__pbHideMarketLottery !== false;
            let style = document.getElementById('pb-hide-smk-style');
            if (hide) {
                if (!style) {
                    const parent = document.head || document.documentElement;
                    if (!parent) return;
                    style = document.createElement('style');
                    style.id = 'pb-hide-smk-style';
                    style.textContent = '#smk, .smk, .smk-janela { display: none !important; visibility: hidden !important; pointer-events: none !important; }';
                    parent.appendChild(style);
                }
            } else if (style) {
                style.remove();
            }
        } catch {}
    };
    window.__pbSetHideMarketLottery = (hide) => {
        window.__pbHideMarketLottery = Boolean(hide);
        applyHideMarketLottery();
    };
    applyHideMarketLottery();

    // Conta usando as automações do próprio jogo: o Nexo só lê, não envia, não altera nem clica em nada.
    window.__pbSetGameAutomations = (on) => {
        const prev = Boolean(window.__pbGameAutomations);
        window.__pbGameAutomations = Boolean(on);
        if (prev === window.__pbGameAutomations) return;
        applyHideMarketLottery();
        if (prev && window.__pbNeedCampoFeed !== false && window.__pbGameWs && window.__pbGameWs.readyState === 1) {
            try {
                origSend.call(window.__pbGameWs, JSON.stringify({ t: 'cliente.economia', ativo: false }));
            } catch {}
        }
    };

    let smkCloseTimer = null;
    const closeMarketLotteryWindow = () => {
        if (window.__pbGameAutomations) return;
        try {
            const nodes = document.querySelectorAll('#smk, .smk, .smk-janela');
            for (const root of nodes) {
                const closeBtn = root.querySelector('button, .fechar, .close, [data-close], [aria-label*="fechar" i]');
                if (closeBtn && typeof closeBtn.click === 'function') {
                    closeBtn.click();
                } else {
                    root.style.display = 'none';
                }
            }
        } catch {}
    };
    const scheduleCloseMarketLottery = () => {
        if (smkCloseTimer) clearTimeout(smkCloseTimer);
        smkCloseTimer = setTimeout(() => {
            smkCloseTimer = null;
            closeMarketLotteryWindow();
        }, 1200);
    };

    window.__pbGameVolume = 1;
    const pbTrackedMedia = new Set();
    const pbTrackedGains = new Set();
    const wrapRef = (obj) => (typeof WeakRef === 'function' ? new WeakRef(obj) : { deref: () => obj });
    const clampVol = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
    };
    const mediaVolDesc = typeof HTMLMediaElement !== 'undefined'
        ? Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')
        : null;
    const trackMediaEl = (el) => {
        if (!el || el.__pbVolTracked) return;
        el.__pbVolTracked = true;
        if (pbTrackedMedia.size > 64) {
            for (const ref of pbTrackedMedia) {
                if (!ref.deref()) pbTrackedMedia.delete(ref);
            }
        }
        pbTrackedMedia.add(wrapRef(el));
    };
    const applyElGameVolume = (el) => {
        if (!el || !mediaVolDesc?.set) return;
        const raw = Number.isFinite(el.__pbRawVol) ? el.__pbRawVol : clampVol(mediaVolDesc.get ? mediaVolDesc.get.call(el) : 1);
        el.__pbRawVol = raw;
        try {
            mediaVolDesc.set.call(el, clampVol(raw * window.__pbGameVolume));
        } catch {}
    };
    if (mediaVolDesc?.get && mediaVolDesc?.set && mediaVolDesc.configurable !== false) {
        try {
            Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
                configurable: true,
                enumerable: true,
                get() {
                    return Number.isFinite(this.__pbRawVol) ? this.__pbRawVol : mediaVolDesc.get.call(this);
                },
                set(v) {
                    const raw = clampVol(v);
                    this.__pbRawVol = raw;
                    trackMediaEl(this);
                    mediaVolDesc.set.call(this, clampVol(raw * window.__pbGameVolume));
                },
            });
        } catch {}
    }
    if (typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.play === 'function') {
        const origMediaPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            trackMediaEl(this);
            applyElGameVolume(this);
            return origMediaPlay.apply(this, arguments);
        };
    }
    if (typeof AudioNode !== 'undefined' && typeof AudioNode.prototype.connect === 'function') {
        const origConnect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (dest) {
            try {
                const ctx = this?.context;
                if (ctx && dest && dest === ctx.destination && this !== ctx.__pbMasterGain && typeof ctx.createGain === 'function') {
                    if (!ctx.__pbMasterGain) {
                        const g = ctx.createGain();
                        g.gain.value = window.__pbGameVolume;
                        origConnect.call(g, ctx.destination);
                        ctx.__pbMasterGain = g;
                        if (pbTrackedGains.size > 64) {
                            for (const ref of pbTrackedGains) {
                                if (!ref.deref()) pbTrackedGains.delete(ref);
                            }
                        }
                        pbTrackedGains.add(wrapRef(g));
                    }
                    const nextArgs = Array.prototype.slice.call(arguments);
                    nextArgs[0] = ctx.__pbMasterGain;
                    return origConnect.apply(this, nextArgs);
                }
            } catch {}
            return origConnect.apply(this, arguments);
        };
    }
    window.__pbSetGameVolume = (vol) => {
        window.__pbGameVolume = clampVol(vol);
        for (const ref of [...pbTrackedMedia]) {
            const el = ref.deref();
            if (!el) pbTrackedMedia.delete(ref);
            else applyElGameVolume(el);
        }
        try {
            document.querySelectorAll('audio, video').forEach((el) => {
                trackMediaEl(el);
                applyElGameVolume(el);
            });
        } catch {}
        for (const ref of [...pbTrackedGains]) {
            const g = ref.deref();
            if (!g) pbTrackedGains.delete(ref);
            else {
                try { g.gain.value = window.__pbGameVolume; } catch {}
            }
        }
        return window.__pbGameVolume;
    };
    if (typeof document !== 'undefined' && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyHideMarketLottery, { once: true });
    }

    if (typeof NativeWS === 'function') {
        try {
            window.WebSocket = new Proxy(NativeWS, {
                construct(target, args, newTarget) {
                    const ws = Reflect.construct(target, args, newTarget);
                    if (isPokeWsUrl(args[0])) bindSocket(ws);
                    return ws;
                },
            });
        } catch {}
    }

    window.__pbHubSend = (rawJson) => {
        if (window.__pbGameAutomations) return false;
        try {
            const ws = window.__pbGameWs;
            if (!ws || ws.readyState !== 1) return false;
            ws.send(String(rawJson));
            return true;
        } catch {
            return false;
        }
    };

    window.__pbHubReadHunt = async (metric) => {
        if (window.__pbGameAutomations) return null;
        try {
            const guide = globalThis.__pokeidleHunt;
            const calc = guide?.calculo;
            if (!guide?.engine?.analisar || !guide.carregarJogo || !calc?.pronto?.()) return null;
            const pokemon = calc.pkAtivo();
            const game = await guide.carregarJogo();
            if (!pokemon?.id || calc.pkAtivo()?.id !== pokemon.id) return null;
            const opts = calc.opcoes();
            const result = guide.engine.analisar(pokemon, calc.contexto(game, pokemon), {
                ...opts,
                ordem: metric || 'xp',
                soLiberadas: true,
            });
            const eligible = (result?.linhas || []).filter((row) => row.liberada && !row.inviavel);
            const regional = opts.regiao && eligible.filter((row) => row.regiao === opts.regiao);
            const pool = regional?.length ? regional : eligible;
            const isSafe = (row) => !row.umHit && !(Number(row.mortesH || 0) >= 0.5);
            const best = pool.find(isSafe) || pool[0];
            if (!best?.slug) return null;
            const value = { xp: best.xpPokemonH, ouro: best.ouroH, shiny: best.shinyH }[metric || 'xp'];
            if (!Number.isFinite(value) || value <= 0) return null;
            const ranked = pool
                .filter((row) => row?.slug)
                .map((row) => ({
                    slug: String(row.slug),
                    name: String(row.nome || row.slug),
                    level: Number(row.nivel || 0),
                    region: String(row.regiao || ''),
                    value: Number({ xp: row.xpPokemonH, ouro: row.ouroH, shiny: row.shinyH }[metric || 'xp'] || 0),
                    xpH: Number(row.xpPokemonH || 0),
                    goldH: Number(row.ouroH || 0),
                    shinyH: Number(row.shinyH || 0),
                    unsafe: Boolean(row.umHit || Number(row.mortesH || 0) >= 0.5),
                }));
            return {
                slug: best.slug,
                name: best.nome,
                pokemonId: pokemon.id,
                pokemonLevel: pokemon.level,
                level: best.nivel,
                region: best.regiao,
                value,
                unsafe: Boolean(best.umHit || Number(best.mortesH || 0) >= 0.5),
                extensionOptions: {
                    signature: JSON.stringify(Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))),
                    selectedRegion: typeof opts.regiao === 'string' ? opts.regiao : '',
                    appliedRegion: regional?.length ? opts.regiao : '',
                },
                ranked,
            };
        } catch {
            return null;
        }
    };

    const clearGameStoragePrefixes = (prefixes) => {
        const removed = [];
        try {
            if (!/pokeidle\\.io/i.test(location.hostname || '')) return removed;
            const toDel = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k) continue;
                if (prefixes.some((p) => k.startsWith(p))) toDel.push(k);
            }
            for (const k of toDel) {
                localStorage.removeItem(k);
                removed.push(k);
            }
        } catch {}
        return removed;
    };

    window.__pbHubClearGameStorageOnly = () => {
        if (window.__pbGameAutomations) return { ok: false, removed: [] };
        const removed = clearGameStoragePrefixes(['sessao-hunt:', 'capturas-hist:']);
        return { ok: true, removed };
    };

    window.__pbHubResetGameSession = () => {
        try {
            if (window.__pbGameAutomations) return { ok: false, sessionReset: false, capturesReset: false, storageCleared: [] };
            if (!/pokeidle\\.io/i.test(location.hostname || '')) {
                return { ok: false, sessionReset: false, capturesReset: false, storageCleared: [] };
            }
            let sessionReset = false;
            let capturesReset = false;

            const sessPanel = document.getElementById('sessao-painel');
            const sessBtn = document.getElementById('cena-sessao');
            let openedSess = false;
            if (sessBtn && !sessBtn.classList.contains('hidden')) {
                if (!document.getElementById('sessao-reset') || sessPanel?.classList.contains('hidden')) {
                    sessBtn.click();
                    openedSess = true;
                }
            }
            const sessReset = document.getElementById('sessao-reset');
            if (sessReset && !sessReset.disabled) {
                sessReset.click();
                sessionReset = true;
            }
            if (openedSess && sessBtn && !sessPanel?.classList.contains('hidden')) {
                sessBtn.click();
            }

            const confirmEl = document.getElementById('confirmar');
            const confirmWasOpen = Boolean(confirmEl && !confirmEl.classList.contains('hidden'));
            const capPanel = document.getElementById('capturas-painel');
            const capBtn = document.getElementById('cena-capturas');
            let openedCap = false;
            if (capBtn && !capBtn.classList.contains('hidden')) {
                if (!document.getElementById('capturas-reset') || capPanel?.classList.contains('hidden')) {
                    capBtn.click();
                    openedCap = true;
                }
            }
            const capReset = document.getElementById('capturas-reset');
            if (capReset && !capReset.disabled && !confirmWasOpen) {
                capReset.click();
                const confirmSim = document.getElementById('confirmar-sim');
                if (confirmEl && !confirmEl.classList.contains('hidden') && confirmSim && !confirmSim.disabled) {
                    confirmSim.click();
                    capturesReset = true;
                }
            }
            if (openedCap && capBtn && !capPanel?.classList.contains('hidden')) {
                capBtn.click();
            }

            const fallbackPrefixes = [];
            if (!sessionReset) fallbackPrefixes.push('sessao-hunt:');
            if (!capturesReset) fallbackPrefixes.push('capturas-hist:');
            const storageCleared = fallbackPrefixes.length ? clearGameStoragePrefixes(fallbackPrefixes) : [];
            return { ok: true, sessionReset, capturesReset, storageCleared };
        } catch {
            return { ok: false, sessionReset: false, capturesReset: false, storageCleared: [] };
        }
    };

    let lastSessionSig = '';
    const checkSession = () => {
        try {
            if (!/pokeidle\\.io/i.test(location.hostname || '')) return;
            const raw = localStorage.getItem('sessao');
            if (!raw) return;
            const dispositivo = localStorage.getItem('id-dispositivo') || '';
            const sig = raw + '|' + dispositivo;
            if (sig === lastSessionSig) return;
            lastSessionSig = sig;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.nick && parsed.token) {
                const targetOrigin = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : '*';
                window.postMessage({
                    __pbHub: 'session',
                    session: {
                        nick: parsed.nick,
                        token: parsed.token,
                        provedor: parsed.provedor || null,
                        dispositivo: dispositivo || null,
                    },
                }, targetOrigin);
            }
        } catch {}
    };
    if (typeof location !== 'undefined' && /pokeidle\\.io/i.test(location.hostname || '')) {
        setInterval(checkSession, 2500);
        setTimeout(checkSession, 800);
    }

    // Limite de quadros do jogo. A cena redesenha um canvas inteiro a cada requestAnimationFrame, ou seja,
    // na taxa do monitor (164 por segundo num de 164 Hz). Todos os pedidos caem numa fila única, solta no
    // máximo __pbFpsCap vezes por segundo; escondido, a fila anda por setTimeout a cerca de 5 por segundo.
    const nativeRAF = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : null;
    const HIDDEN_FRAME_MS = 180;
    window.__pbThrottleHidden = false;
    window.__pbFpsCap = 60;
    let nextRafId = 1;
    let rafQueue = new Map();
    let rafRunning = null;
    let rafPumpArmed = false;
    let rafPumpTurn = 0;
    let nextFrameAt = 0;
    const flushRafQueue = (now) => {
        const batch = rafQueue;
        rafQueue = new Map();
        rafRunning = batch;
        for (const [id, cb] of batch) {
            batch.delete(id);
            try {
                cb(now);
            } catch (err) {
                // Um quadro com erro não derruba os outros da fila, mas o erro continua visível no console
                setTimeout(() => { throw err; }, 0);
            }
        }
        rafRunning = null;
    };
    const armRafPump = () => {
        if (rafPumpArmed) return;
        rafPumpArmed = true;
        const turn = ++rafPumpTurn;
        if (window.__pbThrottleHidden) {
            setTimeout(() => {
                if (turn !== rafPumpTurn) return;
                rafPumpArmed = false;
                flushRafQueue(performance.now());
                if (rafQueue.size) armRafPump();
            }, HIDDEN_FRAME_MS);
            return;
        }
        nativeRAF((now) => {
            if (turn !== rafPumpTurn) return;
            rafPumpArmed = false;
            const cap = window.__pbFpsCap;
            const step = cap > 0 ? 1000 / cap : 0;
            // 1 ms de folga: num monitor de 60 Hz o quadro pode chegar um pouco antes da hora
            if (!step || now >= nextFrameAt - 1) {
                nextFrameAt = now - nextFrameAt > step ? now + step : nextFrameAt + step;
                flushRafQueue(now);
            }
            if (rafQueue.size) armRafPump();
        });
    };
    // Mudou de escondido para visível (ou o contrário): o quadro já agendado passa para o ritmo novo
    const rearmRafPump = () => {
        rafPumpArmed = false;
        rafPumpTurn += 1;
        if (rafQueue.size) armRafPump();
    };
    if (nativeRAF) {
        window.requestAnimationFrame = (cb) => {
            if (typeof cb !== 'function') return nativeRAF(cb);
            const id = nextRafId++;
            rafQueue.set(id, cb);
            armRafPump();
            return id;
        };
        window.cancelAnimationFrame = (id) => {
            rafQueue.delete(id);
            rafRunning?.delete(id);
        };
    }

    // Animações CSS contínuas do jogo (há centenas): sozinhas rodam na taxa do monitor e custam mais que a
    // cena, inclusive com o Hub na bandeja (a página não fica "hidden", porque os motores dependem dos
    // timers dela). Aqui elas ficam pausadas e andam em passos, 12 por segundo; escondido, não andam. As que
    // têm fim ficam de fora: o jogo espera o animationend delas para tirar elementos da tela.
    const LIGHT_ANIM_STEP_MS = 1000 / 12;
    const LIGHT_ANIM_ADOPT_MS = 1500;
    const lightAnimations = new Set();
    // Brilho desligado (padrão): a animação é cancelada, porque mesmo parada ela segura uma camada na placa de
    // vídeo. Fica só pausada quando é ela que deixa o elemento visível.
    window.__pbGlow = false;
    const opacityOf = (anim) => {
        const el = anim.effect?.target;
        if (!el || typeof getComputedStyle !== 'function') return 1;
        const css = getComputedStyle(el, anim.effect.pseudoElement || null);
        return css.visibility === 'hidden' ? 0 : Number(css.opacity);
    };
    const dropEndlessAnimations = (list) => {
        const before = list.map(opacityOf);
        for (const anim of list) anim.cancel();
        list.forEach((anim, i) => {
            if (!(before[i] > 0.05) || opacityOf(anim) > 0.05) return;
            anim.play();
            anim.pause();
            lightAnimations.add(anim);
        });
    };
    let lightStepTimer = null;
    let lightStepAt = 0;
    const adoptEndlessAnimations = () => {
        try {
            const endless = document.getAnimations()
                .filter((a) => a.playState === 'running' && a.effect?.getTiming?.().iterations === Infinity);
            if (!window.__pbGlow) {
                if (endless.length) dropEndlessAnimations(endless);
                return;
            }
            for (const anim of endless) {
                anim.pause();
                lightAnimations.add(anim);
            }
        } catch {}
    };
    // Animação cancelada só volta quando o CSS a cria de novo: desliga e religa todas de uma vez
    const setGlow = (on) => {
        if (window.__pbGlow === on) return;
        window.__pbGlow = on;
        lightAnimations.clear();
        try {
            const off = document.createElement('style');
            off.textContent = '*,*::before,*::after{animation:none!important}';
            document.documentElement.append(off);
            void document.documentElement.offsetWidth;
            off.remove();
            void document.documentElement.offsetWidth;
        } catch {}
    };
    const stepLightAnimations = () => {
        const now = performance.now();
        const elapsed = now - lightStepAt;
        lightStepAt = now;
        for (const anim of lightAnimations) {
            try {
                // Elemento que saiu da tela deixa a animação "idle": mexer nela a traria de volta à toa
                if (anim.playState !== 'paused') lightAnimations.delete(anim);
                else anim.currentTime = Number(anim.currentTime || 0) + elapsed;
            } catch {
                lightAnimations.delete(anim);
            }
        }
    };
    const syncLightAnimations = () => {
        if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return;
        if (window.__pbThrottleHidden || !window.__pbGlow) {
            if (lightStepTimer !== null) clearInterval(lightStepTimer);
            lightStepTimer = null;
        } else if (lightStepTimer === null) {
            lightStepAt = performance.now();
            lightStepTimer = setInterval(stepLightAnimations, LIGHT_ANIM_STEP_MS);
        }
        adoptEndlessAnimations();
    };
    if (typeof document !== 'undefined' && typeof document.getAnimations === 'function') {
        syncLightAnimations();
        setInterval(() => {
            // Escondido ninguém anda os passos: a limpeza das que saíram da tela acontece aqui
            for (const anim of lightAnimations) if (anim.playState !== 'paused') lightAnimations.delete(anim);
            adoptEndlessAnimations();
        }, LIGHT_ANIM_ADOPT_MS);
    }

    const isGameReadyInDom = () => {
        try {
            if (window.__pbGameWs && window.__pbGameWs.readyState === 1) return true;
            const app = document.getElementById('app');
            if (!app || app.classList.contains('hidden') || app.offsetParent === null) return false;
            const loadingEl = document.getElementById('carga-pct') || document.getElementById('carga-etapa');
            const stillLoading = loadingEl && !loadingEl.classList.contains('hidden') && loadingEl.offsetParent !== null;
            if (stillLoading) return false;
            return Boolean(document.querySelector('#app canvas, #app #cena-sessao, #app #topo, #app #hud, #app .hud'));
        } catch {
            return false;
        }
    };
    let aliveSignaled = false;
    let aliveTimer = null;
    const checkAlive = () => {
        if (aliveSignaled) return;
        if (isGameReadyInDom()) {
            aliveSignaled = true;
            if (aliveTimer !== null && typeof clearInterval === 'function') {
                clearInterval(aliveTimer);
                aliveTimer = null;
            }
            window.postMessage({ __pbHub: 'ws-alive' }, '*');
        }
    };
    aliveTimer = setInterval(checkAlive, 2000);
    setTimeout(checkAlive, 800);
    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', checkAlive, { once: true });
    }
    if (typeof window.addEventListener === 'function') {
        window.addEventListener('load', checkAlive, { once: true });
        window.addEventListener('message', (ev) => {
            if (ev.source !== window || !ev.data || typeof ev.data !== 'object' || !ev.data.__pbHubCmd) return;
            const cmd = ev.data.__pbHubCmd;
            if (cmd === 'send') {
                window.__pbHubSend(ev.data.rawJson);
            } else if (cmd === 'game-automations') {
                window.__pbSetGameAutomations(ev.data.on);
            } else if (cmd === 'read-hunt') {
                Promise.resolve(window.__pbHubReadHunt(ev.data.metric))
                    .then((result) => window.postMessage({
                        __pbHub: 'hunt-result',
                        queryId: ev.data.queryId,
                        result: result ?? null,
                    }, '*'))
                    .catch(() => window.postMessage({
                        __pbHub: 'hunt-result',
                        queryId: ev.data.queryId,
                        result: null,
                    }, '*'));
            } else if (cmd === 'throttle') {
                const cap = Number(ev.data.fps);
                if (Number.isFinite(cap) && cap >= 0) window.__pbFpsCap = cap;
                window.__pbThrottleHidden = Boolean(ev.data.hidden);
                if (typeof ev.data.glow === 'boolean') setGlow(ev.data.glow);
                rearmRafPump();
                syncLightAnimations();
            }
        });
    }
})();`;

// Pergunta antes de a página abrir a conexão. Sem resposta clara fica em só leitura, que é o lado seguro.
const readGameAutomations = () => {
    try {
        return ipcRenderer.sendSync('hub:webview-game-automations') !== false;
    } catch {
        return true;
    }
};
const injectMainWorldHook = () => {
    try {
        const on = readGameAutomations();
        webFrame.executeJavaScript(
            `if (!window.__pbHubHooked) window.__pbGameAutomations = ${on};\n${MAIN_WORLD_HOOK}\nwindow.__pbSetGameAutomations?.(${on});`,
            false,
        );
    } catch {
        // Re-injetado no DOMContentLoaded caso falhe antes da carga inicial
    }
};
injectMainWorldHook();
window.addEventListener('DOMContentLoaded', injectMainWorldHook, { once: true });

let sentAlive = false;

const GAME_ORIGIN = 'https://pokeidle.io';
window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || typeof ev.data !== 'object') return;
    // Só a página do jogo fala com o Hub: outra origem não injeta sessão, frames nem resultado de /hunt
    if (window.location.origin !== GAME_ORIGIN || ev.origin !== GAME_ORIGIN) return;
    if (ev.data.__pbHub === 'ws-frame' && typeof ev.data.data === 'string') {
        ipcRenderer.send('hub:webview-direct-ws-frame', ev.data.data);
        if (!sentAlive) {
            sentAlive = true;
            ipcRenderer.sendToHost('pb-ws-alive', true);
        }
    } else if (ev.data.__pbHub === 'ws-alive') {
        if (!sentAlive) {
            sentAlive = true;
            ipcRenderer.sendToHost('pb-ws-alive', true);
        }
    } else if (ev.data.__pbHub === 'session' && ev.data.session) {
        ipcRenderer.send('hub:webview-direct-session', ev.data.session);
    } else if (ev.data.__pbHub === 'hunt-result') {
        ipcRenderer.send('hub:webview-hunt-result', {
            queryId: ev.data.queryId,
            result: ev.data.result ?? null,
        });
    } else if (ev.data.__pbHub === 'game-eco-preserved') {
        ipcRenderer.sendToHost('pb-game-eco', true);
    }
});

ipcRenderer.on('pb-direct-ws-send', (_ev, rawJson) => {
    if (window.location.origin !== GAME_ORIGIN) return;
    window.postMessage({ __pbHubCmd: 'send', rawJson }, GAME_ORIGIN);
});
ipcRenderer.on('pb-direct-game-automations', (_ev, on) => {
    if (window.location.origin !== GAME_ORIGIN) return;
    window.postMessage({ __pbHubCmd: 'game-automations', on: Boolean(on) }, GAME_ORIGIN);
});
ipcRenderer.on('pb-direct-read-hunt', (_ev, payload) => {
    if (window.location.origin !== GAME_ORIGIN) return;
    window.postMessage({ __pbHubCmd: 'read-hunt', ...(payload || {}) }, GAME_ORIGIN);
});
ipcRenderer.on('pb-direct-throttle', (_ev, payload) => {
    const targetOrigin = window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
    window.postMessage({ __pbHubCmd: 'throttle', hidden: Boolean(payload?.hidden), fps: payload?.fps, glow: payload?.glow }, targetOrigin);
});
