// SPDX-License-Identifier: AGPL-3.0-only
// Gravacao atomica: escreve num temporario ao lado e troca por rename. Queda de energia ou
// processo morto no meio da escrita deixa o arquivo antigo inteiro, nunca um JSON truncado.
// No Windows, antivirus ou indexador podem segurar o destino (EPERM/EBUSY/EACCES): tenta de novo
// e, se ainda assim falhar, cai na escrita direta, que e o comportamento de antes.
import { chmodSync, existsSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';

const LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);

export function writeFileAtomic(target, content, options = {}, fsImpl = {}) {
    const write = fsImpl.writeFileSync || writeFileSync;
    const rename = fsImpl.renameSync || renameSync;
    const unlink = fsImpl.unlinkSync || unlinkSync;
    const temporaryPath = `${target}.${process.pid}.tmp`;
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
