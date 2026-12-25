// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Resumo do dia no celular: soma o que cada conta fez e manda um aviso só, no horário escolhido.
// Os números são a diferença entre leituras do snapshot. O que rodou com o app fechado não entra na conta.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJsonRecovering, writeFileAtomic } from './atomic-write.mjs';
import { formatCompactBR, formatIntBR } from './format-br.mjs';

export const DAILY_SUMMARY_TIME = '21:00';
const VERSION = 1;
const SAVE_MS = 60_000;
const WARMUP_MS = 2 * 60_000; // dá tempo de as contas entrarem, para a lista de pendências sair certa
const STEP_MAX_MS = 30_000; // PC suspenso não conta como tempo farmando
const CLOSED_NOTICE_MS = 10 * 60_000;
const EVENT_AHEAD_MS = 24 * 3_600_000;
const COUNTERS = ['gold', 'captures', 'shinies'];
const ZERO = { gold: 0, captures: 0, shinies: 0 };

const two = (n) => String(n).padStart(2, '0');
const dayKey = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const dayBefore = (ms) => {
    const d = new Date(ms);
    return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12).getTime());
};
const clock = (ms) => `${two(new Date(ms).getHours())}:${two(new Date(ms).getMinutes())}`;
const stamp = (ms) => `${two(new Date(ms).getDate())}/${two(new Date(ms).getMonth() + 1)} às ${clock(ms)}`;
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export function normalizeSummaryTime(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
    return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? `${two(Number(match[1]))}:${match[2]}` : DAILY_SUMMARY_TIME;
}

function duration(ms) {
    const minutes = Math.floor(ms / 60_000);
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${two(minutes % 60)}min`;
}

function totalsText({ farmMs, gold, captures, shinies }) {
    return [
        `${duration(farmMs)} farmando`,
        `ouro líquido ${gold > 0 ? '+' : ''}${formatCompactBR(gold)}`,
        `${formatIntBR(captures)} ${captures === 1 ? 'captura' : 'capturas'}`,
        `${formatIntBR(shinies)} ${shinies === 1 ? 'shiny' : 'shinies'}`,
    ].join(', ');
}

/** O que ainda pede a pessoa nesta conta, só com o que o snapshot já traz. */
export function pendingOf(snap, now = Date.now()) {
    if (!snap?.session) return [];
    if (snap.status === 'paused') return [snap.autoPause ? 'parou sozinha' : 'pausada'];
    if (snap.status === 'standby') return ['jogo aberto em outro lugar'];
    if (snap.status !== 'connected' && snap.status !== 'bridge') return ['sem conexão'];
    const out = [];
    const intel = snap.gameIntel || {};
    if (intel.termsPending) out.push('termos do jogo para aceitar');
    if (intel.cap?.colecao?.danger) out.push(`Coleção em ${Math.round(num(intel.cap.colecao.pct))}%`);
    if (snap.vote?.available) out.push('voto diário');
    for (const [type, label] of [['raid', 'inscrição na Raid'], ['showdown', 'inscrição no Showdown']]) {
        const ev = intel.upcomingEvents?.[type];
        if (!ev || ev.inscrito || (type === 'showdown' && num(snap.trainer?.level) < 100)) continue;
        if (ev.active || (ev.startsAt > now && ev.startsAt - now <= EVENT_AHEAD_MS)) out.push(label);
    }
    return out;
}

/** Texto do aviso, ou null quando não há conta para resumir. */
export function buildDailySummary({ since, until, openMs, accounts, pending = [] }) {
    const list = Object.values(accounts);
    if (!list.length) return null;
    const lines = [`De ${stamp(since)} até ${stamp(until)}.`];
    if (until - since - openMs > CLOSED_NOTICE_MS) lines.push(`O Nexo ficou aberto por ${duration(openMs)} nesse período; só esse tempo entra na conta.`);
    if (list.length > 1) {
        const total = { farmMs: 0, ...ZERO };
        for (const item of list) for (const key of ['farmMs', ...COUNTERS]) total[key] += item[key];
        lines.push(`Somando as contas: ${totalsText(total)}.`);
    }
    for (const item of list) lines.push(`${item.nick}: ${totalsText(item)}.`);
    lines.push(pending.length ? `Pendente: ${pending.map(({ nick, items }) => `${nick} (${items.join(', ')})`).join('; ')}.` : 'Nada pendente.');
    return { title: `Resumo do dia ${stamp(until).slice(0, 5)}`, message: lines.join('\n') };
}

/**
 * @param {object} deps
 * @param {string|null} deps.path Arquivo com a soma do período e o dia do último envio.
 * @param {() => { enabled: boolean, time: string, ready: boolean }} deps.getPrefs Opção da pessoa; `ready` diz se já dá para enviar.
 * @param {(summary: { title: string, message: string }) => void} deps.send Envio ao celular.
 */
export function createDailySummary({ path = null, getPrefs, send, now = Date.now, warmupMs = WARMUP_MS, onRecovered } = {}) {
    const bootAt = now();
    const bases = new Map(); // conta -> última leitura dos contadores da sessão
    let lastTickAt = 0;
    let savedAt = 0;
    const fresh = (at, sentDay = '') => ({ version: VERSION, day: dayKey(at), since: at, openMs: 0, sentDay, accounts: {} });
    let state = load();

    function load() {
        try {
            const raw = path && existsSync(path) ? readJsonRecovering(path, { onRecovered }) : null;
            if (raw?.version === VERSION && num(raw.since) > 0 && raw.since <= bootAt) {
                const next = { ...fresh(raw.since, String(raw.sentDay || '')), day: String(raw.day || ''), openMs: Math.max(0, num(raw.openMs)) };
                for (const [key, item] of Object.entries(raw.accounts || {})) {
                    next.accounts[key] = { nick: String(item?.nick || key), farmMs: num(item?.farmMs), gold: num(item?.gold), captures: num(item?.captures), shinies: num(item?.shinies) };
                }
                return next;
            }
        } catch { /* ilegível: começa um período novo */ }
        return fresh(bootAt);
    }

    function flush() {
        if (!path) return;
        savedAt = now();
        try {
            mkdirSync(dirname(path), { recursive: true });
            writeFileAtomic(path, JSON.stringify(state), 'utf8');
        } catch { /* a soma segue em memória */ }
    }

    const restart = (at, sentDay = state.sentDay) => {
        state = fresh(at, sentDay);
        flush();
    };

    function collect(account, snap, nick, step) {
        const stats = snap?.stats;
        const online = snap?.status === 'connected' || snap?.status === 'bridge';
        if (!stats || (!snap.session && !online)) return; // vaga sem conta
        const current = { startedAt: stats.startedAt ?? null, gold: num(stats.netGold), captures: num(stats.captures), shinies: num(stats.shiniesCaptured) };
        const base = bases.get(account);
        // Início diferente: sessão zerada ou outra conta no lugar, e os contadores recomeçaram do zero.
        const from = base && (base.startedAt === null || base.startedAt === current.startedAt) ? base : ZERO;
        bases.set(account, current);
        const item = state.accounts[nick.toLowerCase()] ??= { nick, farmMs: 0, ...ZERO };
        for (const key of COUNTERS) item[key] += current[key] - from[key];
        if (online && !snap.trainer?.noCentro) item.farmMs += step;
    }

    /** Uma leitura de todas as contas. Envia no máximo uma vez por dia. */
    function tick(allSnaps, nickOf, at = now()) {
        const snaps = Object.fromEntries(Object.entries(allSnaps).filter(([, snap]) => snap));
        const { enabled, time, ready } = getPrefs();
        const today = dayKey(at);
        if (state.day !== today) {
            // O período só atravessa a meia-noite quando ontem teve resumo: assim nunca junta vários dias.
            if (enabled && state.sentDay === dayBefore(at)) state.day = today;
            else restart(at);
        }
        const step = lastTickAt ? Math.min(STEP_MAX_MS, Math.max(0, at - lastTickAt)) : 0;
        lastTickAt = at;
        state.openMs += step;
        for (const [account, snap] of Object.entries(snaps)) collect(account, snap, nickOf(snap, account), step);
        if (enabled && ready && state.sentDay !== today && clock(at) >= normalizeSummaryTime(time) && at - bootAt >= warmupMs) {
            const pending = Object.entries(snaps)
                .map(([account, snap]) => ({ nick: nickOf(snap, account), items: pendingOf(snap, at) }))
                .filter(({ items }) => items.length);
            const summary = buildDailySummary({ ...state, until: at, pending });
            // Grava antes de enviar: fechar o app logo depois não manda o mesmo resumo de novo.
            restart(at, today);
            if (summary) send(summary);
        } else if (enabled && at - savedAt >= SAVE_MS) {
            flush();
        }
    }

    /** Opção ligada ou horário trocado. Horário que já passou hoje fica para amanhã, em vez de sair na hora. */
    function reschedule(at = now()) {
        const { enabled, time } = getPrefs();
        const today = dayKey(at);
        if (enabled && state.sentDay !== today && clock(at) >= normalizeSummaryTime(time)) restart(at, today);
    }

    const nextIsToday = (at = now()) => state.sentDay !== dayKey(at);

    return { tick, reschedule, nextIsToday, flush };
}
