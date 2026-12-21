// SPDX-License-Identifier: AGPL-3.0-only
// Gravacao atomica: escreve num temporario ao lado e troca por rename. Queda de energia ou
// processo morto no meio da escrita deixa o arquivo antigo inteiro, nunca um JSON truncado.
// No Windows, antivirus ou indexador podem segurar o destino (EPERM/EBUSY/EACCES): tenta de novo
// e, se ainda assim falhar, cai na escrita direta, que e o comportamento de antes.
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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

// Leitura de JSON com copia boa: a primeira leitura valida do processo grava `alvo.bak`; se o alvo
// estiver ilegivel, guarda o estragado em `alvo.ilegivel`, restaura do `.bak` e devolve o conteudo.
// Sem copia boa, lanca como JSON.parse(readFileSync(...)) lancaria (quem chama cai no padrao).
const backedUp = new Set();

export function readJsonRecovering(target, { onRecovered } = {}) {
    const raw = readFileSync(target, 'utf8');
    try {
        const value = JSON.parse(raw);
        if (!backedUp.has(target) && value && typeof value === 'object') {
            backedUp.add(target);
            try { writeFileAtomic(`${target}.bak`, raw, { mode: 0o600 }); } catch { /* sem disco: segue sem copia */ }
        }
        return value;
    } catch (parseErr) {
        let value;
        let bakRaw;
        try {
            bakRaw = readFileSync(`${target}.bak`, 'utf8');
            value = JSON.parse(bakRaw);
        } catch {
            throw parseErr;
        }
        if (!value || typeof value !== 'object') throw parseErr;
        try { copyFileSync(target, `${target}.ilegivel`); } catch { /* segue */ }
        try { writeFileAtomic(target, bakRaw, { mode: 0o600 }); } catch { /* le do .bak de novo na proxima */ }
        try { onRecovered?.(target); } catch { /* aviso e opcional */ }
        return value;
    }
}
