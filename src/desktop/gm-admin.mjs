// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Painel GM exclusivo do dono: le o contador de Hubs conectados e publica avisos assinados com Ed25519.
// So ativa quando ~/.nexo-pokebot/aviso-chave.pem existe e corresponde a chave publica oficial AVISOS_PUBLIC_KEY.
import { createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AVISOS_PUBLIC_KEY } from './avisos.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_CFG_DIR = join(homedir(), '.nexo-pokebot');
const TUNNEL_RE = /\|\s+(https:\/\/[a-z0-9-]+\.trycloudflare\.com)\s+\|/g;
const KIND_MAP = Object.freeze({
    info: 'info',
    ok: 'ok',
    sucesso: 'ok',
    aviso: 'aviso',
    warn: 'aviso',
    alerta: 'aviso',
    erro: 'erro',
    error: 'erro',
});
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONTAINER_RE = /^[a-zA-Z0-9_.-]{1,80}$/;
const DEFAULT_CONTAINERS = Object.freeze(['pokenex-server', 'pokenex-tunnel']);

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sleep = (ms) => new Promise((resolveFn) => setTimeout(resolveFn, ms));

export function loadGmConfig({ cfgDir = DEFAULT_CFG_DIR } = {}) {
    let cfg = {};
    try {
        cfg = JSON.parse(readFileSync(join(cfgDir, 'avisos.json'), 'utf8'));
    } catch {
        cfg = {};
    }
    const keyPath = join(cfgDir, 'aviso-chave.pem');
    const publicar = String(process.env.AVISO_PUBLICAR || cfg.publicar || 'http://localhost:3334').replace(/\/+$/, '');
    const tunnelLog = String(process.env.AVISO_TUNNEL_LOG || cfg.tunnelLog || '').trim();
    const dadosDir = String(process.env.AVISO_DADOS || cfg.dados || (tunnelLog ? dirname(tunnelLog) : '')).trim();
    const rawContainers = Array.isArray(cfg.dockerContainers) ? cfg.dockerContainers : DEFAULT_CONTAINERS;
    const dockerContainers = rawContainers
        .map((c) => str(c, 80))
        .filter((c) => CONTAINER_RE.test(c));
    return {
        cfg,
        keyPath,
        publicar,
        tunnelLog,
        dadosDir,
        dockerContainers: dockerContainers.length ? dockerContainers : [...DEFAULT_CONTAINERS],
    };
}

export function isOwnerAvailable({ cfgDir = DEFAULT_CFG_DIR, expectedPublicKey = AVISOS_PUBLIC_KEY } = {}) {
    const { keyPath } = loadGmConfig({ cfgDir });
    if (!existsSync(keyPath)) return false;
    try {
        const priv = createPrivateKey(readFileSync(keyPath, 'utf8'));
        const pubB64 = createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64');
        return pubB64 === expectedPublicKey;
    } catch {
        return false;
    }
}

export function readCurrentTunnel(tunnelLog) {
    if (!tunnelLog || !existsSync(tunnelLog)) return '';
    try {
        let last = '';
        for (const m of readFileSync(tunnelLog, 'utf8').matchAll(TUNNEL_RE)) {
            last = m[1];
        }
        return last;
    } catch {
        return '';
    }
}

export function readPointerUrl(rootDir = DEFAULT_ROOT) {
    try {
        const j = JSON.parse(readFileSync(join(rootDir, 'avisos-servidor.json'), 'utf8'));
        return str(j?.servidor, 200).replace(/\/+$/, '');
    } catch {
        return '';
    }
}

export function syncGmTunnel({
    cfgDir = DEFAULT_CFG_DIR,
    rootDir = DEFAULT_ROOT,
    expectedPublicKey = AVISOS_PUBLIC_KEY,
    runGit = null,
} = {}) {
    if (!isOwnerAvailable({ cfgDir, expectedPublicKey })) {
        return { ok: false, error: 'Acesso restrito ao dono.' };
    }
    const { tunnelLog } = loadGmConfig({ cfgDir });
    const tunnel = readCurrentTunnel(tunnelLog);
    if (!tunnel) {
        return { ok: false, error: 'Nenhum tunel ativo encontrado no log.' };
    }
    const cur = readPointerUrl(rootDir);
    if (cur === tunnel) {
        return { ok: true, changed: false, servidor: tunnel };
    }
    const pointerPath = join(rootDir, 'avisos-servidor.json');
    try {
        writeFileSync(pointerPath, `${JSON.stringify({ servidor: tunnel }, null, 2)}\n`, 'utf8');
        const git = runGit || ((args) => execFileSync('git', args, { cwd: rootDir, stdio: 'pipe' }));
        git(['add', 'avisos-servidor.json']);
        git(['commit', '-m', 'Endereco do servidor de avisos', '--', 'avisos-servidor.json']);
        git(['-c', 'http.sslBackend=openssl', 'push', '-q']);
        return { ok: true, changed: true, servidor: tunnel };
    } catch (err) {
        return { ok: false, error: err?.message || 'Falha ao publicar novo endereco do tunel.' };
    }
}

export async function probeLocalServer(publicar, fetchImpl = fetch) {
    if (!publicar || typeof fetchImpl !== 'function') return false;
    try {
        const res = await fetchImpl(`${publicar}/api/nexo/avisos`, {
            method: 'HEAD',
            signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(1200) : undefined,
        });
        return Boolean(res && Number.isFinite(Number(res.status)));
    } catch {
        return false;
    }
}

export function readRecentAvisos(dadosDir, limit = 5) {
    if (!dadosDir) return [];
    const file = join(dadosDir, 'nexo-avisos.json');
    if (!existsSync(file)) return [];
    try {
        const arr = JSON.parse(readFileSync(file, 'utf8'));
        if (!Array.isArray(arr)) return [];
        const items = [];
        for (const env of arr) {
            if (!env || typeof env.payload !== 'string') continue;
            let a;
            try {
                a = JSON.parse(env.payload);
            } catch {
                continue;
            }
            if (!a || typeof a !== 'object') continue;
            items.push({
                id: str(a.id, 80),
                titulo: str(a.titulo ?? a.title, 80) || 'Nexo PokeBot',
                texto: str(a.texto ?? a.text, 400),
                tipo: KIND_MAP[str(a.tipo ?? a.kind, 16).toLowerCase()] || 'info',
                ts: Number(a.ts || env.at || 0) || 0,
                link: str(a.link, 300),
            });
        }
        items.sort((a, b) => b.ts - a.ts);
        return items.slice(0, Math.max(1, Number(limit) || 5));
    } catch {
        return [];
    }
}

export async function readGmStats({
    cfgDir = DEFAULT_CFG_DIR,
    rootDir = DEFAULT_ROOT,
    expectedPublicKey = AVISOS_PUBLIC_KEY,
    fetchImpl = fetch,
    probeServer = true,
} = {}) {
    if (!isOwnerAvailable({ cfgDir, expectedPublicKey })) {
        return { enabled: false };
    }
    const { publicar, tunnelLog, dadosDir } = loadGmConfig({ cfgDir });
    const statsFile = dadosDir ? join(dadosDir, 'nexo-avisos-uso.json') : '';
    let raw = null;
    let statsAvailable = false;
    if (statsFile && existsSync(statsFile)) {
        try {
            raw = JSON.parse(readFileSync(statsFile, 'utf8'));
            statsAvailable = Boolean(raw && typeof raw === 'object');
        } catch {
            raw = null;
        }
    }
    const rawDias = raw?.dias && typeof raw.dias === 'object' ? raw.dias : {};
    const dias = Object.keys(rawDias)
        .sort()
        .slice(-7)
        .reverse()
        .map((dia) => {
            const x = rawDias[dia] || {};
            return {
                dia,
                pico: Math.max(0, Number(x.pico) || 0),
                unicos: Math.max(0, Number(x.unicos) || 0),
                conexoes: Math.max(0, Number(x.conexoes) || 0),
            };
        });

    const hojeKey = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const hojeRaw = rawDias[hojeKey];
    const hoje = hojeRaw
        ? {
            dia: hojeKey,
            pico: Math.max(0, Number(hojeRaw.pico) || 0),
            unicos: Math.max(0, Number(hojeRaw.unicos) || 0),
            conexoes: Math.max(0, Number(hojeRaw.conexoes) || 0),
        }
        : { dia: hojeKey, pico: 0, unicos: 0, conexoes: 0 };

    const totais7d = dias.reduce(
        (acc, d) => ({
            picoMax: Math.max(acc.picoMax, d.pico),
            unicosSoma: acc.unicosSoma + d.unicos,
            conexoesSoma: acc.conexoesSoma + d.conexoes,
        }),
        { picoMax: 0, unicosSoma: 0, conexoesSoma: 0 },
    );

    const servidor = readPointerUrl(rootDir);
    const tunnelAtual = readCurrentTunnel(tunnelLog);
    const tunnelDesincronizado = Boolean(tunnelAtual && tunnelAtual !== servidor);
    const serverOnline = probeServer ? await probeLocalServer(publicar, fetchImpl) : null;
    const ultimosAvisos = readRecentAvisos(dadosDir, 5);

    return {
        enabled: true,
        serverOnline,
        statsAvailable,
        agora: Math.max(0, Number(raw?.agora) || 0),
        atualizado: typeof raw?.atualizado === 'string' ? raw.atualizado : null,
        hoje,
        totais7d,
        dias,
        publicar,
        servidor,
        tunnelAtual,
        tunnelDesincronizado,
        ultimosAvisos,
    };
}

export async function sendGmAviso(input = {}, {
    cfgDir = DEFAULT_CFG_DIR,
    rootDir = DEFAULT_ROOT,
    expectedPublicKey = AVISOS_PUBLIC_KEY,
    fetchImpl = fetch,
    runGit = null,
} = {}) {
    if (!isOwnerAvailable({ cfgDir, expectedPublicKey })) {
        return { ok: false, error: 'Acesso restrito ao dono.' };
    }
    const texto = str(input.texto ?? input.text, 400);
    if (!texto) {
        return { ok: false, error: 'Escreva a mensagem do aviso antes de enviar.' };
    }
    const titulo = str(input.titulo ?? input.title, 80) || 'Nexo PokeBot';
    const rawTipo = str(input.tipo ?? input.kind, 16).toLowerCase();
    const tipo = KIND_MAP[rawTipo] || 'info';
    const link = str(input.link, 300);
    if (link && !/^https:\/\//i.test(link)) {
        return { ok: false, error: 'O link precisa comecar com https://' };
    }
    const ate = str(input.ate ?? input.until, 20);
    if (ate && !DATE_RE.test(ate)) {
        return { ok: false, error: 'Data limite invalida (use AAAA-MM-DD).' };
    }
    const versaoMin = str(input.versaoMin ?? input.minVersion, 20);
    const versaoMax = str(input.versaoMax ?? input.maxVersion, 20);
    const customId = str(input.id, 80);

    const { keyPath, publicar, tunnelLog } = loadGmConfig({ cfgDir });
    let tunnelAtualizado = false;
    let tunnelWarning = '';
    if (input.syncTunnel !== false) {
        const tunnel = readCurrentTunnel(tunnelLog);
        const cur = readPointerUrl(rootDir);
        if (tunnel && tunnel !== cur) {
            const syncRes = syncGmTunnel({ cfgDir, rootDir, expectedPublicKey, runGit });
            if (syncRes.ok && syncRes.changed) tunnelAtualizado = true;
            else if (!syncRes.ok) tunnelWarning = syncRes.error || 'Nao foi possivel sincronizar o tunel.';
        }
    }

    const aviso = {
        id: customId || `aviso-${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`,
        titulo,
        texto,
        tipo,
        ...(ate ? { ate } : {}),
        ...(link ? { link } : {}),
        ...(versaoMin ? { versaoMin } : {}),
        ...(versaoMax ? { versaoMax } : {}),
        ts: Date.now(),
    };

    let payload;
    let sig;
    try {
        payload = JSON.stringify(aviso);
        const priv = createPrivateKey(readFileSync(keyPath, 'utf8'));
        sig = sign(null, Buffer.from(payload, 'utf8'), priv).toString('base64');
    } catch (err) {
        return { ok: false, error: `Falha ao assinar aviso: ${err?.message || 'erro na chave.'}` };
    }

    let res;
    try {
        res = await fetchImpl(`${publicar}/api/nexo/avisos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ payload, sig }),
            signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
        });
    } catch (err) {
        return { ok: false, error: `Servidor de avisos fora do ar (${err?.message || 'sem resposta'}).` };
    }

    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.ok) {
        return { ok: false, error: body?.error || `HTTP ${res.status}` };
    }

    return {
        ok: true,
        id: aviso.id,
        titulo: aviso.titulo,
        conectados: Math.max(0, Number(body.conectados) || 0),
        tunnelAtualizado,
        ...(tunnelWarning ? { tunnelWarning } : {}),
    };
}

export async function startGmServer({
    cfgDir = DEFAULT_CFG_DIR,
    rootDir = DEFAULT_ROOT,
    expectedPublicKey = AVISOS_PUBLIC_KEY,
    fetchImpl = fetch,
    runDocker = null,
    runGit = null,
    waitMs = 8000,
} = {}) {
    if (!isOwnerAvailable({ cfgDir, expectedPublicKey })) {
        return { ok: false, error: 'Acesso restrito ao dono.' };
    }
    const { publicar, tunnelLog, dockerContainers } = loadGmConfig({ cfgDir });
    const prevTunnel = readCurrentTunnel(tunnelLog);
    const docker = runDocker || ((args) => execFileSync('docker', args, { stdio: 'pipe', timeout: 15_000 }));
    try {
        docker(['start', ...dockerContainers]);
    } catch (err) {
        return { ok: false, error: err?.message || 'Falha ao iniciar containers do servidor.' };
    }

    const deadline = Date.now() + Math.max(0, Number(waitMs) || 0);
    let serverOnline = false;
    let readyAt = 0;
    do {
        if (!serverOnline) {
            serverOnline = await probeLocalServer(publicar, fetchImpl);
            if (serverOnline) readyAt = Date.now();
        }
        const curTunnel = readCurrentTunnel(tunnelLog);
        if (serverOnline && (waitMs <= 0 || !tunnelLog || (curTunnel && curTunnel !== prevTunnel) || Date.now() - readyAt >= 2000)) {
            break;
        }
        if (Date.now() >= deadline) break;
        await sleep(500);
    } while (Date.now() < deadline);

    let tunnelAtualizado = false;
    let tunnelWarning = '';
    const latestTunnel = readCurrentTunnel(tunnelLog);
    const pointerUrl = readPointerUrl(rootDir);
    if (latestTunnel && latestTunnel !== pointerUrl) {
        const syncRes = syncGmTunnel({ cfgDir, rootDir, expectedPublicKey, runGit });
        if (syncRes.ok && syncRes.changed) tunnelAtualizado = true;
        else if (!syncRes.ok) tunnelWarning = syncRes.error || 'Nao foi possivel sincronizar o tunel.';
    }

    return {
        ok: serverOnline,
        serverOnline,
        tunnelAtualizado,
        servidor: readPointerUrl(rootDir) || latestTunnel,
        ...(tunnelWarning ? { tunnelWarning } : {}),
        ...(!serverOnline ? { error: 'Containers iniciados, mas a porta 3334 ainda nao respondeu.' } : {}),
    };
}
