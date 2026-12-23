// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Camada de sincronizacao LAN/Local, instalacao direta no Android, autenticacao QR/PIN e handoff PC <-> Celular.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { writeFileAtomic } from './atomic-write.mjs';
import { createServer } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createRemotePushTopic } from './mobile-push.mjs';
import { renderQrSvg } from './qr-svg.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = process.env.NEXO_APP_ROOT ? resolve(process.env.NEXO_APP_ROOT) : resolve(HERE, '..', '..');
const MOBILE_HUB_HTML_PATH = join(HERE, 'mobile-hub.html');
const FARM_PRESETS_PATH = join(HERE, 'farm-presets.js');
const ICON_PNG_PATH = join(REPO_ROOT, 'assets', 'nexo-pokebot-icon.png');
const staticFileCache = new Map();

function readStaticFileCached(filePath, encoding) {
    try {
        const { mtimeMs } = statSync(filePath);
        const cached = staticFileCache.get(filePath);
        if (cached && cached.mtimeMs === mtimeMs && cached.encoding === encoding) {
            return cached.content;
        }
        const content = encoding ? readFileSync(filePath, encoding) : readFileSync(filePath);
        staticFileCache.set(filePath, { mtimeMs, encoding, content });
        return content;
    } catch {
        staticFileCache.delete(filePath);
        return null;
    }
}
const PEER_FILENAME = '.pokebot-mobile-peer.json';
const PAIR_CODE_TTL_MS = 5 * 60_000;
const SETUP_CODE_TTL_MS = 10 * 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCK_MS = 60_000;
const DEFAULT_ACCOUNTS = [1, 2, 3, 4];

const APP_VERSION = (() => {
    try {
        return String(JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version || '1.0.26');
    } catch {
        return '1.0.26';
    }
})();

const SENSITIVE_OR_TRANSIENT_CONFIG_KEYS = new Set([
    'liveTwitchToken',
    'liveTwitchDeviceId',
    'liveKickToken',
    'browserProfile',
]);

function ipv4Priority(address) {
    if (address.startsWith('192.168.')) return 0;
    if (address.startsWith('10.')) return 1;
    if (address.startsWith('172.')) {
        const second = Number(address.split('.')[1]);
        if (second >= 16 && second <= 31) return 2;
    }
    if (address.startsWith('169.254.')) return 4;
    return 3;
}

/**
 * Lista os enderecos IPv4 nao internos da maquina ordenando faixas privadas LAN (RFC1918) primeiro.
 * @param {object} [ifaces] Mapa no formato os.networkInterfaces() (opcional para testes).
 * @returns {string[]} Enderecos IPv4 unicos ordenados por prioridade LAN.
 */
export function listLanIpv4Addresses(ifaces = networkInterfaces()) {
    const found = new Set();
    for (const entries of Object.values(ifaces || {})) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
            if (!entry || entry.internal) continue;
            if (entry.family !== 'IPv4' && entry.family !== 4) continue;
            if (typeof entry.address === 'string' && entry.address) {
                found.add(entry.address);
            }
        }
    }
    return [...found].sort((a, b) => {
        const pa = ipv4Priority(a);
        const pb = ipv4Priority(b);
        if (pa !== pb) return pa - pb;
        return a.localeCompare(b);
    });
}

function resolveController(controllersMap, account) {
    if (!controllersMap) return null;
    const raw = controllersMap instanceof Map
        ? (controllersMap.get(account) ?? controllersMap.get(Number(account)) ?? controllersMap.get(String(account)))
        : (controllersMap[account] ?? controllersMap[String(account)]);
    if (!raw || typeof raw !== 'object') return null;
    if (raw.controller && typeof raw.controller === 'object') return raw.controller;
    if (raw.instance?.controller && typeof raw.instance.controller === 'object') return raw.instance.controller;
    return raw;
}

function sanitizeConfig(cfg) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return null;
    const clean = {};
    for (const [k, v] of Object.entries(cfg)) {
        if (SENSITIVE_OR_TRANSIENT_CONFIG_KEYS.has(k)) continue;
        if (v !== undefined && typeof v !== 'function') {
            clean[k] = v;
        }
    }
    return clean;
}

function isRunningStatus(status) {
    return status === 'connected' || status === 'connecting' || status === 'bridge';
}

// Em espera ou com reconexão marcada também precisa de pausa, senão volta sozinha depois do pedido.
function willRunSoon(snap) {
    return isRunningStatus(snap?.status) || snap?.status === 'standby' || Boolean(snap?.gameIntel?.serverHealth?.reconnectAt);
}

/**
 * Exporta um pacote portavel (sessoes PokeIdle, tokens Twitch/Kick e configuracoes seguras) das contas.
 * @param {Map|object} controllersMap Mapa de controladores das contas 1..4.
 * @param {object} [options] Origem ('pc' ou 'mobile') e lista de contas.
 * @returns {object} Pacote nexo-sync-v1 pronto para transporte ou backup JSON.
 */
export function exportSyncBundle(controllersMap, { source = 'pc', accounts = DEFAULT_ACCOUNTS } = {}) {
    const outAccounts = {};
    for (const acc of accounts) {
        const ctrl = resolveController(controllersMap, acc);
        if (!ctrl) continue;

        const rawSess = ctrl.getRawSession?.() || null;
        const session = rawSess?.token && rawSess?.nick
            ? {
                nick: String(rawSess.nick),
                token: String(rawSess.token),
                provedor: rawSess.provedor ?? null,
                dispositivo: rawSess.dispositivo ?? null,
            }
            : null;

        const rawLive = ctrl.getLiveCredentials?.() || null;
        const hasLive = Boolean(rawLive && (rawLive.twitchToken || rawLive.twitchDeviceId || rawLive.kickToken));
        const liveCredentials = hasLive
            ? {
                twitchToken: String(rawLive.twitchToken || ''),
                twitchDeviceId: String(rawLive.twitchDeviceId || ''),
                kickToken: String(rawLive.kickToken || ''),
            }
            : null;

        const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false }) || null;
        const config = snap?.config ? sanitizeConfig(snap.config) : null;
        const wasRunning = isRunningStatus(snap?.status);

        if (session || liveCredentials || config) {
            outAccounts[acc] = {
                session,
                liveCredentials,
                config,
                wasRunning,
            };
        }
    }

    return {
        schema: 'nexo-sync-v1',
        exportedAt: Date.now(),
        source: String(source || 'pc'),
        accounts: outAccounts,
    };
}

/**
 * Importa um pacote nexo-sync-v1 para os controladores locais, aplicando config, sessao e tokens de live.
 * @param {Map|object} controllersMap Mapa de controladores das contas 1..4.
 * @param {object} bundle Pacote nexo-sync-v1 recebido do outro dispositivo.
 * @param {object} [options] Contas alvo, overwriteConfig, autoStart e logger.
 * @returns {{ ok: boolean, error?: string, imported: number[], skipped: number[], started: number[], errors: object[] }}
 */
export function importSyncBundle(controllersMap, bundle, { accounts = DEFAULT_ACCOUNTS, overwriteConfig = true, autoStart = false, log } = {}) {
    if (!bundle || typeof bundle !== 'object' || bundle.schema !== 'nexo-sync-v1' || !bundle.accounts || typeof bundle.accounts !== 'object') {
        return {
            ok: false,
            error: 'Bundle de sincronizacao invalido (schema esperado: nexo-sync-v1).',
            imported: [],
            skipped: [],
            started: [],
            errors: [{ account: null, error: 'Schema invalido' }],
        };
    }

    const imported = [];
    const skipped = [];
    const started = [];
    const errors = [];
    const fail = (account, stage, error) => errors.push({ account, stage, error: error?.message || String(error) });

    for (const acc of accounts) {
        const entry = bundle.accounts[acc] ?? bundle.accounts[String(acc)];
        const ctrl = resolveController(controllersMap, acc);
        if (!entry || typeof entry !== 'object' || !ctrl) {
            skipped.push(acc);
            continue;
        }

        const safePatch = overwriteConfig ? sanitizeConfig(entry.config) : null;
        const hasConfig = Boolean(safePatch && Object.keys(safePatch).length);
        const live = entry.liveCredentials;
        const hasLive = Boolean(live && typeof live === 'object' && (live.twitchToken || live.kickToken));
        const hasSession = entry.session != null;
        if (!hasSession && !hasConfig && !hasLive) {
            skipped.push(acc);
            continue;
        }

        let stage = 'session';
        try {
            if (hasSession) {
                const result = ctrl.importSession?.(entry.session);
                if (!result?.ok) throw new Error(result?.error || 'Não foi possível importar a sessão.');
            }
            if (hasConfig) {
                stage = 'config';
                ctrl.updateConfig(safePatch);
            }
            if (hasLive) {
                stage = 'liveCredentials';
                const result = ctrl.importLiveTokens?.(live, { activate: false });
                if (!result?.ok) throw new Error(result?.error || 'Não foi possível importar os tokens de live.');
            }
            imported.push(acc);
            log?.(`[mobile-sync] Conta ${acc} (${entry.session?.nick || 'config'}) importada.`);

            if (autoStart && (hasSession || ctrl.getRawSession?.()?.token)) {
                stage = 'start';
                const startedOk = typeof ctrl.reconnect === 'function' ? ctrl.reconnect() : ctrl.start?.();
                if (startedOk !== true) throw new Error('O destino não conseguiu iniciar a conexão.');
                started.push(acc);
            }
        } catch (error) {
            fail(acc, stage, error);
        }
    }

    const error = errors.map(({ account, error: message }) => `Conta ${account}: ${message}`).join(' | ');
    return { ok: errors.length === 0, ...(error ? { error } : {}), imported, skipped, started, errors };
}

function digestToken(value) {
    return createHash('sha256').update(String(value || '')).digest();
}

function safeEqual(expected, received) {
    if (!expected || !received) return false;
    return timingSafeEqual(digestToken(expected), digestToken(received));
}

function generatePin() {
    const num = 100000 + (randomBytes(4).readUInt32BE(0) % 900000);
    return String(num);
}

function generatePairCode() {
    return randomBytes(12).toString('hex');
}

function generateSetupCode() {
    return randomBytes(5).toString('hex');
}

function generateBearerToken() {
    return randomBytes(24).toString('hex');
}

function resolveRequestOrigin(req, fallbackUrl) {
    const rawHost = String(req?.headers?.host || '').trim();
    if (/^[a-zA-Z0-9._-]+(:\d{1,5})?$/.test(rawHost)) {
        return `http://${rawHost}`;
    }
    return fallbackUrl;
}

function createTarHeader(entryPath, size, mtimeMs, isShell) {
    const hdr = Buffer.alloc(512, 0);
    const writeStr = (off, str, len) => {
        const buf = Buffer.from(String(str), 'utf8');
        buf.copy(hdr, off, 0, Math.min(len, buf.length));
    };
    const safeName = entryPath.replace(/\\/g, '/').slice(0, 99);
    writeStr(0, safeName, 100);
    writeStr(100, isShell ? '0000755\0' : '0000644\0', 8);
    writeStr(108, '0000000\0', 8);
    writeStr(116, '0000000\0', 8);
    writeStr(124, `${size.toString(8).padStart(11, '0')}\0`, 12);
    const sec = Math.max(0, Math.floor((Number(mtimeMs) || Date.now()) / 1000));
    writeStr(136, `${sec.toString(8).padStart(11, '0')}\0`, 12);
    writeStr(148, '        ', 8);
    hdr[156] = 0x30; // '0' regular file
    writeStr(257, 'ustar\0', 6);
    writeStr(263, '00', 2);

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += hdr[i];
    writeStr(148, `${sum.toString(8).padStart(6, '0')}\0 `, 8);
    return hdr;
}

function collectRuntimeFiles(dirPath, rootDir, out) {
    if (!existsSync(dirPath)) return;
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
        if (entry.name.startsWith('.pokebot-') || entry.name === 'node_modules' || entry.name === '.git') continue;
        const full = join(dirPath, entry.name);
        if (entry.isDirectory()) {
            collectRuntimeFiles(full, rootDir, out);
        } else if (entry.isFile()) {
            out.push({
                full,
                rel: relative(rootDir, full).replace(/\\/g, '/'),
            });
        }
    }
}

const headlessTarCache = new Map();

/**
 * Empacota em .tar.gz apenas os arquivos leves do runtime Android (zero dados pessoais ou Electron).
 * @param {string} [rootDir=REPO_ROOT] Raiz do repositorio.
 * @returns {Buffer} Arquivo .tar.gz pronto para download via LAN e extracao no Termux.
 */
export function buildHeadlessTarGz(rootDir = REPO_ROOT) {
    const cacheKey = resolve(rootDir);
    const files = [];
    for (const fixedRel of ['package.json', 'assets/nexo-pokebot-icon.png', 'scripts/termux-start.sh']) {
        const full = join(rootDir, fixedRel);
        if (existsSync(full)) {
            files.push({ full, rel: fixedRel });
        }
    }
    collectRuntimeFiles(join(rootDir, 'src', 'headless'), rootDir, files);
    collectRuntimeFiles(join(rootDir, 'src', 'modules'), rootDir, files);

    let maxMtimeMs = 0;
    const statsByFile = [];
    for (const item of files) {
        const st = statSync(item.full);
        if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
        statsByFile.push(st.mtimeMs);
    }
    const cacheSig = `${files.length}:${maxMtimeMs}`;
    const cached = headlessTarCache.get(cacheKey);
    if (cached && cached.sig === cacheSig) {
        return cached.buffer;
    }

    const chunks = [];
    for (let i = 0; i < files.length; i++) {
        const item = files[i];
        let data = readFileSync(item.full);
        const isShell = item.rel.endsWith('.sh');
        if (isShell) {
            data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
        }
        chunks.push(createTarHeader(`nexo-pokebot/${item.rel}`, data.length, statsByFile[i], isShell));
        chunks.push(data);
        const rem = data.length % 512;
        if (rem !== 0) {
            chunks.push(Buffer.alloc(512 - rem, 0));
        }
    }
    chunks.push(Buffer.alloc(1024, 0));
    const buffer = gzipSync(Buffer.concat(chunks), { level: 6 });
    headlessTarCache.set(cacheKey, { sig: cacheSig, buffer });
    return buffer;
}

function escapeLandingHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const ANDROID_APK_URL = 'https://github.com/felipegakkeku/nexo-pokebot/releases/latest/download/nexo-pokebot-mobile.apk';

function buildMobileLandingHtml({ valid, origin, pairCode, pushTopic, deviceName }) {
    const remoteHref = valid ? `/?pair=${encodeURIComponent(pairCode)}` : '/';
    const deepLinkParams = new URLSearchParams({ origin: String(origin || ''), pairCode: String(pairCode || '') });
    const cleanPushTopic = String(pushTopic || '').trim();
    if (cleanPushTopic) deepLinkParams.set('pushTopic', cleanPushTopic);
    const appPairHref = valid ? `nexobot://pair?${deepLinkParams.toString()}` : '#';
    const safeAppPairHref = escapeLandingHtml(appPairHref);
    const safeApkUrl = escapeLandingHtml(ANDROID_APK_URL);
    const ntfyStoreUrl = 'https://apps.apple.com/app/ntfy/id1625396347';
    const ntfyAppHref = cleanPushTopic ? `ntfy://ntfy.sh/${encodeURIComponent(cleanPushTopic)}` : '';
    const safeNtfyStoreUrl = escapeLandingHtml(ntfyStoreUrl);
    const safeNtfyHref = escapeLandingHtml(ntfyAppHref);
    const safePushTopic = escapeLandingHtml(cleanPushTopic);
    const safeDev = escapeLandingHtml(deviceName || 'PC');

    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#0b0c10" />
  <title>Nexo PokeBot - Celular</title>
  <style>
    :root{color-scheme:dark;--bg:#0b0c10;--card:#131823;--line:#243044;--txt:#e6edf3;--muted:#93a4bd;--pri:#0ea5e9;--ok:#10b981;}
    *{box-sizing:border-box}
    body{margin:0;padding:18px 16px 32px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--txt);line-height:1.45}
    .wrap{max-width:520px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
    .head{display:flex;align-items:center;gap:12px}
    .head img{width:42px;height:42px;border-radius:10px}
    .head h1{margin:0;font-size:1.15rem}
    .head p{margin:2px 0 0;font-size:.82rem;color:var(--muted)}
    .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px}
    .card h2{margin:0;font-size:1rem}
    .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.72rem;font-weight:700;background:rgba(16,185,129,.16);color:var(--ok);width:fit-content}
    .cmd{display:block;width:100%;padding:12px;border-radius:10px;background:#080a0f;border:1px solid var(--line);color:#7dd3fc;font-family:ui-monospace,monospace;font-size:.82rem;word-break:break-all;user-select:all}
    .btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;padding:12px 16px;border:0;border-radius:11px;font-size:.95rem;font-weight:700;text-decoration:none;cursor:pointer}
    .btn-pri{background:var(--pri);color:#04121d}
    .btn-ok{background:var(--ok);color:#031911}
    .btn-sec{background:#1c2536;color:var(--txt);border:1px solid var(--line)}
    .warn{padding:11px 12px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.4);color:#fde68a;font-size:.82rem;line-height:1.45}
    .steps{margin:0;padding-left:18px;font-size:.84rem;color:var(--txt);display:flex;flex-direction:column;gap:4px}
    .hint{margin:0;font-size:.83rem;color:var(--muted)}
    .status{font-size:.82rem;color:var(--ok);min-height:1.1em}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="head">
      <img src="/icon.png" alt="Nexo PokeBot" />
      <div>
        <h1>Nexo PokeBot Mobile</h1>
        <p>Conectado ao PC: ${safeDev}</p>
      </div>
    </div>
    ${valid ? `
    <div class="card" id="androidCard1">
      <span class="badge">SIGA OS 2 PASSOS ATE O FIM</span>
      <h2>1. Instalar o App Android (APK)</h2>
      <p class="hint">Primeiro baixe e instale o aplicativo oficial do Nexo PokeBot no seu celular.</p>
      <a class="btn btn-pri" href="${safeApkUrl}" target="_blank" rel="noopener">Passo 1: Baixar e instalar App (APK)</a>
      <div class="warn"><b>Aviso do Google Play Protect:</b> e normal o Android ou Play Protect avisar ou tentar bloquear a instalacao porque este e um aplicativo independente fora da Play Store. Toque em <b>Mais detalhes</b> &gt; <b>Instalar assim mesmo</b> e libere <b>Fontes desconhecidas</b> se pedir.</div>
    </div>
    <div class="card" id="androidCard2">
      <h2>2. Sincronizar o App com o PC</h2>
      <p class="hint"><b>Depois</b> de instalar o APK acima, toque no botao verde abaixo para abrir o app ja pareado com este PC:</p>
      <a class="btn btn-ok" href="${safeAppPairHref}">Passo 2: Sincronizar no App instalado</a>
      <ol class="steps">
        <li>Confirme o pareamento quando o app abrir.</li>
        <li>Aceite as permissoes de notificacao e bateria para nao encerrar em segundo plano.</li>
      </ol>
      <p class="hint">Conclua ate o fim para funcionar corretamente o <b>controle remoto</b>, os <b>alertas 4G/5G fora de casa</b> e a transferencia para <b>farmar apenas pelo celular</b>.</p>
    </div>
    <div class="card" id="iosCard">
      <span class="badge" id="iosBadge">IPHONE / IPAD (IOS)</span>
      <h2>iPhone / iPad (Safari + Alertas ntfy)</h2>
      <p class="hint"><b>Passo 1 (Tela de Início):</b> abra no Safari e toque em <b>Compartilhar</b> &gt; <b>Adicionar à Tela de Início</b> &gt; <b>Adicionar</b>.</p>
      <a class="btn btn-pri" href="${remoteHref}">Abrir Painel no Safari</a>
      <p class="hint"><b>Passo 2 (Alertas 4G/5G fora de casa, grátis):</b> instale o app gratuito <b>ntfy</b> na App Store e assine o tópico abaixo.</p>
      <a class="btn btn-sec" href="${safeNtfyStoreUrl}" target="_blank" rel="noopener">Instalar app ntfy (App Store)</a>
      ${cleanPushTopic ? `<a class="btn btn-ok" href="${safeNtfyHref}">Assinar alertas 4G/5G no ntfy</a>
      <p class="hint">Ou copie e cole este tópico manualmente no app ntfy:</p>
      <code class="cmd">${safePushTopic}</code>` : ''}
      <p class="hint">No iOS, o sistema encerra processos em segundo plano; por isso no iPhone/iPad o uso é Controle Remoto do PC + Alertas 4G/5G fora de casa (o farm segue rodando no PC).</p>
    </div>
    <div class="card">
      <h2>Alternativa rapida: controlar pelo navegador</h2>
      <p class="hint">Abre o painel direto neste navegador (sem alertas 4G/5G em segundo plano).</p>
      <a class="btn btn-sec" href="${remoteHref}">Abrir Painel do PC no navegador</a>
    </div>` : `
    <div class="card">
      <h2>Codigo expirado ou ausente</h2>
      <p class="hint">No Hub do PC, clique em <b>Celular</b> -&gt; <b>Ligar servidor Celular</b> e aponte a camera para o QR Code novamente, ou entre com o PIN de 6 digitos abaixo.</p>
      <a class="btn btn-pri" href="/">Ir para tela de PIN</a>
    </div>`}
  </div>
  <script>
    (function () {
      var isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '')
        || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
      if (!isIos) return;
      var wrap = document.querySelector('.wrap');
      var iosCard = document.getElementById('iosCard');
      var androidCard1 = document.getElementById('androidCard1');
      var iosBadge = document.getElementById('iosBadge');
      if (iosBadge) iosBadge.textContent = 'RECOMENDADO PARA IPHONE / IPAD';
      if (wrap && iosCard && androidCard1) wrap.insertBefore(iosCard, androidCard1);
    })();
  </script>
</body>
</html>`;
}

function buildTermuxLanInstallScript({ origin, token, deviceName }) {
    const safeOrigin = String(origin || '').replace(/\/+$/, '');
    const peerObj = JSON.stringify({
        url: safeOrigin,
        token: String(token || ''),
        deviceName: String(deviceName || 'PC'),
        pairedAt: Date.now(),
    });
    const peerB64 = Buffer.from(peerObj, 'utf8').toString('base64');

    return [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '',
        `PC_URL='${safeOrigin}'`,
        `NEXO_TOKEN='${token}'`,
        'INSTALL_DIR="$HOME/nexo-pokebot"',
        'TMP_TGZ="$(mktemp)"',
        'cleanup_tmp() { rm -f "$TMP_TGZ"; }',
        'trap cleanup_tmp EXIT',
        '',
        'echo "[Nexo PokeBot] Preparando ambiente no Android..."',
        'if command -v pkg >/dev/null 2>&1; then',
        '  NEED_PKG=0',
        '  if ! command -v node >/dev/null 2>&1; then',
        '    NEED_PKG=1',
        '  else',
        '    NODE_MAJ="$(node -p "process.versions.node.split(\'.\')[0]" 2>/dev/null || echo 0)"',
        '    if [ "$NODE_MAJ" -lt 22 ]; then NEED_PKG=1; fi',
        '  fi',
        '  if ! command -v curl >/dev/null 2>&1 || ! command -v tar >/dev/null 2>&1; then',
        '    NEED_PKG=1',
        '  fi',
        '  if [ "$NEED_PKG" -eq 1 ]; then',
        '    pkg update -y && pkg install -y nodejs-lts curl tar',
        '  fi',
        'fi',
        '',
        'echo "[Nexo PokeBot] Baixando bot direto do PC ($PC_URL)..."',
        'curl -fsSL -H "Authorization: Bearer $NEXO_TOKEN" "$PC_URL/api/setup/bundle.tar.gz" -o "$TMP_TGZ"',
        'mkdir -p "$HOME"',
        'tar -xzf "$TMP_TGZ" -C "$HOME"',
        'chmod +x "$INSTALL_DIR/scripts/termux-start.sh" 2>/dev/null || true',
        '',
        'BIN_DIR="${PREFIX:-$HOME/.local}/bin"',
        'mkdir -p "$BIN_DIR"',
        'cat > "$BIN_DIR/nexo" <<\'EOF\'',
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'exec bash "${NEXO_DIR:-$HOME/nexo-pokebot}/scripts/termux-start.sh" "$@"',
        'EOF',
        'chmod +x "$BIN_DIR/nexo"',
        '',
        'echo "[Nexo PokeBot] Gravando pareamento automatico com o PC..."',
        `NEXO_PEER_B64='${peerB64}' NEXO_INSTALL_DIR="$INSTALL_DIR" node --input-type=module -e '`,
        'import { mkdirSync, writeFileSync } from "node:fs";',
        'import { join } from "node:path";',
        'import { pathToFileURL } from "node:url";',
        'const mod = await import(pathToFileURL(join(process.env.NEXO_INSTALL_DIR, "src", "headless", "data-dir.mjs")).href);',
        'const root = mod.ensureDataRoot();',
        'mkdirSync(root, { recursive: true });',
        'const raw = Buffer.from(process.env.NEXO_PEER_B64, "base64").toString("utf8");',
        'writeFileSync(join(root, ".pokebot-mobile-peer.json"), raw, "utf8");',
        'console.log("[Nexo PokeBot] Pareado em " + root);',
        '\'',
        '',
        'echo "[Nexo PokeBot] Instalacao pronta! Puxando sessoes do PC e iniciando..."',
        'exec bash "$INSTALL_DIR/scripts/termux-start.sh" --pull-on-boot',
        '',
    ].join('\n');
}

function sendJson(res, statusCode, data) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
    return new Promise((resolveBody, rejectBody) => {
        const chunks = [];
        let total = 0;
        let settled = false;
        req.on('data', (chunk) => {
            if (settled) return;
            total += chunk.length;
            if (total > maxBytes) {
                settled = true;
                rejectBody(new Error('Corpo da requisicao excedeu o limite permitido.'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                resolveBody({});
                return;
            }
            let parsed;
            try {
                parsed = JSON.parse(raw);
            } catch {
                rejectBody(new Error('JSON invalido no corpo da requisicao.'));
                return;
            }
            // Só objeto: "null", número ou lista quebravam body.pin/body.account e derrubavam o processo
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                rejectBody(new Error('O corpo da requisicao deve ser um objeto JSON.'));
                return;
            }
            resolveBody(parsed);
        });
        req.on('error', (err) => {
            if (settled) return;
            settled = true;
            rejectBody(err);
        });
    });
}

function isLoopbackLocalRequest(req) {
    const remote = String(req.socket?.remoteAddress || '');
    const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLoopback) return false;
    if (req.headers?.['x-forwarded-for'] || req.headers?.forwarded) return false;
    const hostHeader = String(req.headers?.host || '').trim();
    return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader);
}

function extractRequestToken(req) {
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string') {
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (match && match[1]) return match[1].trim();
    }
    const headerToken = req.headers?.['x-nexo-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
        return headerToken.trim();
    }
    return '';
}

function normalizePeerUrl(rawUrl) {
    let clean = String(rawUrl || '').trim();
    if (!clean) throw new Error('Informe o endereco do dispositivo (ex.: http://192.168.1.50:17899).');
    if (!/^https?:\/\//i.test(clean)) clean = `http://${clean}`;
    const rawAuthMatch = clean.match(/^https?:\/\/(?:[^@/?#]+@)?(\[[^\]]+\]|[^:/?#]+)(?::\d*)?(?:[/?#]|$)/i);
    const rawHost = rawAuthMatch ? rawAuthMatch[1].replace(/\.+$/, '') : '';
    if (
        rawHost &&
        /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+)){0,3}$/i.test(rawHost) &&
        !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(rawHost)
    ) {
        throw new Error('Endereco invalido: formato numerico/hexadecimal de IP nao permitido.');
    }
    const parsed = new URL(clean);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Endereco invalido: use http:// ou https://.');
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (
        host.startsWith('169.254.') ||
        /^::ffff:169\.254\./.test(host) ||
        /^::ffff:a9fe:[0-9a-f]{1,4}$/.test(host) ||
        /^(?:0{1,4}:){5}ffff:(?:a9fe:[0-9a-f]{1,4}|169\.254\.)/.test(host)
    ) {
        throw new Error('Endereco invalido: host link-local/metadados nao permitido.');
    }
    return parsed.origin;
}

const SERVICE_WORKER_JS = `const CACHE_NAME = 'nexo-mobile-v1';
const APP_SHELL = ['/', '/manifest.webmanifest', '/icon.png'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).catch(() => {})
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(
            fetch(event.request).catch(() =>
                new Response(JSON.stringify({ ok: false, error: 'Daemon offline' }), {
                    status: 503,
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                })
            )
        );
        return;
    }
    if (event.request.method !== 'GET') return;
    event.respondWith(
        fetch(event.request)
            .then((res) => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
                }
                return res;
            })
            .catch(() =>
                caches.match(event.request)
                    .then((hit) => hit || caches.match('/'))
                    .then((hit) => hit || new Response('Offline', { status: 503 }))
                    .catch(() => new Response('Offline', { status: 503 }))
            )
    );
});
`;

const MANIFEST_JSON = JSON.stringify({
    name: 'Nexo PokeBot',
    short_name: 'NexoBot',
    description: 'Hub multi-contas mobile para PokeIdle no Android/Termux e sincronizacao com PC.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0b0c10',
    theme_color: '#0ea5e9',
    icons: [
        {
            src: '/icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
        },
    ],
});

const FALLBACK_MOBILE_HTML = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nexo PokeBot Mobile</title></head>
<body style="font-family:system-ui,sans-serif;background:#0b0c10;color:#e6edf3;padding:24px">
<h1>Nexo PokeBot Mobile Hub</h1>
<p>Interface HTML nao encontrada em <code>src/headless/mobile-hub.html</code>. A API de sincronizacao esta ativa.</p>
</body>
</html>`;

const CONTROLLER_TRIGGER_ACTIONS = new Set([
    'tower-info',
    'tower-enter',
    'tower-leave',
    'tower-ranking',
    'sniper-scan-now',
    'sniper-rule-release',
    'trainer-step-now',
    'oferenda-run',
    'sacrifice-run',
    'raid-team-auto',
    'resume-pvp',
    'claim-all',
    'craft-shiny-egg',
    'incubator-run',
    'outland-tier',
    'safari-enter',
    'mistico-enter',
    'boss-enter',
    'boss-leave',
    'boss-auto',
    'gym-info',
    'gym-challenge',
    'apply-pvp-team',
]);

async function executeControllerAction(ctrl, action, body = {}) {
    const runTrigger = async (name, payload) => ({ ok: Boolean(await ctrl.triggerAction?.(name, payload)) });
    if (action === 'start' || action === 'reconnect') {
        const res = typeof ctrl.reconnect === 'function' ? ctrl.reconnect() : ctrl.start?.();
        return { ok: Boolean(res) };
    }
    if (action === 'pause') {
        await ctrl.pause?.({ byUser: true });
        return { ok: true };
    }
    if (action === 'set-hunt') {
        return { ok: Boolean(ctrl.setHunt?.(body.slug)) };
    }
    if (action === 'go-center') {
        const res = typeof ctrl.triggerAction === 'function'
            ? await ctrl.triggerAction('go-center')
            : await ctrl.goCenter?.();
        return { ok: Boolean(res) };
    }
    if (action === 'cancel-pending-hunt') {
        const res = typeof ctrl.triggerAction === 'function'
            ? await ctrl.triggerAction('cancel-pending-hunt')
            : await ctrl.cancelPendingHunt?.();
        return { ok: Boolean(res) };
    }
    if (action === 'set-config') {
        try {
            ctrl.updateConfig(body.config || body);
            return { ok: true };
        } catch (error) {
            return { ok: false, statusCode: 400, error: error?.message || 'Nao foi possivel salvar a configuracao.' };
        }
    }
    if (action === 'restock-now') {
        return runTrigger('restock');
    }
    if (action === 'claim-pass') {
        return runTrigger('pass');
    }
    if (action === 'roll-prey') {
        return runTrigger('prey');
    }
    if (action === 'heal-now') {
        return runTrigger('heal');
    }
    if (action === 'run-lives') {
        return runTrigger('run-lives');
    }
    if (action === 'refresh-lives') {
        return runTrigger('refresh-lives');
    }
    if (action === 'reset-stats') {
        return runTrigger('reset-stats');
    }
    if (action === 'refresh-topcatch') {
        return runTrigger('refresh-topcatch');
    }
    if (action === 'refresh-vote') {
        await ctrl.refreshVoteStatus?.({ force: true });
        return { ok: true };
    }
    if (action === 'login-twitch' || action === 'login-kick' || action === 'login-pokeidle') {
        const provider = action.replace('login-', '');
        return { ok: Boolean(ctrl.startLogin?.(provider, { interactive: body.interactive === true })) };
    }
    if (action === 'oauth-login') {
        return { ok: Boolean(ctrl.startLogin?.(body.provider)) };
    }
    if (action === 'import-session') {
        const res = ctrl.importSession?.(body.session || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Sessao invalida.' };
        }
        return { ok: true };
    }
    if (action === 'import-live-tokens') {
        const res = ctrl.importLiveTokens?.(body.liveCredentials || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Tokens invalidos.' };
        }
        return { ok: true };
    }
    if (CONTROLLER_TRIGGER_ACTIONS.has(action)) {
        return runTrigger(action, body);
    }
    if (await ctrl.triggerAction?.(action, body)) {
        return { ok: true };
    }
    return { ok: false, statusCode: 400, error: `Acao desconhecida: ${action}` };
}

/**
 * Sobe o servidor HTTP de sincronizacao LAN, pareamento QR/PIN e controle mobile PWA.
 * @param {object} [options] Configuracoes de controladores, role ('pc'|'mobile'), host, porta e dataRoot.
 * @returns {Promise<object>} Instancia do servidor com utilitarios de pareamento, bundle e encerramento.
 */
export async function createMobileSyncServer({
    getControllers,
    onBeforeHandoffOut = null,
    role = 'pc',
    host = '0.0.0.0',
    port = 17899,
    dataRoot = process.cwd(),
    deviceName = hostname(),
    pushTopic = '',
    log = () => {},
} = {}) {
    const activePushTopic = String(pushTopic || '').trim() || createRemotePushTopic();
    const resolvedDataRoot = resolve(dataRoot);
    const peerPath = join(resolvedDataRoot, PEER_FILENAME);

    const resolveMap = () => (typeof getControllers === 'function' ? getControllers() : (getControllers || new Map()));

    const activeTokens = new Map();
    const localLoopbackToken = generateBearerToken();
    activeTokens.set(localLoopbackToken, { createdAt: Date.now(), label: 'local-loopback' });

    const credentials = {
        pin: generatePin(),
        pairCode: generatePairCode(),
        pairCodeExpiresAt: Date.now() + PAIR_CODE_TTL_MS,
        setupCode: generateSetupCode(),
        setupCodeExpiresAt: Date.now() + SETUP_CODE_TTL_MS,
    };

    const rateLimits = new Map();
    const pruneRateLimits = (now = Date.now()) => {
        if (rateLimits.size <= 256) return;
        for (const [ip, entry] of rateLimits.entries()) {
            const activeFailures = entry.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
            if (now >= entry.lockedUntil && activeFailures.length === 0) {
                rateLimits.delete(ip);
            }
        }
    };
    const parseAccountsParam = (raw) => {
        if (!Array.isArray(raw) || !raw.length) return DEFAULT_ACCOUNTS;
        const valid = raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
        return valid.length ? valid : DEFAULT_ACCOUNTS;
    };
    // Falhas de PIN somadas de todos os IPs: depois de PIN_GLOBAL_MAX_FAILURES o PIN é trocado,
    // para que muitas conexões em paralelo não testem o espaço de 6 dígitos.
    let pinGlobalFailures = 0;
    const PIN_GLOBAL_MAX_FAILURES = 30;
    const MAX_ACTIVE_TOKENS = 64;
    const issueToken = (label, now = Date.now()) => {
        const token = generateBearerToken();
        activeTokens.set(token, { createdAt: now, label });
        // Limita o Map (cada /s/<code> válido cria um token): descarta os mais antigos, nunca o local
        if (activeTokens.size > MAX_ACTIVE_TOKENS) {
            for (const key of activeTokens.keys()) {
                if (activeTokens.size <= MAX_ACTIVE_TOKENS) break;
                if (key !== localLoopbackToken) activeTokens.delete(key);
            }
        }
        return token;
    };
    const lockStatus = (clientIp, now = Date.now()) => {
        const cur = rateLimits.get(clientIp);
        return cur && now < cur.lockedUntil ? cur.lockedUntil : 0;
    };

    const readSavedPeer = () => {
        try {
            if (!existsSync(peerPath)) return null;
            const parsed = JSON.parse(readFileSync(peerPath, 'utf8'));
            if (!parsed?.url || !parsed?.token) return null;
            return parsed;
        } catch {
            return null;
        }
    };

    const writeSavedPeer = (peer) => {
        mkdirSync(dirname(peerPath), { recursive: true });
        writeFileAtomic(peerPath, JSON.stringify(peer, null, 2), 'utf8');
    };

    const isAuthenticated = (req) => {
        const offered = extractRequestToken(req);
        if (!offered) return false;
        let matched = false;
        for (const validToken of activeTokens.keys()) {
            if (safeEqual(validToken, offered)) matched = true;
        }
        return matched;
    };

    const summarizeAccountSnapshot = (acc, snap, rawSess) => {
        const sniperRules = Array.isArray(snap?.sniper?.rules)
            ? snap.sniper.rules
            : (Array.isArray(snap?.config?.sniperRules) ? snap.config.sniperRules : null);
        return {
            account: acc,
            status: snap?.status || 'disconnected',
            nick: snap?.trainer?.nick && snap.trainer.nick !== '-' ? snap.trainer.nick : (rawSess?.nick || null),
            level: Number(snap?.trainer?.level || 0),
            huntSlug: snap?.trainer?.huntSlug || null,
            huntName: snap?.trainer?.huntName || '-',
            gold: Number(snap?.trainer?.gold || 0),
            hasSession: Boolean(rawSess?.token && rawSess?.nick),
            xpPerHour: Number(snap?.stats?.xpPerHour || 0),
            profitPerHour: Number(snap?.stats?.netGoldPerHour ?? snap?.stats?.goldPerHour ?? 0),
            kills: Number(snap?.stats?.kills || 0),
            captures: Number(snap?.stats?.captures || 0),
            shiniesSession: Number(snap?.stats?.shiniesCaptured ?? snap?.ownShinies?.length ?? 0),
            tower: snap?.gameIntel?.tower ? {
                enabled: Boolean(snap.gameIntel.tower.enabled),
                inTower: Boolean(snap.gameIntel.tower.inTower),
                active: Boolean(snap.gameIntel.tower.active),
                usedToday: Boolean(snap.gameIntel.tower.usedToday),
                floor: Number(snap.gameIntel.tower.floor || 0),
                target: Number(snap.gameIntel.tower.target || 0),
                remaining: Number(snap.gameIntel.tower.remaining || 0),
                tokens: Number(snap.gameIntel.tower.tokens || 0),
                nextResetAt: snap.gameIntel.tower.nextResetAt || null,
            } : null,
            collection: snap?.collection ? {
                mode: snap.collection.mode || 'off',
                pokedex: snap.collection.pokedex ? {
                    pct: Number(snap.collection.pokedex.pct || 0),
                    missing: Number(snap.collection.pokedex.missing || 0),
                    captured: Number(snap.collection.pokedex.captured || 0),
                    total: Number(snap.collection.pokedex.total || 0),
                } : null,
                topCatch: snap.collection.topCatch ? {
                    count: Number(snap.collection.topCatch.count || 0),
                    pct: Number(snap.collection.topCatch.pct || 0),
                    unlockedTotal: Number(snap.collection.topCatch.unlockedTotal || 0),
                    unlockedCaptured: Number(snap.collection.topCatch.unlockedCaptured || 0),
                    unlockedMissing: Number(snap.collection.topCatch.unlockedMissing || 0),
                    milestone: snap.collection.topCatch.milestone || null,
                } : null,
            } : null,
            xpTrainer: (snap?.xpTrainer || snap?.config) ? {
                enabled: Boolean(snap?.xpTrainer?.enabled ?? snap?.config?.trainerEnabled),
                autoCollection: Boolean(snap?.config?.trainerAutoCollection),
                useTeamSlots: Boolean(snap?.config?.trainerUseTeamSlots),
                autoTarget: snap?.config?.trainerAutoTarget ?? null,
                queueCount: Array.isArray(snap?.xpTrainer?.queue) ? snap.xpTrainer.queue.length : 0,
            } : null,
            sniper: (snap?.sniper || snap?.config) ? {
                enabled: Boolean(snap?.sniper?.enabled ?? snap?.config?.sniperEnabled),
                rulesCount: sniperRules ? sniperRules.length : 0,
                activeRulesCount: sniperRules ? sniperRules.filter((r) => r && r.enabled !== false).length : 0,
                recentHitsCount: Array.isArray(snap?.sniper?.recentHits) ? snap.sniper.recentHits.length : 0,
            } : null,
        };
    };

    const buildAccountsSummary = (accounts = DEFAULT_ACCOUNTS, preloadedSnapshots = null) => {
        const map = resolveMap();
        const summary = [];
        for (const acc of accounts) {
            const ctrl = resolveController(map, acc);
            if (!ctrl) continue;
            const snap = preloadedSnapshots && Object.prototype.hasOwnProperty.call(preloadedSnapshots, acc)
                ? preloadedSnapshots[acc]
                : (ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false }) || null);
            const rawSess = ctrl.getRawSession?.() || null;
            summary.push(summarizeAccountSnapshot(acc, snap, rawSess));
        }
        return summary;
    };

    const pauseActiveAccounts = async (accounts = DEFAULT_ACCOUNTS) => {
        const map = resolveMap();
        const paused = [];
        for (const acc of accounts) {
            const ctrl = resolveController(map, acc);
            if (!ctrl) continue;
            const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false }) || null;
            if (willRunSoon(snap)) {
                await ctrl.pause?.();
                paused.push(acc);
            }
        }
        return paused;
    };

    const executeBulkAccountAction = async (action, accounts = DEFAULT_ACCOUNTS) => {
        const normalized = action === 'start' ? 'start-all' : (action === 'pause' ? 'pause-all' : action);
        if (normalized !== 'start-all' && normalized !== 'pause-all') {
            return { ok: false, statusCode: 400, error: `Acao em lote desconhecida: ${action}` };
        }
        const map = resolveMap();
        if (normalized === 'pause-all') {
            const paused = [];
            const alreadyPaused = [];
            for (const acc of accounts) {
                const ctrl = resolveController(map, acc);
                if (!ctrl) continue;
                const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false }) || null;
                if (willRunSoon(snap)) {
                    await ctrl.pause?.({ byUser: true });
                    paused.push(acc);
                } else {
                    // Já parada por handoff ou login: agora a pausa é do usuário e vale na próxima abertura
                    if (snap?.status === 'paused') await ctrl.pause?.({ byUser: true });
                    alreadyPaused.push(acc);
                }
            }
            return {
                ok: true,
                action: 'pause-all',
                paused,
                alreadyPaused,
                accountsSummary: buildAccountsSummary(accounts),
            };
        }
        const started = [];
        const alreadyRunning = [];
        const skipped = [];
        for (const acc of accounts) {
            const ctrl = resolveController(map, acc);
            if (!ctrl) continue;
            const snap = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false }) || null;
            if (isRunningStatus(snap?.status)) {
                alreadyRunning.push(acc);
                continue;
            }
            const res = typeof ctrl.reconnect === 'function' ? ctrl.reconnect() : ctrl.start?.();
            if (res) {
                started.push(acc);
            } else {
                skipped.push(acc);
            }
        }
        return {
            ok: true,
            action: 'start-all',
            started,
            alreadyRunning,
            skipped,
            accountsSummary: buildAccountsSummary(accounts),
        };
    };

    const confirmConnections = async (started) => {
        const map = resolveMap();
        const pending = new Set(started);
        for (let attempt = 0; pending.size && attempt < 9; attempt += 1) {
            for (const acc of pending) {
                const ctrl = resolveController(map, acc);
                const status = ctrl?.getSnapshot?.({ lite: true })?.status;
                if (status === 'connected' || status === 'bridge') pending.delete(acc);
            }
            if (pending.size && attempt < 8) await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return { connected: started.filter((acc) => !pending.has(acc)), awaitingConnection: [...pending] };
    };

    let boundPort = Number(port) || 0;

    const getPairingInfo = () => {
        const now = Date.now();
        if (now > credentials.pairCodeExpiresAt) {
            credentials.pairCode = generatePairCode();
            credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        }
        if (now > credentials.setupCodeExpiresAt) {
            credentials.setupCode = generateSetupCode();
            credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
        }
        const lanIps = listLanIpv4Addresses();
        const primaryIp = lanIps[0] || '127.0.0.1';
        const localUrl = `http://127.0.0.1:${boundPort}`;
        const lanUrls = lanIps.map((ip) => `http://${ip}:${boundPort}`);
        const lanUrl = `http://${primaryIp}:${boundPort}`;
        const pairUrl = `${lanUrl}/?pair=${credentials.pairCode}`;
        const setupUrl = `${lanUrl}/celular?code=${credentials.setupCode}`;
        const setupCommand = `curl -s ${lanUrl}/s/${credentials.setupCode} | bash`;
        const qrSvg = renderQrSvg(setupUrl, { size: 220, margin: 2 });
        return {
            role,
            deviceName,
            port: boundPort,
            pin: credentials.pin,
            pairCode: credentials.pairCode,
            pairCodeExpiresAt: credentials.pairCodeExpiresAt,
            setupCode: credentials.setupCode,
            setupCodeExpiresAt: credentials.setupCodeExpiresAt,
            localUrl,
            lanUrl,
            lanUrls,
            pairUrl,
            setupUrl,
            setupCommand,
            pushTopic: activePushTopic,
            qrSvg,
        };
    };

    // Gerar novo PIN também derruba os aparelhos pareados (menos o token local do próprio Hub):
    // antes o PIN mudava, mas quem já tinha token continuava com acesso total.
    const regenerateCredentials = ({ revokeTokens = true } = {}) => {
        const now = Date.now();
        if (revokeTokens) {
            for (const key of [...activeTokens.keys()]) if (key !== localLoopbackToken) activeTokens.delete(key);
        }
        pinGlobalFailures = 0;
        credentials.pin = generatePin();
        credentials.pairCode = generatePairCode();
        credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        credentials.setupCode = generateSetupCode();
        credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
        return getPairingInfo();
    };

    const server = createServer((req, res) => {
        handleRequest(req, res).catch((err) => {
            // Exceção num handler não pode derrubar o daemon (não há unhandledRejection no processo)
            log(`[mobile-sync] erro em ${req.method} ${req.url}: ${err?.message || err}`);
            if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Erro interno.' });
            else res.destroy();
        });
    });

    const handleRequest = async (req, res) => {
        let reqUrl;
        try {
            reqUrl = new URL(req.url || '/', 'http://localhost');
        } catch {
            sendJson(res, 400, { ok: false, error: 'URL invalida.' });
            return;
        }
        const urlPath = reqUrl.pathname;

        if (req.method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Nexo-Token',
            });
            res.end();
            return;
        }

        if (req.method === 'GET' && urlPath === '/farm-presets.js') {
            const presets = readStaticFileCached(FARM_PRESETS_PATH);
            if (presets !== null) {
                res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
                res.end(presets);
                return;
            }
        }

        if (req.method === 'GET' && urlPath === '/') {
            const html = readStaticFileCached(MOBILE_HUB_HTML_PATH, 'utf8') ?? FALLBACK_MOBILE_HTML;
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'no-referrer',
            });
            res.end(html);
            return;
        }

        if (req.method === 'GET' && (urlPath === '/celular' || urlPath === '/setup' || urlPath.startsWith('/setup/'))) {
            const clientIp = String(req.socket?.remoteAddress || 'unknown');
            const now = Date.now();
            if (lockStatus(clientIp, now)) {
                res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('Muitas tentativas invalidas. Aguarde 60 segundos.');
                return;
            }
            const info = getPairingInfo();
            let pathCode = '';
            if (urlPath.startsWith('/setup/')) {
                try {
                    pathCode = decodeURIComponent(urlPath.slice('/setup/'.length));
                } catch {
                    pathCode = '';
                }
            }
            const offeredCode = String(reqUrl.searchParams.get('code') || pathCode).trim();
            const valid = Boolean(offeredCode)
                && now <= credentials.setupCodeExpiresAt
                && safeEqual(credentials.setupCode, offeredCode);
            if (offeredCode && !valid) {
                pruneRateLimits(now);
                const entry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };
                entry.failures = entry.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
                entry.failures.push(now);
                if (entry.failures.length >= RATE_LIMIT_MAX_ATTEMPTS) {
                    entry.lockedUntil = now + RATE_LIMIT_LOCK_MS;
                }
                rateLimits.set(clientIp, entry);
            }
            const html = buildMobileLandingHtml({
                valid,
                origin: resolveRequestOrigin(req, info.lanUrl),
                setupCode: credentials.setupCode,
                pairCode: info.pairCode,
                pushTopic: activePushTopic,
                deviceName,
            });
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'no-referrer',
            });
            res.end(html);
            return;
        }

        if (req.method === 'GET' && urlPath.startsWith('/s/')) {
            const clientIp = String(req.socket?.remoteAddress || 'unknown');
            const now = Date.now();
            const entry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };

            if (now < entry.lockedUntil) {
                res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('echo "Muitas tentativas invalidas. Aguarde 60 segundos." >&2\nexit 1\n');
                return;
            }

            let offeredCode = '';
            try {
                offeredCode = decodeURIComponent(urlPath.slice('/s/'.length)).trim();
            } catch {
                offeredCode = '';
            }

            const codeValid = Boolean(offeredCode)
                && now <= credentials.setupCodeExpiresAt
                && safeEqual(credentials.setupCode, offeredCode);

            if (!codeValid) {
                pruneRateLimits(now);
                entry.failures = entry.failures.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
                entry.failures.push(now);
                if (entry.failures.length >= RATE_LIMIT_MAX_ATTEMPTS) {
                    entry.lockedUntil = now + RATE_LIMIT_LOCK_MS;
                }
                rateLimits.set(clientIp, entry);
                res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end('echo "Codigo de instalacao invalido ou expirado. Gere um novo QR Code no PC." >&2\nexit 1\n');
                return;
            }

            rateLimits.delete(clientIp);
            const info = getPairingInfo();
            // Uso único: o comando com o código fica visível na tela e no histórico do Termux
            credentials.setupCode = generateSetupCode();
            credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
            const token = issueToken('termux-lan-installer', now);
            const script = buildTermuxLanInstallScript({
                origin: resolveRequestOrigin(req, info.lanUrl),
                token,
                deviceName,
            });
            res.writeHead(200, {
                'Content-Type': 'text/x-shellscript; charset=utf-8',
                'Cache-Control': 'no-store',
            });
            res.end(script);
            return;
        }

        if (req.method === 'GET' && urlPath === '/manifest.webmanifest') {
            res.writeHead(200, {
                'Content-Type': 'application/manifest+json; charset=utf-8',
                'Cache-Control': 'no-cache',
            });
            res.end(MANIFEST_JSON);
            return;
        }

        if (req.method === 'GET' && urlPath === '/sw.js') {
            res.writeHead(200, {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-cache',
                'X-Content-Type-Options': 'nosniff',
            });
            res.end(SERVICE_WORKER_JS);
            return;
        }

        if (req.method === 'GET' && urlPath === '/icon.png') {
            const iconBuf = readStaticFileCached(ICON_PNG_PATH);
            if (!iconBuf) {
                sendJson(res, 404, { ok: false, error: 'Icone nao encontrado.' });
                return;
            }
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Cache-Control': 'public, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
            });
            res.end(iconBuf);
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/info') {
            sendJson(res, 200, {
                ok: true,
                role,
                version: APP_VERSION,
                authRequired: true,
                deviceName,
                localLoopbackAllowed: true,
            });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/local-token') {
            if (!isLoopbackLocalRequest(req)) {
                sendJson(res, 403, { ok: false, error: 'Token automatico permitido apenas via loopback local (127.0.0.1/localhost).' });
                return;
            }
            sendJson(res, 200, {
                ok: true,
                token: localLoopbackToken,
                role,
                deviceName,
            });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/pair') {
            const clientIp = String(req.socket?.remoteAddress || 'unknown');
            const now = Date.now();
            const entry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };

            if (now < entry.lockedUntil) {
                sendJson(res, 429, {
                    ok: false,
                    locked: true,
                    retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
                    error: 'Muitas tentativas invalidas. Aguarde 60 segundos.',
                });
                return;
            }

            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }

            // Confere o bloqueio de novo: requisições abertas antes do bloqueio chegavam aqui em paralelo
            const lockedUntil = lockStatus(clientIp);
            if (lockedUntil) {
                sendJson(res, 429, {
                    ok: false,
                    locked: true,
                    retryAfterSec: Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000)),
                    error: 'Muitas tentativas invalidas. Aguarde 60 segundos.',
                });
                return;
            }

            const offeredPin = typeof body.pin === 'string' || typeof body.pin === 'number'
                ? String(body.pin).trim()
                : '';
            const offeredCode = typeof body.pairCode === 'string' ? body.pairCode.trim() : '';

            const pinMatched = offeredPin ? safeEqual(credentials.pin, offeredPin) : false;
            const codeValid = Boolean(offeredCode) && now <= credentials.pairCodeExpiresAt && safeEqual(credentials.pairCode, offeredCode);

            if (!pinMatched && !codeValid) {
                const failNow = Date.now();
                pruneRateLimits(failNow);
                const latestEntry = rateLimits.get(clientIp) || { failures: [], lockedUntil: 0 };
                latestEntry.failures = latestEntry.failures.filter((ts) => failNow - ts < RATE_LIMIT_WINDOW_MS);
                latestEntry.failures.push(failNow);
                if (latestEntry.failures.length >= RATE_LIMIT_MAX_ATTEMPTS) {
                    latestEntry.lockedUntil = failNow + RATE_LIMIT_LOCK_MS;
                }
                rateLimits.set(clientIp, latestEntry);
                if (offeredPin && ++pinGlobalFailures >= PIN_GLOBAL_MAX_FAILURES) {
                    credentials.pin = generatePin();
                    pinGlobalFailures = 0;
                    log('[mobile-sync] Muitas tentativas de PIN: um PIN novo foi gerado.');
                }
                sendJson(res, 401, {
                    ok: false,
                    error: offeredCode && failNow > credentials.pairCodeExpiresAt
                        ? 'Codigo QR expirado. Gere um novo QR Code.'
                        : 'PIN ou codigo QR invalido.',
                });
                return;
            }

            rateLimits.delete(clientIp);
            if (codeValid) {
                credentials.pairCode = generatePairCode();
                credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
            }
            pinGlobalFailures = 0;
            const token = issueToken(
                typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 64) : 'paired-device',
                now
            );
            sendJson(res, 200, {
                ok: true,
                token,
                role,
                deviceName,
                pushTopic: activePushTopic,
            });
            return;
        }

        if (urlPath.startsWith('/api/') && !isAuthenticated(req)) {
            sendJson(res, 401, { ok: false, error: 'Nao autorizado: informe o PIN ou escaneie o QR Code.' });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/pairing') {
            sendJson(res, 200, { ok: true, ...getPairingInfo() });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/setup/bundle.tar.gz') {
            const bundle = buildHeadlessTarGz(REPO_ROOT);
            res.writeHead(200, {
                'Content-Type': 'application/gzip',
                'Content-Disposition': 'attachment; filename="nexo-pokebot-android.tar.gz"',
                'Content-Length': String(bundle.length),
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
            });
            res.end(bundle);
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/snapshots') {
            const map = resolveMap();
            const includeCatalogs = reqUrl.searchParams.get('includeCatalogs') === '1';
            const lite = reqUrl.searchParams.get('lite') === '1';
            const accounts = {};
            for (const acc of DEFAULT_ACCOUNTS) {
                const ctrl = resolveController(map, acc);
                if (!ctrl) continue;
                accounts[acc] = ctrl.getSnapshot?.({
                    includeHunts: false,
                    advisorLists: !lite,
                    includeCatalogs,
                    lite,
                }) || null;
            }
            const savedPeer = readSavedPeer();
            sendJson(res, 200, {
                ok: true,
                role,
                deviceName,
                accounts,
                accountsSummary: buildAccountsSummary(DEFAULT_ACCOUNTS, accounts),
                peer: savedPeer
                    ? {
                        configured: true,
                        url: savedPeer.url,
                        deviceName: savedPeer.deviceName || null,
                        role: savedPeer.role || 'pc',
                        pairedAt: savedPeer.pairedAt || null,
                    }
                    : { configured: false },
            });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/hunts') {
            const rawAcc = reqUrl.searchParams.get('account');
            const accParam = rawAcc === null || rawAcc === '' ? 1 : Number(rawAcc);
            if (!Number.isInteger(accParam) || accParam <= 0) {
                sendJson(res, 400, { ok: false, error: 'Parametro account invalido.' });
                return;
            }
            const ctrl = resolveController(resolveMap(), accParam);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${accParam} nao encontrada.` });
                return;
            }
            const snap = ctrl.getSnapshot?.({ includeHunts: true, advisorLists: false }) || null;
            const hunts = Array.isArray(snap?.hunts)
                ? snap.hunts
                : (typeof ctrl.getHunts === 'function' ? ctrl.getHunts() : []);
            sendJson(res, 200, { ok: true, account: accParam, hunts: hunts || [] });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/actions/bulk') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const action = String(body.action || '').trim();
            if (!action) {
                sendJson(res, 400, { ok: false, error: 'Informe o campo action.' });
                return;
            }
            const accounts = parseAccountsParam(body.accounts);
            const result = await executeBulkAccountAction(action, accounts);
            if (!result.ok && result.statusCode) {
                sendJson(res, result.statusCode, { ok: false, error: result.error });
                return;
            }
            sendJson(res, 200, result);
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/action') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const action = String(body.action || '').trim();
            if (!action) {
                sendJson(res, 400, { ok: false, error: 'Informe o campo action.' });
                return;
            }
            if (action === 'start-all' || action === 'pause-all') {
                const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : body;
                const accounts = parseAccountsParam(payload.accounts ?? body.accounts);
                const result = await executeBulkAccountAction(action, accounts);
                sendJson(res, 200, result);
                return;
            }
            const acc = Number(body.account ?? 1);
            if (!Number.isInteger(acc) || acc <= 0) {
                sendJson(res, 400, { ok: false, error: 'Parametro account invalido.' });
                return;
            }
            const ctrl = resolveController(resolveMap(), acc);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${acc} nao encontrada.` });
                return;
            }
            const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : body;
            const result = await executeControllerAction(ctrl, action, payload);
            const snapshot = ctrl.getSnapshot?.({ includeHunts: false, advisorLists: true, includeCatalogs: false }) || null;
            if (!result.ok && result.statusCode) {
                sendJson(res, result.statusCode, { ok: false, error: result.error, snapshot });
                return;
            }
            sendJson(res, 200, { ok: result.ok, ...(result.error ? { error: result.error } : {}), snapshot });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/sync/ping') {
            sendJson(res, 200, {
                ok: true,
                role,
                deviceName,
                accountsSummary: buildAccountsSummary(),
            });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/sync/handoff-out') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const accounts = parseAccountsParam(body.accounts);
            const pauseSource = body.pauseSource !== false;
            let pausedAccounts = [];
            if (pauseSource) {
                await onBeforeHandoffOut?.(accounts);
                pausedAccounts = await pauseActiveAccounts(accounts);
            }
            const bundle = exportSyncBundle(resolveMap(), { source: role, accounts });
            sendJson(res, 200, { ok: true, pausedAccounts, bundle });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/sync/handoff-in') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const accounts = parseAccountsParam(body.accounts);
            const autoStart = body.autoStart !== false;
            const overwriteConfig = body.overwriteConfig !== false;
            const result = importSyncBundle(resolveMap(), body.bundle, {
                accounts,
                overwriteConfig,
                autoStart,
                log,
            });
            if (!result.ok && result.errors.some(({ account }) => account == null)) {
                sendJson(res, 400, result);
                return;
            }
            sendJson(res, 200, { ...result, ...(autoStart ? await confirmConnections(result.started) : {}) });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/connect') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            let normalizedUrl;
            try {
                normalizedUrl = normalizePeerUrl(body.url);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err.message });
                return;
            }

            try {
                const pairResp = await fetch(`${normalizedUrl}/api/pair`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        pin: body.pin,
                        pairCode: body.pairCode,
                        label: deviceName,
                    }),
                    signal: AbortSignal.timeout(5000),
                });
                const pairData = await pairResp.json().catch(() => ({}));
                if (!pairResp.ok || !pairData?.token) {
                    sendJson(res, pairResp.status >= 400 ? pairResp.status : 400, {
                        ok: false,
                        error: pairData?.error || 'Falha no pareamento com o outro dispositivo.',
                    });
                    return;
                }

                const pingResp = await fetch(`${normalizedUrl}/api/sync/ping`, {
                    headers: { Authorization: `Bearer ${pairData.token}` },
                    signal: AbortSignal.timeout(5000),
                });
                const pingData = await pingResp.json().catch(() => ({}));
                if (!pingResp.ok) {
                    sendJson(res, 502, {
                        ok: false,
                        error: pingData?.error || 'Pareado, mas o ping de verificacao falhou.',
                    });
                    return;
                }

                const peer = {
                    url: normalizedUrl,
                    token: pairData.token,
                    deviceName: pingData.deviceName || pairData.deviceName || 'Peer',
                    role: pingData.role || pairData.role || 'pc',
                    pairedAt: Date.now(),
                };
                writeSavedPeer(peer);
                sendJson(res, 200, {
                    ok: true,
                    peer: {
                        url: peer.url,
                        deviceName: peer.deviceName,
                        role: peer.role,
                        pairedAt: peer.pairedAt,
                    },
                    accountsSummary: pingData.accountsSummary || [],
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Nao foi possivel alcancar ${normalizedUrl}: ${err?.message || err}`,
                });
            }
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/peer/status') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 200, { configured: false, online: false });
                return;
            }
            try {
                const pingResp = await fetch(`${peer.url}/api/sync/ping`, {
                    headers: { Authorization: `Bearer ${peer.token}` },
                    signal: AbortSignal.timeout(2500),
                });
                const pingData = await pingResp.json().catch(() => ({}));
                if (!pingResp.ok) {
                    sendJson(res, 200, {
                        configured: true,
                        online: false,
                        url: peer.url,
                        deviceName: peer.deviceName || null,
                        role: peer.role || 'pc',
                        pairedAt: peer.pairedAt || null,
                        error: pingData?.error || `HTTP ${pingResp.status}`,
                    });
                    return;
                }
                sendJson(res, 200, {
                    configured: true,
                    online: true,
                    url: peer.url,
                    deviceName: pingData.deviceName || peer.deviceName || null,
                    role: pingData.role || peer.role || 'pc',
                    pairedAt: peer.pairedAt || null,
                    pcAccounts: pingData.accountsSummary || [],
                });
            } catch (err) {
                sendJson(res, 200, {
                    configured: true,
                    online: false,
                    url: peer.url,
                    deviceName: peer.deviceName || null,
                    role: peer.role || 'pc',
                    pairedAt: peer.pairedAt || null,
                    error: err?.message || 'Offline',
                });
            }
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/pull-from-pc') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 400, { ok: false, error: 'Nenhum PC pareado ainda.' });
                return;
            }
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const handoff = body.handoff !== false;
            const accounts = parseAccountsParam(body.accounts);

            try {
                const outResp = await fetch(`${peer.url}/api/sync/handoff-out`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${peer.token}`,
                    },
                    body: JSON.stringify({ pauseSource: handoff, accounts }),
                    signal: AbortSignal.timeout(10000),
                });
                const outData = await outResp.json().catch(() => ({}));
                if (!outResp.ok || !outData?.bundle) {
                    sendJson(res, 502, {
                        ok: false,
                        error: outData?.error || 'Falha ao puxar sessoes do dispositivo pareado.',
                    });
                    return;
                }

                const importResult = importSyncBundle(resolveMap(), outData.bundle, {
                    accounts,
                    overwriteConfig: true,
                    autoStart: handoff,
                    log,
                });
                const connection = handoff ? await confirmConnections(importResult.started) : {};
                const resumedRemote = [];
                if (handoff) {
                    const failedStarts = new Set(importResult.errors.map((entry) => Number(entry.account)));
                    for (const acc of outData.pausedAccounts || []) {
                        if (!failedStarts.has(Number(acc))) continue;
                        try {
                            const resumed = await fetch(`${peer.url}/api/action`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${peer.token}` },
                                body: JSON.stringify({ account: acc, action: 'reconnect' }),
                                signal: AbortSignal.timeout(2000),
                            });
                            if (resumed.ok && (await resumed.json()).ok) resumedRemote.push(acc);
                        } catch { /* A lista de contas pausadas continua disponível no resultado. */ }
                    }
                }
                sendJson(res, 200, {
                    ok: importResult.ok,
                    error: importResult.error,
                    handoff,
                    pausedRemote: outData.pausedAccounts || [],
                    resumedRemote,
                    imported: importResult.imported,
                    skipped: importResult.skipped,
                    started: importResult.started,
                    ...connection,
                    errors: importResult.errors,
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Erro de rede ao puxar do PC: ${err?.message || err}`,
                });
            }
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/peer/push-to-pc') {
            const peer = readSavedPeer();
            if (!peer) {
                sendJson(res, 400, { ok: false, error: 'Nenhum PC pareado ainda.' });
                return;
            }
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Requisicao invalida.' });
                return;
            }
            const handoff = body.handoff !== false;
            const accounts = parseAccountsParam(body.accounts);

            const pausedLocal = handoff ? await pauseActiveAccounts(accounts) : [];
            // Envio falhou (PC desligado, rede caiu): as contas daqui voltam a farmar em vez de ficarem paradas
            const resumeLocal = () => pausedLocal.filter((acc) => resolveController(resolveMap(), acc)?.reconnect?.() === true);
            const bundle = exportSyncBundle(resolveMap(), { source: role, accounts });

            try {
                const inResp = await fetch(`${peer.url}/api/sync/handoff-in`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${peer.token}`,
                    },
                    body: JSON.stringify({
                        bundle,
                        accounts,
                        autoStart: handoff,
                        overwriteConfig: true,
                    }),
                    signal: AbortSignal.timeout(10000),
                });
                const inData = await inResp.json().catch(() => ({}));
                if (!inResp.ok) {
                    sendJson(res, 502, {
                        ok: false,
                        error: inData?.error || 'Falha ao enviar sessoes para o dispositivo pareado.',
                        pausedLocal,
                        resumedLocal: resumeLocal(),
                    });
                    return;
                }
                const resumedLocal = [];
                const failedStarts = new Set((inData.errors || []).map((entry) => Number(entry.account)));
                for (const acc of pausedLocal) {
                    if (failedStarts.has(Number(acc)) && resolveController(resolveMap(), acc)?.reconnect?.() === true) resumedLocal.push(acc);
                }
                sendJson(res, 200, {
                    ok: inData.ok !== false,
                    error: inData.error,
                    handoff,
                    pausedLocal,
                    resumedLocal,
                    remote: inData,
                });
            } catch (err) {
                sendJson(res, 502, {
                    ok: false,
                    error: `Erro de rede ao enviar para o PC: ${err?.message || err}`,
                    pausedLocal,
                    resumedLocal: resumeLocal(),
                });
            }
            return;
        }

        sendJson(res, 404, { ok: false, error: 'Rota nao encontrada.' });
    };

    await new Promise((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(port, host, () => {
            server.removeListener('error', rejectListen);
            resolveListen();
        });
    });

    const address = server.address();
    boundPort = typeof address === 'object' && address ? address.port : Number(port) || 0;

    let closed = false;
    const close = async () => {
        if (closed) return;
        closed = true;
        await new Promise((resolveClose) => {
            const timer = setTimeout(resolveClose, 300);
            timer.unref?.();
            server.close(() => {
                clearTimeout(timer);
                resolveClose();
            });
            server.closeAllConnections?.();
        });
    };

    return {
        server,
        port: boundPort,
        host,
        role,
        url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${boundPort}`,
        getPairingInfo,
        regenerateCredentials,
        exportBundle: (opts) => exportSyncBundle(resolveMap(), { source: role, ...(opts || {}) }),
        importBundle: (bundle, opts) => importSyncBundle(resolveMap(), bundle, { log, ...(opts || {}) }),
        close,
    };
}
