// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Junta as peças do "Usar fora de casa": porta restrita do painel, programa de conexão e aviso do endereço ao celular.
// Não importa nada do Electron: o main.mjs entrega o que for preciso, e os testes rodam no Node.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { readJsonRecovering, writeFileAtomic } from '../headless/atomic-write.mjs';
import { normalizeSummaryTime } from '../headless/daily-summary.mjs';
import { decryptText, encryptText, isEncrypted } from '../headless/secret-store.mjs';
import { controlTopicFor, createRemoteBeacon, isRemoteKey } from '../headless/remote-beacon.mjs';
import { CLOUDFLARED, createRemoteTunnel } from '../headless/remote-tunnel.mjs';

const KEY_CONTEXT = 'mobile-remote-key';

/** Preferências do celular. Gravar um campo mantém os outros, inclusive os que esta versão não conhece. */
export function createMobilePrefs({ path, onRecovered } = {}) {
    const readRaw = () => {
        try {
            const parsed = existsSync(path) ? readJsonRecovering(path, { onRecovered }) : null;
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    };
    const read = () => {
        const raw = readRaw();
        const savedKey = isEncrypted(raw.remoteKey) ? decryptText(raw.remoteKey, KEY_CONTEXT) : raw.remoteKey;
        return {
            enabled: raw.enabled === true,
            pushTopic: typeof raw.pushTopic === 'string' ? raw.pushTopic.trim() : '',
            remoteEnabled: raw.remoteEnabled === true,
            remoteKey: isRemoteKey(savedKey) ? savedKey : '',
            dailySummary: raw.dailySummary === true,
            dailySummaryTime: normalizeSummaryTime(raw.dailySummaryTime),
        };
    };
    const write = (patch = {}) => {
        const next = { ...readRaw() };
        for (const field of ['enabled', 'remoteEnabled', 'dailySummary']) if (typeof patch[field] === 'boolean') next[field] = patch[field];
        if (typeof patch.pushTopic === 'string' && patch.pushTopic.trim()) next.pushTopic = patch.pushTopic.trim();
        if (typeof patch.dailySummaryTime === 'string') next.dailySummaryTime = normalizeSummaryTime(patch.dailySummaryTime);
        if (isRemoteKey(patch.remoteKey)) next.remoteKey = encryptText(patch.remoteKey, KEY_CONTEXT) ?? patch.remoteKey;
        try {
            mkdirSync(dirname(path), { recursive: true });
            writeFileAtomic(path, JSON.stringify(next, null, 2), 'utf8');
            return true;
        } catch {
            return false;
        }
    };
    return { read, write };
}

/**
 * @param {object} deps
 * @param {() => object|null} deps.getServer Servidor do celular em uso (ou null quando desligado).
 * @param {{ read: Function, write: Function }} deps.prefs Preferências de createMobilePrefs.
 */
export function createRemoteAccess({
    dataRoot,
    getServer,
    prefs,
    log = () => {},
    createTunnel = createRemoteTunnel,
    createBeacon = createRemoteBeacon,
} = {}) {
    let port = 0;
    let percent = 0;
    let beacon = null;
    let announced = false;
    // Cada liga/desliga invalida o anterior, que pode estar no meio do download.
    let turn = 0;

    const openBeaconChannel = () => {
        beacon?.close();
        const { pushTopic, remoteKey } = prefs.read();
        const topic = controlTopicFor(pushTopic);
        beacon = topic && remoteKey ? createBeacon({ topic, key: remoteKey }) : null;
    };

    const announce = (url, state) => {
        if (!beacon || (state === 'off' && !announced)) return Promise.resolve();
        announced = state === 'on';
        return Promise.resolve(beacon.announce({ url, state })).catch((err) => log(`[acesso remoto] ${err?.message || err}`));
    };

    const tunnel = createTunnel({
        dataRoot,
        getTargetPort: () => port,
        log,
        onState: ({ status, url }) => {
            getServer()?.setRemoteUrl(url);
            if (status === 'on') void announce(url, 'on');
        },
    });

    async function turnOn({ allowDownload }) {
        const mine = ++turn;
        const server = getServer();
        if (!server) return;
        openBeaconChannel();
        if (allowDownload && !tunnel.isInstalled()) {
            percent = 0;
            const res = await tunnel.install({ onProgress: (p) => { percent = p.percent; } });
            if (!res.ok || mine !== turn) return;
        }
        ({ port } = await server.startRemoteListener());
        if (mine !== turn) return;
        await tunnel.start();
    }

    async function turnOff({ waitFarewell = false } = {}) {
        turn += 1;
        const channel = beacon;
        const farewell = announce('', 'off').finally(() => channel?.close());
        beacon = null;
        await tunnel.stop();
        port = 0;
        await getServer()?.stopRemoteListener();
        if (waitFarewell) await farewell;
    }

    const runInBackground = (promise) => {
        promise.catch((err) => log(`[acesso remoto] ${err?.message || err}`));
    };

    return {
        /** A pessoa ligou na tela e confirmou o download. Volta na hora: a tela acompanha pelo estado. */
        enable() {
            if (!getServer()) return { ok: false, error: 'Ligue primeiro o acesso pelo celular.' };
            prefs.write({ remoteEnabled: true });
            if (!['starting', 'installing', 'publishing', 'on'].includes(tunnel.getState().status)) runInBackground(turnOn({ allowDownload: true }));
            return { ok: true };
        },
        async disable() {
            prefs.write({ remoteEnabled: false });
            await turnOff();
            return { ok: true };
        },
        /** Abertura do app ou religada do painel: volta como estava, sem baixar nada por conta própria. */
        resume() {
            if (prefs.read().remoteEnabled && getServer()) runInBackground(turnOn({ allowDownload: false }));
        },
        /** Painel desligado ou app fechando: para tudo e mantém a preferência. */
        shutdown: (opts) => turnOff(opts).catch((err) => log(`[acesso remoto] ${err?.message || err}`)),
        /** Aparelhos revogados: a chave nova impede que eles sigam lendo o endereço do PC. */
        rotateKey(remoteKey) {
            prefs.write({ remoteKey });
            if (!beacon) return;
            openBeaconChannel();
            const { status, url } = tunnel.getState();
            if (status === 'on') void announce(url, 'on');
        },
        checkNow: () => tunnel.checkNow?.(),
        getState() {
            const { status, url, error } = tunnel.getState();
            return {
                enabled: prefs.read().remoteEnabled,
                installed: tunnel.isInstalled(),
                status,
                url,
                error,
                percent: status === 'installing' ? percent : 0,
                downloadMB: Math.round(CLOUDFLARED.size / 1_000_000),
            };
        },
    };
}
