// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Camada de sincronizacao LAN/Local, instalacao direta no Android, autenticacao QR/PIN e handoff PC <-> Celular.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { writeFileAtomic } from './atomic-write.mjs';
import { createServer } from 'node:http';
import { hostname, networkInterfaces } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createRemotePushTopic } from './mobile-push.mjs';
import { renderQrSvg } from './qr-svg.mjs';
import { createRemoteKey, isRemoteKey, normalizeRemoteUrl } from './remote-beacon.mjs';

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
const TOKENS_FILENAME = '.pokebot-mobile-tokens.json';
const TOKEN_IDLE_TTL_MS = 90 * 24 * 60 * 60_000;
const TOKEN_TOUCH_SAVE_MS = 6 * 60 * 60_000;
const PAIR_CODE_TTL_MS = 5 * 60_000;
const SETUP_CODE_TTL_MS = 10 * 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCK_MS = 60_000;
const DEFAULT_ACCOUNTS = [1, 2, 3, 4];

// Fora de casa só passa o que está nestas listas. Rota ou ação nova nasce bloqueada até alguém liberar aqui.
const REMOTE_ROUTES = new Set([
    'GET /',
    'GET /farm-presets.js',
    'GET /manifest.webmanifest',
    'GET /sw.js',
    'GET /icon.png',
    'GET /api/info',
    'GET /api/snapshots',
    'GET /api/hunts',
    'GET /api/sync/ping',
    'GET /api/remote-ping',
    'POST /api/pair',
    'POST /api/action',
    'POST /api/actions/bulk',
]);
export const REMOTE_ACTIONS = new Set([
    'start', 'pause', 'reconnect', 'start-all', 'pause-all',
    'set-hunt', 'go-center', 'cancel-pending-hunt', 'set-config', 'reset-stats',
    'claim-all', 'claim-pass', 'heal-now', 'restock-now', 'roll-prey', 'sacrifice-run', 'incubator-run', 'craft-shiny-egg',
    'refresh-topcatch', 'refresh-vote', 'refresh-lives', 'run-lives', 'trainer-step-now',
    'sniper-scan-now', 'sniper-rule-release', 'native-heal-resume', 'game-auto-set',
    'tower-info', 'tower-enter', 'tower-leave', 'tower-ranking', 'outland-tier', 'safari-enter', 'mistico-enter',
    'boss-enter', 'boss-leave', 'boss-auto', 'gym-info', 'gym-challenge', 'apply-pvp-team', 'resume-pvp',
    'camp-enroll', 'raid-enroll', 'raid-team-auto', 'showdown-enroll',
]);
const REMOTE_PAIR_MAX_BYTES = 4 * 1024;
const REMOTE_BODY_MAX_BYTES = 64 * 1024;
const REMOTE_HEADERS = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Frame-Options': 'DENY',
    // Sem script-src: a página do painel usa script no próprio HTML.
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
};
const SECRET_JSON_KEYS = [
    'token', 'twitchToken', 'kickToken', 'liveTwitchToken', 'liveKickToken', 'liveTwitchDeviceId', 'twitchDeviceId',
    'dispositivo', 'contaId', 'deviceId', 'cookie', 'cookies', 'authorization', 'jwt', 'secret', 'password',
    'accessToken', 'refreshToken', 'browserProfile', 'browserProfiles', 'browserProfileSetting', 'browserProfileIdentity', 'browserAutomaticProfileIdentity',
];
const SECRET_JSON_KEY_SET = new Set(SECRET_JSON_KEYS);
const SECRET_JSON_RE = new RegExp(`"(?:${SECRET_JSON_KEYS.join('|')})":`);
// Respostas do caminho remoto, marcadas por quem recebeu o pedido (nunca por IP ou cabeçalho).
const remoteResponses = new WeakSet();

/** Texto JSON sem chaves de sessão, token ou perfil do navegador. O teste rápido evita percorrer respostas já limpas. */
function stringifyRedacted(data) {
    const plain = JSON.stringify(data);
    if (!SECRET_JSON_RE.test(plain)) return plain;
    return JSON.stringify(data, (key, value) => (SECRET_JSON_KEY_SET.has(key) ? undefined : value));
}

/** Limite de tentativas por chave e no total. Só é consultado depois que a credencial falhou. */
function createAttemptLimiter({ perKey, total, windowMs = RATE_LIMIT_WINDOW_MS, lockMs = RATE_LIMIT_LOCK_MS, maxKeys = 500 }) {
    const keys = new Map();
    const all = { failures: [], lockedUntil: 0 };
    const hit = (entry, max, now) => {
        entry.failures = entry.failures.filter((ts) => now - ts < windowMs);
        entry.failures.push(now);
        if (entry.failures.length >= max) {
            entry.lockedUntil = now + lockMs;
            entry.failures = [];
        }
    };
    return {
        lockedMs: (key, now = Date.now()) => Math.max(0, all.lockedUntil - now, (keys.get(key)?.lockedUntil || 0) - now),
        fail(key, now = Date.now()) {
            const entry = keys.get(key) || { failures: [], lockedUntil: 0 };
            keys.delete(key);
            keys.set(key, entry);
            hit(entry, perKey, now);
            hit(all, total, now);
            if (keys.size > maxKeys) keys.delete(keys.keys().next().value);
        },
        clear: (key) => keys.delete(key),
    };
}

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
    if (address.startsWith('169.254.')) return 20; // placa sem rede: pior que qualquer virtual
    return 3;
}

// Placa criada por programa (VirtualBox, VMware, Hyper-V/WSL, VPN) ou pelo hotspot do Windows: o celular
// no Wi-Fi não chega nela. O Hyper-V vai só pelo MAC, porque o comutador externo leva o endereço real do PC.
const VIRTUAL_MAC_RE = /^(0a:00:27|00:50:56|00:15:5d|00:ff)/i;
const VIRTUAL_NAME_RE = /virtualbox|vmware|hamachi|radmin|tailscale|zerotier|wireguard|openvpn|nordlynx|\btap\b/i;

function isVirtualIpv4(name, entry) {
    return entry.address === '192.168.137.1' || VIRTUAL_MAC_RE.test(entry.mac || '') || VIRTUAL_NAME_RE.test(name);
}

/**
 * Lista os enderecos IPv4 nao internos da maquina ordenando faixas privadas LAN (RFC1918) primeiro
 * e placas virtuais por ultimo (o primeiro da lista e o que vai no QR Code).
 * @param {object} [ifaces] Mapa no formato os.networkInterfaces() (opcional para testes).
 * @returns {string[]} Enderecos IPv4 unicos ordenados por prioridade LAN.
 */
export function listLanIpv4Addresses(ifaces = networkInterfaces()) {
    const found = new Map();
    for (const [name, entries] of Object.entries(ifaces || {})) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
            if (!entry || entry.internal) continue;
            if (entry.family !== 'IPv4' && entry.family !== 4) continue;
            if (typeof entry.address === 'string' && entry.address) {
                found.set(entry.address, ipv4Priority(entry.address) + (isVirtualIpv4(name, entry) ? 10 : 0));
            }
        }
    }
    return [...found.keys()].sort((a, b) => found.get(a) - found.get(b) || a.localeCompare(b));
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

const GAME_AUTOMATIONS_NEEDS_PC = 'Esta conta usa as automações do jogo, que precisam do jogo aberto no PC.';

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
 * @param {object} [options] Contas alvo, overwriteConfig, autoStart, handoff (troca de farm) e logger.
 * @returns {{ ok: boolean, error?: string, imported: number[], skipped: number[], started: number[], errors: object[] }}
 */
export function importSyncBundle(controllersMap, bundle, { accounts = DEFAULT_ACCOUNTS, overwriteConfig = true, autoStart = false, handoff = false, log } = {}) {
    if (!bundle || typeof bundle !== 'object' || bundle.schema !== 'nexo-sync-v1' || !bundle.accounts || typeof bundle.accounts !== 'object') {
        return {
            ok: false,
            error: 'O texto colado não é uma cópia válida das contas.',
            imported: [],
            skipped: [],
            started: [],
            errors: [{ account: null, error: 'Formato inválido' }],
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
        // Cópia antiga não devolve os comandos do Nexo a uma conta que usa as automações do jogo.
        // Na troca de farm a escolha é a de agora, e a conta precisa dela para iniciar no celular.
        if (safePatch && !handoff && safePatch.useGameAutomations !== true) delete safePatch.useGameAutomations;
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
                if (startedOk !== true && ctrl.usesGameAutomations?.()) throw new Error(GAME_AUTOMATIONS_NEEDS_PC);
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
      <span class="badge">FAÇA OS 2 PASSOS</span>
      <h2>1. Instale o app do Android</h2>
      <p class="hint">Baixe o app do Nexo PokeBot e instale neste celular.</p>
      <a class="btn btn-pri" href="${safeApkUrl}" target="_blank" rel="noopener">Passo 1: Baixar o app</a>
      <div class="warn"><b>Aviso do Google Play Protect:</b> o Android pode avisar ou bloquear a instalação porque o app não está na Play Store. Toque em <b>Mais detalhes</b> &gt; <b>Instalar assim mesmo</b> e libere <b>Fontes desconhecidas</b> se pedir.</div>
    </div>
    <div class="card" id="androidCard2">
      <h2>2. Conecte o app ao PC</h2>
      <p class="hint"><b>Depois</b> de instalar, toque no botão verde. O app abre já conectado a este PC.</p>
      <a class="btn btn-ok" href="${safeAppPairHref}">Passo 2: Conectar o app</a>
      <ol class="steps">
        <li>Confirme a conexão quando o app abrir.</li>
        <li>Aceite as permissões de notificação e bateria para o Android não fechar o app.</li>
      </ol>
      <p class="hint">Só instalar não basta. O passo 2 libera o controle das contas, os avisos fora de casa e o farm sem o PC.</p>
    </div>
    <div class="card" id="iosCard">
      <span class="badge" id="iosBadge">IPHONE / IPAD (IOS)</span>
      <h2>iPhone ou iPad</h2>
      <p class="hint"><b>Passo 1 (Tela de Início):</b> abra no Safari e toque em <b>Compartilhar</b> &gt; <b>Adicionar à Tela de Início</b> &gt; <b>Adicionar</b>.</p>
      <a class="btn btn-pri" href="${remoteHref}">Abrir painel no Safari</a>
      <p class="hint"><b>Passo 2 (avisos fora de casa, grátis):</b> instale o app gratuito <b>ntfy</b> na App Store e assine o tópico abaixo.</p>
      <a class="btn btn-sec" href="${safeNtfyStoreUrl}" target="_blank" rel="noopener">Instalar app ntfy (App Store)</a>
      ${cleanPushTopic ? `<a class="btn btn-ok" href="${safeNtfyHref}">Receber avisos no ntfy</a>
      <p class="hint">Ou copie e cole este tópico manualmente no app ntfy:</p>
      <code class="cmd">${safePushTopic}</code>` : ''}
      <p class="hint">O iPhone fecha apps que não estão na tela. Por isso o farm fica no PC, e por aqui você controla as contas e recebe avisos.</p>
    </div>
    <div class="card">
      <h2>Sem instalar nada</h2>
      <p class="hint">Controle as contas por este navegador. Os avisos só chegam com o painel aberto.</p>
      <a class="btn btn-sec" href="${remoteHref}">Abrir painel no navegador</a>
    </div>` : `
    <div class="card">
      <h2>O código venceu</h2>
      <p class="hint">No Hub do PC, abra <b>Celular</b>, ligue o acesso e leia o QR Code de novo. Você também pode digitar o código de 6 números.</p>
      <a class="btn btn-pri" href="/">Digitar o código</a>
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

function sendJson(res, statusCode, data, { keepSecrets = false } = {}) {
    const body = remoteResponses.has(res) && !keepSecrets ? stringifyRedacted(data) : JSON.stringify(data);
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
                rejectBody(new Error('Pedido inválido.'));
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
        throw new Error('Endereço inválido: use o IP no formato 192.168.0.10.');
    }
    const parsed = new URL(clean);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Endereço inválido: use http:// ou https://.');
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (
        host.startsWith('169.254.') ||
        /^::ffff:169\.254\./.test(host) ||
        /^::ffff:a9fe:[0-9a-f]{1,4}$/.test(host) ||
        /^(?:0{1,4}:){5}ffff:(?:a9fe:[0-9a-f]{1,4}|169\.254\.)/.test(host)
    ) {
        throw new Error('Endereço inválido: use o endereço do PC no seu Wi-Fi.');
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
    background_color: '#040b10',
    theme_color: '#07131b',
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
    'native-heal-resume',
    'game-auto-set',
    'sniper-rule-release',
    'trainer-step-now',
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
        if (ctrl.usesGameAutomations?.()) return { ok: false, statusCode: 409, error: GAME_AUTOMATIONS_NEEDS_PC };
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
            return { ok: false, statusCode: 400, error: error?.message || 'Não foi possível salvar a configuração.' };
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
        if (ctrl.startLogin?.(provider, { interactive: body.interactive === true })) return { ok: true };
        return { ok: false, statusCode: 409, error: 'Já existe um login aberto para esta conta no PC. Conclua ou feche a janela dele e tente de novo.' };
    }
    if (action === 'oauth-login') {
        return { ok: Boolean(ctrl.startLogin?.(body.provider)) };
    }
    if (action === 'import-session') {
        const res = ctrl.importSession?.(body.session || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Sessão inválida.' };
        }
        return { ok: true };
    }
    if (action === 'import-live-tokens') {
        const res = ctrl.importLiveTokens?.(body.liveCredentials || body);
        if (!res?.ok) {
            return { ok: false, statusCode: 400, error: res?.error || 'Tokens inválidos.' };
        }
        return { ok: true };
    }
    if (CONTROLLER_TRIGGER_ACTIONS.has(action)) {
        return runTrigger(action, body);
    }
    if (await ctrl.triggerAction?.(action, body)) {
        return { ok: true };
    }
    return { ok: false, statusCode: 400, error: `Ação desconhecida: ${action}` };
}

/**
 * Sobe o servidor HTTP de sincronizacao LAN, pareamento QR/PIN e controle mobile PWA.
 * @param {object} [options] Configuracoes de controladores, role ('pc'|'mobile'), host, porta e dataRoot.
 *   `persistTokens` guarda os aparelhos pareados entre aberturas; `remoteKey`/`controlTopic` ligam o acesso de fora de casa.
 * @returns {Promise<object>} Instancia do servidor com utilitarios de pareamento, bundle e encerramento.
 */
export async function createMobileSyncServer({
    getControllers,
    onBeforeHandoffOut = null,
    onHubOpen = null,
    role = 'pc',
    host = '0.0.0.0',
    port = 17899,
    dataRoot = process.cwd(),
    deviceName = hostname(),
    pushTopic = '',
    remoteKey = '',
    controlTopic = '',
    persistTokens = false,
    onCredentialsRotated = null,
    log = () => {},
} = {}) {
    const activePushTopic = String(pushTopic || '').trim() || createRemotePushTopic();
    const resolvedDataRoot = resolve(dataRoot);
    const peerPath = join(resolvedDataRoot, PEER_FILENAME);

    const resolveMap = () => (typeof getControllers === 'function' ? getControllers() : (getControllers || new Map()));

    // Aparelhos pareados: só o SHA-256 do token fica na memória e no disco.
    const activeTokens = new Map(); // hash -> { createdAt, lastUsedAt, savedUseAt, label }
    const tokensPath = join(resolvedDataRoot, TOKENS_FILENAME);
    const MAX_ACTIVE_TOKENS = 64;
    // Token do próprio Hub: vale só nesta execução e nunca é gravado nem aceito fora de casa.
    const localLoopbackToken = generateBearerToken();

    const saveTokens = () => {
        if (!persistTokens) return true;
        try {
            mkdirSync(resolvedDataRoot, { recursive: true });
            const tokens = [...activeTokens].map(([hash, { createdAt, lastUsedAt, label }]) => ({ hash, createdAt, lastUsedAt, label }));
            writeFileAtomic(tokensPath, JSON.stringify({ v: 1, tokens }, null, 2), { encoding: 'utf8', mode: 0o600 });
            for (const entry of activeTokens.values()) entry.savedUseAt = entry.lastUsedAt;
            return true;
        } catch (err) {
            log(`[mobile-sync] Não foi possível salvar os aparelhos pareados: ${err?.message || err}`);
            return false;
        }
    };

    const loadTokens = () => {
        if (!persistTokens || !existsSync(tokensPath)) return;
        try {
            const now = Date.now();
            const saved = JSON.parse(readFileSync(tokensPath, 'utf8'))?.tokens;
            if (!Array.isArray(saved)) return;
            for (const item of saved) {
                if (!/^[0-9a-f]{64}$/.test(String(item?.hash))) continue;
                // Relógio do PC adiantado e depois corrigido não pode dar validade eterna.
                const lastUsedAt = Math.min(now, Number(item.lastUsedAt) || 0);
                if (now - lastUsedAt > TOKEN_IDLE_TTL_MS) continue;
                activeTokens.set(item.hash, {
                    createdAt: Math.min(now, Number(item.createdAt) || lastUsedAt),
                    lastUsedAt,
                    savedUseAt: lastUsedAt,
                    label: String(item.label || 'paired-device').slice(0, 64),
                });
                if (activeTokens.size >= MAX_ACTIVE_TOKENS) break;
            }
        } catch (err) {
            log(`[mobile-sync] Lista de aparelhos pareados ilegível, será preciso parear de novo: ${err?.message || err}`);
        }
    };
    loadTokens();

    let activeRemoteKey = isRemoteKey(remoteKey) ? remoteKey : '';
    let remoteUrl = '';
    const getRemoteAccess = () => (activeRemoteKey
        ? { key: activeRemoteKey, controlTopic: String(controlTopic || ''), url: remoteUrl }
        : null);
    const remotePairLimiter = createAttemptLimiter({ perKey: RATE_LIMIT_MAX_ATTEMPTS, total: 30 });
    const remoteTokenLimiter = createAttemptLimiter({ perKey: 20, total: 120 });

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
    const issueToken = (label, now = Date.now()) => {
        const token = generateBearerToken();
        activeTokens.set(digestToken(token).toString('hex'), { createdAt: now, lastUsedAt: now, savedUseAt: 0, label });
        // Limita a lista (cada /s/<code> válido cria um token): sai quem está há mais tempo sem usar
        while (activeTokens.size > MAX_ACTIVE_TOKENS) {
            const [oldest] = [...activeTokens].reduce((a, b) => (b[1].lastUsedAt < a[1].lastUsedAt ? b : a));
            activeTokens.delete(oldest);
        }
        saveTokens();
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

    const isAuthenticated = (req, remote = false) => {
        const offered = extractRequestToken(req);
        if (!offered) return false;
        if (!remote && safeEqual(localLoopbackToken, offered)) return true;
        const offeredHash = digestToken(offered);
        let matched = null;
        for (const [hash, entry] of activeTokens) {
            if (timingSafeEqual(Buffer.from(hash, 'hex'), offeredHash)) matched = [hash, entry];
        }
        if (!matched) return false;
        const [hash, entry] = matched;
        const now = Date.now();
        if (persistTokens && now - entry.lastUsedAt > TOKEN_IDLE_TTL_MS) {
            activeTokens.delete(hash);
            saveTokens();
            return false;
        }
        entry.lastUsedAt = now;
        // O painel pergunta a cada poucos segundos: gravar o último uso só de vez em quando.
        if (persistTokens && now - entry.savedUseAt > TOKEN_TOUCH_SAVE_MS) {
            entry.savedUseAt = now;
            saveTokens();
        }
        return true;
    };

    const summarizeAccountSnapshot = (acc, snap, rawSess, staysHere = false) => {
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
            gameAutomations: staysHere,
            farmActive: Boolean(rawSess?.token) && willRunSoon(snap),
            hasTwitch: Boolean(snap?.lives?.hasTwitchToken),
            hasKick: Boolean(snap?.lives?.hasKickToken),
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
            summary.push(summarizeAccountSnapshot(acc, snap, rawSess, Boolean(ctrl.usesGameAutomations?.())));
        }
        return summary;
    };

    /** Contas que este aparelho está farmando, ou que vão voltar sozinhas. */
    const activeAccounts = () => {
        const map = resolveMap();
        return DEFAULT_ACCOUNTS.filter((acc) => {
            const ctrl = resolveController(map, acc);
            return Boolean(ctrl?.getRawSession?.()?.token)
                && willRunSoon(ctrl.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false }) || null);
        });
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
            return { ok: false, statusCode: 400, error: `Ação desconhecida: ${action}` };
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

    /**
     * Quem usa as automações do jogo fica onde o jogo está aberto: não passa para o outro aparelho.
     * Se só sobrar conta vazia, recusa antes de pausar: passar as vazias deixaria o outro aparelho sem conta nenhuma.
     */
    const planHandoff = (requested) => {
        const map = resolveMap();
        const accounts = [];
        const stayed = [];
        let withSession = 0;
        for (const acc of parseAccountsParam(requested)) {
            const ctrl = resolveController(map, acc);
            const nick = ctrl?.getRawSession?.()?.nick || '';
            if (!ctrl?.usesGameAutomations?.()) {
                accounts.push(acc);
                if (nick) withSession += 1;
            } else if (nick) {
                stayed.push({ account: acc, nick });
            }
        }
        let error = accounts.length ? '' : GAME_AUTOMATIONS_NEEDS_PC;
        if (stayed.length && !withSession) {
            const nicks = stayed.map(({ nick }) => nick).join(', ');
            error = stayed.length === 1
                ? `${nicks} usa as automações do jogo, que só funcionam no PC. Para farmar no celular, toque em "Ativar automações do Nexo" na lista de contas, com o app controlando o PC.`
                : `${nicks} usam as automações do jogo, que só funcionam no PC. Para farmar no celular, toque em "Ativar automações do Nexo" em cada uma, na lista de contas, com o app controlando o PC.`;
        }
        return { accounts, stayed, error };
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
        const remotePairUrl = remoteUrl ? `${remoteUrl}/?pair=${credentials.pairCode}` : '';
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
            remoteUrl,
            remotePairUrl,
            remoteQrSvg: remotePairUrl ? renderQrSvg(remotePairUrl, { size: 220, margin: 2 }) : '',
        };
    };

    // Gerar novo PIN também derruba os aparelhos pareados (menos o token local do próprio Hub):
    // antes o PIN mudava, mas quem já tinha token continuava com acesso total.
    const regenerateCredentials = ({ revokeTokens = true } = {}) => {
        const now = Date.now();
        if (revokeTokens) {
            activeTokens.clear();
            // Sem conseguir gravar a lista vazia, o arquivo antigo devolveria o acesso na próxima abertura.
            if (!saveTokens()) rmSync(tokensPath, { force: true });
            if (activeRemoteKey) {
                activeRemoteKey = createRemoteKey();
                try {
                    onCredentialsRotated?.({ remoteKey: activeRemoteKey });
                } catch (err) {
                    log(`[mobile-sync] Falha ao trocar a chave do acesso de fora de casa: ${err?.message || err}`);
                }
            }
        }
        pinGlobalFailures = 0;
        credentials.pin = generatePin();
        credentials.pairCode = generatePairCode();
        credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        credentials.setupCode = generateSetupCode();
        credentials.setupCodeExpiresAt = now + SETUP_CODE_TTL_MS;
        return getPairingInfo();
    };

    const makeListener = (remote) => (req, res) => {
        handleRequest(req, res, remote).catch((err) => {
            // Exceção num handler não pode derrubar o daemon (não há unhandledRejection no processo)
            log(`[mobile-sync] erro em ${req.method} ${String(req.url).split('?')[0]}: ${err?.message || err}`);
            if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Erro interno.' });
            else res.destroy();
        });
    };
    const server = createServer(makeListener(false));

    const sendLocked = (res, waitMs) => sendJson(res, 429, {
        ok: false,
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)),
        error: 'Muitas tentativas inválidas. Aguarde 60 segundos.',
    });

    /**
     * Porta de entrada do caminho remoto: devolve false quando já respondeu recusando.
     * Quem já pareou passa sempre: os limites só contam credencial errada.
     */
    const passRemoteGate = (req, res, urlPath) => {
        remoteResponses.add(res);
        const writeHead = res.writeHead.bind(res);
        res.writeHead = (status, headers) => writeHead(status, { ...headers, ...REMOTE_HEADERS });
        if (!REMOTE_ROUTES.has(`${req.method} ${urlPath}`)) {
            sendJson(res, 403, { ok: false, remoteBlocked: true, error: 'Por segurança, isto só funciona no Wi-Fi de casa.' });
            return false;
        }
        const isPair = urlPath === '/api/pair';
        const clientKey = String(req.headers['cf-connecting-ip'] || 'sem-ip').slice(0, 64);
        if (urlPath.startsWith('/api/') && urlPath !== '/api/info' && !isPair && !isAuthenticated(req, true)) {
            if (extractRequestToken(req)) {
                const waitMs = remoteTokenLimiter.lockedMs(clientKey);
                if (waitMs) {
                    sendLocked(res, waitMs);
                    return false;
                }
                remoteTokenLimiter.fail(clientKey);
            }
            sendJson(res, 401, { ok: false, error: 'Celular não conectado. Leia o QR Code que aparece no PC.' });
            return false;
        }
        if (isPair) {
            const waitMs = remotePairLimiter.lockedMs(clientKey);
            if (waitMs) {
                sendLocked(res, waitMs);
                return false;
            }
        }
        if (Number(req.headers['content-length'] || 0) > (isPair ? REMOTE_PAIR_MAX_BYTES : REMOTE_BODY_MAX_BYTES)) {
            res.setHeader('Connection', 'close');
            sendJson(res, 413, { ok: false, error: 'Pedido grande demais.' });
            return false;
        }
        return true;
    };

    /** Fora de casa só vale o código do QR: 6 números é pouco para um endereço aberto na internet. */
    const handleRemotePair = async (req, res) => {
        const clientKey = String(req.headers['cf-connecting-ip'] || 'sem-ip').slice(0, 64);
        let body;
        try {
            body = await readJsonBody(req, REMOTE_PAIR_MAX_BYTES);
        } catch (err) {
            sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
            return;
        }
        const now = Date.now();
        // De novo: pedidos abertos antes do bloqueio chegam aqui em paralelo
        const waitMs = remotePairLimiter.lockedMs(clientKey, now);
        if (waitMs) {
            sendLocked(res, waitMs);
            return;
        }
        const offeredCode = typeof body.pairCode === 'string' ? body.pairCode.trim() : '';
        if (!offeredCode && body.pin !== undefined) {
            remotePairLimiter.fail(clientKey, now);
            sendJson(res, 403, { ok: false, remoteBlocked: true, error: 'Fora de casa, conecte lendo o QR Code. O código de 6 números só vale no Wi-Fi de casa.' });
            return;
        }
        const codeValid = Boolean(offeredCode) && now <= credentials.pairCodeExpiresAt && safeEqual(credentials.pairCode, offeredCode);
        if (!codeValid) {
            remotePairLimiter.fail(clientKey, now);
            sendJson(res, 401, { ok: false, error: 'QR Code inválido ou vencido. Leia o QR Code que aparece no PC.' });
            return;
        }
        remotePairLimiter.clear(clientKey);
        credentials.pairCode = generatePairCode();
        credentials.pairCodeExpiresAt = now + PAIR_CODE_TTL_MS;
        const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 64) : 'paired-device';
        sendJson(res, 200, { ok: true, token: issueToken(label, now), role, deviceName, pushTopic: activePushTopic }, { keepSecrets: true });
    };

    const remoteActionError = (action, payload) => {
        if (!REMOTE_ACTIONS.has(action)) return 'Por segurança, esta ação só funciona no Wi-Fi de casa.';
        const patch = action === 'set-config' ? (payload.config || payload) : null;
        if (patch && [...SENSITIVE_OR_TRANSIENT_CONFIG_KEYS].some((key) => key in Object(patch))) {
            return 'Por segurança, contas da Twitch, da Kick e o navegador só são alterados no Wi-Fi de casa.';
        }
        return '';
    };

    const handleRequest = async (req, res, remote = false) => {
        let reqUrl;
        try {
            reqUrl = new URL(req.url || '/', 'http://localhost');
        } catch {
            sendJson(res, 400, { ok: false, error: 'Endereço inválido.' });
            return;
        }
        const urlPath = reqUrl.pathname;
        if (remote) {
            if (!passRemoteGate(req, res, urlPath)) return;
            if (urlPath === '/api/pair') {
                await handleRemotePair(req, res);
                return;
            }
        }
        const maxBodyBytes = remote ? REMOTE_BODY_MAX_BYTES : undefined;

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
            onHubOpen?.();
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
                sendJson(res, 404, { ok: false, error: 'Ícone não encontrado.' });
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
            // Prova de que este é o PC pareado, para o app não entregar o token a outro aparelho no mesmo IP.
            // Fora do Wi-Fi nunca responde: alguém de fora usaria o PC para se passar por ele.
            const challenge = String(reqUrl.searchParams.get('challenge') || '');
            const canProve = !remote && activeRemoteKey && /^[A-Za-z0-9_-]{16,128}$/.test(challenge);
            sendJson(res, 200, {
                ok: true,
                role,
                version: APP_VERSION,
                authRequired: true,
                ...(remote ? {} : { deviceName }),
                localLoopbackAllowed: !remote,
                via: remote ? 'remote' : 'lan',
                // O app pergunta ao farm do próprio celular antes de sincronizar de novo
                ...(role === 'mobile' && !remote && isLoopbackLocalRequest(req) ? { farmingAccounts: activeAccounts().length } : {}),
                ...(canProve ? {
                    proof: createHmac('sha256', Buffer.from(activeRemoteKey, 'base64url'))
                        .update(`nexo-lan-v1:${challenge}`, 'utf8')
                        .digest('base64url'),
                } : {}),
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
                    error: 'Muitas tentativas inválidas. Aguarde 60 segundos.',
                });
                return;
            }

            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }

            // Confere o bloqueio de novo: requisições abertas antes do bloqueio chegavam aqui em paralelo
            const lockedUntil = lockStatus(clientIp);
            if (lockedUntil) {
                sendJson(res, 429, {
                    ok: false,
                    locked: true,
                    retryAfterSec: Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000)),
                    error: 'Muitas tentativas inválidas. Aguarde 60 segundos.',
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
                        ? 'Código QR expirado. Gere um novo QR Code.'
                        : 'Código inválido. Confira os 6 números no PC ou leia o QR Code de novo.',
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
                ...(activeRemoteKey ? { remoteAccess: getRemoteAccess() } : {}),
            });
            return;
        }

        // O caminho remoto já conferiu o token em passRemoteGate
        if (!remote && urlPath.startsWith('/api/') && !isAuthenticated(req)) {
            sendJson(res, 401, { ok: false, error: 'Celular não conectado. Digite o código de 6 números ou leia o QR Code.' });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/remote-access') {
            sendJson(res, 200, { ok: true, remoteAccess: getRemoteAccess() });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/remote-ping') {
            const map = resolveMap();
            let running = 0;
            let total = 0;
            for (const acc of DEFAULT_ACCOUNTS) {
                const snap = resolveController(map, acc)?.getSnapshot?.({ lite: true });
                if (!snap || snap.session === null) continue;
                total += 1;
                if (isRunningStatus(snap.status)) running += 1;
            }
            sendJson(res, 200, { ok: true, ts: Date.now(), running, total });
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
                peer: savedPeer && !remote
                    ? {
                        configured: true,
                        url: savedPeer.url,
                        deviceName: savedPeer.deviceName || null,
                        role: savedPeer.role || 'pc',
                        pairedAt: savedPeer.pairedAt || null,
                    }
                    : { configured: Boolean(savedPeer) },
            });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/hunts') {
            const rawAcc = reqUrl.searchParams.get('account');
            const accParam = rawAcc === null || rawAcc === '' ? 1 : Number(rawAcc);
            if (!Number.isInteger(accParam) || accParam <= 0) {
                sendJson(res, 400, { ok: false, error: 'Conta inválida.' });
                return;
            }
            const ctrl = resolveController(resolveMap(), accParam);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${accParam} não encontrada.` });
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
                body = await readJsonBody(req, maxBodyBytes);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }
            const action = String(body.action || '').trim();
            if (!action) {
                sendJson(res, 400, { ok: false, error: 'Informe o campo action.' });
                return;
            }
            const blocked = remote ? remoteActionError(action === 'start' || action === 'pause' ? `${action}-all` : action, body) : '';
            if (blocked) {
                sendJson(res, 403, { ok: false, remoteBlocked: true, error: blocked });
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
                body = await readJsonBody(req, maxBodyBytes);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }
            const action = String(body.action || '').trim();
            if (!action) {
                sendJson(res, 400, { ok: false, error: 'Informe o campo action.' });
                return;
            }
            const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : body;
            const blocked = remote ? remoteActionError(action, payload) : '';
            if (blocked) {
                sendJson(res, 403, { ok: false, remoteBlocked: true, error: blocked });
                return;
            }
            if (action === 'start-all' || action === 'pause-all') {
                const accounts = parseAccountsParam(payload.accounts ?? body.accounts);
                const result = await executeBulkAccountAction(action, accounts);
                sendJson(res, 200, result);
                return;
            }
            const acc = Number(body.account ?? 1);
            if (!Number.isInteger(acc) || acc <= 0) {
                sendJson(res, 400, { ok: false, error: 'Conta inválida.' });
                return;
            }
            const ctrl = resolveController(resolveMap(), acc);
            if (!ctrl) {
                sendJson(res, 404, { ok: false, error: `Conta ${acc} não encontrada.` });
                return;
            }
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
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }
            const pauseSource = body.pauseSource !== false;
            const plan = pauseSource ? planHandoff(body.accounts) : { accounts: parseAccountsParam(body.accounts), stayed: [] };
            const { accounts } = plan;
            if (plan.error) {
                sendJson(res, 409, { ok: false, error: plan.error });
                return;
            }
            let pausedAccounts = [];
            if (pauseSource) {
                await onBeforeHandoffOut?.(accounts);
                pausedAccounts = await pauseActiveAccounts(accounts);
            }
            const bundle = exportSyncBundle(resolveMap(), { source: role, accounts });
            sendJson(res, 200, { ok: true, pausedAccounts, stayed: plan.stayed, bundle });
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/sync/handoff-in') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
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
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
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
                    error: `Não foi possível acessar ${normalizedUrl}: ${err?.message || err}`,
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
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }
            const handoff = body.handoff !== false;
            const accounts = parseAccountsParam(body.accounts);
            // Antes de falar com o PC: as contas que já farmam aqui seriam sobrescritas no meio do farm
            if (activeAccounts().length) {
                sendJson(res, 409, { ok: false, error: 'As contas já estão farmando neste celular. Para sincronizar de novo, devolva o farm ao PC primeiro.' });
                return;
            }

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
                    handoff,
                    log,
                });
                const connection = handoff ? await confirmConnections(importResult.started) : {};
                const resumedRemote = [];
                if (handoff) {
                    // Inclui a conta que veio sem sessão: não deu erro, mas também não subiu aqui
                    const startedHere = new Set(importResult.started.map(Number));
                    for (const acc of outData.pausedAccounts || []) {
                        if (startedHere.has(Number(acc))) continue;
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
                    stayedRemote: outData.stayed || [],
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
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido.' });
                return;
            }
            const handoff = body.handoff !== false;
            const plan = handoff ? planHandoff(body.accounts) : { accounts: parseAccountsParam(body.accounts) };
            const { accounts } = plan;
            if (plan.error) {
                sendJson(res, 409, { ok: false, error: plan.error });
                return;
            }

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

        sendJson(res, 404, { ok: false, error: 'Endereço não encontrado.' });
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
    const closeHttp = (target) => new Promise((resolveClose) => {
        const timer = setTimeout(resolveClose, 300);
        timer.unref?.();
        target.close(() => {
            clearTimeout(timer);
            resolveClose();
        });
        target.closeAllConnections?.();
    });

    let remoteStarting = null;
    let remoteServer = null;
    const setRemoteUrl = (url) => { remoteUrl = url ? normalizeRemoteUrl(url) : ''; };

    /** Segunda porta, só em 127.0.0.1, por onde entra o que vem de fora de casa. É ela que marca o pedido como remoto. */
    const startRemoteListener = () => {
        if (closed) return Promise.reject(new Error('Servidor encerrado.'));
        remoteStarting ||= new Promise((resolveListen, rejectListen) => {
            const target = createServer({ headersTimeout: 10_000, requestTimeout: 15_000 }, makeListener(true));
            // O cloudflared reaproveita conexões por 90 s: fechar antes dele daria erro 502 no celular.
            target.keepAliveTimeout = 100_000;
            target.maxConnections = 512;
            target.once('error', (err) => {
                remoteStarting = null;
                rejectListen(err);
            });
            target.listen(0, '127.0.0.1', () => {
                remoteServer = target;
                resolveListen({ port: target.address().port });
            });
        });
        return remoteStarting;
    };
    const stopRemoteListener = async () => {
        setRemoteUrl('');
        await remoteStarting?.catch(() => {});
        const target = remoteServer;
        remoteServer = null;
        remoteStarting = null;
        if (target) await closeHttp(target);
    };

    const close = async () => {
        if (closed) return;
        closed = true;
        if (persistTokens && [...activeTokens.values()].some((entry) => entry.lastUsedAt !== entry.savedUseAt)) saveTokens();
        await Promise.all([closeHttp(server), stopRemoteListener()]);
    };

    return {
        server,
        port: boundPort,
        host,
        role,
        url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${boundPort}`,
        getPairingInfo,
        regenerateCredentials,
        startRemoteListener,
        stopRemoteListener,
        setRemoteUrl,
        exportBundle: (opts) => exportSyncBundle(resolveMap(), { source: role, ...(opts || {}) }),
        importBundle: (bundle, opts) => importSyncBundle(resolveMap(), bundle, { log, ...(opts || {}) }),
        close,
    };
}
