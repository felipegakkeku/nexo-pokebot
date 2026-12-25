// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Acesso de fora de casa: roda o cloudflared oficial, que dá um endereço https temporário ao painel.
// Só o painel passa por ele. O jogo continua saindo direto pela internet de casa.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { open, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { normalizeRemoteUrl } from './remote-beacon.mjs';

export const CLOUDFLARED = Object.freeze({
    version: '2026.12.2',
    url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe',
    sha256: '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264',
    size: 56006800,
});

const TIMINGS = {
    downloadStallMs: 60_000,
    urlWaitMs: 45_000,
    // O endereço novo leva alguns segundos para existir no DNS: perguntar cedo demais só guarda a falha em cache.
    firstCheckMs: 3000,
    verifyEveryMs: 2000,
    verifyWaitMs: 60_000,
    checkTimeoutMs: 8000,
    healthyEveryMs: 60_000,
    unhealthyEveryMs: 15_000,
    stableMs: 10 * 60_000,
    stopWaitMs: 3000,
    backoffMs: [5000, 15_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000],
};
// A Cloudflare respondeu, mas sem achar o PC: o endereço morreu e precisa de outro.
const MAX_DEAD_ANSWERS = 3;
// Nem a Cloudflare respondeu: pode ser só a internet de casa. O programa reconecta sozinho com o mesmo endereço.
const MAX_NETWORK_FAILURES = 12;
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com(?![\w.:@/-])/g;

const MSG = {
    notInstalled: 'Falta baixar o programa de conexão. Desligue e ligue de novo para baixar.',
    tampered: 'O programa de conexão foi alterado ou está incompleto. Desligue e ligue de novo para baixar outro.',
    blocked: 'O Windows ou o antivírus bloqueou o programa de conexão. Libere o arquivo "cloudflared" e ligue de novo.',
    noPort: 'O painel do celular não está ligado neste PC.',
    noUrl: 'A Cloudflare não entregou um endereço. Confira a internet do PC.',
    noAnswer: 'O endereço foi criado, mas ainda não respondeu.',
    exited: 'A conexão com a Cloudflare caiu.',
    lost: 'O endereço parou de responder.',
};

function hashFile(path) {
    return new Promise((resolveHash, rejectHash) => {
        const hash = createHash('sha256');
        createReadStream(path)
            .on('error', rejectHash)
            .on('data', (chunk) => hash.update(chunk))
            .on('end', () => resolveHash(hash.digest('hex')));
    });
}

/** Caminho do executável de um processo, ou '' se não existe ou não dá para saber. */
function processPath(pid) {
    try {
        process.kill(pid, 0);
    } catch {
        return Promise.resolve('');
    }
    if (process.platform !== 'win32') return Promise.resolve('');
    return new Promise((resolvePath) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${Number(pid)}).Path`],
            { windowsHide: true, timeout: 10_000 }, (err, stdout) => resolvePath(err ? '' : String(stdout).trim()));
    });
}

export function createRemoteTunnel({
    dataRoot,
    getTargetPort,
    onState = () => {},
    log = () => {},
    spawnImpl = spawn,
    fetchImpl = (...args) => fetch(...args),
    now = () => Date.now(),
    binary = CLOUDFLARED,
    timings = {},
    inspectProcess = processPath,
    killProcess = (pid) => process.kill(pid),
} = {}) {
    const time = { ...TIMINGS, ...timings };
    const binDir = join(resolve(dataRoot), 'bin');
    const exePath = join(binDir, `cloudflared-${binary.version}.exe`);
    const configPath = join(binDir, 'cloudflared-vazio.yml');
    const pidPath = join(binDir, 'cloudflared.pid.json');

    let state = { status: 'off', url: '', error: '', since: now() };
    let wanted = false;
    let run = null; // tentativa atual: { child, timer, ... }
    let retryTimer = null;
    let attempt = 0;
    let useHttp2 = false;
    let orphanChecked = false;
    let installing = null;
    let cancelInstall = null;
    let settled = [];

    const getState = () => ({ ...state });
    const setState = (status, { url = '', error = '' } = {}) => {
        const changed = status !== state.status || url !== state.url || error !== state.error;
        if (changed) {
            state = { status, url, error, since: status === state.status ? state.since : now() };
            try { onState(getState()); } catch (err) { log(`[acesso remoto] ${err?.message || err}`); }
        }
        if (status !== 'starting' && status !== 'installing') {
            const waiting = settled;
            settled = [];
            for (const done of waiting) done(getState());
        }
    };

    const isInstalled = () => {
        try {
            return statSync(exePath).size === binary.size;
        } catch {
            return false;
        }
    };

    async function download(onProgress) {
        mkdirSync(binDir, { recursive: true });
        const temporaryPath = `${exePath}.${process.pid}.download`;
        const controller = new AbortController();
        cancelInstall = () => controller.abort(new Error('cancelado'));
        let stall = null;
        const armStall = () => {
            clearTimeout(stall);
            stall = setTimeout(() => controller.abort(new Error('o download parou no meio')), time.downloadStallMs);
        };
        let file = null;
        try {
            armStall();
            const res = await fetchImpl(binary.url, { signal: controller.signal, redirect: 'follow' });
            if (!res?.ok || !res.body) throw new Error(`o site respondeu HTTP ${res?.status ?? '?'}`);
            const hash = createHash('sha256');
            let received = 0;
            file = await open(temporaryPath, 'w');
            for await (const chunk of res.body) {
                armStall();
                received += chunk.length;
                if (received > binary.size) throw new Error('o arquivo veio maior que o esperado');
                hash.update(chunk);
                await file.writeFile(chunk);
                try { onProgress?.({ received, total: binary.size, percent: Math.floor((received / binary.size) * 100) }); } catch { /* só tela */ }
            }
            if (received !== binary.size) throw new Error('o arquivo veio incompleto');
            if (hash.digest('hex') !== binary.sha256) throw new Error('o arquivo não é o oficial (assinatura diferente)');
            await file.close();
            file = null;
            await rename(temporaryPath, exePath);
        } finally {
            cancelInstall = null;
            clearTimeout(stall);
            await file?.close().catch(() => {});
            rmSync(temporaryPath, { force: true });
        }
    }

    /** Baixa o programa oficial e só o deixa no lugar se tamanho e SHA-256 baterem. */
    function install({ onProgress } = {}) {
        installing ||= (async () => {
            try {
                if (isInstalled() && await hashFile(exePath) === binary.sha256) return { ok: true };
                setState('installing');
                await download(onProgress);
                setState('off');
                return { ok: true };
            } catch (err) {
                const error = `Não foi possível baixar o programa de conexão: ${err?.cause?.message || err?.message || err}.`;
                log(`[acesso remoto] ${error}`);
                if (state.status === 'installing') setState('error', { error });
                return { ok: false, error };
            } finally {
                installing = null;
            }
        })();
        return installing;
    }

    // Sobra de um fechamento forçado. Só encerra se o PID gravado ainda for exatamente o nosso programa.
    async function clearOrphan() {
        if (orphanChecked) return;
        orphanChecked = true;
        let saved = null;
        try { saved = JSON.parse(readFileSync(pidPath, 'utf8')); } catch { return; }
        rmSync(pidPath, { force: true });
        const pid = Number(saved?.pid);
        if (!Number.isInteger(pid) || pid <= 4 || pid === process.pid || saved.path !== exePath) return;
        const running = await inspectProcess(pid);
        if (!running || resolve(running).toLowerCase() !== exePath.toLowerCase()) return;
        try {
            killProcess(pid);
            log('[acesso remoto] Encerrei uma conexão que tinha sobrado da última vez.');
        } catch { /* já saiu */ }
    }

    function cleanRun(target) {
        clearTimeout(target.timer);
        target.done = true;
        process.removeListener('exit', target.killNow);
        if (run === target) run = null;
    }

    function killChild(target) {
        const { child } = target;
        if (!child || target.exited) return Promise.resolve();
        return new Promise((resolveExit) => {
            const giveUp = setTimeout(resolveExit, time.stopWaitMs);
            child.once('exit', () => {
                clearTimeout(giveUp);
                resolveExit();
            });
            target.killNow();
        });
    }

    async function restart(target, error) {
        if (run !== target || target.done) return;
        cleanRun(target);
        const startedWell = target.verified;
        // Sem resposta por este caminho: a rede pode bloquear UDP, então a próxima tentativa troca o protocolo.
        if (target.url && !startedWell) useHttp2 = !useHttp2;
        if (startedWell && now() - target.verifiedAt >= time.stableMs) attempt = 0;
        const waitMs = time.backoffMs[Math.min(attempt, time.backoffMs.length - 1)];
        attempt += 1;
        setState('retrying', { error });
        log(`[acesso remoto] ${error} Nova tentativa em ${Math.round(waitMs / 1000)} s.`);
        await killChild(target);
        if (!wanted || run) return;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { void launch(); }, waitMs);
        retryTimer.unref?.();
    }

    function fail(error) {
        wanted = false;
        clearTimeout(retryTimer);
        log(`[acesso remoto] ${error}`);
        setState('error', { error });
    }

    /** 'ok', 'dead' (a Cloudflare respondeu sem o PC) ou 'network' (ninguém respondeu). */
    async function probe(url) {
        try {
            const res = await fetchImpl(`${url}/api/info`, { signal: AbortSignal.timeout(time.checkTimeoutMs), redirect: 'error', cache: 'no-store' });
            if (!res.ok) {
                await res.body?.cancel?.().catch(() => {});
                return 'dead';
            }
            const info = await res.json();
            return info?.ok === true && info.via === 'remote' ? 'ok' : 'dead';
        } catch {
            return 'network';
        }
    }

    function scheduleCheck(target, delay) {
        clearTimeout(target.timer);
        target.timer = setTimeout(() => { void check(target); }, delay);
        target.timer.unref?.();
    }

    async function check(target) {
        if (target.done || target.checking) return;
        target.checking = true;
        const result = await probe(target.url);
        target.checking = false;
        if (target.done) return;
        if (result === 'ok') {
            if (!target.verified) {
                target.verified = true;
                target.verifiedAt = now();
            }
            target.dead = 0;
            target.network = 0;
            setState('on', { url: target.url });
            scheduleCheck(target, time.healthyEveryMs);
            return;
        }
        if (!target.verified) {
            if (now() - target.urlAt >= time.verifyWaitMs) void restart(target, MSG.noAnswer);
            else scheduleCheck(target, time.verifyEveryMs);
            return;
        }
        target.dead = result === 'dead' ? target.dead + 1 : 0;
        target.network += 1;
        if (target.dead >= MAX_DEAD_ANSWERS || target.network >= MAX_NETWORK_FAILURES) {
            void restart(target, MSG.lost);
            return;
        }
        // Uma falha isolada não muda a tela; da segunda em diante a pessoa vê que está reconectando.
        if (target.network >= 2) setState('retrying', { url: target.url, error: MSG.lost });
        scheduleCheck(target, time.unhealthyEveryMs);
    }

    function readLine(target, line) {
        if (target.url || target.done) return;
        for (const [found] of line.matchAll(URL_RE)) {
            const url = normalizeRemoteUrl(found);
            if (!url) continue;
            target.url = url;
            target.urlAt = now();
            scheduleCheck(target, time.firstCheckMs);
            return;
        }
    }

    async function launch() {
        if (!wanted || run) return;
        const target = { url: '', urlAt: 0, dead: 0, network: 0, verified: false, verifiedAt: 0, done: false, exited: false, checking: false, timer: null, child: null };
        target.killNow = () => { try { target.child?.kill(); } catch { /* já saiu */ } };
        run = target;
        if (state.status !== 'retrying') setState('starting');
        try {
            await clearOrphan();
            if (target.done) return;
            // Confere antes de cada execução: o arquivo fica numa pasta que outros programas podem escrever.
            const digest = isInstalled() ? await hashFile(exePath).catch(() => '') : null;
            if (target.done) return;
            if (digest !== binary.sha256) {
                cleanRun(target);
                if (digest !== null) rmSync(exePath, { force: true });
                fail(digest === null ? MSG.notInstalled : MSG.tampered);
                return;
            }
            const port = Number(getTargetPort?.());
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                cleanRun(target);
                fail(MSG.noPort);
                return;
            }
            // Um ~/.cloudflared/config.yml da pessoa impede o endereço temporário: aponta para um arquivo nosso, vazio.
            writeFileSync(configPath, '');
            // Variáveis TUNNEL_* do Windows mudariam o destino do programa.
            const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^TUNNEL_/i.test(name)));
            target.child = spawnImpl(exePath, [
                'tunnel',
                '--config', configPath,
                '--no-autoupdate',
                ...(useHttp2 ? ['--protocol', 'http2'] : []),
                '--url', `http://127.0.0.1:${port}`,
            ], { windowsHide: true, shell: false, cwd: binDir, env, stdio: ['ignore', 'ignore', 'pipe'] });
        } catch (err) {
            if (target.done) return;
            cleanRun(target);
            log(`[acesso remoto] ${err?.message || err}`);
            fail(MSG.blocked);
            return;
        }

        const { child } = target;
        process.once('exit', target.killNow);
        child.on('error', (err) => {
            target.exited = true;
            if (target.done) return;
            cleanRun(target);
            log(`[acesso remoto] ${err?.message || err}`);
            fail(MSG.blocked);
        });
        child.on('exit', () => {
            target.exited = true;
            if (!run || run === target) rmSync(pidPath, { force: true });
            void restart(target, target.verified ? MSG.exited : (target.url ? MSG.noAnswer : MSG.noUrl));
        });
        if (child.pid) {
            try { writeFileSync(pidPath, JSON.stringify({ pid: child.pid, path: exePath })); } catch { /* só atrapalha a limpeza de sobra */ }
        }
        let rest = '';
        child.stderr?.setEncoding?.('utf8');
        child.stderr?.on('data', (chunk) => {
            if (target.url) return;
            const lines = (rest + chunk).split(/\r?\n/);
            rest = lines.pop().slice(-4096);
            for (const line of lines) readLine(target, line);
        });
        target.timer = setTimeout(() => { if (!target.url) void restart(target, MSG.noUrl); }, time.urlWaitMs);
        target.timer.unref?.();
    }

    /** Liga e devolve o primeiro estado definido (ligado, tentando de novo ou erro). */
    function start() {
        if (wanted && !['off', 'error'].includes(state.status) && state.status !== 'starting') return Promise.resolve(getState());
        const result = new Promise((done) => { settled.push(done); });
        if (!wanted) {
            wanted = true;
            attempt = 0;
            setState('starting');
            void launch();
        }
        return result;
    }

    async function stop() {
        wanted = false;
        clearTimeout(retryTimer);
        cancelInstall?.();
        const target = run;
        if (target) {
            cleanRun(target);
            await killChild(target);
        }
        // Quem religou enquanto o processo antigo saía manda no estado agora.
        if (!wanted) setState('off');
    }

    /** Confere agora, sem esperar o próximo ciclo (o PC acabou de voltar da suspensão, por exemplo). */
    function checkNow() {
        if (run?.verified) scheduleCheck(run, 0);
    }

    return { start, stop, getState, isInstalled, install, checkNow };
}
