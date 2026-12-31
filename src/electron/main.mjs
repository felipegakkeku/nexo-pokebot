// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Processo principal Electron do Nexo PokeBot: 1 janela, 1 bandeja, 4 contas isoladas + navegador embutido por conta.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, powerSaveBlocker, safeStorage, session, shell, Tray } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startGuiServer } from '../headless/gui-server.mjs';
import { createBootSteps } from '../headless/reconnect-gate.mjs';
import { applySystemProxy } from '../headless/network-setup.mjs';
import { CATALOG_POLL_MS, createCommandCatalog } from '../headless/command-catalog.mjs';
import { readJsonRecovering, writeFileAtomic } from '../headless/atomic-write.mjs';
import { execFile, spawn as spawnChild } from 'node:child_process';
import { createDetachedSoundPlayer, detachedSoundVolume } from './detached-sound.mjs';
const warnStateRecovered = (file) => console.warn(`[estado] ${file} estava ilegível; restaurado da última cópia boa (.bak).`);
import { createAutoPauseWatch, createFarmAlertMonitor } from '../modules/farm-alerts.mjs';
import { createMobileSyncServer, exportSyncBundle, importSyncBundle } from '../headless/mobile-sync.mjs';
import { createAccountDownWatch, createCapacityWatch, createRemotePushNotifier, createRemotePushTopic, shouldPushToPhone } from '../headless/mobile-push.mjs';
import { createDailySummary } from '../headless/daily-summary.mjs';
import { controlTopicFor, createRemoteKey } from '../headless/remote-beacon.mjs';
import { createMobilePrefs, createRemoteAccess } from './remote-access.mjs';
import { prepareDataRoot } from '../headless/data-dir.mjs';
import { createPerfSampler } from './perf-meter.mjs';
import { installCrashGuard, redact, STARTUP_FAILED_EXIT } from './crash-guard.mjs';
import { buildDiagnostics } from './diagnostics.mjs';
import { warmMasterKeyAsync } from '../headless/secret-store.mjs';
import { shipSnapshots } from './snapshot-delta.mjs';
import { createJornadaPilot, createJornadaStorage, JORNADA_POLL_MS } from './jornada-link.mjs';
import { ensureHuntExtension } from '../headless/hunt-ext-install.mjs';
import { createHeadlessHuntGuideEvaluator, findHuntExtensionDir } from '../headless/hunt-guide.mjs';
import { createHuntHistoryStore } from '../headless/hunt-history.mjs';
import { watchSleep } from '../desktop/sleep-watch.mjs';
import { createPowerGuard } from '../desktop/power-guard.mjs';
import { createMobileFirewall } from '../desktop/mobile-firewall.mjs';
import { trimIdleChromeProfiles, trimPartitionCodeCaches } from '../headless/code-cache-trim.mjs';
import { loadAppIconBuffer } from '../desktop/build-exe.mjs';
import { pickNewAvisos, readSeenAvisos, runAvisosStream, saveSeenAvisos } from '../desktop/avisos.mjs';
import { buildAutoStartLoginSettings, isBundledAsarApp, readStartupPrefs, shouldStartHidden, writeStartupPrefs } from '../desktop/autostart.mjs';
import { brandedExeFor, removeStaleElectronShortcut } from '../desktop/stale-shortcut.mjs';
import { TRAY_ECO_DELAY_MS, createTrayEco } from '../desktop/tray-eco.mjs';
import { createCloseFlow, isFarmingAccount, isFarmingStatus } from '../desktop/close-flow.mjs';
import { normalizeCloseAction, normalizeGameFps, normalizeTheme, readUiPrefs, themeBackground, writeUiPrefs } from '../desktop/ui-prefs.mjs';
import { buildMainSyncConfirmPrompt, checkMainAhead, discardStagedMain, isMainSyncEnabled, markMainApplyAttempt, readMainSyncState, resolveBootMainSyncDecision, setMainSyncEnabled, stageMainCommit, stagedMainReady } from '../desktop/main-sync.mjs';
import {
    checkForUpdate,
    compareSemver,
    downloadAndStageUpdate,
    launchApplyUpdateScript,
    readInstalledBuild,
    readInstalledVersion,
    sameCommit,
    updateBlocker,
} from '../desktop/updater.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
// Aberto pelo electron.exe, passa a vez ao executável com nome e ícone do Nexo e sai antes de tocar nos dados.
const brandedExe = process.platform === 'win32' ? brandedExeFor(process.execPath) : null;
if (brandedExe) {
    const child = spawnChild(brandedExe, process.argv.slice(1), { cwd: process.cwd(), detached: true, stdio: 'inherit' });
    child.on('error', () => {});
    child.unref();
    if (child.pid) process.exit(0);
}
// Dados de execução (sessões, cookies, perfis) ficam fora da pasta do app: ela costuma estar no
// Desktop/OneDrive e o que fica nela sobe para a nuvem. Migra o que já existir na pasta antiga.
const { dataRoot: DATA_ROOT } = prepareDataRoot({ legacyRoot: ROOT, log: (msg) => console.log(msg) });
// Erro solto no motor das contas (roda neste processo) vai para crash.log e para o sino do Hub,
// em vez do dialogo modal do Electron. O mesmo erro repetido entra uma vez por minuto.
const CRASH_LOG_PATH = join(DATA_ROOT, '.pokebot-hub-data', 'crash.log');
const { recorder: crashRecorder } = installCrashGuard({
    logFile: CRASH_LOG_PATH,
    onReport: (rec) => emitBell('error', 0, `Erro interno registrado, clique para ver o crash.log: ${String(rec.message).slice(0, 160)}`),
});
const GAME_ORIGIN = 'https://pokeidle.io';
const ACCOUNT_IDS = [1, 2, 3, 4];

process.title = 'Nexo PokeBot';
app.setName('Nexo PokeBot');
const APP_USER_MODEL_ID = 'com.nexo.pokebot';
app.setAppUserModelId(APP_USER_MODEL_ID);
app.setPath('userData', join(DATA_ROOT, '.pokebot-hub-data'));
app.commandLine.appendSwitch('disk-cache-size', String(64 * 1024 * 1024));
app.commandLine.appendSwitch('media-cache-size', String(16 * 1024 * 1024));
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaRouter');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// `--nexo-quit`: os .bat de recuperação pedem à instância aberta que feche salvando tudo (ver second-instance).
// Sem instância aberta, este processo só sai: nunca abre o app.
const QUIT_ARG = '--nexo-quit';
const singleLock = app.requestSingleInstanceLock();
if (!singleLock || process.argv.includes(QUIT_ARG)) {
    app.quit();
    process.exit(0);
}
// Só a instância principal mexe nos caches (a segunda já saiu acima). Antes de qualquer sessão abrir.
try { trimPartitionCodeCaches(app.getPath('userData')); } catch { /* ignore */ }

let mainWindow = null;
let jornadaPilot = null;
let jornadaTimer = null;
let catalogTimer = null;
let tray = null;
let awakeId = null;
let minToTray = true;
let isQuitting = false;
let lastTraySignature = '';

const installedVersion = readInstalledVersion(ROOT);
let latestReleaseInfo = null;
let updateCheckTimer = null;
let updateBootTimer = null;
let updateBusy = false;
let updateState = {
    status: 'idle', // idle | checking | up-to-date | available | downloading | extracting | applying | error
    currentVersion: installedVersion,
    latestVersion: installedVersion,
    tagName: `v${installedVersion}`,
    releaseName: `Nexo PokeBot v${installedVersion}`,
    releaseNotes: '',
    releaseUrl: 'https://github.com/felipegakkeku/nexo-pokebot/releases/latest',
    hasUpdate: false,
    isGitRepo: existsSync(join(ROOT, '.git')),
    assetName: '',
    assetSize: 0,
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    checkedAt: 0,
    error: null,
    justUpdatedFrom: '', // preenchido no boot quando a atualizacao anterior foi aplicada
    justUpdatedChannel: '', // 'main' quando o boot aplicou commits do main
    mainSyncEnabled: isMainSyncEnabled(ROOT), // "Sincronizar tudo": a pessoa liga no painel; padrão desligado (main não tem assinatura)
    mainReady: null, // commit do main baixado e pronto: { sha, aheadBy, lastMessage, version }
    mainBlocked: '', // motivo de o main esperar a Release (ex.: dependência nova)
    failedTarget: '', // versao que o ultimo update tentou aplicar e nao conseguiu
    logPath: join(tmpdir(), 'nexo-pokebot-last-update.log'),
};

// Marcador gravado antes de fechar para atualizar; no boot seguinte confirma se a
// versao mudou de verdade (antes o update podia "terminar" sem trocar nada).
const UPDATE_MARKER_PATH = join(ROOT, '.pokebot-update-pending.json');
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
let lastNativeUpdateNotice = '';

function verifyPendingUpdateMarker() {
    if (!existsSync(UPDATE_MARKER_PATH)) return;
    let marker = null;
    try {
        marker = JSON.parse(readFileSync(UPDATE_MARKER_PATH, 'utf8'));
    } catch {
        marker = null;
    }
    try { rmSync(UPDATE_MARKER_PATH, { force: true }); } catch { /* ignore */ }
    const target = String(marker?.to || '').trim();
    if (!target) return;
    // Marcador velho (mais de 1 dia) nao diz nada sobre este boot
    if (Date.now() - Number(marker?.at || 0) > 24 * 3600 * 1000) return;
    const targetCommit = String(marker?.toCommit || '');
    const commitOk = !targetCommit || sameCommit(readInstalledBuild(ROOT).commit, targetCommit);
    if (compareSemver(installedVersion, target) >= 0 && commitOk) {
        updateState.justUpdatedFrom = String(marker?.from || '');
        updateState.justUpdatedChannel = String(marker?.channel || '');
    } else {
        updateState.failedTarget = target;
        updateState.status = 'error';
        updateState.error = `A atualização para v${target} não foi aplicada. Tente de novo; se repetir, baixe o ZIP da versão nova no GitHub e extraia por cima da pasta.`;
    }
}
verifyPendingUpdateMarker();

// Sinal de boot para o launcher (Nexo PokeBot.exe): 'ready' quando o Electron sobe, 'hub' quando o Hub
// já fala com o main. Depois de um update, a versão nova só fica se der o 'hub'; senão o launcher volta
// para a versão anterior guardada em .pokebot-rollback (a 1.0.36 fechava no boot e ninguém se recuperava).
const BOOT_SIGNAL_PATH = join(ROOT, '.pokebot-boot-ok.json');
const ROLLBACK_NOTICE_PATH = join(ROOT, '.pokebot-update-rolledback.json');
let bootSignalStage = '';
function writeBootSignal(stage) {
    if (bootSignalStage === 'hub' || bootSignalStage === stage) return;
    bootSignalStage = stage;
    try {
        writeFileAtomic(BOOT_SIGNAL_PATH, JSON.stringify({ stage, version: installedVersion, pid: process.pid, at: Date.now() }));
    } catch { /* o launcher só espera; sem o arquivo ele decide pelo tempo */ }
}

function readRollbackNotice() {
    if (!existsSync(ROLLBACK_NOTICE_PATH)) return;
    let notice = null;
    try { notice = JSON.parse(readFileSync(ROLLBACK_NOTICE_PATH, 'utf8')); } catch { notice = null; }
    try { rmSync(ROLLBACK_NOTICE_PATH, { force: true }); } catch { /* ignore */ }
    const target = String(notice?.to || '').trim();
    if (!target || Date.now() - Number(notice?.at || 0) > 7 * 24 * 3600 * 1000) return;
    updateState.failedTarget = target;
    updateState.status = 'error';
    updateState.error = `A v${target} não abriu neste computador e foi desfeita sozinha. Você continua na v${installedVersion}; a correção chega pelo aviso de atualização.`;
}
readRollbackNotice();

function broadcastUpdateState() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('hub:update-state', updateState);
    }
    refreshTrayMenu();
}

// Aviso nativo do Windows (aparece mesmo com o Hub minimizado na bandeja)
function notifyUpdateAvailable(version, key = version, rebuild = false) {
    if (!version || key === lastNativeUpdateNotice) return;
    lastNativeUpdateNotice = key;
    try {
        if (!Notification.isSupported()) return;
        const icon = getAppIcon();
        const n = new Notification({
            title: rebuild ? `Correção do Nexo PokeBot v${version} disponível` : `Nexo PokeBot v${version} disponível`,
            body: 'Clique para abrir e atualizar. Suas contas e sessões ficam preservadas.',
            ...(icon ? { icon } : {}),
        });
        n.on('click', () => {
            showMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:update-open');
        });
        n.show();
    } catch {
        // notificacao e opcional
    }
}

// Aviso nativo extra do updater (uma vez por chave; fica quieto se o Hub já está em foco)
const nativeNoticeKeys = new Set();
function notifyUpdateEvent(key, title, body) {
    if (nativeNoticeKeys.has(key)) return;
    nativeNoticeKeys.add(key);
    if (nativeNoticeKeys.size > 50) {
        const first = nativeNoticeKeys.values().next().value;
        if (first !== undefined) nativeNoticeKeys.delete(first);
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) return;
    try {
        if (!Notification.isSupported()) return;
        const icon = getAppIcon();
        const n = new Notification({ title, body, ...(icon ? { icon } : {}) });
        n.on('click', () => {
            showMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:update-open');
        });
        n.show();
    } catch {
        // notificacao e opcional
    }
}

function patchUpdateState(patch) {
    updateState = { ...updateState, ...patch };
    broadcastUpdateState();
    return updateState;
}

async function runUpdateCheck() {
    if (updateBusy) return updateState;
    updateBusy = true;
    patchUpdateState({ status: 'checking', error: null });
    try {
        const res = await checkForUpdate({ rootDir: ROOT, currentVersion: installedVersion });
        if (!res.ok) {
            return patchUpdateState({
                status: 'error',
                checkedAt: Date.now(),
                error: res.error || 'Não foi possível verificar se há versão nova.',
            });
        }
        latestReleaseInfo = res;
        if (res.hasUpdate && !res.isGitRepo) notifyUpdateAvailable(res.latestVersion, res.updateId || res.latestVersion, Boolean(res.rebuild));
        return patchUpdateState({
            status: res.hasUpdate ? 'available' : 'up-to-date',
            currentVersion: res.currentVersion,
            latestVersion: res.latestVersion,
            tagName: res.tagName,
            releaseName: res.releaseName,
            releaseNotes: res.releaseNotes,
            releaseUrl: res.releaseUrl,
            hasUpdate: res.hasUpdate,
            rebuild: Boolean(res.rebuild),
            updateId: res.updateId || res.latestVersion,
            isGitRepo: res.isGitRepo,
            assetName: res.asset?.name || '',
            assetSize: Number(res.asset?.size || 0),
            percent: 0,
            downloadedBytes: 0,
            totalBytes: Number(res.asset?.size || 0),
            checkedAt: Date.now(),
            error: null,
        });
    } finally {
        updateBusy = false;
    }
}

// ===== Sincronização com o main =====
const MAIN_SYNC_INTERVAL_MS = 15 * 60 * 1000;
let mainSyncTimer = null;

// ===== Avisos em tempo real (servidor do dono, endereço em avisos-servidor.json no main) =====
let avisosAbort = null;
function deliverAviso(raw) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const dataDir = app.getPath('userData');
    const seen = readSeenAvisos(dataDir);
    const [a] = pickNewAvisos([raw], { version: installedVersion, seen });
    if (!a) return;
    seen.add(a.id);
    saveSeenAvisos(dataDir, seen);
    mainWindow.webContents.send('hub:aviso', a);
    if (mainWindow.isVisible() && mainWindow.isFocused()) return;
    try {
        if (!Notification.isSupported()) return;
        const icon = getAppIcon();
        const n = new Notification({ title: a.title, body: a.text, ...(icon ? { icon } : {}) });
        n.on('click', () => {
            showMainWindow();
            if (a.link) void shell.openExternal(a.link);
        });
        n.show();
    } catch { /* notificação é opcional */ }
}
function startAvisos() {
    if (avisosAbort) return;
    avisosAbort = new AbortController();
    void runAvisosStream({ fetchImpl: (u, o) => net.fetch(u, o), signal: avisosAbort.signal, onAviso: deliverAviso });
}
let mainSyncBusy = false;

/** Aplica o commit do main já baixado: fecha o Hub, troca os arquivos e reabre. */
async function applyStagedMain({ confirmOnBoot = false } = {}) {
    const st = stagedMainReady(ROOT);
    if (!st) return false;
    if (confirmOnBoot) {
        const idx = dialog.showMessageBoxSync(buildMainSyncConfirmPrompt(st));
        const decision = resolveBootMainSyncDecision(idx);
        if (decision === 'discard') {
            discardStagedMain(ROOT);
            return false;
        }
        if (decision !== 'apply') return false;
    }
    markMainApplyAttempt(ROOT);
    try {
        writeFileAtomic(UPDATE_MARKER_PATH, JSON.stringify({
            from: installedVersion,
            to: st.version || installedVersion,
            toCommit: st.sha,
            channel: 'main',
            at: Date.now(),
        }), 'utf8');
    } catch { /* sem marcador o update segue igual */ }
    try {
        await launchApplyUpdateScript(st.scriptPath);
        patchUpdateState({ status: 'applying', percent: 100 });
        setTimeout(() => {
            isQuitting = true;
            app.quit();
        }, 300);
        return true;
    } catch (err) {
        patchUpdateState({ status: 'error', error: err?.message || String(err) });
        throw err;
    }
}

function mainReadyFromState() {
    const st = stagedMainReady(ROOT);
    return st ? { sha: st.sha, aheadBy: Number(st.aheadBy || 0), lastMessage: st.lastMessage || '', version: st.version || installedVersion } : null;
}

/** Confere o main e, se estiver à frente, baixa em segundo plano; aplica só ao reiniciar. */
async function runMainSync({ signal } = {}) {
    if (mainSyncBusy || updateState.isGitRepo) return null;
    mainSyncBusy = true;
    try {
        const res = await checkMainAhead({ rootDir: ROOT, fetchImpl: (u, o) => net.fetch(u, o) });
        if (!res.ok || !res.ahead) {
            if (res.ok && !res.ahead && res.reason !== 'sem-commit') {
                const old = readMainSyncState(ROOT);
                if (old.sha && !stagedMainReady(ROOT)) discardStagedMain(ROOT);
            }
            patchUpdateState({ mainReady: mainReadyFromState() });
            return null;
        }
        const staged = await stageMainCommit({
            rootDir: ROOT,
            sha: res.headSha,
            aheadBy: res.aheadBy,
            lastMessage: res.lastMessage,
            fetchImpl: (u, o) => net.fetch(u, o),
            signal,
            waitPids: [process.pid],
        });
        patchUpdateState({ mainReady: staged.ok ? mainReadyFromState() : null, mainBlocked: staged.ok ? '' : (staged.reason || '') });
        if (staged.ok && !signal) {
            const ready = mainReadyFromState();
            if (ready) {
                const n = ready.aheadBy;
                notifyUpdateEvent(`main-${ready.sha}`, 'Atualização pronta', `${n > 1 ? `${n} mudanças baixadas` : 'Mudanças baixadas'}. Reinicie o Nexo PokeBot para aplicar.`);
            }
        }
        return staged.ok ? staged : null;
    } catch {
        return null;
    } finally {
        mainSyncBusy = false;
    }
}

/**
 * Antes de abrir: aplica o que já estiver baixado; se não houver, confere o main rapidinho (até 12 s)
 * e aplica na hora. Sem internet ou GitHub lento, abre normal e segue em segundo plano.
 * @returns {Promise<boolean>} true quando o Hub vai fechar para aplicar.
 */
async function bootMainSync() {
    if (updateState.isGitRepo || updateState.failedTarget) return false;
    try {
        if (stagedMainReady(ROOT)) return await applyStagedMain({ confirmOnBoot: true });
        const staged = await runMainSync({ signal: AbortSignal.timeout(12_000) });
        if (staged?.ok) return await applyStagedMain({ confirmOnBoot: true });
    } catch { /* abre normal */ }
    return false;
}

/** Verificar pedido pela pessoa: Releases e, sem Release nova, também o main (baixa o que tiver). */
async function runManualUpdateCheck() {
    const st = await runUpdateCheck();
    if (st?.hasUpdate || st?.isGitRepo) return st;
    const prev = updateState.status;
    patchUpdateState({ status: 'checking' });
    try { await runMainSync(); } finally { patchUpdateState({ status: prev }); }
    return updateState;
}

async function runUpdateInstall() {
    if (updateBusy) return { ok: false, error: 'A atualização já está em andamento.' };
    // Sem Release nova, mas com o main baixado: reinicia aplicando.
    if (!latestReleaseInfo?.hasUpdate && stagedMainReady(ROOT)) {
        // Clique duplo disparava dois scripts de aplicação disputando a mesma cópia
        updateBusy = true;
        let ok = false;
        try { ok = await applyStagedMain(); } finally { if (!ok) updateBusy = false; }
        return ok ? { ok: true, version: installedVersion } : { ok: false, error: 'Não foi possível instalar as últimas mudanças. Tente de novo.' };
    }
    if (!latestReleaseInfo?.hasUpdate || !latestReleaseInfo?.asset?.downloadUrl) {
        await runUpdateCheck();
    }
    if (!latestReleaseInfo?.hasUpdate) {
        return { ok: false, error: 'Você já está na versão mais recente.' };
    }
    if (!latestReleaseInfo?.asset?.downloadUrl) {
        return { ok: false, error: 'A versão nova não tem arquivo para Windows.' };
    }
    if (latestReleaseInfo.isGitRepo) {
        return {
            ok: false,
            error: 'Esta pasta é a de desenvolvimento e não se atualiza sozinha. Baixe a versão nova pelo GitHub.',
        };
    }
    const blocker = updateBlocker({ rootDir: ROOT, assetSize: latestReleaseInfo.asset.size || updateState.assetSize });
    if (blocker) {
        patchUpdateState({ status: 'error', error: blocker });
        return { ok: false, error: blocker };
    }
    updateBusy = true;
    patchUpdateState({ status: 'downloading', percent: 0, downloadedBytes: 0, error: null });
    try {
        const staged = await downloadAndStageUpdate({
            rootDir: ROOT,
            releaseInfo: latestReleaseInfo,
            waitPids: [process.pid],
            onProgress: (p) => {
                if (p.phase === 'downloading') {
                    patchUpdateState({
                        status: 'downloading',
                        percent: p.percent || 0,
                        downloadedBytes: p.downloadedBytes || 0,
                        totalBytes: p.totalBytes || updateState.assetSize || 0,
                    });
                } else if (p.phase === 'extracting') {
                    patchUpdateState({ status: 'extracting', percent: 100 });
                }
            },
        });
        patchUpdateState({ status: 'applying', percent: 100 });
        try {
            writeFileAtomic(UPDATE_MARKER_PATH, JSON.stringify({
                from: installedVersion,
                to: staged.version,
                toCommit: latestReleaseInfo?.latestCommit || '',
                at: Date.now(),
            }), 'utf8');
        } catch { /* sem marcador o update segue igual */ }
        // Espera o processo do instalador existir (fora da arvore do app) antes de fechar
        await launchApplyUpdateScript(staged.scriptPath);
        setTimeout(() => {
            isQuitting = true;
            app.quit();
        }, 450);
        return { ok: true, version: staged.version };
    } catch (err) {
        const msg = err?.message || String(err);
        patchUpdateState({ status: 'error', error: msg });
        notifyUpdateEvent(`fail-${Date.now()}`, 'Falha ao baixar a atualização', `${msg} Abra o Hub para tentar de novo.`);
        return { ok: false, error: msg };
    } finally {
        updateBusy = false;
    }
}

const sharedHuntGuide = createHeadlessHuntGuideEvaluator({ cwd: DATA_ROOT });
const sharedHuntHistory = createHuntHistoryStore({ filePath: join(DATA_ROOT, '.pokebot-hunt-history.json') });
const servers = new Map(); // account (1..4) -> { instance, port, attached: { onFrame, onDetach, bridgeId } | null }
const actionPopups = new Map(); // key -> BrowserWindow (voto ou caixinha +50 embutido leve)
let nextBridgeId = 1;
const pendingHuntQueries = new Map();
let nextHuntQueryId = 1;

function clearPendingHuntQueries(acc = null) {
    for (const [qid, entry] of pendingHuntQueries) {
        if (acc !== null && entry.acc !== acc) continue;
        pendingHuntQueries.delete(qid);
        entry.resolve(null);
    }
}

let cachedAppIcon = null;

function getAppIcon() {
    if (cachedAppIcon && !cachedAppIcon.isEmpty()) return cachedAppIcon;
    const icoCandidates = [
        join(ROOT, 'assets', 'nexo-pokebot.ico'),
        join(ROOT, 'dist', 'nexo-pokebot.ico'),
        join(ROOT, 'dist', 'pokebot.ico'),
    ];
    const pngPath = join(ROOT, 'assets', 'nexo-pokebot-icon.png');
    const ordered = process.platform === 'win32'
        ? [...icoCandidates, pngPath]
        : [pngPath, ...icoCandidates];
    for (const candidate of ordered) {
        if (!existsSync(candidate)) continue;
        const img = nativeImage.createFromPath(candidate);
        if (!img.isEmpty()) {
            cachedAppIcon = img;
            return cachedAppIcon;
        }
    }
    const fallbackIco = join(ROOT, 'dist', 'nexo-pokebot.ico');
    try {
        mkdirSync(dirname(fallbackIco), { recursive: true });
        writeFileSync(fallbackIco, loadAppIconBuffer());
        const fromFile = nativeImage.createFromPath(fallbackIco);
        cachedAppIcon = fromFile.isEmpty() ? null : fromFile;
        return cachedAppIcon;
    } catch {
        return null;
    }
}

// O Eco conecta pelo Node, que não lê o proxy do Windows. As contas caem juntas: uma consulta basta.
let proxyCheck = null;
function syncSystemProxy() {
    proxyCheck ||= session.defaultSession.resolveProxy('https://pokeidle.io/')
        .then((rule) => { applySystemProxy(rule); })
        .catch(() => {})
        .finally(() => { proxyCheck = null; });
    return proxyCheck;
}

// Uma leitura do código do jogo serve a todas as contas. O net.fetch segue o proxy do Windows.
const commandCatalog = createCommandCatalog({ fetch: (url, opts) => net.fetch(url, opts) });

const accountBootTimers = new Set();
let deferAccountBoot = false;

// EACCES: o Windows reserva faixas de porta (Hyper-V, WSL, Docker) e recusa quem tenta usar.
const isPortUnavailable = (err) => err?.code === 'EADDRINUSE' || err?.code === 'EACCES';

async function startAccountServer(account) {
    const basePort = 17889 + account;
    const isPrimary = account === 1;
    const cwd = isPrimary ? DATA_ROOT : resolve(DATA_ROOT, '.pokebot-accounts', String(account));
    const opts = {
        port: basePort,
        host: '127.0.0.1',
        cwd,
        useExistingBrowser: isPrimary,
        enableBrowserProfilePicker: true,
        useEmbeddedBrowser: true,
        isolatedAccount: !isPrimary,
        autoStart: false,
        autoLoginOnMissingSession: false,
        autoApplySupportReferral: true,
        headlessHuntGuide: sharedHuntGuide,
        huntHistoryStore: sharedHuntHistory,
        commandCatalog,
        onConnectionLost: () => { void syncSystemProxy(); },
    };

    let instance;
    try {
        instance = await startGuiServer(opts);
    } catch (err) {
        if (isPortUnavailable(err)) {
            instance = await startGuiServer({ ...opts, port: 0 });
        } else {
            throw err;
        }
    }

    // Inicia farm headless automaticamente apenas se a conta ja tiver sessao salva valida
    // (e o usuario nao a tiver pausado antes de fechar)
    const rawSess = instance.controller.getRawSession();
    if (!(typeof deferAccountBoot === 'boolean' && deferAccountBoot) && rawSess?.token && rawSess?.nick) {
        instance.controller.startOnBoot();
    }

    const entry = { account, instance, port: instance.port, attached: null };
    servers.set(account, entry);
    return entry;
}

const MOBILE_PREFS_PATH = join(DATA_ROOT, '.pokebot-mobile-prefs.json');
const STARTUP_PREFS_PATH = join(DATA_ROOT, '.pokebot-startup-prefs.json');
// Tema salvo pelo renderer (icons.js espelha o localStorage 'nexo.theme' aqui): as janelas abrem já com o fundo certo.
const UI_PREFS_PATH = join(DATA_ROOT, '.pokebot-ui-prefs.json');
let { theme: savedTheme, gameFps, ecoOnTray, unfocusedLite, gameGlow, closeAction } = readUiPrefs(UI_PREFS_PATH);
function setGameFps(fps) {
    gameFps = normalizeGameFps(fps);
    writeUiPrefs(UI_PREFS_PATH, { gameFps });
    webviewThrottleState.clear();
    syncWebviewThrottling();
    refreshTrayMenu();
    announcePerformancePrefs();
}
// Imagem do jogo: quadros sem foco e brilhos. Muda na hora nos jogos abertos.
function setGameLook(patch) {
    ({ unfocusedLite, gameGlow } = writeUiPrefs(UI_PREFS_PATH, patch));
    syncWebviewThrottling();
    announcePerformancePrefs();
}
function setEcoOnTray(on) {
    ecoOnTray = on === true;
    writeUiPrefs(UI_PREFS_PATH, { ecoOnTray });
    trayEco.refresh();
    refreshTrayMenu();
    announcePerformancePrefs();
}
// A mesma opção existe na bandeja e em Configurações: quem mudar por um lado atualiza o outro.
const performancePrefs = () => ({ gameFps, ecoOnTray, unfocusedLite, gameGlow, closeAction });
function announcePerformancePrefs() {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:performance-prefs', performancePrefs());
}
function setCloseAction(action) {
    closeAction = normalizeCloseAction(action);
    writeUiPrefs(UI_PREFS_PATH, { closeAction });
    refreshTrayMenu();
}
const windowBackground = () => themeBackground(savedTheme);
function setSavedTheme(theme) {
    const next = normalizeTheme(theme);
    if (next === savedTheme) return savedTheme;
    savedTheme = next;
    writeUiPrefs(UI_PREFS_PATH, { theme: next });
    for (const win of BrowserWindow.getAllWindows()) {
        try { if (!win.isDestroyed()) win.setBackgroundColor(windowBackground()); } catch { /* ignore */ }
    }
    return savedTheme;
}
// Janela criada com show:false: aparece quando o primeiro quadro está pronto (ou após 4 s, se a página demorar).
function showWhenReady(win) {
    let done = false;
    const show = () => {
        if (done || win.isDestroyed()) return;
        done = true;
        win.show();
    };
    win.once('ready-to-show', show);
    const timer = setTimeout(show, 4000);
    timer.unref?.();
    win.once('closed', () => clearTimeout(timer));
}
let mobileSyncServer = null;
let mobilePushNotifier = null;
const mobilePrefs = createMobilePrefs({ path: MOBILE_PREFS_PATH, onRecovered: warnStateRecovered });
let dailySummaryPrefs = null; // lida uma vez: o ciclo de avisos consulta a cada 2 s
const readDailySummaryPrefs = () => {
    if (!dailySummaryPrefs) {
        const saved = mobilePrefs.read();
        dailySummaryPrefs = { enabled: saved.dailySummary, time: saved.dailySummaryTime };
    }
    return dailySummaryPrefs;
};
const dailySummary = createDailySummary({
    path: join(DATA_ROOT, '.pokebot-daily-summary.json'),
    getPrefs: () => ({ ...readDailySummaryPrefs(), ready: Boolean(mobilePushNotifier) }),
    send: ({ title, message }) => void mobilePushNotifier?.notify({ account: 'todas', event: 'dailySummary', title, message, important: true }),
    onRecovered: warnStateRecovered,
});
const getDailySummaryState = () => ({ ...readDailySummaryPrefs(), today: dailySummary.nextIsToday() });
const remoteAccess = createRemoteAccess({
    dataRoot: DATA_ROOT,
    getServer: () => mobileSyncServer,
    prefs: mobilePrefs,
    log: (msg) => console.log(msg),
});
const mobileFirewall = createMobileFirewall({ exePath: process.execPath, log: (msg) => console.log('[firewall]', msg) });
const powerGuard = createPowerGuard({ getProcesses: () => app.getAppMetrics(), log: (msg) => console.log(msg) });

function getAutoStartPaths() {
    return {
        isPackaged: isBundledAsarApp(process.execPath),
        execPath: process.execPath,
        mainScriptPath: join(HERE, 'main.mjs'),
    };
}

function readAppLoginItemEnabled(startMinimized, isPackagedOverride = isBundledAsarApp(process.execPath)) {
    if (typeof app.getLoginItemSettings !== 'function') return false;
    try {
        const target = buildAutoStartLoginSettings({
            enabled: true,
            startMinimized,
            ...getAutoStartPaths(),
            isPackaged: isPackagedOverride,
        });
        const info = app.getLoginItemSettings({
            path: target.path,
            args: target.args,
        });
        return Boolean(info?.openAtLogin);
    } catch {
        return false;
    }
}

function clearAllAutoStartEntries(paths = getAutoStartPaths()) {
    const scriptCandidates = [paths.mainScriptPath, paths.mainScriptPath ? `"${paths.mainScriptPath}"` : ''].filter(Boolean);
    for (const packagedFlag of [false, true]) {
        for (const flagState of [false, true]) {
            for (const scriptCandidate of (packagedFlag ? [''] : scriptCandidates)) {
                try {
                    const clearSettings = buildAutoStartLoginSettings({
                        enabled: false,
                        startMinimized: flagState,
                        ...paths,
                        mainScriptPath: scriptCandidate,
                        isPackaged: packagedFlag,
                    });
                    if (!packagedFlag && /^".*"$/.test(scriptCandidate)) {
                        clearSettings.args = [scriptCandidate, ...clearSettings.args.slice(1)];
                    }
                    app.setLoginItemSettings(clearSettings);
                } catch {
                    // ignore
                }
            }
        }
    }
}

function getAutoStartState() {
    const prefs = readStartupPrefs(STARTUP_PREFS_PATH);
    const supported = process.platform === 'win32' || process.platform === 'darwin';
    if (!supported || typeof app.getLoginItemSettings !== 'function') {
        return {
            supported: false,
            enabled: false,
            startMinimized: Boolean(prefs.startMinimized),
        };
    }
    const normalOn = readAppLoginItemEnabled(false) || readAppLoginItemEnabled(false, true);
    const minOn = readAppLoginItemEnabled(true) || readAppLoginItemEnabled(true, true);
    const osEnabled = normalOn || minOn;
    const enabled = typeof prefs.autoStart === 'boolean' ? prefs.autoStart : osEnabled;
    const startMinimized = typeof prefs.autoStart === 'boolean'
        ? Boolean(prefs.startMinimized)
        : (minOn ? true : (normalOn ? false : Boolean(prefs.startMinimized)));
    return {
        supported: true,
        enabled,
        startMinimized,
    };
}

function applyAutoStartState({ enabled, startMinimized } = {}) {
    const current = getAutoStartState();
    const nextEnabled = typeof enabled === 'boolean' ? enabled : current.enabled;
    const nextMin = typeof startMinimized === 'boolean' ? startMinimized : current.startMinimized;
    writeStartupPrefs(STARTUP_PREFS_PATH, { autoStart: nextEnabled, startMinimized: nextMin });
    if (!current.supported || typeof app.setLoginItemSettings !== 'function') {
        return {
            ok: false,
            error: 'Inicialização automática suportada apenas no Windows e macOS.',
            ...getAutoStartState(),
        };
    }
    const paths = getAutoStartPaths();
    clearAllAutoStartEntries(paths);
    if (nextEnabled) {
        const enableSettings = buildAutoStartLoginSettings({
            enabled: true,
            startMinimized: nextMin,
            ...paths,
        });
        app.setLoginItemSettings(enableSettings);
    }
    return {
        ok: true,
        supported: true,
        enabled: nextEnabled,
        startMinimized: nextMin,
    };
}

function setKeepAwake(enabled, { persist = true } = {}) {
    const want = Boolean(enabled);
    if (want && awakeId === null) {
        awakeId = powerSaveBlocker.start('prevent-app-suspension');
    } else if (!want && awakeId !== null) {
        try { powerSaveBlocker.stop(awakeId); } catch { /* ignore */ }
        awakeId = null;
    }
    const active = awakeId !== null;
    if (persist) {
        writeStartupPrefs(STARTUP_PREFS_PATH, { keepAwake: active });
    }
    return active;
}

function restoreStartupRuntimePrefs() {
    const prefs = readStartupPrefs(STARTUP_PREFS_PATH);
    if (prefs.keepAwake) {
        setKeepAwake(true, { persist: false });
    }
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;
    const legacyMinOn = readAppLoginItemEnabled(true, true);
    const legacyNormalOn = readAppLoginItemEnabled(false, true);
    if (prefs.autoStart === true || (prefs.autoStart === null && (legacyMinOn || legacyNormalOn))) {
        const startMinimized = prefs.autoStart === null ? (legacyMinOn || prefs.startMinimized) : prefs.startMinimized;
        applyAutoStartState({ enabled: true, startMinimized });
    } else if (prefs.autoStart === false) {
        clearAllAutoStartEntries(getAutoStartPaths());
    }
}

function getControllersMap() {
    const m = new Map();
    for (const acc of ACCOUNT_IDS) {
        const ctrl = servers.get(acc)?.instance?.controller;
        if (ctrl) m.set(acc, ctrl);
    }
    return m;
}

function getMobileAccountsSummary() {
    const out = [];
    for (const acc of ACCOUNT_IDS) {
        const entry = servers.get(acc);
        const ctrl = entry?.instance?.controller;
        const rawSess = ctrl?.getRawSession?.() || null;
        const live = ctrl?.getLiveCredentials?.() || null;
        const snap = ctrl?.getSnapshot?.({ includeHunts: false, advisorLists: false, includeCatalogs: false, lite: true }) || null;
        const snapNick = snap?.trainer?.nick && snap.trainer.nick !== '-' ? snap.trainer.nick : null;
        out.push({
            account: acc,
            nick: rawSess?.nick || snapNick || `Conta ${acc}`,
            hasSession: Boolean(rawSess?.token && rawSess?.nick),
            hasTwitch: Boolean(live?.twitchToken),
            hasKick: Boolean(live?.kickToken),
            status: snap?.status || 'offline',
            embeddedOpen: Boolean(entry?.attached),
        });
    }
    return out;
}

async function releaseAccountsForMobileHandoff(accs = ACCOUNT_IDS, { pauseHeadless = false } = {}) {
    const list = (Array.isArray(accs) && accs.length ? accs : ACCOUNT_IDS).map(Number);
    let hadAttached = false;
    for (const acc of list) {
        const entry = servers.get(acc);
        if (!entry) continue;
        if (entry.attached) {
            hadAttached = true;
            const { onDetach } = entry.attached;
            entry.attached = null;
            try { onDetach(); } catch { /* ignore */ }
        }
        if (pauseHeadless) {
            try { await entry.instance?.controller?.pause?.(); } catch { /* ignore */ }
        }
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('hub:mobile-handoff-paused', { accounts: list });
    }
    if (hadAttached) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    }
    refreshTrayMenu();
}

async function startPcMobileSyncServer() {
    if (mobileSyncServer) return mobileSyncServer;
    const prefs = mobilePrefs.read();
    const pushTopic = prefs.pushTopic || createRemotePushTopic();
    const remoteKey = prefs.remoteKey || createRemoteKey();
    if (!prefs.pushTopic || !prefs.remoteKey) mobilePrefs.write({ pushTopic, remoteKey });
    const baseOpts = {
        getControllers: getControllersMap,
        role: 'pc',
        host: '0.0.0.0',
        port: 17899,
        dataRoot: DATA_ROOT,
        pushTopic,
        remoteKey,
        controlTopic: controlTopicFor(pushTopic),
        persistTokens: true,
        onCredentialsRotated: (next) => remoteAccess.rotateKey(next.remoteKey),
        onBeforeHandoffOut: (accs) => releaseAccountsForMobileHandoff(accs, { pauseHeadless: false }),
        log: (msg) => console.log('[mobile-sync]', msg),
    };
    try {
        mobileSyncServer = await createMobileSyncServer(baseOpts);
    } catch (err) {
        if (isPortUnavailable(err)) {
            mobileSyncServer = await createMobileSyncServer({ ...baseOpts, port: 0 });
        } else {
            throw err;
        }
    }
    mobilePushNotifier = createRemotePushNotifier({ topic: pushTopic });
    remoteAccess.resume();
    return mobileSyncServer;
}

async function stopPcMobileSyncServer() {
    mobilePushNotifier?.close();
    mobilePushNotifier = null;
    if (!mobileSyncServer) return;
    await remoteAccess.shutdown();
    if (!mobileSyncServer) return;
    const srv = mobileSyncServer;
    mobileSyncServer = null;
    await srv.close();
}

function getMobileSyncState() {
    if (mobileSyncServer) {
        const info = mobileSyncServer.getPairingInfo();
        const lanIps = Array.isArray(info.lanUrls)
            ? info.lanUrls.map((u) => {
                try { return new URL(u).hostname; } catch { return ''; }
            }).filter(Boolean)
            : [];
        return {
            running: true,
            host: mobileSyncServer.host || '0.0.0.0',
            lanIps,
            pairUrls: info.pairUrl ? [info.pairUrl] : [],
            clientsCount: 0,
            ...info,
            push: mobilePushNotifier?.getStatus() || null,
            remote: remoteAccess.getState(),
            firewall: mobileFirewall.getStatus(),
            dailySummary: getDailySummaryState(),
            accountsSummary: getMobileAccountsSummary(),
        };
    }
    return {
        running: false,
        port: 17899,
        host: '0.0.0.0',
        lanIps: [],
        lanUrl: '',
        lanUrls: [],
        localUrl: '',
        pairUrl: '',
        pin: '',
        pairCode: '',
        pairUrls: [],
        qrSvg: '',
        remotePairUrl: '',
        remoteQrSvg: '',
        clientsCount: 0,
        remote: remoteAccess.getState(),
        dailySummary: getDailySummaryState(),
        accountsSummary: getMobileAccountsSummary(),
    };
}

let loadedHuntExtDir = null;
async function loadHuntExtensionIntoPartitions(dir = null) {
    const extDir = dir || findHuntExtensionDir({ cwd: DATA_ROOT });
    if (!extDir || extDir === loadedHuntExtDir) return extDir;
    for (const acc of ACCOUNT_IDS) {
        const ses = session.fromPartition(`persist:conta${acc}`);
        const api = ses.extensions || ses;
        try {
            // Troca de versão: tira a antiga antes de carregar a nova (mesmo id).
            const old = (api.getAllExtensions?.() || []).find((e) => e?.path === loadedHuntExtDir || /\/hunt/i.test(e?.name || ''));
            if (old?.id && loadedHuntExtDir) api.removeExtension?.(old.id);
            await api.loadExtension?.(extDir, { allowFileAccess: false });
        } catch {
            // Extensao opcional; o avaliador /hunt headless no Node continua ativo mesmo sem carregar no webview
        }
    }
    loadedHuntExtDir = extDir;
    return extDir;
}

/** Baixa ou atualiza o /hunt da Chrome Web Store e carrega nas contas; repete uma vez por dia. */
async function syncHuntExtension({ force = false } = {}) {
    try {
        const res = await ensureHuntExtension({
            root: DATA_ROOT,
            fetchImpl: (url, opts) => net.fetch(url, opts),
            prodVersion: process.versions.chrome,
            force,
        });
        if (res.dir && res.dir !== loadedHuntExtDir) {
            await loadHuntExtensionIntoPartitions(res.dir);
            console.log(`[hunt] /hunt ${res.version} pronto em ${res.dir}`);
        } else if (res.error && !res.dir) {
            console.warn(`[hunt] não consegui baixar o /hunt: ${res.error}`);
        }
    } catch (err) {
        console.warn('[hunt] falha ao preparar o /hunt:', err?.message || err);
    }
}

// Memória como o Gerenciador de Tarefas mostra: o Electron não informa a do processo de vídeo sem a parte
// só reservada. Consulta o contador do Windows no máximo a cada 30 s, e só com o painel de desempenho aberto.
let privateWs = null;
let privateWsAt = 0;
function readPrivateWs() {
    if (process.platform !== 'win32' || Date.now() - privateWsAt < 30_000) return privateWs;
    privateWsAt = Date.now();
    const pids = app.getAppMetrics().map((m) => `IDProcess=${Number(m.pid)}`).join(' OR ');
    const script = `Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter '${pids}' | ForEach-Object { "$($_.IDProcess) $($_.WorkingSetPrivate)" }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000 }, (err, stdout) => {
        const rows = err ? [] : [...String(stdout).matchAll(/^(\d+) (\d+)\s*$/gm)];
        privateWs = rows.length ? new Map(rows.map((r) => [Number(r[1]), Number(r[2]) / 1048576])) : null;
    });
    return privateWs;
}

const perf = createPerfSampler({
    getPrivateWs: () => {
        try { return readPrivateWs(); } catch { return null; }
    },
    getMetrics: () => {
        try { return app.getAppMetrics(); } catch { return []; }
    },
    getHubPid: () => {
        try { return mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.getOSProcessId() : 0; } catch { return 0; }
    },
});

// Os snapshots das 4 contas são caros e três consumidores pedem em ritmos próprios (Hub 1,25 s,
// alertas 2 s, bandeja 5 s). Quem não precisa do dado do último instante passa `maxAgeMs` e
// reaproveita o que já foi montado; ações do usuário chamam sem argumento e recebem dado fresco.
const IDLE_ACCOUNT_SNAP_TTL_MS = 5_000;
const IDLE_SNAP_STATUSES = new Set(['offline', 'paused', 'standby']);
const accountSnapCache = new Map();
const snapshotDeltaCache = new WeakMap();
let snapshotsCache = null;
let snapshotsCacheAt = 0;
let snapshotsCacheScope = '';

function invalidateAccountSnapCache(acc = null) {
    snapshotsCache = null;
    snapshotsCacheAt = 0;
    snapshotsCacheScope = '';
    if (acc == null) {
        accountSnapCache.clear();
        return;
    }
    accountSnapCache.delete(Number(acc));
}

function getAllSnapshots(opts = {}) {
    const { maxAgeMs = 0, activeAccount = null, settingsAccount = null, liteOnly = false } = (opts && typeof opts === 'object') ? opts : {};
    const now = Date.now();
    const detailed = new Set([activeAccount, settingsAccount].map(Number).filter((acc) => ACCOUNT_IDS.includes(acc)));
    const scope = liteOnly ? 'lite' : detailed.size ? [...detailed].sort().join(',') : 'all';
    if (
        maxAgeMs > 0
        && snapshotsCache
        && now - snapshotsCacheAt < maxAgeMs
        && (liteOnly || snapshotsCacheScope === 'all' || snapshotsCacheScope === scope)
    ) {
        return snapshotsCache;
    }
    snapshotsCache = perf.measureSnapshots(() => buildAllSnapshots({ detailed, liteOnly, now }));
    snapshotsCacheAt = Date.now();
    snapshotsCacheScope = scope;
    return snapshotsCache;
}

function buildAllSnapshots({ detailed, liteOnly, now = Date.now() }) {
    const out = {};
    for (const acc of ACCOUNT_IDS) {
        const entry = servers.get(acc);
        if (!entry) continue;
        const isLite = liteOnly || (detailed.size > 0 && !detailed.has(acc));
        const cached = accountSnapCache.get(acc);
        if (
            cached
            && !entry.attached
            && (cached.lite === isLite || (isLite && !cached.lite))
            && (now - cached.at) < IDLE_ACCOUNT_SNAP_TTL_MS
            && IDLE_SNAP_STATUSES.has(cached.snap.status)
            && !cached.snap.loginInProgress
        ) {
            out[acc] = cached.snap;
            continue;
        }
        const snap = entry.instance.controller.getSnapshot({
            includeHunts: false,
            advisorLists: false,
            includeCatalogs: false,
            lite: isLite,
        });
        snap.account = acc;
        snap.port = entry.port;
        snap.embeddedActive = Boolean(entry.attached);
        out[acc] = snap;
        if (!entry.attached && IDLE_SNAP_STATUSES.has(snap.status) && !snap.loginInProgress) {
            accountSnapCache.set(acc, { snap, lite: isLite, at: now });
        } else {
            accountSnapCache.delete(acc);
        }
    }
    return out;
}

function showMainWindow(focusAccount = null) {
    if (isQuitting) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
        if (!recreatingMainWindow) {
            hubReleasedByEco = false;
            setHubEcoTotal(false);
            recreatingMainWindow = createMainWindow({ forceShow: true })
                .then(() => {
                    if (focusAccount && ACCOUNT_IDS.includes(focusAccount) && mainWindow && !mainWindow.isDestroyed()) {
                        mainWindow.webContents.send('hub:focus-account', focusAccount);
                    }
                })
                .catch((err) => console.error('[Nexo PokeBot] Falha ao recriar janela principal:', err))
                .finally(() => { recreatingMainWindow = null; });
        }
        return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (focusAccount && ACCOUNT_IDS.includes(focusAccount)) {
        mainWindow.webContents.send('hub:focus-account', focusAccount);
    }
}

function statusShortLabel(snap) {
    if (!snap) return 'Offline';
    if (snap.embeddedActive && snap.status === 'bridge') return 'Jogo aberto';
    if (snap.status === 'bridge') return 'Acoplado';
    if (snap.status === 'connected') return 'Farmando';
    if (snap.status === 'paused') return 'Pausado';
    if (snap.status === 'standby') return 'Standby';
    if (snap.status === 'connecting') return 'Conectando';
    if (snap.status === 'error') return 'Erro';
    return 'Offline';
}

function fmtTrayNum(n) {
    const v = Number(n || 0);
    const a = Math.abs(v);
    if (a >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',')} mi`;
    if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace('.', ',')} mil`;
    return String(Math.round(v));
}

let lastTrayRefreshAt = 0;

function refreshTrayMenu(snapsArg = null) {
    if (!tray || tray.isDestroyed()) return;
    lastTrayRefreshAt = Date.now();
    const snaps = snapsArg || getAllSnapshots({ maxAgeMs: 4_000, liteOnly: true });
    const sigParts = [];
    const tooltipParts = [];
    const accountItems = [];

    for (const acc of ACCOUNT_IDS) {
        const s = snaps[acc];
        const nick = s?.trainer?.nick && s.trainer.nick !== '-'
            ? s.trainer.nick
            : (s?.session?.nick || `Conta ${acc}`);
        const st = statusShortLabel(s);
        const hunt = s?.trainer?.huntName && s.trainer.huntName !== '-' ? ` · ${s.trainer.huntName}` : '';
        const running = s?.status === 'connected' || s?.status === 'bridge';
        const rates = running
            ? `   ${fmtTrayNum(s?.stats?.xpPerHour)} XP/h · ${Number(s?.stats?.netGoldPerHour || 0) >= 0 ? '+' : ''}${fmtTrayNum(s?.stats?.netGoldPerHour)} gold/h · ${Number(s?.stats?.shiniesCaptured || 0)} shiny`
            : '';
        sigParts.push(`${acc}:${nick}:${st}:${hunt}:${rates}`);
        if (running) {
            tooltipParts.push(`${nick} (${st})`);
        }
        accountItems.push({
            label: `Conta ${acc} · ${nick} [${st}]${hunt}`,
            click: () => showMainWindow(acc),
        });
        if (rates) accountItems.push({ label: rates, enabled: false });
    }

    const updSig = `${updateState.status}:${updateState.latestVersion}:${updateState.hasUpdate}:${miniHudWindow ? 1 : 0}:${gameFps}:${ecoOnTray ? 1 : 0}:${closeAction}`;
    const sig = `${sigParts.join('|')}||${updSig}`;
    if (sig === lastTraySignature) return;
    lastTraySignature = sig;

    const tooltip = tooltipParts.length > 0
        ? `Nexo PokeBot: ${tooltipParts.join(' | ')}`
        : 'Nexo PokeBot (4 contas)';
    tray.setToolTip(tooltip.slice(0, 125));

    const updateTrayItem = updateState.hasUpdate
        ? {
            label: `Atualizar para v${updateState.latestVersion}`,
            click: () => {
                showMainWindow();
                if (!updateState.isGitRepo) void runUpdateInstall();
            },
        }
        : {
            label: `Verificar atualizações (v${installedVersion})`,
            click: () => {
                showMainWindow();
                void runManualUpdateCheck();
            },
        };

    const menu = Menu.buildFromTemplate([
        { label: 'Abrir Nexo PokeBot', click: () => showMainWindow() },
        updateTrayItem,
        { type: 'separator' },
        ...accountItems,
        { type: 'separator' },
        {
            label: 'Mini-HUD sempre visível',
            type: 'checkbox',
            checked: Boolean(miniHudWindow),
            click: () => toggleMiniHud(),
        },
        {
            label: 'Jogo a 30 quadros por segundo (mais leve)',
            type: 'checkbox',
            checked: gameFps === 30,
            click: () => setGameFps(gameFps === 30 ? 60 : 30),
        },
        {
            label: 'Entrar no Modo Eco após 1 min na bandeja',
            type: 'checkbox',
            checked: ecoOnTray,
            click: () => setEcoOnTray(!ecoOnTray),
        },
        {
            label: 'Ao fechar com conta farmando',
            submenu: [['ask', 'Perguntar'], ['tray', 'Continuar na bandeja'], ['quit', 'Encerrar o app']].map(([action, label]) => ({
                label,
                type: 'radio',
                checked: closeAction === action,
                click: () => setCloseAction(action),
            })),
        },
        {
            label: 'Passar todas para o Modo Eco',
            click: () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('hub:eco-all-headless');
                }
            },
        },
        {
            label: 'Iniciar contas conectadas no Modo Eco',
            click: () => {
                for (const acc of ACCOUNT_IDS) {
                    const entry = servers.get(acc);
                    if (!entry || entry.attached) continue;
                    // start() refaz a conexão: em quem já farma, derrubaria a conta e o lance de leilão
                    if (isFarmingStatus(accountStatus(acc))) continue;
                    if (entry.instance.controller.usesGameAutomations()) continue; // só roda com o jogo aberto
                    if (entry.instance.controller.getRawSession()) {
                        entry.instance.controller.start();
                    }
                }
            },
        },
        {
            label: 'Pausar todas',
            click: () => {
                for (const acc of ACCOUNT_IDS) {
                    servers.get(acc)?.instance?.controller?.pause({ byUser: true });
                }
            },
        },
        { type: 'separator' },
        {
            label: 'Sair do Nexo PokeBot',
            click: () => void closeFlow.request('tray'),
        },
    ]);
    tray.setContextMenu(menu);
}

let trayTimer = null;

function setupTray() {
    const icon = getAppIcon();
    if (!icon) return;
    try {
        tray = new Tray(icon);
        tray.on('click', () => {
            // Sem janela (liberada pelo Modo Eco), showMainWindow recria o Hub
            if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide();
            else showMainWindow();
        });
        tray.on('double-click', () => showMainWindow());
        refreshTrayMenu();
        if (trayTimer) clearInterval(trayTimer);
        trayTimer = setInterval(() => {
            if (Date.now() - lastTrayRefreshAt >= 10_000) refreshTrayMenu();
        }, 15_000);
        trayTimer.unref?.();
    } catch {
        tray = null;
    }
}

const webviewContentsByAcc = new Map();
const webviewAccByWcId = new Map();
const webviewThrottleState = new Map();
let visibleWebviewAccounts = new Set();
let hubWindowVisible = true;
let hubFocused = true;
let hubBlurTimer = null;
function setHubFocused(on) {
    if (hubBlurTimer) clearTimeout(hubBlurTimer);
    hubBlurTimer = null;
    if (on) {
        hubFocused = true;
        syncWebviewThrottling();
        return;
    }
    // Troca rápida de janela não mexe no ritmo do jogo
    hubBlurTimer = setTimeout(() => {
        hubBlurTimer = null;
        hubFocused = false;
        syncWebviewThrottling();
    }, 2_000);
    hubBlurTimer.unref?.();
}
// Eco total: o Hub ficou sem nenhum jogo embutido pelo Modo Eco. Corta o que só serve para a tela
// (janelas de live, mini-HUD, janelas destacadas). Sai ao abrir um jogo.
let hubEcoTotal = false;
let recreatingMainWindow = null;
function setHubEcoTotal(on) {
    if (on === hubEcoTotal) return;
    hubEcoTotal = on;
    if (on) {
        process.env.NEXO_ECO = '1';
        for (const job of liveWatchJobs.values()) {
            try { if (job.win && !job.win.isDestroyed()) job.win.destroy(); } catch { /* ignore */ }
        }
        // No eco automático da bandeja, o mini-HUD e as janelas destacadas são o que o usuário está vendo
        if (!trayEco.isActive()) closeExtraWindows();
        if (mainWindow && !mainWindow.isDestroyed()) {
            void mainWindow.webContents.session.clearCache().catch(() => {});
            void mainWindow.webContents.session.clearCodeCaches?.({}).catch(() => {});
        }
    } else {
        delete process.env.NEXO_ECO;
    }
    try { refreshTrayMenu(); } catch { /* ignore */ }
}

// Modo Eco automático na bandeja (opcional): fecha os jogos e reabre ao voltar.
function accountLiteSnapshot(acc) {
    return servers.get(acc)?.instance?.controller?.getSnapshot?.({
        lite: true, includeHunts: false, advisorLists: false, includeCatalogs: false,
    });
}
const accountStatus = (acc) => accountLiteSnapshot(acc)?.status;
const isPausedAccount = (acc) => accountStatus(acc) === 'paused';
const trayEco = createTrayEco({
    delayMs: Math.max(1_000, Number(process.env.NEXO_TRAY_ECO_MS) || TRAY_ECO_DELAY_MS),
    isEnabled: () => ecoOnTray && !isQuitting,
    hasGames: () => ACCOUNT_IDS.some((acc) => servers.get(acc)?.attached),
    farmingGames: () => ACCOUNT_IDS.filter((acc) => servers.get(acc)?.attached && !isPausedAccount(acc)),
    canReopen: (acc) => Boolean(servers.get(acc)) && !servers.get(acc).attached && !isPausedAccount(acc),
    enter: () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:eco-all-headless', { fromTray: true });
    },
});

// Fechar com conta farmando: pergunta antes de parar o farm. Atualização, desligamento do Windows e
// app.quit() não passam por aqui (ou chegam com `ending`) e saem direto.
const hasTrayIcon = () => Boolean(tray) && !tray.isDestroyed();
const SESSION_QUERY_GRACE_MS = 60_000;
let sessionQueryAt = 0; // o Windows perguntou se pode desligar; outro programa ainda pode cancelar
const closeFlow = createCloseFlow({
    getState: () => ({
        farming: ACCOUNT_IDS.filter((acc) => {
            try { return isFarmingAccount(accountLiteSnapshot(acc)); } catch { return false; }
        }).length,
        hasTray: hasTrayIcon(),
        closeAction,
        ending: isQuitting || updateState.status === 'applying' || Date.now() - sessionQueryAt < SESSION_QUERY_GRACE_MS,
    }),
    ask: (options) => {
        // Dona escondida ou minimizada esconderia a pergunta junto
        const owner = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized() ? mainWindow : null;
        return owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options);
    },
    remember: setCloseAction,
    keepFarming: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (hasTrayIcon()) mainWindow.hide(); // mesmo caminho do minimizar: freio do jogo, eco e liberação do Hub
        else mainWindow.minimize();
        scheduleEcoHubRelease(); // já escondida, hide() não avisa, e a liberação espera a pergunta fechar
    },
    quit: () => {
        isQuitting = true;
        // Some na hora; a saída não depende do renderer, que pode estar travado
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
        app.quit();
    },
});

// Eco de RAM: sem jogo embutido e com o Hub escondido na bandeja, a janela do Hub (o renderer, cerca
// de 200 MB) é liberada depois de um tempo. Os motores seguem no processo principal; o ícone da bandeja
// recria a janela (showMainWindow) e os alertas sonoros tocam pelo player sem janela.
const ECO_RELEASE_HUB_MS = Math.max(5_000, Number(process.env.NEXO_ECO_RELEASE_MS) || 90_000);
let ecoReleaseTimer = null;
let hubReleasedByEco = false;
function hasEmbeddedGame() {
    for (const wc of webviewContentsByAcc.values()) if (wc && !wc.isDestroyed()) return true;
    return false;
}
function canReleaseHub() {
    if (closeFlow.isAsking()) return false; // a pergunta pertence à janela
    if (popoutWindows.size || (miniHudWindow && !miniHudWindow.isDestroyed())) return false;
    return Boolean(tray) && !isQuitting && !hasEmbeddedGame()
        && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible();
}
function scheduleEcoHubRelease() {
    if (ecoReleaseTimer) { clearTimeout(ecoReleaseTimer); ecoReleaseTimer = null; }
    if (!canReleaseHub()) return;
    ecoReleaseTimer = setTimeout(() => {
        ecoReleaseTimer = null;
        if (!canReleaseHub()) return;
        setHubEcoTotal(true); // fecha as janelas de live (cada uma custa 200-300 MB) e limpa caches
        const win = mainWindow;
        hubReleasedByEco = true;
        mainWindow = null;
        try { win.destroy(); } catch { /* ignore */ }
        console.log('[eco] Hub na bandeja sem jogo embutido: janela liberada para poupar memória.');
        try { refreshTrayMenu(); } catch { /* ignore */ }
    }, ECO_RELEASE_HUB_MS);
    ecoReleaseTimer.unref?.();
}
const playDetachedSound = createDetachedSoundPlayer({ spawnImpl: spawnChild });

function syncWebviewThrottling() {
    for (const [acc, wc] of webviewContentsByAcc) {
        if (!wc || wc.isDestroyed()) continue;
        const hidden = !hubWindowVisible || !visibleWebviewAccounts.has(acc);
        const fps = unfocusedLite && !hubFocused ? Math.min(gameFps, 30) : gameFps;
        const sig = `${hidden}:${fps}:${gameGlow}`;
        if (webviewThrottleState.get(acc) === sig) continue;
        webviewThrottleState.set(acc, sig);
        // Limite no preload do jogo: webContents.setFrameRate só vale para janela offscreen
        try { wc.send('pb-direct-throttle', { hidden, fps, glow: gameGlow }); } catch { /* ignore */ }
    }
}

// Hosts que o webview da conta pode abrir no lugar: o jogo e os fluxos de login OAuth.
const WEBVIEW_NAV_HOSTS = /(?:^|\.)(?:pokeidle\.io|google\.com|youtube\.com|gstatic\.com|googleusercontent\.com|discord\.com|discordapp\.com)$/i;
function isAllowedWebviewNavigation(url) {
    try {
        const parsed = new URL(url);
        if (parsed.protocol === 'about:') return true;
        return parsed.protocol === 'https:' && WEBVIEW_NAV_HOSTS.test(parsed.hostname);
    } catch {
        return false;
    }
}

// Permissões do navegador: só tela cheia e escrita no clipboard. O Electron concede tudo por padrão
// (câmera, microfone, geolocalização) para qualquer página carregada nas sessões das contas.
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write', 'media-key-system', 'notifications']);
function lockSessionPermissions(ses) {
    try {
        ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
        ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
    } catch { /* sessão sem suporte */ }
}

function registerWebviewSecurity() {
    const preloadPath = join(HERE, 'webview-preload.cjs');
    // session.* só existe depois do ready (antes disso o getter lança e derruba o boot, bug da 1.0.36).
    // Este whenReady é registrado antes do boot principal, então roda antes de qualquer janela abrir.
    app.whenReady().then(() => {
        lockSessionPermissions(session.defaultSession);
        for (const acc of ACCOUNT_IDS) lockSessionPermissions(session.fromPartition(`persist:conta${acc}`));
    }).catch((err) => console.error('[security] permissões das sessões:', err?.message || err));

    // Tela ou placa de vídeo que cai fica registrada: sem isso só sobra uma tela em branco para investigar.
    app.on('child-process-gone', (_event, d) => {
        if (d.reason !== 'clean-exit' && d.reason !== 'killed') crashRecorder.record('child-process-gone', new Error(`${d.type} ${d.reason} (${d.exitCode})`));
    });
    app.on('web-contents-created', (_event, contents) => {
        contents.on('render-process-gone', (_e, d) => {
            if (d.reason !== 'clean-exit' && d.reason !== 'killed') crashRecorder.record('render-process-gone', new Error(`${contents.getType()} ${d.reason} (${d.exitCode})`));
        });
        contents.on('will-attach-webview', (ev, webPreferences, params) => {
            const partition = String(params.partition || '');
            if (!/^persist:conta[1-4]$/.test(partition)) {
                ev.preventDefault();
                return;
            }
            const src = String(params.src || '');
            let allowedSrc = src === 'about:blank' || src === '';
            if (!allowedSrc) {
                try {
                    allowedSrc = new URL(src).origin === GAME_ORIGIN;
                } catch {
                    allowedSrc = false;
                }
            }
            if (!allowedSrc) {
                ev.preventDefault();
                return;
            }
            delete webPreferences.enableBlinkFeatures;
            Object.assign(webPreferences, {
                nodeIntegration: false,
                nodeIntegrationInSubFrames: false,
                nodeIntegrationInWorker: false,
                contextIsolation: true,
                sandbox: false,
                webSecurity: true,
                webviewTag: false,
                backgroundThrottling: false,
                autoplayPolicy: 'no-user-gesture-required',
                preload: preloadPath,
            });
        });

        if (contents.getType() !== 'webview') {
            const foldUrl = (u) => (process.platform === 'win32' ? String(u || '').toLowerCase() : String(u || ''));
            const hubDirPrefix = foldUrl(pathToFileURL(HERE).href.replace(/\/?$/, '/'));
            // Telas do Hub (file://, com o preload inteiro) nunca navegam para fora nem abrem janela:
            // um link ou arquivo arrastado de fora levava a página remota para dentro do contexto do preload.
            contents.on('will-navigate', (ev, url) => {
                const cur = String(contents.getURL() || '');
                if (cur.startsWith('file:') && !foldUrl(url).startsWith(hubDirPrefix)) ev.preventDefault();
            });
            contents.setWindowOpenHandler(({ url }) => {
                if (String(contents.getURL() || '').startsWith('file:')) {
                    try {
                        const parsed = new URL(url);
                        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') shell.openExternal(parsed.toString()).catch(() => {});
                    } catch { /* URL inválida */ }
                    return { action: 'deny' };
                }
                return { action: 'allow' };
            });
            return;
        }
        // Webview da conta: fica no jogo e nos fluxos de login (Google/Discord). Fora disso a página não navega
        // ali dentro (com sandbox off e o preload): abre no navegador externo.
        contents.on('will-navigate', (ev, url) => {
            if (!isAllowedWebviewNavigation(url)) {
                ev.preventDefault();
                try {
                    const parsed = new URL(url);
                    if (parsed.protocol === 'https:') shell.openExternal(parsed.toString()).catch(() => {});
                } catch { /* ignora */ }
            }
        });
        contents.on('will-redirect', (ev, url) => {
            if (!isAllowedWebviewNavigation(url)) {
                ev.preventDefault();
                try {
                    const parsed = new URL(url);
                    if (parsed.protocol === 'https:') shell.openExternal(parsed.toString()).catch(() => {});
                } catch { /* ignora */ }
            }
        });
        let ownerAcc = 0;
        for (const acc of ACCOUNT_IDS) {
            if (contents.session === session.fromPartition(`persist:conta${acc}`)) {
                ownerAcc = acc;
                break;
            }
        }
        if (ownerAcc) {
            webviewContentsByAcc.set(ownerAcc, contents);
            webviewAccByWcId.set(contents.id, ownerAcc);
            webviewThrottleState.delete(ownerAcc);
            syncWebviewThrottling();
            contents.on('dom-ready', () => {
                webviewThrottleState.delete(ownerAcc);
                syncWebviewThrottling();
            });
            contents.once('destroyed', () => {
                if (webviewContentsByAcc.get(ownerAcc) === contents) webviewContentsByAcc.delete(ownerAcc);
                scheduleEcoHubRelease();
                webviewAccByWcId.delete(contents.id);
                webviewThrottleState.delete(ownerAcc);
            });
        }
        try { contents.setAudioMuted(true); } catch { /* ignore */ }

        contents.setWindowOpenHandler(({ url }) => {
            try {
                const parsed = new URL(url);
                // Permite popups de autenticacao OAuth (Google/Discord) dentro do proprio fluxo ou abre links externos no perfil da conta
                if (parsed.protocol === 'https:' && /^(?:accounts\.google\.com|discord\.com|pokeidle\.io)$/i.test(parsed.hostname)) {
                    // Popup de login não herda o preload nem o sandbox desligado do webview
                    return {
                        action: 'allow',
                        overrideBrowserWindowOptions: {
                            webPreferences: { preload: undefined, sandbox: true, contextIsolation: true, nodeIntegration: false },
                        },
                    };
                }
                if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                    const isLiveHost = /(?:^|\.)(?:twitch\.tv|kick\.com)$/i.test(parsed.hostname);
                    let ownerAccount = 1;
                    for (const acc of ACCOUNT_IDS) {
                        if (contents.session === session.fromPartition(`persist:conta${acc}`)) {
                            ownerAccount = acc;
                            break;
                        }
                    }
                    const ctrl = servers.get(ownerAccount)?.instance?.controller;
                    if (ctrl?.openExternalUrl) {
                        ctrl.openExternalUrl(parsed.toString(), { forLives: isLiveHost })
                            .then((opened) => {
                                if (!opened) shell.openExternal(parsed.toString()).catch(() => {});
                            })
                            .catch(() => shell.openExternal(parsed.toString()).catch(() => {}));
                    } else {
                        shell.openExternal(url).catch(() => {});
                    }
                }
            } catch {
                // ignora URL invalida
            }
            return { action: 'deny' };
        });
    });
}

function cleanBrowserUserAgent(rawUa) {
    return String(rawUa || '').replace(/\s*Electron\/[^\s]+/gi, '').trim();
}

async function seedTwitchCookiesInPartition(acc, creds) {
    if (!creds?.twitchToken) return;
    const ses = session.fromPartition(`persist:conta${acc}`);
    const exp = Math.floor(Date.now() / 1000) + 180 * 86400;
    try {
        const existing = await ses.cookies.get({ domain: 'twitch.tv', name: 'auth-token' });
        if (!existing.some((c) => c.value === creds.twitchToken)) {
            await ses.cookies.set({
                url: 'https://www.twitch.tv',
                domain: '.twitch.tv',
                path: '/',
                name: 'auth-token',
                value: creds.twitchToken,
                secure: true,
                httpOnly: false,
                sameSite: 'no_restriction',
                expirationDate: exp,
            });
        }
        if (creds.twitchDeviceId) {
            const existingDev = await ses.cookies.get({ domain: 'twitch.tv', name: 'unique_id' });
            if (!existingDev.some((c) => c.value === creds.twitchDeviceId)) {
                await ses.cookies.set({
                    url: 'https://www.twitch.tv',
                    domain: '.twitch.tv',
                    path: '/',
                    name: 'unique_id',
                    value: creds.twitchDeviceId,
                    secure: true,
                    httpOnly: false,
                    sameSite: 'no_restriction',
                    expirationDate: exp,
                });
            }
        }
    } catch {
        // segue mesmo se o cookie ja existir em outro formato
    }
}

async function seedKickCookiesInPartition(acc, creds) {
    if (!creds?.kickToken) return;
    const ses = session.fromPartition(`persist:conta${acc}`);
    const exp = Math.floor(Date.now() / 1000) + 180 * 86400;
    const raw = String(creds.kickToken).trim();
    let decoded = raw;
    if (raw.includes('%')) {
        try { decoded = decodeURIComponent(raw); } catch { decoded = raw; }
    }
    const encoded = encodeURIComponent(decoded);
    try {
        const existing = await ses.cookies.get({ domain: 'kick.com', name: 'session_token' });
        if (!existing.some((c) => c.value === decoded || c.value === encoded)) {
            await ses.cookies.set({
                url: 'https://kick.com',
                domain: '.kick.com',
                path: '/',
                name: 'session_token',
                value: encoded,
                secure: true,
                httpOnly: false,
                sameSite: 'lax',
                expirationDate: exp,
            });
        }
    } catch {
        // segue mesmo se o cookie ja existir em outro formato
    }
}

function createCompactActionPopup({ key, account, title, width, height, url, allowedPopupHosts = [], onClosed = null }) {
    const existing = actionPopups.get(key);
    if (existing && !existing.isDestroyed()) {
        if (existing.isMinimized()) existing.restore();
        existing.show();
        existing.focus();
        return existing;
    }

    const icon = getAppIcon();
    const popup = new BrowserWindow({
        width,
        height,
        minWidth: 360,
        minHeight: 460,
        parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
        autoHideMenuBar: true,
        backgroundColor: '#0e0e10',
        title,
        ...(icon ? { icon } : {}),
        webPreferences: {
            partition: `persist:conta${account}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    const cleanUa = cleanBrowserUserAgent(popup.webContents.getUserAgent());
    if (cleanUa) popup.webContents.setUserAgent(cleanUa);

    popup.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
        try {
            const parsed = new URL(nextUrl);
            if (allowedPopupHosts.some((re) => re.test(parsed.hostname))) {
                return {
                    action: 'allow',
                    overrideBrowserWindowOptions: {
                        autoHideMenuBar: true,
                        width: 520,
                        height: 680,
                        ...(icon ? { icon } : {}),
                        webPreferences: {
                            partition: `persist:conta${account}`,
                            contextIsolation: true,
                            nodeIntegration: false,
                            sandbox: true,
                        },
                    },
                };
            }
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                shell.openExternal(parsed.toString()).catch(() => {});
            }
        } catch {
            // ignora URL invalida
        }
        return { action: 'deny' };
    });

    actionPopups.set(key, popup);
    popup.on('closed', () => {
        if (actionPopups.get(key) === popup) actionPopups.delete(key);
        if (typeof onClosed === 'function') onClosed();
    });
    void popup.loadURL(url, cleanUa ? { userAgent: cleanUa } : undefined)
        .catch((err) => console.warn('[window] load failed:', err?.message || err));
    return popup;
}

async function openEmbeddedVotePopup(acc) {
    const entry = servers.get(acc);
    if (!entry) return false;
    const { controller } = entry.instance;
    let snap = controller.getSnapshot({ includeHunts: false, advisorLists: false });
    if (!snap?.vote?.url) {
        await controller.refreshVoteStatus({ force: true });
        snap = controller.getSnapshot({ includeHunts: false, advisorLists: false });
    }
    const targetUrl = snap?.vote?.url;
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return false;
    const nick = snap?.trainer?.nick && snap.trainer.nick !== '-'
        ? snap.trainer.nick
        : (snap?.session?.nick || `Conta ${acc}`);

    createCompactActionPopup({
        key: `vote:${acc}`,
        account: acc,
        title: `Vote & Ganhe · Conta ${acc} (${nick})`,
        width: 560,
        height: 740,
        url: targetUrl,
        allowedPopupHosts: [/(?:^|\.)(?:idlehub\.io|google\.com|gstatic\.com|pokeidle\.io)$/i],
        onClosed: () => {
            void controller.refreshVoteStatus({ force: true });
        },
    });
    return true;
}

async function openEmbeddedTwitchChestPopup(acc, rawChannel) {
    const entry = servers.get(acc);
    if (!entry) return false;
    const channel = String(rawChannel || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(channel)) return false;
    const { controller } = entry.instance;
    const creds = controller.getLiveCredentials?.() || {};
    await seedTwitchCookiesInPartition(acc, creds);

    createCompactActionPopup({
        key: `chest:${acc}:${channel}`,
        account: acc,
        title: `Caixinha +50 · ${channel} (Conta ${acc})`,
        width: 400,
        height: 580,
        url: `https://www.twitch.tv/popout/${encodeURIComponent(channel)}/chat`,
        allowedPopupHosts: [/(?:^|\.)twitch\.tv$/i],
        onClosed: () => {
            controller.triggerAction('run-lives');
        },
    });
    return true;
}

async function openEmbeddedKickFollowPopup(acc, rawChannel) {
    const entry = servers.get(acc);
    if (!entry) return false;
    const channel = String(rawChannel || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,64}$/.test(channel)) return false;
    const { controller } = entry.instance;
    const creds = controller.getLiveCredentials?.() || {};
    await seedKickCookiesInPartition(acc, creds);

    createCompactActionPopup({
        key: `kick-follow:${acc}:${channel}`,
        account: acc,
        title: `Seguir na Kick · ${channel} (Conta ${acc})`,
        width: 520,
        height: 720,
        url: `https://kick.com/${encodeURIComponent(channel)}`,
        allowedPopupHosts: [/(?:^|\.)(?:kick\.com|google\.com|gstatic\.com|apple\.com|cloudflare\.com)$/i],
        onClosed: () => {
            void controller.recheckKickFollow?.(channel);
        },
    });
    return true;
}

// Resgate da caixinha +50 sem o usuario ver o chat: a API GQL barra o claim com
// IntegrityCheckFailed, entao o clique acontece dentro do proprio chat popout da
// Twitch (que gera o token de integridade sozinho), numa janela invisivel e
// sem foco na particao da conta.
const CHEST_PROBE_JS = `(() => {
    const re = /claim bonus|resgatar b[oô]nus|obter b[oô]nus|reivindicar b[oô]nus/i;
    const icon = document.querySelector('.claimable-bonus__icon');
    let btn = icon ? icon.closest('button') : null;
    if (!btn) {
        btn = Array.from(document.querySelectorAll('button[aria-label]'))
            .find((b) => re.test(b.getAttribute('aria-label') || '')) || null;
    }
    const points = Boolean(document.querySelector('[data-test-selector="community-points-summary"]'));
    if (!btn) return { state: 'waiting', points };
    btn.scrollIntoView({ block: 'center', inline: 'center' });
    const r = btn.getBoundingClientRect();
    return { state: 'claimable', points, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`;

const CHEST_JS_CLICK = `(() => {
    const re = /claim bonus|resgatar b[oô]nus|obter b[oô]nus|reivindicar b[oô]nus/i;
    const icon = document.querySelector('.claimable-bonus__icon');
    const btn = (icon && icon.closest('button')) ||
        Array.from(document.querySelectorAll('button[aria-label]')).find((b) => re.test(b.getAttribute('aria-label') || ''));
    if (!btn) return false;
    btn.click();
    return true;
})()`;

const chestClaimsInFlight = new Map(); // `${acc}:${channel}` -> Promise

const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

async function runHiddenTwitchChestClaim(acc, channel) {
    const win = new BrowserWindow({
        width: 420,
        height: 640,
        show: false,
        frame: false,
        focusable: false,
        skipTaskbar: true,
        opacity: 0,
        backgroundColor: '#0e0e10',
        webPreferences: {
            partition: `persist:conta${acc}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
        },
    });
    try { win.webContents.setFrameRate?.(5); } catch { /* ignore */ }
    const probe = async () => {
        if (win.isDestroyed()) return { state: 'closed' };
        try {
            return await win.webContents.executeJavaScript(CHEST_PROBE_JS, true);
        } catch {
            return { state: 'waiting', points: false };
        }
    };
    try {
        win.setIgnoreMouseEvents(true);
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        const cleanUa = cleanBrowserUserAgent(win.webContents.getUserAgent());
        if (cleanUa) win.webContents.setUserAgent(cleanUa);
        // Janela "visivel" para o Chromium (opacidade 0, sem foco, ignora mouse)
        // para o chat nao ficar congelado como aba em segundo plano.
        win.once('ready-to-show', () => {
            if (!win.isDestroyed()) win.showInactive();
        });
        await win.loadURL(
            `https://www.twitch.tv/popout/${encodeURIComponent(channel)}/chat`,
            cleanUa ? { userAgent: cleanUa } : undefined
        ).catch(() => {});

        const deadline = Date.now() + 25_000;
        let pointsSince = 0;
        let found = null;
        while (Date.now() < deadline) {
            const st = await probe();
            if (st?.state === 'closed') return { ok: false, reason: 'closed' };
            if (st?.state === 'claimable') {
                found = st;
                break;
            }
            if (st?.points && !pointsSince) pointsSince = Date.now();
            // Pontos do canal carregaram e a caixinha nao apareceu: ja foi resgatada ou expirou
            if (pointsSince && Date.now() - pointsSince > 8_000) {
                return { ok: false, reason: 'no-chest' };
            }
            await waitMs(750);
        }
        if (!found) return { ok: false, reason: pointsSince ? 'no-chest' : 'not-loaded' };

        // 1) clique "real" injetado no renderer; 2) se nao sumir, clique via DOM
        for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
            if (win.isDestroyed()) return { ok: false, reason: 'closed' };
            win.webContents.sendInputEvent({ type, x: found.x, y: found.y, button: 'left', clickCount: 1 });
        }
        for (let attempt = 0; attempt < 2; attempt++) {
            for (let i = 0; i < 8; i++) {
                await waitMs(500);
                const st = await probe();
                if (st?.state !== 'claimable') return { ok: true };
            }
            if (attempt === 0) {
                await win.webContents.executeJavaScript(CHEST_JS_CLICK, true).catch(() => false);
            }
        }
        return { ok: false, reason: 'click-ignored' };
    } finally {
        if (!win.isDestroyed()) win.destroy();
    }
}

async function claimTwitchChestFromHud(acc, rawChannel, { fallbackPopup = true } = {}) {
    const entry = servers.get(acc);
    if (!entry) return { ok: false, error: `Conta ${acc} ainda não está pronta. Tente de novo em instantes.` };
    const channel = String(rawChannel || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(channel)) return { ok: false, error: 'Canal inválido.' };
    const { controller } = entry.instance;
    const creds = controller.getLiveCredentials?.() || {};
    if (!creds.twitchToken) {
        return { ok: false, error: 'Conecte a Twitch nesta conta para resgatar a caixinha pela HUD.' };
    }

    const key = `${acc}:${channel}`;
    if (!chestClaimsInFlight.has(key)) {
        const job = (async () => {
            await seedTwitchCookiesInPartition(acc, creds);
            try {
                return await runHiddenTwitchChestClaim(acc, channel);
            } catch (err) {
                return { ok: false, reason: 'error', detail: String(err?.message || err) };
            }
        })().finally(() => chestClaimsInFlight.delete(key));
        chestClaimsInFlight.set(key, job);
    }
    const res = await chestClaimsInFlight.get(key);
    if (res.ok) controller.noteLiveChestClaimed?.(channel, fallbackPopup ? 'hud' : 'auto');
    controller.triggerAction('refresh-lives');

    if (res.ok) return { ok: true, message: `Caixinha +50 resgatada em ${channel}.` };
    if (res.reason === 'no-chest') {
        return { ok: false, error: `Nenhuma caixinha em ${channel} agora: já foi resgatada ou venceu.` };
    }
    if (!fallbackPopup) return { ok: false, reason: res.reason, error: `Não foi possível resgatar a caixinha em ${channel}.` };
    // Nao conseguiu sozinho: abre o chat leve visivel como plano B
    await openEmbeddedTwitchChestPopup(acc, channel);
    return {
        ok: false,
        fallback: true,
        error: `Não foi possível resgatar sozinho em ${channel}. Abri o chat para você clicar.`,
    };
}

// Resgate automatico: quando a Twitch marca a caixinha como manual (GQL barrado),
// o Hub resgata pela janela oculta, uma por vez, sem o usuario clicar.
const AUTO_CHEST_TICK_MS = 15_000;
const autoChestNextTry = new Map(); // `${acc}:${channel}` -> timestamp
let autoChestBusy = false;
let autoChestTimer = null;

function nextAutoChestCandidate() {
    const now = Date.now();
    const snaps = getAllSnapshots({ maxAgeMs: 4_000, liteOnly: true });
    for (const acc of ACCOUNT_IDS) {
        const snap = snaps[acc];
        if (!snap) continue;
        if (snap?.config?.liveAutoClaimChest === false || snap?.config?.liveEnabled === false || snap?.config?.liveWatchTwitch === false) continue;
        for (const [channel, st] of Object.entries(snap?.lives?.twitch || {})) {
            if (!st?.manualChest) continue;
            const key = `${acc}:${channel}`;
            if (chestClaimsInFlight.has(key)) continue;
            if ((autoChestNextTry.get(key) || 0) > now) continue;
            return { acc, channel, key };
        }
    }
    return null;
}

async function autoChestTick() {
    if (autoChestBusy) return;
    const cand = nextAutoChestCandidate();
    if (!cand) return;
    autoChestBusy = true;
    try {
        const res = await claimTwitchChestFromHud(cand.acc, cand.channel, { fallbackPopup: false });
        if (res.ok) {
            autoChestNextTry.delete(cand.key);
        } else {
            // sem caixinha: confere de novo em 2 min; falha de verdade: espera 10 min
            const wait = res.reason === 'no-chest' ? 2 * 60_000 : 10 * 60_000;
            autoChestNextTry.set(cand.key, Date.now() + wait);
        }
    } catch {
        autoChestNextTry.set(cand.key, Date.now() + 10 * 60_000);
    } finally {
        autoChestBusy = false;
    }
}

function startAutoChestWatcher() {
    if (autoChestTimer) return;
    autoChestTimer = setInterval(() => void autoChestTick(), AUTO_CHEST_TICK_MS);
    autoChestTimer.unref?.();
    startKickChestWatcher();
}

function stopAutoChestWatcher() {
    if (autoChestTimer) {
        clearInterval(autoChestTimer);
        autoChestTimer = null;
    }
    if (kickChestTimer) {
        clearInterval(kickChestTimer);
        kickChestTimer = null;
    }
}

// ===== Baú (recompensa diária) da Kick =====
// A API de gamificação da Kick (web.kick.com/api/v1/gamification) recusa pedidos fora do navegador
// ("Request blocked by security policy"). O resgate então acontece no próprio site, numa janela
// que nunca aparece, na partição da conta: abre a Central de recompensas e clica em "Resgatar".
// Uma conta por vez e na mesma fila do baú da Twitch (autoChestBusy). Vídeo, imagem e som da página
// são bloqueados nessa janela. Se a Kick pedir verificação (Cloudflare/CAPTCHA), desiste e avisa:
// nada é contornado.
const KICK_CHEST_TICK_MS = 5 * 60_000;
const KICK_CHEST_FIRST_DELAY_MS = 2 * 60_000;
const KICK_CHEST_WAIT = {
    claimed: 30 * 60_000, // pode haver outro baú (diário/semanal/evento) logo depois
    'no-chest': 45 * 60_000,
    'not-logged': 6 * 3600_000,
    blocked: 6 * 3600_000,
    'not-loaded': 30 * 60_000,
    'click-ignored': 30 * 60_000,
    error: 30 * 60_000,
};
const KICK_CHEST_REASONS = {
    'not-logged': 'a Kick não está logada nesta conta, reconecte a Kick',
    blocked: 'a Kick pediu verificação de segurança; resgate o baú à mão no site',
    'not-loaded': 'a página da Kick não carregou',
    'click-ignored': 'o botão Resgatar não respondeu',
    error: 'erro inesperado',
};
const kickChestNextTry = new Map(); // acc -> timestamp
let kickChestTimer = null;

const KICK_CHEST_PROBE_JS = `(() => {
    const txt = (el) => (el.innerText || el.textContent || '').trim();
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    if (/just a moment|um momento|attention required/i.test(document.title) ||
        document.querySelector('iframe[src*="challenges.cloudflare.com"], #challenge-form, #cf-challenge-running')) {
        return { state: 'blocked' };
    }
    const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).find(visible);
    if (dialog) {
        const claim = Array.from(dialog.querySelectorAll('button'))
            .find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && /^(resgatar|claim)(\\s|$)/i.test(txt(b)));
        if (claim) return { state: 'claimable', dialog: true };
        return { state: 'none', dialog: true };
    }
    const triggerRe = /resgate sua recompensa|resgate suas recompensas|central de recompensas|claim your reward|rewards hub/i;
    const trigger = Array.from(document.querySelectorAll('button[aria-label], [role="group"][aria-label] button'))
        .find((b) => triggerRe.test(b.getAttribute('aria-label') || b.closest('[aria-label]')?.getAttribute('aria-label') || ''));
    if (trigger) return { state: 'trigger' };
    const login = Array.from(document.querySelectorAll('button, a')).find((b) => /^(entrar|log in|login)$/i.test(txt(b)));
    if (login && document.readyState === 'complete') return { state: 'not-logged' };
    return { state: 'waiting' };
})()`;

const KICK_CHEST_OPEN_JS = `(() => {
    const triggerRe = /resgate sua recompensa|resgate suas recompensas|central de recompensas|claim your reward|rewards hub/i;
    const list = Array.from(document.querySelectorAll('button[aria-label], [role="group"][aria-label] button'))
        .filter((b) => triggerRe.test(b.getAttribute('aria-label') || b.closest('[aria-label]')?.getAttribute('aria-label') || ''));
    // Prefere o balão "Resgate sua recompensa" (já aponta o baú pronto); senão o troféu da barra
    const btn = list.find((b) => /resgate sua recompensa|claim your reward/i.test(b.closest('[role="group"]')?.getAttribute('aria-label') || '')) || list[0];
    if (!btn) return false;
    btn.click();
    return true;
})()`;

const KICK_CHEST_CLICK_JS = `(() => {
    const txt = (el) => (el.innerText || el.textContent || '').trim();
    const dialog = Array.from(document.querySelectorAll('[role="dialog"]'))
        .find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!dialog) return false;
    const btn = Array.from(dialog.querySelectorAll('button'))
        .find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && /^(resgatar|claim)(\\s|$)/i.test(txt(b)));
    if (!btn) return false;
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return true;
})()`;

const KICK_CLAIM_URL_RE = /^https:\/\/web\.kick\.com\/api\/v1\/gamification\/challenges\/[^/]+\/claim(?:[?#]|$)/;

async function runHiddenKickChestClaim(acc) {
    const ses = session.fromPartition(`persist:conta${acc}`);
    const win = new BrowserWindow({
        width: 1280,
        height: 800,
        show: false,
        frame: false,
        focusable: false,
        skipTaskbar: true,
        backgroundColor: '#0b0e0f',
        webPreferences: {
            partition: `persist:conta${acc}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
            autoplayPolicy: 'user-gesture-required',
        },
    });
    const wcId = win.webContents.id;
    const claimResults = [];
    // Só esta janela: corta vídeo/imagem/fonte (economia) e anota a resposta do POST de resgate.
    // A partição é a mesma do jogo, então todo o resto passa sem mexer.
    const onBeforeRequest = (details, cb) => {
        if (details.webContentsId === wcId && (details.resourceType === 'media' || details.resourceType === 'image' || details.resourceType === 'font')) {
            cb({ cancel: true });
            return;
        }
        cb({});
    };
    const onCompleted = (details) => {
        if (details.webContentsId !== wcId || details.method !== 'POST' || !KICK_CLAIM_URL_RE.test(details.url)) return;
        claimResults.push(details.statusCode);
    };
    try {
        ses.webRequest.onBeforeRequest(onBeforeRequest);
        ses.webRequest.onCompleted({ urls: ['https://web.kick.com/*'] }, onCompleted);
        try { win.webContents.setFrameRate?.(1); } catch { /* ignore */ }
        const run = (js) => (win.isDestroyed() ? Promise.resolve(null) : win.webContents.executeJavaScript(js, true).catch(() => null));
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        const cleanUa = cleanBrowserUserAgent(win.webContents.getUserAgent());
        if (cleanUa) win.webContents.setUserAgent(cleanUa);
        await win.loadURL('https://kick.com/following', cleanUa ? { userAgent: cleanUa } : undefined).catch(() => {});

        const deadline = Date.now() + 45_000;
        let claimed = 0;
        let lastOpenAt = 0;
        let noneSince = 0;
        let sawPage = false;
        while (Date.now() < deadline && claimed < 6) {
            if (win.isDestroyed()) return { ok: claimed > 0, claimed, reason: claimed > 0 ? '' : 'closed' };
            const st = await run(KICK_CHEST_PROBE_JS);
            const state = st?.state || 'waiting';
            if (state === 'blocked') return { ok: claimed > 0, claimed, reason: claimed > 0 ? '' : 'blocked' };
            if (state === 'not-logged') return { ok: false, claimed, reason: 'not-logged' };
            if (state !== 'waiting') sawPage = true;
            if (state === 'trigger') {
                noneSince = 0;
                if (Date.now() - lastOpenAt > 4_000) {
                    lastOpenAt = Date.now();
                    await run(KICK_CHEST_OPEN_JS);
                }
            } else if (state === 'claimable') {
                noneSince = 0;
                const before = claimResults.length;
                await run(KICK_CHEST_CLICK_JS);
                const waitUntil = Date.now() + 12_000;
                while (claimResults.length === before && Date.now() < waitUntil) await waitMs(400);
                const code = claimResults[claimResults.length - 1];
                if (claimResults.length > before && code >= 200 && code < 300) {
                    claimed += 1;
                    await waitMs(2_500); // deixa a animação de revelação terminar e a lista atualizar
                } else if (claimResults.length === before) {
                    return { ok: claimed > 0, claimed, reason: claimed > 0 ? '' : 'click-ignored' };
                } else {
                    return { ok: claimed > 0, claimed, reason: claimed > 0 ? '' : (code === 403 ? 'blocked' : 'error'), status: code };
                }
            } else if (state === 'none') {
                if (!noneSince) noneSince = Date.now();
                if (Date.now() - noneSince > 4_000) break; // Central aberta e nada pronto para resgatar
            }
            await waitMs(700);
        }
        if (claimed > 0) return { ok: true, claimed };
        return { ok: false, claimed: 0, reason: sawPage ? 'no-chest' : 'not-loaded' };
    } finally {
        try { ses.webRequest.onBeforeRequest(null); } catch { /* ignore */ }
        try { ses.webRequest.onCompleted(null); } catch { /* ignore */ }
        if (!win.isDestroyed()) win.destroy();
    }
}

function nextKickChestCandidate() {
    const now = Date.now();
    const snaps = getAllSnapshots({ maxAgeMs: 4_000, liteOnly: true });
    for (const acc of ACCOUNT_IDS) {
        const snap = snaps[acc];
        if (!snap) continue;
        const cfg = snap?.config || {};
        if (cfg.liveAutoClaimChest === false || cfg.liveEnabled === false || cfg.liveWatchKick === false) continue;
        if (!snap?.lives?.hasKickToken) continue;
        if ((kickChestNextTry.get(acc) || 0) > now) continue;
        return acc;
    }
    return null;
}

async function kickChestTick() {
    if (autoChestBusy) return;
    const acc = nextKickChestCandidate();
    if (acc == null) return;
    const entry = servers.get(acc);
    if (!entry) return;
    autoChestBusy = true;
    try {
        const { controller } = entry.instance;
        await seedKickCookiesInPartition(acc, controller.getLiveCredentials?.() || {});
        let res;
        try {
            res = await runHiddenKickChestClaim(acc);
        } catch (err) {
            res = { ok: false, claimed: 0, reason: 'error', detail: String(err?.message || err) };
        }
        const reason = res.ok ? 'claimed' : res.reason;
        kickChestNextTry.set(acc, Date.now() + (KICK_CHEST_WAIT[reason] || KICK_CHEST_WAIT.error));
        const failText = !res.ok && res.reason !== 'not-loaded' ? KICK_CHEST_REASONS[res.reason] || '' : '';
        if (res.claimed > 0 || failText) controller.noteKickChest?.({ claimed: res.claimed, failText });
    } finally {
        autoChestBusy = false;
    }
}

function startKickChestWatcher() {
    if (kickChestTimer) return;
    // Primeira olhada alguns minutos depois de abrir, para não competir com a subida do app
    for (const acc of ACCOUNT_IDS) kickChestNextTry.set(acc, Date.now() + KICK_CHEST_FIRST_DELAY_MS);
    kickChestTimer = setInterval(() => void kickChestTick(), KICK_CHEST_TICK_MS);
    kickChestTimer.unref?.();
}

// ===== Sequencia de lives e seguir automatico =====
// Os pings simulados do bot contam minutos e pontos, mas a sequencia de lives
// (watch streak) so aparece quando a Twitch ve um player de verdade tocando.
// O Hub abre a pagina do canal numa janela invisivel da particao da conta
// (160p, sem som), assiste os primeiros minutos de cada transmissao e fecha.
// Na mesma visita, clica em Seguir se a conta ainda nao segue o canal.
const LIVE_WATCH_TICK_MS = 30_000;
const LIVE_WATCH_MINUTES = 15;
const LIVE_WATCH_MAX_PARALLEL = 1; // uma live por vez: cada janela com player custa ~430 MB
const LIVE_WATCH_STATE_PATH = join(DATA_ROOT, '.pokebot-live-streaks.json');
const LIVE_WATCH_REASONS = {
    'not-logged': 'a Twitch não está logada nesta conta, reconecte a Twitch',
    'no-video': 'o player não carregou o vídeo',
    short: 'a live caiu antes de completar o tempo',
    closed: 'janela fechada',
    error: 'erro inesperado',
    'follow-failed': 'não encontrei o botão Seguir',
};
const liveWatchJobs = new Map(); // `${acc}:${channel}` -> { win }
const liveWatchRetryAt = new Map();
let liveWatchTimer = null;
let liveWatchState = loadLiveWatchState();

function loadLiveWatchState() {
    try {
        const raw = readJsonRecovering(LIVE_WATCH_STATE_PATH, { onRecovered: warnStateRecovered });
        const cutoff = Date.now() - 7 * 86_400_000;
        const watched = {};
        for (const [k, v] of Object.entries(raw?.watched || {})) {
            if (v && Number(v.at) > cutoff) watched[k] = v;
        }
        const followed = raw?.followed && typeof raw.followed === 'object' && !Array.isArray(raw.followed) ? raw.followed : {};
        return { watched, followed };
    } catch {
        return { watched: {}, followed: {} };
    }
}

function saveLiveWatchState() {
    try { writeFileAtomic(LIVE_WATCH_STATE_PATH, JSON.stringify(liveWatchState)); } catch { /* ignore */ }
}

const WATCH_QUALITY_JS = `(() => {
    try {
        const want = '{"default":"160p30"}';
        if (localStorage.getItem('video-quality') === want) return false;
        localStorage.setItem('video-quality', want);
        return true;
    } catch { return false; }
})()`;

const WATCH_PROBE_JS = `(() => {
    const q = (s) => document.querySelector(s);
    const gate = q('[data-a-target="content-classification-gate-overlay-start-watching-button"], [data-a-target="player-overlay-mature-accept"]');
    if (gate) gate.click();
    const v = q('video');
    if (v && v.paused) { try { v.play().catch(() => {}); } catch { /* ignore */ } }
    const fb = q('[data-a-target="follow-button"]');
    let follow = null;
    if (fb) {
        fb.scrollIntoView({ block: 'center', inline: 'center' });
        const r = fb.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) follow = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }
    // Deslogado a Twitch tambem mostra o menu de usuario: so o botao "Entrar" e confiavel
    const loggedOut = Boolean(q('[data-a-target="login-button"]'));
    return {
        loggedIn: !loggedOut && Boolean(q('[data-a-target="user-menu-toggle"]')),
        loggedOut,
        following: Boolean(q('[data-a-target="unfollow-button"]')),
        follow,
        playing: Boolean(v && !v.paused && v.readyState >= 2),
        t: v ? Number(v.currentTime) || 0 : -1,
    };
})()`;

const WATCH_FOLLOW_DOM_CLICK = `(() => {
    const fb = document.querySelector('[data-a-target="follow-button"]');
    if (!fb) return false;
    fb.click();
    return true;
})()`;

async function runHiddenTwitchWatch(acc, channel, job, { watchMs, follow, onProgress }) {
    const win = new BrowserWindow({
        width: 480,
        height: 360,
        show: false,
        frame: false,
        focusable: false,
        skipTaskbar: true,
        opacity: 0,
        backgroundColor: '#0e0e10',
        webPreferences: {
            partition: `persist:conta${acc}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
            autoplayPolicy: 'no-user-gesture-required',
        },
    });
    try { win.webContents.setFrameRate?.(5); } catch { /* ignore */ }
    job.win = win;
    const result = { ok: false, watchedSec: 0, following: false, followedNow: false, reason: '' };
    const probe = async () => {
        if (win.isDestroyed()) return null;
        try {
            return await win.webContents.executeJavaScript(WATCH_PROBE_JS, true);
        } catch {
            return {};
        }
    };
    try {
        win.setIgnoreMouseEvents(true);
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        const cleanUa = cleanBrowserUserAgent(win.webContents.getUserAgent());
        if (cleanUa) win.webContents.setUserAgent(cleanUa);
        // "Visivel" para o Chromium (opacidade 0, sem foco), senao o player pausa
        win.once('ready-to-show', () => {
            if (!win.isDestroyed()) win.showInactive();
        });
        const url = `https://www.twitch.tv/${encodeURIComponent(channel)}`;
        const load = () => win.loadURL(url, cleanUa ? { userAgent: cleanUa } : undefined).catch(() => {});
        await load();
        if (win.isDestroyed()) return { ...result, reason: 'closed' };
        const changedQuality = await win.webContents.executeJavaScript(WATCH_QUALITY_JS, true).catch(() => false);
        if (changedQuality) await load();

        const started = Date.now();
        const hardDeadline = started + (watchMs > 0 ? watchMs + 4 * 60_000 : 60_000);
        let lastT = -1;
        let followClicks = 0;
        let lastProgressMin = -1;
        while (Date.now() < hardDeadline) {
            await waitMs(5_000);
            const st = await probe();
            if (!st) {
                result.reason = 'closed';
                break;
            }
            if (st.loggedOut && !st.loggedIn && Date.now() - started > 15_000) {
                result.reason = 'not-logged';
                break;
            }
            if (st.following) result.following = true;
            if (follow && !result.following && st.loggedIn && st.follow && followClicks < 3) {
                followClicks += 1;
                if (followClicks < 3) {
                    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
                        if (win.isDestroyed()) break;
                        win.webContents.sendInputEvent({ type, x: st.follow.x, y: st.follow.y, button: 'left', clickCount: 1 });
                    }
                } else {
                    await win.webContents.executeJavaScript(WATCH_FOLLOW_DOM_CLICK, true).catch(() => false);
                }
            }
            if (watchMs > 0 && st.playing) {
                if (st.t > lastT) {
                    if (lastT >= 0) result.watchedSec += 5;
                    lastT = st.t;
                } else if (st.t < lastT && st.t > 0) {
                    // Reset de currentTime por transicao de anuncio / MSE
                    result.watchedSec += 5;
                    lastT = st.t;
                }
            }
            const min = Math.floor(result.watchedSec / 60);
            if (watchMs > 0 && min !== lastProgressMin) {
                lastProgressMin = min;
                onProgress?.(min);
            }
            const elapsed = Date.now() - started;
            const watchDone = watchMs <= 0 || result.watchedSec * 1000 >= watchMs;
            const followDone = !follow || result.following || followClicks >= 3 || elapsed > 60_000;
            if (watchDone && followDone) break;
            if (watchMs > 0 && result.watchedSec === 0 && elapsed > 120_000) {
                result.reason = 'no-video';
                break;
            }
        }
        result.followedNow = follow && result.following && followClicks > 0;
        result.ok = watchMs > 0 ? result.watchedSec * 1000 >= watchMs : result.following;
        if (!result.ok && !result.reason) result.reason = watchMs > 0 ? 'short' : 'follow-failed';
        return result;
    } finally {
        if (!win.isDestroyed()) win.destroy();
    }
}

function liveWatchCandidates() {
    const now = Date.now();
    const out = [];
    const snaps = getAllSnapshots({ maxAgeMs: 4_000, liteOnly: true });
    for (const acc of ACCOUNT_IDS) {
        const entry = servers.get(acc);
        if (!entry) continue;
        const ctrl = entry.instance.controller;
        const creds = ctrl.getLiveCredentials?.() || {};
        if (!creds.twitchToken) continue;
        const snap = snaps[acc];
        const cfg = snap?.config || {};
        if (cfg.liveEnabled === false) continue;
        const wantWatch = cfg.liveStreakWatch !== false && cfg.liveWatchTwitch !== false;
        const wantFollow = cfg.liveAutoFollow !== false;
        if (!wantWatch && !wantFollow) continue;
        for (const [rawCh, st] of Object.entries(snap?.lives?.twitch || {})) {
            const channel = String(rawCh || '').toLowerCase();
            if (!/^[a-z0-9_]{1,40}$/.test(channel)) continue;
            const key = `${acc}:${channel}`;
            if (liveWatchJobs.has(key) || (liveWatchRetryAt.get(key) || 0) > now) continue;
            const watch = Boolean(wantWatch && st?.live && st.broadcastId &&
                liveWatchState.watched[key]?.broadcastId !== st.broadcastId);
            const follow = Boolean(wantFollow && !liveWatchState.followed[key]);
            if (watch || follow) {
                out.push({ acc, channel, key, ctrl, creds, watch, follow, broadcastId: st?.broadcastId || null });
            }
        }
    }
    return out.sort((a, b) => Number(b.watch) - Number(a.watch));
}

function startLiveWatchJob(cand) {
    const { acc, channel, key, ctrl, creds } = cand;
    const watchMs = cand.watch ? LIVE_WATCH_MINUTES * 60_000 : 0;
    const job = { win: null };
    liveWatchJobs.set(key, job);
    const progress = (minutes) => {
        if (!cand.watch) return;
        ctrl.noteLiveWatchSession?.(channel, {
            kind: 'watch', watching: true, ok: null, minutes, targetMinutes: LIVE_WATCH_MINUTES, reasonText: '',
        });
    };
    progress(0);
    void (async () => {
        let res;
        try {
            await seedTwitchCookiesInPartition(acc, creds);
            res = await runHiddenTwitchWatch(acc, channel, job, { watchMs, follow: cand.follow, onProgress: progress });
        } catch {
            res = { ok: false, watchedSec: 0, following: false, followedNow: false, reason: 'error' };
        } finally {
            liveWatchJobs.delete(key);
        }
        if (res.following) liveWatchState.followed[key] = Date.now();
        if (cand.watch && res.ok) {
            liveWatchState.watched[key] = {
                broadcastId: cand.broadcastId,
                at: Date.now(),
                minutes: Math.round(res.watchedSec / 60),
            };
        }
        saveLiveWatchState();
        if (!res.ok) {
            const waitMin = res.reason === 'follow-failed' ? 6 * 60 : res.reason === 'not-logged' ? 30 : 5;
            liveWatchRetryAt.set(key, Date.now() + waitMin * 60_000);
        }
        ctrl.noteLiveWatchSession?.(channel, {
            kind: cand.watch ? 'watch' : 'follow',
            watching: false,
            ok: res.ok,
            minutes: Math.round(res.watchedSec / 60),
            targetMinutes: LIVE_WATCH_MINUTES,
            following: res.following,
            followedNow: res.followedNow,
            reason: res.ok ? '' : res.reason,
            reasonText: res.ok ? '' : (LIVE_WATCH_REASONS[res.reason] || res.reason),
            broadcastId: cand.broadcastId,
        });
    })();
}

function liveWatchTick() {
    if (hubEcoTotal) return; // Modo Eco: nada de player de live aberto
    if (liveWatchJobs.size >= LIVE_WATCH_MAX_PARALLEL) return;
    for (const cand of liveWatchCandidates()) {
        if (liveWatchJobs.size >= LIVE_WATCH_MAX_PARALLEL) break;
        if (liveWatchJobs.has(cand.key)) continue;
        startLiveWatchJob(cand);
    }
}

// ===== Sons de alerta =====
// O som escolhido (link do myinstants ou de um arquivo de audio) e baixado uma vez
// para .pokebot-sounds e tocado pela janela do Hub, mesmo minimizada na bandeja.
const SOUND_DIR = join(DATA_ROOT, '.pokebot-sounds');
const SOUND_CFG_PATH = join(SOUND_DIR, 'sounds.json');
// Os 7 últimos são só avisos (sem som próprio): routine/accWarn/liveInfo são os toasts do Hub e
// os demais são avisos do Windows. Entram aqui para usar o mesmo arquivo e os mesmos botões Hub/Windows.
const SOUND_EVENTS = [
    'shinyMiss', 'shinyCaught', 'friendShiny', 'capture', 'collectionCatch', 'rareDrop', 'error', 'chest', 'vote',
    'routine', 'accWarn', 'liveInfo', 'eventClosing', 'depotCapDanger', 'pityShiny', 'gymLost',
];
// canais padrão por evento: som, aviso no Hub (toast), aviso do Windows e lista do sino (bell)
// (volume opcional: capture nasce baixinho, por ser um som que repete a toda captura)
const ALERT_DEFAULTS = {
    shinyMiss: { enabled: true, toast: true, os: true, bell: true },
    shinyCaught: { enabled: true, toast: true, os: true, bell: true },
    friendShiny: { enabled: true, toast: true, os: true, bell: true },
    // capture entra no sino agrupada por conta ("+N capturas"), então não polui
    capture: { enabled: true, toast: false, os: false, bell: true, volume: 0.35 },
    collectionCatch: { enabled: true, toast: true, os: true, bell: true },
    rareDrop: { enabled: false, toast: true, os: false, bell: true },
    error: { enabled: false, toast: true, os: true, bell: true },
    chest: { enabled: false, toast: true, os: false, bell: true },
    vote: { enabled: false, toast: true, os: false, bell: true },
    // só avisos (enabled fica true para o aviso do Windows seguir sem som, como antes)
    routine: { enabled: true, toast: false, os: false, bell: false },
    accWarn: { enabled: true, toast: true, os: false, bell: true },
    liveInfo: { enabled: true, toast: true, os: false, bell: false },
    eventClosing: { enabled: true, toast: false, os: true, bell: true },
    depotCapDanger: { enabled: true, toast: false, os: true, bell: true },
    pityShiny: { enabled: true, toast: false, os: true, bell: true },
    gymLost: { enabled: true, toast: false, os: true, bell: true },
};
// Sons padrao por alerta (baixados e cacheados localmente em .pokebot-sounds na primeira execucao).
const DEFAULT_SOUND_PRESETS = {
    shinyMiss: {
        url: 'https://www.myinstants.com/pt/instant/pokemon-escape-27107/',
        title: 'Pokemon Escape',
    },
    shinyCaught: {
        url: 'https://www.myinstants.com/pt/instant/pokemon-item-received-55816/',
        title: 'Pokemon Item Received',
    },
    rareDrop: {
        url: 'https://www.myinstants.com/pt/instant/ex-pull-36121/',
        title: 'Ex Pull',
    },
    error: {
        url: 'https://www.myinstants.com/pt/instant/low-hp-pokemon-64176/',
        title: 'Low HP Pokemon',
    },
};
const SOUND_MAX_BYTES = 5 * 1024 * 1024;
const SOUND_TICK_MS = 2_000;
const SOUND_EXT_BY_TYPE = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/webm': 'webm' };
const SOUND_MIME_BY_EXT = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' };
const SOUND_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const presetFetchInFlight = new Map();
let soundTimer = null;
let soundStartedAt = Date.now();
let soundCfg = loadSoundCfg();

function defaultSoundCfg() {
    const events = {};
    for (const ev of SOUND_EVENTS) events[ev] = { volume: 1, ...ALERT_DEFAULTS[ev], url: '', file: '', title: '' };
    return { enabled: true, volume: 0.8, gameVolume: 1, events };
}

function loadSoundCfg() {
    const base = defaultSoundCfg();
    try {
        const raw = readJsonRecovering(SOUND_CFG_PATH, { onRecovered: warnStateRecovered });
        const out = { ...base, ...raw, events: { ...base.events } };
        for (const ev of SOUND_EVENTS) {
            const merged = { ...base.events[ev], ...(raw?.events?.[ev] || {}) };
            const rawEvVol = merged.volume;
            merged.volume = rawEvVol != null && Number.isFinite(Number(rawEvVol))
                ? Math.min(1, Math.max(0, Number(rawEvVol)))
                : 1;
            out.events[ev] = merged;
        }
        const rawVol = raw?.volume ?? out.volume ?? 0.8;
        out.volume = Number.isFinite(Number(rawVol))
            ? Math.min(1, Math.max(0, Number(rawVol)))
            : 0.8;
        out.gameVolume = raw?.gameVolume != null && Number.isFinite(Number(raw.gameVolume))
            ? Math.min(1, Math.max(0, Number(raw.gameVolume)))
            : 1;
        out.enabled = out.enabled !== false;
        return out;
    } catch {
        return base;
    }
}

function saveSoundCfg() {
    try {
        mkdirSync(SOUND_DIR, { recursive: true });
        writeFileAtomic(SOUND_CFG_PATH, JSON.stringify(soundCfg, null, 2), 'utf8');
    } catch { /* ignore */ }
}

function resolveSoundFilePath(file) {
    if (typeof file !== 'string' || !file || file.includes('..') || file.includes('/') || file.includes('\\')) return null;
    return join(SOUND_DIR, file);
}

function publicSoundCfg() {
    const events = {};
    for (const ev of SOUND_EVENTS) {
        const e = soundCfg.events[ev] || {};
        const preset = DEFAULT_SOUND_PRESETS[ev] || null;
        const customPath = resolveSoundFilePath(e.file);
        const hasCustom = Boolean(customPath && existsSync(customPath));
        events[ev] = {
            enabled: e.enabled !== false,
            toast: e.toast !== false,
            os: e.os !== false,
            bell: e.bell !== false,
            volume: e.volume != null && Number.isFinite(Number(e.volume))
                ? Math.min(1, Math.max(0, Number(e.volume)))
                : 1,
            url: hasCustom ? (e.url || '') : '',
            title: hasCustom ? (e.title || '') : (preset?.title || ''),
            defaultTitle: preset?.title || '',
            defaultUrl: preset?.url || '',
            custom: hasCustom,
            hasAudio: Boolean(hasCustom || preset),
        };
    }
    return { enabled: soundCfg.enabled, volume: soundCfg.volume, gameVolume: soundCfg.gameVolume, events };
}

async function fetchWithTimeout(url, ms = 12_000) {
    return fetch(url, { headers: { 'user-agent': SOUND_UA, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
}

async function readLimited(res) {
    const len = Number(res.headers.get('content-length') || 0);
    if (len > SOUND_MAX_BYTES) throw new Error('arquivo de som grande demais (máx. 5 MB)');
    if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.byteLength;
                if (total > SOUND_MAX_BYTES) {
                    void reader.cancel().catch(() => {});
                    throw new Error('arquivo de som grande demais (máx. 5 MB)');
                }
                chunks.push(Buffer.from(value));
            }
        } finally {
            reader.releaseLock();
        }
        return Buffer.concat(chunks, total);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > SOUND_MAX_BYTES) throw new Error('arquivo de som grande demais (máx. 5 MB)');
    return buf;
}

function decodeHtmlEntities(str) {
    return String(str || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function audioExtFrom(type, url) {
    const t = String(type || '').split(';')[0].trim().toLowerCase();
    if (SOUND_EXT_BY_TYPE[t]) return SOUND_EXT_BY_TYPE[t];
    const m = /\.(mp3|ogg|wav|m4a|aac|webm)(?:$|[?#])/i.exec(String(url || ''));
    return m ? m[1].toLowerCase() : null;
}

function soundNameFromPath(u) {
    let name = 'som';
    try { name = decodeURIComponent(u.pathname.split('/').pop() || 'som'); } catch { /* ignore */ }
    return name.replace(/\.[a-z0-9]+$/i, '');
}

// Aceita link direto de audio ou pagina que aponte o audio (og:audio, como no myinstants).
async function resolveSoundLink(rawUrl) {
    let parsed;
    try { parsed = new URL(String(rawUrl || '').trim()); } catch { throw new Error('link inválido'); }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('use um link http ou https');
    const res = await fetchWithTimeout(parsed.toString());
    if (!res.ok) throw new Error(`o site respondeu ${res.status}`);
    const type = res.headers.get('content-type') || '';
    const directExt = /^audio\//i.test(type) || /octet-stream/i.test(type) ? audioExtFrom(type, res.url || parsed.toString()) : null;
    if (directExt) {
        return { buf: await readLimited(res), ext: directExt, title: soundNameFromPath(parsed) };
    }
    if (!/html/i.test(type)) throw new Error('o link não é de um som nem de uma página com som');
    const html = (await readLimited(res)).toString('utf8');
    const meta = (prop) => {
        const re = new RegExp(`<meta[^>]+property=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i');
        const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*property=["']${prop}["']`, 'i');
        return decodeHtmlEntities((re.exec(html) || re2.exec(html) || [])[1] || '');
    };
    let audioUrl = meta('og:audio') || meta('og:audio:url') || meta('og:audio:secure_url');
    if (!audioUrl) {
        // myinstants e parecidos: o botao principal chama play('/media/sounds/x.mp3', ...)
        const m = /play\(\s*['"]([^'"]+\.(?:mp3|ogg|wav|m4a))['"]/i.exec(html)
            || /["'(]((?:https?:)?\/[^"'()\s]+\.(?:mp3|ogg|wav|m4a))(?:\?[^"'()\s]*)?["')]/i.exec(html);
        audioUrl = m ? decodeHtmlEntities(m[1]) : '';
    }
    if (!audioUrl) throw new Error('não achei o som nessa página');
    const abs = new URL(audioUrl, res.url || parsed.toString());
    if (abs.protocol !== 'https:' && abs.protocol !== 'http:') throw new Error('o som da página tem um link inválido');
    const audioRes = await fetchWithTimeout(abs.toString());
    if (!audioRes.ok) throw new Error(`o som respondeu ${audioRes.status}`);
    const ext = audioExtFrom(audioRes.headers.get('content-type'), abs.toString());
    if (!ext) throw new Error('o arquivo encontrado não é de áudio');
    const title = meta('og:title').replace(/\s+-\s+(?:Botão sonoro|Instant Sound Button|Myinstants).*$/i, '').trim()
        || soundNameFromPath(abs);
    return { buf: await readLimited(audioRes), ext, title };
}

function removeSoundFile(file) {
    const filePath = resolveSoundFilePath(file);
    if (!filePath) return;
    try { rmSync(filePath, { force: true }); } catch { /* ignore */ }
}

async function setSoundFromLink(event, url) {
    if (!SOUND_EVENTS.includes(event)) return { ok: false, error: 'evento desconhecido' };
    try {
        const { buf, ext, title } = await resolveSoundLink(url);
        mkdirSync(SOUND_DIR, { recursive: true });
        const file = `${event}-${createHash('sha1').update(String(url)).digest('hex').slice(0, 10)}.${ext}`;
        writeFileSync(join(SOUND_DIR, file), buf);
        const prev = soundCfg.events[event] || {};
        if (prev.file && prev.file !== file) removeSoundFile(prev.file);
        soundCfg.events[event] = { ...prev, url: String(url).trim(), file, title: String(title || 'som').slice(0, 80) };
        saveSoundCfg();
        return { ok: true, cfg: publicSoundCfg() };
    } catch (err) {
        const msg = err?.name === 'TimeoutError' ? 'o site demorou demais para responder' : (err?.message || String(err));
        return { ok: false, error: msg };
    }
}

function findCachedPresetFile(event) {
    const preset = DEFAULT_SOUND_PRESETS[event];
    if (!preset?.url) return null;
    const hash = createHash('sha1').update(String(preset.url)).digest('hex').slice(0, 10);
    for (const ext of Object.keys(SOUND_MIME_BY_EXT)) {
        const candidate = `preset-${event}-${hash}.${ext}`;
        if (existsSync(join(SOUND_DIR, candidate))) return candidate;
    }
    return null;
}

async function ensureDefaultPresetFile(event) {
    const preset = DEFAULT_SOUND_PRESETS[event];
    if (!preset?.url) return null;
    const cached = findCachedPresetFile(event);
    if (cached) return cached;
    if (presetFetchInFlight.has(event)) return presetFetchInFlight.get(event);
    const task = (async () => {
        try {
            const { buf, ext } = await resolveSoundLink(preset.url);
            mkdirSync(SOUND_DIR, { recursive: true });
            const hash = createHash('sha1').update(String(preset.url)).digest('hex').slice(0, 10);
            const file = `preset-${event}-${hash}.${ext}`;
            writeFileSync(join(SOUND_DIR, file), buf);
            return file;
        } catch {
            return null;
        } finally {
            presetFetchInFlight.delete(event);
        }
    })();
    presetFetchInFlight.set(event, task);
    return task;
}

function warmDefaultSounds() {
    for (const ev of Object.keys(DEFAULT_SOUND_PRESETS)) {
        const e = soundCfg.events[ev];
        const customPath = resolveSoundFilePath(e?.file);
        const hasCustom = Boolean(customPath && existsSync(customPath));
        if (!hasCustom && !findCachedPresetFile(ev)) {
            void ensureDefaultPresetFile(ev);
        }
    }
}

async function soundDataUrl(event) {
    let file = soundCfg.events[event]?.file || null;
    let filePath = resolveSoundFilePath(file);
    if (!filePath || !existsSync(filePath)) {
        file = null;
        filePath = null;
    }
    if (!file && DEFAULT_SOUND_PRESETS[event]) {
        file = await ensureDefaultPresetFile(event);
        filePath = resolveSoundFilePath(file);
    }
    if (!file || !filePath) return null;
    try {
        const ext = file.split('.').pop().toLowerCase();
        return `data:${SOUND_MIME_BY_EXT[ext] || 'audio/mpeg'};base64,${readFileSync(filePath).toString('base64')}`;
    } catch {
        return null;
    }
}

async function playSoundWithoutHub(event) {
    let filePath = resolveSoundFilePath(soundCfg.events[event]?.file);
    if (!filePath || !existsSync(filePath)) {
        const preset = DEFAULT_SOUND_PRESETS[event] ? await ensureDefaultPresetFile(event).catch(() => null) : null;
        filePath = preset ? resolveSoundFilePath(preset) : null;
    }
    if (filePath && existsSync(filePath)) playDetachedSound(filePath, detachedSoundVolume(soundCfg, event));
}

function emitSound(event, info = {}) {
    if (!soundCfg.enabled || soundCfg.events[event]?.enabled === false) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
        if (hubReleasedByEco) void playSoundWithoutHub(event);
        return;
    }
    mainWindow.webContents.send('hub:play-sound', { event, ...info });
}

const alertBase = new Map(); // conta -> linha de base dos eventos ja vistos
const monitorFarmAlerts = createFarmAlertMonitor();
let trayStateKey = '';
const trayIconCache = new Map();

function accountNickOf(snap, acc) {
    if (snap?.trainer?.nick && snap.trainer.nick !== '-') return snap.trainer.nick;
    return snap?.session?.nick || `Conta ${acc}`;
}

function notifyWindows(event, acc, title, body) {
    if (soundCfg.events[event]?.os === false) return;
    // com o Hub em foco o aviso ja aparece dentro dele
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) return;
    try {
        if (!Notification.isSupported()) return;
        const icon = getAppIcon();
        const n = new Notification({ title, body, silent: soundCfg.enabled && soundCfg.events[event]?.enabled !== false, ...(icon ? { icon } : {}) });
        n.on('click', () => showMainWindow(acc));
        n.show();
    } catch { /* aviso opcional */ }
}

// Lista do sino no Hub: vai sempre (o Hub filtra pelo canal "bell" de cada evento),
// mesmo com o som desligado ou o aviso do Windows suprimido.
const MISSED_BELLS_MAX = 100;
let missedBells = []; // avisos com a janela do Hub liberada pelo Modo Eco: entregues quando ela volta
function emitBell(event, acc, text, info = {}) {
    const bell = {
        event, account: acc, text: String(text || ''), count: Number(info.count) || 1, ts: Date.now(),
        farmAlert: info.farmAlert,
    };
    if (!mainWindow || mainWindow.isDestroyed()) {
        if (!hubReleasedByEco) return;
        missedBells.push(bell);
        if (missedBells.length > MISSED_BELLS_MAX) missedBells.shift();
        return;
    }
    mainWindow.webContents.send('hub:bell-event', bell);
}

function fireAlert(event, acc, title, body, info = {}) {
    emitBell(event, acc, body, info);
    emitSound(event, { account: acc, ...info });
    notifyWindows(event, acc, title, body);
    if (info.phone !== false) pushToPhone(event, acc, title, body, info.farmAlert?.section);
}

/** O celular tem regra própria: conta parada, erro e shiny vão sempre; o resto segue a escolha do Windows. */
function pushToPhone(event, acc, title, body, section = '') {
    if (!mobilePushNotifier) return;
    if (!shouldPushToPhone(event, { section, osEnabled: soundCfg.events[event]?.os !== false })) return;
    const urgent = event === 'shinyMiss' || event === 'error' || (event === 'accWarn' && (section === 'connections' || section === 'overview'));
    void mobilePushNotifier.notify({ account: acc, event, group: section, title, message: body, priority: urgent ? 4 : 3 });
}

// Queda de conta só para o celular: no PC a tela e a bandeja já mostram.
const watchAccountDown = createAccountDownWatch();
const watchCapacity = createCapacityWatch();
const watchAutoPause = createAutoPauseWatch();
function pushAccountDown(acc, nick, snap, nowMs) {
    const change = watchAccountDown(acc, snap, nowMs);
    if (!change) return;
    if (change.kind === 'up') {
        pushToPhone('accWarn', acc, `Conta voltou · ${nick}`, `A conta ${acc} voltou a farmar depois de ${change.minutes} min.`, 'connections');
        return;
    }
    const reason = change.reason ? ` Motivo: ${redact(change.reason).slice(0, 160)}` : '';
    pushToPhone('accWarn', acc, `Conta caiu · ${nick}`, `A conta ${acc} está sem conexão há ${change.minutes} min. O PC segue tentando.${reason}`, 'connections');
}

// Som de captura comum: no máximo um a cada CAPTURE_SOUND_GAP_MS, mesmo com várias contas
// ou várias capturas no mesmo ciclo, para continuar sutil.
const CAPTURE_SOUND_GAP_MS = 700;
let lastCaptureSoundAt = 0;
function fireCaptureSound(acc, count) {
    emitBell('capture', acc, '', { count });
    const now = Date.now();
    if (now - lastCaptureSoundAt < CAPTURE_SOUND_GAP_MS) return;
    lastCaptureSoundAt = now;
    emitSound('capture', { account: acc, count });
}

function broadcastSoundCfg(invalidateEvent = null) {
    const payload = { cfg: publicSoundCfg(), invalidateEvent };
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('hub:sound-cfg-changed', payload);
    }
    for (const win of popoutWindows.values()) {
        if (win && !win.isDestroyed()) {
            win.webContents.send('hub:sound-cfg-changed', payload);
        }
    }
}

function alertTick() {
    const snaps = getAllSnapshots({ maxAgeMs: 1_500, liteOnly: true });
    const nowMs = Date.now();
    for (const acc of ACCOUNT_IDS) {
        const snap = snaps[acc];
        if (!snap) continue;
        const nick = accountNickOf(snap, acc);
        for (const { title, text, section } of monitorFarmAlerts(acc, snap, nowMs)) {
            const body = `${title} · ${text}`;
            // A queda chega ao celular por pushAccountDown, que espera e não repete quando a conexão oscila
            fireAlert('accWarn', acc, `Conta ${acc} · ${nick}`, body, { farmAlert: { section }, phone: title !== 'Falha de conexão' });
        }
        const stopped = watchAutoPause(acc, snap, nowMs);
        if (stopped) fireAlert('accWarn', acc, `Conta ${acc} · ${nick}`, `${stopped.title} · ${stopped.text}`, { farmAlert: { section: stopped.section } });
        pushAccountDown(acc, nick, snap, nowMs);
        const missed = Array.isArray(snap.missedShinies) ? snap.missedShinies : [];
        const own = Array.isArray(snap.ownShinies) ? snap.ownShinies : [];
        const logs = Array.isArray(snap.logs) ? snap.logs : [];
        const rareList = Array.isArray(snap.drops?.recentRare)
            ? snap.drops.recentRare
            : (Array.isArray(snap.drops?.recent) ? snap.drops.recent.filter((d) => d?.rare) : []);
        const dropKeyOf = (d) => (Number(d?.id) > 0 ? Number(d.id) : Number(d?.ts || 0));
        const maxRareKey = rareList.reduce((m, d) => Math.max(m, dropKeyOf(d)), 0);
        const chests = new Set(Object.entries(snap.lives?.twitch || {}).filter(([, st]) => st?.manualChest).map(([ch]) => ch));
        const chestsClaimed = Number(snap.lives?.chestsClaimed || 0);
        const voteReady = Boolean(snap.vote?.available);
        const lastLogId = logs.length ? Number(logs[logs.length - 1].id || 0) : 0;

        const cap = snap.gameIntel?.cap || null;
        const maxCapPct = Math.max(Number(cap?.depot?.pct || 0), Number(cap?.colecao?.pct || 0));
        const capBand = cap?.anyDanger ? (maxCapPct >= 100 ? '100' : (maxCapPct >= 98 ? '98' : '95')) : '';
        const capRose = watchCapacity(acc, maxCapPct);
        const pityGarantido = Boolean(snap.gameIntel?.pityShiny?.garantido);
        const pityNoticeTs = Number(snap.gameIntel?.pityShiny?.notice?.ts || 0);
        const gymLoss = snap.gameIntel?.gyms?.lastLoss;
        const auctionDrop = snap.auction?.lastDrop || null;
        const captures = Number(snap.stats?.captures || 0);
        const colCatches = Array.isArray(snap.collectionCatches) ? snap.collectionCatches : [];

        const base = alertBase.get(acc);
        if (!base) {
            // primeira leitura: so marca a linha de base, sem tocar nada antigo
            alertBase.set(acc, {
                missTs: Math.max(soundStartedAt, ...missed.map((e) => Number(e?.ts) || 0)),
                ownTs: Math.max(0, ...own.map((e) => Number(e?.ts) || 0)),
                colCatchTs: Math.max(0, ...colCatches.map((e) => Number(e?.ts) || 0)),
                lastRareKey: maxRareKey,
                chests,
                chestsClaimed,
                voteReady,
                lastLogId,
                capBand,
                pityGarantido,
                pityNoticeTs,
                notifiedEvents: new Set(),
                gymLossId: Number(gymLoss?.id || 0),
                auctionDropId: Number(auctionDrop?.id || 0),
                captures,
            });
            continue;
        }
        // captura comum: contador da sessão subiu (queda = sessão zerada, só atualiza a base)
        const freshCaptures = captures - Number(base.captures ?? captures);
        base.captures = captures;
        const freshMiss = missed.filter((e) => Number(e?.ts) > base.missTs);
        if (freshMiss.length) {
            base.missTs = Math.max(...freshMiss.map((e) => Number(e.ts)));
            const m = freshMiss[0];
            const missTitle = m.name ? `Shiny escapou · Conta ${acc}` : `Shiny visto não capturado · Conta ${acc}`;
            fireAlert('shinyMiss', acc, missTitle, `${nick} viu ${m.name || 'um shiny'}${m.level ? ` (Nv ${m.level})` : ''} e não capturou.`, { name: m.name || '', count: freshMiss.length });
        }
        const freshOwn = own.filter((e) => Number(e?.ts) > base.ownTs);
        if (freshOwn.length) {
            base.ownTs = Math.max(...freshOwn.map((e) => Number(e.ts)));
            const o = freshOwn[0];
            fireAlert('shinyCaught', acc, `Shiny capturado · Conta ${acc}`, `${nick} capturou ${o.name || 'um shiny'}${o.level ? ` (Nv ${o.level})` : ''}.`, { name: o.name || '' });
        }
        // o shiny já tem som próprio: não soma o de captura por cima
        if (freshCaptures > 0 && !freshOwn.length) fireCaptureSound(acc, freshCaptures);
        const freshCol = colCatches.filter((e) => Number(e?.ts) > Number(base.colCatchTs || 0));
        if (freshCol.length) {
            base.colCatchTs = Math.max(Number(base.colCatchTs || 0), ...freshCol.map((e) => Number(e?.ts) || 0));
            const nonShinyCol = freshCol.filter((e) => !e.shiny);
            for (const c of nonShinyCol.slice().reverse()) {
                const rollStr = Array.isArray(c.rollParts) && c.rollParts.length ? ` · ${c.rollParts.join(' · ')}` : '';
                fireAlert('collectionCatch', acc, `Coleção · Conta ${acc}`, `${nick} pegou ${c.name || 'um Pokémon'}${c.level != null ? ` (Nv ${c.level})` : ''} para a Coleção${rollStr}.`, { name: c.name || '', count: 1 });
            }
        }
        const freshRare = rareList.filter((d) => dropKeyOf(d) > base.lastRareKey);
        if (freshRare.length) {
            base.lastRareKey = Math.max(base.lastRareKey, ...freshRare.map(dropKeyOf));
            const topRare = freshRare[0];
            fireAlert('rareDrop', acc, `Drop raro · Conta ${acc}`, `${nick}: ${topRare.name} x${topRare.qty || 1}`, { name: topRare.name || '', count: freshRare.length });
        }
        const freshLogs = logs.filter((l) => Number(l.id || 0) > base.lastLogId);
        const freshErr = freshLogs.filter((l) => l.kind === 'error');
        if (freshErr.length) {
            fireAlert('error', acc, `Erro · Conta ${acc}`, `${nick}: ${String(freshErr[freshErr.length - 1].text || '').slice(0, 180)}`, { phone: snap.status === 'connected' || snap.status === 'bridge' });
        }
        const freshPityLog = freshLogs.some((l) => /garantia (?:de Lure|do Shiny Boost) ativada/i.test(String(l.text || '')));
        base.lastLogId = lastLogId;
        if (chestsClaimed > Number(base.chestsClaimed || 0)) {
            fireAlert('chest', acc, `Caixinha +50 · Conta ${acc}`, `${nick} resgatou +50 pontos na Twitch.`);
        }
        base.chestsClaimed = chestsClaimed;
        if (snap.config?.liveAutoClaimChest === false) {
            for (const ch of chests) {
                if (!base.chests.has(ch)) fireAlert('chest', acc, `Caixinha +50 · Conta ${acc}`, `Disponível em ${ch}.`, { name: ch });
            }
        }
        base.chests = chests;
        if (voteReady && !base.voteReady) fireAlert('vote', acc, `Voto liberado · Conta ${acc}`, 'Voto diário liberado no IdleHub.io.');
        base.voteReady = voteReady;

        if (capBand && capBand !== base.capBand) {
            const depCount = Number(cap?.depot?.count || 0);
            const colCount = Number(cap?.colecao?.count || 0);
            const alvo = cap?.depot?.cap === null || Number(cap?.colecao?.pct || 0) > Number(cap?.depot?.pct || 0)
                ? `Coleção (${colCount}/${cap?.colecao?.cap || 5000})` : `Depósito (${depCount}/${cap?.depot?.cap || 5000})`;
            emitBell('depotCapDanger', acc, `${nick}: ${alvo} em ${Math.round(maxCapPct)}%. Venda, sacrifique ou limpe excedentes.`);
            notifyWindows('depotCapDanger', acc, `Capacidade crítica · Conta ${acc}`, `${nick}: ${alvo} em ${Math.round(maxCapPct)}%. Venda, sacrifique ou limpe excedentes.`);
            if (capRose) pushToPhone('depotCapDanger', acc, `Capacidade crítica · Conta ${acc}`, `${nick}: ${alvo} em ${Math.round(maxCapPct)}%. Venda, sacrifique ou limpe excedentes.`);
        }
        base.capBand = capBand;

        if ((pityGarantido && !base.pityGarantido) || pityNoticeTs > base.pityNoticeTs || freshPityLog) {
            emitBell('pityShiny', acc, `${nick}: garantia de Lure ativada (50/50 bolas)!`);
            notifyWindows('pityShiny', acc, `Pity Shiny garantido · Conta ${acc}`, `${nick}: garantia de Lure ativada (50/50 bolas)!`);
        }
        base.pityGarantido = pityGarantido;
        base.pityNoticeTs = Math.max(base.pityNoticeTs || 0, pityNoticeTs);

        for (const evType of ['raid', 'showdown']) {
            const ev = snap.gameIntel?.upcomingEvents?.[evType];
            if (!ev || ev.inscrito) continue;
            const refTime = ev.active ? Number(ev.endsAt || 0) : Number(ev.startsAt || 0);
            const remMs = refTime > nowMs ? refTime - nowMs : 0;
            if (remMs > 0 && remMs <= 30 * 60_000) {
                const evKey = `${evType}:${refTime}`;
                if (!base.notifiedEvents.has(evKey)) {
                    base.notifiedEvents.add(evKey);
                    if (base.notifiedEvents.size > 40) {
                        const oldest = base.notifiedEvents.values().next().value;
                        if (oldest !== undefined) base.notifiedEvents.delete(oldest);
                    }
                    const evLabel = evType === 'raid' ? 'Raid Gigantamax' : 'Showdown';
                    const minLeft = Math.max(1, Math.ceil(remMs / 60_000));
                    emitBell('eventClosing', acc, `${evLabel}: ${nick} ainda não está inscrito (${minLeft} min restantes).`);
                    notifyWindows('eventClosing', acc, `${evLabel} fechando · Conta ${acc}`, `${nick} ainda não está inscrito (${minLeft} min restantes).`);
                    if (snap.session) pushToPhone('eventClosing', acc, `${evLabel} fechando · Conta ${acc}`, `${nick} ainda não está inscrito (${minLeft} min restantes).`, evType);
                }
            }
        }

        // Lance automático desligado por queda: ninguém rearma sozinho, então avisa
        if (auctionDrop?.id > base.auctionDropId) {
            base.auctionDropId = auctionDrop.id;
            fireAlert('accWarn', acc, `Conta ${acc} · ${nick}`, auctionDrop.text, { farmAlert: { section: 'automation' } });
        }

        if (gymLoss?.id > base.gymLossId) {
            base.gymLossId = gymLoss.id;
            const detail = `${nick}: ${gymLoss.detail}`;
            emitBell('gymLost', acc, detail);
            notifyWindows('gymLost', acc, `Ginásio perdido · Conta ${acc}`, detail);
            pushToPhone('gymLost', acc, `Ginásio perdido · Conta ${acc}`, detail);
        }
    }
    dailySummary.tick(snaps, accountNickOf, nowMs);
    updateTrayState(snaps);
}

// Estado geral para o ícone da bandeja: erro > atenção > farmando > parado
function overallTrayState(snaps) {
    let state = 'idle';
    const now = Date.now();
    for (const acc of ACCOUNT_IDS) {
        const s = snaps[acc];
        if (!s) continue;
        if (s.status === 'error') return 'error';
        const recentMiss = (s.missedShinies || []).some((e) => now - Number(e?.ts || 0) < 10 * 60_000);
        if (s.status === 'paused' || recentMiss || (s.modeWarnings || []).some((w) => w.severity === 'danger')) state = 'warn';
        else if (state === 'idle' && (s.status === 'connected' || s.status === 'bridge')) state = 'ok';
    }
    return state;
}

const TRAY_DOT = { ok: [16, 185, 129], warn: [245, 158, 11], error: [239, 68, 68], idle: [100, 116, 139] };

function trayIconFor(state) {
    if (trayIconCache.has(state)) return trayIconCache.get(state);
    const baseIcon = getAppIcon();
    if (!baseIcon) return null;
    const size = 32;
    const img = baseIcon.resize({ width: size, height: size, quality: 'best' });
    const buf = Buffer.from(img.toBitmap());
    const [r, g, b] = TRAY_DOT[state] || TRAY_DOT.idle;
    const cx = size - 8;
    const cy = size - 8;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            if (d > 8) continue;
            const i = (y * size + x) * 4; // BGRA
            if (d > 6.2) {
                buf[i] = 12; buf[i + 1] = 13; buf[i + 2] = 17; buf[i + 3] = 255;
            } else {
                buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = 255;
            }
        }
    }
    const out = nativeImage.createFromBitmap(buf, { width: size, height: size });
    trayIconCache.set(state, out);
    return out;
}

function updateTrayState(snaps) {
    if (!tray || tray.isDestroyed()) return;
    const state = overallTrayState(snaps);
    if (state !== trayStateKey) {
        trayStateKey = state;
        const img = trayIconFor(state);
        if (img && !img.isEmpty()) {
            try { tray.setImage(img); } catch { /* ignore */ }
        }
    }
    refreshTrayMenu(snaps);
}

function startSoundWatcher() {
    if (soundTimer) return;
    soundStartedAt = Date.now();
    soundTimer = setInterval(() => {
        try { alertTick(); } catch { /* ignore */ }
    }, SOUND_TICK_MS);
    soundTimer.unref?.();
}

function stopSoundWatcher() {
    if (soundTimer) clearInterval(soundTimer);
    soundTimer = null;
}


// ===== Janelas soltas (pop-out de painel) e mini-HUD =====
const popoutWindows = new Map(); // painel -> janela
let miniHudWindow = null;
const POPOUT_PANELS = new Set(['overview', 'automation', 'connections', 'lives', 'activity']);

function hubWindowPrefs() {
    return {
        preload: join(HERE, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: true,
    };
}

function openPopout(panel, account) {
    const key = POPOUT_PANELS.has(panel) ? panel : 'activity';
    const acc = ACCOUNT_IDS.includes(Number(account)) ? Number(account) : 1;
    const existing = popoutWindows.get(key);
    if (existing && !existing.isDestroyed()) {
        existing.webContents.send('hub:focus-account', acc);
        existing.show();
        existing.focus();
        return { ok: true };
    }
    const icon = getAppIcon();
    const win = new BrowserWindow({
        width: key === 'overview' ? 560 : 520,
        height: 760,
        minWidth: 380,
        minHeight: 360,
        autoHideMenuBar: true,
        show: false,
        backgroundColor: windowBackground(),
        title: 'Nexo PokeBot',
        ...(icon ? { icon } : {}),
        webPreferences: hubWindowPrefs(),
    });
    showWhenReady(win);
    popoutWindows.set(key, win);
    win.on('closed', () => {
        if (popoutWindows.get(key) === win) popoutWindows.delete(key);
        scheduleEcoHubRelease(); // ela segurava a liberação do Hub na bandeja
    });
    void win.loadFile(join(HERE, 'renderer.html'), { query: { popout: key, acc: String(acc) } })
        .catch((err) => console.warn('[window] load failed:', err?.message || err));
    return { ok: true };
}

function toggleMiniHud(force = null) {
    const want = force == null ? !miniHudWindow : Boolean(force);
    if (!want) {
        if (miniHudWindow && !miniHudWindow.isDestroyed()) miniHudWindow.close();
        miniHudWindow = null;
        lastTraySignature = '';
        refreshTrayMenu();
        return false;
    }
    if (miniHudWindow && !miniHudWindow.isDestroyed()) {
        miniHudWindow.show();
        return true;
    }
    const icon = getAppIcon();
    const win = new BrowserWindow({
        width: 340,
        height: 176,
        minWidth: 260,
        minHeight: 90,
        frame: false,
        resizable: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        transparent: false,
        show: false,
        backgroundColor: windowBackground(),
        title: 'Nexo PokeBot Mini-HUD',
        ...(icon ? { icon } : {}),
        webPreferences: hubWindowPrefs(),
    });
    showWhenReady(win);
    win.setAlwaysOnTop(true, 'floating');
    miniHudWindow = win;
    win.on('closed', () => {
        if (miniHudWindow === win) miniHudWindow = null;
        scheduleEcoHubRelease();
        lastTraySignature = '';
        refreshTrayMenu();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:minihud-state', false);
    });
    void win.loadFile(join(HERE, 'minihud.html'))
        .catch((err) => console.warn('[window] load failed:', err?.message || err));
    lastTraySignature = '';
    refreshTrayMenu();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:minihud-state', true);
    return true;
}

function closeExtraWindows() {
    for (const win of popoutWindows.values()) {
        try { if (!win.isDestroyed()) win.destroy(); } catch { /* ignore */ }
    }
    popoutWindows.clear();
    try { if (miniHudWindow && !miniHudWindow.isDestroyed()) miniHudWindow.destroy(); } catch { /* ignore */ }
    miniHudWindow = null;
}

function startLiveWatchManager() {
    if (liveWatchTimer) return;
    liveWatchTimer = setInterval(() => {
        try { liveWatchTick(); } catch { /* ignore */ }
    }, LIVE_WATCH_TICK_MS);
    liveWatchTimer.unref?.();
}

function stopLiveWatchJobs() {
    if (liveWatchTimer) {
        clearInterval(liveWatchTimer);
        liveWatchTimer = null;
    }
    for (const job of liveWatchJobs.values()) {
        try { if (job.win && !job.win.isDestroyed()) job.win.destroy(); } catch { /* ignore */ }
    }
}

const DIRECT_CONTROLLER_ACTIONS = new Set([
    'outland-tier',
    'prey-regions',
    'craft-shiny-egg',
    'claim-all',
    'sacrifice-run',
    'sacrifice-bone',
    'auto-colecao',
    'auto-venda-depot',
    'craft-shiny-stone',
    'craft-mega',
    'open-box',
    'raid-enroll',
    'showdown-enroll',
    'camp-enroll',
    'boss-enter',
    'boss-auto',
    'boss-leave',
    'mistico-enter',
    'safari-enter',
    'gym-info',
    'gym-challenge',
    'bike-equip',
    'bike-craft',
    'bike-fabricar',
    'house-use',
    'house-craft',
    'house-fabricar',
    'team-active',
    'evolve-pokemon',
    'refine-pokemon',
    'zmove-toggle',
    'reduce-level',
    'pvp-save-formation',
    'apply-pvp-team',
    'resume-pvp',
    'sniper-scan-now',
    'sniper-rule-release',
    'native-heal-resume',
    'game-auto-set',
    'game-auto-apply',
    'trainer-step-now',
    'incubator-run',
    'pokemon-mega',
    'tm-apply',
    'team-move',
    'raid-team-auto',
    'raid-team-save',
    'raid-refresh',
    'treino-lutar',
    'market-edit',
    'market-cancel',
    'market-cancel-batch',
    'wiki-economy',
    'bag-discard',
    'use-item',
    'guild-boss-raid',
    'tower-info',
    'tower-enter',
    'tower-leave',
    'tower-ranking',
    'auction-list',
    'auction-arm',
    'auction-stop',
]);

function startJornadaPilot() {
    const storage = createJornadaStorage({ directory: app.getPath('userData'), safeStorage });
    jornadaPilot = createJornadaPilot({
        storage,
        onState(state) {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('hub:jornada-state', state);
        },
        onAlert(alert) {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            if (!(mainWindow.isVisible() && mainWindow.isFocused()) && Notification.isSupported()) {
                try {
                    const notice = new Notification({ title: 'Jornada PokeNex', body: alert.text, silent: true });
                    notice.on('click', () => showMainWindow());
                    notice.show();
                    return;
                } catch { /* usa o aviso no próprio Hub */ }
            }
            mainWindow.webContents.send('hub:jornada-alert', alert);
        }
    });
    void jornadaPilot.restore();
    jornadaTimer = setInterval(() => void jornadaPilot.refresh(), JORNADA_POLL_MS);
    jornadaTimer.unref();
}

function registerIpcHandlers() {
    // Caminho no Windows não diferencia maiúscula: aberto por `c:\...` o Chromium ainda reporta `file:///C:/...`.
    // Sem comparar sem caixa, o Hub recusava as próprias chamadas e ficava sem dados (1.0.36 e 1.0.37).
    const fold = (u) => (process.platform === 'win32' ? String(u || '').toLowerCase() : String(u || ''));
    const rendererUrl = fold(pathToFileURL(join(HERE, 'renderer.html')).href);
    const ownsJornada = (event) => mainWindow && !mainWindow.isDestroyed()
        && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame
        && fold(event.senderFrame?.url) === rendererUrl;
    // Só as telas do próprio Hub (renderer, popouts, mini-HUD em file://) falam com o main. Os três canais
    // do webview do jogo exigem um webview de conta registrado. Antes, qualquer página que chegasse a um
    // contexto com o preload (link arrastado para o Hub, popup herdado) chamava export de sessões, main-sync etc.
    const hubDirUrl = fold(pathToFileURL(HERE).href.replace(/\/?$/, '/'));
    const WEBVIEW_CHANNELS = new Set(['hub:webview-direct-session', 'hub:webview-direct-ws-frame', 'hub:webview-hunt-result']);
    const trustedSender = (channel, event) => {
        const frame = event.senderFrame;
        const mainFrame = event.sender?.mainFrame;
        if (mainFrame && frame && frame !== mainFrame) return false;
        if (WEBVIEW_CHANNELS.has(channel)) return webviewAccByWcId.has(event.sender?.id);
        const url = String(frame?.url || '');
        return fold(url).startsWith(hubDirUrl) && event.sender?.getType?.() !== 'webview';
    };
    const guardIpc = (channel, fn) => (event, ...args) => {
        if (!trustedSender(channel, event)) {
            console.warn(`[Nexo PokeBot] IPC ${channel} recusado de ${String(event.senderFrame?.url || '?').slice(0, 80)}`);
            return undefined;
        }
        if (bootSignalStage !== 'hub') writeBootSignal('hub');
        return fn(event, ...args);
    };
    const ipcHandle = (channel, fn) => {
        const guarded = guardIpc(channel, fn);
        return ipcMain.handle(channel, async (event, ...args) => {
            try {
                return await guarded(event, ...args);
            } catch (err) {
                console.error(`[Nexo PokeBot] IPC handle ${channel} erro:`, err);
                throw err;
            }
        });
    };
    const ipcOn = (channel, fn) => {
        const guarded = guardIpc(channel, fn);
        return ipcMain.on(channel, (event, ...args) => {
            try {
                const res = guarded(event, ...args);
                if (res && typeof res.catch === 'function') {
                    res.catch((err) => console.error(`[Nexo PokeBot] IPC on ${channel} erro:`, err));
                }
            } catch (err) {
                console.error(`[Nexo PokeBot] IPC on ${channel} erro:`, err);
            }
        });
    };
    ipcHandle('hub:jornada-get', (event) => ownsJornada(event) ? jornadaPilot?.get() ?? null : null);
    ipcHandle('hub:jornada-link', (event, connection) => ownsJornada(event) ? jornadaPilot?.connect(connection) ?? null : null);
    ipcHandle('hub:jornada-refresh', (event) => ownsJornada(event) ? jornadaPilot?.refresh() ?? null : null);
    ipcHandle('hub:jornada-unlink', (event) => ownsJornada(event) ? jornadaPilot?.unlink() ?? null : null);
    const hydratedSnapshotSenders = new WeakSet();
    ipcHandle('hub:get-all-snapshots', (ev, opts = {}) => {
        const snaps = getAllSnapshots(opts || {});
        // Só o Hub principal pede `dedupe`: manda o que já tem e recebe de volta só o que mudou.
        if (opts?.dedupe !== true) return snaps;
        const { payload, shippedBytes, fullBytes } = shipSnapshots(snaps, opts.have, { cache: snapshotDeltaCache });
        // A primeira carga de uma janela recém-aberta chega com `have` vazio e sempre baixa o snapshot
        // inteiro; não entra no p95 de delta contínuo para não mascarar o tráfego real nos primeiros 25 s.
        const hasHave = opts.have && typeof opts.have === 'object' && Object.keys(opts.have).length > 0;
        const alreadyHydrated = hydratedSnapshotSenders.has(ev.sender);
        if (hasHave || alreadyHydrated) {
            perf.recordShipped(shippedBytes, fullBytes);
        }
        hydratedSnapshotSenders.add(ev.sender);
        return payload;
    });
    ipcHandle('hub:get-perf', () => perf.read());
    ipcHandle('hub:inspect-shiny', async (_ev, { account, entry } = {}) => {
        // O shiny pode ser de qualquer conta do Hub: a que tem o Pokémon responde; senão, a conta ativa.
        let fallback = null;
        for (const acc of ACCOUNT_IDS) {
            const ctrl = servers.get(acc)?.instance?.controller;
            if (!ctrl?.inspectShiny) continue;
            try {
                const res = await ctrl.inspectShiny(entry || {});
                if (res?.found) return res;
                if (res?.mine || (!fallback && acc === Number(account))) fallback = res;
            } catch { /* conta sem estado ainda */ }
        }
        // Não é de nenhuma conta: pede a ficha ao servidor pela conta ativa e, se ela estiver fora, pelas outras.
        if (entry?.pokemonId) {
            const order = [Number(account), ...ACCOUNT_IDS.filter((a) => a !== Number(account))];
            for (const acc of order) {
                const ctrl = servers.get(acc)?.instance?.controller;
                if (!ctrl?.inspectShiny) continue;
                try {
                    const res = await ctrl.inspectShiny(entry, { fetchRemote: true });
                    if (res?.found) return res;
                    if (!fallback || acc === Number(account)) fallback = res;
                } catch { /* conta sem conexão */ }
            }
        }
        return fallback;
    });
    ipcHandle('hub:get-advisor', (_ev, { account } = {}) => servers.get(Number(account))?.instance?.controller?.getAdvisor?.() || null);
    ipcHandle('hub:price-pokemon', (_ev, { account, query } = {}) => servers.get(Number(account))?.instance?.controller?.pricePokemon?.(query) || null);
    ipcHandle('hub:compare-pokemon', (_ev, { account, candidate } = {}) => servers.get(Number(account))?.instance?.controller?.comparePokemon?.(candidate) || null);
    ipcHandle('hub:guide-pvp-sim', (_ev, { account, query } = {}) => servers.get(Number(account))?.instance?.controller?.simulatePvpLevel?.(query) || null);
    ipcHandle('hub:get-item-market', (_ev, { account, days } = {}) => servers.get(Number(account))?.instance?.controller?.getItemMarket?.({ days }) || null);
    ipcHandle('hub:get-price-list', (_ev, { account } = {}) => servers.get(Number(account))?.instance?.controller?.getPriceList?.() || null);
    ipcHandle('hub:set-pokemon-price', (_ev, { account, key, price } = {}) => servers.get(Number(account))?.instance?.controller?.setPokemonPrice?.({ key, price }) || { ok: false, error: 'Conta ainda não carregou' });
    ipcHandle('hub:get-demand-radar', (_ev, { account } = {}) => servers.get(Number(account))?.instance?.controller?.getDemandRadar?.() || null);
    ipcHandle('hub:auto-col-preview', (_ev, { account, rule } = {}) => servers.get(Number(account))?.instance?.controller?.previewAutoCollection?.(rule) ?? null);

    ipcHandle('hub:get-hunts', (_ev, { account } = {}) => {
        const preferred = servers.get(Number(account));
        const preferredList = preferred?.instance?.controller?.getHunts?.() || [];
        if (preferredList.length > 0) return preferredList;
        for (const entry of servers.values()) {
            const list = entry.instance?.controller?.getHunts?.() || [];
            if (list.length > 0) return list;
        }
        return [];
    });

    ipcHandle('hub:get-sniper-catalogs', (_ev, { account } = {}) => servers.get(Number(account))?.instance?.controller?.getSniperCatalogs?.() || null);

    ipcHandle('hub:get-webview-preload', () => pathToFileURL(join(HERE, 'webview-preload.cjs')).href);

    ipcHandle('hub:action', async (_ev, req = {}) => {
        const { account, action, payload: rawPayload, snapshotScope } = (req && typeof req === 'object') ? req : {};
        const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
        const acc = Number(account);
        const entry = servers.get(acc);
        if (!entry) return { ok: false, error: `Conta ${acc} ainda não está pronta. Tente de novo em instantes.` };
        const { controller, port, token: apiToken } = entry.instance;
        const snapshotsAfterAction = () => {
            invalidateAccountSnapCache(acc);
            const snaps = getAllSnapshots({
                activeAccount: snapshotScope?.activeAccount ?? acc,
                settingsAccount: snapshotScope?.settingsAccount,
                liteOnly: snapshotScope?.liteOnly === true,
            });
            refreshTrayMenu(snaps);
            return shipSnapshots(snaps, snapshotScope?.have, { cache: snapshotDeltaCache }).payload;
        };
        const profileConflict = (setting) => {
            const profile = controller.getBrowserProfileIdentity(setting);
            if (!profile) return null;
            for (const [other, accountEntry] of servers) {
                if (other !== acc && accountEntry.instance.controller.getBrowserProfileIdentity() === profile) {
                    return { ok: false, error: `Este perfil de navegador já está em uso na Conta ${other}.`, snapshots: snapshotsAfterAction() };
                }
            }
            return null;
        };
        const act = String(action || '');
        let ok = true;

        if ((act === 'start' || act === 'reconnect') && controller.usesGameAutomations()) {
            return { ok: false, error: 'Esta conta usa as automações do jogo, que precisam do jogo aberto. Clique em "Abrir jogo".' };
        } else if (act === 'start' || act === 'reconnect') {
            if (entry.attached) {
                entry.attached.onDetach();
                entry.attached = null;
            }
            ok = Boolean(controller.reconnect());
        } else if (act === 'pause') {
            controller.pause({ byUser: true });
        } else if (act === 'set-hunt') {
            ok = controller.setHunt(payload.slug);
        } else if (act === 'go-center') {
            ok = controller.triggerAction('go-center');
        } else if (act === 'cancel-pending-hunt') {
            ok = controller.triggerAction('cancel-pending-hunt');
        } else if (act === 'set-config') {
            const config = (payload.config && typeof payload.config === 'object') ? payload.config : payload;
            if (Object.hasOwn(config, 'browserProfile')) {
                const conflict = profileConflict(config.browserProfile);
                if (conflict) return conflict;
            }
            try {
                controller.updateConfig(config);
            } catch (err) {
                return {
                    ok: false,
                    error: err?.message || 'Não foi possível salvar a configuração.',
                    snapshots: snapshotsAfterAction(),
                };
            }
        } else if (act === 'restock-now') {
            ok = controller.triggerAction('restock');
        } else if (act === 'claim-pass') {
            ok = controller.triggerAction('pass');
        } else if (act === 'roll-prey') {
            ok = controller.triggerAction('prey');
        } else if (act === 'heal-now') {
            ok = controller.triggerAction('heal');
        } else if (act === 'reload-session') {
            const conflict = profileConflict();
            if (conflict) return conflict;
            ok = controller.triggerAction('reload-session');
        } else if (act === 'cancel-login') {
            ok = controller.triggerAction('cancel-login');
        } else if (act === 'run-lives') {
            ok = controller.triggerAction('run-lives');
        } else if (act === 'refresh-lives') {
            ok = controller.triggerAction('refresh-lives');
        } else if (act === 'reset-stats') {
            ok = controller.triggerAction('reset-stats', payload);
        } else if (act === 'refresh-topcatch') {
            ok = controller.triggerAction('refresh-topcatch');
        } else if (act === 'login-twitch') {
            ok = controller.startLogin('twitch', { interactive: payload.interactive === true });
        } else if (act === 'login-kick') {
            ok = controller.startLogin('kick', { interactive: payload.interactive === true });
        } else if (act === 'login-pokeidle') {
            const conflict = profileConflict();
            if (conflict) return conflict;
            ok = controller.startLogin('pokeidle', {
                interactive: payload.interactive === true,
                forceBrowser: payload.forceBrowser === true,
                useReferral: payload.useReferral === true,
            });
        } else if (act === 'open-lives') {
            ok = await controller.openLives(payload.url);
        } else if (act === 'open-live-chat') {
            ok = typeof payload.url === 'string' && await controller.openLives(payload.url, { chatOnly: true });
        } else if (act === 'open-vote') {
            ok = await controller.openVote();
        } else if (act === 'apply-support-referral') {
            return controller.applySupportReferral(payload.expectedNick);
        } else if (act === 'open-vote-embedded') {
            ok = await openEmbeddedVotePopup(acc);
        } else if (act === 'open-twitch-chest-embedded') {
            ok = await openEmbeddedTwitchChestPopup(acc, payload.channel);
        } else if (act === 'follow-kick') {
            ok = await openEmbeddedKickFollowPopup(acc, payload.channel);
        } else if (act === 'claim-twitch-chest') {
            const res = await claimTwitchChestFromHud(acc, payload.channel);
            const snapshots = snapshotsAfterAction();
            return { ...res, snapshots };
        } else if (act === 'refresh-vote') {
            await controller.refreshVoteStatus({ force: true });
            ok = true;
        } else if (act === 'open-extensions') {
            ok = await controller.openPanel(port, { extensions: true });
        } else if (act === 'open-panel') {
            ok = await controller.openPanel(port, { token: apiToken });
        } else if (act === 'open-game') {
            ok = await controller.openGame();
        } else if (act === 'import-session') {
            const imported = controller.importSession(payload || {});
            if (!imported?.ok) {
                return { ok: false, error: imported?.error || 'Sessão inválida', snapshots: snapshotsAfterAction() };
            }
            ok = true;
        } else if (act === 'import-live-tokens') {
            const imported = controller.importLiveTokens(payload || {});
            if (!imported?.ok) {
                return { ok: false, error: imported?.error || 'Tokens inválidos', snapshots: snapshotsAfterAction() };
            }
            ok = true;
        } else if (act === 'clear-webview-data') {
            const ses = session.fromPartition(`persist:conta${acc}`);
            await ses.clearStorageData();
            await ses.clearCache();
            ok = true;
        } else if (DIRECT_CONTROLLER_ACTIONS.has(act)) {
            ok = Boolean(controller.triggerAction(act, payload));
        } else {
            return { ok: false, error: `Ação desconhecida: ${act}` };
        }

        const snapshots = snapshotsAfterAction();
        return { ok, snapshots };
    });

    // Resposta síncrona: a página do jogo precisa saber disso antes de abrir a conexão dela.
    ipcMain.on('hub:webview-game-automations', (event) => {
        const entry = servers.get(webviewAccByWcId.get(event.sender?.id));
        event.returnValue = entry ? entry.instance.controller.usesGameAutomations() : true;
    });

    ipcHandle('hub:webview-attach', (_ev, req = {}) => {
        const { account } = (req && typeof req === 'object') ? req : {};
        const acc = Number(account);
        const entry = servers.get(acc);
        if (!entry) return { ok: false, error: 'Conta inválida.' };

        if (entry.attached) {
            const prev = entry.attached;
            entry.attached = null;
            try { prev.onDetach?.(); } catch { /* ignore */ }
        }

        const { controller } = entry.instance;
        const seedSession = controller.getRawSession();
        const bridgeId = nextBridgeId++;

        const bridge = {
            isReady: () => Boolean(entry.attached && entry.attached.bridgeId === bridgeId && mainWindow && !mainWindow.isDestroyed()),
            send: (frame) => {
                if (!bridge.isReady()) return false;
                const rawJson = JSON.stringify(frame);
                const wc = webviewContentsByAcc.get(acc);
                if (wc && !wc.isDestroyed()) {
                    wc.send('pb-direct-ws-send', rawJson);
                    return true;
                }
                mainWindow.webContents.send('hub:webview-send', { account: acc, rawJson });
                return true;
            },
            setGameAutomations: (on) => {
                const wc = webviewContentsByAcc.get(acc);
                if (wc && !wc.isDestroyed()) wc.send('pb-direct-game-automations', on === true);
            },
            readHuntGuide: (metric) => new Promise((resolveQuery) => {
                if (!bridge.isReady()) {
                    resolveQuery(null);
                    return;
                }
                const qid = nextHuntQueryId++;
                const timer = setTimeout(() => {
                    pendingHuntQueries.delete(qid);
                    resolveQuery(null);
                }, 4000);
                pendingHuntQueries.set(qid, {
                    acc,
                    resolve: (val) => {
                        clearTimeout(timer);
                        resolveQuery(val ?? null);
                    },
                });
                const wc = webviewContentsByAcc.get(acc);
                if (wc && !wc.isDestroyed()) {
                    wc.send('pb-direct-read-hunt', { metric, queryId: qid });
                } else {
                    mainWindow.webContents.send('hub:webview-read-hunt', { account: acc, metric, queryId: qid });
                }
            }),
            close: () => {
                if (entry.attached?.bridgeId === bridgeId) {
                    entry.attached = null;
                    clearPendingHuntQueries(acc);
                }
            },
        };

        const hooks = controller.attachExternalBridge(bridge, { waitForWelcome: true });
        entry.attached = { bridgeId, ...hooks };
        invalidateAccountSnapCache(acc);
        refreshTrayMenu();
        return { ok: true, bridgeId, seedSession };
    });

    ipcHandle('hub:webview-detach', (_ev, { account, startHeadless = false, crashed = false, snapshotScope } = {}) => {
        const acc = Number(account);
        const entry = servers.get(acc);
        if (!entry) return { ok: false };
        if (startHeadless && !entry.instance.controller.getRawSession()) {
            return { ok: false, error: 'Entre no jogo uma vez antes de passar para o Modo Eco.' };
        }
        if (entry.attached) {
            const { onDetach } = entry.attached;
            entry.attached = null;
            clearPendingHuntQueries(acc);
            onDetach({ crashed: crashed === true });
        }
        const headlessStarted = startHeadless && !entry.instance.controller.usesGameAutomations() ? entry.instance.controller.start() !== false : false;
        invalidateAccountSnapCache(acc);
        const snaps = getAllSnapshots({
            activeAccount: snapshotScope?.activeAccount ?? acc,
            settingsAccount: snapshotScope?.settingsAccount,
            liteOnly: snapshotScope?.liteOnly === true,
        });
        refreshTrayMenu(snaps);
        const snapshots = shipSnapshots(snaps, snapshotScope?.have, { cache: snapshotDeltaCache }).payload;
        return { ok: true, snapshots, headlessStarted };
    });

    ipcOn('hub:webview-ws-frame', (_ev, { account, raw } = {}) => {
        const entry = servers.get(Number(account));
        if (entry?.attached?.onFrame && typeof raw === 'string') {
            perf.recordWsFrame();
            entry.attached.onFrame(raw);
        }
    });

    ipcOn('hub:webview-direct-ws-frame', (ev, raw) => {
        const acc = webviewAccByWcId.get(ev.sender?.id);
        if (!acc || typeof raw !== 'string') return;
        perf.recordWsFrame();
        const entry = servers.get(acc);
        if (entry?.attached?.onFrame) entry.attached.onFrame(raw);
    });

    ipcOn('hub:webview-session', (_ev, { account, session: rawSess } = {}) => {
        const entry = servers.get(Number(account));
        if (entry?.instance?.controller && rawSess) {
            entry.instance.controller.syncWebviewSession?.(rawSess);
        }
    });

    ipcOn('hub:webview-direct-session', (ev, rawSess) => {
        const acc = webviewAccByWcId.get(ev.sender?.id);
        if (!acc || !rawSess) return;
        servers.get(acc)?.instance?.controller?.syncWebviewSession?.(rawSess);
    });

    ipcHandle('hub:bell-missed', () => {
        const list = missedBells;
        missedBells = [];
        return list;
    });
    ipcHandle('hub:tray-eco-reopen', () => trayEco.takeReopen());
    ipcOn('hub:eco-total', (_ev, on) => setHubEcoTotal(on === true));
    ipcOn('hub:webview-visibility', (_ev, { accounts } = {}) => {
        visibleWebviewAccounts = new Set((Array.isArray(accounts) ? accounts : []).map(Number).filter((a) => ACCOUNT_IDS.includes(a)));
        syncWebviewThrottling();
    });

    ipcOn('hub:webview-hunt-result', (ev, { queryId, result } = {}) => {
        const entry = pendingHuntQueries.get(queryId);
        if (!entry) return;
        const senderAcc = webviewAccByWcId.get(ev.sender?.id);
        const isMainHost = Boolean(mainWindow && !mainWindow.isDestroyed() && ev.sender === mainWindow.webContents);
        if (!isMainHost && senderAcc !== entry.acc) return;
        pendingHuntQueries.delete(queryId);
        entry.resolve(result ?? null);
    });

    ipcHandle('hub:window-minimize-tray', () => {
        if (mainWindow && !mainWindow.isDestroyed() && tray) {
            mainWindow.hide();
            return true;
        }
        mainWindow?.minimize();
        return false;
    });

    ipcHandle('hub:awake-get', () => awakeId !== null);
    // Caminho fixo no main: o renderer só pede, nunca escolhe o arquivo.
    ipcHandle('hub:crash-log-show', () => {
        if (!existsSync(CRASH_LOG_PATH)) return { ok: false };
        shell.showItemInFolder(CRASH_LOG_PATH);
        return { ok: true };
    });

    ipcHandle('hub:diagnostics', () => {
        let crashLog = '';
        try { crashLog = readFileSync(CRASH_LOG_PATH, 'utf8'); } catch { /* sem erros registrados */ }
        return buildDiagnostics({
            version: installedVersion,
            electron: process.versions.electron,
            windows: process.getSystemVersion(),
            uptimeSec: process.uptime(),
            memoryMb: perf.read().memory?.Total,
            accounts: getAllSnapshots(),
            crashLog,
            privates: [basename(homedir()), process.env.COMPUTERNAME],
        });
    });

    ipcHandle('hub:awake-set', (_ev, enabled) => setKeepAwake(Boolean(enabled)));

    ipcHandle('hub:mintray-set', (_ev, enabled) => {
        minToTray = Boolean(enabled);
        return minToTray;
    });

    ipcHandle('hub:theme-set', (_ev, theme) => setSavedTheme(theme));

    ipcHandle('hub:performance-get', () => performancePrefs());
    ipcHandle('hub:performance-set', (_ev, patch) => {
        if (patch && Object.hasOwn(patch, 'gameFps')) setGameFps(patch.gameFps);
        if (patch && Object.hasOwn(patch, 'ecoOnTray')) setEcoOnTray(patch.ecoOnTray);
        const look = Object.fromEntries(['unfocusedLite', 'gameGlow'].filter((k) => patch && Object.hasOwn(patch, k)).map((k) => [k, patch[k] === true]));
        if (Object.keys(look).length) setGameLook(look);
        if (patch && Object.hasOwn(patch, 'closeAction')) setCloseAction(patch.closeAction);
        return performancePrefs();
    });

    ipcHandle('hub:autostart-get', () => getAutoStartState());

    ipcHandle('hub:autostart-set', (_ev, opts = {}) => applyAutoStartState(opts));

    ipcHandle('hub:popout', (_ev, { panel, account } = {}) => openPopout(String(panel || ''), account));
    ipcHandle('hub:minihud-toggle', (_ev, force) => toggleMiniHud(typeof force === 'boolean' ? force : null));
    ipcHandle('hub:minihud-state', () => Boolean(miniHudWindow));
    ipcHandle('hub:minihud-close', () => toggleMiniHud(false));
    ipcHandle('hub:show-main', (_ev, account) => {
        showMainWindow(ACCOUNT_IDS.includes(Number(account)) ? Number(account) : null);
        return true;
    });
    ipcHandle('hub:sound-get', () => publicSoundCfg());
    ipcHandle('hub:sound-set', (_ev, patch = {}) => {
        if (!patch || typeof patch !== 'object') patch = {};
        if (!soundCfg.events || typeof soundCfg.events !== 'object' || Array.isArray(soundCfg.events)) {
            soundCfg.events = {};
        }
        if (typeof patch.enabled === 'boolean') soundCfg.enabled = patch.enabled;
        if (patch.volume != null && Number.isFinite(Number(patch.volume))) soundCfg.volume = Math.min(1, Math.max(0, Number(patch.volume)));
        if (patch.gameVolume != null && Number.isFinite(Number(patch.gameVolume))) soundCfg.gameVolume = Math.min(1, Math.max(0, Number(patch.gameVolume)));
        if (patch.event && SOUND_EVENTS.includes(patch.event) && typeof patch.eventEnabled === 'boolean') {
            soundCfg.events[patch.event] = { ...(soundCfg.events[patch.event] || {}), enabled: patch.eventEnabled };
        }
        if (patch.event && SOUND_EVENTS.includes(patch.event) && patch.eventVolume != null && Number.isFinite(Number(patch.eventVolume))) {
            soundCfg.events[patch.event] = {
                ...(soundCfg.events[patch.event] || {}),
                volume: Math.min(1, Math.max(0, Number(patch.eventVolume))),
            };
        }
        if (patch.event && SOUND_EVENTS.includes(patch.event) && ['toast', 'os', 'bell'].includes(patch.channel) && typeof patch.value === 'boolean') {
            soundCfg.events[patch.event] = { ...(soundCfg.events[patch.event] || {}), [patch.channel]: patch.value };
        }
        saveSoundCfg();
        broadcastSoundCfg(null);
        return publicSoundCfg();
    });
    ipcHandle('hub:sound-link', async (_ev, { event, url } = {}) => {
        const res = await setSoundFromLink(String(event || ''), String(url || ''));
        if (res?.ok) broadcastSoundCfg(String(event || ''));
        return res;
    });
    ipcHandle('hub:sound-reset', (_ev, { event } = {}) => {
        if (SOUND_EVENTS.includes(event)) {
            if (!soundCfg.events || typeof soundCfg.events !== 'object' || Array.isArray(soundCfg.events)) {
                soundCfg.events = {};
            }
            removeSoundFile(soundCfg.events[event]?.file);
            const prev = soundCfg.events[event] || {};
            soundCfg.events[event] = { ...defaultSoundCfg().events[event], enabled: prev.enabled !== false, toast: prev.toast !== false, os: prev.os !== false, bell: prev.bell !== false };
            saveSoundCfg();
            broadcastSoundCfg(event);
        }
        return publicSoundCfg();
    });
    ipcHandle('hub:sound-data', (_ev, { event } = {}) => soundDataUrl(String(event || '')));

    // Abre o .bat de recuperação (importa as sessões do PokeIdleMulti/IdleDeck/PokeGrid). Ele fecha o Nexo,
    // grava na pasta de dados e oferece reabrir.
    ipcHandle('hub:recover-sessions', async () => {
        const bat = join(ROOT, 'Recuperar Sessoes Nexo PokeBot.bat');
        if (!existsSync(bat)) return { ok: false, error: 'O arquivo "Recuperar Sessoes Nexo PokeBot.bat" não está na pasta do app.' };
        const err = await shell.openPath(bat);
        return err ? { ok: false, error: err } : { ok: true };
    });
    ipcHandle('hub:update-get-state', () => updateState);
    ipcHandle('hub:update-check', () => runManualUpdateCheck());
    ipcHandle('hub:update-install', () => runUpdateInstall());
    ipcHandle('hub:mainsync-set', async (_ev, enabled) => {
        const on = setMainSyncEnabled(ROOT, enabled === true);
        patchUpdateState({ mainSyncEnabled: on, mainReady: on ? mainReadyFromState() : null, mainBlocked: '' });
        if (on) void runMainSync();
        return updateState;
    });

    ipcHandle('hub:open-external', async (_ev, url, account = 1) => {
        try {
            const parsed = new URL(String(url));
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                const isLiveHost = /(?:^|\.)(?:twitch\.tv|kick\.com)$/i.test(parsed.hostname);
                const ctrl = servers.get(Number(account) || 1)?.instance?.controller;
                if (ctrl?.openExternalUrl) {
                    const opened = await ctrl.openExternalUrl(parsed.toString(), { forLives: isLiveHost }).catch(() => false);
                    if (opened) return true;
                }
                return shell.openExternal(parsed.toString()).then(() => true).catch(() => false);
            }
        } catch {
            // URL invalida
        }
        return false;
    });

    ipcHandle('hub:mobile-sync-state', () => {
        if (mobileSyncServer) mobileFirewall.refresh(mobileSyncServer.getPairingInfo().port);
        return getMobileSyncState();
    });

    ipcHandle('hub:mobile-firewall-allow', async () => {
        if (!mobileSyncServer) return { ok: false, reason: 'off', state: getMobileSyncState() };
        const res = await mobileFirewall.allow(mobileSyncServer.getPairingInfo().port);
        return { ...res, state: getMobileSyncState() };
    });

    ipcHandle('hub:mobile-sync-start', async () => {
        try {
            await startPcMobileSyncServer();
            mobilePrefs.write({ enabled: true });
            return { ok: true, state: getMobileSyncState() };
        } catch (err) {
            return { ok: false, error: err?.message || 'Falha ao iniciar servidor Celular.', state: getMobileSyncState() };
        }
    });

    ipcHandle('hub:mobile-sync-stop', async () => {
        await stopPcMobileSyncServer();
        mobilePrefs.write({ enabled: false });
        return { ok: true, state: getMobileSyncState() };
    });

    ipcHandle('hub:remote-access-start', () => ({ ...remoteAccess.enable(), state: getMobileSyncState() }));

    ipcHandle('hub:remote-access-stop', async () => ({ ...await remoteAccess.disable(), state: getMobileSyncState() }));

    ipcHandle('hub:mobile-sync-regen-pin', () => {
        mobileSyncServer?.regenerateCredentials();
        return { ok: true, state: getMobileSyncState() };
    });

    ipcHandle('hub:daily-summary-set', (_ev, { enabled, time } = {}) => {
        const ok = mobilePrefs.write({ dailySummary: enabled, dailySummaryTime: time });
        dailySummaryPrefs = null;
        dailySummary.reschedule();
        return { ok, state: getMobileSyncState() };
    });

    ipcHandle('hub:mobile-push-test', async () => {
        if (!mobilePushNotifier) return { ok: false, error: 'O acesso pelo celular está desligado.' };
        return mobilePushNotifier.sendTestPush();
    });

    ipcHandle('hub:mobile-sync-export', async (_ev, { pauseSource = false, accounts = ACCOUNT_IDS } = {}) => {
        const filtered = Array.isArray(accounts) ? accounts.map(Number).filter((a) => ACCOUNT_IDS.includes(a)) : [];
        const targetAccounts = filtered.length ? filtered : ACCOUNT_IDS;
        if (pauseSource) {
            await releaseAccountsForMobileHandoff(targetAccounts, { pauseHeadless: true });
        }
        const bundle = exportSyncBundle(getControllersMap(), { source: 'pc', accounts: targetAccounts });
        return {
            ok: true,
            json: JSON.stringify(bundle, null, 2),
            bundle,
            snapshots: shipSnapshots(getAllSnapshots(), undefined, { cache: snapshotDeltaCache }).payload,
        };
    });

    ipcHandle('hub:mobile-sync-import', async (_ev, { json, bundle, autoStart = false, overwriteConfig = true } = {}) => {
        let parsed = bundle;
        if (!parsed && typeof json === 'string') {
            const trimmed = json.trim();
            if (!trimmed) {
                return {
                    ok: false,
                    error: 'Cole primeiro o texto copiado no app do celular.',
                    snapshots: shipSnapshots(getAllSnapshots(), undefined, { cache: snapshotDeltaCache }).payload,
                };
            }
            try {
                parsed = JSON.parse(trimmed);
            } catch {
                return {
                    ok: false,
                    error: 'O texto colado não é uma cópia válida do celular.',
                    snapshots: shipSnapshots(getAllSnapshots(), undefined, { cache: snapshotDeltaCache }).payload,
                };
            }
        }
        const res = importSyncBundle(getControllersMap(), parsed, {
            overwriteConfig: overwriteConfig !== false,
            autoStart: autoStart === true,
            log: (msg) => console.log('[mobile-sync]', msg),
        });
        refreshTrayMenu();
        return { ...res, snapshots: shipSnapshots(getAllSnapshots(), undefined, { cache: snapshotDeltaCache }).payload };
    });

    ipcHandle('hub:local-plugin', async (_ev, req) => {
        if (!localPluginApi || typeof localPluginApi.handle !== 'function') return { ok: false, enabled: false };
        return localPluginApi.handle(String(req?.action || ''), req?.payload ?? null);
    });
}

let localPluginApi = null;
async function loadLocalPlugin() {
    const candidates = [
        join(ROOT, 'local-plugins', 'index.mjs'),
        join(homedir(), '.nexo-pokebot', 'local-plugins', 'index.mjs'),
    ];
    const entry = candidates.find((p) => existsSync(p));
    if (!entry) return;
    try {
        const mod = await import(pathToFileURL(entry).href);
        if (typeof mod?.initLocalPlugin === 'function') {
            localPluginApi = await mod.initLocalPlugin({ rootDir: ROOT, net, fetchImpl: (u, o) => net.fetch(u, o) });
        }
    } catch {
        localPluginApi = null;
    }
}

async function createMainWindow({ forceShow = false } = {}) {
    const icon = getAppIcon();
    mainWindow = new BrowserWindow({
        width: 1480,
        height: 880,
        minWidth: 1020,
        minHeight: 680,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: windowBackground(), // --bg do tema salvo (padrão marinho: #0c1420): sem flash de outra cor ao abrir
        title: 'Nexo PokeBot',
        ...(icon ? { icon } : {}),
        webPreferences: {
            webviewTag: true,
            preload: join(HERE, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            // Mantem o renderer ativo para tocar alertas sonoros mesmo minimizado na bandeja ou atras do jogo
            backgroundThrottling: false,
            // o alerta sonoro precisa tocar com o Hub minimizado, sem clique antes
            autoplayPolicy: 'no-user-gesture-required',
        },
    });

    const startHidden = !forceShow && shouldStartHidden(process.argv, { hasTray: Boolean(tray) });
    if (startHidden) {
        hubWindowVisible = false;
        syncWebviewThrottling();
    } else {
        hubWindowVisible = true;
        trayEco.setOnScreen(true);
    }

    mainWindow.once('ready-to-show', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (!startHidden) mainWindow.show();
    });

    mainWindow.on('minimize', () => {
        if (minToTray && tray) {
            mainWindow.hide();
        }
    });

    // Com backgroundThrottling desligado (alertas sonoros), a página nunca fica "hidden": avisa o
    // renderer quando a janela sai da tela, para ele desenhar menos sem parar os alertas.
    const sendHubVisibility = () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const onScreen = mainWindow.isVisible() && !mainWindow.isMinimized();
        hubWindowVisible = onScreen;
        syncWebviewThrottling();
        scheduleEcoHubRelease();
        trayEco.setOnScreen(onScreen || !tray);
        if (!onScreen) powerGuard.reapply();
        mainWindow.webContents.send('hub:visibility', onScreen);
    };
    for (const ev of ['minimize', 'restore', 'hide', 'show']) mainWindow.on(ev, sendHubVisibility);
    mainWindow.on('focus', () => setHubFocused(true));
    mainWindow.on('blur', () => setHubFocused(false));

    mainWindow.on('close', (ev) => {
        if (isQuitting) {
            closeExtraWindows();
            return;
        }
        ev.preventDefault();
        void closeFlow.request('window');
    });
    mainWindow.on('query-session-end', () => { sessionQueryAt = Date.now(); });
    // O Windows encerra sem emitir before-quit: sem isto, a limpeza e as gravações pendentes se perdem
    mainWindow.on('session-end', () => {
        isQuitting = true;
        app.quit();
    });

    mainWindow.webContents.on('did-finish-load', () => {
        if (localPluginApi?.attachWindow && mainWindow && !mainWindow.isDestroyed()) {
            void localPluginApi.attachWindow(mainWindow);
        }
    });

    await mainWindow.loadFile(join(HERE, 'renderer.html'));
    if (startHidden) {
        sendHubVisibility();
    } else if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
    }
}

app.on('second-instance', (_ev, argv) => {
    if (Array.isArray(argv) && argv.includes(QUIT_ARG)) {
        isQuitting = true;
        app.quit(); // before-quit cancela a pergunta de fechamento e grava o que falta
        return;
    }
    showMainWindow();
});

let huntSyncTimer = null;
let warmSoundsTimer = null;
let avisosBootTimer = null;
let cacheTrimTimer = null;
let cleanedUp = false;
app.on('before-quit', (ev) => {
    isQuitting = true;
    if (cleanedUp) return;
    ev.preventDefault();
    cleanedUp = true;
    closeFlow.cancel();
    powerGuard.stop();
    if (jornadaTimer) clearInterval(jornadaTimer);
    jornadaTimer = null;
    if (catalogTimer) clearInterval(catalogTimer);
    catalogTimer = null;
    jornadaPilot?.close();
    if (awakeId !== null) {
        try { powerSaveBlocker.stop(awakeId); } catch { /* ignore */ }
        awakeId = null;
    }
    stopAutoChestWatcher();
    stopLiveWatchJobs();
    stopSoundWatcher();
    try { perf.stop(); } catch { /* ignore */ }
    if (trayTimer) {
        clearInterval(trayTimer);
        trayTimer = null;
    }
    if (huntSyncTimer) {
        clearInterval(huntSyncTimer);
        huntSyncTimer = null;
    }
    if (warmSoundsTimer) {
        clearTimeout(warmSoundsTimer);
        warmSoundsTimer = null;
    }
    if (avisosBootTimer) {
        clearTimeout(avisosBootTimer);
        avisosBootTimer = null;
    }
    if (cacheTrimTimer) {
        clearTimeout(cacheTrimTimer);
        cacheTrimTimer = null;
    }
    for (const timer of accountBootTimers) clearTimeout(timer);
    accountBootTimers.clear();
    if (tray && !tray.isDestroyed()) {
        try { tray.destroy(); } catch { /* ignore */ }
        tray = null;
    }
    closeExtraWindows();
    const closing = [...servers.values()].map((entry) => entry.instance.close().catch(() => {}));
    servers.clear();
    dailySummary.flush();
    mobilePushNotifier?.close();
    mobilePushNotifier = null;
    closing.push(remoteAccess.shutdown({ waitFarewell: true }));
    if (mobileSyncServer) {
        const syncSrv = mobileSyncServer;
        mobileSyncServer = null;
        closing.push(syncSrv.close().catch(() => {}));
    }
    for (const popup of actionPopups.values()) {
        try { if (!popup.isDestroyed()) popup.destroy(); } catch { /* ignore */ }
    }
    actionPopups.clear();
    clearPendingHuntQueries();
    if (updateBootTimer) clearTimeout(updateBootTimer);
    if (updateCheckTimer) clearInterval(updateCheckTimer);
    if (mainSyncTimer) clearInterval(mainSyncTimer);
    avisosAbort?.abort();
    try { sharedHuntGuide?.dispose?.(); } catch { /* ignore */ }
    try { sharedHuntHistory?.flush?.(); } catch { /* ignore */ }
    Promise.race([
        Promise.allSettled(closing),
        new Promise((resolveWait) => setTimeout(resolveWait, 4000)),
    ]).finally(() => app.exit(0));
});

app.on('window-all-closed', () => {
    if (isQuitting) app.quit();
});

registerWebviewSecurity();
registerIpcHandlers();

app.whenReady().then(async () => {
    writeBootSignal('ready');
    if (process.platform === 'win32') {
        removeStaleElectronShortcut({
            appId: APP_USER_MODEL_ID,
            execPath: process.execPath,
            programsDir: join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
            readShortcut: (lnk) => shell.readShortcutLink(lnk),
        });
    }
    // Fica igual ao main antes de abrir as contas (assim ninguém cai no meio do farm).
    if (await bootMainSync()) return;
    await warmMasterKeyAsync();
    restoreStartupRuntimePrefs();
    updateState.mainReady = mainReadyFromState();
    // Script de proxy lento não segura a abertura: a regra entra quando chegar.
    await Promise.race([syncSystemProxy(), new Promise((done) => { setTimeout(done, 1_500); })]);
    deferAccountBoot = true;
    try {
        await Promise.all(ACCOUNT_IDS.map((acc) => startAccountServer(acc)));
        // A primeira leitura espera a abertura do app terminar.
        setTimeout(() => void commandCatalog.refresh(), 20_000).unref();
        catalogTimer = setInterval(() => void commandCatalog.refresh(), CATALOG_POLL_MS);
        catalogTimer.unref();
    } finally {
        deferAccountBoot = false;
    }
    // Degraus de 6 a 15 s entre as contas ativas, para não abrir vários WebSockets do mesmo IP ao mesmo tempo.
    const nextBootDelay = createBootSteps();
    for (const acc of ACCOUNT_IDS) {
        const entry = servers.get(acc);
        const ctrl = entry?.instance?.controller;
        const rawSess = ctrl?.getRawSession?.();
        if (!rawSess?.token || !rawSess?.nick) continue;
        const delayMs = nextBootDelay();
        if (delayMs > 0) {
            const bootTimer = setTimeout(() => {
                accountBootTimers.delete(bootTimer);
                if (isQuitting || entry.attached) return;
                const curStatus = ctrl.getSnapshot({ lite: true, includeHunts: false, advisorLists: false, includeCatalogs: false }).status;
                if (curStatus !== 'disconnected') return;
                ctrl.startOnBoot();
            }, delayMs);
            bootTimer.unref?.();
            accountBootTimers.add(bootTimer);
        } else {
            ctrl.startOnBoot();
        }
    }
    if (mobilePrefs.read().enabled) {
        void startPcMobileSyncServer().catch((err) => {
            console.warn('[mobile-sync] Falha ao iniciar servidor LAN:', err?.message || err);
        });
    }
    await loadHuntExtensionIntoPartitions();
    // Garante o /hunt mesmo para quem nunca instalou a extensão no navegador (roda em segundo plano).
    void syncHuntExtension();
    huntSyncTimer = setInterval(() => void syncHuntExtension(), 6 * 3600_000);
    huntSyncTimer.unref?.();
    setupTray();
    await loadLocalPlugin();
    await createMainWindow();
    startJornadaPilot();
    startAutoChestWatcher();
    startLiveWatchManager();
    startSoundWatcher();
    warmSoundsTimer = setTimeout(() => {
        warmSoundsTimer = null;
        warmDefaultSounds();
    }, 1500);
    warmSoundsTimer.unref?.();
    updateBootTimer = setTimeout(() => {
        updateBootTimer = null;
        void runUpdateCheck();
    }, 6000);
    updateBootTimer.unref?.();
    updateCheckTimer = setInterval(() => {
        void runUpdateCheck();
    }, UPDATE_CHECK_INTERVAL_MS);
    updateCheckTimer.unref?.();
    mainSyncTimer = setInterval(() => void runMainSync(), MAIN_SYNC_INTERVAL_MS);
    mainSyncTimer.unref?.();
    watchSleep({
        monitor: powerMonitor,
        farming: () => ACCOUNT_IDS.filter((acc) => ['connected', 'bridge'].includes(accountStatus(acc))),
        notify: (accounts, text) => {
            const body = awakeId === null ? `${text} Para evitar, ligue "Manter o PC acordado".` : text;
            emitBell('accWarn', accounts[0], body, { farmAlert: { section: 'performance' } });
            // Com o PC suspenso nada sai daqui: a pessoa fica sabendo assim que ele acorda
            pushToPhone('accWarn', accounts[0], 'O PC ficou suspenso', text, 'overview');
        },
    });
    powerMonitor.on('resume', () => remoteAccess.checkNow());
    powerGuard.start();
    avisosBootTimer = setTimeout(() => {
        avisosBootTimer = null;
        startAvisos();
    }, 4000);
    avisosBootTimer.unref?.();
    // Bem depois da abertura, para não disputar disco com as contas entrando
    cacheTrimTimer = setTimeout(() => {
        cacheTrimTimer = null;
        void trimIdleChromeProfiles(DATA_ROOT).catch(() => {});
    }, 90_000);
    cacheTrimTimer.unref?.();
}).catch((err) => {
    console.error('[Nexo PokeBot] Falha ao iniciar:', err);
    isQuitting = true;
    crashRecorder.record('startup', err);
    // Update em teste: sem diálogo, o launcher vê o código de saída e volta para a versão anterior.
    if (!existsSync(join(ROOT, '.pokebot-rollback', 'probation.json'))) {
        dialog.showErrorBox('O Nexo PokeBot não conseguiu abrir', `${redact(err?.message || err)}\n\nDetalhes em:\n${CRASH_LOG_PATH}`);
    }
    app.exit(STARTUP_FAILED_EXIT);
});
