// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Rede de seguranca do processo principal: o motor das contas (gui-server) roda dentro do main do
// Electron, entao um TypeError num timer ou callback virava o dialogo "A JavaScript error occurred in
// the main process". Aqui o erro vai para um log rotativo na pasta de dados, repeticoes do mesmo erro
// sao agrupadas e quem chamou decide como avisar (toast, log do Hub), sem modal travando a tela.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export const CRASH_LOG_MAX_BYTES = 512 * 1024;
export const CRASH_DEDUPE_MS = 60_000;

export const STARTUP_FAILED_EXIT = 78; // o launcher (PokeBotApp.cs) reconhece este código

/** Tira segredos e dados pessoais: o log pode ser colado num relato público. */
export function redact(text) {
    return String(text ?? '')
        .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '[oculto]')
        .replace(/\b(Bearer|OAuth)\s+[^\s"',;]+/gi, '$1 [oculto]')
        .replace(/("(?:[^"\\]*(?:token|cookie|authorization|password|senha|secret|session)[^"\\]*)"\s*:\s*)"(?:[^"\\]|\\.)*"?/gi, '$1"[oculto]"')
        .replace(/\b((?:set-)?cookie|authorization)\s*[:=]\s*(?!["[])[^\r\n"]+/gi, '$1: [oculto]')
        .replace(/([\w-]*(?:token|password|senha|secret)[\w-]*=)[^\s&"',;]+/gi, '$1[oculto]')
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-mail]')
        .replace(/([\\/]Users[\\/]+)[^\\/\r\n"]+/gi, '$1[usuário]');
}

export function describeError(err) {
    const info = readError(err);
    return { message: redact(info.message).slice(0, 500), stack: redact(info.stack) };
}

function readError(err) {
    if (err instanceof Error) return { message: err.message || err.name || 'Erro', stack: err.stack || '' };
    if (err && typeof err === 'object') {
        try { return { message: JSON.stringify(err), stack: '' }; } catch { /* circular */ }
    }
    return { message: String(err), stack: '' };
}

/** Chave de agrupamento: mensagem + primeira linha de pilha do codigo do app. */
export function crashKey(kind, info) {
    const frame = String(info.stack || '').split('\n').find((l) => /\bat\b/.test(l)) || '';
    return `${kind}|${info.message}|${frame.trim()}`;
}

export function createCrashRecorder({ logFile, now = () => Date.now(), maxBytes = CRASH_LOG_MAX_BYTES, dedupeMs = CRASH_DEDUPE_MS, write = appendFileSync } = {}) {
    const seen = new Map();
    let total = 0;

    const rotate = () => {
        try {
            if (existsSync(logFile) && statSync(logFile).size > maxBytes) renameSync(logFile, `${logFile}.1`);
        } catch { /* rotacao e melhor esforco */ }
    };

    /** Retorna { first, count, message } ou null quando o registro foi agrupado. */
    const record = (kind, err) => {
        const info = describeError(err);
        const key = crashKey(kind, info);
        const t = now();
        const prev = seen.get(key);
        total += 1;
        if (prev && t - prev.at < dedupeMs) {
            prev.count += 1;
            return null;
        }
        const repeated = prev ? prev.count : 0;
        seen.set(key, { at: t, count: 0 });
        if (seen.size > 200) seen.delete(seen.keys().next().value);
        if (logFile) {
            try {
                mkdirSync(dirname(logFile), { recursive: true });
                rotate();
                const extra = repeated > 0 ? ` (+${repeated} repeticoes agrupadas)` : '';
                write(logFile, `[${new Date(t).toISOString()}] ${kind}${extra}: ${info.message}\n${info.stack}\n\n`, 'utf8');
            } catch { /* disco cheio ou sem permissao: segue sem log */ }
        }
        return { first: !prev, count: repeated, message: info.message, stack: info.stack, kind };
    };

    return { record, get total() { return total; } };
}

/**
 * Instala os tratadores globais. onReport recebe o registro (ja agrupado) para avisar a UI.
 * Retorna uma funcao que remove os tratadores (para testes).
 */
export function installCrashGuard({ processRef = process, logFile, onReport, now } = {}) {
    const recorder = createCrashRecorder({ logFile, now });
    const handle = (kind) => (err) => {
        let rec = null;
        try { rec = recorder.record(kind, err); } catch { /* nunca relancar daqui */ }
        if (!rec) return;
        try { console.error(`[Nexo PokeBot] ${kind}:`, rec.stack || rec.message); } catch { /* stdout fechado */ }
        try { onReport?.(rec); } catch { /* aviso e melhor esforco */ }
    };
    const onUncaught = handle('uncaughtException');
    const onRejection = handle('unhandledRejection');
    processRef.on('uncaughtException', onUncaught);
    processRef.on('unhandledRejection', onRejection);
    return {
        recorder,
        dispose() {
            processRef.off?.('uncaughtException', onUncaught);
            processRef.off?.('unhandledRejection', onRejection);
        },
    };
}
