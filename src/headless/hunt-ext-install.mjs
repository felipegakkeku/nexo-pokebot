// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Instala o /hunt no próprio Hub: baixa o pacote oficial da Chrome Web Store (o mesmo que o Chrome instalaria),
// guarda em .pokebot-hunt-ext/<versão> na pasta do Hub e confere atualização uma vez por dia.
// Assim ninguém precisa instalar a extensão no navegador para o bot ter o /hunt.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { writeFileAtomic } from './atomic-write.mjs';
import { dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { HUNT_EXTENSION_ID, isValidHuntExtensionVersionDir } from './hunt-guide.mjs';

export const HUNT_EXT_LOCAL_DIR = '.pokebot-hunt-ext';
const STATE_FILE = 'state.json';
const CHECK_EVERY_MS = 24 * 3600_000;
const MAX_DOWNLOAD = 40 * 1024 * 1024;
const MAX_UNPACKED = 120 * 1024 * 1024;
const VERSION_RE = /^\d+(?:\.\d+)*$/;
const inFlightByBase = new Map();

/** Endereço oficial de download da Chrome Web Store para uma extensão. */
export function webStoreCrxUrl(id = HUNT_EXTENSION_ID, prodVersion = '130.0.0.0') {
    const x = encodeURIComponent(`id=${id}&uc`);
    return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${prodVersion}&acceptformat=crx2,crx3&x=${x}`;
}

/** Tira o cabeçalho do CRX (versão 2 ou 3) e devolve o zip de dentro. */
export function crxToZip(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 16) throw new Error('Pacote vazio');
    if (buf.readUInt32LE(0) === 0x04034b50) return buf; // já é zip
    if (buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Não é um pacote de extensão');
    const ver = buf.readUInt32LE(4);
    let start;
    if (ver === 3) start = 12 + buf.readUInt32LE(8);
    else if (ver === 2) start = 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12);
    else throw new Error(`Versão de pacote desconhecida (${ver})`);
    if (start + 4 > buf.length || buf.readUInt32LE(start) !== 0x04034b50) throw new Error('Pacote corrompido');
    return buf.subarray(start);
}

/** Lê os arquivos de um zip (só deflate e sem compressão), recusando caminhos que saem da pasta. */
export function readZipEntries(zip) {
    let eocd = -1;
    for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
        if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Zip sem diretório central');
    const count = zip.readUInt16LE(eocd + 10);
    let off = zip.readUInt32LE(eocd + 16);
    const out = [];
    let total = 0;
    for (let n = 0; n < count; n++) {
        if (off + 46 > zip.length || zip.readUInt32LE(off) !== 0x02014b50) throw new Error('Zip corrompido');
        const method = zip.readUInt16LE(off + 10);
        const csize = zip.readUInt32LE(off + 20);
        const usize = zip.readUInt32LE(off + 24);
        const nameLen = zip.readUInt16LE(off + 28);
        const extraLen = zip.readUInt16LE(off + 30);
        const commentLen = zip.readUInt16LE(off + 32);
        const local = zip.readUInt32LE(off + 42);
        if (off + 46 + nameLen + extraLen + commentLen > zip.length) throw new Error('Zip corrompido');
        const name = zip.toString('utf8', off + 46, off + 46 + nameLen).replace(/\\/g, '/');
        off += 46 + nameLen + extraLen + commentLen;
        if (name.endsWith('/')) continue;
        const clean = normalize(name);
        if (!name || name.includes('\0') || /^[a-zA-Z]:/.test(name) || isAbsolute(name) || clean.startsWith('..') || clean.split(sep).includes('..')) {
            throw new Error(`Caminho inválido no pacote: ${name}`);
        }
        if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw new Error('Zip corrompido');
        const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        if (dataAt + csize > zip.length) throw new Error('Zip corrompido');
        const raw = zip.subarray(dataAt, dataAt + csize);
        const remaining = MAX_UNPACKED - total;
        if (usize > remaining) throw new Error('Pacote grande demais');
        let data;
        if (method === 0) data = Buffer.from(raw);
        else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: Math.max(1, Math.min(Math.max(usize, 1), remaining + 1)) });
        else throw new Error(`Compressão não suportada (${method})`);
        total += data.length;
        if (total > MAX_UNPACKED) throw new Error('Pacote grande demais');
        out.push({ name: clean, data });
    }
    return out;
}

/** Extrai o pacote para <base>/<versão do manifest> e devolve a pasta. */
export function unpackHuntExtension(crxBuf, baseDir) {
    const entries = readZipEntries(crxToZip(crxBuf));
    const manifest = entries.find((e) => e.name === 'manifest.json');
    if (!manifest) throw new Error('Pacote sem manifest.json');
    const version = String(JSON.parse(manifest.data.toString('utf8').replace(/^\uFEFF/, '')).version || '').trim();
    if (!VERSION_RE.test(version)) throw new Error('Versão inválida no manifest');
    const finalDir = join(baseDir, version);
    if (isValidHuntExtensionVersionDir(finalDir)) return { dir: resolve(finalDir), version, fresh: false };
    const tmp = join(baseDir, `.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`);
    mkdirSync(tmp, { recursive: true });
    try {
        for (const e of entries) {
            const dest = join(tmp, e.name);
            if (!resolve(dest).startsWith(resolve(tmp) + sep)) throw new Error(`Caminho inválido: ${e.name}`);
            mkdirSync(dirname(dest), { recursive: true });
            writeFileSync(dest, e.data);
        }
        // O Chrome recusa carregar pasta com _metadata gerada por outra instalação; não precisamos dela.
        rmSync(join(tmp, '_metadata'), { recursive: true, force: true });
        if (!isValidHuntExtensionVersionDir(tmp)) throw new Error('Pacote do /hunt sem os arquivos esperados');
        rmSync(finalDir, { recursive: true, force: true });
        renameSync(tmp, finalDir);
    } catch (err) {
        rmSync(tmp, { recursive: true, force: true });
        throw err;
    }
    return { dir: resolve(finalDir), version, fresh: true };
}

const readState = (path) => {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
        return {};
    }
};

async function readResponseWithLimit(res, maxBytes) {
    const reader = res.body?.getReader?.();
    if (!reader) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) throw new Error('Pacote grande demais');
        return buf;
    }
    const chunks = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const part = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        total += part.length;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error('Pacote grande demais');
        }
        chunks.push(part);
    }
    return Buffer.concat(chunks, total);
}

/**
 * Garante uma cópia local do /hunt. Sem internet ou com a loja fora, segue com o que já tiver.
 * @returns {Promise<{dir:string|null, version?:string, updated:boolean, error?:string}>}
 */
export async function ensureHuntExtension(opts = {}) {
    const base = join(opts.root, HUNT_EXT_LOCAL_DIR);
    const key = resolve(base);
    const prev = inFlightByBase.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(() => ensureHuntExtensionInner(base, opts));
    inFlightByBase.set(key, run);
    try {
        return await run;
    } finally {
        if (inFlightByBase.get(key) === run) inFlightByBase.delete(key);
    }
}

async function ensureHuntExtensionInner(base, { fetchImpl = globalThis.fetch, prodVersion, nowFn = Date.now, force = false } = {}) {
    const statePath = join(base, STATE_FILE);
    const state = readState(statePath);
    const safePrevVersion = typeof state.version === 'string' && VERSION_RE.test(state.version) ? state.version : null;
    const current = safePrevVersion && isValidHuntExtensionVersionDir(join(base, safePrevVersion)) ? resolve(join(base, safePrevVersion)) : null;
    if (!force && current && nowFn() - (Number(state.checkedAt) || 0) < CHECK_EVERY_MS) {
        return { dir: current, version: safePrevVersion, updated: false };
    }
    try {
        if (typeof fetchImpl !== 'function') throw new Error('Sem fetch');
        const res = await fetchImpl(webStoreCrxUrl(HUNT_EXTENSION_ID, prodVersion), { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
        if (!res?.ok) throw new Error(`Loja respondeu ${res?.status}`);
        const len = Number(res.headers?.get?.('content-length')) || 0;
        if (len > MAX_DOWNLOAD) throw new Error('Pacote grande demais');
        const buf = await readResponseWithLimit(res, MAX_DOWNLOAD);
        mkdirSync(base, { recursive: true });
        const got = unpackHuntExtension(buf, base);
        writeFileAtomic(statePath, JSON.stringify({ version: got.version, checkedAt: nowFn() }));
        // Guarda só a versão em uso.
        if (safePrevVersion && safePrevVersion !== got.version) rmSync(join(base, safePrevVersion), { recursive: true, force: true });
        return { dir: got.dir, version: got.version, updated: got.fresh || got.version !== safePrevVersion };
    } catch (err) {
        if (current) {
            try { writeFileAtomic(statePath, JSON.stringify({ ...state, version: safePrevVersion, checkedAt: nowFn() - CHECK_EVERY_MS + 3600_000 })); } catch { /* sem disco */ }
        }
        return { dir: current, version: safePrevVersion ?? undefined, updated: false, error: err?.message || String(err) };
    }
}
