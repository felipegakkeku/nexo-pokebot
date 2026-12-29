// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Runner CLI do motor headless via WebSocket nativo (Node 22+), sem dependencias externas.
import { resolve } from 'node:path';
import {
    resolveHeadlessSession,
    saveSessionCache,
    decodeJwtPayload,
} from './session-extractor.mjs';
import {
    DEFAULT_WS_URL,
    DEFAULT_ORIGIN,
    chavePokedex,
    renovaOVigia,
    computeReconnectDelay,
    createStateMerger,
    createFieldTracker,
    evaluateHeadlessTick,
    refreshAutoSet,
    forgetUnsentAction,
    forgetReplacedTry,
    reopenUnanswered,
    ingestItemHeal,
    mysticBallDeadline,
} from './protocol-engine.mjs';
import { noteAutoSetSent } from './native-heal.mjs';
import { createHumanPace } from './human-timing.mjs';
import { createLiveRewardsBridge, trySilentProfileCookieSync } from './gui-server.mjs';
import { installWebSocketPolyfill } from './ws-polyfill.mjs';
import { prepareNodeNetwork } from './network-setup.mjs';
import { formatIntBR } from './format-br.mjs';
import { createScreenContext } from './screen-context.mjs';
import { accountBlockReason, createServerGuard } from './server-guard.mjs';

const USER_AGENT = 'Nexo-PokeBot-Headless/1.0';
const PING_INTERVAL_MS = 25_000;
const WATCHDOG_INTERVAL_MS = 10_000;
const WATCHDOG_TIMEOUT_MS = 35_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const SESSION_INVALID_MAX_RETRIES = 3;
const CLI_ACTION_GAP_MS = 700;
const SERVER_BLOCK_TEXT = {
    'server-ban': 'O jogo informou que esta conta esta suspensa. Abra o jogo para ver o motivo e o prazo.',
    'server-network-ban': 'O jogo bloqueou esta rede ou provedor. Fale com o suporte do jogo.',
    'server-login': 'O jogo pediu para entrar de novo nesta conta.',
    'server-terms': 'O jogo pediu o aceite dos Termos novos. Abra o jogo, leia e decida.',
};
const CLI_SPACED_ACTIONS = new Set([
    'auto.set', 'shop.buy', 'passe.resgatar', 'prey.roletar', 'prey.escolher', 'chocadeira.colocar',
    'ovoShiny.fabricar', 'sacrificio.resgatar', 'raid.inscrever', 'showdown.inscrever', 'pokemon.evoluir',
    'casa.usar', 'bicicleta.equipar', 'pvp.quest.resgatarTudo', 'outland.tier',
]);
const CLI_MAINTENANCE_SHUFFLE = new Set([
    'passe.resgatar', 'pvp.quest.resgatarTudo', 'prey.roletar', 'chocadeira.colocar',
    'ovoShiny.fabricar', 'sacrificio.resgatar', 'casa.usar', 'bicicleta.equipar',
]);

/**
 * Faz o parse de argumentos CLI para o runner headless.
 * @param {string[]} argv Lista de argumentos (sem node e script).
 * @returns {object} Opcoes normalizadas de execucao.
 */
export function parseCliArgs(argv = []) {
    const args = {
        checkSession: false,
        nick: null,
        token: null,
        dispositivo: null,
        sessionFile: null,
        hunt: null,
        economy: 'auto',
        pingOnly: false,
        standby: false,
        standbySec: 180,
        durationSec: 0,
        statusIntervalSec: 15,
        help: false,
    };

    const list = Array.isArray(argv) ? argv : [];
    for (let i = 0; i < list.length; i++) {
        const raw = String(list[i] ?? '');
        const eqIdx = raw.startsWith('--') ? raw.indexOf('=') : -1;
        const flag = eqIdx > 0 ? raw.slice(0, eqIdx) : raw;
        const inlineVal = eqIdx > 0 ? raw.slice(eqIdx + 1) : null;

        const readNextValue = () => {
            if (inlineVal !== null) return inlineVal;
            if (i + 1 < list.length) {
                i += 1;
                return String(list[i] ?? '');
            }
            return null;
        };

        if (flag === '--check-session' || flag === '--dry-run') {
            args.checkSession = true;
        } else if (flag === '--help' || flag === '-h') {
            args.help = true;
        } else if (flag === '--economy') {
            args.economy = 'on';
        } else if (flag === '--ping-only') {
            args.economy = 'on';
            args.pingOnly = true;
        } else if (flag === '--no-economy') {
            args.economy = 'off';
        } else if (flag === '--standby') {
            args.standby = true;
        } else if (flag === '--nick') {
            const v = readNextValue();
            if (v) args.nick = v;
        } else if (flag === '--token') {
            const v = readNextValue();
            if (v) args.token = v;
        } else if (flag === '--dispositivo') {
            const v = readNextValue();
            if (v) args.dispositivo = v;
        } else if (flag === '--session-file') {
            const v = readNextValue();
            if (v) args.sessionFile = v;
        } else if (flag === '--hunt') {
            const v = readNextValue();
            if (v) args.hunt = v;
        } else if (flag === '--standby-sec') {
            const n = Number(readNextValue());
            if (Number.isFinite(n)) args.standbySec = Math.max(5, n);
        } else if (flag === '--duration') {
            const n = Number(readNextValue());
            if (Number.isFinite(n) && n > 0) args.durationSec = n;
        } else if (flag === '--status-interval') {
            const n = Number(readNextValue());
            if (Number.isFinite(n)) args.statusIntervalSec = Math.max(1, n);
        }
    }

    return args;
}

function printHelp() {
    console.log([
        'Nexo PokeBot Headless v1.0 (PokeIdle WebSocket Standalone)',
        '',
        'Uso:',
        '  node headless-farm.mjs [opcoes]',
        '',
        'Opcoes:',
        '  --check-session, --dry-run   Valida e exibe resumo da sessao sem conectar',
        '  --nick <nick>                Nick da conta (ou POKEIDLE_NICK)',
        '  --token <jwt>                JWT de sessao (ou POKEIDLE_TOKEN)',
        '  --dispositivo <uuid>         UUID do dispositivo (ou POKEIDLE_DISPOSITIVO)',
        '  --session-file <path>        Caminho alternativo do arquivo de sessao JSON',
        '  --hunt <slug>                Seleciona a hunt alvo ao conectar',
        '  --economy                    Forca modo economia ligado no servidor',
        '  --no-economy                 Forca modo economia desligado (recebe campo)',
        '  --lives / --no-lives         Liga/desliga farm automatico de Twitch e Kick',
        '  --standby                    Aguarda e reconecta apos close 4001 (navegador)',
        '  --standby-sec <n>            Segundos de espera no standby (padrao: 180, min: 5)',
        '  --duration <sec>             Tempo maximo em segundos antes de encerrar (0 = infinito)',
        '  --status-interval <sec>      Intervalo do log de status (padrao: 15, min: 1)',
        '  -h, --help                   Exibe esta ajuda',
    ].join('\n'));
}

function formatTokenValidity(exp) {
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return 'sem expiracao informada';
    const expMs = exp < 1e12 ? exp * 1000 : exp;
    const iso = new Date(expMs).toISOString();
    const diffMs = expMs - Date.now();
    if (diffMs <= 0) return `expirado em ${iso}`;
    const mins = Math.floor(diffMs / 60_000);
    return `valido ate ${iso} (${mins} min restantes)`;
}

function buildHeadlessConfig(prefs, targetHunt) {
    const p = prefs && typeof prefs === 'object' ? prefs : {};
    return {
        caidosEnabled: p.caidosEnabled ?? true,
        smartBallSelect: p.smartBallSelect ?? true,
        preferredBall: p.preferredBall || 'auto',
        shinyBall: p.shinyBall || 'best',
        ballEconomy: Boolean(p.ballEconomy),
        ballMaxGoldPerThrow: typeof p.ballMaxGoldPerThrow === 'number' ? p.ballMaxGoldPerThrow : 0,
        highLevelUltraThreshold: typeof p.highLevelUltraThreshold === 'number' ? p.highLevelUltraThreshold : 20,
        prioritizeExpiring: p.prioritizeExpiring ?? true,
        economyPingOnly: Boolean(p.economyPingOnly),
        restockEnabled: p.restockEnabled ?? true,
        autoUpgradeBalls: p.autoUpgradeBalls ?? true,
        minGoldReserve: typeof p.minGoldReserve === 'number' ? p.minGoldReserve : 50000,
        minBalls: typeof p.minBalls === 'number' ? p.minBalls : 10,
        targetBalls: typeof p.targetBalls === 'number' ? p.targetBalls : 50,
        restockSmallPotion: p.restockSmallPotion ?? true,
        minPotions: typeof p.minPotions === 'number' ? p.minPotions : 10,
        targetPotions: typeof p.targetPotions === 'number' ? p.targetPotions : 40,
        preferredPotionIds: Array.isArray(p.preferredPotionIds) ? p.preferredPotionIds : [],
        restockPotionId: p.restockPotionId ?? 0,
        potionOptimize: p.potionOptimize,
        minRevives: typeof p.minRevives === 'number' ? p.minRevives : 5,
        targetRevives: typeof p.targetRevives === 'number' ? p.targetRevives : 20,
        restockRevive: p.restockRevive ?? true,
        ensureNativeAutoHeal: p.ensureNativeAutoHeal ?? true,
        dailyPassEnabled: p.dailyPassEnabled ?? true,
        preyEnabled: p.preyEnabled ?? true,
        preySelection: p.preySelection,
        incubatorEnabled: p.incubatorEnabled ?? true,
        incubatorFirst: p.incubatorFirst,
        autoCraftShinyEgg: p.autoCraftShinyEgg ?? true,
        autoSacrificeRedeem: p.autoSacrificeRedeem ?? false,
        autoSacrificeMinPts: p.autoSacrificeMinPts,
        autoRaidEnroll: p.autoRaidEnroll ?? false,
        autoShowdownEnroll: p.autoShowdownEnroll ?? false,
        autoMisticoEnter: p.autoMisticoEnter ?? false,
        autoOutlandTier: p.autoOutlandTier ?? false,
        autoSeasonalSwap: p.autoSeasonalSwap ?? false,
        autoTeamManage: p.autoTeamManage ?? false,
        autoPokedexEvolve: p.autoPokedexEvolve ?? false,
        autoSafariSmart: p.autoSafariSmart ?? false,
        autoSafariRequireAllBuffs: p.autoSafariRequireAllBuffs ?? false,
        autoSafariReserveTickets: p.autoSafariReserveTickets ?? 0,
        targetHuntSlug: targetHunt || null,
        liveEnabled: p.liveEnabled ?? true,
        liveWatchTwitch: p.liveWatchTwitch ?? true,
        liveWatchKick: p.liveWatchKick ?? true,
        liveAutoClaimChest: p.liveAutoClaimChest ?? true,
        liveAutoRedeem: p.liveAutoRedeem ?? true,
        liveRewardType: ['xp', 'captura', 'shiny'].includes(p.liveRewardType) ? p.liveRewardType : 'xp',
        liveTwitchRewards: Array.isArray(p.liveTwitchRewards) ? p.liveTwitchRewards : undefined,
        liveKickRewards: Array.isArray(p.liveKickRewards) ? p.liveKickRewards : undefined,
        liveRewardTier: typeof p.liveRewardTier === 'string' ? p.liveRewardTier : undefined,
        liveSmartBalance: typeof p.liveSmartBalance === 'boolean' ? p.liveSmartBalance : undefined,
        liveBuffPriority: Array.isArray(p.liveBuffPriority) ? p.liveBuffPriority : undefined,
        liveSyncPlatforms: typeof p.liveSyncPlatforms === 'boolean' ? p.liveSyncPlatforms : undefined,
        liveTargetHours: typeof p.liveTargetHours === 'number' && Number.isFinite(p.liveTargetHours) ? p.liveTargetHours : undefined,
        liveTargetHoursByKind: p.liveTargetHoursByKind && typeof p.liveTargetHoursByKind === 'object' && !Array.isArray(p.liveTargetHoursByKind)
            ? p.liveTargetHoursByKind
            : undefined,
        liveChannelRewards: p.liveChannelRewards && typeof p.liveChannelRewards === 'object' && !Array.isArray(p.liveChannelRewards)
            ? p.liveChannelRewards
            : undefined,
        liveGuardThresholdMin: typeof p.liveGuardThresholdMin === 'number' ? p.liveGuardThresholdMin : 30,
        liveMaxSlots: typeof p.liveMaxSlots === 'number' ? p.liveMaxSlots : 4,
        liveMaxTwitchSlots: typeof p.liveMaxTwitchSlots === 'number'
            ? p.liveMaxTwitchSlots
            : (typeof p.liveMaxSlots === 'number' ? p.liveMaxSlots : 4),
        liveMaxKickSlots: typeof p.liveMaxKickSlots === 'number' ? p.liveMaxKickSlots : 2,
        liveTwitchToken: typeof p.liveTwitchToken === 'string' && p.liveTwitchToken ? p.liveTwitchToken : (process.env.TWITCH_AUTH_TOKEN || ''),
        liveTwitchDeviceId: typeof p.liveTwitchDeviceId === 'string' ? p.liveTwitchDeviceId : '',
        liveKickToken: typeof p.liveKickToken === 'string' && p.liveKickToken ? p.liveKickToken : (process.env.KICK_SESSION_TOKEN || ''),
        liveCustomTwitch: typeof p.liveCustomTwitch === 'string' ? p.liveCustomTwitch : '',
        liveCustomKick: typeof p.liveCustomKick === 'string' ? p.liveCustomKick : '',
    };
}

function createEmptyCatalog() {
    return {
        ballPrices: {},
        itemPrices: {},
        itemHeal: {},
        prices: {},
        itemNames: {},
        huntSpeciesBySlug: {},
        huntSpeciesId: null,
        huntNames: {},
        huntsBySlug: {},
        huntsList: [],
        pokemonNames: {},
        pokemonIdByName: {},
        typeChart: null,
    };
}

function ingestPriceEntries(source, targetPrices, combinedPrices, targetNames) {
    if (!source) return;
    const entries = Array.isArray(source)
        ? source.map((item) => [item?.id ?? item?.chave ?? item?.slug ?? item?.key, item])
        : Object.entries(source);

    for (const [rawId, item] of entries) {
        if (item == null) continue;
        const id = typeof item === 'object' ? (item.id ?? item.chave ?? rawId) : rawId;
        if (id === undefined || id === null || id === '') continue;

        const price = typeof item === 'number'
            ? item
            : Number(item.priceGold ?? item.precoGold ?? item.preco ?? item.price ?? item.gold ?? NaN);
        if (Number.isFinite(price) && price >= 0) {
            targetPrices[id] = price;
            combinedPrices[id] = price;
        }
        if (typeof item === 'object') {
            const name = item.nome ?? item.name ?? item.label ?? item.titulo;
            if (name) targetNames[id] = String(name);
        }
    }
}

function ingestWelcomeCatalog(welcomeMsg, catalog) {
    ingestPriceEntries(welcomeMsg?.catalogoBolas, catalog.ballPrices, catalog.prices, catalog.itemNames);
    ingestPriceEntries(welcomeMsg?.itensNossos, catalog.itemPrices, catalog.prices, catalog.itemNames);
    ingestPriceEntries(welcomeMsg?.itensCompraveis, catalog.itemPrices, catalog.prices, catalog.itemNames);
    catalog.itemHeal ??= {};
    ingestItemHeal(welcomeMsg?.itensNossos, catalog.itemHeal);
    ingestItemHeal(welcomeMsg?.itensCompraveis, catalog.itemHeal);

    const hunts = welcomeMsg?.hunts;
    if (!hunts) return;
    const entries = Array.isArray(hunts)
        ? hunts.map((h) => [h?.slug, h])
        : Object.entries(hunts);

    catalog.huntsBySlug = {};
    catalog.pokemonIdByName ??= {};
    const huntsList = [];
    for (const [rawSlug, hunt] of entries) {
        if (!hunt || typeof hunt !== 'object') continue;
        const slug = hunt.slug ?? rawSlug;
        if (!slug) continue;

        const especies = Array.isArray(hunt.especies) ? hunt.especies : [];
        let primarySpecies = null;
        let primaryWeight = -1;
        const normalizedSpecies = [];
        for (const sp of especies) {
            if (!sp || sp.pokeId == null) continue;
            const pid = Number(sp.pokeId);
            const spName = sp.nome ? String(sp.nome) : (catalog.pokemonNames[pid] || `#${pid}`);
            if (sp.nome) {
                catalog.pokemonNames[pid] = spName;
                catalog.pokemonIdByName[spName.trim().toLowerCase()] = pid;
            }
            const weight = Number(sp.pontos || 0);
            const keyNum = chavePokedex(pid);
            normalizedSpecies.push({
                pokeId: pid,
                key: keyNum != null ? String(keyNum) : String(pid),
                nome: spName,
                pontos: weight,
            });
            if (primarySpecies == null || weight > primaryWeight) {
                primarySpecies = pid;
                primaryWeight = weight;
            }
        }

        const speciesId = primarySpecies ?? hunt.speciesId ?? hunt.especieId ?? hunt.pokemonId ?? hunt.idEspecie ?? hunt.pokemon?.speciesId ?? hunt.pokemon?.id ?? null;
        if (speciesId !== null && speciesId !== undefined) {
            catalog.huntSpeciesBySlug[slug] = speciesId;
        }
        const huntName = String(hunt.nome ?? hunt.name ?? hunt.titulo ?? slug);
        catalog.huntNames[slug] = huntName;
        const huntInfo = {
            slug: String(slug),
            nome: huntName,
            area: String(hunt.area ?? hunt.regiao ?? ''),
            nivel: Number(hunt.nivel ?? hunt.level ?? 0) || 0,
            requer: hunt.requer ?? null,
            speciesId,
            especies: normalizedSpecies,
        };
        catalog.huntsBySlug[slug] = huntInfo;
        huntsList.push(huntInfo);

        const pokeName = hunt.pokemonNome ?? hunt.pokemonName ?? hunt.especieNome ?? hunt.pokemon?.nome ?? hunt.pokemon?.name;
        if (speciesId !== null && speciesId !== undefined && pokeName && !catalog.pokemonNames[speciesId]) {
            catalog.pokemonNames[speciesId] = String(pokeName);
            catalog.pokemonIdByName[String(pokeName).trim().toLowerCase()] = Number(speciesId);
        }
    }
    huntsList.sort((a, b) => (a.nivel - b.nivel) || a.nome.localeCompare(b.nome));
    catalog.huntsList = huntsList;
    if (welcomeMsg?.tabelaTipos && typeof welcomeMsg.tabelaTipos === 'object') {
        catalog.typeChart = welcomeMsg.tabelaTipos;
    }
}

function attachWsListeners(ws, { onOpen, onMessage, onClose, onError }) {
    if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);
    } else {
        ws.onopen = onOpen;
        ws.onmessage = onMessage;
        ws.onclose = onClose;
        ws.onerror = onError;
    }
}

function formatStatusLine(state, tracker, catalog, stats, livesSnap) {
    const slug = state?.huntSlug || tracker.lastHuntSlug || '-';
    const huntLabel = catalog.huntNames?.[slug] ? `${catalog.huntNames[slug]} (${slug})` : slug;
    const rawGold = Number(state?.treinador?.ouro ?? state?.treinador?.gold ?? state?.ouro ?? state?.gold ?? 0);
    const gold = Number.isFinite(rawGold) ? rawGold : 0;
    const shinySuffix = stats.shiniesCaptured > 0 ? ` (${stats.shiniesCaptured} shiny)` : '';
    const livesPart = livesSnap?.enabled
        ? ` | Lives: ${livesSnap.minutesWatched}m/${livesSnap.chestsClaimed}b/${livesSnap.rewardsRedeemed}r`
        : '';
    return [
        `[Headless] Hunt: ${huntLabel}`,
        `Gold: ${formatIntBR(gold)}`,
        `Kills: ${stats.kills}`,
        `XP: ${formatIntBR(stats.xpGained)}`,
        `Capturas: ${stats.captures}${shinySuffix}`,
        `Bolas: ${stats.ballsThrown}`,
        `Pongs: ${stats.pongs}${livesPart}`,
    ].join(' | ');
}

/**
 * Processa eventos de um frame `batalha` no runner CLI, isolando falhas por evento.
 * @param {object} params Parametros: msg, field, stats, tracker, catalog, merger, screen e ts.
 * @returns {{ addedCorpse: boolean }} Indica se algum corpo foi adicionado ao campo.
 */
export function applyCliBattleEvents({
    msg,
    field,
    stats,
    tracker,
    catalog = {},
    merger = null,
    screen = null,
    ts = Date.now(),
}) {
    const eventos = Array.isArray(msg?.ev)
        ? msg.ev
        : (Array.isArray(msg?.eventos)
            ? msg.eventos
            : (Array.isArray(msg?.evento)
                ? msg.evento
                : (msg?.evento && typeof msg.evento === 'object' ? [msg.evento] : [msg])));
    let addedCorpse = false;
    for (const e of eventos) {
        if (!e || typeof e !== 'object') continue;
        try {
            if (field?.applyBattleEvent?.(e, ts)) {
                addedCorpse = true;
            }
            const kind = e.k || (e.t !== 'batalha' ? e.t : undefined) || e.tipo || e.acao || e.evento;
            if (kind === 'ataque') {
                stats.attacks += 1;
                screen?.noteAttack();
            } else if (kind === 'tfaPedir' && e.acao) {
                screen?.codeNeeded.add(String(e.acao));
                console.warn('[Headless] O jogo pede o código de verificação para esta ação. Ela só sai pela tela do jogo.');
            } else if (kind === 'cura') {
                stats.heals += 1;
            } else if (kind === 'revive') {
                stats.revivesUsed = (stats.revivesUsed || 0) + 1;
            } else if (kind === 'morte' && e.quem === 'jogador') {
                stats.playerDeaths = (stats.playerDeaths || 0) + 1;
                tracker.lastPlayerDeathAt = ts;
            } else if (kind === 'morte' && e.quem !== 'jogador') {
                stats.kills += 1;
                const xp = Number(e.xpPokemon ?? e.xp ?? 0);
                if (Number.isFinite(xp)) stats.xpGained += xp;
                const ouro = Number(e.ouro || 0);
                if (Number.isFinite(ouro)) stats.goldGained += ouro;
            } else if (kind === 'bossMorto') {
                const xp = Number(e.xpPokemon ?? e.xp ?? 0);
                if (Number.isFinite(xp)) stats.xpGained += xp;
                const ouro = Number(e.valor || e.ouro || 0);
                if (Number.isFinite(ouro)) stats.goldGained += ouro;
            } else if (kind === 'bola') {
                stats.ballsThrown += 1;
            } else if (kind === 'capturado') {
                stats.captures += 1;
                const isShiny = Boolean(e.pokemon?.shiny);
                if (isShiny) stats.shiniesCaptured += 1;
                const name = e.pokemon?.nome || e.pokemon?.name || catalog?.pokemonNames?.[e.pokemon?.speciesId] || `#${e.pokemon?.speciesId ?? '?'}`;
                const level = e.pokemon?.level ?? e.pokemon?.nivel ?? '?';
                console.log(`[Headless] Capturado${isShiny ? ' SHINY' : ''}: ${name} (Nv ${level})`);
            }
        } catch (err) {
            console.warn(`[Headless] Evento de batalha inesperado ignorado: ${err?.message || err}`);
        }
    }
    return { addedCorpse };
}

/**
 * Executa o cliente headless WebSocket do Pokeidle ate encerramento ou duracao limite.
 * @param {string[]} argv Argumentos CLI (padrao: process.argv.slice(2)).
 * @returns {Promise<number>} Codigo de saida (0 em encerramento limpo, 1 em falha).
 */
export async function runHeadlessFarm(argv = process.argv.slice(2), options = {}) {
    const args = parseCliArgs(argv);
    if (args.help) {
        printHelp();
        return 0;
    }

    const sessionOpts = {
        nick: args.nick,
        token: args.token,
        dispositivo: args.dispositivo,
        sessionFile: args.sessionFile ? resolve(args.sessionFile) : null,
    };

    let session;
    try {
        session = await resolveHeadlessSession(sessionOpts);
    } catch (err) {
        console.error(`[Headless] Erro ao resolver sessao: ${err?.message || err}`);
        return 1;
    }

    if (!session || !session.token || !session.nick) {
        console.error('[Headless] Sessao invalida: nick ou token ausente.');
        return 1;
    }

    const config = buildHeadlessConfig(session.prefs, args.hunt);
    const rawList = Array.isArray(argv) ? argv : [];
    for (const flag of rawList) {
        if (flag === '--lives') config.liveEnabled = true;
        else if (flag === '--no-lives') config.liveEnabled = false;
    }

    if (args.checkSession) {
        const payload = session.payload || decodeJwtPayload(session.token);
        const contaId = payload?.contaId ?? payload?.id ?? payload?.sub ?? '-';
        const provedor = session.provedor || payload?.provedor || '-';
        console.log('[Headless] Resumo da sessao:');
        console.log(`  nick: ${session.nick}`);
        console.log(`  contaId: ${contaId}`);
        console.log(`  provedor: ${provedor}`);
        console.log(`  dispositivo: ${session.dispositivo || '-'}`);
        console.log(`  source: ${session.source || '-'}`);
        console.log(`  token: ${formatTokenValidity(payload?.exp)}`);
        console.log(`  hunt: ${config.targetHuntSlug || '(atual do jogo)'}`);
        return 0;
    }

    if (config.liveEnabled && (!config.liveTwitchToken || !config.liveKickToken) && !options.disableBrowserProfileSync) {
        try {
            const synced = await trySilentProfileCookieSync({ cwd: options.cwd || process.cwd(), forceIsolatedProfile: true });
            if (synced) {
                if (synced.twitchToken && !config.liveTwitchToken) config.liveTwitchToken = synced.twitchToken;
                if (synced.twitchDeviceId && !config.liveTwitchDeviceId) config.liveTwitchDeviceId = synced.twitchDeviceId;
                if (synced.kickToken && !config.liveKickToken) config.liveKickToken = synced.kickToken;
                if (synced.twitchToken || synced.kickToken) {
                    console.log('[Headless][ok] Cookies Twitch/Kick sincronizados automaticamente do navegador ativo!');
                }
            }
        } catch {
            // segue sem cookies externos se CDP nao estiver acessivel
        }
    }

    const merger = createStateMerger();
    const field = createFieldTracker();
    const catalog = createEmptyCatalog();
    const tracker = {
        lastHuntSlug: config.targetHuntSlug || null,
        lastPlayerDeathAt: 0,
    };
    const stats = {
        attacks: 0,
        heals: 0,
        revivesUsed: 0,
        playerDeaths: 0,
        kills: 0,
        xpGained: 0,
        goldGained: 0,
        ballsThrown: 0,
        captures: 0,
        shiniesCaptured: 0,
        pongs: 0,
    };

    const humanPace = options.humanPace || createHumanPace({
        enabled: options.humanize ?? !process.env.NODE_TEST_CONTEXT,
        rand: options.rand,
        accountKey: session.nick,
    });

    const liveBridge = createLiveRewardsBridge({
        getConfig: () => config,
        onLog: (kind, text) => console.log(`[Headless][${kind}] ${text}`),
    });

    return await new Promise((resolveDone) => {
        let ws = null;
        let pingTimer = null;
        let watchdogTimer = null;
        let statusTimer = null;
        let reconnectTimer = null;
        let durationTimer = null;
        let lastMsgAt = Date.now();
        let lastSimAt = lastMsgAt;
        let reconnectAttempt = 0;
        let sessionInvalidRetries = 0;
        let shuttingDown = false;
        let settled = false;

        const clearSocketTimers = () => {
            if (pingTimer) {
                clearTimeout(pingTimer);
                pingTimer = null;
            }
            if (watchdogTimer) {
                clearInterval(watchdogTimer);
                watchdogTimer = null;
            }
        };

        let captureReactionTimer = null;
        let pendingCapture = null;
        let mysticReactionTimer = null;
        let pendingMystic = null;
        const clearBallReaction = () => {
            if (captureReactionTimer) {
                clearTimeout(captureReactionTimer);
                captureReactionTimer = null;
            }
            if (pendingCapture) {
                const cancelled = pendingCapture;
                pendingCapture = null;
                if (cancelled.prevSlotThrownAt === undefined) delete tracker.slotThrownAt?.[cancelled.slot];
                else if (tracker.slotThrownAt) tracker.slotThrownAt[cancelled.slot] = cancelled.prevSlotThrownAt;
                if (tracker.lastBallThrowAt === cancelled.markedAt) {
                    tracker.lastBallThrowAt = cancelled.prevLastBallThrowAt;
                    tracker.nextBallThrowAt = cancelled.prevNextBallThrowAt;
                }
                forgetUnsentAction(tracker, cancelled.action);
            }
        };
        const clearMysticReaction = () => {
            if (mysticReactionTimer) {
                clearTimeout(mysticReactionTimer);
                mysticReactionTimer = null;
            }
            if (pendingMystic) {
                const cancelled = pendingMystic;
                pendingMystic = null;
                forgetUnsentAction(tracker, cancelled.action);
            }
        };
        const clearCaptureReaction = () => {
            clearBallReaction();
            clearMysticReaction();
        };

        let startupTickTimer = null;
        const clearStartupTickTimer = () => {
            if (startupTickTimer) {
                clearTimeout(startupTickTimer);
                startupTickTimer = null;
            }
        };

        let cliSpacedQueue = [];
        let cliSpacedTimer = null;
        let cliLastSpacedAt = -Infinity;
        let cliLastSpacedType = null;
        let cliBurstStartAt = 0;
        let cliBurstSeq = 0;
        const cliBurstOrder = new Map();
        const cliSpacedKey = (a) => [a.t, a.kind, a.id, a.cartela, a.slot, a.pokemonId, a.casaId, a.bicicletaId, a.tier].join('|');
        const clearCliSpacedActions = () => {
            if (cliSpacedTimer) {
                clearTimeout(cliSpacedTimer);
                cliSpacedTimer = null;
            }
            cliBurstStartAt = 0;
            cliBurstOrder.clear();
            const waiting = cliSpacedQueue;
            cliSpacedQueue = [];
            for (const { action } of waiting) forgetUnsentAction(tracker, action);
        };

        const cleanupAll = () => {
            try {
                liveBridge.dispose();
            } catch {
                // ignora erro ao descartar bridge de lives
            }
            clearSocketTimers();
            clearCaptureReaction();
            clearStartupTickTimer();
            clearCliSpacedActions();
            clearCampoDrainTimer();
            if (statusTimer) {
                clearInterval(statusTimer);
                statusTimer = null;
            }
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (durationTimer) {
                clearTimeout(durationTimer);
                durationTimer = null;
            }
            process.removeListener('SIGINT', onSignal);
            process.removeListener('SIGTERM', onSignal);
        };

        const finish = (code) => {
            if (settled) return;
            settled = true;
            cleanupAll();
            resolveDone(code);
        };

        let ecoActive = false;
        let pendingHuntSlug = null; // troca de hunt esperando a trava do combate
        const screen = createScreenContext({
            getState: () => merger.getState(),
            field,
            catalog,
            feedReliable: () => !ecoActive,
        });
        const serverGuard = createServerGuard();
        // automatic: false só na conexão e na hunt pedida no comando, como no app.
        const sendFrame = (frame, { automatic = true } = {}) => {
            if (!ws || ws.readyState !== 1 || !frame) return false;
            const refusal = screen.refusal(frame);
            if (refusal) {
                if (refusal.code === 'hunt-espera') pendingHuntSlug = frame.slug;
                if (refusal.text) console.warn(`[Headless] ${refusal.text}`);
                return false;
            }
            if (serverGuard.refusal(frame.t, { automatic })) {
                if (frame.t === 'hunt.select') pendingHuntSlug = frame.slug;
                return false;
            }
            try {
                ws.send(JSON.stringify(frame));
                screen.noteSent(frame);
                serverGuard.noteSent(frame.t, { automatic });
                if (frame.t === 'hunt.select') pendingHuntSlug = null;
                return true;
            } catch (err) {
                console.warn(`[Headless] Falha ao enviar frame (${frame.t || '?'}): ${err?.message || err}`);
                return false;
            }
        };
        const flushPendingHunt = () => {
            if (!pendingHuntSlug) return;
            const state = merger.getState();
            if (state?.huntSlug === pendingHuntSlug && !state.noCentro) {
                pendingHuntSlug = null;
                return;
            }
            if (screen.huntWaitMs() > 0 || serverGuard.refusal('hunt.select')) return;
            const slug = pendingHuntSlug;
            pendingHuntSlug = null;
            sendFrame({ t: 'hunt.select', slug });
        };

        const scheduleCampoDrain = (delayMs = null) => {
            clearCampoDrainTimer();
            const waitMs = delayMs != null
                ? Math.max(0, Math.round(delayMs))
                : Math.max(humanPace.captureDrainGap(1250), Math.max(0, Number(tracker.nextBallThrowAt || 0) - screen.nowMs()));
            campoDrainTimer = setTimeout(() => {
                campoDrainTimer = null;
                if (shuttingDown) return;
                const cur = merger.getState();
                if (cur && field.getFallenCorpses(screen.nowMs()).length > 0) runTickForState(cur);
            }, waitMs);
            campoDrainTimer.unref?.();
        };

        const scheduleCaptureThrow = (action, meta = {}) => {
            const nowMs = screen.nowMs();
            const corpses = field.getFallenCorpses(nowMs, config.prioritizeExpiring !== false);
            const corpse = corpses.find((c) => c.slot === action.slot);
            const shiny = Boolean(corpse?.shiny);
            const remainingMs = corpse ? corpse.resta : Infinity;
            const expiring = Number.isFinite(remainingMs) && remainingMs < 5_000;
            const delay = humanPace.captureReaction({ shiny, expiring, remainingMs });
            if (delay <= 0) return false;
            if (pendingCapture) {
                if (pendingCapture.slot === action.slot) return true;
                if (!shiny || pendingCapture.shiny) return true;
                clearBallReaction();
            }
            const entry = {
                action,
                slot: action.slot,
                shiny,
                markedAt: meta.markedAt ?? tracker.slotThrownAt?.[action.slot] ?? nowMs,
                prevLastBallThrowAt: meta.prevLastBallThrowAt,
                prevNextBallThrowAt: meta.prevNextBallThrowAt,
                prevSlotThrownAt: meta.prevSlotThrownAt,
            };
            pendingCapture = entry;
            captureReactionTimer = setTimeout(() => {
                captureReactionTimer = null;
                if (pendingCapture !== entry) return;
                pendingCapture = null;
                const curState = merger.getState();
                const nowCheck = screen.nowMs();
                const activeCorpses = !shuttingDown && ws?.readyState === 1 && config.caidosEnabled !== false && !curState?.noCentro
                    ? field.getFallenCorpses(nowCheck, config.prioritizeExpiring !== false)
                    : [];
                const stillThere = activeCorpses.find((c) => c.slot === entry.slot);
                if (!stillThere) {
                    if (entry.prevSlotThrownAt === undefined) delete tracker.slotThrownAt?.[entry.slot];
                    else if (tracker.slotThrownAt) tracker.slotThrownAt[entry.slot] = entry.prevSlotThrownAt;
                    if (tracker.lastBallThrowAt === entry.markedAt) {
                        tracker.lastBallThrowAt = entry.prevLastBallThrowAt;
                        tracker.nextBallThrowAt = entry.prevNextBallThrowAt;
                    }
                    forgetUnsentAction(tracker, entry.action);
                    if (activeCorpses.length > 0 && curState) runTickForState(curState);
                    return;
                }
                if (!sendFrame(entry.action)) {
                    if (entry.prevSlotThrownAt === undefined) delete tracker.slotThrownAt?.[entry.slot];
                    else if (tracker.slotThrownAt) tracker.slotThrownAt[entry.slot] = entry.prevSlotThrownAt;
                    if (tracker.lastBallThrowAt === entry.markedAt) {
                        tracker.lastBallThrowAt = entry.prevLastBallThrowAt;
                        tracker.nextBallThrowAt = entry.prevNextBallThrowAt;
                    }
                    forgetUnsentAction(tracker, entry.action);
                    return;
                }
                const sentNow = screen.nowMs();
                const drainGap = humanPace.captureDrainGap(1250);
                tracker.slotThrownAt ??= {};
                tracker.slotThrownAt[entry.slot] = sentNow;
                tracker.lastBallThrowAt = sentNow;
                tracker.nextBallThrowAt = sentNow + drainGap;
                if (activeCorpses.some((c) => c.slot !== entry.slot)) scheduleCampoDrain(drainGap);
            }, delay);
            captureReactionTimer.unref?.();
            return true;
        };

        const scheduleMysticThrow = (action) => {
            const remainingMs = mysticBallDeadline(merger.getState()) - screen.nowMs();
            const delay = humanPace.mysticReaction(remainingMs);
            if (delay <= 0) return false;
            if (pendingMystic) return true;
            const entry = { action };
            pendingMystic = entry;
            mysticReactionTimer = setTimeout(() => {
                mysticReactionTimer = null;
                if (pendingMystic !== entry) return;
                pendingMystic = null;
                if (shuttingDown || ws?.readyState !== 1 || mysticBallDeadline(merger.getState()) <= screen.nowMs()) {
                    forgetUnsentAction(tracker, entry.action);
                    return;
                }
                if (!sendFrame(entry.action)) forgetUnsentAction(tracker, entry.action);
            }, delay);
            mysticReactionTimer.unref?.();
            return true;
        };

        const cliActionTier = (t) => (t === 'shop.buy' ? 0 : (t === 'auto.set' ? 1 : (CLI_MAINTENANCE_SHUFFLE.has(t) ? 2 : 3)));
        const cliBurstRankOf = (t) => {
            if (!cliBurstOrder.has(t)) cliBurstOrder.set(t, humanPace.rand());
            return cliBurstOrder.get(t);
        };
        const queueCliSpacedAction = (action) => {
            const key = cliSpacedKey(action);
            const same = cliSpacedQueue.find((entry) => entry.key === key);
            if (same) {
                forgetReplacedTry(tracker, action);
                same.action = action;
                return;
            }
            const now = Date.now();
            if (cliSpacedQueue.length === 0) {
                cliBurstOrder.clear();
                cliBurstStartAt = now + humanPace.firstSpacedReaction(CLI_ACTION_GAP_MS, action.t);
            }
            const minReadyAt = action.t === 'prey.escolher' ? now + humanPace.preyPickReadDelay() : 0;
            cliSpacedQueue.push({ key, action, seq: ++cliBurstSeq, minReadyAt, scheduledAt: 0 });
            cliSpacedQueue.sort((a, b) => {
                const ta = cliActionTier(a.action.t);
                const tb = cliActionTier(b.action.t);
                if (ta !== tb) return ta - tb;
                if (ta === 2 && a.action.t !== b.action.t) {
                    return cliBurstRankOf(a.action.t) - cliBurstRankOf(b.action.t);
                }
                return a.seq - b.seq;
            });
        };
        /** A cura do jogo sai com as opções da hora do envio: o pacote troca todas de uma vez. */
        const sendTickAction = (action) => {
            if (action.t !== 'auto.set') return sendFrame(action);
            const state = merger.getState();
            const nowMs = screen.nowMs();
            const frame = refreshAutoSet({ state, config, catalog, tracker, nowMs });
            if (!frame || !sendFrame(frame)) return false;
            noteAutoSetSent(tracker, frame, state, nowMs);
            return true;
        };
        const pumpCliSpacedActions = () => {
            if (cliSpacedTimer) {
                clearTimeout(cliSpacedTimer);
                cliSpacedTimer = null;
            }
            while (cliSpacedQueue.length) {
                if (shuttingDown || ws?.readyState !== 1) return;
                const now = Date.now();
                const head = cliSpacedQueue[0];
                const isSurvival = head.action.t === 'shop.buy' || head.action.t === 'auto.set';
                if (!isSurvival && humanPace.isTakingBreath()) {
                    const breathMs = humanPace.breathRemainingMs();
                    if (breathMs > 0) {
                        cliSpacedTimer = setTimeout(() => {
                            cliSpacedTimer = null;
                            pumpCliSpacedActions();
                        }, breathMs + 50);
                        cliSpacedTimer.unref?.();
                        return;
                    }
                }
                if (!head.scheduledAt) {
                    const gapAt = cliLastSpacedAt > -Infinity
                        ? cliLastSpacedAt + humanPace.spacedGap(cliLastSpacedType, head.action.t, CLI_ACTION_GAP_MS)
                        : 0;
                    head.scheduledAt = Math.max(cliBurstStartAt, gapAt, head.minReadyAt || 0);
                }
                const wait = head.scheduledAt - now;
                if (wait > 0) {
                    cliSpacedTimer = setTimeout(() => {
                        cliSpacedTimer = null;
                        pumpCliSpacedActions();
                    }, wait);
                    cliSpacedTimer.unref?.();
                    return;
                }
                cliSpacedQueue.shift();
                if (sendTickAction(head.action)) {
                    cliLastSpacedAt = Date.now();
                    cliLastSpacedType = head.action.t;
                    cliBurstStartAt = 0;
                } else {
                    forgetUnsentAction(tracker, head.action);
                }
            }
            cliBurstStartAt = 0;
            cliBurstOrder.clear();
        };

        const sendActions = (actions, captureMeta = null) => {
            if (!Array.isArray(actions)) return;
            for (const a of actions) {
                if (humanPace.enabled && a.t === 'ball.throw') {
                    const scheduled = scheduleCaptureThrow(a, {
                        markedAt: captureMeta?.markedAt,
                        prevLastBallThrowAt: captureMeta?.prevLastBallThrowAt,
                        prevNextBallThrowAt: captureMeta?.prevNextBallThrowAt,
                        prevSlotThrownAt: captureMeta?.prevSlotThrownSnapshot?.[a.slot],
                    });
                    if (scheduled) continue;
                }
                if (humanPace.enabled && a.t === 'mistico.bola' && scheduleMysticThrow(a)) {
                    continue;
                }
                if (humanPace.enabled && CLI_SPACED_ACTIONS.has(a.t)) {
                    queueCliSpacedAction(a);
                    continue;
                }
                if (!sendTickAction(a)) forgetUnsentAction(tracker, a);
            }
            if (humanPace.enabled && cliSpacedQueue.length) pumpCliSpacedActions();
        };

        const requestShutdown = (code = 0, reason = '') => {
            if (shuttingDown) return;
            shuttingDown = true;
            if (reason) console.log(`[Headless] ${reason}`);
            try {
                console.log(formatStatusLine(merger.getState(), tracker, catalog, stats, liveBridge.getLivesSnapshot()));
            } catch {
                // ignora erro ao formatar status final
            }
            if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
                try {
                    ws.close(1000, 'shutdown');
                } catch {
                    // socket ja encerrando
                }
            }
            finish(code);
        };

        const onSignal = (sig) => {
            requestShutdown(0, `Sinal ${sig} recebido. Encerrando...`);
        };

        process.on('SIGINT', onSignal);
        process.on('SIGTERM', onSignal);

        if (args.durationSec > 0) {
            const durationMs = Math.min(MAX_TIMEOUT_MS, Math.max(1, Math.round(args.durationSec * 1000)));
            durationTimer = setTimeout(() => {
                requestShutdown(0, `Duracao de ${args.durationSec}s concluida. Encerrando limpo.`);
            }, durationMs);
        }

        statusTimer = setInterval(() => {
            if (shuttingDown) return;
            try {
                console.log(formatStatusLine(merger.getState(), tracker, catalog, stats, liveBridge.getLivesSnapshot()));
            } catch (err) {
                console.warn(`[Headless] Falha ao logar status: ${err?.message || err}`);
            }
        }, args.statusIntervalSec * 1000);

        let campoDrainTimer = null;
        const clearCampoDrainTimer = () => {
            if (campoDrainTimer) {
                clearTimeout(campoDrainTimer);
                campoDrainTimer = null;
            }
        };
        const runTickForState = (state) => {
            if (args.pingOnly || config.economyPingOnly) return;
            const nowMs = screen.nowMs();
            if (humanPace.enabled && pendingCapture && !pendingCapture.shiny && config.caidosEnabled !== false && !state?.noCentro) {
                const hasNewShiny = field.getFallenCorpses(nowMs, config.prioritizeExpiring !== false)
                    .some((c) => c.shiny && c.slot !== pendingCapture.slot);
                if (hasNewShiny) clearBallReaction();
            }
            const prevLastBallThrowAt = tracker.lastBallThrowAt;
            const prevNextBallThrowAt = tracker.nextBallThrowAt;
            const prevSlotThrownSnapshot = tracker.slotThrownAt ? { ...tracker.slotThrownAt } : {};
            const evalCatalog = {
                ...catalog,
                huntSpeciesId: catalog.huntSpeciesBySlug?.[state?.huntSlug] ?? null,
            };
            const actions = evaluateHeadlessTick({
                state,
                field,
                catalog: evalCatalog,
                config,
                tracker,
                nowMs,
                humanPace,
            });
            sendActions(actions, { prevLastBallThrowAt, prevNextBallThrowAt, prevSlotThrownSnapshot, markedAt: nowMs });
            if (!pendingCapture && actions.some((a) => a.t === 'ball.throw') && field.getFallenCorpses(screen.nowMs()).length > 1) {
                scheduleCampoDrain();
            }
        };

        const handleBattleEvents = (msg) => {
            const { addedCorpse } = applyCliBattleEvents({
                msg,
                field,
                stats,
                tracker,
                catalog,
                merger,
                screen,
                ts: screen.nowMs(),
            });
            if (addedCorpse && config.caidosEnabled !== false) {
                runTickForState(merger.getState());
            }
        };

        const handleMessage = (rawData) => {
            let m;
            try {
                m = JSON.parse(String(rawData));
            } catch {
                return;
            }
            if (!m || typeof m !== 'object') return;
            lastMsgAt = Date.now();
            if (renovaOVigia(m.t)) {
                lastSimAt = lastMsgAt;
            }

            try {
                if (m.t === 'pong') {
                    stats.pongs += 1;
                    return;
                }

                if (m.t === 'sessao.renovada') {
                    if (m.token) {
                        session.token = m.token;
                        session.payload = decodeJwtPayload(m.token) || session.payload;
                        try {
                            saveSessionCache(session.cachePath, {
                                nick: session.nick,
                                token: session.token,
                                provedor: session.provedor,
                                dispositivo: session.dispositivo,
                            });
                        } catch (err) {
                            console.warn(`[Headless] Aviso ao salvar cache da sessao: ${err?.message || err}`);
                        }
                    }
                    return;
                }

                if (m.t === 'welcome') {
                    reconnectAttempt = 0; // só aqui: servidor que aceita e fecha em seguida faz a espera crescer
                    sessionInvalidRetries = 0;
                    serverGuard.noteWelcome();
                    field.reset();
                    screen.codeNeeded.clear();
                    liveBridge.ingestWsMessage(m);
                    ingestWelcomeCatalog(m, catalog);
                    if (m.estado) merger.merge(m.estado);
                    const state = merger.getState();
                    if (state?.noCentro === true) field.reset();
                    screen.noteState(m.estado, state);
                    reopenUnanswered(tracker, state);
                    tracker.lastHuntSlug = state?.huntSlug || tracker.lastHuntSlug;

                    if (args.hunt && state?.huntSlug !== args.hunt) {
                        console.log(`[Headless] Trocando hunt para ${args.hunt}`);
                        sendFrame({ t: 'hunt.select', slug: args.hunt }, { automatic: false });
                    }

                    ecoActive = args.economy === 'on' || config.economyPingOnly === true
                        ? true
                        : args.economy === 'off'
                            ? false
                            : Boolean(
                                config.caidosEnabled === false &&
                                state?.loja?.vip &&
                                (state?.automation?.autoBallSemParar || state?.automation?.autoBallAteCapturar)
                            );
                    sendFrame({ t: 'cliente.economia', ativo: ecoActive }, { automatic: false });
                    clearStartupTickTimer();
                    const tickStaggerMs = humanPace.startupStagger('tick');
                    if (tickStaggerMs > 0) {
                        startupTickTimer = setTimeout(() => {
                            startupTickTimer = null;
                            if (shuttingDown || ws?.readyState !== 1) return;
                            runTickForState(merger.getState());
                        }, tickStaggerMs);
                        startupTickTimer.unref?.();
                    } else {
                        runTickForState(state);
                    }
                    liveBridge.startTimer();
                    liveBridge.runOnce({ force: false });
                    return;
                }

                if (m.t === 'estado') {
                    liveBridge.ingestWsMessage(m);
                    if (m.estado) merger.merge(m.estado);
                    const state = merger.getState();
                    if (state?.noCentro === true) field.reset();
                    screen.noteState(m.estado, state);
                    flushPendingHunt();
                    tracker.lastHuntSlug = state?.huntSlug || tracker.lastHuntSlug;
                    runTickForState(state);
                    return;
                }

                if (m.t === 'campo.init') {
                    screen.noteField(m.ts);
                    field.applyCampoInit(m, screen.nowMs());
                    return;
                }

                if (m.t === 'campo') {
                    screen.noteField(m.ts);
                    field.applyCampo(m, screen.nowMs());
                    flushPendingHunt();
                    runTickForState(merger.getState());
                    return;
                }

                if (m.t === 'batalha') {
                    handleBattleEvents(m);
                    return;
                }

                if (m.t === 'erro') {
                    const errTxt = m.chave || m.msg || 'desconhecido';
                    console.error(`[Headless] Erro do servidor: ${errTxt}`);
                    const blocked = accountBlockReason({ key: errTxt });
                    if (blocked) {
                        requestShutdown(1, SERVER_BLOCK_TEXT[blocked]);
                        return;
                    }
                    serverGuard.noteNetworkFull(errTxt);
                    const recoil = serverGuard.noteRefusal({ key: errTxt, seconds: m.params?.s });
                    if (recoil?.notify) {
                        console.warn(`[Headless] O jogo recusou ${recoil.type || 'muitos comandos seguidos'}. Nova tentativa em ${Math.round(recoil.ms / 60_000)} min.`);
                        if (!recoil.type) clearCliSpacedActions();
                    }
                    if (errTxt === 'auth.sessaoInvalida') {
                        sessionInvalidRetries += 1;
                        if (sessionInvalidRetries > SESSION_INVALID_MAX_RETRIES) {
                            requestShutdown(1, 'Sessao rejeitada pelo servidor (auth.sessaoInvalida). Encerrando.');
                            return;
                        }
                        try {
                            ws?.close(4002, 'session invalid');
                        } catch {
                            // socket ja fechado
                        }
                    }
                }
            } catch (err) {
                console.warn(`[Headless] Erro ao processar frame (${m.t || 'desconhecido'}): ${err?.message || err}`);
            }
        };

        const scheduleReconnect = (delayMs) => {
            if (shuttingDown || reconnectTimer) return;
            const safeDelayMs = Math.min(MAX_TIMEOUT_MS, Math.max(0, Math.round(Number(delayMs) || 0)));
            reconnectTimer = setTimeout(async () => {
                reconnectTimer = null;
                if (shuttingDown) return;
                try {
                    const refreshed = await resolveHeadlessSession(sessionOpts);
                    if (shuttingDown) return;
                    if (refreshed?.token && refreshed?.nick) {
                        session = refreshed;
                    }
                } catch {
                    // mantem sessao em memoria se cache/Chrome estiver indisponivel
                }
                try {
                    connect();
                } catch (err) {
                    console.warn(`[Headless] Erro ao reconectar: ${err?.message || err}`);
                    reconnectAttempt += 1;
                    scheduleReconnect(computeReconnectDelay({ attempt: reconnectAttempt }));
                }
            }, safeDelayMs);
        };

        const connect = () => {
            if (shuttingDown) return;
            clearSocketTimers();
            clearCaptureReaction();
            clearStartupTickTimer();
            clearCliSpacedActions();
            clearCampoDrainTimer();
            field.reset();
            lastMsgAt = Date.now();
            lastSimAt = lastMsgAt;

            console.log(`[Headless] Conectando em ${DEFAULT_WS_URL} como ${session.nick}...`);
            installWebSocketPolyfill();
            prepareNodeNetwork();
            const socket = new WebSocket(DEFAULT_WS_URL, {
                headers: {
                    Origin: DEFAULT_ORIGIN,
                    'User-Agent': USER_AGENT,
                },
            });
            ws = socket;

            attachWsListeners(socket, {
                onOpen: () => {
                    if (ws !== socket || shuttingDown) return;
                    lastMsgAt = Date.now();
                    lastSimAt = lastMsgAt;
                    sendFrame({
                        t: 'hello',
                        nick: session.nick,
                        token: session.token,
                        delta: 1,
                        dispositivo: session.dispositivo,
                    }, { automatic: false });
                    const schedulePing = () => {
                        if (ws !== socket || shuttingDown) return;
                        const nextMs = humanPace.enabled
                            ? humanPace.interval(PING_INTERVAL_MS, {
                                minFactor: 0.88,
                                maxFactor: 1.08,
                                floorMs: 15_000,
                                ceilingMs: Math.min(28_000, WATCHDOG_TIMEOUT_MS - 7_000),
                            })
                            : PING_INTERVAL_MS;
                        pingTimer = setTimeout(() => {
                            pingTimer = null;
                            if (ws !== socket || shuttingDown) return;
                            sendFrame({ t: 'ping' });
                            schedulePing();
                        }, nextMs);
                        pingTimer.unref?.();
                    };
                    schedulePing();
                    watchdogTimer = setInterval(() => {
                        try {
                            if (Date.now() - (lastSimAt || lastMsgAt) > WATCHDOG_TIMEOUT_MS) {
                                console.warn('[Headless] Watchdog sem resposta do servidor (>35s). Reiniciando conexao...');
                                try {
                                    socket.close(4000, 'watchdog timeout');
                                } catch {
                                    // socket ja fechado
                                }
                            }
                        } catch (err) {
                            console.warn(`[Headless] Erro no watchdog: ${err?.message || err}`);
                        }
                    }, WATCHDOG_INTERVAL_MS);
                },
                onMessage: (event) => {
                    if (ws !== socket || shuttingDown) return;
                    try {
                        handleMessage(event?.data ?? event);
                    } catch (err) {
                        console.warn(`[Headless] Erro inesperado no listener onMessage: ${err?.message || err}`);
                    }
                },
                onError: (err) => {
                    if (ws !== socket || shuttingDown) return;
                    const msg = err?.message || err?.error?.message || 'falha na conexao WebSocket';
                    console.error(`[Headless] Erro WebSocket: ${msg}`);
                },
                onClose: (event) => {
                    if (ws !== socket) return;
                    clearSocketTimers();
                    clearCaptureReaction();
                    clearStartupTickTimer();
                    clearCliSpacedActions();
                    clearCampoDrainTimer();
                    if (shuttingDown) return;

                    const code = Number(event?.code ?? 0);
                    if (code === 4001) {
                        if (!args.standby) {
                            console.log('Sessão assumida no navegador (4001). Encerrando headless.');
                            requestShutdown(0);
                            return;
                        }
                        console.log(`[Headless] Sessao assumida no navegador (4001). Aguardando ${args.standbySec}s em standby...`);
                        scheduleReconnect(args.standbySec * 1000);
                        return;
                    }

                    const blocked = accountBlockReason({ code });
                    if (blocked) {
                        requestShutdown(1, SERVER_BLOCK_TEXT[blocked]);
                        return;
                    }

                    reconnectAttempt += 1;
                    const waitMs = serverGuard.reconnectWaitMs(computeReconnectDelay({ attempt: reconnectAttempt, code }));
                    console.warn(`[Headless] Conexao fechada (code=${code}). Reconectando em ${Math.round(waitMs / 1000)}s...`);
                    scheduleReconnect(waitMs);
                },
            });
        };

        connect();
    });
}
