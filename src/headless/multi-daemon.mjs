// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Modo Ultra-Eco: roda as 4 contas em 1 unico processo Node (~60 MB RAM, zero Chromium/Electron/GPU).
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareDataRoot } from './data-dir.mjs';
import { CATALOG_POLL_MS, createCommandCatalog } from './command-catalog.mjs';
import { startGuiServer } from './gui-server.mjs';
import { createHeadlessHuntGuideEvaluator } from './hunt-guide.mjs';
import { createHumanPace } from './human-timing.mjs';

const ACCOUNT_IDS = [1, 2, 3, 4];

/**
 * Inicia todas as contas configuradas em um unico processo Node compartilhando o motor /hunt headless.
 * @param {object} [options] Opcoes de diretorio raiz, contas, portas e logger.
 * @returns {Promise<{ accounts: Map<number, object>, close: () => Promise<void> }>} Instancia do daemon.
 */
export async function startMultiAccountDaemon(options = {}) {
    const rootDir = resolve(options.rootDir || process.cwd());
    const accountIds = Array.isArray(options.accountIds) && options.accountIds.length
        ? options.accountIds
        : ACCOUNT_IDS;
    const basePort = Number.isInteger(options.basePort) ? options.basePort : 17890;
    const useRandomPort = options.port === 0;
    const autoStart = options.autoStart !== false;
    const logger = options.log || ((msg) => console.log(msg));
    const sharedHuntGuide = options.headlessHuntGuide !== undefined
        ? options.headlessHuntGuide
        : createHeadlessHuntGuideEvaluator({ cwd: rootDir });
    const shouldStaggerBoot = options.staggerBoot === true || (!process.env.NODE_TEST_CONTEXT && options.staggerBoot !== false);
    const bootPace = options.humanPace || createHumanPace({ enabled: shouldStaggerBoot, rand: options.rand });

    // Uma leitura do código do jogo serve a todas as contas.
    const commandCatalog = options.commandCatalog ?? (process.env.NODE_TEST_CONTEXT ? null : createCommandCatalog());
    void commandCatalog?.refresh();
    const catalogTimer = commandCatalog && setInterval(() => void commandCatalog.refresh(), CATALOG_POLL_MS);
    catalogTimer?.unref();

    const accounts = new Map();
    const bootTimers = new Set();
    let activeBootIndex = 0;
    let closed = false;
    const clearBootTimers = () => {
        for (const timer of bootTimers) clearTimeout(timer);
        bootTimers.clear();
    };

    for (const acc of accountIds) {
        const isPrimary = acc === 1;
        const cwd = isPrimary ? rootDir : resolve(rootDir, '.pokebot-accounts', String(acc));
        const accNum = Number(acc);
        const portOffset = Number.isInteger(accNum) && accNum >= 1 ? accNum - 1 : accounts.size;
        const port = useRandomPort ? 0 : (basePort + portOffset);
        const opts = {
            port,
            host: '127.0.0.1',
            cwd,
            useExistingBrowser: options.useExistingBrowser !== undefined ? Boolean(options.useExistingBrowser) : isPrimary,
            enableBrowserProfilePicker: options.enableBrowserProfilePicker !== undefined ? Boolean(options.enableBrowserProfilePicker) : true,
            disableBrowserProfileSync: options.disableBrowserProfileSync === true,
            useEmbeddedBrowser: false,
            isolatedAccount: !isPrimary,
            autoStart: false,
            autoLoginOnMissingSession: options.autoLoginOnMissingSession !== undefined ? Boolean(options.autoLoginOnMissingSession) : false,
            headlessHuntGuide: sharedHuntGuide,
            commandCatalog,
        };

        let instance;
        try {
            instance = await startGuiServer(opts);
        } catch (err) {
            try {
                if (err?.code !== 'EADDRINUSE' && err?.code !== 'EACCES') throw err;
                instance = await startGuiServer({ ...opts, port: 0 });
            } catch (fatal) {
                closed = true;
                clearInterval(catalogTimer);
                clearBootTimers();
                // Uma conta falhou ao subir: fecha as que já estavam abertas e o guia compartilhado
                // antes de propagar, senão ficam portas e timers vivos para quem chamou sem sair do processo.
                await Promise.allSettled([...accounts.values()].map((entry) => entry.instance?.close?.()));
                if (options.headlessHuntGuide === undefined) {
                    try { sharedHuntGuide?.dispose?.(); } catch { /* ignore */ }
                }
                throw fatal;
            }
        }

        const rawSess = instance.controller.getRawSession();
        const hasSession = Boolean(rawSess?.token && rawSess?.nick);
        // Conta pausada pelo usuário continua pausada ao reabrir; contas 2..4 entram escalonadas para nao disparar rajada do mesmo IP.
        if (autoStart && hasSession) {
            const delayMs = bootPace.accountBootOffset(activeBootIndex);
            activeBootIndex += 1;
            if (delayMs > 0) {
                const bootTimer = setTimeout(() => {
                    bootTimers.delete(bootTimer);
                    if (closed) return;
                    instance.controller.startOnBoot();
                }, delayMs);
                bootTimer.unref?.();
                bootTimers.add(bootTimer);
            } else {
                instance.controller.startOnBoot();
            }
        }
        const paused = instance.controller.getSnapshot({ lite: true, includeHunts: false, advisorLists: false, includeCatalogs: false }).status === 'paused';
        accounts.set(acc, { account: acc, instance, port: instance.port, hasSession, nick: rawSess?.nick || null });
        logger(
            `[Nexo PokeBot Eco] Conta ${acc} (${rawSess?.nick || 'sem sessao'}): ` +
            `${paused ? 'PAUSADA' : (hasSession && autoStart ? 'FARMANDO' : 'STANDBY')} · ${instance.panelUrl}`
        );
    }

    let closePromise = null;
    const close = () => {
        if (closePromise) return closePromise;
        closed = true;
        clearInterval(catalogTimer);
        clearBootTimers();
        closePromise = (async () => {
            const closing = [...accounts.values()].map((entry) => entry.instance?.close?.().catch(() => {}));
            accounts.clear();
            await Promise.allSettled(closing);
            if (options.headlessHuntGuide === undefined) {
                try { sharedHuntGuide?.dispose?.(); } catch { /* ignore */ }
            }
        })();
        return closePromise;
    };

    return { accounts, close };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
    try {
        // Dados fora da pasta do app (que costuma estar no OneDrive): ver data-dir.mjs.
        const { dataRoot } = prepareDataRoot({
            legacyRoot: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'),
            log: (msg) => console.log(msg),
        });
        const daemon = await startMultiAccountDaemon({ rootDir: dataRoot });
        console.log('[Nexo PokeBot Eco] 1 unico processo Node ativo. Pressione Ctrl+C para encerrar todas as contas.');

        let exiting = false;
        const shutdown = async () => {
            if (exiting) return;
            exiting = true;
            console.log('\n[Nexo PokeBot Eco] Encerrando contas...');
            try {
                await daemon.close();
            } finally {
                process.exit(0);
            }
        };
        process.on('SIGINT', () => void shutdown());
        process.on('SIGTERM', () => void shutdown());
    } catch (err) {
        console.error('[Nexo PokeBot Eco] Erro fatal:', err?.message || err);
        process.exit(1);
    }
}
