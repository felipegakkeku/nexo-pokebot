import { readdirSync, rmSync } from 'node:fs';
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
