// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Conta os arquivos de uma pasta (recursivo) so com readdir, sem stat: ~6 ms para 4,5 mil arquivos,
 * contra ~1,3 s somando tamanhos. Pasta ausente conta 0.
 */
export function countFiles(dir) {
    let total = 0;
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return 0;
    }
    for (const e of entries) total += e.isDirectory() ? countFiles(join(dir, e.name)) : 1;
    return total;
}

/**
 * O Chromium nao limita o "Code Cache" (V8) das particoes: cada conta do jogo chegou a ~740 MB.
 * Antes de qualquer sessao abrir, apaga o Code Cache da particao que passou do teto; o jogo
 * recompila o JS na primeira carga e o cache volta pequeno.
 * @param {string} userData Pasta userData do Electron.
 * O teto e em arquivos (media ~180 KB cada no jogo): 1000 arquivos ~ 180 MB.
 * @param {number} [maxFiles] Teto por particao.
 * @returns {{ partition: string, files: number }[]} Particoes limpas.
 */
export function trimPartitionCodeCaches(userData, maxFiles = 1000) {
    const out = [];
    const root = join(userData, 'Partitions');
    let parts = [];
    try {
        parts = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
        return out;
    }
    for (const name of parts) {
        const dir = join(root, name, 'Code Cache');
        const files = countFiles(dir);
        if (files <= maxFiles) continue;
        try {
            rmSync(dir, { recursive: true, force: true });
            out.push({ partition: name, files });
        } catch {
            // em uso ou sem permissao: tenta na proxima abertura
        }
    }
    return out;
}

/**
 * Mesmo teto para um perfil de Chrome que o app abre (lives, login): Default/Code Cache cresce sem
 * limite. So mexe com o perfil fechado (sem o "lockfile" que o Chrome deixa enquanto roda).
 * @returns {number} Pastas apagadas.
 */
export function trimChromeProfileCaches(profileDir, maxFiles = 1000) {
    if (!profileDir || existsSync(join(profileDir, 'lockfile'))) return 0;
    let n = 0;
    for (const sub of ['Code Cache', 'GrShaderCache', 'GraphiteDawnCache']) {
        const dir = sub === 'Code Cache' ? join(profileDir, 'Default', sub) : join(profileDir, sub);
        if (countFiles(dir) <= maxFiles) continue;
        try {
            rmSync(dir, { recursive: true, force: true });
            n++;
        } catch {
            // em uso: tenta na proxima
        }
    }
    return n;
}

/** Teto do cache HTTP do Chrome que o app abre (o do Hub usa o mesmo valor). */
export const CHROME_CACHE_ARGS = Object.freeze([`--disk-cache-size=${64 * 1024 * 1024}`]);

const HTTP_CACHE_MAX_BYTES = 96 * 1024 * 1024; // folga sobre os 64 MB que o Chrome respeita enquanto roda

async function dirBytes(dir) {
    let total = 0;
    const names = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of names) {
        const p = join(dir, e.name);
        total += e.isDirectory() ? await dirBytes(p) : await stat(p).then((s) => s.size, () => 0);
    }
    return total;
}

/**
 * Perfil de Chrome (lives, login) que ninguém abre há tempo nunca passava pela limpeza da abertura.
 * Só caches, um perfil por vez e sem travar o app: cookies, logins e extensões ficam.
 * @returns {Promise<number>} Pastas apagadas.
 */
export async function trimIdleChromeProfiles(dataRoot, { maxBytes = HTTP_CACHE_MAX_BYTES } = {}) {
    const accounts = join(dataRoot, '.pokebot-accounts');
    const ids = await readdir(accounts).catch(() => []);
    let n = 0;
    for (const root of [dataRoot, ...ids.map((id) => join(accounts, id))]) {
        for (const name of ['.pokebot-live-profile', '.pokebot-browser-profile']) {
            const profile = join(root, name);
            for (const sub of ['Cache', 'Code Cache']) {
                const dir = join(profile, 'Default', sub);
                if (await dirBytes(dir) <= maxBytes || existsSync(join(profile, 'lockfile'))) continue;
                await rm(dir, { recursive: true, force: true }).then(() => { n++; }, () => { /* em uso: próxima abertura */ });
            }
        }
    }
    return n;
}
