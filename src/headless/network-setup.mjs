// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Felipe (gake) - Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
/**
 * Rede do Modo Eco. Com o jogo aberto quem conecta é o Chromium, que segue os certificados e o proxy do
 * Windows. No Eco quem conecta é o Node, que por padrão ignora os dois: em PC com antivírus que inspeciona
 * HTTPS ou rede com proxy, o jogo abria e o Eco falhava. Aqui o Node passa a seguir as mesmas regras.
 */
import diagnosticsChannel from 'node:diagnostics_channel';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';

/** O padrão do Node (250 ms por endereço) desiste cedo demais em rede lenta com IPv6 pela metade. */
export const ADDRESS_ATTEMPT_MS = 2_500;
const FAILURE_TTL_MS = 15_000;

/** Soma os certificados do Windows aos do Node, sem tirar nenhum. @returns {boolean} true quando valeu */
export function trustSystemCertificates(api = tls) {
    try {
        const current = api.getCACertificates('default');
        const known = new Set(current);
        const extra = api.getCACertificates('system').filter((cert) => !known.has(cert));
        if (extra.length) api.setDefaultCACertificates([...current, ...extra]);
        return true;
    } catch {
        return false; // Node sem essa função ou certificado ilegível: segue com os padrões
    }
}

/** "PROXY host:porta; DIRECT" (formato do Chromium) para URL. SOCKS o Node não fala: fica direto. */
export function parseProxyRule(rule) {
    const first = String(rule || '').split(';')[0].trim();
    const match = /^(PROXY|HTTPS)\s+([^\s/@]+:\d{1,5})$/i.exec(first);
    if (!match) return '';
    return `${match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${match[2]}`;
}

let activeProxy = '';
let undoProxy = null;

/** Aplica o proxy do sistema às conexões do Node; endereço local segue sempre direto. */
export function applySystemProxy(rule, setProxy = http.setGlobalProxyFromEnv) {
    const url = parseProxyRule(rule);
    if (url === activeProxy || typeof setProxy !== 'function') return activeProxy;
    try {
        undoProxy?.();
        undoProxy = null;
        activeProxy = '';
        if (url) {
            undoProxy = setProxy({ http_proxy: url, https_proxy: url, no_proxy: 'localhost,127.0.0.1,::1' });
            activeProxy = url;
        }
    } catch { /* regra inválida: conexão direta, como antes */ }
    return activeProxy;
}

const CAUSES = [
    [/CERT|SIGNATURE|SELF_SIGNED|ISSUER|ERR_TLS|ERR_SSL/, 'certificado recusado (antivírus ou rede inspecionando a conexão)'],
    [/ENOTFOUND|EAI_AGAIN/, 'endereço do jogo não encontrado (internet ou DNS)'],
    [/ETIMEDOUT|CONNECT_TIMEOUT/, 'o servidor do jogo não respondeu a tempo'],
    [/ECONNREFUSED|EACCES|EPERM/, 'conexão bloqueada (firewall, antivírus ou servidor fora do ar)'],
    [/ECONNRESET|EPIPE|UND_ERR_SOCKET/, 'a conexão foi cortada no meio'],
    [/ENETUNREACH|EHOSTUNREACH|ENETDOWN/, 'sem caminho até o servidor (internet, VPN ou proxy)'],
];

/** Motivo em português a partir do código da falha. Sem código conhecido, devolve o próprio código. */
export function describeFailure({ code = '', status = 0 } = {}) {
    if (status) return `o servidor do jogo respondeu HTTP ${status}`;
    const clean = String(code || '').toUpperCase();
    return CAUSES.find(([re]) => re.test(clean))?.[1] || clean;
}

const lastFailure = new Map();
const hostOf = (origin) => { try { return new URL(String(origin)).host; } catch { return ''; } };
let watching = false;

/** O WebSocket do Node entrega o erro vazio; o motivo só passa pelos canais de diagnóstico. */
export function watchConnectionFailures(now = Date.now) {
    if (watching) return;
    watching = true;
    diagnosticsChannel.subscribe('undici:request:error', ({ request, error }) => {
        const host = hostOf(request?.origin);
        const code = error?.code || error?.cause?.code || error?.errors?.[0]?.code || '';
        if (host && code) lastFailure.set(host, { code, at: now() });
    });
    diagnosticsChannel.subscribe('undici:request:headers', ({ request, response }) => {
        const host = hostOf(request?.origin);
        const status = Number(response?.statusCode || 0);
        if (host && request?.upgrade && status !== 101) lastFailure.set(host, { status, at: now() });
    });
}

/** Motivo da falha mais recente ao conectar no endereço, ou ''. */
export function connectionFailureReason(url, nowMs = Date.now()) {
    const found = lastFailure.get(hostOf(url));
    return found && nowMs - found.at <= FAILURE_TTL_MS ? describeFailure(found) : '';
}

let ready = false;
/** Uma vez por processo, antes da primeira conexão. */
export function prepareNodeNetwork() {
    if (ready) return;
    ready = true;
    watchConnectionFailures();
    trustSystemCertificates();
    try {
        if (net.getDefaultAutoSelectFamilyAttemptTimeout() < ADDRESS_ATTEMPT_MS) {
            net.setDefaultAutoSelectFamilyAttemptTimeout(ADDRESS_ATTEMPT_MS);
        }
    } catch { /* Node antigo */ }
}
