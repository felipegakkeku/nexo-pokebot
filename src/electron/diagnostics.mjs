// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Texto do botão "Copiar diagnóstico": feito para ser colado em público, então as contas são só
// "Conta N" e todo texto livre passa pela limpeza abaixo antes de sair.
import { redact } from './crash-guard.mjs';

const LINE_MAX = 200;
const LOG_LINES = 5;
const CRASH_LINES = 5;
const PRIVATE_KEY = /nick|login|user|email|token|cookie|secret|senha|password|webhook|topic|convite|invite|referral|contaId|dispositivo/i;
const STATUS = { connected: 'farmando', bridge: 'farmando', connecting: 'conectando', standby: 'em espera', paused: 'pausada', error: 'erro', disconnected: 'desconectada' };

/** Valores que identificam a pessoa dentro do snapshot (nicks, logins, códigos), para apagar onde aparecerem. */
function privateValues(node, out = new Set(), depth = 0) {
    if (!node || typeof node !== 'object' || depth > 6) return out;
    for (const [key, value] of Object.entries(node)) {
        if (value && typeof value === 'object') privateValues(value, out, depth + 1);
        else if (PRIVATE_KEY.test(key)) {
            const text = String(value ?? '').trim();
            if ((typeof value === 'string' && text.length >= 2) || (typeof value === 'number' && text.length >= 4)) out.add(text);
        }
    }
    return out;
}

/** Limpeza mais dura que a do crash.log: na dúvida, esconde. */
export function cleanText(text, privates = []) {
    let out = String(text ?? '').replace(/\s+/g, ' ');
    for (const value of [...privates].sort((a, b) => b.length - a.length)) {
        const literal = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, 'giu'), '[oculto]');
    }
    out = redact(out)
        .replace(/\b(https?|wss?):\/\/(?:[^\s/@]*@)?([^\s/?#"'<>:]+)[^\s"'<>]*/gi, '$1://$2/[oculto]')
        .replace(/((?:token|cookie|sess(?:ion|[ãa]o)|sid|senha|password|secret|api[-_ ]?key|webhook|nick|convite|indica[çc][ãa]o|referral|ref|invite|pin)["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|[^\s"',;)}]+)/gi, '$1[oculto]')
        .replace(/\b((?:convite|indica[çc][ãa]o|pareamento|invite|referral|pin)\s+)(?=\S*\d)[\w-]{4,}/giu, '$1[oculto]')
        .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]')
        // Sequências com cara de chave: longas com letra e número, ou códigos curtos em maiúsculas
        .replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{16,}/g, '[oculto]')
        .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/g, '[oculto]');
    return out.trim().slice(0, LINE_MAX);
}

const duration = (sec) => {
    const min = Math.floor(Math.max(0, Number(sec) || 0) / 60);
    return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};
const clock = (ts) => {
    const d = new Date(Number(ts));
    return Number.isNaN(d.getTime()) || !Number(ts) ? '' : `${d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} `;
};

/**
 * @param {{version?:string, electron?:string, windows?:string, uptimeSec?:number, memoryMb?:number,
 *   accounts?:Record<string, object>, crashLog?:string, privates?:string[]}} input
 */
export function buildDiagnostics({ version = '', electron = '', windows = '', uptimeSec = 0, memoryMb = 0, accounts = {}, crashLog = '', privates = [] } = {}) {
    const hidden = privateValues(accounts);
    for (const value of privates) if (String(value || '').trim().length >= 3) hidden.add(String(value).trim());
    const clean = (text) => cleanText(text, hidden);
    const lines = [
        `Nexo PokeBot ${version} · Electron ${electron} · Windows ${windows}`,
        `App aberto há ${duration(uptimeSec)}${memoryMb > 0 ? ` · Memória total ${Math.round(memoryMb)} MB` : ''}`,
    ];
    const errors = [];
    for (const [acc, snap] of Object.entries(accounts)) {
        if (!snap) continue;
        const parts = [snap.embeddedActive ? 'Jogo aberto' : 'Modo Eco', STATUS[snap.status] || 'desconhecido'];
        if (Number(snap.stats?.uptimeSec) > 0) parts.push(`sessão de ${duration(snap.stats.uptimeSec)}`);
        lines.push(`Conta ${Number(acc)}: ${parts.join(' · ')}${snap.lastError ? ` · último erro: ${clean(snap.lastError)}` : ''}`);
        for (const log of (snap.logs || []).filter((l) => l?.kind === 'error').slice(-LOG_LINES)) {
            errors.push({ ts: Number(log.ts) || 0, text: `${clock(log.ts)}Conta ${Number(acc)}: ${clean(log.text)}` });
        }
    }
    if (errors.length) lines.push('', 'Últimos erros do registro:', ...errors.sort((a, b) => a.ts - b.ts).slice(-LOG_LINES * 2).map((e) => e.text));
    // Só o cabeçalho de cada registro do crash.log; a pilha fica de fora
    const crashes = [...String(crashLog || '').matchAll(/^\[(\d{4}-[\dT:.Z-]+)\] (.+)$/gm)].slice(-CRASH_LINES);
    if (crashes.length) lines.push('', 'Erros internos do app:', ...crashes.map(([, at, text]) => `${clock(Date.parse(at))}${clean(text)}`));
    return lines.join('\n');
}
