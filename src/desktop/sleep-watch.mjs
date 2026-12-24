// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot

const MIN_SLEEP_MS = 5 * 60_000;
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Avisa quando o PC ficou suspenso com conta farmando: sem isso o farm parado parece falha do bot.
 * @param {object} deps
 * @param {{ on: Function }} deps.monitor powerMonitor do Electron.
 * @param {() => number[]} deps.farming Contas farmando agora.
 * @param {(accounts: number[], text: string) => void} deps.notify
 */
export function watchSleep({ monitor, farming, notify, now = Date.now, minMs = MIN_SLEEP_MS }) {
    let since = 0;
    let accounts = [];
    monitor.on('suspend', () => {
        if (since) return; // o Windows pode avisar duas vezes: vale a primeira
        since = now();
        accounts = farming();
    });
    monitor.on('resume', () => {
        const from = since;
        since = 0;
        if (!from || !accounts.length || now() - from < minMs) return;
        notify(accounts, `O PC ficou suspenso das ${hhmm(from)} às ${hhmm(now())} e o farm parou nesse período.`);
    });
}
