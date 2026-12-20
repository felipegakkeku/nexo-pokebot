// SPDX-License-Identifier: AGPL-3.0-only
// Gravacao atomica: escreve num temporario ao lado e troca por rename. Queda de energia ou
// processo morto no meio da escrita deixa o arquivo antigo inteiro, nunca um JSON truncado.
// No Windows, antivirus ou indexador podem segurar o destino (EPERM/EBUSY/EACCES): tenta de novo
// e, se ainda assim falhar, cai na escrita direta, que e o comportamento de antes.
import { chmodSync, existsSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);

// Processo morto entre a escrita e o rename deixa `alvo.<pid>.tmp`. Na primeira gravacao de cada
// alvo neste processo, apaga os temporarios de outros pids (o arquivo bom e sempre o alvo).
const sweptTargets = new Set();

export function sweepStaleTemps(target, fsImpl = {}) {
    const list = fsImpl.readdirSync || readdirSync;
    const unlink = fsImpl.unlinkSync || unlinkSync;
    const dir = dirname(target);
    const prefix = `${basename(target)}.`;
    const mine = `${prefix}${process.pid}.tmp`;
    let removed = 0;
    let names = [];
    try { names = list(dir); } catch { return 0; }
    for (const name of names) {
        if (name === mine || !name.startsWith(prefix) || !/^\d+\.tmp$/.test(name.slice(prefix.length))) continue;
        try { unlink(join(dir, name)); removed++; } catch { /* em uso ou sem permissao */ }
    }
    return removed;
}

export function writeFileAtomic(target, content, options = {}, fsImpl = {}) {
    const write = fsImpl.writeFileSync || writeFileSync;
    const rename = fsImpl.renameSync || renameSync;
    const unlink = fsImpl.unlinkSync || unlinkSync;
    const temporaryPath = `${target}.${process.pid}.tmp`;
    if (!sweptTargets.has(target)) {
        sweptTargets.add(target);
        sweepStaleTemps(target, fsImpl);
    }
    try {
        write(temporaryPath, content, options);
        try {
            rename(temporaryPath, target);
        } catch (renameErr) {
            if (!LOCKED.has(renameErr?.code)) throw renameErr;
            try { if (options?.mode != null && existsSync(target)) chmodSync(target, options.mode); } catch { /* segue */ }
            try {
                rename(temporaryPath, target);
            } catch (retryErr) {
                if (!LOCKED.has(retryErr?.code)) throw retryErr;
                write(target, content, options);
                try { unlink(temporaryPath); } catch { /* limpa temporario */ }
            }
        }
    } catch (error) {
        try { unlink(temporaryPath); } catch { /* preserva o erro original */ }
        throw error;
    }
}
