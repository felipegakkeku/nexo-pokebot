// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';

const GAME_REFERRAL_URL = 'https://pokeidle.io/?ref=F4GM4PK';
const GAME_REFERRAL_CODE = new URL(GAME_REFERRAL_URL).searchParams.get('ref');
const GAME_URL = new URL(`/app${new URL(GAME_REFERRAL_URL).search}`, GAME_REFERRAL_URL).href;
const ACCOUNTS = [1, 2, 3, 4];
const STATUS_LABELS = {
    connected: 'Farmando',
    bridge: 'Jogo aberto',
    connecting: 'Conectando',
    standby: 'Em espera',
    paused: 'Pausado',
    error: 'Erro',
    disconnected: 'Offline',
};

let activeAccount = 1;
let viewMode = 'split'; // 'split' | 'grid' | 'panel-only' | 'panels-grid'
let snapshots = {};
let webviewPreloadUrl = '';
let awakeEnabled = false;
let autoStartState = { supported: true, enabled: false, startMinimized: false };
const webviews = new Map(); // account -> webview element
const dirtyByAcc = { 1: false, 2: false, 3: false, 4: false };
let sharedHunts = [];
let huntsLoading = false;
let huntsPopulatedCount = 0;
let lastRenderedAccount = 0;
let lastSettingsFormSig = '';
let lastSpriteKey = '';
let lastInvSig = '';
let lastLogSig = '';
let lastLiveChanSig = '';
let lastShinySig = '';
let chatReminderTimer = null;
let lastDropsSig = '';
let lastTrainerSig = '';
let lastSniperSig = '';
let sniperRuleEdit = null;
const sniperRuleSaves = new Set();
let lastAdvisorSig = '';
let lastAutoColSig = '';
const autoColUserDirtyByAcc = {};
let lastHuntRankSig = '';
let lastOwnListingsSig = '';
let pvpSelectedSlot = 1;
let pvpSelectedMode = 'padrao';
let treinoPickA = '';
let treinoPickB = '';
let towerSelectedTarget = null;
let towerShowTomorrow = false;
const PVP_FORMATIONS_KEY = 'nexo.pvpFormations.v1';
// Listas do consultor vêm à parte, só com o card à vista (o snapshot de 1,25 s traz só o resumo).
const ADVISOR_FETCH_MS = 15_000;
let advisorLists = { account: 0, at: 0, data: null, busy: false };
let advisorFilter = 'todos';
let advisorShowAll = false;
let pollTimer = null;
let huntCountdownTimer = null;
let toastPos = (() => {
    try {
        if (localStorage.getItem('nexo_toast_enabled') === '0') return 'off';
        const saved = localStorage.getItem('nexo_toast_pos');
        if (saved && ['top-right', 'top-center', 'bottom-right'].includes(saved)) return saved;
        return 'top-right';
    } catch {
        return 'top-right';
    }
})();
let toastsEnabled = toastPos !== 'off';
const toastBaselineByAcc = {};
const recentToastMap = new Map();
let serverShinyToastBaselineDone = false;
let lastServerShinyToastKey = '';
let lastNotifiedUpdateVersion = '';
let currentUpdateState = null;

const POTION_LABELS = {
    200: 'Small Potion',
    201: 'Great Potion',
    202: 'Ultra Potion',
    203: 'Hyper Potion',
    204: 'Ultimate Potion',
    70070: 'Golden Potion',
};
const LIVE_CHANNEL_REWARD_OPTIONS = [
    ['', 'Padrão da plataforma'],
    ['xp', 'Só XP (+15%)'],
    ['captura', 'Só Captura (+15%)'],
    ['shiny', 'Só Shiny (+15%)'],
    ['xp,captura', 'XP + Captura'],
    ['xp,shiny', 'XP + Shiny'],
    ['captura,shiny', 'Captura + Shiny'],
    ['all', 'Todos (XP + Cap + Shiny)'],
    ['off', 'Não resgatar (só pts)'],
];

const $ = (id) => document.getElementById(id);
// hub-ui.js preenche window.hubUi; aqui só chamamos se existir
const hubHook = (name, ...args) => {
    const fn = window.hubUi?.[name];
    if (typeof fn !== 'function') return undefined;
    try { return fn(...args); } catch (err) { console.error(`hubUi.${name}`, err); return undefined; }
};

function fmtNum(n) {
    const v = Number(n);
    return Number.isFinite(v) ? v.toLocaleString('pt-BR') : '0';
}

function fmtUptime(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map((v) => String(v).padStart(2, '0')).join(':');
}

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setFieldIfIdle(el, value, acc) {
    if (!el) return;
    const key = String(acc);
    const changed = el.dataset.fieldAcc !== key;
    el.dataset.fieldAcc = key;
    if (changed || document.activeElement !== el) el.value = value;
}

function buildSeedJs(seed) {
    if (!seed || !seed.token || !seed.nick) return null;
    const sessJson = JSON.stringify({
        nick: seed.nick,
        token: seed.token,
        provedor: seed.provedor || 'google',
    });
    const dev = seed.dispositivo || '';
    return `(() => {
        try {
            if (!/pokeidle\\.io/i.test(location.hostname || '')) return false;
            const cur = localStorage.getItem('sessao');
            let curTok = '';
            try { curTok = cur ? JSON.parse(cur).token || '' : ''; } catch {}
            const dev = ${JSON.stringify(dev)};
            if (dev && !localStorage.getItem('id-dispositivo')) {
                localStorage.setItem('id-dispositivo', dev);
            }
            if (curTok !== ${JSON.stringify(seed.token)}) {
                localStorage.setItem('sessao', ${JSON.stringify(sessJson)});
                return true;
            }
            return false;
        } catch {
            return false;
        }
    })()`;
}

// Vigia do jogo travado: a pagina carregou mas o jogo ficou na tela de abertura (logo com a barra de carga)
// sem conectar. Recarrega em 60 s, depois espera mais a cada vez (ate 5 min); da 2a vez em diante sem cache.
// Nao recarrega com aviso de conta aberta em outro lugar ou aviso da conta (tomaria a sessao ou nao adiantaria).
const STUCK_BASE_MS = 60_000;
const STUCK_PROBE_JS = `(() => {
  const shown = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };
  if (shown('sessao-tomada')) return 'aberta em outro lugar';
  if (shown('alerta-conta')) return 'aviso da conta';
  if (/just a moment|um momento/i.test(document.title)) return 'cloudflare';
  if (window.__pbGameWs && window.__pbGameWs.readyState === 1) return 'ready';
  for (const id of ['login', 'confirmar-email', 'escolher-nick', 'app']) {
    const e = document.getElementById(id);
    if (e && !e.classList.contains('hidden') && e.offsetParent !== null) {
      if (id === 'app') {
        const loadingEl = document.getElementById('carga-pct') || document.getElementById('carga-etapa');
        const stillLoading = loadingEl && !loadingEl.classList.contains('hidden') && loadingEl.offsetParent !== null;
        const hasHud = Boolean(document.querySelector('#app canvas, #app #cena-sessao, #app #topo, #app #hud, #app .hud'));
        if (!stillLoading && hasHud) return 'ready';
      }
      return id;
    }
  }
  const p = document.getElementById('carga-pct'), t = document.getElementById('carga-etapa');
  if (!p && !t) return 'outra pagina';
  return ('carga ' + (p ? p.textContent : '?') + '% ' + (t ? t.textContent : '')).trim();
})()`;
function markWebviewStuck(acc, wv, why, retry) {
    wv.__openSince = null;
    wv.__failedSince = null;
    wv.__stuckReloads = (wv.__stuckReloads || 0) + 1;
    wv.__viewStatus = 'retrying';
    renderWebviewStatus(acc);
    showToast({ kind: 'warn', title: `Conta ${acc}: jogo travado no carregamento`, text: `${why}. Recarregando (${wv.__stuckReloads}ª vez).`, account: acc });
    try { retry(); } catch { /* ignore */ }
}
async function checkStuckWebview(acc, wv) {
    if (wv.__checking || webviews.get(acc) !== wv) return;
    const wait = STUCK_BASE_MS * Math.min((wv.__stuckReloads || 0) + 1, 5);
    const now = Date.now();
    if (wv.__failedSince) {
        if (now - wv.__failedSince >= wait / 2) markWebviewStuck(acc, wv, `A página não carregou em ${Math.round(wait / 2000)} s`, () => wv.reload());
        return;
    }
    const openSince = wv.__openSince;
    if (!openSince) return;
    wv.__checking = true;
    let state = '';
    try { state = String(await wv.executeJavaScript(STUCK_PROBE_JS)); } catch { state = 'carga'; } finally { wv.__checking = false; }
    if (webviews.get(acc) !== wv || wv.__openSince !== openSince) return;
    if (state === 'ready') {
        wv.__openSince = null;
        wv.__failedSince = null;
        wv.__stuckReloads = 0;
        if (wv.__viewStatus !== 'ready') {
            wv.__viewStatus = 'ready';
            renderWebviewStatus(acc);
        }
        return;
    }
    // O contêiner do jogo pode aparecer antes de a conexão abrir. Só um
    // frame recebido ou UI ativa confirma que a sessão está pronta.
    if (state === 'app' || !state || state === 'undefined' || state === 'null') state = 'carga da conexão';
    if (!state.startsWith('carga')) {
        wv.__openSince = null;
        wv.__stuckReloads = 0;
        wv.__viewStatus = ['login', 'cloudflare', 'confirmar-email', 'escolher-nick'].includes(state)
            ? 'login' : state === 'outra pagina' ? 'failed' : 'blocked';
        renderWebviewStatus(acc);
        return;
    }
    if (now - openSince >= wait) {
        const clean = (wv.__stuckReloads || 0) >= 1;
        markWebviewStuck(acc, wv, `O jogo não abriu em ${Math.round(wait / 1000)} s (${state})${clean ? ', sem cache' : ''}`, clean ? () => wv.reloadIgnoringCache() : () => wv.reload());
    }
}

// O processo de um jogo caiu (falta de memória, por exemplo): reabre sozinho, esperando mais a cada queda.
// Na 3ª em 10 minutos para de insistir e a conta segue no Modo Eco.
const GAME_CRASH_WINDOW_MS = 10 * 60_000;
const gameCrashes = new Map();
async function recoverCrashedGame(acc, wv) {
    if (webviews.get(acc) !== wv) return; // o próprio Hub fechou este jogo
    const now = Date.now();
    const recent = [...(gameCrashes.get(acc) || []).filter((at) => now - at < GAME_CRASH_WINDOW_MS), now];
    gameCrashes.set(acc, recent);
    if (recent.length < 3) {
        wv.__ready = false;
        wv.__failedSince = null;
        wv.__openSince = now;
        wv.__viewStatus = 'retrying';
        renderWebviewStatus(acc);
        setTimeout(() => {
            if (webviews.get(acc) !== wv) return;
            try { wv.reload(); } catch { /* o vigia do jogo travado tenta de novo */ }
        }, recent.length * 3_000);
        return;
    }
    gameCrashes.delete(acc);
    const startHeadless = !accountConnectionAction(snapshots[acc]) && snapshots[acc]?.status !== 'paused' && !usesGameAutomations(acc);
    const res = await closeEmbeddedForAccount(acc, { startHeadless, crashed: true }).catch(() => null);
    renderTopTabsAndSlots();
    if (res?.ok && !startHeadless) return; // a conta parou: quem avisa é o Hub, no PC e no celular
    showToast({
        kind: 'warn', event: 'accWarn', account: acc, title: `Conta ${acc}`,
        text: res?.ok ? 'O jogo caiu 3 vezes em 10 minutos e passou para o Modo Eco.' : 'O jogo caiu 3 vezes em 10 minutos. Abra o jogo de novo.',
    });
}

function renderWebviewStatus(acc) {
    const wv = webviews.get(acc);
    if (!wv) return;
    const overlay = wv.__loadOverlay?.isConnected ? wv.__loadOverlay : (wv.__loadOverlay = wv.parentElement?.querySelector('.wv-load-status') || null);
    if (!overlay) return;
    const reconnect = accountConnectionAction(snapshots[acc])?.reconnect;
    const phase = reconnect ? 'login' : wv.__viewStatus;
    const label = reconnect ? 'A sessão precisa ser reconectada.' : ({
        loading: 'Carregando jogo…', retrying: 'Reconectando o jogo…', failed: 'O jogo não carregou.', login: 'O jogo precisa de login.',
    })[phase];
    const shouldHide = !label;
    if (overlay.hidden !== shouldHide) overlay.hidden = shouldHide;
    if (!label) return;
    setText(overlay.firstElementChild, label);
    const button = overlay.lastElementChild;
    if (!button) return;
    const btnHide = phase === 'loading' || phase === 'retrying';
    if (button.hidden !== btnHide) button.hidden = btnHide;
    const nextRec = phase === 'login' ? 'login' : 'reload';
    if (button.dataset.recovery !== nextRec) button.dataset.recovery = nextRec;
    setText(button, phase === 'login' ? 'Reconectar no navegador' : 'Tentar novamente');
}
setInterval(() => {
    if (document.hidden) return;
    for (const [acc, wv] of webviews) void checkStuckWebview(acc, wv);
}, 5_000);

const wvZoomObservers = new Map();
// Escala da interface do jogo: 0 = automática (afasta só em telas baixas), senão o percentual fixo.
// O padrão é 70%: o jogo mostra o mapa grande e os menus deixam de ocupar a tela.
const GAME_SCALE_DEFAULT = 70;
const GAME_SCALE_CHOICES = [0, 50, 60, 70, 80, 100];
function wvScaleGet() {
    try {
        const raw = localStorage.getItem('nexo.wvScale');
        if (raw === 'auto') return 0;
        const n = Number(raw);
        if (raw !== null && Number.isFinite(n) && n >= 40 && n <= 140) return Math.round(n);
        if (localStorage.getItem('nexo.wvAutoZoom') === '0') return 100; // migração do interruptor antigo
    } catch { /* ignore */ }
    return GAME_SCALE_DEFAULT;
}
function wvLayoutGet() {
    try {
        const value = localStorage.getItem('nexo.wvLayout');
        if (value === 'mobile' || value === 'desktop') return value;
    } catch { /* ignore */ }
    return 'auto';
}
function applyWebviewZoom(acc) {
    const wv = webviews.get(acc);
    const body = $(`wv-body-${acc}`);
    if (!wv || !body || !wv.__ready) return;
    const viewport = window.nexoGameViewport(body.clientWidth, body.clientHeight, wvScaleGet(), wvLayoutGet());
    if (!viewport) return;
    const width = `${viewport.width}px`;
    if (wv.style.width !== width) wv.style.width = width;
    body.classList.toggle('wv-scroll-game', viewport.scroll);
    if (wv.__zoom !== viewport.zoom) {
        try { wv.setZoomFactor(viewport.zoom); wv.__zoom = viewport.zoom; } catch { return; }
    }
    if (wv.__mobileLayout !== viewport.mobile) {
        const mobile = viewport.mobile;
        wv.__mobileLayout = mobile;
        wv.executeJavaScript(window.nexoGameMobileScript(mobile)).catch(() => {
            if (wv.__mobileLayout === mobile) wv.__mobileLayout = null;
        });
    }
    const button = document.querySelector(`[data-slot-act="scale"][data-slot="${acc}"]`);
    if (button) button.dataset.zoom = `${Math.round(viewport.zoom * 100)}%`;
}
function refreshAllWebviewZoom() {
    for (const acc of webviews.keys()) applyWebviewZoom(acc);
    window.hubUi?.syncMenuState?.();
}
function setWebviewScale(pct) {
    try { localStorage.setItem('nexo.wvScale', pct > 0 ? String(pct) : 'auto'); } catch { /* ignore */ }
    refreshAllWebviewZoom();
}
function setWebviewLayout(mode) {
    try { localStorage.setItem('nexo.wvLayout', ['mobile', 'desktop'].includes(mode) ? mode : 'auto'); } catch { /* ignore */ }
    refreshAllWebviewZoom();
}
function cycleWebviewScale() {
    const cur = wvScaleGet();
    const i = GAME_SCALE_CHOICES.indexOf(cur);
    setWebviewScale(GAME_SCALE_CHOICES[(i + 1) % GAME_SCALE_CHOICES.length]);
}
window.nexoWvZoom = {
    getScale: wvScaleGet, setScale: setWebviewScale, cycleScale: cycleWebviewScale,
    getLayout: wvLayoutGet, setLayout: setWebviewLayout, choices: GAME_SCALE_CHOICES,
};

// A barra do jogo complementa o snapshot quando o servidor não manda o progresso.
window.nexoPkXp = {};
const pokemonXpKey = (pk) => pk ? `${pk.id ?? pk.speciesId}:${pk.level}` : '';
function activePokemonXp(acc, pk = snapshots[acc]?.activePokemon) {
    if (!pk) return null;
    const cur = Number(pk.xp);
    const max = Number(pk.xpNext);
    if (pk.xp != null && Number.isFinite(cur) && cur >= 0 && Number.isFinite(max) && max > 0) {
        return { cur, max, pct: Math.min(100, cur / max * 100) };
    }
    const live = window.nexoPkXp[acc];
    return live?.key === pokemonXpKey(pk) ? live : null;
}
const PK_XP_PROBE_JS = `(() => {
  const c = document.getElementById('ativo-card'); if (!c) return null;
  const bar = c.querySelector('.barra.xp, .barra.exp, .barra[class*="xp"], .barra[class*="exp"]'); if (!bar) return null;
  const txt = (bar.querySelector('span') || bar).textContent || '';
  const m = txt.match(/([0-9.]+)[ ]*[/][ ]*([0-9.]+)/);
  const num = (v) => Number(String(v).split('.').join(''));
  if (m && num(m[2]) > 0) return { cur: num(m[1]), max: num(m[2]), pct: (num(m[1]) / num(m[2])) * 100 };
  const w = bar.querySelector('.fill')?.style?.width;
  return w && w.endsWith('%') ? { cur: 0, max: 0, pct: parseFloat(w) } : null;
})()`;
let lastVisibleWvSig = '';
function getVisibleWebviewAccounts() {
    if (!hubOnScreen || document.hidden || viewMode === 'panel-only' || viewMode === 'panels-grid') return [];
    if (viewMode === 'grid') {
        return [...webviews.keys()].filter((acc) => !$(`wv-slot-${acc}`)?.classList.contains('grid-hidden'));
    }
    return webviews.has(activeAccount) ? [activeAccount] : [];
}
function syncVisibleWebviews() {
    const list = getVisibleWebviewAccounts();
    const sig = list.join(',');
    if (sig === lastVisibleWvSig) return;
    lastVisibleWvSig = sig;
    if (typeof window.pokeHub?.setVisibleWebviews === 'function') {
        window.pokeHub.setVisibleWebviews(list);
    }
}

const pokemonXpInFlight = new Set();
function pollPokemonXp() {
    if (!hubOnScreen || document.hidden) return;
    const visibleAccs = getVisibleWebviewAccounts();
    for (const acc of visibleAccs) {
        const wv = webviews.get(acc);
        if (!wv || !wv.__ready || pokemonXpInFlight.has(wv)) continue;
        const pk = snapshots[acc]?.activePokemon;
        const key = pokemonXpKey(pk);
        if (!key) continue;
        // Se o snapshot já traz xp e xpNext do servidor, não precisa rodar JS no webview.
        if (pk.xp != null && Number.isFinite(Number(pk.xp)) && Number(pk.xp) >= 0 && Number.isFinite(Number(pk.xpNext)) && Number(pk.xpNext) > 0) continue;
        pokemonXpInFlight.add(wv);
        wv.executeJavaScript(PK_XP_PROBE_JS).then((r) => {
            if (webviews.get(acc) !== wv || key !== pokemonXpKey(snapshots[acc]?.activePokemon)) return;
            if (r && Number.isFinite(r.pct)) window.nexoPkXp[acc] = { ...r, key }; else delete window.nexoPkXp[acc];
        }).catch(() => {
            if (webviews.get(acc) === wv) delete window.nexoPkXp[acc];
        }).finally(() => pokemonXpInFlight.delete(wv));
    }
}
setInterval(() => { void pollPokemonXp(); }, 2_500);

const openingWebviews = new Set();
const webviewEpoch = new Map();

async function openEmbeddedForAccount(acc) {
    if (webviews.has(acc) || openingWebviews.has(acc)) return;
    const body = $(`wv-body-${acc}`);
    const ph = $(`wv-ph-${acc}`);
    if (!body) return;

    const epoch = (webviewEpoch.get(acc) || 0) + 1;
    webviewEpoch.set(acc, epoch);
    openingWebviews.add(acc);
    let res;
    try {
        res = await window.pokeHub.attachWebview(acc);
        if (!res?.ok) {
            showToast({ kind: 'error', title: `Conta ${acc}`, text: res?.error || 'Não foi possível abrir o jogo.', account: acc });
            return;
        }
        if (webviewEpoch.get(acc) !== epoch || webviews.has(acc) || !body.isConnected) return;
    } finally {
        openingWebviews.delete(acc);
    }
    setEcoTotal(false);

    const wv = document.createElement('webview');
    wv.__viewStatus = 'loading';
    wv.setAttribute('partition', `persist:conta${acc}`);
    wv.setAttribute('allowpopups', '');
    wv.setAttribute('webpreferences', 'backgroundThrottling=no');
    if (webviewPreloadUrl) {
        wv.setAttribute('preload', webviewPreloadUrl);
    }

    let seedDone = false;
    audioState.set(acc, { muted: true, playing: false });
    wv.addEventListener('media-started-playing', () => {
        if (webviews.get(acc) !== wv) return;
        const st = audioState.get(acc);
        if (st) { st.playing = true; updateAudioIndicators(acc); }
    });
    wv.addEventListener('media-paused', () => {
        if (webviews.get(acc) !== wv) return;
        const st = audioState.get(acc);
        if (st) { st.playing = false; updateAudioIndicators(acc); }
    });
    wv.addEventListener('dom-ready', async () => {
        if (webviews.get(acc) !== wv) return;
        try { wv.setAudioMuted(isAccountMuted(acc)); } catch { /* ignore */ }
        wv.__ready = true;
        wv.__zoom = null;
        wv.__mobileLayout = null;
        applyWebviewZoom(acc);
        // Lê o XP logo depois de o jogo carregar, sem esperar o próximo ciclo de 2,5 s.
        setTimeout(() => { void pollPokemonXp(); }, 1_200);
        const hideLottery = snapshots[acc]?.config?.sniperHideLotteryPopup !== false;
        wv.executeJavaScript(`window.__pbSetHideMarketLottery && window.__pbSetHideMarketLottery(${JSON.stringify(hideLottery)})`).catch(() => {});
        applyGameVolumeToWebview(wv);
        if (pendingGameSessionReset.has(acc)) {
            pendingGameSessionReset.delete(acc);
            wv.executeJavaScript('window.__pbHubClearGameStorageOnly && window.__pbHubClearGameStorageOnly()').catch(() => {});
            setTimeout(() => {
                if (webviews.get(acc) === wv) {
                    wv.executeJavaScript('window.__pbHubResetGameSession && window.__pbHubResetGameSession()').catch(() => {});
                }
            }, 1_800);
        }
        let onGameOrigin = false;
        try { onGameOrigin = new URL(wv.getURL()).origin === 'https://pokeidle.io'; } catch { onGameOrigin = false; }
        // O token salvo só vai para o localStorage do jogo, nunca de uma página de erro ou login de terceiro
        if (!seedDone && res.seedSession && onGameOrigin) {
            seedDone = true;
            const script = buildSeedJs(res.seedSession);
            if (script) {
                try {
                    const seeded = await wv.executeJavaScript(script);
                    if (seeded && webviews.get(acc) === wv) {
                        wv.reload();
                    }
                } catch {
                    // ignora erro de seed
                }
            }
        }
    });

    wv.addEventListener('did-start-navigation', (ev) => {
        if (webviews.get(acc) !== wv || !ev.isMainFrame || ev.isSameDocument) return;
        wv.__failedSince = null;
        wv.__openSince = Date.now();
        wv.__viewStatus = wv.__stuckReloads ? 'retrying' : 'loading';
        renderWebviewStatus(acc);
    });
    wv.addEventListener('did-start-loading', () => {
        if (webviews.get(acc) !== wv || wv.__viewStatus === 'ready') return;
        wv.__failedSince = null;
        if (!wv.__openSince) wv.__openSince = Date.now();
        wv.__viewStatus = wv.__stuckReloads ? 'retrying' : 'loading';
        renderWebviewStatus(acc);
    });
    wv.addEventListener('did-finish-load', () => {
        if (webviews.get(acc) !== wv) return;
        if (wv.__viewStatus !== 'ready') {
            if (!wv.__openSince) wv.__openSince = Date.now();
            setTimeout(() => {
                if (webviews.get(acc) === wv && wv.__viewStatus !== 'ready') void checkStuckWebview(acc, wv);
            }, 800);
        }
    });
    wv.addEventListener('render-process-gone', (ev) => {
        if ((ev.reason || ev.details?.reason) !== 'clean-exit') void recoverCrashedGame(acc, wv);
    });
    wv.addEventListener('did-fail-load', (ev) => {
        if (webviews.get(acc) !== wv) return;
        if (ev.isMainFrame && ev.errorCode !== -3) {
            wv.__failedSince = Date.now();
            wv.__viewStatus = 'failed';
            renderWebviewStatus(acc);
        }
    });
    wv.addEventListener('ipc-message', (ev) => {
        if (webviews.get(acc) !== wv) return;
        if (ev.channel === 'pb-ws-frame' || ev.channel === 'pb-ws-alive') {
            wv.__failedSince = null;
            if (wv.__openSince) { wv.__openSince = null; wv.__stuckReloads = 0; }
            if (wv.__viewStatus !== 'ready') { wv.__viewStatus = 'ready'; renderWebviewStatus(acc); }
            if (ev.channel === 'pb-ws-frame' && typeof ev.args?.[0] === 'string') {
                window.pokeHub.sendWsFrame(acc, ev.args[0]);
            }
        } else if (ev.channel === 'pb-session' && ev.args?.[0]) {
            window.pokeHub.syncWebviewSession(acc, ev.args[0]);
        } else if (ev.channel === 'pb-game-eco') {
            showToast({
                kind: 'warn',
                title: `Desligue o Eco do jogo e ligue só o Eco do Nexo · Conta ${acc}`,
                text: 'Com o Modo Economia do jogo ligado, ele não mostra os Pokémon caídos e o Nexo pode perder capturas e shinies. Para gastar menos memória, use só o Modo Eco do Nexo.',
                account: acc,
            });
        }
    });

    wv.src = GAME_URL;
    webviews.set(acc, wv);
    if (ph) ph.hidden = true;
    const overlay = document.createElement('div');
    overlay.className = 'wv-load-status';
    overlay.innerHTML = '<span role="status"></span><button type="button" class="btn sm primary"></button>';
    overlay.lastElementChild.addEventListener('click', (event) => {
        if (event.currentTarget.dataset.recovery === 'login') {
            void runAccountAction(acc, 'login-pokeidle', { forceBrowser: true });
        } else {
            wv.__stuckReloads = 0;
            wv.reload();
        }
    });
    body.append(wv, overlay);
    renderWebviewStatus(acc);
    if (typeof ResizeObserver === 'function') {
        wvZoomObservers.get(acc)?.disconnect();
        const ro = new ResizeObserver(() => applyWebviewZoom(acc));
        ro.observe(body);
        wvZoomObservers.set(acc, ro);
    }
    updateAudioIndicators(acc);
    applySummaryLayout();
    syncVisibleWebviews();
    await pollSnapshots();
}

async function closeEmbeddedForAccount(acc, { startHeadless = false, crashed = false } = {}) {
    webviewEpoch.set(acc, (webviewEpoch.get(acc) || 0) + 1);
    const wv = webviews.get(acc);
    const prev = snapshots;
    const scope = snapshotScope();
    const res = await window.pokeHub.detachWebview(acc, { startHeadless, ...(crashed && { crashed }) }, { ...scope, have: snapshotsHave(prev) });
    if (!res?.ok) return res;
    if (startHeadless && res.headlessStarted === false) {
        showToast({ kind: 'error', title: `Conta ${acc}`, text: 'Não foi possível iniciar o farm. Reconecte a conta e tente de novo.', account: acc });
    }
    wvZoomObservers.get(acc)?.disconnect();
    wvZoomObservers.delete(acc);
    if (wv) {
        webviews.delete(acc);
        wv.parentElement?.querySelector('.wv-load-status')?.remove();
        wv.remove();
    }
    delete window.nexoPkXp[acc];
    audioState.delete(acc);
    updateAudioIndicators(acc);
    applySummaryLayout();
    syncVisibleWebviews();
    const ph = $(`wv-ph-${acc}`);
    if (ph) ph.hidden = false;
    if (res?.snapshots && sameSnapshotScope(scope)) {
        snapshots = hydrateSnapshots(prev, res.snapshots);
        renderAll();
    } else {
        await pollSnapshots();
    }
    return res;
}

// Eco total: depois do Modo Eco o Hub fica sem jogo embutido. Desliga efeitos e animações (sem
// mexer na preferência salva), lê os dados a cada 5 s e avisa o processo principal, que fecha as
// janelas de live e as extras. Volta ao normal quando algum jogo é aberto de novo.
const ECO_POLL_MS = 5_000;
let ecoTotal = false;
let ecoFxPrev = null;
function setEcoTotal(on) {
    if (on === ecoTotal) return;
    ecoTotal = on;
    const root = document.documentElement;
    if (on) {
        ecoFxPrev = root.dataset.fx || 'on';
        root.dataset.fx = 'off';
        root.dataset.ecoTotal = '1';
        root.dataset.fxIdle = '1';
    } else {
        if (root.dataset.fx === 'off' && ecoFxPrev) root.dataset.fx = ecoFxPrev;
        ecoFxPrev = null;
        delete root.dataset.ecoTotal;
        if (hubOnScreen && !document.hidden) delete root.dataset.fxIdle;
    }
    window.pokeHub.setEcoTotal?.(on);
}

function ecoAccounts() {
    // Quem usa as automações do jogo fica com ele aberto
    return [...webviews.keys()].filter((acc) => !usesGameAutomations(acc)).map((acc) => ({
        acc, startHeadless: !accountConnectionAction(snapshots[acc]) && snapshots[acc]?.status !== 'paused',
    }));
}

// Modo Eco automático da bandeja: devolve os jogos que ele fechou assim que o Hub volta à tela.
async function reopenAfterTrayEco() {
    const accounts = await window.pokeHub.takeTrayEcoReopen?.().catch(() => []);
    for (const acc of accounts || []) await openEmbeddedForAccount(acc);
}

async function closeAllEmbeddedToHeadless(accounts, { fromTray = false } = {}) {
    const failed = [];
    for (const { acc, startHeadless } of accounts) {
        if (fromTray && hubOnScreen) break; // voltou à tela no meio: o resto fica aberto
        if (!webviews.has(acc)) continue;
        if (pendingAccountActions.has(acc)) {
            failed.push(acc);
            continue;
        }
        pendingAccountActions.add(acc);
        try {
            const res = await closeEmbeddedForAccount(acc, { startHeadless });
            if (!res?.ok) failed.push(acc);
        } catch {
            failed.push(acc);
        } finally {
            pendingAccountActions.delete(acc);
        }
    }
    renderTopTabsAndSlots();
    if (fromTray && hubOnScreen) {
        void reopenAfterTrayEco();
        return '';
    }
    if (!webviews.size) setEcoTotal(true);
    if (fromTray && !failed.length) return '';
    const message = failed.length ? `Não foi possível passar para o Modo Eco: ${failed.map((acc) => `Conta ${acc}`).join(', ')}. Tente de novo.`
        : 'Jogos fechados. As contas conectadas seguem farmando.';
    showToast({ kind: failed.length ? 'error' : 'ok', title: 'Modo Eco', text: message });
    return message;
}

let accountRenderPending = false;
function selectAccount(acc) {
    if (!ACCOUNTS.includes(acc)) return;
    if (acc === activeAccount) return;
    activeAccount = acc;
    hubHook('onSelectAccount', acc);
    if (sniperRuleEdit) setSniperRuleEditor();
    updateSniperSaveControls();
    for (const id of ACCOUNTS) {
        const tab = document.querySelector(`.acc-tab[data-acc="${id}"]`);
        tab?.classList.toggle('active', id === acc);
        tab?.setAttribute('aria-pressed', String(id === acc));
        $(`wv-slot-${id}`)?.classList.toggle('slot-active', id === acc);
    }
    lastRenderedAccount = 0;
    lastSettingsFormSig = '';
    lastSpriteKey = '';
    lastInvSig = '';
    lastLogSig = '';
    lastLiveChanSig = '';
    lastDropsSig = '';
    lastAutoColSig = '';
    lastHuntRankSig = '';
    lastOwnListingsSig = '';
    if (viewMode === 'grid' && isFocusLayout()) {
        applyGridLayout();
        renderGridToolbar();
    }
    if (viewMode !== 'split' || webviews.size < 2 || $('automationSettings')?.open) {
        renderAll();
        return;
    }
    if (accountRenderPending) return;
    accountRenderPending = true;
    const pane = document.querySelector('.control-pane');
    if (pane) pane.inert = true;
    // O webview ativo muda neste quadro. Refazer os controles da outra conta
    // depois da pintura também evita que um clique use os valores antigos.
    requestAnimationFrame(() => setTimeout(() => {
        accountRenderPending = false;
        try { renderAll(); } finally { if (pane) pane.inert = false; }
    }, 0));
}

// ===== Grade livre, som por conta e Paineis 2x2 =====
const GRID_STATE_KEY = 'nexo.gridLayout';
const ACC_SORT_KEY = 'nexo.accSort';
const SPLIT_DOCK_KEY = 'nexo.splitDock';
const SLOT_SIDEBAR_KEY = 'nexo.slotSidebar.v1';
const DISMISSED_BF_KEY = 'nexo.dismissedBf';
const DISMISSED_ALERTS_KEY = 'nexo.dismissedAlerts';
const GRID_LAYOUTS = ['2x2', 'focus', 'wide', 'cols', 'rows'];
// 'focus' (destaque a esquerda) e 'wide' (destaque no topo) tratam a primeira conta visivel como a destacada.
const isFocusLayout = () => gridState.layout === 'focus' || gridState.layout === 'wide';
const ACC_SORT_MODES = ['manual', 'level', 'pokeLevel', 'xp', 'profit', 'name'];
const SPLIT_DOCK_MODES = ['left', 'right', 'hidden'];
const SUMMARY_DOCK_MODES = ['right', 'left', 'bottom', 'off'];
const SUMMARY_DENSITY_MODES = ['compact', 'full'];
const RUNNING_STATUSES = ['connected', 'bridge', 'connecting'];
const ICON_SOUND_ON = window.nexoIcons?.icon?.('volume') || '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_SOUND_OFF = window.nexoIcons?.icon?.('mute') || '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const audioState = new Map(); // conta -> { muted, playing } enquanto o jogo esta embutido
let gridState = loadGridState();
let gridGutters = { v: false, h: false };
let accSortMode = loadAccSortMode();
let splitDockMode = loadSplitDockMode();
let slotSidebarState = loadSlotSidebarState();
const dismissedModeWarns = new Set();
let dismissedAlerts = loadDismissedAlerts();

function loadAccSortMode() {
    try {
        const v = localStorage.getItem(ACC_SORT_KEY);
        return ACC_SORT_MODES.includes(v) ? v : 'manual';
    } catch {
        return 'manual';
    }
}
function saveAccSortMode() {
    try { localStorage.setItem(ACC_SORT_KEY, accSortMode); } catch { /* ignore */ }
}

function loadSplitDockMode() {
    try {
        const v = localStorage.getItem(SPLIT_DOCK_KEY);
        return SPLIT_DOCK_MODES.includes(v) ? v : 'left';
    } catch {
        return 'left';
    }
}
function saveSplitDockMode() {
    try { localStorage.setItem(SPLIT_DOCK_KEY, splitDockMode); } catch { /* ignore */ }
}

function makeDefaultSlotSidebars() {
    const mk = (defDock, defDensity) => Object.fromEntries(ACCOUNTS.map((a) => [a, { dock: defDock, lastDock: 'right', density: defDensity, sizeSide: 0, sizeBottom: 0 }]));
    return {
        grid: mk('right', 'compact'),
        split: mk('off', 'compact'),
    };
}

function loadSlotSidebarState() {
    const def = makeDefaultSlotSidebars();
    try {
        const raw = JSON.parse(localStorage.getItem(SLOT_SIDEBAR_KEY) || 'null');
        if (!raw || typeof raw !== 'object') return def;
        for (const viewKey of ['grid', 'split']) {
            const src = raw[viewKey];
            if (!src || typeof src !== 'object') continue;
            for (const acc of ACCOUNTS) {
                const item = src[acc] || src[String(acc)];
                if (!item || typeof item !== 'object') continue;
                if (SUMMARY_DOCK_MODES.includes(item.dock)) def[viewKey][acc].dock = item.dock;
                if (item.lastDock && item.lastDock !== 'off' && SUMMARY_DOCK_MODES.includes(item.lastDock)) {
                    def[viewKey][acc].lastDock = item.lastDock;
                } else if (def[viewKey][acc].dock !== 'off') {
                    def[viewKey][acc].lastDock = def[viewKey][acc].dock;
                }
                if (SUMMARY_DENSITY_MODES.includes(item.density)) def[viewKey][acc].density = item.density;
                const szSide = Number(item.sizeSide);
                const szBottom = Number(item.sizeBottom);
                if (Number.isFinite(szSide) && szSide > 0) def[viewKey][acc].sizeSide = Math.round(szSide);
                if (Number.isFinite(szBottom) && szBottom > 0) def[viewKey][acc].sizeBottom = Math.round(szBottom);
                const legacySz = Number(item.size);
                if (Number.isFinite(legacySz) && legacySz > 0) {
                    if (item.dock === 'bottom' && !(def[viewKey][acc].sizeBottom > 0)) def[viewKey][acc].sizeBottom = Math.round(legacySz);
                    else if (item.dock !== 'bottom' && !(def[viewKey][acc].sizeSide > 0)) def[viewKey][acc].sizeSide = Math.round(legacySz);
                }
            }
        }
        return def;
    } catch {
        return def;
    }
}
function saveSlotSidebarState() {
    try { localStorage.setItem(SLOT_SIDEBAR_KEY, JSON.stringify(slotSidebarState)); } catch { /* ignore */ }
}

function loadDismissedAlerts() {
    try {
        const raw = JSON.parse(localStorage.getItem(DISMISSED_ALERTS_KEY) || '[]');
        return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch {
        return new Set();
    }
}
function saveDismissedAlerts() {
    try { localStorage.setItem(DISMISSED_ALERTS_KEY, JSON.stringify([...dismissedAlerts])); } catch { /* ignore */ }
}

function getSlotSidebarBucket() {
    return viewMode === 'grid' ? 'grid' : 'split';
}

function getSlotSidebarCfg(acc) {
    const bucket = getSlotSidebarBucket();
    return slotSidebarState[bucket]?.[acc] || { dock: bucket === 'grid' ? 'right' : 'off', lastDock: 'right', density: 'compact', sizeSide: 0, sizeBottom: 0 };
}

const SUMMARY_AUTO_COLLAPSE_WIDTH = 340;

function getEffectiveSummaryDock(slot, dock) {
    if (dock === 'off' || dock === 'bottom') return dock;
    const slotW = slot ? slot.getBoundingClientRect().width : 0;
    if (slotW > 0 && slotW <= SUMMARY_AUTO_COLLAPSE_WIDTH) return 'bottom';
    return dock;
}

function applySummaryLayout() {
    const bucket = getSlotSidebarBucket();
    const map = slotSidebarState[bucket] || {};
    const docks = ACCOUNTS.map((a) => map[a]?.dock || (bucket === 'grid' ? 'right' : 'off'));
    const allSameDock = docks.every((d) => d === docks[0]) ? docks[0] : '';
    document.querySelectorAll('[data-grid-summary]').forEach((b) => {
        b.classList.toggle('active', b.dataset.gridSummary === allSameDock);
    });
    const densities = ACCOUNTS.map((a) => map[a]?.density || 'compact');
    const allCompact = densities.every((d) => d === 'compact');
    const densBtn = $('btnGridSummaryDensity');
    if (densBtn) {
        const densTxt = allCompact ? 'Resumido' : 'Completo';
        if (densBtn.textContent !== densTxt) densBtn.textContent = densTxt;
        densBtn.classList.toggle('active', !allCompact);
    }
    let anyAutoCollapsed = false;
    for (const acc of ACCOUNTS) {
        const cfg = getSlotSidebarCfg(acc);
        const embedded = webviews.has(acc);
        const show = embedded && viewMode !== 'panel-only' && viewMode !== 'panels-grid' && cfg.dock !== 'off';
        const slot = $(`wv-slot-${acc}`);
        const effectiveDock = show ? getEffectiveSummaryDock(slot, cfg.dock) : 'off';
        if (show && (cfg.dock === 'left' || cfg.dock === 'right') && effectiveDock === 'bottom' && !slot?.classList.contains('grid-hidden')) {
            anyAutoCollapsed = true;
        }
        if (slot) {
            const nextDock = show ? cfg.dock : 'off';
            if (slot.dataset.summaryDock !== nextDock) slot.dataset.summaryDock = nextDock;
            if (slot.dataset.summaryEffectiveDock !== effectiveDock) slot.dataset.summaryEffectiveDock = effectiveDock;
        }
        const resizer = slot?.querySelector('.wv-sum-resizer');
        if (resizer) {
            if (resizer.hidden !== !show) resizer.hidden = !show;
            const nextOrient = effectiveDock === 'bottom' ? 'h' : 'v';
            if (resizer.dataset.orient !== nextOrient) resizer.dataset.orient = nextOrient;
        }
        const sumEl = $(`wv-summary-${acc}`);
        if (sumEl) {
            if (sumEl.hidden !== !show) sumEl.hidden = !show;
            if (sumEl.dataset.sumDensity !== cfg.density) sumEl.dataset.sumDensity = cfg.density;
            const sz = effectiveDock === 'bottom' ? Number(cfg.sizeBottom || 0) : Number(cfg.sizeSide || 0);
            if (!show || sz <= 0) {
                sumEl.style.width = '';
                sumEl.style.height = '';
            } else if (effectiveDock === 'bottom') {
                sumEl.style.width = '';
                sumEl.style.height = `${Math.max(86, Math.min(380, sz))}px`;
            } else {
                sumEl.style.height = '';
                sumEl.style.width = `${Math.max(160, Math.min(540, sz))}px`;
            }
        }
        const btn = document.querySelector(`[data-slot-act="summary"][data-slot="${acc}"]`);
        if (btn) {
            if (btn.hidden !== !embedded) btn.hidden = !embedded;
            btn.classList.toggle('active-toggle', show);
            const pressed = String(show);
            if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
            setText(btn, show ? 'Ocultar resumo' : 'Mostrar resumo');
        }
        applyWebviewZoom(acc);
    }
    const dockHint = $('gridDockHint');
    if (dockHint) {
        if (dockHint.hidden !== !anyAutoCollapsed) dockHint.hidden = !anyAutoCollapsed;
        const hintTxt = anyAutoCollapsed ? 'Janela estreita: exibindo embaixo' : '';
        if (dockHint.textContent !== hintTxt) dockHint.textContent = hintTxt;
    }
    requestAnimationFrame(() => {
        for (const acc of ACCOUNTS) applyWebviewZoom(acc);
        if (viewMode === 'grid') positionGridGutters(gridGutters);
    });
    window.hubUi?.renderWvSummaries?.();
}

function getEffectiveAccountOrder() {
    const base = [...gridState.order];
    if (accSortMode === 'manual') return base;
    const rankIndex = new Map(base.map((acc, idx) => [acc, idx]));
    const metricVal = (acc) => {
        const s = snapshots[acc] || {};
        if (accSortMode === 'level') return Number(s.trainer?.level || 0);
        if (accSortMode === 'pokeLevel') return Number(s.activePokemon?.level || 0);
        if (accSortMode === 'xp') return Number(s.stats?.xpPerHour || 0);
        if (accSortMode === 'profit') return Number(s.stats?.netGoldPerHour ?? s.stats?.goldPerHour ?? 0);
        return 0;
    };
    return [...ACCOUNTS].sort((a, b) => {
        if (accSortMode === 'name') {
            const cmp = accountNick(a).localeCompare(accountNick(b), 'pt-BR', { sensitivity: 'base' });
            if (cmp !== 0) return cmp;
        } else {
            const diff = metricVal(b) - metricVal(a);
            if (diff !== 0) return diff;
        }
        return (rankIndex.get(a) ?? a) - (rankIndex.get(b) ?? b);
    });
}

let lastTabOrderSig = '';
function applyAccountTabOrder() {
    const order = getEffectiveAccountOrder();
    const sig = `${accSortMode}|${order.join(',')}`;
    if (sig === lastTabOrderSig) return;
    lastTabOrderSig = sig;
    order.forEach((acc, idx) => {
        const tab = document.querySelector(`.acc-tab[data-acc="${acc}"]`);
        const slot = tab?.closest('.acc-tab-wrap') || tab;
        const nextOrder = String(idx);
        if (slot && slot.style.order !== nextOrder) slot.style.order = nextOrder;
    });
    const selTop = $('accSortSelect');
    if (selTop && selTop.value !== accSortMode) selTop.value = accSortMode;
    const selGrid = $('gridSortSelect');
    if (selGrid && selGrid.value !== accSortMode) selGrid.value = accSortMode;
}

function getVisibleGridOrder() {
    const visible = getEffectiveAccountOrder().filter((acc) => !gridState.hidden.includes(acc));
    if (!isFocusLayout() || !visible.includes(activeAccount)) return visible;
    return [activeAccount, ...visible.filter((acc) => acc !== activeAccount)];
}

function applySplitDock() {
    const ws = $('workspace');
    if (!ws) return;
    ws.classList.toggle('split-dock-right', splitDockMode === 'right');
    ws.classList.toggle('split-dock-hidden', splitDockMode === 'hidden');
    const reopen = $('btnReopenControlPane');
    if (reopen) reopen.classList.toggle('hidden', !(viewMode === 'split' && splitDockMode === 'hidden'));
    document.querySelectorAll('[data-split-dock]').forEach((b) => {
        const on = b.dataset.splitDock === splitDockMode;
        b.classList.toggle('active-toggle', on);
        if (b.getAttribute('role') === 'radio') b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
}

function clampSplit(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(0.8, Math.max(0.2, n)) : 0.5;
}

function loadGridState() {
    const st = {
        layout: '2x2',
        order: [...ACCOUNTS],
        hidden: [],
        max: 0,
        colSplit: 0.5,
        rowSplit: 0.5,
        colWeights: [1, 1, 1, 1],
        rowWeights: [1, 1, 1, 1],
    };
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(GRID_STATE_KEY) || 'null'); } catch { raw = null; }
    if (!raw || typeof raw !== 'object') return st;
    if (GRID_LAYOUTS.includes(raw.layout)) st.layout = raw.layout;
    if (Array.isArray(raw.order)) {
        const ord = raw.order.map(Number).filter((n) => ACCOUNTS.includes(n));
        if (new Set(ord).size === ACCOUNTS.length) st.order = ord;
    }
    if (Array.isArray(raw.hidden)) st.hidden = [...new Set(raw.hidden.map(Number).filter((n) => ACCOUNTS.includes(n)))];
    if (ACCOUNTS.includes(Number(raw.max))) st.max = Number(raw.max);
    st.colSplit = clampSplit(raw.colSplit);
    st.rowSplit = clampSplit(raw.rowSplit);
    const normWeights = (arr) => (Array.isArray(arr) && arr.length === 4
        ? arr.map((w) => (Number.isFinite(Number(w)) && Number(w) >= 0.2 ? Math.min(5, Number(w)) : 1))
        : [1, 1, 1, 1]);
    st.colWeights = normWeights(raw.colWeights);
    st.rowWeights = normWeights(raw.rowWeights);
    return st;
}

/**
 * Clique na aba da conta com a grade aberta: a conta clicada entra no lugar de quem está em foco.
 * Maximizada: troca a tela maximizada. Layout Foco: troca a tela grande (1 + 3 vira 2 + 3).
 * Outros layouts: uma conta oculta entra no lugar da conta ativa.
 */
function focusAccountInGrid(acc) {
    if (viewMode !== 'grid' || !ACCOUNTS.includes(acc)) return;
    const visible = getVisibleGridOrder();
    const swapWith = (cur) => {
        if (!cur || cur === acc) return false;
        const order = [...gridState.order];
        const i = order.indexOf(acc);
        const j = order.indexOf(cur);
        if (i < 0 || j < 0) return false;
        [order[i], order[j]] = [order[j], order[i]];
        gridState.order = order;
        if (gridState.hidden.includes(acc)) {
            gridState.hidden = [...gridState.hidden.filter((a) => a !== acc), cur];
        }
        return true;
    };
    let changed = false;
    if (gridState.max && visible.includes(gridState.max)) {
        if (gridState.max !== acc) {
            gridState.max = acc;
            gridState.hidden = gridState.hidden.filter((a) => a !== acc);
            changed = true;
        }
    } else if (gridState.hidden.includes(acc)) {
        const replacement = isFocusLayout() || !visible.includes(activeAccount) ? visible[0] : activeAccount;
        changed = swapWith(replacement);
        if (!changed && !visible.length) {
            gridState.hidden = gridState.hidden.filter((a) => a !== acc);
            changed = true;
        }
    }
    if (!changed) return;
    saveGridState();
    applyGridLayout();
    renderGridToolbar();
}

function saveGridState() {
    try { localStorage.setItem(GRID_STATE_KEY, JSON.stringify(gridState)); } catch { /* ignore */ }
}

function accountNick(acc) {
    const s = snapshots[acc];
    if (s?.trainer?.nick && s.trainer.nick !== '-') return s.trainer.nick;
    return s?.session?.nick || `Conta ${acc}`;
}

function applyGridLayout() {
    const stage = $('browserStage');
    if (!stage) return;
    const inGrid = viewMode === 'grid';
    if (!inGrid) {
        delete stage.dataset.layout;
        stage.style.gridTemplateColumns = '';
        stage.style.gridTemplateRows = '';
        for (const acc of ACCOUNTS) {
            const el = $(`wv-slot-${acc}`);
            if (!el) continue;
            el.style.gridRow = '';
            el.style.gridColumn = '';
            el.classList.remove('grid-hidden');
            el.classList.remove('grid-featured');
        }
        positionGridGutters({ v: false, h: false });
        return;
    }

    let visible = getVisibleGridOrder();
    if (gridState.max && visible.includes(gridState.max)) {
        visible = [gridState.max];
    } else {
        gridState.max = 0;
    }
    const n = visible.length;
    const cs = gridState.colSplit;
    const rs = gridState.rowSplit;
    // --cell-min-w/--cell-min-h (CSS) ficam em 0: todas as telas dividem a área e a grade nunca rola.
    const frC = (a) => `minmax(var(--cell-min-w, 0px), ${a.toFixed(3)}fr)`;
    const frR = (a) => `minmax(var(--cell-min-h, 0px), ${a.toFixed(3)}fr)`;
    const place = new Map(); // conta -> [linha, coluna] (linha 1 e a barra de ferramentas)
    let cols = 'minmax(0, 1fr)';
    let rows = 'minmax(0, 1fr)';
    const gutters = { v: false, h: false, multiV: 0, multiH: 0 };

    if (n <= 1) {
        if (n === 1) place.set(visible[0], ['2', '1']);
    } else if (gridState.layout === 'cols') {
        cols = visible.map((_, i) => frC(gridState.colWeights[i] || 1)).join(' ');
        visible.forEach((acc, i) => place.set(acc, ['2', String(i + 1)]));
        gutters.multiV = Math.max(0, n - 1);
    } else if (gridState.layout === 'rows') {
        rows = visible.map((_, i) => frR(gridState.rowWeights[i] || 1)).join(' ');
        visible.forEach((acc, i) => place.set(acc, [String(i + 2), '1']));
        gutters.multiH = Math.max(0, n - 1);
    } else if (gridState.layout === 'wide') {
        // Destaque no topo: a primeira tela ocupa a faixa de cima, as demais ficam lado a lado embaixo.
        cols = `repeat(${n - 1}, ${frC(1)})`;
        rows = `${frR(rs)} ${frR(1 - rs)}`;
        place.set(visible[0], ['2', `1 / ${n}`]);
        visible.slice(1).forEach((acc, i) => place.set(acc, ['3', String(i + 1)]));
        gutters.h = n >= 3;
    } else if (isFocusLayout()) {
        cols = `${frC(cs)} ${frC(1 - cs)}`;
        rows = `repeat(${n - 1}, ${frR(1)})`;
        place.set(visible[0], [`2 / ${n + 1}`, '1']);
        visible.slice(1).forEach((acc, i) => place.set(acc, [String(i + 2), '2']));
        gutters.v = true;
    } else {
        const rowCount = Math.ceil(n / 2);
        cols = `${frC(cs)} ${frC(1 - cs)}`;
        rows = rowCount === 2 ? `${frR(rs)} ${frR(1 - rs)}` : frR(1);
        visible.forEach((acc, i) => {
            const spanAll = n === 3 && i === 2;
            place.set(acc, [String(Math.floor(i / 2) + 2), spanAll ? '1 / -1' : String((i % 2) + 1)]);
        });
        gutters.v = true;
        gutters.h = rowCount === 2;
    }

    stage.dataset.layout = n <= 1 ? 'single' : gridState.layout;
    stage.style.gridTemplateColumns = cols;
    stage.style.gridTemplateRows = n > 0 ? `auto ${rows}` : 'auto';
    for (const acc of ACCOUNTS) {
        const el = $(`wv-slot-${acc}`);
        if (!el) continue;
        const p = place.get(acc);
        el.classList.toggle('grid-hidden', !p);
        el.classList.toggle('grid-featured', n > 1 && isFocusLayout() && visible[0] === acc);
        el.style.gridRow = p ? p[0] : '';
        el.style.gridColumn = p ? p[1] : '';
    }
    const hint = $('gridHint');
    if (hint) {
        hint.textContent = n === 0
            ? 'Todas as telas estão ocultas: clique numa conta em Ocultas para trazer de volta.'
            : gridState.max
                ? 'Tela maximizada: use "Voltar à grade" na barra dela para ver as outras contas.'
                : 'Arraste a barra de uma tela para trocar de lugar · arraste a divisória para redimensionar';
    }
    requestAnimationFrame(() => positionGridGutters(gutters));
}

function positionGridGutters(gutters) {
    gridGutters = gutters;
    const stage = $('browserStage');
    const gv = $('gridGutterV');
    const gh = $('gridGutterH');
    if (!stage || !gv || !gh) return;
    gv.hidden = !gutters.v;
    gh.hidden = !gutters.h;
    const sr = stage.getBoundingClientRect();
    // a grade pode rolar (tela mínima respeitada): as divisórias moram no conteúdo, não na janela
    const sx = stage.scrollLeft;
    const sy = stage.scrollTop;
    const contentW = Math.max(sr.width, stage.scrollWidth);
    const contentH = Math.max(sr.height, stage.scrollHeight);
    const visible = getVisibleGridOrder();
    const rect = (acc) => $(`wv-slot-${acc}`)?.getBoundingClientRect();
    // topo da área das telas (a barra de ferramentas fica fixa ao rolar, então não serve de régua)
    const firstRect = visible.length ? rect(visible[0]) : null;
    const tb = $('gridToolbar')?.getBoundingClientRect();
    const top = (firstRect ? firstRect.top - 4 : (tb ? tb.bottom : sr.top)) - sr.top + sy;
    if (gutters.v && visible.length >= 2) {
        const a = rect(visible[0]);
        const b = rect(visible[1]);
        if (a && b) {
            gv.style.left = `${(a.right + b.left) / 2 - sr.left + sx}px`;
            gv.style.top = `${top}px`;
            gv.style.height = `${contentH - top - 8}px`;
        }
    }
    if (gutters.h && visible.length >= 3) {
        const a = rect(visible[0]);
        const c = rect(visible[2]);
        if (a && c) {
            gh.style.top = `${(a.bottom + c.top) / 2 - sr.top + sy}px`;
            gh.style.left = '8px';
            gh.style.width = `${contentW - 16}px`;
        }
    }
    for (let idx = 0; idx < 3; idx++) {
        let dv = stage.querySelector(`.grid-gutter.dyn.v[data-idx="${idx}"]`);
        if (idx < (gutters.multiV || 0) && visible.length > idx + 1) {
            if (!dv) {
                dv = document.createElement('div');
                dv.className = 'grid-gutter v dyn';
                dv.dataset.idx = String(idx);
                dv.title = 'Arraste para mudar a largura · duplo clique iguala';
                wireMultiGridGutter(dv, 'v', idx);
                stage.appendChild(dv);
            }
            const a = rect(visible[idx]);
            const b = rect(visible[idx + 1]);
            dv.hidden = !(a && b);
            if (a && b) {
                dv.style.left = `${(a.right + b.left) / 2 - sr.left + sx}px`;
                dv.style.top = `${top}px`;
                dv.style.height = `${contentH - top - 8}px`;
            }
        } else if (dv) {
            dv.hidden = true;
        }
        let dh = stage.querySelector(`.grid-gutter.dyn.h[data-idx="${idx}"]`);
        if (idx < (gutters.multiH || 0) && visible.length > idx + 1) {
            if (!dh) {
                dh = document.createElement('div');
                dh.className = 'grid-gutter h dyn';
                dh.dataset.idx = String(idx);
                dh.title = 'Arraste para mudar a altura · duplo clique iguala';
                wireMultiGridGutter(dh, 'h', idx);
                stage.appendChild(dh);
            }
            const a = rect(visible[idx]);
            const b = rect(visible[idx + 1]);
            dh.hidden = !(a && b);
            if (a && b) {
                dh.style.top = `${(a.bottom + b.top) / 2 - sr.top + sy}px`;
                dh.style.left = '8px';
                dh.style.width = `${contentW - 16}px`;
            }
        } else if (dh) {
            dh.hidden = true;
        }
    }
}

function wireMultiGridGutter(el, axis, idx) {
    el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        const stage = $('browserStage');
        const visible = getEffectiveAccountOrder().filter((acc) => !gridState.hidden.includes(acc));
        const aEl = $(`wv-slot-${visible[idx]}`);
        const bEl = $(`wv-slot-${visible[idx + 1]}`);
        if (!aEl || !bEl) return;
        const weights = axis === 'v' ? gridState.colWeights : gridState.rowWeights;
        const ar = aEl.getBoundingClientRect();
        const br = bEl.getBoundingClientRect();
        const sizeA = axis === 'v' ? ar.width : ar.height;
        const sizeB = axis === 'v' ? br.width : br.height;
        const totalSize = sizeA + sizeB;
        if (totalSize <= 10) return;
        const wA = weights[idx] || 1;
        const wB = weights[idx + 1] || 1;
        const totalWeight = wA + wB;
        const startCoord = axis === 'v' ? ev.clientX : ev.clientY;
        stage.classList.add('resizing');
        stage.classList.toggle('row', axis === 'h');
        try { el.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
        const move = (e) => {
            const delta = (axis === 'v' ? e.clientX : e.clientY) - startCoord;
            const minSz = totalSize * 0.14;
            const nextA = Math.max(minSz, Math.min(totalSize - minSz, sizeA + delta));
            const ratio = nextA / totalSize;
            weights[idx] = totalWeight * ratio;
            weights[idx + 1] = totalWeight * (1 - ratio);
            applyGridLayout();
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            stage.classList.remove('resizing', 'row');
            saveGridState();
            applySummaryLayout();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => {
        if (axis === 'v') gridState.colWeights = [1, 1, 1, 1];
        else gridState.rowWeights = [1, 1, 1, 1];
        saveGridState();
        applyGridLayout();
        applySummaryLayout();
    });
}

function wireSummaryResizers() {
    document.querySelectorAll('.wv-sum-resizer[data-sum-resize]').forEach((rz) => {
        const acc = Number(rz.dataset.sumResize);
        rz.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            const bucket = getSlotSidebarBucket();
            const cfg = slotSidebarState[bucket]?.[acc];
            const slot = $(`wv-slot-${acc}`);
            const sumEl = $(`wv-summary-${acc}`);
            const stage = $('browserStage');
            if (!cfg || !sumEl || cfg.dock === 'off') return;
            const dock = getEffectiveSummaryDock(slot, cfg.dock);
            const rect = sumEl.getBoundingClientRect();
            const startX = ev.clientX;
            const startY = ev.clientY;
            const startW = rect.width;
            const startH = rect.height;
            stage?.classList.add('resizing');
            stage?.classList.toggle('row', dock === 'bottom');
            try { rz.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
            const move = (e) => {
                if (dock === 'bottom') {
                    cfg.sizeBottom = Math.round(Math.max(86, Math.min(380, startH - (e.clientY - startY))));
                } else {
                    const delta = dock === 'left' ? (e.clientX - startX) : (startX - e.clientX);
                    cfg.sizeSide = Math.round(Math.max(160, Math.min(540, startW + delta)));
                }
                applySummaryLayout();
            };
            const up = () => {
                rz.removeEventListener('pointermove', move);
                rz.removeEventListener('pointerup', up);
                rz.removeEventListener('pointercancel', up);
                stage?.classList.remove('resizing', 'row');
                saveSlotSidebarState();
            };
            rz.addEventListener('pointermove', move);
            rz.addEventListener('pointerup', up);
            rz.addEventListener('pointercancel', up);
        });
        rz.addEventListener('dblclick', () => {
            const bucket = getSlotSidebarBucket();
            const cfg = slotSidebarState[bucket]?.[acc];
            if (cfg) {
                const slot = $(`wv-slot-${acc}`);
                const dock = getEffectiveSummaryDock(slot, cfg.dock);
                if (dock === 'bottom') cfg.sizeBottom = 0;
                else cfg.sizeSide = 0;
                saveSlotSidebarState();
                applySummaryLayout();
            }
        });
    });
}

function wireGridGutter(el, axis) {
    if (!el) return;
    el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        const stage = $('browserStage');
        stage.classList.add('resizing');
        stage.classList.toggle('row', axis === 'h');
        try { el.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
        const move = (e) => {
            const r = stage.getBoundingClientRect();
            if (axis === 'v') {
                gridState.colSplit = clampSplit((e.clientX - r.left + stage.scrollLeft - 8) / Math.max(1, Math.max(r.width, stage.scrollWidth) - 16));
            } else {
                const first = $('wv-slot-' + getEffectiveAccountOrder().find((a) => !gridState.hidden.includes(a)))?.getBoundingClientRect();
                const top = first ? first.top : $('gridToolbar').getBoundingClientRect().bottom + 8;
                const contentBottom = r.top - stage.scrollTop + Math.max(r.height, stage.scrollHeight);
                gridState.rowSplit = clampSplit((e.clientY - top) / Math.max(1, contentBottom - 8 - top));
            }
            applyGridLayout();
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            stage.classList.remove('resizing', 'row');
            saveGridState();
            applySummaryLayout();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => {
        if (axis === 'v') gridState.colSplit = 0.5;
        else gridState.rowSplit = 0.5;
        saveGridState();
        applyGridLayout();
        applySummaryLayout();
    });
}

function wireGridDrag() {
    const stage = $('browserStage');
    for (const acc of ACCOUNTS) {
        const slot = $(`wv-slot-${acc}`);
        const bar = slot?.querySelector('.wv-bar');
        if (!slot || !bar) continue;
        bar.addEventListener('pointerdown', (ev) => {
            if (viewMode !== 'grid' || ev.button !== 0 || ev.target.closest('button, a, input, select, .wv-options')) return;
            const { pointerId, clientX, clientY } = ev;
            let order = null;
            let target = null;
            const findTarget = (e) => ACCOUNTS.find((id) => {
                const candidate = $(`wv-slot-${id}`);
                if (id === acc || !candidate || candidate.classList.contains('grid-hidden')) return false;
                const rect = candidate.getBoundingClientRect();
                return e.clientX >= rect.left && e.clientX < rect.right && e.clientY >= rect.top && e.clientY < rect.bottom;
            });
            const move = (e) => {
                if (e.pointerId !== pointerId) return;
                if (!order) {
                    if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return;
                    order = isFocusLayout() ? getVisibleGridOrder() : getEffectiveAccountOrder();
                }
                stage.classList.add('dragging');
                slot.classList.add('drag-src');
                target?.classList.remove('drag-over');
                target = $(`wv-slot-${findTarget(e)}`);
                target?.classList.add('drag-over');
            };
            const end = (e) => {
                if (e.pointerId !== pointerId) return;
                bar.removeEventListener('pointermove', move);
                bar.removeEventListener('pointerup', end);
                bar.removeEventListener('pointercancel', end);
                bar.removeEventListener('lostpointercapture', end);
                target?.classList.remove('drag-over');
                slot.classList.remove('drag-src');
                stage.classList.remove('dragging');
                if (!order || e.type !== 'pointerup') return;
                const destination = findTarget(e);
                if (!destination) return;
                const index = order.indexOf(destination);
                order.splice(order.indexOf(acc), 1);
                order.splice(index, 0, acc);
                let visibleIndex = 0;
                gridState.order = isFocusLayout()
                    ? gridState.order.map((id) => gridState.hidden.includes(id) ? id : order[visibleIndex++])
                    : order;
                accSortMode = 'manual';
                saveAccSortMode();
                saveGridState();
                if (isFocusLayout()) selectAccount(order[0]);
                applyAccountTabOrder();
                applyGridLayout();
                renderGridToolbar();
            };
            bar.setPointerCapture(pointerId);
            bar.addEventListener('pointermove', move);
            bar.addEventListener('pointerup', end);
            bar.addEventListener('pointercancel', end);
            bar.addEventListener('lostpointercapture', end);
        });
    }
}

function wireAccountTabDrag() {
    const nav = $('accountTabs');
    if (!nav) return;
    let dragAcc = 0;
    const clearTabMarks = () => {
        nav.querySelectorAll('.acc-tab.tab-drag-src, .acc-tab.tab-drag-over').forEach((el) => {
            el.classList.remove('tab-drag-src', 'tab-drag-over');
        });
    };
    nav.querySelectorAll('.acc-tab[data-acc]').forEach((tab) => {
        const acc = Number(tab.dataset.acc);
        tab.addEventListener('dragstart', (ev) => {
            dragAcc = acc;
            ev.dataTransfer.effectAllowed = 'move';
            try { ev.dataTransfer.setData('text/plain', String(acc)); } catch { /* ignore */ }
            tab.classList.add('tab-drag-src');
        });
        tab.addEventListener('dragend', () => {
            dragAcc = 0;
            clearTabMarks();
        });
        tab.addEventListener('dragover', (ev) => {
            if (!dragAcc || dragAcc === acc) return;
            ev.preventDefault();
            ev.dataTransfer.dropEffect = 'move';
            tab.classList.add('tab-drag-over');
        });
        tab.addEventListener('dragleave', (ev) => {
            if (!tab.contains(ev.relatedTarget)) tab.classList.remove('tab-drag-over');
        });
        tab.addEventListener('drop', (ev) => {
            ev.preventDefault();
            const from = dragAcc;
            dragAcc = 0;
            clearTabMarks();
            if (!from || from === acc) return;
            const order = getEffectiveAccountOrder();
            const i = order.indexOf(from);
            const j = order.indexOf(acc);
            if (i < 0 || j < 0) return;
            [order[i], order[j]] = [order[j], order[i]];
            gridState.order = order;
            accSortMode = 'manual';
            saveAccSortMode();
            saveGridState();
            applyAccountTabOrder();
            if (viewMode === 'grid') applyGridLayout();
            renderPanelsGrid();
        });
    });
}

function renderPvpAutoTeamSummary(anchor, status) {
    if (!anchor) return;
    let section = anchor.nextElementSibling;
    if (!section?.classList.contains('pvp-auto-team')) {
        if (!status) return;
        section = document.createElement('div');
        section.className = 'pvp-auto-team';
        section.dataset.monitorBlock = 'pvp';
        anchor.after(section);
    }
    if (section.hidden !== !status) section.hidden = !status;
    if (!status) return;
    const t = (label) => window.nexoI18n?.t(label) || label;
    const members = Array.isArray(status.members) ? status.members : [];
    const label = ({
        loading: 'Aguardando dados da arena',
        catalog: 'Aguardando poder de arena',
        empty: 'Sem Pokémon elegíveis',
        pending: 'Escalação pendente',
        confirmed: 'Escalação confirmada',
        locked: 'Formação em espera no jogo',
        rotation: 'Rodízio do jogo no controle',
    })[status.phase] || 'Aguardando dados da arena';
    const until = status.phase === 'locked' && status.until
        ? ` · ${new Date(status.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
    const rows = members.map((member) => `<li><span>${escapeHtml(member.name)}</span><b>${fmtNum(member.power)}</b></li>`).join('');
    const signature = JSON.stringify([t(label), t('Detalhes'), t('Poder de arena'), rows, until]);
    if (section.dataset.sig === signature) return;
    section.dataset.sig = signature;
    const open = Boolean(section.querySelector('details[open]'));
    setHtml(section, `<span>${escapeHtml(t(label))}${until}${members.length ? ` · ${members.length}` : ''}</span>${rows
        ? `<details${open ? ' open' : ''}><summary>${escapeHtml(t('Detalhes'))}</summary><ol aria-label="${escapeHtml(t('Poder de arena'))}">${rows}</ol></details>` : ''}`);
}

function renderGridToolbar() {
    const layoutSelect = $('compactGridLayout');
    if (layoutSelect) {
        if (layoutSelect.value !== gridState.layout) layoutSelect.value = gridState.layout;
        const hideSel = viewMode !== 'grid';
        if (layoutSelect.hidden !== hideSel) layoutSelect.hidden = hideSel;
        const lbl = $('compactGridLabel');
        if (lbl && lbl.hidden !== hideSel) lbl.hidden = hideSel;
    }
    document.querySelectorAll('[data-grid-layout]').forEach((b) => {
        const active = b.dataset.gridLayout === gridState.layout;
        b.classList.toggle('active', active);
        if (b.getAttribute('aria-pressed') !== String(active)) b.setAttribute('aria-pressed', String(active));
        if (active) setText($('gridLayoutName'), b.textContent.trim());
    });
    const wrap = $('gridHiddenWrap');
    const chips = $('gridHiddenChips');
    const chipsSig = gridState.hidden.map((acc) => `${acc}:${accountNick(acc)}`).join('|');
    if (wrap && chips && chips.__nexoSig !== chipsSig) {
        chips.__nexoSig = chipsSig;
        wrap.hidden = gridState.hidden.length === 0;
        chips.replaceChildren(...gridState.hidden.map((acc) => {
            const b = document.createElement('button');
            b.type = 'button';
            setClass(b, 'grid-chip');
            b.dataset.gridShow = String(acc);
            b.title = 'Mostrar de novo na grade';
            setText(b, `+ ${acc}. ${accountNick(acc)}`);
            return b;
        }));
    }
    const muteBtn = $('btnGridMuteAll');
    if (muteBtn) {
        const embedded = [...webviews.keys()];
        const anyOn = embedded.some((acc) => !isAccountMuted(acc));
        setDisabled(muteBtn, embedded.length === 0);
        setHtml(muteBtn, `${anyOn ? ICON_SOUND_OFF : ICON_SOUND_ON}<span class="btn-txt">${anyOn ? 'Silenciar todas' : 'Ligar som de todas'}</span>`);
        muteBtn.title = embedded.length === 0 ? 'Nenhum jogo aberto na grade' : 'Silencia ou liga o som de todas as telas de jogo';
    }
    for (const acc of ACCOUNTS) {
        const feature = document.querySelector(`[data-slot-act="feature"][data-slot="${acc}"]`);
        if (feature) {
            const featured = $(`wv-slot-${acc}`)?.classList.contains('grid-featured');
            feature.hidden = !isFocusLayout() || Boolean(gridState.max);
            feature.disabled = Boolean(featured);
            setText(feature, featured ? 'Conta em destaque' : 'Destacar esta conta');
        }
        const mb = document.querySelector(`[data-slot-act="max"][data-slot="${acc}"]`);
        if (!mb) continue;
        const on = gridState.max === acc;
        const pressed = String(on);
        if (mb.getAttribute('aria-pressed') !== pressed) {
            const label = on ? 'Voltar à grade' : 'Maximizar tela';
            mb.title = label;
            mb.setAttribute('aria-label', `${label} da Conta ${acc}`);
            mb.setAttribute('aria-pressed', pressed);
            setHtml(mb, window.nexoIcons.icon(on ? 'minimize' : 'maximize'));
        }
        mb.classList.toggle('active-toggle', on);
    }
}

function isAccountMuted(acc) {
    return audioState.get(acc)?.muted !== false;
}

function setAccountMuted(acc, muted) {
    const wv = webviews.get(acc);
    if (!wv) return;
    const st = audioState.get(acc) || { muted: true, playing: false };
    st.muted = Boolean(muted);
    audioState.set(acc, st);
    try { wv.setAudioMuted(st.muted); } catch { /* antes do dom-ready: o dom-ready aplica */ }
    updateAudioIndicators(acc);
}

function updateAudioIndicators(acc) {
    const embedded = webviews.has(acc);
    const st = audioState.get(acc) || { muted: true, playing: false };
    const playing = embedded && st.playing;
    const tip = `${st.muted ? 'Mudo' : 'Som ligado'}${playing ? ' · tocando agora' : ''} · clique para ${st.muted ? 'ativar o som' : 'silenciar'}`;
    const tabIcon = $(`tabAudio-${acc}`);
    if (tabIcon) {
        tabIcon.hidden = !embedded;
        setHtml(tabIcon, st.muted ? ICON_SOUND_OFF : ICON_SOUND_ON);
        tabIcon.classList.toggle('is-muted', st.muted);
        tabIcon.classList.toggle('is-playing', playing && !st.muted);
        tabIcon.title = tip;
        tabIcon.setAttribute('aria-label', tip);
    }
    const btn = $(`slotAudio-${acc}`);
    if (btn) {
        btn.hidden = !embedded;
        setHtml(btn, `${st.muted ? ICON_SOUND_OFF : ICON_SOUND_ON}<span>${st.muted ? 'Ativar som' : 'Silenciar'}</span>`);
        btn.classList.toggle('is-muted', st.muted);
        btn.classList.toggle('is-playing', playing && !st.muted);
        btn.title = tip;
    }
    renderGridToolbar();
}

const PANEL_CARD_HTML = `
  <header class="pcard-head" data-pc-act="select" title="Selecionar esta conta">
    <span class="acc-dot"></span>
    <div class="pcard-id"><b class="pcard-nick"></b><span class="pcard-sub"></span></div>
    <span class="pcard-badge"></span>
  </header>
  <div class="pcard-body">
  <div class="pcard-warn" hidden></div>
  <div class="pcard-overview">
  <div class="pcard-poke">
    <div class="pcard-sprite">?</div>
    <div class="pcard-poke-info">
      <div class="pcard-poke-name"></div>
      <div class="pcard-hp"><i></i></div>
      <div class="pcard-hp-txt"></div>
      <div class="pcard-xp wv-sum-bar-row" hidden><span class="wv-sum-bar-lbl">XP</span><div class="wv-sum-xp"><i></i></div><span class="wv-sum-bar-pct"></span></div>
    </div>
    <div class="pcard-poke-side">
      <div class="pcard-pvp" hidden></div>
      <div class="pcard-buffs" hidden></div>
    </div>
  </div>
  <dl class="pcard-stats"></dl>
  </div>
  <div class="pcard-drops"></div>
  <div class="pcard-actions">
    <button type="button" class="btn sm" data-pc-act="run"></button>
    <button type="button" class="btn sm" data-pc-act="panel" title="Painel completo" aria-label="Painel completo">Painel</button>
    <button type="button" class="btn sm teal" data-pc-act="game">Abrir jogo</button>
    <button type="button" class="btn sm pcard-settings" data-open-settings="automation" title="Configurar conta" aria-label="Configurar conta">${window.nexoIcons?.icon?.('sliders') || '<span aria-hidden="true">⚙</span>'}<span class="pcard-settings-lbl">Configurar</span></button>
  </div>
  </div>`;

function renderPanelsGrid() {
    const box = $('panelsGrid');
    if (!box || viewMode !== 'panels-grid') return;
    const order = getEffectiveAccountOrder();
    const want = order.join(',');
    if (box.dataset.order !== want) {
        box.dataset.order = want;
        box.replaceChildren(...order.map((acc) => {
            const card = document.createElement('article');
            setClass(card, 'pcard');
            card.dataset.acc = String(acc);
            card.innerHTML = PANEL_CARD_HTML;
            card.querySelector('[data-open-settings]').dataset.settingsAccount = String(acc);
            return card;
        }));
    }
    for (const card of box.children) {
        const acc = Number(card.dataset.acc);
        const s = snapshots[acc] || {};
        const t = s.trainer || {};
        const st = s.stats || {};
        const status = s.status || 'disconnected';
        const hunt = confirmedHunt(s);
        const warns = Array.isArray(s.modeWarnings) ? s.modeWarnings : [];
        card.classList.toggle('active', acc === activeAccount);
        card.classList.toggle('is-idle', !RUNNING_STATUSES.includes(status));
        setClass(card.querySelector('.acc-dot'), `acc-dot ${status}`);
        setText(card.querySelector('.pcard-nick'), `${acc}. ${accountNick(acc)}`);
        setText(card.querySelector('.pcard-sub'), [STATUS_LABELS[status] || status.toUpperCase(), hunt].filter(Boolean).join(' · '));
        setText(card.querySelector('.pcard-badge'), `Nv ${t.level || 0} · ${fmtNum(t.gold)} gold`);
        const warnEl = card.querySelector('.pcard-warn');
        // Conta com erro mostra o motivo; os outros avisos ficam na dica
        const errText = status === 'error' ? (s.lastError || 'Conta com erro. Veja a Atividade.') : '';
        warnEl.hidden = !errText && warns.length === 0;
        warnEl.classList.toggle('err', Boolean(errText));
        setText(warnEl, warnEl.hidden ? '' : `⚠ ${errText || warns.map((w) => w.title).join(' · ')}`);
        const warnTip = [errText, ...warns.map((w) => [w.title, w.detail].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
        if (warnEl.title !== warnTip) warnEl.title = warnTip;

        const pk = s.activePokemon;
        const spriteBox = card.querySelector('.pcard-sprite');
        const pkDex = pk ? resolvePokemonSpriteDex(pk.speciesId, pk.name, pk.spriteDex) : 0;
        const spKey = pkDex > 0 ? `${pkDex}:${pk.shiny ? 1 : 0}` : '';
        if (spriteBox.dataset.key !== spKey) {
            spriteBox.dataset.key = spKey;
            spriteBox.classList.toggle('shiny', Boolean(pk?.shiny));
            const url = spKey ? pokemonSpriteUrl(pk.speciesId, Boolean(pk.shiny), pkDex, pk.name) : '';
            if (url) {
                const img = document.createElement('img');
                img.src = url;
                img.alt = '';
                img.dataset.spriteDex = String(pkDex);
                img.dataset.spriteShiny = pk.shiny ? '1' : '0';
                img.dataset.spriteStep = '0';
                img.dataset.spriteFallbackText = '?';
                spriteBox.replaceChildren(img);
            } else {
                setText(spriteBox, '?');
            }
        }
        const pct = pk ? Math.max(0, Math.min(100, Number(pk.hpPercent) || 0)) : 0;
        setText(card.querySelector('.pcard-poke-name'), pk ? `${pk.shiny ? '★ ' : ''}${pk.name} Nv ${pk.level}` : 'Aguardando Pokémon');
        const fill = card.querySelector('.pcard-hp i');
        fill.style.width = `${pct}%`;
        fill.style.background = pct > 55 ? 'var(--green)' : pct > 25 ? 'var(--amber)' : 'var(--red)';
        setText(card.querySelector('.pcard-hp-txt'), pk ? `${fmtNum(pk.hp)} / ${fmtNum(pk.maxHp)} HP (${pct}%)` : '');

        const xpd = activePokemonXp(acc, pk);
        const xpPct = xpd && Number.isFinite(xpd.pct) ? Math.max(0, Math.min(100, xpd.pct)) : null;
        const xpRow = card.querySelector('.pcard-xp');
        if (xpRow) {
            xpRow.hidden = xpPct === null;
            if (xpPct !== null) {
                xpRow.title = xpd.max > 0 ? `${fmtNum(xpd.cur)} / ${fmtNum(xpd.max)} XP (${Math.round(xpPct)}%)` : `XP ${Math.round(xpPct)}%`;
                const xpFill = xpRow.querySelector('.wv-sum-xp i');
                if (xpFill) xpFill.style.width = `${xpPct.toFixed(1)}%`;
                const xpPctEl = xpRow.querySelector('.wv-sum-bar-pct');
                if (xpPctEl) setText(xpPctEl, `${Math.round(xpPct)}%`);
            }
        }

        const pvpm = s.gameIntel?.pvpMeta;
        const pvpMon = pvpm?.monitor;
        const pvpPr = Number(pvpm?.rankIntel?.pr || 0);
        const pvpQueued = Boolean(pvpMon?.queued || pvpm?.rankIntel?.inQueue);
        const pvpQueueCfg = Boolean(s.config?.pvpQueueEnabled);
        const hasPvpData = Boolean(pvpQueued || pvpPr > 0 || pvpMon?.rankLabel || pvpMon?.games > 0 || pvpQueueCfg);
        const pvpBox = card.querySelector('.pcard-pvp');
        if (pvpBox) {
            pvpBox.hidden = !hasPvpData;
            if (hasPvpData) {
                const pvpSig = [pvpQueued, pvpQueueCfg, pvpPr, pvpMon?.rankLabel, pvpMon?.games, pvpMon?.wins, pvpMon?.losses, pvpMon?.netPr].join(':');
                if (pvpBox.dataset.sig !== pvpSig) {
                    pvpBox.dataset.sig = pvpSig;
                    const ico = window.nexoIcons?.icon?.('swords') || '';
                    const score = pvpMon?.games > 0
                        ? `<span class="pvp-score" title="${fmtNum(pvpMon.wins)} vitórias / ${fmtNum(pvpMon.losses)} derrotas"><span class="pvp-w" aria-label="vitórias">${fmtNum(pvpMon.wins)}</span><span class="pvp-l" aria-label="derrotas">${fmtNum(pvpMon.losses)}</span></span>`
                        : '';
                    const pill = pvpQueued
                        ? '<span class="pvp-pill on" title="Na fila"><span class="sr-only">Na fila</span></span>'
                        : (pvpQueueCfg
                            ? '<span class="pvp-pill wait" title="Aguardando fila"><span class="sr-only">Aguardando</span></span>'
                            : '<span class="pvp-pill off" title="Fora da fila"><span class="sr-only">Fora da fila</span></span>');
                    const rankBadge = window.nexoIcons?.rankBadge?.(pvpMon?.rankLabel) || (pvpMon?.rankLabel ? `<b class="pvp-rank" data-liga="${String(pvpMon.rankLabel).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')}">${escapeHtml(pvpMon.rankLabel)}</b>` : '');
                    const leadIco = rankBadge || `<span class="pvp-ttl" title="PvP">${ico}</span>`;
                    pvpBox.innerHTML = `<div class="wv-sum-pvp" data-monitor-block="pvp">${leadIco}${pvpPr > 0 ? `<b class="pvp-pr">${fmtNum(pvpPr)} PR</b>` : ''}${score}${pill}<button type="button" class="wv-pvp-hide" data-monitor-hide="pvp" title="Ocultar barra de PvP (reative em Exibir)" aria-label="Ocultar barra de PvP">×</button></div>`;
                }
            }
        }
        const metricsApi = getMetricsApi();
        const m = metricsApi.normalizeAccountMetrics(st);
        const shinyVal = m.shiniesSeen > m.shiniesCaptured
            ? `${fmtNum(m.shiniesCaptured)}/${fmtNum(m.shiniesSeen)}`
            : fmtNum(m.shiniesCaptured);
        const avgKillVal = st.avgKillSec > 0
            ? `${String(st.avgKillSec).replace('.', ',')}s`
            : (m.secPerKill > 0 ? `${m.secPerKill.toFixed(1).replace('.', ',')}s` : '-');
        const capPctVal = m.kills > 0
            ? `${m.capturePerKillPct.toFixed(1).replace(/\.0$/, '').replace('.', ',')}%`
            : '-';
        const xpSess = metricsApi.fmtCompact(st.xpGained || 0);
        const xpTrH = metricsApi.fmtCompact(st.xpTrainerPerHour || 0);
        const lvUp = Number(st.levelsGained?.pokemon || 0);
        const lvTr = Number(st.levelsGained?.trainer || 0);
        const lvSub = `${lvUp > 0 ? ` · Pokémon +${fmtNum(lvUp)} nív.` : ''}${lvTr > 0 ? ` · Treinador +${fmtNum(lvTr)} nív.` : ''}`;
        const goldSess = metricsApi.signedCompact(Number(st.netGold ?? st.goldGained ?? 0));
        const tiles = [
            ['XP/h', metricsApi.fmtCompact(m.xpPerHour), 'rate-xp', `Treinador ${xpTrH}/h · Sessão ${xpSess}${lvSub}`, 'xpRate'],
            ['Lucro/h', metricsApi.signedCompact(m.netGoldPerHour), m.netGoldPerHour < 0 ? 'rate-profit neg' : 'rate-profit', `Sessão ${goldSess} · gasto ${metricsApi.fmtCompact(st.spentGold || 0)}`, 'goldRate'],
            ['Capturas por abate', capPctVal, '', '', 'capPerKill'],
            ['Abates', fmtNum(m.kills), '', '', ''],
            ['Capturas', fmtNum(m.captures), '', '', ''],
            ['Shinies', shinyVal, '', '', ''],
            ['Tempo por abate', avgKillVal, '', '', ''],
            ['Tempo ativo', fmtUptime(st.uptimeSec), '', '', ''],
        ];
        const statsEl = card.querySelector('.pcard-stats');
        if (!statsEl.children.length) {
            statsEl.innerHTML = tiles.map(([label, , , , key]) => `<div><dt>${escapeHtml(label)}</dt><dd><span></span>${key ? `<span data-pcard-spark="${key}" data-monitor-block="graphs"></span>` : ''}</dd></div>`).join('');
        }
        for (const [index, [, value, cls, tip]] of tiles.entries()) {
            const tile = statsEl.children[index];
            setClass(tile, cls);
            setText(tile.querySelector('dd > span'), value);
            if (tip) tile.title = tip;
        }
        const dr = s.drops || {};
        const hitDrops = (dr.featured || []).filter((d) => d.qty > 0).slice(0, 4);
        const drops = card.querySelector('.pcard-drops');
        drops.hidden = !hitDrops.length;
        if (hitDrops.length) setText(drops, `Drops da sessão: ${hitDrops.map((d) => `${d.name} x${d.qty}`).join(' · ')}`);

        const running = RUNNING_STATUSES.includes(status);
        const runBtn = card.querySelector('[data-pc-act="run"]');
        setText(runBtn, running ? 'Pausar' : accountConnectionAction(s)?.label || (status === 'paused' ? 'Retomar farm' : 'Iniciar farm'));
        setClass(runBtn, running ? 'btn sm' : 'btn sm primary');
        setText(card.querySelector('[data-pc-act="game"]'), webviews.has(acc) ? 'Mostrar jogo' : 'Abrir jogo');
    }
}

function getMetricsApi() {
    const m = typeof window !== 'undefined' ? window.nexoMetrics : null;
    if (m && typeof m.fmtCompact === 'function' && typeof m.signedCompact === 'function' && typeof m.normalizeAccountMetrics === 'function') {
        return m;
    }
    const toFinite = (val, fb) => {
        const n = Number(val);
        return Number.isFinite(n) ? n : fb;
    };
    const fmtCompact = (n) => {
        const raw = Number(n);
        if (!Number.isFinite(raw) || raw === 0) return '0';
        const a = Math.abs(raw);
        if (a >= 1e12) return `${(raw / 1e12).toFixed(2).replace('.', ',')} tri`;
        if (a >= 1e9) return `${(raw / 1e9).toFixed(2).replace('.', ',')} bi`;
        if (a >= 1e6) return `${(raw / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace('.', ',')} mi`;
        if (a >= 1e4) return `${Math.round(raw / 1e3)} mil`;
        if (a >= 1e3) return `${(raw / 1e3).toFixed(1).replace('.', ',')} mil`;
        const rounded = Math.round(raw);
        return rounded === 0 ? '0' : String(rounded);
    };
    const signedCompact = (n) => {
        const raw = Number(n);
        if (!Number.isFinite(raw) || raw === 0) return '+0';
        const f = fmtCompact(raw);
        if (f === '0') return '+0';
        return raw > 0 ? `+${f}` : (f.startsWith('-') ? f : `-${f}`);
    };
    const normalizeAccountMetrics = (st) => {
        const src = st && typeof st === 'object' ? st : {};
        const xpPerHour = toFinite(src.xpPerHour, 0);
        const netGoldPerHour = src.netGoldPerHour != null && Number.isFinite(Number(src.netGoldPerHour))
            ? Number(src.netGoldPerHour)
            : toFinite(src.goldPerHour, 0);
        const captures = Math.max(0, toFinite(src.captures, 0));
        const kills = Math.max(0, toFinite(src.kills, 0));
        const capturePerKillPct = src.capturePerKillPct != null && Number.isFinite(Number(src.capturePerKillPct))
            ? Number(src.capturePerKillPct)
            : (kills > 0 ? (captures / kills) * 100 : 0);
        const shiniesCaptured = Math.max(0, toFinite(src.shiniesCaptured, 0));
        const shiniesSeen = Math.max(shiniesCaptured, toFinite(src.shiniesSeen, shiniesCaptured));
        const killsPerMin = Math.max(0, toFinite(src.killsPerMin, 0));
        const secPerKill = src.secPerKill != null && Number.isFinite(Number(src.secPerKill))
            ? Math.max(0, Number(src.secPerKill))
            : (killsPerMin > 0 ? 60 / killsPerMin : 0);
        return { xpPerHour, netGoldPerHour, captures, kills, capturePerKillPct, shiniesCaptured, shiniesSeen, shiniesMissed: Math.max(0, shiniesSeen - shiniesCaptured), killsPerMin, secPerKill };
    };
    return { fmtCompact, signedCompact, normalizeAccountMetrics };
}

async function handlePanelCardAction(acc, act) {
    if (act === 'select') {
        selectAccount(acc);
    } else if (act === 'run') {
        const running = RUNNING_STATUSES.includes(snapshots[acc]?.status);
        if (!running) await runAccountAction(acc, accountConnectionAction(snapshots[acc])?.action || 'start');
        else await runAccountAction(acc, 'pause');
    } else if (act === 'panel') {
        selectAccount(acc);
        setViewMode('panel-only');
    } else if (act === 'game') {
        selectAccount(acc);
        setViewMode('split');
        await runAccountAction(acc, 'game');
    }
}

function accountConnectionAction(snapshot) {
    if ((snapshot?.session?.exp > 0 && snapshot.session.exp * 1000 <= Date.now())
        || snapshot?.modeWarnings?.some((warning) => warning.code === 'session-expired' || warning.code === 'session-unreadable')
        || (snapshot?.status === 'error' && /sess(?:ão|ao).*(?:expirad|inv[aá]lid)|token.*expirad/i.test(snapshot.lastError || ''))) {
        return { label: 'Reconectar', action: 'login-pokeidle', reconnect: true };
    }
    if (!snapshot?.session) return { label: 'Conectar conta', action: 'login-pokeidle' };
    return null;
}

const pendingAccountActions = new Set();
function browserProfileOwners(acc) {
    const owners = new Map();
    for (const other of ACCOUNTS) {
        if (other === acc) continue;
        const snap = snapshots[other];
        const id = snap?.browserProfileIdentity || snap?.browserProfileSetting;
        if (id && id !== 'isolated') owners.set(id, other);
    }
    return owners;
}

function browserProfileOption(profile, owner) {
    const label = owner ? `${profile.label} · Em uso na Conta ${owner}` : profile.label;
    const option = new Option(label, profile.id);
    option.disabled = Boolean(owner);
    return option;
}

async function firstLoginInBrowser(acc) {
    const dialog = $('firstLoginDialog');
    if (dialog.open) return null;
    const tr = (s) => window.nexoI18n?.t(s) || s;
    const select = $('firstLoginProfile');
    let profiles = snapshots[acc]?.browserProfiles || [];
    if (!profiles.length) {
        const details = await window.pokeHub.getAllSnapshots({ activeAccount: acc }).catch(() => null);
        profiles = details?.[acc]?.browserProfiles || [];
    }
    if (dialog.open) return null;
    const owners = browserProfileOwners(acc);
    const isolated = new Option(tr('Criar um perfil separado para esta conta'), 'isolated');
    select.replaceChildren(isolated, ...profiles.filter((p) => p.id && p.id !== 'isolated')
        .map((p) => browserProfileOption(p, owners.get(p.id))));
    setText($('firstLoginTitle'), `${tr('Conectar PokeIdle')} · ${tr('Conta')} ${acc}`);
    dialog.returnValue = 'cancel';
    const choice = new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
    dialog.showModal();
    const selected = await choice;
    if (selected !== 'open') return null;
    const config = await sendAction('set-config', { config: { browserProfile: select.value } }, acc);
    if (!config?.ok) return config;
    return sendAction('login-pokeidle', {
        interactive: true,
        forceBrowser: true,
        useReferral: true,
    }, acc);
}

async function runAccountAction(acc, action, { forceBrowser = false } = {}) {
    if (pendingAccountActions.has(acc)) return;
    pendingAccountActions.add(acc);
    try {
        if (action === 'login-pokeidle' && forceBrowser && webviews.has(acc)) {
            const result = await closeEmbeddedForAccount(acc);
            if (!result?.ok) throw new Error(result?.error || 'Não foi possível fechar o jogo. Tente de novo.');
        }
        if (['game', 'start', 'login-pokeidle'].includes(action) && !webviews.has(acc) && !snapshots[acc]?.session) {
            if (snapshots[acc]?.loginInProgress) return;
            const result = await firstLoginInBrowser(acc);
            if (result && !result.ok) throw new Error(result.error || 'Não foi possível abrir o navegador.');
            return;
        }
        if ((action === 'game' || action === 'start') && !webviews.has(acc) && accountConnectionAction(snapshots[acc])) action = 'login-pokeidle';
        // As automações do jogo só rodam com ele aberto: Iniciar abre o jogo e o Modo Eco não vale.
        if (action === 'start' && usesGameAutomations(acc)) action = 'game';
        if (action === 'game') return await openEmbeddedForAccount(acc);
        if (action === 'eco') {
            if (usesGameAutomations(acc)) throw new Error('Esta conta usa as automações do jogo, que precisam do jogo aberto. Desligue a opção para usar o Modo Eco.');
            const result = await closeEmbeddedForAccount(acc, { startHeadless: true });
            if (!result?.ok) throw new Error(result?.error || 'Não foi possível ligar o Modo Eco. Tente de novo.');
            return;
        }
        if (action === 'pause' && webviews.has(acc)) {
            const result = await closeEmbeddedForAccount(acc);
            if (!result?.ok) throw new Error(result?.error || 'Não foi possível fechar o jogo. Tente de novo.');
        }
        const payload = action === 'login-pokeidle' ? { interactive: true } : {};
        if (forceBrowser) payload.forceBrowser = true;
        const result = await sendAction(action, payload, acc);
        if (!result?.ok) throw new Error(result?.error || 'Não foi possível concluir a ação.');
    } catch (error) {
        showToast({ kind: 'error', title: `Conta ${acc}`, text: error.message, account: acc });
    } finally {
        pendingAccountActions.delete(acc);
        renderTopTabsAndSlots();
    }
}

function hasStaleGameData(snapshot) {
    return Boolean(snapshot?.lastGameDataAt && Date.now() - snapshot.lastGameDataAt > 45_000);
}

const lastPokemonReading = new Map();
function rememberPokemonReading(acc, snapshot) {
    const nick = snapshot?.session?.nick || snapshot?.trainer?.nick;
    let saved = lastPokemonReading.get(acc);
    if (saved && nick && nick !== '-' && saved.nick && nick !== saved.nick) {
        lastPokemonReading.delete(acc);
        saved = null;
    }
    if (!snapshot?.activePokemon || (saved && !['connected', 'bridge', 'paused'].includes(snapshot.status))) return saved;
    const at = Number(snapshot.lastGameDataAt) || 0;
    if (saved && at < saved.at) return saved;
    const pk = snapshot.activePokemon;
    const xp = activePokemonXp(acc, pk) ?? (pokemonXpKey(saved?.pk) === pokemonXpKey(pk) ? saved.xp : null);
    const reading = { nick: nick && nick !== '-' ? nick : saved?.nick, pk, xp, at, hunt: snapshot.trainer?.activeHuntName || snapshot.trainer?.huntName || '' };
    lastPokemonReading.set(acc, reading);
    return reading;
}

function confirmedHunt(snapshot) {
    if (snapshot?.trainer?.noCentro || !['connected', 'bridge', 'paused'].includes(snapshot?.status)) return '';
    if (hasStaleGameData(snapshot) && snapshot.status !== 'paused') return '';
    const trainer = snapshot.trainer || {};
    const name = Object.hasOwn(trainer, 'activeHuntName') ? trainer.activeHuntName : trainer.huntName;
    return name && name !== '-' ? name : '';
}

function renderAccountSummary(host, snapshot = {}) {
    if (!host) return;
    const state = snapshot.status || 'disconnected';
    const stats = snapshot.stats || {};
    const metricsApi = getMetricsApi();
    const m = metricsApi.normalizeAccountMetrics(stats);
    const objective = snapshot.collection?.mode || snapshot.config?.farmObjective;
    const guide = snapshot.config?.huntGuideMetric;
    let metric = ['XP por hora', metricsApi.fmtCompact(m.xpPerHour)];
    if (objective === 'pokedex') metric = ['Pokédex', 'Completar espécies'];
    else if (objective === 'topcatch') metric = ['Top Catch', snapshot.collection?.topCatch?.loaded
        ? `${fmtNum(snapshot.collection.topCatch.count)} espécies na semana` : `${fmtNum(m.captures)} capturas na sessão`];
    else if (objective === 'bestiary') metric = ['Bestiário', `${fmtNum(m.kills)} abates na sessão`];
    else if (objective === 'team-pvp') metric = ['Time PvP', snapshot.collection?.targetName || 'Preparando equipe'];
    else if (guide === 'ouro') metric = ['Lucro por hora', `${metricsApi.signedCompact(m.netGoldPerHour)} gold`];
    else if (guide === 'shiny') {
        const shinyVal = m.shiniesSeen > m.shiniesCaptured
            ? `${fmtNum(m.shiniesCaptured)}/${fmtNum(m.shiniesSeen)}`
            : fmtNum(m.shiniesCaptured);
        metric = ['Shinies na sessão', shinyVal];
    }
    const pokemon = snapshot.activePokemon;
    const hunt = confirmedHunt(snapshot);
    const entries = [
        ['Status', STATUS_LABELS[state] || state],
        ['Hunt atual', hunt && hunt !== '-' ? hunt : 'Sem hunt'],
        ['Pokémon ativo', pokemon ? `${pokemon.name} · Nv ${pokemon.level}` : 'Aguardando Pokémon'],
        metric,
    ];
    const content = entries.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
    if (host.dataset.content !== content) {
        host.dataset.content = content;
        host.innerHTML = content;
    }
}

// ===== Sons de alerta =====
// A configuracao fica no main (.pokebot-sounds), que tambem avisa quando tocar.
let soundCfg = null;
const soundDataCache = new Map(); // evento -> data URL do som escolhido
let soundCtx = null;

function setSoundStatus(event, text, kind = '') {
    const el = document.querySelector(`[data-snd-status="${event}"]`);
    if (!el) return;
    setText(el, text || '');
    setClass(el, `sound-status hint-text${kind ? ` ${kind}` : ''}`);
}

function getGameVolume() {
    const raw = Number(soundCfg?.gameVolume ?? 1);
    return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 1;
}

function applyGameVolumeToWebview(wv, vol = getGameVolume()) {
    if (!wv || !wv.__ready) return;
    const v = Math.min(1, Math.max(0, Number(vol)));
    wv.executeJavaScript(`window.__pbSetGameVolume && window.__pbSetGameVolume(${JSON.stringify(v)})`).catch(() => {});
}

function syncGameVolumeControls(vol = getGameVolume()) {
    const pct = Math.round(Math.min(1, Math.max(0, Number(vol))) * 100);
    for (const id of ['gameVolume', 'gridGameVolume']) {
        const input = document.getElementById(id);
        if (input && document.activeElement !== input) input.value = String(pct);
    }
    const val = document.getElementById('gameVolumeVal');
    if (val) val.textContent = `${pct}%`;
    const gridVal = document.getElementById('gridGameVolumeVal');
    if (gridVal) gridVal.textContent = `${pct}%`;
}

function applyGameVolumeToAll(vol = getGameVolume()) {
    const v = Math.min(1, Math.max(0, Number(vol)));
    if (soundCfg) soundCfg.gameVolume = v;
    syncGameVolumeControls(v);
    for (const wv of webviews.values()) applyGameVolumeToWebview(wv, v);
}

function renderSoundCard() {
    const cfg = soundCfg;
    if (!cfg) return;
    const card = document.getElementById('soundCard');
    const en = document.getElementById('sndEnabled');
    const vol = document.getElementById('sndVolume');
    const volVal = document.getElementById('sndVolumeVal');
    const masterVol = Math.min(1, Math.max(0, Number(cfg.volume ?? 0.8)));
    if (en) en.checked = cfg.enabled !== false;
    if (vol && document.activeElement !== vol) vol.value = String(Math.round(masterVol * 100));
    if (volVal) volVal.textContent = `${Math.round(masterVol * 100)}%`;
    applyGameVolumeToAll(getGameVolume());
    card?.classList.toggle('is-off', cfg.enabled === false);
    for (const [event, ev] of Object.entries(cfg.events || {})) {
        const tg = document.querySelector(`[data-snd-toggle="${event}"]`);
        if (tg) tg.checked = ev.enabled !== false;
        for (const ch of ['toast', 'os', 'bell']) {
            const box = document.querySelector(`[data-alert-ch="${ch}"][data-alert-ev="${event}"]`);
            if (box) box.checked = ev[ch] !== false;
        }
        const evVol = Math.min(1, Math.max(0, Number(ev.volume ?? 1)));
        const evPct = Math.round(evVol * 100);
        const effPct = Math.round(masterVol * evVol * 100);
        const evVolInput = document.querySelector(`[data-snd-vol="${event}"]`);
        const evVolVal = document.querySelector(`[data-snd-vol-val="${event}"]`);
        const evVolRow = document.querySelector(`[data-snd-vol-row="${event}"]`);
        if (evVolInput && document.activeElement !== evVolInput) evVolInput.value = String(evPct);
        if (evVolInput) evVolInput.title = `Volume deste alerta: ${evPct}% (efetivo: ${effPct}% com geral em ${Math.round(masterVol * 100)}%)`;
        if (evVolVal) evVolVal.textContent = `${evPct}%`;
        if (evVolRow) evVolRow.classList.toggle('is-muted', ev.enabled === false);
        const cur = document.querySelector(`[data-snd-current="${event}"]`);
        if (cur) {
            cur.textContent = ev.custom
                ? (ev.title || 'Som escolhido')
                : (ev.defaultTitle ? `Padrão · ${ev.defaultTitle}` : 'Som padrão');
            cur.title = ev.custom ? ev.url : (ev.defaultUrl || 'Bipe do Nexo');
            cur.classList.toggle('custom', Boolean(ev.custom));
        }
        const input = document.querySelector(`[data-snd-url="${event}"]`);
        if (input && document.activeElement !== input && !input.dataset.touched) input.value = ev.url || '';
    }
}

// Bipe de contingencia quando nao ha som padrao ou sem internet no primeiro cache.
const DEFAULT_BEEPS = {
    shinyMiss: [880, 660, 440],
    shinyCaught: [523, 659, 784, 1047],
    friendShiny: [659, 784, 988, 1319],
    capture: [1319, 1760],
    collectionCatch: [587, 784, 988],
    rareDrop: [784, 988, 1175],
    error: [330, 262],
    chest: [659, 880],
    vote: [587, 784],
};
// Timbre por alerta (padrão: triângulo, notas de 0,17 s). A captura é um "plim" curto e suave.
const BEEP_STYLES = {
    capture: { type: 'sine', step: 0.075, len: 0.11, peak: 0.16 },
};
const activeSoundNodes = new Set();

function ensureSoundContext() {
    if (!soundCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        soundCtx = new Ctx();
    }
    return soundCtx;
}

function dataUrlToArrayBuffer(dataUrl) {
    const comma = String(dataUrl || '').indexOf(',');
    if (comma < 0) return null;
    const b64 = dataUrl.slice(comma + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
}

async function playBufferViaWebAudio(dataUrl, volume) {
    const ctx = ensureSoundContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') return false;
    const arr = dataUrlToArrayBuffer(dataUrl);
    if (!arr) return false;
    const decoded = await ctx.decodeAudioData(arr);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = decoded;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    src.connect(gain).connect(ctx.destination);
    activeSoundNodes.add(src);
    src.onended = () => activeSoundNodes.delete(src);
    src.start(0);
    return true;
}

async function playDefaultBeep(volume, event = 'shinyMiss') {
    if (volume <= 0) return;
    try {
        const ctx = ensureSoundContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
        }
        const notes = DEFAULT_BEEPS[event] || DEFAULT_BEEPS.shinyMiss;
        const st = { type: 'triangle', step: 0.17, len: 0.16, peak: 0.35, ...(BEEP_STYLES[event] || {}) };
        notes.forEach((freq, i) => {
            const t0 = ctx.currentTime + i * st.step;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = st.type;
            osc.frequency.setValueAtTime(freq, t0);
            gain.gain.setValueAtTime(0.0001, t0);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, st.peak * volume), t0 + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + st.len);
            osc.connect(gain).connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + st.len + 0.02);
        });
    } catch {
        // sem WebAudio
    }
}

async function playSoundEvent(event, { force = false } = {}) {
    const cfg = soundCfg || (soundCfg = await window.pokeHub.getSoundConfig?.().catch(() => null));
    if (!cfg) return false;
    const ev = cfg.events?.[event];
    if (!force && (cfg.enabled === false || ev?.enabled === false)) return false;
    const masterVol = Math.min(1, Math.max(0, Number(cfg.volume ?? 0.8)));
    const eventVol = Math.min(1, Math.max(0, Number(ev?.volume ?? 1)));
    const volume = Math.min(1, Math.max(0, masterVol * eventVol));
    if (volume <= 0) return false;
    if (ev?.custom || ev?.hasAudio) {
        let src = soundDataCache.get(event);
        if (!src) {
            src = await window.pokeHub.getSoundData?.(event).catch(() => null);
            if (src) soundDataCache.set(event, src);
        }
        if (src) {
            try {
                const audio = new Audio(src);
                audio.volume = volume;
                activeSoundNodes.add(audio);
                const cleanup = () => activeSoundNodes.delete(audio);
                audio.addEventListener('ended', cleanup, { once: true });
                audio.addEventListener('error', cleanup, { once: true });
                await audio.play();
                return true;
            } catch {
                try {
                    if (await playBufferViaWebAudio(src, volume)) return true;
                } catch {
                    // cai no bipe padrao
                }
            }
        }
    }
    await playDefaultBeep(volume, event);
    return true;
}

async function initSoundControls() {
    if (!window.pokeHub.getSoundConfig) return;
    soundCfg = await window.pokeHub.getSoundConfig().catch(() => null);
    // Canal "Sino": junto de Som / Hub / Windows em cada alerta (a lista do sino fica no topo do Hub)
    document.querySelectorAll('.alert-channels').forEach((wrap) => {
        const ev = wrap.querySelector('[data-alert-ev]')?.dataset.alertEv;
        if (!ev || wrap.querySelector('[data-alert-ch="bell"]')) return;
        const label = document.createElement('label');
        label.className = 'ch-chk';
        label.title = 'Guardar na lista do sino (aba Notificações)';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.alertCh = 'bell';
        input.dataset.alertEv = ev;
        label.append(input, document.createTextNode(' Sino'));
        wrap.append(label);
    });
    renderSoundCard();

    const FRIEND_SHINY_KEY = 'nexo.friendShinyNicks';
    const readFriendShinyNicks = () => {
        try {
            const raw = JSON.parse(localStorage.getItem(FRIEND_SHINY_KEY) || '[]');
            return Array.isArray(raw) ? raw.map((s) => String(s || '').trim()).filter(Boolean) : [];
        } catch {
            return [];
        }
    };
    const saveFriendShinyNicks = (list) => {
        const clean = [];
        const seen = new Set();
        for (const item of Array.isArray(list) ? list : []) {
            const n = String(item || '').trim();
            const low = n.toLowerCase();
            if (!n || seen.has(low)) continue;
            seen.add(low);
            clean.push(n);
        }
        try { localStorage.setItem(FRIEND_SHINY_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
        renderFriendShinyList();
        lastShinySig = '';
        const dockList = $('dockShinyFeed');
        if (dockList) {
            dockList.dataset.sig = '';
            syncDockShinyFeed();
        }
    };
    const renderFriendShinyList = () => {
        const host = document.getElementById('friendShinyList');
        if (!host) return;
        const nicks = readFriendShinyNicks();
        if (!nicks.length) {
            setHtml(host, '<span class="hint-text">Nenhum nick adicionado.</span>');
            return;
        }
        setHtml(host, nicks.map((n) => (
            `<span class="friend-shiny-chip"><b>${escapeHtml(n)}</b>` +
            `<button type="button" class="friend-shiny-del" data-friend-del="${escapeHtml(n)}" aria-label="Remover ${escapeHtml(n)}" title="Remover">×</button></span>`
        )).join(''));
    };
    renderFriendShinyList();
    const addFriendNickFromInput = () => {
        const input = document.getElementById('friendShinyInput');
        if (!input) return;
        const raw = String(input.value || '').trim();
        if (!raw) return;
        const next = readFriendShinyNicks();
        for (const part of raw.split(/[\n,;]+/)) {
            const nick = part.trim();
            if (nick && !next.some((x) => x.toLowerCase() === nick.toLowerCase())) next.push(nick);
        }
        input.value = '';
        saveFriendShinyNicks(next);
    };
    document.getElementById('btnFriendShinyAdd')?.addEventListener('click', addFriendNickFromInput);
    document.getElementById('friendShinyInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addFriendNickFromInput(); }
    });
    document.getElementById('friendShinyList')?.addEventListener('click', (e) => {
        const delBtn = e.target.closest('[data-friend-del]');
        if (!delBtn) return;
        const target = String(delBtn.dataset.friendDel || '').toLowerCase();
        saveFriendShinyNicks(readFriendShinyNicks().filter((n) => n.toLowerCase() !== target));
    });
    window.addEventListener('storage', (ev) => {
        if (ev.key === FRIEND_SHINY_KEY) renderFriendShinyList();
    });

    document.getElementById('sndEnabled')?.addEventListener('change', async (e) => {
        soundCfg = await window.pokeHub.setSoundConfig({ enabled: e.target.checked });
        renderSoundCard();
    });
    const vol = document.getElementById('sndVolume');
    let volTimer = null;
    vol?.addEventListener('input', () => {
        const v = Number(vol.value) / 100;
        setText(document.getElementById('sndVolumeVal'), `${Math.round(v * 100)}%`);
        if (soundCfg) soundCfg.volume = v;
        clearTimeout(volTimer);
        volTimer = setTimeout(async () => {
            soundCfg = await window.pokeHub.setSoundConfig({ volume: v });
            renderSoundCard();
        }, 300);
    });
    let gameVolTimer = null;
    for (const id of ['gameVolume', 'gridGameVolume']) {
        const gEl = document.getElementById(id);
        gEl?.addEventListener('input', () => {
            const v = Math.min(1, Math.max(0, Number(gEl.value) / 100));
            applyGameVolumeToAll(v);
            clearTimeout(gameVolTimer);
            gameVolTimer = setTimeout(async () => {
                soundCfg = await window.pokeHub.setSoundConfig({ gameVolume: v });
                renderSoundCard();
            }, 250);
        });
    }
    const evVolTimers = new Map();
    document.querySelectorAll('[data-snd-vol]').forEach((slider) => {
        slider.addEventListener('input', () => {
            const event = slider.dataset.sndVol;
            const v = Math.min(1, Math.max(0, Number(slider.value) / 100));
            const pct = Math.round(v * 100);
            const valEl = document.querySelector(`[data-snd-vol-val="${event}"]`);
            if (valEl) valEl.textContent = `${pct}%`;
            const masterVol = Math.min(1, Math.max(0, Number(soundCfg?.volume ?? 0.8)));
            slider.title = `Volume deste alerta: ${pct}% (efetivo: ${Math.round(masterVol * v * 100)}% com geral em ${Math.round(masterVol * 100)}%)`;
            if (soundCfg?.events?.[event]) soundCfg.events[event].volume = v;
            clearTimeout(evVolTimers.get(event));
            evVolTimers.set(event, setTimeout(async () => {
                soundCfg = await window.pokeHub.setSoundConfig({ event, eventVolume: v });
                renderSoundCard();
            }, 250));
        });
    });
    document.querySelectorAll('[data-snd-toggle]').forEach((tg) => {
        tg.addEventListener('change', async () => {
            soundCfg = await window.pokeHub.setSoundConfig({ event: tg.dataset.sndToggle, eventEnabled: tg.checked });
            renderSoundCard();
        });
    });
    document.querySelectorAll('[data-alert-ch]').forEach((tg) => {
        tg.addEventListener('change', async () => {
            soundCfg = await window.pokeHub.setSoundConfig({ event: tg.dataset.alertEv, channel: tg.dataset.alertCh, value: tg.checked });
            renderSoundCard();
        });
    });
    document.querySelectorAll('[data-snd-url]').forEach((input) => {
        input.addEventListener('input', () => { input.dataset.touched = '1'; });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') document.querySelector(`[data-snd-act="save"][data-snd-event="${input.dataset.sndUrl}"]`)?.click();
        });
    });
    document.querySelectorAll('[data-snd-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const event = btn.dataset.sndEvent;
            const act = btn.dataset.sndAct;
            if (act === 'test') {
                await playSoundEvent(event, { force: true });
                return;
            }
            if (act === 'reset') {
                soundCfg = await window.pokeHub.resetSound(event);
                soundDataCache.delete(event);
                const input = document.querySelector(`[data-snd-url="${event}"]`);
                if (input) { input.value = ''; delete input.dataset.touched; }
                renderSoundCard();
                const defTitle = soundCfg?.events?.[event]?.defaultTitle;
                setSoundStatus(event, defTitle ? `Voltou para o padrão (${defTitle}).` : 'Voltou para o som padrão.', 'ok');
                return;
            }
            if (act === 'save') {
                const input = document.querySelector(`[data-snd-url="${event}"]`);
                const url = String(input?.value || '').trim();
                if (!url) {
                    setSoundStatus(event, 'Cole um link primeiro.', 'err');
                    return;
                }
                btn.disabled = true;
                setSoundStatus(event, 'Baixando o som...', 'busy');
                const res = await window.pokeHub.setSoundLink(event, url).catch((err) => ({ ok: false, error: err?.message || String(err) }));
                btn.disabled = false;
                if (!res?.ok) {
                    setSoundStatus(event, `Não deu: ${res?.error || 'erro desconhecido'}.`, 'err');
                    return;
                }
                soundCfg = res.cfg;
                soundDataCache.delete(event);
                if (input) delete input.dataset.touched;
                renderSoundCard();
                setSoundStatus(event, `Pronto: "${soundCfg.events?.[event]?.title || 'som'}" salvo. Tocando para conferir.`, 'ok');
                void playSoundEvent(event, { force: true });
            }
        });
    });

    window.pokeHub.onPlaySound?.(({ event } = {}) => {
        if (event && !window.hubUi?.isPopout?.()) void playSoundEvent(event);
    });
    window.pokeHub.onSoundConfigChanged?.(({ cfg, invalidateEvent } = {}) => {
        if (cfg) {
            soundCfg = cfg;
            if (invalidateEvent) soundDataCache.delete(invalidateEvent);
            renderSoundCard();
        }
    });

    const srvShinyChk = $('cNotifyServerShiny');
    if (srvShinyChk) {
        try {
            srvShinyChk.checked = localStorage.getItem('nexo_notify_server_shiny') !== '0';
        } catch {
            srvShinyChk.checked = true;
        }
        srvShinyChk.addEventListener('change', () => {
            try {
                localStorage.setItem('nexo_notify_server_shiny', srvShinyChk.checked ? '1' : '0');
            } catch { /* ignore */ }
        });
    }
    $('notifyDropCats')?.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-notify-drop-cat]');
        if (!btn) return;
        const cat = btn.dataset.notifyDropCat;
        if (!cat) return;
        const acc = configAccount();
        const cur = new Set(snapshots[acc]?.config?.dropNotifyCategories || ['outland', 'unova', 'boss', 'other']);
        if (cur.has(cat)) cur.delete(cat);
        else cur.add(cat);
        await sendAction('set-config', { config: { dropNotifyCategories: [...cur] } }, acc);
    });
    $('cNotifyCatchToast')?.addEventListener('change', async (ev) => {
        await sendAction('set-config', { config: { notifyCatchToast: ev.target.checked } }, configAccount());
    });
    $('cNotifyDropToast')?.addEventListener('change', async (ev) => {
        await sendAction('set-config', { config: { notifyDropToast: ev.target.checked } }, configAccount());
    });
    $('cNotifyDropCommon')?.addEventListener('change', async (ev) => {
        await sendAction('set-config', { config: { dropNotifyCommon: ev.target.checked } }, configAccount());
    });
    $('cNotifyNewSpecies')?.addEventListener('change', async (ev) => {
        await sendAction('set-config', { config: { notifyCatchNewSpecies: ev.target.checked } }, configAccount());
    });
    $('cNotifyDropAllow')?.addEventListener('change', async (ev) => {
        const items = String(ev.target.value || '')
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean);
        await sendAction('set-config', { config: { dropNotifyAllowItems: items } }, configAccount());
    });
    $('btnCloseShinyInspect')?.addEventListener('click', () => closeShinyInspectCard());
    $('shinyInspectModal')?.addEventListener('click', (ev) => {
        if (ev.target === $('shinyInspectModal')) closeShinyInspectCard();
    });
}

function initGridControls() {
    const changeGridLayout = (layout) => {
        gridState.layout = layout;
        gridState.max = 0;
        saveGridState();
        applyAccountTabOrder();
        applyGridLayout();
        applySummaryLayout();
        renderGridToolbar();
    };
    $('compactGridLayout')?.addEventListener('change', (ev) => changeGridLayout(ev.target.value));
    // Os botões vivem na barra de janelas (#windowBar); #gridToolbar fica só como reserva de linha da grade.
    const onGridBarClick = (ev) => {
        const layoutBtn = ev.target.closest('[data-grid-layout]');
        const sumBtn = ev.target.closest('[data-grid-summary]');
        const showBtn = ev.target.closest('[data-grid-show]');
        if (layoutBtn) {
            changeGridLayout(layoutBtn.dataset.gridLayout);
            $('gridLayoutMenu')?.hidePopover?.();
            return;
        } else if (sumBtn) {
            const nextDock = sumBtn.dataset.gridSummary;
            const bucket = getSlotSidebarBucket();
            for (const acc of ACCOUNTS) {
                slotSidebarState[bucket][acc].dock = nextDock;
                if (nextDock !== 'off') slotSidebarState[bucket][acc].lastDock = nextDock;
            }
            saveSlotSidebarState();
            applySummaryLayout();
            $('gridLayoutMenu')?.hidePopover?.();
            $('splitLayoutMenu')?.hidePopover?.();
            return;
        } else if (ev.target.closest('#btnGridSummaryDensity')) {
            const bucket = getSlotSidebarBucket();
            const allCompact = ACCOUNTS.every((a) => slotSidebarState[bucket][a]?.density === 'compact');
            const nextDensity = allCompact ? 'full' : 'compact';
            for (const acc of ACCOUNTS) slotSidebarState[bucket][acc].density = nextDensity;
            saveSlotSidebarState();
            applySummaryLayout();
            return;
        } else if (showBtn) {
            const acc = Number(showBtn.dataset.gridShow);
            gridState.hidden = gridState.hidden.filter((a) => a !== acc);
        } else if (ev.target.closest('#btnGridMuteAll')) {
            const embedded = [...webviews.keys()];
            const anyOn = embedded.some((acc) => !isAccountMuted(acc));
            embedded.forEach((acc) => setAccountMuted(acc, anyOn));
            return;
        } else if (ev.target.closest('#btnGridReset')) {
            gridState = {
                layout: '2x2',
                order: [...ACCOUNTS],
                hidden: [],
                max: 0,
                colSplit: 0.5,
                rowSplit: 0.5,
                colWeights: [1, 1, 1, 1],
                rowWeights: [1, 1, 1, 1],
            };
            accSortMode = 'manual';
            saveAccSortMode();
            slotSidebarState = makeDefaultSlotSidebars();
            saveSlotSidebarState();
        } else {
            return;
        }
        saveGridState();
        applyAccountTabOrder();
        applyGridLayout();
        applySummaryLayout();
        renderGridToolbar();
    };
    $('windowBar')?.addEventListener('click', onGridBarClick);
    $('gridToolbar')?.addEventListener('click', onGridBarClick);
    const onSortChange = (nextMode) => {
        if (!ACC_SORT_MODES.includes(nextMode)) return;
        accSortMode = nextMode;
        saveAccSortMode();
        applyAccountTabOrder();
        if (viewMode === 'grid') applyGridLayout();
        renderPanelsGrid();
    };
    $('accSortSelect')?.addEventListener('change', (ev) => onSortChange(ev.target.value));
    $('gridSortSelect')?.addEventListener('change', (ev) => onSortChange(ev.target.value));
    document.querySelectorAll('[data-split-dock]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const m = btn.dataset.splitDock;
            if (!SPLIT_DOCK_MODES.includes(m)) return;
            splitDockMode = m;
            saveSplitDockMode();
            applySplitDock();
            $('splitLayoutMenu')?.hidePopover?.();
        });
    });
    $('btnReopenControlPane')?.addEventListener('click', () => {
        splitDockMode = 'left';
        saveSplitDockMode();
        applySplitDock();
    });
    $('btnCloseBfBanner')?.addEventListener('click', () => {
        const endsAt = snapshots[activeAccount]?.gameIntel?.blackFriday?.endsAt || 'active';
        try { localStorage.setItem(DISMISSED_BF_KEY, String(endsAt)); } catch { /* ignore */ }
        $('blackFridayBanner')?.classList.add('hidden');
    });
    $('probAlertsHost')?.addEventListener('click', (ev) => {
        const actBtn = ev.target.closest('[data-alert-act]');
        if (actBtn) {
            const alertId = actBtn.dataset.alertAct;
            if (alertId === 'depot-cap') {
                setSubtab('automation');
                const acc = $('emergencyCleanupAcc');
                if (acc) acc.open = true;
                ($('utilitiesCard') || $('preyCollectCard'))?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            }
            return;
        }
        const xBtn = ev.target.closest('[data-dismiss-alert]');
        if (!xBtn) return;
        const alertId = xBtn.dataset.dismissAlert;
        if (!alertId) return;
        dismissedAlerts.add(`${activeAccount}:${alertId}`);
        saveDismissedAlerts();
        renderTopIntelBar(snapshots[activeAccount]);
    });
    wireGridGutter($('gridGutterV'), 'v');
    wireGridGutter($('gridGutterH'), 'h');
    wireSummaryResizers();
    wireGridDrag();
    wireAccountTabDrag();
    for (const acc of ACCOUNTS) {
        const icon = $(`tabAudio-${acc}`);
        icon?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setAccountMuted(acc, !isAccountMuted(acc));
        });
        updateAudioIndicators(acc);
    }
    $('panelsGrid')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-pc-act]');
        const card = ev.target.closest('.pcard');
        if (!btn || !card) return;
        void handlePanelCardAction(Number(card.dataset.acc), btn.dataset.pcAct);
    });
    const stage = $('browserStage');
    if (stage && typeof ResizeObserver === 'function') {
        new ResizeObserver(() => {
            // a barra de ferramentas fica fixa quando a grade rola: largura = área visível, não o conteúdo
            stage.style.setProperty('--stage-w', `${Math.max(0, stage.clientWidth - 16)}px`);
            if (viewMode === 'grid') positionGridGutters(gridGutters);
            applySummaryLayout();
        }).observe(stage);
    }
    applyAccountTabOrder();
    applySplitDock();
    applyGridLayout();
    applySummaryLayout();
    renderGridToolbar();
}

function setViewMode(mode) {
    viewMode = mode;
    hubHook('onViewMode', mode);
    const ws = $('workspace');
    ws.classList.remove('mode-split', 'mode-grid', 'mode-panel-only', 'mode-panels-grid');
    ws.classList.add(`mode-${mode}`);
    document.querySelectorAll('.seg-btn').forEach((b) => {
        const selected = b.dataset.view === mode;
        b.classList.toggle('active', selected);
        b.setAttribute('aria-pressed', String(selected));
    });
    if ($('viewModeSelect')) $('viewModeSelect').value = mode;
    if ($('compactViewSelect')) $('compactViewSelect').value = mode;
    applySplitDock();
    applyGridLayout();
    applySummaryLayout();
    renderGridToolbar();
    renderPanelsGrid();
    syncVisibleWebviews();
    hubHook('afterViewMode', mode);
    if (mode === 'split' || mode === 'panel-only') scheduleSubtabRender();
}

function selectViewMode(mode) {
    setViewMode(mode);
    const snap = snapshots[activeAccount];
    if (mode === 'split' && snap?.status === 'connected' && !webviews.has(activeAccount) && !accountConnectionAction(snap)) {
        void runAccountAction(activeAccount, 'game');
    }
}

// A aba aparece no mesmo quadro do clique; o refresh dos dados vem no quadro
// seguinte (e trocas rápidas viram um render só). Com o jogo embutido isso
// evita que o clique espere o render inteiro do painel.
let subtabRenderPending = false;
function scheduleSubtabRender() {
    if (subtabRenderPending) return;
    subtabRenderPending = true;
    requestAnimationFrame(() => setTimeout(() => {
        subtabRenderPending = false;
        renderActiveAccountPanel();
    }, 0));
}

function setSubtab(tab) {
    if (hubHook('onSubtab', tab) === true) {
        if (tab === 'lives') setTimeout(requestLivesRefresh, 0);
        renderActiveAccountPanel();
        return;
    }
    document.querySelectorAll('.subtab').forEach((b) => {
        b.classList.toggle('active', b.dataset.subtab === tab);
    });
    if (tab === 'lives') setTimeout(requestLivesRefresh, 0);
    document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('hidden', p.id !== `tab-${tab}`);
    });
    renderActiveAccountPanel();
}

async function sendAction(action, payload = {}, acc = activeAccount) {
    if (action === 'set-config' && Object.keys(payload?.config || {}).some((k) => /^(drop|advisor)/.test(k))) advisorLists.at = 0;
    const prev = snapshots;
    const scope = snapshotScope();
    const res = await window.pokeHub.action(acc, action, payload, { ...scope, have: snapshotsHave(prev) });
    if (res?.snapshots && sameSnapshotScope(scope)) {
        snapshots = hydrateSnapshots(prev, res.snapshots);
        renderAll();
    } else {
        await pollSnapshots();
    }
    return res;
}

const chestClaimsPending = new Set();
const liveRewardChanges = new Set();
const huntChangesPending = new Set();

async function claimTwitchChest(channel, acc = activeAccount, btn = null) {
    const key = `${acc}:${channel}`;
    if (chestClaimsPending.has(key)) return null;
    chestClaimsPending.add(key);
    if (btn) {
        btn.disabled = true;
        setText(btn, 'Resgatando…');
    }
    let res = null;
    try {
        res = await sendAction('claim-twitch-chest', { channel }, acc);
    } finally {
        chestClaimsPending.delete(key);
        // A lista pode ter sido redesenhada; se o botao ainda existe, restaura
        if (btn?.isConnected) {
            btn.disabled = false;
            setText(btn, 'Resgatar +50');
        }
    }
    // O sucesso ja chega como log 'reward' da conta (vira aviso pelo fluxo normal)
    if (!res?.ok) {
        showToast({
            kind: res?.fallback ? 'warn' : 'error',
            title: `Caixinha +50 · Conta ${acc}`,
            text: res?.error || 'Falha ao resgatar a caixinha.',
            account: acc,
        });
    }
    return res;
}

// Confirmação reutilizável no lugar de window.confirm: um único <dialog class="nx-confirm"> criado sob demanda.
// Devolve Promise<boolean>; o foco inicia no botão seguro (cancelar) e Esc cancela.
let nexoConfirmDialog = null;
let nexoConfirmSettle = null;
function nexoConfirm({ title = 'Confirmar', message = '', confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false } = {}) {
    const tr = (text) => (window.nexoI18n ? window.nexoI18n.t(text) : text);
    if (!nexoConfirmDialog || !nexoConfirmDialog.isConnected) {
        const dialog = document.createElement('dialog');
        dialog.className = 'nx-confirm';
        dialog.setAttribute('aria-labelledby', 'nxConfirmTitle');
        dialog.setAttribute('aria-describedby', 'nxConfirmMsg');
        const heading = document.createElement('h2');
        heading.className = 'nx-confirm-title';
        heading.id = 'nxConfirmTitle';
        const body = document.createElement('div');
        body.className = 'nx-confirm-msg';
        body.id = 'nxConfirmMsg';
        const actions = document.createElement('div');
        actions.className = 'nx-confirm-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn';
        cancel.dataset.nxConfirm = 'cancel';
        cancel.autofocus = true;
        const ok = document.createElement('button');
        ok.type = 'button';
        ok.dataset.nxConfirm = 'ok';
        actions.append(cancel, ok);
        dialog.append(heading, body, actions);
        dialog.addEventListener('click', (ev) => {
            const choice = ev.target.closest('[data-nx-confirm]')?.dataset.nxConfirm;
            if (choice) dialog.close(choice);
        });
        dialog.addEventListener('close', () => {
            const settle = nexoConfirmSettle;
            nexoConfirmSettle = null;
            if (settle) settle(dialog.returnValue === 'ok');
        });
        document.body.append(dialog);
        nexoConfirmDialog = dialog;
    }
    const dialog = nexoConfirmDialog;
    // Uma confirmação nova cancela a anterior que ainda estivesse aberta.
    if (dialog.open) dialog.close('cancel');
    const cancelBtn = dialog.querySelector('[data-nx-confirm="cancel"]');
    const okBtn = dialog.querySelector('[data-nx-confirm="ok"]');
    dialog.querySelector('.nx-confirm-title').textContent = tr(title);
    const lines = (Array.isArray(message) ? message : String(message).split('\n')).map((line) => String(line).trim()).filter(Boolean);
    dialog.querySelector('.nx-confirm-msg').replaceChildren(...lines.map((line) => {
        const p = document.createElement('p');
        p.textContent = tr(line);
        return p;
    }));
    cancelBtn.textContent = tr(cancelLabel);
    okBtn.textContent = tr(confirmLabel);
    okBtn.className = danger ? 'btn danger' : 'btn primary';
    dialog.classList.toggle('danger', Boolean(danger));
    dialog.returnValue = '';
    return new Promise((resolve) => {
        nexoConfirmSettle = resolve;
        dialog.showModal();
        cancelBtn.focus();
    });
}

function setConfigDirty(dirty, immediate = false) {
    const acc = configAccount();
    dirtyByAcc[acc] = dirty;
    $('btnSaveCfg').disabled = !dirty;
    const hint = $('cfgHint');
    if (hubHook('onConfigDirty', dirty, acc, immediate) === true) return;
    setText(hint, dirty ? 'Alterações pendentes' : '');
    setClass(hint, dirty ? 'hint-text dirty' : 'hint-text');
}

function readCheckedPotions() {
    return Array.from(document.querySelectorAll('.cfg-zone input[data-potion]:checked'))
        .map((el) => Number(el.dataset.potion))
        .filter((n) => Number.isFinite(n));
}

function readCheckedRewards(attr) {
    return Array.from(document.querySelectorAll(`.cfg-zone input[${attr}]:checked`))
        .map((el) => el.getAttribute(attr))
        .filter(Boolean);
}

function formatBonusMins(mins) {
    const m = Math.max(0, Math.floor(Number(mins || 0)));
    if (m <= 0) return 'off';
    const h = Math.floor(m / 60);
    const r = m % 60;
    return h > 0 ? `${h}h${String(r).padStart(2, '0')}m` : `${r}m`;
}

/** Campo vazio = o servidor usa 35% do alvo. */
function readMinField(id) {
    const raw = String($(id)?.value ?? '').trim();
    if (!raw) return null;
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n >= 1 ? n : null;
}

function readConfigForm() {
    const targetBalls = $('cTargetBalls').value === '' ? 50 : Math.max(0, Number($('cTargetBalls').value));
    const targetRevives = Math.max(0, Number($('cTargetRevives').value) || 0);
    const liveTwitchRewards = readCheckedRewards('data-tw-reward');
    const liveKickRewards = readCheckedRewards('data-kk-reward');
    const fallbackKind = liveTwitchRewards[0] || liveKickRewards[0] || 'xp';
    const config = {
        caidosEnabled: $('cCaidos').checked,
        ensureNativeAutoHeal: $('cNativeHeal').checked,
        keepAutoPotion: $('cKeepAutoPotion').checked,
        keepAutoRevive: $('cKeepAutoRevive').checked,
        keepAutoReturn: $('cKeepAutoReturn').checked,
        restockEnabled: $('cRestock').checked,
        dailyPassEnabled: $('cPass').checked,
        preyEnabled: $('cPrey').checked,
        preySelection: $('cPreySelection').value,
        incubatorEnabled: Boolean($('cIncubator')?.checked),
        incubatorFirst: $('cIncubatorFirst').value,
        incubatorDropLowNota: Boolean($('cIncubatorDropLowNota')?.checked),
        autoSeasonalSwap: Boolean($('cAutoSeasonalSwap')?.checked),
        autoTeamManage: Boolean($('cAutoTeamManage')?.checked),
        autoPokedexEvolve: Boolean($('cAutoPokedexEvolve')?.checked),
        topCatchPreferEasyStage: $('cTopCatchPreferEasyStage') ? Boolean($('cTopCatchPreferEasyStage').checked) : true,
        liveEnabled: $('cLives').checked,
        liveStreakWatch: $('cLiveStreak').checked,
        liveAutoFollow: $('cLiveFollow').checked,
        liveSmartBalance: $('cLiveSmart').checked,
        liveBuffPriority: readLivePriority(),
        liveSyncPlatforms: Boolean($('cLiveSyncPlatforms')?.checked),
        liveTargetHoursByKind: readLiveHours(),
        economyMode: $('cEconomy').checked ? 'on' : 'auto',
        economyPingOnly: $('cEconomyPingOnly').checked,
        standbyOn4001: $('cStandby').checked,
        preferredBall: $('cBall').value,
        targetBalls,
        targetPotions: Math.max(0, Number($('cTargetPotions').value) || 0),
        preferredPotionIds: readCheckedPotions(),
        restockPotionId: $('cRestockPotion').value === 'opt' ? 0 : (Number($('cRestockPotion').value) || 0),
        potionOptimize: $('cRestockPotion').value === 'opt',
        ballEconomy: $('cBallEconomy').checked,
        ballMaxGoldPerThrow: Math.max(0, Math.floor(Number($('cBallMaxGoldPerThrow').value) || 0)),
        pvpQueue: $('cPvpQueue').checked,
        pvpAutoTeam: Boolean($('cPvpAutoTeam')?.checked),
        pvpMonitor: $('cPvpMonitor').checked,
        pvpKeepAlive: Boolean($('cPvpKeepAlive')?.checked),
        pvpKeepAliveHours: Number($('cPvpKeepAliveHours')?.value || 6),
        autoGymChallenge: Boolean($('cAutoGymChallenge')?.checked),
        pvpMonitorLevel: $('cPvpMonitorLevel').value,
        targetRevives,
        restockRevive: targetRevives > 0,
        minBalls: readMinField('cMinBalls'),
        minPotions: readMinField('cMinPotions'),
        minRevives: readMinField('cMinRevives'),
        minGoldReserve: Math.max(0, Number($('cReserve').value) || 0),
        huntGuideMode: $('cGuideMode').value,
        huntGuideMetric: $('cGuideMetric').value,
        huntGuideSource: $('cGuideSource').value,
        huntOptUseHistory: $('cHuntOptHistory')?.checked !== false,
        huntOptUseBestiary: $('cHuntOptBestiary')?.checked !== false,
        huntOptUseCollection: $('cHuntOptCollection')?.checked !== false,
        farmObjective: $('cFarmObjective')?.value || 'off',
        farmObjectiveFocus: $('cFarmObjectiveFocus')?.value || 'xp',
        liveRewardType: fallbackKind,
        liveTwitchRewards,
        liveKickRewards,
        liveRewardTier: $('cLiveTier').value,
        liveMaxTwitchSlots: Number($('cLiveMaxTw').value) || 4,
        liveMaxKickSlots: Number($('cLiveMaxKk').value) || 2,
        liveCustomTwitch: $('cLiveCustomTw').value.trim(),
        liveCustomKick: $('cLiveCustomKk').value.trim(),
        autoCraftShinyEgg: Boolean($('cAutoCraftShinyEgg')?.checked ?? true),
        autoSacrificeRedeem: Boolean($('cAutoSacrificeRedeem')?.checked),
        autoSacrificeMinPts: Number($('cAutoSacrificeMinPts')?.value || 50) || 50,
        autoRaidEnroll: Boolean($('cAutoRaidEnroll')?.checked),
        autoRaidTeam: Boolean($('cAutoRaidTeam')?.checked),
        autoShowdownEnroll: Boolean($('cAutoShowdownEnroll')?.checked),
        autoMisticoEnter: Boolean($('cAutoMisticoEnter')?.checked),
        autoBossEnabled: Boolean($('cAutoBossEnabled')?.checked),
        autoBossPrize: $('cAutoBossPrize')?.value || 'mega',
        autoBossReserveTokens: Math.max(0, Math.min(999, Math.floor(Number($('cAutoBossReserveTokens')?.value ?? 10) || 0))),
        autoSafariSmart: Boolean($('cAutoSafariSmart')?.checked),
        autoSafariRequireAllBuffs: Boolean($('cAutoSafariRequireAllBuffs')?.checked),
        autoSafariReserveTickets: Math.max(0, Math.min(9999, Math.floor(Number($('cAutoSafariReserveTickets')?.value) || 0))),
        autoTowerEnabled: Boolean($('cAutoTowerEnabled')?.checked),
        autoTowerChoice: $('cAutoTowerChoice')?.checked !== false,
        autoTowerTarget: $('cAutoTowerTarget')?.value === 'auto' ? 'auto' : (Number($('cAutoTowerTarget')?.value) || 'auto'),
        autoTowerTeamSwap: Boolean($('cAutoTowerTeamSwap')?.checked ?? true),
        autoTowerAvoidNearReset: Boolean($('cAutoTowerAvoidNearReset')?.checked ?? true),
        autoTowerReserveTokens: Math.max(0, Math.min(999, Math.floor(Number($('cAutoTowerReserveTokens')?.value) || 0))),
        autoExtendListings: Boolean($('cAutoExtendListings')?.checked),
        autoExtendMaxFeePct: Number($('cAutoExtendMaxFee')?.value) || 25,
        autoOptimizeGear: Boolean($('cAutoOptimizeGear')?.checked),
        autoOutlandTier: Boolean($('cAutoOutlandTier')?.checked),
    };
    return config;
}

async function applyConfigTo(acc, config) {
    const res = await sendAction('set-config', { config }, acc);
    const wv = webviews.get(acc);
    if (res?.ok && wv && 'sniperHideLotteryPopup' in config) {
        wv.executeJavaScript(`window.__pbSetHideMarketLottery && window.__pbSetHideMarketLottery(${JSON.stringify(Boolean(config.sniperHideLotteryPopup))})`).catch(() => {});
    }
    return res;
}

const accountListLabel = (accs) => accs.length === 1 ? `Conta ${accs[0]}` : `Contas ${accs.slice(0, -1).join(', ')} e ${accs.at(-1)}`;

/** Aplica o ajuste de um aviso em cada conta e só confirma quando todas aceitarem. */
async function applyModeFix(accs, config, label) {
    const failed = [];
    let reason = '';
    for (const acc of accs) {
        const res = await applyConfigTo(acc, config).catch(() => null);
        if (res?.ok) continue;
        failed.push(acc);
        reason ||= res?.error || '';
    }
    const single = accs.length === 1;
    showToast({
        kind: failed.length ? 'warn' : 'ok',
        title: accountListLabel(accs),
        text: !failed.length ? `Ajuste aplicado: ${label}`
            : single ? reason || 'Não foi possível aplicar. Tente de novo.'
                : `Não foi possível aplicar ${failed.length === 1 ? 'na' : 'nas'} ${accountListLabel(failed)}. Tente de novo.`,
        ...(single ? { account: accs[0] } : {}),
    });
    return !failed.length;
}

async function saveConfig() {
    const acc = configAccount();
    const config = readConfigForm();
    try {
        const res = await applyConfigTo(acc, config);
        if (res?.ok && configAccount() === acc) {
            setConfigDirty(false);
            setText($('cfgHint'), 'Alterações salvas');
        } else if (res && !res.ok && configAccount() === acc) {
            const msg = res.error || 'Não foi possível salvar.';
            setText($('cfgHint'), `Falha ao salvar: ${msg}`);
            showToast({ kind: 'error', title: `Conta ${acc}`, text: msg, account: acc });
        }
        return res;
    } catch (err) {
        const msg = err?.message || 'Não foi possível salvar.';
        if (configAccount() === acc) setText($('cfgHint'), `Falha ao salvar: ${msg}`);
        showToast({ kind: 'error', title: `Conta ${acc}`, text: msg, account: acc });
        return { ok: false, error: msg };
    }
}

let lastModeWarnSig = '';

function renderModeWarningsBanner(data) {
    const host = $('modeWarnBanner');
    if (!host) return;
    const rawList = Array.isArray(data?.modeWarnings) ? data.modeWarnings : [];
    const rawCodes = new Set(rawList.map((w) => String(w.code)));
    for (const key of [...dismissedModeWarns]) {
        if (key.startsWith(`${activeAccount}:`) && !rawCodes.has(key.slice(`${activeAccount}:`.length))) {
            dismissedModeWarns.delete(key);
        }
    }
    const list = rawList.filter((w) => !dismissedModeWarns.has(`${activeAccount}:${w.code}`));
    const sig = `${activeAccount}|${list.map((w) => `${w.code}:${w.severity}`).join(',')}`;
    if (sig === lastModeWarnSig) return;
    lastModeWarnSig = sig;
    host.classList.toggle('hidden', list.length === 0);
    if (list.length === 0) {
        host.replaceChildren();
        return;
    }
    const frag = document.createDocumentFragment();
    for (const w of list) {
        const card = document.createElement('div');
        setClass(card, `mode-warn-item ${w.severity === 'danger' ? 'danger' : 'warn'}`);
        // Título sempre à vista; a explicação abre no clique para não empurrar os números do painel
        const head = document.createElement('details');
        setClass(head, 'mode-warn-more');
        head.open = w.severity === 'danger';
        const title = document.createElement('summary');
        setClass(title, 'mode-warn-title');
        setText(title, w.title);
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        setClass(closeBtn, 'mode-warn-close');
        closeBtn.title = 'Fechar aviso';
        closeBtn.setAttribute('aria-label', 'Fechar aviso');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => {
            dismissedModeWarns.add(`${activeAccount}:${w.code}`);
            lastModeWarnSig = '';
            renderModeWarningsBanner(snapshots[activeAccount]);
        });
        const detail = document.createElement('div');
        setClass(detail, 'mode-warn-detail');
        setText(detail, w.detail);
        head.append(title, detail);
        card.append(head, closeBtn);
        if (w.fixAction === 'recover-sessions') {
            const actRow = document.createElement('div');
            setClass(actRow, 'mode-warn-actions');
            const btn = document.createElement('button');
            btn.type = 'button';
            setClass(btn, 'btn sm warn');
            setText(btn, w.fixLabel || 'Recuperar sessões');
            btn.title = 'Abre o assistente que importa as contas do PokeIdleMulti, IdleDeck ou PokeGrid. O Nexo fecha durante a importação.';
            btn.addEventListener('click', async () => {
                const res = await window.pokeHub.recoverSessions().catch((e) => ({ ok: false, error: e?.message || String(e) }));
                if (!res?.ok) {
                    showToast({ kind: 'warn', title: 'Recuperar sessões', text: res?.error || 'Não consegui abrir o assistente.', account: activeAccount });
                }
            });
            actRow.appendChild(btn);
            card.appendChild(actRow);
        }
        if (w.fixConfig) {
            const actRow = document.createElement('div');
            setClass(actRow, 'mode-warn-actions');
            const btn = document.createElement('button');
            btn.type = 'button';
            setClass(btn, 'btn sm warn');
            const fixLabel = w.fixLabel || 'Restaurar modo completo';
            setText(btn, 'Corrigir');
            btn.title = fixLabel;
            btn.setAttribute('aria-label', fixLabel);
            btn.addEventListener('click', async () => {
                const targetAcc = activeAccount;
                dirtyByAcc[targetAcc] = false;
                await applyModeFix([targetAcc], w.fixConfig, fixLabel);
            });
            actRow.appendChild(btn);
            card.appendChild(actRow);
        }
        frag.appendChild(card);
    }
    host.replaceChildren(frag);
}

const LIVE_PRIO_IDS = ['cLivePrio1', 'cLivePrio2', 'cLivePrio3'];
let lastLivePrio = ['shiny', 'captura', 'xp'];
const readLivePriority = () => LIVE_PRIO_IDS.map((id, i) => $(id)?.value || lastLivePrio[i]);
function writeLivePriority(order) {
    lastLivePrio = Array.isArray(order) && order.length === 3 ? [...order] : ['shiny', 'captura', 'xp'];
    LIVE_PRIO_IDS.forEach((id, i) => { if ($(id)) $(id).value = lastLivePrio[i]; });
}
const LIVE_HOURS_SELECTS = () => [...document.querySelectorAll('.cfg-zone select[data-live-hours]')];
// Mesma ordem que o motor grava: a comparação do salvamento é pelo texto e não pode acusar mudança à toa.
const readLiveHours = () => Object.fromEntries(BUFF_KINDS.map(([kind]) => [kind, Number(LIVE_HOURS_SELECTS().find((el) => el.dataset.liveHours === kind)?.value) || 24]));
/** Cada buff mostra o próprio tempo; sem tempo próprio, mostra o tempo geral que a conta já usava. */
function writeLiveHours(values) {
    for (const el of LIVE_HOURS_SELECTS()) {
        const value = String(values.liveTargetHoursByKind?.[el.dataset.liveHours] ?? values.liveTargetHours ?? 24);
        // Tempo fora da lista (vindo de um arquivo importado): entra como opção para não virar outro valor ao salvar.
        if (![...el.options].some((o) => o.value === value)) el.add(new Option(`${value} h`, value));
        // Vale também para o campo em foco: valor velho aqui seria gravado por cima no próximo salvamento.
        if (el.value !== value) el.value = value;
    }
}
const LIVE_SLOTS_LIGHT = 12;
/** Custo das lives somando as contas: a que está aberta usa o que está escrito nos campos. */
function renderLiveSlotsCost() {
    let tw = 0;
    let kk = 0;
    let heavy = false;
    for (const acc of ACCOUNTS) {
        const cfg = snapshots[acc]?.config;
        const editing = acc === activeAccount;
        if (!editing && !cfg?.liveEnabled) continue;
        const read = (id, saved, base) => Math.max(1, Math.min(30, Math.round(Number(editing ? $(id).value : saved) || base)));
        const a = read('cLiveMaxTw', cfg?.liveMaxTwitchSlots, 4);
        const b = read('cLiveMaxKk', cfg?.liveMaxKickSlots, 2);
        tw += a;
        kk += b;
        heavy ||= Math.max(a, b) > LIVE_SLOTS_LIGHT;
    }
    const cost = `Somando as contas: até ${tw} sinais por minuto na Twitch e ${kk} conexões abertas na Kick.`;
    setText($('liveSlotsCost'), heavy
        ? `${cost} Mais de 12 por conta usa mais internet e processador, e pode atrasar baús e compras. O ganho é pegar mais sequências na Twitch: os pontos de assistir quase não sobem.`
        : cost);
    $('liveSlotsCost').classList.toggle('hint-warn', heavy);
}
for (const id of ['cLiveMaxTw', 'cLiveMaxKk']) $(id)?.addEventListener('input', renderLiveSlotsCost);
/** Escolher um buff que já está em outra posição troca os dois de lugar: a ordem nunca repete. */
function onLivePriorityChange(ev) {
    const pos = LIVE_PRIO_IDS.indexOf(ev.target?.id);
    if (pos < 0) return;
    const next = [...lastLivePrio];
    const from = next.indexOf(ev.target.value);
    if (from >= 0) next[from] = next[pos];
    next[pos] = ev.target.value;
    writeLivePriority(next);
}
function renderLivePrioNote() {
    const note = $('livePrioNote');
    if (!note) return;
    const off = LIVE_PRIO_IDS.map((id) => $(id)?.selectedOptions?.[0]).filter((o) => o
        && !document.querySelector(`.cfg-zone [data-tw-reward="${o.value}"]:checked, .cfg-zone [data-kk-reward="${o.value}"]:checked`));
    note.classList.toggle('warn', off.length > 0);
    note.textContent = off.length ? `Sem comprar: ${off.map((o) => o.textContent).join(' e ')}. Marque logo abaixo, na Twitch ou na Kick, para entrar na ordem.`
        : $('cLiveSmart')?.checked
        ? 'Os pontos ficam guardados para o primeiro da fila até ele bater a meta; só depois passam para o próximo.'
        : 'Com a opção acima desligada, a ordem só decide quem é comprado antes quando dois buffs acabam juntos.';
}

function renderConfigModePreview() {
    renderLivePrioNote();
    const box = $('cfgModeWarnBox');
    if (!box) return;
    const pingOnly = Boolean($('cEconomyPingOnly')?.checked);
    const serverEco = Boolean($('cEconomy')?.checked);
    const caidosOn = Boolean($('cCaidos')?.checked);
    const livesOn = Boolean($('cLives')?.checked);
    const smartOn = Boolean($('cLiveSmart')?.checked);
    const objMode = $('cFarmObjective')?.value || 'off';

    const items = [];
    if (pingOnly) {
        items.push({
            cls: 'danger',
            title: 'Farm pausado: a conta só fica conectada',
            detail: 'Captura, reposição, passe diário, Prey e /hunt estão pausados. Só a conexão e as lives continuam.',
        });
    } else {
        if (!caidosOn) {
            const objLabel = objMode === 'pokedex'
                ? 'Completar Pokédex'
                : (objMode === 'topcatch' ? 'Modo Top Catch' : (objMode === 'bestiary' ? 'Bestiário' : (objMode === 'team-pvp' ? 'Montar Time PvP' : '')));
            items.push({
                cls: objLabel ? 'danger' : 'warn',
                title: objLabel ? `Limitação ativa: ${objLabel} exige captura automática` : 'Limitação ativa: Captura automática desligada',
                detail: objLabel
                    ? `Sem "Capturar Pokémon caídos", o modo ${objLabel} não captura os Pokémon pendentes para avançar de mapa.`
                    : 'O bot não vai lançar Pokébolas em Pokémon caídos nem em Shinies.',
            });
        }
        if (serverEco) {
            items.push({
                cls: 'warn',
                title: 'Economia do servidor ligada',
                detail: 'No Modo Eco o bot recebe menos dados do jogo e pode perder alguns Pokémon caídos. Desligue para capturar o máximo.',
            });
        }
    }

    if (items.length === 0) {
        items.push({
            cls: 'ok',
            title: 'Captura automática ligada',
            detail: `Toda bola jogada é uma chance de shiny, com o jogo aberto ou no Modo Eco.${livesOn ? (smartOn ? ' Buffs das lives ligados.' : ' Lives ligadas.') : ''}`,
        });
    }

    const frag = document.createDocumentFragment();
    for (const it of items) {
        const el = document.createElement('div');
        setClass(el, `mode-warn-item ${it.cls}`);
        const t = document.createElement('div');
        setClass(t, 'mode-warn-title');
        setText(t, it.title);
        const d = document.createElement('div');
        setClass(d, 'mode-warn-detail');
        setText(d, it.detail);
        el.append(t, d);
        frag.appendChild(el);
    }
    box.replaceChildren(frag);
}

const slotDomCache = new Map();
function getSlotDom(acc) {
    let refs = slotDomCache.get(acc);
    if (!refs || (refs.tabBtn && !refs.tabBtn.isConnected)) {
        refs = {
            tabBtn: document.querySelector(`.acc-tab[data-acc="${acc}"]`),
            primary: document.querySelector(`[data-slot-act="primary"][data-slot="${acc}"]`),
            game: document.querySelector(`[data-slot-act="game"][data-slot="${acc}"]`),
            reloadBtn: document.querySelector(`[data-slot-act="reload"][data-slot="${acc}"]`),
            scaleBtn: document.querySelector(`[data-slot-act="scale"][data-slot="${acc}"]`),
            openGame: $(`wv-ph-${acc}`)?.querySelector('.wv-open-game') || null,
        };
        slotDomCache.set(acc, refs);
    }
    return refs;
}

const topSlotSigs = new Map();
function renderTopTabsAndSlots() {
    applyAccountTabOrder();
    if (viewMode === 'grid' && accSortMode !== 'manual' && !$('browserStage')?.classList.contains('dragging')) {
        applyGridLayout();
    }
    const lang = document.documentElement.lang || 'pt-BR';
    const scale = window.nexoWvZoom?.getScale?.() || 0;
    for (const acc of ACCOUNTS) {
        const s = snapshots[acc];
        const status = s?.status || 'disconnected';
        const nick = s?.trainer?.nick && s.trainer.nick !== '-'
            ? s.trainer.nick
            : (s?.session?.nick || `Conta ${acc}`);
        const hunt = confirmedHunt(s);
        const stale = ['connected', 'bridge'].includes(status) && hasStaleGameData(s);
        const stLabel = stale ? 'Dados atrasados' : (STATUS_LABELS[status] || status.toUpperCase());
        const isEmbedded = webviews.has(acc);
        rememberPokemonReading(acc, s);
        renderWebviewStatus(acc);
        const warns = Array.isArray(s?.modeWarnings) ? s.modeWarnings : [];
        const pvpm = s?.gameIntel?.pvpMeta;
        const queued = Boolean(pvpm?.monitor?.queued || pvpm?.rankIntel?.inQueue);
        const pokemon = s?.activePokemon?.name || '';
        const featured = $(`wv-slot-${acc}`)?.classList.contains('grid-featured') ? 1 : 0;
        const pending = pendingAccountActions.has(acc) ? 1 : 0;
        const loginInProgress = s?.loginInProgress ? 1 : 0;
        const st = s?.stats;
        const phSig = isEmbedded ? '' : `${s?.huntGuide?.note || ''}|${st?.xpPerHour}|${st?.netGoldPerHour ?? st?.goldPerHour}|${st?.avgKillSec}|${st?.kills}|${st?.captures}|${st?.capturePerKillPct}|${s?.drops?.focusLabel || ''}|${(s?.drops?.featured || []).map((d) => `${d.key}:${d.qty}`).join(',')}`;
        const slotSig = `${lang}|${viewMode}|${status}|${nick}|${hunt}|${stale ? 1 : 0}|${isEmbedded ? 1 : 0}|${warns.length}|${queued ? 1 : 0}|${pokemon}|${featured}|${pending}|${loginInProgress}|${scale}|${phSig}`;
        if (topSlotSigs.get(acc) === slotSig) continue;
        topSlotSigs.set(acc, slotSig);

        const slotDom = getSlotDom(acc);
        const tabBtn = slotDom.tabBtn;
        if (tabBtn) {
            tabBtn.classList.toggle('has-mode-warn', warns.length > 0);
            const t = (label) => window.nexoI18n?.t(label) || label;
            const account = t(`Conta ${acc}`);
            const tabTitle = [account, nick === `Conta ${acc}` ? '' : nick, pokemon,
                t(!stale && queued ? 'Na fila do PvP' : stLabel)].filter(Boolean).join(' · ');
            if (tabBtn.title !== tabTitle) tabBtn.title = tabTitle;
            if (tabBtn.dataset.tip !== tabTitle) tabBtn.dataset.tip = tabTitle;
            if (tabBtn.getAttribute('aria-label') !== tabTitle) tabBtn.setAttribute('aria-label', tabTitle);
        }
        const dot = $(`dot-${acc}`);
        setClass(dot, `acc-dot ${status}`);
        const tabName = $(`tabName-${acc}`);
        if (tabName) setText(tabName, nick);
        const tabSub = $(`tabSub-${acc}`);
        if (tabSub) {
            // Só o sinal: o nome da conta tem prioridade na aba e o motivo do aviso fica na dica e no painel.
            setText(tabSub, warns.length > 0 ? '⚠' : '');
        }

        // Browser slot header & placeholder
        const sDot = $(`slotDot-${acc}`);
        setClass(sDot, `acc-dot ${status}`);
        const sTitle = $(`slotTitle-${acc}`);
        setText(sTitle, nick === `Conta ${acc}` ? 'Conta' : nick);
        const sHunt = $(`slotHunt-${acc}`);
        // "Embutido" é o estado normal do jogo aberto: não precisa aparecer no cabeçalho.
        setText(sHunt, [featured ? 'Em destaque' : '', hunt, status === 'bridge' && !stale ? '' : stLabel].filter(Boolean).join(' · '));
        const identity = [nick === `Conta ${acc}` ? nick : `Conta ${acc} · ${nick}`, hunt, stLabel].filter(Boolean).join(' · ');
        if (sTitle && sTitle.title !== identity) sTitle.title = identity;
        if (sTitle && sTitle.getAttribute('aria-label') !== identity) sTitle.setAttribute('aria-label', identity);

        const connection = !isEmbedded ? accountConnectionAction(s) : null;
        const running = RUNNING_STATUSES.includes(status);
        const primary = slotDom.primary;
        const game = slotDom.game;
        const action = isEmbedded ? 'eco' : (connection?.action || (running ? 'game' : 'start'));
        if (primary) {
            if (primary.dataset.accountAction !== action) primary.dataset.accountAction = action;
            setDisabled(primary, Boolean(connection && s?.loginInProgress) || pendingAccountActions.has(acc));
            const label = isEmbedded ? 'Modo Eco' : connection && s?.loginInProgress ? 'Conectando…'
                : connection?.label || (running ? 'Abrir jogo' : status === 'paused' ? 'Retomar farm' : 'Iniciar farm');
            setText(primary, label);
            const tip = isEmbedded
                ? 'Fecha a tela do jogo e continua farmando, usando menos memória'
                : `${label} · Conta ${acc}`;
            if (primary.title !== tip) primary.title = tip;
        }
        const gameHidden = isEmbedded || action === 'game';
        if (game && game.hidden !== gameHidden) game.hidden = gameHidden;
        const reloadBtn = slotDom.reloadBtn;
        if (reloadBtn && reloadBtn.hidden !== !isEmbedded) reloadBtn.hidden = !isEmbedded;
        const scaleBtn = slotDom.scaleBtn;
        if (scaleBtn) {
            if (scaleBtn.hidden !== !isEmbedded) scaleBtn.hidden = !isEmbedded;
            const sc = window.nexoWvZoom.getScale();
            const lbl = sc > 0 ? `Zoom do jogo: ${sc}%` : 'Zoom do jogo: automático';
            if (scaleBtn.textContent !== lbl) scaleBtn.textContent = lbl;
        }

        if (!isEmbedded) {
            const openGame = slotDom.openGame;
            if (openGame) {
                const nextAct = connection?.action || 'game';
                if (openGame.dataset.accountAction !== nextAct) openGame.dataset.accountAction = nextAct;
                setText(openGame, connection?.label || 'Abrir jogo');
                setDisabled(openGame, pendingAccountActions.has(acc) || Boolean(s?.loginInProgress));
            }
            const phTitle = $(`phTitle-${acc}`);
            const phSub = $(`phSub-${acc}`);
            const phStats = $(`phStats-${acc}`);
            if (phTitle) {
                setText(phTitle, status === 'connected'
                    ? `${nick} · Modo Eco`
                    : [`Conta ${acc}`, nick === `Conta ${acc}` ? '' : nick, stLabel].filter(Boolean).join(' · '));
            }
            if (phSub) {
                const guideNote = s?.huntGuide?.note ? ` /hunt: ${s.huntGuide.note}` : '';
                setText(phSub, status === 'connected'
                    ? `Continua farmando sem a tela do jogo.${guideNote}`
                    : connection ? 'Conecte o PokeIdle para carregar esta conta.' : 'O jogo está fechado. Abra para ver e jogar aqui.');
            }
            if (phStats && !(viewMode === 'grid' && $(`wv-ph-${acc}`)?.classList.contains('has-live'))) {
                if (status === 'connected' || status === 'paused') {
                    const st = s?.stats || {};
                    const dr = s?.drops || {};
                    const hitDrops = (dr.featured || []).filter((d) => d.qty > 0).slice(0, 3);
                    const dropsSummary = hitDrops.length > 0
                        ? hitDrops.map((d) => `${d.name} x${d.qty}`).join(' · ')
                        : (dr.focusLabel ? `${dr.focusLabel} · 0 drops` : '0 drops');
                    const avgKillTxt = st.avgKillSec > 0 ? `${String(st.avgKillSec).replace('.', ',')}s` : '-';
                    const capPctTxt = st.kills > 0 ? `${String(st.capturePerKillPct || 0).replace('.', ',')}%` : '-';
                    const markup = [
                        `<span class="mini-stat">Hunt: <b>${escapeHtml(hunt || '-')}</b></span>`,
                        `<span class="mini-stat">XP/h: <b>${fmtNum(st.xpPerHour)}</b></span>`,
                        `<span class="mini-stat">Líq./h: <b>${fmtNum(st.netGoldPerHour ?? st.goldPerHour)}</b></span>`,
                        `<span class="mini-stat">Abate: <b>${avgKillTxt}</b> · Cap/abate: <b>${capPctTxt}</b></span>`,
                        `<span class="mini-stat${hitDrops.length ? ' drop-hi' : ''}">Drops: <b>${escapeHtml(dropsSummary)}</b></span>`,
                    ].join('');
                    if (phStats.dataset.signature !== markup) {
                        phStats.dataset.signature = markup;
                        phStats.innerHTML = markup;
                    }
                } else {
                    // Conta parada: em vez de um quadro vazio, mostra o que ficou guardado (recordes e última leitura).
                    let rec = {};
                    try { rec = JSON.parse(localStorage.getItem('nexo.records.v1') || '{}')[String(acc)] || {}; } catch { rec = {}; }
                    const st = s?.stats || {};
                    const chips = [];
                    if (rec.xpH > 0) chips.push(`<span class="mini-stat" title="Maior XP/h registrado">Recorde XP/h: <b>${fmtNum(rec.xpH)}</b></span>`);
                    if (rec.profitH > 0) chips.push(`<span class="mini-stat" title="Maior lucro/h registrado">Recorde lucro/h: <b>${fmtNum(rec.profitH)}</b></span>`);
                    if (rec.capPct > 0) chips.push(`<span class="mini-stat" title="Melhor taxa de captura por abate">Cap/abate: <b>${String(rec.capPct).replace('.', ',')}%</b></span>`);
                    if (rec.noDeathStreak > 0) chips.push(`<span class="mini-stat" title="Maior sequência sem morrer">Sem morte: <b>${fmtNum(rec.noDeathStreak)}</b></span>`);
                    if (Number(st.kills) > 0) chips.push(`<span class="mini-stat" title="Última leitura desta conta">Abates: <b>${fmtNum(st.kills)}</b> · Capturas: <b>${fmtNum(st.captures || 0)}</b></span>`);
                    const markup = chips.length
                        ? `<div class="ph-offline-head">Guardado desta conta</div>${chips.join('')}`
                        : '';
                    if (phStats.dataset.signature !== markup) {
                        if (markup) { phStats.dataset.signature = markup; phStats.innerHTML = markup; }
                        else { delete phStats.dataset.signature; phStats.replaceChildren(); }
                    }
                }
            }
        }
    }
}

function configAccount() {
    return hubHook('getSettingsAccount') || activeAccount;
}

async function runConnectionAction(action, payload = {}, acc = configAccount()) {
    const status = $('settingsConnectionStatus');
    status.dataset.account = String(acc);
    setText(status, 'Processando…');
    try {
        const result = await sendAction(action, payload, acc);
        if (configAccount() === acc) setText(status, result?.ok ? 'Solicitação concluída.' : result?.error || 'Não foi possível concluir.');
        return result;
    } catch (err) {
        if (configAccount() === acc) setText(status, err?.message || 'Não foi possível concluir.');
        return { ok: false, error: err?.message };
    }
}

const FARM_ALERT_FLAGS = ['idle', 'loss', 'lowStock', 'emptyStock', 'connection', 'blocked', 'tokenExpiry'];
const FARM_ALERT_LIMITS = { idleMinutes: 8, windowMinutes: 10, lossPerHour: 5000, lowQty: 10 };
const farmAlertDrafts = new Map();
const farmAlertSaves = new Map();
const farmAlertSending = new Set();

const farmAlertValues = (acc) => ({ idle: true, ...FARM_ALERT_LIMITS, ...(farmAlertDrafts.get(acc) || snapshots[acc]?.config?.farmAlerts) });

/** Envia o estado mais recente dos alertas; o que mudar durante o envio vai em seguida, na mesma conta. */
async function saveFarmAlerts(acc) {
    if (farmAlertSending.has(acc)) return;
    farmAlertSending.add(acc);
    let res;
    let sent;
    do {
        sent = farmAlertDrafts.get(acc);
        res = await runGameAction('set-config', { config: { farmAlerts: sent } }, '', acc);
    } while (farmAlertDrafts.get(acc) !== sent);
    farmAlertSending.delete(acc);
    farmAlertDrafts.delete(acc);
    farmAlertSaves.set(acc, res?.ok ? 'Salvo' : 'Falha ao salvar. Tente novamente.');
    if (configAccount() === acc) renderFarmAlertForm(acc, snapshots[acc]?.config);
}

function onFarmAlertChange({ target }) {
    const form = $('farmAlertForm');
    const acc = Number(form.dataset.acc);
    if (!acc || !target.name) return;
    delete target.dataset.editing;
    const values = farmAlertValues(acc);
    const value = target.type === 'checkbox' ? target.checked : Number(target.value);
    if (!target.checkValidity()) {
        target.value = values[target.name];
        farmAlertSaves.set(acc, 'Valor fora do limite. Não foi salvo.');
        setText($('farmAlertStatus'), farmAlertSaves.get(acc));
        return;
    }
    if (value === values[target.name]) return;
    farmAlertDrafts.set(acc, { ...values, [target.name]: value });
    farmAlertSaves.set(acc, 'Salvando…');
    setText($('farmAlertStatus'), 'Salvando…');
    void saveFarmAlerts(acc);
}

function renderFarmAlertForm(acc, config) {
    const form = $('farmAlertForm');
    const values = farmAlertDrafts.get(acc) || config?.farmAlerts || {};
    const status = farmAlertSaves.get(acc) || '';
    const sig = JSON.stringify([acc, values, status, Boolean(config)]);
    if (form.dataset.sig === sig) return;
    form.dataset.sig = sig;
    const sameAccount = form.dataset.acc === String(acc);
    form.dataset.acc = String(acc);
    for (const key of FARM_ALERT_FLAGS) form.elements[key].checked = values[key] ?? key === 'idle';
    for (const [key, fallback] of Object.entries(FARM_ALERT_LIMITS)) {
        const field = form.elements[key];
        if (sameAccount && field.dataset.editing) continue; // número ainda sendo digitado
        delete field.dataset.editing;
        field.value = values[key] ?? fallback;
    }
    for (const field of form.querySelectorAll('input')) field.disabled = !config;
    setText($('farmAlertStatus'), status);
}

function renderAccountSettings() {
    const acc = configAccount();
    const data = snapshots[acc];
    if (isPanelVisible($('huntControlCard'))) renderHuntControls(acc, data);
    renderFarmAlertForm(acc, data?.config);
    if (!data) return;
    const status = data.status || 'disconnected';
    const nick = data.trainer?.nick && data.trainer.nick !== '-'
        ? data.trainer.nick : (data.session?.nick || 'Conta ' + acc);
    const gamePots = Array.isArray(data.automation?.potionIds) ? data.automation.potionIds : [];
    setText($('activePotionsHint'), gamePots.length
        ? `No jogo: ${gamePots.map((id) => (POTION_LABELS[id] || `#${id}`).replace(' Potion', '')).join(', ')}`
        : 'vazio = usa as do jogo');

    const cfg = data.config;
    if (cfg && (!dirtyByAcc[acc] || lastRenderedAccount !== acc)) {
        const values = { ...cfg, ...hubHook('getConfigDraft', acc) };
        const cfgSig = `${acc}|${JSON.stringify(values)}|${gamePots.join(',')}`;
        if (cfgSig !== lastSettingsFormSig || lastRenderedAccount !== acc) {
            const accountChanged = lastRenderedAccount !== acc;
            lastSettingsFormSig = cfgSig;
            lastRenderedAccount = acc;
            $('cCaidos').checked = Boolean(values.caidosEnabled);
            $('cNativeHeal').checked = Boolean(values.ensureNativeAutoHeal);
            $('cKeepAutoPotion').checked = values.keepAutoPotion !== false;
            $('cKeepAutoRevive').checked = values.keepAutoRevive !== false;
            $('cKeepAutoReturn').checked = values.keepAutoReturn !== false;
            syncNativeHealKeep();
            $('cRestock').checked = Boolean(values.restockEnabled);
            $('cPass').checked = Boolean(values.dailyPassEnabled);
            $('cPrey').checked = Boolean(values.preyEnabled);
            if (accountChanged || document.activeElement !== $('cPreySelection')) $('cPreySelection').value = values.preySelection || 'unlocked';
            if ($('cIncubator')) $('cIncubator').checked = values.incubatorEnabled !== false;
            if ($('cIncubatorDropLowNota')) $('cIncubatorDropLowNota').checked = values.incubatorDropLowNota !== false;
            if (accountChanged || document.activeElement !== $('cIncubatorFirst')) $('cIncubatorFirst').value = values.incubatorFirst || 'shiny';
            if ($('cAutoSeasonalSwap')) $('cAutoSeasonalSwap').checked = Boolean(values.autoSeasonalSwap);
            if ($('cAutoTeamManage')) $('cAutoTeamManage').checked = Boolean(values.autoTeamManage);
            if ($('cAutoPokedexEvolve')) $('cAutoPokedexEvolve').checked = Boolean(values.autoPokedexEvolve);
            if ($('cTopCatchPreferEasyStage')) $('cTopCatchPreferEasyStage').checked = values.topCatchPreferEasyStage !== false;
            $('cLives').checked = Boolean(values.liveEnabled);
            $('cLiveStreak').checked = values.liveStreakWatch !== false;
            $('cLiveFollow').checked = values.liveAutoFollow !== false;
            $('cLiveSmart').checked = values.liveSmartBalance !== false;
            writeLivePriority(values.liveBuffPriority);
            if ($('cLiveSyncPlatforms')) $('cLiveSyncPlatforms').checked = Boolean(values.liveSyncPlatforms);
            writeLiveHours(values);
            $('cEconomy').checked = values.economyMode === 'on';
            $('cEconomyPingOnly').checked = Boolean(values.economyPingOnly);
            $('cStandby').checked = Boolean(values.standbyOn4001);
            $('cBall').value = values.preferredBall || 'auto';
            $('cTargetBalls').value = values.targetBalls ?? 50;
            $('cTargetPotions').value = values.targetPotions ?? 40;
            $('cRestockPotion').value = values.potionOptimize ? 'opt' : String(values.restockPotionId || 0);
            $('cBallEconomy').checked = Boolean(values.ballEconomy);
            if (accountChanged || document.activeElement !== $('cBallMaxGoldPerThrow')) $('cBallMaxGoldPerThrow').value = String(values.ballMaxGoldPerThrow ?? 0);
            $('cPvpQueue').checked = Boolean(values.pvpQueue);
            if ($('cPvpAutoTeam')) $('cPvpAutoTeam').checked = Boolean(values.pvpAutoTeam);
            $('cPvpMonitor').checked = values.pvpMonitor !== false;
            if ($('cPvpKeepAlive')) $('cPvpKeepAlive').checked = Boolean(values.pvpKeepAlive);
            if ($('cPvpKeepAliveHours')) $('cPvpKeepAliveHours').value = String(values.pvpKeepAliveHours || 6);
            if ($('cAutoGymChallenge')) $('cAutoGymChallenge').checked = Boolean(values.autoGymChallenge);
            $('cPvpMonitorLevel').value = values.pvpMonitorLevel || 'equilibrado';
            $('cTargetRevives').value = values.restockRevive === false ? 0 : (values.targetRevives ?? 20);
            $('cReserve').value = values.minGoldReserve ?? 0;
            // Mostra o mínimo só quando foge do padrão (35% do alvo); vazio continua automático.
            const autoMin = (target, floor) => Math.min(target, Math.max(floor, Math.round(target * 0.35)));
            const showMin = (id, val, target, floor) => {
                if (!$(id)) return;
                const t = Number(target || 0);
                $(id).value = val != null && t > 0 && Number(val) !== autoMin(t, floor) ? String(val) : '';
            };
            showMin('cMinBalls', values.minBalls, values.targetBalls ?? 50, 15);
            showMin('cMinPotions', values.minPotions, values.targetPotions ?? 40, 15);
            showMin('cMinRevives', values.minRevives, values.restockRevive === false ? 0 : (values.targetRevives ?? 20), 5);
            $('cGuideMode').value = values.huntGuideMode || 'off';
            $('cGuideMetric').value = values.huntGuideMetric || 'xp';
            if (accountChanged || document.activeElement !== $('cGuideSource')) $('cGuideSource').value = values.huntGuideSource || 'extension';
            if ($('cHuntOptHistory')) $('cHuntOptHistory').checked = values.huntOptUseHistory !== false;
            if ($('cHuntOptBestiary')) $('cHuntOptBestiary').checked = values.huntOptUseBestiary !== false;
            if ($('cHuntOptCollection')) $('cHuntOptCollection').checked = values.huntOptUseCollection !== false;
            if ($('cFarmObjective')) $('cFarmObjective').value = values.farmObjective || 'off';
            if ($('cFarmObjectiveFocus')) $('cFarmObjectiveFocus').value = values.farmObjectiveFocus || 'xp';
            $('cLiveTier').value = values.liveRewardTier || 'smart';
            $('cLiveMaxTw').value = values.liveMaxTwitchSlots ?? 4;
            $('cLiveMaxKk').value = values.liveMaxKickSlots ?? 2;
            renderLiveSlotsCost();
            $('cLiveCustomTw').value = values.liveCustomTwitch || '';
            $('cLiveCustomKk').value = values.liveCustomKick || '';
            if ($('cAutoCraftShinyEgg')) $('cAutoCraftShinyEgg').checked = values.autoCraftShinyEgg !== false;
            if ($('cAutoSacrificeRedeem')) $('cAutoSacrificeRedeem').checked = Boolean(values.autoSacrificeRedeem);
            if ($('cAutoSacrificeMinPts') && (accountChanged || document.activeElement !== $('cAutoSacrificeMinPts'))) {
                $('cAutoSacrificeMinPts').value = String(values.autoSacrificeMinPts || 50);
            }
            if ($('cAutoRaidEnroll')) $('cAutoRaidEnroll').checked = Boolean(values.autoRaidEnroll);
            if ($('cAutoRaidTeam')) $('cAutoRaidTeam').checked = Boolean(values.autoRaidTeam);
            if ($('cAutoShowdownEnroll')) $('cAutoShowdownEnroll').checked = Boolean(values.autoShowdownEnroll);
            if ($('cAutoMisticoEnter')) $('cAutoMisticoEnter').checked = Boolean(values.autoMisticoEnter);
            if ($('cAutoBossEnabled')) $('cAutoBossEnabled').checked = Boolean(values.autoBossEnabled);
            if ($('cAutoBossPrize') && (accountChanged || document.activeElement !== $('cAutoBossPrize'))) $('cAutoBossPrize').value = values.autoBossPrize || 'mega';
            if ($('cAutoBossReserveTokens') && (accountChanged || document.activeElement !== $('cAutoBossReserveTokens'))) $('cAutoBossReserveTokens').value = String(values.autoBossReserveTokens ?? 10);
            if ($('cAutoSafariSmart')) $('cAutoSafariSmart').checked = Boolean(values.autoSafariSmart);
            if ($('cAutoSafariRequireAllBuffs')) $('cAutoSafariRequireAllBuffs').checked = Boolean(values.autoSafariRequireAllBuffs);
            if ($('cAutoSafariReserveTickets') && (accountChanged || document.activeElement !== $('cAutoSafariReserveTickets'))) $('cAutoSafariReserveTickets').value = String(values.autoSafariReserveTickets ?? 0);
            if ($('cAutoTowerEnabled')) $('cAutoTowerEnabled').checked = Boolean(values.autoTowerEnabled);
            if ($('cAutoTowerChoice')) $('cAutoTowerChoice').checked = values.autoTowerChoice !== false;
            if ($('cAutoTowerTarget') && (accountChanged || document.activeElement !== $('cAutoTowerTarget'))) {
                $('cAutoTowerTarget').value = values.autoTowerTarget != null ? String(values.autoTowerTarget) : 'auto';
            }
            if ($('cAutoTowerTeamSwap')) $('cAutoTowerTeamSwap').checked = values.autoTowerTeamSwap !== false;
            if ($('cAutoTowerAvoidNearReset')) $('cAutoTowerAvoidNearReset').checked = values.autoTowerAvoidNearReset !== false;
            if ($('cAutoTowerReserveTokens') && (accountChanged || document.activeElement !== $('cAutoTowerReserveTokens'))) {
                $('cAutoTowerReserveTokens').value = String(values.autoTowerReserveTokens ?? 0);
            }
            if ($('cAutoExtendListings')) $('cAutoExtendListings').checked = Boolean(values.autoExtendListings);
            if ($('cAutoExtendMaxFee')) $('cAutoExtendMaxFee').value = String(values.autoExtendMaxFeePct ?? 25);
            if ($('cAutoOptimizeGear')) $('cAutoOptimizeGear').checked = Boolean(values.autoOptimizeGear);
            if ($('cAutoOutlandTier')) $('cAutoOutlandTier').checked = Boolean(values.autoOutlandTier);

            const prefPots = new Set(Array.isArray(values.preferredPotionIds) ? values.preferredPotionIds.map(Number) : []);
            document.querySelectorAll('.cfg-zone input[data-potion]').forEach((el) => {
                el.checked = prefPots.has(Number(el.dataset.potion));
            });
            const twRews = new Set(Array.isArray(values.liveTwitchRewards) ? values.liveTwitchRewards : [values.liveRewardType || 'xp']);
            document.querySelectorAll('.cfg-zone input[data-tw-reward]').forEach((el) => {
                el.checked = twRews.has(el.dataset.twReward);
            });
            const kkRews = new Set(Array.isArray(values.liveKickRewards) ? values.liveKickRewards : [values.liveRewardType || 'xp']);
            document.querySelectorAll('.cfg-zone input[data-kk-reward]').forEach((el) => {
                el.checked = kkRews.has(el.dataset.kkReward);
            });
            $('btnSaveCfg').disabled = !dirtyByAcc[acc];
            hubHook('onConfigFormRendered', acc, readConfigForm());
            renderConfigModePreview();
        }
    }
    if (cfg) {
        const notifyCats = new Set(Array.isArray(cfg.dropNotifyCategories) ? cfg.dropNotifyCategories : ['outland', 'unova', 'boss', 'other']);
        document.querySelectorAll('#notifyDropCats [data-notify-drop-cat]').forEach((btn) => {
            btn.classList.toggle('active', notifyCats.has(btn.dataset.notifyDropCat));
        });
        if ($('cNotifyCatchToast')) $('cNotifyCatchToast').checked = Boolean(cfg.notifyCatchToast);
        if ($('cNotifyDropToast')) $('cNotifyDropToast').checked = cfg.notifyDropToast !== false;
        if ($('cNotifyDropCommon')) $('cNotifyDropCommon').checked = Boolean(cfg.dropNotifyCommon);
        if ($('cNotifyNewSpecies')) $('cNotifyNewSpecies').checked = cfg.notifyCatchNewSpecies !== false;
        const allowInp = $('cNotifyDropAllow');
        setFieldIfIdle(allowInp, Array.isArray(cfg.dropNotifyAllowItems) ? cfg.dropNotifyAllowItems.join(', ') : '', acc);
    }
    const mode = $('cFarmObjective').value || data.collection?.mode || 'off';
    const focus = $('cFarmObjectiveFocus').value || data.collection?.focus || 'xp';
    document.querySelectorAll('#colModeRow [data-col-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.colMode === mode);
    });
    const focusSel = $('colFocusSelect');
    const focusChanged = focusSel?.dataset.fieldAcc !== String(acc);
    if (focusSel) focusSel.dataset.fieldAcc = String(acc);
    if (focusSel && (focusChanged || document.activeElement !== focusSel) && focusSel.value !== focus) {
        focusSel.value = focus;
    }
    $('colFocusRow')?.classList.toggle('is-dim', mode === 'off');

    const guideMode = $('cGuideMode').value || 'off';
    const objectiveNow = mode;
    document.querySelectorAll('#huntGuideRow [data-guide-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.guideMode === guideMode);
    });
    setText($('huntGuideHint'), guideMode === 'off' && objectiveNow !== 'off'
        ? 'O objetivo de coleção acima ainda troca de hunt. Escolha "Normal" ou "Desligar" para parar de vez.'
        : 'A prioridade XP, Gold, Shiny ou Otimizado é escolhida no Hub. No modo Extensão, o Guia também usa as opções de simulação e a região selecionadas no jogo.');
    setText($('huntGuideControlStatus'), [
        data.trainer?.huntName ? `Hunt ativa: ${data.trainer.huntName}` : '',
        data.trainer?.pendingHuntName ? `Agendada: ${data.trainer.pendingHuntName}` : '',
        huntGuideSourceText(data.huntGuide),
    ].filter(Boolean).join(' · '));
    const profSel = $('cBrowserProfile');
    const profiles = Array.isArray(data.browserProfiles) ? data.browserProfiles : [];
    const profSetting = data.browserProfileSetting || '';
    const profileOwners = browserProfileOwners(acc);
    const profSig = `${acc}|${profSetting}|${data.browserAutomaticProfileIdentity || ''}|${JSON.stringify([...profileOwners])}|${profiles.map((p) => `${p.id}=${p.label}`).join(';')}`;
    if (profSig !== profSel.dataset.profileSig) {
        profSel.dataset.profileSig = profSig;
        profSel.replaceChildren(
            ...(profiles.length
                ? profiles.map((p) => browserProfileOption(p, profileOwners.get(p.id || data.browserAutomaticProfileIdentity)))
                : [new Option('Perfil isolado desta conta', '')])
        );
        profSel.value = profSetting;
    }

    const lp = data.loginInProgress || '';
    const lv = data.lives || {};
    const connection = accountConnectionAction(data);
    const gameOk = !connection || status === 'connected' || status === 'bridge';
    const gameLabel = gameOk ? 'Conta vinculada · ' + nick : (data.session ? 'Sessão precisa de atenção' : 'Sem sessão');
    setText($('pokeLoginState'), `PokeIdle · ${lp === 'pokeidle' ? 'Aguardando login no navegador…' : gameLabel}`);
    for (const [platform, label, token, id] of [
        ['twitch', 'Twitch', lv.hasTwitchToken, 'twitchLoginState'],
        ['kick', 'Kick', lv.hasKickToken, 'kickLoginState'],
    ]) {
        const status = $(id);
        const pending = lp === platform;
        const expired = liveSessionExpired(lv, platform);
        status.dataset.state = pending || expired ? 'attention' : token ? 'connected' : 'disconnected';
        const connectionLabel = expired ? 'Reconexão necessária' : token ? 'Conectada' : 'Desconectada';
        setText(status, `${label} · ${pending ? 'Faça login no Chrome e feche a janela…' : connectionLabel}`);
    }

    const bPk = $('btnLoginPokeIdle');
    const bTw = $('btnLoginTwitch');
    const bKk = $('btnLoginKick');
    bPk.disabled = Boolean(lp) && lp !== 'pokeidle';
    bTw.disabled = Boolean(lp) && lp !== 'twitch';
    bKk.disabled = Boolean(lp) && lp !== 'kick';
    setText(bPk, lp === 'pokeidle' ? 'Cancelar login' : (gameOk ? 'Trocar conta' : (data.session ? 'Reconectar PokeIdle' : 'Conectar PokeIdle')));
    setText(bTw, lp === 'twitch' ? 'Cancelar login' : (lv.hasTwitchToken ? 'Reconectar Twitch' : 'Conectar Twitch'));
    setText(bKk, lp === 'kick' ? 'Cancelar login' : (lv.hasKickToken ? 'Reconectar Kick' : 'Conectar Kick'));
    setText($('btnReloadSess'), data.browserProfile ? 'Usar sessão do Chrome' : 'Recarregar sessão');
    const referral = $('pokeReferral');
    if (referral.dataset.account !== String(acc)) {
        referral.dataset.account = String(acc);
        referral.open = false;
    }
    referral.hidden = !data.session;
    const connectionStatus = $('settingsConnectionStatus');
    if (connectionStatus.dataset.account !== String(acc)) setText(connectionStatus, '');

}

function renderActiveAccountPanel() {
    const data = snapshots[activeAccount];
    if (!data) return;

    const status = data.status || 'disconnected';
    const isEmbedded = webviews.has(activeAccount);
    const t = data.trainer || {};
    const st = data.stats || {};
    const nick = t.nick && t.nick !== '-' ? t.nick : (data.session?.nick || `Conta ${activeAccount}`);

    setText($('hdrNick'), nick === `Conta ${activeAccount}` ? nick : `Conta ${activeAccount} · ${nick}`);
    if ($('overviewSummary')) renderAccountSummary($('overviewSummary'), data);
    const pill = $('hdrStatus');
    setText(pill, STATUS_LABELS[status] || status.toUpperCase());
    setClass(pill, `status-pill ${status}`);

    const errText = data.lastError && status !== 'connected' && status !== 'bridge'
        ? ` · ${data.lastError}`
        : '';
    const neverConnected = !data.session && !RUNNING_STATUSES.includes(status) && !Number(t.level);
    $('btnResetSessionQuick').hidden = neverConnected;
    setText($('hdrTrainerLine'), neverConnected
        ? `Conta ainda não conectada${errText}`
        : `Nv ${t.level || 0} · ${fmtNum(t.gold)} gold · ativo há ${fmtUptime(st.uptimeSec)}${errText}`);

    const btnEmb = $('btnToggleEmbedded');
    const switchToEco = isEmbedded && viewMode !== 'panel-only';
    setText(btnEmb, switchToEco ? 'Modo Eco' : 'Abrir jogo');
    btnEmb.title = switchToEco ? 'Fecha o jogo desta conta e continua farmando, usando menos memória' : 'Mostra o jogo desta conta aqui dentro';
    const runningNow = RUNNING_STATUSES.includes(status);
    const btnStart = $('btnStartHeadless');
    btnStart.style.display = runningNow || isEmbedded ? 'none' : '';
    setText(btnStart, accountConnectionAction(data)?.label || (status === 'paused' ? 'Retomar farm' : 'Iniciar farm'));
    $('btnPause').style.display = runningNow || isEmbedded ? '' : 'none';

    renderModeWarningsBanner(data);
    renderAccountSettings();

    // Active Pokemon & Hunt
    const reading = rememberPokemonReading(activeAccount, data);
    const isLastReading = Boolean(reading && (!data.activePokemon || !RUNNING_STATUSES.includes(status) || status === 'connecting' || hasStaleGameData(data)));
    const pk = isLastReading ? reading.pk : data.activePokemon;
    setText($('pokeName'), pk ? `${pk.shiny ? '★ ' : ''}${pk.name} Nv ${pk.level}` : 'Aguardando Pokémon');
    setText($('pokeHpTxt'), pk ? `${fmtNum(pk.hp)} / ${fmtNum(pk.maxHp)} HP (${pk.hpPercent}%)` : '0 / 0 HP');
    const pct = pk ? pk.hpPercent : 0;
    const fill = $('pokeHpFill');
    fill.style.width = `${pct}%`;
    fill.style.background = pct > 55 ? 'var(--green)' : pct > 25 ? 'var(--amber)' : 'var(--red)';
    const xp = isLastReading ? reading.xp : (activePokemonXp(activeAccount, pk) || reading?.xp);
    const xpText = $('pokeXpTxt');
    $('pokeXpRow').hidden = !pk;
    $('pokeXpTrack').hidden = !xp;
    setText(xpText, xp ? (xp.max > 0
        ? `${fmtNum(xp.cur)} / ${fmtNum(xp.max)} XP (${Math.round(xp.pct)}%)`
        : `${Math.round(xp.pct)}%`) : 'Aguardando XP');
    $('pokeXpFill').style.width = `${xp ? Math.max(0, Math.min(100, xp.pct)) : 0}%`;

    const pkDex = pk ? resolvePokemonSpriteDex(pk.speciesId, pk.name, pk.spriteDex) : 0;
    const spKey = pk && pkDex > 0 ? `${activeAccount}:${pkDex}:${pk.shiny ? 1 : 0}` : '';
    if (spKey !== lastSpriteKey) {
        lastSpriteKey = spKey;
        const box = $('pokeSprite');
        const url = spKey ? pokemonSpriteUrl(pk.speciesId, Boolean(pk.shiny), pkDex, pk.name) : '';
        if (url) {
            const img = document.createElement('img');
            img.alt = '';
            img.dataset.spriteFallbackText = '?';
            setPokemonSpriteImg(img, pk.speciesId, Boolean(pk.shiny), pkDex, pk.name);
            box.replaceChildren(img);
        } else {
            setText(box, '?');
        }
    }

    const activeHunt = confirmedHunt(data) || (isLastReading ? reading.hunt : '');
    const readingLabel = $('pokeLastReading');
    readingLabel.hidden = !isLastReading;
    setText(readingLabel, isLastReading ? (reading.at
        ? `Última leitura às ${new Date(reading.at).toLocaleTimeString('pt-BR')}` : 'Última leitura disponível') : '');
    setText($('huntLine'), `Hunt atual: ${activeHunt || (t.noCentro && ['connected', 'bridge'].includes(data.status) ? 'Centro Médico' : '-')}${t.economyActive && activeHunt ? ' · Economia do servidor ligada' : ''}`);
    const guideMode = data.config?.huntGuideMode || 'off';
    setText($('huntGuideLine'), guideMode !== 'off' && data.huntGuide?.note
        ? [`Sugestão /hunt: ${data.huntGuide.note}`, huntGuideSourceText(data.huntGuide), data.huntGuide.execution].filter(Boolean).join(' · ')
        : '');
    if (isPanelVisible($('tab-overview'))) renderCollectionCard(data);

    // KPIs e Eficiência
    const fmtDec = (n) => String(Number(n || 0)).replace('.', ',');
    const killsCount = Number(st.kills || 0);
    const ballsCount = Number(st.ballsThrown || 0);
    const selectiveThrow = data.config?.caidosEnabled === false || (killsCount >= 5 && ballsCount < killsCount * 0.85);
    setText($('kKills'), fmtNum(st.kills));
    setText($('kKillsSub'), `${fmtDec(st.killsPerMin || 0)}/min${st.avgKillSec > 0 ? ` · ${fmtDec(st.avgKillSec)}s cada` : ''}`);
    setText($('eSurv'), `${fmtNum(st.heals || 0)} poções · ${fmtNum(st.revivesUsed || 0)} revives`);
    setText($('eSurvSub'), `${fmtNum(st.playerDeaths || 0)} mortes · ${fmtDec(st.potionsPerHour || 0)} poç/h`);
    const upSec = Number(st.uptimeSec || 0);
    setText($('eUptime'), upSec > 0 ? fmtUptime(upSec) : '-');
    let uptimeSub = 'nesta sessão';
    if (upSec > 0) {
        if (selectiveThrow) {
            uptimeSub = ballsCount === 0 ? 'sem arremessar bolas' : `${fmtNum(ballsCount)} bolas lançadas`;
        } else {
            const started = new Date(Date.now() - upSec * 1000);
            const hh = String(started.getHours()).padStart(2, '0');
            const mm = String(started.getMinutes()).padStart(2, '0');
            uptimeSub = `desde ${hh}:${mm}`;
        }
    }
    setText($('eUptimeSub'), uptimeSub);
    renderSessionRollsStrip(data);

    // Drops da sessão & foco do mapa (memoizado por assinatura)
    const dr = data.drops || {};
    const focusKey = dr.focus || 'hunt';
    const focusBadge = $('dropsFocusBadge');
    setText(focusBadge, `${dr.focusLabel || 'XP / Gold / Shiny'} · ${fmtNum(dr.total || 0)} drops`);
    setClass(focusBadge, `focus-badge ${focusKey}`);

    const featured = Array.isArray(dr.featured) ? dr.featured : [];
    const recent = Array.isArray(dr.recent) ? dr.recent : [];
    const hiddenCats = Array.isArray(dr.hiddenCategories) ? dr.hiddenCategories : ['stone'];
    const hiddenItems = Array.isArray(dr.hiddenItems) ? dr.hiddenItems : [];

    const dropsSig = `${activeAccount}|${focusKey}|${dr.total || 0}|${hiddenCats.join(',')}|${hiddenItems.join(',')}|${featured.map((d) => `${d.key}:${d.qty}:${d.bagQty ?? ''}:${Array.isArray(d.where) ? d.where.map((w) => `${w.qty}/${w.per1k ?? ''}`).join(',') : ''}`).join(';')}|${recent[0]?.time || ''}:${recent[0]?.name || ''}:${recent.length}`;
    if (dropsSig !== lastDropsSig) {
        lastDropsSig = dropsSig;
        const hiddenCatSet = new Set(hiddenCats);
        document.querySelectorAll('#dropFilterBar [data-drop-cat]').forEach((btn) => {
            setCls(btn, 'active', !hiddenCatSet.has(btn.dataset.dropCat));
        });
        const restoreBtn = $('btnRestoreDrops');
        if (restoreBtn) {
            setCls(restoreBtn, 'hidden', hiddenItems.length === 0);
            if (hiddenItems.length > 0) {
                setText(restoreBtn, `${hiddenItems.length} oculto${hiddenItems.length > 1 ? 's' : ''} · restaurar`);
            }
        }
        const gridEl = $('dropsGrid');
        if (gridEl) {
            if (featured.length > 0) {
                setHtml(gridEl, featured.map((d) => {
                    const bagTxt = typeof d.bagQty === 'number' ? `bolsa: ${fmtNum(d.bagQty)}` : '';
                    const rateTxt = d.qty > 0 && d.perHour > 0 ? `${fmtDec(d.perHour)}/h` : (d.lastTime || '');
                    const meta = [rateTxt, bagTxt].filter(Boolean).join(' · ') || 'sem drop ainda';
                    const insight = buildDropInsightTitle(d, data);
                    return `<div class="drop-chip${d.qty > 0 ? ' hit' : ''}" title="${escapeHtml(insight)}">` +
                        `<div class="drop-chip-left"><span class="drop-chip-name">${escapeHtml(d.name)}</span>` +
                        `<span class="drop-chip-meta">${escapeHtml(meta)}</span></div>` +
                        `<div class="drop-chip-right"><span class="drop-chip-qty">x${fmtNum(d.qty)}</span>` +
                        `<button type="button" class="drop-hide-btn" data-hide-drop="${escapeHtml(d.key)}" title="Ocultar este item">×</button></div></div>`;
                }).join(''));
            } else {
                setHtml(gridEl, `<div class="hint-text drops-grid-hint">Mapa atual com foco em ${escapeHtml(dr.focusLabel || 'XP / Shiny')}. Qualquer item visível nos filtros aparece aqui automaticamente.</div>`);
            }
        }
        const recEl = $('recentDropsList');
        if (recEl) {
            if (recent.length > 0) {
                setHtml(recEl, recent.slice(0, 8).map((r) => (
                    `<div class="recent-drop-line${r.rare ? ' rare' : ''}">` +
                    `<span>[${escapeHtml(r.time)}] <b>${escapeHtml(r.name)}</b> x${fmtNum(r.qty)}</span>` +
                    `<span>${escapeHtml(r.hunt || '')}</span></div>`
                )).join(''));
            } else {
                setHtml(recEl, '');
            }
        }
    }

    // Inventory (bolas + pocoes em uso/estoque + revives)
    const balls = data.inventory?.balls || {};
    const items = data.inventory?.items || {};
    const chips = [
        ['Poke Ball', balls[1]], ['Great Ball', balls[2]], ['Super Ball', balls[3]],
        ['Ultra Ball', balls[4]], ['Beast Ball', balls[5]],
    ];
    for (const pid of [200, 201, 202, 203, 204, 70070]) {
        chips.push([POTION_LABELS[pid], Number(items[pid] || 0)]);
    }
    chips.push(['Revive', items[205]]);
    if (Number(items[206] || 0) > 0) chips.push(['Max Revive', items[206]]);

    const invSig = `${activeAccount}:${chips.map(([k, q]) => `${k}=${q ?? 0}`).join(',')}`;
    if (invSig !== lastInvSig) {
        lastInvSig = invSig;
        const invGrid = $('invGrid');
        if (invGrid) {
            invGrid.innerHTML = chips
                .map(([label, qty]) => `<div class="inv-chip"><span>${escapeHtml(label)}</span><b>${fmtNum(qty)}</b></div>`)
                .join('');
        }
    }

    renderConfigCards();
    renderGameIntel(data);

    if ($('tab-lives') && !$('tab-lives').classList.contains('hidden')) renderLives(data.lives || {});
    if (!$('tab-activity') || $('tab-activity').classList.contains('hidden')) return;
    renderActivity(data);
}

// Cartões de configuração (Treinador, Leilão, Sniper, Prey/Coleção, Utilidades) leem e gravam a conta
// do seletor "Editar conta" quando as Configurações estão abertas; fora delas, a conta ativa.
let configCardsAccount = 0;
const sendConfigAction = (action, payload) => sendAction(action, payload, configAccount());
const runConfigAction = (action, payload, label) => runGameAction(action, payload, label, configAccount());
function renderConfigCards() {
    const acc = configAccount();
    const data = snapshots[acc];
    if (!data) return;
    renderAutomationWait(data);
    renderGameAutomations(data);
    renderNativeHeal(data, acc);
    if (acc !== configCardsAccount) {
        configCardsAccount = acc;
        if (sniperRuleEdit) setSniperRuleEditor();
        updateSniperSaveControls();
    }
    if (isPanelVisible($('trainerCard'))) renderTrainerCard(data, acc);
    if (isPanelVisible($('sniperCard'))) renderSniperCard(data, acc);
    if (isPanelVisible($('advisorCard'))) renderAdvisorCard(data, acc);
    if (isPanelVisible($('pricesCard')) && !$('pricesCard').classList.contains('is-collapsed')) refreshPriceList();
    if (isPanelVisible($('auctionCard') || $('auctionLot')?.closest('.card') || $('tab-automation'))) {
        renderAuctionCard(data.auction, acc);
    }
    if (isPanelVisible($('preyCollectCard')) || isPanelVisible($('utilitiesCard')) || isPanelVisible($('sniperCard'))) {
        renderAutomationExtras(data, acc);
    }
}

function renderTrainerCard(data, acc = configAccount()) {
    const tr = data?.xpTrainer;
    const cfg = data?.config || {};
    const rotation = $('trainerRotationStatus');
    if (rotation) {
        const training = tr?.teamPreview?.training || [];
        const reserves = tr?.teamPreview?.farmReserves || [];
        rotation.hidden = training.length === 0;
        rotation.textContent = training.length ? [
            `Em treino · ${training.map((pk) => `${pk.name} Nv ${pk.level} → ${pk.targetLevel}`).join(', ')}`,
            reserves.length ? `Reservas previstas para o farm · ${reserves.map((pk) => `${pk.name} Nv ${pk.level}`).join(', ')}` : '',
        ].filter(Boolean).join(' · ') : '';
    }
    if (!tr) return;
    const expShareWait = tr.expShareReadyAt ? fmtCountdownShort(tr.expShareReadyAt) : '';
    setText($('trainerNext'), tr.enabled && cfg.trainerUseExpShare !== false && tr.nextExpShare
        ? `Na fila do Exp. Share: ${tr.nextExpShare}${expShareWait ? ` · nova troca em ${expShareWait}` : ''}`
        : '');

    const badge = $('trainerBadge');
    if (badge) {
        setText(badge, `${tr.expShareBag ?? 0} livre${tr.expShareBag === 1 ? '' : 's'} · ${tr.expShareEquipped ?? 0} Exp. Share · ${tr.houseSlotsOccupied ?? 0}/${tr.houseSlotsTotal ?? 0} Casa`);
    }
    if ($('cTrainerEnabled')) $('cTrainerEnabled').checked = Boolean(cfg.trainerEnabled);
    if ($('cTrainerUseExpShare')) $('cTrainerUseExpShare').checked = cfg.trainerUseExpShare !== false;
    if ($('cTrainerUseHouses')) $('cTrainerUseHouses').checked = cfg.trainerUseHouses !== false;
    if ($('cTrainerUseTeamSlots')) $('cTrainerUseTeamSlots').checked = Boolean(cfg.trainerUseTeamSlots);
    if ($('cTrainerTeamPullCollection')) $('cTrainerTeamPullCollection').checked = Boolean(cfg.trainerTeamPullCollection);
    if ($('cTrainerAutoEvolve')) $('cTrainerAutoEvolve').checked = Boolean(cfg.trainerAutoEvolve);
    if ($('cTrainerAutoCollection')) $('cTrainerAutoCollection').checked = Boolean(cfg.trainerAutoCollection);
    setFieldIfIdle($('cTrainerAutoTarget'), String(cfg.trainerAutoTarget ?? 200), acc);
    setFieldIfIdle($('cTrainerAutoMinNota'), String(cfg.trainerAutoMinNota ?? 0), acc);
    setFieldIfIdle($('cTrainerMode'), cfg.trainerMode === 'sequential' ? 'sequential' : 'step', acc);
    setFieldIfIdle($('cTrainerStep'), String(cfg.trainerStepLevels ?? 50), acc);
    setFieldIfIdle($('cTrainerTeamTarget'), String(cfg.trainerTeamTargetLevel ?? 200), acc);

    const pokes = Array.isArray(tr.availablePokemons) ? tr.availablePokemons : [];
    const sel = $('trainerPokeSelect');
    if (sel && (sel.dataset.account !== String(acc) || document.activeElement !== sel)) {
        const queuedIds = new Set((tr.queue || []).map((q) => String(q.pokemonId)));
        const selList = pokes.filter((p) => !queuedIds.has(String(p.id)));
        const selSig = `${acc}|${selList.map((p) => `${p.id}:${p.level}:${p.location}`).join(';')}`;
        if (sel.dataset.sig !== selSig) {
            const accountChanged = sel.dataset.account !== String(acc);
            sel.dataset.account = String(acc);
            sel.dataset.sig = selSig;
            sel.placeholder = selList.length ? 'Buscar Pokémon' : (pokes.length ? 'Todos já estão na fila' : 'Conecte para listar Pokémon');
            window.nexoSearchPicker.update(sel, selList.map((p) => {
                const locLabel = p.location === 'equipe' ? 'Equipe' : (p.location === 'colecao' ? 'Coleção' : 'Depot');
                const notaTxt = p.nota != null ? ` · N ${Number(p.nota).toFixed(1)}` : '';
                return { id: p.id, name: p.name, label: `${p.shiny ? '★ ' : ''}${p.name} (Nv ${p.level}${notaTxt} · ${locLabel})` };
            }), accountChanged ? '' : undefined);
        }
    }

    const qList = Array.isArray(tr.queue) ? tr.queue : [];
    // XP/h arredondada a 2 algarismos: a estimativa de tempo acompanha o ritmo sem redesenhar a lista a cada tick.
    const xpHBucket = Number(data?.stats?.xpPerHour) > 0 ? Number(Number(data.stats.xpPerHour).toPrecision(2)) : 0;
    const trSig = `${acc}|${xpHBucket}|${cfg.trainerUseExpShare !== false}|${tr.mode}|${tr.stepLevels}|${tr.currentStepCeiling}|${qList.map((q) => `${q.idStr}:${q.location}:${q.xpSharePct}:${q.level}:${q.targetLevel}:${q.hasExpShare}:${q.inHouse}:${q.isActive}:${q.done}:${q.auto ? 1 : 0}`).join(';')}`;
    if (trSig !== lastTrainerSig) {
        lastTrainerSig = trSig;
        const ul = $('trainerQueueList');
        if (ul) {
            if (!qList.length) {
                ul.innerHTML = '<li class="hint-text">Nenhum Pokémon na fila de treino. Escolha um acima e defina o nível alvo.</li>';
            } else {
                ul.innerHTML = qList.map((q, idx) => {
                    const pct = q.level != null && q.targetLevel > 0 ? Math.min(100, Math.round((q.level / q.targetLevel) * 100)) : 0;
                    const locTxt = q.location === 'equipe' ? 'Equipe' : (q.location === 'colecao' ? 'Coleção' : (q.location === 'depot' ? 'Depot' : 'Fora'));
                    let tagHtml = '<span class="trainer-tag">Na fila</span>';
                    const xpPct = Number(q.xpSharePct || 0);
                    if (q.done) tagHtml = '<span class="trainer-tag done">Concluído</span>';
                    else if (q.inHouse) tagHtml = `<span class="trainer-tag house">Na Casa ${xpPct > 0 ? `${xpPct}%` : ''}</span>`;
                    else if (q.location === 'equipe' && !q.isActive && q.hasExpShare) tagHtml = `<span class="trainer-tag">Equipe + Exp. Share ${xpPct || 10}%</span>`;
                    else if (q.location === 'equipe' && !q.isActive) tagHtml = `<span class="trainer-tag">Equipe ${xpPct || 5}%</span>`;
                    else if (q.hasExpShare) tagHtml = '<span class="trainer-tag">Exp. Share 5%</span>';
                    else if (q.isActive) tagHtml = '<span class="trainer-tag">Ativo</span>';
                    const stepNote = tr.mode === 'step' && !q.done && q.stepGoal && q.stepGoal < q.targetLevel ? ` · degrau ${q.stepGoal}` : '';
                    let etaNote = '';
                    const sesXpH = Number(data?.stats?.xpPerHour || 0);
                    const effShare = q.isActive ? 1 : ((xpPct > 0 ? xpPct : (cfg.trainerUseExpShare !== false ? 5 : 0)) / 100);
                    if (!q.done && sesXpH > 0 && q.level > 0 && q.targetLevel > q.level && effShare > 0) {
                        const rate = sesXpH * effShare;
                        const need = xpNeedRangeClient(q.level, q.targetLevel, null);
                        if (need > 0 && rate > 0) etaNote = ` · ~${formatEtaClient(need / rate)}`;
                    }
                    const autoTag = q.auto ? '<span class="trainer-tag" title="Entrou pela opção Treinar tudo da Coleção">Auto</span>' : '';
                    return `<li class="trainer-row${q.done ? ' done' : ''}">` +
                        `<div class="trainer-row-main">` +
                        `<div class="trainer-row-head"><b>${q.shiny ? '★ ' : ''}${escapeHtml(q.name)}</b>${autoTag}${tagHtml}</div>` +
                        `<div class="trainer-row-sub">Nv ${q.level ?? '?'} / alvo Nv ${q.targetLevel}${stepNote}${etaNote} · ${locTxt}</div>` +
                        `<div class="trainer-bar"><span style="width:${pct}%"></span></div></div>` +
                        `<div class="trainer-row-acts">` +
                        `<button type="button" class="btn sm" data-tr-act="up" data-tr-id="${escapeHtml(q.idStr)}" ${idx === 0 || q.auto ? 'disabled' : ''} title="Subir">↑</button>` +
                        `<button type="button" class="btn sm" data-tr-act="down" data-tr-id="${escapeHtml(q.idStr)}" ${idx === qList.length - 1 || q.auto || qList[idx + 1]?.auto ? 'disabled' : ''} title="Descer">↓</button>` +
                        `<button type="button" class="btn sm danger" data-tr-act="del" data-tr-id="${escapeHtml(q.idStr)}" title="Remover">×</button>` +
                        `</div></li>`;
                }).join('');
            }
        }
    }
}

let auctionCardAccount = 0;
let auctionLotsSignature = '';
let auctionActionPending = false;
function renderAuctionCard(auction, acc) {
    const select = $('auctionLot');
    if (!select) return;
    const lots = auction?.lots || [];
    const signature = JSON.stringify([acc, lots.map(({ id, name, shiny }) => [id, name, shiny])]);
    if (signature !== auctionLotsSignature) {
        auctionLotsSignature = signature;
        const selected = auctionCardAccount === acc ? select.value : '';
        if (auctionCardAccount !== acc) {
            $('auctionCap').value = '';
            $('auctionSearch').value = '';
        }
        auctionCardAccount = acc;
        select.replaceChildren(new Option('Escolher lote', ''), ...lots.map((lot) =>
            new Option(`${lot.shiny ? '★ ' : ''}${lot.name} · #${lot.id}`, String(lot.id))));
        select.value = lots.some((lot) => String(lot.id) === selected) ? selected : '';
    }
    const selectedLot = lots.find((lot) => String(lot.id) === select.value);
    setText($('auctionLotDetails'), selectedLot
        ? `${selectedLot.minimum != null ? `Mínimo ${fmtNum(selectedLot.minimum)} Gemas · ` : ''}${selectedLot.leading ? 'Você está liderando · ' : ''}Até ${new Date(selectedLot.endsAt).toLocaleString('pt-BR')}`
        : '');
    const plan = auction?.plan;
    $('auctionArm').disabled = !selectedLot || selectedLot.endsAt <= Date.now() || Boolean(plan || auction?.pending || auctionActionPending);
    $('auctionStop').disabled = !plan || auctionActionPending;
    setText($('auctionStatus'), [plan ? `Lote #${plan.id} · teto ${fmtNum(plan.cap)} Gemas` : '', auction?.note].filter(Boolean).join(' · '));
}

function wireAuctionCard() {
    const refresh = () => renderAuctionCard(snapshots[configAccount()]?.auction, configAccount());
    const run = async (action, payload) => {
        if (auctionActionPending) return;
        const acc = configAccount();
        auctionActionPending = true;
        refresh();
        try {
            const result = await sendAction(action, payload, acc);
            if (result?.ok) return;
        } catch { /* show feedback below */ }
        finally {
            auctionActionPending = false;
            refresh();
        }
        showToast({ kind: 'warn', title: 'Leilão', text: 'Ação indisponível. Confira a conexão, o lote e o teto.' });
    };
    $('auctionSearchForm')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        void run('auction-list', { search: $('auctionSearch').value });
    });
    $('auctionMine')?.addEventListener('click', () => void run('auction-list', { mine: true }));
    $('auctionLot')?.addEventListener('change', refresh);
    $('auctionBidForm')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if ($('auctionArm').disabled) return;
        const id = Number($('auctionLot').value);
        const cap = Number($('auctionCap').value);
        const lot = snapshots[configAccount()]?.auction?.lots?.find((entry) => entry.id === id);
        if (!lot || !Number.isSafeInteger(cap) || cap < 1) return;
        const accepted = await nexoConfirm({
            title: 'Ativar lances',
            message: `Ativar lances de até ${fmtNum(cap)} Gemas no total para ${lot.name} (lote #${id})?`,
            confirmLabel: 'Ativar lances',
        });
        if (accepted) void run('auction-arm', { id, cap });
    });
    $('auctionStop')?.addEventListener('click', () => void run('auction-stop'));
}

const sniperCatalogsByAcc = {};
const sniperCatalogsInFlight = new Set();

function getSniperCatalogs(acc) {
    const sn = snapshots[acc]?.sniper;
    const cached = sniperCatalogsByAcc[acc];
    return {
        marketItems: Array.isArray(sn?.marketItems) ? sn.marketItems : (cached?.marketItems || []),
        marketSpecies: Array.isArray(sn?.marketSpecies) ? sn.marketSpecies : (cached?.marketSpecies || []),
    };
}

async function ensureSniperCatalogs(acc, catalogVersion) {
    if (typeof window.pokeHub?.getSniperCatalogs !== 'function' || !catalogVersion || sniperCatalogsInFlight.has(acc)) return;
    if (sniperCatalogsByAcc[acc]?.catalogVersion === catalogVersion) return;
    sniperCatalogsInFlight.add(acc);
    try {
        const res = await window.pokeHub.getSniperCatalogs(acc);
        if (res && Array.isArray(res.marketItems) && Array.isArray(res.marketSpecies)) {
            sniperCatalogsByAcc[acc] = {
                catalogVersion: res.catalogVersion || catalogVersion,
                marketItems: res.marketItems,
                marketSpecies: res.marketSpecies,
            };
            if (acc === configAccount() && snapshots[acc]) renderSniperCard(snapshots[acc], acc);
        }
    } catch { /* ignore */ } finally {
        sniperCatalogsInFlight.delete(acc);
    }
}

const SNIPER_NOTIFY_FIELDS = [['cSniperNotifyFound', 'sniperNotifyFound'], ['cSniperNotifyProgress', 'sniperNotifyProgress'], ['cSniperNotifyLost', 'sniperNotifyLost']];
function renderSniperCard(data, acc = configAccount()) {
    const sn = data?.sniper;
    const cfg = data?.config || {};
    if (!sn) return;

    const badge = $('sniperSaldoBadge');
    if (badge) {
        setText(badge, `Gold ${fmtNum(sn.gold || 0)} · Gemas ${fmtNum(sn.orbs || 0)}`);
    }
    if ($('cSniperEnabled')) $('cSniperEnabled').checked = Boolean(cfg.sniperEnabled);
    if ($('cSniperHideLotteryPopup')) $('cSniperHideLotteryPopup').checked = cfg.sniperHideLotteryPopup !== false;
    for (const [id, key] of SNIPER_NOTIFY_FIELDS) if ($(id)) $(id).checked = cfg[key] !== false;
    setFieldIfIdle($('cSniperInterval'), String(cfg.sniperIntervalSec ?? 30), acc);
    setFieldIfIdle($('cSniperMinGold'), String(cfg.sniperMinGoldReserve ?? 0), acc);
    setFieldIfIdle($('cSniperMinOrbs'), String(cfg.sniperMinOrbsReserve ?? 0), acc);
    setFieldIfIdle($('cSniperDailyGold'), String(cfg.sniperDailyMaxGold ?? 0), acc);
    setFieldIfIdle($('cSniperDailyOrbs'), String(cfg.sniperDailyMaxOrbs ?? 0), acc);
    if ($('sniperSpentToday')) {
        setText($('sniperSpentToday'), `Compras de hoje: ${fmtNum(sn.spentToday?.gold || 0)} gold e ${fmtNum(sn.spentToday?.orb || 0)} gemas`);
    }

    if (!Array.isArray(sn.marketItems) && sn.catalogVersion) {
        void ensureSniperCatalogs(acc, sn.catalogVersion);
    }
    const { marketItems: catList, marketSpecies: spList } = getSniperCatalogs(acc);
    for (const [id, entries] of [['sniperItemInput', catList], ['sniperPokeInput', spList]]) {
        const input = $(id);
        const sig = `${acc}:${entries.length}`;
        if (!input || input.dataset.catalog === sig) continue;
        input.dataset.catalog = sig;
        window.nexoSearchPicker.update(input, entries.map(({ id, name }) => ({
            id, name, label: `${name} (#${id})`,
        })));
    }

    const rules = Array.isArray(sn.rules) ? sn.rules : [];
    const hits = Array.isArray(sn.recentHits) ? sn.recentHits : [];
    const snSig = `${acc}|${JSON.stringify(rules)}|${hits.length}:${hits[0]?.ts || 0}:${hits.slice(0, 6).map((h) => h.status || '').join(',')}`;
    if (snSig !== lastSniperSig) {
        lastSniperSig = snSig;
        const rList = $('sniperRulesList');
        const rCount = $('sniperRulesCount');
        if (rCount) {
            const on = rules.filter((r) => r.enabled !== false).length;
            rCount.textContent = rules.length ? `(${rules.length}${on < rules.length ? ` · ${on} ativas` : ''})` : '';
        }
        if (rList) {
            if (!rules.length) {
                rList.innerHTML = '<li class="hint-text">Nenhuma regra de snipe criada. Escolha Item ou Pokémon, moeda e preço máximo acima.</li>';
            } else {
                rList.innerHTML = rules.map((r) => {
                    const moedaTxt = r.currency === 'orb' ? 'gemas' : 'gold';
                    const minTxt = typeof r.currentMinPrice === 'number' ? ` · menor atual ${fmtNum(r.currentMinPrice)}` : '';
                    const avgTxt = typeof r.avgPrice === 'number' ? ` · média ${fmtNum(r.avgPrice)}` : '';
                    const pendTxt = r.held ? ` · ${fmtNum(r.pendingQty)} sem resposta, ${r.checking ? 'conferindo no histórico do jogo' : 'compra automática pausada'}`
                        : (r.pendingQty > 0 ? ` · ${fmtNum(r.pendingQty)} aguardando sorteio` : '');
                    const qtyTxt = (r.maxQty > 0 ? ` · ${r.boughtQty || 0}/${r.maxQty} comprados` : (r.boughtQty > 0 ? ` · ${r.boughtQty} comprados` : '')) + pendTxt;
                    const isPoke = r.kind === 'pokemon';
                    const titleTxt = isPoke
                        ? (r.speciesName || (r.speciesId > 0 ? `Espécie #${r.speciesId}` : 'Qualquer Pokémon'))
                        : (r.itemName || `Item #${r.itemId}`);
                    const filters = [];
                    if (isPoke) {
                        if (r.minNota > 0) filters.push(`Nota ≥ ${Number(r.minNota).toLocaleString('pt-BR')}`);
                        if (r.minPower > 0) filters.push(`Potência ≥ ${fmtNum(r.minPower)}`);
                        if (r.minIv > 0) filters.push(`IV total ≥ ${fmtNum(r.minIv)}`);
                        if (r.maxLevel > 0) filters.push(`Treino ${fmtNum(r.minLevel || 1)}–${fmtNum(r.maxLevel)}`);
                        else if (r.minLevel > 1) filters.push(`Treino ≥ ${fmtNum(r.minLevel)}`);
                    }
                    filters.push(`Máx ${fmtNum(r.maxPrice)} ${moedaTxt}`);
                    return `<li class="sniper-rule-row">` +
                        `<div class="sniper-rule-main">` +
                        `<div class="sniper-rule-head"><b>${escapeHtml(titleTxt)}</b>` +
                        `${isPoke ? '<span class="sniper-tag poke">POKÉ</span>' : ''}` +
                        `${isPoke && r.onlyShiny ? '<span class="sniper-tag shiny">SHINY</span>' : ''}` +
                        `<span class="sniper-tag${r.currency === 'orb' ? ' orb' : ''}">${moedaTxt.toUpperCase()}</span>` +
                        `${r.held ? `<span class="sniper-tag hold">${r.checking ? 'CONFERINDO' : 'CONFERIR'}</span>` : (r.autoBuy ? '<span class="sniper-tag auto">AUTO</span>' : '<span class="sniper-tag">AVISO</span>')}</div>` +
                        `<div class="sniper-rule-sub">${filters.join(' · ')}${minTxt}${avgTxt}${qtyTxt}</div></div>` +
                        `<div class="sniper-rule-acts">` +
                        (r.held ? `<button type="button" class="btn sm primary" data-sn-act="release" data-sn-id="${escapeHtml(r.id)}" title="Devolver a quantidade reservada e continuar comprando">Liberar</button>` : '') +
                        `<button type="button" class="btn sm" data-sn-act="edit" data-sn-id="${escapeHtml(r.id)}">Editar</button>` +
                        `<button type="button" class="btn sm" data-sn-act="toggle-auto" data-sn-id="${escapeHtml(r.id)}" title="Alternar compra automática / só avisar">${r.autoBuy ? 'Auto' : 'Aviso'}</button>` +
                        `<button type="button" class="btn sm" data-sn-act="toggle-on" data-sn-id="${escapeHtml(r.id)}" title="Ativar/pausar regra">${r.enabled !== false ? 'Ativa' : 'Pausada'}</button>` +
                        `<button type="button" class="btn sm danger" data-sn-act="del" data-sn-id="${escapeHtml(r.id)}" title="Remover regra">×</button>` +
                        `</div></li>`;
                }).join('');
            }
        }
        const hList = $('sniperHitsList');
        if (hList) {
            setHtml(hList, hits.slice(0, 6).map((h) => {
                const tm = h.ts ? new Date(h.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
                const moedaTxt = h.currency === 'orb' ? 'gemas' : 'gold';
                const labelTxt = h.kind === 'pokemon'
                    ? `${h.shiny ? '★ ' : ''}${escapeHtml(h.itemName || `Espécie #${h.speciesId || '?'}`)} Nv ${fmtNum(h.level || 1)}`
                    : `${escapeHtml(h.itemName || `Item #${h.itemId}`)} x${fmtNum(h.qty)}`;
                const st = h.bought ? 'comprado' : (h.status || '');
                const stInfo = {
                    comprado: ['bought', 'Comprou'],
                    pendente: ['pending', 'Pedido enviado'],
                    sorteio: ['pending', 'No sorteio'],
                    perdeu: ['lost', 'Perdeu o sorteio'],
                    falhou: ['lost', 'Não comprou'],
                    'sem-resposta': ['lost', 'Sem resultado'],
                }[st] || ['', 'Oferta'];
                const cmpBtn = h.kind === 'pokemon' && h.speciesId
                    ? ` <button type="button" class="btn sm" data-cmp-species="${Number(h.speciesId)}" data-cmp-name="${escapeHtml(h.itemName || '')}" data-cmp-level="${Number(h.level || 1)}" data-cmp-shiny="${h.shiny ? '1' : '0'}" data-cmp-price="${Number(h.price || 0)}" data-cmp-currency="${h.currency === 'orb' ? 'orb' : 'gold'}">Vale a pena?</button>`
                    : '';
                return `<li class="sniper-hit-line${stInfo[0] ? ` ${stInfo[0]}` : ''}">` +
                    `<span><b>${stInfo[1]}</b> ${labelTxt}</span>` +
                    `<span>${fmtNum(h.price)} ${moedaTxt} · ${tm}${cmpBtn}</span></li>`;
            }).join(''));
        }
    }
}

function setSniperRuleEditor(rule = null) {
    sniperRuleEdit = rule;
    const isPoke = rule?.kind === 'pokemon';
    const targetLabel = (name, id) => [name, id > 0 ? `(#${id})` : ''].filter(Boolean).join(' ');
    const fields = {
        sniperTargetKind: isPoke ? 'pokemon' : 'item',
        sniperItemInput: rule && !isPoke ? targetLabel(rule.itemName, rule.itemId) : '',
        sniperPokeInput: isPoke ? targetLabel(rule.speciesName, rule.speciesId) : '',
        sniperMinNota: rule?.minNota || '',
        sniperMinPower: rule?.minPower || '',
        sniperMinIv: rule?.minIv || '',
        sniperMinLevel: rule?.minLevel || '',
        sniperMaxLevel: rule?.maxLevel || '',
        sniperCurrency: rule?.currency === 'orb' ? 'orb' : 'gold',
        sniperMaxPrice: rule?.maxPrice ?? '',
        sniperMaxQty: rule?.maxQty ?? '',
    };
    for (const [id, value] of Object.entries(fields)) $(id).value = value;
    $('sniperOnlyShiny').checked = Boolean(rule?.onlyShiny);
    $('sniperAutoBuy').checked = Boolean(rule?.autoBuy);
    $('sniperTargetKind').dispatchEvent(new Event('change'));
    $('sniperEditHint').classList.toggle('hidden', !rule);
    $('btnSniperCancelEdit').classList.toggle('hidden', !rule);
    $('btnSniperAdd').textContent = rule ? 'Salvar regra' : 'Adicionar';
    if (rule) $(isPoke ? 'sniperPokeInput' : 'sniperItemInput').focus();
}

function updateSniperSaveControls() {
    const saving = sniperRuleSaves.has(configAccount());
    for (const control of document.querySelectorAll('.sniper-add-row input, .sniper-add-row select, .sniper-add-row button')) {
        control.disabled = saving;
    }
}

const ADVISOR_ACTIONS = {
    mercado: ['Mercado', 'market'],
    evoluir: ['Evoluir', 'evolve'],
    guardar: ['Guardar', 'collect'],
    sacrificar: ['Sacrificar', 'sacrifice'],
    depot: ['Depot', 'depot'],
    manter: ['Manter', 'keep'],
};
const ADVISOR_ITEM_ACTIONS = { vender: ['Vender', 'market'], 'aos-poucos': ['Aos poucos', 'sacrifice'], manter: ['Manter', 'keep'] };
const ADVISOR_PAGE = 25;

// ===== Preços por nome: Coleção, Depot e espécies em texto, com o preço que a pessoa quer pedir =====
const PL_PAGE = 100;
const PL_STALE_MS = 120_000;
const PL_KIND = { shiny: 'Shiny', p5: 'P5', normal: 'Normal' };
const priceList = { account: null, at: 0, data: null, busy: false, view: 'mine', limit: PL_PAGE };
const plFold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Gemas primeiro: a tabela por espécie guarda as duas moedas, a linha do Pokémon já vem com a dele. */
const plMarket = (r) => (r.market !== undefined ? r.market
    : (r.orb ? { currency: 'orb', ...r.orb } : (r.gold ? { currency: 'gold', ...r.gold } : null)));

function refreshPriceList({ force = false } = {}) {
    if (priceList.busy || !window.pokeHub?.getPriceList) return;
    const acc = configAccount();
    if (!force && priceList.account === acc && Date.now() - priceList.at < PL_STALE_MS) return;
    if (!force && priceList.account === acc && $('pricesCard')?.contains(document.activeElement)) return;
    priceList.busy = true;
    window.pokeHub.getPriceList(acc).catch(() => null).then((data) => {
        Object.assign(priceList, { account: acc, at: Date.now(), data, busy: false });
        if (acc === configAccount()) renderPriceList();
    });
}

function renderPriceList() {
    const body = $('plRows');
    if (!body) return;
    const { data, view } = priceList;
    const mine = view === 'mine';
    const q = plFold($('plSearch')?.value).trim();
    const kind = $('plKind')?.value || '';
    const show = $('plShow')?.value || 'orb';
    const all = data?.[view] || [];
    const list = all.filter((r) => (!kind || r.kind === kind) && (!q || plFold(r.name).includes(q))
        && (show === 'all' || (show === 'priced' ? r.price != null : (r.price != null || plMarket(r)?.currency === 'orb'))));
    const unit = (m) => (m.currency === 'orb' ? 'gemas' : 'gold');
    body.innerHTML = list.slice(0, priceList.limit).map((r) => {
        const m = plMarket(r);
        const tag = `${r.name} ${PL_KIND[r.kind]}`;
        const about = [
            r.level ? `<span>Nv ${fmtNum(r.level)}</span>` : '',
            mine && r.nota != null ? `<span>nota ${r.nota.toFixed(1).replace('.', ',')}</span>` : '',
            mine ? `<span>${r.location === 'colecao' ? 'Coleção' : 'Depot'}</span>` : '',
        ].filter(Boolean).join(' · ');
        return `<tr><td><b class="pl-name">${escapeHtml(r.name)}</b> <span class="pl-kind ${r.kind}">${PL_KIND[r.kind]}</span><small>${about}</small></td>`
            + (m ? `<td class="num"><b>${fmtNum(m.mid)}</b> <span>${unit(m)}</span><small><span>${fmtNum(m.low)} a ${fmtNum(m.high)}</span> · <span>${fmtNum(m.n)} ${m.n === 1 ? 'venda' : 'vendas'}</span></small></td>`
                : '<td class="num">sem venda</td>')
            + `<td class="num"><input type="number" min="0" step="1" inputmode="numeric" data-pl-key="${escapeHtml(r.key)}" value="${r.price ?? ''}" aria-label="Meu preço: ${escapeHtml(tag)}" /></td></tr>`;
    }).join('');
    setText($('plCount'), data ? `${fmtNum(list.length)} na lista` : '');
    setText($('plEmpty'), !data ? 'Abra a conta para carregar os preços.'
        : (list.length ? '' : (all.length ? 'Nada com esse filtro. Escolha "Tudo" para ver o resto.' : (mine ? 'Nenhum Pokémon livre para vender na Coleção ou no Depot.' : 'A base de vendas ainda está vazia.'))));
    $('btnPlMore')?.classList.toggle('hidden', list.length <= priceList.limit);
}

async function savePokemonPrice(input) {
    const key = input.dataset.plKey;
    const r = await window.pokeHub.setPokemonPrice(configAccount(), key, input.value).catch(() => null);
    const rows = [...(priceList.data?.mine || []), ...(priceList.data?.table || [])].filter((x) => x.key === key);
    if (r?.ok) rows.forEach((x) => { x.price = r.price; });
    else showToast({ kind: 'error', title: 'Preços por nome', text: r?.error || 'Não foi possível salvar o preço' });
    // O mesmo preço vale para todos iguais: atualiza as outras linhas sem redesenhar a lista.
    document.querySelectorAll('#plRows [data-pl-key]').forEach((el) => { if (el.dataset.plKey === key) el.value = rows[0]?.price ?? ''; });
}

function initPriceList() {
    if (!$('pricesCard')) return;
    const restart = () => { priceList.limit = PL_PAGE; renderPriceList(); };
    $('plViews').addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-pl-view]');
        if (!btn) return;
        priceList.view = btn.dataset.plView;
        document.querySelectorAll('#plViews [data-pl-view]').forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-pressed', String(b === btn));
        });
        restart();
    });
    $('plSearch').addEventListener('input', restart);
    $('plKind').addEventListener('change', restart);
    $('plShow').addEventListener('change', restart);
    $('btnPlMore').addEventListener('click', () => { priceList.limit += PL_PAGE; renderPriceList(); });
    $('btnPlRefresh').addEventListener('click', () => refreshPriceList({ force: true }));
    $('plRows').addEventListener('change', (ev) => { if (ev.target.matches('[data-pl-key]')) void savePokemonPrice(ev.target); });
}

function advisorCardVisible() {
    const card = $('advisorCard');
    return Boolean(card && card.offsetParent !== null && !card.classList.contains('is-collapsed'));
}

function refreshAdvisorLists({ force = false } = {}) {
    if (advisorLists.busy || !window.pokeHub?.getAdvisor) return;
    const acc = configAccount();
    const fresh = advisorLists.account === acc && Date.now() - advisorLists.at < ADVISOR_FETCH_MS;
    if (!force && fresh) return;
    if (!advisorCardVisible()) return;
    advisorLists.busy = true;
    window.pokeHub.getAdvisor(acc).then((data) => {
        advisorLists = { account: acc, at: Date.now(), data, busy: false };
        if (acc === configAccount() && snapshots[acc]) renderAdvisorCard(snapshots[acc], acc);
    }).catch(() => {
        advisorLists.busy = false;
    });
}

function syncGuideToolsCatalogs(acc) {
    const { marketSpecies: spList } = getSniperCatalogs(acc);
    if (!spList.length) return;
    for (const id of ['gtPriceSpecies', 'gtCmpSpecies', 'gtPvpSpecies']) {
        const el = $(id);
        const sig = `${acc}:${spList.length}`;
        if (!el || el.dataset.catalog === sig) continue;
        el.dataset.catalog = sig;
        window.nexoSearchPicker.update(el, spList.map(({ id: spId, name }) => ({
            id: spId, name, label: `${name} (#${spId})`,
        })));
    }
}

function syncPvpSimulatorChoices(data, acc = configAccount()) {
    const accSel = $('gtPvpAccountPoke');
    const cmpSel = $('gtPvpComparePoke');
    if (!accSel && !cmpSel) return;
    const merged = [];
    const seen = new Set();
    for (const p of [...getTeamChoices(data), ...(data?.xpTrainer?.availablePokemons || [])]) {
        if (!p || p.id == null) continue;
        const key = String(p.id);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(p);
    }
    const sig = `${acc}|${merged.map((p) => `${p.id}:${p.level}`).join(',')}`;
    const updateSelect = (sel, emptyLabel) => {
        if (!sel || sel.dataset.sig === sig) return;
        if (sel.dataset.account === String(acc) && document.activeElement === sel) return;
        const prev = sel.value;
        sel.dataset.account = String(acc);
        sel.dataset.sig = sig;
        const opts = [new Option(emptyLabel, '')];
        for (const p of merged) {
            opts.push(new Option(`${p.name || `#${p.id}`} (Nv ${fmtNum(p.level || 1)})`, String(p.id)));
        }
        sel.replaceChildren(...opts);
        if (prev && seen.has(prev)) sel.value = prev;
    };
    updateSelect(accSel, 'Personalizado do catálogo');
    updateSelect(cmpSel, 'Sem comparação');
    if (accSel) {
        const hasAcc = Boolean(accSel.value);
        $('gtPvpManualFields')?.classList.toggle('hidden', hasAcc);
        $('gtPvpShiny')?.closest('label')?.classList.toggle('hidden', hasAcc);
    }
}

function renderWishlistBar() {
    const bar = $('gtWishlistBar');
    if (!bar) return;
    const list = readWishlist();
    if (!list.length) {
        setHtml(bar, '<span class="hint-text">WishList vazia. Clique em ★ abaixo para acompanhar shinies em alta.</span>');
        return;
    }
    setHtml(bar, list.map((item) => `<button type="button" class="wishlist-chip" data-wishlist-remove="${Number(item.id)}" title="Remover da WishList">★ ${escapeHtml(item.name)} ×</button>`).join(''));
}

function renderDemandRadarList(radar) {
    if (radar) lastDemandRadar = radar;
    const listEl = $('gtRadarList');
    renderWishlistBar();
    if (!listEl) return;
    const items = lastDemandRadar?.topShinies || [];
    if (!items.length) {
        setHtml(listEl, '<li class="hint-text">Sem vendas suficientes de shinies ainda. Clique em Atualizar após sincronizar o histórico.</li>');
        return;
    }
    const wlIds = new Set(readWishlist().map((w) => Number(w.id)));
    setHtml(listEl, items.map((it) => {
        const unit = it.currency === 'orb' ? 'gemas' : 'gold';
        const trTxt = it.trendPct != null && Math.abs(it.trendPct) >= 5 ? ` · ${it.trendPct > 0 ? '↑ +' : '↓ '}${it.trendPct}%` : '';
        const pinned = wlIds.has(Number(it.speciesId));
        return `<li class="adv-row">` +
            `<span class="adv-act ${it.highDemand ? 'market' : 'keep'}">${fmtNum(it.sales7d)}/7d</span>` +
            `<div class="adv-main"><div class="adv-name"><span class="sniper-tag shiny">SHINY</span> <b>${escapeHtml(it.name)}</b>` +
            `<small>${fmtNum(it.sales30d)}/30d · ~${fmtNum(it.medianPrice)} ${unit}${trTxt}</small></div>` +
            `<div class="adv-reason">Liquidez: ${it.liquidity === 'alta' ? 'Alta' : (it.liquidity === 'media' ? 'Média' : 'Baixa')}</div></div>` +
            `<button type="button" class="btn sm${pinned ? ' primary' : ''}" data-wishlist-toggle="${Number(it.speciesId)}" data-wishlist-name="${escapeHtml(it.name)}">${pinned ? '★ Na WishList' : '☆ WishList'}</button></li>`;
    }).join(''));
}

/** Valor curto para a lista de itens: 47,7 mi, 81,6 mil. */
function fmtShortValue(n) {
    const v = Number(n) || 0;
    const abs = Math.abs(v);
    const unit = (div, suf) => `${(v / div).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${suf}`;
    if (abs >= 1e12) return unit(1e12, 'tri');
    if (abs >= 1e9) return unit(1e9, 'bi');
    if (abs >= 1e6) return unit(1e6, 'mi');
    if (abs >= 1e4) return unit(1e3, 'mil');
    return v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 2 : 0 });
}

function renderItemMarketList(market) {
    if (market) lastItemMarket = market;
    const listEl = $('gtItemsList');
    if (!listEl) return;
    const rows = lastItemMarket?.rows || [];
    if (!rows.length) {
        setHtml(listEl, '<li class="hint-text">Sem vendas de itens na janela. Clique em Atualizar após sincronizar o histórico.</li>');
        return;
    }
    setHtml(listEl, rows.map((it) => {
        const unit = it.currency === 'orb' ? 'gemas' : 'gold';
        const tr = it.trendPct != null && Math.abs(it.trendPct) >= 5
            ? ` <span class="${it.trendPct > 0 ? 'trend-up' : 'trend-down'}">${it.trendPct > 0 ? '↑ +' : '↓ '}${it.trendPct}%</span>`
            : '';
        return `<li class="adv-row">` +
            `<span class="adv-act market">${fmtNum(it.sales)}</span>` +
            `<div class="adv-main"><div class="adv-name"><b>${escapeHtml(it.name)}</b>` +
            `<small><span>${fmtShortValue(it.median)}</span> <span>${unit}</span>${tr}</small></div>` +
            `<div class="adv-reason"><span>P25–P75</span> <span>${fmtShortValue(it.p25)} – ${fmtShortValue(it.p75)}</span> · ` +
            `<span>${fmtNum(it.units)}</span> <span>un.</span> · <span>${fmtShortValue(it.volume)}</span> <span>${unit}</span></div></div></li>`;
    }).join(''));
}

async function refreshItemMarket() {
    if (!window.pokeHub?.getItemMarket) return;
    const acc = configAccount();
    const days = Number($('gtItemsDays')?.value || 7);
    const r = await window.pokeHub.getItemMarket(acc, days).catch(() => null);
    if (acc === configAccount()) renderItemMarketList(r || { rows: [] });
}

function renderAdvisorCard(data, acc) {
    const lite = data?.advisor;
    const cfg = data?.config || {};
    const chk = $('cAdvisorEnabled');
    if (chk) chk.checked = cfg.advisorEnabled !== false;
    renderDropRouting(lite, cfg, acc);
    if (!lite) return;
    if (lite.enabled) refreshAdvisorLists();
    syncGuideToolsCatalogs(acc);
    syncPvpSimulatorChoices(data, acc);
    if (!getSniperCatalogs(acc).marketSpecies.length && data?.sniper?.catalogVersion) {
        void ensureSniperCatalogs(acc, data.sniper.catalogVersion);
    }
    const full = lite.lite && advisorLists.account === acc ? advisorLists.data : null;
    if (full?.demandRadar) renderDemandRadarList(full.demandRadar);
    else if (!lastDemandRadar) renderWishlistBar();
    const adv = lite.lite ? { ...lite, items: full?.items, pokemons: full?.pokemons } : lite;
    const pokes = Array.isArray(adv.pokemons) ? adv.pokemons : [];
    const items = Array.isArray(adv.items) ? adv.items : [];
    const b = adv.base || {};
    const sig = `${acc}|${adv.enabled}|${adv.syncing}|${adv.speciesReady}|${b.total}|${b.lastSyncAt}|${b.mediasAt}|${adv.sacrificePts}|${advisorFilter}|${advisorShowAll}|` +
        pokes.map((p) => `${p.id}:${p.action}:${p.level}:${p.market?.price || 0}`).join(',') + '|' + items.map((i) => `${i.id}:${i.qty}:${i.valueGold}`).join(',');
    // Selo fora da assinatura: o "atualizada há X" precisa andar mesmo sem venda nova (setText só mexe no DOM se mudar).
    const badge = $('advisorBaseBadge');
    if (badge && adv.enabled) {
        const syncTxt = adv.syncing ? 'atualizando' : (b.lastSyncAt ? `atualizada ${fmtAgo(b.lastSyncAt)}` : 'aguardando a 1ª leitura');
        setText(badge, `${fmtNum(b.total || 0)} vendas · ${syncTxt}`);
        const tip = `${fmtNum(b.pokemon || 0)} vendas de Pokémon e ${fmtNum(b.item || 0)} de itens, últimos 30 dias.`;
        if (badge.title !== tip) badge.title = tip;
    }
    if (sig === lastAdvisorSig) return;
    lastAdvisorSig = sig;

    const pList = $('advisorPokeList');
    const iList = $('advisorItemList');
    const more = $('btnAdvisorMore');
    const filt = $('advisorPokeFilter');
    if (!adv.enabled) {
        if (badge) badge.textContent = 'Desligado';
        if (pList) pList.innerHTML = '<li class="hint-text">Consultor desligado nesta conta.</li>';
        if (iList) iList.innerHTML = '';
        if (filt) setHtml(filt, '');
        more?.classList.add('hidden');
        return;
    }
    const sac = $('advisorSacHint');
    if (sac) sac.textContent = adv.sacrificePts > 0 ? `Barra de sacrifício: ${fmtNum(adv.sacrificePts)}/1000` : '';

    const counts = { todos: pokes.length, shiny: 0, mega: 0, passiva: 0 };
    for (const p of pokes) {
        counts[p.action] = (counts[p.action] || 0) + 1;
        if (p.shiny) counts.shiny++;
        if (p.mega || p.canMega || p.megaPotential) counts.mega++;
        if (p.passive) counts.passiva++;
    }
    if (filt) {
        const keys = ['todos', 'shiny', 'mega', 'passiva', 'mercado', 'evoluir', 'guardar', 'sacrificar', 'depot', 'manter'].filter((k) => k === 'todos' || counts[k]);
        if (!keys.includes(advisorFilter)) advisorFilter = 'todos';
        const filterLabel = (k) => (k === 'todos' ? 'Todos' : (k === 'shiny' ? 'Shinies' : (k === 'mega' ? 'Megas' : (k === 'passiva' ? 'Com passiva' : ADVISOR_ACTIONS[k][0]))));
        setHtml(filt, keys.map((k) => `<button type="button" class="adv-chip${k === advisorFilter ? ' active' : ''}" data-adv-filter="${k}">${filterLabel(k)} <span>${fmtNum(counts[k] || 0)}</span></button>`).join(''));
    }
    if (pList) {
        const shown = pokes.filter((p) => {
            if (advisorFilter === 'todos') return true;
            if (advisorFilter === 'shiny') return Boolean(p.shiny);
            if (advisorFilter === 'mega') return Boolean(p.mega || p.canMega || p.megaPotential);
            if (advisorFilter === 'passiva') return Boolean(p.passive);
            return p.action === advisorFilter;
        });
        const page = advisorShowAll ? shown : shown.slice(0, ADVISOR_PAGE);
        if (adv.lite && !Array.isArray(adv.pokemons)) {
            pList.innerHTML = '<li class="hint-text">Montando a lista...</li>';
        } else if (!pokes.length) {
            pList.innerHTML = `<li class="hint-text">${adv.speciesReady ? 'Nenhum Pokémon fora da equipe para avaliar.' : 'Carregando o catálogo de espécies do jogo...'}</li>`;
        } else {
            pList.innerHTML = page.map((p) => {
                const [label, cls] = ADVISOR_ACTIONS[p.action] || ['?', ''];
                const mk = p.market ? `${fmtNum(p.market.price)} ${p.market.currency === 'orb' ? 'gemas' : 'gold'}` : '';
                const pr = p.pricing || {};
                const prBand = pr.fairMedian
                    ? `Venda rápida ${fmtNum(pr.quickSell)} · Justo ${fmtNum(pr.fairMedian)} · Máx ${fmtNum(pr.maxProfit)} ${pr.currency === 'orb' ? 'gemas' : 'gold'}`
                    : '';
                const hotBadge = pr.highDemand ? '<span class="demand-badge hot">Alta procura</span>' : '';
                const trendNum = pr.trendPct != null ? Number(pr.trendPct) : NaN;
                const trendBadge = Number.isFinite(trendNum) && Math.abs(trendNum) >= 5
                    ? `<span class="demand-badge ${trendNum > 0 ? 'up' : 'down'}">${trendNum > 0 ? '↑ +' : '↓ '}${trendNum}%</span>`
                    : '';
                const tags = [
                    p.shiny ? '<span class="sniper-tag shiny">SHINY</span>' : '',
                    p.mega ? '<span class="sniper-tag">MEGA</span>' : '',
                    Number(p.potencia) >= 4 ? `<span class="sniper-tag">P${Math.round(Number(p.potencia))}</span>` : '',
                    p.zmove ? '<span class="sniper-tag">Z-Move</span>' : '',
                    p.passive ? `<span class="sniper-tag">Passiva ${escapeHtml(p.passive)}</span>` : '',
                    p.aoe ? '<span class="sniper-tag">AoE</span>' : '',
                ].filter(Boolean).join(' ');
                const meta = [
                    `Nv ${fmtNum(p.level)}`,
                    `P${Math.max(1, Math.round(Number(p.potencia) || 1))}`,
                    p.iv != null ? `IV ${fmtNum(p.iv)}` : '',
                    p.quality != null ? `Q ${Number(p.quality).toFixed(2)}` : '',
                    p.refineTotal > 0 ? `+Ref ${fmtNum(p.refineTotal)}` : '',
                    p.nota != null ? `nota ${Number(p.nota).toFixed(1)}` : '',
                    `depot ${fmtNum(p.depot || 0)}`,
                    p.sacPoints > 0 ? `${fmtNum(p.sacPoints)} pts` : '',
                    mk ? `mercado ~${mk}` : '',
                    pr.sales7d ? `${fmtNum(pr.sales7d)}/7d` : '',
                ].filter(Boolean).join(' · ');
                const pt = p.potential;
                const finalTxt = pt ? `Final: ${escapeHtml(pt.name)}${pt.level ? ` Nv ${fmtNum(pt.level)}` : ''}` +
                    `${pt.nota != null ? ` · nota ${Number(pt.nota).toFixed(1)}` : ''}` +
                    `${pt.market ? ` · vende ~${fmtNum(pt.market.price)} ${pt.market.currency === 'orb' ? 'gemas' : 'gold'}` : ''}` +
                    `${pt.stones?.length ? ` · ${pt.stones.length} pedra${pt.stones.length > 1 ? 's' : ''}${pt.stoneCost ? ` (~${fmtNum(pt.stoneCost)})` : ''}` : ''}` : '';
                const mp = p.megaPotential;
                const megaTxt = mp ? `Mega: ${escapeHtml(mp.name)}` +
                    `${mp.nota != null ? ` · nota ${Number(mp.nota).toFixed(1)}` : ''}` +
                    `${mp.bstGain > 0 ? ` · +${fmtNum(mp.bstGain)} BST` : ''}` +
                    `${mp.market ? ` · vende ~${fmtNum(mp.market.price)} ${mp.market.currency === 'orb' ? 'gemas' : 'gold'}` : ''}` : '';
                return `<li class="adv-row" title="${escapeHtml(prBand)}">` +
                    `<span class="adv-act ${cls}">${label}</span>` +
                    `<div class="adv-main"><div class="adv-name">${tags ? `${tags} ` : ''}<b>${escapeHtml(p.name)}</b>${hotBadge}${trendBadge}<small>${meta}</small></div>` +
                    `<div class="adv-reason">${escapeHtml(p.reason || '')}${prBand ? ` · ${escapeHtml(prBand)}` : ''}</div>` +
                    `${finalTxt ? `<div class="adv-final">${finalTxt}</div>` : ''}` +
                    `${megaTxt ? `<div class="adv-final">${megaTxt}</div>` : ''}</div></li>`;
            }).join('') || '<li class="hint-text">Nada nesta categoria.</li>';
        }
        if (more) {
            more.classList.toggle('hidden', shown.length <= ADVISOR_PAGE);
            setText(more, advisorShowAll ? 'Mostrar menos' : `Mostrar todos (${fmtNum(shown.length)})`);
        }
    }
    if (iList) {
        iList.innerHTML = items.length ? items.map((i) => {
            const [label, cls] = ADVISOR_ITEM_ACTIONS[i.action] || ['?', ''];
            const vals = [
                i.gold ? `~${fmtNum(Math.round(i.gold.avg))} gold/un` : '',
                i.orb ? `~${fmtNum(Math.round(i.orb.avg))} gemas/un` : '',
                i.valueGold ? `total ${fmtNum(i.valueGold)} gold` : (i.valueOrb ? `total ${fmtNum(i.valueOrb)} gemas` : ''),
                `saída ${escapeHtml(i.liquidity)}`,
            ].filter(Boolean).join(' · ');
            return `<li class="adv-row">` +
                `<span class="adv-act ${cls}">${label}</span>` +
                `<div class="adv-main"><div class="adv-name"><b>${escapeHtml(i.name)}</b><small>x${fmtNum(i.qty)} · ${vals}</small></div>` +
                `<div class="adv-reason">${escapeHtml(i.reason || '')}</div></div></li>`;
        }).join('') : `<li class="hint-text">${b.mediasAt ? 'Nenhum item da mochila com venda nos últimos 7 dias.' : 'Aguardando as médias do mercado.'}</li>`;
    }
}

const DROP_ACTIONS = {
    guardar: ['Guardar', 'collect'], anunciar: ['Anunciar', 'market'], vender: ['Vender', 'depot'], deixar: ['Depot', 'keep'],
    sacrifice: ['Sacrifício', 'sacrifice'], sacrificar: ['Sacrifício', 'sacrifice'],
};
const DROP_FIELDS = [
    ['cDropKeepNota', 'dropKeepNota', 3.5],
    ['cDropKeepMult', 'dropKeepFinalMult', 3],
    ['cDropPricePct', 'dropPricePct', 100],
    ['cDropListDays', 'dropListDays', 1],
    ['cDropMinProfit', 'dropMinProfitPct', 50],
    ['cDropMaxHour', 'dropMaxListingsHour', 6],
];
const DROP_SELECTS = [['cDropMode', 'dropRouteMode', 'sugerir'], ['cDropRest', 'dropRest', 'deixar'], ['cDropConfidence', 'dropMinConfidence', 'media']];
let lastDropSig = '';

function renderDropRouting(adv, cfg, acc) {
    const on = $('cDropRoute');
    if (on) on.checked = cfg.dropRouteEnabled === true;
    const sm = $('cDropSellMarket');
    if (sm) sm.checked = cfg.dropSellMarket !== false;
    for (const [id, key, def] of [...DROP_FIELDS, ...DROP_SELECTS]) {
        const el = $(id);
        const value = key === 'dropRest' && cfg[key] === 'sacrificar' ? 'sacrifice' : (cfg[key] ?? def);
        setFieldIfIdle(el, String(value), acc);
    }
    const dr = adv?.drops || {};
    $('dropWarn')?.classList.toggle('hidden', !(dr.enabled && dr.gameAutoSell));
    const st = $('dropStatus');
    if (st) {
        st.textContent = !dr.enabled ? 'desligado'
            : `${dr.mode === 'auto' ? 'fazendo sozinho' : 'só mostrando'}${dr.watching ? '' : ' · começando a olhar'}${dr.queued ? ` · ${dr.queued} na fila` : ''}`;
    }
    const fee = $('dropFeeHint');
    if (fee) fee.textContent = dr.diaria ? `O jogo cobra ${fmtNum(dr.diaria)} gold por dia de anúncio e ${dr.taxaPct}% da venda. O Hub só anuncia se, depois disso, sobrar o lucro mínimo sobre o depot.` : '';
    const recent = Array.isArray(dr.recent) ? dr.recent : [];
    const sig = `${acc}|${dr.enabled}|${recent.map((e) => `${e.id}:${e.action}:${e.sent}:${e.confirmed}:${e.skipped}`).join(',')}`;
    if (sig === lastDropSig) return;
    lastDropSig = sig;
    const list = $('dropRecentList');
    if (!list) return;
    if (!dr.enabled) { list.innerHTML = ''; return; }
    list.innerHTML = recent.length ? recent.map((e) => {
        const [label, cls] = DROP_ACTIONS[e.action] || ['?', ''];
        const tm = e.ts ? new Date(e.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
        const state = !e.auto ? 'sugestão'
            : e.confirmed ? 'confirmado'
            : e.sent ? 'pedido enviado'
            : e.skipped ? 'não enviado'
            : e.action === 'deixar' ? '' : 'na fila';
        return `<li class="adv-row">` +
            `<span class="adv-act ${cls}">${label}</span>` +
            `<div class="adv-main"><div class="adv-name">${e.shiny ? '<span class="sniper-tag shiny">SHINY</span> ' : ''}<b>${escapeHtml(e.name)}</b><small>Nv ${fmtNum(e.level)} · ${tm}${state ? ` · ${state}` : ''}</small></div>` +
            `<div class="adv-reason">${escapeHtml(e.reason || '')}</div></div></li>`;
    }).join('') : '<li class="hint-text">Nenhum drop novo desde que ligou.</li>';
}

function fmtAgo(ts) {
    const sec = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 1000));
    if (sec < 5) return 'agora';
    if (sec < 60) return `há ${sec}s`;
    const min = Math.floor(sec / 60);
    return min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)}h`;
}

// Chip da linha do canal: sequencia no player real e se a conta segue o canal
function buildWatchChip(ch) {
    if (ch.platform === 'kick') {
        if (ch.following === true) {
            const chip = document.createElement('span');
            setClass(chip, 'watch-chip follow');
            setText(chip, '♥ Seguindo');
            chip.title = 'Esta conta segue o canal na Kick.';
            return chip;
        }
        if (ch.following === false) {
            const chip = document.createElement('span');
            setClass(chip, 'watch-chip unfollow');
            setText(chip, 'Sem follow');
            chip.title = 'Esta conta ainda não segue este canal na Kick.';
            return chip;
        }
        return null;
    }
    const w = ch.watch;
    if (ch.platform !== 'twitch' || !w) return null;
    const chip = document.createElement('span');
    setClass(chip, 'watch-chip');
    if (w.watching) {
        chip.classList.add('watching');
        setText(chip, `▶ Sequência ${w.minutes || 0}/${w.targetMinutes || 15} min`);
        chip.title = 'Assistindo no player real da Twitch (invisível, sem som) para a live contar na sequência.';
    } else if (w.kind === 'watch' && w.ok) {
        chip.classList.add('ok');
        setText(chip, '✓ Sequência');
        chip.title = `Live assistida ${w.minutes || 0} min no player real ${fmtAgo(w.at)}. Conta para a sequência de lives.`;
    } else if (w.kind === 'watch' && w.ok === false) {
        chip.classList.add('warn');
        setText(chip, '! Sequência');
        chip.title = `Não deu para assistir no player: ${w.reasonText || 'erro'}. Tento de novo em alguns minutos.`;
    } else if (w.following) {
        chip.classList.add('follow');
        setText(chip, '♥ Seguindo');
        chip.title = 'Esta conta segue o canal na Twitch.';
    } else {
        return null;
    }
    if (w.following && !chip.classList.contains('follow')) chip.textContent += ' · ♥';
    return chip;
}

const BUFF_KINDS = [['xp', 'XP', '#60a5fa'], ['captura', 'Captura', '#34d399'], ['shiny', 'Shiny', '#facc15']];
/** Os buffs na ordem de compra da conta. */
const buffKindsFor = (lv) => {
    const order = Array.isArray(lv?.buffPriority) ? lv.buffPriority : [];
    return order.length === BUFF_KINDS.length
        ? [...BUFF_KINDS].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])) : BUFF_KINDS;
};
let lastBuffSig = '';

// Gestor inteligente: uma barra por buff mostrando quanto tempo falta em relacao a meta
/** HTML do gestor de buffs; `head:false` tira o título e a legenda (versão da tela grande). */
function buffManagerHtml(lv, { head = true } = {}) {
    if (!lv) return '';
    const smartOn = Boolean(lv.smartBalance);
    const hoursOf = (kind) => Number(lv.targetHoursByKind?.[kind] || lv.targetHours || 24);
    const fmtHours = (h) => (h < 1 ? `${Math.round(h * 60)} min` : `${h}h`);
    const goals = buffKindsFor(lv).map(([k, l]) => `${l} ${fmtHours(hoursOf(k))}`).join(', ');
    const guardMin = Number(lv.guardThresholdMin || 30);
    const platforms = [
        ['kick', 'Kick', 'kk', lv.kickRewards],
        ['twitch', 'Twitch', 'tw', lv.twitchRewards],
    ];
    const html = [];
    const syncOn = Boolean(lv.syncPlatforms);
    if (head) html.push(`<div class="bm-head"><div class="bm-title"><b>Gestor inteligente de buffs</b><span>${smartOn
        ? (syncOn
            ? `Guardar, nesta ordem: ${goals}. Completa cada buff na Kick e na Twitch antes de avançar para o próximo.`
            : `Guardar, nesta ordem: ${goals}. Kick e Twitch completam os próprios buffs sem travar uma à outra.`)
        : `Desligado: só resgata um buff quando faltam ${guardMin} min ou menos.`}</span></div>`
        + `<span class="bm-state ${smartOn ? 'on' : 'off'}">${smartOn ? 'Ligado' : 'Desligado'}</span></div>`);
    for (const [plat, label, cls, kindsRaw] of platforms) {
        const mins = lv.activeBonuses?.[plat] || {};
        const st = lv.smartStatus?.[plat] || {};
        const kinds = Array.isArray(kindsRaw) ? kindsRaw : [lv.rewardType || 'xp'];
        let summary = '';
        if (!kinds.length) summary = '<span class="bm-sum muted">Nenhum buff marcado</span>';
        else if (smartOn && st.allReached) summary = '<span class="bm-sum ok">✓ Todos na meta</span>';
        else if (smartOn && st.waitingPlatform && st.waitingKind) {
            const wk = BUFF_KINDS.find(([k]) => k === st.waitingKind);
            const wp = st.waitingPlatform === 'kick' ? 'Kick' : 'Twitch';
            summary = `<span class="bm-sum muted">Aguardando <b>${escapeHtml(wk ? wk[1] : st.waitingKind)}</b> na ${wp}</span>`;
        } else if (smartOn && st.nextKind) {
            const nk = BUFF_KINDS.find(([k]) => k === st.nextKind);
            summary = `<span class="bm-sum next"><span>Meta do gestor</span> · <b>${escapeHtml(nk ? nk[1] : st.nextKind)}</b></span>`;
        }
        html.push(`<div class="bm-plat"><div class="bm-plat-head"><span class="plat-badge ${cls}">${label}</span>${summary}</div>`);
        for (const [kind, kLabel, color] of buffKindsFor(lv)) {
            const on = kinds.includes(kind);
            const m = Math.max(0, Number(mins[kind]) || 0);
            const scaleMin = smartOn ? Math.max(1, Number(st.targets?.[kind]) || hoursOf(kind) * 60) : 24 * 60;
            const pct = Math.max(0, Math.min(100, (m / scaleMin) * 100));
            let state = 'mid';
            if (!on) state = 'off';
            else if (m <= 0) state = 'empty';
            else if (smartOn && pct >= 99.5) state = 'full';
            else if (m <= Math.max(guardMin, scaleMin * 0.15)) state = 'low';
            const isNext = smartOn && on && st.nextKind === kind && !st.waitingPlatform;
            const timeTxt = !on
                ? (head ? 'não coletado' : 'off')
                : m <= 0
                    ? (head ? 'sem buff' : 'sem')
                    : `${formatBonusMins(m)}${smartOn ? ` <small>de ${fmtHours(hoursOf(kind))}</small>` : ''}`;
            html.push(`<div class="bm-row ${state}${isNext ? ' is-next' : ''}" title="${escapeHtml(kLabel)}: ${escapeHtml(on ? (m <= 0 ? 'sem buff' : formatBonusMins(m)) : 'não coletado')}">`
                + `<span class="bm-kind"><i style="background:${color}"></i>${kLabel}${isNext ? '<em>próximo</em>' : ''}</span>`
                + `<span class="bm-bar"><span style="width:${pct.toFixed(1)}%"></span></span>`
                + `<span class="bm-time">${timeTxt}</span></div>`);
        }
        html.push('</div>');
    }
    if (head) html.push('<div class="bm-legend"><span class="lg full">na meta</span><span class="lg mid">guardando</span><span class="lg low">acabando</span><span class="lg empty">sem buff</span></div>');
    return html.join('');
}

function renderBuffManager(lv) {
    const box = $('buffManager');
    if (!box) return;
    const sig = buffManagerHtml(lv);
    if (sig === lastBuffSig) return;
    lastBuffSig = sig;
    box.innerHTML = sig;
}

function requestLivesRefresh() {
    if (document.hidden || !hubOnScreen || $('tab-lives')?.classList.contains('hidden')) return;
    void window.pokeHub.action(activeAccount, 'refresh-lives', {}).catch?.(() => {});
}

function liveSessionExpired(lv, platform) {
    return Object.values(lv[platform] || {}).some((entry) => /sessão.*(?:inválida|expirada|não reconhecida)|\b(?:401|403)\b/i.test(entry?.error || ''));
}

function renderLiveWatchingSummary() {
    const grid = $('liveWatchingGrid');
    const totalEl = $('liveWatchingTotal');
    if (!grid) return;
    let totalWatching = 0;
    const frag = document.createDocumentFragment();
    for (let acc = 1; acc <= 4; acc += 1) {
        const snap = snapshots[acc];
        const lv = snap?.lives || {};
        const channels = Array.isArray(lv.channels) ? lv.channels : [];
        const twLive = channels.filter((c) => c?.platform === 'twitch' && c?.live).length;
        const kkLive = channels.filter((c) => c?.platform === 'kick' && c?.live).length;
        const twPlayer = channels.filter((c) => c?.platform === 'twitch' && c?.watch?.watching).length;
        const liveCount = lv.enabled === false ? 0 : (twLive + kkLive);
        totalWatching += liveCount;

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `live-watch-acc${liveCount > 0 ? ' is-active' : ''}${acc === activeAccount ? ' is-focused' : ''}`;
        row.addEventListener('click', () => selectAccount(acc));

        const head = document.createElement('div');
        head.className = 'live-watch-acc-head';
        const name = document.createElement('span');
        name.textContent = `C${acc} · ${accountNick(acc)}`;
        const count = document.createElement('strong');
        count.textContent = String(liveCount);
        head.append(name, count);

        const sub = document.createElement('div');
        sub.className = 'live-watch-acc-sub';
        if (liveCount > 0) {
            const parts = [];
            if (twLive > 0) parts.push(`Twitch ${twLive}`);
            if (kkLive > 0) parts.push(`Kick ${kkLive}`);
            if (twPlayer > 0) parts.push(`player ${twPlayer}`);
            sub.textContent = `${parts.join(' · ')} ao vivo`;
        } else if (lv.enabled === false) {
            sub.textContent = 'Coleta desligada';
        } else if (channels.length > 0) {
            sub.textContent = `${channels.length} ${channels.length === 1 ? 'canal' : 'canais'} na fila`;
        } else {
            sub.textContent = 'Nenhuma live agora';
        }

        row.append(head, sub);
        frag.append(row);
    }
    grid.replaceChildren(frag);
    if (totalEl) {
        totalEl.textContent = `${totalWatching} ${totalWatching === 1 ? 'live' : 'lives'} no total`;
    }
}

const fmtIncomeTime = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min} min`);
const INCOME_KIND_LABELS = [['shiny', 'Shiny'], ['captura', 'Captura'], ['xp', 'XP']];

/** Horas de estimativa em texto curto: "30 min", "1,5 h", "11 h". */
const fmtAbout = (hours) => (hours < 11 / 12 ? `${Math.max(10, Math.round(hours * 6) * 10)} min`
    : `${String(hours < 3 ? Math.round(hours * 2) / 2 : Math.round(hours)).replace('.', ',')} h`);
const buffName = (kind) => INCOME_KIND_LABELS.find(([k]) => k === kind)?.[1] || kind;

/** Linhas da previsão de uma plataforma: { text, title, tone }. */
function forecastLines(f, platform) {
    if (!f) return [];
    if (f.status === 'measuring') return [{ text: `Previsão dos buffs: ainda medindo (${fmtIncomeTime(f.measuredMin)} de 24h)` }];
    if (f.status === 'no-price') return [{ text: 'Previsão dos buffs: ainda lendo os preços' }];
    const label = platform === 'kick' ? 'Kick' : 'Twitch';
    const lines = f.rows.map((r) => {
        const name = buffName(r.kind);
        if (r.status === 'no-price') return { text: `${name}: ainda lendo o preço` };
        const perDay = r.hoursPerDay >= 23.5 ? 'dá para o dia todo'
            : r.hoursPerDay > 0 ? `cerca de ${fmtAbout(r.hoursPerDay)} por dia` : 'sem sobra de pontos';
        const next = r.nextInMin !== null
            ? (r.nextInMin < 10 ? 'próxima a qualquer momento' : `próxima em cerca de ${fmtAbout(r.nextInMin / 60)}`)
            : r.hoursPerDay > 0 ? { far: 'próxima em mais de 2 dias', 'no-live': 'próxima quando abrir live' }[r.wait] || '' : '';
        return { text: `${name}: ${[next, perDay].filter(Boolean).join(' · ')}`, title: r.channel ? `Próxima compra prevista em ${r.channel}` : '' };
    });
    const w = f.warning;
    if (w) {
        const without = w.without.map(buffName).join(' e ');
        const hint = !w.hint ? '' : w.hint.type === 'cheaper'
            ? `${buffName(w.hint.kind)} sai mais barato na ${w.hint.platform === 'kick' ? 'Kick' : 'Twitch'}.`
            : `${buffName(w.hint.kind)} cabe o dia todo se vier primeiro na ordem.`;
        lines.push({
            tone: 'warn',
            text: !w.kind ? `A renda da ${label} não cobre os buffs marcados.`
                : `A renda da ${label} cobre ${w.hoursPerDay >= 23.5 ? 'o dia todo' : `só cerca de ${fmtAbout(w.hoursPerDay)} por dia`} de ${buffName(w.kind)}${without ? ` e não sobra para ${without}` : ''}.`,
            title: `Todos os buffs marcados o dia inteiro custam cerca de ${fmtNum(w.needed)} pts por hora`,
        });
        if (hint) lines.push({ tone: 'hint', text: hint });
    }
    return lines;
}

/** Quanto as lives estão rendendo e o que isso paga, medido pelo próprio Nexo: só informa, não muda compra. */
function renderLiveIncome(lv) {
    const box = $('liveIncome');
    if (!box) return;
    const rows = [];
    for (const [platform, label] of [['twitch', 'Twitch'], ['kick', 'Kick']]) {
        const m = lv.income?.[platform];
        if (!m || (!m.onMin && !m.watch && !m.chest)) continue;
        const detail = [
            [`Assistir ${fmtNum(m.watch)}`, platform === 'twitch' ? `caixinhas ${fmtNum(m.chest)}` : '', `bônus ${fmtNum(m.other || 0)}`].filter(Boolean).join(' · '),
            [`gasto ${fmtNum(m.spent)}`, `${fmtIncomeTime(m.onMin)} de live`].join(' · '),
            m.byOpen?.length > 1 ? `Só de assistir: ${m.byOpen.map((o) => `${o.open} abertas ${fmtNum(o.perHour)}/h`).join(' · ')}` : '',
            'Bônus: sequência, raid e outros pontos que entraram de uma vez.',
        ].filter(Boolean).join('\n');
        rows.push([label, m.perHour === null ? `medindo há ${fmtIncomeTime(m.onMin)}` : `${fmtNum(m.perHour)} pts por hora`, detail,
            ...forecastLines(lv.forecast?.[platform], platform),
            m.activePct ? { text: `Buffs ativos: ${INCOME_KIND_LABELS.map(([k, name]) => `${name} ${m.activePct[k]}%`).join(' · ')}` } : null]);
    }
    box.hidden = rows.length === 0;
    const sig = JSON.stringify(rows);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.replaceChildren(...rows.map(([label, rate, detail, ...lines]) => {
        const row = document.createElement('div');
        row.title = detail;
        const head = document.createElement('div');
        const name = document.createElement('span');
        setText(name, label);
        const value = document.createElement('strong');
        setText(value, rate);
        head.append(name, value);
        row.append(head, ...lines.filter(Boolean).map(({ text, title, tone }) => {
            const small = document.createElement('small');
            if (tone) small.className = `li-${tone}`;
            if (title) small.title = title;
            setText(small, text);
            return small;
        }));
        return row;
    }));
}

/** Rendimento e preços medidos de um canal, para a linha dele na lista. */
function channelIncomeView(lv, key) {
    const m = lv.income?.channels?.[key];
    if (!m || m.perHour === null) return null;
    const packs = INCOME_KIND_LABELS.filter(([k]) => m.prices?.[k]?.length)
        .map(([k, name]) => `Pacotes de ${name}: ${m.prices[k].map((p) => `${p.hours}h por ${fmtNum(p.cost)}`).join(', ')}`);
    return {
        text: `${fmtNum(m.perHour)}/h`,
        title: [`Assistir ${fmtNum(m.watch)} · caixinhas ${fmtNum(m.chest)} · bônus ${fmtNum(m.other || 0)} · ${fmtIncomeTime(m.watchMin)} de live`, ...packs].join('\n'),
    };
}

function renderLives(lv) {
    renderLiveWatchingSummary();
    const acc = activeAccount;
    const snap = snapshots[acc];
    setText($('liveAccount'), `#${acc} · ${accountNick(acc)}`);
    const loginPending = ['twitch', 'kick'].includes(snap?.loginInProgress);
    const accessNotes = [];
    if (loginPending) accessNotes.push(window.nexoI18n?.t('Login em andamento') || 'Login em andamento');
    if (lv.nextCycleAt > Date.now()) {
        const label = window.nexoI18n?.t('Próxima verificação') || 'Próxima verificação';
        accessNotes.push(`${label} ${new Date(lv.nextCycleAt).toLocaleTimeString()}`);
    }
    let actionRequired = false;
    for (const [platform, label] of [['twitch', 'Twitch'], ['kick', 'Kick']]) {
        const hasToken = platform === 'twitch' ? lv.hasTwitchToken : lv.hasKickToken;
        if (hasToken === false) {
            accessNotes.push(`${label}: ${window.nexoI18n?.t('conecte a conta') || 'conecte a conta'}`);
            actionRequired = true;
        }
        const retryAt = Number(lv.retryAt?.[platform]);
        if (retryAt > Date.now()) {
            const time = new Date(retryAt).toLocaleTimeString();
            accessNotes.push(`${label} · ${window.nexoI18n?.t('Nova tentativa após') || 'Nova tentativa após'} ${time}`);
        }
        if (liveSessionExpired(lv, platform)) {
            accessNotes.push(`${label} · ${window.nexoI18n?.t('Reconexão necessária') || 'Reconexão necessária'}`);
            actionRequired = true;
        }
    }
    setText($('liveAccessNote'), accessNotes.join(' · '));
    $('liveAccessAction').hidden = !(actionRequired || loginPending);
    const twSummary = (lv.twitchRewards || [lv.rewardType || 'xp']).join('+').toUpperCase() || 'OFF';
    const kkSummary = (lv.kickRewards || [lv.rewardType || 'xp']).join('+').toUpperCase() || 'OFF';
    setText($('liveMinutes'), fmtNum(lv.minutesWatched || 0));
    setText($('liveChests'), fmtNum(lv.chestsClaimed || 0));
    setText($('liveRedeemed'), fmtNum(lv.rewardsRedeemed || 0));
    const fresh = lv.balancesAt ? ` · pontos atualizados ${fmtAgo(lv.balancesAt)}` : '';
    $('livesHead').textContent = lv.enabled
        ? `Coleta ativa · Twitch ${twSummary} · Kick ${kkSummary}${fresh}`
        : 'Coleta desativada';
    renderLiveIncome(lv);
    renderBuffManager(lv);
    window.nexoHello?.render();

    // Lista de lives com seletor individual de buff por canal
    const chanListEl = $('liveChannelList');
    const channels = Array.isArray(lv.channels) ? lv.channels : [];
    const autoChestOn = lv.autoClaimChest !== false;
    const channelNotes = channels.map(ch => {
        const status = lv[ch.platform]?.[ch.channel];
        if (status?.manualChest) {
            return {
                text: autoChestOn
                    ? 'Caixinha +50 detectada (resgate automático em andamento)'
                    : 'Caixinha +50 disponível: clique em Resgatar +50',
                soft: autoChestOn,
            };
        }
        if (status?.error) return { text: status.error, soft: false };
        if (status?.lastRedeemAt) {
            const label = window.nexoI18n?.t('Resgate confirmado') || 'Resgate confirmado';
            return { text: `${label} · ${new Date(status.lastRedeemAt).toLocaleTimeString()}`, soft: true };
        }
        return null;
    });
    const changingReward = liveRewardChanges.has(acc);
    const channelIncome = channels.map((ch) => channelIncomeView(lv, ch.key));
    const chanSig = JSON.stringify([acc, lv.officialUrls, channels, channelNotes, channelIncome.map((v) => v?.text), changingReward]);
    const focusedChannel = chanListEl.querySelector('select:focus');
    if (chanSig !== lastLiveChanSig && (!focusedChannel || Number(focusedChannel.dataset.account) !== acc || changingReward)) {
        lastLiveChanSig = chanSig;
        const frag = document.createDocumentFragment();
        for (const [index, ch] of channels.entries()) {
            const row = document.createElement('div');
            setClass(row, 'live-chan-row');

            const info = document.createElement('div');
            setClass(info, 'live-chan-info');
            const badge = document.createElement('span');
            setClass(badge, `plat-badge ${ch.platform === 'twitch' ? 'tw' : 'kk'}`);
            setText(badge, ch.platform === 'twitch' ? 'Twitch' : 'Kick');
            info.appendChild(badge);
            if (ch.live) {
                const onTag = document.createElement('span');
                setClass(onTag, 'live-on-tag');
                setText(onTag, 'Ao vivo');
                info.appendChild(onTag);
            } else {
                const offTag = document.createElement('span');
                offTag.className = 'live-off-tag';
                setText(offTag, ch.liveKnown ? 'Offline' : 'Aguardando status');
                info.appendChild(offTag);
            }
            const nameEl = document.createElement('span');
            setClass(nameEl, 'live-chan-name');
            setText(nameEl, ch.channel);
            nameEl.title = ch.channel;
            info.appendChild(nameEl);
            const watchChip = buildWatchChip(ch);
            if (watchChip) info.appendChild(watchChip);
            if (typeof ch.balance === 'number') {
                const ptsEl = document.createElement('span');
                setClass(ptsEl, 'live-chan-pts');
                setText(ptsEl, `${fmtNum(ch.balance)} pts`);
                info.appendChild(ptsEl);
            }
            if (channelIncome[index]) {
                const rateEl = document.createElement('span');
                setClass(rateEl, 'live-chan-rate');
                setText(rateEl, channelIncome[index].text);
                rateEl.title = channelIncome[index].title;
                info.appendChild(rateEl);
            }

            const sel = document.createElement('select');
            setClass(sel, `live-chan-sel${ch.override ? ' custom-set' : ''}`);
            sel.dataset.chanKey = ch.key;
            sel.dataset.account = acc;
            sel.disabled = changingReward;
            for (const [val, label] of LIVE_CHANNEL_REWARD_OPTIONS) {
                sel.appendChild(new Option(label, val));
            }
            sel.value = ch.override || '';
            sel.setAttribute('aria-label', 'Bônus de ' + ch.channel);
            row.appendChild(info);
            row.appendChild(sel);
            if (ch.effectiveKinds?.length) {
                const reward = document.createElement('small');
                reward.className = 'live-reward-kind';
                setText(reward, ch.effectiveKinds.join(' + ').toUpperCase());
                row.append(reward);
            }
            const noteInfo = channelNotes[index];
            if (noteInfo?.text) {
                const note = document.createElement('small');
                setClass(note, noteInfo.soft ? 'channel-smart-note' : 'channel-warning');
                setText(note, noteInfo.text);
                row.append(note);
            } else if (ch.smartNote) {
                const note = document.createElement('small');
                setClass(note, 'channel-smart-note');
                setText(note, ch.smartNote);
                row.append(note);
            }
            const url = (ch.platform === 'twitch' ? 'https://www.twitch.tv/' : 'https://kick.com/') + ch.channel;
            const hasManualChest = ch.platform === 'twitch' && Boolean(lv.twitch?.[ch.channel]?.manualChest);
            if (hasManualChest) {
                const chestBtn = document.createElement('button');
                setClass(chestBtn, 'btn sm chest-quick-btn');
                const pending = chestClaimsPending.has(`${acc}:${ch.channel}`);
                setText(chestBtn, pending ? 'Resgatando…' : 'Resgatar +50');
                chestBtn.disabled = pending;
                chestBtn.title = 'Resgata a caixinha +50 direto daqui, sem abrir o chat. Se a Twitch recusar, abre o chat leve como plano B.';
                chestBtn.onclick = () => void claimTwitchChest(ch.channel, acc, chestBtn);
                row.append(chestBtn);
            }
            if (ch.platform === 'kick' && ch.following === false) {
                const followBtn = document.createElement('button');
                setClass(followBtn, 'btn sm kick-follow-btn');
                setText(followBtn, 'Seguir');
                followBtn.title = 'Abre o canal da Kick no Hub para você clicar em Seguir. Ao fechar, o status atualiza sozinho.';
                followBtn.onclick = () => void runGameAction('follow-kick', { channel: ch.channel }, '', acc);
                row.append(followBtn);
            }
            if (lv.officialUrls?.includes(url)) {
                for (const [title, action] of [['Abrir chat', 'open-live-chat'], ['Abrir live', 'open-lives']]) {
                    const button = document.createElement('button');
                    setClass(button, 'btn sm');
                    setText(button, title);
                    button.onclick = () => void runGameAction(action, { url }, '', acc);
                    row.append(button);
                }
            }
            frag.appendChild(row);
        }
        chanListEl.replaceChildren(frag);
        if (!channels.length) chanListEl.textContent = 'Aguardando canais da conta.';
    }
}

function renderShinyFeedList(list, feed) {
    if (!list) return;
    list.replaceChildren();
    let friendList = [];
    try {
        const rawF = JSON.parse(localStorage.getItem('nexo.friendShinyNicks') || '[]');
        if (Array.isArray(rawF)) friendList = rawF;
    } catch { /* ignore */ }
    for (const entry of feed) {
        const item = document.createElement('li');
        setClass(item, 'shiny-feed-item clickable');
        item.title = 'Clique para abrir o card completo deste shiny';
        const entryDex = resolvePokemonSpriteDex(entry.speciesId, entry.name, entry.spriteDex);
        const entryUrl = pokemonSpriteUrl(entry.speciesId, true, entryDex, entry.name);
        if (entryUrl) {
            const img = document.createElement('img');
            setClass(img, 'shiny-feed-sprite');
            img.alt = '';
            img.loading = 'lazy';
            img.src = entryUrl;
            img.dataset.spriteDex = String(entryDex);
            img.dataset.spriteShiny = '1';
            img.dataset.spriteStep = '0';
            item.append(img);
        }
        const txt = document.createElement('span');
        setClass(txt, 'shiny-feed-text');
        const name = document.createElement('strong');
        const lvTxt = entry.level && entry.level !== '?' ? ` (Nv ${entry.level})` : '';
        setText(name, `${entry.name}${lvTxt}`);
        const meta = document.createElement('small');
        setText(meta, `${entry.trainer} · ${entry.egg ? 'Ovo' : 'Captura'} · ${new Date(entry.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
        const isFriend = entry.trainer && friendList.some((n) => String(n).trim().toLowerCase() === String(entry.trainer).trim().toLowerCase());
        if (isFriend) {
            item.classList.add('is-friend');
            const badge = document.createElement('span');
            setClass(badge, 'friend-shiny-badge');
            setText(badge, '★ Amigo');
            name.append(' ', badge);
        }
        txt.append(name, meta);
        item.append(txt);
        item.addEventListener('click', () => openShinyInspectCard(entry));
        list.append(item);
    }
    if (!feed.length) list.textContent = 'Aguardando o próximo anúncio do servidor. O histórico começa quando a conta se conecta.';
}

function shinyFeedSignature(feed) {
    if (!Array.isArray(feed) || !feed.length) return '0';
    const first = feed[0];
    const last = feed[feed.length - 1];
    return `${feed.length}:${first?.pokemonId ?? first?.id ?? first?.ts ?? 0}:${first?.ts ?? 0}:${first?.name ?? ''}:${first?.trainer ?? ''}:${last?.pokemonId ?? last?.id ?? last?.ts ?? 0}:${last?.ts ?? 0}`;
}

function syncDockShinyFeed() {
    const dockList = $('dockShinyFeed');
    if (!dockList) return;
    let feed = snapshots[activeAccount]?.recentShinies || [];
    if (!feed.length) {
        for (const acc of ACCOUNTS) {
            const cand = snapshots[acc]?.recentShinies;
            if (Array.isArray(cand) && cand.length > feed.length) feed = cand;
        }
    }
    const sig = shinyFeedSignature(feed);
    if (dockList.dataset.sig === sig) return;
    dockList.dataset.sig = sig;
    renderShinyFeedList(dockList, feed);
}
window.__nexoSyncDockShinyFeed = syncDockShinyFeed;

function renderActivity(data) {
    const feed = data.recentShinies || [];
    const signature = shinyFeedSignature(feed);
    if (signature !== lastShinySig) {
        lastShinySig = signature;
        renderShinyFeedList($('shinyFeed'), feed);
    }
    syncDockShinyFeed();
    // Logs (so atualiza DOM quando houver linha nova)
    const logs = data.logs || [];
    const lastLog = logs[logs.length - 1];
    const logSig = `${activeAccount}:${logs.length}:${lastLog?.time || ''}:${lastLog?.text || ''}:${lastLog?.repeat || 1}`;
    if (hubHook('renderMainLog', data) === true) return;
    if (logSig !== lastLogSig) {
        lastLogSig = logSig;
        const logBox = $('logBox');
        if (!logBox) return;
        const atBottom = logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 28;
        logBox.innerHTML = logs
            .map((l) => `<div class="log-line ${escapeHtml(l.kind)}">[${escapeHtml(l.time)}] ${escapeHtml(l.text)}${l.repeat > 1 ? ` <span class="log-count" title="Repetiu ${Number(l.repeat)} vezes">×${Number(l.repeat)}</span>` : ''}</div>`)
            .join('');
        if (atBottom) logBox.scrollTop = logBox.scrollHeight;
    }
}

// Escritas no DOM só quando o valor muda: evita relayout e mutações a cada tique.
function setText(el, txt) {
    if (!el) return;
    const v = txt == null ? '' : String(txt);
    if (el.textContent === v && el.childElementCount === 0) return;
    el.textContent = v;
}
/** innerHTML só quando o HTML gerado muda (guarda o último no próprio elemento). */
function setHtml(el, html) {
    if (!el || el.__nexoHtml === html) return;
    el.__nexoHtml = html;
    el.innerHTML = html;
}
function setClass(el, v) {
    if (el && el.className !== v) el.className = v;
}
function setCls(el, cls, on) {
    if (el && el.classList.contains(cls) !== Boolean(on)) el.classList.toggle(cls, Boolean(on));
}
function setDisabled(el, on) {
    if (el && el.disabled !== Boolean(on)) el.disabled = Boolean(on);
}
function isPanelVisible(el) {
    if (!el || el.classList.contains('hidden')) return false;
    return !el.closest('.tab-panel.hidden, .shiny-modal-backdrop.hidden, dialog:not([open])');
}

function renderHuntControls(acc, data) {
    const picker = $('huntSelect');
    const huntsCount = Number(data?.huntsCount || data?.hunts?.length || 0);
    if (huntsCount > 0 && sharedHunts.length === 0 && !huntsLoading) {
        huntsLoading = true;
        window.pokeHub.getHunts(acc)
            .then((list) => {
                if (Array.isArray(list) && list.length > 0) {
                    sharedHunts = list;
                    renderAccountSettings();
                }
            })
            .catch(() => {})
            .finally(() => { huntsLoading = false; });
    }
    if (sharedHunts.length !== huntsPopulatedCount) {
        huntsPopulatedCount = sharedHunts.length;
        delete picker.dataset.current;
        window.nexoSearchPicker.update(picker, sharedHunts.map((hunt) => ({
            id: hunt.slug, name: hunt.nome, label: `${hunt.nome} (Nv ${hunt.nivel})`,
        })));
    }
    const shinyPicker = $('shinyBuffHuntSelect');
    const shinyCfg = data?.config || {};
    if ($('cShinyBuffHunt')) $('cShinyBuffHunt').checked = Boolean(shinyCfg.shinyBuffHuntEnabled);
    if (shinyPicker) {
        const shinySig = `${acc}|${sharedHunts.length}|${shinyCfg.shinyBuffHuntSlug || ''}`;
        if (shinyPicker.dataset.sig !== shinySig && document.activeElement !== shinyPicker) {
            shinyPicker.dataset.sig = shinySig;
            shinyPicker.dataset.account = String(acc);
            window.nexoSearchPicker.update(shinyPicker, sharedHunts.map((hunt) => ({
                id: hunt.slug, name: hunt.nome, label: `${hunt.nome} (Nv ${hunt.nivel})`,
            })), shinyCfg.shinyBuffHuntSlug || '');
        }
    }
    const currentSlug = confirmedHunt(data) ? data?.trainer?.huntSlug || '' : '';
    const currentKey = `${acc}|${currentSlug}`;
    if (picker.dataset.account !== String(acc) || (document.activeElement !== picker && picker.dataset.current !== currentKey)) {
        picker.dataset.account = String(acc);
        picker.dataset.current = currentKey;
        window.nexoSearchPicker.select(picker, currentSlug);
    }
    renderHuntRanking(data, acc);
    renderHuntIntelControls(data, acc);
    refreshHuntAndCenterButtons();
}

/** @returns {boolean} true quando há contagem de décimos rolando (o timer então roda rápido). */
function refreshHuntAndCenterButtons() {
    const acc = configAccount();
    const data = snapshots[acc];
    const btnCenter = $('btnGoCenter');
    const btnHunt = $('btnChangeHunt');
    const pendingBar = $('pendingHuntBar');
    const pendingText = $('pendingHuntText');
    if (!btnCenter || !btnHunt) return false;

    const status = data?.status || 'disconnected';
    const isOnline = status === 'connected' || status === 'bridge';
    const t = data?.trainer || {};
    const now = Date.now();
    const combatLeftMs = t.centroLivreAt > now ? t.centroLivreAt - now : 0;
    const swapLeftMs = t.trocaHuntLivreAt > now ? t.trocaHuntLivreAt - now : 0;
    const lockLeftMs = Math.max(combatLeftMs, swapLeftMs);
    const fmtSec = (ms) => (ms / 1000).toFixed(1).replace('.', ',');
    const sending = huntChangesPending.has(acc);
    const request = isOnline ? t.requestedHunt : null;
    setDisabled(btnHunt, !isOnline || hasStaleGameData(data) || sending || Boolean(request?.awaiting));
    const requestLabel = request?.awaiting ? 'Aguardando confirmação da hunt' : 'Hunt sem confirmação. Tente novamente.';
    setText($('huntRequestStatus'), request ? `${window.nexoI18n?.t(requestLabel) || requestLabel} · ${request.name}` : '');

    if (!isOnline) {
        setDisabled(btnCenter, true);
        setCls(btnCenter, 'locked', false);
        setText(btnCenter, 'Centro Médico');
        setText(btnHunt, 'Trocar hunt');
    } else if (t.noCentro) {
        setDisabled(btnCenter, false);
        setCls(btnCenter, 'locked', false);
        setText(btnCenter, 'Curar no Centro');
        setText(btnHunt, swapLeftMs > 0 ? `Agendar (${fmtSec(swapLeftMs)}s)` : 'Trocar hunt');
    } else if (combatLeftMs > 0) {
        setDisabled(btnCenter, true);
        setCls(btnCenter, 'locked', true);
        setText(btnCenter, `Centro (${fmtSec(combatLeftMs)}s)`);
        setText(btnHunt, t.pendingHuntSlug
            ? `Agendada (${fmtSec(lockLeftMs)}s)`
            : `Agendar (${fmtSec(lockLeftMs)}s)`);
    } else {
        setDisabled(btnCenter, !t.huntSlug);
        setCls(btnCenter, 'locked', false);
        setText(btnCenter, 'Centro Médico');
        setText(btnHunt, swapLeftMs > 0
            ? (t.pendingHuntSlug ? `Agendada (${fmtSec(swapLeftMs)}s)` : `Agendar (${fmtSec(swapLeftMs)}s)`)
            : 'Trocar hunt');
    }

    if (pendingBar && pendingText) {
        if (t.pendingHuntSlug && isOnline) {
            const label = t.pendingHuntName || t.pendingHuntSlug;
            setText(pendingText, lockLeftMs > 0
                ? `Troca agendada: ${label} (${fmtSec(lockLeftMs)}s)`
                : `Trocando para ${label}...`);
            setCls(pendingBar, 'hidden', false);
        } else {
            setCls(pendingBar, 'hidden', true);
        }
    }
    if (sending) setText(btnHunt, 'Enviando…');
    refreshTopCatchTimer();
    return isOnline && lockLeftMs > 0;
}

const TOAST_ICONS = {
    info: 'i', ok: '✓', reward: '◆', warn: '!', error: '✕', shiny: '★',
};
const POKEMON_DETAIL_LABELS = {
    natureza: 'Natureza', nature: 'Natureza', genero: 'Gênero', gender: 'Gênero', sexo: 'Gênero',
    habilidade: 'Habilidade', ability: 'Habilidade', ivs: 'IVs', iv: 'IV', evs: 'EVs',
    tier: 'Tier', raridade: 'Raridade', rarity: 'Raridade', potencial: 'Potencial',
    hp: 'HP', maxHp: 'HP máx.', ataque: 'Ataque', defesa: 'Defesa', velocidade: 'Velocidade',
    tipo: 'Tipo', tipos: 'Tipos', types: 'Tipos', xp: 'XP', exp: 'XP', item: 'Item',
};

const OUTLAND_DEX_BY_POKE_ID = {
    2001: 9, 2002: 160, 2003: 154, 2004: 3, 2005: 214, 2006: 123, 2007: 203, 2008: 26,
    2009: 181, 2010: 125, 2011: 148, 2012: 91, 2013: 87, 2014: 124, 2015: 221, 2016: 241,
    2017: 232, 2018: 28, 2019: 76, 2020: 112, 2021: 6, 2022: 157, 2023: 34, 2024: 31,
    2025: 169, 2026: 94, 2027: 200, 2028: 107, 2029: 106, 2030: 237, 2031: 59, 2032: 126,
    2033: 247, 2034: 208, 2035: 40, 2036: 178, 2037: 65, 2038: 97, 2039: 130, 2040: 226,
    2041: 127, 2042: 36, 2043: 210, 2044: 227, 2045: 164, 2046: 18, 2047: 105, 2048: 248,
    2049: 142, 2050: 212, 2051: 149, 2052: 547, 2053: 219, 2054: 454, 2055: 103, 2056: 429,
    2057: 699, 2058: 560,
};
const OUTLAND_DEX_BY_BASE_NAME = {
    blastoise: 9, feraligatr: 160, meganium: 154, venusaur: 3, heracross: 214, scyther: 123,
    girafarig: 203, raichu: 26, ampharos: 181, electabuzz: 125, dragonair: 148, cloyster: 91,
    dewgong: 87, jynx: 124, piloswine: 221, miltank: 241, donphan: 232, sandslash: 28,
    golem: 76, rhydon: 112, charizard: 6, typhlosion: 157, nidoking: 34, nidoqueen: 31,
    crobat: 169, gengar: 94, misdreavus: 200, hitmonchan: 107, hitmonlee: 106, hitmontop: 237,
    arcanine: 59, magmar: 126, pupitar: 247, steelix: 208, wigglytuff: 40, xatu: 178,
    alakazam: 65, hypno: 97, gyarados: 130, mantine: 226, pinsir: 127, clefable: 36,
    granbull: 210, skarmory: 227, noctowl: 164, pidgeot: 18, marowak: 105, tyranitar: 248,
    aerodactyl: 142, scizor: 212, dragonite: 149, whimsicott: 547, magcargo: 219, toxicroak: 454,
    exeggutor: 103, mismagius: 429, aurorus: 699, scrafty: 560,
};
const SPECIAL_DEX_BY_POKE_ID = { 8017: 1017, 9017: 1017, 12017: 1017, 10001: 9 };
const VARIANT_PREFIX_RE = /^(?:shiny|mega|alolan|galarian|hisuian|paldean|brave|tribal|ancient|war|furious|charged|magnetic|evil|freezing|psy|heavy|milch|roll|hard|brute|enraged|dark|trickmaster|banshee|taekwondo|enigmatic|magma|toxic)[\s-]+/i;

function resolvePokemonSpriteDex(speciesId, name = '', spriteDex = null) {
    const direct = Number(spriteDex);
    if (Number.isInteger(direct) && direct >= 1 && direct <= 1025) return direct;
    let id = Number(speciesId);
    if (Number.isInteger(id) && id > 0) {
        if (id >= 10501 && id <= 10548) id -= 8500;
        if (SPECIAL_DEX_BY_POKE_ID[id]) return SPECIAL_DEX_BY_POKE_ID[id];
        if (OUTLAND_DEX_BY_POKE_ID[id]) return OUTLAND_DEX_BY_POKE_ID[id];
        if (id <= 1025) return id;
        const mod = id % 1000;
        if (mod >= 1 && mod <= 999) return mod;
    }
    let stripped = String(name || '').trim().toLowerCase();
    for (let i = 0; i < 3 && stripped; i++) {
        const next = stripped.replace(VARIANT_PREFIX_RE, '').trim();
        if (next === stripped) break;
        stripped = next;
    }
    return OUTLAND_DEX_BY_BASE_NAME[stripped] || 0;
}

function pokemonSpriteFallbacks(dex, shiny = true) {
    const id = Number(dex);
    if (!Number.isInteger(id) || id <= 0) return [];
    const base = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
    return shiny
        ? [`${base}/shiny/${id}.png`, `${base}/other/home/shiny/${id}.png`, `${base}/other/official-artwork/shiny/${id}.png`, `${base}/${id}.png`]
        : [`${base}/${id}.png`, `${base}/other/home/${id}.png`, `${base}/other/official-artwork/${id}.png`];
}

function pokemonSpriteUrl(speciesId, shiny = true, spriteDex = null, name = '') {
    const dex = resolvePokemonSpriteDex(speciesId, name, spriteDex);
    return pokemonSpriteFallbacks(dex, Boolean(shiny))[0] || '';
}

function setPokemonSpriteImg(img, speciesId, shiny = false, spriteDex = null, name = '') {
    if (!img) return false;
    const dex = resolvePokemonSpriteDex(speciesId, name, spriteDex);
    const isShiny = Boolean(shiny);
    const src = pokemonSpriteFallbacks(dex, isShiny)[0] || '';
    const key = `${dex}:${isShiny ? 1 : 0}`;
    if (img.dataset.spriteKey !== key) {
        img.dataset.spriteKey = key;
        img.dataset.spriteDex = dex ? String(dex) : '';
        img.dataset.spriteShiny = isShiny ? '1' : '0';
        img.dataset.spriteStep = '0';
        if (src) img.src = src;
        else img.removeAttribute('src');
    }
    const hideImg = !src;
    if (img.hidden !== hideImg) img.hidden = hideImg;
    return Boolean(src);
}

document.addEventListener('error', (ev) => {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset?.spriteDex) return;
    const dex = Number(img.dataset.spriteDex);
    const shiny = img.dataset.spriteShiny === '1';
    const urls = pokemonSpriteFallbacks(dex, shiny);
    const nextIdx = Number(img.dataset.spriteStep || 0) + 1;
    if (nextIdx < urls.length) {
        img.dataset.spriteStep = String(nextIdx);
        img.src = urls[nextIdx];
        return;
    }
    img.dataset.spriteDex = '';
    if (img.dataset.spriteFallbackText) {
        img.replaceWith(document.createTextNode(img.dataset.spriteFallbackText));
    } else {
        img.hidden = true;
    }
}, true);

function labelPokemonDetail(key) {
    if (POKEMON_DETAIL_LABELS[key]) return POKEMON_DETAIL_LABELS[key];
    const spaced = String(key).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function closeShinyInspectCard() {
    $('shinyInspectModal')?.close();
}

function showInfoDialog(modal) {
    if (!modal.open) {
        modal.showModal();
        modal.querySelector('.shiny-modal-head button')?.focus();
    }
}

function openShinyInspectCard(entry, account = activeAccount) {
    const modal = $('shinyInspectModal');
    const titleEl = $('shinyInspectTitle');
    const metaEl = $('shinyInspectMeta');
    const bodyEl = $('shinyInspectBody');
    if (!modal || !entry) return;
    const dex = resolvePokemonSpriteDex(entry.speciesId, entry.name, entry.spriteDex);
    const when = entry.ts ? new Date(entry.ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }) : 'Agora';
    if (titleEl) {
        setText(titleEl, entry.own ? `Seu Shiny: ${entry.name}` : `Shiny no servidor: ${entry.name}`);
    }
    if (metaEl) {
        const parts = [
            entry.trainer ? `Treinador: ${entry.trainer}` : '',
            entry.egg ? 'Origem: Ovo' : 'Origem: Captura',
            entry.hunt && entry.hunt !== 'Ovo Shiny' ? `Hunt: ${entry.hunt}` : '',
            when,
        ].filter(Boolean);
        setText(metaEl, parts.join(' · '));
    }
    const extra = (Array.isArray(entry.details) ? entry.details : []).filter(([k]) => !/^(looktype|outfit)$/i.test(String(k)));
    const paint = (info) => {
        if (!bodyEl) return;
        bodyEl.replaceChildren();
        bodyEl.append(buildToastCard({
            speciesId: entry.speciesId,
            spriteDex: dex,
            sprite: pokemonSpriteUrl(entry.speciesId, true, dex, entry.name),
            name: entry.name,
            level: entry.level,
            subtitle: [dex ? `#${dex}` : '', entry.speciesId && entry.speciesId !== dex ? `ID ${entry.speciesId}` : ''].filter(Boolean).join(' · '),
            rows: [...(info?.rows || []), ...extra],
            maxRows: 16,
        }));
        const stats = Array.isArray(info?.stats) ? info.stats : [];
        if (info?.pricing?.market) {
            const mk = info.pricing.market;
            const unit = mk.currency === 'orb' ? 'gemas' : 'gold';
            const band = document.createElement('div');
            setClass(band, 'shiny-price-band');
            const trTxt = mk.trendPct != null ? `${mk.trendPct >= 0 ? '↑ +' : '↓ '}${mk.trendPct}% (7d)` : 'Estável';
            const liqTxt = info.pricing.liquidity === 'alta' ? 'Alta liquidez' : (info.pricing.liquidity === 'media' ? 'Liquidez média' : 'Liquidez baixa');
            setHtml(band,
                `<div class="price-tier"><small>Venda rápida</small><b>${fmtNum(mk.quickSell)} ${unit}</b></div>` +
                `<div class="price-tier"><small>Preço justo</small><b>${fmtNum(mk.fairMedian)} ${unit}</b></div>` +
                `<div class="price-tier"><small>Lucro máx.</small><b>${fmtNum(mk.maxProfit)} ${unit}</b></div>` +
                `<div class="price-tier"><small>Tendência · ${escapeHtml(liqTxt)}</small><b>${escapeHtml(trTxt)} (${info.pricing.sales7d || 0}/7d)</b></div>`);
            bodyEl.append(band);
        }
        if (stats.length) bodyEl.append(buildShinyStats(stats));
        const txt = info ? info.hint : 'Buscando a ficha do Pokémon...';
        if (txt) {
            const hint = document.createElement('div');
            setClass(hint, 'hint-text');
            hint.style.marginTop = '8px';
            setText(hint, txt);
            bodyEl.append(hint);
        }
    };
    paint(null);
    showInfoDialog(modal);
    const token = (openShinyInspectCard.token = (openShinyInspectCard.token || 0) + 1);
    Promise.resolve(window.pokeHub?.inspectShiny?.(account, entry))
        .then((info) => {
            if (token === openShinyInspectCard.token) paint(info || { rows: [], hint: 'Sem dados extras deste shiny.' });
        })
        .catch(() => {
            if (token === openShinyInspectCard.token) paint({ rows: [], hint: 'Não consegui ler os dados agora.' });
        });
}

/** Stats atuais com a barra e o IV de cada um (1 a 32), no estilo da ficha do jogo. */
function buildShinyStats(stats) {
    const box = document.createElement('div');
    setClass(box, 'shiny-stats');
    const title = document.createElement('div');
    setClass(title, 'shiny-stats-title');
    const ivSum = stats.reduce((s, r) => s + (Number(r.iv) || 0), 0);
    setText(title, stats.some((r) => r.iv != null) ? `Stats atuais · IV ${ivSum}/192` : 'Stats atuais');
    box.append(title);
    const top = Math.max(1, ...stats.map((r) => Number(r.value) || 0));
    for (const r of stats) {
        const row = document.createElement('div');
        setClass(row, 'shiny-stat');
        const lbl = document.createElement('span');
        setClass(lbl, 'shiny-stat-lbl');
        setText(lbl, r.label);
        const bar = document.createElement('i');
        setClass(bar, 'shiny-stat-bar');
        const fill = document.createElement('u');
        fill.style.width = `${Math.round(((Number(r.value) || 0) / top) * 100)}%`;
        bar.append(fill);
        const val = document.createElement('b');
        setText(val, r.value != null ? String(r.value) : '-');
        const iv = document.createElement('small');
        const ivN = Number(r.iv);
        setClass(iv, `shiny-stat-iv${r.iv == null ? ' none' : ivN >= 24 ? ' hi' : ivN <= 8 ? ' lo' : ''}`);
        setText(iv, r.iv != null ? `IV ${ivN}` : '');
        row.append(lbl, bar, val, iv);
        box.append(row);
    }
    return box;
}

function buildToastCard(card, { shiny = false } = {}) {
    const isShiny = Boolean(shiny || card.shiny);
    const wrap = document.createElement('div');
    setClass(wrap, 'toast-card');
    const art = document.createElement('div');
    setClass(art, 'toast-card-art');
    const dex = resolvePokemonSpriteDex(card.speciesId, card.name, card.spriteDex);
    const spriteSrc = card.sprite || pokemonSpriteUrl(card.speciesId, isShiny, dex, card.name);
    if (spriteSrc) {
        const img = document.createElement('img');
        img.src = spriteSrc;
        img.alt = '';
        if (dex > 0) {
            img.dataset.spriteDex = String(dex);
            img.dataset.spriteShiny = isShiny ? '1' : '0';
            img.dataset.spriteStep = '0';
            img.dataset.spriteFallbackText = isShiny ? '★' : '';
        } else {
            img.addEventListener('error', () => {
                img.remove();
                if (isShiny) art.prepend('★');
            });
        }
        art.append(img);
    } else if (isShiny) {
        setText(art, '★');
    }
    if (isShiny) {
        for (let i = 0; i < 3; i++) {
            const sp = document.createElement('span');
            setClass(sp, `sparkle s${i + 1}`);
            setText(sp, '✦');
            art.append(sp);
        }
    }
    const info = document.createElement('div');
    setClass(info, 'toast-card-info');
    const name = document.createElement('div');
    setClass(name, 'toast-card-name');
    setText(name, card.name || '');
    if (card.level !== undefined && card.level !== null && card.level !== '?') {
        const lv = document.createElement('span');
        setClass(lv, 'toast-card-level');
        setText(lv, `Nv ${card.level}`);
        name.append(' ', lv);
    }
    info.append(name);
    if (card.subtitle) {
        const sub = document.createElement('div');
        setClass(sub, 'toast-card-sub');
        setText(sub, card.subtitle);
        info.append(sub);
    }
    const rows = Array.isArray(card.rows) ? card.rows.slice(0, card.maxRows || 8) : [];
    if (rows.length) {
        const dl = document.createElement('dl');
        setClass(dl, 'toast-card-rows');
        for (const [k, v] of rows) {
            const dt = document.createElement('dt');
            setText(dt, labelPokemonDetail(k));
            const dd = document.createElement('dd');
            setText(dd, String(v));
            dl.append(dt, dd);
        }
        info.append(dl);
    }
    wrap.append(art, info);
    return wrap;
}

const TOAST_LIVE_RE = /^(?:Lives:|Twitch\b|Kick\b|Cookies Twitch)/i;

function toastVisualMeta({ kind = 'info', title = '', text = '', event = '', card = null } = {}) {
    const k = String(kind || 'info');
    const txt = String(text || '');
    // So o kind 'shiny' e shiny: ter card (ficha do Pokemon) nao quer dizer nada, o aviso de Coleção tambem leva card.
    if (k === 'shiny') {
        return { tone: 'shiny', cat: 'shiny', tag: 'SHINY', icon: 'sparkles', cleanText: txt };
    }
    if (k === 'shiny-miss' || event === 'shinyMiss') {
        return { tone: 'warn', cat: 'shiny', tag: 'SHINY PERDIDO', icon: 'alert', cleanText: txt };
    }
    if (k === 'error' || event === 'error') {
        const isLiveErr = TOAST_LIVE_RE.test(txt);
        return { tone: 'error', cat: isLiveErr ? 'live' : 'error', tag: isLiveErr ? 'ERRO LIVE' : 'ERRO', icon: 'x', cleanText: txt };
    }
    if (k === 'catch' || event === 'capture') {
        return { tone: 'catch', cat: 'catch', tag: 'CAPTURA', icon: 'pokeball', cleanText: txt.replace(/^(?:Capturado|Caught):\s*/i, '') };
    }
    const isLive = k === 'live' || event === 'chest' || TOAST_LIVE_RE.test(txt) || /\b429\b/i.test(txt);
    if (k === 'warn') {
        return {
            tone: 'warn',
            cat: isLive ? 'live' : 'warn',
            tag: isLive ? 'LIVE' : 'AVISO',
            icon: 'alert',
            cleanText: isLive ? txt.replace(/^Lives:\s*/i, '') : txt,
        };
    }
    if (isLive) {
        return {
            tone: 'live',
            cat: 'live',
            tag: 'LIVE',
            icon: 'tv',
            cleanText: txt.replace(/^Lives:\s*/i, ''),
        };
    }
    if (k === 'reward' || event === 'collectionCatch' || event === 'rareDrop' || event === 'vote') {
        let tag = 'BÔNUS';
        let icon = 'gift';
        if (event === 'collectionCatch' || /^Cole[çc][ãa]o:/i.test(txt)) { tag = 'COLEÇÃO'; icon = 'star'; }
        else if (event === 'rareDrop' || /^Drop\b/i.test(txt)) tag = /^Drop raro\b/i.test(String(title || '')) ? 'DROP RARO' : 'DROP';
        else if (/^Sniper/i.test(txt)) { tag = 'SNIPER'; icon = 'cart'; }
        else if (event === 'vote' || /voto|diamante/i.test(txt)) tag = 'VOTO';
        else if (/top catch/i.test(txt)) tag = 'TOP CATCH';
        else if (/passe/i.test(txt)) tag = 'PASSE';
        return { tone: 'reward', cat: 'reward', tag, icon, cleanText: txt };
    }
    if (/^(?:Treinador|Exp\. Share):/i.test(txt)) {
        return { tone: 'ok', cat: 'hunt', tag: 'TREINO', icon: 'trend', cleanText: txt };
    }
    const isHunt = /hunt|centro m[eé]dico|equipe curada|pok[eé]dex|top catch/i.test(txt);
    if (k === 'ok') {
        return { tone: 'ok', cat: isHunt ? 'hunt' : 'ok', tag: isHunt ? 'HUNT' : 'CONTA', icon: isHunt ? 'trend' : 'check', cleanText: txt };
    }
    return { tone: 'info', cat: isHunt ? 'hunt' : 'info', tag: isHunt ? 'HUNT' : 'SISTEMA', icon: isHunt ? 'trend' : 'info', cleanText: txt };
}

function applyToastPosition() {
    const stack = $('toastStack');
    if (stack) {
        stack.classList.remove('pos-top-right', 'pos-top-center', 'pos-bottom-right');
        const cls = toastPos === 'top-center'
            ? 'pos-top-center'
            : (toastPos === 'bottom-right' ? 'pos-bottom-right' : 'pos-top-right');
        stack.classList.add(cls);
        stack.hidden = toastPos === 'off';
    }
    document.querySelectorAll('#toastPosSeg [data-toast-pos]').forEach((btn) => {
        const active = btn.dataset.toastPos === toastPos;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', String(active));
    });
    const chk = $('cToastEnabled');
    if (chk) chk.checked = toastsEnabled;
}
window.applyToastPosition = applyToastPosition;

function setToastPos(pos) {
    const valid = ['top-right', 'top-center', 'bottom-right', 'off'].includes(pos) ? pos : 'top-right';
    toastPos = valid;
    toastsEnabled = valid !== 'off';
    try {
        localStorage.setItem('nexo_toast_enabled', toastsEnabled ? '1' : '0');
        if (valid !== 'off') localStorage.setItem('nexo_toast_pos', valid);
    } catch { /* ignore */ }
    applyToastPosition();
    hubHook('syncMenuState');
}

function showToast({
    kind = 'info', title = 'Nexo PokeBot', text = '', account = null, onClick = null,
    actionLabel = '', card = null, duration = 0, event = '', forceToast = false, dedupeId = '',
} = {}) {
    // O sino tem canal próprio: guarda o aviso mesmo com o aviso flutuante (Hub) desligado
    if (event) hubHook('bellFromToast', { event, text: text || card?.name || '', account });
    if (event && !forceToast && soundCfg?.events?.[event]?.toast === false) return;
    const meta = toastVisualMeta({ kind, title, text, event, card });
    hubHook('recordEvent', { kind, title, text, account, event, card, ts: Date.now() });
    if (!toastsEnabled || (!text && !card)) return;
    if (hubHook('routeToast', { kind, category: meta.cat, title, text: meta.cleanText || text, account, onClick, actionLabel, card, duration, event }) === true) return;
    const stack = $('toastStack');
    if (!stack) return;
    applyToastPosition();
    const now = Date.now();
    const bodyTxt = meta.cleanText || text || '';
    const dedupeKey = dedupeId
        ? `${account || 0}|${meta.tone}|${dedupeId}`
        : `${account || 0}|${meta.tone}|${bodyTxt}|${card?.name || ''}`;
    const prevTs = recentToastMap.get(dedupeKey) || 0;
    if (now - prevTs < 8000) return;
    recentToastMap.set(dedupeKey, now);
    if (recentToastMap.size > 40) {
        for (const [k, ts] of recentToastMap) {
            if (now - ts > 15_000) recentToastMap.delete(k);
        }
    }

    // Resposta a um clique feito dentro de uma janela (Configurações, guia) aparece por cima dela;
    // os avisos do farm (com `event`) continuam atrás, sem cobrir o que a pessoa está editando.
    const overDialog = !event && Boolean(document.querySelector('dialog[open]'));
    if (overDialog || !stack.children.length) stack.hidePopover?.();
    if (overDialog) stack.showPopover?.();

    while (stack.children.length >= 4) {
        (stack.querySelector(':scope > :not(.support)') || stack.firstElementChild).remove();
    }

    const accNum = Number(account);
    const hasAcc = Number.isInteger(accNum) && ACCOUNTS.includes(accNum);
    const accColor = hasAcc ? (window.nexoIcons?.accountIdentity?.(accNum) || 'azul') : '';

    const item = document.createElement('div');
    setClass(item, `toast-item ${meta.tone}${hasAcc ? ' has-acc' : ''}${card ? ' has-card' : ''}${onClick ? ' actionable' : ''}`);
    if (hasAcc) {
        item.dataset.acc = String(accNum);
        item.dataset.accColor = accColor;
    }
    item.setAttribute('role', meta.tone === 'error' ? 'alert' : 'status');

    const icon = document.createElement('div');
    setClass(icon, 'toast-icon');
    const svg = window.nexoIcons?.icon?.(meta.icon);
    if (svg) icon.innerHTML = svg;
    else icon.textContent = TOAST_ICONS[kind] || TOAST_ICONS.info;

    const main = document.createElement('div');
    setClass(main, 'toast-main');
    const head = document.createElement('div');
    setClass(head, 'toast-head');
    const badges = document.createElement('div');
    setClass(badges, 'toast-badges');

    let headline = String(title || '').trim();
    if (hasAcc) {
        let nickLabel = '';
        const accMatch = headline.match(new RegExp(`^(?:(.+?)\\s*·\\s*)?Conta\\s+${accNum}(?:\\s*·\\s*(.+))?$`));
        if (accMatch) {
            headline = (accMatch[1] || '').trim();
            nickLabel = (accMatch[2] || '').trim();
        }
        const accPill = document.createElement('span');
        setClass(accPill, 'toast-acc-pill');
        const dot = document.createElement('i');
        setClass(dot, 'acc-pill-dot');
        accPill.append(dot, document.createTextNode(nickLabel ? `C${accNum} · ${nickLabel}` : `Conta ${accNum}`));
        badges.append(accPill);
    }

    const catPill = document.createElement('span');
    setClass(catPill, `toast-cat-pill ${meta.tone}`);
    setText(catPill, meta.tag);
    badges.append(catPill);

    const timeSpan = document.createElement('span');
    setClass(timeSpan, 'toast-time');
    setText(timeSpan, new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    head.append(badges, timeSpan);
    main.append(head);

    if (headline && headline.toUpperCase() !== meta.tag) {
        const titleEl = document.createElement('div');
        setClass(titleEl, 'toast-title');
        setText(titleEl, headline);
        main.append(titleEl);
    }
    if (card) main.append(buildToastCard(card, { shiny: meta.tone === 'shiny' }));
    if (bodyTxt) {
        const body = document.createElement('div');
        setClass(body, card?.sold ? 'toast-body toast-sale' : 'toast-body');
        if (card?.sold) {
            const coin = window.nexoIcons?.icon?.('coins');
            if (coin) body.innerHTML = coin;
            const amount = document.createElement('span');
            setText(amount, bodyTxt);
            body.append(amount);
        } else setText(body, bodyTxt);
        main.append(body);
    }
    if (onClick && actionLabel) {
        const act = document.createElement('button');
        act.type = 'button';
        setClass(act, 'toast-action');
        setText(act, actionLabel);
        main.append(act);
    }

    const close = document.createElement('button');
    close.type = 'button';
    setClass(close, 'toast-close');
    close.setAttribute('aria-label', 'Fechar notificação');
    setText(close, '×');

    const life = duration || (meta.tone === 'shiny' ? 15_000 : (event === 'collectionCatch' ? 9_000 : (card ? 6_000 : (onClick ? 8_000 : 5_500))));
    const bar = document.createElement('div');
    setClass(bar, 'toast-progress');
    bar.style.animationDuration = `${life}ms`;

    item.append(icon, main, close, bar);

    let dismissed = false;
    let timer = null;
    let remaining = life;
    let startedAt = Date.now();
    const dismiss = () => {
        if (dismissed) return;
        dismissed = true;
        clearTimeout(timer);
        item.classList.add('out');
        setTimeout(() => item.remove(), 240);
    };
    const arm = () => {
        startedAt = Date.now();
        timer = setTimeout(dismiss, remaining);
    };
    const pause = () => {
        if (dismissed || item.classList.contains('paused')) return;
        clearTimeout(timer);
        remaining = Math.max(800, remaining - (Date.now() - startedAt));
        item.classList.add('paused');
    };
    const resume = () => {
        if (dismissed || item.matches(':hover, :focus-within') || !item.classList.contains('paused')) return;
        item.classList.remove('paused');
        arm();
    };
    item.addEventListener('mouseenter', pause);
    item.addEventListener('mouseleave', resume);
    item.addEventListener('focusin', pause);
    item.addEventListener('focusout', () => queueMicrotask(resume));
    close.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dismiss();
    });
    item.addEventListener('click', () => {
        if (hasAcc) {
            selectAccount(accNum);
        }
        if (typeof onClick === 'function') {
            try { onClick(); } catch { /* ignore */ }
        }
        dismiss();
    });
    stack.appendChild(item);
    arm();
}

function shouldNotifyDrop(drop, cfg = null) {
    if (!drop || !drop.name) return false;
    const hiddenItems = new Set((Array.isArray(cfg?.dropHideItems) ? cfg.dropHideItems : []).map((s) => String(s).toLowerCase()));
    if (hiddenItems.has(String(drop.key || '').toLowerCase()) || hiddenItems.has(String(drop.name || '').toLowerCase())) {
        return false;
    }
    const allowList = (Array.isArray(cfg?.dropNotifyAllowItems) ? cfg.dropNotifyAllowItems : [])
        .map((s) => String(s || '').trim().toLowerCase())
        .filter(Boolean);
    const nameLow = String(drop.name || '').toLowerCase();
    const keyLow = String(drop.key || '').toLowerCase();
    if (allowList.some((a) => nameLow.includes(a) || keyLow === a)) return true;

    const notifyCats = new Set(
        Array.isArray(cfg?.dropNotifyCategories)
            ? cfg.dropNotifyCategories
            : ['outland', 'unova', 'boss', 'other']
    );
    const cat = String(drop.category || 'other').toLowerCase();
    if (!notifyCats.has(cat)) return false;
    if (!drop.rare && !cfg?.dropNotifyCommon) return false;
    return true;
}

// Grupo de aviso (chave em soundCfg.events) dos toasts que vêm do log, para dar para desligar cada tipo:
// routine = rotina do bot (troca de hunt, centro médico...), accWarn = avisos da conta, liveInfo = lives.
function toastGroupOfLog(entry) {
    const k = String(entry?.kind || '');
    const txt = String(entry?.text || '');
    if (k === 'reward' && /voto di[aá]rio|idlehub\.io.*vot/i.test(txt)) return 'vote';
    if (k === 'live' || (k === 'warn' && (TOAST_LIVE_RE.test(txt) || /\b429\b/.test(txt)))) return 'liveInfo';
    if (k === 'warn') return 'accWarn';
    if (k === 'ok' || k === 'info') return 'routine';
    return '';
}

function isToastWorthyLog(entry, cfg = null) {
    if (!entry || !entry.text) return false;
    const k = String(entry.kind || '');
    const txt = String(entry.text || '');
    if (/exige clique no navegador/i.test(txt)) return false;
    if (/^Drop:/i.test(txt)) return false; // recentRare / recentDrops tratam drops com filtro personalizado
    if (k === 'reward' && /^Cole[çc][ãa]o:/i.test(txt)) return false; // collectionCatches envia aviso rico com sprite
    if (k === 'reward' && /top catch: nova esp[eé]cie/i.test(txt) && cfg?.notifyCatchNewSpecies === false) return false;
    if (k === 'shiny' || k === 'shiny-miss' || k === 'reward' || k === 'error') return true;
    if (k === 'live') return /caixinha|ba[úu] \+\d+|resgatad|coletad|b[ôo]nus|cookies|sincronizad|429/i.test(txt);
    if (k === 'warn') return /sess[aã]o|combate|falha|desconect|expir|erro|morreu|morte|cancelad|limita|shiny|captura|somente ping|feed de campo|429|live/i.test(txt);
    // "Conectado ao servidor" é rotina (a aba da conta já mostra o estado): fica só na Atividade.
    // A queda continua avisando pelo ramo 'warn' acima.
    if (k === 'ok') return /troca de hunt|centro m[eé]dico|equipe curada|cookies|sincronizad|salva|pok[eé]dex|top catch|treinador: .* (?:atingiu|concluiu|equipado)/i.test(txt);
    if (k === 'info') return /\/hunt recomenda|troca .* agendada|indo para o centro|pok[eé]dex|top catch/i.test(txt);
    return false;
}

function processActivityToasts(allSnaps) {
    let newestShiny = null;
    for (const acc of ACCOUNTS) {
        const snap = allSnaps[acc];
        if (!snap) continue;
        const nick = snap.trainer?.nick && snap.trainer.nick !== '-'
            ? snap.trainer.nick
            : (snap.session?.nick || `Conta ${acc}`);
        const accLabel = `Conta ${acc} · ${nick}`;

        const logs = Array.isArray(snap.logs) ? snap.logs : [];
        const sigOf = (l) => `${l.time || ''}|${l.kind || ''}|${l.text || ''}`;
        const allDrops = Array.isArray(snap.drops?.recent) ? snap.drops.recent : [];
        const rareList = Array.isArray(snap.drops?.recentRare)
            ? snap.drops.recentRare
            : allDrops.filter((d) => d?.rare);
        const dropKeyOf = (d) => (Number(d?.id) > 0 ? Number(d.id) : Number(d?.ts || 0));
        const maxRareKey = rareList.reduce((m, d) => Math.max(m, dropKeyOf(d)), 0);
        const maxDropKey = allDrops.reduce((m, d) => Math.max(m, dropKeyOf(d)), 0);
        const base = toastBaselineByAcc[acc];
        if (!base) {
            const initChests = new Set(
                Object.entries(snap.lives?.twitch || {})
                    .filter(([, st]) => st?.manualChest)
                    .map(([ch]) => ch)
            );
            toastBaselineByAcc[acc] = {
                lastSig: logs.length > 0 ? sigOf(logs[logs.length - 1]) : '',
                lastRareKey: maxRareKey,
                lastDropKey: maxDropKey,
                manualChests: initChests,
                notifiedKickUnfollowed: new Set(),
                voteReady: Boolean(snap.vote?.available),
                lastOwnShinyTs: Number(snap.ownShinies?.[0]?.ts || 0),
                lastColCatchTs: Number(snap.collectionCatches?.[0]?.ts || 0),
                lastCatchId: Number(snap.recentCatches?.[0]?.id || 0),
            };
        } else {
            if (logs.length > 0) {
                let startIdx = -1;
                if (base.lastSig) {
                    for (let i = logs.length - 1; i >= 0; i--) {
                        if (sigOf(logs[i]) === base.lastSig) {
                            startIdx = i;
                            break;
                        }
                    }
                }
                const fresh = startIdx >= 0 ? logs.slice(startIdx + 1) : logs.slice(-2);
                const hasShinyCards = Array.isArray(snap.ownShinies);
                for (const entry of fresh) {
                    // A captura shiny ganha o cartao com a ficha logo abaixo; nao repete em texto
                    if (hasShinyCards && entry.kind === 'shiny' && /^(?:Capturado|Chocado) SHINY/i.test(entry.text || '')) continue;
                    if (isToastWorthyLog(entry, snap.config)) {
                        const isChest = /caixinha|ba[úu] \+\d+/i.test(entry.text || '');
                        const ev = entry.kind === 'shiny-miss'
                            ? 'shinyMiss'
                            : (entry.kind === 'error' ? 'error' : (isChest ? 'chest' : toastGroupOfLog(entry)));
                        const toastKind = entry.kind === 'shiny-miss' ? 'warn' : (entry.kind || 'info');
                        showToast({ kind: toastKind, title: accLabel, text: entry.text, account: acc, event: ev });
                    }
                }
                base.lastSig = sigOf(logs[logs.length - 1]);
            }
            const autoChestOn = snap.lives?.autoClaimChest !== false && snap.config?.liveAutoClaimChest !== false;
            const curChests = new Set(
                Object.entries(snap.lives?.twitch || {})
                    .filter(([, st]) => st?.manualChest)
                    .map(([ch]) => ch)
            );
            if (!autoChestOn) {
                for (const ch of curChests) {
                    if (!base.manualChests?.has(ch)) {
                        showToast({
                            kind: 'reward',
                            title: `Caixinha +50 · ${accLabel}`,
                            text: `Disponível em ${ch}.`,
                            account: acc,
                            actionLabel: 'Resgatar agora',
                            event: 'chest',
                            onClick: () => void claimTwitchChest(ch, acc),
                        });
                    }
                }
            }
            base.manualChests = curChests;

            if (snap.config?.liveEnabled !== false && snap.config?.liveWatchKick !== false && snap.config?.liveAutoFollow !== false) {
                if (!base.notifiedKickUnfollowed) base.notifiedKickUnfollowed = new Set();
                const kickChannels = (snap.lives?.channels || []).filter((c) => c.platform === 'kick');
                for (const c of kickChannels) {
                    if (c.following === true) base.notifiedKickUnfollowed.delete(c.channel);
                }
                const newlyUnfollowed = kickChannels
                    .filter((c) => c.live && c.following === false && !base.notifiedKickUnfollowed.has(c.channel))
                    .map((c) => c.channel);
                if (newlyUnfollowed.length > 0) {
                    for (const ch of newlyUnfollowed) base.notifiedKickUnfollowed.add(ch);
                    if (newlyUnfollowed.length === 1) {
                        const ch = newlyUnfollowed[0];
                        showToast({
                            kind: 'warn',
                            title: `Kick · Sem follow · ${accLabel}`,
                            text: `Ainda não segue ${ch} na Kick.`,
                            account: acc,
                            actionLabel: 'Seguir agora',
                            event: 'liveInfo',
                            dedupeId: `kick-follow:${acc}:${ch}`,
                            onClick: () => void sendAction('follow-kick', { channel: ch }, acc),
                        });
                    } else {
                        const preview = newlyUnfollowed.slice(0, 4).join(', ') + (newlyUnfollowed.length > 4 ? ` (+${newlyUnfollowed.length - 4})` : '');
                        showToast({
                            kind: 'warn',
                            title: `Kick · ${newlyUnfollowed.length} canais sem follow · ${accLabel}`,
                            text: `Ainda não segue na Kick: ${preview}.`,
                            account: acc,
                            actionLabel: 'Abrir Lives',
                            event: 'liveInfo',
                            dedupeId: `kick-follow:${acc}:batch`,
                            onClick: () => { selectAccount(acc); setSubtab('lives'); },
                        });
                    }
                }
            }

            const voteReadyNow = Boolean(snap.vote?.available);
            if (voteReadyNow && !base.voteReady) {
                showToast({
                    kind: 'reward',
                    title: `Vote & Ganhe · ${accLabel}`,
                    text: 'Voto diário liberado. Vote pelo jogo, no menu Vote & Ganhe.',
                    account: acc,
                    event: 'vote',
                });
            }
            base.voteReady = voteReadyNow;
            const dropToastOn = snap.config?.notifyDropToast !== false;
            const freshDrops = (snap.config?.dropNotifyCommon || (snap.config?.dropNotifyAllowItems?.length > 0))
                ? allDrops.filter((d) => dropKeyOf(d) > Number(base.lastDropKey || 0)).reverse()
                : rareList.filter((d) => dropKeyOf(d) > Number(base.lastRareKey || 0)).reverse();
            for (const dropItem of freshDrops) {
                if (dropToastOn && shouldNotifyDrop(dropItem, snap.config)) {
                    showToast({
                        kind: 'reward',
                        title: `${dropItem.rare ? 'Drop raro' : 'Drop'} · ${accLabel}`,
                        event: 'rareDrop',
                        text: `${dropItem.name} x${dropItem.qty || 1}`,
                        account: acc,
                        dedupeId: `drop:${dropKeyOf(dropItem)}`,
                    });
                }
                base.lastRareKey = Math.max(Number(base.lastRareKey || 0), dropKeyOf(dropItem));
                base.lastDropKey = Math.max(Number(base.lastDropKey || 0), dropKeyOf(dropItem));
            }
            base.lastRareKey = Math.max(Number(base.lastRareKey || 0), maxRareKey);
            base.lastDropKey = Math.max(Number(base.lastDropKey || 0), maxDropKey);
        }

        if (base) {
            const fresh = (Array.isArray(snap.ownShinies) ? snap.ownShinies : [])
                .filter((sh) => Number(sh?.ts || 0) > base.lastOwnShinyTs)
                .reverse();
            for (const sh of fresh) {
                const shDex = resolvePokemonSpriteDex(sh.speciesId, sh.name, sh.spriteDex);
                showToast({
                    kind: 'shiny',
                    title: `Shiny capturado · ${accLabel}`,
                    account: acc,
                    event: 'shinyCaught',
                    actionLabel: 'Ver ficha',
                    onClick: () => openShinyInspectCard({ ...sh, trainer: nick, own: true }, acc),
                    card: {
                        speciesId: sh.speciesId,
                        spriteDex: shDex,
                        sprite: pokemonSpriteUrl(sh.speciesId, true, shDex, sh.name),
                        name: sh.name,
                        level: sh.level,
                        subtitle: [sh.hunt ? `Hunt ${sh.hunt}` : '', shDex ? `#${shDex}` : (sh.speciesId ? `#${sh.speciesId}` : '')].filter(Boolean).join(' · '),
                        rows: sh.details,
                    },
                });
                base.lastOwnShinyTs = Math.max(base.lastOwnShinyTs, Number(sh.ts || 0));
            }
            const freshCol = (Array.isArray(snap.collectionCatches) ? snap.collectionCatches : [])
                .filter((c) => Number(c?.ts || 0) > Number(base.lastColCatchTs || 0))
                .reverse();
            for (const c of freshCol) {
                base.lastColCatchTs = Math.max(Number(base.lastColCatchTs || 0), Number(c.ts || 0));
                if (c.shiny) continue;
                const cDex = resolvePokemonSpriteDex(c.speciesId, c.name, c.spriteDex);
                showToast({
                    kind: 'reward',
                    title: `Coleção · ${accLabel}`,
                    text: 'Enviado para a Coleção',
                    account: acc,
                    event: 'collectionCatch',
                    card: {
                        speciesId: c.speciesId,
                        spriteDex: cDex,
                        sprite: pokemonSpriteUrl(c.speciesId, false, cDex, c.name),
                        name: c.name,
                        level: c.level,
                        subtitle: c.hunt ? `Hunt ${c.hunt}` : '',
                    },
                });
            }
            const colPokeIds = new Set(
                (Array.isArray(snap.collectionCatches) ? snap.collectionCatches : [])
                    .map((c) => (c?.pokemonId != null ? String(c.pokemonId) : ''))
                    .filter(Boolean)
            );
            const catchToastOn = snap.config?.notifyCatchToast === true || soundCfg?.events?.capture?.toast === true;
            const freshCatches = (Array.isArray(snap.recentCatches) ? snap.recentCatches : [])
                .filter((c) => Number(c?.id || 0) > Number(base.lastCatchId || 0))
                .reverse();
            for (const c of freshCatches) {
                base.lastCatchId = Math.max(Number(base.lastCatchId || 0), Number(c.id || 0));
                if (!catchToastOn || c.shiny || c.collection) continue;
                if (c.pokemonId != null && colPokeIds.has(String(c.pokemonId))) continue;
                const cDex = resolvePokemonSpriteDex(c.speciesId, c.name, c.spriteDex);
                showToast({
                    kind: 'catch',
                    title: `Captura · ${accLabel}`,
                    text: c.saleGold > 0 ? `Vendido por ${fmtNum(c.saleGold)} gold` : '',
                    account: acc,
                    event: 'capture',
                    forceToast: snap.config?.notifyCatchToast === true,
                    dedupeId: `catch:${c.id}`,
                    card: {
                        sold: c.saleGold > 0,
                        speciesId: c.speciesId,
                        spriteDex: cDex,
                        sprite: pokemonSpriteUrl(c.speciesId, false, cDex, c.name),
                        name: c.name,
                        level: c.level,
                        subtitle: c.hunt ? `Hunt ${c.hunt}` : '',
                    },
                });
            }
        }

        const topShiny = snap.recentShinies?.[0];
        if (topShiny && (!newestShiny || Number(topShiny.ts || 0) > Number(newestShiny.ts || 0))) {
            newestShiny = topShiny;
        }
    }

    if (newestShiny) {
        const shinyKey = `${newestShiny.ts}|${newestShiny.trainer}|${newestShiny.name}`;
        let friendList = [];
        try {
            const rawF = JSON.parse(localStorage.getItem('nexo.friendShinyNicks') || '[]');
            if (Array.isArray(rawF)) friendList = rawF.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
        } catch { /* ignore */ }
        const friendEvCfg = soundCfg?.events?.friendShiny || { enabled: true, toast: true, os: true };
        if (!serverShinyToastBaselineDone) {
            serverShinyToastBaselineDone = true;
            lastServerShinyToastKey = shinyKey;
        } else if (shinyKey !== lastServerShinyToastKey) {
            lastServerShinyToastKey = shinyKey;
            const lvTxt = newestShiny.level && newestShiny.level !== '?' ? ` Nv ${newestShiny.level}` : '';
            const trainerLow = String(newestShiny.trainer || '').trim().toLowerCase();
            const isFriend = Boolean(trainerLow && friendList.includes(trainerLow));
            if (isFriend) {
                const friendTitle = `★ Shiny de amigo: ${newestShiny.trainer}`;
                const friendText = `${newestShiny.name}${lvTxt} · ${newestShiny.egg ? 'Chocou no Ovo' : 'Capturado agora'}`;
                if (friendEvCfg.toast !== false) {
                    showToast({
                        kind: 'shiny',
                        event: 'friendShiny',
                        title: friendTitle,
                        text: friendText,
                        duration: 14_000,
                        actionLabel: 'Ver card do drop',
                        onClick: () => openShinyInspectCard(newestShiny),
                    });
                }
                if (soundCfg?.enabled !== false && friendEvCfg.enabled !== false) {
                    void playSoundEvent('friendShiny');
                }
                if (friendEvCfg.os !== false && typeof Notification === 'function' && Notification.permission === 'granted' && document.hidden) {
                    try { new Notification(friendTitle, { body: friendText }); } catch { /* ignore */ }
                }
            } else {
                let srvToastOn = true;
                try { srvToastOn = localStorage.getItem('nexo_notify_server_shiny') !== '0'; } catch { /* ignore */ }
                if (srvToastOn) {
                    showToast({
                        kind: 'shiny',
                        title: 'Shiny no servidor',
                        text: `${newestShiny.name}${lvTxt} · ${newestShiny.egg ? 'Ovo' : 'Captura'} por ${newestShiny.trainer}`,
                        duration: 8_000,
                        actionLabel: 'Ver card do drop',
                        onClick: () => openShinyInspectCard(newestShiny),
                    });
                }
            }
        }
    } else if (!serverShinyToastBaselineDone) {
        serverShinyToastBaselineDone = true;
    }
}

function fmtEventCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    if (totalSec <= 0) return 'Encerrando...';
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (d > 0) return `${d}d ${h}h ${String(m).padStart(2, '0')}m`;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
}

function refreshTopCatchTimer(data = snapshots[activeAccount]) {
    const timerEl = $('tcTimer');
    if (!timerEl) return;
    const tc = data?.collection?.topCatch;
    if (!tc?.endMs) {
        setText(timerEl, 'Sem dados');
        setCls(timerEl, 'ending', false);
        return;
    }
    const remMs = Number.isFinite(tc.remainingMs)
        ? Math.max(0, Number(tc.remainingMs) - Math.max(0, Date.now() - Number(data?._receivedAt || Date.now())))
        : Math.max(0, Number(tc.endMs) - Date.now());
    const label = remMs > 0 ? `Falta ${fmtEventCountdown(remMs)}` : 'Virando semana...';
    if (timerEl.textContent !== label) timerEl.textContent = label;
    setCls(timerEl, 'ending', remMs > 0 && remMs < 12 * 3600_000);
    const tip = `Semana Top Catch ${tc.week || ''} (reseta domingo 00h Brasília)`;
    if (timerEl.title !== tip) timerEl.title = tip;
}

function renderCollectionCard(data = snapshots[activeAccount]) {
    const card = $('collectionCard');
    if (!card) return;
    const col = data?.collection || {};
    const mode = col.mode || data?.config?.farmObjective || 'off';

    refreshTopCatchTimer(data);

    const tc = col.topCatch || {};
    const dex = col.pokedex || {};
    const isOnline = data?.status === 'connected' || data?.status === 'bridge';

    const countEl = $('tcCount');
    const countSubEl = $('tcCountSub');
    if (countEl) {
        setText(countEl, `${fmtNum(tc.count || 0)} espécies`);
    }
    if (countSubEl) {
        if (tc.loaded && Number(tc.unlockedTotal || 0) > 0) {
            setText(countSubEl, `${fmtNum(tc.unlockedCaptured)}/${fmtNum(tc.unlockedTotal)} liberadas (${tc.pct || 0}%) · ${fmtNum(tc.unlockedPendingHunts)} hunts`);
        } else if (isOnline) {
            setText(countSubEl, 'clique em ↻ para ver');
        } else {
            setText(countSubEl, 'conecte para sincronizar');
        }
    }

    const rk = tc.ranking || null;
    const rankEl = $('tcRank');
    const rankSubEl = $('tcRankSub');
    const rankTile = rankEl?.closest('.tc-stat');
    if (rankTile) rankTile.classList.toggle('in-prize', Boolean(rk?.inPrizeZone));
    if (rankEl && rankSubEl) {
        if (rk && rk.pos != null) {
            const prizeTag = rk.prize ? ` · ${rk.prize.diamantes} 💎${rk.prize.selo ? ' ★' : ''}` : '';
            setText(rankEl, `#${fmtNum(rk.pos)}${prizeTag}`);
            if (rk.inPrizeZone && rk.above) {
                const diff = Math.max(1, Number(rk.above.count || 0) - Number(tc.count || 0));
                setText(rankSubEl, `Acima: ${rk.above.nick || '#'} (+${fmtNum(diff)}) · 1º: ${fmtNum(rk.top1Count)}`);
            } else if (rk.inPrizeZone) {
                setText(rankSubEl, rk.pos === 1 ? 'Líder do Top Catch semanal!' : `1º lugar: ${fmtNum(rk.top1Count)} espécies`);
            } else if (rk.top100Cutoff != null) {
                const diff100 = Math.max(1, Number(rk.top100Cutoff) - Number(tc.count || 0));
                setText(rankSubEl, `Top 100: ${fmtNum(rk.top100Cutoff)} (+${fmtNum(diff100)}) · 1º: ${fmtNum(rk.top1Count)}`);
            } else {
                setText(rankSubEl, `${fmtNum(rk.totalRanked)} no ranking`);
            }
        } else if (rk && rk.top1Count != null) {
            setText(rankEl, 'Sem captura');
            setText(rankSubEl, `1º: ${fmtNum(rk.top1Count)} · Top 100: ${fmtNum(rk.top100Cutoff ?? 0)}`);
        } else {
            setText(rankEl, '-');
            setText(rankSubEl, isOnline ? 'clique em ↻ para ver' : 'sem ranking');
        }
    }

    const ms = tc.milestone || null;
    const msTxt = $('tcMilestoneTxt');
    const msRew = $('tcMilestoneReward');
    const msFill = $('tcMilestoneFill');
    if (ms && msTxt && msRew && msFill) {
        if (ms.completedAll) {
            setText(msTxt, `Marcos: ${fmtNum(ms.current)} / 600`);
            setText(msRew, 'Todos concluídos ✓');
            msFill.style.width = '100%';
            msFill.classList.add('done');
        } else {
            setText(msTxt, `Marco: ${fmtNum(ms.current)} / ${fmtNum(ms.next)} (faltam ${fmtNum(ms.remainingToNext)})`);
            setText(msRew, ms.nextRewardLabel || '');
            msFill.style.width = `${Math.max(0, Math.min(100, Number(ms.progressPct || 0)))}%`;
            msFill.classList.remove('done');
        }
    }

    const dexEl = $('dexSummary');
    if (dexEl) {
        if (Number(dex.unlockedTotal || 0) > 0) {
            setText(dexEl, `Pokédex: ${fmtNum(dex.unlockedCaptured)} / ${fmtNum(dex.unlockedTotal)} liberadas (${dex.pct || 0}%) · faltam ${fmtNum(dex.unlockedPendingHunts)} hunts · ${fmtNum(dex.capturedTotal)} registradas`);
        } else if (Number(dex.capturedTotal || 0) > 0) {
            setText(dexEl, `Pokédex: ${fmtNum(dex.capturedTotal)} espécies registradas`);
        } else {
            setText(dexEl, 'Pokédex: conecte para carregar hunts liberadas');
        }
    }

    const stEl = $('colStatusLine');
    if (stEl) {
        const showStatus = mode !== 'off' && Boolean(col.statusText);
        stEl.classList.toggle('hidden', !showStatus);
        stEl.classList.toggle('done', Boolean(col.completed));
        stEl.classList.toggle('topcatch', mode === 'topcatch' && !col.completed);
        if (showStatus) stEl.textContent = col.statusText;
    }
}

const KNOWN_DROP_INSIGHTS = {
    'ovo shiny': { origin: 'Unova+ (Nv >= 5.000)', chance: '0,05% a 0,20% (ou 10 fragmentos)', avg: '~1,5M a 4M gold' },
    'fragmento de ovo shiny': { origin: 'Unova+ (Nv >= 5.000)', chance: '0,5% a 1,5% (10 = 1 Ovo)', avg: 'Crafta Ovo Shiny' },
    'fragmento': { origin: 'Unova+ (Nv >= 5.000)', chance: '10 fragmentos = 1 Ovo Shiny', avg: 'Crafta Ovo Shiny' },
    'lucky egg': { origin: 'Outland / Boss', chance: 'Raro', avg: '~800k+ gold' },
    'shiny stone': { origin: 'Craft / Evento / Boss', chance: 'Raro', avg: '~500k+ gold' },
    'master ball': { origin: 'Boss / Evento / Caixa', chance: 'Muito raro', avg: 'Captura garantida' },
    'beast ball': { origin: 'Outland / Mercado', chance: 'Incomum', avg: '~25k gold' },
    'mega stone': { origin: 'Boss / Craft Mega', chance: 'Rotação 3 dias', avg: 'Uso competitivo' },
    'tm': { origin: 'Boss Lendário', chance: 'Rotação 3 dias', avg: 'Uso equipe PvP' },
};

function buildDropInsightTitle(d, data = snapshots[activeAccount]) {
    if (!d) return '';
    const nameLow = String(d.name || '').toLowerCase();
    const cat = String(d.category || '').toLowerCase();
    const known = KNOWN_DROP_INSIGHTS[nameLow]
        || Object.entries(KNOWN_DROP_INSIGHTS).find(([k]) => nameLow.includes(k))?.[1]
        || null;
    const origin = d.origin || known?.origin || (
        cat === 'outland' ? 'Outland'
            : cat === 'boss' ? 'Boss Lendário'
                : cat === 'unova' ? 'Unova+ (Nv >= 5.000)'
                    : cat === 'stone' ? 'Drop de mapa (Stones)' : 'Drop de mapa'
    );
    const chance = d.chance || known?.chance || (d.rare ? 'Drop raro' : 'Drop comum');
    let avgTxt = d.avgPrice ? `${fmtNum(d.avgPrice)} gold` : '';
    if (!avgTxt) {
        const advItems = (data === snapshots[advisorLists.account] ? advisorLists.data?.items : null) || data?.advisor?.items || [];
        const match = advItems.find((it) => String(it.name || '').toLowerCase() === nameLow);
        if (match?.gold?.avg > 0) avgTxt = `~${fmtNum(Math.round(match.gold.avg))} gold`;
        else if (match?.orb?.avg > 0) avgTxt = `~${fmtNum(Math.round(match.orb.avg))} gemas`;
        else if (known?.avg) avgTxt = known.avg;
    }
    const parts = [`${d.name}: ${fmtNum(d.qty || 0)} na sessão (${String(d.perHour || 0).replace('.', ',')}/h)`];
    parts.push(`Origem: ${origin}`);
    parts.push(`Chance: ${chance}`);
    if (avgTxt) parts.push(`Preço médio: ${avgTxt}`);
    if (Array.isArray(d.where) && d.where.length) {
        parts.push(`Onde mais caiu: ${d.where.map((w) => `${w.hunt} (${fmtNum(w.qty)}${w.per1k != null ? ` · ${String(w.per1k).replace('.', ',')}/1000 abates` : ''})`).join(', ')}`);
    }
    return parts.join('\n');
}
window.nexoDropInsight = buildDropInsightTitle;
window.nexoToast = showToast;

const PREY_REGIONS_LIST = ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];
let preyCartelaActive = 1;
const preySelectedByCartela = { 1: new Set(), 2: new Set() };

function parseTargetTs(val) {
    if (val == null || val === '') return 0;
    if (typeof val === 'number') {
        if (!Number.isFinite(val) || val <= 0) return 0;
        return val < 1e12 ? val * 1000 : val;
    }
    const parsed = Date.parse(String(val));
    return Number.isFinite(parsed) ? parsed : 0;
}

function fmtCountdownShort(target) {
    const ts = parseTargetTs(target);
    if (!ts) return '';
    const ms = Math.max(0, ts - Date.now());
    if (ms <= 0) return 'agora';
    return fmtEventCountdown(ms);
}

function calcCubicRefineCost(level) {
    const n = Math.max(0, Math.floor(Number(level || 0)));
    return 500 * (3 * n * n + 3 * n + 1);
}

function calcNetSale(total, currency = 'gold', kind = 'item') {
    const v = Math.max(0, Number(total) || 0);
    if (v <= 0) return 0;
    if (currency === 'orb') {
        const pct = kind === 'pokemon' ? (v <= 500 ? 0.13 : (v <= 5000 ? 0.10 : 0.075)) : 0.15;
        return Math.max(0, v - Math.round(v * pct));
    }
    return Math.floor(v * 0.85);
}

function loadPvpFormations() {
    try {
        const raw = localStorage.getItem(PVP_FORMATIONS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function savePvpFormations(map) {
    try {
        localStorage.setItem(PVP_FORMATIONS_KEY, JSON.stringify(map || {}));
    } catch { /* ignore */ }
}

function csvCell(val) {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    if (/[;"\n,]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

function triggerCsvDownload(filename, csvText) {
    const content = csvText.startsWith('\uFEFF') ? csvText : `\uFEFF${csvText}`;
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildSnapshotCsv(tipo, data, acc) {
    const sep = ';';
    const row = (cols) => cols.map(csvCell).join(sep);
    if (tipo === 'drops') {
        const lines = [row(['Tipo', 'Item', 'Categoria', 'Qtd', 'PorHora', 'Mochila', 'UltimaHora', 'Hunt'])];
        for (const d of (data?.drops?.featured || [])) {
            lines.push(row(['Resumo', d.name, d.category || '', d.qty || 0, d.perHour || 0, d.bagQty ?? '', d.lastTime || '', '']));
        }
        for (const r of (data?.drops?.recent || [])) {
            lines.push(row(['Recente', r.name, r.category || '', r.qty || 1, '', '', r.time || '', r.hunt || '']));
        }
        return lines.join('\r\n');
    }
    if (tipo === 'session') {
        const st = data?.stats || {};
        const t = data?.trainer || {};
        const lines = [
            row(['Conta', 'Nick', 'Nivel', 'Gold', 'Hunt', 'UptimeSeg', 'Abates', 'AbatesMin', 'XP', 'XP_h', 'OuroBruto', 'Gasto', 'LucroLiq', 'Lucro_h', 'Capturas', 'Shinies', 'Bolas', 'Pocoes', 'Revives', 'Mortes']),
            row([acc, t.nick || '', t.level || 0, t.gold || 0, t.huntName || '', st.uptimeSec || 0, st.kills || 0, st.killsPerMin || 0, st.xpGained || 0, st.xpPerHour || 0, st.goldGained || 0, st.spentGold || 0, st.netGold ?? st.goldGained ?? 0, st.netGoldPerHour ?? st.goldPerHour ?? 0, st.captures || 0, st.shiniesCaptured || 0, st.ballsThrown || 0, st.heals || 0, st.revivesUsed || 0, st.playerDeaths || 0]),
        ];
        return lines.join('\r\n');
    }
    if (tipo === 'shinies') {
        const lines = [row(['Origem', 'DataHora', 'Treinador', 'Pokemon', 'Nivel', 'Ovo', 'Hunt', 'SpeciesId'])];
        for (const sh of (data?.ownShinies || [])) {
            lines.push(row(['Conta', sh.ts ? new Date(sh.ts).toISOString() : '', data?.trainer?.nick || '', sh.name || '', sh.level || '', sh.egg ? 'Sim' : 'Nao', sh.hunt || '', sh.speciesId || '']));
        }
        for (const sh of (data?.recentShinies || [])) {
            lines.push(row(['Servidor', sh.ts ? new Date(sh.ts).toISOString() : '', sh.trainer || '', sh.name || '', sh.level || '', sh.egg ? 'Sim' : 'Nao', sh.hunt || '', sh.speciesId || '']));
        }
        return lines.join('\r\n');
    }
    if (tipo === 'market') {
        const lines = [row(['Origem', 'Nome', 'Moeda', 'Preco', 'Piso', 'Liquido', 'Status', 'Hora'])];
        for (const l of (data?.gameIntel?.ownListings?.listings || [])) {
            lines.push(row(['MeuAnuncio', l.name || `#${l.id}`, l.currency || 'gold', l.price || 0, l.floorPrice ?? '', l.currentNet ?? calcNetSale(l.price, l.currency, l.kind), l.undercut ? 'Undercut' : 'OK', '']));
        }
        for (const h of (data?.sniper?.recentHits || [])) {
            lines.push(row(['Sniper', h.itemName || `#${h.itemId || h.speciesId || ''}`, h.currency || 'gold', h.price || 0, '', '', h.status || (h.bought ? 'comprado' : 'oferta'), h.ts ? new Date(h.ts).toISOString() : '']));
        }
        return lines.join('\r\n');
    }
    return '';
}

function huntGuideSourceText(guide) {
    const priority = { xp: 'XP/h', ouro: 'Gold/h', shiny: 'Shiny/h', frag: 'Fragmentos/h', otimizado: 'XP + captura' }[guide?.metric];
    const source = guide?.source === 'hybrid' ? 'Híbrido' : (guide?.source === 'hub' ? 'Cálculo do Hub' : (guide?.source === 'extension' ? 'Extensão' : ''));
    if (!source) return '';
    const region = guide.source !== 'extension' ? '' : guide.appliedRegion ? `região ${guide.appliedRegion}`
        : guide.selectedRegion ? `${guide.selectedRegion} sem hunt elegível, usando todas as regiões` : 'todas as regiões';
    return [source, priority, region].filter(Boolean).join(' · ');
}

function renderHuntRanking(data, account) {
    const acc = $('huntRankAcc');
    const host = $('huntRankingList');
    if (!acc || !host) return;
    const raw = data?.huntGuide?.ranked || data?.gameIntel?.huntRanking || data?.huntGuide?.ranking || [];
    const list = Array.isArray(raw) ? raw.slice(0, 8) : [];
    acc.classList.toggle('hidden', list.length === 0);
    if (!list.length) {
        lastHuntRankSig = '';
        if (host.innerHTML) host.innerHTML = '';
        return;
    }
    const curSlug = data?.trainer?.huntSlug || '';
    const sig = `${account}|${curSlug}|${list.map((r) => `${r.slug}:${r.xpH ?? r.xpPokemonH ?? 0}:${r.goldH ?? r.ouroH ?? 0}:${r.shinyH ?? 0}:${r.fragH ?? 0}:${r.unsafe ? 1 : 0}:${Array.isArray(r.reasons) ? r.reasons.join(',') : ''}`).join(';')}`;
    if (sig === lastHuntRankSig) return;
    lastHuntRankSig = sig;
    const fmtCompactH = (v) => {
        const n = Number(v || 0);
        if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')}M`;
        if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace('.', ',')}k`;
        return fmtNum(Math.round(n));
    };
    setHtml(host, list.map((r, i) => {
        const name = r.name || r.nome || r.slug || `#${i + 1}`;
        const lv = r.level ?? r.nivel;
        const xpH = Number(r.xpH ?? r.xpPokemonH ?? 0);
        const goldH = Number(r.goldH ?? r.ouroH ?? 0);
        const shinyH = Number(r.shinyH ?? 0);
        const fragH = Number(r.fragH ?? 0);
        const fragTxt = fragH > 0 ? ` · Frag/h ${fragH.toFixed(2).replace('.', ',')}` : '';
        const risk = r.unsafe || r.risk === 'high' || r.risco === 'alto';
        const riskBadge = risk
            ? '<span class="hunt-rank-risk">Risco</span>'
            : '<span class="hunt-rank-risk safe">Seguro</span>';
        const reasons = Array.isArray(r.reasons) ? r.reasons : [];
        const tagsHtml = reasons.length > 0
            ? `<div class="hunt-rank-tags">${reasons.map((tag) => {
                const text = String(tag || '');
                const cls = text === 'Medido' ? 'is-measured'
                    : text.startsWith('Bestiário') ? 'is-bestiary'
                        : (text === 'Top Catch' || text === 'Dex') ? 'is-col'
                            : text === '+Frag' ? 'is-frag' : '';
                return `<span class="hunt-rank-tag${cls ? ` ${cls}` : ''}">${escapeHtml(text)}</span>`;
            }).join('')}</div>`
            : '';
        const isCur = curSlug && r.slug === curSlug;
        return `<div class="hunt-rank-row${isCur ? ' is-current' : ''}">` +
            `<div class="hunt-rank-main"><b>#${i + 1} ${escapeHtml(name)}${lv != null ? ` (Nv ${fmtNum(lv)})` : ''}${riskBadge}</b>` +
            `<small>XP/h ${fmtCompactH(xpH)} · Gold/h ${fmtCompactH(goldH)} · Shiny/h ${shinyH.toFixed(2).replace('.', ',')}${fragTxt}</small>${tagsHtml}</div>` +
            `<button type="button" class="btn sm ${isCur ? '' : 'primary'}" data-rank-hunt="${escapeHtml(r.slug)}" ${isCur ? 'disabled' : ''}>${isCur ? 'Atual' : 'Ir'}</button>` +
            `</div>`;
    }).join(''));
}

function renderSessionRollsStrip(data) {
    const strip = $('sessionRollsStrip');
    if (!strip) return;
    const gi = data?.gameIntel || {};
    const sr = gi.sessionRolls || null;
    const hl = gi.sessionHighlights || {};
    const ll = gi.lootLeverage || null;
    const shinies = Number(data?.stats?.shiniesCaptured || 0);
    const exp = sr?.expected || {};
    const parts = [];

    if (shinies > 0) {
        parts.push(`<span class="hl-pill is-gold">Shiny <b>x${fmtNum(shinies)}</b></span>`);
    }
    if (Number(hl.collection || 0) > 0) {
        parts.push(`<span class="hl-pill is-accent">Coleção <b>+${fmtNum(hl.collection)}</b></span>`);
    }
    if (Number(hl.topCatch || 0) > 0) {
        parts.push(`<span class="hl-pill is-accent">Top Catch <b>+${fmtNum(hl.topCatch)}</b></span>`);
    }
    if (Number(hl.bestiaryTiers || 0) > 0) {
        parts.push(`<span class="hl-pill is-amber">Bestiário <b>+${fmtNum(hl.bestiaryTiers)}</b></span>`);
    }
    if (Number(sr?.p5 || 0) > 0) {
        parts.push(`<span class="hl-pill is-gold" title="Capturas avaliadas: ${fmtNum(sr.total || 0)}">P5 <b>x${fmtNum(sr.p5)}</b></span>`);
    }
    if (Number(sr?.p4 || 0) > 0) {
        parts.push(`<span class="hl-pill is-amber" title="Capturas avaliadas: ${fmtNum(sr.total || 0)}">P4 <b>x${fmtNum(sr.p4)}</b></span>`);
    }
    if (Number(sr?.q180 || 0) > 0) {
        parts.push(`<span class="hl-pill is-gold" title="Esperado: ${String(exp.q180 ?? 0).replace('.', ',')}">Q≥1,80 <b>x${fmtNum(sr.q180)}</b></span>`);
    }
    if (Number(sr?.q170 || 0) > 0) {
        parts.push(`<span class="hl-pill is-amber" title="Esperado: ${String(exp.q170 ?? 0).replace('.', ',')}">Q≥1,70 <b>x${fmtNum(sr.q170)}</b></span>`);
    }
    if (Number(sr?.q150 || 0) > 0) {
        parts.push(`<span class="hl-pill is-soft" title="Esperado: ${String(exp.q150 ?? 0).replace('.', ',')}">Q≥1,50 <b>x${fmtNum(sr.q150)}</b></span>`);
    }
    if (ll?.active) {
        parts.push(`<span class="loot-lev-pill" title="${escapeHtml(ll.summary || '')}">Loot Nv 25k+ (${Number(ll.multiplier || 1).toFixed(2).replace('.', ',')}x)</span>`);
    }

    const show = parts.length > 0;
    strip.classList.toggle('hidden', !show);
    if (!show) {
        if (strip.innerHTML) strip.innerHTML = '';
        return;
    }
    setHtml(strip, `<span class="hl-label">Destaques:</span>${parts.join('')}`);
}

let lastTreinoChoices = [];

/** Poder de Ginasio e Guerra dos dois Pokemon escolhidos no Treino, lado a lado. */
function treinoCompareHtml(choices, idA, idB) {
    const a = choices.find((p) => String(p.id) === String(idA));
    const b = choices.find((p) => String(p.id) === String(idB));
    if (!a || !b || String(a.id) === String(b.id)) return '';
    const cell = (va, vb) => {
        if (va == null || vb == null) return '';
        const hi = Math.max(va, vb);
        const lo = Math.min(va, vb);
        const diff = lo > 0 ? Math.round(((hi - lo) / lo) * 100) : 0;
        const tag = diff === 0 ? 'empate' : `+${fmtNum(diff)}% para ${va > vb ? a.name : b.name}`;
        return `${fmtNum(va)} × ${fmtNum(vb)} (${tag})`;
    };
    const gym = cell(a.gym, b.gym);
    const war = cell(a.war, b.war);
    const lvl = a.gymIsPower && b.gymIsPower ? '' : 'Nv ';
    const parts = [];
    if (gym) parts.push(`${lvl}Ginásio: ${gym}`);
    if (war) parts.push(`${lvl}Guerra: ${war}`);
    if (a.bst && b.bst) parts.push(`BST: ${fmtNum(a.bst)} × ${fmtNum(b.bst)}`);
    return parts.length ? parts.map((t) => `<span>${escapeHtml(t)}</span>`).join('') : '';
}

function getTeamChoices(data) {
    const giTeam = Array.isArray(data?.gameIntel?.pvpMeta?.team) ? data.gameIntel.pvpMeta.team : [];
    if (giTeam.length > 0) {
        return giTeam.map((p) => ({
            id: p.id,
            name: p.name || `#${p.id}`,
            level: p.level || 0,
            refino: p.refino || {},
            bst: Number(p.bst) || 0,
            gym: Number(p.powerGym ?? p.arenaLevel) || null,
            war: Number(p.powerWar ?? p.warLevel) || null,
            gymIsPower: p.powerGym != null,
        }));
    }
    const avail = Array.isArray(data?.xpTrainer?.availablePokemons) ? data.xpTrainer.availablePokemons : [];
    return avail
        .filter((p) => p.location === 'equipe')
        .map((p) => ({ id: p.id, name: p.name || `#${p.id}`, level: p.level || 0, refino: {} }));
}

async function runGameAction(action, payload = {}, label = '', acc = activeAccount) {
    const lastLog = () => snapshots[acc]?.logs?.at?.(-1);
    const logSig = (l) => `${l?.id ?? ''}|${l?.time || ''}|${l?.text || ''}`;
    const before = logSig(lastLog());
    const res = await sendAction(action, payload, acc).catch(() => ({ ok: false }));
    if (!res?.ok) {
        // A recusa costuma chegar só como linha do registro ("a conta precisa estar conectada").
        const log = lastLog();
        const refusal = !res?.error && /^(?:warn|error)$/.test(log?.kind) && logSig(log) !== before ? log : null;
        // Mesmo tom e texto do registro: se a linha já virou aviso, o showToast não repete.
        showToast({
            kind: refusal?.kind || 'error',
            title: label || 'Ação falhou',
            text: res?.error || refusal?.text || 'Não foi possível executar agora.',
            account: acc,
        });
    } else if (label) {
        showToast({
            kind: 'ok',
            title: label,
            text: res?.message || 'Comando enviado com sucesso.',
            account: acc,
        });
    }
    return res;
}

const usesGameAutomations = (acc) => snapshots[acc]?.config?.useGameAutomations === true;

const GAME_AUTO_OWNERS = {
    jogo: 'Quem age: o jogo',
    nexo: 'Quem age: o Nexo',
    ambos: 'Quem age: os dois',
    ninguem: 'Quem age: ninguém',
};

const GAME_AUTO_WAIT_MS = 10_000;
const gameAutoWaits = new Map(); // `conta:id` -> { on, mode, sent, until }: clique que a tela ainda está esperando
const gameAutoModes = new Map(); // `conta:id` -> modo escolhido com a automação desligada
const gameAutoItem = (acc, id) => snapshots[acc]?.gameAutomations?.items?.find((item) => item.id === id);

/** O clique vale até o jogo responder: pelo pedido em aberto no motor, pelo estado novo ou pelo prazo. */
function gameAutoWaiting(acc, item) {
    const key = `${acc}:${item.id}`;
    const wait = gameAutoWaits.get(key);
    if (item.control?.pending) {
        if (wait?.until) gameAutoWaits.delete(key);
        return 'sent';
    }
    if (!wait) return '';
    if (!wait.until) return wait.sent ? 'sent' : 'asking';
    const done = item.on === wait.on && (!wait.mode || item.control?.mode === wait.mode);
    if (!done && Date.now() < wait.until) return 'sent';
    gameAutoWaits.delete(key);
    return '';
}

const GAME_AUTO_CONFIRMS = {
    venda: { the: 'a Auto Venda', name: 'Auto Venda', text: 'As capturas que não vão para a Coleção são vendidas ao NPC na hora. Venda não tem volta.', danger: true },
    colecao: { the: 'a Auto Coleção', name: 'Auto Coleção', text: 'Os Pokémon que passam na regra salva no jogo são trancados na Coleção.', danger: false },
    radar: { the: 'o Radar do RMT', name: 'Radar', text: 'O Radar do RMT vai comprar sozinho e gastar Coins ou Diamantes sem perguntar, dentro das buscas e quantidades marcadas no cartão dele no jogo.', danger: true },
    anuncio: { the: 'o Vender no RMT', name: 'Vender no RMT', text: 'O Vender no RMT publica anúncios de verdade, com o preço e a quantidade marcados no cartão dele no jogo. Confira a lista no jogo antes de ligar.', danger: true },
};
/** Um tipo de confirmação que a tela não conhece também pergunta, nunca liga direto. */
const gameAutoConfirmInfo = (kind, name) => (Object.hasOwn(GAME_AUTO_CONFIRMS, kind) ? GAME_AUTO_CONFIRMS[kind]
    : { the: name, name, text: 'Esta automação pede confirmação antes de ligar. Confira o cartão dela no jogo para ver o que ela faz.', danger: true });
const previewGameCollection = (acc) => window.pokeHub
    .previewAutoCollection(acc, snapshots[acc]?.gameIntel?.autoColecaoState?.regra).catch(() => null);

async function confirmGameAutomation({ name: itemName, control: { confirm: kind } }, acc) {
    const { the, name, text, danger } = gameAutoConfirmInfo(kind, itemName);
    const lines = [text];
    if (kind === 'venda' && gameAutoItem(acc, 'autoColecao')?.on === false) {
        lines.push('A Auto Coleção do jogo está desligada nesta conta, então nenhuma captura é separada por ela.');
    } else if (kind === 'colecao') {
        const preview = await previewGameCollection(acc);
        const examples = (preview?.examples || []).map((entry) => `${entry.name} (${entry.criteria.join(' + ')})`).join(', ');
        const count = preview?.count;
        lines.push(
            preview
                ? (count ? `Prévia: ${fmtNum(count)} Pokémon do Depot ${count === 1 ? 'passa' : 'passam'} na regra agora.` : 'Prévia: nenhum Pokémon do Depot passa na regra agora.')
                : 'Não foi possível calcular a prévia agora.',
            examples ? `Exemplos: ${examples}.` : '',
            preview && !preview.catalogLoaded ? 'A lista de espécies ainda não carregou, e a prévia pode estar incompleta.' : '',
        );
    }
    return nexoConfirm({ title: `Ligar ${the} na Conta ${acc}?`, message: lines, confirmLabel: `Ligar ${name}`, danger });
}

/** Um clique, um comando, sempre para a conta em que a lista foi desenhada. */
async function setGameAutomation(acc, id, on, mode = '') {
    const key = `${acc}:${id}`;
    const ready = () => {
        const item = gameAutoItem(acc, id);
        const control = item?.control;
        return control && !control.pending && !control.blocked && (item.on !== on || (mode && control.mode !== mode)) ? item : null;
    };
    const item = ready();
    if (!item || gameAutoWaits.has(key)) return;
    const repaint = () => renderGameAutomations(snapshots[configAccount()]);
    const wait = { on, mode, sent: false, until: 0 };
    gameAutoWaits.set(key, wait);
    repaint();
    try {
        const kind = on && item.on !== true ? item.control.confirm : '';
        // Se o que a automação faz mudou com a pergunta aberta, a resposta não vale para o novo.
        if (kind && (!(await confirmGameAutomation(item, acc)) || ![kind, ''].includes(ready()?.control.confirm))) return;
        wait.sent = true;
        repaint();
        const res = await runGameAction('game-auto-set', { id, on, ...(mode && { mode }), ...(kind && { confirm: true }) }, '', acc);
        if (res?.ok) wait.until = Date.now() + GAME_AUTO_WAIT_MS;
    } finally {
        if (!wait.until) gameAutoWaits.delete(key);
        repaint();
    }
}

function createGameAutoRow({ id, name, vip }) {
    const row = document.createElement('li');
    row.dataset.gameAuto = id;
    const label = document.createElement('span');
    label.textContent = name;
    const tag = document.createElement('small');
    tag.textContent = vip ? 'VIP' : 'Livre';
    const end = document.createElement('span');
    end.className = 'game-auto-end';
    const value = document.createElement('b');
    value.id = `gameAuto-${id}-state`;
    end.append(value);
    row.append(label, tag, end);
    return row;
}

/** Atualiza a linha no lugar, para o foco do teclado não se perder a cada leitura. */
function updateGameAutoRow(row, item, { acc, enabled, vip, waiting }) {
    const { id, name, on, control } = item;
    const noVip = item.vip && vip === false;
    const sent = waiting === 'sent';
    row.className = item.paused ? 'is-paused' : (on ? (noVip ? 'is-blocked' : 'is-on') : '');
    row.classList.toggle('is-waiting', sent);
    setText(row.querySelector('b'), sent ? 'Aguardando o jogo…' : item.paused ? 'Pausada'
        : (on === null ? 'Veja no jogo' : (on ? (noVip ? 'Ligada, sem VIP' : 'Ligada') : 'Desligada')));

    row.querySelectorAll('.game-auto-owner, .game-auto-note').forEach((line) => line.remove());
    const describedBy = [`gameAuto-${id}-state`];
    const addLine = (cls, text, key) => {
        if (!text) return;
        const line = document.createElement('span');
        line.className = cls;
        line.textContent = text;
        if (key) {
            line.id = `gameAuto-${id}-${key}`;
            describedBy.push(line.id);
        }
        row.append(line);
    };
    if (!enabled) {
        row.classList.toggle('is-both', item.owner === 'ambos');
        addLine('game-auto-owner', GAME_AUTO_OWNERS[item.owner]);
    }
    addLine('game-auto-note game-auto-paused', item.paused, 'paused');
    addLine('game-auto-note game-auto-why', control?.blocked, 'why');
    addLine('game-auto-note', item.note, 'note');

    let button = row.querySelector('[role="switch"]');
    if (!control) {
        button?.remove();
        row.querySelector('.game-auto-mode')?.remove();
        return;
    }
    const locked = String(Boolean(waiting || control.blocked));
    if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'game-auto-switch';
        button.setAttribute('role', 'switch');
        button.setAttribute('aria-label', `${name} no jogo`);
        row.querySelector('.game-auto-end').append(button);
    }
    // aria-disabled no lugar de disabled: o botão travado continua com o foco e com o motivo lido em voz alta.
    button.setAttribute('aria-checked', String(on === true));
    button.setAttribute('aria-disabled', locked);
    button.setAttribute('aria-describedby', describedBy.join(' '));
    if (!control.modes?.length) return;
    let select = row.querySelector('.game-auto-mode');
    if (!select) {
        select = document.createElement('select');
        select.className = 'game-auto-mode';
        select.setAttribute('aria-label', `Modo da ${name} no jogo`);
        select.append(...control.modes.map((mode) => new Option(mode.name, mode.id)));
        row.querySelector('.game-auto-end').before(select);
    }
    const mode = (on && control.mode) || gameAutoModes.get(`${acc}:${id}`) || control.modes[0].id;
    if (select.value !== mode) select.value = mode;
    select.setAttribute('aria-disabled', locked);
}

/** O estado é sempre o do jogo: o clique manda o pedido e a linha só muda quando o jogo confirma. */
function renderGameAutomations(data) {
    const list = $('gameAutosList');
    const details = $('gameAutosDetails');
    const status = $('gameAutosStatus');
    if (!list || !details || !status) return;
    const info = data?.gameAutomations || {};
    const box = $('cUseGameAutomations');
    if (box && !box.disabled) box.checked = info.enabled === true;
    const items = Array.isArray(info.items) ? info.items : [];
    const enabled = info.enabled === true;
    // Com as do jogo em uso, elas só valem com ele aberto. Fora disso, o Modo Eco também informa o estado.
    const ready = items.length > 0 && (!enabled || info.open !== false)
        && (info.ready ?? items.some((item) => item.on !== null));
    const on = items.filter((item) => item.on === true && !item.paused).length;
    const paused = items.filter((item) => item.paused).length;
    const pausedText = paused ? `, ${paused} ${paused === 1 ? 'pausada' : 'pausadas'}` : '';
    let text = '';
    if (info.enabled) {
        if (!ready) text = 'Abra o jogo desta conta para as automações funcionarem e aparecerem aqui.';
        else {
            const vip = info.vip === false
                ? 'Conta sem VIP ativo: só as 4 livres funcionam.'
                : (info.vip ? 'VIP ativo.' : '');
            text = `${on} de ${items.length} ligadas${pausedText}. ${vip} Ligue ou desligue na lista.`.replace('  ', ' ');
        }
    }
    status.hidden = !text;
    setText(status, text);
    status.classList.toggle('hint-warn', Boolean(info.enabled && ready && info.vip === false));
    $('btnGameAutosOpen').hidden = !info.enabled || webviews.has(configAccount());
    $('btnGameApplyOpen').hidden = !gameApplyItems().length;
    details.hidden = !ready;
    // Aberta quando só o jogo age, recolhida fora disso. Depois, vale o que a pessoa deixar.
    if (details.dataset.fixed !== String(enabled)) {
        details.dataset.fixed = String(enabled);
        details.classList.toggle('is-fixed', enabled);
        details.open = enabled;
    }
    $('gameAutosHint').hidden = enabled;
    $('gameAutosNoButton').hidden = items.every((item) => item.control);
    setText($('gameAutosCount'), ready ? `${on} de ${items.length} ligadas no jogo${pausedText}` : '');
    const acc = configAccount();
    list.dataset.acc = String(acc);
    const shown = ready ? items : [];
    const ids = shown.map((item) => item.id).join(',');
    if (list.dataset.ids !== ids) {
        list.dataset.ids = ids;
        list.replaceChildren(...shown.map(createGameAutoRow));
    }
    shown.forEach((item, index) => {
        const row = list.children[index];
        const view = { acc, enabled, vip: info.vip, waiting: gameAutoWaiting(acc, item) };
        const sig = JSON.stringify([item, view]);
        if (row.dataset.sig === sig) return;
        row.dataset.sig = sig;
        updateGameAutoRow(row, item, view);
    });
}

function onGameAutoSwitch(ev) {
    const button = ev.target.closest('[role="switch"]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    const row = button.closest('li');
    const acc = Number($('gameAutosList').dataset.acc);
    // A conta acabou de ser trocada e a lista ainda é a da anterior: melhor pedir outro clique.
    if (acc !== Number(configAccount())) return renderGameAutomations(snapshots[configAccount()]);
    const on = button.getAttribute('aria-checked') !== 'true';
    void setGameAutomation(acc, row.dataset.gameAuto, on, on ? row.querySelector('.game-auto-mode')?.value : '');
}

function onGameAutoMode(ev) {
    const select = ev.target.closest('.game-auto-mode');
    if (!select) return;
    const { gameAuto: id } = select.closest('li').dataset;
    const acc = Number($('gameAutosList').dataset.acc);
    const { value } = select;
    const item = gameAutoItem(acc, id);
    if (item?.on !== true) {
        gameAutoModes.set(`${acc}:${id}`, value);
        return;
    }
    if (item.control?.mode) select.value = item.control.mode;
    if (acc === Number(configAccount()) && select.getAttribute('aria-disabled') !== 'true') void setGameAutomation(acc, id, true, value);
}

// Boss e Torre dependem do momento de cada conta: só na lista, uma conta por vez.
const GAME_AUTO_ONE_BY_ONE = new Set(['boss', 'torre']);
const GAME_APPLY_GAP_MS = 1500;
let gameApplyRun = null; // { stopped, busy, rows: Map(conta -> { state, error, before, at, seen }) }

function gameApplyItems() {
    const found = new Map();
    for (const acc of ACCOUNTS) {
        for (const item of snapshots[acc]?.gameAutomations?.items || []) {
            if (item.control && !GAME_AUTO_ONE_BY_ONE.has(item.id) && !found.has(item.id)) found.set(item.id, item);
        }
    }
    return [...found.values()];
}

function gameApplyBlocked(acc) {
    const snap = snapshots[acc];
    const info = snap?.gameAutomations;
    if (!snap || ['disconnected', 'connecting', 'error'].includes(snap.status)) return 'Conta desconectada';
    if (!info?.items?.length || info.ready === false) return 'Ainda sem o estado do jogo';
    if (info.enabled && info.open === false) return 'Abra o jogo desta conta';
    return info.apply?.running ? 'Aplicando outra mudança agora' : '';
}

/** O andamento é o que o motor informa. O resultado de um pedido anterior não vale como resposta deste. */
function gameApplyProgress(acc, row) {
    if (row.state !== 'sent') {
        return { queued: 'Na fila', sending: 'Enviando…', same: 'Já estava assim' }[row.state] || row.error;
    }
    const apply = snapshots[acc]?.gameAutomations?.apply;
    if (!row.seen && (apply?.running || JSON.stringify(apply ?? null) !== row.before || Date.now() - row.at > GAME_AUTO_WAIT_MS)) row.seen = true;
    if (!row.seen) return 'Aguardando o jogo…';
    if (!apply) return 'Terminou. Confira na lista de cada conta.';
    if (apply.running) return `Aplicando: ${apply.done} de ${apply.total}`;
    return apply.failed?.length ? `O jogo não confirmou: ${apply.failed.join(', ')}` : 'Pronto';
}

function renderGameApply() {
    const dialog = $('gameApplyDialog');
    if (!dialog?.open) return;
    const busy = gameApplyRun?.busy === true;
    for (const box of $('gameApplyAccounts').querySelectorAll('input')) {
        const acc = Number(box.value);
        const row = gameApplyRun?.rows.get(acc);
        const blocked = gameApplyBlocked(acc);
        box.disabled = busy || Boolean(blocked);
        if (blocked && !busy) box.checked = false;
        const state = box.closest('label').querySelector('small');
        setText(state, row ? gameApplyProgress(acc, row) : blocked);
        state.classList.toggle('is-warn', Boolean(row && (row.state === 'error' || (row.seen && snapshots[acc]?.gameAutomations?.apply?.failed?.length))));
    }
    for (const line of $('gameApplyItems').children) {
        const [action, mode] = line.querySelectorAll('select');
        action.disabled = busy;
        if (mode) {
            mode.disabled = busy;
            mode.hidden = action.value !== 'on';
        }
    }
    $('btnGameApplySend').disabled = busy || !$('gameApplyAccounts').querySelector('input:checked')
        || ![...$('gameApplyItems').querySelectorAll('.game-apply-action')].some((select) => select.value);
}

function openGameApply() {
    const dialog = $('gameApplyDialog');
    if (!dialog || dialog.open) return;
    gameApplyRun = null;
    $('gameApplyAccounts').replaceChildren(...ACCOUNTS.map((acc) => {
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = String(acc);
        const name = document.createElement('span');
        name.textContent = `Conta ${acc} · ${accountNick(acc)}`;
        label.append(box, name, document.createElement('small'));
        return label;
    }));
    $('gameApplyItems').replaceChildren(...gameApplyItems().map(({ id, name, control }) => {
        const line = document.createElement('div');
        line.dataset.gameApply = id;
        const label = document.createElement('label');
        label.htmlFor = `gameApply-${id}`;
        label.textContent = name;
        const action = document.createElement('select');
        action.id = label.htmlFor;
        action.className = 'game-apply-action';
        action.append(new Option('Não mexer', ''), new Option('Ligar', 'on'), new Option('Desligar', 'off'));
        line.append(label, action);
        if (control.modes?.length) {
            const mode = document.createElement('select');
            mode.setAttribute('aria-label', `Modo da ${name} no jogo`);
            mode.append(...control.modes.map((entry) => new Option(entry.name, entry.id)));
            line.append(mode);
        }
        return line;
    }));
    setText($('gameApplyStatus'), '');
    dialog.showModal();
    renderGameApply();
}

/** Só o que muda na conta. Desligar vem antes, e a venda é a última a ligar, para a Coleção já valer. */
function gameApplyChanges(acc, wanted) {
    const order = (change) => (change.on ? (gameAutoItem(acc, change.id)?.control?.confirm === 'venda' ? 2 : 1) : 0);
    return wanted.filter(({ id, on, mode }) => {
        const item = gameAutoItem(acc, id);
        return !item || item.on !== on || Boolean(mode && item.control?.mode !== mode);
    }).sort((a, b) => order(a) - order(b));
}

const gameApplyConfirmKey = (acc, { id, on }) => {
    const item = gameAutoItem(acc, id);
    return on && item?.on !== true && item?.control?.confirm ? `${acc}:${id}:${item.control.confirm}` : '';
};

/** Uma pergunta só para tudo o que pede confirmação, dizendo em que contas. */
async function confirmGameApply(plan) {
    const groups = new Map(); // id -> { kind, name, accs }
    const confirmed = new Set();
    for (const [acc, changes] of plan) {
        for (const change of changes) {
            const key = gameApplyConfirmKey(acc, change);
            if (!key) continue;
            const { name, control } = gameAutoItem(acc, change.id);
            confirmed.add(key);
            if (!groups.has(change.id)) groups.set(change.id, { kind: control.confirm, name, accs: [] });
            groups.get(change.id).accs.push(acc);
        }
    }
    if (!groups.size) return { ok: true, confirmed };
    const names = (accs) => accs.map((acc) => `Conta ${acc} (${accountNick(acc)})`).join(', ');
    const message = [];
    let danger = false;
    for (const { kind, name, accs } of groups.values()) {
        const info = gameAutoConfirmInfo(kind, name);
        danger ||= info.danger;
        message.push(`${name}: ${names(accs)}`, info.text);
        if (kind === 'venda') {
            const unprotected = accs.filter((acc) => {
                const planned = plan.get(acc).find((change) => change.id === 'autoColecao');
                return (planned ? planned.on : gameAutoItem(acc, 'autoColecao')?.on) === false;
            });
            if (unprotected.length) message.push(`Sem Auto Coleção no jogo, nenhuma captura é separada por ela: ${names(unprotected)}`);
        } else if (kind === 'colecao') {
            message.push(...await Promise.all(accs.map(async (acc) => {
                const preview = await previewGameCollection(acc);
                return preview ? `Conta ${acc}, Pokémon do Depot que passam na regra agora: ${fmtNum(preview.count)}${preview.catalogLoaded ? '' : ' (lista de espécies ainda incompleta)'}`
                    : `Conta ${acc}: não foi possível calcular a prévia agora`;
            })));
        }
    }
    const [first] = groups.values();
    const what = groups.size === 1 ? gameAutoConfirmInfo(first.kind, first.name).name : 'estas automações';
    const ok = await nexoConfirm({
        title: groups.size === 1 ? `Ligar ${what} nestas contas?` : 'Ligar estas automações nas contas marcadas?',
        message,
        confirmLabel: `Ligar ${what}`,
        danger,
    });
    return { ok, confirmed };
}

async function sendGameApply(ev) {
    ev.preventDefault();
    if (gameApplyRun?.busy) return;
    const accounts = [...$('gameApplyAccounts').querySelectorAll('input:checked:not(:disabled)')].map((box) => Number(box.value));
    const wanted = [...$('gameApplyItems').children].flatMap((line) => {
        const [action, mode] = line.querySelectorAll('select');
        if (!action.value) return [];
        const on = action.value === 'on';
        return [{ id: line.dataset.gameApply, on, ...(on && mode && { mode: mode.value }) }];
    });
    if (!accounts.length || !wanted.length) return;
    const plan = new Map(accounts.map((acc) => [acc, gameApplyChanges(acc, wanted)]));
    const run = { stopped: false, busy: true, rows: new Map() };
    gameApplyRun = run;
    $('btnGameApplyClose').focus(); // o botão Aplicar trava durante o envio e perderia o foco
    renderGameApply();
    try {
        const { ok, confirmed } = await confirmGameApply(plan);
        if (!ok || run.stopped) return;
        for (const [acc, changes] of plan) run.rows.set(acc, { state: changes.length ? 'queued' : 'same' });
        setText($('gameApplyStatus'), 'Enviando, uma conta por vez…');
        renderGameApply();
        let first = true;
        for (const [acc, changes] of plan) {
            if (!changes.length) continue;
            if (!first) await new Promise((resolve) => { setTimeout(resolve, GAME_APPLY_GAP_MS); });
            if (run.stopped) return;
            first = false;
            const row = run.rows.get(acc);
            const blocked = gameApplyBlocked(acc);
            if (blocked) {
                Object.assign(row, { state: 'error', error: blocked });
                renderGameApply();
                continue;
            }
            Object.assign(row, { state: 'sending', before: JSON.stringify(snapshots[acc]?.gameAutomations?.apply ?? null) });
            renderGameApply();
            // Só vai como confirmado o que a pergunta citou. Se algo mudou depois dela, quem recusa é o motor.
            const asked = changes.map((change) => gameApplyConfirmKey(acc, change)).filter(Boolean);
            const confirm = asked.length > 0 && asked.every((key) => confirmed.has(key));
            const res = await runGameAction('game-auto-apply', { changes, ...(confirm && { confirm }) }, '', acc);
            Object.assign(row, res?.ok ? { state: 'sent', at: Date.now() } : { state: 'error', error: res?.error || 'Não foi possível executar agora.' });
            renderGameApply();
        }
        setText($('gameApplyStatus'), 'Pedidos enviados. O andamento aparece em cada conta.');
    } finally {
        run.busy = false;
        renderGameApply();
    }
}

function syncNativeHealKeep() {
    const on = $('cNativeHeal').checked;
    for (const id of ['cKeepAutoPotion', 'cKeepAutoRevive', 'cKeepAutoReturn']) $(id).disabled = !on;
}

const NATIVE_HEAL_OFF = {
    pocao: { key: 'keepAutoPotion', text: 'Você desligou a Poção no jogo. O Nexo não religa.' },
    revive: { key: 'keepAutoRevive', text: 'Você desligou o Revive no jogo. O Nexo não religa.' },
    voltarHunt: { key: 'keepAutoReturn', text: 'Você desligou o Voltar à hunt no jogo. O Nexo não religa.' },
    ordemPocoes: { text: 'Você mudou a ordem das poções no jogo. O Nexo não mexe nela.' },
};

/** O que a pessoa mudou no jogo e o Nexo respeita, com o botão para devolver. */
function renderNativeHeal(data, acc) {
    const list = $('nativeHealOff');
    if (!list) return;
    const cfg = data?.config || {};
    const active = cfg.ensureNativeAutoHeal !== false && cfg.useGameAutomations !== true;
    const items = active && Array.isArray(data?.nativeHeal?.items) ? data.nativeHeal.items : [];
    // Item que a própria pessoa desmarcou aqui já não é do Nexo: não há o que devolver.
    const ids = items.filter((item) => item?.off === true && Object.hasOwn(NATIVE_HEAL_OFF, item.id) && cfg[NATIVE_HEAL_OFF[item.id].key] !== false)
        .map((item) => item.id);
    list.hidden = !ids.length;
    const sig = `${acc}|${ids.join(',')}`;
    if (list.dataset.sig === sig) return;
    list.dataset.sig = sig;
    list.replaceChildren(...ids.map((id) => {
        const row = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = NATIVE_HEAL_OFF[id].text;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn sm';
        button.dataset.nativeHealResume = id;
        button.textContent = 'Deixar com o Nexo';
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await runGameAction('native-heal-resume', { id }, '', acc);
            } finally {
                button.disabled = false;
            }
        });
        row.append(text, button);
        return row;
    }));
}

function renderAutomationWait(data) {
    const waits = data?.automationWait || {};
    const restock = data?.restockActivity;
    const restockText = waits.restock || (restock?.requests?.length
        ? `Último pedido: ${restock.requests.map(({ name, qty }) => `${name} ×${fmtNum(qty)}`).join(' · ')}`
        : 'Com saldo limitado, a reposição prioriza poções, revives e bolas, nessa ordem.');
    setText($('restockActivity'), restockText);
    const captureWait = $('captureWait');
    if (captureWait) {
        captureWait.hidden = !waits.capture;
        setText(captureWait, waits.capture || '');
    }
    if ($('btnRestockNow')) $('btnRestockNow').title = restockText;
}

function renderTopIntelBar(data) {
    const gi = data?.gameIntel || {};
    const bf = gi.blackFriday;
    const bfBanner = $('blackFridayBanner');
    if (bfBanner) {
        let bfDismissedVal = '';
        try { bfDismissedVal = localStorage.getItem(DISMISSED_BF_KEY) || ''; } catch { bfDismissedVal = ''; }
        const bfKey = String(bf?.endsAt || 'active');
        const active = Boolean(bf?.active) && bfDismissedVal !== bfKey;
        bfBanner.classList.toggle('hidden', !active);
        if (active) {
            setText($('blackFridayPct'), `${bf.pct || 50}% OFF`);
            setText($('blackFridayText'), 'Black Friday ativa no servidor');
            const left = fmtCountdownShort(bf.endsAt);
            setText($('blackFridayTimer'), left ? `Termina em ${left}` : '');
        }
    }

    const seasEl = $('seasonalBadge');
    const dz = gi.diaSazonal;
    let shownAny = false;
    if (seasEl) {
        const hasDz = Boolean(dz && dz.tipo);
        seasEl.classList.toggle('hidden', !hasDz);
        if (hasDz) {
            shownAny = true;
            const left = fmtCountdownShort(dz.endsAt);
            const multTxt = dz.activeMult && Number.isFinite(Number(dz.activeMult)) && Number(dz.activeMult) !== 1
                ? ` · ${Number(dz.activeMult)}x`
                : ' · 2x / ÷4';
            setText(seasEl, `Dia ${dz.tipo}${multTxt}${left ? ` (${left})` : ''}`);
            seasEl.classList.toggle('is-buff', Boolean(dz.activeHasBuff));
            seasEl.title = `Dia Sazonal: ${dz.tipo}${dz.activeHasBuff ? ' (buff ativo para sua hunt)' : ''}${left ? ` | até 18h BRT (${left})` : ''}`;
        }
    }

    const capEl = $('capBadge');
    const cap = gi.cap;
    if (capEl) {
        const hasCap = Boolean(cap && (cap.depot != null || cap.colecao != null));
        capEl.classList.toggle('hidden', !hasCap);
        if (hasCap) {
            shownAny = true;
            const dObj = cap.depot && typeof cap.depot === 'object' ? cap.depot : null;
            const cObj = cap.colecao && typeof cap.colecao === 'object' ? cap.colecao : null;
            const dCount = Number(dObj ? dObj.count : cap.depot) || 0;
            const dMax = Number(dObj?.cap ?? dObj?.max ?? cap.max) || 5000;
            const cCount = Number(cObj ? cObj.count : cap.colecao) || 0;
            const cMax = Number(cObj?.cap ?? cObj?.max ?? cap.max) || 5000;
            const dPct = Math.round(Number(dObj?.pct ?? cap.depotPct ?? (dCount / dMax) * 100) || 0);
            const cPct = Math.round(Number(cObj?.pct ?? cap.colecaoPct ?? (cCount / Math.max(1, cMax)) * 100) || 0);
            const warn = Boolean(cap.anyWarn || dObj?.warn || cObj?.warn || dPct >= 90 || cPct >= 90);
            const danger = Boolean(cap.anyDanger || dObj?.danger || cObj?.danger || dPct >= 95 || cPct >= 95);
            setText(capEl, `Depot ${fmtNum(dCount)}/${fmtNum(dMax)} · Coleção ${fmtNum(cCount)}/${fmtNum(cMax)}`);
            capEl.classList.toggle('is-warn', warn && !danger);
            capEl.classList.toggle('is-danger', danger);
            capEl.title = `Espaço ocupado: Depot ${dPct}% · Coleção ${cPct}%. Com o Depot cheio, a captura para.`;
        }
    }

    const healthEl = $('serverHealthBadge');
    const sh = gi.serverHealth;
    if (healthEl) {
        const isOff = Boolean(sh && sh.ok === false);
        healthEl.classList.toggle('hidden', !isOff && !sh?.reconnectAt);
        if (sh?.reconnectAt) {
            shownAny = true;
            setText(healthEl, `Reconexão em ${fmtCountdownShort(sh.reconnectAt) || 'instantes'}`);
            healthEl.title = sh.reconnectReason || 'Tentando reconectar';
        } else if (isOff) {
            shownAny = true;
            setText(healthEl, 'Servidor offline');
            healthEl.title = [sh.note || 'Falha em /saude', sh.checkedAt ? `Checado às ${new Date(sh.checkedAt).toLocaleTimeString('pt-BR')}` : ''].filter(Boolean).join(' · ');
        }
    }

    const alertsHost = $('probAlertsHost');
    const rawAlerts = Array.isArray(gi.probAlerts) ? gi.probAlerts : [];
    const activeAlertIds = new Set(rawAlerts.map((a) => String(a.id)));
    let alertsChanged = false;
    for (const k of [...dismissedAlerts]) {
        if (k.startsWith(`${activeAccount}:`) && !activeAlertIds.has(k.slice(`${activeAccount}:`.length))) {
            dismissedAlerts.delete(k);
            alertsChanged = true;
        }
    }
    if (alertsChanged) saveDismissedAlerts();
    const halted = rawAlerts.find(alert => alert.id === 'pvp-monitor-halt');
    const notice = $('pvpMonitorNotice');
    if (notice) {
        notice.hidden = !halted;
        setText(notice, halted ? [halted.title, halted.detail].filter(Boolean).join(' · ') : '');
    }
    const probAlerts = rawAlerts.filter((a) => !dismissedAlerts.has(`${activeAccount}:${a.id}`));
    if (alertsHost) {
        alertsHost.classList.toggle('hidden', probAlerts.length === 0);
        if (probAlerts.length > 0) {
            shownAny = true;
            const html = probAlerts.map((a) => {
                const lvl = (a.level === 'warn' || a.level === 'danger') ? 'warn' : (a.level === 'good' ? 'good' : 'info');
                const idSlug = String(a.id || '').replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
                const actBtn = a.id === 'depot-cap' || a.actionLabel
                    ? `<button type="button" class="pill-act" data-alert-act="${escapeHtml(a.id)}">${escapeHtml(a.actionLabel || 'Limpar Depot')}</button>`
                    : '';
                return `<span class="intel-pill prob-${lvl} alert-${escapeHtml(idSlug)}" title="${escapeHtml(a.detail || a.title)}">` +
                    `<span>${escapeHtml(a.title)}</span>${actBtn}` +
                    `<button type="button" class="pill-x" data-dismiss-alert="${escapeHtml(a.id)}" aria-label="Fechar aviso" title="Fechar aviso">×</button>` +
                    `</span>`;
            }).join('');
            setHtml(alertsHost, html);
        } else {
            setHtml(alertsHost, '');
        }
    }

    $('accIntelBar')?.classList.toggle('hidden', !shownAny);

    const claimBtn = $('btnClaimAll');
    const cp = gi.claimPending;
    if (claimBtn) {
        const count = Number(cp?.count || 0);
        const isOnline = data?.status === 'connected' || data?.status === 'bridge';
        claimBtn.disabled = !isOnline && count === 0;
        claimBtn.classList.toggle('claim-ready', count > 0);
        setText(claimBtn, count > 0 ? `Resgatar tudo (${count})` : 'Resgatar tudo');
        if (cp) {
            const items = [];
            if (cp.pass) items.push(`Passe: ${cp.pass}`);
            if (cp.sacrifice) items.push(`Sacrifício: ${cp.sacrifice}`);
            if (cp.affiliate) items.push(`Afiliado: ${cp.affiliate}`);
            claimBtn.title = items.length ? `Pendente: ${items.join(' · ')}` : 'Resgatar passe, sacrifício e recompensas pendentes';
        }
    }
}

function renderActivePokemonIntel(data) {
    const asm = data?.gameIntel?.activeStatsMeta;
    const statsRow = $('activeStatsRow');
    if (statsRow) {
        const showRow = Boolean(asm);
        statsRow.classList.toggle('hidden', !showRow);
        if (showRow) {
            const badges = $('activeStatBadges');
            if (badges) {
                if (asm) {
                    const potVal = Number(asm.potencia);
                    const multNum = Number(asm.potenciaMult);
                    const potBonusPct = Number.isFinite(multNum) && multNum > 1 ? Math.round((multNum - 1) * 100) : 0;
                    const potTxt = Number.isFinite(potVal) && potVal > 0 ? `Potência ${potVal}${potBonusPct > 0 ? ` (+${potBonusPct}%)` : ''}` : '';
                    const cdrTxt = asm.speedCdrPct != null && Number.isFinite(Number(asm.speedCdrPct))
                        ? `Recarga -${String(asm.speedCdrPct).replace('.', ',')}% (máx. ${String(asm.maxSpeedCdrPct || 7).replace('.', ',')}%)`
                        : '';
                    let refTotal = 0;
                    let hasRefInfo = false;
                    if (asm.refino != null) {
                        let rObj = asm.refino;
                        if (typeof rObj === 'string') {
                            try { rObj = JSON.parse(rObj); } catch { rObj = null; }
                        }
                        if (rObj && typeof rObj === 'object') {
                            hasRefInfo = true;
                            refTotal = ['hp', 'atk', 'def', 'spAtk', 'spDef'].reduce((s, k) => s + Math.max(0, Math.floor(Number(rObj[k]) || 0)), 0);
                        } else if (typeof asm.refino === 'number' && Number.isFinite(asm.refino)) {
                            hasRefInfo = true;
                            refTotal = Math.max(0, Math.floor(asm.refino));
                        }
                    }
                    const refTxt = hasRefInfo && refTotal > 0 ? `Refino +${refTotal}` : '';
                    const tmTxt = [asm.tmElemental ? 'Z-Move' : '', asm.tmFisico ? 'Físico' : ''].filter(Boolean).join(' · ');
                    const html = [
                        potTxt ? `<span class="stat-badge pot" title="Potência do Pokémon ativo, de 1 a 5">${escapeHtml(potTxt)}</span>` : '',
                        cdrTxt ? `<span class="stat-badge cdr" title="Quanto a Speed encurta a espera entre os golpes. Speed base ${asm.baseSpeed ?? '?'} + IV ${asm.ivSpeed ?? '?'}">${escapeHtml(cdrTxt)}</span>` : '',
                        refTxt ? `<span class="stat-badge">${escapeHtml(refTxt)}</span>` : '',
                        tmTxt ? `<span class="stat-badge tm" title="TMs equipados">${escapeHtml(tmTxt)}</span>` : '',
                    ].filter(Boolean).join('');
                    setHtml(badges, html);
                } else {
                    setHtml(badges, '');
                }
            }
        }
    }
}

function renderHuntIntelControls(data, acc) {
    const gi = data?.gameIntel || {};
    const asm = gi.activeStatsMeta;
    const team = getTeamChoices(data);
    const teamSel = $('quickTeamSelect');
    if (teamSel && (teamSel.dataset.account !== String(acc) || document.activeElement !== teamSel)) {
        teamSel.dataset.account = String(acc);
        const sig = `${acc}|${team.map((p) => `${p.id}:${p.name}:${p.level}`).join(';')}`;
        if (teamSel.dataset.sig !== sig) {
            teamSel.dataset.sig = sig;
            teamSel.replaceChildren(
                ...(team.length
                    ? team.map((p) => new Option(`${p.name} (Nv ${p.level})`, String(p.id)))
                    : [new Option('Sem equipe', '')])
            );
        }
        // O Pokémon em batalha pode não estar na lista da equipe ainda: a caixa pede a escolha em vez de ficar vazia.
        const curId = String(asm?.id ?? data?.activePokemon?.id ?? '');
        const listed = team.some((p) => String(p.id) === curId);
        const blank = teamSel.querySelector('option[data-pick]');
        if (listed || !team.length) blank?.remove();
        else if (!blank) {
            const pick = new Option('Escolher da equipe', '');
            pick.dataset.pick = '';
            teamSel.prepend(pick);
        }
        if (team.length && teamSel.value !== (listed ? curId : '')) teamSel.value = listed ? curId : '';
        teamSel.disabled = team.length === 0;
    }
    const zBtn = $('btnQuickZMove');
    if (zBtn) {
        const activeId = asm?.id ?? data?.activePokemon?.id ?? '';
        const isFisico = Boolean(asm?.tmFisico && !asm?.tmElemental);
        zBtn.disabled = !activeId;
        zBtn.dataset.pokeId = String(activeId);
        zBtn.dataset.fisico = isFisico ? '1' : '0';
        setText($('quickZMoveState'), isFisico ? 'Físico' : 'Especial');
        setText(zBtn, isFisico ? 'Usar dano Especial' : 'Usar dano Físico');
    }

    const pity = gi.pityShiny;
    const egg = gi.eggStep;
    const out = gi.outlandTier;
    const best = gi.bestiary;
    const hasIntel = Boolean(pity || egg || out || (best?.species?.length > 0));
    $('huntIntelBox')?.classList.toggle('hidden', !hasIntel);

    const pityBox = $('pityShinyBox');
    if (pityBox) {
        pityBox.classList.toggle('hidden', !pity);
        if (pity) {
            const pend = Number(pity.pendentes || 0);
            const hasResumo = pity.bolas != null && pity.maxBolas != null;
            const left = pity.expiraEm ? fmtCountdownShort(pity.expiraEm) : '';
            let mainTxt = 'Inativo';
            let subTxt = '+50 Beast Balls/h comprada sem Shiny';
            if (pity.garantido) {
                mainTxt = `Garantia ativa (${pity.bolas}/${pity.maxBolas})`;
                subTxt = '+50 Beast Balls/h comprada sem Shiny';
            } else if (pity.ativo || Number(pity.bolas) > 0) {
                mainTxt = hasResumo
                    ? `${fmtNum(pity.bolas)} / ${fmtNum(pity.maxBolas)} bolas (${pity.pct ?? 0}%)`
                    : `${pend}h pendente${pend > 1 ? 's' : ''}`;
                subTxt = `${left ? `Fecha hora em ${left} · ` : ''}+50 Beast Balls/h comprada sem Shiny`;
            } else if (pend > 0) {
                mainTxt = `${pend}h pendente${pend > 1 ? 's' : ''}`;
                subTxt = '+50 Beast Balls/h comprada sem Shiny';
            }
            if (pity.notice?.message) subTxt = `${pity.notice.message} · ${subTxt}`;
            const html = `<span class="intel-mini-lbl">Garantia Lure (Pity Shiny)</span>` +
                `<b>${escapeHtml(mainTxt)}</b>` +
                `<small>${escapeHtml(subTxt)}</small>`;
            setHtml(pityBox, html);
        }
    }

    const eggBox = $('eggStepBox');
    if (eggBox) {
        eggBox.classList.toggle('hidden', !egg);
        if (egg) {
            const frags = Number(egg.fragments || 0);
            const delta = Number(egg.deltaLevel || 0);
            const warnNear = delta > 0 && delta <= 500 ? `<span class="egg-near">Faltam ${fmtNum(delta)} nv p/ Degrau ${egg.nextStep}</span>` : '';
            const btnHtml = frags >= 10
                ? `<button type="button" class="btn sm primary" data-intel-act="craft-shiny-egg">Fabricar Ovo Shiny (${frags}/10)</button>`
                : `<small>Fragmentos: ${frags}/10</small>`;
            const rawChance = egg.chance;
            const chanceNum = Number(rawChance);
            const chanceTxt = typeof rawChance === 'number' && Number.isFinite(chanceNum)
                ? `${(chanceNum <= 1 ? chanceNum * 100 : chanceNum).toFixed(2).replace('.', ',')}%`
                : (rawChance ? String(rawChance) : '0%');
            const html = `<span class="intel-mini-lbl">Degrau Ovo Shiny</span>` +
                `<b>Degrau ${egg.step || 0}/${egg.maxSteps || 32} (${escapeHtml(chanceTxt)})</b>` +
                `${warnNear}${btnHtml}`;
            setHtml(eggBox, html);
        }
    }

    const outBox = $('outlandTierBox');
    if (outBox) {
        outBox.classList.toggle('hidden', !out);
        if (out) {
            const sel = $('outlandTierSel');
            const tiers = Array.isArray(out.tiers) && out.tiers.length > 0
                ? out.tiers
                : Array.from({ length: 40 }, (_, i) => ({ tier: i + 1, label: `Tier ${i + 1}` }));
            const sig = tiers.map((t) => `${t.tier ?? t}:${t.label || ''}`).join(';');
            if (sel && sel.dataset.sig !== sig) {
                sel.dataset.sig = sig;
                sel.replaceChildren(...tiers.map((t) => {
                    const val = typeof t === 'object' ? (t.tier ?? t.id ?? t.value) : t;
                    const lbl = typeof t === 'object' ? (t.label || `Tier ${val}`) : `Tier ${t}`;
                    return new Option(lbl, String(val));
                }));
            }
            if (sel && document.activeElement !== sel && out.current != null) {
                sel.value = String(out.current);
            }
            const sugObj = out.suggested && typeof out.suggested === 'object' ? out.suggested : null;
            const sugLabel = sugObj
                ? (sugObj.label || `Tier ${sugObj.tier}`)
                : (out.suggested != null ? `Tier ${out.suggested}` : '');
            const sugMult = sugObj?.mult ?? out.mult;
            const hint = sugLabel
                ? `Ideal: ${sugLabel}${sugMult ? ` (${sugMult}x)` : ''}`
                : (out.label || '');
            setText($('outlandTierHint'), hint);
        }
    }

    const bestBox = $('bestiaryBox');
    if (bestBox) {
        const list = Array.isArray(best?.species) ? best.species : [];
        bestBox.classList.toggle('hidden', list.length === 0);
        if (list.length > 0) {
            const rows = list.slice(0, 6).map((sp) => {
                const kills = Number(sp.kills || 0);
                const nextTarget = Number(sp.next?.abates ?? sp.nextTarget ?? 0);
                const tierVal = sp.tier ?? sp.step ?? 0;
                const nextPctVal = sp.next?.bp != null
                    ? (Number(sp.next.bp) / 100)
                    : Number(sp.nextPct ?? sp.bonusPct ?? 0);
                const pct = Number.isFinite(Number(sp.pct))
                    ? Math.min(100, Math.max(0, Math.round(Number(sp.pct))))
                    : (nextTarget > 0 ? Math.min(100, Math.round((kills / nextTarget) * 100)) : 100);
                const etaMinNum = sp.etaMin != null && Number.isFinite(Number(sp.etaMin)) ? Math.round(Number(sp.etaMin)) : null;
                const etaTxt = etaMinNum != null && etaMinNum > 0 ? ` · ~${fmtNum(etaMinNum)}m` : '';
                const spLabel = sp.name || sp.key || (sp.speciesId ? `#${sp.speciesId}` : '?');
                const capTxt = Number(sp.killsPerCapture) > 0 ? ` · ~${fmtNum(sp.killsPerCapture)} abates/captura` : '';
                return `<div class="bestiary-row">` +
                    `<div class="bestiary-head"><span><b>${escapeHtml(spLabel)}</b> (degrau ${tierVal})</span>` +
                    `<small>${fmtNum(kills)}${nextTarget > 0 ? ` / ${fmtNum(nextTarget)}` : ''} · +${nextPctVal}%${etaTxt}${capTxt}</small></div>` +
                    `<div class="bestiary-bar"><span style="width:${pct}%"></span></div></div>`;
            }).join('');
            const totalBadge = best.nextPctTotal != null && Number.isFinite(Number(best.nextPctTotal))
                ? `<span class="hint-text">Próximo ganho total: +${best.nextPctTotal}%</span>`
                : '';
            const huntList = list.filter((sp) => sp.inHunt);
            const huntDone = huntList.filter((sp) => sp.next == null && Number(sp.tier) > 0).length;
            const huntBadge = huntList.length > 0
                ? `<span class="hint-text">${fmtNum(huntDone)}/${fmtNum(huntList.length)} completos no mapa</span>`
                : '';
            setHtml(bestBox, `<div class="bestiary-title"><b>Bestiário da Hunt</b>${huntBadge}${totalBadge}</div>${rows}`);
        }
    }

    renderXpGoalBox(data, acc);
    renderIncubatorBox(data);
}

const xpGoalTargetByAcc = {};
const WISHLIST_KEY = 'nexo.shinyWishlist';
let lastDemandRadar = null;
let lastItemMarket = null;

function readWishlist() {
    try {
        const parsed = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
}

function saveWishlist(list) {
    try { localStorage.setItem(WISHLIST_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

function xpNeedRangeClient(level, targetLevel, xpData) {
    const start = Math.max(1, Math.floor(Number(level) || 1));
    const end = Math.max(start, Math.floor(Number(targetLevel) || start));
    if (end <= start) return 0;
    const refNext = Number(xpData?.max || 0);
    const k = (refNext > 0 && start >= 10) ? Math.min(200, Math.max(20, refNext / (start * start))) : 61.24;
    const xpAt = (lv) => (lv === start && refNext > 0) ? refNext : Math.max(100, Math.round(k * lv * lv));
    const cur = Math.max(0, Math.min(xpAt(start), Number(xpData?.cur || 0)));
    let total = Math.max(0, xpAt(start) - cur);
    for (let lv = start + 1; lv < end; lv++) total += xpAt(lv);
    return Math.round(total);
}

function formatEtaClient(etaHours) {
    if (!Number.isFinite(etaHours) || etaHours <= 0) return '-';
    const mins = Math.round(etaHours * 60);
    if (mins < 60) return `${Math.max(1, mins)} min`;
    const h = Math.floor(mins / 60);
    const remM = mins % 60;
    if (h < 24) return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
    const d = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}

function renderXpGoalBox(data, acc = configAccount()) {
    const box = $('xpGoalBox');
    const pillsEl = $('xpGoalPills');
    if (!box || !pillsEl) return;
    const pk = data?.activePokemon;
    const meta = data?.gameIntel?.activeStatsMeta || {};
    const xpPerHour = Number(data?.stats?.xpPerHour || 0);
    const trainerLevel = Number(data?.trainer?.level || 0);
    if (!pk || !(pk.level > 0)) {
        box.classList.add('hidden');
        return;
    }
    box.classList.remove('hidden');
    const xpd = activePokemonXp(acc, pk);
    const items = [];
    const nextNeed = xpNeedRangeClient(pk.level, pk.level + 1, xpd);
    items.push({ lbl: `Próx. (Nv ${fmtNum(pk.level + 1)})`, val: xpPerHour > 0 ? formatEtaClient(nextNeed / xpPerHour) : `${fmtNum(nextNeed)} XP` });
    const capLv = (!pk.starter && !meta.starter && trainerLevel > 0) ? trainerLevel + 5 : 0;
    if (capLv > pk.level) {
        const capNeed = xpNeedRangeClient(pk.level, capLv, xpd);
        items.push({ lbl: `Teto Nv ${fmtNum(capLv)}`, val: xpPerHour > 0 ? formatEtaClient(capNeed / xpPerHour) : `${fmtNum(capNeed)} XP` });
    }
    const evLv = Number(meta.evolveLevel || pk.evolveLevel || 0);
    if (evLv > pk.level) {
        const evNeed = xpNeedRangeClient(pk.level, evLv, xpd);
        const evName = meta.evolveToName || pk.evolveToName;
        items.push({ lbl: evName ? `Evoluir ${evName} (Nv ${evLv})` : `Evolução (Nv ${evLv})`, val: xpPerHour > 0 ? formatEtaClient(evNeed / xpPerHour) : `${fmtNum(evNeed)} XP` });
    }
    const customTarget = Number(xpGoalTargetByAcc[acc] || 0);
    if (customTarget > pk.level) {
        const cNeed = xpNeedRangeClient(pk.level, customTarget, xpd);
        items.push({ lbl: `Meta Nv ${fmtNum(customTarget)}`, val: xpPerHour > 0 ? formatEtaClient(cNeed / xpPerHour) : `${fmtNum(cNeed)} XP` });
    }
    const input = $('xpGoalTargetInput');
    if (input && document.activeElement !== input) {
        input.value = customTarget > 0 ? String(customTarget) : '';
    }
    setHtml(pillsEl, items.map((it) => `<span class="xp-goal-pill"><span>${escapeHtml(it.lbl)}</span><b>${escapeHtml(it.val)}</b></span>`).join(''));
}

function renderIncubatorBox(data) {
    const box = $('incubatorBox');
    if (!box) return;
    const gi = data?.gameIntel || {};
    const inc = gi.incubator || gi.chocadeira || null;
    const items = data?.inventory?.items || {};
    const bagEggs = inc?.eggsInBag || {
        shiny: Math.max(0, Math.floor(Number(items[70094] || 0))),
        p4: Math.max(0, Math.floor(Number(items[70093] || 0))),
        p3: Math.max(0, Math.floor(Number(items[70092] || 0))),
        p2: Math.max(0, Math.floor(Number(items[70091] || 0))),
    };
    const totalBag = (bagEggs.shiny || 0) + (bagEggs.p4 || 0) + (bagEggs.p3 || 0) + (bagEggs.p2 || 0);
    const isOnline = data?.status === 'connected' || data?.status === 'bridge';
    const show = Boolean(inc || totalBag > 0 || isOnline);
    box.classList.toggle('hidden', !show);
    if (!show) return;

    const totalSlots = Number(inc?.totalSlots || 1);
    const usedSlots = Number(inc?.usedSlots || 0);
    const freeSlots = Number(inc?.freeSlots ?? Math.max(0, totalSlots - usedSlots));
    const readyCount = Number(inc?.readyCount || 0);
    const slots = Array.isArray(inc?.slots) && inc.slots.length > 0
        ? inc.slots
        : Array.from({ length: totalSlots }, (_, i) => ({ slot: i, occupied: false, ready: false }));

    const eggLabel = (ovo) => {
        const s = String(ovo || '');
        if (/70094|shiny/i.test(s)) return 'Ovo Shiny';
        if (/70093|p4/i.test(s)) return 'Ovo P4';
        if (/70092|p3/i.test(s)) return 'Ovo P3';
        if (/70091|p2/i.test(s)) return 'Ovo P2';
        return s ? `Ovo ${s}` : 'Chocando';
    };

    const slotsHtml = slots.map((sl) => {
        if (!sl.occupied) {
            return `<div class="inc-slot free"><span>Slot ${Number(sl.slot) + 1}</span><span>Livre</span></div>`;
        }
        const rem = sl.ready
            ? 'Pronto!'
            : (sl.finishesAt ? fmtCountdownShort(sl.finishesAt) : (sl.remainingMs > 0 ? fmtEventCountdown(sl.remainingMs) : 'Chocando'));
        return `<div class="inc-slot${sl.ready ? ' ready' : ''}"><span>Slot ${Number(sl.slot) + 1}: <b>${escapeHtml(eggLabel(sl.ovo))}</b></span><span>${escapeHtml(rem)}</span></div>`;
    }).join('');

    const readyBadge = readyCount > 0 ? `<span class="inc-ready-badge">${readyCount} pronto${readyCount > 1 ? 's' : ''}!</span>` : '';
    const html = `
      <div class="inc-head">
        <span class="inc-title"><b>Chocadeira</b> <small>Slots: ${usedSlots}/${totalSlots} (${freeSlots} livre${freeSlots === 1 ? '' : 's'})</small>${readyBadge}</span>
        <button type="button" class="btn sm primary" id="btnIncubatorRun" data-intel-act="incubator-run" ${totalBag === 0 && readyCount === 0 ? 'disabled' : ''}>Chocar agora</button>
      </div>
      <div class="inc-slots">${slotsHtml}</div>
      <div class="inc-foot">
        <span>Ovos na mochila: <b>Shiny ${fmtNum(bagEggs.shiny || 0)}</b> · P4 ${fmtNum(bagEggs.p4 || 0)} · P3 ${fmtNum(bagEggs.p3 || 0)} · P2 ${fmtNum(bagEggs.p2 || 0)}</span>
      </div>`;
    setHtml(box, html);
}

function renderEvolutionDexReady(data) {
    const box = $('evolutionDexBox');
    if (!box) return;
    const list = Array.isArray(data?.gameIntel?.evolutionDexReady) ? data.gameIntel.evolutionDexReady : [];
    box.classList.toggle('hidden', list.length === 0);
    if (!list.length) {
        setHtml(box, '');
        return;
    }
    const readyCount = list.filter((ev) => ev.ready !== false).length;
    const pendingCount = list.length - readyCount;
    const statusParts = [];
    if (readyCount > 0) statusParts.push(`${readyCount} pronta${readyCount > 1 ? 's' : ''}`);
    if (pendingCount > 0) statusParts.push(`${pendingCount} pendente${pendingCount > 1 ? 's' : ''}`);
    const headCls = readyCount === 0 ? 'evo-dex-head is-pending' : 'evo-dex-head';
    const html = `<div class="${headCls}"><b>Pokédex por Evolução (${statusParts.join(' · ')})</b></div>` +
        list.slice(0, 8).map((ev) => (
            `<div class="evo-dex-row">` +
            `<div class="evo-dex-info">` +
            `<div class="evo-dex-pair">${ev.shiny ? '<span class="evo-shiny-star" title="Shiny">★</span>' : ''}<b>${escapeHtml(ev.fromName)}</b> <span class="evo-dex-arrow">-&gt;</span> <b>${escapeHtml(ev.toName)}</b></div>` +
            `<small>Nv ${fmtNum(ev.currentLevel)}/${fmtNum(ev.requiredLevel)}${ev.stoneNeeded ? ` · ${escapeHtml(ev.stoneNeeded)}` : ''}</small>` +
            `</div>` +
            `<button type="button" class="btn sm primary" data-evo-poke="${escapeHtml(ev.pokemonId)}" data-evo-alvo="${escapeHtml(ev.alvoId)}" ${ev.ready === false ? 'disabled' : ''}>Evoluir</button>` +
            `</div>`
        )).join('');
    setHtml(box, html);
}

function renderEventsMetaCard(data) {
    const gi = data?.gameIntel || {};
    const events = gi.upcomingEvents || {};
    const bossRot = gi.bossRotation || {};
    const safari = gi.safari || {};
    const gyms = gi.gyms || {};
    const pvp = gi.pvpMeta || {};

    // Agenda
    const agPane = $('intelAgendaPane');
    if (agPane && !agPane.contains(document.activeElement)) {
        const r = events.raid || {};
        const sw = events.showdown || {};
        const cp = events.camp || {};
        const rEnrolled = Boolean(r.enrolled ?? r.inscrito);
        const rDay = r.dayLabel || (r.hourBrt != null ? `Hoje ${r.hourBrt}h BRT` : 'Segunda 16h');
        const rTarget = r.closesAt ?? r.startsAt;
        const rCd = rTarget ? fmtCountdownShort(rTarget) : '';
        const raidDetail = gi.raidDetail || {};
        const raidPins = data?.config?.raidPinnedIds || [];
        const raidChoices = new Map([...getTeamChoices(data), ...(data?.xpTrainer?.availablePokemons || [])].map((pk) => [String(pk.id), pk]));
        const pinChoices = [...raidChoices.values()].filter((pk) => !raidPins.includes(Number(pk.id)));
        const teamDeadline = fmtCountdownShort(raidDetail.teamDeadline);
        const raidFichas = r.fichas ?? raidDetail.fichas ?? null;
        const rTokenTxt = raidFichas != null ? ` · ${fmtNum(raidFichas)} ficha${Number(raidFichas) === 1 ? '' : 's'}` : ((r.hasToken ?? raidDetail.hasToken) ? ' · Token OK' : '');

        const swEnrolled = Boolean(sw.enrolled ?? sw.inscrito);
        const swDay = sw.dayLabel || (sw.hourBrt != null ? `Hoje ${sw.hourBrt}h BRT` : 'Quarta 20h');
        const swTarget = sw.closesAt ?? sw.startsAt;
        const swCd = swTarget ? fmtCountdownShort(swTarget) : '';

        const cpEnrolled = Boolean(cp.enrolled ?? cp.inscrito);

        const raidTeamObj = raidDetail.suggestedTeam || events.raidTeam || gi.raidTeam || null;
        const raidMembers = Array.isArray(raidTeamObj?.members) ? raidTeamObj.members : [];
        const raidTeamHtml = `
          <div class="raid-team-box">
            <div class="intel-pane-sub">
              <span><b>Equipe sugerida Raid</b>${raidFichas != null ? ` (${fmtNum(raidFichas)} fichas)` : ''}</span>
              <button type="button" class="btn sm teal" data-intel-act="raid-team-auto">Enviar equipe Raid</button>
            </div>
            <div class="hint-text">${raidDetail.confirmedIds?.length ? 'Equipe confirmada pelo jogo' : 'Equipe ainda sem confirmação'}${teamDeadline ? ` · janela fecha em ${teamDeadline}` : ''}</div>
            <div class="hint-text">${raidMembers.length
                ? raidMembers.map((m) => `${escapeHtml(m.name)} (Nv ${fmtNum(m.level)}${m.isMega ? ' Mega' : ''} · ${fmtNum(m.score)} pontos do Hub)`).join(' · ')
                : 'Conecte para calcular a melhor equipe PvE para Raid.'}</div>
            <div class="util-btn-row">
              ${raidPins.map((id) => `<button type="button" class="btn sm" data-raid-pin-remove="${id}">Desafixar ${escapeHtml(raidChoices.get(String(id))?.name || `#${id}`)}</button>`).join('')}
              ${pinChoices.length && raidPins.length < 5 ? `<select id="raidPinSelect" aria-label="Pokémon para fixar na Raid">${pinChoices.map((pk) => `<option value="${escapeHtml(pk.id)}">${escapeHtml(pk.name)}</option>`).join('')}</select><button type="button" class="btn sm" data-intel-act="raid-pin">Fixar na Raid</button>` : ''}
            </div>
          </div>`;

        const gr = gi.guildRaid || null;
        const grPct = gr ? Math.min(100, Math.round(Number(gr.damageRatio || 0) * 100)) : 0;
        const grBoostLeft = gr?.boostAte ? fmtCountdownShort(gr.boostAte) : '';
        const guildHtml = `
          <div class="guild-raid-box">
            <div class="intel-pane-sub">
              <span><b>Raid da Reserva da Guilda</b>${gr?.hasGuild ? ` (+${Number(gr.bonusPct || 0).toFixed(2).replace('.', ',')}% / +${gr.maxBonusPct || 5}%)` : ''}</span>
              <button type="button" class="btn sm" data-intel-act="guild-boss-raid">Atualizar</button>
            </div>
            ${gr?.hasGuild
                ? `<div class="guild-bar"><div class="guild-bar-fill" style="width:${grPct}%"></div></div>
                   <div class="hint-text">Dano equipe: <b>${fmtNum(gr.teamDamage || 0)}</b> / ${fmtNum(gr.reserveMaxHp || 0)} HP (${gr.fighters || 0} lutadores)</div>
                   <div class="hint-text">Boost Guilda (+10% 7d): <b>${gr.boostActive ? `Ativo (${grBoostLeft || 'ativo'})` : 'Inativo'}</b> · Diamantes: <b>${fmtNum(gr.diamondsCurrent || 0)}/${fmtNum(gr.diamondsGoal || 500)}</b> (${Number(gr.diamondsPct || 0).toFixed(0)}%)</div>`
                : '<div class="hint-text">Sem dados da guilda no momento. Clique em Atualizar se estiver em guilda.</div>'}
          </div>`;

        const agHtml = `
          <div class="intel-event-list">
            <div class="intel-event-row">
              <div>
                <b>Raid (${escapeHtml(rDay)})</b>
                <small>${rEnrolled ? 'Inscrito ✓' : 'Não inscrito'}${rTokenTxt}${rCd ? ` · ${r.closesAt ? 'fecha' : 'em'} ${rCd}` : ''}</small>
              </div>
              <button type="button" class="btn sm ${rEnrolled ? '' : 'primary'}" data-intel-act="raid-enroll" ${rEnrolled ? 'disabled' : ''}>${rEnrolled ? 'Inscrito' : 'Inscrever'}</button>
            </div>
            <div class="intel-event-row">
              <div>
                <b>Showdown (${escapeHtml(swDay)})</b>
                <small>${swEnrolled ? 'Inscrito ✓' : (sw.unlocked === false ? 'Bloqueado' : 'Disponível')}${swCd ? ` · ${sw.closesAt ? 'fecha' : 'em'} ${swCd}` : ''}</small>
              </div>
              <button type="button" class="btn sm ${swEnrolled ? '' : 'primary'}" data-intel-act="showdown-enroll" ${swEnrolled || sw.unlocked === false ? 'disabled' : ''}>${swEnrolled ? 'Inscrito' : 'Inscrever'}</button>
            </div>
            <div class="intel-event-row">
              <div>
                <b>Campeonatos</b>
                <small>${escapeHtml(cp.nextLabel || 'Sem data informada')}${cpEnrolled ? ' · Inscrito ✓' : ''}</small>
              </div>
              <button type="button" class="btn sm ${cpEnrolled ? '' : 'primary'}" data-intel-act="camp-enroll" ${cpEnrolled ? 'disabled' : ''}>${cpEnrolled ? 'Inscrito' : 'Inscrever'}</button>
            </div>
          </div>${raidTeamHtml}${guildHtml}`;
        setHtml(agPane, agHtml);
    }

    // Bosses Lendários (rotação 3 dias)
    const bsPane = $('intelBossesPane');
    if (bsPane) {
        const regions = Array.isArray(bossRot.regions) ? bossRot.regions : [];
        const headTxt = `Rotação: ${escapeHtml(bossRot.dayKey || '-')}${bossRot.nextAt ? ` · próxima em ${fmtCountdownShort(bossRot.nextAt)}` : ''}`;
        const fmtPct = (v) => `${(Number(v || 0) * 100).toFixed(1).replace('.', ',')}%`;
        const regHtml = regions.length
            ? regions.map((reg, idx) => {
                const bosses = Array.isArray(reg.bosses) ? reg.bosses : [];
                const regName = reg.nome || reg.regiao || reg.region || '?';
                const regKey = String(reg.region || reg.regiao || regName).toLowerCase();
                const maxMult = Number.isFinite(Number(reg.chancesMaxMult))
                    ? Number(reg.chancesMaxMult)
                    : (Number.isFinite(Number(reg.index)) ? Number(reg.index) + 1 : idx + 1);
                const chObj = reg.chances && typeof reg.chances === 'object' ? reg.chances : null;
                const chProbTxt = chObj
                    ? `TM ${fmtPct(chObj.tm)} · Mega ${fmtPct(chObj.mega)} · Tickets ${fmtPct(chObj.tickets)}`
                    : '';
                const prizeTxt = reg.prize?.label || reg.prize?.tipo || (typeof reg.prize === 'string' ? reg.prize : '-');

                if (bosses.length === 0) {
                    const bKey = reg.key || regKey;
                    return `<div class="boss-reg-card${reg.unlocked === false ? ' locked' : ''}">` +
                        `<div class="boss-reg-head"><b>${escapeHtml(String(regName).toUpperCase())}</b>` +
                        `<small>${reg.nivelMin ? `Nv ${fmtNum(reg.nivelMin)} · ` : ''}Prêmio: ${escapeHtml(String(prizeTxt).toUpperCase())} · até ${fmtNum(maxMult)}x</small></div>` +
                        `<div class="boss-row">` +
                        `<div class="boss-info"><b>Boss ${escapeHtml(String(regName))}</b><span class="boss-prize">${escapeHtml(chProbTxt || `Par ${chObj?.par ?? reg.par ?? 1}`)}</span></div>` +
                        `<div class="boss-acts">` +
                        `<button type="button" class="btn sm primary" data-boss-enter="${escapeHtml(bKey)}" ${reg.unlocked === false ? 'disabled' : ''}>Entrar</button>` +
                        `<button type="button" class="btn sm" data-boss-leave="1">Sair</button>` +
                        `<label class="pill-chk"><input type="checkbox" data-boss-auto="${escapeHtml(bKey)}" ${reg.auto ? 'checked' : ''} /> Auto</label>` +
                        `</div></div></div>`;
                }
                const bRows = bosses.map((b) => (
                    `<div class="boss-row">` +
                    `<div class="boss-info"><b>${escapeHtml(b.nome || b.key)}</b><span class="boss-prize">${escapeHtml(b.premio || prizeTxt)}${chProbTxt ? ` · ${escapeHtml(chProbTxt)}` : ''}</span></div>` +
                    `<div class="boss-acts">` +
                    `<button type="button" class="btn sm primary" data-boss-enter="${escapeHtml(b.key || regKey)}" ${reg.unlocked === false ? 'disabled' : ''}>Entrar</button>` +
                    `<button type="button" class="btn sm" data-boss-leave="1">Sair</button>` +
                    `<label class="pill-chk"><input type="checkbox" data-boss-auto="${escapeHtml(b.key || regKey)}" ${b.auto ? 'checked' : ''} /> Auto</label>` +
                    `</div></div>`
                )).join('');
                return `<div class="boss-reg-card${reg.unlocked === false ? ' locked' : ''}">` +
                    `<div class="boss-reg-head"><b>${escapeHtml(String(regName).toUpperCase())}</b>` +
                    `<small>Nv ${fmtNum(reg.nivelMin || 0)} · Par ${escapeHtml(chObj?.par ?? reg.par ?? '-')} · até ${fmtNum(maxMult)}x</small></div>` +
                    `${bRows}</div>`;
            }).join('')
            : '<div class="hint-text">Conecte a conta para carregar os bosses de hoje.</div>';
        setHtml(bsPane, `<div class="intel-pane-sub">${headTxt}</div><div class="hint-text">Seleção pelo Hub: ${bossRot.hubEnabled ? 'ligada' : 'desligada'} · Auto-Boss no jogo: ${escapeHtml(bossRot.activeKey || 'inativo')}</div>${regHtml}`);
    }

    // Safari & Místico
    const sfPane = $('intelSafariPane');
    if (sfPane) {
        const batchObj = safari.optimalBatch && typeof safari.optimalBatch === 'object' ? safari.optimalBatch : null;
        const batch = Number(batchObj ? batchObj.ticketsToUse : safari.optimalBatch) || 6;
        const tickets = Number(safari.tickets || 0);
        const sfActive = fmtCountdownShort(safari.activeUntil);
        const multVal = Number(safari.multShiny || 3.04);
        const multTxt = (Number.isFinite(multVal) ? multVal : 3.04).toFixed(2).replace('.', ',');
        const bonusAddedMin = safari.bonusAddedMin ?? (batchObj?.bonusTickets != null ? batchObj.bonusTickets * 30 : 30);
        const totalDurMin = safari.totalDurationMin ?? (batchObj?.totalSlots != null ? batchObj.totalSlots * 30 : (safari.bonusMin || 210));
        const sfHtml = `
          <div class="safari-grid">
            <div class="safari-card">
              <b>Safari</b>
              <div class="hint-text">Tickets: <b>${fmtNum(tickets)}</b> · Lote ótimo: <b>${fmtNum(batch)}</b> (múltiplo de 6)</div>
              <div class="hint-text">Bônus grátis: <b>+${fmtNum(bonusAddedMin)}m</b> (${fmtNum(totalDurMin)}m total) · Shiny: <b>${multTxt}x</b>${sfActive ? ` · ativo (${sfActive})` : ''}</div>
              <div class="util-btn-row u-mt-6">
                <button type="button" class="btn sm primary" data-safari-enter="${batch}" ${tickets < 6 ? 'disabled' : ''}>Entrar Safari (${batch})</button>
              </div>
            </div>
            <div class="safari-card">
              <b>Místico</b>
              <div class="hint-text">Entrada rápida para farm especial e eventos do Místico.</div>
              <div class="util-btn-row u-mt-6">
                <button type="button" class="btn sm teal" data-intel-act="mistico-enter">Entrar no Místico</button>
              </div>
            </div>
          </div>`;
        setHtml(sfPane, sfHtml);
    }

    // Ginásios
    const gyPane = $('intelGymsPane');
    if (gyPane) {
        const podiums = Array.isArray(gyms.podiums) ? gyms.podiums : [];
        const cdLeft = fmtCountdownShort(gyms.nextCooldownAt);
        const cdBadge = gyms.cooldownReady
            ? '<span class="gym-cd-badge ready">Pronto!</span>'
            : (cdLeft ? `<span class="gym-cd-badge">Cooldown 24h: ${escapeHtml(cdLeft)}</span>` : '');
        const recHtml = gyms.recommendedSummary
            ? `<div class="gym-rec-box">
                <div class="intel-pane-sub">
                  <span>${escapeHtml(gyms.recommendedSummary)}</span>
                  ${gyms.recommendedType ? `<button type="button" class="btn sm primary" data-gym-challenge="${escapeHtml(gyms.recommendedType)}" ${gyms.cooldownReady === false ? 'disabled' : ''}>Desafiar ${escapeHtml(gyms.recommendedType)}</button>` : ''}
                </div>
              </div>`
            : '';
        const podHtml = podiums.length
            ? podiums.map((p) => (
                `<div class="gym-row">` +
                `<span><b>${escapeHtml(p.tipo || '?')}</b> · ${fmtNum(p.lugar ?? p.pos ?? 1)}º lugar${p.pct != null ? ` (+${fmtNum(p.pct)}%)` : ''}</span>` +
                `<button type="button" class="btn sm" data-gym-challenge="${escapeHtml(p.tipo || '')}">Desafiar</button>` +
                `</div>`
            )).join('')
            : '<div class="hint-text">Nenhum pódio ativo no momento.</div>';
        const gyHtml = `
          <div class="intel-pane-sub">
            <span>Buff ativo: <b>+${fmtNum(gyms.activeBuffPct || 0)}%</b> ${cdBadge}</span>
            <button type="button" class="btn sm" data-intel-act="gym-info">Atualizar</button>
          </div>
          ${recHtml}
          ${podHtml}
          <div class="util-act-row u-mt-6">
            <select id="gymChallengeTypeSel" aria-label="Tipo do ginásio para desafiar">
              ${['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy']
                .map((t) => `<option value="${t}"${gyms.recommendedType && String(gyms.recommendedType).toLowerCase() === t ? ' selected' : ''}>Ginásio: ${t}</option>`).join('')}
            </select>
            <button type="button" class="btn sm primary" id="btnGymChallengeSel">Desafiar</button>
          </div>`;
        setHtml(gyPane, gyHtml);
    }

    // PvP Meta (29/11/2026) + Montar Time PvP + Formações + Simulador Treino
    const pvpPane = $('intelPvpPane');
    if (pvpPane && !pvpPane.contains(document.activeElement)) {
        const team = Array.isArray(pvp.team) ? pvp.team : [];
        const gBoostLeft = fmtCountdownShort(pvp.guildBoostUntil);
        const sinceDate = pvp.passivesSince
            ? (typeof pvp.passivesSince === 'number'
                ? new Date(pvp.passivesSince).toLocaleDateString('pt-BR')
                : String(pvp.passivesSince))
            : '';
        const head = `<div class="intel-pane-sub">
          <span>Passivas: <b>${pvp.passivesActive ? 'Ativas' : 'Inativas'}</b>${sinceDate ? ` (${escapeHtml(sinceDate)})` : ''} · Guilda: <b>+${fmtNum(pvp.guildBoostPct || 0)}%</b>${gBoostLeft ? ` (${gBoostLeft})` : ''}</span>
          <button type="button" class="btn sm primary" data-intel-act="pvp-save-formation" ${team.length === 0 ? 'disabled' : ''}>Salvar formação</button>
        </div>`;

        const ri = pvp.rankIntel || null;
        let rankBadgesHtml = '';
        if (ri) {
            const decTxt = ri.decayActive
                ? 'Decaimento 24h: Ativo!'
                : (ri.decayRemainingMs != null ? `Decaimento 24h: ${fmtEventCountdown(ri.decayRemainingMs)}`
                    : (ri.pr > 0 && ri.pr < 1500 ? 'Decaimento 24h: só acima de 1500 PR' : 'Decaimento 24h: Sem dados'));
            const prTxt = String(ri.prWindowLabel || '+-25').replace('+-', '±');
            const pvpMo = pvp.monthly || null;
            let monthlyTxt = '';
            if (pvpMo) {
                if (pvpMo.vaga && pvpMo.premio > 0) {
                    monthlyTxt = `PvP Mensal: vaga ${fmtNum(pvpMo.vaga)} · ${fmtNum(pvpMo.premio)} gemas`;
                    if (pvpMo.faixaAcima) monthlyTxt += ` · até a vaga ${fmtNum(pvpMo.faixaAcima.ate)}: ${fmtNum(pvpMo.faixaAcima.premio)} gemas`;
                } else if (pvpMo.faltamPartidas > 0) {
                    monthlyTxt = `PvP Mensal: faltam ${fmtNum(pvpMo.faltamPartidas)} partidas válidas`;
                } else if (pvpMo.pontos > 0 && pvpMo.premiados > 0) {
                    monthlyTxt = `PvP Mensal: fora das ${fmtNum(pvpMo.premiados)} vagas premiadas`;
                }
            }
            rankBadgesHtml = `<div class="pvp-rank-badges">` +
                `<span class="pvp-rank-badge${ri.decayWarning ? ' warn' : ''}">${escapeHtml(decTxt)}</span>` +
                `<span class="pvp-rank-badge${ri.tierShieldActive ? ' ok' : ''}">Escudo de Tier: ${ri.tierShieldActive ? `Ativo (${fmtNum(ri.escudo)})` : 'Inativo'}</span>` +
                `<span class="pvp-rank-badge">Janela PR: ${escapeHtml(prTxt)}</span>` +
                (monthlyTxt ? `<span class="pvp-rank-badge${pvpMo.premio > 0 ? ' ok' : ''}">${escapeHtml(monthlyTxt)}</span>` : '') +
                `</div>`;
        }

        const rows = team.length
            ? team.map((m) => {
                const passiveName = typeof m.passive === 'object' ? m.passive?.nome : m.passive;
                const passiveOn = Boolean(passiveName);
                const gymStat = m.powerGym != null ? `Ginásio: <b>${fmtNum(m.powerGym)}</b>` : `Nv Ginásio: <b>${fmtNum(m.arenaLevel ?? m.level ?? 0)}</b>`;
                const warStat = m.powerWar != null ? `Guerra: <b>${fmtNum(m.powerWar)}</b>` : `Nv Guerra: <b>${fmtNum(m.warLevel ?? m.level ?? 0)}</b>`;
                return `<div class="pvp-row">` +
                    `<div class="pvp-row-top"><b>${escapeHtml(m.name)}</b> <small>Nv ${fmtNum(m.level)}${m.bst ? ` · BST ${fmtNum(m.bst)}` : ''}</small>` +
                    `${passiveOn ? `<span class="pvp-passive-badge">${escapeHtml(passiveName)}</span>` : ''}</div>` +
                    `<div class="pvp-row-sub">${gymStat} · ${warStat}` +
                    `${m.tmElemental ? ' · Z-Move' : ''}${m.tmFisico ? ' · Físico' : ''}</div>` +
                    `</div>`;
            }).join('')
            : '<div class="hint-text">Conecte a conta para analisar a equipe no meta PvP.</div>';

        const savedAll = loadPvpFormations();
        const savedAcc = savedAll[String(activeAccount)] || {};
        const curSlotInfo = savedAcc[String(pvpSelectedSlot)] || null;
        const slotOptions = [1, 2, 3, 4, 5].map((s) => {
            const info = savedAcc[String(s)];
            const label = info?.label ? `Slot ${s}: ${info.label}` : `Slot ${s} (vazio)`;
            return `<option value="${s}"${Number(pvpSelectedSlot) === s ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        }).join('');
        const modeOptions = [
            ['padrao', 'Modo: Padrão'],
            ['ginasio', 'Modo: Ginásio ^0,45'],
            ['guerra', 'Modo: Guerra ^0,20'],
        ].map(([val, lbl]) => `<option value="${val}"${pvpSelectedMode === val ? ' selected' : ''}>${lbl}</option>`).join('');
        const formBoxHtml = `
          <div class="pvp-formations-box">
            <b>Gerenciador das 5 Formações PvP</b>
            <div class="pvp-form-row">
              <select id="pvpModeSel" aria-label="Modo da formação PvP">${modeOptions}</select>
              <button type="button" class="btn sm teal" data-intel-act="pvp-apply-mode">Aplicar Modo</button>
            </div>
            <div class="pvp-form-row">
              <select id="pvpSlotSel" aria-label="Slot de formação PvP">${slotOptions}</select>
              <button type="button" class="btn sm" data-intel-act="pvp-save-slot" ${team.length === 0 ? 'disabled' : ''}>Salvar no Slot</button>
              <button type="button" class="btn sm primary" data-intel-act="pvp-load-slot" ${curSlotInfo ? '' : 'disabled'}>Carregar Slot</button>
            </div>
          </div>`;

        const allChoices = getTeamChoices(data);
        lastTreinoChoices = allChoices;
        const choiceIds = new Set(allChoices.map((p) => String(p.id)));
        if ((!treinoPickA || !choiceIds.has(treinoPickA)) && allChoices[0]) treinoPickA = String(allChoices[0].id);
        if ((!treinoPickB || !choiceIds.has(treinoPickB)) && (allChoices[1] || allChoices[0])) treinoPickB = String((allChoices[1] || allChoices[0]).id);
        const mkTeamOpts = (picked) => allChoices.length
            ? allChoices.map((p) => `<option value="${escapeHtml(p.id)}"${String(picked) === String(p.id) ? ' selected' : ''}>${escapeHtml(p.name)} (Nv ${fmtNum(p.level)})</option>`).join('')
            : '<option value="">Sem equipe</option>';
        const trRes = gi.lastTreinoResult || null;
        const trResHtml = trRes
            ? `<div class="pvp-treino-result">${escapeHtml(typeof trRes === 'string' ? trRes : (trRes.summary || trRes.message || `Vencedor: ${trRes.winnerName || trRes.winner || '?'}${trRes.turns ? ` (${trRes.turns} turnos)` : ''}`))}</div>`
            : '';
        const treinoHtml = `
          <div class="pvp-treino-box">
            <b>Simulador de Treino (treino.lutar)</b>
            <div class="pvp-form-row">
              <select id="treinoPokeA" aria-label="Pokémon A para treino">${mkTeamOpts(treinoPickA)}</select>
              <select id="treinoPokeB" aria-label="Pokémon B para treino">${mkTeamOpts(treinoPickB)}</select>
              <button type="button" class="btn sm primary" id="btnTreinoLutar" ${allChoices.length < 2 ? 'disabled' : ''}>Simular Treino</button>
            </div>
            <div class="pvp-row-sub" id="treinoCompare">${treinoCompareHtml(allChoices, treinoPickA, treinoPickB)}</div>
            ${trResHtml}
          </div>`;

        const tb = gi.teamBuilder || null;
        const curObj = data?.config?.farmObjective || 'off';
        let tbHtml = '';
        if (tb) {
            const canApply = Array.isArray(tb.suggestedFormation?.pokemonIds) && tb.suggestedFormation.pokemonIds.length > 0;
            const slotsHtml = (tb.slots || []).map((s) => {
                const statusBadge = s.ready
                    ? '<span class="pvp-tb-badge ready">Pronto</span>'
                    : `<span class="pvp-tb-badge pending">${escapeHtml(s.huntName ? `Caçar: ${s.huntName}` : 'Pendente')}</span>`;
                const typesTxt = Array.isArray(s.types) && s.types.length ? s.types.join('/') : '';
                const pasTxt = s.passive?.nome ? `<span class="pvp-passive-badge">${escapeHtml(s.passive.nome)}</span>` : '';
                return `<div class="pvp-tb-slot">` +
                    `<div class="pvp-row-top"><b>#${s.slot} ${escapeHtml(s.name)}</b>${typesTxt ? ` <small>${escapeHtml(typesTxt)}</small>` : ''}${pasTxt}${statusBadge}</div>` +
                    `<div class="pvp-row-sub">${escapeHtml(s.reason || '')}</div>` +
                    `</div>`;
            }).join('');
            tbHtml = `<div class="pvp-tb-box">` +
                `<div class="intel-pane-sub">` +
                `<span><b>Montar Time PvP (${tb.readyCount || 0}/5)</b></span>` +
                `<div class="u-row u-wrap u-gap-xs">` +
                (curObj !== 'team-pvp'
                    ? '<button type="button" class="btn sm teal" data-intel-act="start-team-pvp">Farmar pendentes</button>'
                    : '<span class="pvp-tb-badge ready">Modo ativo</span>') +
                `<button type="button" class="btn sm primary" data-intel-act="apply-pvp-team" ${canApply ? '' : 'disabled'}>Aplicar time no PvP</button>` +
                `</div></div>` +
                `<div class="hint-text u-mb-xs">${escapeHtml(tb.summaryText || '')}</div>` +
                slotsHtml +
                `</div>`;
        }
        const monitor = pvp.monitor;
        const monitorHtml = monitor?.enabled ? `<p class="hint-text">${monitor.halted
            ? `${escapeHtml(monitor.halted.reason || 'Fila pausada pelo monitor.')} <button type="button" class="btn sm" data-intel-act="resume-pvp">Retomar fila</button>`
            : `Sequência de derrotas: ${fmtNum(monitor.lossStreak || 0)} de ${fmtNum(monitor.streakLimit || 0)} · Queda desde o pico: ${fmtNum(monitor.drawdown || 0)} de ${fmtNum(monitor.drawdownLimit || 0)} PR`}</p>` : '';
        setHtml(pvpPane, head + monitorHtml + rankBadgesHtml + rows + formBoxHtml + treinoHtml + tbHtml);
    }

    // Torre Eterna
    const trPane = $('intelTowerPane');
    if (trPane && !trPane.contains(document.activeElement)) {
        const tower = gi.tower || {};
        const targets = Array.isArray(tower.targets) && tower.targets.length
            ? tower.targets
            : [
                { alvo: 10, custo: 1 }, { alvo: 20, custo: 2 }, { alvo: 30, custo: 3 },
                { alvo: 40, custo: 4 }, { alvo: 50, custo: 5 }, { alvo: 60, custo: 6 },
                { alvo: 100, custo: 10 },
            ];
        const tokens = Number(tower.tokens || 0);
        const suggested = Number(tower.suggestedTarget || 0) || null;
        if (!towerSelectedTarget || !targets.some((t) => Number(t.alvo) === Number(towerSelectedTarget))) {
            towerSelectedTarget = suggested || Number(targets[0].alvo);
        }
        const pickedTarget = Number(towerSelectedTarget);
        const pickedObj = targets.find((t) => Number(t.alvo) === pickedTarget) || targets[0];
        const pickedCost = Number(pickedObj?.custo || 1);
        const inTower = Boolean(tower.inTower);
        const pending = tower.pendingEntry || null;
        const resetLeft = tower.nextResetAt ? fmtCountdownShort(tower.nextResetAt) : '';

        let statusBadge = '<span class="tower-badge off">Fechada</span>';
        if (inTower) {
            const tempoTxt = tower.elapsedMs > 0 ? ` · ${fmtEventCountdown(tower.elapsedMs)}` : '';
            statusBadge = `<span class="tower-badge active">Andar ${fmtNum(tower.floor || 1)}/${fmtNum(tower.target || 10)} (Nv ${fmtNum(tower.floorLevel || 0)} · ${fmtNum(tower.remaining || 0)} restam${tempoTxt})</span>`;
        } else if (pending) {
            statusBadge = `<span class="tower-badge wait">Indo ao Centro -> Andar ${fmtNum(pending.target)}</span>`;
        } else if (tower.enabled) {
            statusBadge = tower.usedToday
                ? '<span class="tower-badge used">Entrada usada hoje</span>'
                : '<span class="tower-badge ready">Entrada disponível hoje</span>';
        }

        const canEnter = Boolean(
            tower.enabled && !inTower && !pending && !(tower.usedToday && !tower.active) && tokens >= pickedCost
        );
        const targetBtns = targets.map((t) => {
            const alvo = Number(t.alvo);
            const custo = Number(t.custo);
            const isSel = alvo === pickedTarget;
            const isSug = suggested === alvo;
            const lack = tokens < custo;
            return `<button type="button" class="btn sm tower-target-btn${isSel ? ' active' : ''}${lack ? ' lack' : ''}" data-tower-target="${alvo}" title="${isSug ? 'Alvo recomendado para sua equipe' : `Andar ${alvo}`}">${alvo === 100 ? '100 Inteira' : `Andar ${alvo}`}<small>${custo}t${isSug ? ' *' : ''}</small></button>`;
        }).join('');

        const rotObj = towerShowTomorrow ? tower.rotationTomorrow : tower.rotationToday;
        const rotList = Array.isArray(rotObj?.bosses) ? rotObj.bosses : [];
        const bossesHtml = rotList.map((b) => {
            const topDrop = Array.isArray(b.drops) && b.drops.length
                ? `${Math.round(Number(b.drops[0].chance || 0) * 1000) / 10}% rare`
                : '';
            return `<div class="tower-boss-row">` +
                `<span><b>Andar ${fmtNum(b.andar)}</b> · Nv ${fmtNum(b.nivel || 0)} · ${escapeHtml((b.nomes || []).join(' + ') || '-')}</span>` +
                `<small>${escapeHtml(b.tema || '')}${topDrop ? ` · ${escapeHtml(topDrop)}` : ''}</small>` +
                `</div>`;
        }).join('');

        const rec = tower.weeklyRecord || null;
        const recHtml = rec
            ? `Recorde da semana: <b>Andar ${fmtNum(rec.andar)}</b>${rec.posicao ? ` (#${fmtNum(rec.posicao)})` : ''}${rec.tempoMs != null ? ` · ${fmtEventCountdown(rec.tempoMs)}` : ''}`
            : 'Sem recorde semanal registrado ainda.';
        const rkRows = Array.isArray(tower.ranking?.linhas) ? tower.ranking.linhas.slice(0, 5) : [];
        const rkHtml = rkRows.length
            ? rkRows.map((l, idx) => `<div class="tower-rank-row"><span>#${fmtNum(l.rank ?? idx + 1)} ${escapeHtml(l.nick || '?')}</span><b>Andar ${fmtNum(l.valor ?? l.andar ?? 0)}</b></div>`).join('')
            : '<div class="hint-text">Clique em Atualizar para carregar o ranking semanal.</div>';

        const sessDrops = Array.isArray(tower.session?.drops) ? tower.session.drops : [];
        const lastSum = tower.session?.lastSummary || null;
        const dropsHtml = sessDrops.length
            ? sessDrops.map((d) => `${escapeHtml(d.nome)} x${fmtNum(d.qtd)}`).join(' · ')
            : (lastSum ? `Última (${escapeHtml(lastSum.motivo)}): Andar ${fmtNum(lastSum.andarMax)} · ${fmtNum(lastSum.chefes)} chefes` : 'Nenhum drop raro na subida atual.');
        const marcos = Array.isArray(tower.milestones) ? tower.milestones : [];
        const marcosHtml = marcos.length
            ? `Conquistas: ${marcos.map((m) => `<b>${escapeHtml(m.nome)}</b>`).join(', ')}`
            : 'Conquistas: conclua andares 20, 60 e 100 para desbloquear títulos/outfits.';

        const trHtml = `
          <div class="intel-pane-sub tower-status-bar">
            <span>${statusBadge} · Boss Tokens: <b>${fmtNum(tokens)}</b>${resetLeft ? ` · vira 18h em ${escapeHtml(resetLeft)}` : ''}</span>
            <button type="button" class="btn sm" id="btnTowerRefresh">Atualizar</button>
          </div>
          ${tower.nearReset ? '<div class="hint-text hint-warn u-mb-6">Atenção: faltam menos de 30 min para a virada das 18h BRT.</div>' : ''}
          <div class="tower-targets">${targetBtns}</div>
          <div class="util-btn-row u-mt-6 u-mb-sm">
            <button type="button" class="btn sm primary" id="btnTowerEnter" data-tower-enter="${pickedTarget}" ${canEnter ? '' : 'disabled'}>Entrar (Andar ${pickedTarget} · ${pickedCost} token${pickedCost === 1 ? '' : 's'})</button>
            ${(inTower || pending) ? '<button type="button" class="btn sm danger" id="btnTowerLeave">Sair da Torre</button>' : ''}
          </div>
          <div class="hint-text u-mb-6">* Alvo recomendado · ${recHtml} · ${marcosHtml}</div>
          <div class="hint-text u-mb-sm">Drops: ${dropsHtml}</div>
          <div class="intel-pane-sub u-mb-xs">
            <span><b>Chefes (${towerShowTomorrow ? 'Amanhã' : 'Hoje'}: ${escapeHtml(rotObj?.nome || '-')})</b></span>
            <div class="u-row u-gap-xs">
              <button type="button" class="btn sm${!towerShowTomorrow ? ' primary' : ''}" data-tower-day="today">Hoje</button>
              <button type="button" class="btn sm${towerShowTomorrow ? ' primary' : ''}" data-tower-day="tomorrow">Amanhã</button>
            </div>
          </div>
          <div class="tower-boss-grid">${bossesHtml}</div>
          <div class="tower-rank-list"><b class="u-fs-xs">Top Semanal Torre</b>${rkHtml}</div>`;
        setHtml(trPane, trHtml);
    }
}

function renderOwnListings(data, acc = configAccount()) {
    const gi = data?.gameIntel || {};
    const ol = gi.ownListings || null;
    const listEl = $('ownListingsList');
    const badgeEl = $('ownListingsCount');
    const cancelBatchBtn = $('btnMarketCancelUndercuts');
    const wikiEl = $('wikiEconomyBox');

    if (wikiEl) {
        const wk = gi.wikiEconomy || null;
        wikiEl.classList.toggle('hidden', !wk);
        if (wk) {
            const wkTxt = typeof wk === 'string'
                ? wk
                : (wk.summary || wk.resumo || JSON.stringify(wk));
            setText(wikiEl, wkTxt);
        }
    }

    if (!listEl) return;
    if (listEl.contains(document.activeElement)) return;

    const listings = Array.isArray(ol?.listings) ? ol.listings : [];
    const undercutCount = Number(ol?.undercutCount ?? listings.filter((l) => l.undercut).length) || 0;
    if (badgeEl) {
        badgeEl.classList.toggle('has-undercut', undercutCount > 0);
        setText(badgeEl, listings.length ? `${listings.length}${undercutCount > 0 ? ` (${undercutCount} undercut)` : ''}` : '');
    }
    if (cancelBatchBtn) cancelBatchBtn.disabled = undercutCount === 0;

    const sig = `${acc}|${listings.map((l) => `${l.id}:${l.price}:${l.floorPrice ?? ''}:${l.undercut ? 1 : 0}:${l.suggestedPrice ?? ''}`).join(';')}`;
    if (sig === lastOwnListingsSig) return;
    lastOwnListingsSig = sig;

    if (!listings.length) {
        setHtml(listEl, '<span class="hint-text">Nenhum anúncio próprio ativo encontrado.</span>');
        return;
    }

    const html = listings.map((l) => {
        const cur = l.currency === 'orb' ? 'orb' : 'gold';
        const curLbl = cur === 'orb' ? 'gemas' : 'gold';
        const net = l.currentNet ?? calcNetSale(l.price, cur, l.kind);
        const floorTxt = l.floorPrice != null ? ` · Piso: ${fmtNum(l.floorPrice)} ${curLbl}` : '';
        const defNewPrice = l.undercut && l.suggestedPrice ? l.suggestedPrice : l.price;
        const title = l.name || `${l.kind === 'pokemon' ? 'Pokémon' : 'Item'} #${l.id ?? '?'}`;
        return `<div class="own-listing-row${l.undercut ? ' undercut' : ''}">` +
            `<div class="own-listing-main">` +
            `<div class="own-listing-head"><b>${escapeHtml(title)}</b>${l.undercut ? `<span class="undercut-pill">Undercut (+${fmtNum(l.diff || 0)})</span>` : ''}</div>` +
            `<div class="hint-text">${fmtNum(l.price)} ${curLbl} (líq. ${fmtNum(net)})${escapeHtml(floorTxt)}</div>` +
            `</div>` +
            `<div class="own-listing-acts">` +
            `<input type="number" min="1" value="${Math.max(1, Number(defNewPrice) || 1)}" data-mk-price-for="${escapeHtml(l.id)}" aria-label="Novo preço" />` +
            `<button type="button" class="btn sm primary" data-mk-edit="${escapeHtml(l.id)}">Reajustar</button>` +
            `<button type="button" class="btn sm danger" data-mk-cancel="${escapeHtml(l.id)}">Cancelar</button>` +
            `</div></div>`;
    }).join('');
    setHtml(listEl, html);
}

function renderAutomationExtras(data, acc = configAccount()) {
    const gi = data?.gameIntel || {};
    // Prey regions grid
    const pGrid = $('preyRegionsGrid');
    if (pGrid) {
        const activeSet = preySelectedByCartela[preyCartelaActive];
        const html = PREY_REGIONS_LIST.map((r) => {
            const on = activeSet.has(r);
            return `<button type="button" class="filter-pill${on ? ' active' : ''}" data-prey-reg="${r}">${r.charAt(0).toUpperCase() + r.slice(1)}</button>`;
        }).join('');
        setHtml(pGrid, html);
        const count = activeSet.size;
        setText($('preyRegionCount'), `${count}/9 selecionadas (mín. 2)`);
        const applyBtn = $('btnApplyPreyRegions');
        if (applyBtn) applyBtn.disabled = count < 2;
    }

    // Auto-Colecao state hydration
    const acState = gi.autoColecaoState;
    if (acState) {
        const acRule = acState.regra && typeof acState.regra === 'object' ? acState.regra : acState;
        const autoVenda = acState.autoVendaDepot ?? acState.autoVenda ?? acState.ativo;
        const isEditingAc = document.activeElement?.matches('#acLendario, #acShiny, #acAutoVendaDepot, #acPotencia, #acQualidade, #acNotaMin, #acPotencial, [data-ac-iv]') || Boolean(autoColUserDirtyByAcc[acc]);
        const acSig = `${acc}|${JSON.stringify(acRule)}|${Boolean(autoVenda)}`;
        if (!isEditingAc && acSig !== lastAutoColSig) {
            lastAutoColSig = acSig;
            $('acLendario').checked = Boolean(acRule.lendario?.on ?? acRule.lendario ?? true);
            $('acShiny').checked = Boolean(acRule.shiny?.on ?? acRule.shiny ?? true);
            $('acPotencial').checked = Boolean(acRule.potencial?.on);
            $('acAutoVendaDepot').checked = Boolean(autoVenda);
            const rawPot = Number(acRule.pot ? (acRule.pot.on ? acRule.pot.min : 0) : (acRule.potenciaMin ?? 4));
            $('acPotencia').value = [2, 3, 4, 5].includes(rawPot) ? String(rawPot) : '0';
            const rawQual = acRule.qual ? (acRule.qual.on ? Number(acRule.qual.min) : 0) : Number(acRule.qualidadeMin ?? 0);
            const roundedQual = Math.round(rawQual * 10) / 10;
            $('acQualidade').value = [1.1, 1.3, 1.5, 1.6].includes(roundedQual) ? String(roundedQual) : '0';
            $('acNotaMin').value = String(acRule.nota ? (acRule.nota.on || acRule.potencial?.on ? acRule.nota.min : 0) : (acRule.notaMin ?? 0));
            for (const field of document.querySelectorAll('[data-ac-iv]')) {
                const ivVal = acRule.iv?.on ? Math.trunc(Number(acRule.iv.min?.[field.dataset.acIv] ?? 1)) : 0;
                field.value = String(ivVal > 1 ? Math.min(32, ivVal) : 0);
            }
        }
    }

    // Bikes & Houses
    const bh = gi.bikesAndHouses;
    const bhEl = $('bikeHouseSummary');
    if (bhEl) {
        if (bh) {
            const bestObj = bh.bestBikeUpgrade !== null && typeof bh.bestBikeUpgrade === 'object' ? bh.bestBikeUpgrade : null;
            const bestInner = bestObj?.upgrade && typeof bestObj.upgrade === 'object' ? bestObj.upgrade : bestObj;
            const bestId = bh.bestBikeId ?? bestInner?.id ?? bestInner?.bicicletaId ?? null;
            const bestTxt = bh.bestBikeUpgrade !== null && (bh.bestBikeName || bestInner?.nome || bestInner?.name || bestId != null)
                ? (bh.bestBikeName ?? bestInner?.nome ?? bestInner?.name ?? `#${bestId}`)
                : 'nenhum upgrade';
            const xpH = Number(data?.stats?.xpPerHour) || 0;
            const houseXpTxt = (Array.isArray(bh.houseXp) ? bh.houseXp : [])
                .filter((h) => h.xpPct > 0 && h.occupied > 0)
                .map((h) => `${h.name} ${h.xpPct}%${xpH > 0 ? ` ~${getMetricsApi().fmtCompact(Math.round(xpH * h.xpPct / 100))} XP/h` : ''}${h.occupied > 1 ? ` x${h.occupied}` : ''}`)
                .join(' · ');
            setText(bhEl, `Bike equipada: ${bh.equippedBikeId || '-'} · Melhor upgrade: ${bestTxt} · Bikes: ${bh.bikesCount || 0} (craft: ${bh.craftableBikes || 0}) · Casas: ${bh.housesUsed || 0}/${bh.maxHouses || 5} (total ${bh.housesTotal || 0}, craft: ${bh.craftableHouses || 0})${houseXpTxt ? ` · XP por casa: ${houseXpTxt}` : ''}`);
        } else {
            setText(bhEl, 'Conecte a conta para ver bicicletas e casas.');
        }
    }

    // Refino Cúbico
    const team = getTeamChoices(data);
    const refSel = $('refinePokeSel');
    if (refSel && (refSel.dataset.account !== String(acc) || document.activeElement !== refSel)) {
        const sig = `${acc}|${team.map((p) => `${p.id}:${p.name}:${p.level}`).join(';')}`;
        if (refSel.dataset.sig !== sig) {
            const accountChanged = refSel.dataset.account !== String(acc);
            refSel.dataset.account = String(acc);
            refSel.dataset.sig = sig;
            window.nexoSearchPicker.update(refSel, team.map((p) => ({
                id: p.id, name: p.name, label: `${p.name} (Nv ${p.level})`,
            })), accountChanged ? team[0]?.id : undefined);
        }
    }
    const statSel = $('refineStatSel');
    const chosenId = window.nexoSearchPicker.value(refSel);
    const chosenPoke = team.find((p) => String(p.id) === chosenId);
    const asm = gi.activeStatsMeta;
    const chosenStat = statSel?.value || 'hp';
    let curRefRaw = (asm && String(asm.id) === String(chosenPoke?.id) && asm.refino != null)
        ? asm.refino
        : (chosenPoke?.refino || {});
    if (typeof curRefRaw === 'string') {
        try { curRefRaw = JSON.parse(curRefRaw); } catch { curRefRaw = {}; }
    }
    const curRefMap = curRefRaw && typeof curRefRaw === 'object' ? curRefRaw : {};
    const curLvl = Number(curRefMap[chosenStat] ?? (typeof curRefRaw === 'number' ? curRefRaw : 0)) || 0;
    const nextCost = calcCubicRefineCost(curLvl);
    const sugTxt = asm?.nextRefine
        ? ` · Sugestão ótima: ${typeof asm.nextRefine === 'object' ? `${asm.nextRefine.stat} (${fmtNum(asm.nextRefine.cost || calcCubicRefineCost(asm.nextRefine.currentLevel ?? asm.nextRefine.level ?? 0))} gold)` : asm.nextRefine}`
        : '';
    setText($('refinePreview'), chosenPoke
        ? `${chosenPoke.name} · ${chosenStat} Nv ${curLvl} -> ${curLvl + 1}: ${fmtNum(nextCost)} gold${sugTxt}`
        : 'Selecione um Pokémon para calcular o próximo refino.');

    renderOwnListings(data, acc);
}

function renderProbGuideModal(data = snapshots[activeAccount]) {
    const modal = $('probGuideModal');
    if (!modal?.open) return;
    const gi = data?.gameIntel || {};
    const pg = gi.probGuide || {};
    const sr = gi.sessionRolls || {};
    const t = data?.trainer || {};
    const nick = t.nick && t.nick !== '-' ? t.nick : `Conta ${activeAccount}`;

    setText($('probGuideMeta'), `${nick} · Hunt: ${t.huntName || '-'} (Nv ${fmtNum(pg.huntLevel || 0)}) · ${fmtNum(pg.killsPerHour || 0)} abates/h`);

    const stepTxt = pg.isOutland ? 'Outland (sem Ovo Shiny)' : `${pg.step || 0}/${pg.maxSteps || 32}`;
    const hEggTxt = pg.hoursPerEgg != null ? `${String(pg.hoursPerEgg).replace('.', ',')}h` : '-';
    const hNextTxt = pg.hoursPerEggNextStep != null ? `${String(pg.hoursPerEggNextStep).replace('.', ',')}h (hunt Nv ${fmtNum(pg.nextLevel)})` : '-';
    const tables = pg.tables || {};
    const qTbl = tables.quality || { q180: { pct: 0.288, oneIn: 347 }, q170Plus: { pct: 0.962, oneIn: 104 }, q150Plus: { pct: 5.962, oneIn: 17 } };
    const bossRows = Array.isArray(tables.boss) ? tables.boss : [];
    const stone = tables.stoneDrops || { stage0Pct: 20, stage1Pct: 35, finalOrOutlandPct: 50 };

    const exp = sr.expected || {};
    const rp = sr.ratesPct || {};
    const fmtP = (v, d = 2) => `${Number(v || 0).toFixed(d).replace('.', ',')}%`;

    const html = `
      <div class="pg-sec">
        <h4>Suas chances agora</h4>
        <div class="pg-grid">
          <div class="pg-stat"><span>Nível do Ovo Shiny</span><b>${escapeHtml(stepTxt)}</b></div>
          <div class="pg-stat"><span>Tempo médio por Ovo Shiny</span><b>${escapeHtml(hEggTxt)}</b></div>
          <div class="pg-stat"><span>No próximo nível do Ovo</span><b>${escapeHtml(hNextTxt)}</b></div>
          <div class="pg-stat"><span>Bônus de Shiny ativo</span><b>${Number(pg.shinyMult || 1).toFixed(2).replace('.', ',')}x</b></div>
          <div class="pg-stat"><span>Arena Mística (Beast)</span><b>${fmtP(pg.mysticBeastPct ?? 0.5, 1)} (0,5% sem bônus, 1,0% com)</b></div>
          <div class="pg-stat"><span>Safari, no máximo</span><b>${Number(tables.safari?.maxMult ?? 3.04).toFixed(2).replace('.', ',')}x Shiny</b></div>
        </div>
      </div>

      <div class="pg-sec">
        <h4>O que você capturou na sessão (${fmtNum(sr.total || 0)} capturas)</h4>
        <div class="pg-grid">
          <div class="pg-stat"><span>Capturas de potência 4 e 5</span><b>${fmtNum(sr.p4 || 0)} P4 · ${fmtNum(sr.p5 || 0)} P5</b></div>
          <div class="pg-stat"><span>Qualidade 1.50 ou mais (média 5,962%)</span><b>${fmtNum(sr.q150 || 0)} de ${String(exp.q150 ?? 0).replace('.', ',')} esperados (${fmtP(rp.q150?.real, 2)})</b></div>
          <div class="pg-stat"><span>Qualidade 1.70 ou mais (média 0,962%)</span><b>${fmtNum(sr.q170 || 0)} de ${String(exp.q170 ?? 0).replace('.', ',')} esperados (${fmtP(rp.q170?.real, 2)})</b></div>
          <div class="pg-stat"><span>Qualidade 1.80 (média 0,288%)</span><b>${fmtNum(sr.q180 || 0)} de ${String(exp.q180 ?? 0).replace('.', ',')} esperados (${fmtP(rp.q180?.real, 2)})</b></div>
        </div>
      </div>

      <div class="pg-sec">
        <h4>Chances do jogo</h4>
        <div class="pg-grid u-mb-sm">
          <div class="pg-stat"><span>Qualidade 1.80, 1.70 e 1.50</span><b>1/${qTbl.q180?.oneIn || 347} · 1/${qTbl.q170Plus?.oneIn || 104} · 1/${qTbl.q150Plus?.oneIn || 17}</b></div>
          <div class="pg-stat"><span>Prey de 5 estrelas</span><b>1/${tables.prey?.oneIn || 200} (${fmtP(tables.prey?.star5Pct ?? 0.5, 1)}) · ${tables.prey?.categoryPct ?? 25}% por tipo</b></div>
          <div class="pg-stat"><span>Bicicleta ou Casa lendária</span><b>1/${fmtNum(tables.craft?.legendaryOneIn || 20000)} (${fmtP(tables.craft?.legendaryPct ?? 0.005, 3)}) · Mítico ${fmtP(tables.craft?.mythicPct ?? 0.5, 1)}</b></div>
          <div class="pg-stat"><span>Pedra por estágio (inicial, médio, final)</span><b>${stone.stage0Pct}% / ${stone.stage1Pct}% / ${stone.finalOrOutlandPct}%</b></div>
        </div>
        ${bossRows.length ? `<table class="pg-table"><thead><tr><th>Região</th><th>Par</th><th>TM</th><th>Mega</th><th>Tickets</th></tr></thead><tbody>` +
            bossRows.map((b) => `<tr><td>${escapeHtml(String(b.region || '').toUpperCase())}</td><td>${fmtNum(b.par)}x</td><td>${fmtP((b.tm || 0) * 100, 1)}</td><td>${fmtP((b.mega || 0) * 100, 1)}</td><td>${fmtP((b.tickets || 0) * 100, 1)}</td></tr>`).join('') +
            `</tbody></table>` : ''}
      </div>`;
    setHtml($('probGuideBody'), html);
}

function openProbGuideModal() {
    const modal = $('probGuideModal');
    if (!modal) return;
    showInfoDialog(modal);
    renderProbGuideModal(snapshots[activeAccount]);
}

function closeProbGuideModal() {
    $('probGuideModal')?.close();
}

let mobileSyncState = null;

function setQrImage(img, svg) {
    if (!img) return;
    if (!svg) {
        img.removeAttribute('src');
        return;
    }
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    if (img.getAttribute('src') !== src) img.src = src;
}

const REMOTE_STATUS_VIEW = {
    off: { label: 'Desligado', msg: 'Ligue para ver e controlar as contas pelo 4G ou 5G, sem estar no Wi-Fi de casa.' },
    installing: { label: 'Baixando', tone: 'wait', msg: 'Baixando o programa oficial da Cloudflare. Isso só acontece uma vez.' },
    starting: { label: 'Conectando', tone: 'wait', msg: 'Criando o endereço do PC. Pode levar até um minuto.' },
    publishing: { label: 'Preparando', tone: 'wait', msg: 'O PC já está conectado. Falta a Cloudflare colocar o endereço no ar, o que pode levar 15 minutos ou mais. Pode fechar esta janela e deixar o Nexo aberto.' },
    on: { label: 'Ligado', tone: 'on', msg: 'Pronto. O celular já alcança este PC de qualquer lugar.' },
    retrying: { label: 'Tentando de novo', tone: 'wait', msg: 'A conexão caiu. O PC está tentando de novo sozinho.' },
    error: { label: 'Erro', tone: 'bad', msg: 'Não foi possível ligar o acesso de fora de casa.' },
};

const FIREWALL_VIEW = {
    blocked: {
        title: 'O Windows está bloqueando o celular',
        msg: 'Por isso o celular pode mostrar "não é possível acessar esse site". Ao liberar, o Windows pede a sua permissão. Vale só para aparelhos da mesma rede.',
    },
    locked: {
        title: 'O Windows está recusando toda conexão de fora',
        msg: 'Abra Segurança do Windows > Firewall e proteção de rede, entre na rede marcada como ativa e desmarque a opção que bloqueia todas as conexões de entrada.',
    },
};

function renderMobileFirewallBox(state) {
    const view = state?.running ? FIREWALL_VIEW[state.firewall] : null;
    $('mobileFirewallBox')?.classList.toggle('hidden', !view);
    if (!view) return;
    setText($('mobileFirewallTitle'), view.title);
    setText($('mobileFirewallMsg'), view.msg);
    $('btnMobileFirewallAllow')?.classList.toggle('hidden', state.firewall !== 'blocked');
}

const FIREWALL_ALLOW_ERRORS = {
    denied: 'O Windows não recebeu a permissão. Clique em Liberar o celular de novo e escolha Sim.',
    'still-blocked': 'O Windows continua bloqueando. Pode ser uma regra da empresa ou do antivírus deste PC.',
    failed: 'Não foi possível liberar o celular no firewall do Windows.',
};

function renderMobileRemoteBox(state) {
    const running = Boolean(state?.running);
    $('mobileRemoteBox')?.classList.toggle('hidden', !running);
    const remote = state?.remote || {};
    const status = REMOTE_STATUS_VIEW[remote.status] ? remote.status : 'off';
    const view = REMOTE_STATUS_VIEW[status];
    const pill = $('mobileRemotePill');
    if (pill) {
        setText(pill, status === 'installing' && remote.percent ? `Baixando ${remote.percent}%` : view.label);
        for (const tone of ['on', 'wait', 'bad']) pill.classList.toggle(tone, view.tone === tone);
    }
    setText($('mobileRemoteMsg'), remote.error || view.msg);
    const enabled = Boolean(remote.enabled);
    const toggle = $('btnMobileRemoteToggle');
    if (toggle) {
        setText(toggle, enabled ? 'Desligar fora de casa' : 'Ligar fora de casa');
        toggle.classList.toggle('danger', enabled);
        toggle.classList.toggle('primary', !enabled);
    }
    $('btnMobileRemoteRetry')?.classList.toggle('hidden', !(enabled && (status === 'error' || status === 'off')));
    const showPair = running && status === 'on' && Boolean(state?.remoteQrSvg);
    $('mobileRemotePair')?.classList.toggle('hidden', !showPair);
    setQrImage($('mobileRemoteQr'), showPair ? state.remoteQrSvg : '');
    setText($('mobileRemoteUrlVal'), showPair ? state.remotePairUrl : '');
}

async function startRemoteAccessFromUi() {
    const remote = mobileSyncState?.remote || {};
    if (!remote.installed) {
        const ok = await nexoConfirm({
            title: 'Usar fora de casa',
            message: [
                'O Nexo vai baixar o cloudflared, o programa oficial da Cloudflare que cria um endereço protegido para este PC.',
                `Tamanho: ${remote.downloadMB || 56} MB. Origem: github.com/cloudflare.`,
                'Só o painel passa pela Cloudflare. O jogo continua usando a internet da sua casa.',
            ],
            confirmLabel: 'Baixar e ligar',
        });
        if (!ok) return;
    }
    const res = await window.pokeHub.startRemoteAccess();
    renderMobileSyncModal(res?.state || await window.pokeHub.getMobileSyncState());
    if (res?.ok === false) showToast({ kind: 'error', title: 'Celular', text: res.error || 'Não foi possível ligar o acesso de fora de casa.' });
}

function renderMobileSyncModal(state = mobileSyncState) {
    mobileSyncState = state || null;
    const running = Boolean(state?.running);
    renderDailySummary(state || {});

    const topBtn = $('btnMobileSync');
    if (topBtn) {
        topBtn.classList.toggle('active-toggle', running);
        topBtn.title = running
            ? 'Acesso pelo celular ligado. Clique para ver o QR Code'
            : 'Controlar as contas pelo celular';
    }

    const modal = $('mobileSyncModal');
    if (!modal) return;

    const pill = $('mobileSyncStatusPill');
    if (pill) {
        setText(pill, running ? 'Ligado no seu Wi-Fi' : 'Desligado');
        pill.classList.toggle('on', running);
    }

    const toggleBtn = $('btnMobileSyncToggle');
    if (toggleBtn) {
        setText(toggleBtn, running ? 'Desligar' : 'Ligar acesso pelo celular');
        toggleBtn.classList.toggle('danger', running);
        toggleBtn.classList.toggle('primary', !running);
    }

    $('btnMobileRegenPin')?.classList.toggle('hidden', !running);
    $('mobilePairBox')?.classList.toggle('hidden', !running);

    setQrImage($('mobileQrImg'), running ? state?.qrSvg : '');
    renderMobileRemoteBox(state);
    renderMobileFirewallBox(state);

    setText($('mobilePinVal'), running ? (state?.pin || '------') : '------');
    setText($('mobilePairUrlVal'), running ? (state?.setupUrl || state?.pairUrl || '') : '');
    setText($('mobileLanUrlVal'), running ? (state?.lanUrl || state?.lanUrls?.[0] || state?.localUrl || '') : '');
    const summaryEl = $('mobileAccSummary');
    if (summaryEl) {
        const list = Array.isArray(state?.accountsSummary) && state.accountsSummary.length
            ? state.accountsSummary
            : ACCOUNTS.map((acc) => ({
                account: acc,
                nick: `Conta ${acc}`,
                hasSession: false,
                hasTwitch: false,
                hasKick: false,
                status: 'offline',
            }));
        const html = list.map((item) => {
            const acc = Number(item.account);
            const nick = escapeHtml(item.nick || `Conta ${acc}`);
            const stKey = item.status || 'offline';
            const stLabel = escapeHtml(STATUS_LABELS[stKey === 'offline' ? 'disconnected' : stKey] || stKey);
            const pokeCls = item.hasSession ? 'ok' : '';
            const twCls = item.hasTwitch ? 'ok' : '';
            const kkCls = item.hasKick ? 'ok' : '';
            return `<div class="mobile-acc-chip">
              <div class="mobile-acc-top">
                <b>${acc}. ${nick}</b>
                <span class="mobile-acc-status">${stLabel}</span>
              </div>
              <div class="mobile-acc-badges">
                <span class="mobile-acc-badge ${pokeCls}">PokeIdle ${item.hasSession ? '✓' : '✗'}</span>
                <span class="mobile-acc-badge ${twCls}">Twitch ${item.hasTwitch ? '✓' : '✗'}</span>
                <span class="mobile-acc-badge ${kkCls}">Kick ${item.hasKick ? '✓' : '✗'}</span>
              </div>
            </div>`;
        }).join('');
        setHtml(summaryEl, html);
    }
}

function renderDailySummary({ running, dailySummary } = {}) {
    const select = $('dailySummaryTime');
    if (!select || !dailySummary) return;
    const { enabled, time, today } = dailySummary;
    if (!select.options.length) {
        for (let half = 0; half < 48; half += 1) select.add(new Option(`${String(half >> 1).padStart(2, '0')}:${half % 2 ? '30' : '00'}`));
    }
    if (![...select.options].some(({ value }) => value === time)) select.add(new Option(time), 0);
    select.value = time;
    $('dailySummaryOn').checked = enabled;
    setText($('dailySummaryHint'), running
        ? `Próximo resumo: ${today ? 'hoje' : 'amanhã'} às ${time}. O Nexo precisa estar aberto.`
        : 'Para receber, ligue o acesso em Configurar celular.');
}

async function saveDailySummary(patch) {
    const res = await window.pokeHub.setDailySummary(patch).catch(() => null);
    if (!res?.ok) showToast({ kind: 'error', title: 'Celular', text: 'Não foi possível guardar esta opção. Tente de novo.' });
    if (res?.state) renderMobileSyncModal(res.state);
    else await refreshMobileSyncState();
}

async function refreshMobileSyncState() {
    if (typeof window.pokeHub?.getMobileSyncState !== 'function') return null;
    try {
        const st = await window.pokeHub.getMobileSyncState();
        renderMobileSyncModal(st);
        return st;
    } catch {
        return null;
    }
}

// Com a janela aberta: mostra o download e a conexão andando e troca o QR Code quando ele vence.
let mobileSyncPollTimer = null;
function pollMobileSyncState() {
    clearTimeout(mobileSyncPollTimer);
    mobileSyncPollTimer = setTimeout(async () => {
        if (!$('mobileSyncModal')?.open) return;
        await refreshMobileSyncState();
        pollMobileSyncState();
    }, 2000);
}

async function openMobileSyncModal() {
    const modal = $('mobileSyncModal');
    if (!modal) return;
    showInfoDialog(modal);
    await refreshMobileSyncState();
    pollMobileSyncState();
}

function closeMobileSyncModal() {
    $('mobileSyncModal')?.close();
}

async function copyMobileText(text, successText) {
    const value = String(text || '').trim();
    if (!value) {
        showToast({ kind: 'warn', title: 'Celular', text: 'Nada para copiar no momento.' });
        return;
    }
    try {
        await navigator.clipboard.writeText(value);
        showToast({ kind: 'ok', title: 'Celular', text: successText });
    } catch {
        showToast({ kind: 'error', title: 'Celular', text: 'Não foi possível copiar para a área de transferência.' });
    }
}

function renderGameIntel(data) {
    if (!data) return;
    renderTopIntelBar(data);
    if (isPanelVisible($('tab-overview'))) {
        renderActivePokemonIntel(data);
        renderEvolutionDexReady(data);
    }
    if (isPanelVisible($('eventsMetaCard'))) renderEventsMetaCard(data);
    if (isPanelVisible($('probGuideModal'))) renderProbGuideModal(data);
}

function formatBytesMb(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '';
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const UPDATE_SNOOZE_KEY = 'nexo.updateSnooze';

function readUpdateSnooze() {
    try { return localStorage.getItem(UPDATE_SNOOZE_KEY) || ''; } catch { return ''; }
}

function writeUpdateSnooze(version) {
    try { localStorage.setItem(UPDATE_SNOOZE_KEY, version); } catch { /* ignore */ }
}

let updateDoneBannerDismissed = false;
const shortVer = (v) => String(v || '').replace(/\.0$/, '');

// Faixa no topo: aparece sozinha quando ha versao nova (sem precisar abrir o menu),
// quando a ultima atualizacao falhou e logo depois de atualizar.
function renderUpdateBanner(st) {
    const bar = $('updateBanner');
    if (!bar) return;
    const title = $('updateBannerTitle');
    const sub = $('updateBannerSub');
    const icon = $('updateBannerIcon');
    const btnInstall = $('btnBannerInstall');
    const btnNotes = $('btnBannerNotes');
    const btnLater = $('btnBannerLater');
    const busy = ['downloading', 'extracting', 'applying'].includes(st.status);
    const canInstall = Boolean(st.hasUpdate && st.assetName && !st.isGitRepo);
    let mode = '';

    if (busy) {
        mode = 'busy';
        title.textContent = st.status === 'downloading'
            ? `Baixando v${shortVer(st.latestVersion)} · ${st.percent || 0}%`
            : 'Aplicando atualização: o Hub vai fechar e reabrir sozinho';
        setText(sub, 'Suas 4 contas, sessões e configurações ficam preservadas.');
    } else if (st.failedTarget && st.hasUpdate) {
        mode = 'error';
        setText(title, `A atualização para v${shortVer(st.failedTarget)} não foi aplicada`);
        setText(sub, `Clique em Tentar de novo. Detalhes em ${st.logPath || 'nexo-pokebot-last-update.log'}`);
    } else if (st.hasUpdate && readUpdateSnooze() !== (st.updateId || st.latestVersion)) {
        mode = 'available';
        setText(title, st.rebuild
            ? `Correção da v${shortVer(st.latestVersion)} disponível`
            : `Nova versão disponível: v${shortVer(st.latestVersion)}`);
        const size = st.assetSize ? ` · ${formatBytesMb(st.assetSize)}` : '';
        sub.textContent = st.isGitRepo
            ? 'Esta pasta é a de desenvolvimento e não se atualiza sozinha.'
            : `Você está na v${shortVer(st.currentVersion)}${size}. Atualiza em 1 clique sem perder as contas.`;
    } else if (st.mainReady && !st.isGitRepo && readUpdateSnooze() !== `main:${st.mainReady.sha}`) {
        mode = 'main';
        const n = Number(st.mainReady.aheadBy || 0);
        setText(title, `Atualização pronta${n ? `: ${n} mudança${n > 1 ? 's' : ''}` : ''}`);
        setText(sub, `Entra sozinha na próxima vez que o Hub abrir.${st.mainReady.lastMessage ? ` Última: ${st.mainReady.lastMessage}` : ''}`);
    } else if (st.justUpdatedFrom && !updateDoneBannerDismissed) {
        mode = 'done';
        if (st.justUpdatedChannel === 'main') {
            setText(title, 'Hub sincronizado com as últimas mudanças');
            setText(sub, `v${shortVer(st.currentVersion)} com as mudanças mais novas do GitHub.`);
        } else {
            setText(title, `Atualizado para v${shortVer(st.currentVersion)}`);
            setText(sub, `Antes: v${shortVer(st.justUpdatedFrom)}. Veja o que mudou em Novidades.`);
        }
    }

    bar.classList.toggle('hidden', !mode);
    bar.classList.toggle('error', mode === 'error');
    bar.classList.toggle('done', mode === 'done');
    if (!mode) return;
    setText(icon, mode === 'error' ? '!' : mode === 'done' ? '✓' : '⬇');
    btnInstall.classList.toggle('hidden', !((canInstall && (mode === 'available' || mode === 'error')) || mode === 'main'));
    setText(btnInstall, mode === 'error' ? 'Tentar de novo' : mode === 'main' ? 'Reiniciar e aplicar' : 'Atualizar agora');
    btnNotes.classList.toggle('hidden', busy || mode === 'main');
    btnLater.classList.toggle('hidden', busy);
    setText(btnLater, mode === 'done' ? 'Fechar' : 'Depois');
}

// A chamada nem chegou a responder: diz o motivo e libera o botão, sem perder a versão já encontrada.
function updateCallFailed(error) {
    renderUpdateUi({ ...currentUpdateState, status: 'error', error });
    showToast({ kind: 'warn', title: 'Atualização', text: error });
}

const busy_ = (st) => ['checking', 'downloading', 'extracting', 'applying'].includes(st?.status);

function renderUpdateUi(st) {
    if (!st) return;
    currentUpdateState = st;
    renderUpdateBanner(st);
    const btnEl = $('btnUpdateToggle');
    const btnLabel = btnEl.querySelector('.btn-label') || btnEl;
    const btn = {
        classList: btnEl.classList,
        set textContent(v) { btnLabel.textContent = v === 'Atualizar' ? '' : v; },
        set title(v) { btnEl.title = v; },
        set disabled(v) { btnEl.disabled = v; },
    };
    const title = $('updatePopTitle');
    const verTag = $('updatePopVer');
    const desc = $('updatePopDesc');
    const progWrap = $('updateProgWrap');
    const progFill = $('updateProgFill');
    const progTxt = $('updateProgTxt');
    const notesEl = $('updatePopNotes');
    const btnInstall = $('btnUpdateInstall');
    const btnCheck = $('btnUpdateCheck');
    const chkMainSync = $('chkMainSync');
    if (chkMainSync) {
        chkMainSync.checked = Boolean(st.mainSyncEnabled);
        chkMainSync.disabled = busy_(st) || Boolean(st.isGitRepo);
    }

    const curVer = st.currentVersion;

    const hasUpd = Boolean(st.hasUpdate);
    const busy = st.status === 'checking' || st.status === 'downloading' || st.status === 'extracting' || st.status === 'applying';
    btn.classList.toggle('has-update', hasUpd);
    if (st.status === 'downloading') {
        setText(btn, `Baixando ${st.percent || 0}%`);
    } else if (st.status === 'extracting' || st.status === 'applying') {
        setText(btn, 'Aplicando...');
    } else if (hasUpd) {
        setText(btn, `v${(st.latestVersion || '').replace(/\.0$/, '')}`);
    } else {
        setText(btn, 'Atualizar');
    }

    setText(verTag, [curVer, hasUpd ? st.latestVersion : ''].filter(Boolean).map((version) => `v${version}`).join(' → '));
    btnCheck.disabled = busy;

    if (st.status === 'checking') {
        setText(title, 'Verificando atualizações');
        setText(desc, 'Procurando versão nova no GitHub...');
        progWrap.classList.add('hidden');
        btnInstall.classList.add('hidden');
    } else if (st.status === 'downloading') {
        setText(title, `Baixando v${st.latestVersion}`);
        const mbDone = formatBytesMb(st.downloadedBytes);
        const mbTot = formatBytesMb(st.totalBytes || st.assetSize);
        setText(desc, mbTot ? `${mbDone} / ${mbTot}` : 'Baixando a versão nova...');
        progWrap.classList.remove('hidden');
        progFill.style.width = `${Math.max(0, Math.min(100, Number(st.percent || 0)))}%`;
        setText(progTxt, `${st.percent || 0}%`);
        btnInstall.classList.add('hidden');
    } else if (st.status === 'extracting') {
        setText(title, `Preparando v${st.latestVersion}`);
        setText(desc, 'Conferindo os arquivos antes de instalar...');
        progWrap.classList.remove('hidden');
        progFill.style.width = '100%';
        setText(progTxt, 'Preparando...');
        btnInstall.classList.add('hidden');
    } else if (st.status === 'applying') {
        setText(title, 'Instalando atualização');
        setText(desc, 'O Hub vai fechar e abrir de novo sozinho.');
        progWrap.classList.remove('hidden');
        progFill.style.width = '100%';
        setText(progTxt, 'Reiniciando...');
        btnInstall.classList.add('hidden');
    } else if (hasUpd) {
        setText(title, st.rebuild ? `Correção da v${st.latestVersion}` : `Nova versão: v${st.latestVersion}`);
        const sizeLabel = st.assetSize ? ` (${formatBytesMb(st.assetSize)})` : '';
        desc.textContent = st.isGitRepo
            ? 'Esta pasta é a de desenvolvimento e não se atualiza sozinha. Baixe a versão nova pelo GitHub.'
            : `Versão v${st.latestVersion} pronta para instalar${sizeLabel}.`;
        progWrap.classList.add('hidden');
        setText(btnInstall, 'Baixar e atualizar');
        btnInstall.classList.toggle('hidden', Boolean(st.isGitRepo) || !st.assetName);
        btnInstall.disabled = false;
        const updId = st.updateId || st.latestVersion;
        if (updId && updId !== lastNotifiedUpdateVersion) {
            lastNotifiedUpdateVersion = updId;
            showToast({
                kind: 'ok',
                title: st.rebuild ? `Correção da v${st.latestVersion}` : `Nova versão: v${st.latestVersion}`,
                text: 'Clique em Atualizar agora na faixa do topo. Suas contas ficam preservadas.',
            });
        }
    } else if (st.status === 'error') {
        setText(title, 'A atualização não terminou');
        setText(desc, st.error || 'Não foi possível falar com o GitHub agora. Tente de novo em alguns minutos.');
        progWrap.classList.add('hidden');
        btnInstall.classList.add('hidden');
    } else if (st.mainReady && !st.isGitRepo) {
        const n = Number(st.mainReady.aheadBy || 0);
        setText(title, 'Mudanças prontas');
        desc.textContent = `${n > 1 ? `${n} mudanças baixadas` : 'Mudanças baixadas'} do GitHub. Entram ao reabrir o Hub ou agora pelo botão.${st.mainReady.lastMessage ? ` Última: ${st.mainReady.lastMessage}` : ''}`;
        progWrap.classList.add('hidden');
        setText(btnInstall, 'Reiniciar e aplicar');
        btnInstall.classList.remove('hidden');
        btnInstall.disabled = false;
    } else {
        setText(title, 'Tudo atualizado');
        desc.textContent = st.checkedAt
            ? (curVer ? `Você está na v${curVer} com as últimas mudanças.` : 'Você está com as últimas mudanças.')
            : 'Clique em Verificar para procurar uma versão nova.';
        progWrap.classList.add('hidden');
        btnInstall.classList.add('hidden');
    }

    if (hasUpd && st.releaseNotes) {
        setText(notesEl, st.releaseNotes.slice(0, 900));
        notesEl.classList.remove('hidden');
    } else {
        notesEl.classList.add('hidden');
    }
}

// ===== Medidor de desempenho (Ctrl+Shift+D) =====
const perfRenderMs = [];
// Tempo por etapa do desenho, medido só com o painel aberto: fora dele perfStage chama a função direto.
const perfStageMs = new Map();
let perfStageOn = false;
function perfStage(name, fn) {
    if (!perfStageOn) return fn();
    const t0 = performance.now();
    try {
        return fn();
    } finally {
        let ring = perfStageMs.get(name);
        if (!ring) perfStageMs.set(name, ring = []);
        ring.push(performance.now() - t0);
        if (ring.length > 120) ring.shift();
    }
}
window.nexoPerfStage = perfStage;
let perfPanel = null;
let perfTimer = null;
let perfObserver = null;
let perfMutations = 0;
let perfMutSince = 0;
const PERF_LABELS = {
    gpuCpuPct: ['CPU da GPU', '%'],
    mainCpuPct: ['CPU do processo principal', '%'],
    rendererCpuPct: ['CPU da tela do Hub', '%'],
    lagP95Ms: ['Atraso do principal (p95)', 'ms'],
    snapshotMs: ['Montar os snapshots (p95)', 'ms'],
    snapshotKb: ['Snapshot enviado à tela (p95)', 'KB'],
    renderMs: ['Desenhar a tela (p95)', 'ms'],
    mutationsPerSec: ['Mudanças no DOM por segundo', ''],
};
const p95 = (arr) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)];
};
function perfPanelText(rows, info) {
    const lines = rows.map((r) => `${PERF_LABELS[r.key]?.[0] || r.key}: ${r.value}${PERF_LABELS[r.key]?.[1] || ''} (meta ${r.budget}) ${r.ok ? 'ok' : 'ACIMA'}`);
    if (info) lines.push(info);
    return lines.join('\n');
}
async function refreshPerfPanel() {
    if (!perfPanel || !window.pokeHub?.getPerf) return;
    let perf = null;
    try { perf = await window.pokeHub.getPerf(); } catch { return; }
    if (!perf || !perfPanel) return;
    const now = performance.now();
    const secs = Math.max(0.5, (now - perfMutSince) / 1000);
    const values = { ...perf.values, renderMs: p95(perfRenderMs), mutationsPerSec: perfMutations / secs };
    perfMutations = 0;
    perfMutSince = now;
    const rows = [];
    for (const [key, budget] of Object.entries(perf.budgets || {})) {
        const v = values[key];
        if (v == null || !Number.isFinite(v)) continue;
        rows.push({ key, value: Math.round(v * 10) / 10, budget, ok: v <= budget });
    }
    const wv = perf.cpu?.Webview;
    const mem = perf.memory || null;
    const wsRate = perf.wsFramesPerSec;
    const parts = [`Jogos embutidos: ${webviews.size} abertos, ${getVisibleWebviewAccounts().length} visíveis`];
    if (wv != null) parts.push(`CPU dos jogos: ${wv}%`);
    if (mem?.Total != null) {
        parts.push(
            `RAM em uso: ${Math.round(mem.Total)} MB (Hub ${Math.round(mem.Hub || 0)} · Jogos ${Math.round(mem.Webview || 0)} · GPU ${Math.round(mem.GPU || 0)} · Main ${Math.round(mem.Browser || 0)})`
        );
    }
    if (wsRate != null) parts.push(`WS dos jogos embutidos: ${wsRate}/s`);
    parts.push(`pior atraso na janela de 2 min: ${Math.round(perf.lagMaxMs || 0)} ms`);
    if (perf.snapshotFullKb != null) parts.push(`snapshot cheio (antes de poupar o que não mudou): ${Math.round(perf.snapshotFullKb)} KB`);
    const stages = [...perfStageMs.entries()]
        .map(([name, ring]) => [name, p95(ring)])
        .filter(([, ms]) => ms >= 0.1)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);
    if (stages.length) parts.push(`etapas do desenho (p95): ${stages.map(([name, ms]) => `${name} ${Math.round(ms * 10) / 10} ms`).join(' · ')}`);
    const info = parts.join(' · ');
    const body = perfPanel.querySelector('.perf-rows');
    setHtml(body, rows.map((r) => `<tr class="${r.ok ? 'ok' : 'over'}"><td>${escapeHtml(PERF_LABELS[r.key]?.[0] || r.key)}</td>` +
        `<td>${r.value}${PERF_LABELS[r.key]?.[1] || ''}</td><td>até ${r.budget}${PERF_LABELS[r.key]?.[1] || ''}</td><td>${r.ok ? 'ok' : 'acima'}</td></tr>`).join(''));
    setText(perfPanel.querySelector('.perf-info'), info);
    perfPanel.__text = perfPanelText(rows, info);
}
function togglePerfPanel() {
    if (perfPanel) {
        perfStageOn = false;
        perfStageMs.clear();
        clearInterval(perfTimer);
        perfObserver?.disconnect();
        perfObserver = null;
        perfPanel.remove();
        perfPanel = null;
        return;
    }
    perfPanel = document.createElement('div');
    perfPanel.className = 'perf-panel';
    perfPanel.setAttribute('role', 'dialog');
    perfPanel.setAttribute('aria-label', 'Desempenho do Hub');
    perfPanel.innerHTML = '<div class="perf-head"><b>Desempenho do Hub</b><span>' +
        '<button type="button" class="btn sm" data-perf="copy">Copiar números</button>' +
        '<button type="button" class="icon-btn sm" data-perf="close" aria-label="Fechar">×</button></span></div>' +
        '<table><thead><tr><th>Medida</th><th>Agora</th><th>Meta</th><th></th></tr></thead><tbody class="perf-rows"></tbody></table>' +
        '<div class="perf-info hint-text"></div>';
    perfPanel.addEventListener('click', (ev) => {
        const act = ev.target.closest('[data-perf]')?.dataset.perf;
        if (act === 'close') togglePerfPanel();
        if (act === 'copy') {
            const btn = ev.target.closest('button');
            if (!btn || !navigator.clipboard?.writeText) return;
            navigator.clipboard.writeText(perfPanel?.__text || '').then(() => {
                if (!btn.isConnected) return;
                btn.textContent = 'Copiado';
                setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copiar números'; }, 1500);
            }).catch(() => {});
        }
    });
    document.body.append(perfPanel);
    perfStageMs.clear();
    perfStageOn = true;
    perfMutations = 0;
    perfMutSince = performance.now();
    perfObserver = new MutationObserver((list) => {
        for (const m of list) if (!perfPanel?.contains(m.target)) perfMutations++;
    });
    perfObserver.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    void refreshPerfPanel();
    perfTimer = setInterval(refreshPerfPanel, 2000);
}
document.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey && ev.shiftKey && !ev.altKey && (ev.key === 'D' || ev.key === 'd')) {
        ev.preventDefault();
        togglePerfPanel();
    }
});

function renderAll() {
    const t0 = performance.now();
    try {
        renderAllInner();
    } finally {
        perfRenderMs.push(performance.now() - t0);
        if (perfRenderMs.length > 120) perfRenderMs.shift();
    }
}

function renderAllInner() {
    renderGameApply();
    if (hubHook('isPopout') === true) {
        perfStage('painel da conta', renderActiveAccountPanel);
        perfStage('afterRender', () => hubHook('afterRender'));
        return;
    }
    perfStage('abas e telas', renderTopTabsAndSlots);
    perfStage('resumo das contas', renderPanelsGrid);
    if (viewMode === 'grid') perfStage('barra da grade', renderGridToolbar);
    if (viewMode !== 'grid' || $('automationSettings')?.open) perfStage('painel da conta', renderActiveAccountPanel);
    syncDockShinyFeed();
    renderPvpAutoTeamSummary($('pvpAutoTeamHost'), snapshots[activeAccount]?.gameIntel?.pvpMeta?.autoTeamStatus);
    perfStage('jogos embutidos', syncVisibleWebviews);
    perfStage('afterRender', () => hubHook('afterRender'));
}

// Janela minimizada ou na bandeja: os dados e os alertas (som, aviso de shiny) seguem a cada
// tique, mas a tela só é redesenhada a cada 10s; volta ao normal na hora em que ela reaparece.
let hubOnScreen = true;
let lastHiddenRenderAt = 0;
const HIDDEN_RENDER_EVERY_MS = 10_000;
let pollInFlight = false;
function snapshotScope() {
    const editingSettings = Boolean($('automationSettings')?.open);
    return {
        activeAccount,
        settingsAccount: editingSettings ? configAccount() : null,
        liteOnly: !hubOnScreen || (viewMode === 'grid' && !editingSettings),
    };
}
function sameSnapshotScope(scope) {
    const current = snapshotScope();
    return current.activeAccount === scope.activeAccount
        && current.settingsAccount === scope.settingsAccount
        && current.liteOnly === scope.liteOnly;
}
// O processo principal só reenvia o que mudou: a cada pedido a tela diz o hash dos blocos grandes que já
// tem (`__h` do snapshot anterior) e recebe `{ __same: 1 }` no lugar dos que continuam iguais.
function snapshotsHave(prev) {
    const have = {};
    for (const [acc, snap] of Object.entries(prev || {})) {
        const hashes = snap?.__h;
        if (!hashes || typeof hashes !== 'object') continue;
        const known = {};
        for (const [path, hash] of Object.entries(hashes)) {
            const parts = path.split('.');
            let block = snap;
            for (let i = 0; i < parts.length && block != null; i++) block = block[parts[i]];
            if (block !== undefined) known[path] = hash; // só afirma o que de fato guarda
        }
        have[acc] = known;
    }
    return have;
}
function hydrateSnapshots(prev, next) {
    const isSame = (value) => value !== null && typeof value === 'object' && value.__same === 1;
    const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    const hydrateLevel = (oldObj, nextObj, depth) => {
        for (const [key, value] of Object.entries(nextObj)) {
            if (key === '__h') continue;
            if (isSame(value)) {
                nextObj[key] = oldObj?.[key];
            } else if (depth < 2 && isPlain(value)) {
                hydrateLevel(oldObj?.[key], value, depth + 1);
            }
        }
    };
    for (const [acc, snap] of Object.entries(next || {})) {
        if (!isPlain(snap)) continue;
        hydrateLevel(prev?.[acc], snap, 0);
        if (!isPlain(snap.__h) && isPlain(prev?.[acc]?.__h)) {
            snap.__h = { ...prev[acc].__h };
        }
    }
    return next;
}
async function pollSnapshots() {
    // Um pedido por vez: se o anterior ainda não voltou (conta pesada, máquina ocupada), não empilha outro.
    if (pollInFlight) return;
    pollInFlight = true;
    try {
        const prev = snapshots;
        const scope = snapshotScope();
        const next = await window.pokeHub.getAllSnapshots({ ...scope, dedupe: true, have: snapshotsHave(prev) });
        if (snapshots !== prev || !sameSnapshotScope(scope)) return;
        snapshots = hydrateSnapshots(prev, next);
        processActivityToasts(snapshots);
        if (!hubOnScreen) {
            const now = Date.now();
            if (now - lastHiddenRenderAt < HIDDEN_RENDER_EVERY_MS) return;
            lastHiddenRenderAt = now;
        }
        renderAll();
        updateOnboardingBanner();
        if ($('onboardingWizard')?.open && obState.step === 2) updateOnboardingStatus1();
    } catch {
        // aguarda proximo ciclo
    } finally {
        pollInFlight = false;
    }
}

const pendingGameSessionReset = new Set();

async function resetAccountSessionFull(acc) {
    const num = Number(acc || activeAccount);
    await sendAction('reset-stats', { full: true, clearEvents: true }, num);
    const base = toastBaselineByAcc[num];
    if (base) {
        base.lastSig = '';
        base.lastRareKey = 0;
        base.lastDropKey = 0;
        base.lastOwnShinyTs = 0;
        base.lastColCatchTs = 0;
        base.lastCatchId = 0;
    }
    window.hubUi?.clearAccountSessionUi?.(num);
    const wv = webviews.get(num);
    if (wv) {
        try {
            await wv.executeJavaScript('window.__pbHubResetGameSession && window.__pbHubResetGameSession()');
        } catch {
            // segue mesmo se o jogo ainda estiver carregando
        }
    } else {
        pendingGameSessionReset.add(num);
    }
}

async function confirmAndResetAccountSession(acc = activeAccount) {
    const num = Number(acc || activeAccount);
    const accepted = await nexoConfirm({
        title: 'Zerar sessão',
        message: 'Zera os contadores, drops, eventos do Hub, a sessão do jogo e as capturas do jogo desta conta. Isso não pode ser desfeito.',
        confirmLabel: 'Zerar sessão',
        danger: true,
    });
    if (!accepted) return false;
    await resetAccountSessionFull(num);
    showToast({
        kind: 'ok',
        title: 'Sessão zerada',
        text: 'Contadores, eventos do Hub, sessão e capturas do jogo zerados.',
        account: num,
    });
    return true;
}

window.nexoResetAccountSession = confirmAndResetAccountSession;

async function confirmAndResetAllSessions() {
    const affected = ACCOUNTS.map((acc) => `Conta ${acc} · ${accountNick(acc)}`);
    const accepted = await nexoConfirm({
        title: 'Zerar sessão (4 contas)',
        message: ['Zera os contadores, drops, eventos do Hub, a sessão do jogo e as capturas do jogo. Isso não pode ser desfeito.', ...affected],
        confirmLabel: 'Zerar todas',
        danger: true,
    });
    if (!accepted) return false;
    await Promise.all(ACCOUNTS.map((acc) => resetAccountSessionFull(acc)));
    showToast({
        kind: 'ok',
        title: 'Sessão zerada',
        text: 'Contadores, eventos do Hub, sessão e capturas do jogo zerados nas 4 contas.',
    });
    return true;
}

function wireEvents() {
    const farmAlertForm = $('farmAlertForm');
    farmAlertForm.addEventListener('input', ({ target }) => { if (target.type === 'number') target.dataset.editing = '1'; });
    farmAlertForm.addEventListener('focusout', ({ target }) => { delete target.dataset.editing; });
    farmAlertForm.addEventListener('change', onFarmAlertChange);
    wireAuctionCard();
    const updPop = $('updatePopover');
    const updToggle = $('btnUpdateToggle');
    const setUpdateOpen = (open) => {
        if (!updPop || !updToggle) return;
        updPop.classList.toggle('hidden', !open);
        updToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    $('btnDiscord')?.addEventListener('click', (ev) => {
        const url = ev.currentTarget.dataset.url;
        if (url) void window.pokeHub.openExternal?.(url, activeAccount);
    });

    const support = $('pixSupport');
    const pixKey = support?.dataset?.pixKey?.trim() || '';
    const intlUrl = support?.dataset?.intlUrl?.trim() || '';
    const binanceUrl = support?.dataset?.binanceUrl?.trim() || '';
    let setPixOpen = () => {};
    if (support && (pixKey || intlUrl)) {
        support.classList.remove('hidden');
        if (pixKey) setText($('pixKey'), pixKey);
        if (intlUrl) setText($('intlUrlCode'), intlUrl);
        if (binanceUrl) setText($('binanceUrlCode'), binanceUrl);
        const pop = $('pixPopover');
        const toggleBtn = $('btnPixToggle');
        const selectSupportTab = (tab) => {
            const shown = (tab === 'intl' && intlUrl) || (tab === 'binance' && binanceUrl) ? tab : 'pix';
            $('supportPanePix')?.classList.toggle('hidden', shown !== 'pix');
            $('supportPaneIntl')?.classList.toggle('hidden', shown !== 'intl');
            $('supportPaneBinance')?.classList.toggle('hidden', shown !== 'binance');
            pop.querySelectorAll('[data-support-tab]').forEach((b) => {
                const on = b.dataset.supportTab === shown;
                b.classList.toggle('active', on);
                b.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            $('pixStatus').textContent = '';
        };
        selectSupportTab((window.nexoI18n?.getLang?.() || 'pt-BR') === 'en' ? 'intl' : 'pix');
        window.addEventListener('nexo:lang-change', (ev) => {
            if (pop.classList.contains('hidden')) {
                selectSupportTab(ev.detail?.lang === 'en' ? 'intl' : 'pix');
            }
        });
        setPixOpen = (open) => {
            pop.classList.toggle('hidden', !open);
            toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (!open) $('pixStatus').textContent = '';
        };
        toggleBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const next = pop.classList.contains('hidden');
            setUpdateOpen(false);
            if (next) selectSupportTab((window.nexoI18n?.getLang?.() || 'pt-BR') === 'en' ? 'intl' : 'pix');
            setPixOpen(next);
        });
        pop.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const tabBtn = ev.target.closest('[data-support-tab]');
            if (tabBtn) selectSupportTab(tabBtn.dataset.supportTab);
        });
        if (!hubHook('isPopout')) {
            window.nexoSupport?.start({
                stack: $('toastStack'),
                openSupport: () => { if (pop.classList.contains('hidden')) toggleBtn.click(); },
                ready: () => toastsEnabled && hubOnScreen && !document.hidden && readObDone() && !document.querySelector('dialog[open]'),
            });
        }
        $('copyPix').onclick = async () => {
            try {
                await navigator.clipboard.writeText(pixKey);
                setText($('pixStatus'), 'Chave Pix copiada ✓');
            } catch {
                setText($('pixStatus'), 'Selecione a chave para copiar.');
            }
        };
        $('btnSupportIntlOpen')?.addEventListener('click', () => {
            if (intlUrl) void window.pokeHub.openExternal?.(intlUrl);
        });
        $('copyIntlUrl')?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(intlUrl);
                setText($('pixStatus'), 'Link copiado ✓');
            } catch {
                setText($('pixStatus'), 'Selecione o link para copiar.');
            }
        });
        $('copyBinance')?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(binanceUrl);
                setText($('pixStatus'), 'Link copiado ✓');
            } catch {
                setText($('pixStatus'), 'Selecione o link para copiar.');
            }
        });
    }

    if (updToggle && updPop) {
        updToggle.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const next = updPop.classList.contains('hidden');
            setPixOpen(false);
            setUpdateOpen(next);
        });
        updPop.addEventListener('click', (ev) => ev.stopPropagation());
        $('chkMainSync')?.addEventListener('change', (ev) => {
            void window.pokeHub.setMainSync(ev.target.checked).then(renderUpdateUi).catch(() => {});
        });
        $('btnUpdateCheck')?.addEventListener('click', () => {
            void window.pokeHub.checkUpdate().then(renderUpdateUi)
                .catch(() => updateCallFailed('A busca por atualização falhou. Tente de novo em alguns minutos.'));
        });
        const install = () => void window.pokeHub.installUpdate()
            .catch(() => updateCallFailed('A atualização não começou. Tente de novo ou reabra o Hub.'));
        $('btnUpdateInstall')?.addEventListener('click', install);
        $('btnBannerInstall')?.addEventListener('click', install);
        $('btnBannerNotes')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setPixOpen(false);
            setUpdateOpen(true);
        });
        $('btnBannerLater')?.addEventListener('click', () => {
            const st = currentUpdateState || {};
            if (st.hasUpdate) writeUpdateSnooze(st.updateId || st.latestVersion);
            else if (st.mainReady?.sha) writeUpdateSnooze(`main:${st.mainReady.sha}`);
            updateDoneBannerDismissed = true;
            renderUpdateBanner(st);
        });
        if (typeof window.pokeHub.onUpdateOpen === 'function') {
            window.pokeHub.onUpdateOpen(() => {
                setPixOpen(false);
                setUpdateOpen(true);
            });
        }
        $('btnUpdateOpenRelease')?.addEventListener('click', () => {
            const url = currentUpdateState?.releaseUrl || 'https://github.com/felipegakkeku/nexo-pokebot/releases/latest';
            void window.pokeHub.openExternal(url, activeAccount);
        });
    }

    document.addEventListener('click', () => {
        setPixOpen(false);
        setUpdateOpen(false);
    });
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
            setPixOpen(false);
            setUpdateOpen(false);
        }
    });

    applyToastPosition();
    const toastChk = $('cToastEnabled');
    if (toastChk) {
        toastChk.checked = toastsEnabled;
        toastChk.addEventListener('change', () => {
            let preferred = 'top-right';
            try {
                const stored = localStorage.getItem('nexo_toast_pos');
                if (stored && ['top-right', 'top-center', 'bottom-right'].includes(stored)) {
                    preferred = stored;
                }
            } catch { /* ignora storage bloqueado */ }
            setToastPos(toastChk.checked ? preferred : 'off');
        });
    }
    $('toastPosSeg')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-toast-pos]');
        if (!btn) return;
        setToastPos(btn.dataset.toastPos || 'top-right');
    });
    document.querySelectorAll('.acc-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const acc = Number(btn.dataset.acc);
            focusAccountInGrid(acc);
            selectAccount(acc);
        });
    });

    document.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => selectViewMode(btn.dataset.view));
    });
    $('viewModeSelect')?.addEventListener('change', (ev) => selectViewMode(ev.target.value));
    $('compactViewSelect')?.addEventListener('change', (ev) => selectViewMode(ev.target.value));
    $('btnOrganizeCards')?.addEventListener('click', (ev) => {
        const editing = document.body.classList.toggle('organizing-cards');
        ev.currentTarget.setAttribute('aria-pressed', String(editing));
        $('btnResetAccountLayout').hidden = !editing;
        if (!editing) document.querySelectorAll('.card-move[open]').forEach((menu) => { menu.open = false; });
    });
    $('btnResetAccountLayout')?.addEventListener('click', () => {
        hubHook('resetAccountLayout');
        const defaults = makeDefaultSlotSidebars();
        for (const view of ['split', 'grid']) slotSidebarState[view][activeAccount] = defaults[view][activeAccount];
        saveSlotSidebarState();
        applySummaryLayout();
    });

    document.querySelectorAll('.subtab').forEach((btn) => {
        btn.addEventListener('click', () => setSubtab(btn.dataset.subtab));
    });

    const ecoTrigger = $('btnAllHeadless');
    const ecoDialog = $('ecoConfirm');
    const ecoConfirm = $('btnConfirmEco');
    if (ecoTrigger && ecoDialog && ecoConfirm) {
        let selection = [];
        ecoTrigger.addEventListener('click', () => {
            selection = ecoAccounts();
            setText($('ecoConfirmSummary'), selection.length
                ? 'O jogo fecha e a conta continua farmando sem ele, com menos memória.'
                : (webviews.size
                    ? 'As contas com jogo aberto usam as automações do jogo e precisam dele. Desligue a opção para usar o Modo Eco.'
                    : 'Nenhum jogo está aberto. Para farmar no Modo Eco, use Iniciar na conta.'));
            $('ecoConfirmAccounts').replaceChildren(...selection.map(({ acc, startHeadless }) => {
                const entry = document.createElement('li');
                const state = startHeadless ? 'continua farmando no Modo Eco'
                    : snapshots[acc]?.status === 'paused' ? 'continua pausada' : 'precisa conectar de novo para farmar';
                const nick = accountNick(acc);
                const label = nick === `Conta ${acc}` ? nick : `Conta ${acc} · ${nick}`;
                entry.textContent = `${label} · ${state}`;
                return entry;
            }));
            ecoConfirm.hidden = !selection.length;
            setText($('btnCancelEco'), selection.length ? 'Cancelar' : 'Fechar');
            ecoDialog.showModal();
        });
        ecoConfirm.addEventListener('click', async () => {
            if (ecoTrigger.disabled || !ecoDialog.open || !selection.length) return;
            const accounts = selection;
            ecoTrigger.disabled = true;
            ecoDialog.close();
            try {
                await closeAllEmbeddedToHeadless(accounts);
            } finally {
                ecoTrigger.disabled = false;
                if (document.activeElement === document.body) ecoTrigger.focus();
            }
        });
    }
    $('btnTray').addEventListener('click', () => window.pokeHub.minimizeToTray());
    $('btnAwake').addEventListener('click', async () => {
        await savePerformance(() => window.pokeHub.setAwake(!awakeEnabled), syncAwakeUi);
    });
    $('btnAutoStart')?.addEventListener('click', async () => {
        if (typeof window.pokeHub.setAutoStart !== 'function') return;
        const next = await savePerformance(() => window.pokeHub.setAutoStart({ enabled: !autoStartState.enabled }), syncAutoStartUi);
        if (next?.ok === false && next?.error) {
            showToast({ kind: 'warn', title: 'Iniciar com o Windows', text: next.error });
        }
    });
    $('btnAutoStartMin')?.addEventListener('click', async () => {
        if (typeof window.pokeHub.setAutoStart !== 'function' || !autoStartState.enabled) return;
        await savePerformance(() => window.pokeHub.setAutoStart({
            enabled: true,
            startMinimized: !autoStartState.startMinimized,
        }), syncAutoStartUi);
    });

    $('btnStartHeadless').addEventListener('click', async () => {
        await runAccountAction(activeAccount, webviews.has(activeAccount) ? 'eco' : 'start');
    });

    $('btnToggleEmbedded').addEventListener('click', async () => {
        if (webviews.has(activeAccount)) {
            if (viewMode === 'panel-only') {
                setViewMode('split');
                return;
            }
            await runAccountAction(activeAccount, 'eco');
        } else {
            if (viewMode === 'panel-only' || viewMode === 'panels-grid') setViewMode('split');
            await runAccountAction(activeAccount, 'game');
        }
    });

    $('btnPause').addEventListener('click', async () => {
        await runAccountAction(activeAccount, 'pause');
    });

    $('btnOpenWeb').addEventListener('click', () => void runGameAction('open-panel'));

    $('btnChangeHunt').addEventListener('click', async () => {
        const acc = configAccount();
        const picker = $('huntSelect');
        if (!picker || Number(picker.dataset.account) !== acc) return;
        const slug = window.nexoSearchPicker.value(picker, true);
        if (!slug || huntChangesPending.has(acc)) return;
        huntChangesPending.add(acc);
        refreshHuntAndCenterButtons();
        try {
            await runGameAction('set-hunt', { slug }, 'Pedido de troca de hunt', acc);
        } finally {
            huntChangesPending.delete(acc);
            refreshHuntAndCenterButtons();
        }
    });
    $('cShinyBuffHunt')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { shinyBuffHuntEnabled: ev.target.checked } }));
    $('shinyBuffHuntSelect')?.addEventListener('change', (ev) => {
        const slug = window.nexoSearchPicker.value(ev.target, true);
        if (slug) sendConfigAction('set-config', { config: { shinyBuffHuntSlug: slug, shinyBuffHuntEnabled: true } });
    });
    $('btnGoCenter').addEventListener('click', () => void runConfigAction('go-center'));
    $('btnCancelPendingHunt').addEventListener('click', () => void runConfigAction('cancel-pending-hunt'));
    $('colModeRow')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-col-mode]');
        if (!btn) return;
        const nextMode = btn.dataset.colMode || 'off';
        if ($('cFarmObjective')) $('cFarmObjective').value = nextMode;
        renderConfigModePreview();
        setConfigDirty(true);
        renderAccountSettings();
    });
    $('huntGuideRow')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-guide-mode]');
        if (!btn) return;
        const mode = ['off', 'notify', 'auto'].includes(btn.dataset.guideMode) ? btn.dataset.guideMode : 'off';
        // Desligar para tudo: acompanhamento do /hunt e objetivo de coleção (que também troca o mapa)
        const config = mode === 'off' ? { huntGuideMode: 'off', farmObjective: 'off' } : { huntGuideMode: mode };
        if ($('cGuideMode')) $('cGuideMode').value = mode;
        if (config.farmObjective && $('cFarmObjective')) $('cFarmObjective').value = config.farmObjective;
        renderConfigModePreview();
        setConfigDirty(true, mode !== 'auto');
        renderAccountSettings();
    });
    $('colFocusSelect')?.addEventListener('change', (ev) => {
        const nextFocus = ev.target.value || 'xp';
        if ($('cFarmObjectiveFocus')) $('cFarmObjectiveFocus').value = nextFocus;
        setConfigDirty(true);
        renderAccountSettings();
    });
    $('cGuideSource').addEventListener('change', () => setConfigDirty(true));
    $('btnRefreshTopCatch')?.addEventListener('click', () => void runGameAction('refresh-topcatch'));

    $('btnResetSessionQuick')?.addEventListener('click', () => void confirmAndResetAccountSession(activeAccount));
    $('btnGridResetAll')?.addEventListener('click', () => {
        $('gridActionsMenu')?.hidePopover?.();
        void confirmAndResetAllSessions();
    });
    $('dropFilterBar').addEventListener('click', async (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        if (btn.id === 'btnRestoreDrops') {
            await sendAction('set-config', { config: { dropHideItems: [] } });
            return;
        }
        const cat = btn.dataset.dropCat;
        if (!cat) return;
        const cur = new Set(snapshots[activeAccount]?.drops?.hiddenCategories || ['stone']);
        if (cur.has(cat)) cur.delete(cat);
        else cur.add(cat);
        await sendAction('set-config', { config: { dropHideCategories: [...cur] } });
    });
    $('dropsGrid').addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-hide-drop]');
        if (!btn) return;
        const key = btn.dataset.hideDrop;
        if (!key) return;
        const cur = new Set(snapshots[activeAccount]?.drops?.hiddenItems || []);
        cur.add(key);
        await sendAction('set-config', { config: { dropHideItems: [...cur] } });
    });
    $('btnRestockNow').addEventListener('click', () => void runGameAction('restock-now'));
    $('btnPassNow').addEventListener('click', () => void runGameAction('claim-pass'));
    $('btnPreyNow').addEventListener('click', () => void runGameAction('roll-prey'));
    $('btnLivesNow').addEventListener('click', () => void runGameAction('run-lives'));
    $('btnOpenLives').addEventListener('click', () => void runGameAction('open-lives'));
    window.nexoHello?.start({
        account: () => activeAccount,
        lives: (acc) => snapshots[acc]?.lives || {},
        openChat: async (url, acc) => Boolean((await runGameAction('open-live-chat', { url }, '', acc))?.ok),
        remind: hubHook('isPopout') ? null : (accounts) => {
            const t = (s) => window.nexoI18n?.t(s) || s;
            const body = `${t('Hora do salve. O texto já está pronto na caixa.')} ${accounts.map((acc) => `#${acc} ${accountNick(acc)}`).join(', ')}`;
            const goTo = () => { window.focus(); selectAccount(accounts[0]); setSubtab('lives'); };
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                new Notification(t('Salve nas lives'), { body }).onclick = goTo;
            } else showToast({ kind: 'info', title: 'Salve nas lives', text: body, account: accounts[0] });
        },
    });
    $('chatReminder')?.addEventListener('change', event => {
        clearInterval(chatReminderTimer);
        chatReminderTimer = null;
        const note = $('chatReminderNote');
        setText(note, event.target.checked ? 'Próximo lembrete em 20 minutos.' : '');
        if (event.target.checked) chatReminderTimer = setInterval(() => {
            if (!note || !note.isConnected) {
                clearInterval(chatReminderTimer);
                chatReminderTimer = null;
                return;
            }
            setText(note, 'Hora de visitar o chat. Escolha um canal ao vivo.');
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                new Notification('Lives do Nexo PokeBot', { body: note.textContent }).onclick = () => { window.focus(); setSubtab('lives'); };
            }
        }, 20 * 60 * 1000);
    });

    const onCfgZoneChange = (ev) => {
        if (ev.target?.id === 'cNativeHeal') syncNativeHealKeep();
        setConfigDirty(true);
        renderConfigModePreview();
        const target = ev.target;
        if (!target || target.tagName !== 'INPUT') return;
        if (target.id === 'cEconomy' && target.checked) {
            showToast({
                kind: 'warn',
                title: 'Atenção: Economia do servidor',
                text: 'Com a economia do servidor, a captura pode perder alguns Pokémon caídos.',
                account: configAccount(),
            });
        } else if (target.id === 'cEconomyPingOnly' && target.checked) {
            showToast({
                kind: 'error',
                title: 'Atenção: Modo Somente Ping',
                text: 'Captura, reposição, Passe, Prey e troca de hunt ficam pausados. Só a conexão e as lives continuam.',
                account: configAccount(),
            });
        } else if (target.id === 'cCaidos' && !target.checked) {
            showToast({
                kind: 'warn',
                title: 'Captura automática desmarcada',
                text: 'O bot não joga mais Pokébolas, nem em Shiny.',
                account: configAccount(),
            });
        }
    };
    document.querySelectorAll('.cfg-zone').forEach((zone) => {
        zone.addEventListener('change', onLivePriorityChange);
        zone.addEventListener('change', onCfgZoneChange);
        zone.addEventListener('input', () => setConfigDirty(true));
    });
    $('btnSaveCfg').addEventListener('click', saveConfig);

    // Treinador (Exp. Share + Casas)
    $('cUseGameAutomations')?.addEventListener('change', async (ev) => {
        const box = ev.target;
        const on = box.checked;
        box.disabled = true;
        try {
            const res = await sendConfigAction('set-config', { config: { useGameAutomations: on } });
            if (!res?.ok) box.checked = !on;
        } finally {
            box.disabled = false;
        }
    });
    $('gameAutosList')?.addEventListener('click', onGameAutoSwitch);
    $('gameAutosList')?.addEventListener('change', onGameAutoMode);
    $('btnGameApplyOpen')?.addEventListener('click', openGameApply);
    $('gameApplyForm')?.addEventListener('submit', (ev) => void sendGameApply(ev));
    $('gameApplyForm')?.addEventListener('change', renderGameApply);
    $('btnGameApplyClose')?.addEventListener('click', () => $('gameApplyDialog').close());
    $('gameApplyDialog')?.addEventListener('close', () => { if (gameApplyRun) gameApplyRun.stopped = true; });
    $('btnGameAutosOpen')?.addEventListener('click', () => void runAccountAction(configAccount(), 'game'));
    $('cTrainerEnabled')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerEnabled: ev.target.checked } }));
    $('cTrainerUseExpShare')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerUseExpShare: ev.target.checked } }));
    $('cTrainerUseHouses')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerUseHouses: ev.target.checked } }));
    $('cTrainerUseTeamSlots')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerUseTeamSlots: ev.target.checked } }));
    $('cTrainerTeamPullCollection')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerTeamPullCollection: ev.target.checked } }));
    $('cTrainerAutoEvolve')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerAutoEvolve: ev.target.checked } }));
    $('cTrainerMode')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerMode: ev.target.value } }));
    $('cTrainerStep')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerStepLevels: Number(ev.target.value) || 50 } }));
    $('cTrainerTeamTarget')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerTeamTargetLevel: Number(ev.target.value) || 200 } }));
    $('cTrainerAutoCollection')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerAutoCollection: ev.target.checked } }));
    $('cTrainerAutoTarget')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerAutoTarget: Number(ev.target.value) || 200 } }));
    $('cTrainerAutoMinNota')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { trainerAutoMinNota: Number(ev.target.value) || 0 } }));
    $('btnTrainerAdd')?.addEventListener('click', async () => {
        const idRaw = window.nexoSearchPicker.value($('trainerPokeSelect'), true);
        const targetLvl = Math.max(2, Math.floor(Number($('trainerTargetLvl')?.value || 200) || 200));
        if (!idRaw) return;
        const acc = configAccount();
        const tr = snapshots[acc]?.xpTrainer;
        const pk = (tr?.availablePokemons || []).find((p) => String(p.id) === String(idRaw));
        const curQueue = [...(snapshots[acc]?.config?.trainerQueue || [])];
        if (curQueue.some((q) => String(q.pokemonId) === String(idRaw))) return;
        curQueue.push({
            pokemonId: pk ? pk.id : (Number.isFinite(Number(idRaw)) ? Number(idRaw) : idRaw),
            name: pk?.name || '',
            speciesId: pk?.speciesId ?? null,
            targetLevel: targetLvl,
        });
        await sendAction('set-config', { config: { trainerQueue: curQueue } }, acc);
    });
    $('trainerQueueList')?.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-tr-act]');
        if (!btn) return;
        const act = btn.dataset.trAct;
        const idStr = String(btn.dataset.trId || '');
        const acc = configAccount();
        const curQueue = [...(snapshots[acc]?.config?.trainerQueue || [])];
        const idx = curQueue.findIndex((q) => String(q.pokemonId) === idStr);
        if (idx === -1) {
            // Item automatico da Colecao: remover = dispensar do treino automatico
            if (act === 'del') {
                const skip = [...(snapshots[acc]?.config?.trainerAutoSkip || []).map(String), idStr];
                await sendAction('set-config', { config: { trainerAutoSkip: skip } }, acc);
            }
            return;
        }
        if (act === 'del') curQueue.splice(idx, 1);
        else if (act === 'up' && idx > 0) [curQueue[idx - 1], curQueue[idx]] = [curQueue[idx], curQueue[idx - 1]];
        else if (act === 'down' && idx < curQueue.length - 1) [curQueue[idx + 1], curQueue[idx]] = [curQueue[idx], curQueue[idx + 1]];
        else return;
        await sendAction('set-config', { config: { trainerQueue: curQueue } }, acc);
    });

    // Sniper do Mercado
    $('cSniperEnabled')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { sniperEnabled: ev.target.checked } }));
    $('cSniperHideLotteryPopup')?.addEventListener('change', (ev) => applyConfigTo(configAccount(), { sniperHideLotteryPopup: ev.target.checked }));
    for (const [id, key] of SNIPER_NOTIFY_FIELDS) {
        $(id)?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { [key]: ev.target.checked } }));
    }
    $('cAdvisorEnabled')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { advisorEnabled: ev.target.checked } }));
    $('cDropRoute')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { dropRouteEnabled: ev.target.checked } }));
    $('cDropSellMarket')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { dropSellMarket: ev.target.checked } }));
    for (const [id, key] of DROP_FIELDS) {
        $(id)?.addEventListener('change', (ev) => {
            const n = Number(ev.target.value);
            if (Number.isFinite(n)) sendConfigAction('set-config', { config: { [key]: n } });
        });
    }
    for (const [id, key] of DROP_SELECTS) {
        $(id)?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { [key]: ev.target.value } }));
    }
    const rerenderAdvisor = () => {
        lastAdvisorSig = '';
        refreshAdvisorLists();
        const acc = configAccount();
        if (snapshots[acc]) renderAdvisorCard(snapshots[acc], acc);
    };
    $('advisorPokeFilter')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-adv-filter]');
        if (!btn) return;
        advisorFilter = btn.dataset.advFilter;
        advisorShowAll = false;
        rerenderAdvisor();
    });
    $('btnAdvisorMore')?.addEventListener('click', () => {
        advisorShowAll = !advisorShowAll;
        rerenderAdvisor();
    });

    $('xpGoalTargetInput')?.addEventListener('input', (ev) => {
        const acc = configAccount();
        const n = Math.floor(Number(ev.target.value) || 0);
        if (n > 0) xpGoalTargetByAcc[acc] = n;
        else delete xpGoalTargetByAcc[acc];
        if (snapshots[acc]) renderXpGoalBox(snapshots[acc], acc);
    });

    const setGuideToolsTab = (tabName) => {
        const map = { price: 'gtPanePrice', compare: 'gtPaneCompare', pvp: 'gtPanePvp', radar: 'gtPaneRadar', items: 'gtPaneItems' };
        for (const [k, paneId] of Object.entries(map)) {
            $(paneId)?.classList.toggle('hidden', k !== tabName);
        }
        document.querySelectorAll('#gtTabs [data-gt-tab]').forEach((b) => {
            const on = b.dataset.gtTab === tabName;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        if (tabName === 'items' && !lastItemMarket) void refreshItemMarket();
        if (tabName === 'radar' && !lastDemandRadar && window.pokeHub?.getDemandRadar) {
            const acc = configAccount();
            void window.pokeHub.getDemandRadar(acc).then((r) => {
                if (r && acc === configAccount()) renderDemandRadarList(r);
            }).catch(() => {});
        }
    };

    initPriceList();
    $('gtTabs')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-gt-tab]');
        if (btn) setGuideToolsTab(btn.dataset.gtTab);
    });

    const parseSpeciesIdInput = (el, acc = configAccount()) => {
        if (!el) return 0;
        const picked = Number(window.nexoSearchPicker?.value?.(el) || 0);
        if (picked > 0) return picked;
        const m = String(el.value || '').match(/#(\d+)/);
        if (m) return Number(m[1]);
        const nameLow = String(el.value || '').trim().toLowerCase();
        if (!nameLow) return 0;
        const hit = getSniperCatalogs(acc).marketSpecies.find((s) => s.name.toLowerCase() === nameLow);
        return hit ? Number(hit.id) : 0;
    };

    const priceEvidenceHtml = (mk, similar, unit) => {
        const parts = [];
        if (Number(mk?.minPrice) > 0 && Number(mk?.maxPrice) > 0) parts.push(`Faixa ${fmtNum(mk.minPrice)} a ${fmtNum(mk.maxPrice)} ${unit}`);
        for (const v of Array.isArray(similar) ? similar : []) {
            const d = new Date(v.em);
            const dia = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
            parts.push(`${dia} Nv ${fmtNum(v.lv)}${v.pot ? ` P${v.pot}` : ''}: ${fmtNum(v.pr)} ${v.m === 'orb' ? 'gemas' : 'gold'}`);
        }
        return parts.length ? `<div><small>${escapeHtml(parts.join(' · '))}</small></div>` : '';
    };

    const renderPriceResult = (res) => {
        const out = $('gtPriceResult');
        if (!out) return;
        if (!res) {
            setHtml(out, '<span class="hint-text">Não foi possível calcular o preço agora.</span>');
            return;
        }
        const mk = res.market;
        const unit = mk?.currency === 'orb' ? 'gemas' : 'gold';
        const depTxt = res.depotValue ? `Depot: ${fmtNum(res.depotValue)} gold` : '';
        const vsTxt = res.vsDepotPct != null ? ` (${res.vsDepotPct >= 0 ? '+' : ''}${res.vsDepotPct}% vs depot)` : '';
        const finTxt = res.finalForm ? ` · Forma final: ${escapeHtml(res.finalForm.name)} (nota ${res.finalForm.nota != null ? Number(res.finalForm.nota).toFixed(1) : '?'})` : '';
        const megaUnit = res.megaForm?.market?.currency === 'orb' ? 'gemas' : 'gold';
        const megaTxt = res.megaForm
            ? ` · Mega: ${escapeHtml(res.megaForm.name)}${res.megaForm.nota != null ? ` (nota ${Number(res.megaForm.nota).toFixed(1)})` : ''}${res.megaForm.market ? ` ~${fmtNum(res.megaForm.market.fairMedian)} ${megaUnit}` : ''}`
            : '';
        const statusParts = [
            `P${Math.max(1, Math.round(Number(res.potencia) || 1))}`,
            res.iv != null ? `IV ${fmtNum(res.iv)}` : '',
            res.quality != null ? `Q ${Number(res.quality).toFixed(2)}` : '',
            res.nota != null ? `nota ${Number(res.nota).toFixed(1)}` : '',
            res.mega ? 'MEGA' : '',
        ].filter(Boolean).join(' · ');
        if (!mk) {
            setHtml(out, `<b>${res.shiny ? '★ ' : ''}${escapeHtml(res.name)} (Nv ${fmtNum(res.level)}${statusParts ? ` · ${statusParts}` : ''})</b><div><small>Sem vendas comparáveis nos últimos 30 dias · ${depTxt}${finTxt}${megaTxt}</small></div>`);
            return;
        }
        const trTxt = mk.trendPct != null ? `${mk.trendPct >= 0 ? '↑ +' : '↓ '}${mk.trendPct}%` : 'Estável';
        const liqTxt = res.liquidity === 'alta' ? 'Alta' : (res.liquidity === 'media' ? 'Média' : 'Baixa');
        setHtml(out,
            `<div><b>${res.shiny ? '★ ' : ''}${escapeHtml(res.name)} · Nv ${fmtNum(res.level)}${statusParts ? ` · ${statusParts}` : ''}</b> <small>(${mk.sampleCount} vendas · confiança ${mk.confidence}${vsTxt}${finTxt}${megaTxt})</small></div>` +
            `<div class="price-band">` +
            `<div class="price-tier"><small>Venda rápida (líq. ${fmtNum(mk.netQuickSell)})</small><b>${fmtNum(mk.quickSell)} ${unit}</b></div>` +
            `<div class="price-tier"><small>Preço justo (líq. ${fmtNum(mk.netMedian)})</small><b>${fmtNum(mk.fairMedian)} ${unit}</b></div>` +
            `<div class="price-tier"><small>Lucro máx. (líq. ${fmtNum(mk.netMaxProfit)})</small><b>${fmtNum(mk.maxProfit)} ${unit}</b></div>` +
            `<div class="price-tier"><small>Tendência 7d · Liquidez ${liqTxt}</small><b>${escapeHtml(trTxt)} (${res.sales7d}/7d)</b></div></div>` +
            priceEvidenceHtml(mk, res.similarSales, unit));
    };

    const renderCompareResult = (res) => {
        const out = $('gtCmpResult');
        if (!out) return;
        if (!res?.candidate) {
            setHtml(out, '<span class="hint-text">Não foi possível simular a comparação agora.</span>');
            return;
        }
        const scoreCls = res.score >= 8 ? 'good' : (res.score >= 5.5 ? 'mid' : 'bad');
        const fmtD = (v) => (v == null ? '-' : `${v >= 0 ? '+' : ''}${v}%`);
        const pb = res.paybackHours != null ? ` · Payback: ~${formatEtaClient(res.paybackHours)}` : '';
        const fairTxt = res.deltas?.marketFairnessPct != null
            ? ` · ${res.deltas.marketFairnessPct >= 0 ? `${res.deltas.marketFairnessPct}% abaixo da média` : `${-res.deltas.marketFairnessPct}% acima da média`}`
            : '';
        setHtml(out,
            `<div class="roi-head"><b>${res.candidate.shiny ? '★ ' : ''}${escapeHtml(res.candidate.name)} Nv ${fmtNum(res.candidate.level)} vs ${escapeHtml(res.current?.name || 'Ativo')}</b>` +
            `<span class="roi-score-pill ${scoreCls}">ROI ${Number(res.score).toFixed(1)}/10 · ${escapeHtml(res.verdict)}</span></div>` +
            `<div><small>XP/h: <b>${fmtD(res.deltas?.xpDeltaPct)}</b> · Gold/h: <b>${fmtD(res.deltas?.goldDeltaPct)}</b> · Shiny/h: <b>${fmtD(res.deltas?.shinyDeltaPct)}</b> · Frag/h: <b>${fmtD(res.deltas?.fragDeltaPct)}</b>${pb}${fairTxt}</small></div>` +
            `${res.candidate.bestHuntName && res.candidate.bestHuntName !== '-' ? `<div><small>Melhor hunt simulada: ${escapeHtml(res.candidate.bestHuntName)} (Nv ${fmtNum(res.candidate.bestHuntLevel)})</small></div>` : ''}`);
    };

    const runCompareFromForm = async () => {
        const acc = configAccount();
        const speciesId = parseSpeciesIdInput($('gtCmpSpecies'), acc);
        if (!speciesId || !window.pokeHub?.comparePokemon) {
            setHtml($('gtCmpResult'), '<span class="hint-text">Selecione uma espécie válida da lista.</span>');
            return;
        }
        setHtml($('gtCmpResult'), '<span class="hint-text">Simulando comparação...</span>');
        const candidate = {
            speciesId,
            level: Math.max(1, Number($('gtCmpLevel')?.value || 100)),
            nota: $('gtCmpNota')?.value ? Number(String($('gtCmpNota').value).replace(',', '.')) : undefined,
            potencia: Number($('gtCmpPot')?.value || 1),
            shiny: Boolean($('gtCmpShiny')?.checked),
            price: Math.max(0, Number($('gtCmpPrice')?.value || 0)),
            currency: $('gtCmpCurrency')?.value === 'orb' ? 'orb' : 'gold',
        };
        try {
            const res = await window.pokeHub.comparePokemon(acc, candidate);
            if (acc === configAccount()) renderCompareResult(res);
        } catch {
            if (acc === configAccount()) renderCompareResult(null);
        }
    };

    $('btnGtCalcPrice')?.addEventListener('click', async () => {
        const acc = configAccount();
        const speciesId = parseSpeciesIdInput($('gtPriceSpecies'), acc);
        if (!speciesId || !window.pokeHub?.pricePokemon) {
            setHtml($('gtPriceResult'), '<span class="hint-text">Selecione uma espécie válida da lista.</span>');
            return;
        }
        setHtml($('gtPriceResult'), '<span class="hint-text">Calculando faixa de preço...</span>');
        try {
            const ivVal = $('gtPriceIv')?.value ? Number($('gtPriceIv').value) : undefined;
            const qVal = $('gtPriceQuality')?.value ? Number(String($('gtPriceQuality').value).replace(',', '.')) : undefined;
            const res = await window.pokeHub.pricePokemon(acc, {
                speciesId,
                level: Math.max(1, Number($('gtPriceLevel')?.value || 100)),
                nota: $('gtPriceNota')?.value ? Number(String($('gtPriceNota').value).replace(',', '.')) : undefined,
                potencia: Number($('gtPricePot')?.value || 1),
                iv: Number.isFinite(ivVal) ? ivVal : undefined,
                quality: Number.isFinite(qVal) ? qVal : undefined,
                shiny: Boolean($('gtPriceShiny')?.checked),
            });
            if (acc === configAccount()) renderPriceResult(res);
        } catch {
            if (acc === configAccount()) renderPriceResult(null);
        }
    });
    $('btnGtCompare')?.addEventListener('click', () => void runCompareFromForm());
    const renderPvpSimResult = (res) => {
        const out = $('gtPvpResult');
        if (!out) return;
        if (!res?.current || !res?.target) {
            setHtml(out, '<span class="hint-text">Selecione um Pokémon válido ou da conta para simular.</span>');
            return;
        }
        const { current: cur, target: tgt, deltas } = res;
        const fmtPct = (v) => (v >= 0 ? `+${v}%` : `${v}%`);
        const evoTag = res.evolved ? ` -> ${escapeHtml(res.targetSpeciesName)}` : '';
        const tgtPvp = tgt.pvpPower ?? tgt.gymPower;
        const curPvp = cur.pvpPower ?? cur.gymPower;
        const pvpLevel = tgt.pvpLevel ?? tgt.gymLevel;
        const pvpPct = deltas.pvpPowerPct ?? deltas.gymPowerPct;
        let cmpHtml = '';
        if (res.comparison?.b?.target) {
            const cmp = res.comparison;
            const bTgt = cmp.b.target;
            const winSide = cmp.winnerPvp ?? cmp.winnerGym;
            const winLabel = winSide === 'A' ? escapeHtml(res.pokemonName || 'A')
                : (winSide === 'B' ? escapeHtml(res.compareName || 'B') : 'Empate');
            cmpHtml = `<div class="gt-pvp-cmp"><small>Comparação no Nv ${fmtNum(tgt.level)} · vs ${escapeHtml(res.compareName || cmp.b.speciesName)} · Poder no PvE: <b>${fmtNum(bTgt.pvePower)}</b> · Poder no PvP: <b>${fmtNum(bTgt.pvpPower ?? bTgt.gymPower)}</b> (${cmp.pvpRatioPct ?? cmp.gymRatioPct}%) · Vencedor PvP: <b>${winLabel}</b></small></div>`;
        }
        setHtml(out,
            `<div class="roi-head"><b>${escapeHtml(res.pokemonName || res.speciesName)}${evoTag} · Nv ${fmtNum(cur.level)} -> Nv ${fmtNum(tgt.level)}</b></div>` +
            `<div class="price-band">` +
            `<div class="price-tier"><small>Poder no PvE (${fmtPct(deltas.pvePowerPct)})</small><b>${fmtNum(tgt.pvePower)}</b><small>atual: ${fmtNum(cur.pvePower)}</small></div>` +
            `<div class="price-tier"><small>Poder no PvP (${fmtPct(pvpPct)})</small><b>${fmtNum(tgtPvp)}</b><small>atual: ${fmtNum(curPvp)} · conta como Nv ${fmtNum(pvpLevel)}</small></div>` +
            `</div>${cmpHtml}`);
    };
    $('gtPvpAccountPoke')?.addEventListener('change', (ev) => {
        const val = ev.target.value;
        const hasAcc = Boolean(val);
        $('gtPvpManualFields')?.classList.toggle('hidden', hasAcc);
        $('gtPvpShiny')?.closest('label')?.classList.toggle('hidden', hasAcc);
        if (hasAcc) {
            const curSnap = snapshots[configAccount()];
            const accPoke = [...getTeamChoices(curSnap), ...(curSnap?.xpTrainer?.availablePokemons || [])].find((p) => String(p.id) === String(val));
            const curLv = Number(accPoke?.level || 0);
            const tgtInput = $('gtPvpTargetLevel');
            if (tgtInput && curLv > 0 && Number(tgtInput.value || 0) <= curLv) {
                tgtInput.value = String(Math.min(99999, curLv + 100));
            }
        }
    });
    $('gtPvpPresets')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button');
        const input = $('gtPvpTargetLevel');
        if (!btn || !input) return;
        if (btn.dataset.pvpDelta) {
            const accId = $('gtPvpAccountPoke')?.value;
            const curSnap = snapshots[configAccount()];
            const accPoke = accId ? [...getTeamChoices(curSnap), ...(curSnap?.xpTrainer?.availablePokemons || [])].find((p) => String(p.id) === String(accId)) : null;
            const baseLv = accPoke ? Number(accPoke.level || 1) : Number($('gtPvpCurrentLevel')?.value || 1);
            input.value = String(Math.min(99999, Math.max(1, Math.floor((Number(input.value) || baseLv) + Number(btn.dataset.pvpDelta)))));
        } else if (btn.dataset.pvpLevel) {
            input.value = btn.dataset.pvpLevel;
        }
    });
    $('btnGtCalcPvp')?.addEventListener('click', async () => {
        const acc = configAccount();
        const pokemonId = $('gtPvpAccountPoke')?.value || '';
        const speciesId = pokemonId ? 0 : parseSpeciesIdInput($('gtPvpSpecies'), acc);
        if ((!pokemonId && !speciesId) || !window.pokeHub?.simulatePvpLevel) {
            setHtml($('gtPvpResult'), '<span class="hint-text">Selecione um Pokémon válido ou da conta para simular.</span>');
            return;
        }
        setHtml($('gtPvpResult'), '<span class="hint-text">Simulando poder PvP...</span>');
        try {
            const res = await window.pokeHub.simulatePvpLevel(acc, {
                pokemonId: pokemonId || undefined,
                speciesId: speciesId || undefined,
                level: Math.max(1, Number($('gtPvpCurrentLevel')?.value || 1)),
                targetLevel: Math.max(1, Number($('gtPvpTargetLevel')?.value || 1000)),
                potencia: Number($('gtPvpPot')?.value || 4),
                quality: Number($('gtPvpQual')?.value || 1.5),
                iv: Number($('gtPvpIv')?.value || 150),
                shiny: pokemonId ? undefined : Boolean($('gtPvpShiny')?.checked),
                desmoralizado: (pokemonId && !$('gtPvpDesmoralizado')?.checked) ? undefined : Boolean($('gtPvpDesmoralizado')?.checked),
                simulateFinalEvo: Boolean($('gtPvpSimEvo')?.checked),
                extraRefineAll: Math.max(0, Math.floor(Number($('gtPvpExtraRefine')?.value || 0))),
                comparePokemonId: $('gtPvpComparePoke')?.value || undefined,
            });
            if (acc === configAccount()) renderPvpSimResult(res);
        } catch {
            if (acc === configAccount()) renderPvpSimResult(null);
        }
    });
    $('btnGtItemsRefresh')?.addEventListener('click', () => void refreshItemMarket());
    $('gtItemsDays')?.addEventListener('change', () => void refreshItemMarket());
    $('btnGtRadarRefresh')?.addEventListener('click', async () => {
        if (!window.pokeHub?.getDemandRadar) return;
        const acc = configAccount();
        const r = await window.pokeHub.getDemandRadar(acc).catch(() => null);
        if (acc === configAccount()) renderDemandRadarList(r);
    });
    $('gtRadarList')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-wishlist-toggle]');
        if (!btn) return;
        const id = Number(btn.dataset.wishlistToggle || 0);
        const name = btn.dataset.wishlistName || `#${id}`;
        if (!id) return;
        const list = readWishlist();
        const exists = list.some((w) => Number(w.id) === id);
        saveWishlist(exists ? list.filter((w) => Number(w.id) !== id) : [...list, { id, name }]);
        renderDemandRadarList(lastDemandRadar);
    });
    $('gtWishlistBar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-wishlist-remove]');
        if (!btn) return;
        const id = Number(btn.dataset.wishlistRemove || 0);
        saveWishlist(readWishlist().filter((w) => Number(w.id) !== id));
        renderDemandRadarList(lastDemandRadar);
    });
    $('sniperHitsList')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-cmp-species]');
        if (!btn) return;
        const accEl = $('guideToolsAcc');
        if (accEl) accEl.open = true;
        setGuideToolsTab('compare');
        const spEl = $('gtCmpSpecies');
        if (spEl) spEl.value = `${btn.dataset.cmpName || 'Pokémon'} (#${btn.dataset.cmpSpecies})`;
        if ($('gtCmpLevel')) $('gtCmpLevel').value = btn.dataset.cmpLevel || '100';
        if ($('gtCmpShiny')) $('gtCmpShiny').checked = btn.dataset.cmpShiny === '1';
        if ($('gtCmpPrice')) $('gtCmpPrice').value = btn.dataset.cmpPrice || '0';
        if ($('gtCmpCurrency')) $('gtCmpCurrency').value = btn.dataset.cmpCurrency === 'orb' ? 'orb' : 'gold';
        void runCompareFromForm();
        accEl?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    });
    $('btnSniperScanNow')?.addEventListener('click', () => void runConfigAction('sniper-scan-now'));
    $('cSniperInterval')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { sniperIntervalSec: Number(ev.target.value) || 30 } }));
    $('cSniperMinGold')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { sniperMinGoldReserve: Math.max(0, Number(ev.target.value) || 0) } }));
    $('cSniperMinOrbs')?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { sniperMinOrbsReserve: Math.max(0, Number(ev.target.value) || 0) } }));
    for (const [id, key] of [['cSniperDailyGold', 'sniperDailyMaxGold'], ['cSniperDailyOrbs', 'sniperDailyMaxOrbs']]) {
        $(id)?.addEventListener('change', (ev) => sendConfigAction('set-config', { config: { [key]: Math.max(0, Number(ev.target.value) || 0) } }));
    }
    const confirmUnlimitedAuto = () => nexoConfirm({
        title: 'Comprar sem limite de quantidade?',
        message: ['Esta regra não tem quantidade máxima. O Sniper vai comprar todo anúncio dentro do preço enquanto houver saldo acima da reserva e o teto diário permitir.',
            'Para limitar, edite a regra e informe a quantidade máxima.'],
        confirmLabel: 'Comprar sem limite',
        danger: true,
    });
    const syncSniperModeInputs = () => {
        const isPoke = $('sniperTargetKind')?.value === 'pokemon';
        $('sniperItemInput')?.classList.toggle('hidden', isPoke);
        $('sniperPokeInput')?.classList.toggle('hidden', !isPoke);
        $('sniperMinLevel')?.classList.toggle('hidden', !isPoke);
        $('sniperMaxLevel')?.classList.toggle('hidden', !isPoke);
        for (const id of ['sniperMinNota', 'sniperMinPower', 'sniperMinIv']) $(id)?.classList.toggle('hidden', !isPoke);
        $('sniperOnlyShinyWrap')?.classList.toggle('hidden', !isPoke);
    };
    $('sniperTargetKind')?.addEventListener('change', syncSniperModeInputs);
    syncSniperModeInputs();
    $('btnSniperCancelEdit')?.addEventListener('click', () => setSniperRuleEditor());
    $('btnSniperAdd')?.addEventListener('click', async () => {
        const acc = configAccount();
        if (sniperRuleSaves.has(acc)) return;
        const editing = sniperRuleEdit;
        const kind = $('sniperTargetKind')?.value === 'pokemon' ? 'pokemon' : 'item';
        const maxPrice = Math.floor(Number($('sniperMaxPrice')?.value || 0));
        if (!Number.isFinite(maxPrice) || maxPrice <= 0) {
            showToast({ kind: 'warn', title: 'Sniper', text: 'Informe um preço máximo válido.' });
            return;
        }
        const currency = $('sniperCurrency')?.value === 'orb' ? 'orb' : 'gold';
        const maxQty = Math.max(0, Math.floor(Number($('sniperMaxQty')?.value || 0) || 0));
        const autoBuy = Boolean($('sniperAutoBuy')?.checked);
        const saveRule = async (target, newId) => {
            const changes = { ...target, kind, currency, maxPrice, maxQty, autoBuy };
            if (autoBuy && maxQty === 0 && !(editing?.autoBuy && !editing.maxQty)) {
                if (!await confirmUnlimitedAuto() || acc !== configAccount() || sniperRuleEdit !== editing) return;
            }
            const config = editing
                ? { sniperRuleEdit: { ...changes, id: editing.id } }
                : { sniperRuleAdd: { ...changes, id: newId, enabled: true } };
            sniperRuleSaves.add(acc);
            updateSniperSaveControls();
            try {
                const res = await sendAction('set-config', { config }, acc);
                if (!res?.ok) throw new Error(res?.error || 'Tente salvar novamente.');
                if (acc !== configAccount() || sniperRuleEdit !== editing) return;
                if (editing) {
                    setSniperRuleEditor();
                    showToast({ kind: 'ok', title: 'Sniper', text: 'Regra atualizada.', account: acc });
                } else {
                    $(kind === 'pokemon' ? 'sniperPokeInput' : 'sniperItemInput').value = '';
                }
            } catch (error) {
                showToast({ kind: 'error', title: 'Não foi possível salvar a regra', text: error.message, account: acc });
            } finally {
                sniperRuleSaves.delete(acc);
                if (configAccount() === acc) updateSniperSaveControls();
            }
        };

        if (kind === 'pokemon') {
            for (const id of ['sniperMinNota', 'sniperMinPower', 'sniperMinIv', 'sniperMinLevel', 'sniperMaxLevel']) {
                if ($(id) && !$(id).reportValidity()) return;
            }
            const rawSp = String($('sniperPokeInput')?.value || '').trim();
            const minRaw = String($('sniperMinLevel')?.value || '').trim();
            const maxRaw = String($('sniperMaxLevel')?.value || '').trim();
            const minLevel = minRaw === '' ? 1 : Math.floor(Number(minRaw));
            const maxLevel = maxRaw === '' ? 0 : Math.floor(Number(maxRaw));
            if (!Number.isFinite(minLevel) || minLevel < 1) {
                showToast({ kind: 'warn', title: 'Sniper Pokémon', text: 'Informe um nível mínimo válido (≥ 1).' });
                return;
            }
            if (maxLevel > 0 && maxLevel < minLevel) {
                showToast({ kind: 'warn', title: 'Sniper Pokémon', text: 'O máximo de treino deve ser maior ou igual ao mínimo.' });
                return;
            }
            const speciesList = getSniperCatalogs(acc).marketSpecies;
            let speciesId = 0;
            let speciesName = '';
            if (rawSp) {
                const idMatch = rawSp.match(/#(\d+)\)?$/) || rawSp.match(/^(\d+)$/);
                let found = idMatch ? speciesList.find((sp) => Number(sp.id) === Number(idMatch[1])) : null;
                if (!found) {
                    const { normalize } = window.nexoSearchPicker;
                    const clean = normalize(rawSp);
                    found = speciesList.find((sp) => normalize(sp.name) === clean) || speciesList.find((sp) => normalize(sp.name).includes(clean));
                }
                speciesId = found ? Number(found.id) : (idMatch ? Number(idMatch[1]) : 0);
                speciesName = found ? found.name : rawSp.replace(/\s*\(#\d+\)$/, '').trim();
            }
            await saveRule({
                speciesId,
                speciesName,
                minLevel,
                maxLevel: Number.isFinite(maxLevel) && maxLevel >= minLevel ? maxLevel : 0,
                minNota: Number($('sniperMinNota')?.value || 0),
                minPower: Number($('sniperMinPower')?.value || 0),
                minIv: Number($('sniperMinIv')?.value || 0),
                onlyShiny: Boolean($('sniperOnlyShiny')?.checked),
            }, `sr_pk_${speciesId || 'any'}_${Date.now()}`);
            return;
        }

        const rawText = String($('sniperItemInput')?.value || '').trim();
        if (!rawText) return;
        const cat = getSniperCatalogs(acc).marketItems;
        const idMatch = rawText.match(/#(\d+)\)?$/) || rawText.match(/^(\d+)$/);
        let found = idMatch ? cat.find((it) => Number(it.id) === Number(idMatch[1])) : null;
        if (!found) {
            const { normalize } = window.nexoSearchPicker;
            const clean = normalize(rawText);
            found = cat.find((it) => normalize(it.name) === clean) || cat.find((it) => normalize(it.name).includes(clean));
        }
        const itemId = found ? Number(found.id) : (idMatch ? Number(idMatch[1]) : 0);
        if (!itemId || itemId <= 0) {
            showToast({ kind: 'warn', title: 'Sniper', text: 'Escolha um item válido da lista ou informe #ID.' });
            return;
        }
        const itemName = found ? found.name : rawText.replace(/\s*\(#\d+\)$/, '').trim();
        await saveRule({ itemId, itemName }, `sr_${itemId}_${Date.now()}`);
    });
    $('sniperRulesList')?.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-sn-act]');
        const acc = configAccount();
        if (!btn || sniperRuleSaves.has(acc)) return;
        const act = btn.dataset.snAct;
        const id = btn.dataset.snId;
        const rule = (snapshots[acc]?.config?.sniperRules || []).find((r) => r.id === id);
        if (!rule) return;
        // So a mudanca vai para o servidor: a lista inteira daqui poderia desfazer uma compra ja contada.
        let config;
        if (act === 'edit') {
            setSniperRuleEditor(rule);
            return;
        } else if (act === 'release') {
            const accepted = await nexoConfirm({
                title: 'Liberar esta regra do Sniper?',
                message: ['O jogo não respondeu se a última compra deu certo. Confira no jogo antes de liberar.',
                    'Ao liberar, a quantidade reservada volta para a regra e ela pode comprar de novo. Se a compra já chegou, ajuste antes a quantidade máxima.'],
                confirmLabel: 'Liberar',
            });
            if (accepted) await sendAction('sniper-rule-release', { ruleId: id }, acc);
            return;
        } else if (act === 'del') {
            config = { sniperRuleRemove: id };
            if (sniperRuleEdit?.id === id) setSniperRuleEditor();
        } else if (act === 'toggle-auto') {
            if (!rule.autoBuy && !(rule.maxQty > 0) && !await confirmUnlimitedAuto()) return;
            config = { sniperRuleEdit: { id, autoBuy: !rule.autoBuy } };
        } else if (act === 'toggle-on') {
            config = { sniperRuleEdit: { id, enabled: rule.enabled === false } };
        } else {
            return;
        }
        sniperRuleSaves.add(acc);
        try {
            await sendAction('set-config', { config }, acc);
        } finally {
            sniperRuleSaves.delete(acc);
        }
    });

    $('liveChannelList').addEventListener('change', async (ev) => {
        const sel = ev.target;
        if (!sel?.dataset?.chanKey) return;
        const acc = Number(sel.dataset.account);
        if (acc !== activeAccount || liveRewardChanges.has(acc)) return;
        const currentMap = { ...(snapshots[acc]?.config?.liveChannelRewards || {}) };
        const val = sel.value;
        if (val) currentMap[sel.dataset.chanKey] = val;
        else delete currentMap[sel.dataset.chanKey];
        liveRewardChanges.add(acc);
        try {
            renderLives(snapshots[acc]?.lives || {});
            await runGameAction('set-config', { config: { liveChannelRewards: currentMap } }, '', acc);
        } finally {
            liveRewardChanges.delete(acc);
            if (activeAccount === acc) renderLives(snapshots[acc]?.lives || {});
        }
    });

    $('cBrowserProfile')?.addEventListener('change', async () => {
        const sel = $('cBrowserProfile');
        if (!sel) return;
        const acc = configAccount();
        const result = await runConnectionAction('set-config', { config: { browserProfile: sel.value } }, acc);
        if (!result?.ok && configAccount() === acc) sel.value = snapshots[acc]?.browserProfileSetting || '';
    });

    $('btnLoginPokeIdle').addEventListener('click', () => {
        const acc = configAccount();
        const lp = snapshots[acc]?.loginInProgress;
        if (lp === 'pokeidle') runConnectionAction('cancel-login', {}, acc);
        else if (!snapshots[acc]?.session) void runAccountAction(acc, 'login-pokeidle');
        else runConnectionAction('login-pokeidle', { interactive: true }, acc);
    });
    $('btnOpenPokeReferral').addEventListener('click', () => {
        const acc = configAccount();
        if (snapshots[acc]?.session) void window.pokeHub.openExternal(GAME_REFERRAL_URL, acc);
    });
    $('btnAboutSource')?.addEventListener('click', () => {
        void window.pokeHub.openExternal?.('https://github.com/felipegakkeku/nexo-pokebot');
    });
    $('btnSettingsFeedback')?.addEventListener('click', () => {
        void window.pokeHub.openExternal?.('https://github.com/felipegakkeku/nexo-pokebot/issues/new?template=bug.yml');
    });
    $('btnCopyPokeReferral').addEventListener('click', async () => {
        const acc = configAccount();
        if (!snapshots[acc]?.session) return;
        try {
            await navigator.clipboard.writeText(GAME_REFERRAL_CODE);
            showToast({ kind: 'ok', title: 'Indicação no PokeIdle', text: 'Código de indicação copiado.', account: acc });
        } catch {
            showToast({ kind: 'error', title: 'Indicação no PokeIdle', text: 'Não foi possível copiar para a área de transferência.', account: acc });
        }
    });
    $('btnLoginTwitch').addEventListener('click', () => {
        const acc = configAccount();
        const lp = snapshots[acc]?.loginInProgress;
        if (lp === 'twitch') runConnectionAction('cancel-login', {}, acc);
        else runConnectionAction('login-twitch', { interactive: true }, acc);
    });
    $('btnLoginKick').addEventListener('click', () => {
        const acc = configAccount();
        const lp = snapshots[acc]?.loginInProgress;
        if (lp === 'kick') runConnectionAction('cancel-login', {}, acc);
        else runConnectionAction('login-kick', { interactive: true }, acc);
    });

    $('btnReloadSess').addEventListener('click', () => {
        const acc = configAccount();
        if (!snapshots[acc]?.session) void runAccountAction(acc, 'login-pokeidle');
        else void runConnectionAction('reload-session', {}, acc);
    });
    $('btnClearWebview').addEventListener('click', async () => {
        const acc = configAccount();
        const accepted = await nexoConfirm({
            title: `Apagar os dados do jogo da Conta ${acc}?`,
            message: 'O jogo fecha, e o login salvo nele é apagado. Você vai precisar entrar no PokeIdle de novo. As configurações do bot ficam.',
            confirmLabel: 'Apagar dados',
            danger: true,
        });
        if (!accepted) return;
        if (webviews.has(acc)) {
            await closeEmbeddedForAccount(acc, { startHeadless: false });
        }
        await runConnectionAction('clear-webview-data', {}, acc);
    });

    // Inline import live tokens
    $('btnImportLiveToggle')?.addEventListener('click', () => {
        $('importLiveBox')?.classList.toggle('hidden');
        setText($('importLiveStatus'), '');
    });
    $('btnImportLiveCancel')?.addEventListener('click', () => $('importLiveBox')?.classList.add('hidden'));
    const submitLiveTokens = async ({ raw = '', twitchToken = '', kickToken = '' } = {}) => {
        const acc = configAccount();
        const res = await runConnectionAction('import-live-tokens', { raw, twitchToken, kickToken }, acc);
        if (configAccount() !== acc) return;
        if (res?.ok) {
            if ($('importLiveUniversal')) $('importLiveUniversal').value = '';
            if ($('importTwTok')) $('importTwTok').value = '';
            if ($('importKkTok')) $('importKkTok').value = '';
            $('importLiveBox')?.classList.add('hidden');
            const connected = [res.twitch ? 'Twitch' : '', res.kick ? 'Kick' : ''].filter(Boolean).join(' e ') || 'Lives';
            showToast({ kind: 'ok', title: connected, text: `${connected} conectada com sucesso.`, account: acc });
        } else {
            setText($('importLiveStatus'), res?.error || 'Tokens inválidos.');
        }
    };
    $('btnImportLiveSubmit')?.addEventListener('click', () => {
        void submitLiveTokens({
            raw: $('importLiveUniversal')?.value.trim() || '',
            twitchToken: $('importTwTok')?.value.trim() || '',
            kickToken: $('importKkTok')?.value.trim() || '',
        });
    });
    $('btnCopyTwitchCmd')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText('copy(document.cookie)');
            setText($('importLiveStatus'), 'Comando copiado! Na aba da Twitch, aperte F12 > Console, cole e dê Enter; depois clique em Colar e conectar.');
        } catch {
            setText($('importLiveStatus'), 'Não foi possível copiar. No Console da Twitch, digite: copy(document.cookie)');
        }
    });
    $('btnImportLivePaste')?.addEventListener('click', async () => {
        try {
            const clip = (await navigator.clipboard.readText())?.trim() || '';
            if (!clip) {
                setText($('importLiveStatus'), 'Área de transferência vazia. Copie o token ou o cookie no navegador primeiro.');
                return;
            }
            if ($('importLiveUniversal')) $('importLiveUniversal').value = clip;
            await submitLiveTokens({ raw: clip });
        } catch {
            setText($('importLiveStatus'), 'Não foi possível ler a área de transferência. Cole manualmente no campo abaixo e clique em Salvar tokens.');
        }
    });

    // Inline import session
    $('btnImportSessToggle')?.addEventListener('click', () => {
        $('importSessBox')?.classList.toggle('hidden');
        setText($('importSessStatus'), '');
    });
    $('btnImportSessCancel')?.addEventListener('click', () => $('importSessBox')?.classList.add('hidden'));
    $('btnImportSessSubmit')?.addEventListener('click', async () => {
        const input = $('importSessInput');
        if (!input) return;
        const raw = input.value.trim();
        const acc = configAccount();
        const res = await runConnectionAction('import-session', { raw }, acc);
        if (configAccount() !== acc) return;
        if (res?.ok) {
            input.value = '';
            $('importSessBox')?.classList.add('hidden');
        } else {
            setText($('importSessStatus'), res?.error || 'Sessão inválida.');
        }
    });

    // Per-slot browser actions
    document.querySelectorAll('[data-slot-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const acc = Number(btn.dataset.slot);
            const act = btn.dataset.slotAct;
            if (act === 'mute') {
                setAccountMuted(acc, !isAccountMuted(acc));
            } else if (act === 'summary') {
                const bucket = getSlotSidebarBucket();
                const cur = slotSidebarState[bucket][acc];
                if (cur.dock === 'off') {
                    cur.dock = (cur.lastDock && cur.lastDock !== 'off') ? cur.lastDock : 'right';
                } else {
                    cur.lastDock = cur.dock;
                    cur.dock = 'off';
                }
                saveSlotSidebarState();
                applySummaryLayout();
            } else if (act === 'max') {
                gridState.max = gridState.max === acc ? 0 : acc;
                gridState.hidden = gridState.hidden.filter((a) => a !== acc);
                saveGridState();
                applyGridLayout();
                renderGridToolbar();
            } else if (act === 'hide') {
                if (!gridState.hidden.includes(acc)) gridState.hidden.push(acc);
                if (gridState.max === acc) gridState.max = 0;
                saveGridState();
                if (isFocusLayout() && activeAccount === acc) selectAccount(getVisibleGridOrder()[0]);
                applyGridLayout();
                renderGridToolbar();
            } else if (act === 'feature') {
                selectAccount(acc);
            } else if (act === 'focus') {
                selectAccount(acc);
                setViewMode('split');
            } else if (act === 'scale') {
                window.nexoWvZoom.cycleScale();
                renderTopTabsAndSlots();
            } else if (act === 'reload') {
                webviews.get(acc)?.reload();
            } else if (act === 'primary') {
                if (btn.dataset.accountAction) await runAccountAction(acc, btn.dataset.accountAction);
            } else if (act === 'game') {
                await runAccountAction(acc, act);
            }
        });
    });
    document.querySelectorAll('.wv-options').forEach((menu) => {
        menu.addEventListener('click', (ev) => {
            const btn = ev.target.closest('button');
            if (btn && !btn.hasAttribute('popovertarget') && typeof menu.hidePopover === 'function' && menu.matches(':popover-open')) menu.hidePopover();
        });
    });

    initGridControls();
    void initSoundControls();

    // Game Intel, Quick Actions, Prey, Auto-Colecao, Eventos, Bosses, Safari, Ginasios, PvP e Utilidades
    $('btnClaimAll')?.addEventListener('click', () => {
        void runGameAction('claim-all', {}, 'Resgatar tudo');
    });
    $('quickTeamSelect')?.addEventListener('change', (ev) => {
        const val = ev.target.value;
        if (!val) return;
        const pokemonId = Number.isFinite(Number(val)) ? Number(val) : val;
        void runConfigAction('team-active', { pokemonId }, 'Troca de Pokémon ativo');
    });
    $('btnQuickZMove')?.addEventListener('click', () => {
        const btn = $('btnQuickZMove');
        const idRaw = btn?.dataset?.pokeId;
        if (!idRaw) return;
        const pokemonId = Number.isFinite(Number(idRaw)) ? Number(idRaw) : idRaw;
        const fisico = btn.dataset.fisico !== '1';
        void runConfigAction('zmove-toggle', { pokemonId, fisico }, 'Z-Move');
    });
    $('outlandTierSel')?.addEventListener('change', (ev) => {
        const tier = Number(ev.target.value);
        if (Number.isFinite(tier) && tier >= 1) {
            void runConfigAction('outland-tier', { tier }, `Outland Tier ${tier}`);
        }
    });
    $('eggStepBox')?.addEventListener('click', (ev) => {
        if (ev.target.closest('button[data-intel-act="craft-shiny-egg"]')) {
            void runConfigAction('craft-shiny-egg', {}, 'Fabricar Ovo Shiny');
        }
    });
    $('incubatorBox')?.addEventListener('click', (ev) => {
        if (ev.target.closest('button[data-intel-act="incubator-run"], #btnIncubatorRun')) {
            void runConfigAction('incubator-run', {}, 'Chocadeira');
        }
    });
    $('huntRankingList')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-rank-hunt]');
        if (!btn) return;
        const slug = btn.dataset.rankHunt;
        if (slug) void runConfigAction('set-hunt', { slug }, `Trocar hunt (${slug})`);
    });
    $('btnProbGuide')?.addEventListener('click', () => openProbGuideModal());
    $('btnCloseProbGuide')?.addEventListener('click', () => closeProbGuideModal());
    $('probGuideModal')?.addEventListener('click', (ev) => {
        if (ev.target === $('probGuideModal')) closeProbGuideModal();
    });
    $('btnMobileSync')?.addEventListener('click', () => { void openMobileSyncModal(); });
    $('btnCloseMobileSync')?.addEventListener('click', () => closeMobileSyncModal());
    $('mobileSyncModal')?.addEventListener('click', (ev) => {
        if (ev.target === $('mobileSyncModal')) closeMobileSyncModal();
    });
    $('btnMobileSyncToggle')?.addEventListener('click', async () => {
        const btn = $('btnMobileSyncToggle');
        if (btn) btn.disabled = true;
        try {
            const wasRunning = Boolean(mobileSyncState?.running);
            const res = wasRunning
                ? await window.pokeHub.stopMobileSync()
                : await window.pokeHub.startMobileSync();
            renderMobileSyncModal(res?.state || await window.pokeHub.getMobileSyncState());
            if (res?.ok === false) {
                showToast({ kind: 'error', title: 'Celular', text: res.error || 'Não foi possível ligar ou desligar o acesso pelo celular.' });
            } else {
                showToast({
                    kind: 'ok',
                    title: 'Celular',
                    text: wasRunning ? 'Acesso pelo celular desligado.' : 'Acesso pelo celular ligado. Aponte a câmera para o QR Code.',
                });
            }
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível ligar ou desligar o acesso pelo celular.' });
        } finally {
            if (btn) btn.disabled = false;
        }
    });
    $('btnMobileRegenPin')?.addEventListener('click', async () => {
        try {
            const res = await window.pokeHub.regenerateMobilePin();
            renderMobileSyncModal(res?.state || await window.pokeHub.getMobileSyncState());
            showToast({ kind: 'ok', title: 'Celular', text: 'Novo código gerado. O anterior não vale mais.' });
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível gerar um novo código.' });
        }
    });
    $('btnMobileFirewallAllow')?.addEventListener('click', async () => {
        const btn = $('btnMobileFirewallAllow');
        btn.disabled = true;
        try {
            const res = await window.pokeHub.allowMobileFirewall();
            if (res?.state) renderMobileSyncModal(res.state);
            showToast(res?.ok
                ? { kind: 'ok', title: 'Celular', text: 'Celular liberado no Windows. Leia o QR Code de novo.' }
                : { kind: 'error', title: 'Celular', text: FIREWALL_ALLOW_ERRORS[res?.reason] || FIREWALL_ALLOW_ERRORS.failed });
        } catch {
            showToast({ kind: 'error', title: 'Celular', text: FIREWALL_ALLOW_ERRORS.failed });
        } finally {
            btn.disabled = false;
        }
    });
    $('btnMobileRemoteToggle')?.addEventListener('click', async () => {
        const btn = $('btnMobileRemoteToggle');
        btn.disabled = true;
        try {
            if (!mobileSyncState?.remote?.enabled) {
                await startRemoteAccessFromUi();
                return;
            }
            const res = await window.pokeHub.stopRemoteAccess();
            renderMobileSyncModal(res?.state || await window.pokeHub.getMobileSyncState());
            showToast({ kind: 'ok', title: 'Celular', text: 'Acesso de fora de casa desligado. No Wi-Fi de casa continua funcionando.' });
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível ligar ou desligar o acesso de fora de casa.' });
        } finally {
            btn.disabled = false;
        }
    });
    $('btnMobileRemoteRetry')?.addEventListener('click', () => {
        void startRemoteAccessFromUi().catch((err) => {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível ligar o acesso de fora de casa.' });
        });
    });
    $('btnCopyRemoteUrl')?.addEventListener('click', () => {
        void copyMobileText($('mobileRemoteUrlVal')?.textContent, 'Link copiado.');
    });
    $('dailySummaryOn')?.addEventListener('change', (ev) => void saveDailySummary({ enabled: ev.target.checked }));
    $('dailySummaryTime')?.addEventListener('change', (ev) => void saveDailySummary({ time: ev.target.value }));
    $('btnMobilePushTest')?.addEventListener('click', async () => {
        const btn = $('btnMobilePushTest');
        btn.disabled = true;
        try {
            const res = await window.pokeHub.testMobilePush();
            showToast(res?.ok
                ? { kind: 'ok', title: 'Celular', text: 'Aviso enviado. Ele chega no celular em alguns segundos.' }
                : { kind: 'error', title: 'Celular', text: 'O aviso não saiu. Confira a internet do PC e tente de novo.' });
        } catch {
            showToast({ kind: 'error', title: 'Celular', text: 'O aviso não saiu. Confira a internet do PC e tente de novo.' });
        } finally {
            btn.disabled = false;
        }
    });
    $('btnCopyMobileUrl')?.addEventListener('click', () => {
        void copyMobileText($('mobilePairUrlVal')?.textContent, 'Link copiado.');
    });
    $('btnCopyLanUrl')?.addEventListener('click', () => {
        void copyMobileText($('mobileLanUrlVal')?.textContent, 'Endereço copiado.');
    });
    $('btnMobileExportPause')?.addEventListener('click', async () => {
        try {
            const res = await window.pokeHub.exportMobileSyncBundle({ pauseSource: true });
            if (res?.snapshots) {
                snapshots = hydrateSnapshots(snapshots, res.snapshots);
                renderAll();
            }
            if (res?.ok && res?.json) {
                await copyMobileText(res.json, 'Contas copiadas e pausadas no PC. Cole no app do celular.');
                await refreshMobileSyncState();
            } else {
                showToast({ kind: 'error', title: 'Celular', text: res?.error || 'Não foi possível copiar as contas.' });
            }
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível copiar as contas.' });
        }
    });
    $('btnMobileExportKeep')?.addEventListener('click', async () => {
        try {
            const res = await window.pokeHub.exportMobileSyncBundle({ pauseSource: false });
            if (res?.ok && res?.json) {
                await copyMobileText(res.json, 'Contas copiadas. O PC continua farmando: não use as duas ao mesmo tempo.');
            } else {
                showToast({ kind: 'error', title: 'Celular', text: res?.error || 'Não foi possível copiar as contas.' });
            }
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível copiar as contas.' });
        }
    });
    $('btnMobileImportJson')?.addEventListener('click', async () => {
        const input = $('mobileJsonInput');
        const json = input?.value?.trim() || '';
        if (!json) {
            showToast({ kind: 'warn', title: 'Celular', text: 'Cole primeiro o texto copiado no app do celular.' });
            return;
        }
        try {
            const res = await window.pokeHub.importMobileSyncBundle({ json });
            if (res?.snapshots) {
                snapshots = hydrateSnapshots(snapshots, res.snapshots);
                renderAll();
            }
            if (res?.ok) {
                if (input) input.value = '';
                await refreshMobileSyncState();
                const count = Array.isArray(res.imported) ? res.imported.length : 0;
                showToast({ kind: 'ok', title: 'Celular', text: count === 1 ? '1 conta atualizada no PC.' : `${count} contas atualizadas no PC.` });
            } else {
                showToast({ kind: 'error', title: 'Celular', text: res?.error || 'O texto colado não é uma cópia válida do celular.' });
            }
        } catch (err) {
            showToast({ kind: 'error', title: 'Celular', text: err?.message || 'Não foi possível trazer as contas do celular.' });
        }
    });
    $('evolutionDexBox')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-evo-poke]');
        if (!btn) return;
        const pRaw = btn.dataset.evoPoke;
        const aRaw = btn.dataset.evoAlvo;
        const pokemonId = Number.isFinite(Number(pRaw)) ? Number(pRaw) : pRaw;
        const alvoId = Number.isFinite(Number(aRaw)) ? Number(aRaw) : aRaw;
        void runGameAction('evolve-pokemon', { pokemonId, alvoId }, 'Evolução Pokédex');
    });

    $('eventsTabs')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-intel-tab]');
        if (!btn) return;
        const nextTab = btn.dataset.intelTab;
        if (!nextTab) return;
        document.querySelectorAll('#eventsTabs button[data-intel-tab]').forEach((b) => {
            const on = b.dataset.intelTab === nextTab;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', String(on));
        });
        document.querySelectorAll('#eventsMetaCard .intel-pane').forEach((p) => {
            p.classList.toggle('hidden', p.dataset.intelPane !== nextTab);
        });
    });
    $('eventsMetaCard')?.addEventListener('click', async (ev) => {
        const actBtn = ev.target.closest('button[data-intel-act]');
        const raidPinRemove = ev.target.closest('button[data-raid-pin-remove]');
        if (raidPinRemove || actBtn?.dataset.intelAct === 'raid-pin') {
            const acc = activeAccount;
            const pins = snapshots[acc]?.config?.raidPinnedIds || [];
            const updated = raidPinRemove ? pins.filter((id) => id !== Number(raidPinRemove.dataset.raidPinRemove))
                : [...pins, Number($('raidPinSelect')?.value)].filter((id) => Number.isSafeInteger(id) && id > 0);
            (raidPinRemove || actBtn).blur();
            void sendAction('set-config', { config: { raidPinnedIds: updated } }, acc);
            return;
        }
        if (actBtn) {
            const act = actBtn.dataset.intelAct;
            if (act === 'raid-enroll') void runGameAction('raid-enroll', {}, 'Inscrição Raid');
            else if (act === 'resume-pvp') {
                actBtn.blur();
                void runGameAction('resume-pvp', {}, 'Retomar PvP');
            }
            else if (act === 'raid-team-auto') void runGameAction('raid-team-auto', {}, 'Equipe Raid');
            else if (act === 'guild-boss-raid') void runGameAction('guild-boss-raid', {}, 'Raid da Guilda');
            else if (act === 'showdown-enroll') void runGameAction('showdown-enroll', {}, 'Inscrição Showdown');
            else if (act === 'camp-enroll') void runGameAction('camp-enroll', {}, 'Inscrição Campeonato');
            else if (act === 'mistico-enter') void runGameAction('mistico-enter', {}, 'Místico');
            else if (act === 'gym-info') void runGameAction('gym-info', {}, 'Ginásios');
            else if (act === 'apply-pvp-team') {
                void runGameAction('apply-pvp-team', {}, 'Time PvP recomendado');
            } else if (act === 'start-team-pvp') {
                if ($('cFarmObjective')) $('cFarmObjective').value = 'team-pvp';
                void sendAction('set-config', { config: { farmObjective: 'team-pvp' } });
            } else if (act === 'pvp-save-formation') {
                const pvp = snapshots[activeAccount]?.gameIntel?.pvpMeta || {};
                const pokemonIds = (pvp.team || []).map((m) => m.id).filter(Boolean);
                const casas = pvp.casas && typeof pvp.casas === 'object' && !Array.isArray(pvp.casas) ? pvp.casas : {};
                void runGameAction('pvp-save-formation', { pokemonIds, casas }, 'Formação PvP');
            } else if (act === 'pvp-apply-mode') {
                const mode = $('pvpModeSel')?.value || pvpSelectedMode || 'padrao';
                const pvp = snapshots[activeAccount]?.gameIntel?.pvpMeta || {};
                const mf = pvp.modeFormations?.[mode];
                if (mf && Array.isArray(mf.pokemonIds) && mf.pokemonIds.length > 0) {
                    void runGameAction('pvp-save-formation', { pokemonIds: mf.pokemonIds, casas: mf.casas || {}, mode }, `Formação PvP (${mode})`);
                } else {
                    showToast({ kind: 'warn', title: 'Formação PvP', text: `Formação para o modo ${mode} indisponível agora.` });
                }
            } else if (act === 'pvp-save-slot') {
                const slot = Number($('pvpSlotSel')?.value || pvpSelectedSlot || 1);
                const pvp = snapshots[activeAccount]?.gameIntel?.pvpMeta || {};
                const mode = $('pvpModeSel')?.value || pvpSelectedMode || 'padrao';
                const mf = pvp.modeFormations?.[mode];
                const pokemonIds = (mf?.pokemonIds?.length ? mf.pokemonIds : (pvp.team || []).map((m) => m.id)).filter(Boolean);
                const casas = (mf?.casas && typeof mf.casas === 'object' && !Array.isArray(mf.casas))
                    ? mf.casas
                    : (pvp.casas && typeof pvp.casas === 'object' && !Array.isArray(pvp.casas) ? pvp.casas : {});
                if (!pokemonIds.length) return;
                const all = loadPvpFormations();
                all[String(activeAccount)] = all[String(activeAccount)] || {};
                all[String(activeAccount)][String(slot)] = {
                    pokemonIds,
                    casas,
                    mode,
                    label: `${mode} (${pokemonIds.length})`,
                    savedAt: Date.now(),
                };
                savePvpFormations(all);
                showToast({ kind: 'ok', title: 'Formações PvP', text: `Formação salva no Slot ${slot}.`, account: activeAccount });
                if (snapshots[activeAccount]) renderEventsMetaCard(snapshots[activeAccount]);
            } else if (act === 'pvp-load-slot') {
                const slot = Number($('pvpSlotSel')?.value || pvpSelectedSlot || 1);
                const all = loadPvpFormations();
                const saved = all[String(activeAccount)]?.[String(slot)];
                if (!saved || !Array.isArray(saved.pokemonIds) || !saved.pokemonIds.length) {
                    showToast({ kind: 'warn', title: 'Formações PvP', text: `Slot ${slot} está vazio.` });
                    return;
                }
                void runGameAction('pvp-save-formation', { pokemonIds: saved.pokemonIds, casas: saved.casas || {} }, `Carregar Slot ${slot}`);
            }
            return;
        }
        if (ev.target.closest('#btnTreinoLutar')) {
            const pA = $('treinoPokeA')?.value || treinoPickA;
            const pB = $('treinoPokeB')?.value || treinoPickB;
            if (!pA || !pB) {
                showToast({ kind: 'warn', title: 'Simulador de Treino', text: 'Selecione dois Pokémon da equipe.' });
                return;
            }
            const pokemonAId = Number.isFinite(Number(pA)) ? Number(pA) : pA;
            const pokemonBId = Number.isFinite(Number(pB)) ? Number(pB) : pB;
            void runGameAction('treino-lutar', { a: pokemonAId, b: pokemonBId, pokemonAId, pokemonBId }, 'Simular Treino');
            return;
        }
        const bossEnter = ev.target.closest('button[data-boss-enter]');
        if (bossEnter) {
            void runGameAction('boss-enter', { key: bossEnter.dataset.bossEnter }, 'Entrar no Boss');
            return;
        }
        if (ev.target.closest('button[data-boss-leave]')) {
            void runGameAction('boss-leave', {}, 'Sair do Boss');
            return;
        }
        const safariBtn = ev.target.closest('button[data-safari-enter]');
        if (safariBtn) {
            const tickets = Math.max(6, Number(safariBtn.dataset.safariEnter) || 6);
            void runGameAction('safari-enter', { tickets }, `Safari (${tickets} tickets)`);
            return;
        }
        const gymBtn = ev.target.closest('button[data-gym-challenge]');
        if (gymBtn) {
            void runGameAction('gym-challenge', { tipo: gymBtn.dataset.gymChallenge }, `Desafiar Ginásio ${gymBtn.dataset.gymChallenge}`);
            return;
        }
        if (ev.target.closest('#btnGymChallengeSel')) {
            const tipo = $('gymChallengeTypeSel')?.value;
            if (tipo) void runGameAction('gym-challenge', { tipo }, `Desafiar Ginásio ${tipo}`);
            return;
        }
        const towerPick = ev.target.closest('button[data-tower-target]');
        if (towerPick) {
            towerSelectedTarget = Number(towerPick.dataset.towerTarget) || 10;
            if (snapshots[activeAccount]) renderEventsMetaCard(snapshots[activeAccount]);
            return;
        }
        const towerDay = ev.target.closest('button[data-tower-day]');
        if (towerDay) {
            towerShowTomorrow = towerDay.dataset.towerDay === 'tomorrow';
            if (snapshots[activeAccount]) renderEventsMetaCard(snapshots[activeAccount]);
            return;
        }
        if (ev.target.closest('#btnTowerRefresh')) {
            void runGameAction('tower-info', {}, 'Atualizar Torre Eterna');
            return;
        }
        const towerEnter = ev.target.closest('#btnTowerEnter');
        if (towerEnter) {
            const alvo = Number(towerEnter.dataset.towerEnter || towerSelectedTarget) || 10;
            void runGameAction('tower-enter', { alvo }, `Entrar na Torre (Andar ${alvo})`);
            return;
        }
        if (ev.target.closest('#btnTowerLeave')) {
            const accepted = await nexoConfirm({
                title: 'Sair da Torre Eterna',
                message: 'Sair da Torre Eterna agora? Os Boss Tokens gastos não voltam.',
                confirmLabel: 'Sair da Torre',
                danger: true,
            });
            if (accepted) void runGameAction('tower-leave', {}, 'Sair da Torre Eterna');
        }
    });
    $('eventsMetaCard')?.addEventListener('change', (ev) => {
        const t = ev.target;
        if (t?.id === 'pvpModeSel') { pvpSelectedMode = t.value || 'padrao'; return; }
        if (t?.id === 'pvpSlotSel') { pvpSelectedSlot = Number(t.value) || 1; return; }
        if (t?.id === 'treinoPokeA' || t?.id === 'treinoPokeB') {
            if (t.id === 'treinoPokeA') treinoPickA = t.value || '';
            else treinoPickB = t.value || '';
            const cmp = $('treinoCompare');
            if (cmp) setHtml(cmp, treinoCompareHtml(lastTreinoChoices, treinoPickA, treinoPickB));
            return;
        }
        const chk = t?.closest?.('input[data-boss-auto]');
        if (!chk) return;
        void runGameAction('boss-auto', { ativo: chk.checked, key: chk.dataset.bossAuto }, 'Boss Auto');
    });

    $('preyCartelaSeg')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-prey-cartela]');
        if (!btn) return;
        preyCartelaActive = Number(btn.dataset.preyCartela) === 2 ? 2 : 1;
        document.querySelectorAll('#preyCartelaSeg button[data-prey-cartela]').forEach((b) => {
            b.classList.toggle('active', Number(b.dataset.preyCartela) === preyCartelaActive);
        });
        if (snapshots[configAccount()]) renderAutomationExtras(snapshots[configAccount()]);
    });
    $('preyRegionsGrid')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-prey-reg]');
        if (!btn) return;
        const reg = btn.dataset.preyReg;
        const set = preySelectedByCartela[preyCartelaActive];
        if (set.has(reg)) set.delete(reg);
        else set.add(reg);
        if (snapshots[configAccount()]) renderAutomationExtras(snapshots[configAccount()]);
    });
    $('btnApplyPreyRegions')?.addEventListener('click', () => {
        const regioes = [...preySelectedByCartela[preyCartelaActive]];
        if (regioes.length < 2) {
            showToast({ kind: 'warn', title: 'Prey por Região', text: 'Escolha pelo menos 2 regiões.' });
            return;
        }
        void runConfigAction('prey-regions', { cartela: preyCartelaActive - 1, regioes }, `Prey Cartela ${preyCartelaActive}`);
    });

    const collectionFields = [...document.querySelectorAll('#acLendario, #acShiny, #acAutoVendaDepot, #acPotencia, #acQualidade, #acNotaMin, #acPotencial, [data-ac-iv]')];
    const ivFields = collectionFields.filter((field) => field.hasAttribute('data-ac-iv'));
    const collectionButtons = [$('btnPreviewAutoCol'), $('btnApplyAutoCol'), $('btnApplyAutoColAll')];
    for (const field of collectionFields) {
        field.addEventListener('input', () => { autoColUserDirtyByAcc[configAccount()] = true; });
    }
    const waitForNativeCollection = async (acc, matches) => {
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const data = await window.pokeHub.getAllSnapshots({ activeAccount: acc });
            if (matches(data[acc]?.gameIntel?.autoColecaoState)) return true;
            if (attempt < 7) await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return false;
    };
    const applyNativeCollection = async (accounts, previewOnly = false) => {
        if (collectionFields.some((field) => !field.reportValidity())) return;
        const potParsed = Math.round(Number($('acPotencia').value));
        const pot = [2, 3, 4, 5].includes(potParsed) ? potParsed : 0;
        const qualParsed = Math.round(Number($('acQualidade').value) * 10) / 10;
        const qual = [1.1, 1.3, 1.5, 1.6].includes(qualParsed) ? qualParsed : 0;
        const notaRaw = Number($('acNotaMin').value);
        const nota = Number.isFinite(notaRaw) && notaRaw > 0 ? Math.round(Math.min(10, notaRaw) * 1000) / 1000 : 0;
        const potencial = $('acPotencial').checked;
        if (potencial && nota <= 0) {
            setText($('autoColecaoResult'), 'Informe uma nota mínima para usar a nota potencial.');
            return;
        }
        const iv = Object.fromEntries(ivFields.map((field) => {
            const parsed = Math.trunc(Number(field.value) || 0);
            return [field.dataset.acIv, Math.min(32, Math.max(1, parsed || 1))];
        }));
        const regra = {
            lendario: { on: $('acLendario').checked },
            shiny: { on: $('acShiny').checked },
            pot: { on: pot > 0, min: pot || 4 },
            qual: { on: qual > 0, min: qual || 1.5 },
            iv: { on: Object.values(iv).some((min) => min > 1), min: iv },
            nota: { on: nota > 0, min: nota || 3.5 },
            potencial: { on: potencial },
        };
        const ativo = $('acAutoVendaDepot').checked;
        const targets = accounts.map((acc) => `Conta ${acc}`).join(', ');
        const controls = [...collectionFields, ...collectionButtons];
        for (const control of controls) control.disabled = true;
        const previews = await Promise.all(accounts.map(async (acc) => {
            const preview = await window.pokeHub.previewAutoCollection(acc, regra).catch(() => null);
            if (!preview) return `Conta ${acc}: prévia indisponível.`;
            const examples = preview.examples.map(({ name, criteria }) => `${name} (${criteria.join(', ')})`).join(' · ');
            const detail = preview.catalogLoaded ? '' : ' Catálogo incompleto.';
            return `Conta ${acc}: ${preview.count} no Depot atende(m) à regra.${examples ? ` ${examples}.` : ''}${detail}`;
        }));
        setText($('autoColecaoResult'), previews.join(' | '));
        const confirmed = previewOnly ? false : await nexoConfirm({
            title: `Aplicar em ${targets}?`,
            message: [
                'Prévia estimada dos Pokémon que podem ir para a Coleção:',
                ...previews,
                ativo ? 'Após confirmar a regra, o Hub ativa a venda automática das capturas que o jogo enviar ao Depot.' : 'A Auto-Venda ficará desligada.',
            ],
            confirmLabel: 'Aplicar',
        });
        if (!confirmed) {
            for (const control of controls) control.disabled = false;
            return;
        }
        setText($('autoColecaoResult'), 'Aguardando confirmação do jogo…');
        const results = await Promise.all(accounts.map(async (acc) => {
            const applySale = async (enabled) => {
                const result = await window.pokeHub.action(acc, 'auto-venda-depot', { ativo: enabled });
                return result?.ok === true && waitForNativeCollection(acc, (state) => state?.autoVendaDepot === enabled);
            };
            try {
                const wasSelling = snapshots[acc]?.gameIntel?.autoColecaoState?.autoVendaDepot === true;
                if ((!ativo || wasSelling) && !(await applySale(false))) return `Conta ${acc} · não confirmou que a Auto-Venda foi desligada`;
                const result = await window.pokeHub.action(acc, 'auto-colecao', { regra });
                const confirmed = result?.ok === true && await waitForNativeCollection(acc, (state) => {
                    const applied = state?.regra;
                    return Object.entries(regra).every(([key, criterion]) => {
                        const current = applied?.[key];
                        if (current?.on !== criterion.on) return false;
                        if (key === 'iv') return !criterion.on || Object.entries(iv).every(([stat, min]) => Number(current.min?.[stat] ?? 1) === min);
                        return criterion.min == null || (!criterion.on && !(key === 'nota' && potencial)) || Math.abs(Number(current.min) - criterion.min) < 1e-6;
                    });
                });
                if (!confirmed) return `Conta ${acc} · regra sem confirmação`;
                if (ativo && !(await applySale(true))) return `Conta ${acc} · regra confirmada, Auto-Venda sem confirmação`;
                autoColUserDirtyByAcc[acc] = false;
                return `Conta ${acc} · confirmado`;
            } catch {
                return `Conta ${acc} · falha de comunicação`;
            }
        }));
        setText($('autoColecaoResult'), results.join(' | '));
        for (const control of controls) control.disabled = false;
        void pollSnapshots();
    };
    $('btnPreviewAutoCol')?.addEventListener('click', () => void applyNativeCollection([configAccount()], true));
    $('btnApplyAutoCol')?.addEventListener('click', () => void applyNativeCollection([configAccount()]));
    $('btnApplyAutoColAll')?.addEventListener('click', () => void applyNativeCollection(ACCOUNTS));

    $('btnSacrificeRun')?.addEventListener('click', () => void runConfigAction('sacrifice-run', {}, 'Sacrifício'));
    $('btnSacrificeBone')?.addEventListener('click', () => {
        const qtd = Math.max(1, Math.floor(Number($('boneQty')?.value || 1) || 1));
        void runConfigAction('sacrifice-bone', { qtd }, `Osso (+20% XP) x${qtd}`);
    });
    $('btnEscapeRope')?.addEventListener('click', () => {
        const cat = getSniperCatalogs(configAccount()).marketItems;
        const rope = cat.find((it) => /escape\s*rope|corda\s*de\s*fuga/i.test(String(it?.name || '')));
        void runConfigAction('use-item', rope?.id ? { itemId: Number(rope.id), name: rope.name } : { itemId: 70010, name: 'Escape Rope' }, 'Escape Rope');
    });
    $('btnBagDiscard')?.addEventListener('click', () => {
        const rawId = String($('bagDiscardId')?.value || '').trim();
        const qtd = Math.max(1, Math.floor(Number($('bagDiscardQty')?.value || 1) || 1));
        if (!rawId) {
            showToast({ kind: 'warn', title: 'Descartar Item', text: 'Informe o ID do item.' });
            return;
        }
        const itemId = Number.isFinite(Number(rawId)) ? Number(rawId) : rawId;
        void runConfigAction('bag-discard', { tipo: 'item', id: itemId, itemId, qtd }, `Descartar Item (${rawId} x${qtd})`);
    });
    $('btnBikeEquipBest')?.addEventListener('click', () => {
        const bh = snapshots[configAccount()]?.gameIntel?.bikesAndHouses;
        const bestInner = bh?.bestBikeUpgrade !== null && typeof bh?.bestBikeUpgrade === 'object'
            ? (bh.bestBikeUpgrade.upgrade || bh.bestBikeUpgrade)
            : null;
        const bicicletaId = bh?.bestBikeId ?? bestInner?.id ?? bestInner?.bicicletaId ?? null;
        if (bicicletaId == null) {
            showToast({ kind: 'warn', title: 'Bicicletas', text: 'Nenhuma bicicleta melhor disponível para equipar.' });
            return;
        }
        void runConfigAction('bike-equip', { bicicletaId }, 'Equipar Bicicleta');
    });
    $('btnBikeCraft')?.addEventListener('click', () => void runConfigAction('bike-craft', {}, 'Craftar Bicicletas'));
    $('btnBikeFabricar')?.addEventListener('click', () => void runConfigAction('bike-fabricar', {}, 'Fabricar Bicicleta'));
    $('btnHouseFill')?.addEventListener('click', () => {
        const bh = snapshots[configAccount()]?.gameIntel?.bikesAndHouses;
        const casaId = bh?.bestHouseId ?? bh?.nextHouseId ?? null;
        if (casaId == null || !Number.isFinite(Number(casaId)) || Number(casaId) <= 0) {
            showToast({ kind: 'warn', title: 'Casas', text: 'Nenhuma casa disponível para preencher.' });
            return;
        }
        void runConfigAction('house-use', { casaId: Number(casaId), usar: true }, 'Preencher Casas');
    });
    $('btnHouseCraft')?.addEventListener('click', () => void runConfigAction('house-craft', {}, 'Craftar Casa'));

    $('refinePokeSel')?.addEventListener('change', () => {
        if (snapshots[configAccount()]) renderAutomationExtras(snapshots[configAccount()]);
    });
    $('refineStatSel')?.addEventListener('change', () => {
        if (snapshots[configAccount()]) renderAutomationExtras(snapshots[configAccount()]);
    });
    $('btnRefineNow')?.addEventListener('click', () => {
        const pRaw = window.nexoSearchPicker.value($('refinePokeSel'), true);
        const stat = $('refineStatSel')?.value || 'hp';
        if (!pRaw) return;
        const pokemonId = Number.isFinite(Number(pRaw)) ? Number(pRaw) : pRaw;
        void runConfigAction('refine-pokemon', { pokemonId, stat }, `Refino (${stat})`);
    });
    $('btnPokemonMega')?.addEventListener('click', () => {
        const pRaw = window.nexoSearchPicker.value($('refinePokeSel'), true);
        if (!pRaw) {
            showToast({ kind: 'warn', title: 'Ativar Mega', text: 'Selecione um Pokémon.' });
            return;
        }
        const pokemonId = Number.isFinite(Number(pRaw)) ? Number(pRaw) : pRaw;
        void runConfigAction('pokemon-mega', { pokemonId }, 'Ativar Mega');
    });
    $('btnApplyTm')?.addEventListener('click', () => {
        const pRaw = window.nexoSearchPicker.value($('refinePokeSel'), true);
        const itemId = Math.floor(Number($('tmItemIdInput')?.value || 0));
        if (!pRaw || !Number.isFinite(itemId) || itemId < 1) {
            showToast({ kind: 'warn', title: 'Aplicar TM', text: 'Selecione um Pokémon e informe o ID do TM.' });
            return;
        }
        const pokemonId = Number.isFinite(Number(pRaw)) ? Number(pRaw) : pRaw;
        void runConfigAction('tm-apply', { pokemonId, itemId }, `Aplicar TM #${itemId}`);
    });
    $('btnReduceLevel')?.addEventListener('click', () => {
        const pRaw = window.nexoSearchPicker.value($('refinePokeSel'), true);
        const nivelAlvo = Math.floor(Number($('reduceLvlInput')?.value || 0));
        if (!pRaw || !Number.isFinite(nivelAlvo) || nivelAlvo < 1) {
            showToast({ kind: 'warn', title: 'Reduzir nível', text: 'Informe um Pokémon e um nível alvo válido.' });
            return;
        }
        const pokemonId = Number.isFinite(Number(pRaw)) ? Number(pRaw) : pRaw;
        void runConfigAction('reduce-level', { pokemonId, nivelAlvo }, `Reduzir nível para ${nivelAlvo}`);
    });
    $('btnCsvExport')?.addEventListener('click', () => {
        const tipo = $('csvExportType')?.value || 'drops';
        const csvAcc = configAccount();
        const snap = snapshots[csvAcc];
        const csv = buildSnapshotCsv(tipo, snap, csvAcc);
        if (!csv) {
            showToast({ kind: 'warn', title: 'Exportar CSV', text: 'Sem dados disponíveis para exportar.' });
            return;
        }
        const stamp = new Date().toISOString().slice(0, 10);
        triggerCsvDownload(`nexo-${tipo}-conta${csvAcc}-${stamp}.csv`, csv);
        showToast({ kind: 'ok', title: 'CSV Exportado', text: `Arquivo nexo-${tipo}-conta${csvAcc}-${stamp}.csv baixado.`, account: csvAcc });
    });
    $('ownListingsAcc')?.addEventListener('click', (ev) => {
        const editBtn = ev.target.closest('button[data-mk-edit]');
        if (editBtn) {
            const idRaw = editBtn.dataset.mkEdit;
            const id = Number.isFinite(Number(idRaw)) ? Number(idRaw) : idRaw;
            const inp = document.querySelector(`input[data-mk-price-for="${CSS.escape(String(idRaw))}"]`);
            const price = Math.floor(Number(inp?.value || 0));
            if (!Number.isFinite(price) || price < 1) {
                showToast({ kind: 'warn', title: 'Reajustar Anúncio', text: 'Informe um preço válido (>= 1).' });
                return;
            }
            void runConfigAction('market-edit', { id, preco: price, price }, `Reajustar anúncio #${id}`);
            return;
        }
        const cancelBtn = ev.target.closest('button[data-mk-cancel]');
        if (cancelBtn) {
            const idRaw = cancelBtn.dataset.mkCancel;
            const id = Number.isFinite(Number(idRaw)) ? Number(idRaw) : idRaw;
            void runConfigAction('market-cancel', { id }, `Cancelar anúncio #${id}`);
            return;
        }
        if (ev.target.closest('#btnMarketCancelUndercuts')) {
            const ol = snapshots[configAccount()]?.gameIntel?.ownListings;
            const undercuts = (ol?.undercutListings || (ol?.listings || []).filter((l) => l.undercut)).map((l) => l.id).filter((v) => v != null);
            if (!undercuts.length) return;
            void runConfigAction('market-cancel-batch', { ids: undercuts }, `Cancelar ${undercuts.length} undercuts`);
            return;
        }
        if (ev.target.closest('#btnWikiEconomy')) {
            void runConfigAction('wiki-economy', {}, 'Wiki Economia');
        }
    });
    $('btnOpenBox')?.addEventListener('click', () => {
        const id = Math.floor(Number($('openBoxId')?.value || 0));
        if (!id || id < 1) {
            showToast({ kind: 'warn', title: 'Abrir caixa', text: 'Informe o ID da caixa.' });
            return;
        }
        void runConfigAction('open-box', { id }, `Abrir caixa #${id}`);
    });
    $('btnCraftShinyStone')?.addEventListener('click', () => {
        const tipo = $('craftStoneType')?.value || 'fire';
        void runConfigAction('craft-shiny-stone', { tipo }, `Fabricar Shiny Stone (${tipo})`);
    });
    $('btnCraftMega')?.addEventListener('click', () => {
        const dex = Math.floor(Number($('megaDexInput')?.value || 0));
        if (!dex || dex < 1) {
            showToast({ kind: 'warn', title: 'Craft Mega', text: 'Informe o número da Pokédex.' });
            return;
        }
        const shiny = Boolean($('megaShinyChk')?.checked);
        const segunda = Boolean($('megaSegundaChk')?.checked);
        void runConfigAction('craft-mega', { dex, shiny, segunda }, `Craft Mega #${dex}`);
    });

    // IPC callbacks from main process
    window.pokeHub.onWebviewSend(({ account, rawJson }) => {
        const wv = webviews.get(Number(account));
        if (!wv || !rawJson) return;
        wv.executeJavaScript(`window.__pbHubSend && window.__pbHubSend(${JSON.stringify(rawJson)})`).catch(() => {});
    });

    window.pokeHub.onWebviewReadHunt(async ({ account, metric, queryId }) => {
        const wv = webviews.get(Number(account));
        if (!wv) {
            window.pokeHub.replyHuntResult(queryId, null);
            return;
        }
        try {
            const result = await wv.executeJavaScript(
                `window.__pbHubReadHunt ? window.__pbHubReadHunt(${JSON.stringify(metric || 'xp')}) : null`
            );
            window.pokeHub.replyHuntResult(queryId, result ?? null);
        } catch {
            window.pokeHub.replyHuntResult(queryId, null);
        }
    });

    window.pokeHub.onFocusAccount((acc) => {
        selectAccount(Number(acc));
    });

    window.pokeHub.onEcoAllHeadless(({ fromTray = false } = {}) => {
        // No automático, a conta que está na tela de login fica aberta para não perder o login
        const accounts = ecoAccounts().filter(({ acc }) => !fromTray || !accountConnectionAction(snapshots[acc]));
        void closeAllEmbeddedToHeadless(accounts, { fromTray });
    });

    window.pokeHub.onMobileHandoffPaused?.(({ accounts } = {}) => {
        const list = Array.isArray(accounts) && accounts.length ? accounts : ACCOUNTS;
        for (const acc of list) {
            const num = Number(acc);
            if (webviews.has(num)) {
                void closeEmbeddedForAccount(num, { startHeadless: false });
            }
        }
        if ($('mobileSyncModal')?.open) {
            void refreshMobileSyncState();
        }
    });

    if (typeof window.pokeHub.onAviso === 'function') {
        window.pokeHub.onAviso((a) => {
            if (!a) return;
            showToast({
                kind: a.kind || 'info',
                title: a.title || 'Nexo PokeBot',
                text: a.text || a.title || '',
                duration: 30_000,
                ...(a.link ? { actionLabel: 'Abrir', onClick: () => void window.pokeHub.openExternal?.(a.link) } : {}),
            });
        });
    }
    if (typeof window.pokeHub.onUpdateState === 'function') {
        window.pokeHub.onUpdateState((st) => renderUpdateUi(st));
    }

    document.addEventListener('visibilitychange', () => {
        syncVisibleWebviews();
        if (!document.hidden) {
            void pollSnapshots();
        }
    });
    window.pokeHub.onHubVisibility?.((onScreen) => {
        const wasHidden = !hubOnScreen;
        hubOnScreen = onScreen;
        // Fora da tela as animações param (a página nunca fica "hidden" com o throttling desligado)
        if (!onScreen || ecoTotal) document.documentElement.dataset.fxIdle = '1';
        else delete document.documentElement.dataset.fxIdle;
        syncVisibleWebviews();
        if (onScreen && wasHidden) {
            void pollSnapshots();
            void reopenAfterTrayEco();
        }
    });
}

let livesRefreshTimer = null;
function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    let lastHiddenPollAt = 0;
    pollTimer = setInterval(() => {
        if (document.hidden) return;
        if (!hubOnScreen || ecoTotal) {
            const now = Date.now();
            if (now - lastHiddenPollAt < (hubOnScreen ? ECO_POLL_MS : HIDDEN_RENDER_EVERY_MS)) return;
            lastHiddenPollAt = now;
        }
        void pollSnapshots();
    }, 1250);
    // Pontos das lives: leitura leve a cada 45s enquanto a aba Lives estiver aberta (evita 429)
    // Um só intervalo: startPolling roda de novo ao trocar eco/visibilidade e acumulava timers
    if (livesRefreshTimer) clearInterval(livesRefreshTimer);
    livesRefreshTimer = setInterval(requestLivesRefresh, 45_000);
    if (huntCountdownTimer) clearTimeout(huntCountdownTimer);
    // Décimos de segundo só enquanto há trava de centro/troca; sem contagem, agenda a cada 1 s.
    const scheduleHuntCountdown = (delayMs) => {
        huntCountdownTimer = setTimeout(() => {
            if (document.hidden || !hubOnScreen) {
                scheduleHuntCountdown(1000);
                return;
            }
            const fast = refreshHuntAndCenterButtons();
            scheduleHuntCountdown(fast ? 120 : 1000);
        }, delayMs);
    };
    scheduleHuntCountdown(120);
}

function wireJornadaPilot() {
    const dialog = $('jornadaPilot');
    if (!dialog || typeof window.pokeHub.getJornada !== 'function') return;
    const status = $('jornadaPilotStatus');
    const origin = $('jornadaPilotOrigin');
    const token = $('jornadaPilotToken');
    const refresh = $('jornadaPilotRefresh');
    const unlink = $('jornadaPilotUnlink');
    const labels = {
        desvinculado: 'Sem vínculo.',
        conectando: 'Consultando a Jornada…',
        conectado: 'Jornada vinculada.',
        indisponivel: 'PokeNex indisponível. A consulta será refeita.',
        'credencial-invalida': 'Token expirado ou revogado. Vincule um novo token.',
        'resposta-invalida': 'A resposta da Jornada não pôde ser lida.',
        'falha-store': 'Não foi possível apagar o vínculo salvo. Tente desvincular novamente.'
    };
    let revision = -1;

    function render(next) {
        if (!next || next.revision < revision) return;
        if (next.inputInvalid) {
            status.textContent = 'Informe o endereço do PokeNex, começando com https://, e um token de leitura válido.';
            return;
        }
        revision = next.revision;
        const persistence = next.status === 'conectado' && !next.stored
            ? ' O vínculo fica disponível até fechar o app.' : '';
        status.textContent = (labels[next.status] || labels.desvinculado) + persistence;
        refresh.disabled = !next.origin || ['credencial-invalida', 'conectando', 'falha-store'].includes(next.status);
        unlink.disabled = !next.origin && next.status !== 'falha-store';
        const snapshot = next.snapshot;
        const idle = snapshot?.idle;
        $('jornadaPilotSummary').hidden = !snapshot;
        $('jornadaPilotHunt').textContent = idle
            ? (idle.active ? 'Em exploração' : 'Caça pausada') + (idle.huntName ? ' · ' + idle.huntName : '')
            : 'Nenhuma caça automática para mostrar';
        const minutes = idle ? Math.floor(idle.rounds / 2) : 0;
        $('jornadaPilotTotals').textContent = idle
            ? `${fmtNum(idle.catches)} capturas · ${fmtNum(idle.shinies)} shiny · ${fmtNum(idle.coins)} moedas · ${fmtNum(idle.xp)} XP · ${fmtNum(minutes)} min`
            : '';
        const when = snapshot?.lastSettledAt ? new Date(snapshot.lastSettledAt) : null;
        $('jornadaPilotLast').textContent = when && Number.isFinite(when.getTime())
            ? 'Último progresso em ' + when.toLocaleString('pt-BR') : '';
    }

    const reportFailure = () => { status.textContent = 'O Hub não conseguiu abrir o vínculo da Jornada.'; };
    $('btnJornadaPilot').addEventListener('click', async () => {
        if ($('btnMore')?.getAttribute('aria-expanded') === 'true') $('btnMore').click();
        dialog.showModal();
        try {
            const linked = await window.pokeHub.getJornada();
            origin.value = linked?.origin || '';
            render(linked);
        } catch { reportFailure(); }
    });
    $('jornadaPilotClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { token.value = ''; });
    $('jornadaPilotLink').addEventListener('submit', async (event) => {
        event.preventDefault();
        const linking = window.pokeHub.linkJornada(origin.value, token.value);
        token.value = '';
        try { render(await linking); } catch { reportFailure(); }
    });
    refresh.addEventListener('click', async () => {
        refresh.disabled = true;
        try { render(await window.pokeHub.refreshJornada()); } catch { reportFailure(); }
    });
    unlink.addEventListener('click', async () => {
        token.value = '';
        try { render(await window.pokeHub.unlinkJornada()); } catch { reportFailure(); }
    });
    window.pokeHub.onJornadaState(render);
    window.pokeHub.onJornadaAlert(({ text }) => showToast({ title: 'Jornada PokeNex', text }));
}

function syncAwakeUi(enabled) {
    awakeEnabled = Boolean(enabled);
    const btn = $('btnAwake');
    if (!btn) return;
    btn.classList.toggle('active-toggle', awakeEnabled);
    btn.setAttribute('aria-checked', String(awakeEnabled));
    if ($('perfAwake')) $('perfAwake').checked = awakeEnabled;
}

function syncAutoStartUi(nextState = autoStartState) {
    autoStartState = {
        supported: nextState?.supported !== false,
        enabled: Boolean(nextState?.enabled),
        startMinimized: Boolean(nextState?.startMinimized),
    };
    const btnAutoStart = $('btnAutoStart');
    const btnAutoStartMin = $('btnAutoStartMin');
    if (btnAutoStart) {
        btnAutoStart.disabled = !autoStartState.supported;
        btnAutoStart.classList.toggle('active-toggle', autoStartState.enabled);
        btnAutoStart.setAttribute('aria-checked', String(autoStartState.enabled));
    }
    if (btnAutoStartMin) {
        btnAutoStartMin.disabled = !autoStartState.supported || !autoStartState.enabled;
        btnAutoStartMin.classList.toggle('active-toggle', autoStartState.startMinimized);
        btnAutoStartMin.setAttribute('aria-checked', String(autoStartState.startMinimized));
    }
    const start = $('perfAutoStart');
    const startMin = $('perfAutoStartMin');
    if (!start || !startMin) return;
    start.disabled = !autoStartState.supported;
    start.checked = autoStartState.enabled;
    startMin.disabled = !autoStartState.supported || !autoStartState.enabled;
    startMin.checked = autoStartState.startMinimized;
    $('perfAutoStartNote').hidden = autoStartState.supported;
}

// Seção "Desempenho e início": as mesmas opções da bandeja e do menu, lidas de novo a cada abertura
// e quando a bandeja muda alguma delas.
function syncPerformancePrefs(prefs) {
    if (!prefs) return;
    if ($('perfGameFps')) $('perfGameFps').value = prefs.gameFps === 30 ? '30' : '60';
    if ($('perfEcoOnTray')) $('perfEcoOnTray').checked = prefs.ecoOnTray === true;
    if ($('perfUnfocusedLite')) $('perfUnfocusedLite').checked = prefs.unfocusedLite === true;
    if ($('perfGameGlow')) $('perfGameGlow').checked = prefs.gameGlow === true;
    if ($('perfCloseAction')) $('perfCloseAction').value = ['tray', 'quit'].includes(prefs.closeAction) ? prefs.closeAction : 'ask';
}
async function refreshPerformanceSettings() {
    const hub = window.pokeHub;
    await Promise.all([
        hub.getPerformancePrefs?.().then(syncPerformancePrefs).catch(() => {}),
        hub.getAwake?.().then(syncAwakeUi).catch(() => {}),
        hub.getAutoStart?.().then((state) => { if (state) syncAutoStartUi(state); }).catch(() => {}),
    ]);
}
// Guarda uma opção de "Desempenho e início". Se não deu, avisa e volta o controle para o valor que vale de verdade.
async function savePerformance(call, apply) {
    const status = $('perfStatus');
    try {
        const next = await call();
        if (next == null) throw new Error('sem resposta');
        apply(next);
        if (status) { setText(status, ''); status.hidden = true; }
        return next;
    } catch {
        const text = 'Não foi possível guardar esta opção. Tente de novo.';
        if (status) { setText(status, text); status.hidden = false; }
        showToast({ kind: 'warn', title: 'Desempenho e início', text });
        syncAwakeUi(awakeEnabled);
        syncAutoStartUi();
        await refreshPerformanceSettings();
        return null;
    }
}
function wirePerformanceSettings() {
    window.nexoSyncPerformance = refreshPerformanceSettings;
    window.pokeHub.onPerformancePrefs?.(syncPerformancePrefs);
    const save = (patch) => savePerformance(() => window.pokeHub.setPerformancePrefs(patch), syncPerformancePrefs);
    $('perfGameFps')?.addEventListener('change', (ev) => void save({ gameFps: Number(ev.target.value) }));
    $('perfEcoOnTray')?.addEventListener('change', (ev) => void save({ ecoOnTray: ev.target.checked }));
    $('perfUnfocusedLite')?.addEventListener('change', (ev) => void save({ unfocusedLite: ev.target.checked }));
    $('perfGameGlow')?.addEventListener('change', (ev) => void save({ gameGlow: ev.target.checked }));
    $('perfCloseAction')?.addEventListener('change', (ev) => void save({ closeAction: ev.target.value }));
    // As três abaixo já têm item no menu Mais opções: um clique lá guarda, avisa em caso de erro e sincroniza os dois.
    for (const [id, menuItem] of [['perfAwake', 'btnAwake'], ['perfAutoStart', 'btnAutoStart'], ['perfAutoStartMin', 'btnAutoStartMin']]) {
        $(id)?.addEventListener('change', () => $(menuItem)?.click());
    }
}

async function init() {
    webviewPreloadUrl = await window.pokeHub.getWebviewPreload();
    wireEvents();
    wirePerformanceSettings();
    wireOnboardingWizard();
    wireRichTooltips();
    wireJornadaPilot();
    if (typeof window.pokeHub.getAwake === 'function') {
        window.pokeHub.getAwake().then(syncAwakeUi).catch(() => {});
    }
    if (typeof window.pokeHub.getAutoStart === 'function') {
        window.pokeHub.getAutoStart().then(syncAutoStartUi).catch(() => {});
    }
    if (typeof window.pokeHub.getUpdateState === 'function') {
        window.pokeHub.getUpdateState().then(renderUpdateUi).catch(() => {});
    }
    if (typeof window.pokeHub.getMobileSyncState === 'function') {
        void refreshMobileSyncState();
    }
    await pollSnapshots();
    updateOnboardingBanner();
    startPolling();
    void reopenAfterTrayEco(); // janela recriada depois de liberada pelo Modo Eco
}

const OB_DONE_KEY = 'nexo.onboardingDone';
const OB_DRAFT_KEY = 'nexo.onboardingDraft';
const obState = {
    step: 1,
    preset: 'beginner',
    mode: 'visual',
};

function readObDone() {
    try { return localStorage.getItem(OB_DONE_KEY) === '1'; } catch { return true; }
}

function writeObDone() {
    try {
        localStorage.setItem(OB_DONE_KEY, '1');
        localStorage.removeItem(OB_DRAFT_KEY);
    } catch { /* ignore */ }
    updateOnboardingBanner();
}

// Rascunho do primeiro uso: fechar o guia no meio não perde a etapa nem as escolhas.
function readObDraft() {
    try {
        const draft = JSON.parse(localStorage.getItem(OB_DRAFT_KEY) || 'null');
        return draft && typeof draft === 'object' && !readObDone() ? draft : null;
    } catch { return null; }
}

function saveObDraft() {
    if (readObDone()) return;
    const draft = {
        step: obState.step,
        preset: obState.preset,
        mode: obState.mode,
        minGold: $('obMinGold')?.value,
        caidos: $('obCaidosEnabled')?.checked,
        ballEconomy: $('obBallEconomy')?.checked,
        hunt: $('obHuntGuideMode')?.value,
    };
    try { localStorage.setItem(OB_DRAFT_KEY, JSON.stringify(draft)); } catch { /* ignore */ }
}

function hasAnyConnectedAccount() {
    for (let id = 1; id <= 4; id += 1) {
        const snap = snapshots?.[id];
        const nick = snap?.trainer?.nick && snap.trainer.nick !== '-' ? snap.trainer.nick : '';
        if (nick || snap?.status === 'connected' || snap?.status === 'bridge') return true;
    }
    return false;
}

function syncOnboardingQuickMode() {
    const ecoBtn = $('btnObQuickEco');
    const visBtn = $('btnObQuickVisual');
    const isEco = obState.mode === 'eco';
    if (ecoBtn) {
        ecoBtn.classList.toggle('active', isEco);
        ecoBtn.setAttribute('aria-pressed', String(isEco));
    }
    if (visBtn) {
        visBtn.classList.toggle('active', !isEco);
        visBtn.setAttribute('aria-pressed', String(!isEco));
    }
}

function updateOnboardingBanner() {
    const banner = $('onboardingBanner');
    if (!banner) return;
    const connected = hasAnyConnectedAccount();
    $('obCheckStep1')?.classList.toggle('done', connected);
    syncOnboardingQuickMode();
    const draft = readObDraft();
    setText($('btnStartOnboarding'), draft ? `Continuar guia (passo ${Number(draft.step) || 1} de 7)` : 'Guia completo (7 passos)');
    banner.classList.toggle('hidden', readObDone() || (connected && !draft));
    if ($('onboardingWizard')?.open && obState.step === 2) updateOnboardingStatus1();
}

function updateOnboardingStatus1() {
    const box = $('obAcc1Status');
    if (!box) return;
    const snap1 = snapshots?.[1];
    const nick = snap1?.trainer?.nick && snap1.trainer.nick !== '-' ? snap1.trainer.nick : '';
    const lv = Number(snap1?.trainer?.level || 0);
    const connected = Boolean(nick) || snap1?.status === 'connected' || snap1?.status === 'bridge';
    if (connected) {
        setText(box, `Conta 1: conectada (${nick || 'Conectada'}${lv > 0 ? ` · Nv ${lv}` : ''})`);
    } else {
        setText(box, snap1?.loginInProgress ? 'Conta 1: esperando você entrar pelo navegador' : 'Conta 1: ainda não conectada');
    }
    box.classList.toggle('ok', connected);
    $('btnObOpenGame')?.classList.toggle('hidden', connected);
}

// "keep" mantém a configuração atual da Conta 1 e só grava o que for mudado na etapa 4
function onboardingPresetConfig(presetId = obState.preset) {
    return (presetId === 'keep' ? snapshots?.[1]?.config : globalThis.nexoFarmPresets?.[presetId]?.config) || {};
}

function syncOnboardingStep4FromPreset(presetId = obState.preset) {
    const cfg = onboardingPresetConfig(presetId);
    if ($('obMinGold')) $('obMinGold').value = String(cfg.minGoldReserve ?? 100000);
    if ($('obCaidosEnabled')) $('obCaidosEnabled').checked = cfg.caidosEnabled !== false;
    if ($('obBallEconomy')) $('obBallEconomy').checked = Boolean(cfg.ballEconomy);
    if ($('obHuntGuideMode')) $('obHuntGuideMode').value = cfg.huntGuideMode || 'notify';
}

function syncOnboardingChoices() {
    const lang = window.nexoI18n?.getLang?.() === 'en' ? 'en' : 'pt-BR';
    const mark = (selector, cls, isOn) => document.querySelectorAll(`#onboardingWizard ${selector}`).forEach((btn) => {
        btn.classList.toggle(cls, isOn(btn));
        btn.setAttribute('aria-pressed', String(isOn(btn)));
    });
    mark('[data-ob-lang]', 'primary', (b) => b.dataset.obLang === lang);
    mark('[data-ob-theme]', 'active', (b) => b.dataset.obTheme === (document.documentElement.dataset.theme || 'marinho'));
    mark('[data-ob-preset]', 'active', (b) => b.dataset.obPreset === obState.preset);
    mark('[data-ob-mode]', 'active', (b) => b.dataset.obMode === obState.mode);
    mark('[data-ob-gold]', 'primary', (b) => b.dataset.obGold === $('obMinGold')?.value);
    syncOnboardingQuickMode();
}

function renderOnboardingStep(step = obState.step) {
    obState.step = Math.max(1, Math.min(7, Number(step) || 1));
    const dialog = $('onboardingWizard');
    if (!dialog) return;
    dialog.querySelectorAll('.ob-step').forEach((sec) => {
        sec.classList.toggle('hidden', Number(sec.dataset.obStep) !== obState.step);
    });
    const counter = $('obStepCounter');
    if (counter) counter.textContent = `Passo ${obState.step} de 7`;
    const fill = $('obProgressFill');
    if (fill) fill.style.transform = `scaleX(${(obState.step / 7).toFixed(4)})`;
    $('btnObPrev')?.classList.toggle('hidden', obState.step <= 1);
    $('btnObNext')?.classList.toggle('hidden', obState.step >= 7);
    $('btnObFinish')?.classList.toggle('hidden', obState.step < 7);
    setText($('obStatus'), '');
    syncOnboardingChoices();
    if (obState.step === 2) updateOnboardingStatus1();
    if (obState.step === 6) {
        const sndEl = $('obSoundEnabled');
        if (sndEl) sndEl.checked = soundCfg?.enabled !== false;
        const toastEl = $('obToastEnabled');
        if (toastEl) toastEl.checked = toastPos !== 'off';
        const autoEl = $('obAutoStart');
        if (autoEl) autoEl.checked = Boolean(autoStartState?.enabled);
    }
}

function openOnboardingWizard(step = 0) {
    const dialog = $('onboardingWizard');
    if (!dialog || dialog.open) return;
    const draft = readObDraft();
    obState.preset = draft?.preset || (readObDone() ? 'keep' : 'beginner');
    obState.mode = draft?.mode || (readObDone() && !webviews.has(1) && snapshots?.[1]?.status === 'connected' ? 'eco' : obState.mode);
    syncOnboardingStep4FromPreset(obState.preset);
    if (draft) {
        if ($('obMinGold')) $('obMinGold').value = String(draft.minGold ?? 100000);
        if ($('obCaidosEnabled')) $('obCaidosEnabled').checked = draft.caidos !== false;
        if ($('obBallEconomy')) $('obBallEconomy').checked = Boolean(draft.ballEconomy);
        if ($('obHuntGuideMode')) $('obHuntGuideMode').value = draft.hunt || 'notify';
    }
    renderOnboardingStep(step || draft?.step || 1);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    $(obState.step < 7 ? 'btnObNext' : 'btnObFinish')?.focus();
}

function closeOnboardingWizard() {
    const dialog = $('onboardingWizard');
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
}

// Grava na Conta 1 as escolhas das etapas 3 e 4
async function applyOnboardingChoices() {
    const minGold = Math.max(0, Math.floor(Number($('obMinGold')?.value || 0) || 0));
    const patch = {
        ...(obState.preset === 'keep' ? {} : onboardingPresetConfig()),
        minGoldReserve: minGold,
        caidosEnabled: Boolean($('obCaidosEnabled')?.checked ?? true),
        ballEconomy: Boolean($('obBallEconomy')?.checked ?? false),
        huntGuideMode: $('obHuntGuideMode')?.value || 'notify',
    };
    const result = await sendAction('set-config', { config: patch }, 1).catch((error) => ({ ok: false, error: error.message }));
    setText($('obStatus'), result?.ok ? '' : `Não foi possível gravar na Conta 1. ${result?.error || 'Tente de novo.'}`);
    return Boolean(result?.ok);
}

// Começa a farmar no modo escolhido; conta sem login passa antes pela conexão
async function startChosenMode(acc) {
    if (obState.mode === 'visual') {
        if (!webviews.has(acc)) await runAccountAction(acc, 'game');
    } else if (webviews.has(acc)) await runAccountAction(acc, 'eco');
    else if (snapshots[acc]?.status !== 'connected') await runAccountAction(acc, 'start');
}

async function connectFromOnboarding(action, service) {
    setText($('obStatus'), `Abrindo o login da ${service}…`);
    const result = await runConnectionAction(action, { interactive: true }, 1);
    setText($('obStatus'), result?.ok ? `Conclua o login da ${service} na janela que abriu e volte aqui.`
        : result?.error || `Não foi possível abrir o login da ${service}.`);
}

function wireOnboardingWizard() {
    $('btnStartOnboarding')?.addEventListener('click', () => openOnboardingWizard());
    $('btnObQuickConn')?.addEventListener('click', () => {
        window.hubUi?.openSettings?.('connections', activeAccount || 1);
    });
    $('btnObQuickEco')?.addEventListener('click', () => {
        obState.mode = 'eco';
        syncOnboardingQuickMode();
    });
    $('btnObQuickVisual')?.addEventListener('click', () => {
        obState.mode = 'visual';
        syncOnboardingQuickMode();
    });
    $('btnObQuickStart')?.addEventListener('click', () => void startChosenMode(activeAccount || 1));
    $('btnOpenOnboarding')?.addEventListener('click', () => {
        const dlg = $('automationSettings');
        if (dlg?.open) dlg.close();
        openOnboardingWizard();
    });
    $('btnDismissOnboarding')?.addEventListener('click', () => writeObDone());
    $('btnCloseOnboarding')?.addEventListener('click', () => closeOnboardingWizard());
    $('btnObSkip')?.addEventListener('click', () => {
        writeObDone();
        closeOnboardingWizard();
    });
    const goToStep = (step) => {
        renderOnboardingStep(step);
        // O botão clicado pode sumir na primeira e na última etapa
        if (document.activeElement === document.body || document.activeElement?.classList.contains('hidden')) {
            $(obState.step < 7 ? 'btnObNext' : 'btnObFinish')?.focus();
        }
    };
    $('btnObPrev')?.addEventListener('click', () => goToStep(obState.step - 1));
    $('btnObNext')?.addEventListener('click', () => goToStep(obState.step + 1));

    const wiz = $('onboardingWizard');
    if (!wiz) return;
    // Roda depois dos cliques das opções: guarda e marca cada escolha na hora
    const keepChoices = () => {
        if (!wiz.open) return;
        saveObDraft();
        syncOnboardingChoices();
    };
    wiz.addEventListener('click', keepChoices);
    wiz.addEventListener('input', keepChoices);
    wiz.addEventListener('close', updateOnboardingBanner);

    wiz.querySelectorAll('[data-ob-lang]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const lang = btn.dataset.obLang;
            document.querySelector(`[data-lang-pick="${lang}"]`)?.click();
        });
    });

    wiz.querySelectorAll('[data-ob-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const theme = btn.dataset.obTheme;
            document.querySelector(`#themeSwatches [data-theme-pick="${theme}"]`)?.click();
        });
    });

    $('btnObOpenGame')?.addEventListener('click', () => void runAccountAction(1, 'start'));

    $('btnObOpenConn')?.addEventListener('click', () => {
        window.hubUi?.openSettings?.('connections', 1);
    });

    wiz.querySelectorAll('[data-ob-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            obState.preset = btn.dataset.obPreset || 'beginner';
            syncOnboardingStep4FromPreset(obState.preset);
        });
    });

    wiz.querySelectorAll('[data-ob-gold]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const input = $('obMinGold');
            if (input) input.value = String(btn.dataset.obGold || 0);
        });
    });

    $('btnObTwitch')?.addEventListener('click', () => void connectFromOnboarding('login-twitch', 'Twitch'));
    $('btnObKick')?.addEventListener('click', () => void connectFromOnboarding('login-kick', 'Kick'));
    $('btnObPasteTokens')?.addEventListener('click', () => {
        window.hubUi?.openSettings?.('connections', 1);
    });

    wiz.querySelectorAll('[data-ob-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            obState.mode = btn.dataset.obMode || 'visual';
        });
    });

    // Som, avisos e início com o Windows valem na hora, como nas Configurações
    $('obSoundEnabled')?.addEventListener('change', async (ev) => {
        if (typeof window.pokeHub?.setSoundConfig !== 'function') return;
        soundCfg = await window.pokeHub.setSoundConfig({ enabled: ev.target.checked }).catch(() => soundCfg);
        if ($('sndEnabled')) $('sndEnabled').checked = Boolean(soundCfg?.enabled);
    });
    $('obToastEnabled')?.addEventListener('change', (ev) => {
        let pos = 'top-right';
        try { pos = localStorage.getItem('nexo_toast_pos') || pos; } catch { /* ignore */ }
        setToastPos(ev.target.checked ? pos : 'off');
    });
    $('obAutoStart')?.addEventListener('change', async (ev) => {
        if (typeof window.pokeHub?.setAutoStart !== 'function') return;
        const next = await window.pokeHub.setAutoStart({ enabled: ev.target.checked }).catch(() => null);
        if (next) syncAutoStartUi(next);
        if (!next || next.ok === false) {
            ev.target.checked = autoStartState.enabled;
            showToast({ kind: 'warn', title: 'Iniciar com o Windows', text: next?.error || 'Não foi possível salvar.' });
        }
    });

    $('btnObMobile')?.addEventListener('click', () => $('btnMobileSync')?.click());
    $('btnObCopyAccounts')?.addEventListener('click', async () => {
        if (await applyOnboardingChoices()) window.hubUi?.openConfigCopy?.('general', 1);
    });

    $('btnObFinish')?.addEventListener('click', async (ev) => {
        const button = ev.currentTarget;
        button.disabled = true;
        const saved = await applyOnboardingChoices();
        button.disabled = false;
        if (!saved) return;
        writeObDone();
        closeOnboardingWizard();
        showToast({ kind: 'ok', title: 'Guia inicial', text: 'Escolhas gravadas na Conta 1.' });
        await startChosenMode(1);
    });
}

function wireRichTooltips() {
    let tipPop = null;
    let tipTarget = null;
    const hide = () => {
        if (tipTarget) {
            tipTarget.removeAttribute('aria-describedby');
            tipTarget = null;
        }
        if (!tipPop) return;
        try { tipPop.hidePopover?.(); } catch { /* popover unsupported */ }
        tipPop.hidden = true;
    };
    const show = (el) => {
        const text = el?.dataset?.nexoTip?.trim();
        if (!text) return;
        if (tipTarget && !tipTarget.isConnected) hide();
        const otherPop = $('nexoTipPop');
        if (otherPop && !otherPop.hidden) {
            try { otherPop.hidePopover?.(); } catch { /* popover unsupported */ }
            otherPop.hidden = true;
        }
        if (!tipPop) {
            tipPop = document.createElement('div');
            tipPop.id = 'nexoRichTipPop';
            tipPop.className = 'tip-pop nexo-rich-tip';
            tipPop.setAttribute('role', 'tooltip');
            tipPop.setAttribute('popover', 'manual');
            document.body.append(tipPop);
        }
        if (tipPop.parentElement !== document.body) document.body.append(tipPop);
        if (tipTarget && tipTarget !== el) tipTarget.removeAttribute('aria-describedby');
        tipTarget = el;
        el.setAttribute('aria-describedby', tipPop.id);
        tipPop.textContent = text;
        tipPop.hidden = false;
        try { tipPop.showPopover?.(); } catch { /* popover unsupported */ }
        const r = el.getBoundingClientRect();
        const maxW = Math.min(320, Math.max(180, window.innerWidth - 16));
        tipPop.style.maxWidth = `${maxW}px`;
        const pr = tipPop.getBoundingClientRect();
        const pw = pr.width || maxW;
        const left = Math.min(Math.max(8, window.innerWidth - pw - 8), Math.max(8, r.left));
        tipPop.style.left = `${left}px`;
        const below = r.bottom + 8;
        tipPop.style.top = `${below}px`;
        const ph = tipPop.getBoundingClientRect().height;
        if (below + ph > window.innerHeight - 8) {
            tipPop.style.top = `${Math.max(8, r.top - ph - 8)}px`;
        }
    };
    document.addEventListener('mouseover', (ev) => {
        const el = ev.target?.closest?.('[data-nexo-tip]');
        if (el) show(el);
    });
    document.addEventListener('mouseout', (ev) => {
        if (tipTarget && !tipTarget.isConnected) hide();
        const el = ev.target?.closest?.('[data-nexo-tip]');
        if (el && ev.relatedTarget?.closest?.('[data-nexo-tip]') !== el) hide();
    });
    document.addEventListener('focusin', (ev) => {
        const el = ev.target?.closest?.('[data-nexo-tip]');
        if (el) show(el);
    });
    document.addEventListener('focusout', (ev) => {
        const el = ev.target?.closest?.('[data-nexo-tip]');
        if (el) hide();
    });
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') hide();
    });
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
}

init();
