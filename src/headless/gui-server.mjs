// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Controlador stateful de farm headless e servidor HTTP/API para Dashboard Web e App Desktop.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { prepareDataRoot } from './data-dir.mjs';
import { writeFileAtomic } from './atomic-write.mjs';
import { createPriceBook, priceKeyOf } from './price-book.mjs';
import { FEATURE_TIPS_TTL_MS, buildFeatureTips } from './feature-tips.mjs';
import { BOSS_TOKEN_RESERVE_DEFAULT, evaluateAutoBoss, pauseAutoBoss } from './boss-auto.mjs';
import { SPEND_LEDGER_FILE, checkListingRenewal, createSpendLedger, purchaseAmount } from './spend-ledger.mjs';
import { HISTORY_MAX_PAGES, HISTORY_RETRY_MS, checkPurchases, readPurchaseRefusal } from './sniper-check.mjs';
import { connectionFailureReason, prepareNodeNetwork } from './network-setup.mjs';
import { CHROME_CACHE_ARGS, trimChromeProfileCaches } from './code-cache-trim.mjs';
import { formatIntBR, formatCompactBR } from './format-br.mjs';
import { spawnBrowserWithPipe } from './cdp-pipe.mjs';
import { decryptText, encryptText, isEncrypted, isSecretStoreAvailable } from './secret-store.mjs';
import {
    TOKEN_QUERY_PARAM,
    UNAUTHORIZED_PAGE,
    generateApiToken,
    isAuthorized,
    normalizeProvidedToken,
    panelUrl as buildPanelUrl,
    sessionCookie,
    tokensMatch,
} from './api-auth.mjs';
import { createSharedQueryCache, fetchSpeciesCatalog, getSharedMarketBase, rollSyncValidity, sharedMarketQueries, SPECIES_CACHE_VERSION } from './market-base.mjs';
import { createAuctionMonitor } from './auction.mjs';
import { sharedReconnectGate } from './reconnect-gate.mjs';
import { ACCOUNT_GAP_JITTER_MS, createActionPace, sharedActionPace, sharedMenuPace } from './action-pace.mjs';
import { createRuntimeStateStore, runtimeIdentity, RUNTIME_STATE_FILE, SHINY_RETURN_MAX_AGE_MS } from './runtime-state.mjs';
import { adviseItems, advisePokemons, buildSpeciesIndex, capturedRollParts, estimatePokemonPrice, isLegendary, MERCADO_POKEMON_MIN, notaOf } from './economy-advisor.mjs';
import { compareCandidatePokemon, computeDemandRadar, computePriceList, computeItemMarket, computeXpGoalProjection, pricePokemonDetailed } from './guide-tools.mjs';
import { comparePokemonPvpAtLevel, poderNaRaid, simulatePokemonAtLevel } from './pvp-simulator.mjs';
import { sanitizeAutoCollectionRule } from './auto-collection.mjs';
import { findPokedexEvolutions, planFinalEvolution, resolveShinyStone, stoneTypeFor } from './evolution-plan.mjs';
import {
    MARKET_BUY_WAIT_MS, MARKET_CANCEL_GAP_MS, MARKET_QUERY_GAP_MS, TOP_CATCH_SWAP_WAIT_MS, TOWER_CHOICE_WAIT_MS,
} from './screen-rules.mjs';
import { createDropOrigin } from './drop-origin.mjs';
import {
    DROP_DEFAULTS, decideDrop, frameForDropStep, marketRulesOf, netOfListing, normalizeDropPatch, planDropBatch,
    rollDropBatchLimits, SACRIFICE_BATCH_MAX,
} from './drop-router.mjs';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { farmIdleReason, normalizeFarmAlerts } from '../modules/farm-alerts.mjs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import {
    resolveHeadlessSession,
    discoverBrowserUserDataDirs,
    extractSessionFromLevelDbDir,
    saveSessionCache,
    inspectSessionCache,
    decodeJwtPayload,
} from './session-extractor.mjs';
import {
    DEFAULT_WS_URL,
    DEFAULT_ORIGIN,
    DEFAULT_BALL_PRICES,
    DEFAULT_ITEM_PRICES,
    ITEM_IDS,
    POTION_NAMES,
    BUYABLE_POTION_IDS,
    normalizePotionIds,
    resolveRestockBallId,
    pickHeadlessBallForCorpse,
    ingestItemHeal,
    renovaOVigia,
    computeReconnectDelay,
    computePassStatus,
    createStateMerger,
    createFieldTracker,
    isWildCampoMob,
    isCatchableShinyMob,
    hasBallForCorpses,
    forgetReplacedTry,
    pickPokedexEvolution,
    resolvePokemonSpriteDex,
    evaluateHeadlessTick,
    forgetUnsentAction,
    reopenUnanswered,
    mysticBallDeadline,
    evaluateShinyBuffHunt,
    shinyBuffWindows,
    getSeasonalDayKey,
    checkRaidTokenMissing,
    evaluatePvpKeepAlive,
    evaluatePvpQueue,
    keepPvpBasics,
    normalizePvpKeepAliveHours,
    applyPvpMessage,
    checkPvpMonitor,
    computeModeWarnings,
    chavePokedex,
    getTopCatchWeekKey,
    getTopCatchWeekWindow,
    getTopCatchMilestoneProgress,
    computeTopCatchRankingPosition,
    getPokedexCapturedSet,
    getHuntMissingSpecies,
    computeCollectionSummary,
    selectObjectiveHunt,
    INCUBATOR_EGGS,
    computeIncubatorStatus,
    sacrificeRedeemBlock,
    huntReturnBlock,
    HUNT_TOO_STRONG_MS,
    nativeBallCoversAll,
    refreshAutoSet,
} from './protocol-engine.mjs';
import {
    getSeasonalTypeWindow,
    multDanoSazonal,
    degrauFragmentoOvoShiny,
    chanceFragmentoOvoShiny,
    proximoDegrauOvoShiny,
    outlandTier,
    OUTLAND_TIERS,
    tierOutlandValido,
    potencialDoSpeed,
    descontoDoSpeedPct,
    chanceCapturaDaEspecie,
} from './native-hunt-analyser.mjs';
import {
    PASSIVAS_DESDE_MS,
    passivaParaEspecie,
    effectiveArenaLevel,
    sugerirProximoRefino,
    isProtectedSpecial,
    resumoPityShiny,
    bestiaryProgress,
    orderBestiaryForHunt,
    summarizePvpMonthly,
    REGIOES_BOSS,
    BOSSES_DA_REGIAO,
    premioDoBossNoInstante,
    chancesBossPorPar,
    MULT_SHINY_TUDO_NO_SAFARI,
    optimalSafariTickets,
    getUpcomingEvents,
    findBestBikeUpgrade,
    findCraftableSets,
    MAX_CASAS_EM_USO,
    computeCapStatus,
    raidBossFor,
    TETO_COLECAO,
    isBlackFridayActive,
    BLACK_FRIDAY,
    BICICLETA_VELOCIDADE,
    CASA_XP_SHARE,
    evaluateLureFractionRisk,
    recommendBestGymForTeam,
    computePvpRankIntel,
    computeLootLeverageInfo,
    computeGuildRaidIntel,
    computeAccountProbGuide,
    summarizeSessionRolls,
    selectBestRaidTeam,
    buildPvpFormationForMode,
    analyzeOwnListingsUndercut,
} from './pvp-meta.mjs';
import { normalizePvpMonitorLevel, computePvpMonitor } from './pvp-monitor.mjs';
import { buildRecommendedPvpTeam } from './team-builder.mjs';
import {
    XP_SHARE_HELD_ID,
    TEAM_MOVE_COOLDOWN_MS,
    getHousePokemonIds,
    getPokemonLocation,
    evaluateTrainerPlan,
    evaluateTrainerTeamRotation,
    evaluateTrainerAutoEvolve,
    evaluateAutoPvpTeam,
    evaluateSniperSummary,
    evaluateSniperItemListings,
    buildPokemonListingFrame,
    buildSniperPokemonQueries,
    nextSniperPokemonPage,
    evaluateSniperPokemonListings,
    evaluateOwnListingsExtension,
    evaluateGearOptimization,
    summarizeHouseXpShare,
} from './trainer-sniper.mjs';
import {
    liveRewards,
    DEFAULT_TWITCH_OFFICIALS,
    DEFAULT_KICK_OFFICIALS,
    LIVE_REWARD_KINDS,
    LIVE_REWARD_TIERS,
    normalizeBuffPriority,
    normalizeTargetHoursByKind,
    resolveTargetHours,
    parseRewardKinds,
    resolveChannelRewardKinds,
    computeSmartBuffStatus,
    getLiveLastRedeemMap,
    getEffectiveBonusStateForCtx,
    mergeGameWsMessage,
    runLiveCycle,
    keepTwitchWatching,
    refreshTwitchBalances,
    recheckKickFollow,
    selectChannelsToWatch,
    getPlatformRateLimit,
} from '../modules/live-rewards.js';
import { createGameAutomationAlerts, readGameAutomationEvent, vipEnding } from './game-automation-alerts.mjs';
import { CONFIG_EVENTS, FAILED_NOTE, REFUSAL_EVENTS, SWITCH_FRAMES, createGameAutomationSwitch } from './game-automation-switch.mjs';
import { LOCAL_ONLY_ACTIONS, describeGameAutomations, gameAutomation, gameAutomationSwitches, gameAutomationWarnings, gameOwns, gameTakeovers } from './game-automations.mjs';
import { HEAL_ITEMS, POTION_ORDER, describeAutoSet, describeNativeHeal, isHealId, noteAutoSetSent, resumeHealItem } from './native-heal.mjs';
import { planPvpTeam, pvpFormationIds } from './pvp-formations.mjs';
import { createHatchedEggs, normalFinalNota } from './hatched-eggs.mjs';
import { accountBlockReason, createServerGuard } from './server-guard.mjs';
import { createHeadlessHuntGuideEvaluator, describeHuntGuide, readHuntGuideInPage, applyOptimizedRanking, enrichRankedWithNative, OPTIMIZED_METRIC } from './hunt-guide.mjs';
import { createLiveIncome, LIVE_INCOME_FILE } from './live-income.mjs';
import { createForecastReader } from './live-forecast.mjs';
import { createHuntHistoryStore, blendHuntRowWithMeasured } from './hunt-history.mjs';
import {
    TORRE_TOKEN_ID,
    CUSTOS_TORRE,
    MARCOS_TORRE,
    NOMES_TITULO_TORRE,
    alvoTorreValido,
    custoDaTorre,
    nivelDoAndar,
    rotacaoDoDia,
    chaveDoDiaTorre,
    proximaViradaTorre,
    torrePedeConfirmacao,
    getTowerRotationSummary,
    normalizeTowerInfo,
    computeTowerElapsedMs,
    suggestSafeTowerTarget,
    raidTokenReserve,
    evaluateAutoTowerEntry,
    evaluateTowerChoice,
} from './tower-engine.mjs';
import { createScreenContext } from './screen-context.mjs';
import { applyGymMessage, createGymAuto, evaluateGymAuto, markGymSent, restartGymAuto } from './gym-auto.mjs';
import { createHumanPace } from './human-timing.mjs';

const TERMOS_VERSAO_ATUAL = '2026-12-14';
const ACTION_GAP_MS = 700; // entre um clique e outro nas telas do jogo
// Podem esperar alguns segundos: saem uma por vez. Captura, cura, hunt e Torre seguem na hora.
const SPACED_ACTIONS = new Set([
    'auto.set', 'shop.buy', 'passe.resgatar', 'prey.roletar', 'prey.escolher', 'chocadeira.colocar', 'ovoShiny.fabricar',
    'sacrificio.resgatar', 'raid.inscrever', 'raid.equipe', 'showdown.inscrever', 'pokemon.evoluir', 'casa.usar', 'bicicleta.equipar',
    'pvp.quest.resgatarTudo', 'pvp.formacao.salvar', 'pvp.formacao.usar', 'xpshare.escolher', 'xpshareheld.equipar', 'xpshareheld.remover',
    'outland.tier', 'market.estender', 'team.move', 'colecao.mover',
]);
const TRAINER_SWAP_ACTIONS = new Set(['team.move', 'colecao.mover']);
const SURVIVAL_SPACED_ACTIONS = new Set(['shop.buy', 'auto.set']);
const MAINTENANCE_SHUFFLE_ACTIONS = new Set([
    'passe.resgatar', 'pvp.quest.resgatarTudo', 'prey.roletar', 'chocadeira.colocar',
    'ovoShiny.fabricar', 'sacrificio.resgatar', 'casa.usar', 'bicicleta.equipar',
]);
const ROUTINE_WINDOW_MS = 60_000;
const MAX_QUEUE_WAIT_MS = 120_000; // nenhuma espera de fila chega perto disto
const ROUTINE_SOFT_CAP = 8;
// Com a verificação do jogo aberta, além dessas também esperam as entradas em atividades.
const HELD_BY_CHECK = new Set([...SPACED_ACTIONS, 'boss.auto', 'boss.entrar', 'mistico.entrar', 'safari.entrar', 'outland.tier']);
const CHECK_REMIND_MS = 30 * 60_000;
// As versões são datas (AAAA-MM-DD). Sem data nenhuma, a conta ainda não aceitou.
const isTermsVersionOld = (accepted) => accepted !== undefined && String(accepted ?? '') < TERMOS_VERSAO_ATUAL;

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const APP_VERSION = (() => {
    try {
        return String(JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')).version || '1.0.8');
    } catch {
        return '1.0.8';
    }
})();
const DEFAULT_DASHBOARD_PATH = resolve(HERE, 'gui-dashboard.html');
const SEARCH_PICKER_ASSET_PATH = resolve(HERE, '../electron/search-picker.js');
const DEFAULT_ICON_PNG_PATH = resolve(REPO_ROOT, 'assets', 'nexo-pokebot-icon.png');

// Campos do Pokemon que viram a "ficha" do shiny na HUD. O protocolo do jogo nao
// e documentado, entao guarda os valores simples que vierem (e objetos rasos de
// numeros, como IVs/stats) e ignora o que ja aparece no cabecalho do cartao.
const POKEMON_DETAIL_SKIP = new Set(['nome', 'name', 'speciesId', 'level', 'nivel', 'shiny', 'id', 'uid', '_id', 'looktype', 'lookType', 'outfit']);
export function extractPokemonDetails(pokemon) {
    const out = [];
    if (!pokemon || typeof pokemon !== 'object') return out;
    for (const [key, val] of Object.entries(pokemon)) {
        if (out.length >= 12) break;
        if (POKEMON_DETAIL_SKIP.has(key) || val === null || val === undefined || val === '') continue;
        if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') {
            out.push([key, typeof val === 'boolean' ? (val ? 'sim' : 'não') : String(val).slice(0, 40)]);
        } else if (Array.isArray(val)) {
            const flat = val.filter((v) => typeof v === 'number' || typeof v === 'string').slice(0, 6);
            if (flat.length) out.push([key, flat.join(' / ')]);
        } else if (typeof val === 'object') {
            const nums = Object.entries(val).filter(([, v]) => typeof v === 'number' || typeof v === 'string').slice(0, 6);
            if (nums.length) out.push([key, nums.map(([k, v]) => `${k} ${v}`).join(' · ')]);
        }
    }
    return out;
}
const DEFAULT_ICON_ICO_PATH = resolve(REPO_ROOT, 'assets', 'nexo-pokebot.ico');
const DEFAULT_CONFIG_FILE = '.pokebot-headless-config.json';
const DEFAULT_BROWSER_PROFILE_DIR = '.pokebot-browser-profile';
const DEFAULT_LIVE_PROFILE_DIR = '.pokebot-live-profile';
const USER_AGENT = 'Nexo-PokeBot/1.0';

const LOGIN_URLS = Object.freeze({
    twitch: 'https://www.twitch.tv/login',
    kick: 'https://kick.com',
    pokeidle: 'https://pokeidle.io/app',
});
const POKEIDLE_REFERRAL_URL = 'https://pokeidle.io/?ref=F4GM4PK';
const POKEIDLE_REFERRAL_CODE = new URL(POKEIDLE_REFERRAL_URL).searchParams.get('ref');

const PING_INTERVAL_MS = 25_000;
const WATCHDOG_INTERVAL_MS = 10_000;
const WATCHDOG_TIMEOUT_MS = 35_000;
const LIVE_CYCLE_INTERVAL_MS = 55_000;
const MAX_LOGS = 120;
const BALL_LABELS = Object.freeze({ 1: 'Poke Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball', 5: 'Beast Ball' });

// Avisos do Sniper na Atividade que dá para calar: achou um anúncio, andamento da compra, compra que não saiu.
const SNIPER_NOTIFY_KEYS = ['sniperNotifyFound', 'sniperNotifyProgress', 'sniperNotifyLost'];
const EDITABLE_CONFIG_KEYS = new Set([
    'farmAlerts',
    'caidosEnabled',
    'preferredBall',
    'shinyBall',
    'highLevelUltraThreshold',
    'prioritizeExpiring',
    'economyMode',
    'economyPingOnly',
    'standbyOn4001',
    'standbySec',
    'restockEnabled',
    'restockSmallPotion',
    'minGoldReserve',
    'minBalls',
    'targetBalls',
    'minPotions',
    'targetPotions',
    'preferredPotionIds',
    'restockPotionId',
    'potionOptimize',
    'ballEconomy',
    'ballMaxGoldPerThrow',
    'pvpQueue',
    'pvpAutoTeam',
    'pvpMonitor',
    'pvpMonitorLevel',
    'pvpKeepAlive',
    'pvpKeepAliveHours',
    'autoGymChallenge',
    'minRevives',
    'targetRevives',
    'restockRevive',
    'dailyPassEnabled',
    'preyEnabled',
    'preySelection',
    'incubatorEnabled',
    'incubatorFirst',
    'incubatorDropLowNota',
    'autoCraftShinyEgg',
    'autoSacrificeRedeem',
    'autoSacrificeMinPts',
    'autoRaidEnroll',
    'autoShowdownEnroll',
    'autoMisticoEnter',
    'autoExtendListings',
    'autoExtendMaxFeePct',
    'autoOptimizeGear',
    'autoOutlandTier',
    'useGameAutomations',
    'autoSeasonalSwap',
    'autoTeamManage',
    'autoPokedexEvolve',
    'autoBossEnabled',
    'autoBossPrize',
    'autoBossReserveTokens',
    'topCatchPreferEasyStage',
    'autoSafariSmart',
    'autoSafariRequireAllBuffs',
    'autoSafariReserveTickets',
    'autoRaidTeam',
    'raidPinnedIds',
    'autoTowerEnabled',
    'autoTowerTarget',
    'autoTowerChoice',
    'autoTowerTeamSwap',
    'autoTowerReserveTokens',
    'autoTowerAvoidNearReset',
    'ensureNativeAutoHeal',
    'keepAutoPotion',
    'keepAutoRevive',
    'keepAutoReturn',
    'targetHuntSlug',
    'shinyBuffHuntEnabled',
    'shinyBuffHuntSlug',
    'huntGuideMode',
    'huntGuideMetric',
    'huntGuideSource',
    'huntOptUseHistory',
    'huntOptUseBestiary',
    'huntOptUseCollection',
    'farmObjective',
    'farmObjectiveFocus',
    'liveEnabled',
    'liveWatchTwitch',
    'liveWatchKick',
    'liveAutoClaimChest',
    'liveAutoFollow',
    'liveStreakWatch',
    'liveAutoRedeem',
    'liveRewardType',
    'liveTwitchRewards',
    'liveKickRewards',
    'liveRewardTier',
    'liveSmartBalance',
    'liveBuffPriority',
    'liveSyncPlatforms',
    'liveTargetHours',
    'liveTargetHoursByKind',
    'liveChannelRewards',
    'liveGuardThresholdMin',
    'liveMaxSlots',
    'liveMaxTwitchSlots',
    'liveMaxKickSlots',
    'liveTwitchToken',
    'liveTwitchDeviceId',
    'liveKickToken',
    'liveCustomTwitch',
    'liveCustomKick',
    'dropHideCategories',
    'dropHideItems',
    'dropNotifyCategories',
    'dropNotifyAllowItems',
    'dropNotifyCommon',
    'notifyCatchNewSpecies',
    'notifyCatchToast',
    'notifyDropToast',
    'trainerEnabled',
    'trainerUseExpShare',
    'trainerUseHouses',
    'trainerUseTeamSlots',
    'trainerTeamPullCollection',
    'trainerTeamTargetLevel',
    'trainerAutoEvolve',
    'trainerMode',
    'trainerStepLevels',
    'trainerQueue',
    'trainerAutoCollection',
    'trainerAutoTarget',
    'trainerAutoMinNota',
    'trainerAutoRules',
    'trainerAutoSkip',
    'sniperEnabled',
    'sniperHideLotteryPopup',
    ...SNIPER_NOTIFY_KEYS,
    'sniperIntervalSec',
    'sniperMinGoldReserve',
    'sniperMinOrbsReserve',
    'sniperDailyMaxGold',
    'sniperDailyMaxOrbs',
    'sniperRules',
    'advisorEnabled',
    ...Object.keys(DROP_DEFAULTS),
    'browserProfile',
]);

const recentShinyHistoryMap = new Map(); // key -> { ts, own }
const SHINY_HISTORY_MAX_BYTES = 4 * 1024 * 1024;
const SHINY_HISTORY_KEEP_BYTES = 2 * 1024 * 1024;
let shinyHistoryAppendsSinceCheck = 0;

/**
 * Teto de tamanho para um .jsonl que so recebe linhas: passou de maxBytes, fica so o fim (keepBytes),
 * cortado numa quebra de linha. Nada le o historico de shinies no app, mas ele crescia ~30 MB/ano.
 * @returns {boolean} true se cortou.
 */
export function trimJsonlTail(filePath, maxBytes = SHINY_HISTORY_MAX_BYTES, keepBytes = SHINY_HISTORY_KEEP_BYTES) {
    try {
        const size = statSync(filePath).size;
        if (size <= maxBytes) return false;
        const buf = readFileSync(filePath);
        let start = Math.max(0, buf.length - keepBytes);
        const nlAt = buf.indexOf(0x0a, start);
        start = nlAt < 0 ? buf.length : nlAt + 1;
        const tmp = `${filePath}.${process.pid}.tmp`;
        writeFileSync(tmp, buf.subarray(start));
        renameSync(tmp, filePath);
        return true;
    } catch {
        return false;
    }
}
function resolveSharedShinyHistoryPath(cwd) {
    const abs = resolve(cwd || process.cwd());
    const parent = dirname(abs);
    const rootDir = basename(parent) === '.pokebot-accounts' ? dirname(parent) : abs;
    return join(rootDir, '.pokebot-shiny-history.jsonl');
}

function appendShinyHistoryRecord(cwd, record) {
    if (!record || !record.name) return false;
    const rawTs = Number(record.ts);
    const ts = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();
    const trainerKey = String(record.trainer || '').trim().toLowerCase();
    const nameKey = String(record.name || '').trim().toLowerCase();
    const dedupeKey = `${trainerKey}|${nameKey}|${record.egg ? 1 : 0}`;
    const prev = recentShinyHistoryMap.get(dedupeKey);
    if (prev && Math.abs(ts - prev.ts) < 12_000 && (prev.own || !record.own)) {
        return false;
    }
    recentShinyHistoryMap.set(dedupeKey, { ts, own: Boolean(record.own) });
    if (recentShinyHistoryMap.size > 120) {
        for (const [k, v] of recentShinyHistoryMap) {
            if (ts - v.ts > 60_000) recentShinyHistoryMap.delete(k);
        }
        while (recentShinyHistoryMap.size > 240) {
            const oldestKey = recentShinyHistoryMap.keys().next().value;
            if (oldestKey === undefined) break;
            recentShinyHistoryMap.delete(oldestKey);
        }
    }
    const brt = new Date(ts - 3 * 3600_000);
    const pad2 = (n) => String(n).padStart(2, '0');
    const row = {
        ts,
        iso: new Date(ts).toISOString(),
        brtDate: `${brt.getUTCFullYear()}-${pad2(brt.getUTCMonth() + 1)}-${pad2(brt.getUTCDate())}`,
        brtTime: `${pad2(brt.getUTCHours())}:${pad2(brt.getUTCMinutes())}:${pad2(brt.getUTCSeconds())}`,
        hourBrt: brt.getUTCHours(),
        minuteBrt: brt.getUTCMinutes(),
        weekdayBrt: brt.getUTCDay(),
        trainer: record.trainer || 'Desconhecido',
        own: Boolean(record.own),
        account: record.account ?? null,
        egg: Boolean(record.egg),
        name: record.name,
        speciesId: record.speciesId ?? null,
        pokemonId: record.pokemonId ?? null,
        spriteDex: record.spriteDex ?? null,
        level: record.level ?? '?',
        hunt: record.hunt || '',
        ballId: record.ballId ?? null,
        details: Array.isArray(record.details) ? record.details : [],
    };
    try {
        const filePath = resolveSharedShinyHistoryPath(cwd);
        mkdirSync(dirname(filePath), { recursive: true });
        appendFileSync(filePath, `${JSON.stringify(row)}\n`, 'utf8');
        if (++shinyHistoryAppendsSinceCheck >= 50) {
            shinyHistoryAppendsSinceCheck = 0;
            trimJsonlTail(filePath);
        }
        return true;
    } catch {
        return false;
    }
}

export const SESSION_DROP_CATALOG = Object.freeze([
    { key: 'bossTokens', id: 70000, name: 'Boss Token', area: 'outland', rare: true },
    { key: 'fragChave', id: 70011, name: 'Key Fragment', area: 'outland', rare: true },
    { key: 'fragShiny', id: 70012, name: 'Shiny Stone Fragment', area: 'outland', rare: true },
    { key: 'fragBicicleta', id: 70013, name: 'Bicycle Fragment', area: 'outland', rare: true },
    { key: 'ossoSacrificio', id: 70018, name: 'Sacrifice Bone', area: 'outland', rare: true },
    { key: 'fragOvoShiny', id: 70017, name: 'Shiny Egg Fragment', area: 'unova', rare: true },
    { key: 'fragMega', id: 70014, name: 'Mega Stone Fragment', area: 'boss', rare: true },
    { key: 'fragMegaShiny', id: 70015, name: 'Mega Shiny Stone Fragment', area: 'boss', rare: true },
    { key: 'tmPeca', id: 59194, name: 'TM Disk Piece', area: 'boss', rare: true },
    { key: 'tmPecaAoe', id: 40530, name: 'AoE TM Disk Piece', area: 'boss', rare: true },
    { key: 'ticketMistico', id: 70090, name: 'Mystic Ticket', area: 'boss', rare: true },
    { key: 'ticketSafari', id: 70095, name: 'Safari Ticket', area: 'boss', rare: true },
]);

export const DROP_CATEGORIES = Object.freeze(['outland', 'unova', 'boss', 'stone', 'other']);

const COMMON_STONE_RE = /\b(?:stone|pedra)\b/i;
const SPECIAL_STONE_RE = /\b(?:fragment|mega|shiny\s+stone\s+frag|shiny\s+egg)\b/i;

/**
 * Classifica um drop em categoria para filtro de exibicao no painel Eco/Hub.
 * Pedras de evolucao comuns viram 'stone' (separado de fragmentos raros de Outland/Boss).
 * @param {object|null} meta Entrada de SESSION_DROP_CATALOG quando conhecida.
 * @param {string} name Nome do item dropado.
 * @returns {'outland'|'unova'|'boss'|'stone'|'other'} Categoria do drop.
 */
export function classifyDropCategory(meta, name = '') {
    if (meta?.area && ['outland', 'unova', 'boss'].includes(meta.area)) {
        return meta.area;
    }
    const clean = String(name || '');
    if (COMMON_STONE_RE.test(clean) && !SPECIAL_STONE_RE.test(clean)) {
        return 'stone';
    }
    return 'other';
}

const SESSION_DROP_BY_ID = new Map(SESSION_DROP_CATALOG.map((d) => [d.id, d]));
const SESSION_DROP_BY_NAME = new Map(SESSION_DROP_CATALOG.map((d) => [d.name.toLowerCase(), d]));
const MAX_RECENT_DROPS = 20;

/**
 * Classifica o foco de farm da hunt/cena atual de acordo com as areas oficiais do PokeIdle.
 * @param {object|null} hunt Entrada de hunt do catalogo (area, nivel).
 * @param {object|null} state Estado atual do jogador.
 * @returns {{ focus: 'outland'|'unova'|'boss'|'hunt', label: string }} Foco e rotulo legivel.
 */
export function resolveHuntFocus(hunt = null, state = null) {
    if (state?.boss?.arena) {
        return { focus: 'boss', label: 'Drops de Boss' };
    }
    const area = String(hunt?.area || '').toLowerCase();
    if (area === 'outland') {
        return { focus: 'outland', label: 'Itens (Outland)' };
    }
    if (Number(hunt?.nivel || 0) >= 5000 || area === 'unova') {
        return { focus: 'unova', label: 'Shiny + Ovo Shiny (Unova)' };
    }
    return { focus: 'hunt', label: 'XP / Gold / Shiny' };
}

function createEmptyCatalog() {
    return {
        ballPrices: {},
        itemPrices: {},
        itemHeal: {},
        prices: {},
        itemNames: {},
        marketItems: [],
        huntSpeciesBySlug: {},
        huntSpeciesId: null,
        huntNames: {},
        huntsBySlug: {},
        pokemonNames: {},
        huntsList: [],
    };
}

const needsBossConfirm = (cfg) => cfg.autoBossEnabled === true && cfg.autoBossReserveTokens === undefined;

function buildConfig(prefs = {}, saved = {}, overrides = {}, isolatedAccount = false) {
    const p = prefs && typeof prefs === 'object' ? prefs : {};
    const s = saved && typeof saved === 'object' ? saved : {};
    const o = overrides && typeof overrides === 'object' ? overrides : {};

    const base = {
        farmAlerts: normalizeFarmAlerts(p.farmAlerts),
        caidosEnabled: p.caidosEnabled ?? true,
        preferredBall: p.preferredBall || 'auto',
        shinyBall: p.shinyBall || 'best',
        highLevelUltraThreshold: typeof p.highLevelUltraThreshold === 'number' ? p.highLevelUltraThreshold : 20,
        prioritizeExpiring: p.prioritizeExpiring ?? true,
        economyMode: 'auto',
        economyPingOnly: Boolean(p.economyPingOnly ?? false),
        standbyOn4001: true,
        standbySec: 180,
        restockEnabled: p.restockEnabled ?? true,
        minGoldReserve: typeof p.minGoldReserve === 'number' ? p.minGoldReserve : (isolatedAccount ? 0 : 50000),
        minBalls: undefined,
        targetBalls: typeof p.targetBalls === 'number' ? p.targetBalls : 50,
        restockSmallPotion: p.restockSmallPotion ?? true,
        minPotions: undefined,
        targetPotions: typeof p.targetPotions === 'number' ? p.targetPotions : 40,
        preferredPotionIds: Array.isArray(p.preferredPotionIds) ? normalizePotionIds(p.preferredPotionIds) : [],
        restockPotionId: Number(p.restockPotionId || 0),
        potionOptimize: p.potionOptimize === true,
        ballEconomy: p.ballEconomy === true,
        ballMaxGoldPerThrow: Math.max(0, Math.min(1_000_000, Math.floor(Number(p.ballMaxGoldPerThrow) || 0))),
        pvpQueue: p.pvpQueue === true,
        pvpAutoTeam: p.pvpAutoTeam === true,
        pvpMonitor: p.pvpMonitor !== false,
        pvpMonitorLevel: normalizePvpMonitorLevel(p.pvpMonitorLevel),
        pvpKeepAlive: p.pvpKeepAlive === true,
        pvpKeepAliveHours: normalizePvpKeepAliveHours(p.pvpKeepAliveHours),
        autoGymChallenge: p.autoGymChallenge === true,
        minRevives: undefined,
        targetRevives: typeof p.targetRevives === 'number' ? p.targetRevives : 20,
        restockRevive: p.restockRevive ?? true,
        ensureNativeAutoHeal: p.ensureNativeAutoHeal ?? true,
        keepAutoPotion: p.keepAutoPotion !== false,
        keepAutoRevive: p.keepAutoRevive !== false,
        keepAutoReturn: p.keepAutoReturn !== false,
        dailyPassEnabled: p.dailyPassEnabled ?? true,
        preyEnabled: p.preyEnabled ?? true,
        preySelection: ['current', 'manual'].includes(p.preySelection) ? p.preySelection : 'unlocked',
        incubatorEnabled: p.incubatorEnabled ?? true,
        incubatorFirst: INCUBATOR_EGGS.some((egg) => egg.id === p.incubatorFirst) ? p.incubatorFirst : 'shiny',
        incubatorDropLowNota: p.incubatorDropLowNota !== false,
        autoCraftShinyEgg: p.autoCraftShinyEgg ?? true,
        autoSacrificeRedeem: Boolean(p.autoSacrificeRedeem ?? false),
        autoSacrificeMinPts: [50, 125, 250, 500, 1000].includes(Number(p.autoSacrificeMinPts)) ? Number(p.autoSacrificeMinPts) : 50,
        autoRaidEnroll: Boolean(p.autoRaidEnroll ?? false),
        autoShowdownEnroll: Boolean(p.autoShowdownEnroll ?? false),
        autoMisticoEnter: Boolean(p.autoMisticoEnter ?? false),
        autoExtendListings: Boolean(p.autoExtendListings ?? false),
        autoExtendMaxFeePct: Math.max(1, Math.min(100, Math.round(Number(p.autoExtendMaxFeePct ?? 25) || 25))),
        autoOptimizeGear: Boolean(p.autoOptimizeGear ?? false),
        autoOutlandTier: Boolean(p.autoOutlandTier ?? false),
        useGameAutomations: Boolean(p.useGameAutomations ?? false),
        autoSeasonalSwap: Boolean(p.autoSeasonalSwap ?? false),
        autoTeamManage: Boolean(p.autoTeamManage ?? false),
        autoPokedexEvolve: Boolean(p.autoPokedexEvolve ?? false),
        autoBossEnabled: Boolean(p.autoBossEnabled ?? false),
        autoBossPrize: ['mega', 'tm', 'tickets', 'any'].includes(p.autoBossPrize) ? p.autoBossPrize : 'mega',
        autoBossReserveTokens: Math.max(0, Math.min(999, Math.floor(Number(p.autoBossReserveTokens ?? BOSS_TOKEN_RESERVE_DEFAULT) || 0))),
        topCatchPreferEasyStage: p.topCatchPreferEasyStage ?? true,
        autoSafariSmart: Boolean(p.autoSafariSmart ?? false),
        autoSafariRequireAllBuffs: Boolean(p.autoSafariRequireAllBuffs ?? false),
        autoSafariReserveTickets: Math.max(0, Math.min(9999, Math.floor(Number(p.autoSafariReserveTickets) || 0))),
        autoRaidTeam: Boolean(p.autoRaidTeam ?? false),
        raidPinnedIds: [...new Set((Array.isArray(p.raidPinnedIds) ? p.raidPinnedIds : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 5),
        autoTowerEnabled: Boolean(p.autoTowerEnabled ?? false),
        autoTowerTarget: p.autoTowerTarget === 'auto'
            ? 'auto'
            : (alvoTorreValido(Number(p.autoTowerTarget)) ? Number(p.autoTowerTarget) : 'auto'),
        autoTowerChoice: p.autoTowerChoice ?? true,
        autoTowerTeamSwap: p.autoTowerTeamSwap ?? true,
        autoTowerReserveTokens: Math.max(0, Math.min(999, Math.floor(Number(p.autoTowerReserveTokens) || 0))),
        autoTowerAvoidNearReset: p.autoTowerAvoidNearReset ?? true,
        targetHuntSlug: null,
        shinyBuffHuntEnabled: Boolean(p.shinyBuffHuntEnabled ?? false),
        shinyBuffHuntSlug: typeof p.shinyBuffHuntSlug === 'string' && p.shinyBuffHuntSlug.trim() ? p.shinyBuffHuntSlug.trim() : null,
        huntGuideMode: 'off',
        huntGuideMetric: 'xp',
        huntGuideSource: 'extension',
        huntOptUseHistory: true,
        huntOptUseBestiary: true,
        huntOptUseCollection: true,
        farmObjective: 'off',
        farmObjectiveFocus: 'xp',
        liveEnabled: p.liveEnabled ?? true,
        liveWatchTwitch: p.liveWatchTwitch ?? true,
        liveWatchKick: p.liveWatchKick ?? true,
        liveAutoClaimChest: p.liveAutoClaimChest ?? true,
        liveAutoFollow: p.liveAutoFollow ?? true,
        liveStreakWatch: p.liveStreakWatch ?? true,
        liveAutoRedeem: p.liveAutoRedeem ?? true,
        liveRewardType: ['xp', 'captura', 'shiny'].includes(p.liveRewardType) ? p.liveRewardType : 'xp',
        liveTwitchRewards: Array.isArray(p.liveTwitchRewards) ? parseRewardKinds(p.liveTwitchRewards, []) : null,
        liveKickRewards: Array.isArray(p.liveKickRewards) ? parseRewardKinds(p.liveKickRewards, []) : null,
        liveRewardTier: LIVE_REWARD_TIERS.includes(p.liveRewardTier) ? p.liveRewardTier : 'smart',
        liveSmartBalance: p.liveSmartBalance ?? true,
        liveBuffPriority: normalizeBuffPriority(p.liveBuffPriority),
        liveSyncPlatforms: Boolean(p.liveSyncPlatforms ?? false),
        liveTargetHours: typeof p.liveTargetHours === 'number' ? p.liveTargetHours : 24,
        liveTargetHoursByKind: normalizeTargetHoursByKind(p.liveTargetHoursByKind),
        liveChannelRewards: p.liveChannelRewards && typeof p.liveChannelRewards === 'object' ? { ...p.liveChannelRewards } : {},
        liveGuardThresholdMin: typeof p.liveGuardThresholdMin === 'number' ? p.liveGuardThresholdMin : 30,
        liveMaxSlots: typeof p.liveMaxSlots === 'number' ? p.liveMaxSlots : 4,
        liveMaxTwitchSlots: typeof p.liveMaxTwitchSlots === 'number'
            ? p.liveMaxTwitchSlots
            : (typeof p.liveMaxSlots === 'number' ? p.liveMaxSlots : 4),
        liveMaxKickSlots: typeof p.liveMaxKickSlots === 'number' ? p.liveMaxKickSlots : 2,
        liveTwitchToken: typeof p.liveTwitchToken === 'string' && p.liveTwitchToken ? p.liveTwitchToken : (isolatedAccount ? '' : process.env.TWITCH_AUTH_TOKEN || ''),
        liveTwitchDeviceId: typeof p.liveTwitchDeviceId === 'string' ? p.liveTwitchDeviceId : '',
        liveKickToken: typeof p.liveKickToken === 'string' && p.liveKickToken ? p.liveKickToken : (isolatedAccount ? '' : process.env.KICK_SESSION_TOKEN || ''),
        liveCustomTwitch: typeof p.liveCustomTwitch === 'string' ? p.liveCustomTwitch : '',
        liveCustomKick: typeof p.liveCustomKick === 'string' ? p.liveCustomKick : '',
        dropHideCategories: Array.isArray(p.dropHideCategories) ? p.dropHideCategories : ['stone'],
        dropHideItems: Array.isArray(p.dropHideItems) ? p.dropHideItems : [],
        dropNotifyCategories: Array.isArray(p.dropNotifyCategories)
            ? p.dropNotifyCategories
            : ['outland', 'unova', 'boss', 'other'],
        dropNotifyAllowItems: Array.isArray(p.dropNotifyAllowItems) ? p.dropNotifyAllowItems : [],
        dropNotifyCommon: Boolean(p.dropNotifyCommon ?? false),
        notifyCatchNewSpecies: p.notifyCatchNewSpecies ?? true,
        notifyCatchToast: Boolean(p.notifyCatchToast ?? false),
        notifyDropToast: p.notifyDropToast ?? true,
        trainerEnabled: Boolean(p.trainerEnabled ?? false),
        trainerUseExpShare: p.trainerUseExpShare ?? true,
        trainerUseHouses: p.trainerUseHouses ?? true,
        trainerUseTeamSlots: Boolean(p.trainerUseTeamSlots ?? false),
        trainerTeamPullCollection: Boolean(p.trainerTeamPullCollection ?? false),
        trainerTeamTargetLevel: Math.max(2, Math.min(10000, Math.floor(Number(p.trainerTeamTargetLevel || 200) || 200))),
        trainerAutoEvolve: Boolean(p.trainerAutoEvolve ?? false),
        trainerMode: p.trainerMode === 'sequential' ? 'sequential' : 'step',
        trainerStepLevels: Math.max(5, Math.min(1000, Math.floor(Number(p.trainerStepLevels || 50) || 50))),
        trainerQueue: Array.isArray(p.trainerQueue) ? p.trainerQueue : [],
        trainerAutoCollection: Boolean(p.trainerAutoCollection ?? false),
        trainerAutoTarget: Math.max(2, Math.min(10000, Math.floor(Number(p.trainerAutoTarget || 200) || 200))),
        trainerAutoMinNota: Math.max(0, Math.min(10, Number(p.trainerAutoMinNota || 0) || 0)),
        trainerAutoRules: Array.isArray(p.trainerAutoRules) ? p.trainerAutoRules : [],
        trainerAutoSkip: Array.isArray(p.trainerAutoSkip) ? p.trainerAutoSkip : [],
        sniperEnabled: Boolean(p.sniperEnabled ?? false),
        sniperHideLotteryPopup: p.sniperHideLotteryPopup ?? true,
        ...Object.fromEntries(SNIPER_NOTIFY_KEYS.map((key) => [key, p[key] !== false])),
        sniperIntervalSec: Math.max(10, Math.min(300, Math.floor(Number(p.sniperIntervalSec || 30) || 30))),
        sniperMinGoldReserve: Math.max(0, Math.floor(Number(p.sniperMinGoldReserve ?? 0) || 0)),
        sniperMinOrbsReserve: Math.max(0, Math.floor(Number(p.sniperMinOrbsReserve ?? 0) || 0)),
        sniperDailyMaxGold: Math.max(0, Math.floor(Number(p.sniperDailyMaxGold ?? 0) || 0)),
        sniperDailyMaxOrbs: Math.max(0, Math.floor(Number(p.sniperDailyMaxOrbs ?? 0) || 0)),
        sniperRules: Array.isArray(p.sniperRules) ? p.sniperRules : [],
        advisorEnabled: p.advisorEnabled ?? true,
        ...normalizeDropPatch(p, { ...DROP_DEFAULTS }),
        browserProfile: '',
    };

    const merged = { ...base };
    for (const key of EDITABLE_CONFIG_KEYS) {
        if (s[key] !== undefined) merged[key] = s[key];
    }
    // Antes o Auto-Boss não gastava nada. Quem já tinha ligado confirma de novo, agora com a reserva de Boss Tokens.
    if (needsBossConfirm(s) || (s.autoBossEnabled === undefined && needsBossConfirm(p))) merged.autoBossEnabled = false;
    for (const key of EDITABLE_CONFIG_KEYS) {
        if (o[key] !== undefined) merged[key] = o[key];
    }
    return normalizeConfigPatch(merged, merged);
}

function normalizeConfigPatch(current, rawPatch = {}) {
    const patch = rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch) ? rawPatch : {};
    const next = { ...current };
    if (patch.farmAlerts !== undefined) next.farmAlerts = normalizeFarmAlerts(patch.farmAlerts);
    if (['off', 'notify', 'auto'].includes(patch.huntGuideMode)) next.huntGuideMode = patch.huntGuideMode;
    if (['xp', 'ouro', 'shiny', 'otimizado', 'frag'].includes(patch.huntGuideMetric)) next.huntGuideMetric = patch.huntGuideMetric;
    if (['extension', 'hub', 'hybrid'].includes(patch.huntGuideSource)) next.huntGuideSource = patch.huntGuideSource;
    if (patch.huntOptUseHistory !== undefined) next.huntOptUseHistory = Boolean(patch.huntOptUseHistory);
    if (patch.huntOptUseBestiary !== undefined) next.huntOptUseBestiary = Boolean(patch.huntOptUseBestiary);
    if (patch.huntOptUseCollection !== undefined) next.huntOptUseCollection = Boolean(patch.huntOptUseCollection);
    if (['off', 'pokedex', 'topcatch', 'bestiary', 'team-pvp'].includes(patch.farmObjective)) next.farmObjective = patch.farmObjective;
    else if (patch.huntGuideMode === 'off') next.farmObjective = 'off';
    if (['xp', 'ouro', 'shiny', 'otimizado', 'fast'].includes(patch.farmObjectiveFocus)) next.farmObjectiveFocus = patch.farmObjectiveFocus;
    if (patch.caidosEnabled !== undefined) next.caidosEnabled = Boolean(patch.caidosEnabled);
    if (typeof patch.preferredBall === 'string' && ['auto', 'poke', 'great', 'super', 'ultra', 'beast'].includes(patch.preferredBall)) {
        next.preferredBall = patch.preferredBall;
    }
    if (typeof patch.shinyBall === 'string' && ['best', 'beast', 'ultra', 'super', 'great', 'poke'].includes(patch.shinyBall)) {
        next.shinyBall = patch.shinyBall;
    }
    if (patch.highLevelUltraThreshold !== undefined) {
        const n = Number(patch.highLevelUltraThreshold);
        if (Number.isFinite(n)) next.highLevelUltraThreshold = Math.max(1, Math.min(200, Math.round(n)));
    }
    if (patch.prioritizeExpiring !== undefined) next.prioritizeExpiring = Boolean(patch.prioritizeExpiring);
    if (typeof patch.economyMode === 'string' && ['auto', 'on', 'off'].includes(patch.economyMode)) {
        next.economyMode = patch.economyMode;
    }
    if (patch.economyPingOnly !== undefined) next.economyPingOnly = Boolean(patch.economyPingOnly);
    if (patch.standbyOn4001 !== undefined) next.standbyOn4001 = Boolean(patch.standbyOn4001);
    if (patch.standbySec !== undefined) {
        const n = Number(patch.standbySec);
        if (Number.isFinite(n)) next.standbySec = Math.max(5, Math.min(3600, Math.round(n)));
    }
    if (patch.restockEnabled !== undefined) next.restockEnabled = Boolean(patch.restockEnabled);
    if (patch.restockSmallPotion !== undefined) next.restockSmallPotion = Boolean(patch.restockSmallPotion);
    if (patch.minGoldReserve !== undefined) {
        const n = Number(patch.minGoldReserve);
        if (Number.isFinite(n)) next.minGoldReserve = Math.max(0, Math.round(n));
    }
    if (patch.targetBalls !== undefined) {
        const n = Number(patch.targetBalls);
        if (Number.isFinite(n)) next.targetBalls = Math.max(0, Math.min(1000000, Math.round(n)));
    }
    if (patch.minBalls != null) {
        const n = Number(patch.minBalls);
        if (Number.isFinite(n)) next.minBalls = Math.min(next.targetBalls, Math.max(1, Math.round(n)));
    } else if (Object.hasOwn(patch, 'minBalls') || patch.targetBalls !== undefined) {
        next.minBalls = Math.min(next.targetBalls, Math.max(15, Math.round(next.targetBalls * 0.35)));
    }
    if (patch.targetPotions !== undefined) {
        const n = Number(patch.targetPotions);
        if (Number.isFinite(n)) next.targetPotions = Math.max(0, Math.min(1000000, Math.round(n)));
    }
    if (patch.preferredPotionIds !== undefined) {
        next.preferredPotionIds = normalizePotionIds(patch.preferredPotionIds);
    }
    if (patch.restockPotionId !== undefined) {
        const pid = Number(patch.restockPotionId || 0);
        next.restockPotionId = BUYABLE_POTION_IDS.includes(pid) ? pid : 0;
    }
    if (patch.potionOptimize !== undefined) next.potionOptimize = Boolean(patch.potionOptimize);
    if (patch.ballEconomy !== undefined) next.ballEconomy = Boolean(patch.ballEconomy);
    if (patch.ballMaxGoldPerThrow !== undefined) next.ballMaxGoldPerThrow = Math.max(0, Math.min(1_000_000, Math.floor(Number(patch.ballMaxGoldPerThrow) || 0)));
    if (patch.pvpQueue !== undefined) next.pvpQueue = Boolean(patch.pvpQueue);
    if (patch.pvpAutoTeam !== undefined) next.pvpAutoTeam = Boolean(patch.pvpAutoTeam);
    if (patch.pvpMonitor !== undefined) next.pvpMonitor = Boolean(patch.pvpMonitor);
    if (patch.pvpMonitorLevel !== undefined) next.pvpMonitorLevel = normalizePvpMonitorLevel(patch.pvpMonitorLevel);
    if (patch.pvpKeepAlive !== undefined) next.pvpKeepAlive = Boolean(patch.pvpKeepAlive);
    if (patch.pvpKeepAliveHours !== undefined) next.pvpKeepAliveHours = normalizePvpKeepAliveHours(patch.pvpKeepAliveHours);
    if (patch.autoGymChallenge !== undefined) next.autoGymChallenge = patch.autoGymChallenge === true;
    if (patch.minPotions != null) {
        const n = Number(patch.minPotions);
        if (Number.isFinite(n)) next.minPotions = next.targetPotions > 0 ? Math.max(1, Math.min(next.targetPotions, Math.round(n))) : 0;
    } else if (Object.hasOwn(patch, 'minPotions') || patch.targetPotions !== undefined) {
        next.minPotions = next.targetPotions > 0 ? Math.min(next.targetPotions, Math.max(15, Math.round(next.targetPotions * 0.35))) : 0;
    }
    if (patch.targetRevives !== undefined) {
        const n = Number(patch.targetRevives);
        if (Number.isFinite(n)) next.targetRevives = Math.max(0, Math.min(1000000, Math.round(n)));
    }
    if (patch.restockRevive !== undefined) {
        next.restockRevive = Boolean(patch.restockRevive);
    } else if (patch.targetRevives !== undefined) {
        next.restockRevive = next.targetRevives > 0;
    }
    if (patch.minRevives != null) {
        const n = Number(patch.minRevives);
        if (Number.isFinite(n)) next.minRevives = next.targetRevives > 0 ? Math.max(1, Math.min(next.targetRevives, Math.round(n))) : 0;
    } else if (Object.hasOwn(patch, 'minRevives') || patch.targetRevives !== undefined) {
        next.minRevives = next.targetRevives > 0 ? Math.min(next.targetRevives, Math.max(5, Math.round(next.targetRevives * 0.35))) : 0;
    }
    if (patch.dailyPassEnabled !== undefined) next.dailyPassEnabled = Boolean(patch.dailyPassEnabled);
    if (patch.preyEnabled !== undefined) next.preyEnabled = Boolean(patch.preyEnabled);
    if (patch.preySelection !== undefined) next.preySelection = ['current', 'manual'].includes(patch.preySelection) ? patch.preySelection : 'unlocked';
    if (patch.incubatorDropLowNota !== undefined) next.incubatorDropLowNota = Boolean(patch.incubatorDropLowNota);
    if (patch.incubatorEnabled !== undefined) next.incubatorEnabled = Boolean(patch.incubatorEnabled);
    if (patch.incubatorFirst !== undefined) next.incubatorFirst = INCUBATOR_EGGS.some((egg) => egg.id === patch.incubatorFirst) ? patch.incubatorFirst : 'shiny';
    if (patch.autoCraftShinyEgg !== undefined) next.autoCraftShinyEgg = Boolean(patch.autoCraftShinyEgg);
    if (patch.autoSacrificeRedeem !== undefined) next.autoSacrificeRedeem = Boolean(patch.autoSacrificeRedeem);
    if (patch.autoSacrificeMinPts !== undefined && [50, 125, 250, 500, 1000].includes(Number(patch.autoSacrificeMinPts))) {
        next.autoSacrificeMinPts = Number(patch.autoSacrificeMinPts);
    }
    if (patch.autoRaidEnroll !== undefined) next.autoRaidEnroll = Boolean(patch.autoRaidEnroll);
    if (patch.autoShowdownEnroll !== undefined) next.autoShowdownEnroll = Boolean(patch.autoShowdownEnroll);
    if (patch.autoMisticoEnter !== undefined) next.autoMisticoEnter = Boolean(patch.autoMisticoEnter);
    if (patch.autoExtendListings !== undefined) next.autoExtendListings = Boolean(patch.autoExtendListings);
    if (Number(patch.autoExtendMaxFeePct) > 0) {
        next.autoExtendMaxFeePct = Math.max(1, Math.min(100, Math.round(Number(patch.autoExtendMaxFeePct))));
    }
    if (patch.autoOptimizeGear !== undefined) next.autoOptimizeGear = Boolean(patch.autoOptimizeGear);
    if (patch.autoOutlandTier !== undefined) next.autoOutlandTier = Boolean(patch.autoOutlandTier);
    if (patch.useGameAutomations !== undefined) next.useGameAutomations = Boolean(patch.useGameAutomations);
    if (patch.autoSeasonalSwap !== undefined) next.autoSeasonalSwap = Boolean(patch.autoSeasonalSwap);
    if (patch.autoTeamManage !== undefined) next.autoTeamManage = Boolean(patch.autoTeamManage);
    if (patch.autoPokedexEvolve !== undefined) next.autoPokedexEvolve = Boolean(patch.autoPokedexEvolve);
    if (patch.autoBossEnabled !== undefined) next.autoBossEnabled = Boolean(patch.autoBossEnabled);
    if (typeof patch.autoBossPrize === 'string') {
        const cleanPrize = patch.autoBossPrize.trim().toLowerCase();
        if (['mega', 'tm', 'tickets', 'any'].includes(cleanPrize)) next.autoBossPrize = cleanPrize;
    }
    if (patch.topCatchPreferEasyStage !== undefined) next.topCatchPreferEasyStage = Boolean(patch.topCatchPreferEasyStage);
    if (patch.autoSafariSmart !== undefined) next.autoSafariSmart = Boolean(patch.autoSafariSmart);
    if (patch.autoSafariRequireAllBuffs !== undefined) next.autoSafariRequireAllBuffs = Boolean(patch.autoSafariRequireAllBuffs);
    if (patch.autoSafariReserveTickets !== undefined) next.autoSafariReserveTickets = Math.max(0, Math.min(9999, Math.floor(Number(patch.autoSafariReserveTickets) || 0)));
    if (patch.autoRaidTeam !== undefined) next.autoRaidTeam = Boolean(patch.autoRaidTeam);
    if (Array.isArray(patch.raidPinnedIds)) next.raidPinnedIds = [...new Set(patch.raidPinnedIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 5);
    if (patch.autoTowerEnabled !== undefined) next.autoTowerEnabled = Boolean(patch.autoTowerEnabled);
    if (patch.autoTowerTarget !== undefined) {
        if (patch.autoTowerTarget === 'auto' || patch.autoTowerTarget === '' || patch.autoTowerTarget == null) {
            next.autoTowerTarget = 'auto';
        } else {
            const parsedTarget = Number(patch.autoTowerTarget);
            if (alvoTorreValido(parsedTarget)) next.autoTowerTarget = parsedTarget;
        }
    }
    if (patch.autoTowerChoice !== undefined) next.autoTowerChoice = Boolean(patch.autoTowerChoice);
    if (patch.autoTowerTeamSwap !== undefined) next.autoTowerTeamSwap = Boolean(patch.autoTowerTeamSwap);
    if (patch.autoBossReserveTokens !== undefined && Number.isFinite(Number(patch.autoBossReserveTokens))) {
        next.autoBossReserveTokens = Math.max(0, Math.min(999, Math.floor(Number(patch.autoBossReserveTokens))));
    }
    if (patch.autoTowerReserveTokens !== undefined && Number.isFinite(Number(patch.autoTowerReserveTokens))) {
        next.autoTowerReserveTokens = Math.max(0, Math.min(999, Math.floor(Number(patch.autoTowerReserveTokens))));
    }
    if (patch.autoTowerAvoidNearReset !== undefined) next.autoTowerAvoidNearReset = Boolean(patch.autoTowerAvoidNearReset);
    if (patch.ensureNativeAutoHeal !== undefined) next.ensureNativeAutoHeal = Boolean(patch.ensureNativeAutoHeal);
    for (const { keep } of HEAL_ITEMS) if (patch[keep] !== undefined) next[keep] = Boolean(patch[keep]);
    if (patch.targetHuntSlug !== undefined) {
        next.targetHuntSlug = typeof patch.targetHuntSlug === 'string' && patch.targetHuntSlug.trim()
            ? patch.targetHuntSlug.trim()
            : null;
    }
    if (patch.shinyBuffHuntEnabled !== undefined) next.shinyBuffHuntEnabled = Boolean(patch.shinyBuffHuntEnabled);
    if (patch.shinyBuffHuntSlug !== undefined) {
        next.shinyBuffHuntSlug = typeof patch.shinyBuffHuntSlug === 'string' && patch.shinyBuffHuntSlug.trim()
            ? patch.shinyBuffHuntSlug.trim()
            : null;
    }
    if (patch.liveEnabled !== undefined) next.liveEnabled = Boolean(patch.liveEnabled);
    if (patch.liveWatchTwitch !== undefined) next.liveWatchTwitch = Boolean(patch.liveWatchTwitch);
    if (patch.liveWatchKick !== undefined) next.liveWatchKick = Boolean(patch.liveWatchKick);
    if (patch.liveAutoClaimChest !== undefined) next.liveAutoClaimChest = Boolean(patch.liveAutoClaimChest);
    if (patch.liveAutoFollow !== undefined) next.liveAutoFollow = Boolean(patch.liveAutoFollow);
    if (patch.liveStreakWatch !== undefined) next.liveStreakWatch = Boolean(patch.liveStreakWatch);
    if (patch.liveAutoRedeem !== undefined) next.liveAutoRedeem = Boolean(patch.liveAutoRedeem);
    if (typeof patch.liveRewardType === 'string' && ['xp', 'captura', 'shiny'].includes(patch.liveRewardType)) {
        next.liveRewardType = patch.liveRewardType;
    }
    if (patch.liveTwitchRewards !== undefined) {
        next.liveTwitchRewards = patch.liveTwitchRewards === null
            ? null
            : parseRewardKinds(patch.liveTwitchRewards, []);
    }
    if (patch.liveKickRewards !== undefined) {
        next.liveKickRewards = patch.liveKickRewards === null
            ? null
            : parseRewardKinds(patch.liveKickRewards, []);
    }
    if (typeof patch.liveRewardTier === 'string' && LIVE_REWARD_TIERS.includes(patch.liveRewardTier)) {
        next.liveRewardTier = patch.liveRewardTier;
    }
    if (patch.liveSmartBalance !== undefined) {
        next.liveSmartBalance = Boolean(patch.liveSmartBalance);
    }
    if (patch.liveBuffPriority !== undefined) {
        next.liveBuffPriority = normalizeBuffPriority(patch.liveBuffPriority);
    }
    if (patch.liveSyncPlatforms !== undefined) {
        next.liveSyncPlatforms = Boolean(patch.liveSyncPlatforms);
    }
    if (patch.liveTargetHours !== undefined) {
        const h = Number(patch.liveTargetHours);
        if (Number.isFinite(h)) {
            next.liveTargetHours = Math.max(0.5, Math.min(168, Math.round(h * 2) / 2));
            // Tempo geral sozinho (painel antigo ainda aberto): vale para os três buffs.
            if (patch.liveTargetHoursByKind === undefined) next.liveTargetHoursByKind = {};
        }
    }
    if (patch.liveTargetHoursByKind !== undefined) {
        next.liveTargetHoursByKind = normalizeTargetHoursByKind(patch.liveTargetHoursByKind);
    }
    if (patch.liveChannelRewards !== undefined && patch.liveChannelRewards && typeof patch.liveChannelRewards === 'object' && !Array.isArray(patch.liveChannelRewards)) {
        const cleanMap = {};
        for (const [rawKey, rawVal] of Object.entries(patch.liveChannelRewards)) {
            const key = String(rawKey || '').trim().toLowerCase();
            if (!/^(?:twitch|kick):[a-z0-9_-]{1,64}$/.test(key)) continue;
            const val = String(rawVal || '').trim().toLowerCase();
            if (!val || val === 'default') continue;
            if (val === 'off' || val === 'none') {
                cleanMap[key] = 'off';
                continue;
            }
            const parsed = parseRewardKinds(val, []);
            if (parsed.length === LIVE_REWARD_KINDS.length) {
                cleanMap[key] = 'all';
            } else if (parsed.length > 0) {
                cleanMap[key] = parsed.join(',');
            }
        }
        next.liveChannelRewards = cleanMap;
    }
    const firstActiveReward = (Array.isArray(next.liveTwitchRewards) && next.liveTwitchRewards[0]) ||
        (Array.isArray(next.liveKickRewards) && next.liveKickRewards[0]);
    if (firstActiveReward && patch.liveRewardType === undefined) {
        next.liveRewardType = firstActiveReward;
    }
    if (patch.liveGuardThresholdMin !== undefined) {
        const n = Number(patch.liveGuardThresholdMin);
        if (Number.isFinite(n)) next.liveGuardThresholdMin = Math.max(0, Math.min(600, Math.round(n)));
    }
    if (patch.liveMaxSlots !== undefined) {
        const n = Number(patch.liveMaxSlots);
        if (Number.isFinite(n)) next.liveMaxSlots = Math.max(1, Math.min(30, Math.round(n)));
    }
    if (patch.liveMaxTwitchSlots !== undefined) {
        const n = Number(patch.liveMaxTwitchSlots);
        if (Number.isFinite(n)) next.liveMaxTwitchSlots = Math.max(1, Math.min(30, Math.round(n)));
    }
    if (patch.liveMaxKickSlots !== undefined) {
        const n = Number(patch.liveMaxKickSlots);
        if (Number.isFinite(n)) next.liveMaxKickSlots = Math.max(1, Math.min(30, Math.round(n)));
    }
    if (typeof patch.liveTwitchToken === 'string') {
        const clean = patch.liveTwitchToken.trim();
        if (clean) next.liveTwitchToken = clean;
    }
    if (typeof patch.liveTwitchDeviceId === 'string') next.liveTwitchDeviceId = patch.liveTwitchDeviceId.trim();
    if (typeof patch.liveKickToken === 'string') {
        const clean = patch.liveKickToken.trim();
        if (clean) next.liveKickToken = clean;
    }
    if (typeof patch.liveCustomTwitch === 'string') next.liveCustomTwitch = patch.liveCustomTwitch.trim();
    if (typeof patch.liveCustomKick === 'string') next.liveCustomKick = patch.liveCustomKick.trim();
    if (Array.isArray(patch.dropHideCategories)) {
        next.dropHideCategories = [...new Set(
            patch.dropHideCategories
                .map((c) => String(c || '').trim().toLowerCase())
                .filter((c) => DROP_CATEGORIES.includes(c))
        )];
    }
    if (Array.isArray(patch.dropHideItems)) {
        next.dropHideItems = [...new Set(
            patch.dropHideItems
                .map((k) => String(k || '').trim())
                .filter((k) => k.length > 0 && k.length <= 80)
        )].slice(0, 64);
    }
    if (Array.isArray(patch.dropNotifyCategories)) {
        next.dropNotifyCategories = [...new Set(
            patch.dropNotifyCategories
                .map((c) => String(c || '').trim().toLowerCase())
                .filter((c) => DROP_CATEGORIES.includes(c))
        )];
    }
    if (Array.isArray(patch.dropNotifyAllowItems)) {
        next.dropNotifyAllowItems = [...new Set(
            patch.dropNotifyAllowItems
                .map((k) => String(k || '').trim())
                .filter((k) => k.length > 0 && k.length <= 80)
        )].slice(0, 64);
    }
    if (patch.dropNotifyCommon !== undefined) {
        next.dropNotifyCommon = Boolean(patch.dropNotifyCommon);
    }
    if (patch.notifyCatchNewSpecies !== undefined) {
        next.notifyCatchNewSpecies = Boolean(patch.notifyCatchNewSpecies);
    }
    if (patch.notifyCatchToast !== undefined) {
        next.notifyCatchToast = Boolean(patch.notifyCatchToast);
    }
    if (patch.notifyDropToast !== undefined) {
        next.notifyDropToast = Boolean(patch.notifyDropToast);
    }
    if (patch.trainerEnabled !== undefined) next.trainerEnabled = Boolean(patch.trainerEnabled);
    if (patch.trainerUseExpShare !== undefined) next.trainerUseExpShare = Boolean(patch.trainerUseExpShare);
    if (patch.trainerUseHouses !== undefined) next.trainerUseHouses = Boolean(patch.trainerUseHouses);
    if (patch.trainerUseTeamSlots !== undefined) next.trainerUseTeamSlots = Boolean(patch.trainerUseTeamSlots);
    if (patch.trainerTeamPullCollection !== undefined) next.trainerTeamPullCollection = Boolean(patch.trainerTeamPullCollection);
    if (patch.trainerTeamTargetLevel !== undefined) {
        const n = Number(patch.trainerTeamTargetLevel);
        if (Number.isFinite(n)) next.trainerTeamTargetLevel = Math.max(2, Math.min(10000, Math.round(n)));
    }
    if (patch.trainerAutoEvolve !== undefined) next.trainerAutoEvolve = Boolean(patch.trainerAutoEvolve);
    if (patch.trainerMode !== undefined) {
        next.trainerMode = patch.trainerMode === 'sequential' ? 'sequential' : 'step';
    }
    if (patch.trainerStepLevels !== undefined) {
        const n = Number(patch.trainerStepLevels);
        if (Number.isFinite(n)) next.trainerStepLevels = Math.max(5, Math.min(1000, Math.round(n)));
    }
    if (Array.isArray(patch.trainerQueue)) {
        const seenIds = new Set();
        const cleaned = [];
        for (const q of patch.trainerQueue) {
            if (!q || q.pokemonId == null) continue;
            const idStr = String(q.pokemonId);
            if (seenIds.has(idStr)) continue;
            seenIds.add(idStr);
            cleaned.push({
                pokemonId: q.pokemonId,
                name: typeof q.name === 'string' ? q.name.slice(0, 60) : '',
                speciesId: q.speciesId != null ? Number(q.speciesId) || null : null,
                targetLevel: Math.max(2, Math.min(10000, Math.round(Number(q.targetLevel || 200) || 200))),
            });
            if (cleaned.length >= 40) break;
        }
        next.trainerQueue = cleaned;
    }
    if (patch.trainerAutoCollection !== undefined) next.trainerAutoCollection = Boolean(patch.trainerAutoCollection);
    if (patch.trainerAutoTarget !== undefined) {
        const n = Number(patch.trainerAutoTarget);
        if (Number.isFinite(n)) next.trainerAutoTarget = Math.max(2, Math.min(10000, Math.round(n)));
    }
    if (patch.trainerAutoMinNota !== undefined) {
        const n = Number(patch.trainerAutoMinNota);
        if (Number.isFinite(n)) next.trainerAutoMinNota = Math.max(0, Math.min(10, n));
    }
    if (Array.isArray(patch.trainerAutoRules)) {
        const seenSp = new Set();
        const rules = [];
        for (const r of patch.trainerAutoRules) {
            const sp = Number(r?.speciesId);
            const lv = Math.round(Number(r?.targetLevel));
            if (!Number.isFinite(sp) || !Number.isFinite(lv) || lv < 2 || seenSp.has(sp)) continue;
            seenSp.add(sp);
            rules.push({ speciesId: sp, targetLevel: Math.min(10000, lv) });
            if (rules.length >= 100) break;
        }
        next.trainerAutoRules = rules;
    }
    if (Array.isArray(patch.trainerAutoSkip)) {
        next.trainerAutoSkip = [...new Set(patch.trainerAutoSkip.map(String))].slice(-500);
    }
    if (patch.sniperEnabled !== undefined) next.sniperEnabled = Boolean(patch.sniperEnabled);
    for (const key of SNIPER_NOTIFY_KEYS) if (patch[key] !== undefined) next[key] = Boolean(patch[key]);
    if (patch.sniperHideLotteryPopup !== undefined) next.sniperHideLotteryPopup = Boolean(patch.sniperHideLotteryPopup);
    if (patch.advisorEnabled !== undefined) next.advisorEnabled = Boolean(patch.advisorEnabled);
    normalizeDropPatch(patch, next);
    if (patch.sniperIntervalSec !== undefined) {
        const n = Number(patch.sniperIntervalSec);
        if (Number.isFinite(n)) next.sniperIntervalSec = Math.max(10, Math.min(300, Math.round(n)));
    }
    if (patch.sniperMinGoldReserve !== undefined) {
        const n = Number(patch.sniperMinGoldReserve);
        if (Number.isFinite(n)) next.sniperMinGoldReserve = Math.max(0, Math.round(n));
    }
    if (patch.sniperMinOrbsReserve !== undefined) {
        const n = Number(patch.sniperMinOrbsReserve);
        if (Number.isFinite(n)) next.sniperMinOrbsReserve = Math.max(0, Math.round(n));
    }
    for (const key of ['sniperDailyMaxGold', 'sniperDailyMaxOrbs']) {
        const n = Number(patch[key]);
        if (patch[key] !== undefined && Number.isFinite(n)) next[key] = Math.max(0, Math.round(n));
    }
    if (Array.isArray(patch.sniperRules)) {
        const cleanedRules = [];
        for (let idx = 0; idx < patch.sniperRules.length && cleanedRules.length < 40; idx++) {
            const r = patch.sniperRules[idx];
            if (!r || typeof r !== 'object') continue;
            const maxPrice = Number(r.maxPrice);
            if (!Number.isFinite(maxPrice) || maxPrice <= 0) continue;
            const currency = r.currency === 'orb' ? 'orb' : 'gold';
            const maxQty = Math.max(0, Math.floor(Number(r.maxQty || 0) || 0));
            const boughtQty = Math.max(0, Math.floor(Number(r.boughtQty || 0) || 0));
            const autoBuy = Boolean(r.autoBuy);
            const enabled = r.enabled !== false;

            if (r.kind === 'pokemon') {
                const speciesId = Math.max(0, Math.floor(Number(r.speciesId || 0) || 0));
                const speciesName = typeof r.speciesName === 'string' ? r.speciesName.trim().slice(0, 64) : '';
                const minLevel = Math.max(1, Math.min(10000, Math.round(Number(r.minLevel || 1) || 1)));
                let maxLevel = Math.max(0, Math.min(10000, Math.round(Number(r.maxLevel || 0) || 0)));
                if (maxLevel > 0 && maxLevel < minLevel) maxLevel = minLevel;
                cleanedRules.push({
                    id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : `sr_pk_${speciesId || 'any'}_${idx}_${Date.now()}`,
                    kind: 'pokemon',
                    speciesId,
                    speciesName,
                    minLevel,
                    maxLevel,
                    minNota: Math.max(0, Math.min(10, Number(r.minNota) || 0)),
                    minPower: Math.max(0, Math.min(5, Math.floor(Number(r.minPower) || 0))),
                    minIv: Math.max(0, Math.min(192, Math.floor(Number(r.minIv) || 0))),
                    onlyShiny: Boolean(r.onlyShiny),
                    currency,
                    maxPrice: Math.max(1, Math.round(maxPrice)),
                    maxQty,
                    boughtQty,
                    autoBuy,
                    enabled,
                });
                continue;
            }

            const itemId = Number(r.itemId);
            if (!Number.isInteger(itemId) || itemId <= 0) continue;
            cleanedRules.push({
                id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : `sr_${itemId}_${idx}_${Date.now()}`,
                kind: 'item',
                itemId,
                itemName: typeof r.itemName === 'string' ? r.itemName.trim().slice(0, 64) : '',
                currency,
                maxPrice: Math.max(1, Math.round(maxPrice)),
                maxQty,
                boughtQty,
                autoBuy,
                enabled,
            });
        }
        next.sniperRules = cleanedRules;
    }
    if (typeof patch.browserProfile === 'string') {
        const cleanProfile = patch.browserProfile.trim();
        if (
            cleanProfile === '' ||
            cleanProfile === 'isolated' ||
            /^(?:(?:chrome|edge|brave):)?(?:Default|Profile \d+)$/.test(cleanProfile)
        ) {
            next.browserProfile = cleanProfile;
        }
    }
    return next;
}

// Tokens de live ficam criptografados no arquivo (DPAPI, ver secret-store.mjs); o resto segue legível,
// inclusive porque o launcher em C# lê `browserProfile` direto daqui.
const SECRET_CONFIG_KEYS = ['liveTwitchToken', 'liveTwitchDeviceId', 'liveKickToken'];

function sealConfigSecrets(source) {
    const out = { ...source };
    for (const key of SECRET_CONFIG_KEYS) {
        const value = out[key];
        if (typeof value === 'string' && value && !isEncrypted(value)) {
            out[key] = encryptText(value, `config:${key}`) ?? value;
        }
    }
    return out;
}

// Le e decifra a config; lanca se o JSON estiver quebrado ou nao for objeto.
function readConfigFile(path) {
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('config nao e objeto');
    let hasPlainSecret = false;
    for (const key of SECRET_CONFIG_KEYS) {
        const value = parsed[key];
        if (typeof value !== 'string' || !value) continue;
        if (isEncrypted(value)) parsed[key] = decryptText(value, `config:${key}`) ?? '';
        else hasPlainSecret = true;
    }
    return { raw, parsed, hasPlainSecret };
}

const CONFIG_UNREADABLE_WARN_MS = 30 * 60_000;

function loadSavedConfig(configPath, onUnreadable) {
    if (!configPath || !existsSync(configPath)) return {};
    const goodCopy = `${configPath}.bak`;
    try {
        const { raw, parsed, hasPlainSecret } = readConfigFile(configPath);
        // Arquivo antigo com token em texto puro: regrava criptografado na primeira leitura.
        if (hasPlainSecret && isSecretStoreAvailable()) {
            try { writeFileAtomic(configPath, JSON.stringify(sealConfigSecrets(parsed), null, 2) + '\n', 'utf8'); } catch { /* segue */ }
        }
        // Ultima config que abriu bem: e dela que sai a recuperacao se o arquivo principal estragar.
        if (!hasPlainSecret) {
            try { writeFileAtomic(goodCopy, raw, { encoding: 'utf8', mode: 0o600 }); } catch { /* sem copia boa */ }
        }
        return parsed;
    } catch {
        // Config ilegivel: guarda o arquivo estragado ao lado e tenta a ultima copia boa.
        // Sem copia boa volta ao padrao, e o aviso no log conta o que aconteceu.
        const backup = `${configPath}.ilegivel`;
        try { copyFileSync(configPath, backup); } catch { /* sem copia */ }
        try {
            const { raw, parsed } = readConfigFile(goodCopy);
            try { writeFileAtomic(configPath, raw, { encoding: 'utf8', mode: 0o600 }); } catch { /* fica so em memoria */ }
            onUnreadable?.(backup, true);
            return parsed;
        } catch {
            onUnreadable?.(backup, false);
            return {};
        }
    }
}

function persistConfig(configPath, config) {
    if (!configPath) return;
    const out = {};
    for (const key of EDITABLE_CONFIG_KEYS) {
        out[key] = config[key];
    }
    mkdirSync(dirname(configPath), { recursive: true });
    const content = JSON.stringify(sealConfigSecrets(out), null, 2) + '\n';
    const temporaryPath = `${configPath}.${process.pid}.tmp`;
    try {
        writeFileSync(temporaryPath, content, { encoding: 'utf8', mode: 0o600 });
        try {
            renameSync(temporaryPath, configPath);
        } catch (renameErr) {
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(renameErr?.code)) throw renameErr;
            try { if (existsSync(configPath)) chmodSync(configPath, 0o600); } catch { /* segue */ }
            try {
                renameSync(temporaryPath, configPath);
            } catch (retryErr) {
                if (!['EPERM', 'EBUSY', 'EACCES'].includes(retryErr?.code)) throw retryErr;
                writeFileSync(configPath, content, { encoding: 'utf8', mode: 0o600 });
                try { unlinkSync(temporaryPath); } catch { /* limpa temporario */ }
            }
        }
    } catch (error) {
        try { unlinkSync(temporaryPath); } catch { /* preserva o erro original */ }
        throw error;
    }
}

function formatLogTime(tsMs) {
    const d = new Date(tsMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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

    const rawMarketCatalog = welcomeMsg?.mercado?.catalogo;
    if (Array.isArray(rawMarketCatalog) && rawMarketCatalog.length > 0) {
        const itemsList = [];
        for (const it of rawMarketCatalog) {
            if (!it || it.id == null) continue;
            const id = Number(it.id);
            if (!Number.isInteger(id) || id <= 0) continue;
            const name = String(it.nome ?? it.name ?? catalog.itemNames[id] ?? `Item #${id}`).trim();
            if (!catalog.itemNames[id] && name) catalog.itemNames[id] = name;
            itemsList.push({
                id,
                name,
                category: String(it.categoria || ''),
                type: String(it.tipo || ''),
            });
        }
        itemsList.sort((a, b) => a.name.localeCompare(b.name));
        catalog.marketItems = itemsList;
    }

    const hunts = welcomeMsg?.hunts;
    if (!hunts) return;
    const entries = Array.isArray(hunts)
        ? hunts.map((h) => [h?.slug, h])
        : Object.entries(hunts);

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
                catalog.pokemonIdByName ??= {};
                catalog.pokemonIdByName[spName.trim().toLowerCase()] = pid;
                const dex = resolvePokemonSpriteDex(pid, spName);
                if (dex > 0) {
                    catalog.pokemonDexByName ??= {};
                    catalog.pokemonDexByName[spName.trim().toLowerCase()] = dex;
                }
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

        const speciesId = primarySpecies ?? hunt.speciesId ?? hunt.especieId ?? hunt.pokemonId ?? null;
        if (speciesId != null) {
            catalog.huntSpeciesBySlug[slug] = speciesId;
        }
        const huntName = String(hunt.nome ?? hunt.name ?? hunt.titulo ?? slug);
        catalog.huntNames[slug] = huntName;
        const huntInfo = {
            slug: String(slug),
            nome: huntName,
            area: String(hunt.area ?? hunt.regiao ?? ''),
            nivel: Number(hunt.nivel ?? hunt.level ?? 0),
            requer: hunt.requer ?? null,
            speciesId,
            especies: normalizedSpecies,
        };
        catalog.huntsBySlug[slug] = huntInfo;
        huntsList.push(huntInfo);
    }

    huntsList.sort((a, b) => (a.nivel - b.nivel) || a.nome.localeCompare(b.nome));
    catalog.huntsList = huntsList;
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

function getBrowserKeyFromExe(exe) {
    if (/msedge\.exe$/i.test(exe || '')) return 'edge';
    if (/brave\.exe$/i.test(exe || '')) return 'brave';
    if (/chrome(?:\.exe)?$|chromium$/i.test(exe || '')) return 'chrome';
    return '';
}

function listInstalledChromiumExecutables() {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.ProgramFiles || 'C:/Program Files';
    const programFiles86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
    const groups = [
        {
            key: 'chrome',
            label: 'Chrome',
            paths: [
                join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                join(programFiles86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
                '/usr/bin/google-chrome',
                '/usr/bin/chromium',
            ],
        },
        {
            key: 'brave',
            label: 'Brave',
            paths: [
                join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
                join(programFiles86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
                join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
            ],
        },
        {
            key: 'edge',
            label: 'Edge',
            paths: [
                join(programFiles86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
                join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
                join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            ],
        },
    ];
    const found = [];
    if (process.env.POKEBOT_BROWSER_EXE && existsSync(process.env.POKEBOT_BROWSER_EXE)) {
        const key = getBrowserKeyFromExe(process.env.POKEBOT_BROWSER_EXE) || 'chrome';
        const label = { chrome: 'Chrome', brave: 'Brave', edge: 'Edge' }[key] || 'Navegador';
        found.push({ key, label, exe: process.env.POKEBOT_BROWSER_EXE });
    }
    for (const grp of groups) {
        if (found.some((item) => item.key === grp.key)) continue;
        const hit = grp.paths.find((p) => existsSync(p));
        if (hit) found.push({ key: grp.key, label: grp.label, exe: hit });
    }
    return found;
}

function findChromiumExecutable(preferredKey = '') {
    if (process.env.POKEBOT_BROWSER_EXE && !preferredKey) return process.env.POKEBOT_BROWSER_EXE;
    const installed = listInstalledChromiumExecutables();
    if (preferredKey) {
        const exact = installed.find((b) => b.key === preferredKey);
        if (exact) return exact.exe;
    }
    return installed[0]?.exe || null;
}

/**
 * Identifica qual motor Chromium (chrome, edge ou brave) criou um diretorio de perfil isolado
 * para garantir descriptografia dos cookies na reabertura de lives.
 * @param {string} profileDir Caminho do diretorio de perfil isolado.
 * @returns {'chrome'|'edge'|'brave'|''} Chave do navegador detectado ou string vazia.
 */
export function detectProfileBrowserKind(profileDir) {
    if (!profileDir || !existsSync(profileDir)) return '';
    try {
        const localStatePath = join(profileDir, 'Local State');
        const prefPath = join(profileDir, 'Default', 'Preferences');
        const state = existsSync(localStatePath) ? JSON.parse(readFileSync(localStatePath, 'utf8')) : null;
        const pref = existsSync(prefPath) ? JSON.parse(readFileSync(prefPath, 'utf8')) : null;
        if (state && typeof state === 'object') {
            const keys = Object.keys(state);
            if (keys.some((k) => /edge|msedge/i.test(k)) || Boolean(pref?.edge)) return 'edge';
            if (keys.some((k) => /brave/i.test(k)) || Boolean(pref?.brave)) return 'brave';
            return 'chrome';
        }
        if (pref && typeof pref === 'object') {
            if (pref.edge) return 'edge';
            if (pref.brave) return 'brave';
            return 'chrome';
        }
    } catch {
        // perfil novo ou ilegivel
    }
    return '';
}

// Navegadores do bot abertos com depuração por canal privado (pipe), por perfil. O canal só existe dentro
// deste processo, então a ponte do jogo e a captura de login reaproveitam estas conexões em vez de uma
// porta TCP sem autenticação (`--remote-debugging-port`).
const ownedBrowsers = new Map();

function ownedBrowserKey(profileDir) {
    return resolve(profileDir).toLowerCase();
}

function getOwnedBrowser(profileDir) {
    if (!profileDir) return null;
    const entry = ownedBrowsers.get(ownedBrowserKey(profileDir));
    if (!entry) return null;
    if (entry.hub.isClosed()) {
        ownedBrowsers.delete(ownedBrowserKey(profileDir));
        return null;
    }
    return entry;
}

async function launchOwnedBrowser(exe, profileDir, urls) {
    const owned = getOwnedBrowser(profileDir);
    if (owned) {
        // Perfil já aberto pelo bot: pede as janelas pelo canal em vez de abrir outro processo.
        const cdp = owned.hub.handle();
        try {
            for (const [i, url] of urls.entries()) {
                await cdp.send('Target.createTarget', { url, ...(i === 0 ? { newWindow: true } : {}) });
            }
        } finally {
            cdp.close();
        }
        return { exitedQuickly: false };
    }
    trimChromeProfileCaches(profileDir);
    const { child, hub } = await spawnBrowserWithPipe(exe, [
        `--user-data-dir=${profileDir}`,
        '--no-first-run', '--no-default-browser-check', ...CHROME_CACHE_ARGS,
        '--new-window', ...urls,
    ]);
    const key = ownedBrowserKey(profileDir);
    ownedBrowsers.set(key, { child, hub });
    hub.onClose(() => {
        if (ownedBrowsers.get(key)?.hub === hub) ownedBrowsers.delete(key);
    });
    return { exitedQuickly: false };
}

async function launchBrowserWindow(exe, profileDir, urls, existingProfile, { enableRemoteDebugging = true, waitForExit = false, signal = null } = {}) {
    if (!existingProfile) mkdirSync(profileDir, { recursive: true });
    if (!existingProfile && enableRemoteDebugging && !waitForExit) {
        return launchOwnedBrowser(exe, profileDir, urls);
    }
    const profileArgs = existingProfile
        ? [
            ...(existingProfile.root ? [`--user-data-dir=${existingProfile.root}`] : []),
            `--profile-directory=${existingProfile.name}`,
        ]
        : [`--user-data-dir=${profileDir}`, ...CHROME_CACHE_ARGS];
    if (!existingProfile) trimChromeProfileCaches(profileDir);
    const child = spawn(exe, [
        ...profileArgs,
        '--no-first-run', '--no-default-browser-check',
        ...(existingProfile ? [] : ['--new-window']), ...urls,
    ], { detached: !waitForExit, stdio: 'ignore' });
    await new Promise((resolveLaunch, rejectLaunch) => {
        child.once('spawn', resolveLaunch);
        child.once('error', rejectLaunch);
    });
    if (!waitForExit) {
        child.unref();
        return { exitedQuickly: false };
    }
    const startedAt = Date.now();
    return new Promise((resolveExit, rejectExit) => {
        let settled = false;
        const finish = (fn, val) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            fn(val);
        };
        const onAbort = () => {
            try { child.kill(); } catch { /* ja encerrado */ }
            finish(rejectExit, new Error('Login cancelado.'));
        };
        if (signal?.aborted) {
            onAbort();
            return;
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        child.once('error', (err) => finish(rejectExit, err));
        child.once('exit', () => finish(resolveExit, { exitedQuickly: Date.now() - startedAt < 1500 }));
    });
}

export function listExistingBrowserProfiles(exe, roots) {
    const browser = /msedge\.exe$/i.test(exe || '') ? 'Microsoft' :
        /chrome\.exe$/i.test(exe || '') ? 'Google' : /brave\.exe$/i.test(exe || '') ? 'BraveSoftware' : null;
    if (!browser) return [];
    const browserLabel = { Microsoft: 'Edge', Google: 'Chrome', BraveSoftware: 'Brave' }[browser];
    for (const root of roots) {
        const parts = root.split(/[\\/]/);
        if (!parts.includes(browser)) continue;
        try {
            const state = JSON.parse(readFileSync(join(root, 'Local State'), 'utf8'));
            const lastUsed = state?.profile?.last_used || 'Default';
            const infoCache = state?.profile?.info_cache && typeof state.profile.info_cache === 'object'
                ? state.profile.info_cache
                : {};
            const names = new Set();
            for (const key of Object.keys(infoCache)) {
                if (/^(?:Default|Profile \d+)$/.test(key) && existsSync(join(root, key))) {
                    names.add(key);
                }
            }
            if (/^(?:Default|Profile \d+)$/.test(lastUsed) && existsSync(join(root, lastUsed))) {
                names.add(lastUsed);
            }
            if (names.size === 0 && existsSync(join(root, 'Default'))) {
                names.add('Default');
            }
            const sorted = [...names].sort((a, b) => {
                if (a === 'Default') return -1;
                if (b === 'Default') return 1;
                const na = Number(a.replace(/^Profile /, '')) || 0;
                const nb = Number(b.replace(/^Profile /, '')) || 0;
                return na - nb || a.localeCompare(b);
            });
            if (sorted.length > 0) {
                return sorted.map((name) => {
                    const meta = infoCache[name] || {};
                    const displayName = String(meta.name || meta.shortcut_name || '').trim();
                    const label = displayName && displayName.toLowerCase() !== name.toLowerCase()
                        ? `${browserLabel} · ${displayName} (${name})`
                        : `${browserLabel} · ${name}`;
                    return {
                        root,
                        name,
                        label,
                        levelDb: join(root, name, 'Local Storage', 'leveldb'),
                        isLastUsed: name === lastUsed,
                    };
                });
            }
        } catch {
            // tenta o próximo diretório do mesmo navegador
        }
    }
    return [];
}

export function findExistingBrowserProfile(exe, roots, preferredName = '') {
    const profiles = listExistingBrowserProfiles(exe, roots);
    if (profiles.length === 0) return null;
    const wanted = String(preferredName || '').trim();
    const matched = wanted
        ? profiles.find((p) => p.name === wanted)
        : (profiles.find((p) => p.isLastUsed) || profiles[0]);
    if (!matched) return null;
    return { root: matched.root, name: matched.name, levelDb: matched.levelDb };
}

export function parseImportedSessionInput(input) {
    let obj = null;
    let rawText = '';
    if (input && typeof input === 'object' && !Array.isArray(input)) {
        if (typeof input.raw === 'string' && input.raw.trim()) {
            rawText = input.raw.trim();
        } else if (typeof input.session === 'string' && input.session.trim()) {
            rawText = input.session.trim();
        } else if (input.session && typeof input.session === 'object') {
            obj = input.session;
        } else if (input.token) {
            obj = input;
        }
    } else if (typeof input === 'string') {
        rawText = input.trim();
    }

    if (!obj && rawText) {
        let candidate = rawText;
        if ((candidate.startsWith("'") && candidate.endsWith("'")) ||
            (candidate.startsWith('`') && candidate.endsWith('`'))) {
            candidate = candidate.slice(1, -1).trim();
        }
        try {
            let parsed = JSON.parse(candidate);
            if (typeof parsed === 'string') {
                parsed = JSON.parse(parsed);
            }
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                obj = parsed;
            }
        } catch {
            const payloadOnly = decodeJwtPayload(candidate);
            if (payloadOnly) {
                obj = { token: candidate, nick: payloadOnly.nick || '' };
            }
        }
    }

    if (!obj || typeof obj.token !== 'string' || !obj.token.trim()) {
        throw new Error('Cole o JSON da sessão (botão "Copiar Sessão") contendo nick e token.');
    }

    const token = obj.token.trim();
    const payload = decodeJwtPayload(token);
    if (!payload) {
        throw new Error('Token de sessão inválido.');
    }
    if (payload.exp && Number(payload.exp) <= Date.now() + 60_000) {
        throw new Error('Esta sessão já expirou. Faça login novamente no PokeIdle e copie uma sessão nova.');
    }
    const nick = String(obj.nick || payload.nick || '').trim();
    if (!nick) {
        throw new Error('A sessão importada não contém o nick do treinador.');
    }
    return {
        provider: 'pokeidle',
        nick,
        token,
        provedor: obj.provedor || payload.provedor || null,
        dispositivo: typeof obj.dispositivo === 'string' && obj.dispositivo.trim() ? obj.dispositivo.trim() : null,
    };
}

function normalizeUrlCookie(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (!clean.includes('%')) return clean;
    try {
        return decodeURIComponent(clean);
    } catch {
        return clean;
    }
}

function cleanLiveTokenValue(raw, prefixRe) {
    let val = String(raw || '').trim().replace(/^["']|["']$/g, '').trim();
    if (prefixRe) val = val.replace(prefixRe, '').trim().replace(/^["']|["']$/g, '').trim();
    return val.replace(/;+$/, '').trim();
}

/**
 * Extrai tokens de Twitch (auth-token, unique_id) e Kick (session_token) a partir de
 * campos separados ou de qualquer formato colado do navegador (Cookie-Editor JSON,
 * Copy as cURL/fetch, document.cookie, cabecalho Cookie, tabela do DevTools ou token cru).
 * @param {object} [input] Objeto contendo `raw`, `twitchToken`, `twitchDeviceId`, `kickToken`.
 * @returns {{ twitchToken: string, twitchDeviceId: string, kickToken: string }} Tokens normalizados.
 */
export function parseLiveTokensInput(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    let twitchToken = cleanLiveTokenValue(src.twitchToken, /^(?:auth-token|liveTwitchToken)\s*[:=]\s*/i);
    let twitchDeviceId = cleanLiveTokenValue(src.twitchDeviceId, /^(?:unique_id|liveTwitchDeviceId)\s*[:=]\s*/i);
    let kickToken = normalizeUrlCookie(cleanLiveTokenValue(src.kickToken, /^(?:session_token|liveKickToken)\s*[:=]\s*/i));

    const raw = String(src.raw || '').trim();
    if (raw) {
        const assignIfEmpty = (tw, twDev, kk) => {
            if (!twitchToken && tw) twitchToken = cleanLiveTokenValue(tw);
            if (!twitchDeviceId && twDev) twitchDeviceId = cleanLiveTokenValue(twDev);
            if (!kickToken && kk) kickToken = normalizeUrlCookie(cleanLiveTokenValue(kk));
        };

        let parsedJson = null;
        if (raw.startsWith('[') || raw.startsWith('{')) {
            try {
                parsedJson = JSON.parse(raw);
            } catch {
                parsedJson = null;
            }
        }

        if (Array.isArray(parsedJson)) {
            let tw = '';
            let twDev = '';
            let kk = '';
            for (const c of parsedJson) {
                if (!c || typeof c !== 'object') continue;
                const name = String(c.name || '').trim();
                const val = String(c.value || '').trim();
                const dom = String(c.domain || '').toLowerCase();
                if (!val) continue;
                if (name === 'auth-token' && (!dom || dom.includes('twitch'))) tw = val;
                else if (name === 'unique_id' && (!dom || dom.includes('twitch'))) twDev = val;
                else if (name === 'session_token' && (!dom || dom.includes('kick'))) kk = val;
            }
            assignIfEmpty(tw, twDev, kk);
        } else if (parsedJson && typeof parsedJson === 'object') {
            assignIfEmpty(
                parsedJson.twitchToken || parsedJson['auth-token'] || parsedJson.authToken || parsedJson.liveTwitchToken || '',
                parsedJson.twitchDeviceId || parsedJson.unique_id || parsedJson.liveTwitchDeviceId || '',
                parsedJson.kickToken || parsedJson.session_token || parsedJson.liveKickToken || ''
            );
        }

        if (!twitchToken || !twitchDeviceId || !kickToken) {
            const twMatch = raw.match(/(?:^|[\s;'"])auth-token\s*=\s*([^;\s'"]+)/i);
            const twDevMatch = raw.match(/(?:^|[\s;'"])unique_id\s*=\s*([^;\s'"]+)/i);
            const kkMatch = raw.match(/(?:^|[\s;'"])session_token\s*=\s*([^;\s'"]+)/i);
            assignIfEmpty(twMatch?.[1], twDevMatch?.[1], kkMatch?.[1]);
        }

        if (!twitchToken || !twitchDeviceId || !kickToken) {
            const tsvTw = raw.match(/(?:^|\n)\s*auth-token\t+([^\t\r\n]+)/i);
            const tsvTwDev = raw.match(/(?:^|\n)\s*unique_id\t+([^\t\r\n]+)/i);
            const tsvKk = raw.match(/(?:^|\n)\s*session_token\t+([^\t\r\n]+)/i);
            assignIfEmpty(tsvTw?.[1], tsvTwDev?.[1], tsvKk?.[1]);
        }

        if (!twitchToken && !kickToken) {
            const bare = cleanLiveTokenValue(raw);
            if (/^\d+(?:\||%7[cC])[A-Za-z0-9._-]{16,}$/.test(bare)) {
                kickToken = normalizeUrlCookie(bare);
            } else if (/^[A-Za-z0-9_-]{20,64}$/.test(bare)) {
                twitchToken = bare;
            }
        }
    }

    return { twitchToken, twitchDeviceId, kickToken };
}

async function connectCdpClient(wsUrl, timeoutMs = 12_000) {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const eventListeners = new Set();

    await new Promise((res, rej) => {
        let settled = false;
        const finishErr = (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
                ws.close();
            } catch {
                // ignora falha ao fechar handshake
            }
            rej(err);
        };
        const timer = setTimeout(() => finishErr(new Error('Timeout na conexao CDP')), timeoutMs);
        ws.addEventListener('open', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            res();
        });
        ws.addEventListener('error', (err) => {
            finishErr(new Error(err?.message || 'Erro WebSocket CDP'));
        });
        ws.addEventListener('close', () => {
            finishErr(new Error('Conexao WebSocket CDP encerrada'));
        });
    });

    ws.addEventListener('message', (ev) => {
        let msg;
        try {
            msg = JSON.parse(String(ev.data));
        } catch {
            return;
        }
        if (msg?.id && pending.has(msg.id)) {
            const { resolveCmd, rejectCmd } = pending.get(msg.id);
            pending.delete(msg.id);
            try {
                if (msg.error) {
                    rejectCmd(new Error(msg.error.message || 'Erro CDP'));
                } else {
                    resolveCmd(msg.result || {});
                }
            } catch {
                // ignora erro ao resolver/rejeitar comando CDP
            }
        } else if (msg?.method) {
            for (const fn of eventListeners) {
                try {
                    fn(msg);
                } catch {
                    // ignora erro em listener de evento CDP
                }
            }
        }
    });

    const rejectAllPending = (reason) => {
        for (const [, p] of pending) {
            p.rejectCmd(new Error(reason));
        }
        pending.clear();
    };

    ws.addEventListener('close', () => {
        rejectAllPending('CDP encerrado');
    });

    const send = (method, params = {}, sessionId = undefined) => new Promise((resolveCmd, rejectCmd) => {
        if (ws.readyState !== 1) {
            rejectCmd(new Error('CDP fechado'));
            return;
        }
        const id = nextId++;
        const cmdTimer = setTimeout(() => {
            if (pending.has(id)) {
                pending.delete(id);
                rejectCmd(new Error(`Timeout no comando CDP: ${method}`));
            }
        }, 8_000);
        const payload = { id, method, params };
        if (sessionId) payload.sessionId = sessionId;
        pending.set(id, {
            resolveCmd: (val) => {
                clearTimeout(cmdTimer);
                resolveCmd(val);
            },
            rejectCmd: (err) => {
                clearTimeout(cmdTimer);
                rejectCmd(err);
            },
        });
        try {
            ws.send(JSON.stringify(payload));
        } catch (err) {
            const p = pending.get(id);
            if (p) {
                pending.delete(id);
                p.rejectCmd(err);
            }
        }
    });

    const onEvent = (fn) => {
        eventListeners.add(fn);
        return () => eventListeners.delete(fn);
    };

    const close = () => {
        eventListeners.clear();
        rejectAllPending('CDP encerrado');
        try {
            ws.close();
        } catch {
            // ja fechado
        }
    };

    return { ws, send, onEvent, close };
}

async function connectActiveBrowserCdp(options = {}) {
    const owned = getOwnedBrowser(options.profileDir);
    if (owned) {
        return {
            cdp: owned.hub.handle(),
            userDataDir: resolve(options.profileDir),
            isSharedBrowser: true,
            viaPipe: true,
        };
    }
    let candidateRoots;
    // Sob `node --test`, quem não isolou os perfis (profileDir ou onlyExtraUserDataDirs) não pode varrer o
    // Chrome pessoal: conectar nele faz o navegador abrir o aviso "Permitir a depuração remota?" a cada rodada.
    if (process.env.NODE_TEST_CONTEXT && !options.profileDir && !options.onlyExtraUserDataDirs) {
        return null;
    }
    if (options.profileDir) {
        candidateRoots = [resolve(options.profileDir)];
    } else if (options.executablePath && !options.extraUserDataDirs && !options.onlyExtraUserDataDirs) {
        return null;
    } else {
        candidateRoots = discoverBrowserUserDataDirs(options);
    }

    const candidates = [];
    for (const userDataDir of candidateRoots) {
        const portFile = join(userDataDir, 'DevToolsActivePort');
        if (!existsSync(portFile)) continue;
        try {
            const st = statSync(portFile);
            const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
            const port = Number(lines[0]);
            const wsPath = String(lines[1] || '').trim();
            if (port > 0 && wsPath.startsWith('/devtools/')) {
                candidates.push({
                    userDataDir,
                    port,
                    wsPath,
                    mtimeMs: Number(st.mtimeMs || 0),
                });
            }
        } catch {
            // ignora DevToolsActivePort ilegivel
        }
    }

    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

    const connectTimeoutMs = options.connectTimeoutMs ?? 12_000;
    for (const item of candidates) {
        try {
            const cdp = await connectCdpClient(`ws://127.0.0.1:${item.port}${item.wsPath}`, connectTimeoutMs);
            return {
                cdp,
                userDataDir: item.userDataDir,
                port: item.port,
                wsPath: item.wsPath,
                isSharedBrowser: true,
            };
        } catch {
            // porta obsoleta ou instancia encerrada; tenta proximo perfil
        }
    }
    return null;
}

function isGameTab(target) {
    return target?.type === 'page' && /^https:\/\/pokeidle\.io\/app(?:[/?#]|$)/i.test(target.url || '');
}

async function extractCredentialsViaCdp(cdp, provider, { collectAllCookies = false, userDataDir = null } = {}) {
    if (provider === 'twitch' || provider === 'kick' || collectAllCookies) {
        const cookieRes = await cdp.send('Storage.getCookies').catch(() => null);
        const cookies = Array.isArray(cookieRes?.cookies) ? cookieRes.cookies : [];

        if (collectAllCookies) {
            const twAuth = cookies.find((c) => c.domain?.includes('twitch.tv') && c.name === 'auth-token' && c.value)?.value || '';
            const twUnique = cookies.find((c) => c.domain?.includes('twitch.tv') && c.name === 'unique_id' && c.value)?.value || '';
            const kkTok = normalizeUrlCookie(cookies.find((c) => c.domain?.includes('kick.com') && c.name === 'session_token' && c.value)?.value || '');
            return {
                provider: 'all',
                twitchToken: String(twAuth).trim(),
                twitchDeviceId: String(twUnique).trim(),
                kickToken: kkTok,
            };
        }

        if (provider === 'twitch') {
            const auth = cookies.find((c) => c.domain?.includes('twitch.tv') && c.name === 'auth-token' && c.value);
            if (auth?.value) {
                const unique = cookies.find((c) => c.domain?.includes('twitch.tv') && c.name === 'unique_id' && c.value);
                return {
                    provider: 'twitch',
                    twitchToken: String(auth.value).trim(),
                    twitchDeviceId: unique?.value ? String(unique.value).trim() : '',
                };
            }
            return null;
        }

        if (provider === 'kick') {
            const sess = cookies.find((c) => c.domain?.includes('kick.com') && c.name === 'session_token' && c.value);
            if (sess?.value) {
                return {
                    provider: 'kick',
                    kickToken: normalizeUrlCookie(sess.value),
                };
            }
            return null;
        }
    }

    if (provider === 'pokeidle') {
        const targetsRes = await cdp.send('Target.getTargets').catch(() => null);
        const pokeTargets = (targetsRes?.targetInfos || []).filter(isGameTab);

        for (const pageTarget of pokeTargets) {
            if (!pageTarget?.targetId) continue;
            const attached = await cdp.send('Target.attachToTarget', {
                targetId: pageTarget.targetId,
                flatten: true,
            }).catch(() => null);
            if (!attached?.sessionId) continue;

            try {
                const evalRes = await cdp.send('Runtime.evaluate', {
                    expression: "JSON.stringify({ sessao: localStorage.getItem('sessao'), dispositivo: localStorage.getItem('id-dispositivo') })",
                    returnByValue: true,
                }, attached.sessionId).catch(() => null);
                const rawVal = evalRes?.result?.value;
                if (typeof rawVal === 'string') {
                    const box = JSON.parse(rawVal);
                    const sessao = box?.sessao ? JSON.parse(box.sessao) : null;
                    const payload = sessao?.token ? decodeJwtPayload(sessao.token) : null;
                    const tokenValid = payload && (!payload.exp || Number(payload.exp) > Date.now() + 60_000);
                    if (sessao?.nick && sessao?.token && tokenValid) {
                        return {
                            provider: 'pokeidle',
                            nick: sessao.nick,
                            token: sessao.token,
                            provedor: sessao.provedor || payload.provedor || null,
                            dispositivo: box.dispositivo || null,
                        };
                    }
                }
            } catch {
                // login ainda em andamento
            } finally {
                await cdp.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
            }
        }

        if (userDataDir) {
            const extracted = extractSessionFromLevelDbDir(join(userDataDir, 'Default', 'Local Storage', 'leveldb'));
            const tokenValid = extracted?.payload && (!extracted.payload.exp || Number(extracted.payload.exp) > Date.now() + 60_000);
            if (extracted?.token && extracted?.nick && tokenValid) {
                return {
                    provider: 'pokeidle',
                    nick: extracted.nick,
                    token: extracted.token,
                    provedor: extracted.provedor || null,
                    dispositivo: extracted.dispositivo || null,
                };
            }
        }
    }

    return null;
}

/**
 * Conecta no navegador ativo (Chrome/Edge/Brave via DevToolsActivePort) ou abre perfil isolado fallback
 * para capturar cookies/localStorage de Twitch, Kick ou PokeIdle.
 * @param {'twitch'|'kick'|'pokeidle'} provider Servico alvo de autenticacao.
 * @param {object} [options] Opcoes de perfil, headless, signal, timeoutMs e descoberta CDP.
 * @returns {Promise<object|null>} Credenciais capturadas do provedor.
 */
export async function openInteractiveLogin(provider, options = {}) {
    const targetUrl = provider === 'pokeidle' && options.useReferral === true ? POKEIDLE_REFERRAL_URL : LOGIN_URLS[provider];
    if (!targetUrl) throw new Error(`Provedor de login desconhecido: ${provider}`);

    const headless = Boolean(options.headless);
    const accepts = (result) => result && (!options.previousNick ||
        result.nick?.toLowerCase() !== options.previousNick.toLowerCase()) &&
        (!options.previousToken || (result.twitchToken || result.kickToken) !== options.previousToken);
    const pollIntervalMs = Math.max(50, Number(options.pollIntervalMs ?? 900));
    const active = options.forceIsolatedProfile ? null : await connectActiveBrowserCdp(options);

    if (active) {
        let createdTargetId = null;
        let cdpDisconnected = false;
        let captured = false;

        active.cdp.ws.addEventListener?.('close', () => {
            cdpDisconnected = true;
        });

        const cleanupActiveTab = async () => {
            if (createdTargetId && !cdpDisconnected) {
                const tid = createdTargetId;
                createdTargetId = null;
                await active.cdp.send('Target.closeTarget', { targetId: tid }).catch(() => {});
            }
            active.cdp.close();
        };

        const onAbortActive = () => {
            cleanupActiveTab().catch(() => {});
        };
        options.signal?.addEventListener('abort', onAbortActive, { once: true });

        try {
            const immediate = await extractCredentialsViaCdp(active.cdp, provider, {
                collectAllCookies: options.collectAllCookies,
                userDataDir: active.userDataDir,
            });

            if (immediate && !options.interactive) {
                if (options.collectAllCookies && !immediate.twitchToken && !immediate.kickToken && headless) {
                    return immediate;
                }
                if (!options.collectAllCookies || immediate.twitchToken || immediate.kickToken) {
                    return { ...immediate, fromActiveBrowser: true };
                }
            }

            if (headless) {
                return options.collectAllCookies
                    ? { provider: 'all', twitchToken: '', twitchDeviceId: '', kickToken: '' }
                    : null;
            }

            const created = await active.cdp.send('Target.createTarget', {
                url: targetUrl,
                ...(options.interactive ? { newWindow: true } : {}),
            });
            createdTargetId = created?.targetId || null;

            const timeoutMs = options.timeoutMs ?? 300_000;
            const deadline = Date.now() + timeoutMs;

            while (Date.now() < deadline && !cdpDisconnected && !options.signal?.aborted) {
                await new Promise((r) => setTimeout(r, pollIntervalMs));
                if (cdpDisconnected || options.signal?.aborted) break;

                const polled = await extractCredentialsViaCdp(active.cdp, provider, {
                    collectAllCookies: options.collectAllCookies,
                    userDataDir: options.interactive ? null : active.userDataDir,
                });
                if (accepts(polled) && (!options.collectAllCookies || polled.twitchToken || polled.kickToken)) {
                    captured = true;
                    return { ...polled, fromActiveBrowser: true };
                }

                if (createdTargetId) {
                    const targetsRes = await active.cdp.send('Target.getTargets').catch(() => null);
                    if (
                        Array.isArray(targetsRes?.targetInfos) &&
                        !targetsRes.targetInfos.some((t) => t.targetId === createdTargetId)
                    ) {
                        createdTargetId = null;
                        throw new Error(`Aba de login (${provider}) foi fechada antes de concluir.`);
                    }
                }
            }

            if (options.signal?.aborted) {
                throw new Error('Login cancelado.');
            }
            if (cdpDisconnected) {
                throw new Error(`Navegador ativo foi fechado durante o login (${provider}).`);
            }
            throw new Error(`Tempo limite esgotado aguardando login (${provider}).`);
        } finally {
            options.signal?.removeEventListener('abort', onAbortActive);
            if (!captured && !options.signal?.aborted) {
                createdTargetId = null;
            }
            await cleanupActiveTab();
        }
    }

    const exe = options.executablePath || findChromiumExecutable();
    if (!exe || !existsSync(exe)) {
        throw new Error('Não achei o Chrome nem o Edge para abrir o login.');
    }

    const cwd = options.cwd || process.cwd();
    const profileDir = options.profileDir || resolve(cwd, DEFAULT_BROWSER_PROFILE_DIR);
    mkdirSync(profileDir, { recursive: true });
    trimChromeProfileCaches(profileDir);

    const timeoutMs = options.timeoutMs ?? (headless ? 10_000 : 300_000);
    const args = [
        `--user-data-dir=${profileDir}`,
        ...CHROME_CACHE_ARGS,
        '--no-first-run',
        '--no-default-browser-check',
        ...(headless ? ['--headless=new', 'about:blank'] : ['--new-window', targetUrl]),
    ];

    // Depuração por canal privado (pipe): sem porta TCP nem DevToolsActivePort para outro programa achar.
    let child;
    let hub;
    let exited = false;
    let launchError = null;
    try {
        ({ child, hub } = await spawnBrowserWithPipe(exe, args));
    } catch (err) {
        throw new Error(`Falha ao abrir o navegador: ${err.message}`);
    }
    child.once('exit', () => { exited = true; });
    child.once('error', (err) => { launchError = err; exited = true; });
    if (child.exitCode !== null) exited = true;

    let cdp = null;
    const closeAll = async () => {
        if (cdp) {
            try {
                await Promise.race([
                    cdp.send('Browser.close'),
                    new Promise((r) => setTimeout(r, 400)),
                ]);
            } catch {
                // ignora se janela ja fechou
            }
            cdp.close();
            cdp = null;
        }
        if (!exited) {
            try {
                child.kill();
            } catch {
                // ja finalizado
            }
        }
    };

    const onAbort = () => { closeAll(); };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
        const connectDeadline = Date.now() + (options.connectTimeoutMs ?? 12_000);
        let ready = false;
        const probe = hub.handle();
        while (Date.now() < connectDeadline && !exited && !hub.isClosed() && !options.signal?.aborted) {
            try {
                await probe.send('Browser.getVersion');
                ready = true;
                break;
            } catch {
                await new Promise((r) => setTimeout(r, 150));
            }
        }
        probe.close();

        if (!ready) {
            if (launchError) throw new Error(`Falha ao abrir o navegador: ${launchError.message}`);
            throw new Error('Janela de login fechada ou perfil ocupado. Feche as janelas abertas deste perfil e tente novamente.');
        }

        cdp = hub.handle();
        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline && !exited && !options.signal?.aborted) {
            const extracted = await extractCredentialsViaCdp(cdp, provider, {
                collectAllCookies: options.collectAllCookies,
                userDataDir: options.interactive ? null : profileDir,
            });
            if (accepts(extracted)) {
                return extracted;
            }
            await new Promise((r) => setTimeout(r, pollIntervalMs));
        }

        if (options.signal?.aborted) {
            throw new Error('Login cancelado.');
        }
        if (exited) {
            throw new Error(`Janela de login (${provider}) foi fechada antes de concluir.`);
        }
        throw new Error(`Tempo limite esgotado aguardando login (${provider}).`);
    } finally {
        options.signal?.removeEventListener('abort', onAbort);
        await closeAll();
    }
}

/**
 * Le cookies Twitch/Kick do navegador ativo (CDP) ou do perfil embutido fallback sem abrir janela.
 * @param {object} [options] Diretorio de perfil, cwd e opcoes de descoberta.
 * @returns {Promise<{ twitchToken: string, twitchDeviceId: string, kickToken: string, fromActiveBrowser?: boolean }|null>} Tokens encontrados ou null.
 */
export async function trySilentProfileCookieSync(options = {}) {
    const active = options.forceIsolatedProfile ? null : await connectActiveBrowserCdp(options);
    if (active) {
        try {
            const res = await extractCredentialsViaCdp(active.cdp, 'twitch', {
                collectAllCookies: true,
                userDataDir: active.userDataDir,
            });
            if (res && (res.twitchToken || res.kickToken)) {
                return { ...res, fromActiveBrowser: true };
            }
        } catch {
            // falha silenciosa no navegador ativo tenta fallback isolado
        } finally {
            active.cdp.close();
        }
        return null;
    }

    const cwd = options.cwd || process.cwd();
    const profileDir = options.profileDir || resolve(cwd, DEFAULT_BROWSER_PROFILE_DIR);
    if (!existsSync(profileDir)) return null;
    try {
        const res = await openInteractiveLogin('twitch', {
            ...options,
            profileDir,
            forceIsolatedProfile: true,
            headless: true,
            collectAllCookies: true,
            timeoutMs: 8_000,
        });
        if (res && (res.twitchToken || res.kickToken)) {
            return res;
        }
        return null;
    } catch {
        return null;
    }
}

const BROWSER_BRIDGE_HOOK_SCRIPT = `(() => {
    if (!window.__pbBridgeTap) {
        window.__pbBridgeTap = true;
        const origSend = WebSocket.prototype.send;
        const capture = (sock) => {
            try {
                if (sock && /pokeidle\\.io/i.test(String(sock.url || ''))) {
                    window.__pbGameWs = sock;
                }
            } catch {}
        };
        WebSocket.prototype.send = function(data) {
            capture(this);
            return origSend.apply(this, arguments);
        };
        const NativeWS = window.WebSocket;
        if (typeof NativeWS === 'function') {
            try {
                window.WebSocket = new Proxy(NativeWS, {
                    construct(target, args, newTarget) {
                        const ws = Reflect.construct(target, args, newTarget);
                        capture(ws);
                        return ws;
                    }
                });
            } catch {}
        }
    }
    return {
        hooked: true,
        hasWs: Boolean(window.__pbGameWs && window.__pbGameWs.readyState === 1),
    };
})()`;

function buildSessionSeedScript(seedSession) {
    if (!seedSession?.token || !seedSession?.nick) return null;
    const sessaoJson = JSON.stringify({
        nick: seedSession.nick,
        token: seedSession.token,
        provedor: seedSession.provedor || 'google',
    });
    const dispositivo = seedSession.dispositivo || '';
    return `(() => {
        try {
            if (!/pokeidle\\.io/i.test(location.hostname || '')) return { seeded: false };
            const cur = localStorage.getItem('sessao');
            let curTok = '';
            try { curTok = cur ? JSON.parse(cur).token || '' : ''; } catch {}
            const dev = ${JSON.stringify(dispositivo)};
            if (dev && !localStorage.getItem('id-dispositivo')) {
                localStorage.setItem('id-dispositivo', dev);
            }
            if (curTok !== ${JSON.stringify(seedSession.token)}) {
                localStorage.setItem('sessao', ${JSON.stringify(sessaoJson)});
                return { seeded: true };
            }
            return { seeded: false };
        } catch {
            return { seeded: false };
        }
    })()`;
}

/**
 * Conecta via CDP a aba ativa do PokeIdle no navegador (incluindo tela vinculada do app)
 * para receber frames WebSocket em tempo real e enviar acoes do bot pela mesma sessao sem 4001.
 * @param {object} [options] Opcoes CDP, profileDir, seedSession, callbacks onFrame/onDetach e timeouts.
 * @returns {Promise<{ send: (frame: object) => boolean, isReady: () => boolean, close: () => void, targetId: string }>} Ponte ativa.
 */
export async function createCdpBrowserBridge(options = {}) {
    const waitMs = Math.max(500, Number(options.waitForTargetMs ?? 12_000));
    const connectDeadline = Date.now() + waitMs;
    let active = null;
    while (Date.now() < connectDeadline && !options.signal?.aborted) {
        active = await connectActiveBrowserCdp({
            ...options,
            connectTimeoutMs: Math.min(4000, Number(options.connectTimeoutMs ?? 4000)),
        });
        if (active || !options.profileDir) break;
        await new Promise((r) => setTimeout(r, 250));
    }
    if (!active) {
        throw new Error('Não achei a janela do jogo aberta por este app');
    }

    const { cdp } = active;
    const preferNewTarget = Boolean(options.preferNewTarget);
    const autoReloadIfMissedWs = options.autoReloadIfMissedWs !== false;
    const seedScript = buildSessionSeedScript(options.seedSession);
    const onFrame = typeof options.onFrame === 'function' ? options.onFrame : () => {};
    const onDetach = typeof options.onDetach === 'function' ? options.onDetach : () => {};

    let closed = false;
    let sessionId = null;
    let targetId = null;
    let unsubEvent = null;
    const pokeidleRequestIds = new Set();
    let gameSocketOpen = true;
    let gameSocketNews = 0; // resposta de um envio antigo não vale por cima de notícia mais nova
    const noteGameSocket = (open) => {
        gameSocketOpen = open;
        gameSocketNews += 1;
    };

    const cleanup = (notifyDetach = false) => {
        if (closed) return;
        closed = true;
        if (unsubEvent) {
            try { unsubEvent(); } catch { /* ignore */ }
            unsubEvent = null;
        }
        if (sessionId) {
            const sid = sessionId;
            sessionId = null;
            cdp.send('Target.detachFromTarget', { sessionId: sid }).catch(() => {});
        }
        cdp.close();
        if (notifyDetach) onDetach();
    };

    const onAbort = () => cleanup(false);
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
        if (options.openWindow) {
            const created = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
            targetId = created?.targetId;
            if (!targetId) throw new Error('O navegador não abriu a janela do jogo.');
        }
        const initialTargetsRes = await cdp.send('Target.getTargets').catch(() => null);
        const initialIds = new Set(
            (initialTargetsRes?.targetInfos || [])
                .filter(isGameTab)
                .map((t) => t.targetId)
        );

        const deadline = Date.now() + waitMs;
        let chosen = null;
        const preferNewDeadline = Date.now() + Math.min(waitMs, 4500);

        while (!targetId && Date.now() < deadline && !closed && !options.signal?.aborted) {
            const res = await cdp.send('Target.getTargets').catch(() => null);
            const matches = (res?.targetInfos || []).filter(
                (t) => isGameTab(t) && (!options.targetId || t.targetId === options.targetId)
            );
            const fresh = matches.find((t) => !initialIds.has(t.targetId));
            if (fresh) {
                chosen = fresh;
                break;
            }
            if (matches.length > 0 && (!preferNewTarget || Date.now() >= preferNewDeadline)) {
                chosen = matches[matches.length - 1];
                break;
            }
            await new Promise((r) => setTimeout(r, 200));
        }

        targetId ||= chosen?.targetId;
        if (!targetId) {
            throw new Error('Não achei a aba do PokeIdle na janela do jogo.');
        }

        await cdp.send('Target.setDiscoverTargets', { discover: true }).catch(() => {});
        const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        sessionId = attached?.sessionId || null;
        if (!sessionId) {
            throw new Error('Falha ao acoplar CDP na aba do PokeIdle.');
        }

        unsubEvent = cdp.onEvent((msg) => {
            if (closed) return;
            if (msg.method === 'Target.targetDestroyed' && msg.params?.targetId === targetId) {
                cleanup(true);
                return;
            }
            if (msg.method === 'Inspector.detached' && msg.sessionId === sessionId) {
                cleanup(true);
                return;
            }
            if (msg.sessionId !== sessionId) return;

            if (msg.method === 'Network.webSocketCreated') {
                if (/pokeidle\.io/i.test(String(msg.params?.url || ''))) {
                    pokeidleRequestIds.add(msg.params.requestId);
                    noteGameSocket(true);
                    if (pokeidleRequestIds.size > 5000) {
                        const oldest = pokeidleRequestIds.values().next().value;
                        if (oldest !== undefined) pokeidleRequestIds.delete(oldest);
                    }
                }
                return;
            }
            if (msg.method === 'Network.webSocketClosed') {
                if (msg.params?.requestId && pokeidleRequestIds.delete(msg.params.requestId) && pokeidleRequestIds.size === 0) {
                    noteGameSocket(false);
                }
                return;
            }
            if (msg.method === 'Network.webSocketFrameReceived') {
                const payload = msg.params?.response?.payloadData;
                if (typeof payload !== 'string' || !payload.startsWith('{')) return;
                const reqId = msg.params?.requestId;
                if (pokeidleRequestIds.size === 0 || pokeidleRequestIds.has(reqId)) {
                    if (payload.includes('"t":')) {
                        noteGameSocket(true);
                        onFrame(payload);
                    }
                }
            }
        });

        cdp.ws.addEventListener?.('close', () => cleanup(true));

        await cdp.send('Network.enable', {}, sessionId);
        await cdp.send('Page.enable', {}, sessionId).catch(() => {});
        await cdp.send('Runtime.enable', {}, sessionId).catch(() => {});
        if (seedScript) {
            await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: seedScript }, sessionId).catch(() => {});
        }
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: BROWSER_BRIDGE_HOOK_SCRIPT }, sessionId).catch(() => {});

        let seededNow = false;
        if (seedScript) {
            const seedRes = await cdp.send('Runtime.evaluate', {
                expression: seedScript,
                returnByValue: true,
            }, sessionId).catch(() => null);
            seededNow = Boolean(seedRes?.result?.value?.seeded);
        }

        const evalInit = await cdp.send('Runtime.evaluate', {
            expression: BROWSER_BRIDGE_HOOK_SCRIPT,
            returnByValue: true,
        }, sessionId).catch(() => null);

        let hasWs = Boolean(evalInit?.result?.value?.hasWs);
        if (options.openWindow) {
            const navigation = await cdp.send('Page.navigate', { url: LOGIN_URLS.pokeidle }, sessionId);
            if (navigation?.errorText) throw new Error(navigation.errorText);
        } else if (seededNow && !closed && !options.signal?.aborted) {
            await cdp.send('Page.reload', {}, sessionId).catch(() => {});
        } else if (!hasWs && autoReloadIfMissedWs) {
            for (let i = 0; i < 6 && !hasWs && !closed && !options.signal?.aborted; i++) {
                await new Promise((r) => setTimeout(r, 250));
                const check = await cdp.send('Runtime.evaluate', {
                    expression: 'Boolean(window.__pbGameWs && window.__pbGameWs.readyState === 1)',
                    returnByValue: true,
                }, sessionId).catch(() => null);
                hasWs = Boolean(check?.result?.value);
            }
            if (!hasWs && !closed && !options.signal?.aborted) {
                await cdp.send('Page.reload', {}, sessionId).catch(() => {});
            }
        }

        // O envio pela página só responde depois. Enquanto a última notícia for "conexão do jogo fechada",
        // nada conta como enviado; a página volta a valer quando o jogo abre outra conexão ou manda dados.
        const sendGameFrame = (frame) => {
            if (closed || !sessionId || !frame || !gameSocketOpen) return false;
            const rawJson = JSON.stringify(frame);
            const expr = `(() => { const ws = window.__pbGameWs; if (!ws || ws.readyState !== 1) return false; ws.send(${JSON.stringify(rawJson)}); return true; })()`;
            const news = gameSocketNews;
            cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true }, sessionId).then(
                (res) => { if (res?.result?.value === false && news === gameSocketNews) noteGameSocket(false); },
                () => {},
            );
            return true;
        };

        return {
            targetId,
            isReady: () => !closed && Boolean(sessionId),
            send: sendGameFrame,
            async readHuntGuide(metric) {
                if (closed || !sessionId) return null;
                const result = await cdp.send('Runtime.evaluate', {
                    expression: `(${readHuntGuideInPage.toString()})(${JSON.stringify(metric)})`,
                    awaitPromise: true,
                    returnByValue: true,
                }, sessionId);
                return result?.result?.value ?? null;
            },
            close: () => {
                options.signal?.removeEventListener('abort', onAbort);
                cleanup(false);
            },
        };
    } catch (err) {
        options.signal?.removeEventListener('abort', onAbort);
        cleanup(false);
        throw err;
    }
}

/**
 * Cria ponte compartilhada entre o loop WebSocket headless e o modulo liveRewards (Twitch & Kick).
 * @param {object} params Getters de configuracao, logger e runners injetaveis.
 * @returns {object} Ponte com ingestWsMessage, runOnce, startTimer, stopTimer, setPaused, getLivesSnapshot e dispose.
 */
export function createLiveRewardsBridge({
    getConfig,
    onLog,
    liveRunner = runLiveCycle,
    liveDisposer = liveRewards.dispose,
    intervalMs = LIVE_CYCLE_INTERVAL_MS,
    incomeFile = null,
} = {}) {
    const income = createLiveIncome({ filePath: incomeFile });
    const readForecast = createForecastReader(income);
    const incomeTokens = {};
    let liveTimer = null;
    let liveStartDelayTimer = null;
    let runInFlight = null;
    let nextCycleAt = null;
    let warnedNoToken = false;

    const liveState = {
        running: true,
        paused: false,
        liveGameData: { twitch: null, kick: null, skew: 0 },
        liveStatus: { twitch: {}, kick: {} },
        liveKickFollowing: {},
        stats: {
            liveMinutesWatched: 0,
            liveChestsClaimed: 0,
            liveRewardsRedeemed: 0,
        },
        stepEvents: [],
        lastActionNote: '',
        liveIncome: income,
    };

    const liveCtx = {
        CONFIG: {
            get live() {
                const c = getConfig?.() || {};
                return {
                    enabled: c.liveEnabled ?? true,
                    watchTwitch: c.liveWatchTwitch ?? true,
                    watchKick: c.liveWatchKick ?? true,
                    autoClaimChest: c.liveAutoClaimChest ?? true,
                    autoRedeem: c.liveAutoRedeem ?? true,
                    rewardType: c.liveRewardType || 'xp',
                    twitchRewards: Array.isArray(c.liveTwitchRewards) ? c.liveTwitchRewards : null,
                    kickRewards: Array.isArray(c.liveKickRewards) ? c.liveKickRewards : null,
                    rewardTier: c.liveRewardTier || 'smart',
                    smartBalance: c.liveSmartBalance ?? true,
                    buffPriority: normalizeBuffPriority(c.liveBuffPriority),
                    syncPlatforms: Boolean(c.liveSyncPlatforms ?? false),
                    targetHours: Number(c.liveTargetHours ?? 24),
                    targetHoursByKind: normalizeTargetHoursByKind(c.liveTargetHoursByKind),
                    channelRewards: c.liveChannelRewards && typeof c.liveChannelRewards === 'object' ? c.liveChannelRewards : {},
                    guardThresholdMin: c.liveGuardThresholdMin ?? 30,
                    maxSlots: c.liveMaxSlots ?? 4,
                    maxTwitchSlots: c.liveMaxTwitchSlots ?? c.liveMaxSlots ?? 4,
                    maxKickSlots: c.liveMaxKickSlots ?? 2,
                    twitchToken: c.liveTwitchToken || '',
                    twitchDeviceId: c.liveTwitchDeviceId || '',
                    kickToken: c.liveKickToken || '',
                    customTwitchChannels: c.liveCustomTwitch || '',
                    customKickChannels: c.liveCustomKick || '',
                    checkIntervalMs: intervalMs,
                };
            },
        },
        state: liveState,
        dom: {
            $: () => null,
            $$: () => [],
            getVisibleModal: () => null,
            closeActiveModal: async () => false,
            isInteractable: () => false,
            waitFor: async () => null,
        },
        net: {
            fetch: (url, opts) => fetch(url, { ...opts, signal: opts?.signal ?? AbortSignal.timeout(12_000) }),
            createWebSocket: (url) => new WebSocket(url),
            paceMs: { twitch: 450, kick: 1500 },
        },
        updateHud: () => {},
    };

    const ingestWsMessage = (msg) => mergeGameWsMessage(liveState, msg);

    const officialLiveUrls = () => {
        const cfg = getConfig?.() || {};
        const platforms = [
            ['twitch', 'https://www.twitch.tv/', cfg.liveWatchTwitch],
            ['kick', 'https://kick.com/', cfg.liveWatchKick],
        ];
        return platforms.flatMap(([platform, base, enabled]) => enabled === false ? [] :
            selectChannelsToWatch(liveState.liveGameData[platform]?.oficiais, '', 12)
                .filter((channel) => /^[a-z0-9_-]+$/i.test(channel))
                .map((channel) => base + channel.toLowerCase()));
    };

    /** Minutos restantes de cada buff na plataforma. */
    const activeBonusMinutes = (platform) => {
        const serverNow = Date.now() - (liveState.liveGameData?.skew || 0);
        const b = getEffectiveBonusStateForCtx(liveCtx, platform)?.bonus || {};
        const out = {};
        for (const kind of LIVE_REWARD_KINDS) {
            const until = Number(b[kind]) || 0;
            out[kind] = until > serverNow ? Math.ceil((until - serverNow) / 60_000) : 0;
        }
        return out;
    };

    const runCycle = async (force) => {
        const cfg = getConfig?.() || {};
        if (!liveState.running || (liveState.paused && !force)) return false;
        if (!cfg.liveEnabled && !force) return false;

        for (const [platform, token] of [['twitch', cfg.liveTwitchToken || ''], ['kick', cfg.liveKickToken || '']]) {
            if (incomeTokens[platform] !== undefined && incomeTokens[platform] !== token) income.forget(platform);
            incomeTokens[platform] = token;
            if (liveState.liveGameData?.[platform]) income.buffs(platform, activeBonusMinutes(platform));
        }
        const prevChests = liveState.stats.liveChestsClaimed;
        const prevRedeems = liveState.stats.liveRewardsRedeemed;
        const prevNote = liveState.lastActionNote;
        liveState.stepEvents.length = 0;

        try {
            await liveRunner(liveCtx, { force });
        } catch (err) {
            onLog?.('warn', `Lives: ${err?.message || err}`);
            return false;
        }
        if (!liveState.running) return false;

        const stepEvents = liveState.stepEvents.splice(0, liveState.stepEvents.length);
        if (stepEvents.length > 0) {
            for (const msg of stepEvents) {
                onLog?.('live', msg);
            }
        } else if (liveState.stats.liveChestsClaimed > prevChests || liveState.stats.liveRewardsRedeemed > prevRedeems) {
            const note = String(liveState.lastActionNote || '');
            onLog?.('live', note && !/exige clique/i.test(note) ? note : 'Lives: recompensa processada.');
        } else if (
            liveState.lastActionNote &&
            liveState.lastActionNote !== prevNote &&
            liveState.lastActionNote.includes('token') &&
            (!warnedNoToken || force)
        ) {
            warnedNoToken = true;
            onLog?.('warn', liveState.lastActionNote);
        }
        return true;
    };
    const runOnce = ({ force = false } = {}) => {
        if (!runInFlight) {
            runInFlight = runCycle(force).finally(() => { runInFlight = null; });
        }
        return runInFlight;
    };
    const tick = () => {
        nextCycleAt = Date.now() + intervalMs;
        // A volta completa pode levar minutos com muitas lives; o sinal de assistindo não espera por ela
        if (!liveState.paused) void keepTwitchWatching(liveCtx).catch(() => {});
        void runOnce();
    };

    const startTimer = () => {
        if (!liveState.running || liveTimer || liveStartDelayTimer) return;
        const jitterMs = intervalMs >= 10_000
            ? Math.floor(Math.random() * Math.min(12_000, Math.floor(intervalMs / 2)))
            : 0;
        if (jitterMs > 0) {
            nextCycleAt = Date.now() + jitterMs;
            liveStartDelayTimer = setTimeout(() => {
                liveStartDelayTimer = null;
                if (!liveState.running || liveTimer) return;
                liveTimer = setInterval(tick, intervalMs);
                tick();
            }, jitterMs);
        } else {
            nextCycleAt = Date.now() + intervalMs;
            liveTimer = setInterval(tick, intervalMs);
        }
    };

    const stopTimer = () => {
        nextCycleAt = null;
        if (liveStartDelayTimer) {
            clearTimeout(liveStartDelayTimer);
            liveStartDelayTimer = null;
        }
        if (liveTimer) {
            clearInterval(liveTimer);
            liveTimer = null;
        }
    };

    const setPaused = (paused) => {
        liveState.paused = Boolean(paused);
    };

    const dispose = () => {
        liveState.running = false;
        stopTimer();
        income.flush();
        try {
            liveDisposer?.(liveCtx);
        } catch {
            // ignorar cleanup duplicado
        }
    };

    const getLivesSnapshot = () => {
        const cfg = getConfig?.() || {};
        const fallbackKind = cfg.liveRewardType || 'xp';
        const twitchRewards = Array.isArray(cfg.liveTwitchRewards) ? [...cfg.liveTwitchRewards] : [fallbackKind];
        const kickRewards = Array.isArray(cfg.liveKickRewards) ? [...cfg.liveKickRewards] : [fallbackKind];
        const channelRewards = cfg.liveChannelRewards && typeof cfg.liveChannelRewards === 'object'
            ? { ...cfg.liveChannelRewards }
            : {};
        const liveCfgView = {
            rewardType: fallbackKind,
            twitchRewards: Array.isArray(cfg.liveTwitchRewards) ? cfg.liveTwitchRewards : null,
            kickRewards: Array.isArray(cfg.liveKickRewards) ? cfg.liveKickRewards : null,
            channelRewards,
        };
        const serverNow = Date.now() - (liveState.liveGameData?.skew || 0);
        const effTwBonus = getEffectiveBonusStateForCtx(liveCtx, 'twitch');
        const effKkBonus = getEffectiveBonusStateForCtx(liveCtx, 'kick');

        const buildPlatformChannels = (platform) => {
            const seen = new Map();
            const addCh = (rawName, liveFlag = null) => {
                const name = String(rawName || '').trim();
                if (!name) return;
                const low = name.toLowerCase();
                const prev = seen.get(low);
                if (prev) {
                    if (liveFlag) prev.live = true;
                    if (typeof liveFlag === 'boolean') prev.liveKnown = true;
                    return;
                }
                const stObj = liveState.liveStatus?.[platform]?.[name] || liveState.liveStatus?.[platform]?.[low];
                const savedBal = liveState.liveChannelBalances?.[platform]?.[low];
                const bal = typeof stObj?.balance === 'number'
                    ? stObj.balance
                    : (typeof savedBal === 'number' ? savedBal : null);
                const key = `${platform}:${low}`;
                seen.set(low, {
                    key,
                    platform,
                    channel: low,
                    live: Boolean(liveFlag || stObj?.live),
                    liveKnown: typeof liveFlag === 'boolean' || typeof stObj?.live === 'boolean',
                    balance: bal,
                    smartNote: stObj?.smartNote || '',
                    override: channelRewards[key] || '',
                    effectiveKinds: resolveChannelRewardKinds(liveCfgView, platform, low),
                    balanceAt: Number(stObj?.balanceAt || 0),
                    watch: platform === 'twitch' ? (liveState.liveWatch?.[low] || null) : null,
                    following: platform === 'twitch'
                        ? (typeof liveState.liveWatch?.[low]?.following === 'boolean' ? liveState.liveWatch[low].following : null)
                        : (typeof liveState.liveKickFollowing?.[low] === 'boolean'
                            ? liveState.liveKickFollowing[low]
                            : (typeof stObj?.following === 'boolean' ? stObj.following : null)),
                });
            };
            const gameList = liveState.liveGameData?.[platform]?.oficiais ?? liveState.liveGameData?.[platform]?.canaisConsultados ?? [];
            for (const o of gameList) {
                if (o && o.ativo !== false) addCh(o.login || o.slug, typeof o.aoVivo === 'boolean' ? o.aoVivo : null);
            }
            const customCsv = platform === 'twitch' ? cfg.liveCustomTwitch : cfg.liveCustomKick;
            String(customCsv || '').split(/[\s,;]+/).forEach((c) => addCh(c));
            for (const [k, st] of Object.entries(liveState.liveStatus?.[platform] || {})) {
                addCh(k, typeof st?.live === 'boolean' ? st.live : null);
            }
            const defaults = platform === 'twitch' ? DEFAULT_TWITCH_OFFICIALS : DEFAULT_KICK_OFFICIALS;
            defaults.forEach((c) => addCh(c));
            for (const key of Object.keys(channelRewards)) {
                if (key.startsWith(`${platform}:`)) {
                    addCh(key.slice(platform.length + 1));
                }
            }
            return [...seen.values()];
        };

        const channels = [
            ...buildPlatformChannels('twitch'),
            ...buildPlatformChannels('kick'),
        ].sort((a, b) =>
            Number(b.live) - Number(a.live) ||
            Number(b.override !== '') - Number(a.override !== '') ||
            (b.balance ?? -1) - (a.balance ?? -1) ||
            a.platform.localeCompare(b.platform) ||
            a.channel.localeCompare(b.channel)
        );

        const smartCfgView = {
            smartBalance: cfg.liveSmartBalance ?? true,
            buffPriority: normalizeBuffPriority(cfg.liveBuffPriority),
            syncPlatforms: Boolean(cfg.liveSyncPlatforms ?? false),
            targetHours: Number(cfg.liveTargetHours ?? 24),
            targetHoursByKind: normalizeTargetHoursByKind(cfg.liveTargetHoursByKind),
            guardThresholdMin: Number(cfg.liveGuardThresholdMin ?? 30),
            watchTwitch: cfg.liveWatchTwitch ?? true,
            watchKick: cfg.liveWatchKick ?? true,
            hasTwitchToken: Boolean(cfg.liveTwitchToken),
            hasKickToken: Boolean(cfg.liveKickToken),
            twitchRewards,
            kickRewards,
        };
        return {
            enabled: Boolean(cfg.liveEnabled ?? true),
            autoClaimChest: Boolean(cfg.liveAutoClaimChest ?? true),
            rewardType: fallbackKind,
            twitchRewards,
            kickRewards,
            rewardTier: cfg.liveRewardTier || 'smart',
            smartBalance: Boolean(cfg.liveSmartBalance ?? true),
            buffPriority: normalizeBuffPriority(cfg.liveBuffPriority),
            syncPlatforms: Boolean(cfg.liveSyncPlatforms ?? false),
            targetHours: Number(cfg.liveTargetHours ?? 24),
            targetHoursByKind: Object.fromEntries(LIVE_REWARD_KINDS.map((k) => [k, resolveTargetHours(smartCfgView, k)])),
            smartStatus: {
                twitch: computeSmartBuffStatus(twitchRewards, effTwBonus, smartCfgView, serverNow, getLiveLastRedeemMap(liveCtx, 'twitch'), {
                    platform: 'twitch',
                    otherKinds: kickRewards,
                    otherBonusState: effKkBonus,
                }),
                kick: computeSmartBuffStatus(kickRewards, effKkBonus, smartCfgView, serverNow, getLiveLastRedeemMap(liveCtx, 'kick'), {
                    platform: 'kick',
                    otherKinds: twitchRewards,
                    otherBonusState: effTwBonus,
                }),
            },
            channelRewards,
            activeBonuses: {
                twitch: activeBonusMinutes('twitch'),
                kick: activeBonusMinutes('kick'),
            },
            channels,
            maxTwitchSlots: Number(cfg.liveMaxTwitchSlots ?? 4),
            maxKickSlots: Number(cfg.liveMaxKickSlots ?? 2),
            hasTwitchToken: Boolean(cfg.liveTwitchToken),
            hasKickToken: Boolean(cfg.liveKickToken),
            nextCycleAt: cfg.liveEnabled && !liveState.paused ? nextCycleAt : null,
            retryAt: Object.fromEntries(['twitch', 'kick'].map((platform) => {
                const now = Date.now();
                const limit = getPlatformRateLimit(platform, now);
                return [platform, limit.blocked ? now + limit.remainingMs : null];
            })),
            income: income.summary(),
            forecast: readForecast({
                liveConfig: smartCfgView,
                tier: cfg.liveRewardTier || 'smart',
                active: (cfg.liveEnabled ?? true) && (cfg.liveAutoRedeem ?? true),
                channelRewards,
                channels,
                remaining: (platform) => (liveState.liveGameData?.[platform] ? activeBonusMinutes(platform) : null),
            }),
            minutesWatched: Number(liveState.stats.liveMinutesWatched || 0),
            balancesAt: Number(liveState.liveBalancesAt || 0),
            guardThresholdMin: Number(cfg.liveGuardThresholdMin ?? 30),
            chestsClaimed: Number(liveState.stats.liveChestsClaimed || 0),
            rewardsRedeemed: Number(liveState.stats.liveRewardsRedeemed || 0),
            officialUrls: officialLiveUrls(),
            twitch: liveState.liveStatus?.twitch || {},
            kick: liveState.liveStatus?.kick || {},
        };
    };

    // Caixinha +50 resgatada fora do GQL (clique no chat oculto do Hub Electron)
    const noteChestClaimed = (channel, source = 'hud') => {
        const low = String(channel || '').trim().toLowerCase();
        liveState.stats.liveChestsClaimed = (liveState.stats.liveChestsClaimed || 0) + 1;
        if (low) income.chestSeen('twitch', low);
        const twMap = liveState.liveStatus?.twitch || {};
        for (const [k, st] of Object.entries(twMap)) {
            if (k.toLowerCase() === low && st) {
                st.manualChest = false;
                st.error = null;
            }
        }
        onLog?.('live', `Lives: caixinha +50 resgatada em ${low}${source === 'auto' ? ' (automático)' : ''}.`);
    };

    // Recompensa diária (baú) da Kick: resgate ou falha vindos da janela oculta do Hub Electron
    const noteKickChest = ({ claimed = 0, failText = '' } = {}) => {
        const n = Math.max(0, Number(claimed) || 0);
        if (n > 0) {
            liveState.stats.liveChestsClaimed = (liveState.stats.liveChestsClaimed || 0) + n;
            onLog?.('live', `Lives: ${n > 1 ? `${n} baús` : 'baú'} da Kick resgatado${n > 1 ? 's' : ''} (automático).`);
        } else if (failText) {
            onLog?.('live', `Lives: baú da Kick não resgatado: ${failText}.`);
        }
    };

    // Sessao no player real da Twitch (janela oculta do Hub): sequencia e seguir
    const noteWatchSession = (channel, info = {}) => {
        const low = String(channel || '').trim().toLowerCase();
        if (!low) return;
        if (!liveState.liveWatch) liveState.liveWatch = {};
        const prev = liveState.liveWatch[low] || {};
        const next = { ...prev, ...info, at: Date.now() };
        if (info.following) next.following = true;
        liveState.liveWatch[low] = next;
        if (info.watching) return;
        if (info.kind === 'watch' && info.ok) {
            onLog?.('live', `Lives: ${low} assistida por ${info.minutes} min no player da Twitch (conta para a sequência).`);
        } else if (info.kind === 'watch' && info.reasonText) {
            onLog?.('warn', `Lives: não consegui assistir ${low} no player da Twitch (${info.reasonText}).`);
        }
        if (info.followedNow) onLog?.('live', `Lives: agora seguindo ${low} na Twitch.`);
    };

    // Pontos dos canais sem esperar o ciclo completo (funciona com o bot pausado)
    let lastBalanceRefreshAt = 0;
    let balanceRefreshInFlight = null;
    const refreshBalances = () => {
        const cfg = getConfig?.() || {};
        if (cfg.liveEnabled === false || !cfg.liveTwitchToken) return Promise.resolve(false);
        if (getPlatformRateLimit('twitch').blocked) return Promise.resolve(false);
        if (balanceRefreshInFlight) return balanceRefreshInFlight;
        if (Date.now() - lastBalanceRefreshAt < 30_000) return Promise.resolve(false);
        lastBalanceRefreshAt = Date.now();
        const logins = getLivesSnapshot().channels.filter((c) => c.platform === 'twitch').map((c) => c.channel);
        balanceRefreshInFlight = refreshTwitchBalances(liveCtx, logins)
            .catch(() => null)
            .finally(() => { balanceRefreshInFlight = null; });
        return balanceRefreshInFlight;
    };

    const recheckKickFollowChannel = async (slug) => {
        const low = String(slug || '').trim().toLowerCase();
        const cfg = getConfig?.() || {};
        if (!low || !cfg.liveKickToken) return { ok: false, following: null };
        const prev = liveState.liveKickFollowing?.[low];
        const res = await recheckKickFollow(liveCtx, low, cfg.liveKickToken);
        if (typeof res?.following === 'boolean') {
            if (!liveState.liveKickFollowing) liveState.liveKickFollowing = {};
            liveState.liveKickFollowing[low] = res.following;
            if (res.following === true && prev === false) {
                onLog?.('live', `Lives: agora seguindo ${low} na Kick.`);
            }
        }
        return res;
    };

    return {
        ingestWsMessage,
        runOnce,
        noteChestClaimed,
        noteKickChest,
        noteWatchSession,
        refreshBalances,
        recheckKickFollow: recheckKickFollowChannel,
        startTimer,
        stopTimer,
        setPaused,
        dispose,
        getLivesSnapshot,
        officialLiveUrls,
    };
}

// Fila única (todas as contas) dos recálculos caros do snapshot: um por vez e com folga entre eles,
// para o processo principal respirar entre dois cálculos de dezenas de ms.
const DERIVED_REFRESH_GAP_MS = 30;
const derivedRefreshQueue = [];
let derivedRefreshTimer = null;
function pumpDerivedRefresh() {
    derivedRefreshTimer = null;
    const job = derivedRefreshQueue.shift();
    if (job) job();
    if (derivedRefreshQueue.length) scheduleDerivedRefreshPump();
}
function scheduleDerivedRefreshPump() {
    if (derivedRefreshTimer) return;
    derivedRefreshTimer = setTimeout(pumpDerivedRefresh, DERIVED_REFRESH_GAP_MS);
    derivedRefreshTimer.unref?.();
}
const BROWSER_PROFILES_TTL_MS = 300_000;
const browserProfilesSharedCache = new Map();
const browserProfilesRefreshing = new Set();
// Indice de especies compartilhado entre as 4 contas no mesmo processo (evita 4x buildSpeciesIndex + leituras do disco a cada 60 s).
const sharedSpeciesCatalogCache = new Map(); // speciesPath -> { v, em, count, index, itemNames }

const MAX_DERIVED_REFRESH_QUEUE = 128;
function enqueueDerivedRefresh(job) {
    if (typeof job !== 'function') return;
    if (derivedRefreshQueue.includes(job)) return;
    if (derivedRefreshQueue.length >= MAX_DERIVED_REFRESH_QUEUE) {
        derivedRefreshQueue.shift();
    }
    derivedRefreshQueue.push(job);
    scheduleDerivedRefreshPump();
}

/**
 * Cria o controlador stateful do bot headless com suporte a telemetria e comandos em tempo real.
 * @param {object} [options] Opcoes de sessao, configuracao, factories e callbacks.
 * @returns {object} Controlador com start, pause, reconnect, setHunt, updateConfig, triggerAction, getSnapshot e stop.
 */
/**
 * Espera do standby apos 4001 (sessao aberta no navegador): dobra a cada vez seguida, ate 30 min.
 * @param {number} baseSec Espera base configurada.
 * @param {number} consecutive Quantidade de 4001 seguidos (1 = primeiro).
 * @returns {number} Segundos de espera.
 */
export function computeStandbySec(baseSec, consecutive) {
    const base = Math.max(5, Number(baseSec) || 180);
    const n = Math.max(1, Math.floor(Number(consecutive) || 1));
    return Math.min(Math.max(base, 1800), base * 2 ** (n - 1));
}

export function createHeadlessController(options = {}) {
    const cwd = options.cwd || process.cwd();
    const configPath = options.configPath !== undefined
        ? options.configPath
        : resolve(cwd, DEFAULT_CONFIG_FILE);
    const sessionResolver = options.resolveSession || resolveHeadlessSession;
    const commandCatalog = options.commandCatalog || null; // uma leitura do jogo para todas as contas
    const wsFactory = options.wsFactory || ((url, opts) => new WebSocket(url, opts));
    const hasCustomLoginLauncher = typeof options.loginLauncher === 'function';
    const loginLauncher = options.loginLauncher || ((provider, opts) => openInteractiveLogin(provider, opts));
    const browserLauncher = options.browserLauncher || launchBrowserWindow;
    const silentCookieSync = options.silentCookieSync || ((opts) => trySilentProfileCookieSync(opts));
    const browserBridgeFactory = options.browserBridgeFactory || ((opts) => createCdpBrowserBridge(opts));
    const headlessHuntGuide = options.headlessHuntGuide !== undefined
        ? options.headlessHuntGuide
        : (options.disableHeadlessHuntGuide ? null : createHeadlessHuntGuideEvaluator({ cwd }));
    const huntHistoryStore = options.huntHistoryStore || createHuntHistoryStore({
        filePath: resolve(cwd, '.pokebot-hunt-history.json'),
        persist: Boolean(options.persistHuntHistory ?? !process.env.NODE_TEST_CONTEXT),
    });
    const autoLoginOnMissingSession = Boolean(options.autoLoginOnMissingSession);
    const nowFn = options.nowFn || (() => Date.now());
    const humanPace = options.humanPace || createHumanPace({
        enabled: options.humanize ?? !process.env.NODE_TEST_CONTEXT,
        rand: options.rand,
        now: nowFn,
        accountKey: options.accountKey ?? options.nick ?? options.cwd ?? null,
    });
    let runtimeSaveWarned = false;
    const runtimeStore = createRuntimeStateStore({
        filePath: (options.persistRuntimeState ?? !process.env.NODE_TEST_CONTEXT) ? resolve(cwd, RUNTIME_STATE_FILE) : null,
        now: nowFn,
        onError: (err) => {
            if (runtimeSaveWarned) return;
            runtimeSaveWarned = true;
            pushLog('warn', `Não consegui salvar o estado da conta (${err?.code || err?.message || err}). A pausa pode não valer depois de reiniciar.`);
        },
    });
    const pingIntervalMs = options.pingIntervalMs ?? PING_INTERVAL_MS;
    const watchdogIntervalMs = options.watchdogIntervalMs ?? WATCHDOG_INTERVAL_MS;
    const watchdogTimeoutMs = options.watchdogTimeoutMs ?? WATCHDOG_TIMEOUT_MS;

    const browserOptions = options.isolatedAccount || options.useEmbeddedBrowser
        ? { cwd, profileDir: resolve(cwd, DEFAULT_BROWSER_PROFILE_DIR), forceIsolatedProfile: Boolean(options.useEmbeddedBrowser) }
        : { cwd };
    const allowBrowserProfiles = Boolean(options.useExistingBrowser || options.enableBrowserProfilePicker);
    const installedBrowsers = allowBrowserProfiles
        ? (options.browserExecutablePath
            ? [{
                key: getBrowserKeyFromExe(options.browserExecutablePath) || 'chrome',
                label: { chrome: 'Chrome', brave: 'Brave', edge: 'Edge' }[getBrowserKeyFromExe(options.browserExecutablePath)] || 'Navegador',
                exe: options.browserExecutablePath,
            }]
            : listInstalledChromiumExecutables())
        : [];
    const desktopBrowser = installedBrowsers[0]?.exe || null;
    const usePrefixedProfileIds = !options.browserExecutablePath && installedBrowsers.length > 1;
    const getBrowserUserDataRoots = () => (Array.isArray(options.browserUserDataRoots)
        ? options.browserUserDataRoots
        : [
            ...new Set([
                ...discoverBrowserUserDataDirs({ cwd }),
                ...discoverBrowserUserDataDirs({ cwd, homeDir: homedir() }),
            ]),
        ]);
    const getAvailableBrowserProfiles = ({ force = false } = {}) => {
        if (!allowBrowserProfiles || installedBrowsers.length === 0) return [];
        const cacheKey = `${usePrefixedProfileIds ? '1' : '0'}|${installedBrowsers.map((b) => b.exe).join('|')}|${Array.isArray(options.browserUserDataRoots) ? options.browserUserDataRoots.join('|') : 'auto'}`;
        const hit = browserProfilesSharedCache.get(cacheKey);
        const now = nowFn();
        if (!force && hit && now - hit.at < BROWSER_PROFILES_TTL_MS) {
            return hit.list;
        }
        const computeProfiles = () => {
            const roots = getBrowserUserDataRoots();
            const out = [];
            for (const br of installedBrowsers) {
                const profs = listExistingBrowserProfiles(br.exe, roots);
                for (const p of profs) {
                    out.push({
                        ...p,
                        browser: br.key,
                        browserLabel: br.label,
                        exe: br.exe,
                        id: usePrefixedProfileIds ? `${br.key}:${p.name}` : p.name,
                    });
                }
            }
            browserProfilesSharedCache.set(cacheKey, { list: out, at: nowFn() });
            return out;
        };
        const allowAsyncProfiles = !process.env.NODE_TEST_CONTEXT && options.syncDerived !== true;
        if (!force && (hit || allowAsyncProfiles)) {
            if (!browserProfilesRefreshing.has(cacheKey)) {
                browserProfilesRefreshing.add(cacheKey);
                enqueueDerivedRefresh(() => {
                    try { computeProfiles(); } catch { /* mantem cache anterior */ } finally {
                        browserProfilesRefreshing.delete(cacheKey);
                    }
                });
            }
            return hit ? hit.list : [];
        }
        return computeProfiles();
    };
    let configUnreadable = null;
    const savedConfig = loadSavedConfig(configPath, (backup, recovered) => { configUnreadable = { backup, recovered, at: Date.now() }; });
    let config = buildConfig({}, savedConfig, options.initialConfig, options.isolatedAccount);
    let ledgerUnreadable = null;
    const spendLedger = createSpendLedger({
        filePath: configPath ? join(dirname(configPath), SPEND_LEDGER_FILE) : null,
        onRecovered: (path, recovered) => { ledgerUnreadable = { path, recovered }; },
    });
    const getExistingProfile = (profileSetting = config.browserProfile) => {
        if (installedBrowsers.length === 0) return null;
        const selected = String(profileSetting || '').trim();
        if (selected === 'isolated') return null;
        const profiles = getAvailableBrowserProfiles();
        if (profiles.length === 0) return null;
        if (selected) {
            const colonIdx = selected.indexOf(':');
            if (colonIdx > 0) {
                const wantBrowser = selected.slice(0, colonIdx);
                const wantName = selected.slice(colonIdx + 1);
                const exact = profiles.find((p) => p.browser === wantBrowser && p.name === wantName);
                if (exact) {
                    return { root: exact.root, name: exact.name, levelDb: exact.levelDb, exe: exact.exe, browser: exact.browser, label: exact.label, id: exact.id };
                }
                return null;
            }
            const byName = profiles.find((p) => p.name === selected);
            if (byName) {
                return { root: byName.root, name: byName.name, levelDb: byName.levelDb, exe: byName.exe, browser: byName.browser, label: byName.label, id: byName.id };
            }
            return null;
        }
        if (!options.useExistingBrowser) return null;
        const auto = profiles.find((p) => p.isLastUsed) || profiles[0];
        return auto
            ? { root: auto.root, name: auto.name, levelDb: auto.levelDb, exe: auto.exe, browser: auto.browser, label: auto.label, id: auto.id }
            : null;
    };
    const buildBrowserProfileOptions = () => {
        if (!allowBrowserProfiles) return [];
        const profiles = getAvailableBrowserProfiles();
        const items = [];
        if (options.useExistingBrowser) {
            const autoTarget = profiles.find((p) => p.isLastUsed) || profiles[0];
            items.push({
                id: '',
                label: autoTarget
                    ? `Automático (${autoTarget.label})`
                    : 'Automático (último do navegador)',
            });
            items.push({
                id: 'isolated',
                label: 'Perfil isolado do bot',
            });
        } else {
            items.push({
                id: '',
                label: 'Perfil isolado desta conta',
            });
        }
        for (const p of profiles) {
            items.push({
                id: p.id,
                label: p.label,
            });
        }
        return items;
    };
    let session = null;
    let status = 'disconnected';
    let autoPause = null;
    let playedElsewhere = false; // pausada ou aberta em outro lugar: a pessoa pode ter mexido na conta até a volta
    // Com motivo, foi o app que parou (o Hub avisa). Sem motivo, foi a pessoa.
    const setPaused = (reason = '') => {
        status = 'paused';
        playedElsewhere = true;
        dropWaitingActions();
        autoPause = reason ? { reason, at: nowFn() } : null;
    };
    let connectionMode = 'headless';
    let lastError = null;
    let economyActive = false;
    let humanCheckOpen = false; // o jogo pediu a verificação de pessoa: só ela resolve, na janela do jogo
    let humanCheckWarnedAt = -Infinity;
    const serverGuard = createServerGuard({ now: nowFn });
    let personActing = false; // clique da pessoa em andamento: o recuo automático não vale para ele
    // Nos testes cada painel tem o próprio ritmo; no app, todas as contas dividem o mesmo.
    const actionPace = options.actionPace || (process.env.NODE_TEST_CONTEXT
        ? createActionPace({ now: nowFn, gapJitterMs: humanPace.enabled ? ACCOUNT_GAP_JITTER_MS : 0, rand: humanPace.rand })
        : sharedActionPace);
    const menuPace = options.menuPace || (process.env.NODE_TEST_CONTEXT
        ? createActionPace({ gapMs: 0, gapJitterMs: 0, now: nowFn })
        : sharedMenuPace);
    const paceAccount = Symbol('conta');
    const reconnectGate = options.reconnectGate || sharedReconnectGate;
    /** Ação automática que mexe com outros jogadores: espera a vez entre as contas e confere tudo de novo quando ela chega. */
    const paced = (key, run, { onDrop = null, urgent = false } = {}) => {
        const ready = () => !disposed && (status === 'connected' || status === 'bridge') && !(humanCheckOpen && key !== 'topcatch');
        if (!ready()) {
            onDrop?.();
            return 'dropped';
        }
        return actionPace.request({ account: paceAccount, key, urgent, onDrop, run: (delayed) => (ready() ? run(delayed) : false) });
    };
    const actionGapMs = options.actionGapMs ?? (humanPace.enabled ? ACTION_GAP_MS : (process.env.NODE_TEST_CONTEXT ? 0 : ACTION_GAP_MS));
    let spacedQueue = [];
    let spacedTurn = null; // ação que saiu da fila e espera a vez de tela entre as contas
    let spacedTimer = null;
    let spacedMenuPending = false;
    let lastSpacedAt = -Infinity;
    let lastSpacedType = null;
    let spacedBurstStartAt = -Infinity;
    let spacedBurstSeq = 0;
    const spacedBurstOrder = new Map();
    let recentRoutineMenuTimes = [];
    const noteSpacedRoutineSent = (type) => {
        if (!humanPace.enabled || SURVIVAL_SPACED_ACTIONS.has(type)) return;
        const now = nowFn();
        recentRoutineMenuTimes.push(now);
        const cutoff = now - ROUTINE_WINDOW_MS;
        while (recentRoutineMenuTimes.length && recentRoutineMenuTimes[0] < cutoff) recentRoutineMenuTimes.shift();
    };
    const clearSpacedActions = () => {
        clearTimeout(spacedTimer);
        spacedTimer = null;
        spacedMenuPending = false;
        spacedBurstStartAt = -Infinity;
        spacedBurstOrder.clear();
        menuPace.cancel(paceAccount, 'menu-spaced');
        const waiting = spacedQueue;
        spacedQueue = [];
        spacedTurn = null;
        for (const { action } of waiting) forgetUnsentAction(tracker, action);
    };
    // Volta da pausa das rotinas, com folga: menus primeiro, Sniper e Drops depois. O horário é um só por pausa,
    // senão cada mensagem do jogo refaria a conta e tudo sairia junto no fim dela.
    let routineResume = { end: -Infinity, menu: -Infinity, heavy: -Infinity };
    const routineRestMs = (heavy = false) => {
        if (!humanPace.enabled) return 0;
        const now = nowFn();
        const rest = humanPace.breathRemainingMs();
        if (rest > 0 && Math.abs(now + rest - routineResume.end) > 1_000) {
            const end = now + rest;
            routineResume = {
                end,
                menu: end + humanPace.range(5_000, 25_000, { floorMs: 5_000, ceilingMs: 25_000 }),
                heavy: end + humanPace.range(15_000, 75_000, { floorMs: 15_000, ceilingMs: 75_000 }),
            };
        }
        if (now < routineResume.end - 30 * 60_000) routineResume = { end: -Infinity, menu: -Infinity, heavy: -Infinity }; // o relógio do PC voltou
        return Math.max(0, (heavy ? routineResume.heavy : routineResume.menu) - now);
    };
    // Menus, Mercado e Drops têm filas próprias, mas dividem a mesma tela: um pedido por vez também entre elas.
    let lastScreenSendAt = -Infinity;
    const noteScreenSend = () => { lastScreenSendAt = nowFn(); };
    const screenGapMs = () => {
        if (actionGapMs <= 0) return 0;
        const now = nowFn();
        if (lastScreenSendAt > now) lastScreenSendAt = now; // o relógio do PC voltou
        return Math.max(0, lastScreenSendAt + actionGapMs - now);
    };
    let nextPanelQueryAt = -Infinity;
    let panelQueryTimer = null;
    let pendingPanelRetries = [];
    const clearPanelQueryTimer = () => {
        if (panelQueryTimer) {
            clearTimeout(panelQueryTimer);
            panelQueryTimer = null;
        }
        pendingPanelRetries = [];
    };
    const canSendPanelQuery = (force = false) => {
        if (force || !humanPace.enabled) return true;
        return nowFn() >= nextPanelQueryAt;
    };
    const notePanelQuerySent = () => {
        if (!humanPace.enabled) return;
        nextPanelQueryAt = Math.max(nextPanelQueryAt, nowFn() + humanPace.panelQueryGap());
        noteScreenSend();
    };
    const schedulePanelQueryRetry = (fn) => {
        if (disposed || !humanPace.enabled || typeof fn !== 'function') return;
        if (!pendingPanelRetries.includes(fn)) pendingPanelRetries.push(fn);
        if (panelQueryTimer) return;
        const wait = Math.max(250, nextPanelQueryAt - nowFn());
        panelQueryTimer = setTimeout(() => {
            panelQueryTimer = null;
            if (disposed || (status !== 'connected' && status !== 'bridge')) {
                pendingPanelRetries = [];
                return;
            }
            const nextFn = pendingPanelRetries.shift();
            if (nextFn) {
                try { nextFn(); } catch { /* ignora erro pontual de consulta diferida */ }
            }
            if (pendingPanelRetries.length) {
                const rem = pendingPanelRetries.slice();
                pendingPanelRetries = [];
                for (const item of rem) schedulePanelQueryRetry(item);
            }
        }, wait);
        panelQueryTimer.unref?.();
    };
    let humanWakeupTimer = null;
    let humanWakeupAt = Infinity;
    let showdownInfoTimer = null;
    const clearHumanWakeupTimer = () => {
        if (humanWakeupTimer) {
            clearTimeout(humanWakeupTimer);
            humanWakeupTimer = null;
        }
        humanWakeupAt = Infinity;
        if (showdownInfoTimer) {
            clearTimeout(showdownInfoTimer);
            showdownInfoTimer = null;
        }
    };
    const scheduleHumanWakeup = (targetAt) => {
        if (disposed || !humanPace.enabled) return;
        const ts = Number(targetAt);
        if (!Number.isFinite(ts)) return;
        const now = nowFn();
        if (ts <= now) return;
        if (humanWakeupTimer && humanWakeupAt <= ts + 40) return;
        if (humanWakeupTimer) {
            clearTimeout(humanWakeupTimer);
            humanWakeupTimer = null;
        }
        humanWakeupAt = ts;
        const wait = Math.max(50, Math.min(ts - now + 35, 360_000));
        humanWakeupTimer = setTimeout(() => {
            humanWakeupTimer = null;
            humanWakeupAt = Infinity;
            runDelayedTick();
        }, wait);
        humanWakeupTimer.unref?.();
    };
    let nextRoutineHuntSwapAt = -Infinity;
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
    const startupTimers = new Set();
    const clearStartupTimers = () => {
        for (const timer of startupTimers) clearTimeout(timer);
        startupTimers.clear();
    };
    const scheduleAfterWelcome = (kind, fn) => {
        const delay = humanPace.startupStagger(kind);
        if (delay <= 0) {
            fn();
            return;
        }
        const timer = setTimeout(() => {
            startupTimers.delete(timer);
            if (disposed || (status !== 'connected' && status !== 'bridge')) return;
            fn();
        }, delay);
        timer.unref?.();
        startupTimers.add(timer);
    };
    const dropWaitingActions = () => {
        clearSpacedActions();
        clearCaptureReaction();
        clearPanelQueryTimer();
        clearHumanWakeupTimer();
        actionPace.cancel(paceAccount);
        menuPace.cancel(paceAccount);
    };
    let loginInProgress = null;
    let loginAbortCtrl = null;
    let activeBridge = null;
    let huntGuideTimer = null;
    let huntGuideConfirmTimer = null;
    let huntGuideRequest = null;
    let huntGuideStatus = null;
    let huntGuideSwapAt = null;
    let huntGuideTarget = null;
    let huntGuideRanking = null; // { metric, ranked, fetchedAt, pokemonId }
    let huntGuideLastErrorMsg = '';
    let huntGuideLastErrorLogAt = 0;
    let lastExtensionRegion = '';
    let objectiveTargetSlug = null;
    let objectiveRotateFromSlug = null;
    let topCatchCaughtAt = -Infinity; // última captura nova da semana
    let topCatchSwapReadyAt = -Infinity;
    const markTopCatchCaught = () => {
        topCatchCaughtAt = nowFn();
        topCatchSwapReadyAt = topCatchCaughtAt + humanPace.topCatchSwapWait(TOP_CATCH_SWAP_WAIT_MS);
    };
    let objectiveLastDecision = null;
    let objectiveLastLogKey = '';
    let objectiveStaySlug = null;
    let objectiveStaySinceAt = 0;
    const objectiveStaleUntilBySlug = new Map();
    const optimisticPokedexKeys = new Set();
    const createTopCatchState = () => ({
        week: null,
        ini: false,
        count: 0,
        lastMinute: 0,
        paidMilestone: 0,
        keys: new Set(),
        loaded: false,
        lastRequestedAt: 0,
        nextRequestAt: 0,
        previousWeek: null,
        rankingRows: null,
        rankingFetchedAt: 0,
        rankingRequestedAt: 0,
        nextRankingAt: 0,
    });
    let topCatchState = createTopCatchState();
    let lastWelcome = null;
    let bridgeAbortCtrl = null;
    let silentSyncAttempted = false;
    let autoLoginTriggered = false;
    let disposed = false;

    let lastCampoAt = 0;
    let lastCampoHealAt = 0;
    let battleKillsWithoutCampo = 0;
    let campoFeedDegraded = false;
    let pendingHuntSlug = null;
    let manualHuntRequest = null;
    let huntSent = { slug: null, at: -Infinity }; // última troca enviada, ainda sem resposta do jogo
    let pendingGuideHunt = null;
    let pendingGuideCheck = null;
    let huntFlushTimer = null;
    let campoDrainTimer = null;
    let trainerCenterReturnTimer = null;

    const voteFetch = typeof options.voteFetch === 'function'
        ? options.voteFetch
        : (!options.disableVotePolling && !options.wsFactory ? fetch : null);
    const createDefaultVoteState = () => ({
        checkedAt: 0,
        ativo: false,
        esperaMs: 0,
        availableAt: 0,
        votos: 0,
        noPar: 0,
        votosPorDiamante: 2,
        porPar: 1,
        diamantes: 0,
        url: '',
        identificador: '',
        error: null,
        notifiedAvailableKey: '',
    });
    let voteState = createDefaultVoteState();
    let voteTimer = null;
    let voteRecheckTimer = null;
    let voteAbortCtrl = null;
    let voteInFlightPromise = null;
    let voteEpoch = 0; // sobe na troca de conta: resposta de consulta antiga não vale para a nova

    let merger = createStateMerger();
    const field = createFieldTracker();
    const catalog = createEmptyCatalog();
    let tracker = { lastHuntSlug: config.targetHuntSlug || null };
    const trainerTracker = {};
    const sniperTracker = {};
    let marketSummary = {};
    let marketMedias = null;
    const sniperPokemonStats = {};
    const sniperRecentHits = [];
    let sniperTimer = null;
    // Compra no Mercado da Comunidade entra num sorteio: só conta como comprada quando o resultado chega.
    // Mora no livro de gastos (em disco): a reserva sobrevive ao reinicio.
    const sniperPending = spendLedger.pending;
    // Compra confirmada cuja contagem (boughtQty, na config) ainda não chegou ao disco.
    let boughtCountUnsaved = false;
    const saveConfig = () => {
        persistConfig(configPath, config);
        boughtCountUnsaved = false;
    };
    let configSaveWarnedAt = 0;
    // Mudança feita pelo próprio motor (troca de hunt): o disco recusar não pode interromper o frame nem o
    // relógio em andamento. O valor segue valendo na memória.
    const saveConfigQuietly = () => {
        try {
            saveConfig();
        } catch {
            const now = nowFn();
            if (configSaveWarnedAt && now - configSaveWarnedAt < 10 * 60_000) return;
            configSaveWarnedAt = now;
            pushLog('warn', 'Não foi possível salvar a configuração.');
        }
    };
    /**
     * Com a contagem fora do disco, a reserva fica no arquivo: depois de reiniciar ela ainda segura a regra.
     * Enquanto o disco recusar, devolve false e nenhuma compra nova sai.
     */
    const saveSpendLedger = () => {
        if (boughtCountUnsaved) {
            try { saveConfig(); } catch { return false; }
        }
        return spendLedger.save();
    };
    const inventoryRequests = new Map();
    const pokemonRequests = new Map();
    let pendingEvolution = null;
    // Pedido sem resposta do jogo vence em 2 min; recusado, espera cada vez mais antes de pedir de novo.
    const REQUEST_TTL_MS = 120_000;
    const REFUSAL_WINDOW_MS = 10_000;
    const EVOLVE_RETRY_MS = 30 * 60_000;
    const BUY_RETRY_STEPS_MS = [120_000, 600_000, 1_800_000];
    const buyRefusals = new Map(); // chave do pedido -> { count, until }
    let sentSeq = 0; // comandos enviados: diz se um pedido foi o último a sair
    const confirmedMarketSpend = { gold: 0, orbs: 0 };
    sniperTracker.pendingListings = new Set();
    let sniperPendingTimer = null;
    const SNIPER_PENDING_MS = 90_000;
    const sniperHitLabel = (p) => (p.kind === 'pokemon'
        ? `${p.shiny ? '★ ' : ''}${p.itemName || 'Pokémon'} Nv ${p.level || 1}`
        : `${p.itemName || `Item #${p.itemId}`} x${p.qty}`);
    const sniperPriceLabel = (p) => `${formatIntBR(p.price)} ${p.currency === 'orb' ? 'gemas' : 'gold'}`;
    const sniperPendingQtyByRule = () => {
        const out = new Map();
        for (const { purchase, released } of sniperPending.values()) {
            if (!released) out.set(purchase.ruleId, (out.get(purchase.ruleId) || 0) + Number(purchase.qty || 0));
        }
        return out;
    };
    let sniperPokemonHoldUntil = 0; // Coleção cheia: nenhuma compra de Pokémon passa, as regras só avisam até lá
    // Regra com compra sem resposta: segue avisando, mas nao compra ate confirmar ou o usuario liberar.
    const sniperHeldRules = () => {
        const out = new Set();
        for (const { purchase, expired, released } of sniperPending.values()) {
            if (expired && !released) out.add(purchase.ruleId);
        }
        return out;
    };
    // Lote antigo tem vários anúncios e preços: o histórico não diz qual linha é qual, então a pessoa confere.
    const canCheckPurchase = (entry) => entry.expired && !entry.released && !(entry.purchase.listingIds?.length > 1)
        && (entry.checks || 0) < HISTORY_RETRY_MS.length;
    /** Regras presas que o Nexo ainda vai conferir sozinho; as outras esperam a pessoa. */
    const sniperCheckingRules = () => new Set([...sniperPending.values()].filter(canCheckPurchase).map((entry) => entry.purchase.ruleId));
    const sniperRulesWithPending = () => {
        const pend = sniperPendingQtyByRule();
        const held = sniperHeldRules();
        const now = nowFn();
        return (config.sniperRules || []).map((r) => {
            const q = pend.get(r.id) || 0;
            const waiting = r.kind === 'pokemon' && now < sniperPokemonHoldUntil;
            if (q <= 0 && !waiting) return r;
            return { ...r, boughtQty: Number(r.boughtQty || 0) + q, autoBuy: r.autoBuy && !waiting && !held.has(r.id) };
        });
    };
    const accountOwner = () => String(merger.getState()?.nick || session?.nick || '').toLowerCase();
    const automaticBudgetState = (state, { includeAuction = true } = {}) => {
        if (!state) return state;
        const ts = nowFn();
        let goldHeld = [...listingExtensionRequests.values()].reduce((total, request) =>
            total + (ts - request.at < 60_000 ? request.cost : 0), confirmedMarketSpend.gold);
        for (const request of inventoryRequests.values()) goldHeld += request.cost;
        for (const request of pokemonRequests.values()) goldHeld += request.cost;
        let orbsHeld = confirmedMarketSpend.orbs + (includeAuction ? auction.pendingSpend() : 0);
        const owner = accountOwner();
        for (const { purchase, balanceRefreshed, released, owner: buyer } of sniperPending.values()) {
            if (balanceRefreshed || released || (buyer && owner && buyer !== owner)) continue;
            const amount = purchaseAmount(purchase);
            if (purchase.currency === 'orb') orbsHeld += amount;
            else goldHeld += amount;
        }
        const items = { ...state.items };
        for (const request of inventoryRequests.values()) {
            if (request.type === 'item.use') items[request.id] = Math.max(0, Number(items[request.id] || 0) - 1);
        }
        return {
            ...state,
            gold: Math.max(0, Number(state.gold || 0) - goldHeld),
            orbs: Math.max(0, Number(state.orbs || 0) - orbsHeld),
            items,
        };
    };
    const automaticGoldReserve = () => Math.max(Number(config.minGoldReserve || 0), Number(config.sniperMinGoldReserve || 0));
    const holdEvolution = (id) => { (tracker.evolveRetryAt ??= {})[id] = getSyncedNowMs() + EVOLVE_RETRY_MS; };
    /** Vence os pedidos sem resposta. A próxima decisão parte do estoque que o jogo já informou. */
    const sweepAutomationRequests = () => {
        const now = nowFn();
        const expired = (request) => Number.isFinite(request?.at) && now - request.at > REQUEST_TTL_MS;
        for (const requests of [inventoryRequests, pokemonRequests, listingExtensionRequests]) {
            for (const [key, request] of requests) if (expired(request)) requests.delete(key);
        }
        if (expired(pendingEvolution)) {
            holdEvolution(pendingEvolution.id); // sem isso o mesmo Pokémon travaria a vez dos outros a cada 2 min
            pendingEvolution = null;
        }
    };
    /**
     * O jogo recusou algo sem dizer o quê. Só libera quando não há dúvida: um único pedido em aberto, recente,
     * e nenhum outro comando enviado depois dele. No resto, a validade resolve.
     */
    const releaseRefusedRequest = () => {
        const waitingSniper = [...sniperPending.values()].some((entry) => !entry.expired && !entry.released);
        const open = [...inventoryRequests.entries()].map(([key, request]) => ({ key, request }));
        if (pendingEvolution) open.push({ key: null, request: pendingEvolution });
        if (open.length !== 1 || pokemonRequests.size || listingExtensionRequests.size || waitingSniper) return;
        const [{ key, request }] = open;
        if (request.seq !== sentSeq || nowFn() - request.at > REFUSAL_WINDOW_MS) return;
        if (key == null) {
            holdEvolution(request.id);
            pendingEvolution = null;
            return;
        }
        inventoryRequests.delete(key);
        const count = Number(buyRefusals.get(key)?.count || 0) + 1;
        buyRefusals.set(key, { count, until: nowFn() + BUY_RETRY_STEPS_MS[Math.min(count, BUY_RETRY_STEPS_MS.length) - 1] });
    };
    const reconcileAutomationRequests = (patch, state, full = false) => {
        if (!patch || !state) return;
        sweepAutomationRequests();
        if (pendingEvolution) {
            const { id, speciesId, needsStone, stoneKey, before, at } = pendingEvolution;
            const roster = patch.pokemons ?? patch.pkMud;
            const evolved = roster?.find((pk) => pk && String(pk.id) === id);
            const removed = patch.pkFora?.some((removedId) => String(removedId) === id)
                || (Array.isArray(patch.pokemons) && !evolved);
            if (removed || (evolved?.speciesId != null && Number(evolved.speciesId) !== speciesId)) {
                pendingEvolution.rosterChanged = true;
            }
            const freshItems = Object.hasOwn(patch, 'items');
            if (freshItems && (stoneKey == null || Number(state.items?.[stoneKey] || 0) < before)) {
                pendingEvolution.stockChanged = true;
            }
            const reconciled = pendingEvolution.rosterChanged && (!needsStone || pendingEvolution.stockChanged);
            const refreshed = full && Array.isArray(patch.pokemons) && (!needsStone || freshItems) && nowFn() - at >= 30_000;
            if (reconciled || refreshed) pendingEvolution = null;
        }
        if (sniperPending.size || boughtCountUnsaved) sweepSniperPending();
        const hasGold = Object.hasOwn(patch, 'gold');
        const hasOrbs = Object.hasOwn(patch, 'orbs');
        if (hasGold) confirmedMarketSpend.gold = 0;
        if (hasOrbs) confirmedMarketSpend.orbs = 0;
        for (const entry of sniperPending.values()) {
            const isOrb = entry.purchase.currency === 'orb';
            if (!(isOrb ? hasOrbs : hasGold)) continue;
            // Queda exata do valor: o jogo já descontou esta compra, reservar de novo contaria em dobro.
            const debited = isOrb && entry.orbsBefore != null && !auction.pendingSpend()
                && entry.orbsBefore - Number(state.orbs) === purchaseAmount(entry.purchase);
            if (entry.expired || debited) entry.balanceRefreshed = true;
        }
        for (const [key, request] of inventoryRequests) {
            if (!Object.hasOwn(patch, request.stock)) continue;
            const current = Number(state[request.stock]?.[request.id] || 0);
            const used = request.type === 'item.use';
            const changed = used ? current < request.before : current > request.before;
            const refreshed = full && nowFn() - request.at >= 30_000 && (used || hasGold);
            if (changed) buyRefusals.delete(key);
            if ((changed && (used || hasGold)) || refreshed) inventoryRequests.delete(key);
            else if (changed) request.stockChanged = true;
        }
        if (hasGold) {
            for (const [key, request] of inventoryRequests) if (request.stockChanged) inventoryRequests.delete(key);
            for (const [id, request] of pokemonRequests) if (request.listed) pokemonRequests.delete(id);
        }
        if (!Array.isArray(patch.pokemons) && !Array.isArray(patch.pkMud) && !Array.isArray(patch.pkFora)
            && !Array.isArray(patch.automation?.pokemonTravado)) return;
        const byId = new Map((state.pokemons || []).map((pk) => [String(pk.id), pk]));
        const locked = new Set((state.automation?.pokemonTravado || []).map(String));
        for (const [id, request] of pokemonRequests) {
            const pk = byId.get(id);
            const listed = request.type === 'market.criar' && pk?.anunciado;
            const refreshed = full && Array.isArray(patch.pokemons) && nowFn() - (request.at || 0) >= 30_000;
            if (!pk || (request.type === 'colecao.mover' && locked.has(id)) || (listed && hasGold) || refreshed) {
                pokemonRequests.delete(id);
            } else if (listed) request.listed = true;
        }
    };
    const forgetSniperPending = (key) => {
        const entry = sniperPending.get(key);
        if (!entry) return;
        sniperPending.delete(key);
        for (const id of entry.purchase.listingIds || [key]) sniperTracker.pendingListings.delete(String(id));
    };
    // O lote reserva varios anuncios: a resposta pode citar qualquer um deles.
    const findSniperPending = (id) => {
        for (const [key, { purchase }] of sniperPending) {
            if (purchase.listingIds ? purchase.listingIds.some((listingId) => String(listingId) === id) : key === id) return key;
        }
        return null;
    };
    const settleSniperPending = (key, outcome, ev = {}) => {
        const entry = sniperPending.get(key);
        if (!entry) return false;
        const p = entry.purchase;
        const currency = p.currency === 'orb' ? 'orb' : 'gold';
        const reservedQty = Math.max(1, Number(p.qty || 1));
        const reservedAmount = purchaseAmount(p);
        const eventQty = Math.max(0, Math.floor(Number(ev.qtd) || 0));
        const listingKey = String(ev.id ?? key);
        const won = outcome === 'won';
        const doneQty = won ? (eventQty || reservedQty) : (Number(p.listingQty?.[listingKey]) || reservedQty);
        // Resposta de um anuncio do lote: o resto continua reservado ate ter a propria resposta.
        const partial = (p.listingIds?.length || 1) > 1 && doneQty < reservedQty;
        const doneAmount = doneQty < reservedQty ? Math.min(reservedAmount, Math.ceil(p.price * doneQty)) : reservedAmount;
        const label = sniperHitLabel({ ...p, qty: doneQty });
        // Já contada como recusada: a confirmação da recusa não tem o que devolver nem repete o aviso.
        if (entry.refunded && !won) {
            if (!partial) forgetSniperPending(key);
            saveSpendLedger();
            return true;
        }

        if (won) {
            if (entry.refunded) spendLedger.charge(getSyncedNowMs(), currency, doneAmount);
            if (!entry.balanceRefreshed) confirmedMarketSpend[currency === 'orb' ? 'orbs' : 'gold'] += doneAmount;
            p.wonQty = Number(p.wonQty || 0) + doneQty;
            config = normalizeConfigPatch(config, {
                sniperRules: (config.sniperRules || []).map((r) => (
                    r.id === p.ruleId ? { ...r, boughtQty: Number(r.boughtQty || 0) + doneQty } : r
                )),
            });
            boughtCountUnsaved = true;
        }
        if (partial) {
            p.listingIds = p.listingIds.filter((id) => String(id) !== listingKey);
            p.qty = reservedQty - doneQty;
            p.total = reservedAmount - doneAmount;
            sniperTracker.pendingListings.delete(listingKey);
            if (!won) spendLedger.refund(entry.day, currency, doneAmount);
        } else {
            forgetSniperPending(key);
            if (!entry.refunded) spendLedger.refund(entry.day, currency, won ? reservedAmount - doneAmount : reservedAmount);
            p.pending = false;
            p.bought = Number(p.wonQty || 0) > 0;
            if (p.bought) p.qty = p.wonQty;
            p.status = p.bought ? 'comprado' : (outcome === 'lost' ? 'perdeu' : 'falhou');
        }
        saveSpendLedger();

        if (won) {
            pushLog('reward', `Sniper comprou: ${label} por ${sniperPriceLabel(p)} (${p.seller}).`, p.operationId);
        } else if (config.sniperNotifyLost === false) {
            return true;
        } else if (outcome === 'lost') {
            pushLog('warn', `Sniper perdeu o sorteio de ${label} (${sniperPriceLabel(p)}). Nada foi cobrado.`, p.operationId);
        } else {
            const motivo = ev.msg || ev.chave || '';
            pushLog('warn', `Sniper não conseguiu comprar ${label}${motivo ? `: ${motivo}` : ''}.`, p.operationId);
        }
        return true;
    };
    const needsSweep = (entry) => !entry.expired || canCheckPurchase(entry);
    const sweepSniperPending = () => {
        const now = getSyncedNowMs();
        const ruleIds = new Set((config.sniperRules || []).map((r) => r.id));
        for (const entry of sniperPending.values()) {
            const { purchase } = entry;
            if (!entry.expired && now >= entry.expireAt) {
                entry.expired = true;
                purchase.status = 'sem-resposta';
                if (ruleIds.has(purchase.ruleId) && config.sniperNotifyProgress !== false) {
                    pushLog('info', `Sniper: sem resposta da compra de ${sniperHitLabel(purchase)}. Conferindo no histórico de compras do jogo.`, purchase.operationId);
                }
            }
            if (entry.expired && !entry.released && !ruleIds.has(purchase.ruleId)) releaseSniperEntry(entry, now);
        }
        requestPurchaseCheck();
        spendLedger.prune(now);
        saveSpendLedger();
        if (sniperPendingTimer && ![...sniperPending.values()].some(needsSweep)) {
            clearInterval(sniperPendingTimer);
            sniperPendingTimer = null;
        }
    };
    // Liberada, a compra deixa de reservar, mas segue guardada: uma confirmacao tardia ainda conta na regra.
    const releaseSniperEntry = (entry, now) => {
        entry.released = true;
        entry.releasedAt = now;
        for (const id of entry.purchase.listingIds || [entry.purchase.listingId]) sniperTracker.pendingListings.delete(String(id));
    };
    const releaseSniperRule = (ruleId) => {
        const now = getSyncedNowMs();
        let released = 0;
        for (const entry of sniperPending.values()) {
            if (entry.purchase.ruleId !== ruleId || !entry.expired || entry.released) continue;
            releaseSniperEntry(entry, now);
            released += 1;
        }
        if (!released) return false;
        saveSpendLedger();
        pushLog('ok', 'Sniper: regra liberada. A quantidade reservada voltou a ficar disponível e a compra automática continua.');
        return true;
    };
    /** O jogo não fez a compra: devolve a reserva e o gasto do dia, mas uma confirmação tardia ainda conta. */
    const refuseSniperEntry = (entry, reason, { retryMs = 10 * 60_000 } = {}) => {
        const { purchase } = entry;
        const now = getSyncedNowMs();
        entry.expired = true;
        releaseSniperEntry(entry, now);
        spendLedger.refund(entry.day, purchase.currency === 'orb' ? 'orb' : 'gold', purchaseAmount(purchase));
        entry.refunded = true;
        purchase.pending = false;
        purchase.status = 'falhou';
        // O mesmo anúncio só volta a ser tentado depois deste prazo.
        for (const id of purchase.listingIds || [purchase.listingId]) sniperTracker.attemptedListings?.set(String(id), now + retryMs);
        saveSpendLedger();
        if (config.sniperNotifyLost !== false) {
            pushLog('warn', `Sniper não conseguiu comprar ${sniperHitLabel(purchase)}: ${reason}.`, purchase.operationId);
        }
    };
    /** Recusa que o jogo manda como aviso, sem dizer de qual compra: só vale com uma única compra esperando. */
    const refuseSniperPurchase = (msg) => {
        const now = getSyncedNowMs();
        const waiting = [...sniperPending.values()].filter((entry) => !entry.expired && !entry.released
            && entry.purchase.status === 'pendente' && now - Number(entry.sentAt || 0) <= REFUSAL_WINDOW_MS);
        if (waiting.length !== 1) return false;
        const refusal = readPurchaseRefusal(msg);
        if (!refusal || (!refusal.sure && serverGuard.recentCommand() !== 'market.comprar')) return false;
        if (refusal.holdMs) {
            sniperPokemonHoldUntil = nowFn() + refusal.holdMs;
            pushLog('warn', `Sniper: ${refusal.reason}. A compra automática de Pokémon volta a tentar em ${refusal.holdMs / 60_000} min.`);
        }
        refuseSniperEntry(waiting[0], refusal.reason);
        return true;
    };
    // Compra sem resposta: a tela do jogo manda conferir o histórico de compras, e o Nexo faz essa leitura sozinho.
    const PURCHASE_CHECK_TIMEOUT_MS = 30_000;
    let purchaseCheck = null; // { seq, pagina, at, keys }
    let purchaseCheckSeq = 0;
    const uncheckedPurchases = () => {
        const owner = accountOwner();
        return [...sniperPending.entries()].filter(([, entry]) => canCheckPurchase(entry)
            && (!entry.owner || !owner || entry.owner === owner));
    };
    const askPurchaseHistory = (pagina, keys) => {
        purchaseCheck = { seq: ++purchaseCheckSeq, pagina, at: nowFn(), keys };
        const sent = queueMarketQueries([{ t: 'market.historicoCompras', pagina, seq: purchaseCheck.seq }], { first: true });
        if (!sent) purchaseCheck = null;
        return sent;
    };
    /** Consulta que não resolveu: tenta mais tarde; esgotadas as tentativas, a pessoa decide. */
    const postponePurchaseCheck = (keys) => {
        for (const key of keys) {
            const entry = sniperPending.get(key);
            if (!entry || entry.released) continue;
            entry.checks = (entry.checks || 0) + 1;
            entry.nextCheckAt = nowFn() + (HISTORY_RETRY_MS[entry.checks] || 0);
            if (entry.checks < HISTORY_RETRY_MS.length) continue;
            pushLog('warn', `Sniper: não deu para confirmar a compra de ${sniperHitLabel(entry.purchase)}. A compra automática desta regra ficou pausada. Confira no jogo e use Liberar na regra.`, entry.purchase.operationId);
        }
    };
    const requestPurchaseCheck = () => {
        if (purchaseCheck) {
            if (nowFn() - purchaseCheck.at < PURCHASE_CHECK_TIMEOUT_MS) return;
            const { keys } = purchaseCheck;
            purchaseCheck = null;
            postponePurchaseCheck(keys);
        }
        if (config.economyPingOnly) return;
        const due = uncheckedPurchases().filter(([, entry]) => nowFn() >= (entry.nextCheckAt || 0));
        if (due.length) askPurchaseHistory(0, due.map(([key]) => key));
    };
    const handlePurchaseHistory = (m) => {
        if (!purchaseCheck || Number(m.seq) !== purchaseCheck.seq) return;
        const { pagina, keys } = purchaseCheck;
        purchaseCheck = null;
        const open = new Map();
        for (const key of keys) {
            const entry = sniperPending.get(key);
            if (entry && !entry.released) open.set(entry.purchase, key);
        }
        const { found, missing, older } = checkPurchases(m, [...open.keys()]);
        for (const [purchase, qtd] of found) settleSniperPending(open.get(purchase), 'won', { qtd });
        for (const purchase of missing) refuseSniperEntry(sniperPending.get(open.get(purchase)), 'ela não aparece no histórico de compras do jogo');
        if (!older.length) return;
        const olderKeys = older.map((purchase) => open.get(purchase));
        const more = Array.isArray(m.linhas) && m.linhas.length > 0 && pagina + 1 < HISTORY_MAX_PAGES;
        if (!more || !askPurchaseHistory(pagina + 1, olderKeys)) postponePurchaseCheck(olderKeys);
    };
    const ensureSniperPendingTimer = () => {
        if (sniperPendingTimer || ![...sniperPending.values()].some(needsSweep)) return;
        sniperPendingTimer = setInterval(sweepSniperPending, 5_000);
        sniperPendingTimer.unref?.();
    };
    // Pedido que nao chegou a sair: desfaz a reserva.
    const dropSniperRequest = (purchase) => {
        const key = String(purchase.listingId);
        const entry = sniperPending.get(key);
        forgetSniperPending(key);
        spendLedger.refund(entry?.day, purchase.currency === 'orb' ? 'orb' : 'gold', purchaseAmount(purchase));
        saveSpendLedger();
    };
    /** Reserva e grava antes de pedir. @returns {boolean} false quando o disco recusou (nada e comprado) */
    const registerSniperPending = (purchase) => {
        const now = getSyncedNowMs();
        const key = String(purchase.listingId);
        const day = spendLedger.charge(now, purchase.currency === 'orb' ? 'orb' : 'gold', purchaseAmount(purchase));
        // Só com uma compra em gemas por vez dá para saber de quem é a queda do saldo.
        const soleOrbSpend = purchase.currency === 'orb' && !confirmedMarketSpend.orbs && !auction.pendingSpend()
            && ![...sniperPending.values()].some((entry) => entry.purchase.currency === 'orb' && !entry.balanceRefreshed && !entry.released);
        const orbsBefore = soleOrbSpend ? Number(merger.getState()?.orbs) : null;
        sniperPending.set(key, { purchase, orbsBefore, sentAt: now, expireAt: now + SNIPER_PENDING_MS, expired: false, released: false, announced: false, owner: accountOwner(), day });
        for (const id of purchase.listingIds || [key]) sniperTracker.pendingListings.add(String(id));
        if (!saveSpendLedger()) {
            dropSniperRequest(purchase);
            return false;
        }
        ensureSniperPendingTimer();
        return true;
    };
    const marketMoney = (valor, moeda) => `${formatIntBR(valor)} ${moeda === 'orb' ? 'gemas' : 'gold'}`;
    const handleSniperMarketEvent = (kind, e) => {
        if (kind === 'marketVendido') {
            pushLog('reward', `Mercado: vendeu ${e.descricao || 'um anúncio'} por ${marketMoney(e.valor, e.moeda)}.`);
            return;
        }
        const key = e?.id != null ? findSniperPending(String(e.id)) : null;
        if (key == null) {
            if (kind === 'marketComprado' && e?.descricao) pushLog('reward', `Mercado: comprou ${e.descricao}.`);
            return;
        }
        if (kind === 'marketComprado') {
            settleSniperPending(key, 'won', e);
            return;
        }
        if (e.fase === 'entrou') {
            const entry = sniperPending.get(key);
            entry.purchase.status = 'sorteio';
            const ate = Number(e.sorteioAte || e.fechaEm || 0);
            if (ate > 0) entry.expireAt = Math.max(entry.expireAt, ate + 30_000);
            if (!entry.announced) {
                entry.announced = true;
                if (config.sniperNotifyProgress !== false) pushLog('info', `Sniper entrou no sorteio de ${sniperHitLabel(entry.purchase)}. Aguardando o resultado.`, entry.purchase.operationId);
            }
            return;
        }
        if (e.fase === 'fim') settleSniperPending(key, e.ok ? 'won' : (e.perdeu ? 'lost' : 'failed'), e);
    };
    // Quanto ainda cabe hoje (dia de Brasilia) no teto diario de cada moeda; sem teto, nao limita.
    const sniperDailyLeft = () => {
        const spent = spendLedger.spentOn(getSyncedNowMs());
        const left = (max, used) => (Number(max) > 0 ? Math.max(0, Number(max) - used) : Infinity);
        return { gold: left(config.sniperDailyMaxGold, spent.gold), orb: left(config.sniperDailyMaxOrbs, spent.orb) };
    };
    const dailyCapWarned = {};
    const warnDailyCap = (currency) => {
        const { day } = spendLedger.spentOn(getSyncedNowMs());
        const max = currency === 'orb' ? config.sniperDailyMaxOrbs : config.sniperDailyMaxGold;
        if (!currency || dailyCapWarned[currency] === `${day}|${max}`) return;
        dailyCapWarned[currency] = `${day}|${max}`;
        pushLog('warn', `Sniper: o teto diário de ${marketMoney(max, currency)} não cobre mais esta compra. As compras nesta moeda voltam amanhã ou quando você aumentar o teto.`);
    };
    const sniperFreeBalance = (currency) => {
        const wallet = automaticBudgetState(merger.getState());
        return currency === 'orb'
            ? Number(wallet?.orbs || 0) - Number(config.sniperMinOrbsReserve || 0)
            : Number(wallet?.gold || 0) - automaticGoldReserve();
    };
    let sniperDiskWarnAt = 0;
    /** Unico ponto por onde sai uma compra do Sniper. @returns {Set<string>} operacoes que nao foram enviadas */
    const sendSniperActions = ({ actions, purchases, dailyCapHit }) => {
        const unsent = new Set();
        warnDailyCap(dailyCapHit);
        for (let index = 0; index < actions.length; index++) {
            const action = actions[index];
            const purchase = purchases[index];
            const currency = purchase.currency === 'orb' ? 'orb' : 'gold';
            const overCap = purchaseAmount(purchase) > sniperDailyLeft()[currency];
            // O saldo pode ter caído entre a busca e a hora de comprar.
            const overReserve = !overCap && purchaseAmount(purchase) > sniperFreeBalance(currency);
            const registered = !overCap && !overReserve && registerSniperPending(purchase);
            if (registered && sendFrame(action.t === 'market.comprar' ? { ...action, sorteioUi: 1 } : action)) {
                // Comprado não é drop: o Destino dos drops nem olha para ele.
                if (purchase.pokemonId != null) seenDropIds.add(String(purchase.pokemonId));
                continue;
            }
            if (registered) {
                dropSniperRequest(purchase);
            } else if (overCap) {
                warnDailyCap(currency);
            } else if (overReserve) {
                pushLog('info', `Sniper: ${purchase.itemName} não foi comprado porque o saldo de agora não cobre o preço e a reserva.`);
            } else if (nowFn() - sniperDiskWarnAt >= 600_000) {
                sniperDiskWarnAt = nowFn();
                pushLog('warn', 'Sniper: compra não enviada porque não foi possível gravar a reserva no disco.');
            }
            purchase.pending = false;
            purchase.status = 'falhou';
            unsent.add(purchase.operationId);
        }
        return unsent;
    };

    // ===== Consultor de economia: base local de vendas + catálogo do jogo =====
    const ADVISOR_MAX_PAGES = 12;
    const ADVISOR_SPECIES_TTL_MS = 24 * 3_600_000;
    const ADVISOR_SPECIES_RETRY_MS = 10 * 60_000;
    let speciesRetryAt = 0;
    let speciesPartial = false;
    const marketBase = options.marketBase || getSharedMarketBase({ cwd, nowFn });
    const priceBook = createPriceBook({ cwd });
    let marketBaseLoaded = false;
    let advisorSpecies = null;
    let advisorItemNames = {};
    let advisorSpeciesLoading = false;
    let advisorTimer = null;
    let advisorSync = null; // { queue: [{tipo}], tipo, pagina, seq, waitTimer }
    let advisorSeq = 0;
    let advisorCache = { at: 0, key: '', value: null };
    const advisorOn = () => config.advisorEnabled !== false && !config.economyPingOnly;
    let marketBaseLoading = false;
    const ensureMarketBase = () => {
        if (marketBaseLoaded) return;
        marketBaseLoaded = true;
        try { marketBase.load(); } catch { /* base corrompida: começa vazia */ }
    };
    const ensureMarketBaseAsync = () => {
        if (marketBaseLoaded || marketBaseLoading) return;
        if (process.env.NODE_TEST_CONTEXT || typeof marketBase.loadAsync !== 'function') {
            ensureMarketBase();
            return;
        }
        marketBaseLoading = true;
        void marketBase.loadAsync()
            .then(() => {
                marketBaseLoaded = true;
                annotateSaleNotas();
            })
            .catch(() => { marketBaseLoaded = true; })
            .finally(() => { marketBaseLoading = false; });
    };
    const annotateSaleNotas = () => {
        if (!advisorSpecies) return;
        marketBase.annotateNotas((sale) => {
            const esp = advisorSpecies.byId.get(sale.sp);
            if (!esp || sale.iv == null) return null;
            return notaOf({ iv: sale.iv, quality: sale.q, potencia: sale.pot, shiny: Boolean(sale.sh), refino: sale.rf }, esp, advisorSpecies.ancestorsOf(sale.sp));
        });
    };
    const applySpeciesCatalog = (cat) => {
        if (!cat?.creatures?.length) return false;
        speciesPartial = false;
        const cacheKey = marketBase.speciesPath || '';
        const cachedEntry = cacheKey ? sharedSpeciesCatalogCache.get(cacheKey) : null;
        if (
            cachedEntry
            && cachedEntry.v === (cat.v ?? SPECIES_CACHE_VERSION)
            && cachedEntry.em === (Number(cat.em) || 0)
            && cachedEntry.count === cat.creatures.length
        ) {
            advisorSpecies = cachedEntry.index;
            advisorItemNames = cachedEntry.itemNames;
            annotateSaleNotas();
            return true;
        }
        advisorSpecies = buildSpeciesIndex(cat.creatures);
        advisorItemNames = cat.itemNames || {};
        if (cacheKey) {
            sharedSpeciesCatalogCache.set(cacheKey, {
                v: cat.v ?? SPECIES_CACHE_VERSION,
                em: Number(cat.em) || 0,
                count: cat.creatures.length,
                index: advisorSpecies,
                itemNames: advisorItemNames,
            });
        }
        annotateSaleNotas();
        return true;
    };
    const ensureSpeciesCatalog = async () => {
        if (advisorSpeciesLoading || nowFn() < speciesRetryAt) return;
        const cacheKey = marketBase.speciesPath || '';
        const mem = cacheKey ? sharedSpeciesCatalogCache.get(cacheKey) : null;
        if (mem && mem.v === SPECIES_CACHE_VERSION && nowFn() - mem.em < ADVISOR_SPECIES_TTL_MS) {
            if (!advisorSpecies || speciesPartial) {
                speciesPartial = false;
                advisorSpecies = mem.index;
                advisorItemNames = mem.itemNames;
                annotateSaleNotas();
            }
            return;
        }
        const cached = typeof marketBase.readSpeciesCacheAsync === 'function'
            ? await marketBase.readSpeciesCacheAsync()
            : marketBase.readSpeciesCache();
        if (!advisorSpecies && cached) applySpeciesCatalog(cached);
        if (cached && cached.v === SPECIES_CACHE_VERSION && nowFn() - (Number(cached.em) || 0) < ADVISOR_SPECIES_TTL_MS) return;
        const fetchImpl = options.fetch || globalThis.fetch;
        if (typeof fetchImpl !== 'function') return;
        advisorSpeciesLoading = true;
        try {
            const cat = await fetchSpeciesCatalog((url) => fetchImpl(url, { signal: AbortSignal.timeout(20_000) }));
            if (cat.incomplete) {
                // Faltou parte do catálogo: fica com o que já tinha, não grava e tenta de novo daqui a pouco.
                speciesRetryAt = nowFn() + ADVISOR_SPECIES_RETRY_MS;
                if (!advisorSpecies && cat.creatures.length > 100) {
                    speciesPartial = true;
                    advisorSpecies = buildSpeciesIndex(cat.creatures);
                    advisorItemNames = cat.itemNames || {};
                    annotateSaleNotas();
                }
            } else if (cat.creatures.length > 100) {
                const em = nowFn();
                marketBase.writeSpeciesCache(cat);
                applySpeciesCatalog({ ...cat, v: SPECIES_CACHE_VERSION, em });
            }
        } catch {
            // tenta de novo no próximo ciclo
        } finally {
            advisorSpeciesLoading = false;
        }
    };
    const finishAdvisorSync = () => {
        if (advisorSync?.waitTimer) clearTimeout(advisorSync.waitTimer);
        advisorSync = null;
        marketBase.markSynced(cwd, { validMs: rollSyncValidity(humanPace.rand) });
        marketBase.save();
    };
    const requestAdvisorPage = () => {
        if (!advisorSync || disposed) return;
        const online = status === 'connected' || status === 'bridge';
        if (!online) { finishAdvisorSync(); return; }
        if (advisorSync.waitTimer) clearTimeout(advisorSync.waitTimer);
        const wait = marketWaitMs();
        if (wait > 0) {
            advisorSync.waitTimer = setTimeout(requestAdvisorPage, wait);
            advisorSync.waitTimer.unref?.();
            return;
        }
        nextMarketQueryAt = nowFn() + humanPace.marketQueryGap(marketQueryGapMs);
        if (advisorSync.medias) {
            advisorSync.medias = false;
            sendFrame({ t: 'market.medias' });
            requestAdvisorPage();
            return;
        }
        advisorSync.seq = ++advisorSeq;
        sendFrame({ t: 'market.historicoGlobal', pagina: advisorSync.pagina, seq: advisorSync.seq, tipo: advisorSync.tipo });
        noteScreenSend();
        // Sem resposta em 15s: passa para o próximo tipo.
        advisorSync.waitTimer = setTimeout(() => advanceAdvisorSync(false), 15_000);
        advisorSync.waitTimer.unref?.();
    };
    const advanceAdvisorSync = (nextPage) => {
        if (!advisorSync) return;
        if (nextPage && advisorSync.pagina + 1 < ADVISOR_MAX_PAGES) {
            advisorSync.pagina += 1;
        } else {
            const next = advisorSync.queue.shift();
            if (!next) { finishAdvisorSync(); return; }
            advisorSync.tipo = next;
            advisorSync.pagina = 0;
        }
        const t = setTimeout(requestAdvisorPage, humanPace.marketQueryGap(marketQueryGapMs));
        t.unref?.();
        advisorSync.waitTimer = t;
    };
    const startAdvisorSync = ({ force = false } = {}) => {
        if (disposed || advisorSync || !advisorOn()) return false;
        if (!(status === 'connected' || status === 'bridge')) return false;
        if (!force && routineRestMs() > 0) return false;
        if (!force && inClosedArena(merger.getState())) return false;
        ensureMarketBase();
        if (!force && marketBase.syncFresh()) return false; // vale para todas as contas deste PC
        marketBase.markSynced(cwd, { validMs: rollSyncValidity(humanPace.rand) });
        marketBase.save();
        advisorSync = { medias: true, queue: ['item'], tipo: 'pokemon', pagina: 0, seq: 0, waitTimer: null };
        requestAdvisorPage();
        return true;
    };
    const handleAdvisorMarket = (m) => {
        if (m.aba === 'medias') {
            ensureMarketBase();
            marketBase.setMedias(m.medias || {}, m.dias);
            // Durante a sincronizacao, o save do fim leva as medias junto (uma regravacao da base em vez de duas).
            if (!advisorSync) marketBase.save();
            return true;
        }
        if (m.aba !== 'historicoGlobal') return false;
        ensureMarketBase();
        // Também guarda o que a pessoa abre no jogo embutido: venda vista é dado a mais na base.
        const added = marketBase.ingestHistory(m.linhas || []);
        if (added) annotateSaleNotas();
        if (!advisorSync || (m.seq != null && Number(m.seq) !== advisorSync.seq)) {
            if (added) marketBase.save();
            return true;
        }
        // Página só com vendas já guardadas: o resto também já está na base.
        advanceAdvisorSync(Boolean(m.temMais) && added > 0);
        return true;
    };
    const scheduleAdvisor = () => {
        if (advisorTimer || options.disableAdvisor) return;
        const tick = () => {
            advisorTimer = setTimeout(tick, humanPace.interval(60_000, { minFactor: 0.85, maxFactor: 1.4 }));
            advisorTimer.unref?.();
            if (disposed || !advisorOn()) return;
            if (!(status === 'connected' || status === 'bridge')) return;
            ensureMarketBase();
            void ensureSpeciesCatalog();
            startAdvisorSync();
        };
        const initialAdvisorMs = humanPace.enabled ? humanPace.startupStagger('advisor') : 20_000;
        advisorTimer = setTimeout(tick, initialAdvisorMs);
        advisorTimer.unref?.();
        if (!dropTimer) {
            const dropTick = () => {
                dropTimer = null;
                if (disposed) return;
                try { runDropRouting(); } catch (e) { pushLog('error', `Destino dos drops: ${e?.message || e}`); }
                dropTimer = setTimeout(dropTick, humanPace.interval(DROP_TICK_MS, { minFactor: 0.85, maxFactor: 1.5 }));
                dropTimer.unref?.();
            };
            dropTimer = setTimeout(dropTick, humanPace.interval(DROP_TICK_MS, { minFactor: 0.85, maxFactor: 1.5 }));
            dropTimer.unref?.();
        }
    };
    const clearAdvisorTimers = () => {
        if (advisorTimer) { clearTimeout(advisorTimer); advisorTimer = null; }
        if (dropTimer) { clearTimeout(dropTimer); dropTimer = null; }
        if (dropPumpTimer) { clearTimeout(dropPumpTimer); dropPumpTimer = null; }
        dropQueue = [];
        if (advisorSync?.waitTimer) clearTimeout(advisorSync.waitTimer);
        advisorSync = null;
    };
    const stonePriceOf = (itemId) => {
        const v = Number(marketBase.getMedias()?.itens?.[itemId]?.gold?.media);
        return Number.isFinite(v) && v > 0 ? v : null;
    };
    const planCache = new Map();
    const planOf = (pk) => {
        if (!advisorSpecies || !pk) return null;
        const k = String(pk.id);
        const sig = `${pk.speciesId}|${pk.level}|${pk.quality}|${pk.potencia}|${advisorSpecies.size}|${marketBase.version}`;
        const hit = planCache.get(k);
        if (hit?.sig === sig) return hit.plan;
        if (planCache.size > 6_000) planCache.clear(); // Depósito e Coleção param em 5.000 cada
        const plan = planFinalEvolution(pk, advisorSpecies, { pedras: lastWelcome?.pedrasEvolucao || {}, pedrasShiny: lastWelcome?.pedrasShiny || null, itemNames: catalog.itemNames || null, stonePrice: stonePriceOf });
        planCache.set(k, { sig, plan });
        return plan;
    };
    const previewAutoCollection = (rule) => {
        const safeRule = sanitizeAutoCollectionRule(rule);
        const state = merger.getState();
        if (!state?.nick || !Array.isArray(state.pokemons) || !safeRule) return null;
        const locked = new Set((state.automation?.pokemonTravado || []).map(String));
        const matches = [];
        for (const pk of state.pokemons) {
            if (!pk || pk.id == null || pk.slot != null || locked.has(String(pk.id))) continue;
            const species = advisorSpecies?.byId.get(Number(pk.speciesId));
            const criteria = [];
            if (safeRule.lendario?.on && isLegendary(species, pk.speciesId)) criteria.push('Lendário');
            if (safeRule.shiny?.on && pk.shiny) criteria.push('Shiny');
            if (safeRule.pot?.on && Number(pk.potencia ?? 1) >= safeRule.pot.min) criteria.push('Potência');
            if (safeRule.qual?.on && Number(pk.quality ?? pk.qualidade) >= safeRule.qual.min - 1e-9) criteria.push('Qualidade');
            if (safeRule.iv?.on && ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'].every((key) =>
                Number(pk.ivs?.[key] ?? 0) >= Number(safeRule.iv.min?.[key] ?? 1))) criteria.push('IV');
            if (safeRule.nota?.on || safeRule.potencial?.on) {
                const current = notaOf(pk, species, advisorSpecies?.ancestorsOf(Number(pk.speciesId)) || []);
                if (safeRule.nota?.on && current != null && current >= safeRule.nota.min - 1e-9) criteria.push('Nota');
                if (safeRule.potencial?.on && Math.max(current ?? -1, planOf(pk)?.best?.nota ?? -1) >= safeRule.nota.min - 1e-9) criteria.push('Potencial');
            }
            if (criteria.length) matches.push({ name: pk.nome || pk.name || species?.name || `#${pk.id}`, criteria });
        }
        return { count: matches.length, examples: matches.slice(0, 6), catalogLoaded: Boolean(advisorSpecies) };
    };
    const advisorNetOf = () => {
        const rules = marketRulesOf(lastWelcome);
        const dias = Math.max(rules.diasMin, Math.min(rules.diasMax, Number(config.dropListDays) || 1));
        return (price) => netOfListing(price, dias, rules);
    };
    const advisorBusyIds = (state) => {
        const houses = Array.isArray(state?.casa?.lista) ? state.casa.lista : [];
        const busyIds = getHousePokemonIds(state, houses);
        if (state?.activeId != null) busyIds.add(String(state.activeId));
        for (const pk of state?.pokemons || []) if (Number(pk?.heldItemId) === XP_SHARE_HELD_ID) busyIds.add(String(pk.id));
        for (const q of config.trainerQueue || []) if (q?.pokemonId != null) busyIds.add(String(q.pokemonId));
        for (const id of tracker.pvp?.time || []) busyIds.add(String(id));
        for (const id of tracker.pvp?.pendingSaveIds || []) busyIds.add(String(id));
        for (const id of pvpFormationIds(tracker.pvp)) busyIds.add(String(id));
        for (const id of pokemonRequests.keys()) busyIds.add(id);
        if (pendingEvolution) busyIds.add(pendingEvolution.id);
        return busyIds;
    };
    const sendPokemonDisposition = (frame, state, cost = 0) => {
        const ids = (frame?.pokemonIds || [frame?.pokemonId]).map(String);
        const busy = advisorBusyIds(state);
        const locked = new Set((state?.automation?.pokemonTravado || []).map(String));
        if (!frame || ids.some((id) => busy.has(id) || locked.has(id))) return false;
        if (cost > 0 && Number(automaticBudgetState(state)?.gold || 0) - cost < automaticGoldReserve()) return false;
        if (!sendFrame(frame)) return false;
        noteScreenSend();
        const sentAt = nowFn();
        ids.forEach((id, index) => pokemonRequests.set(id, { type: frame.t, cost: index === 0 ? cost : 0, at: sentAt }));
        return true;
    };
    const refreshDispositionPvpTeam = () => {
        const pvp = tracker.pvp ??= {};
        if (pvp.timeLoaded) return true;
        const now = nowFn();
        if (now - (pvp.dropInfoRequestedAt ?? -Infinity) >= 15_000) {
            if (!canSendPanelQuery()) {
                schedulePanelQueryRetry(() => pumpDropQueue());
                return false;
            }
            if (sendFrame({ t: 'pvp.info' })) {
                notePanelQuerySent();
                pvp.dropInfoRequestedAt = now;
            }
        }
        return false;
    };

    // ===== Nascidos de ovo: quem não chega a 3,5 na última evolução normal sai da Coleção e vai para o Depósito =====
    const hatchedEggs = createHatchedEggs();
    let hatchedCatalogAskedAt = -Infinity;
    const sortHatchedEggs = (state) => {
        if (!hatchedEggs.size) return;
        if (config.incubatorDropLowNota === false) { hatchedEggs.clear(); return; }
        if (routineRestMs() > 0) return;
        if (!Array.isArray(state?.pokemons)) return;
        const now = nowFn();
        if (!advisorSpecies) {
            if (!options.disableAdvisor && now - hatchedCatalogAskedAt >= 30_000) {
                hatchedCatalogAskedAt = now;
                void ensureSpeciesCatalog();
            }
            return;
        }
        const hatched = hatchedEggs.next({
            pokemons: state.pokemons,
            locked: new Set((state.automation?.pokemonTravado || []).map(String)),
            busy: advisorBusyIds(state),
            notaOf: (pk) => {
                const plan = planOf(pk);
                // Evolução que ainda não está no catálogo: a nota final é desconhecida, então ele fica.
                const nextId = Number(advisorSpecies.byId.get(Number(pk.speciesId))?.evolvesToId) || 0;
                return nextId && !plan?.finals?.length ? null : normalFinalNota(plan);
            },
            isProtected: (pk) => Boolean(pk.shiny) || isLegendary(advisorSpecies.byId.get(Number(pk.speciesId)), pk.speciesId),
            nowMs: now,
        });
        if (!hatched) return;
        const moveAction = { t: 'colecao.mover', pokemonId: hatched.pk.id, para: 'depot' };
        sendActions([moveAction], null, {
            automatic: true,
            onSent: () => {
                hatchedEggs.sent(hatched.pk.id, nowFn());
                seenDropIds.add(String(hatched.pk.id)); // o Destino dos drops não guarda de volta nem vende
                const nota = Math.floor(hatched.nota * 100) / 100;
                pushLog('info', `Chocadeira: ${hatched.pk.nome || hatched.pk.name || 'Pokémon'} vai para o Depósito · nota ${nota.toFixed(2).replace('.', ',')} na última evolução.`);
            },
        });
    };

    // ===== Destino dos drops: decide o que fazer com cada Pokémon novo que cai no depot =====
    const DROP_TICK_MS = 15_000;
    const DROP_STEP_MS = 2_500;
    const DROP_MAX_TRIES = 3;
    let dropTimer = null;
    let dropPumpTimer = null;
    let dropBaseline = null; // maior id já visto quando o destino começou a olhar
    const seenDropIds = new Set();
    const dropOrigin = createDropOrigin();
    const dropWaitingSince = new Map(); // id -> quando apareceu sem aviso de captura
    let dropRecent = [];
    let dropQueue = [];
    // O Depósito é arrumado de uma vez, e não a cada captura: junta de 8 a 15 drops ou espera de 20 a 45 min.
    let dropBatchLimits = rollDropBatchLimits(humanPace.rand);
    let lastDropBatchAt = 0;
    const adviseDrops = (pokemons, state) => {
        ensureMarketBase();
        return advisePokemons({
            pokemons,
            locationOf: (pk) => getPokemonLocation(pk, state),
            species: advisorSpecies,
            salesBySpecies: marketBase.salesBySpecies(),
            sacrifice: { pts: 1000 },
            nowMs: getSyncedNowMs(),
            planOf,
            stonePriceOf,
            keepNota: config.dropKeepNota,
            keepFinalMult: config.dropKeepFinalMult,
            netOf: advisorNetOf(),
        });
    };
    const releaseDropBatch = (state, byId) => {
        const waiting = dropQueue.filter((q) => !q.released);
        if (!waiting.length) return;
        const now = nowFn();
        const listed = runtimeStore.dropListTimes(state?.nick || session?.nick).length
            + dropQueue.filter((q) => q.released && q.d.action === 'anunciar').length;
        const plan = planDropBatch(waiting, {
            nowMs: now,
            limits: dropBatchLimits,
            lastBatchAt: lastDropBatchAt,
            // Com a Auto Venda do jogo ligada, quem espera para ser guardado seria vendido antes.
            immediate: !humanPace.enabled || state?.automation?.autoVendaDepot === true,
            listingsLeft: config.dropMaxListingsHour - listed,
        });
        if (!plan.release) return;
        lastDropBatchAt = now;
        dropBatchLimits = rollDropBatchLimits(humanPace.rand);
        const batch = plan.steps.flatMap((step) => step.items);
        // A decisão pode ter até 45 min: preço e configuração são conferidos de novo antes de mexer em alguém.
        const stale = batch.filter((q) => now - q.queuedAt > 60_000);
        const rows = stale.length && advisorSpecies
            ? new Map(adviseDrops(stale.map((q) => byId.get(q.entry.id)).filter(Boolean), state).map((row) => [String(row.id), row]))
            : new Map();
        const rules = marketRulesOf(lastWelcome);
        const readyAt = Math.max(...batch.map((q) => Number(q.readyAt || 0))); // o lote fica pronto junto
        for (const q of batch) {
            q.released = true;
            q.readyAt = readyAt;
            const row = rows.get(q.entry.id);
            if (!row) continue;
            // Sem vaga ou sem gold para anunciar na captura: a nova conta também não anuncia.
            const again = decideDrop(row, q.d.action === 'anunciar' ? config : { ...config, dropSellMarket: false }, rules);
            const giveAway = !['guardar', 'deixar'].includes(again.action);
            if (giveAway && !q.caught) continue; // já ia ser guardado, e segue assim
            q.d = again;
            Object.assign(q.entry, { action: again.action, reason: again.reason, price: again.price ?? null, dias: again.dias ?? null });
            if (again.action === 'deixar') {
                q.entry.skipped = true;
                pushLog('info', `Destino dos drops: ${q.entry.name} Nv ${q.entry.level} ficou no Depósito · ${again.reason}`);
            }
        }
        const chosen = new Set(batch);
        dropQueue = [...batch, ...dropQueue.filter((q) => !chosen.has(q))].filter((q) => q.d.action !== 'deixar');
    };
    const dropOn = () => advisorOn() && config.dropRouteEnabled === true;
    const DROP_VERB = { guardar: 'guardar na coleção', anunciar: 'anunciar no mercado', vender: 'vender no depot', sacrifice: 'sacrificar' };
    const pumpDropQueue = () => {
        if (dropPumpTimer || !dropQueue.length || disposed) return;
        if (!dropOn() || config.dropRouteMode !== 'auto') {
            for (const { entry } of dropQueue) entry.skipped = true;
            dropQueue = [];
            return;
        }
        if (humanCheckOpen || !['connected', 'bridge'].includes(status)) return;
        const breathWait = routineRestMs(true);
        if (breathWait > 0) {
            dropPumpTimer = setTimeout(() => { dropPumpTimer = null; pumpDropQueue(); }, breathWait);
            dropPumpTimer.unref?.();
            return;
        }
        if (inClosedArena(merger.getState())) return; // a próxima volta do Destino dos drops chama de novo
        if (!refreshDispositionPvpTeam()) return;
        const st = merger.getState();
        const byId = keepEligibleDrops(st);
        releaseDropBatch(st, byId);
        const now = nowFn();
        // O que falhou por um instante ou aguarda a primeira reacao humana espera sem segurar os outros.
        const queued = dropQueue.find((q) => q.released && !q.paced && now >= Math.max(Number(q.retryAt || 0), Number(q.readyAt || 0)));
        if (!queued) {
            const nextAt = dropQueue.reduce((min, q) => {
                if (q.paced || !q.released) return min;
                const ready = Math.max(Number(q.retryAt || 0), Number(q.readyAt || 0));
                return ready > now ? Math.min(min, ready) : min;
            }, Infinity);
            if (Number.isFinite(nextAt)) {
                dropPumpTimer = setTimeout(() => { dropPumpTimer = null; pumpDropQueue(); }, Math.max(50, nextAt - now));
                dropPumpTimer.unref?.();
            }
            return;
        }
        if (queued.d.action === 'anunciar') {
            queued.paced = true;
            paced(`anuncio:${queued.entry.id}`, () => {
                const cur = merger.getState();
                const current = keepEligibleDrops(cur);
                return dropOn() && config.dropRouteMode === 'auto' && dropQueue.includes(queued) && sendQueuedDrop(queued, cur, current);
            }, { onDrop: () => { queued.paced = false; } });
        } else {
            queued.paced = true;
            menuPace.request({
                account: paceAccount,
                key: `menu-drop:${queued.entry.id}`,
                onDrop: () => { queued.paced = false; },
                run: (delayed) => {
                    queued.paced = false;
                    if (disposed || !dropOn() || config.dropRouteMode !== 'auto' || humanCheckOpen || !['connected', 'bridge'].includes(status)) return false;
                    const cur = delayed ? merger.getState() : st;
                    const current = delayed ? keepEligibleDrops(cur) : byId;
                    return dropQueue.includes(queued) && sendQueuedDrop(queued, cur, current);
                },
            });
        }
        const dropStepMs = humanPace.enabled ? humanPace.range(2_200, 5_100, { floorMs: 2_000 }) : DROP_STEP_MS;
        dropPumpTimer = setTimeout(() => { dropPumpTimer = null; pumpDropQueue(); }, dropStepMs);
        dropPumpTimer.unref?.();
    };
    const keepEligibleDrops = (st) => {
        const busy = advisorBusyIds(st);
        for (const id of pokemonRequests.keys()) busy.delete(id); // pedido em aberto é espera, não motivo para desistir
        const locked = new Set((st?.automation?.pokemonTravado || []).map(String));
        const byId = new Map((st?.pokemons || []).filter(Boolean).map((pk) => [String(pk.id), pk]));
        dropQueue = dropQueue.filter(({ entry }) => {
            const pk = byId.get(entry.id);
            const eligible = pk && pk.slot == null && !pk.anunciado && !pk.ehTeste && !busy.has(entry.id) && !locked.has(entry.id);
            if (!eligible) entry.skipped = true;
            return eligible;
        });
        return byId;
    };
    const sendQueuedDrop = (queued, st, byId) => {
        const { d } = queued;
        const now = nowFn();
        // O jogo sacrifica até 50 por pedido: quem já está liberado para isso vai junto.
        const group = d.action !== 'sacrifice' ? [queued] : [queued, ...dropQueue.filter((q) => q !== queued && q.released && !q.paced
            && q.d.action === 'sacrifice' && now >= Math.max(Number(q.retryAt || 0), Number(q.readyAt || 0)))].slice(0, SACRIFICE_BATCH_MAX);
        const { frame, items } = frameForDropStep({ action: d.action, items: group }, byId);
        const leaving = new Set([queued, ...items]);
        dropQueue = dropQueue.filter((q) => !leaving.has(q));
        const fee = d.action === 'anunciar' ? marketRulesOf(lastWelcome).diaria * d.dias : 0;
        const sent = sendPokemonDisposition(frame, st, fee);
        if (sent) {
            noteSpacedRoutineSent(frame.t);
            if (d.action === 'anunciar') runtimeStore.noteDropListed(st?.nick || session?.nick);
        }
        for (const q of leaving) {
            const { entry } = q;
            entry.sent = sent && items.includes(q);
            if (entry.sent) {
                pushLog('info', `Destino dos drops: pedido enviado para ${DROP_VERB[q.d.action]} ${entry.name} Nv ${entry.level} · ${q.d.reason}`);
            } else if ((q.tries = (q.tries || 0) + 1) < DROP_MAX_TRIES) {
                q.retryAt = nowFn() + DROP_TICK_MS;
                dropQueue.push(q);
            } else {
                entry.skipped = true;
            }
        }
        return sent;
    };
    const runDropRouting = () => {
        if (!dropOn()) { dropBaseline = null; pumpDropQueue(); return; }
        if (!(status === 'connected' || status === 'bridge') || !advisorSpecies) return;
        const state = merger.getState();
        if (!Array.isArray(state?.pokemons)) return;
        const pokes = state.pokemons;
        const maxId = pokes.reduce((m, pk) => Math.max(m, Number(pk?.id) || 0), 0);
        // Só o que dropar depois de ligar: nada do que já estava na conta é mexido.
        // Lista ainda vazia não serve de ponto de partida: tudo o que chegasse depois pareceria drop novo.
        if (dropBaseline == null) { if (maxId > 0) dropBaseline = maxId; return; }
        const busy = advisorBusyIds(state);
        const fresh = pokes.filter((pk) => Number(pk?.id) > dropBaseline && !seenDropIds.has(String(pk.id))
            && !pk.starter && !busy.has(String(pk.id)) && getPokemonLocation(pk, state) === 'depot');
        const caughtNow = nowFn();
        const caughtIds = new Set();
        const ready = fresh.filter((pk) => {
            const id = String(pk.id);
            if (dropOrigin.isCaught(pk, caughtNow)) {
                caughtIds.add(id);
                return true;
            }
            // O aviso da captura pode chegar um pouco depois do Pokémon: espera uma volta antes de decidir.
            if (!dropWaitingSince.has(id)) dropWaitingSince.set(id, caughtNow);
            return caughtNow - dropWaitingSince.get(id) >= DROP_TICK_MS - 1_000;
        });
        for (const id of [...dropWaitingSince.keys()]) if (!fresh.some((pk) => String(pk.id) === id)) dropWaitingSince.delete(id);
        if (!ready.length) { pumpDropQueue(); return; }
        const rows = adviseDrops(ready, state);
        const rules = marketRulesOf(lastWelcome);
        const auto = config.dropRouteMode === 'auto';
        const now = nowFn();
        const listedLastHour = runtimeStore.dropListTimes(state?.nick || session?.nick).length;
        let gold = Number(automaticBudgetState(state)?.gold || 0) - dropQueue.reduce((total, { d }) =>
            total + (d.action === 'anunciar' ? rules.diaria * d.dias : 0), 0);
        for (const row of rows) {
            let d = decideDrop(row, config, rules);
            dropWaitingSince.delete(String(row.id));
            if (!['guardar', 'deixar'].includes(d.action) && !caughtIds.has(String(row.id))) {
                d = { action: 'deixar', reason: 'O jogo não avisou a captura dele: pode ser compra, leilão ou troca.' };
            }
            if (auto && d.action === 'anunciar') {
                const semVaga = listedLastHour + dropQueue.filter((q) => q.d.action === 'anunciar').length >= config.dropMaxListingsHour;
                const semGold = gold - rules.diaria * d.dias < automaticGoldReserve();
                if (semVaga || semGold) {
                    const resto = decideDrop(row, { ...config, dropSellMarket: false }, rules);
                    d = { ...resto, reason: `${semVaga ? 'Limite de anúncios por hora' : 'Sem gold para a diária do anúncio'}. ${resto.reason}` };
                } else {
                    gold -= rules.diaria * d.dias;
                }
            }
            const entry = {
                id: String(row.id), name: row.name, level: row.level, shiny: row.shiny, action: d.action, reason: d.reason,
                price: d.price ?? null, dias: d.dias ?? null, potential: row.potential, ts: now, auto, sent: false,
            };
            seenDropIds.add(entry.id);
            dropRecent.unshift(entry);
            if (auto && d.action !== 'deixar') {
                const readyAt = humanPace.enabled ? now + humanPace.dropFirstReactionDelay() : 0;
                dropQueue.push({ entry, d, readyAt, queuedAt: now, caught: caughtIds.has(entry.id) });
            }
            if (auto && d.action === 'deixar') {
                pushLog('info', `Destino dos drops: ${entry.name} Nv ${entry.level} ficou no Depósito · ${d.reason}`);
            }
        }
        dropRecent = dropRecent.slice(0, 30);
        if (seenDropIds.size > 5000) for (const k of [...seenDropIds].slice(0, 2500)) seenDropIds.delete(k);
        pumpDropQueue();
    };
    const dropSnapshot = (state) => {
        const rules = marketRulesOf(lastWelcome);
        return {
            enabled: dropOn(),
            mode: config.dropRouteMode,
            watching: dropBaseline != null,
            gameAutoSell: state?.automation?.autoVendaDepot === true,
            diaria: rules.diaria,
            taxaPct: Math.round(rules.taxaGold * 100),
            queued: dropQueue.length,
            recent: dropRecent.slice(0, 15).map((entry) => {
                if (!entry.sent || entry.action === 'vender') return entry;
                const confirmed = entry.action === 'guardar'
                    ? (state?.automation?.pokemonTravado || []).some((id) => String(id) === entry.id)
                    : entry.action === 'anunciar' && ownListings.some((listing) => String(listing.pokemonId ?? listing.pokemon?.id) === entry.id);
                return confirmed ? { ...entry, confirmed: true } : entry;
            }),
        };
    };

    // ===== Ficha do shiny: o anúncio do servidor traz só espécie e nível; o resto sai do catálogo,
    // da base de mercado e, quando o shiny é desta conta, do Pokémon de verdade.
    const RARIDADE_PT = { COMMON: 'Comum', UNCOMMON: 'Incomum', RARE: 'Raro', EPIC: 'Épico', LEGENDARY: 'Lendário', MYTHIC: 'Mítico' };
    const fmtBR = (n) => formatIntBR(n);
    // Ficha pública de um Pokémon de outro treinador: o mesmo pedido que o jogo faz ao clicar no anúncio.
    // Vai com dica:true para o jogo aberto no navegador só guardar a resposta, sem abrir janela por cima do bot.
    const publicSheetWaits = new Map();
    const publicSheetCache = new Map();
    const clearPublicSheetWaits = () => {
        for (const waiting of publicSheetWaits.values()) {
            clearTimeout(waiting.timer);
            try { waiting.resolve(null); } catch { /* ignore */ }
        }
        publicSheetWaits.clear();
    };
    const fetchPublicSheet = (trainer, pokemonId) => {
        const pid = Number(pokemonId) || 0;
        if (!pid || !trainer) return Promise.resolve(null);
        const hit = publicSheetCache.get(pid);
        if (hit && nowFn() - hit.at < 10 * 60_000) return Promise.resolve(hit.pk);
        const old = publicSheetWaits.get(pid);
        if (old) return old.promise;
        let resolveFn;
        const promise = new Promise((res) => { resolveFn = res; });
        const waiting = { promise, resolve: resolveFn, timer: null };
        waiting.timer = setTimeout(() => {
            if (publicSheetWaits.get(pid) === waiting) publicSheetWaits.delete(pid);
            resolveFn(null);
        }, 6_000);
        publicSheetWaits.set(pid, waiting);
        if (!sendFrame({ t: 'chat.verPokemon', nick: String(trainer), pokemonId: pid, dica: true })) {
            clearTimeout(waiting.timer);
            publicSheetWaits.delete(pid);
            resolveFn(null);
        }
        if (publicSheetCache.size > 60) publicSheetCache.delete(publicSheetCache.keys().next().value);
        return promise;
    };

    const STAT_ROWS = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SP.ATK'], ['spDef', 'SP.DEF'], ['speed', 'SPD']];
    const statOf = (obj, key) => {
        if (!obj || typeof obj !== 'object') return null;
        const alt = { spAtk: ['spAtk', 'spatk', 'sp_atk', 'spa'], spDef: ['spDef', 'spdef', 'sp_def', 'spd_def'], speed: ['speed', 'spd', 'vel'] }[key] || [key];
        for (const k of alt) if (Number.isFinite(Number(obj[k])) && obj[k] !== null && obj[k] !== '') return Number(obj[k]);
        return null;
    };

    const inspectShiny = async (entry = {}, { fetchRemote = false } = {}) => {
        if (!advisorSpecies) {
            try {
                const cached = marketBase.readSpeciesCache();
                if (cached) applySpeciesCatalog(cached);
            } catch { /* sem catálogo, segue com o que tiver */ }
        }
        try { ensureMarketBase(); } catch { /* base vazia */ }
        const spId = Number(entry.speciesId) || 0;
        const state = merger.getState();
        const nick = String(state?.nick || session?.nick || '').toLowerCase();
        const mine = Boolean(nick && String(entry.trainer || '').toLowerCase() === nick);
        let pk = null;
        if (mine) {
            const cands = (state?.pokemons || []).filter((p) => p?.shiny && Number(p.speciesId) === spId);
            const evolved = cands.length ? cands : (state?.pokemons || []).filter((p) => p?.shiny
                && Number(p.especieOrigem) === spId);
            pk = evolved.sort((a, b) => Number(b.id) - Number(a.id))[0] || null;
        }
        const localPk = pk;
        let remoteTried = false;
        if (!pk && fetchRemote && entry.pokemonId && entry.trainer) {
            remoteTried = true;
            pk = await fetchPublicSheet(entry.trainer, entry.pokemonId);
        }
        const esp = advisorSpecies?.byId?.get(Number(pk?.speciesId) || spId) || null;
        const level = Number(pk?.level ?? pk?.nivel ?? entry.level) || 1;
        const rows = [];
        let nota = null;
        if (pk) {
            nota = notaOf(pk, esp, advisorSpecies?.ancestorsOf?.(Number(pk.speciesId)) || []);
            if (nota != null) rows.push(['Nota', `${nota.toFixed(1)} / 10`]);
            const ivs = pk.ivs && typeof pk.ivs === 'object' ? Object.values(pk.ivs).map(Number).filter(Number.isFinite) : [];
            const ivTotal = pk.iv ?? pk.ivTotal ?? (ivs.length ? ivs.reduce((s, v) => s + v, 0) : null);
            if (ivTotal != null) rows.push(['IV', ivs.length ? `${fmtBR(ivTotal)} (${ivs.join(' / ')})` : fmtBR(ivTotal)]);
            const q = pk.quality ?? pk.qualidade;
            if (q != null) rows.push(['Qualidade', String(q)]);
            if (pk.potencia != null) rows.push(['Potência', `${pk.potencia} / 5`]);
            const nat = pk.natureza ?? pk.nature;
            if (nat) rows.push(['Natureza', String(nat)]);
            if (pk.maxHp != null) rows.push(['HP de combate', fmtBR(pk.maxHp)]);
            if (pk.poder != null) rows.push(['Poder', fmtBR(pk.poder)]);
            if (Number(pk.speciesId) !== spId && esp?.name) rows.push(['Hoje', `${esp.name} Nv ${fmtBR(level)}`]);
            if (localPk) {
                try {
                    const loc = getPokemonLocation(pk, state);
                    rows.push(['Onde está', loc === 'equipe' ? 'Equipe' : (loc === 'colecao' ? 'Coleção' : 'Depot')]);
                } catch { /* sem local */ }
            }
        }
        const stats = pk ? STAT_ROWS.map(([k, label]) => ({ key: k, label, value: statOf(pk.stats, k), iv: statOf(pk.ivs, k) }))
            .filter((r) => r.value != null || r.iv != null) : [];
        if (esp) {
            const rar = isLegendary(esp, esp.pokeId) && !['LEGENDARY', 'MYTHIC'].includes(esp.rarity) ? 'Lendário' : (RARIDADE_PT[esp.rarity] || esp.rarity);
            if (rar) rows.push(['Raridade', rar]);
            const tipos = [esp.type1, esp.type2].filter(Boolean).join(' / ');
            if (tipos) rows.push(['Tipo', tipos]);
            const bst = ['baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed'].reduce((s, k) => s + (Number(esp[k]) || 0), 0);
            if (bst) rows.push(['Status base', fmtBR(bst)]);
        }
        const base = pk || { speciesId: spId, level, shiny: true };
        const plan = esp ? planOf({ ...base, id: base.id ?? `s${spId}`, speciesId: esp.pokeId, level, shiny: true }) : null;
        const best = plan?.best;
        if (best && best.speciesId !== esp?.pokeId) {
            rows.push(['Forma final', `${best.name} Nv ${fmtBR(best.level)}${best.nota != null ? ` · nota ${best.nota.toFixed(1)}` : ''}`]);
        }
        const market = estimatePokemonPrice({ speciesId: esp?.pokeId || spId, level, shiny: true }, nota, marketBase.salesBySpecies(), { nowMs: getSyncedNowMs() });
        const pricing = pricePokemonDetailed({ ...(pk || {}), speciesId: esp?.pokeId || spId, level, shiny: true, nota }, marketBase.salesBySpecies(), advisorSpecies, { nowMs: getSyncedNowMs(), netOf: advisorNetOf() });
        if (market) {
            rows.push(['Mercado', `~${fmtBR(market.price)} ${market.currency === 'orb' ? 'gemas' : 'gold'} (${market.n} venda${market.n > 1 ? 's' : ''}, confiança ${market.confidence})`]);
        } else {
            rows.push(['Mercado', 'Sem vendas de shiny desta espécie nos últimos 30 dias']);
        }
        const myPrice = priceBook.all()[priceKeyOf(esp?.pokeId || spId, 'shiny')];
        if (myPrice) rows.push(['Seu preço', `${fmtBR(myPrice)} gemas`]);
        let hint = '';
        if (!pk) {
            if (mine && !entry.pokemonId) hint = 'Não achei este shiny entre os Pokémon da conta (pode ter sido vendido ou ainda não sincronizou).';
            else if (remoteTried) hint = 'O servidor não devolveu a ficha agora (o Pokémon pode ter sido solto, vendido ou a conta está offline).';
            else if (!entry.pokemonId) hint = 'Este anúncio é de antes da ficha completa: só a espécie e o nível foram guardados.';
            else hint = 'Ficha completa indisponível: nenhuma conta conectada para pedir ao servidor.';
        }
        return { mine, found: Boolean(pk), remote: Boolean(pk && !localPk), rows, stats, nota, hint, pricing };
    };

    /** Resumo leve do consultor para o snapshot de 1,25 s; as listas saem só por getAdvisor(). */
    const buildAdvisorLite = (state) => {
        if (!advisorOn()) return { enabled: false, drops: dropSnapshot(state) };
        ensureMarketBaseAsync();
        return {
            enabled: true,
            lite: true,
            base: marketBase.stats(),
            speciesReady: Boolean(advisorSpecies),
            syncing: Boolean(advisorSync),
            sacrificePts: Number(state?.automation?.sacrificio?.pts || 0),
            drops: dropSnapshot(state),
        };
    };
    const buildAdvisorSnapshot = (state) => {
        if (!advisorOn()) return { enabled: false };
        ensureMarketBase();
        const pokes = state?.pokemons || [];
        const key = `${marketBase.version}|${advisorSpecies?.size || 0}|${pokes.length}|${pokes.map((p) => `${p.id}:${p.speciesId ?? ''}:${p.level}:${p.slot ?? ''}:${p.shiny ? 1 : 0}:${p.potencia ?? ''}:${p.quality ?? ''}`).join(',')}|${JSON.stringify(state?.items || {})}|${state?.automation?.sacrificio?.pts || 0}|${config.dropKeepNota}|${config.dropKeepFinalMult}|${config.dropListDays}`;
        const now = nowFn();
        if (advisorCache.value && advisorCache.key === key && now - advisorCache.at < 60_000) return { ...advisorCache.value, drops: dropSnapshot(state) };
        const busyIds = advisorBusyIds(state);
        const medias = marketBase.getMedias();
        const names = { ...advisorItemNames, ...(catalog.itemNames || {}) };
        for (const it of catalog.marketItems || []) if (it?.id && it.name) names[it.id] = it.name;
        const keepIds = new Set(Object.values(ITEM_IDS).map(Number));
        const salesBySpecies = marketBase.salesBySpecies();
        const syncedNow = getSyncedNowMs();
        const netFn = advisorNetOf();
        const demandRadar = computeDemandRadar(salesBySpecies, advisorSpecies, { nowMs: syncedNow, limit: 20 });
        const pkById = new Map(pokes.filter((p) => p?.id != null).map((p) => [String(p.id), p]));
        const rawAdvisedPokes = advisePokemons({
            pokemons: pokes,
            locationOf: (pk) => getPokemonLocation(pk, state),
            species: advisorSpecies,
            salesBySpecies,
            sacrifice: state?.automation?.sacrificio || {},
            busyIds,
            nowMs: syncedNow,
            planOf,
            stonePriceOf,
            keepNota: config.dropKeepNota,
            keepFinalMult: config.dropKeepFinalMult,
            netOf: netFn,
        }).slice(0, 120);
        const enrichedPokes = rawAdvisedPokes.map((row) => {
            const rawPk = pkById.get(String(row.id)) || { speciesId: row.speciesId, level: row.level, shiny: row.shiny, nota: row.nota };
            const pricing = pricePokemonDetailed(rawPk, salesBySpecies, advisorSpecies, { nowMs: syncedNow, netOf: netFn });
            return {
                ...row,
                pricing: pricing?.market ? {
                    quickSell: pricing.market.quickSell,
                    fairMedian: pricing.market.fairMedian,
                    maxProfit: pricing.market.maxProfit,
                    currency: pricing.market.currency,
                    trendPct: pricing.market.trendPct,
                    trendDir: pricing.market.trendDir,
                    sales7d: pricing.sales7d,
                    sales30d: pricing.sales30d,
                    liquidity: pricing.liquidity,
                    highDemand: pricing.highDemand,
                } : {
                    sales7d: pricing?.sales7d || 0,
                    sales30d: pricing?.sales30d || 0,
                    liquidity: pricing?.liquidity || 'baixa',
                    highDemand: Boolean(pricing?.highDemand),
                },
            };
        });
        const value = {
            enabled: true,
            base: marketBase.stats(),
            speciesReady: Boolean(advisorSpecies),
            syncing: Boolean(advisorSync),
            sacrificePts: Number(state?.automation?.sacrificio?.pts || 0),
            demandRadar,
            items: adviseItems({ items: state?.items || {}, medias: medias?.itens || {}, names, keepIds }).slice(0, 40),
            pokemons: enrichedPokes,
        };
        advisorCache = { at: now, key, value };
        return { ...value, drops: dropSnapshot(state) };
    };

    const marketQueryGapMs = options.marketQueryGapMs ?? MARKET_QUERY_GAP_MS;
    const marketBuyWaitMs = options.marketBuyWaitMs ?? MARKET_BUY_WAIT_MS;
    const marketQueue = [];
    let marketQueueTimer = null;
    let nextMarketQueryAt = -Infinity;
    let lastListingQuery = null; // último market.listar enviado: a resposta não diz de qual busca é
    let sniperBuyTimer = null;
    const SNIPER_QUERIES = new Set(['market.itens', 'market.item', 'market.listar']);
    const marketWaitMs = () => {
        const wait = Math.max(nextMarketQueryAt - nowFn(), screenGapMs());
        if (wait <= MAX_QUEUE_WAIT_MS) return wait;
        nextMarketQueryAt = nowFn(); // o relógio do PC voltou
        return 0;
    };
    /** `onlySniper` mantém na fila as consultas de outras telas, como Meus anúncios e o histórico de compras. */
    const clearSniperTimers = ({ onlySniper = false } = {}) => {
        if (sniperTimer) {
            clearTimeout(sniperTimer);
            sniperTimer = null;
        }
        clearTimeout(marketQueueTimer);
        marketQueueTimer = null;
        clearTimeout(summaryRetryTimer);
        summaryRetryTimer = null;
        summaryAsked = false;
        summaryCache.release(paceAccount);
        const kept = onlySniper ? marketQueue.filter((entry) => !SNIPER_QUERIES.has(entry.frame.t)) : [];
        marketQueue.splice(0, marketQueue.length, ...kept);
        clearTimeout(sniperBuyTimer);
        sniperBuyTimer = null;
        actionPace.cancel(paceAccount, 'sniper');
    };
    // O resumo do Mercado é igual para todas as contas: uma pede e as outras aproveitam a mesma resposta.
    const summaryCache = options.marketQueryCache
        || (process.env.NODE_TEST_CONTEXT ? createSharedQueryCache({ now: nowFn }) : sharedMarketQueries);
    let summaryAsked = false;
    let summaryRetryTimer = null;
    const useMarketSummary = (resumo, medias) => {
        marketSummary = resumo || {};
        marketMedias = medias || null;
        if (!config.sniperEnabled || config.economyPingOnly) return;
        const wallet = automaticBudgetState(merger.getState());
        const daily = sniperDailyLeft();
        const cmds = evaluateSniperSummary({
            resumo: marketSummary,
            rules: config.sniperRules || [],
            nowMs: nowFn(),
            tracker: sniperTracker,
            budget: {
                gold: { free: Number(wallet?.gold || 0) - automaticGoldReserve(), daily: daily.gold },
                orb: { free: Number(wallet?.orbs || 0) - Number(config.sniperMinOrbsReserve || 0), daily: daily.orb },
            },
            onDailyCap: warnDailyCap,
        });
        if (!cmds.length) return;
        if (humanPace.enabled) nextMarketQueryAt = Math.max(nextMarketQueryAt, nowFn() + humanPace.sniperSummaryReadDelay());
        queueMarketQueries(cmds);
    };
    const marketOnline = () => !disposed && (status === 'connected' || status === 'bridge');
    // Fila das buscas do Mercado: uma por vez, no passo do botão Atualizar do jogo, para não mandar rajada ao servidor.
    const pumpMarketQueue = () => {
        if (marketQueueTimer) return;
        while (marketQueue.length) {
            if (!marketOnline()) {
                marketQueue.length = 0;
                return;
            }
            const wait = marketWaitMs();
            if (wait > 0) {
                marketQueueTimer = setTimeout(() => {
                    marketQueueTimer = null;
                    pumpMarketQueue();
                }, wait);
                marketQueueTimer.unref?.();
                return;
            }
            nextMarketQueryAt = nowFn() + humanPace.marketQueryGap(marketQueryGapMs);
            const { frame } = marketQueue.shift();
            if (frame.t === 'market.listar') lastListingQuery = frame;
            if (sendFrame(frame)) noteScreenSend();
        }
    };
    const queueMarketQueries = (frames, { first = false } = {}) => {
        if (config.useGameAutomations || !marketOnline()) return false;
        for (const frame of frames) {
            const key = JSON.stringify(frame);
            if (!marketQueue.some((entry) => entry.key === key)) marketQueue[first ? 'unshift' : 'push']({ key, frame });
        }
        pumpMarketQueue();
        return frames.length > 0;
    };
    const recheckSniperListing = (purchase) => {
        const rule = (config.sniperRules || []).find((r) => r.id === purchase.ruleId && r.enabled !== false);
        if (!rule) return false;
        const query = purchase.kind === 'pokemon'
            ? { ...buildPokemonListingFrame(rule), pagina: purchase.pagina || 0 }
            : { t: 'market.item', itemId: Number(purchase.itemId), moeda: purchase.currency === 'orb' ? 'orb' : 'gold' };
        return queueMarketQueries([query], { first: true }) ? 'hold' : false;
    };
    // Com operationId é o andamento de uma compra; sem, é um anúncio encontrado.
    const sniperLogOn = (log) => (log.operationId ? config.sniperNotifyProgress : config.sniperNotifyFound) !== false;
    let sniperIdleRounds = 0;
    let sniperRoundHadActivity = false;
    // Resultado de uma busca do Sniper. A compra sai depois do tempo de ler e confirmar; se a regra mudar nesse
    // meio tempo, clearSniperTimers cancela. Sobrando anúncio, a mesma busca volta para a fila.
    const deliverSniperResult = (evalRes, nextQuery) => {
        if (evalRes.hits.length > 0 || evalRes.actions.length > 0) {
            sniperRoundHadActivity = true;
            sniperIdleRounds = 0;
        }
        const deliver = () => {
            const unsent = sendSniperActions(evalRes);
            for (const lg of evalRes.logs) if (!unsent.has(lg.operationId) && sniperLogOn(lg)) pushLog(lg.kind || 'reward', lg.text, lg.operationId);
            for (const hit of evalRes.hits) {
                sniperRecentHits.unshift(hit);
                if (sniperRecentHits.length > 25) sniperRecentHits.pop();
            }
            const sent = evalRes.actions.length > unsent.size;
            if (nextQuery && sent) queueMarketQueries([nextQuery]);
            return sent;
        };
        if (!evalRes.actions.length) {
            deliver();
            actionPace.release(paceAccount, 'sniper');
            return;
        }
        // Se precisou esperar outra conta, o anúncio pode ter mudado: busca de novo antes de comprar.
        const buy = () => {
            const turn = paced('sniper', (delayed) => {
                if (!config.sniperEnabled || config.economyPingOnly) return false;
                return delayed ? recheckSniperListing(evalRes.purchases[0]) : deliver();
            });
            // Ainda não comprou: o mesmo anúncio precisa valer quando a vez chegar.
            if (turn === 'queued') sniperTracker.attemptedListings?.delete(String(evalRes.purchases[0]?.listingId));
        };
        const buyWaitMs = humanPace.marketBuyWait(marketBuyWaitMs);
        if (buyWaitMs <= 0) return void buy();
        sniperBuyTimer = setTimeout(() => {
            sniperBuyTimer = null;
            if (marketOnline()) buy();
        }, buyWaitMs);
        sniperBuyTimer.unref?.();
    };
    const requestSniperSummary = ({ force = false } = {}) => {
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline || config.economyPingOnly) return false;
        if (!force && humanCheckOpen) return false;
        if (!force && routineRestMs(true) > 0) return false;
        if (!force && marketQueue.length) return false; // a rodada anterior ainda não terminou
        if (force) {
            sniperIdleRounds = 0;
            sniperRoundHadActivity = false;
        }
        const activeRules = (config.sniperRules || []).filter(
            (r) => r && r.enabled !== false && (Number(r.maxQty || 0) === 0 || Number(r.boughtQty || 0) < Number(r.maxQty))
        );
        const hasItemRule = activeRules.some((r) => r.kind !== 'pokemon');
        const hasPokemonRule = activeRules.some((r) => r.kind === 'pokemon');
        if (!force && (!config.sniperEnabled || (!hasItemRule && !hasPokemonRule))) return false;
        const now = nowFn();
        const intervalMs = Math.max(8_000, Number(config.sniperIntervalSec || 30) * 1000);
        let sentAny = false;
        if (hasItemRule || (force && !hasPokemonRule)) {
            const effectiveCooldown = humanPace.enabled
                ? Math.max(8_000, Math.round(intervalMs * 0.82))
                : Math.max(1_000, intervalMs - 500);
            if (force || now - (sniperTracker.lastSummaryReqAt || 0) >= effectiveCooldown) {
                const shared = force ? { status: 'ask' } : summaryCache.request('itens', paceAccount, intervalMs * 0.5);
                if (shared.status === 'wait') {
                    // Outra conta acabou de pedir: olha de novo em instantes, sem repetir a consulta.
                    if (!summaryRetryTimer) {
                        summaryRetryTimer = setTimeout(() => { summaryRetryTimer = null; requestSniperSummary(); }, 4_000);
                        summaryRetryTimer.unref?.();
                    }
                } else {
                    sniperTracker.lastSummaryReqAt = now;
                    if (shared.status === 'fresh') useMarketSummary(shared.value?.resumo, shared.value?.medias);
                    else if (queueMarketQueries([{ t: 'market.itens', elementos: [], categoria: '' }])) {
                        summaryAsked = true;
                        sentAny = true;
                    }
                }
            }
        }
        if (hasPokemonRule) {
            if (!advisorSpecies && activeRules.some((rule) => rule.kind === 'pokemon' && rule.minNota > 0)) {
                void ensureSpeciesCatalog();
            }
            const pokeQueries = buildSniperPokemonQueries({
                rules: config.sniperRules || [],
                nowMs: now,
                tracker: sniperTracker,
                intervalMs,
                force,
                humanPace,
            });
            if (pokeQueries.length && queueMarketQueries(pokeQueries)) sentAny = true;
        }
        return sentAny;
    };
    const scheduleSniperTimer = () => {
        clearSniperTimers({ onlySniper: true });
        if (disposed) return;
        sniperIdleRounds = 0;
        sniperRoundHadActivity = false;
        const stepMs = Math.max(10_000, Math.min(300_000, Number(config.sniperIntervalSec || 30) * 1000));
        const scheduleNext = (delayOverride = null) => {
            if (disposed) return;
            const delay = delayOverride != null
                ? delayOverride
                : humanPace.sniperCycleMs(stepMs, { idleRounds: sniperIdleRounds });
            sniperTimer = setTimeout(() => {
                sniperTimer = null;
                if (disposed) return;
                const restMs = routineRestMs(true);
                if (restMs > 0) {
                    scheduleNext(restMs);
                    return;
                }
                if (sniperRoundHadActivity) sniperIdleRounds = 0;
                else if (config.sniperEnabled && !config.economyPingOnly) sniperIdleRounds += 1;
                sniperRoundHadActivity = false;
                requestSniperSummary({ force: false });
                scheduleNext();
            }, delay);
            sniperTimer.unref?.();
        };
        scheduleNext();
        requestSniperSummary({ force: true });
        pumpMarketQueue();
    };

    const screenContext = createScreenContext({
        nowFn,
        getState: () => merger.getState(),
        field,
        catalog,
        getPvp: () => tracker.pvp,
        feedReliable: () => !economyActive && !campoFeedDegraded,
    });
    const { codeNeeded } = screenContext;
    const getSyncedNowMs = screenContext.nowMs;
    const auction = createAuctionMonitor({
        send: (frame) => {
            if (frame.t !== 'leilao.lance') return sendFrame(frame);
            // Vez atrasada: pede a cotação de novo, e o lance sai com o mínimo atual ou nem sai.
            return paced('leilao', (delayed) => {
                if (!delayed) return sendFrame(frame);
                if (!auction.snapshot().plan) return false;
                auction.tick();
                return auction.snapshot().plan ? 'hold' : false;
            }) === 'sent';
        },
        account: () => {
            const state = status === 'connected' || status === 'bridge' ? merger.getState() : null;
            const budget = automaticBudgetState(state, { includeAuction: false });
            return budget ? { ...budget, orbs: Math.max(0, Number(budget.orbs || 0) - Number(config.sniperMinOrbsReserve || 0)) } : null;
        },
        now: getSyncedNowMs,
        log: (kind, message) => pushLog(kind, message),
        humanPace,
        onBidSkipped: () => actionPace.release(paceAccount, 'leilao'),
    });
    const clearHuntFlushTimer = () => {
        if (huntFlushTimer) {
            clearTimeout(huntFlushTimer);
            huntFlushTimer = null;
        }
    };
    const clearCampoDrainTimer = () => {
        if (campoDrainTimer) {
            clearTimeout(campoDrainTimer);
            campoDrainTimer = null;
        }
    };
    const clearTrainerCenterReturnTimer = () => {
        if (trainerCenterReturnTimer) {
            clearTimeout(trainerCenterReturnTimer);
            trainerCenterReturnTimer = null;
        }
    };
    // Conta pausada ou caída: o tick não enviaria nada e ainda gastaria as esperas (reposição, Prey) antes da volta.
    const runDelayedTick = () => {
        if (!disposed && (status === 'connected' || status === 'bridge')) runTickForState(merger.getState());
    };
    const scheduleTrainerCenterReturnTick = (delayMs = TEAM_MOVE_COOLDOWN_MS) => {
        if (disposed || trainerCenterReturnTimer) return;
        const ms = Math.max(300, Math.min(10_000, Math.ceil(Number(delayMs) || TEAM_MOVE_COOLDOWN_MS)));
        trainerCenterReturnTimer = setTimeout(() => {
            trainerCenterReturnTimer = null;
            runDelayedTick();
        }, ms);
        trainerCenterReturnTimer.unref?.();
    };
    // Troca automática de hunt espera a primeira bola em cada caído, por no máximo 8 s depois de liberada.
    // Quem já levou bola não segura, e a troca pedida pela pessoa vai na hora.
    const SWAP_BALL_HOLD_MS = 8_000;
    let swapBallHold = { slug: null, at: 0 };
    const waitForFirstBall = (state, corpses, slug) => {
        const now = getSyncedNowMs();
        if (huntWaitMs(state) > 0 || nativeBallCoversAll(state, now)) return false;
        if (!corpses.some((c) => now - (tracker.slotThrownAt?.[c.slot] ?? -Infinity) > 3_000)) return false; // o jogo reaproveita o slot
        if (swapBallHold.slug !== slug || now - swapBallHold.at > 60_000) swapBallHold = { slug, at: now };
        return now - swapBallHold.at < SWAP_BALL_HOLD_MS;
    };
    const hasFieldCatchPriority = (state = merger.getState(), { nextSlug = null, auto = false } = {}) => {
        if (state?.noCentro) return false;
        if (pendingShinies.size > 0) return true;
        const syncedNow = getSyncedNowMs();
        // O shiny já caído passa pela mesma regra de bola dos outros, logo abaixo.
        if (field.getMobs().some((m) => (config.caidosEnabled === false || !m.morto) && isCatchableShinyMob(m, syncedNow))) return true;
        if (config.caidosEnabled !== false) {
            const corpses = field.getFallenCorpses(syncedNow, config.prioritizeExpiring !== false);
            if (pendingCapture && corpses.some((c) => c.slot === pendingCapture.slot)) return true;
            if (!hasBallForCorpses(corpses, state, config, catalog.ballPrices)) return false;
            if (corpses.some((c) => c.shiny === true)) return true;
            const swapTarget = nextSlug || pendingHuntSlug;
            if (swapTarget && swapTarget !== state?.huntSlug) return auto && waitForFirstBall(state, corpses, swapTarget);
            return true;
        }
        return false;
    };
    const getCombatLockMs = (state) => screenContext.combatLockMs(state);
    const getHuntSwapLockMs = () => screenContext.huntSwapLockMs();

    const createFreshStats = (startTs = null) => ({
        startedAt: startTs,
        attacks: 0,
        heals: 0,
        revivesUsed: 0,
        playerDeaths: 0,
        kills: 0,
        xpGained: 0,
        xpTrainerGained: 0,
        goldGained: 0,
        saleGold: 0,
        spentGold: 0,
        ballsThrown: 0,
        ballUses: {},
        captures: 0,
        shiniesSeen: 0,
        shiniesCaptured: 0,
        shiniesMissed: 0,
        dropsTotal: 0,
        rareDropsCount: 0,
        killDeltaSumMs: 0,
        killDeltaCount: 0,
        lastKillAt: 0,
        pongs: 0,
    });
    let stats = createFreshStats(null);
    // Niveis ganhos na sessao: a base fica presa ao objeto stats, entao zerar a sessao zera a base junto.
    const levelBaseByStats = new WeakMap();
    const trackLevelsGained = (state) => {
        const trainerLevel = Number(state?.level || 0);
        if (!stats.startedAt || !(trainerLevel > 0)) return { trainer: 0, pokemon: 0 };
        let base = levelBaseByStats.get(stats);
        if (!base) {
            base = { trainer: trainerLevel, pokes: new Map() };
            levelBaseByStats.set(stats, base);
        }
        let pokemon = 0;
        for (const pk of state.pokemons || []) {
            if (!pk || pk.id == null || pk.slot == null) continue; // so o time ganha XP
            const lv = Number(pk.level || 0);
            if (!(lv > 0)) continue;
            const key = String(pk.id);
            const was = base.pokes.get(key);
            if (was === undefined) base.pokes.set(key, lv);
            else if (lv > was) pokemon += lv - was;
        }
        return { trainer: Math.max(0, trainerLevel - base.trainer), pokemon };
    };
    const dropCounts = new Map();
    const recentDrops = [];
    const recentRareDrops = [];
    let nextDropId = 1;
    const seenShinySlots = new Set();
    // Shiny visto e nao capturado: cada shiny vivo no campo fica pendente por slot.
    // Quando some do campo (fugiu, corpo expirou, bola falhou, troca de hunt) e nenhuma
    // captura shiny correspondente chega dentro da carencia, vira um evento de "shiny perdido".
    const SHINY_MISS_GRACE_MS = 12_000;
    const pendingShinies = new Map();
    const missedShinies = [];
    let nextMissedShinyId = 1;

    const recordSessionDrop = (rawDrop, { forceRare = false } = {}) => {
        if (!rawDrop || typeof rawDrop !== 'object') return;
        const rawId = rawDrop.itemId ?? rawDrop.id ?? null;
        const itemId = rawId != null && Number.isFinite(Number(rawId)) ? Number(rawId) : null;
        const rawName = String(rawDrop.nome ?? rawDrop.name ?? (itemId != null ? catalog.itemNames?.[itemId] : '') ?? '').trim();
        const meta = (itemId != null ? SESSION_DROP_BY_ID.get(itemId) : null) ||
            (rawName ? SESSION_DROP_BY_NAME.get(rawName.toLowerCase()) : null) ||
            null;
        const name = meta?.name || rawName || (itemId != null ? `Item #${itemId}` : '');
        if (!name) return;
        const qty = Math.max(1, Math.floor(Number(rawDrop.qtd ?? rawDrop.qty ?? 1) || 1));
        const key = meta?.key || (itemId != null ? `id:${itemId}` : `name:${name.toLowerCase()}`);
        const category = classifyDropCategory(meta, name);
        const isRare = Boolean(
            forceRare ||
            meta?.rare ||
            (category !== 'stone' && /\b(fragment|token|ticket|tm\b|bone|osso|shiny|mega|golden|ovo|egg|bike|bicicleta)\b/i.test(name))
        );
        const ts = nowFn();
        const prev = dropCounts.get(key);
        if (prev) {
            prev.qty += qty;
            prev.lastAt = ts;
        } else {
            if (dropCounts.size >= 500) {
                let oldestKey = null;
                let oldestAt = Infinity;
                for (const [k, v] of dropCounts) {
                    if (!v.rare && (v.lastAt ?? 0) < oldestAt) {
                        oldestAt = v.lastAt ?? 0;
                        oldestKey = k;
                    }
                }
                if (oldestKey !== null) dropCounts.delete(oldestKey);
            }
            dropCounts.set(key, {
                key,
                itemId: meta?.id ?? itemId,
                name,
                qty,
                area: meta?.area || category,
                category,
                rare: isRare,
                lastAt: ts,
            });
        }
        stats.dropsTotal += qty;
        if (isRare) stats.rareDropsCount += qty;
        const curSlug = merger.getState()?.huntSlug || tracker.lastHuntSlug || '';
        const huntLabel = curSlug ? (catalog.huntNames?.[curSlug] || curSlug) : '';
        if (curSlug && (category === 'stone' || isRare)) huntHistoryStore.recordDrop?.({ slug: curSlug, key, qty });
        const dropEntry = {
            id: nextDropId++,
            ts,
            time: formatLogTime(ts),
            key,
            itemId: meta?.id ?? itemId,
            name,
            qty,
            category,
            hunt: huntLabel,
            rare: isRare,
        };
        recentDrops.unshift(dropEntry);
        if (recentDrops.length > MAX_RECENT_DROPS) recentDrops.length = MAX_RECENT_DROPS;
        if (isRare) {
            recentRareDrops.unshift(dropEntry);
            if (recentRareDrops.length > MAX_RECENT_DROPS) recentRareDrops.length = MAX_RECENT_DROPS;
        }
        const hiddenCats = Array.isArray(config.dropHideCategories) ? config.dropHideCategories : [];
        const hiddenItems = Array.isArray(config.dropHideItems) ? config.dropHideItems : [];
        if (isRare && !hiddenCats.includes(category) && !hiddenItems.includes(key)) {
            pushLog('reward', `Drop: ${name} x${qty}${huntLabel ? ` (${huntLabel})` : ''}`);
        }
    };

    const logs = [];
    let nextLogId = 1;
    let ws = null;
    let pingTimer = null;
    let watchdogTimer = null;
    let reconnectTimer = null;
    let lastMsgAt = 0;
    let lastSimAt = 0;
    let reconnectAttempt = 0;
    let reconnectAt = null;
    let reconnectReason = '';
    let serverHealth = { ok: true, checkedAt: 0, note: '' };
    let seasonalDayState = null;
    let latestPityNotice = null;
    let gymState = null;
    let eventStatus = { raid: null, showdown: null, camp: null };
    let ownListings = [];
    let ownListingsAt = 0;
    let ownListingsAskedAt = -Infinity;
    const OWN_LISTINGS_REFRESH_MS = 3_600_000;
    let ownListingsRefreshMs = OWN_LISTINGS_REFRESH_MS;
    const setOwnListings = (listings) => {
        ownListings = listings;
        ownListingsAt = getSyncedNowMs();
    };
    const listingExtensionRequests = new Map();
    let raidDetailState = null;
    let lastTreinoResult = null;
    let wikiEconomyState = null;
    let guildRaidState = null;
    const sessionCapturedRolls = [];
    let sessionCapturedRollsSeq = 0;
    const sessionHighlights = { collection: 0, topCatch: 0, bestiaryTiers: 0 };
    let huntSampleWindow = null;
    const huntHistoryAccountKey = (state) => String(state?.nick || '').trim().toLowerCase();

    const extractLiveMultipliers = (st) => {
        const xpMult = Math.max(1, Number(st?.bonusXp?.pk) || 1);
        const lootMult = 1 + Math.max(0, Number(st?.bonusLootPct || 0)) / 100;
        return { xpMult, lootMult };
    };

    // Boss, Casa e Safari acontecem com a hunt ainda no estado: o que rende ou mata lá não é da hunt.
    const outsideHunt = (st) => Boolean(st?.noCentro || st?.torre || st?.boss?.arena || st?.casa?.dentro || st?.safari?.dentro);

    const startHuntSampleWindow = (st, ts) => {
        const slug = st?.huntSlug || '';
        const accountKey = huntHistoryAccountKey(st);
        const pk = (st?.pokemons || []).find((p) => p && String(p.id) === String(st?.activeId));
        if (!accountKey || !slug || !pk?.speciesId || outsideHunt(st)) {
            huntSampleWindow = null;
            return;
        }
        const { xpMult, lootMult } = extractLiveMultipliers(st);
        huntSampleWindow = {
            accountKey,
            slug: String(slug),
            speciesId: Number(pk.speciesId) || 0,
            pokemonLevel: Number(pk.level ?? pk.nivel ?? 0) || 0,
            startedAt: ts,
            kills: stats.kills,
            xpGained: stats.xpGained,
            goldGained: stats.goldGained,
            saleGold: stats.saleGold,
            spentGold: stats.spentGold,
            captures: stats.captures,
            deaths: stats.playerDeaths,
            revives: stats.revivesUsed,
            potions: stats.heals,
            xpMult,
            lootMult,
        };
    };

    const flushHuntSample = (ts, st = null, { clear = false } = {}) => {
        if (!huntSampleWindow) return;
        const w = huntSampleWindow;
        const sampleSec = Math.max(0, (ts - w.startedAt) / 1000);
        const dKills = Math.max(0, stats.kills - w.kills);
        const dDeaths = Math.max(0, stats.playerDeaths - w.deaths);
        const dRevives = Math.max(0, stats.revivesUsed - w.revives);
        if (sampleSec >= 15 && (dKills >= 15 || dDeaths > 0 || dRevives > 0)) {
            huntHistoryStore.recordSample({
                slug: w.slug,
                accountKey: w.accountKey,
                speciesId: w.speciesId,
                pokemonLevel: w.pokemonLevel,
                sampleSec,
                kills: dKills,
                xpEarned: Math.max(0, stats.xpGained - w.xpGained),
                goldEarned: Math.max(0, stats.goldGained - w.goldGained),
                goldSold: Math.max(0, stats.saleGold - w.saleGold),
                goldSpent: Math.max(0, stats.spentGold - w.spentGold),
                captures: Math.max(0, stats.captures - w.captures),
                deaths: dDeaths,
                revives: dRevives,
                potions: Math.max(0, stats.heals - w.potions),
                xpMult: w.xpMult,
                lootMult: w.lootMult,
                nowMs: ts,
            });
        }
        if (clear) huntSampleWindow = null;
        else startHuntSampleWindow(st || merger.getState(), ts);
    };
    // Pausa, queda ou troca de conexão: a amostra termina na última mensagem, sem contar o tempo parado.
    const endHuntSample = () => flushHuntSample(lastMsgAt || nowFn(), null, { clear: true });

    const syncHuntSampleWindow = (st, ts) => {
        if (!st || outsideHunt(st) || !st.huntSlug) {
            if (huntSampleWindow) flushHuntSample(ts, null, { clear: true });
            return;
        }
        const pk = (st.pokemons || []).find((p) => p && String(p.id) === String(st.activeId));
        const spId = Number(pk?.speciesId) || 0;
        if (!spId) {
            if (huntSampleWindow) flushHuntSample(ts, null, { clear: true });
            return;
        }
        if (!huntSampleWindow) {
            startHuntSampleWindow(st, ts);
            return;
        }
        const changed = huntSampleWindow.accountKey !== huntHistoryAccountKey(st)
            || huntSampleWindow.slug !== String(st.huntSlug) || huntSampleWindow.speciesId !== spId;
        const elapsedSec = (ts - huntSampleWindow.startedAt) / 1000;
        const hadDanger = (stats.playerDeaths - huntSampleWindow.deaths) > 0 || (stats.revivesUsed - huntSampleWindow.revives) > 0;
        if (changed || elapsedSec >= 300 || (hadDanger && elapsedSec >= 20)) {
            flushHuntSample(ts, st, { clear: false });
        }
    };
    let prevGymPodiumCount = null;
    let prevGymBuffPct = null;
    let gymLossSequence = 0;
    let gymLastLoss = null;
    let towerLigada = false;
    let towerInfo = null;
    let towerRanking = null;
    let towerSession = { active: false, startedAt: 0, bossesDefeated: 0, drops: [], lastSummary: null };
    let lastTowerInfoReqAt = 0;
    let lastTowerRankReqAt = 0;
    let accountTermsVersion;
    let knownTravadoIds = null;
    const recentCapturedById = new Map();
    const recentCollectionCatches = [];
    let catchSeq = 0;
    const recentCatches = [];

    const recordCollectionCatch = (entry) => {
        if (!entry || entry.notified) return;
        entry.notified = true;
        if (entry.pokemonId != null && recentCollectionCatches.some((c) => String(c.pokemonId) === String(entry.pokemonId))) {
            return;
        }
        recentCollectionCatches.unshift({
            ts: entry.ts,
            pokemonId: entry.pokemonId ?? null,
            speciesId: entry.speciesId ?? null,
            spriteDex: entry.spriteDex ?? null,
            name: entry.name || 'Pokemon',
            level: entry.level ?? '?',
            shiny: Boolean(entry.shiny),
            hunt: entry.hunt || '',
            rollParts: Array.isArray(entry.rollParts) ? entry.rollParts : [],
            details: Array.isArray(entry.details) ? entry.details : [],
        });
        if (recentCollectionCatches.length > 20) recentCollectionCatches.pop();
        sessionHighlights.collection += 1;
        pushLog('reward', [`Coleção: ${entry.name} (Nv ${entry.level})`, ...(entry.rollParts || [])].join(' · '));
    };

    const recordCapturedRoll = (pk) => {
        if (!pk || typeof pk !== 'object') return;
        sessionCapturedRolls.push({
            potencia: pk.potencia ?? pk.pot ?? 1,
            qualidade: pk.qualidade ?? pk.quality ?? 1,
            speciesId: pk.speciesId ?? pk.pokeId ?? null,
        });
        if (sessionCapturedRolls.length > 2000) {
            sessionCapturedRolls.splice(0, sessionCapturedRolls.length - 2000);
        }
        sessionCapturedRollsSeq++;
    };

    const checkGymPodiumLoss = (podiums, rawBuffPct, ts, { baseline = false } = {}) => {
        const podiumCount = podiums && typeof podiums === 'object' ? Object.keys(podiums).length : null;
        const buffPct = (typeof rawBuffPct === 'number' || (typeof rawBuffPct === 'string' && rawBuffPct.trim()))
            && Number.isFinite(Number(rawBuffPct)) && Number(rawBuffPct) >= 0 ? Number(rawBuffPct) : null;
        const buffDropped = buffPct !== null && prevGymBuffPct !== null && buffPct < prevGymBuffPct;
        const podiumLost = podiumCount !== null && prevGymPodiumCount !== null && podiumCount < prevGymPodiumCount;
        if (!baseline && (buffDropped || podiumLost)) {
            const detail = buffDropped
                ? `Bônus de ginásio caiu de ${prevGymBuffPct}% para ${buffPct}%.`
                : `Pódios de ginásio caíram de ${prevGymPodiumCount} para ${podiumCount}.`;
            gymLastLoss = { id: ++gymLossSequence, at: ts, detail };
            pushLog('warn', detail);
        }
        if (baseline || podiumCount !== null) prevGymPodiumCount = podiumCount;
        if (baseline || buffPct !== null) prevGymBuffPct = buffPct;
    };

    const buildBossRotation = (st, nowMs) => {
        const seasonalWin = getSeasonalTypeWindow(nowMs);
        const lv = Number(st?.level || 0);
        // Fichas que o jogo manda ao entrar. Sem elas, a tabela fixa serve só para mostrar.
        const playable = Array.isArray(lastWelcome?.bossesJogaveis) ? lastWelcome.bossesJogaveis.filter((b) => b?.key) : [];
        const names = new Map((Array.isArray(lastWelcome?.bossesCatalogo) ? lastWelcome.bossesCatalogo : []).map((b) => [b?.key, b?.name]));
        const regions = REGIOES_BOSS.map((reg, idx) => {
            const par = idx + 1;
            const chances = chancesBossPorPar(par);
            const bosses = BOSSES_DA_REGIAO[reg]
                .map((key, pos) => {
                    const ficha = playable.find((b) => b.key === key);
                    if (playable.length && !ficha) return null;
                    return {
                        key,
                        nome: String(names.get(key) ?? key),
                        premio: premioDoBossNoInstante(ficha?.posicao ?? pos, nowMs),
                        teamLevel: ficha?.teamLevel ?? null,
                        equipeIdeal: ficha?.equipeIdeal ?? null,
                        entrada: ficha?.entrada ?? null,
                        nivelMin: Number(ficha?.minNivelTreinador) || 300 + 350 * (idx ** 3),
                        auto: Boolean(st?.boss?.auto && st.boss.autoKey === key),
                    };
                })
                .filter(Boolean);
            const nivelMin = bosses[0]?.nivelMin ?? 300 + 350 * (idx ** 3);
            const prize = bosses[0]?.premio ?? null;
            return {
                region: reg,
                index: idx,
                key: bosses[0]?.key ?? null,
                unlocked: lv >= nivelMin,
                nivelMin,
                par,
                chances,
                chancesMaxMult: par,
                prize,
                bosses,
            };
        });
        return {
            dayKey: seasonalWin.key,
            nextAt: seasonalWin.endsAt,
            regions,
        };
    };

    const buildEvolutionReadyList = (st) => {
        const dexCapturedSet = getPokedexCapturedSet(st?.pokedex, optimisticPokedexKeys);
        return findPokedexEvolutions(
            st?.pokemons || [],
            dexCapturedSet,
            advisorSpecies,
            st?.items || {},
            {
                pedras: lastWelcome?.pedrasEvolucao || null,
                pedrasShiny: lastWelcome?.pedrasShiny || null,
                itemNames: catalog.itemNames || null,
            }
        );
    };

    const getLiveBuffsSnapshot = () => {
        const liveSnap = liveBridge.getLivesSnapshot?.() || null;
        if (!liveSnap) return null;
        return {
            ...liveSnap,
            twitchShiny: Boolean(liveSnap.twitch?.shiny || Number(liveSnap.activeBonuses?.twitch?.shiny || 0) > 0),
            kickShiny: Boolean(liveSnap.kick?.shiny || Number(liveSnap.activeBonuses?.kick?.shiny || 0) > 0),
        };
    };

    const recentShinies = [];
    const ownShinies = []; // ficha dos shinies capturados por esta conta (para o cartao na HUD)
    let lastBallThrown = null;

    // Nome do shiny: tira o prefixo "Shiny" que o jogo às vezes manda e cai no catálogo pela espécie.
    const shinyMobName = (rawName, speciesId) => {
        const clean = String(rawName || '').replace(/^\s*shiny\b[\s:-]*/i, '').trim();
        if (clean) return clean;
        const sp = speciesId != null ? catalog.pokemonNames?.[speciesId] : '';
        return sp || '';
    };

    const findRecentOwnShiny = ({ ts, pokemonId = null, speciesId = null, name = '' }) => {
        const cleanName = shinyMobName(name, speciesId).toLowerCase();
        for (const item of ownShinies) {
            if (Math.abs(Number(ts || 0) - Number(item.ts || 0)) >= 15_000) continue;
            if (pokemonId != null && item.pokemonId != null && String(item.pokemonId) === String(pokemonId)) return item;
            if (speciesId != null && item.speciesId != null && Number(item.speciesId) === Number(speciesId)) return item;
            const itemName = shinyMobName(item.name, item.speciesId).toLowerCase();
            if (cleanName && itemName && itemName === cleanName) return item;
        }
        return null;
    };

    const recordMissedShiny = (pending, ts) => {
        const curSlug = merger.getState()?.huntSlug || '';
        const name = shinyMobName(pending.name, pending.speciesId)
            || (pending.speciesId != null ? `#${pending.speciesId}` : '');
        stats.shiniesMissed = Number(stats.shiniesMissed || 0) + 1;
        missedShinies.unshift({
            id: nextMissedShinyId++,
            ts,
            seenAt: pending.seenAt,
            name,
            level: pending.level ?? null,
            hunt: curSlug ? (catalog.huntNames?.[curSlug] || curSlug) : '',
            ballId: pending.ballId ?? null,
        });
        if (missedShinies.length > 10) missedShinies.pop();
        const ballTxt = pending.ballId ? `, escapou da ${BALL_LABELS[pending.ballId] || `bola #${pending.ballId}`}` : '';
        const levelTxt = pending.level ? ` (Nv ${pending.level})` : '';
        pushLog('shiny-miss', name
            ? `Shiny visto e não capturado: ${name}${levelTxt}${ballTxt}`
            : `Shiny visto não capturado${levelTxt}${ballTxt}`);
    };

    const isNonWildScene = (state, msg = null) => {
        const sc = field.getScene?.();
        return Boolean(
            msg?.centro ||
            msg?.casa ||
            msg?.sl != null ||
            sc?.centro ||
            sc?.casa ||
            sc?.pracaTag != null ||
            state?.noCentro === true ||
            state?.casa?.dentro === true ||
            state?.boss?.arena
        );
    };

    const resolveShinyCapture = (name, slot = null) => {
        if (slot != null && pendingShinies.has(slot)) {
            pendingShinies.delete(slot);
            return;
        }
        let best = null;
        for (const [s, p] of pendingShinies) {
            const sameName = name && p.name && p.name === name;
            const score = (sameName ? 2 : 0) + (p.goneAt ? 1 : 0);
            if (!best || score > best.score || (score === best.score && p.seenAt < best.p.seenAt)) {
                best = { slot: s, p, score };
            }
        }
        if (best) pendingShinies.delete(best.slot);
    };

    const scanShinyField = (ts) => {
        const st = merger.getState();
        const nonWild = isNonWildScene(st);
        const mysticSlot = st?.mistico?.slot ?? null;
        const bossSlot = st?.boss?.arena?.slot ?? null;
        const live = new Map();
        if (!nonWild) {
            for (const mob of field.getMobs?.() ?? []) {
                if (!isWildCampoMob(mob) || !mob.shiny) continue;
                if (mysticSlot != null && mob.slot === mysticSlot) continue;
                if (bossSlot != null && mob.slot === bossSlot) continue;
                if (mob.morto && !(Number(mob.expiraEm || 0) > ts)) continue;
                live.set(mob.slot, mob);
            }
        }
        const activeSlotKeys = new Set();
        for (const [slot, mob] of live) {
            const slotKey = `slot:${slot}`;
            activeSlotKeys.add(slotKey);
            const p = pendingShinies.get(slot);
            const mobName = shinyMobName(mob.nome, mob.speciesId);
            if (!p || (p.name && mobName && p.name !== mobName)) {
                if (p) recordMissedShiny(p, ts);
                pendingShinies.set(slot, { seenAt: ts, name: shinyMobName(mob.nome, mob.speciesId), speciesId: mob.speciesId ?? null, level: mob.level ?? null, goneAt: 0 });
                seenShinySlots.add(slotKey);
                stats.shiniesSeen += 1;
            } else {
                p.goneAt = 0;
                if (!p.name && mobName) p.name = mobName;
                if (p.speciesId == null && mob.speciesId != null) p.speciesId = mob.speciesId;
                if (p.level == null && mob.level != null) p.level = mob.level;
                if (!seenShinySlots.has(slotKey)) {
                    seenShinySlots.add(slotKey);
                    stats.shiniesSeen += 1;
                }
            }
        }
        for (const oldKey of [...seenShinySlots]) {
            if (!activeSlotKeys.has(oldKey)) seenShinySlots.delete(oldKey);
        }
        // Fora do campo (centro, casa, praça, arena) a lista de mobs some; isso não quer dizer que o shiny fugiu.
        // A contagem fica parada e recomeça do zero quando o bot volta ao campo.
        if (nonWild) {
            for (const p of pendingShinies.values()) p.goneAt = 0;
            return;
        }
        for (const [slot, p] of [...pendingShinies]) {
            if (live.has(slot)) continue;
            if (!p.goneAt) p.goneAt = ts;
            // bola jogada no shiny reinicia a carencia: a proxima tentativa ainda pode capturar
            if (ts - Math.max(p.goneAt, p.touchAt || 0) >= SHINY_MISS_GRACE_MS) {
                pendingShinies.delete(slot);
                recordMissedShiny(p, ts);
            }
        }
    };
    const LOG_REPEAT_WINDOW_MS = 120_000;
    const pushLog = (kind, text, operationId) => {
        const ts = nowFn();
        const k = String(kind || 'info');
        const t = String(text || '');
        // Mesma linha de rotina repetida em sequência (salvar config, reconexão) vira um contador
        // na linha que já existe, em vez de encher a Atividade. Shiny, erro e bônus sempre entram.
        const last = logs[logs.length - 1];
        if (last && !operationId && !last.operationId && (k === 'info' || k === 'ok') && last.kind === k && last.text === t
            && ts - (last.lastTs || last.ts) < LOG_REPEAT_WINDOW_MS) {
            last.repeat = (last.repeat || 1) + 1;
            last.lastTs = ts;
            return;
        }
        logs.push({
            ...(operationId ? { operationId } : {}),
            id: nextLogId++,
            ts,
            time: formatLogTime(ts),
            kind: k,
            text: t,
        });
        if (logs.length > MAX_LOGS) {
            logs.splice(0, logs.length - MAX_LOGS);
        }
    };
    if (needsBossConfirm(savedConfig) && config.autoBossEnabled !== true) {
        pushLog('warn', 'O Auto-Boss foi desligado nesta atualização: agora ele desafia de verdade e gasta Boss Tokens. Para usar, confira a reserva em Rotinas e ligue de novo.');
        try { persistConfig(configPath, config); } catch { /* avisa de novo na próxima abertura */ }
    }
    if (configUnreadable) {
        pushLog('warn', configUnreadable.recovered
            ? `A configuração salva estava ilegível e foi recuperada da última cópia boa. O arquivo estragado ficou em ${configUnreadable.backup}.`
            : `A configuração salva estava ilegível e voltou ao padrão. Cópia guardada em ${configUnreadable.backup}.`);
    }

    if (ledgerUnreadable) {
        pushLog('warn', ledgerUnreadable.recovered
            ? 'O registro de compras pendentes do Sniper estava ilegível e foi recuperado da última cópia boa.'
            : 'O registro de compras pendentes do Sniper estava ilegível. Confira no jogo as últimas compras antes de deixar a compra automática ligada.');
    }
    for (const { purchase, released } of sniperPending.values()) {
        if (released) continue;
        for (const id of purchase.listingIds || [purchase.listingId]) sniperTracker.pendingListings.add(String(id));
        sniperRecentHits.unshift(purchase);
    }
    sniperRecentHits.length = Math.min(25, sniperRecentHits.length);
    if (sniperPending.size) {
        sweepSniperPending();
        ensureSniperPendingTimer();
    }

    const liveBridge = createLiveRewardsBridge({
        getConfig: () => config,
        onLog: pushLog,
        liveRunner: options.liveRunner,
        liveDisposer: options.liveDisposer,
        intervalMs: options.liveIntervalMs ?? LIVE_CYCLE_INTERVAL_MS,
        incomeFile: (options.persistRuntimeState ?? !process.env.NODE_TEST_CONTEXT) ? resolve(cwd, LIVE_INCOME_FILE) : null,
    });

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

    const clearReconnectTimer = () => {
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }
        reconnectGate.cancel(paceAccount);
        reconnectAt = null;
        reconnectReason = '';
    };

    const clearHuntGuideConfirmTimer = () => {
        if (huntGuideConfirmTimer) {
            clearTimeout(huntGuideConfirmTimer);
            huntGuideConfirmTimer = null;
        }
    };

    const scheduleHuntGuideConfirm = () => {
        if (disposed || huntGuideConfirmTimer) return;
        const baseMs = Number(options.huntGuideIntervalMs ?? 30_000);
        const delayMs = Math.min(1500, Math.max(20, Math.floor(baseMs / 2)));
        huntGuideConfirmTimer = setTimeout(() => {
            huntGuideConfirmTimer = null;
            if (!disposed) void checkHuntGuide();
        }, delayMs);
        huntGuideConfirmTimer.unref?.();
    };

    const clearHuntGuideTimer = () => {
        clearHuntGuideConfirmTimer();
        if (huntGuideTimer) {
            clearTimeout(huntGuideTimer);
            huntGuideTimer = null;
        }
    };

    const ensureHuntGuideTimer = () => {
        if (disposed || huntGuideTimer) return;
        const baseMs = Number(options.huntGuideIntervalMs ?? 30_000);
        const nextMs = humanPace.enabled
            ? humanPace.interval(baseMs, { minFactor: 0.85, maxFactor: 1.4, floorMs: Math.min(baseMs, 20_000) })
            : baseMs;
        huntGuideTimer = setTimeout(() => {
            huntGuideTimer = null;
            if (disposed) return;
            void checkHuntGuide();
            ensureHuntGuideTimer();
        }, Math.max(20, nextMs));
        huntGuideTimer.unref?.();
    };

    const closeSocketQuietly = (code = 1000, reason = 'client stop') => {
        auction.interrupt('a conexão foi trocada');
        clearStartupTimers();
        dropWaitingActions();
        const current = ws;
        ws = null;
        clearSocketTimers();
        tracker.pendingTimedEntryUntil = 0;
        if (connectionMode !== 'browser-bridge') {
            clearHuntGuideTimer();
        }
        if (current && (current.readyState === 0 || current.readyState === 1)) {
            try {
                current.close(code, reason);
            } catch {
                // socket ja encerrando
            }
        }
    };

    const closeBridgeQuietly = () => {
        endHuntSample();
        auction.interrupt('a conexão foi trocada');
        clearStartupTimers();
        dropWaitingActions();
        clearHuntGuideTimer();
        huntGuideStatus = null;
        huntGuideSwapAt = null;
        huntGuideTarget = null;
        huntGuideRequest = null;
        if (bridgeAbortCtrl) {
            try { bridgeAbortCtrl.abort(); } catch { /* ignore */ }
            bridgeAbortCtrl = null;
        }
        const currentBridge = activeBridge;
        activeBridge = null;
        if (currentBridge) {
            try { currentBridge.close(); } catch { /* ignore */ }
        }
    };

    // Única saída de comandos para o jogo. Com as automações do jogo em uso, nada passa daqui.
    // E nada que a tela do jogo recusaria também passa (screen-rules.mjs).
    let cancelBatchTimer = null;
    let towerChoiceTimer = null;
    const towerChoiceWaitMs = options.towerChoiceWaitMs ?? TOWER_CHOICE_WAIT_MS;
    const screenNoticeAt = new Map();
    const huntWaitMs = (state) => Math.max(screenContext.huntWaitMs(state), serverGuard.waitMs('hunt.select'));
    // Só a troca automática (com origem) espera; a hunt que a pessoa escolhe vai na hora.
    const topCatchSwapWaitMs = (origin) => (origin && config.farmObjective === 'topcatch'
        ? Math.max(0, topCatchSwapReadyAt - nowFn())
        : 0);
    // byClick: clique da pessoa numa automação do jogo, o único envio que passa com elas em uso.
    const sendFrame = (frame, { byClick = false } = {}) => {
        if (!frame || (config.useGameAutomations && !(byClick && SWITCH_FRAMES.has(frame.t)))) return false;
        const oncePer = (key, ms) => {
            if (nowFn() - (screenNoticeAt.get(key) ?? -Infinity) < ms) return false;
            screenNoticeAt.set(key, nowFn());
            return true;
        };
        if (commandCatalog?.status(frame.t) === 'missing') {
            if (oncePer(`sumiu-${frame.t}`, personActing || byClick ? 2_000 : 30 * 60_000)) pushLog('warn', `O jogo não tem mais a ação "${frame.t}". O Nexo não enviou o comando.`);
            return false;
        }
        const refusal = screenContext.refusal(frame);
        if (refusal) {
            // PvP e código dependem da pessoa resolver no jogo: repetir a cada minuto só encheria a Atividade.
            const quietMs = /^(pvp-|codigo$)/.test(refusal.code) ? 30 * 60_000 : 60_000;
            if (refusal.text && nowFn() - (screenNoticeAt.get(refusal.code) ?? -Infinity) >= quietMs) {
                screenNoticeAt.set(refusal.code, nowFn());
                pushLog('warn', refusal.text);
            }
            return false;
        }
        const held = serverGuard.refusal(frame.t, { automatic: !personActing });
        if (held) {
            const noticeKey = `servidor-${held.code}`;
            const text = held.code === 'rate'
                ? 'Muitos comandos em poucos segundos: o Nexo segurou os próximos por alguns instantes.'
                : (held.code === 'wait' && personActing ? `O jogo pediu para esperar mais ${Math.ceil(held.ms / 1000)} s antes de repetir essa ação.` : '');
            if (text && nowFn() - (screenNoticeAt.get(noticeKey) ?? -Infinity) >= (personActing ? 2_000 : 5 * 60_000)) {
                screenNoticeAt.set(noticeKey, nowFn());
                pushLog('warn', text);
            }
            return false;
        }
        let sent = false;
        if (connectionMode === 'browser-bridge' && activeBridge && activeBridge.isReady()) {
            sent = activeBridge.send(frame);
        } else if (ws && ws.readyState === 1) {
            ws.send(JSON.stringify(frame));
            sent = true;
        }
        if (sent) {
            sentSeq += 1;
            dropWaitingAction(frame);
            screenContext.noteSent(frame);
            serverGuard.noteSent(frame.t, { automatic: !personActing });
            // Campo diferente é só suspeita: o comando sai do mesmo jeito.
            if (commandCatalog?.fieldIssue(frame) && oncePer(`campos-${frame.t}`, 24 * 60 * 60_000)) {
                pushLog('warn', `O jogo mudou a ação "${frame.t}". O Nexo continua enviando, mas ela pode falhar até sair uma atualização.`);
            }
        }
        return sent;
    };

    /** Equipe de Raid pedida pela pessoa: a escalação automática espera a resposta do jogo em vez de mandar outra por cima. */
    const saveRaidTeam = (pokemonIds) => {
        if (!sendFrame({ t: 'raid.equipe', pokemonIds })) return false;
        tracker.nextRaidTeamRequestAt = Math.max(Number(tracker.nextRaidTeamRequestAt || 0), getSyncedNowMs() + 60_000);
        return true;
    };
    /** Cura do jogo: o pacote troca todas as opções de uma vez, então é montado com o estado da hora do envio. */
    const sendAutoSet = () => {
        if (gameSwitch.holdsAutoSet()) return false; // levaria o valor antigo do que a pessoa acabou de clicar
        const state = merger.getState();
        const now = getSyncedNowMs();
        const frame = refreshAutoSet({ state, config, catalog, tracker, nowMs: now });
        noteHealNews();
        if (!frame) return false;
        const { on, order } = describeAutoSet(frame, state);
        if (!sendFrame(frame)) return false;
        noteAutoSetSent(tracker, frame, state, now);
        for (const name of on) pushLog('info', `Cura do jogo: o Nexo ligou ${name}.`);
        if (order) pushLog('info', 'Cura do jogo: o Nexo ajustou a ordem das poções.');
        return true;
    };
    const noteHealNews = () => {
        for (const id of (tracker.healNews || []).splice(0)) {
            if (id === POTION_ORDER.id) pushLog('info', 'Cura do jogo: a ordem das poções foi mudada no jogo, e o Nexo não mexe nela.');
            else pushLog('info', `Cura do jogo: você desligou ${HEAL_ITEMS.find((item) => item.id === id).name} no jogo, e o Nexo não religa.`);
        }
    };
    let pvpRotation = null; // Rodízio PvP como o jogo mandou por último
    let gameAlerts = createGameAutomationAlerts({ now: getSyncedNowMs });
    let vipCheckedAt = -Infinity;
    let vipNotice = null;
    const switchedAt = new Map(); // automação -> último clique confirmado
    const gameSwitch = createGameAutomationSwitch({
        getState: () => merger.getState(),
        now: nowFn,
        serverNow: getSyncedNowMs,
        replyMs: options.gameSwitchReplyMs,
        batchGapMs: options.gameSwitchGapMs,
        getRotation: () => pvpRotation,
        send: (frame) => sendFrame(frame, { byClick: true }),
        onSent: (id) => {
            if (id !== 'pokebola') return;
            // A escolha de agora vale mais que a guardada para devolver depois.
            tracker.restoreAutoBall = false;
            tracker.savedAutoBall = null;
            tracker.autoBallRestoreSent = false;
            tracker.autoBallRestoreTries = 0;
            saveRuntimeTracker();
        },
        onSettled: (id, on, name) => {
            switchedAt.set(id, nowFn());
            pushLog('ok', `Automação do jogo ${on ? 'ligada' : 'desligada'}: ${name}.`);
            if (!isHealId(id)) return;
            restoreRuntimeTracker(merger.getState());
            // Desligada por clique é escolha da pessoa, igual a desligar na tela do jogo.
            if (on) delete tracker.nativeHealOff?.[id];
            else (tracker.nativeHealOff ??= {})[id] = true;
            (tracker.nativeHealSeen ??= {})[id] = on;
            saveRuntimeTracker();
        },
        onFailed: (name, refused) => pushLog('warn', refused
            ? `O jogo recusou a mudança em ${name}.`
            : `O jogo não confirmou a mudança em ${name}. Nada foi repetido.`),
    });
    const switchGameAutomation = (payload) => {
        const reason = status === 'connected' || status === 'bridge' ? gameSwitch.request(payload) : 'conexao';
        if (!reason) return true;
        if (reason === 'conexao') pushLog('warn', 'Para mudar as automações do jogo, a conta precisa estar conectada.');
        else if (!['pedido', 'pendente', 'envio'].includes(reason)) {
            const why = reason === 'confirmar' ? 'faltou a sua confirmação.' : `${reason[0].toLowerCase()}${reason.slice(1)}`;
            pushLog('warn', `Automação do jogo não mudada (${gameAutomation(payload.id).name}): ${why}`);
        }
        return false;
    };
    /** O jogo avisou algo de uma automação dele. O que a pessoa acabou de mudar pelo botão não é notícia. */
    const noteGameEvent = (e, kind) => {
        const id = readGameAutomationEvent(e, getSyncedNowMs())?.id;
        if (!id || gameSwitch.isPending(id) || nowFn() - (switchedAt.get(id) ?? -Infinity) < 10_000) return;
        const notice = gameAlerts.note(e);
        // Estes dois já têm aviso próprio logo adiante.
        if (notice && kind !== 'autoHuntForteDemais' && kind !== 'autoHuntSemItens') pushLog('warn', notice.text);
    };
    /** Pausas e VIP das automações do jogo, conferidos a cada estado. */
    const syncGameAlerts = (state) => {
        if (!state?.automation || typeof state.automation !== 'object') return;
        const items = gameAutomationSwitches(state);
        for (const text of gameAlerts.sync(state, items)) pushLog('warn', text);
        if (nowFn() - vipCheckedAt < 60_000 && nowFn() >= vipCheckedAt) return;
        vipCheckedAt = nowFn();
        const before = vipNotice?.code;
        vipNotice = vipEnding({ state, items, nowMs: getSyncedNowMs() });
        if (vipNotice && vipNotice.code !== before) pushLog('warn', vipNotice.text);
    };
    /** Avisa quando uma automação do jogo assume (ou devolve) uma tarefa que o Nexo também faz. */
    const noteGameTakeovers = (state) => {
        if (!state?.automation) return;
        const before = tracker.gameTakeovers || [];
        const current = gameTakeovers(config, state, getSyncedNowMs());
        tracker.gameTakeovers = current;
        for (const { id, name } of current) if (!before.some((b) => b.id === id)) pushLog('info', `${name}: a automação do jogo está ligada, e o Nexo parou de fazer a mesma coisa.`);
        for (const { id, name } of before) {
            if (!current.some((c) => c.id === id) && !gameOwns(state, id, getSyncedNowMs())) pushLog('info', `${name}: a automação do jogo não está mais valendo, e o Nexo voltou a cuidar disso.`);
        }
    };
    const savePvpTeam = (frame) => {
        if (frame.t === 'pvp.formacao.usar') return sendFrame(frame);
        if (!Array.isArray(frame.pokemonIds) || frame.pokemonIds.some((id) => pokemonRequests.has(String(id)))) return false;
        if (!sendFrame(frame)) return false;
        (tracker.pvp ??= {}).pendingSaveIds = frame.pokemonIds;
        return true;
    };
    /** Equipe de PvP pedida pela pessoa: usa uma formação já montada ou edita a que está em campo. */
    const requestPvpTeam = (pokemonIds, casas) => {
        if (!Array.isArray(pokemonIds) || !pokemonIds.length) return false;
        const now = getSyncedNowMs();
        const plan = planPvpTeam(tracker.pvp, { pokemonIds, casas: casas || {} }, now);
        if (plan.kind === 'send') return savePvpTeam(plan.frame);
        if (plan.kind === 'same') {
            pushLog('info', 'PvP: essa formação já está em campo.');
            return true;
        }
        if (plan.kind === 'unknown') {
            sendFrame({ t: 'pvp.info' });
            pushLog('warn', 'PvP: as formações ainda não chegaram do jogo. Tente de novo em alguns segundos.');
            return false;
        }
        const minutes = Math.ceil((plan.until - now) / 60_000);
        pushLog('warn', minutes > 0
            ? `PvP: a formação em campo só pode ser editada daqui a ${minutes} min.`
            : 'PvP: nenhuma formação livre para editar agora.');
        return false;
    };

    const ensureCurrentTopCatchWeek = () => {
        const syncedNow = getSyncedNowMs();
        const currentWeek = getTopCatchWeekKey(syncedNow);
        if (topCatchState.week && (topCatchState.week < currentWeek || getTopCatchWeekWindow(topCatchState.week, syncedNow).ending)) {
            topCatchState.keys.clear();
            topCatchState.loaded = false;
            topCatchState.ini = false;
            topCatchState.count = 0;
            topCatchState.lastMinute = 0;
            topCatchState.paidMilestone = 0;
            topCatchState.lastRequestedAt = 0;
            topCatchState.rankingRequestedAt = 0;
            topCatchState.rankingRows = null;
            topCatchState.rankingFetchedAt = 0;
            topCatchState.week = currentWeek;
            objectiveRotateFromSlug = null;
            if (config.farmObjective === 'topcatch') objectiveTargetSlug = null;
            return true;
        }
        return false;
    };

    const syncTopCatchFromState = (state) => {
        const snap = state?.topCatch;
        if (!snap || typeof snap !== 'object') return;
        ensureCurrentTopCatchWeek();
        const currentWeek = getTopCatchWeekKey(getSyncedNowMs());
        const week = typeof snap.s === 'string' && snap.s ? snap.s : null;
        if (week && (week < currentWeek || (topCatchState.week && week < topCatchState.week))) return;
        if (week && topCatchState.week && week > topCatchState.week) {
            topCatchState.keys.clear();
            topCatchState.loaded = false;
            topCatchState.count = 0;
            topCatchState.lastMinute = 0;
            topCatchState.paidMilestone = 0;
            topCatchState.lastRequestedAt = 0;
            topCatchState.rankingRequestedAt = 0;
            topCatchState.rankingRows = null;
            topCatchState.rankingFetchedAt = 0;
            objectiveRotateFromSlug = null;
        }
        if (week) topCatchState.week = week;
        topCatchState.ini = Boolean(snap.ini);
        if (Number.isFinite(Number(snap.n))) topCatchState.count = Math.max(0, Number(snap.n));
        if (Number.isFinite(Number(snap.m))) topCatchState.lastMinute = Math.max(0, Number(snap.m));
        if (Number.isFinite(Number(snap.r))) topCatchState.paidMilestone = Math.max(0, Number(snap.r));
        if (topCatchState.ini && topCatchState.count === 0) {
            topCatchState.loaded = true;
        }
    };

    const requestTopCatchSync = ({ force = false, includeRanking = true, includeList = true } = {}) => {
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline || config.economyPingOnly) return false;
        const manualForce = Boolean(force && personActing);
        if (!manualForce && routineRestMs() > 0 && config.farmObjective !== 'topcatch') return false;
        ensureCurrentTopCatchWeek();
        const state = merger.getState();
        if (!force && !state?.topCatch && config.farmObjective !== 'topcatch') return false;
        const now = nowFn();
        let sent = false;
        const canReqTc = force
            ? (now - topCatchState.lastRequestedAt >= 2_000)
            : (now >= (topCatchState.nextRequestAt || 0));
        if (includeList && canReqTc) {
            if (!canSendPanelQuery(manualForce)) {
                schedulePanelQueryRetry(() => requestTopCatchSync({ force, includeRanking }));
                return false;
            }
            if (sendFrame({ t: 'topcatch.pedir' })) {
                notePanelQuerySent();
                topCatchState.lastRequestedAt = now;
                const tcBase = topCatchState.loaded ? 120_000 : 8_000;
                topCatchState.nextRequestAt = now + humanPace.interval(tcBase, {
                    minFactor: 0.88,
                    maxFactor: 1.38,
                    floorMs: topCatchState.loaded ? 95_000 : 8_000,
                });
                sent = true;
            }
        }
        if (includeRanking) {
            const canReqRk = force
                ? (now - topCatchState.rankingRequestedAt >= 5_000)
                : (now >= (topCatchState.nextRankingAt || 0));
            if (canReqRk) {
                if (!canSendPanelQuery(manualForce)) {
                    schedulePanelQueryRetry(() => requestTopCatchSync({ force, includeRanking: true, includeList: false }));
                    return sent;
                }
                if (sendFrame({ t: 'ranking.pedir', aba: 'capturas' })) {
                    notePanelQuerySent();
                    topCatchState.rankingRequestedAt = now;
                    topCatchState.nextRankingAt = now + humanPace.interval(90_000, {
                        minFactor: 0.88,
                        maxFactor: 1.38,
                        floorMs: 75_000,
                    });
                    sent = true;
                }
            }
        }
        return sent;
    };

    const getEffectiveWeeklyCaughtSet = () => {
        ensureCurrentTopCatchWeek();
        if (!topCatchState.loaded ||
            (topCatchState.week && getTopCatchWeekWindow(topCatchState.week, getSyncedNowMs()).ending)) return null;
        return new Set(topCatchState.keys);
    };

    // Top PvP Mensal: vaga e premio em gemas. Pede a cada 15 min, so para quem joga PvP.
    let pvpMonthly = null;
    let nextPvpMonthlyReqAt = 0;
    const requestPvpMonthly = (state) => {
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline || config.economyPingOnly) return false;
        if (routineRestMs() > 0) return false;
        if (!(Number(state?.pvp?.pr ?? state?.pvp?.pontos ?? 0) > 0)) return false;
        const now = nowFn();
        if (now < nextPvpMonthlyReqAt) return false;
        if (!canSendPanelQuery()) {
            schedulePanelQueryRetry(() => requestPvpMonthly(merger.getState()));
            return false;
        }
        if (!sendFrame({ t: 'pvp.mensal', pagina: 0 })) return false;
        notePanelQuerySent();
        nextPvpMonthlyReqAt = now + humanPace.interval(15 * 60_000, { minFactor: 0.88, maxFactor: 1.35, floorMs: 12 * 60_000 });
        return true;
    };

    let nextTowerInfoReqAt = 0;
    let nextTowerRankReqAt = 0;
    let nextTowerRolloverAskAt = 0;
    let nextEvolutionScanAt = 0;
    const requestTowerSync = ({ force = false, includeRanking = false, includeInfo = true } = {}) => {
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline || config.economyPingOnly) return false;
        const manualForce = Boolean(force && personActing);
        const now = nowFn();
        let sent = false;
        const canReqInfo = force ? (now - lastTowerInfoReqAt >= 1_000) : (now >= nextTowerInfoReqAt);
        if (includeInfo && canReqInfo) {
            if (!canSendPanelQuery(manualForce)) {
                schedulePanelQueryRetry(() => requestTowerSync({ force, includeRanking }));
                return false;
            }
            if (sendFrame({ t: 'torre.info' })) {
                notePanelQuerySent();
                lastTowerInfoReqAt = now;
                nextTowerInfoReqAt = now + humanPace.interval(15_000, { minFactor: 0.9, maxFactor: 1.45, floorMs: 15_000 });
                sent = true;
            }
        }
        if (includeRanking) {
            const canReqRank = force ? (now - lastTowerRankReqAt >= 2_000) : (now >= nextTowerRankReqAt);
            if (canReqRank) {
                if (!canSendPanelQuery(manualForce)) {
                    schedulePanelQueryRetry(() => requestTowerSync({ force, includeRanking: true, includeInfo: false }));
                    return sent;
                }
                if (sendFrame({ t: 'ranking.pedir', aba: 'torre' })) {
                    notePanelQuerySent();
                    lastTowerRankReqAt = now;
                    nextTowerRankReqAt = now + humanPace.interval(30_000, { minFactor: 0.9, maxFactor: 1.45, floorMs: 30_000 });
                    sent = true;
                }
            }
        }
        return sent;
    };

    const resetCollectionState = () => {
        clearSpacedActions();
        clearStartupTimers();
        clearCaptureReaction();
        clearPanelQueryTimer();
        clearHumanWakeupTimer();
        nextPanelQueryAt = -Infinity;
        nextRoutineHuntSwapAt = -Infinity;
        sniperIdleRounds = 0;
        sniperRoundHadActivity = false;
        recentRoutineMenuTimes = [];
        clearPublicSheetWaits();
        publicSheetCache.clear();
        clearSniperTimers();
        clearVoteTimers();
        voteInFlightPromise = null;
        voteEpoch += 1;
        voteState = createDefaultVoteState();
        inventoryRequests.clear();
        buyRefusals.clear();
        pokemonRequests.clear();
        pendingEvolution = null;
        confirmedMarketSpend.gold = 0;
        confirmedMarketSpend.orbs = 0;
        sniperRecentHits.length = 0;
        for (const k of Object.keys(sniperPokemonStats)) delete sniperPokemonStats[k];
        marketSummary = {};
        marketMedias = null;
        listingExtensionRequests.clear();
        if (tracker.pvp) tracker.pvp = {};
        seenDropIds.clear();
        dropOrigin.clear();
        dropWaitingSince.clear();
        dropQueue = [];
        dropRecent = [];
        dropBaseline = null;
        ownListings = [];
        ownListingsAt = 0;
        ownListingsAskedAt = -Infinity;
        eventStatus = { raid: null, showdown: null, camp: null };
        latestPityNotice = null;
        seasonalDayState = null;
        pendingShinies.clear();
        seenShinySlots.clear();
        ownShinies.length = 0;
        missedShinies.length = 0;
        lastBallThrown = null;
        optimisticPokedexKeys.clear();
        topCatchState = createTopCatchState();
        topCatchCaughtAt = -Infinity;
        topCatchSwapReadyAt = -Infinity;
        nextPvpMonthlyReqAt = 0;
        objectiveTargetSlug = null;
        objectiveRotateFromSlug = null;
        objectiveLastDecision = null;
        objectiveLastLogKey = '';
        objectiveStaySlug = null;
        objectiveStaySinceAt = 0;
        objectiveStaleUntilBySlug.clear();
        huntGuideRanking = null;
        lastExtensionRegion = '';
        raidDetailState = null;
        lastTreinoResult = null;
        wikiEconomyState = null;
        guildRaidState = null;
        flushHuntSample(nowFn(), null, { clear: true });
        sessionCapturedRolls.length = 0;
        sessionCapturedRollsSeq++;
        planCache.clear();
        derivedMemo.clear();
        featureTipsCache = { at: 0, config: null, online: false, list: [] };
        advisorCache = { at: 0, key: '', value: null };
        sessionHighlights.collection = 0;
        sessionHighlights.topCatch = 0;
        sessionHighlights.bestiaryTiers = 0;
        gymState = null;
        tracker.gym = null;
        prevGymPodiumCount = null;
        prevGymBuffPct = null;
        gymLastLoss = null;
        towerLigada = false;
        towerInfo = null;
        towerRanking = null;
        towerSession = { active: false, startedAt: 0, bossesDefeated: 0, drops: [], lastSummary: null };
        lastTowerInfoReqAt = 0;
        lastTowerRankReqAt = 0;
        nextTowerInfoReqAt = 0;
        nextTowerRankReqAt = 0;
        tracker.towerChoiceWaitByKey = null;
        accountTermsVersion = undefined;
        knownTravadoIds = null;
        recentCapturedById.clear();
        recentCollectionCatches.length = 0;
        recentCatches.length = 0;
        pendingGuideCheck = null;
        clearCampoDrainTimer();
        clearTrainerCenterReturnTimer();
        tracker.towerPendingEntry = null;
        tracker.autoTowerEntry = null;
        tracker.lastAutoTowerTryAt = 0;
        tracker.nextAutoTowerTryAt = 0;
        tracker.towerInfoStale = false;
        nextTowerRolloverAskAt = 0;
        nextEvolutionScanAt = 0;
        tracker.bossPendingEntry = null;
        tracker.bossFight = null;
        tracker.autoBossDay = null;
        tracker.pendingTimedEntryUntil = 0;
        for (const k of Object.keys(trainerTracker)) delete trainerTracker[k];
        tracker.trainerTeamSwapPending = null;
    };

    const getDesiredMissingKeysForTick = (state) => {
        const mode = config.farmObjective;
        if (mode !== 'pokedex' && mode !== 'topcatch') return null;
        if (mode === 'pokedex' && !state?.pokedex) return null;
        const currentHunt = state?.huntSlug ? catalog.huntsBySlug?.[state.huntSlug] : null;
        if (!currentHunt) return null;
        const capturedSet = mode === 'pokedex'
            ? getPokedexCapturedSet(state?.pokedex, optimisticPokedexKeys)
            : getEffectiveWeeklyCaughtSet();
        if (!capturedSet) return null;
        const missing = getHuntMissingSpecies(currentHunt, capturedSet);
        return new Set(missing.map((m) => m.key));
    };

    const formatObjectiveRate = (value, focus) => {
        if (!Number.isFinite(value) || value <= 0) return '';
        if (focus === OPTIMIZED_METRIC) return `${Math.round(value)} pts (XP + captura)`;
        if (focus === 'shiny') return `1 shiny / ${formatCompactBR(1 / value)} h`;
        return `${formatCompactBR(value)} ${focus === 'ouro' ? 'gold/h' : 'XP/h'}`;
    };

    /** Torre, Boss, Safari e Arena Mística ocupam a tela inteira: manutenção de fundo espera a saída. */
    const inClosedArena = (state) => Boolean(state?.torre || state?.boss?.arena || state?.safari?.dentro || state?.mistico);
    const isInTimedActivity = (state, nowMs = getSyncedNowMs()) => Boolean(
        state?.torre
        || tracker.towerPendingEntry
        || tracker.bossPendingEntry
        || trainerTracker.trainerTeamSwapPending
        || state?.boss?.arena
        || state?.casa?.dentro
        || state?.safari?.dentro
        || Number(state?.safari?.ate ?? state?.safari?.fim ?? state?.safari?.prazo ?? 0) > nowMs
        || state?.mistico
        || Number(tracker?.pendingTimedEntryUntil || 0) > nowMs,
    );

    // Trocar de hunt desliga a "Melhor hunt" do jogo: com ela valendo, quem escolhe é o jogo.
    const canSendAutomaticHunt = (origin) => !config.economyPingOnly && !config.useGameAutomations
        && !gameOwns(merger.getState(), 'melhorHunt', getSyncedNowMs()) && (origin?.source === 'shinybuff'
        ? config.shinyBuffHuntEnabled === true || Boolean(tracker.shinyBuffReturnSlug)
        : (tracker.shinyBuffReturnSlug
            ? false // durante o buff de Shiny o Guia e o Objetivo nao tiram a conta da hunt escolhida
            : (origin?.source === 'objective'
                ? config.farmObjective !== 'off'
                : config.huntGuideMode === 'auto')));

    const isRoutineAutoHunt = (origin) => {
        if (!origin) return false;
        if (origin.source === 'shinybuff') return false;
        if (origin.source === 'objective' && config.farmObjective === 'topcatch') return false;
        return true;
    };
    const autoHuntReadyWaitMs = (origin) => {
        if (!origin || !humanPace.enabled) return 0;
        const readyAt = Number(origin.readyAt || 0);
        return readyAt > 0 ? Math.max(0, readyAt - nowFn()) : 0;
    };
    const routineHuntCooldownWaitMs = (origin) => {
        if (!humanPace.enabled || !isRoutineAutoHunt(origin)) return 0;
        return Math.max(0, nextRoutineHuntSwapAt - nowFn());
    };

    const queueObjectiveHuntSwap = (slug, reasonLabel, origin = { source: 'objective' }) => {
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline || !slug || !canSendAutomaticHunt(origin)) return false;
        const state = merger.getState();
        if (isInTimedActivity(state)) return false;
        if (state?.noCentro === true && tracker.manualCenter === true) return false;
        if (state?.huntSlug === slug) return false;
        if (pendingHuntSlug === slug) return false;
        if (huntReturnBlock(state, tracker, slug, getSyncedNowMs())) return false;
        const lockMs = huntWaitMs(state);
        const tcWaitMs = topCatchSwapWaitMs(origin);
        const routineWaitMs = routineHuntCooldownWaitMs(origin);
        const readDelayMs = humanPace.enabled && tcWaitMs <= 0 ? humanPace.autoHuntSwapDelay() : 0;
        const autoReadyAt = readDelayMs > 0 ? nowFn() + readDelayMs : 0;
        const queuedOrigin = autoReadyAt > 0 ? { ...origin, readyAt: autoReadyAt } : origin;
        const waitMs = Math.max(lockMs, tcWaitMs, routineWaitMs, readDelayMs);
        const huntLabel = catalog.huntNames?.[slug] || slug;
        if (waitMs > 0 || hasFieldCatchPriority(state, { nextSlug: slug, auto: true })) {
            pendingHuntSlug = slug;
            pendingGuideHunt = queuedOrigin;
            schedulePendingHuntFlush();
            if (tcWaitMs > lockMs) {
                pushLog('info', `${reasonLabel}: troca para ${huntLabel} agendada (${(waitMs / 1000).toFixed(1)}s depois da captura).`);
            } else if (lockMs > 0) {
                pushLog('info', `${reasonLabel}: troca para ${huntLabel} agendada (${(waitMs / 1000).toFixed(1)}s fora de combate).`);
            }
            return true;
        }
        // Já pedida: espera o jogo confirmar em vez de mandar a mesma troca de novo.
        if (huntSent.slug === slug && nowFn() - huntSent.at < 3_000) return false;
        const swap = () => {
            if (!sendFrame({ t: 'hunt.select', slug })) return false;
            tracker.manualCenter = false;
            huntSent = { slug, at: nowFn() };
            if (humanPace.enabled && isRoutineAutoHunt(queuedOrigin)) {
                nextRoutineHuntSwapAt = nowFn() + humanPace.routineHuntSwapGap();
            }
            pushLog('ok', `${reasonLabel}: trocando para ${huntLabel}.`);
            return true;
        };
        // No Top Catch as contas disputam as mesmas capturas: a troca também espera a vez entre elas.
        if (config.farmObjective !== 'topcatch') return swap();
        const turn = paced('topcatch', (delayed) => (delayed ? flushHuntTurn() : swap()));
        if (turn !== 'queued') return turn === 'sent';
        pendingHuntSlug = slug;
        pendingGuideHunt = queuedOrigin;
        return true;
    };
    const flushHuntTurn = (validatedGuide = null) => {
        const before = sentSeq;
        flushPendingHunt(validatedGuide, true);
        return sentSeq > before;
    };

    const resolveSpeciesMapForTeamBuilder = () => {
        if (advisorSpecies?.byId instanceof Map && advisorSpecies.byId.size > 0) {
            return advisorSpecies.byId;
        }
        const names = catalog.pokemonNames || {};
        const entries = Object.entries(names);
        if (entries.length === 0) return null;
        const map = new Map();
        for (const [k, nm] of entries) {
            const id = Number(k);
            if (id > 0 && nm) map.set(id, { pokeId: id, name: String(nm) });
        }
        return map;
    };

    const computeTeamBuilderPlan = (state) => {
        if (!state) return null;
        return buildRecommendedPvpTeam({
            pokemons: Array.isArray(state.pokemons) ? state.pokemons : [],
            hunts: catalog.huntsList || [],
            speciesById: resolveSpeciesMapForTeamBuilder(),
            trainerLevel: Number(state.level || 0),
            nowMs: getSyncedNowMs(),
        });
    };

    const evaluateFarmObjective = ({ triggerSwap = true } = {}) => {
        const mode = config.farmObjective;
        const focus = config.farmObjectiveFocus || 'xp';
        if (mode !== 'pokedex' && mode !== 'topcatch' && mode !== 'bestiary' && mode !== 'team-pvp') {
            objectiveTargetSlug = null;
            objectiveLastDecision = null;
            return null;
        }
        const state = merger.getState();
        const isOnline = status === 'connected' || status === 'bridge';
        if (!state || catalog.huntsList.length === 0) {
            objectiveLastDecision = {
                active: true,
                mode,
                focus,
                loading: true,
                statusText: 'Aguardando catálogo de hunts do servidor...',
            };
            return objectiveLastDecision;
        }
        if (mode === 'team-pvp') {
            const tb = computeTeamBuilderPlan(state);
            const targetSlug = tb?.nextTargetHuntSlug || null;
            const targetHunt = targetSlug ? (catalog.huntsBySlug?.[targetSlug] || null) : null;
            const completed = Boolean(tb && tb.pendingCount === 0);
            const decision = {
                active: true,
                mode: 'team-pvp',
                focus,
                completed,
                targetSlug,
                targetName: tb?.nextTargetHuntName || targetHunt?.nome || targetSlug || null,
                targetLevel: Number(targetHunt?.nivel ?? targetHunt?.level ?? 0),
                remainingCount: Number(tb?.pendingCount || 0),
                targetSpeciesIds: Array.isArray(tb?.targetSpeciesIds) ? tb.targetSpeciesIds : [],
                statusText: tb?.summaryText || 'Analisando candidatos para o time PvP...',
            };
            objectiveTargetSlug = targetSlug;
            objectiveLastDecision = decision;
            if (completed) {
                const logKey = 'done:team-pvp';
                if (objectiveLastLogKey !== logKey) {
                    objectiveLastLogKey = logKey;
                    pushLog('ok', decision.statusText);
                }
            } else if (
                triggerSwap &&
                isOnline &&
                config.caidosEnabled !== false &&
                !config.economyPingOnly &&
                targetSlug &&
                targetSlug !== state.huntSlug &&
                !(state.noCentro === true && tracker.manualCenter === true) &&
                !isInTimedActivity(state)
            ) {
                queueObjectiveHuntSwap(targetSlug, 'Montar Time PvP');
            }
            return decision;
        }
        const capturedSet = mode === 'pokedex'
            ? getPokedexCapturedSet(state.pokedex, optimisticPokedexKeys)
            : (mode === 'topcatch' ? getEffectiveWeeklyCaughtSet() : null);
        if (mode === 'topcatch' && !capturedSet) {
            if (isOnline) requestTopCatchSync({ force: false, includeRanking: true });
            objectiveLastDecision = {
                active: true,
                mode,
                focus,
                loading: true,
                statusText: 'Sincronizando espécies da semana do Top Catch...',
            };
            return objectiveLastDecision;
        }
        if (mode === 'pokedex' && !state.pokedex) {
            objectiveLastDecision = { active: true, mode, focus, loading: true, statusText: 'Aguardando o registro da Pokédex do servidor...' };
            return objectiveLastDecision;
        }
        const activePk = (state.pokemons || []).find((pk) => pk && String(pk.id) === String(state.activeId)) || null;
        const matchingRanking = focus !== 'fast' && huntGuideRanking?.metric === focus &&
            String(huntGuideRanking.pokemonId) === String(activePk?.id)
            ? huntGuideRanking.ranked
            : null;
        const now = nowFn();
        for (const [s, until] of objectiveStaleUntilBySlug) {
            if (until <= now) objectiveStaleUntilBySlug.delete(s);
        }
        if (state.huntSlug && state.huntSlug === objectiveTargetSlug && isOnline && mode !== 'bestiary' && config.caidosEnabled !== false) {
            if (objectiveStaySlug !== state.huntSlug) {
                objectiveStaySlug = state.huntSlug;
                objectiveStaySinceAt = now;
            } else if (now - objectiveStaySinceAt >= 12 * 60_000) {
                objectiveStaleUntilBySlug.set(state.huntSlug, now + 20 * 60_000);
                objectiveStaySinceAt = now;
            }
        } else if (state.huntSlug !== objectiveStaySlug) {
            objectiveStaySlug = state.huntSlug || null;
            objectiveStaySinceAt = now;
        }
        const activeStaleSet = new Set(objectiveStaleUntilBySlug.keys());
        if (objectiveRotateFromSlug && state.huntSlug && state.huntSlug !== objectiveRotateFromSlug && state.noCentro !== true) {
            objectiveRotateFromSlug = null;
        }
        const routeFromSlug = objectiveRotateFromSlug || state.huntSlug || '';
        const decision = selectObjectiveHunt({
            mode,
            focus,
            currentSlug: routeFromSlug,
            activeTargetSlug: objectiveTargetSlug,
            rotateAfterCatch: mode === 'topcatch' && Boolean(objectiveRotateFromSlug),
            staleSlugs: activeStaleSet,
            hunts: catalog.huntsList,
            trainerLevel: Number(state.level || 0),
            activePokemonLevel: Number(activePk?.level || 0),
            capturedSet,
            huntRanking: matchingRanking,
            bestiaryMap: mode === 'bestiary' ? (state.bestiario || null) : null,
            speciesCatalog: advisorSpecies?.byId || null,
            preferEasyStage: config.topCatchPreferEasyStage !== false,
            unlockedSlugs: state?.huntsLiberadas || null,
        });
        const modeLabel = mode === 'pokedex' ? 'Pokédex' : (mode === 'bestiary' ? 'Bestiário' : 'Top Catch');
        const focusLabel = { xp: 'XP/h', ouro: 'Gold/h', shiny: 'Shiny/h', otimizado: 'Otimizado', fast: 'Mais rápido' }[focus] || 'XP/h';

        if (decision.completed) {
            if (objectiveTargetSlug && pendingHuntSlug === objectiveTargetSlug) cancelPendingHunt();
            objectiveTargetSlug = null;
            objectiveRotateFromSlug = null;
            const statusText = mode === 'pokedex'
                ? 'Pokédex concluída em todas as hunts liberadas!'
                : (mode === 'bestiary'
                    ? 'Bestiário concluído em todas as hunts liberadas!'
                    : 'Top Catch concluído em todas as hunts liberadas desta semana!');
            decision.statusText = statusText;
            objectiveLastDecision = decision;
            const logKey = `done:${mode}:${topCatchState.week || ''}`;
            if (objectiveLastLogKey !== logKey) {
                objectiveLastLogKey = logKey;
                pushLog('ok', statusText);
            }
            return decision;
        }

        if (objectiveTargetSlug && objectiveTargetSlug !== decision.targetSlug && pendingHuntSlug === objectiveTargetSlug) {
            cancelPendingHunt();
        }
        objectiveTargetSlug = decision.targetSlug;
        const rateTxt = decision.usedHuntGuide ? formatObjectiveRate(decision.metricValue, focus) : '';
        decision.targetMetricLabel = rateTxt;
        if (decision.targetSlug === state.huntSlug) {
            if (mode === 'bestiary') {
                const remTxt = Number.isFinite(decision.bestiaryClosestRemaining)
                    ? `faltam ${formatIntBR(decision.bestiaryClosestRemaining)} abates p/ degrau`
                    : decision.targetName;
                decision.statusText = `${modeLabel} (${focusLabel}): ${remTxt}${rateTxt ? ` · ${rateTxt}` : ''} · faltam ${decision.pendingHuntsCount} hunts`;
            } else {
                const missNames = (decision.currentMissing || []).slice(0, 3).map((m) => m.name).join(', ');
                decision.statusText = `${modeLabel} (${focusLabel}): buscando ${missNames || decision.targetName}${rateTxt ? ` · ${rateTxt}` : ''} · faltam ${decision.pendingHuntsCount} hunts`;
            }
        } else {
            decision.statusText = `${modeLabel} (${focusLabel}) -> ${decision.targetName} (Nv ${decision.targetLevel})${rateTxt ? ` · ${rateTxt}` : ''} · faltam ${decision.pendingHuntsCount} hunts`;
        }
        objectiveLastDecision = decision;

        if (
            triggerSwap &&
            isOnline &&
            (mode === 'bestiary' || config.caidosEnabled !== false) &&
            !config.economyPingOnly &&
            decision.targetSlug &&
            decision.targetSlug !== state.huntSlug &&
            !(state.noCentro === true && tracker.manualCenter === true) &&
            !isInTimedActivity(state)
        ) {
            queueObjectiveHuntSwap(decision.targetSlug, `${modeLabel} (${focusLabel})`);
        }
        return decision;
    };

    const checkHuntGuide = async ({ forPrey = false } = {}) => {
        const bridge = activeBridge;
        const mode = config.huntGuideMode;
        const sourcePreference = config.huntGuideSource;
        const objMode = config.farmObjective;
        const objFocus = config.farmObjectiveFocus || 'xp';
        const isObjActive = objMode === 'pokedex' || objMode === 'topcatch' || objMode === 'bestiary' || objMode === 'team-pvp';
        const objNeedsGuide = isObjActive && objMode !== 'team-pvp' && !objectiveLastDecision?.completed && objFocus !== 'fast';
        const silentPreyOnly = Boolean(forPrey) && mode === 'off' && !objNeedsGuide;
        const metric = objNeedsGuide ? objFocus : config.huntGuideMetric;
        const activeStatus = status;
        const isOnline = activeStatus === 'bridge' || activeStatus === 'connected';
        if (isOnline && (objMode === 'topcatch' || merger.getState()?.topCatch)) {
            requestTopCatchSync({ force: false, includeRanking: true });
        }
        if ((mode === 'off' && !objNeedsGuide && !forPrey) || huntGuideRequest || !isOnline || config.economyPingOnly) {
            if (isObjActive) {
                evaluateFarmObjective({ triggerSwap: true });
            }
            return;
        }

        const canUseBridge = !config.useGameAutomations && sourcePreference !== 'hub' && activeStatus === 'bridge' && typeof bridge?.readHuntGuide === 'function';
        const canUseHeadless = Boolean(headlessHuntGuide?.evaluate && lastWelcome && merger.getState());
        if (!canUseBridge && !canUseHeadless) {
            if (activeStatus === 'connected' && headlessHuntGuide && !headlessHuntGuide.isAvailable?.()) {
                huntGuideStatus = { note: 'Ranking /hunt nativo aguardando dados do Pokémon ativo.' };
            }
            if (isObjActive) {
                evaluateFarmObjective({ triggerSwap: true });
            }
            return;
        }

        const curState = merger.getState();
        const accountKey = huntHistoryAccountKey(curState);
        const runEval = async () => {
            const nativeOptions = { captureConfig: config, ballPrices: catalog.ballPrices, speciesById: advisorSpecies?.byId };
            const activePk = (curState?.pokemons || []).find((pk) => pk && String(pk.id) === String(curState?.activeId)) || null;
            const { xpMult, lootMult } = extractLiveMultipliers(curState);
            const pokedexSet = curState?.pokedex
                ? getPokedexCapturedSet(curState.pokedex, optimisticPokedexKeys)
                : null;
            const optContext = {
                huntsBySlug: catalog.huntsBySlug,
                bestiary: curState?.bestiario && typeof curState.bestiario === 'object' ? curState.bestiario : null,
                pokedexSet,
                topCatchKeys: topCatchState.loaded ? topCatchState.keys : null,
                historyStore: huntHistoryStore,
                accountKey,
                activePokemon: activePk,
                xpMult,
                lootMult,
                useHistory: Boolean(accountKey) && config.huntOptUseHistory !== false,
                useBestiary: config.huntOptUseBestiary !== false,
                useCollection: config.huntOptUseCollection !== false,
            };
            const isHybrid = sourcePreference === 'hybrid';
            const evalNativeForEnrich = async (targetMetric) => {
                if (!headlessHuntGuide?.evaluateNative || !lastWelcome || !curState) return null;
                return headlessHuntGuide.evaluateNative({ ...nativeOptions, welcome: lastWelcome, state: curState, metric: targetMetric }).catch(() => null);
            };
            const applyHybridHistoryToResult = (resObj, targetMetric) => {
                if (!resObj || !Array.isArray(resObj.ranked) || !optContext.useHistory || !activePk) return resObj;
                const metricKey = targetMetric === 'ouro' ? 'goldH' : (targetMetric === 'shiny' ? 'shinyH' : (targetMetric === 'frag' ? 'fragH' : 'xpH'));
                const blended = resObj.ranked.map((row) => {
                    const m = huntHistoryStore.getMeasuredFor({
                        slug: row.slug,
                        accountKey: optContext.accountKey,
                        speciesId: activePk.speciesId,
                        pokemonLevel: activePk.level,
                        xpMult,
                        lootMult,
                    });
                    const out = blendHuntRowWithMeasured(row, m);
                    const val = Number(out[metricKey] ?? out.value ?? 0);
                    return { ...out, value: val, ...(out.measured ? { reasons: ['Medido'] } : {}) };
                }).sort((a, b) => (b.value - a.value) || (b.xpH - a.xpH) || (a.level - b.level));
                const bestRow = blended.find((r) => !r.unsafe) || blended[0];
                if (!bestRow?.slug || !(bestRow.value > 0)) return resObj;
                return {
                    ...resObj,
                    slug: bestRow.slug,
                    name: bestRow.name,
                    level: bestRow.level,
                    region: bestRow.region,
                    value: bestRow.value,
                    unsafe: Boolean(bestRow.unsafe),
                    ranked: blended,
                };
            };

            if (canUseBridge && ((metric !== 'shiny' && metric !== 'frag') || !canUseHeadless)) {
                // A função que roda dentro da página não enxerga este módulo: pede o ranking de XP e recombina aqui.
                const baseMetric = metric === OPTIMIZED_METRIC ? 'xp' : metric;
                const fromPage = await bridge.readHuntGuide(baseMetric).catch(() => null);
                if (fromPage) {
                    if (typeof fromPage.extensionOptions?.selectedRegion === 'string') {
                        lastExtensionRegion = fromPage.extensionOptions.selectedRegion;
                    }
                    const nativeEnrich = (isHybrid || metric === OPTIMIZED_METRIC) ? await evalNativeForEnrich(baseMetric) : null;
                    if (metric === OPTIMIZED_METRIC) {
                        const fullOptCtx = { ...optContext, nativeResult: nativeEnrich };
                        tracker.lastOptimizedContext = fullOptCtx;
                        const ranked = applyOptimizedRanking(fromPage, fullOptCtx);
                        if (ranked) return { ...ranked, source: isHybrid ? 'hybrid' : 'extension' };
                    } else if (isHybrid) {
                        const enriched = nativeEnrich
                            ? { ...fromPage, ranked: enrichRankedWithNative(fromPage.ranked || [], nativeEnrich) }
                            : fromPage;
                        const blended = applyHybridHistoryToResult(enriched, metric);
                        return { ...blended, source: 'hybrid' };
                    } else {
                        return { ...fromPage, source: 'extension' };
                    }
                }
            }
            if (canUseHeadless) {
                const ranked = await headlessHuntGuide.evaluate({
                    ...nativeOptions,
                    welcome: lastWelcome,
                    state: curState,
                    metric,
                    region: sourcePreference === 'hub' ? '' : (lastExtensionRegion || ''),
                    hybrid: isHybrid,
                    preferNative: sourcePreference === 'hub',
                    context: optContext,
                });
                if (!ranked) return null;
                const resolvedSource = isHybrid
                    ? 'hybrid'
                    : (ranked.source === 'headless' && sourcePreference !== 'hub' ? 'extension' : 'hub');
                return { ...ranked, source: resolvedSource };
            }
            return null;
        };

        const request = runEval();
        huntGuideRequest = request;
        try {
            const best = await request;
            if ((activeStatus === 'bridge' && activeBridge !== bridge) || status !== activeStatus ||
                huntHistoryAccountKey(merger.getState()) !== accountKey ||
                config.huntGuideMode !== mode || config.huntGuideSource !== sourcePreference || config.farmObjective !== objMode ||
                (!objNeedsGuide && config.huntGuideMetric !== metric) ||
                (config.farmObjectiveFocus || 'xp') !== objFocus) return;
            if (!best) {
                if (pendingGuideHunt) cancelPendingHunt();
                if (mode !== 'off') {
                    huntGuideStatus = {
                        note: activeStatus === 'connected'
                            ? (headlessHuntGuide?.isAvailable?.()
                                ? 'Aguardando dados do Pokémon ativo para calcular /hunt.'
                                : 'Ranking /hunt nativo aguardando dados do Pokémon ativo.')
                            : sourcePreference === 'hub' ? 'Aguardando dados para o cálculo do Hub.' : 'Aguardando o ranking /hunt no jogo.',
                    };
                }
                if (isObjActive) {
                    evaluateFarmObjective({ triggerSwap: true });
                }
                return;
            }
            const state = merger.getState();
            const pokemon = state?.pokemons?.find((pk) => String(pk.id) === String(best.pokemonId));
            if (!pokemon || String(state.activeId) !== String(best.pokemonId) ||
                Number(pokemon.level) < Number(best.pokemonLevel)) return;

            if (Array.isArray(best.ranked) && best.ranked.length > 0) {
                huntGuideRanking = {
                    metric,
                    ranked: best.ranked,
                    fetchedAt: nowFn(),
                    pokemonId: best.pokemonId,
                };
            }
            if (silentPreyOnly) return;

            const sameHunt = best.slug === state.huntSlug;
            const note = describeHuntGuide(best, metric) + (best.unsafe ? ' · risco de morte' : '');
            const previous = huntGuideStatus;
            const signature = best.extensionOptions?.signature || '';
            const sourceChanged = previous?.source !== best.source || previous?.extensionSignature !== signature;
            const confirmAfter = sourceChanged && previous?.source ? nowFn() + 1000 : (previous?.confirmAfter || 0);
            if (sourceChanged && pendingGuideHunt) cancelPendingHunt();
            if (sourceChanged) huntGuideTarget = null;
            huntGuideStatus = {
                slug: best.slug, metric, note, sameHunt, unsafe: best.unsafe, source: best.source, extensionSignature: signature,
                confirmAfter,
                selectedRegion: best.extensionOptions?.selectedRegion,
                appliedRegion: best.extensionOptions?.appliedRegion,
            };

            if (isObjActive) {
                const decision = evaluateFarmObjective({ triggerSwap: true });
                // Enquanto o modo Pokedex / Top Catch / Bestiario tiver hunts pendentes, ele controla a troca de mapa.
                if (decision && !decision.completed) {
                    huntGuideStatus.execution = 'O objetivo de farm tem prioridade sobre o Guia.';
                    return;
                }
            }

            if (mode === 'off') return;
            if (!sameHunt && (previous?.slug !== best.slug || previous?.metric !== metric || previous?.sameHunt)) {
                pushLog('info', `/hunt recomenda ${note}`);
            }
            const confirmed = nowFn() >= confirmAfter && !sourceChanged && previous?.slug === best.slug && previous.metric === metric && !previous.unsafe;
            if (mode === 'auto' && sameHunt) huntGuideTarget = best.slug;
            const huntKnown = catalog.huntsList.length === 0 || catalog.huntsList.some((hunt) => hunt.slug === best.slug);
            const blockedInManualCenter = state.noCentro === true && tracker.manualCenter === true;
            if (mode === 'auto' && !sameHunt && !best.unsafe && !confirmed && huntKnown && !blockedInManualCenter) {
                huntGuideStatus.execution = 'Aguardando uma segunda leitura do Guia.';
                scheduleHuntGuideConfirm();
                return;
            }
            if (mode !== 'auto' || sameHunt || best.unsafe || !confirmed || blockedInManualCenter ||
                isInTimedActivity(state) ||
                !huntKnown ||
                (huntGuideSwapAt !== null && nowFn() - huntGuideSwapAt < 30_000)) {
                if (mode === 'auto') {
                    huntGuideStatus.execution = sameHunt ? 'Já está nessa hunt.'
                        : best.unsafe ? 'Troca automática bloqueada por risco de morte.'
                        : blockedInManualCenter ? 'Aguardando sair do Centro manual.'
                        : !huntKnown ? 'Hunt ainda indisponível.'
                        : isInTimedActivity(state) ? 'Aguardando atividade atual.'
                        : 'Aguardando intervalo entre trocas.';
                }
                return;
            }
            const queuedOrSent = queueObjectiveHuntSwap(best.slug, '/hunt', { source: best.source, metric, signature });
            if (queuedOrSent) huntGuideStatus.execution = pendingHuntSlug === best.slug ? 'Troca agendada pelo Guia.' : 'Troca solicitada pelo Guia.';
            if (queuedOrSent && pendingHuntSlug !== best.slug) {
                huntGuideSwapAt = nowFn();
                huntGuideTarget = best.slug;
                if (config.targetHuntSlug && config.targetHuntSlug !== best.slug) {
                    config = normalizeConfigPatch(config, { targetHuntSlug: best.slug });
                    saveConfigQuietly();
                }
                pushLog('info', `/hunt pediu a troca para ${best.name}.`);
            }
        } catch (err) {
            const errMsg = String(err?.message || err || 'erro desconhecido').slice(0, 160);
            if (status === activeStatus && config.huntGuideMode === mode && huntHistoryAccountKey(merger.getState()) === accountKey) {
                if (mode !== 'off') huntGuideStatus = { note: 'Ranking /hunt indisponível no momento.', lastError: errMsg };
                const now = nowFn();
                if (mode !== 'off' && (errMsg !== huntGuideLastErrorMsg || now - huntGuideLastErrorLogAt >= 60_000)) {
                    huntGuideLastErrorMsg = errMsg;
                    huntGuideLastErrorLogAt = now;
                    pushLog('warn', `/hunt indisponível: ${errMsg}`);
                }
                if (isObjActive) {
                    evaluateFarmObjective({ triggerSwap: true });
                }
            }
        } finally {
            if (huntGuideRequest === request) huntGuideRequest = null;
        }
    };

    const describeShopBuy = (action) => {
        if (action.kind === 'ball') {
            return catalog.itemNames?.[action.id] || BALL_LABELS[action.id] || `ball #${action.id}`;
        }
        const itemNames = {
            [ITEM_IDS.SMALL_POTION]: 'Small Potion',
            [ITEM_IDS.GREAT_POTION]: 'Great Potion',
            [ITEM_IDS.ULTRA_POTION]: 'Ultra Potion',
            [ITEM_IDS.HYPER_POTION]: 'Hyper Potion',
            [ITEM_IDS.ULTIMATE_POTION]: 'Ultimate Potion',
            [ITEM_IDS.GOLDEN_POTION]: 'Golden Potion',
            [ITEM_IDS.REVIVE]: 'Revive',
            [ITEM_IDS.MAX_REVIVE]: 'Max Revive',
        };
        return catalog.itemNames?.[action.id] || itemNames[action.id] || `item #${action.id}`;
    };

    const sendInventoryAction = (action) => {
        const state = merger.getState();
        if (!state || !['connected', 'bridge'].includes(status)) return false;
        const buying = action.t === 'shop.buy';
        const stock = buying && action.kind === 'ball' ? 'balls' : 'items';
        const id = buying ? action.id : action.itemId;
        const key = `${action.t}:${stock}:${id}`;
        if (inventoryRequests.has(key)) return false;
        if (buying && nowFn() < Number(buyRefusals.get(key)?.until || 0)) return false;
        const before = Number(state[stock]?.[id] || 0);
        const price = stock === 'balls'
            ? Number(catalog.ballPrices?.[id] ?? DEFAULT_BALL_PRICES[id] ?? 50)
            : Number(catalog.itemPrices?.[id] ?? DEFAULT_ITEM_PRICES[id]);
        const cost = buying ? price * Number(action.qty) : 0;
        if (buying && (!Number.isFinite(cost) || cost <= 0
            || Number(automaticBudgetState(state).gold) - cost < automaticGoldReserve())) return false;
        if (!buying && before <= 0) return false;
        if (!sendFrame(action)) return false;
        inventoryRequests.set(key, { type: action.t, stock, id, before, cost, at: nowFn(), seq: sentSeq });
        return true;
    };

    // Pokédex e Treinador dividem as pedras e aguardam os mesmos deltas do jogo.
    const sendPokemonEvolution = (action) => {
        if (pendingEvolution || pokemonRequests.has(String(action.pokemonId))) return false;
        const state = merger.getState();
        const pk = state?.pokemons?.find((pokemon) => String(pokemon.id) === String(action.pokemonId));
        if (!pk || pk.anunciado || pk.ehTeste || !sendFrame(action)) return false;
        const species = advisorSpecies?.byId.get(Number(pk.speciesId));
        const target = advisorSpecies?.byId.get(Number(action.alvoId));
        const stoneType = stoneTypeFor(species, target);
        const stones = lastWelcome?.pedrasEvolucao;
        const stone = stoneType && stones ? (stones[stoneType] ?? stones.NORMAL) : null;
        const stoneKey = pk.shiny
            ? resolveShinyStone(stoneType, stone, lastWelcome?.pedrasShiny, catalog.itemNames).itemId
            : (stone?.itemId ?? target?.stoneItemId ?? species?.stoneItemId ?? stoneType);
        pendingEvolution = {
            id: String(pk.id),
            speciesId: Number(pk.speciesId),
            needsStone: Boolean(!species || stoneType || stoneKey || pk.shiny),
            stoneKey,
            before: Number(state.items?.[stoneKey] || 0),
            at: nowFn(),
            seq: sentSeq,
        };
        return true;
    };

    /** O mesmo pedido acabou de sair (em geral, o clique da pessoa): o automático que ainda esperava a vez não vai mais. */
    const dropWaitingAction = (frame) => {
        const key = spacedKey(frame);
        if (spacedQueue.length) spacedQueue = spacedQueue.filter((entry) => entry.key !== key);
        if (spacedTurn?.key === key) spacedTurn.replaced = true;
    };
    const isActionWaiting = (type) => spacedTurn?.action.t === type || spacedQueue.some((entry) => entry.action.t === type);
    const spacedKey = (a) => [a.t, a.kind, a.id, a.cartela, a.slot, a.posto, a.pokemonId, a.casaId, a.bicicletaId, a.tier, a.para,
        a.t === 'auto.set' ? Object.keys(a).sort().join() : ''].join('|');
    const scheduleCampoDrain = (delayMs = null) => {
        clearCampoDrainTimer();
        const waitMs = delayMs != null
            ? Math.max(0, Math.round(delayMs))
            : Math.max(humanPace.captureDrainGap(1250), Math.max(0, Number(tracker.nextBallThrowAt || 0) - getSyncedNowMs()));
        campoDrainTimer = setTimeout(() => {
            campoDrainTimer = null;
            runDelayedTick();
        }, waitMs);
        campoDrainTimer.unref?.();
    };
    const scheduleCaptureThrow = (action, meta = {}) => {
        const syncedNow = getSyncedNowMs();
        const corpses = field.getFallenCorpses(syncedNow, config.prioritizeExpiring !== false);
        const corpse = corpses.find((c) => c.slot === action.slot);
        const shiny = Boolean(corpse?.shiny);
        const remainingMs = corpse ? corpse.resta : Infinity;
        const expiring = Number.isFinite(remainingMs) && remainingMs < 5_000;
        const reaction = humanPace.captureReaction({ shiny, expiring, remainingMs });
        // Com 3 ou mais no chão e bolas saindo em sequência, eles já foram vistos: a pausa entre bolas basta.
        const inSeries = corpses.length >= 3 && syncedNow - Number(meta.prevLastBallThrowAt || 0) < 4_000;
        const delay = inSeries && !shiny && !expiring ? Math.round(reaction * 0.25) : reaction;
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
            markedAt: meta.markedAt ?? tracker.slotThrownAt?.[action.slot] ?? syncedNow,
            prevLastBallThrowAt: meta.prevLastBallThrowAt,
            prevNextBallThrowAt: meta.prevNextBallThrowAt,
            prevSlotThrownAt: meta.prevSlotThrownAt,
        };
        pendingCapture = entry;
        captureReactionTimer = setTimeout(() => {
            captureReactionTimer = null;
            if (pendingCapture !== entry) return;
            pendingCapture = null;
            const online = !disposed && (status === 'connected' || status === 'bridge');
            const st = merger.getState();
            const nowCheck = getSyncedNowMs();
            const activeCorpses = online && !config.useGameAutomations && !config.economyPingOnly && config.caidosEnabled !== false && !st?.noCentro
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
                if (activeCorpses.length > 0) runDelayedTick();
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
            const sentNow = getSyncedNowMs();
            const drainGap = humanPace.captureDrainGap(1250);
            tracker.slotThrownAt ??= {};
            tracker.slotThrownAt[entry.slot] = sentNow;
            tracker.lastBallThrowAt = sentNow;
            tracker.nextBallThrowAt = sentNow + drainGap;
            if (activeCorpses.some((c) => c.slot !== entry.slot)) {
                scheduleCampoDrain(drainGap);
            }
        }, delay);
        captureReactionTimer.unref?.();
        return true;
    };
    const scheduleMysticThrow = (action) => {
        const remainingMs = mysticBallDeadline(merger.getState()) - getSyncedNowMs();
        const delay = humanPace.mysticReaction(remainingMs);
        if (delay <= 0) return false;
        if (pendingMystic) return true;
        const entry = { action };
        pendingMystic = entry;
        mysticReactionTimer = setTimeout(() => {
            mysticReactionTimer = null;
            if (pendingMystic !== entry) return;
            pendingMystic = null;
            const online = !disposed && (status === 'connected' || status === 'bridge');
            const st = merger.getState();
            if (!online || config.useGameAutomations || config.economyPingOnly || mysticBallDeadline(st) <= getSyncedNowMs()) {
                forgetUnsentAction(tracker, entry.action);
                return;
            }
            if (sendFrame(entry.action)) {
                pushLog('catch', `Arena Mística: jogando a bola #${entry.action.ballId}`);
            } else {
                forgetUnsentAction(tracker, entry.action);
            }
        }, delay);
        mysticReactionTimer.unref?.();
        return true;
    };
    const spacedPriorityTier = (type) => {
        if (type === 'shop.buy') return 0;
        if (type === 'auto.set') return 1;
        // Troca do Treinador já em andamento no Centro vai antes da manutenção, senão ela fica presa atrás numa pausa.
        if (trainerTracker.trainerTeamSwapPending && TRAINER_SWAP_ACTIONS.has(type)) return 2;
        if (MAINTENANCE_SHUFFLE_ACTIONS.has(type)) return 3;
        return 4;
    };
    const sortSpacedQueue = () => {
        if (spacedQueue.length <= 1) return;
        spacedQueue.sort((a, b) => {
            const ta = spacedPriorityTier(a.action.t);
            const tb = spacedPriorityTier(b.action.t);
            if (ta !== tb) return ta - tb;
            if (humanPace.enabled && ta === 3) {
                const ra = spacedBurstOrder.get(a.action.t) ?? 0;
                const rb = spacedBurstOrder.get(b.action.t) ?? 0;
                if (ra !== rb) return ra - rb;
            }
            return a.seq - b.seq;
        });
    };
    // Uma ação por vez, no passo de quem clica. A tela é conferida na hora de cada envio (sendFrame).
    const pumpSpacedActions = () => {
        clearTimeout(spacedTimer);
        spacedTimer = null;
        if (spacedMenuPending) return;
        while (spacedQueue.length) {
            sortSpacedQueue();
            const now = nowFn();
            const nextEntry = spacedQueue[0];
            const isSurvival = SURVIVAL_SPACED_ACTIONS.has(nextEntry.action.t);
            // Troca do Treinador já em andamento no Centro termina antes da pausa: parar no meio deixa a conta fora da hunt.
            const finishingSwap = Boolean(trainerTracker.trainerTeamSwapPending) && TRAINER_SWAP_ACTIONS.has(nextEntry.action.t);
            if (!isSurvival && !finishingSwap) {
                const breathWait = routineRestMs();
                if (breathWait > 0) {
                    spacedTimer = setTimeout(() => {
                        spacedTimer = null;
                        pumpSpacedActions();
                    }, breathWait);
                    spacedTimer.unref?.();
                    return;
                }
            }
            if (nextEntry.scheduledAt == null) {
                let targetAt = now;
                if (spacedBurstStartAt > -Infinity) {
                    targetAt = Math.max(targetAt, spacedBurstStartAt);
                }
                if (lastSpacedAt > -Infinity) {
                    const gap = humanPace.spacedGap(lastSpacedType, nextEntry.action.t, actionGapMs);
                    if (gap > 0) targetAt = Math.max(targetAt, lastSpacedAt + gap);
                }
                if (nextEntry.minReadyAt > targetAt) targetAt = nextEntry.minReadyAt;
                if (!isSurvival) targetAt = Math.max(targetAt, now + screenGapMs());
                if (humanPace.enabled && !isSurvival && !finishingSwap) {
                    const cutoff = now - ROUTINE_WINDOW_MS;
                    while (recentRoutineMenuTimes.length && recentRoutineMenuTimes[0] < cutoff) recentRoutineMenuTimes.shift();
                    // Freio gradual: começa leve na metade do teto e cresce com a quantidade, em vez de travar de uma vez nele.
                    const pressure = Math.min(2, (recentRoutineMenuTimes.length - ROUTINE_SOFT_CAP / 2) / (ROUTINE_SOFT_CAP / 2));
                    if (pressure > 0) targetAt = Math.max(targetAt, now + Math.round(humanPace.routineDamperDelay() * pressure));
                }
                nextEntry.scheduledAt = targetAt;
            }
            const wait = nextEntry.scheduledAt - now;
            if (wait > MAX_QUEUE_WAIT_MS) {
                // O relógio do PC voltou: sem isto a fila ficaria parada até ele alcançar a hora antiga.
                nextEntry.scheduledAt = now;
                nextEntry.minReadyAt = 0;
                lastSpacedAt = -Infinity;
                spacedBurstStartAt = -Infinity;
                continue;
            }
            if (wait > 0) {
                spacedTimer = setTimeout(() => {
                    spacedTimer = null;
                    pumpSpacedActions();
                }, wait);
                spacedTimer.unref?.();
                return;
            }
            spacedQueue.shift();
            spacedBurstStartAt = -Infinity;
            const dispatch = () => {
                spacedMenuPending = false;
                if (spacedTurn === nextEntry) spacedTurn = null;
                const raidTeamSaved = nextEntry.action.t === 'raid.equipe'
                    && Boolean((eventStatus.raid ?? merger.getState()?.raid)?.eu?.equipeIds?.length);
                if (nextEntry.replaced || raidTeamSaved) return false;
                if (disposed || (status !== 'connected' && status !== 'bridge') || (humanCheckOpen && HELD_BY_CHECK.has(nextEntry.action.t))) {
                    forgetUnsentAction(tracker, nextEntry.action);
                    return false;
                }
                const sent = sendActions([nextEntry.action]) > 0;
                if (sent) {
                    nextEntry.onSent?.(nextEntry.action);
                    lastSpacedAt = nowFn();
                    noteScreenSend();
                    lastSpacedType = nextEntry.action.t;
                    noteSpacedRoutineSent(nextEntry.action.t);
                    for (const entry of spacedQueue) entry.scheduledAt = null;
                }
                return sent;
            };
            spacedMenuPending = true;
            spacedTurn = nextEntry;
            const turn = menuPace.request({
                account: paceAccount,
                key: 'menu-spaced',
                urgent: isSurvival,
                onDrop: () => {
                    spacedMenuPending = false;
                    if (spacedTurn === nextEntry) spacedTurn = null;
                    if (!nextEntry.replaced) forgetUnsentAction(tracker, nextEntry.action);
                },
                run: (delayed) => {
                    const ok = dispatch();
                    if (delayed) pumpSpacedActions();
                    return ok;
                },
            });
            if (turn === 'queued') return;
        }
        if (spacedQueue.length === 0) {
            spacedBurstStartAt = -Infinity;
            spacedBurstOrder.clear();
        }
    };
    const queueSpacedAction = (action, onSent = null) => {
        const key = spacedKey(action);
        const same = spacedQueue.find((entry) => entry.key === key);
        if (same) {
            forgetReplacedTry(tracker, action); // as duas viram um envio só
            same.action = action;
            if (onSent) same.onSent = onSent;
            return;
        }
        const now = nowFn();
        if (spacedQueue.length === 0) {
            spacedBurstOrder.clear();
            const firstWait = humanPace.firstSpacedReaction(actionGapMs);
            spacedBurstStartAt = firstWait > 0 ? now + firstWait : -Infinity;
        }
        if (humanPace.enabled && MAINTENANCE_SHUFFLE_ACTIONS.has(action.t) && !spacedBurstOrder.has(action.t)) {
            spacedBurstOrder.set(action.t, humanPace.rand());
        }
        const minReadyAt = humanPace.enabled
            ? (action.t === 'prey.escolher'
                ? now + humanPace.preyPickReadDelay()
                : (action.t === 'raid.equipe' ? now + humanPace.raidTeamPickDelay() : 0))
            : 0;
        spacedBurstSeq += 1;
        spacedQueue.push({ key, action, onSent, seq: spacedBurstSeq, minReadyAt, scheduledAt: null });
        sortSpacedQueue();
    };

    const sendActions = (actions, sentActions = null, { automatic = false, onSent = null, captureMeta = null } = {}) => {
        if (!Array.isArray(actions)) return 0;
        let sentCount = 0;
        for (const a of actions) {
            if (automatic && humanCheckOpen && HELD_BY_CHECK.has(a.t)) {
                forgetUnsentAction(tracker, a);
                continue;
            }
            if (automatic && humanPace.enabled && a.t === 'ball.throw') {
                const scheduled = scheduleCaptureThrow(a, {
                    markedAt: captureMeta?.markedAt,
                    prevLastBallThrowAt: captureMeta?.prevLastBallThrowAt,
                    prevNextBallThrowAt: captureMeta?.prevNextBallThrowAt,
                    prevSlotThrownAt: captureMeta?.prevSlotThrownSnapshot?.[a.slot],
                });
                if (scheduled) continue;
            }
            if (automatic && humanPace.enabled && a.t === 'mistico.bola' && scheduleMysticThrow(a)) {
                continue;
            }
            if (automatic && actionGapMs > 0 && SPACED_ACTIONS.has(a.t)) {
                queueSpacedAction(a, onSent);
                continue;
            }
            // O pedido da pessoa sai agora e toma o lugar do que estava esperando (dropWaitingAction, no envio).
            let sent;
            if (a.t === 'shop.buy') sent = sendInventoryAction(a);
            else if (a.t === 'pvp.formacao.salvar' || a.t === 'pvp.formacao.usar') sent = savePvpTeam(a);
            else if (a.t === 'pokemon.evoluir') sent = sendPokemonEvolution(a);
            else if (a.t === 'auto.set') sent = sendAutoSet();
            else sent = sendFrame(a);
            if (!sent) {
                // A volta para a hunt espera a trava do jogo em vez de se perder.
                if (a.t === 'hunt.select' && !pendingHuntSlug && huntWaitMs(merger.getState()) > 0) {
                    pendingHuntSlug = a.slug;
                    pendingGuideHunt = null;
                    schedulePendingHuntFlush();
                }
                forgetUnsentAction(tracker, a);
                continue;
            }
            sentCount += 1;
            sentActions?.push(a);
            onSent?.(a);
            if ((a.t === 'colecao.mover' && a.para === 'depot') || (a.t === 'team.move' && a.slot === null)) {
                // Um Pokémon de treino que retorna ao Depósito não é uma nova captura.
                const id = String(a.pokemonId);
                seenDropIds.add(id);
                dropQueue = dropQueue.filter(({ entry }) => {
                    if (entry.id !== id) return true;
                    entry.skipped = true;
                    return false;
                });
            }
            if (a?.t === 'shop.buy') {
                if (a.kind === 'item' && POTION_NAMES[a.id]) {
                    const original = POTION_NAMES[tracker.lastRestockReport?.potionFallbackFrom];
                    const reason = original ? `${original} sem estoque e fora do orçamento após a reserva de gold`
                        : 'estoque abaixo da meta de reposição';
                    pushLog('shop', `Poções · Reposição de ${describeShopBuy(a)} x${a.qty} solicitada · ${reason}.`);
                } else {
                    pushLog('shop', `Reposição enviada: ${describeShopBuy(a)} x${a.qty}`);
                }
            } else if (a?.t === 'passe.resgatar') {
                pushLog('reward', 'Passe Diário: resgate automático pedido.');
            } else if (a?.t === 'pvp.quest.resgatarTudo') {
                pushLog('reward', 'Quests de PvP: resgate dos prêmios prontos pedido.');
            } else if (a?.t === 'chocadeira.colocar') {
                const eggLabel = ({ shiny: 'Ovo Shiny', p4: 'Mystery Egg P4', p3: 'Mystery Egg P3', p2: 'Mystery Egg P2' })[a.ovo] || a.ovo;
                pushLog('reward', `Chocadeira: colocando ${eggLabel} no slot ${Number(a.slot) + 1}.`);
            } else if (a?.t === 'mistico.bola') {
                pushLog('catch', `Arena Mística: jogando a bola #${a.ballId}`);
            } else if (a?.t === 'prey.escolher') {
                const pkName = catalog.pokemonNames?.[a.pk] || `especie #${a.pk}`;
                const reason = tracker.lastPreyDecision?.pk === a.pk && tracker.lastPreyDecision?.cartela === a.cartela
                    ? tracker.lastPreyDecision.reason
                    : '';
                pushLog('prey', `Auto-Prey (Cartela ${Number(a.cartela) + 1}): ${pkName} (#${a.pk})${reason ? ` · ${reason}` : ''}`);
            } else if (a?.t === 'boss.entrar') {
                pushLog('ok', `Auto-Boss: desafiando ${lastWelcome?.bossesCatalogo?.find?.((b) => b?.key === a.key)?.name ?? a.key}.`);
            } else if (a?.t === 'torre.entrar') {
                pushLog('ok', `Torre Eterna: entrando rumo ao Andar ${a.alvo}...`);
            } else if (a?.t === 'torre.sair') {
                pushLog('warn', 'Torre Eterna: pedindo para sair da subida.');
            } else if (a?.t === 'outland.tier') {
                const info = outlandTier(a.tier);
                pushLog('ok', `Outland: subindo para ${info ? `${info.rotulo} (${info.mult}x)` : `tier ${a.tier}`}.`);
            } else if (a?.t === 'torre.escolher') {
                const pkSuffix = a.pokemonId != null ? ` (#${a.pokemonId})` : '';
                pushLog('ok', `Torre Eterna: vantagem selecionada (${a.opcao}${pkSuffix}).`);
            }
        }
        if (automatic) pumpSpacedActions();
        return sentCount;
    };

    const sendBatchWithLogs = (actions, batchLogs = [], { automatic = true } = {}) => {
        const list = Array.isArray(actions) ? actions : [];
        const emitLogs = () => {
            for (const lg of batchLogs || []) pushLog(lg.kind || 'ok', lg.text);
        };
        if (list.length === 0) {
            emitLogs();
            return 0;
        }
        let remaining = list.length;
        let flushedLogs = false;
        const onSent = () => {
            remaining -= 1;
            if (remaining <= 0 && !flushedLogs) {
                flushedLogs = true;
                emitLogs();
            }
        };
        return sendActions(list, null, { automatic, onSent });
    };

    const towerChoiceWaitFor = (esc, andar, syncedNow) => {
        if (towerChoiceWaitMs <= 0) return 0;
        if (!humanPace.enabled) return towerChoiceWaitMs;
        const ate = Number(esc?.ate) || 0;
        const key = `${Number(andar) || 0}:${ate}`;
        tracker.towerChoiceWaitByKey ??= {};
        if (tracker.towerChoiceWaitByKey[key] == null) {
            const keys = Object.keys(tracker.towerChoiceWaitByKey);
            if (keys.length > 16) delete tracker.towerChoiceWaitByKey[keys[0]];
            tracker.towerChoiceWaitByKey[key] = humanPace.towerChoiceWait(towerChoiceWaitMs, {
                isBoss: esc?.tipo === 'chefe',
                remainingMs: ate > 0 ? ate - syncedNow : Infinity,
            });
        }
        return tracker.towerChoiceWaitByKey[key];
    };

    /** Entrar na fila do PvP espera a vez entre as contas; consultar ou sair não. */
    const sendPvpActions = (actions, { urgent = false, note = null } = {}) => {
        if (!actions.some((a) => a.t === 'pvp.fila.entrar')) {
            if (sendActions(actions) > 0 && note) pushLog('info', note);
            return;
        }
        paced('pvp', () => {
            const pvp = tracker.pvp;
            const wanted = (config.pvpQueue && !pvp?.halted) || (config.pvpKeepAlive === true && pvp?.keepAliveIn);
            if (!pvp || pvp.na || !wanted || nowFn() < Number(pvp.waitUntil || 0) || sendActions(actions) === 0) return false;
            if (note) pushLog('info', note);
            return true;
        }, { urgent });
    };

    const resolveEconomyFlag = (state) => {
        if (config.economyPingOnly || config.economyMode === 'on') return true;
        if (config.economyMode === 'off') return false;
        // Em modo auto, so ativa cliente.economia no servidor se a captura de caidos estiver desligada;
        // mesmo em contas VIP, o feed de campo e o que mostra os caidos para o bot jogar a bola.
        if (config.caidosEnabled !== false) return false;
        return Boolean(state?.loja?.vip && (state?.automation?.autoBallSemParar || state?.automation?.autoBallAteCapturar));
    };

    let nextListingExtensionAt = -Infinity;
    const extendExpiringListings = (state, listings, ts) => {
        if (!config.autoExtendListings || config.economyPingOnly || !Array.isArray(listings)) return false;
        let sent = false;
        const byId = new Map(listings.map((listing) => [String(listing.id), listing]));
        for (const [id, request] of listingExtensionRequests) {
            const listing = byId.get(id);
            const expiry = listing?.expiraEm ?? listing?.terminaEm ?? listing?.fimEm ?? listing?.vencimento;
            const expiredTtl = nowFn() - Number(request?.at || 0) >= 300_000;
            if (!listing || expiredTtl || (expiry != null && request.expiry != null && Number(expiry) > Number(request.expiry))) {
                listingExtensionRequests.delete(id);
            }
        }
        const dailyFee = marketRulesOf(lastWelcome).diaria;
        let available = Number(automaticBudgetState(state)?.gold || 0) - automaticGoldReserve();
        for (const action of evaluateOwnListingsExtension(listings, ts, { autoExtend: true })) {
            if (nowFn() < nextListingExtensionAt || screenGapMs() > 0) break; // uma por vez; o resto sai nos próximos ciclos
            const id = String(action.id);
            if (listingExtensionRequests.has(id)) continue;
            const listing = byId.get(id);
            const expiry = listing.expiraEm ?? listing.terminaEm ?? listing.fimEm ?? listing.vencimento ?? null;
            const previous = spendLedger.fees.get(id);
            const verdict = checkListingRenewal({ listing, expiry, previous, fee: dailyFee, maxPct: config.autoExtendMaxFeePct, now: ts, listAt: ownListingsAt });
            if (verdict.stop) {
                if (previous?.warned) continue;
                spendLedger.fees.set(id, { paid: 0, renewals: 0, expiry: null, at: ts, tries: 0, ...previous, warned: true });
                saveSpendLedger();
                pushLog('warn', `Renovação do anúncio #${id} parou: ${verdict.stop}`);
                continue;
            }
            if (!verdict.next || available < dailyFee) continue;
            // Grava antes de pedir: sem o registro, um reinicio pagaria a mesma diaria de novo.
            const undo = () => {
                if (previous) spendLedger.fees.set(id, previous);
                else spendLedger.fees.delete(id);
            };
            spendLedger.fees.set(id, verdict.next);
            if (!saveSpendLedger()) {
                undo();
                continue;
            }
            if (!sendFrame(action)) {
                undo();
                saveSpendLedger();
                continue;
            }
            noteScreenSend();
            nextListingExtensionAt = nowFn() + humanPace.marketCancelGap(MARKET_CANCEL_GAP_MS);
            listingExtensionRequests.set(id, { at: nowFn(), cost: dailyFee, expiry });
            available -= dailyFee;
            sent = true;
            pushLog('info', `Renovação de anúncio #${id} enviada por 1 dia (diária de ${marketMoney(dailyFee, 'gold')}).`);
        }
        return sent;
    };
    // Só a aba "Meus anúncios" diz quando cada um vence, e o jogo só manda essa lista quando alguém pede.
    const refreshOwnListings = () => {
        if (!config.autoExtendListings || config.economyPingOnly || humanCheckOpen) return;
        if (routineRestMs() > 0) return;
        const ts = getSyncedNowMs();
        if (ts - Math.max(ownListingsAskedAt, ownListingsAt) < ownListingsRefreshMs) return;
        const cap = merger.getState()?.teto;
        if (cap?.anunciadosDepot === 0 && cap?.anunciadosColecao === 0) return; // nada anunciado
        if (!canSendPanelQuery()) {
            schedulePanelQueryRetry(() => refreshOwnListings());
            return;
        }
        if (humanPace.enabled) {
            nextMarketQueryAt = Math.max(nextMarketQueryAt, nowFn() + humanPace.range(1_200, 3_200));
        }
        if (queueMarketQueries([{ t: 'market.meus' }])) {
            notePanelQuerySent();
            ownListingsAskedAt = ts;
            ownListingsRefreshMs = humanPace.interval(OWN_LISTINGS_REFRESH_MS, { minFactor: 1, maxFactor: 1.35, floorMs: OWN_LISTINGS_REFRESH_MS });
        }
    };
    const requestListingExtension = () => {
        if (!config.autoExtendListings || config.economyPingOnly || !ownListings.length && !listingExtensionRequests.size) return;
        paced('estender', () => extendExpiringListings(merger.getState(), ownListings, getSyncedNowMs()));
    };

    // O tracker vive na memória; estes dois campos também ficam gravados, presos ao nick que está jogando.
    const SHINY_RETURN_HOLD_MS = 120_000;
    const restoreRuntimeTracker = (state) => {
        const nick = runtimeIdentity(state?.nick || session?.nick);
        if (!nick) return;
        if (tracker.runtimeNick !== nick) {
            if (tracker.runtimeNick) {
                // Outro login no jogo embutido: o que era da conta anterior não vale para esta.
                tracker.savedAutoBall = null;
                tracker.autoBallRestoreSent = false;
                tracker.autoBallRestoreTries = 0;
                tracker.shinyBuffReturnSlug = null;
                tracker.shinyBuffReached = null;
                tracker.shinyBuffTries = 0;
                tracker.shinyBuffHuntAt = 0;
                tracker.potionList = null;
                tracker.potionOrderAsked = null;
                tracker.gameTakeovers = null;
            }
            const heal = runtimeStore.get(nick).nativeHeal;
            tracker.nativeHealOff = Object.fromEntries(heal.off.map((id) => [id, true]));
            tracker.nativeHealSeen = Object.fromEntries(heal.seen.map((id) => [id, true]));
            tracker.runtimeNick = nick;
            tracker.restoreAutoBall = true;
            tracker.restoreShinyReturn = true;
        }
        if (tracker.restoreAutoBall && state?.automation) {
            tracker.restoreAutoBall = false;
            // Alguma opção ligada agora: foi religada no jogo depois, e é ela que vale.
            if (!state.automation.autoBallAteCapturar && !state.automation.autoBallSemParar) {
                tracker.savedAutoBall ??= runtimeStore.get(nick).savedAutoBall;
            }
        }
        if (tracker.restoreShinyReturn && state?.huntSlug) {
            tracker.restoreShinyReturn = false;
            const saved = runtimeStore.get(nick).shinyReturn;
            const age = saved ? nowFn() - saved.at : 0;
            if (saved && age >= 0 && age <= SHINY_RETURN_MAX_AGE_MS && state.huntSlug === saved.target) {
                tracker.shinyBuffReturnSlug ??= saved.slug;
                tracker.shinyBuffReached = saved.target;
                tracker.shinyBuffHoldUntil = getSyncedNowMs() + SHINY_RETURN_HOLD_MS;
            }
        }
    };
    // Chamado por ciclo; a gravação em disco só acontece quando algum valor muda.
    const saveRuntimeTracker = () => {
        const nick = tracker.runtimeNick;
        if (!nick) return;
        if (!tracker.restoreAutoBall) runtimeStore.setSavedAutoBall(nick, tracker.savedAutoBall);
        runtimeStore.setNativeHeal(nick, { off: tracker.nativeHealOff, seen: tracker.nativeHealSeen });
        if (!tracker.restoreShinyReturn) {
            const target = tracker.shinyBuffReached || config.shinyBuffHuntSlug;
            runtimeStore.setShinyReturn(nick, tracker.shinyBuffReturnSlug && target
                ? { slug: tracker.shinyBuffReturnSlug, target } : null);
        }
    };

    const runTickForState = (state, { ignorePingOnly = false, forceRestock = false, forcePrey = false } = {}) => {
        if (config.economyPingOnly && !ignorePingOnly) return [];
        if (connectionMode === 'browser-bridge' && !activeBridge?.isReady()) return [];
        syncHuntSampleWindow(state, nowFn());
        restoreRuntimeTracker(state);
        if (config.useGameAutomations) return [];
        noteGameTakeovers(state);
        sweepAutomationRequests();
        if (forceRestock) buyRefusals.clear(); // a pessoa pediu agora
        const evalCatalog = {
            ...catalog,
            huntSpeciesId: catalog.huntSpeciesBySlug?.[state?.huntSlug] ?? null,
            huntGuideRanked: Array.isArray(huntGuideRanking?.ranked) ? huntGuideRanking.ranked : null,
            speciesById: advisorSpecies?.byId || null,
            typeChart: lastWelcome?.tabelaTipos || null,
            diaSazonal: seasonalDayState || state?.diaSazonal || null,
        };
        const isAutoSwapActive = (
            config.farmObjective === 'pokedex' ||
            config.farmObjective === 'topcatch' ||
            config.farmObjective === 'bestiary' ||
            config.farmObjective === 'team-pvp'
        ) && Boolean(objectiveTargetSlug);
        const isGuideAuto = config.huntGuideMode === 'auto' && Boolean(huntGuideTarget);
        const effectiveTargetSlug = isAutoSwapActive
            ? objectiveTargetSlug
            : (isGuideAuto ? huntGuideTarget : (tracker.lastHuntSlug || null));
        const breathing = routineRestMs() > 0;
        const syncedNow = getSyncedNowMs();
        const raid = eventStatus.raid && !eventStatus.raid.recusa ? eventStatus.raid : state?.raid;
        const showdown = eventStatus.showdown?.campeonato ? eventStatus.showdown : state?.showdown;
        const raidToken = checkRaidTokenMissing(tracker, { raid, state, config, nowMs: nowFn(), serverNowMs: syncedNow });
        if (raidToken.refresh) {
            tracker.lastRaidInfoAt = 0;
            tracker.nextRaidInfoAt = 0;
        }
        if (raidToken.warn) pushLog('warn', 'Raid: as inscrições estão abertas, mas falta 1 Boss Token. A conta entra sozinha se o token aparecer antes do fim do prazo.');
        if (!breathing && (config.autoRaidEnroll || config.autoRaidTeam) && syncedNow >= (tracker.nextRaidInfoAt || 0)) {
            if (!canSendPanelQuery()) {
                schedulePanelQueryRetry(runDelayedTick);
            } else if (sendFrame({ t: 'raid.info' })) {
                notePanelQuerySent();
                tracker.lastRaidInfoAt = syncedNow;
                tracker.nextRaidInfoAt = syncedNow + humanPace.interval(600_000, { minFactor: 0.9, maxFactor: 1.3, floorMs: 540_000 });
            }
        }
        if (!breathing && config.autoShowdownEnroll && syncedNow >= (tracker.nextShowdownInfoAt || 0)) {
            if (!canSendPanelQuery()) {
                schedulePanelQueryRetry(runDelayedTick);
            } else if (sendFrame({ t: 'showdown.info', resumo: true })) {
                notePanelQuerySent();
                tracker.lastShowdownInfoAt = syncedNow;
                tracker.nextShowdownInfoAt = syncedNow + humanPace.interval(600_000, { minFactor: 0.9, maxFactor: 1.3, floorMs: 540_000 });
            }
        }
        const evolutionReadyList = config.autoPokedexEvolve === true && !pendingEvolution && state && nowFn() >= nextEvolutionScanAt
            ? buildEvolutionReadyList({
                ...state,
                pokemons: (Array.isArray(state.pokemons) ? state.pokemons : []).filter((pk) => pk && !pk.anunciado && !pk.ehTeste && !pokemonRequests.has(String(pk.id))),
            })
            : null;
        // Nada pronto: não refaz a conta de toda a caixa a cada mensagem do jogo.
        if (evolutionReadyList && !pickPokedexEvolution(state, evolutionReadyList, config, tracker, syncedNow)) nextEvolutionScanAt = nowFn() + 10_000;
        const bossRotation = config.autoBossEnabled === true && lastWelcome?.bossesJogaveis?.length ? buildBossRotation(state, syncedNow) : null;
        const liveBuffs = getLiveBuffsSnapshot();
        const shinyBuffBlocked = config.economyPingOnly || (state?.noCentro === true && tracker.manualCenter === true);
        if (!shinyBuffBlocked) {
            const prevShinyReturnSlug = tracker.shinyBuffReturnSlug ?? null;
            const prevShinyBuffTries = tracker.shinyBuffTries ?? 0;
            const prevShinyBuffHuntAt = tracker.shinyBuffHuntAt ?? 0;
            const shinyHunt = evaluateShinyBuffHunt({ state, liveBuffs, config, tracker, nowMs: syncedNow, humanPace });
            if (shinyHunt) {
                const queued = queueObjectiveHuntSwap(
                    shinyHunt.slug,
                    shinyHunt.phase === 'buff' ? 'Buff de Shiny ativo' : 'Buff de Shiny acabou',
                    { source: 'shinybuff', phase: shinyHunt.phase },
                );
                if (!queued && pendingHuntSlug !== shinyHunt.slug) {
                    tracker.shinyBuffTries = prevShinyBuffTries;
                    tracker.shinyBuffHuntAt = prevShinyBuffHuntAt;
                    if (shinyHunt.phase === 'buff' && prevShinyReturnSlug == null) {
                        tracker.shinyBuffReturnSlug = null;
                    }
                }
            }
        }
        const budget = automaticBudgetState(state);
        tracker.trainerTeamSwapPending = trainerTracker.trainerTeamSwapPending || null;
        const preyNeedsGuideRanking = (() => {
            if (config.preyEnabled === false || config.preySelection === 'manual' || config.economyPingOnly) return false;
            const dia = getSeasonalDayKey(syncedNow);
            const prey = state?.automation?.prey?.dia === dia ? state.automation.prey : null;
            if (!prey || !Array.isArray(prey.cartelas)) return false;
            const hasPendingPick = prey.cartelas.some((c) => c && Array.isArray(c.lista) && c.lista.length > 0 && c.pk == null);
            if (!hasPendingPick) {
                tracker.preyRankingWaitAt = 0;
                return false;
            }
            const hasFreshRanking = Array.isArray(huntGuideRanking?.ranked)
                && huntGuideRanking.ranked.length > 0
                && String(huntGuideRanking.pokemonId) === String(state?.activeId)
                && nowFn() - Number(huntGuideRanking.fetchedAt || 0) < 300_000;
            if (hasFreshRanking) {
                tracker.preyRankingWaitAt = 0;
                return false;
            }
            const canComputeRanking = Boolean((status === 'bridge' && typeof activeBridge?.readHuntGuide === 'function')
                || (headlessHuntGuide?.evaluate && lastWelcome));
            if (!canComputeRanking) return false;
            if (!tracker.preyRankingWaitAt) tracker.preyRankingWaitAt = syncedNow;
            if (!huntGuideRequest) void checkHuntGuide({ forPrey: true });
            return syncedNow - tracker.preyRankingWaitAt < 6_000;
        })();
        const bossActions = config.economyPingOnly ? [] : evaluateAutoBoss(state, {
            bossRotation,
            raid,
            config,
            tracker,
            nowMs: syncedNow,
            combatLockMs: getCombatLockMs(state),
            hasCatchPriority: hasFieldCatchPriority(state),
            humanPace,
        });
        if (tracker.bossNotice) {
            pushLog('warn', tracker.bossNotice);
            tracker.bossNotice = null;
        }
        if (humanPace.enabled && pendingCapture && !pendingCapture.shiny && config.caidosEnabled !== false && !state?.noCentro) {
            const hasNewShiny = field.getFallenCorpses(syncedNow, config.prioritizeExpiring !== false)
                .some((c) => c.shiny && c.slot !== pendingCapture.slot);
            if (hasNewShiny) clearBallReaction();
        }
        const prevLastBallThrowAt = tracker.lastBallThrowAt;
        const prevNextBallThrowAt = tracker.nextBallThrowAt;
        const prevSlotThrownSnapshot = tracker.slotThrownAt ? { ...tracker.slotThrownAt } : {};
        const actions = evaluateHeadlessTick({
            state: budget && (raid || showdown) ? { ...budget, raid, showdown } : budget,
            field,
            catalog: evalCatalog,
            config: {
                ...config,
                minGoldReserve: automaticGoldReserve(),
                targetHuntSlug: effectiveTargetSlug,
                preyWaitForRanking: preyNeedsGuideRanking,
            },
            tracker,
            nowMs: syncedNow,
            forceRestock,
            forcePrey,
            desiredMissingKeys: getDesiredMissingKeysForTick(state),
            evolutionReadyList,
            liveBuffs,
            towerInfo,
            humanPace,
        });
        noteHealNews();
        saveRuntimeTracker();
        const sentActions = forceRestock ? [] : null;
        sendActions(actions, sentActions, {
            automatic: !forceRestock && !forcePrey,
            captureMeta: { prevLastBallThrowAt, prevNextBallThrowAt, prevSlotThrownSnapshot, markedAt: syncedNow },
        });
        sendActions(bossActions, null, { automatic: true });
        const moreFallen = !pendingCapture
            && actions.some((a) => a.t === 'ball.throw')
            && field.getFallenCorpses(syncedNow, config.prioritizeExpiring !== false).length > 1;
        if (moreFallen) {
            scheduleCampoDrain();
        }
        const tcWaitMs = state?.torre?.escolha
            ? towerChoiceWaitFor(state.torre.escolha, state.torre.andar, syncedNow)
            : towerChoiceWaitMs;
        const towerChoiceActions = evaluateTowerChoice(state, {
            config,
            tracker,
            nowMs: syncedNow,
            waitMs: tcWaitMs,
        });
        if (towerChoiceActions.length > 0) sendActions(towerChoiceActions);
        // Verificação do jogo aberta: daqui para baixo nada é urgente.
        if (humanCheckOpen) return sentActions || actions;
        requestPvpMonthly(state);
        if (towerLigada && !towerInfo && nowFn() >= nextTowerInfoReqAt) {
            requestTowerSync();
        }
        // Passou das 18h e a resposta guardada ainda é do dia anterior: pergunta de novo, como quem reabre a tela.
        const towerRolloverAt = config.autoTowerEnabled === true && towerLigada && Number(towerInfo?.proximaVirada) > 0
            ? Number(towerInfo.proximaVirada) + humanPace.dailyWindowOffset('towerDay', chaveDoDiaTorre(Number(towerInfo.proximaVirada)))
            : Infinity;
        if (!breathing && syncedNow >= towerRolloverAt && nowFn() >= nextTowerRolloverAskAt
            && canSendPanelQuery() && requestTowerSync()) {
            nextTowerRolloverAskAt = nowFn() + 30 * 60_000;
        }
        const towerActions = evaluateAutoTowerEntry(state, {
            towerInfo,
            raid,
            config,
            tracker,
            nowMs: syncedNow,
            combatLockMs: getCombatLockMs(state),
            hasCatchPriority: hasFieldCatchPriority(state),
            humanPace,
        });
        if (tracker.towerNotice) {
            pushLog('warn', tracker.towerNotice);
            tracker.towerNotice = null;
        }
        if (tracker.towerInfoStale && requestTowerSync()) tracker.towerInfoStale = false;
        if (towerActions.length > 0) sendActions(towerActions);
        if (config.autoRaidTeam === true && state && !breathing) {
            const brtNow = new Date(Number(syncedNow) - 3 * 3600_000);
            const raidEnrolled = Boolean(raid?.eu?.inscrito ?? raid?.inscrito);
            const edition = raid?.edicao;
            const windowKnown = Number.isFinite(edition?.inscricoesDe) && Number.isFinite(edition?.equipeAte);
            const canEdit = windowKnown ? syncedNow >= edition.inscricoesDe && syncedNow < edition.equipeAte
                : brtNow.getUTCDay() === 1 && brtNow.getUTCHours() < 16;
            const editionKey = edition?.id ?? getSeasonalTypeWindow(syncedNow).key;
            const raidOpenAt = windowKnown
                ? edition.inscricoesDe
                : (Date.UTC(brtNow.getUTCFullYear(), brtNow.getUTCMonth(), brtNow.getUTCDate(), 0, 0, 0) + 3 * 3600_000);
            const raidTeamWaitUntil = humanPace.enabled
                ? raidOpenAt + humanPace.dailyWindowOffset('raid', `team:${editionKey}`)
                : 0;
            const raidTeamCloseMargin = windowKnown ? (edition.equipeAte - syncedNow) : Infinity;
            const raidTeamWindowReady = !humanPace.enabled
                || raidTeamCloseMargin <= 10 * 60_000
                || syncedNow >= raidTeamWaitUntil;
            const raidTeamNextAt = tracker.nextRaidTeamRequestAt ?? ((tracker.lastRaidTeamRequestAt || 0) + 60_000);
            if (canEdit && raidEnrolled && raidTeamWindowReady && !raid?.eu?.equipeIds?.length
                && tracker.raidTeamConfirmedEdition !== editionKey && syncedNow >= raidTeamNextAt) {
                const bestRaid = selectBestRaidTeam(state?.pokemons || [], advisorSpecies?.byId, 5, config.raidPinnedIds, raidBossFor(syncedNow), poderNaRaid);
                if (bestRaid.pokemonIds.length > 0) {
                    const raidFrame = { t: 'raid.equipe', pokemonIds: bestRaid.pokemonIds };
                    sendActions([raidFrame], null, {
                        automatic: true,
                        onSent: () => {
                            const sentNow = getSyncedNowMs();
                            tracker.lastRaidTeamRequestAt = sentNow;
                            tracker.nextRaidTeamRequestAt = sentNow + humanPace.cooldown(60_000, { minExtra: 0.08, maxExtra: 0.45 });
                            tracker.raidTeamRequest = { editionKey, ids: bestRaid.pokemonIds.map(String) };
                            pushLog('info', `Auto-Raid: escalação de ${bestRaid.pokemonIds.length} Pokémon enviada. Aguardando confirmação.`);
                        },
                    });
                }
            }
        }
        tracker.pvp ??= {};
        const decayNear = config.pvpKeepAlive === true && tracker.pvp.decayAt != null
            && tracker.pvp.decayAt - syncedNow <= normalizePvpKeepAliveHours(config.pvpKeepAliveHours) * 3_600_000;
        if (!config.economyPingOnly && config.pvpAutoTeam && (!breathing || decayNear)) {
            const now = nowFn();
            if (!advisorSpecies && !options.disableAdvisor
                && now - (trainerTracker.lastPvpCatalogRequestAt ?? -Infinity) >= 30_000) {
                trainerTracker.lastPvpCatalogRequestAt = now;
                void ensureSpeciesCatalog();
            }
            const allowPvpQuery = canSendPanelQuery();
            const autoPvpRes = evaluateAutoPvpTeam({
                state,
                pvp: tracker.pvp,
                config,
                tracker: trainerTracker,
                nowMs: now,
                serverNowMs: syncedNow,
                speciesCatalog: advisorSpecies?.byId || lastWelcome?.especies || null,
                humanPace,
                canQueryInfo: allowPvpQuery,
            });
            const sentAutoPvp = sendBatchWithLogs(autoPvpRes.actions, autoPvpRes.logs, { automatic: true });
            if (sentAutoPvp > 0 && autoPvpRes.actions.some((a) => a.t === 'pvp.info' || a.t === 'pvp.formacoes')) {
                notePanelQuerySent();
            } else if (!allowPvpQuery && !autoPvpRes.actions.length) {
                schedulePanelQueryRetry(runDelayedTick);
            }
        }
        const allowQueueInfo = canSendPanelQuery(decayNear);
        const gameQueue = gameOwns(state, 'pvpFila', syncedNow);
        const pvpActions = evaluatePvpQueue(tracker.pvp, config, nowFn(), { humanPace, canQueryInfo: allowQueueInfo, gameQueue });
        if (pvpActions.length) {
            sendPvpActions(pvpActions, { urgent: decayNear });
            if (pvpActions.some((a) => a.t === 'pvp.info')) notePanelQuerySent();
        } else if (!allowQueueInfo && config.pvpQueue && !tracker.pvp.na && !tracker.pvp.asked) {
            schedulePanelQueryRetry(runDelayedTick);
        }
        const allowKeepAliveInfo = canSendPanelQuery(decayNear);
        const keepAlive = evaluatePvpKeepAlive(tracker.pvp, config, nowFn(), syncedNow, { humanPace, canQueryInfo: allowKeepAliveInfo, gameQueue });
        if (keepAlive.actions.length) {
            sendPvpActions(keepAlive.actions, { urgent: true, note: keepAlive.note });
            if (keepAlive.actions.some((a) => a.t === 'pvp.info')) notePanelQuerySent();
        } else if (!allowKeepAliveInfo && config.pvpKeepAlive === true) {
            schedulePanelQueryRetry(runDelayedTick);
        }
        if (config.autoGymChallenge && (!breathing || tracker.gym?.sent)) {
            const raidLock = (raid?.eu?.inscrito ?? raid?.inscrito) ? Number(raid?.edicao?.equipeAte) || 0 : 0;
            const gymBusy = (st, now) => Boolean(config.economyPingOnly || isInTimedActivity(st, now) || tracker.pvp?.na
                || (raidLock && Math.abs(now - raidLock) < 3_600_000));
            const gym = tracker.gym ??= createGymAuto();
            const allowGymInfo = canSendPanelQuery();
            const gymStep = evaluateGymAuto(gym, {
                config,
                state,
                busy: gymBusy(state, syncedNow),
                nowMs: nowFn(),
                humanPace,
                canQueryInfo: allowGymInfo,
            });
            // Pedido que não saiu não conta como tentativa: recomeça pela lista.
            const challenge = gymStep.actions.find((a) => a.t === 'ginasio.desafiar');
            if (challenge) {
                paced('ginasio', () => {
                    if (tracker.gym !== gym || !config.autoGymChallenge || gymBusy(merger.getState(), getSyncedNowMs())) return false;
                    if (sendActions(gymStep.actions) === 0) return false;
                    markGymSent(gym, nowFn(), challenge.tipo);
                    if (gymStep.note) pushLog(gymStep.note.kind, gymStep.note.text);
                    return true;
                }, { onDrop: () => { if (tracker.gym === gym) tracker.gym = restartGymAuto(gym, nowFn(), challenge.tipo); } });
            } else if (gymStep.actions.length) {
                if (sendActions(gymStep.actions) === 0) tracker.gym = restartGymAuto(gym, nowFn());
                else if (gymStep.actions.some((a) => a.t === 'ginasio.info' || a.t === 'ginasio.painel')) notePanelQuerySent();
            } else {
                if (gymStep.note) pushLog(gymStep.note.kind, gymStep.note.text);
                if (!allowGymInfo && !gym.sent) schedulePanelQueryRetry(runDelayedTick);
            }
        }
        const arenaClosed = inClosedArena(state);
        if (!arenaClosed) sortHatchedEggs(state); // antes do Treinador, para ele não começar a upar quem vai sair
        if (!config.economyPingOnly && config.trainerEnabled) {
            if (!breathing && !arenaClosed) {
                const trRes = evaluateTrainerPlan({
                    state,
                    config,
                    tracker: trainerTracker,
                    nowMs: syncedNow,
                    catalog,
                    speciesCatalog: advisorSpecies || null,
                    humanPace,
                });
                sendBatchWithLogs(trRes.actions, trRes.logs, { automatic: true });
            }

            if (!breathing || trainerTracker.trainerTeamSwapPending) {
                const rotRes = evaluateTrainerTeamRotation({
                    state,
                    config,
                    tracker: trainerTracker,
                    nowMs: syncedNow,
                    catalog,
                    speciesCatalog: advisorSpecies || null,
                    normalEvolutionNota: (pk) => {
                        return normalFinalNota(planOf(pk));
                    },
                    combatLockMs: getCombatLockMs(state),
                    hasCatchPriority: hasFieldCatchPriority(state),
                    manualCenter: tracker.manualCenter === true,
                    towerPendingEntry: Boolean(tracker.towerPendingEntry || tracker.bossPendingEntry),
                    lastHuntSlug: tracker.lastHuntSlug || null,
                    humanPace,
                    pendingMoves: spacedQueue.filter((entry) => TRAINER_SWAP_ACTIONS.has(entry.action.t)).length
                        + (spacedTurn && TRAINER_SWAP_ACTIONS.has(spacedTurn.action?.t) ? 1 : 0),
                });
                tracker.trainerTeamSwapPending = trainerTracker.trainerTeamSwapPending || null;
                sendBatchWithLogs(rotRes.actions, rotRes.logs, { automatic: true });
                if (rotRes.pending && state?.noCentro === true) {
                    const centerWait = Math.max(0, Number(state.centroLivreEm || 0) - syncedNow);
                    const delayMs = humanPace.enabled
                        ? (centerWait > 0 ? centerWait + humanPace.range(350, 1_350) : humanPace.range(1_250, 2_700))
                        : (centerWait > 0 ? centerWait + 250 : TEAM_MOVE_COOLDOWN_MS + 150);
                    scheduleTrainerCenterReturnTick(delayMs);
                }
            }

            if (!breathing && !arenaClosed && !pendingEvolution) {
                const heldEvolutions = tracker.evolveRetryAt || {};
                const evoRes = evaluateTrainerAutoEvolve({
                    state: state && Array.isArray(state.pokemons) && Object.keys(heldEvolutions).length
                        ? { ...state, pokemons: state.pokemons.filter((pk) => !(syncedNow < Number(heldEvolutions[pk?.id] || 0))) }
                        : state,
                    config,
                    tracker: trainerTracker,
                    nowMs: syncedNow,
                    speciesIndex: advisorSpecies,
                    pedras: lastWelcome?.pedrasEvolucao || null,
                    humanPace,
                });
                sendBatchWithLogs(evoRes.actions, evoRes.logs, { automatic: true });
            }
        } else {
            trainerTracker.trainerTeamSwapPending = null;
            tracker.trainerTeamSwapPending = null;
            clearTrainerCenterReturnTimer();
        }
        if (!config.economyPingOnly && config.autoExtendListings === true && syncedNow >= (tracker.nextExtendListingsAt || 0)) {
            tracker.lastExtendListingsAt = syncedNow;
            tracker.nextExtendListingsAt = syncedNow + humanPace.interval(60_000, { minFactor: 0.9, maxFactor: 1.4, floorMs: 60_000 });
            if (!breathing && !arenaClosed) refreshOwnListings();
            requestListingExtension();
        }
        if (!breathing && !config.economyPingOnly && config.autoOptimizeGear === true) {
            const gearActions = evaluateGearOptimization(state, syncedNow, trainerTracker, { autoOptimizeGear: true });
            if (gearActions.length) sendActions(gearActions, null, { automatic: true });
        }
        if (humanPace.enabled) {
            const localNow = nowFn();
            let earliestWakeup = Infinity;
            const considerLocal = (at) => {
                if (Number.isFinite(at) && at > localNow && at < earliestWakeup) earliestWakeup = at;
            };
            const considerSynced = (at) => {
                if (Number.isFinite(at) && at > syncedNow) considerLocal(localNow + (at - syncedNow));
            };
            if (config.pvpQueue || config.pvpKeepAlive || config.pvpAutoTeam) {
                considerLocal(Number(tracker.pvp?.screenReadUntil));
            }
            considerSynced(Number(tracker.seasonalSwapPending?.readyAt));
            considerSynced(Number(tracker.routineTeamSwapPending?.readyAt));
            for (const entry of [tracker.bossPendingEntry, tracker.towerPendingEntry]) {
                if (Number(entry?.readyAt) > 0) considerSynced(Number(entry.readyAt) + (Number(entry.readyPauseMs) || 0));
            }
            considerSynced(Number(tracker.towerPendingEntry?.healUntil));
            if (tracker.bossFight?.endedAt) considerSynced(Number(tracker.bossFight.endedAt) + (Number(tracker.bossFight.waitMs) || 0));
            considerSynced(Number(tracker.centerReturnAfterAt));
            considerSynced(towerRolloverAt);
            if (breathing) considerLocal(localNow + routineRestMs());
            if (Number.isFinite(earliestWakeup)) scheduleHumanWakeup(earliestWakeup);
        }
        const choice = tracker.potionChoice;
        const potionDecision = choice ? `${choice.id}|${choice.reason}` : '';
        if (choice && potionDecision !== tracker.lastPotionChoiceDecision) {
            pushLog('info', `Poções · ${choice.name} recomendada · ${choice.reason}.`);
        }
        tracker.lastPotionChoiceDecision = potionDecision;
        const report = tracker.lastRestockReport;
        if (!forceRestock && report?.blockedByGold && nowFn() - (tracker.lastGoldReserveWarnAt || 0) >= 300_000) {
            tracker.lastGoldReserveWarnAt = nowFn();
            const goldFmt = formatIntBR(report.currentGold);
            const reserveFmt = formatIntBR(report.reserveGold);
            pushLog(
                'warn',
                report.currentGold <= report.reserveGold
                    ? `Restock bloqueado pela reserva de gold (${goldFmt} / reserva ${reserveFmt}). Ajuste "Reserva mínima gold" em Automação.`
                    : `Restock sem gold disponível após a reserva (${goldFmt} / reserva ${reserveFmt}).`
            );
        }
        return sentActions || actions;
    };

    // 4001 repetido: quem esta jogando no navegador nao deve ser derrubado a cada standby.
    const STANDBY_4001_RESET_MS = 30 * 60_000;
    let consecutive4001 = 0;
    let last4001At = 0;

    // Sessao rejeitada: antes de desistir, rele a sessao do navegador 2 vezes (token pode ter sido renovado).
    const SESSION_INVALID_MAX_RETRIES = 2;
    const SESSION_INVALID_RETRY_STEP_MS = 20_000;
    const SESSION_INVALID_RESET_MS = 10 * 60_000;
    let sessionInvalidRetries = 0;
    let sessionInvalidAt = 0;

    const loadSession = (forceRefresh = false) => {
        if (session && !forceRefresh) return session;
        const activeExistingProfile = getExistingProfile();
        const resolved = sessionResolver({
            nick: options.nick,
            token: options.token,
            dispositivo: options.dispositivo,
            sessionFile: options.sessionFile,
            cwd,
            ...(browserOptions.profileDir || activeExistingProfile ? {
                env: {},
                ...(activeExistingProfile
                    ? { extraDirs: [activeExistingProfile.levelDb], onlyExtraDirs: true }
                    : { onlyEmbeddedProfile: true, preferSessionCache: true }),
            } : {}),
        });
        session = resolved;
        if (boughtCountUnsaved) saveSpendLedger();
        const countedRules = boughtCountUnsaved ? config.sniperRules || [] : [];
        config = buildConfig(resolved.prefs, loadSavedConfig(configPath), options.initialConfig, options.isolatedAccount);
        if (countedRules.length) {
            // O disco ainda recusa a gravação: a releitura não pode devolver a contagem antiga.
            const counted = new Map(countedRules.map((r) => [r.id, Number(r.boughtQty || 0)]));
            config = normalizeConfigPatch(config, {
                sniperRules: (config.sniperRules || []).map((r) => (
                    counted.get(r.id) > Number(r.boughtQty || 0) ? { ...r, boughtQty: counted.get(r.id) } : r
                )),
            });
        }
        lastError = null;
        return session;
    };

    const handleBattleEvents = (msg) => {
        const eventos = Array.isArray(msg.ev)
            ? msg.ev
            : (Array.isArray(msg.eventos)
                ? msg.eventos
                : (Array.isArray(msg.evento)
                    ? msg.evento
                    : (msg.evento && typeof msg.evento === 'object' ? [msg.evento] : [msg])));
        const ts = nowFn();
        const syncedTs = getSyncedNowMs();
        let addedCorpse = false;
        for (const e of eventos) {
            if (!e || typeof e !== 'object') continue;
            try {
            if (field.applyBattleEvent?.(e, syncedTs)) {
                addedCorpse = true;
            }
            const kind = e.k || (e.t !== 'batalha' ? e.t : undefined) || e.tipo || e.acao || e.evento;
            auction.onEvent(kind, e);
            noteGameEvent(e, kind);
            if (kind === 'tfaPedir' && e.acao) {
                codeNeeded.add(String(e.acao));
                if (e.acao === 'compra') {
                    for (const [key, entry] of [...sniperPending]) {
                        if (entry.purchase.status === 'pendente') settleSniperPending(key, 'failed');
                    }
                }
                pushLog('warn', 'O jogo pede o código de verificação para esta ação. Ela só sai pela tela do jogo.');
                continue;
            }
            if (kind === 'aviso') {
                refuseSniperPurchase(e.msg);
                continue;
            }
            if (kind === 'mktSorteio' || kind === 'marketComprado' || kind === 'marketVendido') {
                handleSniperMarketEvent(kind, e);
                continue;
            }
            if (kind === 'ovoChocou') {
                hatchedEggs.note(e.pokemon?.id, nowFn());
                dropOrigin.note(e.pokemon, ts);
            }
            if (kind === 'autoVendaDepot' && typeof e.ativo === 'boolean') {
                merger.merge({ automation: { ...merger.getState()?.automation, autoVendaDepot: e.ativo } });
                gameSwitch.settle();
                continue;
            }
            if (kind === 'passeAuto' && typeof e.ativo === 'boolean' && !e.resgate && !e.pausa) {
                merger.merge({ automation: { ...merger.getState()?.automation, passeAuto: e.ativo } });
                gameSwitch.settle();
                continue;
            }
            if (CONFIG_EVENTS[kind] && e.cfg && typeof e.cfg === 'object') {
                merger.merge({ automation: { ...merger.getState()?.automation, [CONFIG_EVENTS[kind]]: e.cfg } });
                gameSwitch.settle();
            }
            if (REFUSAL_EVENTS[kind] && (e.recusa || e.tipo === 'recusa')) gameSwitch.refused(REFUSAL_EVENTS[kind]);
            if (kind === 'colecao' && !e.recusado && e.id != null && typeof e.naColecao === 'boolean') {
                const targetId = Number(e.id);
                if (Number.isFinite(targetId)) {
                    const curAuto = merger.getState()?.automation || {};
                    const curList = Array.isArray(curAuto.pokemonTravado)
                        ? curAuto.pokemonTravado.map(Number).filter(Number.isFinite)
                        : [];
                    const nextSet = new Set(curList);
                    if (e.naColecao) nextSet.add(targetId);
                    else nextSet.delete(targetId);
                    merger.merge({ automation: { ...curAuto, pokemonTravado: [...nextSet] } });
                    if (knownTravadoIds !== null) {
                        if (e.naColecao) knownTravadoIds.add(String(targetId));
                        else knownTravadoIds.delete(String(targetId));
                    }
                    if (e.naColecao && pokemonRequests.get(String(targetId))?.type === 'colecao.mover') {
                        pokemonRequests.delete(String(targetId));
                    }
                }
                continue;
            }
            if (kind === 'ataque') {
                stats.attacks += 1;
                screenContext.noteAttack();
            } else if (kind === 'cura') {
                stats.heals += 1;
                const potId = Number(e.itemId || ITEM_IDS.SMALL_POTION);
                const cost = Number(catalog.itemPrices?.[potId] ?? DEFAULT_ITEM_PRICES[potId] ?? DEFAULT_ITEM_PRICES[ITEM_IDS.SMALL_POTION] ?? 0);
                if (Number.isFinite(cost) && cost > 0) stats.spentGold += cost;
            } else if (kind === 'revive') {
                stats.revivesUsed += 1;
                const revId = Number(e.itemId || ITEM_IDS.REVIVE);
                const revCost = Number(catalog.itemPrices?.[revId] ?? DEFAULT_ITEM_PRICES[revId] ?? DEFAULT_ITEM_PRICES[ITEM_IDS.REVIVE] ?? 0);
                if (Number.isFinite(revCost) && revCost > 0) stats.spentGold += revCost;
            } else if (kind === 'autoHuntSemItens') {
                waitForCure(merger.getState());
            } else if (kind === 'autoHuntForteDemais') {
                const slug = tracker.lastHuntSlug || null;
                if (slug) tracker.huntTooStrong = { slug, until: syncedTs + HUNT_TOO_STRONG_MS };
                pushLog('warn', `O time só cai em ${catalog.huntNames?.[slug] || slug || 'nesta hunt'}, sem derrotar ninguém: a volta automática para ela fica parada por 1 h. Escolha uma hunt mais fraca.`);
            } else if (kind === 'morte' && e.quem === 'jogador') {
                stats.playerDeaths += 1;
                tracker.lastPlayerDeathAt = ts;
            } else if (kind === 'morte' && e.quem !== 'jogador') {
                stats.kills += 1;
                if (stats.lastKillAt > 0) {
                    const deltaMs = ts - stats.lastKillAt;
                    if (deltaMs > 0 && deltaMs <= 60_000) {
                        stats.killDeltaSumMs += deltaMs;
                        stats.killDeltaCount += 1;
                    }
                }
                stats.lastKillAt = ts;
                const xpPk = Number(e.xpPokemon ?? e.xp ?? 0);
                const xpTr = Number(e.xpTreinador ?? e.xp ?? 0);
                const gold = Number(e.ouro || 0);
                if (Number.isFinite(xpPk) && xpPk > 0) stats.xpGained += xpPk;
                if (Number.isFinite(xpTr) && xpTr > 0) stats.xpTrainerGained += xpTr;
                if (Number.isFinite(gold) && gold > 0) stats.goldGained += gold;
                if (Array.isArray(e.drops)) {
                    for (const d of e.drops) recordSessionDrop(d);
                }
            } else if (kind === 'bossMorto') {
                tracker.bossWonAt = syncedTs;
                const xpPk = Number(e.xpPokemon ?? e.xp ?? 0);
                const xpTr = Number(e.xpTreinador ?? e.xp ?? 0);
                const gold = Number(e.valor || e.ouro || 0);
                if (Number.isFinite(xpPk) && xpPk > 0) stats.xpGained += xpPk;
                if (Number.isFinite(xpTr) && xpTr > 0) stats.xpTrainerGained += xpTr;
                if (Number.isFinite(gold) && gold > 0) stats.goldGained += gold;
                if (Array.isArray(e.drops)) {
                    for (const d of e.drops) recordSessionDrop(d, { forceRare: true });
                }
            } else if (kind === 'bola') {
                stats.ballsThrown += 1;
                const bId = Number(e.ballId || 1);
                if (!stats.ballUses || typeof stats.ballUses !== 'object' || Array.isArray(stats.ballUses)) {
                    stats.ballUses = {};
                }
                stats.ballUses[bId] = (stats.ballUses[bId] || 0) + 1;
                lastBallThrown = bId;
                const ballCost = Number(catalog.ballPrices?.[bId] ?? DEFAULT_BALL_PRICES[bId] ?? 0);
                if (Number.isFinite(ballCost) && ballCost > 0) stats.spentGold += ballCost;
                if (e.shiny && !isNonWildScene(merger.getState())) {
                    if (e.slot != null) {
                        const p = pendingShinies.get(e.slot)
                            || { seenAt: ts, name: shinyMobName(e.nome, e.speciesId ?? e.p), speciesId: e.speciesId ?? e.p ?? null, level: e.level ?? e.nivel ?? null, goneAt: 0 };
                        p.touchAt = ts;
                        p.ballId = bId;
                        pendingShinies.set(e.slot, p);
                    }
                    const slotKey = e.slot != null ? `slot:${e.slot}` : null;
                    if (!slotKey || !seenShinySlots.has(slotKey)) {
                        if (slotKey) seenShinySlots.add(slotKey);
                        stats.shiniesSeen += 1;
                    }
                }
            } else if (kind === 'capturado') {
                stats.captures += 1;
                if (e.pokemon) recordCapturedRoll(e.pokemon);
                if (!(Number(e.vendidoAuto) > 0)) dropOrigin.note(e.pokemon, ts);
                const isShiny = Boolean(e.pokemon?.shiny);
                const name = e.pokemon?.nome || e.pokemon?.name || catalog.pokemonNames?.[e.pokemon?.speciesId] || `#${e.pokemon?.speciesId ?? '?'}`;
                const level = e.pokemon?.level ?? e.pokemon?.nivel ?? '?';
                const spId = Number(e.pokemon?.speciesId) || null;
                const pokemonId = e.pokemon?.id ?? null;
                const dupOwn = isShiny ? findRecentOwnShiny({ ts, pokemonId, speciesId: spId, name }) : null;
                if (isShiny) {
                    resolveShinyCapture(e.pokemon?.nome || e.pokemon?.name || '', e.slot ?? null);
                    if (!dupOwn) {
                        stats.shiniesCaptured += 1;
                        if (stats.shiniesSeen < stats.shiniesCaptured) {
                            stats.shiniesSeen = stats.shiniesCaptured;
                        }
                    }
                }
                const rollEsp = advisorSpecies?.byId?.get(Number(e.pokemon?.speciesId)) || null;
                const rollParts = capturedRollParts(e.pokemon, rollEsp, advisorSpecies?.ancestorsOf?.(Number(e.pokemon?.speciesId)) || []);
                // O jogo envia o gold recebido na venda automática junto com a captura.
                const saleGold = Number(e.vendidoAuto);
                if (Number.isFinite(saleGold) && saleGold > 0) {
                    stats.goldGained += saleGold;
                    stats.saleGold += saleGold;
                }
                const sale = Number.isFinite(saleGold) && saleGold > 0
                    ? `Vendido por ${marketMoney(saleGold, 'gold')}`
                    : 'Não vendido';
                if (!isShiny || !dupOwn) {
                    pushLog(isShiny ? 'shiny' : 'catch', [`Capturado${isShiny ? ' SHINY' : ''}: ${name} (Nv ${level})`, sale, ...rollParts].join(' · '));
                }
                const rawSpId = e.pokemon?.speciesId ?? catalog.pokemonIdByName?.[String(name).trim().toLowerCase()] ?? null;
                const caughtKey = chavePokedex(rawSpId);
                if (caughtKey != null) {
                    const keyStr = String(caughtKey);
                    const weeklyBefore = getEffectiveWeeklyCaughtSet();
                    const curObjSlug = merger.getState()?.huntSlug || '';
                    if (curObjSlug && curObjSlug === objectiveStaySlug && curObjSlug === objectiveTargetSlug) {
                        const isTargetMissing = Array.isArray(objectiveLastDecision?.currentMissing)
                            && objectiveLastDecision.currentMissing.some((m) => String(m?.key) === keyStr);
                        const isTargetTeamSp = Array.isArray(objectiveLastDecision?.targetSpeciesIds)
                            && objectiveLastDecision.targetSpeciesIds.some((id) => String(chavePokedex(id)) === keyStr);
                        if (isTargetMissing || isTargetTeamSp) {
                            objectiveStaySinceAt = nowFn();
                        }
                    }
                    optimisticPokedexKeys.add(keyStr);
                    if (optimisticPokedexKeys.size > 5000) {
                        const oldest = optimisticPokedexKeys.values().next().value;
                        if (oldest !== undefined) optimisticPokedexKeys.delete(oldest);
                    }
                    if (weeklyBefore && !weeklyBefore.has(keyStr)) {
                        topCatchState.keys.add(keyStr);
                        topCatchState.count = Math.max(topCatchState.count + 1, topCatchState.keys.size);
                        if (config.farmObjective === 'topcatch') {
                            objectiveRotateFromSlug = merger.getState()?.huntSlug || null;
                            markTopCatchCaught();
                        }
                    }
                    if (config.farmObjective === 'pokedex' || config.farmObjective === 'topcatch' || config.farmObjective === 'team-pvp') {
                        evaluateFarmObjective({ triggerSwap: true });
                    }
                }
                const curSlugCap = merger.getState()?.huntSlug || '';
                const spriteDexCap = resolvePokemonSpriteDex(spId, name, catalog.pokemonDexByName) || null;
                const detailsCap = extractPokemonDetails(e.pokemon);
                const huntLabelCap = curSlugCap ? (catalog.huntNames?.[curSlugCap] || curSlugCap) : '';
                const isCollectionCatch = Boolean(e.colecao === true || e.naColecao === true || e.paraColecao === true || e.pokemon?.naColecao === true || e.pokemon?.colecao === true);
                const capEntry = {
                    ts,
                    pokemonId,
                    speciesId: spId,
                    spriteDex: spriteDexCap,
                    name,
                    level,
                    shiny: isShiny,
                    hunt: huntLabelCap,
                    rollParts,
                    details: detailsCap,
                    notified: false,
                };
                if (pokemonId != null) {
                    for (const [k, v] of recentCapturedById) {
                        if (ts - Number(v?.ts || 0) > 20_000) recentCapturedById.delete(k);
                    }
                    recentCapturedById.set(String(pokemonId), capEntry);
                }
                if (isCollectionCatch) {
                    recordCollectionCatch(capEntry);
                }
                if (!isShiny) {
                    recentCatches.unshift({
                        id: ++catchSeq,
                        ts,
                        pokemonId,
                        speciesId: spId,
                        spriteDex: spriteDexCap,
                        name,
                        level,
                        hunt: huntLabelCap,
                        saleGold: Number.isFinite(saleGold) && saleGold > 0 ? saleGold : 0,
                        rollParts,
                        details: detailsCap,
                        collection: isCollectionCatch,
                    });
                    if (recentCatches.length > 20) recentCatches.pop();
                }
                if (isShiny) {
                    const spriteDex = spriteDexCap;
                    const details = detailsCap;
                    const huntLabel = huntLabelCap;
                    if (dupOwn) {
                        if (dupOwn.pokemonId == null && pokemonId != null) dupOwn.pokemonId = pokemonId;
                        if (!dupOwn.hunt && huntLabel) dupOwn.hunt = huntLabel;
                        if (dupOwn.ballId == null && lastBallThrown != null) dupOwn.ballId = lastBallThrown;
                        if ((!dupOwn.details || Object.keys(dupOwn.details).length === 0) && details) dupOwn.details = details;
                    } else {
                        ownShinies.unshift({
                            ts,
                            speciesId: spId,
                            pokemonId,
                            spriteDex,
                            name,
                            level,
                            hunt: huntLabel,
                            ballId: lastBallThrown,
                            details,
                        });
                        if (ownShinies.length > 10) ownShinies.pop();
                        appendShinyHistoryRecord(cwd, {
                            ts,
                            trainer: merger.getState()?.nick || session?.nick || 'Você',
                            own: true,
                            egg: false,
                            name,
                            speciesId: spId,
                            pokemonId,
                            spriteDex,
                            level,
                            hunt: huntLabel,
                            ballId: lastBallThrown,
                            details,
                        });
                    }
                }
            } else if (kind === 'topCatchNova') {
                const week = String(e.s || topCatchState.week || '');
                if (week && topCatchState.week && week < topCatchState.week) continue;
                const key = chavePokedex(e.chave);
                const chave = key == null ? '' : String(key);
                if (week && topCatchState.week && week > topCatchState.week) {
                    topCatchState.week = week;
                    topCatchState.keys.clear();
                    topCatchState.ini = false;
                    topCatchState.count = 0;
                    topCatchState.lastMinute = 0;
                    topCatchState.paidMilestone = 0;
                    topCatchState.loaded = false;
                    topCatchState.rankingRows = null;
                    topCatchState.lastRequestedAt = 0;
                    topCatchState.rankingRequestedAt = 0;
                    objectiveRotateFromSlug = null;
                } else if (week && !topCatchState.week) {
                    topCatchState.week = week;
                }
                if (chave) {
                    const isNew = !topCatchState.keys.has(chave);
                    topCatchState.keys.add(chave);
                    if (Number.isFinite(Number(e.n))) topCatchState.count = Math.max(Number(e.n), topCatchState.keys.size);
                    else if (isNew) topCatchState.count = Math.max(topCatchState.count + 1, topCatchState.keys.size);
                    if (Number.isFinite(Number(e.m))) topCatchState.lastMinute = Number(e.m);
                    if (isNew) {
                        sessionHighlights.topCatch += 1;
                        if (config.farmObjective === 'topcatch') {
                            objectiveRotateFromSlug = merger.getState()?.huntSlug || null;
                            markTopCatchCaught();
                        }
                        pushLog('reward', `Top Catch: nova espécie na semana (${topCatchState.count} no total)!`);
                    }
                    if (config.farmObjective === 'topcatch') {
                        evaluateFarmObjective({ triggerSwap: true });
                    }
                }
            } else if (kind === 'topCatchMarco') {
                const marco = Number(e.marco) || 0;
                if (marco > topCatchState.paidMilestone) {
                    topCatchState.paidMilestone = marco;
                }
                if (marco > 0) {
                    pushLog('reward', `Top Catch: marco de ${marco} espécies atingido!`);
                }
            } else if (kind === 'votoCreditado') {
                const qtd = Number(e.qtd || 1);
                pushLog('reward', `+${qtd} diamante${qtd === 1 ? '' : 's'} creditado${qtd === 1 ? '' : 's'} pelo voto no IdleHub.io!`);
                void refreshVoteStatus({ force: true });
            } else if (kind === 'garantiaLure') {
                latestPityNotice = { ts, message: 'Pity Shiny: garantia do Shiny Boost ativada!', data: e };
                pushLog('shiny', 'Pity Shiny: garantia do Shiny Boost ativada!');
            } else if (kind === 'bestiarioDegrau') {
                sessionHighlights.bestiaryTiers += 1;
                const spId = e.speciesId ?? e.pokeId ?? null;
                const spName = e.nome || (spId != null ? catalog.pokemonNames?.[spId] : '') || (spId != null ? `#${spId}` : 'Especie');
                const degrau = e.degrau ?? e.abates ?? e.marco ?? '';
                pushLog('reward', `Bestiário: ${spName} chegou ao marco${degrau ? ` ${degrau}` : ''}!`);
            } else if (kind === 'torreEntrou') {
                if (!e.retomada) {
                    towerSession = { active: true, startedAt: ts, bossesDefeated: 0, drops: [], lastSummary: towerSession.lastSummary };
                } else {
                    towerSession.active = true;
                }
                tracker.towerPendingEntry = null;
                tracker.lastTowerChoiceKey = null;
                tracker.towerChoiceWaitByKey = null;
                pushLog('ok', `Torre Eterna: ${e.retomada ? 'retomada no' : 'subida iniciada no'} Andar ${Number(e.andar || 1)} (alvo ${Number(e.alvo || 10)}).`);
            } else if (kind === 'torreLimpo') {
                pushLog('info', `Torre Eterna: Andar ${Number(e.andar || 1)} limpo.`);
                if (!config.economyPingOnly && !e.ultimo && e.escolha && typeof e.escolha === 'object') {
                    const stNow = merger.getState();
                    if (stNow?.torre) {
                        const escolhaState = { ...stNow, torre: { ...stNow.torre, andar: e.andar ?? stNow.torre.andar, escolha: e.escolha } };
                        const waitMs = towerChoiceWaitFor(e.escolha, e.andar ?? stNow.torre.andar, getSyncedNowMs());
                        // A tela abre a janela de escolha e a pessoa lê antes de clicar: aqui também há uma espera mínima.
                        const choose = () => {
                            const live = merger.getState();
                            if (disposed || !live?.torre) return;
                            const actions = evaluateTowerChoice(
                                { ...escolhaState, noCentro: live.noCentro, pokemons: live.pokemons },
                                { config, tracker, nowMs: getSyncedNowMs(), waitMs },
                            );
                            if (actions.length > 0) sendActions(actions);
                        };
                        choose();
                        clearTimeout(towerChoiceTimer);
                        towerChoiceTimer = setTimeout(choose, waitMs + 50);
                        towerChoiceTimer.unref?.();
                    }
                }
            } else if (kind === 'torreEscolha') {
                pushLog('ok', `Torre Eterna: vantagem aplicada (${String(e.opcao || 'padrao')}).`);
            } else if (kind === 'torreAndar') {
                pushLog('info', `Torre Eterna: Andar ${Number(e.andar || 1)} (Nv ${Number(e.nivel || 0)}).`);
            } else if (kind === 'torreChefe') {
                towerSession.bossesDefeated += 1;
                const bossName = (e.pokeId != null ? catalog.pokemonNames?.[e.pokeId] : '') || e.nome || `#${e.pokeId ?? '?'}`;
                const dropLabels = [];
                for (const d of Array.isArray(e.drops) ? e.drops : []) {
                    const itemId = d?.itemId != null ? Number(d.itemId) : null;
                    const itemName = (itemId != null ? catalog.itemNames?.[itemId] : '') || d?.nome || d?.name || (itemId != null ? `Item #${itemId}` : 'Item');
                    const qtd = Math.max(1, Math.floor(Number(d?.qtd) || 1));
                    dropLabels.push(`${itemName} x${qtd}`);
                    const prev = towerSession.drops.find((x) => (itemId != null && x.itemId === itemId) || x.nome === itemName);
                    if (prev) prev.qtd += qtd;
                    else towerSession.drops.push({ itemId, nome: itemName, qtd });
                }
                pushLog('reward', `Torre Eterna: chefe ${bossName} derrotado (${dropLabels.length ? dropLabels.join(', ') : 'sem drops raros'}).`);
            } else if (kind === 'torreFim') {
                towerSession.active = false;
                const motivo = String(e.motivo || 'erro');
                const andarMax = Number(e.andarMax || 1);
                towerSession.lastSummary = {
                    at: ts,
                    motivo,
                    andarMax,
                    chefes: Number(e.resumo?.chefes ?? towerSession.bossesDefeated),
                    abates: Number(e.resumo?.abates || 0),
                    capturas: Number(e.resumo?.capturas || 0),
                    tempoMs: Number(e.resumo?.tempoMs || 0),
                    drops: towerSession.drops.map((d) => ({ ...d })),
                };
                const okMotivo = motivo === 'alvo' || motivo === 'topo';
                pushLog(okMotivo ? 'ok' : 'warn', `Torre Eterna finalizada (${motivo}) no Andar ${andarMax}.`);
                requestTowerSync({ force: true, includeRanking: true });
            }
            } catch (err) {
                pushLog('warn', `Evento de batalha ignorado: ${err?.message || 'erro desconhecido'}`);
            }
        }
        scanShinyField(ts);
        if (addedCorpse && config.caidosEnabled !== false) {
            runTickForState(merger.getState());
        }
        if (pendingHuntSlug) schedulePendingHuntFlush();
        const stNow = merger.getState();
        const inActiveHunt = Boolean(
            stNow?.huntSlug &&
            !stNow.noCentro &&
            !stNow.casa?.dentro &&
            !stNow.boss?.arena &&
            !stNow.torre
        );
        const hadWildKill = eventos.some((ev) => {
            if (!ev || typeof ev !== 'object') return false;
            const k = ev.k || (ev.t !== 'batalha' ? ev.t : undefined) || ev.tipo || ev.acao || ev.evento;
            return k === 'morte' && ev.quem === 'selvagem' && !ev.safari;
        });
        if (hadWildKill && inActiveHunt && config.caidosEnabled !== false && !config.economyPingOnly) {
            const campoStale = lastCampoAt === 0 || ts - lastCampoAt >= 8_000;
            if (campoStale) {
                battleKillsWithoutCampo += 1;
                // Com o jogo aberto, a economia é um botão do jogo: quem liga e desliga é a pessoa.
                const shouldKeepCampo = connectionMode !== 'browser-bridge' && config.economyMode !== 'on';
                if (shouldKeepCampo && battleKillsWithoutCampo >= 2 && ts - lastCampoHealAt >= 15_000) {
                    lastCampoHealAt = ts;
                    if (sendFrame({ t: 'cliente.economia', ativo: false })) {
                        economyActive = false;
                        pushLog('warn', 'O jogo parou de mostrar os Pokémon caídos no combate. Pedindo de novo para não perder capturas.');
                    }
                }
                if (battleKillsWithoutCampo >= 3) {
                    campoFeedDegraded = true;
                }
            }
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
        try {
            return handleParsedMessage(m);
        } catch (err) {
            pushLog('warn', `Mensagem do jogo ignorada por erro de leitura: ${err?.message || 'erro desconhecido'}`);
        }
    };

    const handleParsedMessage = (m) => {
        lastMsgAt = nowFn();
        if (renovaOVigia(m.t)) {
            lastSimAt = lastMsgAt;
        }

        if (m.t === 'pong') {
            stats.pongs += 1;
            return;
        }

        if (m.t === 'diaSazonal') {
            seasonalDayState = {
                tipo: m.tipo ?? m.diaSazonal?.tipo ?? seasonalDayState?.tipo ?? null,
                startsAt: m.inicio ?? m.startsAt ?? seasonalDayState?.startsAt ?? null,
                endsAt: m.fim ?? m.endsAt ?? seasonalDayState?.endsAt ?? null,
            };
            return;
        }

        if (m.t === 'garantiaLure') {
            latestPityNotice = { ts: lastMsgAt, message: 'Pity Shiny: garantia do Shiny Boost ativada!', data: m };
            pushLog('shiny', 'Pity Shiny: garantia do Shiny Boost ativada!');
            return;
        }

        if (m.t === 'bestiarioDegrau') {
            sessionHighlights.bestiaryTiers += 1;
            const spId = m.speciesId ?? m.pokeId ?? null;
            const spName = m.nome || (spId != null ? catalog.pokemonNames?.[spId] : '') || (spId != null ? `#${spId}` : 'Especie');
            const degrau = m.degrau ?? m.abates ?? m.marco ?? '';
            pushLog('reward', `Bestiário: ${spName} chegou ao marco${degrau ? ` ${degrau}` : ''}!`);
            return;
        }

        if (m.t === 'ginasio') {
            const { desafio, ...rest } = m; // o desafio traz o replay inteiro da luta: não fica na memória
            gymState = { ...gymState, ...rest, updatedAt: lastMsgAt };
            const gymNote = applyGymMessage(tracker.gym ??= createGymAuto(), { ...rest, desafio }, nowFn());
            if (gymNote) pushLog(gymNote.kind, gymNote.text);
            checkGymPodiumLoss(m.podios ?? m.podiums, m.bonusPct ?? m.buffPct, lastMsgAt);
            return;
        }

        if (m.t === 'raid' || m.t === 'showdown' || m.t === 'campeonato') {
            const evKey = m.t === 'campeonato' ? 'camp' : m.t;
            if (evKey === 'raid' && tracker.raidTeamRequest && Array.isArray(m.eu?.equipeIds)) {
                const { editionKey, ids } = tracker.raidTeamRequest;
                const confirmed = (m.edicao?.id ?? getSeasonalTypeWindow(lastMsgAt).key) === editionKey &&
                    m.eu.equipeIds.length === ids.length && m.eu.equipeIds.every((id, index) => String(id) === ids[index]);
                if (confirmed) {
                    tracker.raidTeamConfirmedEdition = editionKey;
                    tracker.raidTeamRequest = null;
                    pushLog('ok', 'Auto-Raid: escalação confirmada pelo jogo.');
                }
            }
            if (evKey === 'raid' && m.recusa) {
                pushLog('warn', `Raid: o jogo recusou o pedido (${m.recusa}).`);
                return;
            }
            if (evKey === 'showdown' && Array.isArray(m.lista) && !m.campeonato) {
                const open = m.lista.find((edition) => edition?.id && Number(edition.inscricoesDe) > 0 &&
                    lastMsgAt >= Number(edition.inscricoesDe) && lastMsgAt < Number(edition.inscricoesAte));
                if (config.autoShowdownEnroll && open) {
                    if (humanPace.enabled) {
                        clearTimeout(showdownInfoTimer);
                        const readDelay = humanPace.range(1_000, 2_800, { floorMs: 900, ceilingMs: 3_400 });
                        showdownInfoTimer = setTimeout(() => {
                            showdownInfoTimer = null;
                            if (!disposed && (status === 'connected' || status === 'bridge') && config.autoShowdownEnroll) {
                                if (sendFrame({ t: 'showdown.info', id: open.id })) notePanelQuerySent();
                            }
                        }, readDelay);
                        showdownInfoTimer.unref?.();
                    } else {
                        sendFrame({ t: 'showdown.info', id: open.id });
                    }
                }
                return;
            }
            eventStatus = { ...eventStatus, [evKey]: { ...m, updatedAt: lastMsgAt } };
            if ((evKey === 'raid' && m.edicao) || (evKey === 'showdown' && m.campeonato)) runTickForState(merger.getState());
            return;
        }

        if (m.t === 'raid.info' || m.t === 'raid.fichas') {
            const prev = raidDetailState && typeof raidDetailState === 'object' ? raidDetailState : {};
            const next = { ...prev, updatedAt: lastMsgAt };
            if (m.t === 'raid.info') {
                next.info = m.info ?? m;
                if (m.equipe !== undefined) next.equipe = m.equipe;
            }
            if (m.t === 'raid.fichas') {
                next.fichas = m.fichas ?? m.jogadores ?? m.linhas ?? m;
                if (m.equipe !== undefined) next.equipe = m.equipe;
            }
            raidDetailState = next;
            return;
        }

        if (m.t === 'treino' || m.t === 'treino.resultado') {
            tracker.arenaAt = lastMsgAt;
            const winner = m.vencedor ?? m.winner ?? m.ganhador ?? null;
            const rounds = m.rounds ?? m.turnos ?? m.rodadas ?? null;
            const summary = m.resumo || m.summary || (winner ? `Vencedor: ${winner}${rounds != null ? ` (${rounds} rounds)` : ''}` : 'Resultado de treino recebido.');
            lastTreinoResult = {
                ts: lastMsgAt,
                summary,
                winner,
                rounds,
                raw: m,
            };
            pushLog('info', `Treino: ${summary}`);
            return;
        }

        if (m.t === 'captcha.pedir') {
            humanCheckOpen = true;
            dropWaitingActions();
            if (nowFn() - humanCheckWarnedAt >= CHECK_REMIND_MS) {
                humanCheckWarnedAt = nowFn();
                pushLog('error', 'O jogo pediu uma verificação de pessoa. Abra a janela do jogo desta conta e resolva: até lá, compras, resgates e entradas automáticas ficam em espera.');
            }
            return;
        }
        if (m.t === 'captcha.ok') {
            if (humanCheckOpen) pushLog('ok', 'Verificação do jogo concluída. As ações automáticas voltaram.');
            humanCheckOpen = false;
            humanCheckWarnedAt = -Infinity;
            return;
        }

        // O jogo responde ao pedido wiki.economia com duas mensagens: economia e tetosDoDia.
        if (m.t === 'wiki.economia' || m.t === 'economia') {
            wikiEconomyState = { tetosDoDia: wikiEconomyState?.tetosDoDia ?? null, ...m, updatedAt: lastMsgAt };
            return;
        }
        if (m.t === 'tetosDoDia') {
            const tetos = (Array.isArray(m.tetos) ? m.tetos : []).filter(Boolean)
                .map((x) => ({ itemId: Number(x.itemId) || 0, hoje: Number(x.hoje) || 0, teto: Number(x.teto) || 1 }));
            wikiEconomyState = { ...wikiEconomyState, tetosDoDia: { ate: nowFn() + (Number(m.faltaMs) || 0), tetos }, updatedAt: lastMsgAt };
            return;
        }

        if (m.t === 'guild.bossRaid' || m.t === 'guild') {
            guildRaidState = { ...(guildRaidState || {}), ...m, updatedAt: lastMsgAt };
            return;
        }

        if (m.t === 'pokemon.evoluir' || m.t === 'pokemon.mega' || m.t === 'tm.aplicar' || m.t === 'pokemon.refinar' || m.t === 'pokemon.reduzirNivel') {
            if (m.t === 'pokemon.evoluir' && (m.erro || m.error) && pendingEvolution) {
                const id = m.pokemonId ?? m.pokemon?.id;
                if (id == null || String(id) === pendingEvolution.id) {
                    // Recusado espera 30 min, para não travar a fila dos outros.
                    holdEvolution(pendingEvolution.id);
                    pendingEvolution = null;
                }
            }
            if (!m.erro && !m.error) {
                const labels = {
                    'pokemon.evoluir': 'Evolucao concluida',
                    'pokemon.mega': 'Mega evolucao concluida',
                    'tm.aplicar': 'TM aplicado',
                    'pokemon.refinar': 'Refino aplicado',
                    'pokemon.reduzirNivel': 'Nivel reduzido',
                };
                const pkName = m.nome || m.pokemon?.nome || '';
                pushLog('ok', `${labels[m.t]}${pkName ? `: ${pkName}` : '.'}`);
            }
            return;
        }

        if (m.t === 'ranking.ficha') {
            const pid = Number(m.pokemon?.id ?? m.pokemonId) || 0;
            const waiting = pid ? publicSheetWaits.get(pid) : null;
            if (waiting) {
                publicSheetWaits.delete(pid);
                clearTimeout(waiting.timer);
                if (m.pokemon && typeof m.pokemon === 'object') publicSheetCache.set(pid, { pk: m.pokemon, at: nowFn() });
                waiting.resolve(m.pokemon && typeof m.pokemon === 'object' ? m.pokemon : null);
            }
            return;
        }

        if (m.t === 'shiny.captura' && typeof m.pokemon?.nome === 'string') {
            const spId = Number(m.pokemon.speciesId ?? m.pokemon.pokeId) || null;
            const pokemonId = Number(m.pokemon.id) || null;
            const spriteDex = resolvePokemonSpriteDex(spId, m.pokemon.nome, catalog.pokemonDexByName) || null;
            const trainerNick = m.nick || 'Desconhecido';
            const level = m.pokemon.level ?? m.pokemon.nivel ?? '?';
            const details = extractPokemonDetails(m.pokemon);
            const ownNick = String(merger.getState()?.nick || session?.nick || '').toLowerCase();
            const isOwn = Boolean(ownNick && String(m.nick || '').toLowerCase() === ownNick);
            const curSlug = merger.getState()?.huntSlug || '';
            const huntLabel = m.ovo ? 'Ovo Shiny' : (isOwn && curSlug ? (catalog.huntNames?.[curSlug] || curSlug) : '');
            recentShinies.unshift({
                ts: lastMsgAt,
                name: m.pokemon.nome,
                speciesId: spId,
                pokemonId,
                spriteDex,
                level,
                trainer: trainerNick,
                egg: Boolean(m.ovo),
                own: isOwn,
                hunt: huntLabel,
                details,
            });
            if (recentShinies.length > 50) recentShinies.pop();
            const dupOwn = isOwn
                ? findRecentOwnShiny({ ts: lastMsgAt, pokemonId, speciesId: spId, name: m.pokemon.nome })
                : null;
            if (!isOwn || !dupOwn) {
                appendShinyHistoryRecord(cwd, {
                    ts: lastMsgAt,
                    trainer: trainerNick,
                    own: isOwn,
                    egg: Boolean(m.ovo),
                    name: m.pokemon.nome,
                    speciesId: spId,
                    pokemonId,
                    spriteDex,
                    level,
                    hunt: huntLabel,
                    ballId: isOwn && !m.ovo ? lastBallThrown : null,
                    details,
                });
            }
            if (isOwn) {
                if (dupOwn) {
                    if (dupOwn.pokemonId == null && pokemonId != null) dupOwn.pokemonId = pokemonId;
                    if (!dupOwn.hunt && huntLabel) dupOwn.hunt = huntLabel;
                    if ((!dupOwn.details || Object.keys(dupOwn.details).length === 0) && details) dupOwn.details = details;
                } else {
                    resolveShinyCapture(m.pokemon.nome, null);
                    stats.shiniesCaptured += 1;
                    if (stats.shiniesSeen < stats.shiniesCaptured) stats.shiniesSeen = stats.shiniesCaptured;
                    recordCapturedRoll(m.pokemon);
                    pushLog('shiny', `${m.ovo ? 'Chocado SHINY' : 'Capturado SHINY'}: ${m.pokemon.nome} (Nv ${level})`);
                    ownShinies.unshift({
                        ts: lastMsgAt,
                        speciesId: spId,
                        pokemonId,
                        spriteDex,
                        name: m.pokemon.nome,
                        level,
                        hunt: huntLabel,
                        ballId: m.ovo ? null : lastBallThrown,
                        details,
                    });
                    if (ownShinies.length > 10) ownShinies.pop();
                }
            }
            return;
        }

        if (m.t === 'drop.raro') {
            const ownNick = String(merger.getState()?.nick || session?.nick || '').toLowerCase();
            const dropOwner = String(m.nick ?? m.jogador ?? '').toLowerCase();
            if (ownNick && dropOwner === ownNick) {
                let name = String(m.item ?? m.nome ?? m.itemNome ?? '').trim();
                if (!name && (m.tipo === 'casa' || m.tipo === 'bicicleta')) {
                    const kindLabel = m.tipo === 'casa' ? 'Casa' : 'Bicicleta';
                    const rarLabel = m.raridade === 'mitica' ? 'Mítica' : (m.raridade === 'lendaria' ? 'Lendária' : String(m.raridade || 'Rara'));
                    name = `${kindLabel} ${rarLabel}`.trim();
                }
                const itemId = m.itemId ?? null;
                if (name || itemId != null) {
                    const last = recentDrops[0];
                    const alreadyLogged = last && (nowFn() - last.ts < 3000) &&
                        ((itemId != null && last.itemId === Number(itemId)) || (name && last.name.toLowerCase() === name.toLowerCase()));
                    if (!alreadyLogged) {
                        recordSessionDrop({ itemId, nome: name, qtd: m.qtd ?? 1 }, { forceRare: true });
                    }
                }
            }
            return;
        }

        if (m.t === 'topCatch') {
            const week = typeof m.s === 'string' && m.s ? m.s : topCatchState.week;
            if (week && topCatchState.week && week < topCatchState.week) return;
            if (week && topCatchState.week && week > topCatchState.week) {
                topCatchState.keys.clear();
                topCatchState.rankingRows = null;
                topCatchState.count = 0;
                topCatchState.lastMinute = 0;
                topCatchState.paidMilestone = 0;
                objectiveRotateFromSlug = null;
            }
            if (week) topCatchState.week = week;
            topCatchState.ini = Boolean(m.ini);
            if (Array.isArray(m.e)) {
                for (const pair of m.e) {
                    const k = chavePokedex(Array.isArray(pair) ? pair[0] : pair);
                    if (k != null) topCatchState.keys.add(String(k));
                }
            }
            if (Number.isFinite(Number(m.n))) {
                topCatchState.count = Math.max(topCatchState.keys.size, Number(m.n));
            } else {
                topCatchState.count = topCatchState.keys.size;
            }
            if (Number.isFinite(Number(m.m))) topCatchState.lastMinute = Math.max(0, Number(m.m));
            if (Number.isFinite(Number(m.r))) topCatchState.paidMilestone = Math.max(topCatchState.paidMilestone, Number(m.r));
            if (m.ant && typeof m.ant === 'object') {
                topCatchState.previousWeek = { s: String(m.ant.s || ''), n: Number(m.ant.n || 0) };
            }
            topCatchState.loaded = topCatchState.count === 0 || topCatchState.keys.size >= topCatchState.count;
            if (config.farmObjective === 'topcatch') {
                evaluateFarmObjective({ triggerSwap: true });
            }
            return;
        }

        if (m.t === 'pvpMensal') {
            const sum = summarizePvpMonthly(m, nowFn());
            if (sum) pvpMonthly = sum;
            return;
        }

        if (m.t === 'ranking' && m.aba === 'capturas' && Array.isArray(m.linhas)) {
            topCatchState.rankingRows = m.linhas;
            topCatchState.rankingFetchedAt = nowFn();
            return;
        }

        if (m.t === 'torre') {
            const parsed = normalizeTowerInfo(m.info, getSyncedNowMs());
            if (parsed) {
                towerInfo = parsed;
                towerLigada = parsed.ligada === true;
            }
            return;
        }

        if (m.t === 'ranking' && m.aba === 'torre') {
            const linhas = Array.isArray(m.linhas) ? m.linhas.slice(0, 20) : [];
            towerRanking = {
                semana: typeof m.semana === 'string' ? m.semana : null,
                eu: m.eu && typeof m.eu === 'object' ? m.eu : null,
                linhas,
                updatedAt: nowFn(),
            };
            return;
        }

        if (m.t === 'votoCreditado') {
            const qtd = Number(m.qtd || 1);
            pushLog('reward', `+${qtd} diamante${qtd === 1 ? '' : 's'} creditado${qtd === 1 ? '' : 's'} pelo voto no IdleHub.io!`);
            void refreshVoteStatus({ force: true });
            return;
        }

        if (m.t === 'sessao.renovada') {
            if (m.token && session) {
                const renewed = decodeJwtPayload(m.token);
                const owner = session.payload || decodeJwtPayload(session.token);
                if (renewed?.contaId != null && owner?.contaId != null && String(renewed.contaId) !== String(owner.contaId)) {
                    // O navegador entrou em outra conta: gravar aqui poria o token dela na sessão desta.
                    return;
                }
                session.token = m.token;
                session.payload = renewed || session.payload;
                try {
                    saveSessionCache(session.cachePath, {
                        nick: session.nick,
                        token: session.token,
                        provedor: session.provedor,
                        dispositivo: session.dispositivo,
                    });
                    pushLog('info', 'Sessão renovada e salva.');
                } catch (err) {
                    pushLog('warn', `Não foi possível salvar a sessão neste PC: ${err?.message || err}`);
                }
            }
            return;
        }

        if (m.t === 'welcome') {
            const isBridge = connectionMode === 'browser-bridge';
            status = isBridge ? 'bridge' : 'connected';
            lastError = null;
            sessionInvalidRetries = 0;
            reconnectAttempt = 0; // só aqui: servidor que aceita e fecha em seguida faz a espera crescer
            lastWelcome = m;
            codeNeeded.clear();
            field.reset();
            seenShinySlots.clear();
            const stateBefore = merger.getState();
            const previousNick = stateBefore?.nick;
            // Caiu no meio de uma atividade com tempo ou de uma hunt que o Nexo escolheu: se voltou no Centro, foi o jogo que levou.
            const droppedMidRun = Boolean(previousNick && !playedElsewhere && stateBefore.noCentro !== true && tracker.manualCenter !== true
                && previousNick.toLowerCase() === String(m.estado?.nick || previousNick).toLowerCase()
                && (stateBefore.torre || stateBefore.safari?.dentro || stateBefore.boss?.arena || stateBefore.mistico
                    || (stateBefore.huntSlug && [huntSent.slug, objectiveTargetSlug, huntGuideTarget, config.targetHuntSlug].includes(stateBefore.huntSlug))));
            playedElsewhere = false;
            if (previousNick && m.estado?.nick && previousNick.toLowerCase() !== m.estado.nick.toLowerCase()) {
                resetCollectionState();
            }
            liveBridge.ingestWsMessage(m);
            ingestWelcomeCatalog(m, catalog);
            if (Object.hasOwn(m, 'termosVersao')) {
                accountTermsVersion = m.termosVersao ?? null;
            } else if (m.estado && Object.hasOwn(m.estado, 'termosVersao')) {
                accountTermsVersion = m.estado.termosVersao ?? null;
            }
            if (m.estado) merger.merge(m.estado);
            const state = merger.getState();
            humanPace.setAccountKey?.(state?.nick || session?.nick || cwd);
            restoreRuntimeTracker(state);
            humanCheckOpen = false;
            serverGuard.noteWelcome();
            reopenUnanswered(tracker, state);
            gameSwitch.settle();
            syncGameAlerts(state);
            reconcileAutomationRequests(m.estado, state, true);
            if (tracker.pvp) {
                tracker.pvp.timeLoaded = false;
                tracker.pvp.asked = false;
                tracker.pvp.autoTeamReady = false;
                tracker.pvp.na = false;
                tracker.pvp.keepAliveIn = false;
                tracker.pvp.rankAt = 0;
                tracker.pvp.rankAskedAt = 0;
                tracker.pvp.dropInfoRequestedAt = null;
                trainerTracker.lastPvpAutoTeamInfoAt = 0;
            }
            knownTravadoIds = Array.isArray(state?.automation?.pokemonTravado)
                ? new Set(state.automation.pokemonTravado.map(String))
                : null;
            if (isTermsVersionOld(accountTermsVersion)) {
                pushLog('warn', 'Termos de Uso pendentes: abra a conta no navegador do jogo para ler e aceitar a nova versão.');
            }
            towerLigada = Boolean(m.torre?.ligada || state?.torre || towerLigada);
            if (m.diaSazonal || state?.diaSazonal) {
                const ds = m.diaSazonal ?? state?.diaSazonal;
                if (ds && typeof ds === 'object') {
                    seasonalDayState = {
                        tipo: ds.tipo ?? seasonalDayState?.tipo ?? null,
                        startsAt: ds.inicio ?? ds.startsAt ?? seasonalDayState?.startsAt ?? null,
                        endsAt: ds.fim ?? ds.endsAt ?? seasonalDayState?.endsAt ?? null,
                    };
                } else if (typeof ds === 'string') {
                    seasonalDayState = { ...(seasonalDayState || {}), tipo: ds };
                }
            }
            if (Array.isArray(m.estado?.meusAnuncios)) setOwnListings(m.estado.meusAnuncios);
            if (state?.noCentro === true) field.reset();
            screenContext.noteState(m.estado, state);
            syncTopCatchFromState(state);
            gymState = null;
            checkGymPodiumLoss(m.estado?.ginasiosPodio ?? m.estado?.podio, m.estado?.ginasioBonusPct, lastMsgAt, { baseline: true });
            if (state?.noCentro === true) {
                const recentDeath = nowFn() - Number(tracker.lastPlayerDeathAt || 0) <= 15_000;
                if (!recentDeath && !droppedMidRun && !tracker.towerPendingEntry && !tracker.bossPendingEntry && !trainerTracker.trainerTeamSwapPending) {
                    // Conectou já no Centro: fica lá, mas ninguém viu a pessoa ir (o alerta de farm parado conta).
                    if (tracker.manualCenter !== true) tracker.centerAssumed = true;
                    tracker.manualCenter = true;
                    tracker.pendingTimedEntryUntil = 0;
                }
                tracker.lastHuntSlug = state?.huntSlug || tracker.lastHuntSlug || null;
            } else {
                tracker.manualCenter = false;
                tracker.lastHuntSlug = state?.huntSlug || tracker.lastHuntSlug;
            }
            {
                const nickTxt = state?.nick || session?.nick || '-';
                const slugNow = state?.huntSlug || '';
                const huntTxt = slugNow ? ` · hunt ${catalog.huntNames?.[slugNow] || slugNow}` : '';
                pushLog('ok', isBridge
                    ? `Bot acoplado ao jogo como ${nickTxt}${huntTxt}.`
                    : `Conectado ao servidor como ${nickTxt}${huntTxt}.`);
            }

            clearStartupTimers();
            if (towerLigada || state?.torre) {
                scheduleAfterWelcome('tower', () => requestTowerSync({ force: true, includeRanking: true }));
            }
            scheduleAfterWelcome('sniper', () => scheduleSniperTimer());
            scheduleAdvisor();

            const needGuideNow = config.huntGuideMode !== 'off' || config.farmObjective !== 'off';
            if (isBridge) {
                economyActive = false;
                lastCampoAt = 0;
                battleKillsWithoutCampo = 0;
                campoFeedDegraded = false;
            } else {
                economyActive = resolveEconomyFlag(state);
                lastCampoAt = 0;
                battleKillsWithoutCampo = 0;
                campoFeedDegraded = false;
                sendFrame({ t: 'cliente.economia', ativo: economyActive });
            }
            if (isBridge || needGuideNow) {
                scheduleAfterWelcome('guide', () => {
                    if (isBridge || config.huntGuideMode !== 'off' || config.farmObjective !== 'off') {
                        ensureHuntGuideTimer();
                        void checkHuntGuide();
                    }
                    const waitingInitialRank = Boolean(
                        huntGuideRequest &&
                        config.farmObjectiveFocus !== 'fast' &&
                        huntGuideRanking?.metric !== config.farmObjectiveFocus
                    );
                    if (config.farmObjective === 'pokedex' || config.farmObjective === 'topcatch' || config.farmObjective === 'bestiary' || config.farmObjective === 'team-pvp') {
                        evaluateFarmObjective({ triggerSwap: !waitingInitialRank });
                    }
                });
            }
            if (state?.topCatch || config.farmObjective === 'topcatch') {
                scheduleAfterWelcome('topcatch', () => requestTopCatchSync({ force: false, includeRanking: true }));
            }
            scheduleAfterWelcome('tick', () => {
                if (pendingHuntSlug) schedulePendingHuntFlush();
                runTickForState(merger.getState());
            });
            maybeApplySupportReferral();
            liveBridge.setPaused(false);
            liveBridge.startTimer();
            liveBridge.runOnce({ force: false });
            scheduleAfterWelcome('vote', () => {
                ensureVoteTimer();
                void refreshVoteStatus({ force: false });
            });
            return;
        }

        if (m.t === 'estado') {
            const prevState = merger.getState();
            const prevNoCentro = prevState?.noCentro === true;
            const prevInActivity = Boolean(prevState?.torre || prevState?.safari?.dentro || prevState?.boss?.arena || prevState?.mistico);
            liveBridge.ingestWsMessage(m);
            if (Object.hasOwn(m, 'termosVersao')) {
                accountTermsVersion = m.termosVersao ?? null;
            } else if (m.estado && Object.hasOwn(m.estado, 'termosVersao')) {
                accountTermsVersion = m.estado.termosVersao ?? null;
            }
            if (m.estado) merger.merge(m.estado);
            const state = merger.getState();
            gameSwitch.settle();
            syncGameAlerts(state);
            reconcileAutomationRequests(m.estado, state, m.estado?.cheio === true);
            if (Array.isArray(state?.automation?.pokemonTravado)) {
                const nextTravados = new Set(state.automation.pokemonTravado.map(String));
                if (knownTravadoIds !== null) {
                    const nowColMs = nowFn();
                    for (const idStr of nextTravados) {
                        if (knownTravadoIds.has(idStr)) continue;
                        const hit = recentCapturedById.get(idStr);
                        if (hit && !hit.notified && nowColMs - Number(hit.ts || 0) <= 20_000) {
                            recordCollectionCatch(hit);
                        }
                    }
                }
                knownTravadoIds = nextTravados;
            }
            if (state?.noCentro === true && !prevNoCentro) {
                const recentDeath = nowFn() - Number(tracker.lastPlayerDeathAt || 0) <= 15_000;
                if (recentDeath) waitForCure(state);
                if (!recentDeath && !prevInActivity && !tracker.towerPendingEntry && !tracker.bossPendingEntry && !trainerTracker.trainerTeamSwapPending) {
                    tracker.centerAssumed = false;
                    tracker.manualCenter = true;
                    tracker.pendingTimedEntryUntil = 0;
                }
            } else if (state?.noCentro === false && state?.huntSlug) {
                tracker.manualCenter = false;
                tracker.returnNeedsCure = false;
                tracker.cureWarned = false;
            }
            towerLigada = Boolean(m.torre?.ligada || state?.torre || towerLigada);
            if (state?.diaSazonal) {
                const ds = state.diaSazonal;
                if (ds && typeof ds === 'object') {
                    seasonalDayState = {
                        tipo: ds.tipo ?? seasonalDayState?.tipo ?? null,
                        startsAt: ds.inicio ?? ds.startsAt ?? seasonalDayState?.startsAt ?? null,
                        endsAt: ds.fim ?? ds.endsAt ?? seasonalDayState?.endsAt ?? null,
                    };
                } else if (typeof ds === 'string') {
                    seasonalDayState = { ...(seasonalDayState || {}), tipo: ds };
                }
            }
            if (Array.isArray(m.estado?.meusAnuncios)) setOwnListings(m.estado.meusAnuncios);
            if (state?.noCentro === true) field.reset();
            screenContext.noteState(m.estado, state);
            syncTopCatchFromState(state);
            checkGymPodiumLoss(m.estado?.ginasiosPodio ?? m.estado?.podio, m.estado?.ginasioBonusPct, lastMsgAt);
            if (manualHuntRequest && lastMsgAt < manualHuntRequest.expiresAt
                && m.estado?.huntSlug === manualHuntRequest.slug && !state?.noCentro) {
                config = normalizeConfigPatch(config, { targetHuntSlug: manualHuntRequest.slug });
                saveConfigQuietly();
                manualHuntRequest = null;
            }
            if (pendingHuntSlug && state?.huntSlug === pendingHuntSlug) {
                pendingHuntSlug = null;
                pendingGuideHunt = null;
                clearHuntFlushTimer();
            } else if (pendingHuntSlug) {
                schedulePendingHuntFlush();
            }
            if (connectionMode === 'browser-bridge' && status === 'connecting' && state?.nick) {
                status = 'bridge';
                lastError = null;
                scheduleSniperTimer();
                scheduleAdvisor();
                void checkHuntGuide();
            }
            if (config.farmObjective === 'pokedex' || config.farmObjective === 'topcatch' || config.farmObjective === 'bestiary' || config.farmObjective === 'team-pvp') {
                const waitingInitialRank = Boolean(
                    huntGuideRequest &&
                    config.farmObjectiveFocus !== 'fast' &&
                    huntGuideRanking?.metric !== config.farmObjectiveFocus
                );
                evaluateFarmObjective({ triggerSwap: !waitingInitialRank });
            }
            tracker.lastHuntSlug = state?.huntSlug || tracker.lastHuntSlug;
            runTickForState(state);
            return;
        }

        if (m.t === 'campo.init') {
            screenContext.noteField(m.ts);
            lastCampoAt = nowFn();
            battleKillsWithoutCampo = 0;
            campoFeedDegraded = false;
            field.applyCampoInit(m, getSyncedNowMs());
            scanShinyField(nowFn());
            if (pendingHuntSlug) schedulePendingHuntFlush();
            return;
        }

        if (m.t === 'campo') {
            screenContext.noteField(m.ts);
            lastCampoAt = nowFn();
            battleKillsWithoutCampo = 0;
            campoFeedDegraded = false;
            field.applyCampo(m, getSyncedNowMs());
            scanShinyField(nowFn());
            if (pendingHuntSlug) schedulePendingHuntFlush();
            runTickForState(merger.getState());
            return;
        }

        if (m.t === 'batalha') {
            handleBattleEvents(m);
            return;
        }

        if (m.t === 'pvp') {
            tracker.pvp ??= {};
            if (m.rodizio !== undefined) pvpRotation = m.rodizio;
            const rotationOn = m.rodizioOk ? m.rodizioOk.ligado : m.rodizio?.on;
            if (typeof rotationOn === 'boolean') {
                if (pvpRotation) pvpRotation = { ...pvpRotation, on: rotationOn };
                merger.merge({ automation: { ...merger.getState()?.automation, pvpRodizio: rotationOn } });
                gameSwitch.settle();
            }
            if (m.rodizioRecusa) gameSwitch.refused('pvp.rodizio');
            const prevLoaded = Boolean(tracker.pvp.timeLoaded);
            const note = applyPvpMessage(tracker.pvp, m, nowFn(), getSyncedNowMs(), { humanPace });
            if (Array.isArray(m.timeSalvo) || (!prevLoaded && Array.isArray(m.time))) {
                tracker.pvp.pendingSaveIds = null;
            }
            if (note && (config.pvpQueue || config.pvpKeepAlive || m.formacaoRecusa)) {
                pushLog(m.partida ? (m.partida.venci ? 'ok' : 'info') : (m.filaRecusa || m.formacaoRecusa ? 'warn' : 'info'), note);
            }
            if (m.partida) {
                tracker.arenaAt = nowFn();
                // Sair da busca desligaria a fila automática do jogo: com ela valendo, o monitor só cuida da fila do Nexo.
                const stop = gameOwns(merger.getState(), 'pvpFila', getSyncedNowMs()) ? null : checkPvpMonitor(tracker.pvp, config, nowFn());
                if (stop) {
                    pushLog('warn', stop.note);
                    if (stop.actions.length) sendActions(stop.actions);
                }
            }
            if (!config.economyPingOnly && config.pvpAutoTeam && !tracker.pvp.na
                && (m.time !== undefined || m.timeSalvo !== undefined || m.formacoes !== undefined || !prevLoaded || m.partida)) {
                const stNow = merger.getState();
                if (stNow) {
                    const allowPvpQuery = canSendPanelQuery();
                    const autoPvpRes = evaluateAutoPvpTeam({
                        state: stNow,
                        pvp: tracker.pvp,
                        config,
                        tracker: trainerTracker,
                        nowMs: nowFn(),
                        serverNowMs: getSyncedNowMs(),
                        speciesCatalog: advisorSpecies?.byId || lastWelcome?.especies || null,
                        humanPace,
                        canQueryInfo: allowPvpQuery,
                    });
                    const sentAutoPvp = sendBatchWithLogs(autoPvpRes.actions, autoPvpRes.logs, { automatic: true });
                    if (sentAutoPvp > 0 && autoPvpRes.actions.some((a) => a.t === 'pvp.info' || a.t === 'pvp.formacoes')) {
                        notePanelQuerySent();
                    }
                }
            }
            if (humanPace.enabled && Number(tracker.pvp?.screenReadUntil || 0) > nowFn()) {
                scheduleHumanWakeup(tracker.pvp.screenReadUntil);
            }
            return;
        }

        if (m.t === 'market') {
            if (auction.onMarket(m)) {
                if (m.aba === 'leilaoLote' && !auction.bidScheduled()) actionPace.release(paceAccount, 'leilao');
                return;
            }
            if (handleAdvisorMarket(m)) return;
            if (m.aba === 'historicoCompras') {
                handlePurchaseHistory(m);
                return;
            }
            if (m.aba === 'itens') {
                // Só a consulta do Nexo é sem filtro; a que a pessoa abre no jogo pode vir pela metade.
                if (summaryAsked) summaryCache.put('itens', { resumo: m.resumo || {}, medias: m.medias || null });
                summaryAsked = false;
                useMarketSummary(m.resumo, m.medias);
            } else if (m.aba === 'item' && m.itemId != null) {
                const stateNow = merger.getState();
                if (config.sniperEnabled && !config.economyPingOnly && !sniperBuyTimer) {
                    const evalRes = evaluateSniperItemListings({
                        itemId: m.itemId,
                        moeda: m.moeda === 'orb' ? 'orb' : 'gold',
                        linhas: m.linhas || [],
                        rules: sniperRulesWithPending(),
                        state: automaticBudgetState(stateNow),
                        config: { ...config, sniperMinGoldReserve: automaticGoldReserve() },
                        tracker: sniperTracker,
                        syncedNowMs: getSyncedNowMs(),
                        dailyLeft: sniperDailyLeft(),
                    });
                    deliverSniperResult(evalRes, evalRes.moreToBuy
                        ? { t: 'market.item', itemId: Number(m.itemId), moeda: m.moeda === 'orb' ? 'orb' : 'gold' }
                        : null);
                }
            } else if (m.aba === 'vitrine' && Array.isArray(m.linhas)) {
                const stateNow = merger.getState();
                const query = lastListingQuery;
                lastListingQuery = null;
                if (config.sniperEnabled && !config.economyPingOnly && !sniperBuyTimer) {
                    const evalRes = evaluateSniperPokemonListings({
                        linhas: m.linhas,
                        rules: sniperRulesWithPending(),
                        state: automaticBudgetState(stateNow),
                        config: { ...config, sniperMinGoldReserve: automaticGoldReserve() },
                        tracker: sniperTracker,
                        syncedNowMs: getSyncedNowMs(),
                        dailyLeft: sniperDailyLeft(),
                        species: advisorSpecies,
                    });
                    for (const [rId, st] of Object.entries(evalRes.matchedRuleStats || {})) {
                        sniperPokemonStats[rId] = st;
                    }
                    if (evalRes.purchases[0]) evalRes.purchases[0].pagina = Number(query?.pagina) || 0;
                    deliverSniperResult(evalRes, evalRes.moreRule ? { ...buildPokemonListingFrame(evalRes.moreRule), pagina: Number(query?.pagina) || 0 } : null);
                    const nextPage = nextSniperPokemonPage({
                        message: m, query, rules: sniperRulesWithPending(), matchedRuleStats: evalRes.matchedRuleStats,
                    });
                    if (nextPage) queueMarketQueries([nextPage]);
                }
            } else if ((m.aba === 'meus' || m.aba === 'meusAnuncios') && Array.isArray(m.linhas)) {
                setOwnListings(m.linhas);
                requestListingExtension();
            }
            return;
        }

        if (m.t === 'erro') {
            auction.onEvent('erro', m);
            const errTxt = m.chave || m.msg || 'erro desconhecido';
            lastError = errTxt;
            pushLog('error', `Servidor: ${errTxt}`);
            const blocked = accountBlockReason({ key: errTxt });
            if (blocked) {
                stopForServerBlock(blocked);
                return;
            }
            gameSwitch.refused(serverGuard.recentCommand());
            serverGuard.noteNetworkFull(errTxt);
            const recoil = serverGuard.noteRefusal({ key: errTxt, seconds: m.params?.s });
            if (recoil?.notify) {
                pushLog('warn', recoil.type
                    ? `O jogo recusou a mesma ação várias vezes (${recoil.type}). O Nexo parou de tentar por ${Math.round(recoil.ms / 60_000)} min.`
                    : `O jogo recusou muitos comandos seguidos. As ações automáticas desta conta esperam ${Math.round(recoil.ms / 60_000)} min.`);
                if (!recoil.type) dropWaitingActions();
            }
            if (!errTxt.startsWith('auth.') && !refuseSniperPurchase(errTxt)) releaseRefusedRequest();
            if (errTxt === 'auth.sessaoInvalida' && connectionMode === 'headless') {
                auction.interrupt('a sessão foi rejeitada');
                clearReconnectTimer();
                closeSocketQuietly();
                session = null;
                status = 'error';
                const invalidNowMs = nowFn();
                if (invalidNowMs - sessionInvalidAt > SESSION_INVALID_RESET_MS) sessionInvalidRetries = 0;
                sessionInvalidAt = invalidNowMs;
                if (sessionInvalidRetries < SESSION_INVALID_MAX_RETRIES) {
                    sessionInvalidRetries += 1;
                    pushLog('warn', `Sessão rejeitada. Relendo a sessão do navegador (tentativa ${sessionInvalidRetries} de ${SESSION_INVALID_MAX_RETRIES}).`);
                    scheduleReconnect(sessionInvalidRetries * SESSION_INVALID_RETRY_STEP_MS, 'Sessão rejeitada, relendo a sessão');
                } else {
                    pushLog('warn', getExistingProfile()
                        ? 'Sessão rejeitada. Recarregue o jogo no Chrome, confirme que está logado e clique em Iniciar.'
                        : 'Sessão rejeitada. Entre novamente no Pokeidle pelo painel de conexões.');
                }
            }
        }
    };

    const scheduleReconnect = (delayMs, reason = 'Conexão interrompida', code = 0) => {
        if (disposed || status === 'paused') return;
        clearReconnectTimer();
        reconnectAt = nowFn() + delayMs;
        reconnectReason = reason;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (disposed || status === 'paused') return;
            // Uma conta por vez: numa queda do servidor, todas voltariam juntas.
            const waitMs = reconnectGate.request({
                account: paceAccount,
                code,
                run: () => {
                    if (disposed || status === 'paused') return;
                    try {
                        loadSession(true);
                    } catch {
                        // mantem sessao em memoria se o cache nao mudou
                    }
                    openConnection();
                },
            });
            if (waitMs > 0) reconnectAt = nowFn() + waitMs; // a tela mostra a espera inteira
        }, delayMs);
    };

    const runSilentCookieRecoveryIfNeeded = () => {
        if (getExistingProfile() || silentSyncAttempted || loginInProgress || disposed || options.disableBrowserProfileSync) return;
        if (config.liveTwitchToken && config.liveKickToken) return;
        silentSyncAttempted = true;
        const liveProfileDir = getLiveProfileDir();
        const trySync = async () => {
            if (existsSync(liveProfileDir)) {
                const fromLive = await readCookiesFromLocalProfile(liveProfileDir).catch(() => null);
                if (fromLive && (fromLive.twitchToken || fromLive.kickToken)) return fromLive;
            }
            // Automático nunca toca no Chrome pessoal (o aviso "Permitir a depuração remota?" só deve
            // aparecer quando a pessoa pedir o login/importação pelo botão).
            return silentCookieSync({ ...browserOptions, forceIsolatedProfile: true });
        };
        Promise.resolve(trySync()).then((res) => {
            if (!res || disposed) return;
            const patch = {};
            if (res.twitchToken && !config.liveTwitchToken) patch.liveTwitchToken = res.twitchToken;
            if (res.twitchDeviceId && !config.liveTwitchDeviceId) patch.liveTwitchDeviceId = res.twitchDeviceId;
            if (res.kickToken && !config.liveKickToken) patch.liveKickToken = res.kickToken;
            if (Object.keys(patch).length > 0) {
                updateConfig({ ...patch, liveEnabled: true });
                pushLog('live', 'Lives: cookies Twitch/Kick sincronizados do navegador.');
                liveBridge.runOnce({ force: false });
            }
        }).catch(() => {});
    };

    const getIsolatedProfileDir = () => browserOptions.profileDir || resolve(cwd, DEFAULT_BROWSER_PROFILE_DIR);
    const getLiveProfileDir = () => resolve(cwd, DEFAULT_LIVE_PROFILE_DIR);

    const resolveIsolatedExeForDir = (dir) => {
        if (options.browserExecutablePath) return options.browserExecutablePath;
        const detected = detectProfileBrowserKind(dir);
        return (detected && findChromiumExecutable(detected)) || findChromiumExecutable();
    };

    const readCookiesFromLocalProfile = options.cookieReader || ((profileDir, signal, explicitExe = null) => openInteractiveLogin('twitch', {
        cwd,
        executablePath: explicitExe || resolveIsolatedExeForDir(profileDir),
        profileDir,
        forceIsolatedProfile: true,
        headless: true,
        collectAllCookies: true,
        timeoutMs: 8_000,
        signal,
    }));

    const loginLiveViaCleanBrowser = async (provider, { previousToken, interactive, signal }) => {
        const liveProfileDir = getLiveProfileDir();
        const exe = resolveIsolatedExeForDir(liveProfileDir);
        if (!exe || (!options.browserLauncher && !existsSync(exe))) {
            throw new Error('Não achei o Chrome nem o Edge para abrir o login.');
        }
        if (!interactive && existsSync(liveProfileDir)) {
            const existing = await readCookiesFromLocalProfile(liveProfileDir, signal, exe).catch(() => null);
            const existingTok = provider === 'twitch' ? existing?.twitchToken : existing?.kickToken;
            if (existingTok && existingTok !== previousToken) return existing;
        }
        pushLog('info', `Abrindo ${provider} em uma janela limpa do navegador. Faça login e feche a janela ao concluir.`);
        const launchRes = await browserLauncher(exe, liveProfileDir, [LOGIN_URLS[provider]], null, {
            enableRemoteDebugging: false,
            waitForExit: true,
            signal,
        });
        if (signal.aborted) throw new Error('Login cancelado.');
        if (launchRes?.exitedQuickly) {
            throw new Error(`Feche as janelas abertas de Twitch/Kick desta conta e clique em Conectar ${provider} novamente (ou use "Colar token").`);
        }
        await new Promise((r) => setTimeout(r, 450));
        if (signal.aborted) throw new Error('Login cancelado.');
        const extracted = await readCookiesFromLocalProfile(liveProfileDir, signal, exe).catch(() => null);
        const capturedTok = provider === 'twitch' ? extracted?.twitchToken : extracted?.kickToken;
        if (!capturedTok) {
            throw new Error(`Nenhum login de ${provider} encontrado ao fechar o navegador. Confirme que concluiu o login antes de fechar (ou use "Colar token").`);
        }
        return extracted;
    };

    const readValidSessionFromLevelDb = (levelDbDir) => {
        const found = levelDbDir && extractSessionFromLevelDbDir(levelDbDir);
        return found?.nick && found?.token && found.payload &&
            (!found.payload.exp || Number(found.payload.exp) > nowFn() + 60_000) ? found : null;
    };

    const readCurrentProfileGameSession = () => {
        const activeExistingProfile = getExistingProfile();
        const levelDbDir = activeExistingProfile
            ? activeExistingProfile.levelDb
            : join(getIsolatedProfileDir(), 'Default', 'Local Storage', 'leveldb');
        return readValidSessionFromLevelDb(levelDbDir);
    };

    const adoptGameSession = (result, source = '') => {
        const cacheTarget = options.sessionFile ? resolve(options.sessionFile) : resolve(cwd, '.pokebot-session.json');
        const saved = saveSessionCache(cacheTarget, result);
        if (session?.nick?.toLowerCase() !== result.nick.toLowerCase()) {
            cancelPendingHunt();
            manualHuntRequest = null;
            resetCollectionState();
            gameSwitch.clear();
            pvpRotation = null;
            gameAlerts = createGameAutomationAlerts({ now: getSyncedNowMs });
            vipNotice = null;
            vipCheckedAt = -Infinity;
            merger = createStateMerger();
            tracker = { lastHuntSlug: config.targetHuntSlug || null, shinyBuffReturnSlug: null };
            // Zera pelo molde: campo-objeto (ballUses) precisa voltar a ser {}, nao 0.
            stats = createFreshStats(null);
        }
        if (source === 'import') {
            session = { ...saved, payload: decodeJwtPayload(saved.token), source, cachePath: cacheTarget };
        } else {
            session = null;
            loadSession(true);
        }
    };

    const loginViaBrowserProfile = async (provider, {
        existingProfile: targetExistingProfile,
        previousNick,
        previousGameToken,
        interactive,
        forceBrowser,
        useReferral,
        signal,
    }) => {
        const profileDir = targetExistingProfile ? null : getIsolatedProfileDir();
        const exe = targetExistingProfile
            ? (targetExistingProfile.exe || desktopBrowser || findChromiumExecutable())
            : resolveIsolatedExeForDir(profileDir);
        if (!exe || (!options.browserLauncher && !existsSync(exe))) {
            throw new Error('Não achei o Chrome nem o Edge para abrir o login.');
        }
        const levelDbDir = targetExistingProfile
            ? targetExistingProfile.levelDb
            : join(profileDir, 'Default', 'Local Storage', 'leveldb');
        const initial = provider === 'pokeidle' ? readValidSessionFromLevelDb(levelDbDir) : null;
        const hadActiveSession = Boolean(previousNick || previousGameToken);
        const canReuse = provider === 'pokeidle' && initial && (!interactive || !hadActiveSession);
        if (canReuse && !forceBrowser) {
            return { ...initial, keepBrowserOpen: true };
        }
        const targetUrl = useReferral ? POKEIDLE_REFERRAL_URL : LOGIN_URLS[provider];
        await browserLauncher(exe, profileDir, [targetUrl], targetExistingProfile, {
            enableRemoteDebugging: false,
        });
        if (canReuse) return { ...initial, keepBrowserOpen: true };
        if (provider !== 'pokeidle') {
            pushLog('info', `Entre em ${provider} no navegador para usar o chat desse perfil.`);
            return null;
        }
        const ignoreTokens = new Set([initial?.token, previousGameToken].filter(Boolean));
        const deadline = Date.now() + (options.loginTimeoutMs ?? 300_000);
        const pollMs = Math.max(50, Number(options.loginPollIntervalMs ?? 1500));
        while (!signal.aborted && Date.now() < deadline) {
            const found = readValidSessionFromLevelDb(levelDbDir);
            if (found && !ignoreTokens.has(found.token)) {
                return { ...found, keepBrowserOpen: true };
            }
            await new Promise((wait) => setTimeout(wait, pollMs));
        }
        throw new Error(signal.aborted ? 'Login cancelado.' : 'O navegador não gravou uma nova sessão do Pokeidle a tempo.');
    };

    const startLogin = (provider, { interactive = false, forceBrowser = false, useReferral = false } = {}) => {
        const clean = String(provider || '').toLowerCase();
        if (!LOGIN_URLS[clean]) return false;
        if (loginInProgress) {
            pushLog('warn', `Login em andamento (${loginInProgress}). Conclua ou feche a aba/janela aberta.`);
            return false;
        }

        const activeExistingProfile = getExistingProfile();
        const previousNick = clean === 'pokeidle' && interactive ? merger.getState()?.nick || session?.nick : null;
        const previousGameToken = clean === 'pokeidle' && interactive ? session?.token || null : null;
        const previousToken = interactive
            ? (clean === 'twitch' ? config.liveTwitchToken : clean === 'kick' ? config.liveKickToken : null)
            : null;
        if (clean === 'pokeidle' && interactive) pause();
        loginInProgress = clean;
        loginAbortCtrl = new AbortController();
        pushLog('info', previousNick
            ? `No navegador, saia de ${previousNick} e entre na conta desejada.`
            : previousToken ? `No navegador, saia de ${clean} e entre na conta desejada.`
                : `Abrindo ou sincronizando o login de ${clean}...`);

        const useDirectLevelDbLogin = clean === 'pokeidle' && (Boolean(activeExistingProfile) || !hasCustomLoginLauncher);
        const useCleanLiveLogin = !hasCustomLoginLauncher && (clean === 'twitch' || clean === 'kick');

        if (interactive && activeExistingProfile && !config.browserProfile) {
            config = normalizeConfigPatch(config, { browserProfile: activeExistingProfile.id || activeExistingProfile.name });
            persistConfig(configPath, config);
        }

        Promise.resolve().then(() => {
            const loginOptions = {
                ...browserOptions,
                interactive,
                forceBrowser: forceBrowser || (clean === 'pokeidle' && useReferral),
                useReferral: clean === 'pokeidle' && useReferral,
                previousNick,
                previousGameToken,
                previousToken,
                existingProfile: activeExistingProfile,
                signal: loginAbortCtrl.signal,
            };
            if (useDirectLevelDbLogin) return loginViaBrowserProfile(clean, loginOptions);
            if (useCleanLiveLogin) return loginLiveViaCleanBrowser(clean, loginOptions);
            return loginLauncher(clean, loginOptions);
        })
            .then((result) => {
                if (disposed) return;
                if ((clean === 'twitch' || clean === 'kick') && (result?.twitchToken || result?.kickToken)) {
                    const patch = { liveEnabled: true };
                    if (result.twitchToken) {
                        patch.liveTwitchToken = result.twitchToken;
                        if (result.twitchDeviceId) patch.liveTwitchDeviceId = result.twitchDeviceId;
                    }
                    if (result.kickToken) {
                        patch.liveKickToken = result.kickToken;
                    }
                    updateConfig(patch);
                    const connected = [
                        result.twitchToken ? 'Twitch' : '',
                        result.kickToken ? 'Kick' : '',
                    ].filter(Boolean).join(' e ');
                    pushLog('ok', `${connected} conectada automaticamente!`);
                    liveBridge.runOnce({ force: false });
                } else if (clean === 'pokeidle' && result?.token && result?.nick) {
                    adoptGameSession(result);
                    if (result.keepBrowserOpen || activeExistingProfile) {
                        setPaused();
                        pushLog('ok', `Sessão de ${result.nick} salva. Feche a aba do jogo e clique em Iniciar para farmar.`);
                    } else {
                        pushLog('ok', `PokeIdle conectado como ${result.nick}! Iniciando farm...`);
                        start();
                    }
                } else if (!activeExistingProfile) {
                    pushLog('warn', `Login (${clean}) terminou sem conectar a conta. Tente de novo.`);
                }
            })
            .catch((err) => {
                if (!disposed) {
                    lastError = err?.message || `Login (${clean}) cancelado.`;
                    pushLog('warn', err?.message || `Login (${clean}) cancelado.`);
                }
            })
            .finally(() => {
                loginInProgress = null;
                loginAbortCtrl = null;
                maybeApplySupportReferral();
            });
        return true;
    };

    const importSession = (rawInput) => {
        try {
            const parsed = parseImportedSessionInput(rawInput);
            if (loginAbortCtrl) {
                try { loginAbortCtrl.abort(); } catch { /* ignore */ }
            }
            pause();
            adoptGameSession({ ...parsed, dispositivo: parsed.dispositivo || randomUUID() }, 'import');
            lastError = null;
            pushLog('ok', `Sessão de ${parsed.nick} importada. Feche a aba do jogo se estiver aberta e clique em Iniciar.`);
            return { ok: true, nick: parsed.nick };
        } catch (err) {
            const message = err?.message || 'Erro ao importar sessão.';
            lastError = message;
            pushLog('error', message);
            return { ok: false, error: message };
        }
    };

    const importLiveTokens = (input = {}, { activate = true } = {}) => {
        const {
            twitchToken: rawTw,
            twitchDeviceId: rawTwDev,
            kickToken: rawKk,
        } = parseLiveTokensInput(input);
        if (!rawTw && !rawKk) {
            const message = 'Nenhum token reconhecido. Cole o auth-token da Twitch, session_token da Kick, document.cookie, cURL ou JSON do Cookie-Editor.';
            pushLog('warn', message);
            return { ok: false, error: message };
        }
        const patch = activate ? { liveEnabled: true } : {};
        if (rawTw) patch.liveTwitchToken = rawTw;
        if (rawTwDev) patch.liveTwitchDeviceId = rawTwDev;
        if (rawKk) patch.liveKickToken = rawKk;
        updateConfig(patch);
        const labels = [rawTw ? 'Twitch' : '', rawKk ? 'Kick' : ''].filter(Boolean).join(' e ');
        pushLog('ok', `Token de ${labels} salvo!`);
        if (activate) liveBridge.runOnce({ force: true });
        return { ok: true, twitch: Boolean(rawTw), kick: Boolean(rawKk) };
    };

    const GAME_AUTOMATIONS_REFUSAL = 'Esta conta usa as automações do jogo. O Nexo só manda o que você clicar na lista de automações do jogo.';
    const refuseForGameAutomations = () => {
        if (!config.useGameAutomations) return false;
        pushLog('warn', GAME_AUTOMATIONS_REFUSAL);
        return true;
    };
    const resumeLives = () => {
        liveBridge.setPaused(false);
        if (!config.liveEnabled) return;
        liveBridge.startTimer();
        liveBridge.runOnce({ force: false });
    };
    // Fecha a conexão própria do Nexo e tudo o que ficou agendado para mandar ao jogo.
    const enterGameAutomations = () => {
        auction.interrupt('a conta passou a usar as automações do jogo', { alert: false });
        clearStartupTimers();
        cancelPendingHunt();
        clearSniperTimers();
        clearReconnectTimer();
        clearTrainerCenterReturnTimer();
        dropQueue = [];
        trainerTracker.trainerTeamSwapPending = null;
        tracker.trainerTeamSwapPending = null;
        activeBridge?.setGameAutomations?.(true);
        // A janela externa do navegador tem ganchos próprios; só o jogo aberto dentro do Hub sabe ficar em leitura.
        if (connectionMode === 'browser-bridge' && activeBridge?.setGameAutomations) return;
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'game automations');
        connectionMode = 'headless';
        setPaused();
    };

    const openConnection = () => {
        if (disposed) return;
        if (config.useGameAutomations) {
            if (connectionMode !== 'browser-bridge' || !activeBridge) enterGameAutomations();
            pushLog('warn', 'Esta conta usa as automações do jogo, que precisam do jogo aberto. Clique em "Abrir jogo".');
            return false;
        }
        clearReconnectTimer();
        closeBridgeQuietly();
        closeSocketQuietly();
        connectionMode = 'headless';
        field.reset();

        const activeExistingProfile = getExistingProfile();
        try {
            loadSession(Boolean(activeExistingProfile) && session?.source !== 'import');
        } catch (err) {
            status = 'error';
            lastError = err?.message || 'Nenhuma sessão encontrada. Entre no PokeIdle por esta conta.';
            pushLog('error', lastError);
            if (autoLoginOnMissingSession && !autoLoginTriggered && !loginInProgress) {
                autoLoginTriggered = true;
                startLogin('pokeidle');
            }
            return false;
        }

        runSilentCookieRecoveryIfNeeded();

        status = 'connecting';
        lastError = null;
        if (!stats.startedAt) stats.startedAt = nowFn();
        lastMsgAt = nowFn();
        lastSimAt = lastMsgAt;
        pushLog('info', `Conectando ao servidor do jogo como ${session.nick}...`);

        const socket = wsFactory(DEFAULT_WS_URL, {
            headers: {
                Origin: DEFAULT_ORIGIN,
                'User-Agent': USER_AGENT,
            },
        });
        ws = socket;

        attachWsListeners(socket, {
            onOpen: () => {
                if (ws !== socket || disposed) return;
                lastMsgAt = nowFn();
                lastSimAt = lastMsgAt;
                serverHealth = { ok: true, checkedAt: lastMsgAt, note: '' };
                sendFrame({
                    t: 'hello',
                    nick: session.nick,
                    token: session.token,
                    delta: 1,
                    dispositivo: session.dispositivo,
                });
                const schedulePing = () => {
                    if (ws !== socket || disposed) return;
                    pingTimer = setTimeout(() => {
                        pingTimer = null;
                        if (ws !== socket || disposed) return;
                        sendFrame({ t: 'ping' });
                        schedulePing();
                    }, pingIntervalMs); // sinal de vida da conexão: intervalo fixo, como no cliente do jogo
                    pingTimer.unref?.();
                };
                schedulePing();
                watchdogTimer = setInterval(() => {
                    if (nowFn() - (lastSimAt || lastMsgAt) > watchdogTimeoutMs) {
                        pushLog('warn', 'O jogo ficou mais de 35s sem responder. Refazendo a conexão...');
                        try {
                            socket.close(4000, 'watchdog timeout');
                        } catch {
                            // ja fechado
                        }
                    }
                }, watchdogIntervalMs);
            },
            onMessage: (event) => {
                if (ws !== socket || disposed) return;
                try {
                    handleMessage(event?.data ?? event);
                } catch {
                    // protege listener WS contra frame malformado
                }
            },
            onError: (err) => {
                if (ws !== socket || disposed) return;
                const msg = connectionFailureReason(DEFAULT_WS_URL) || err?.message || err?.error?.message || 'falha no WebSocket';
                lastError = msg;
                pushLog('error', `Erro de conexão com o jogo: ${msg}`);
            },
            onClose: (event) => {
                if (ws !== socket) return;
                endHuntSample();
                auction.interrupt('a conexão com o jogo caiu');
                clearStartupTimers();
                dropWaitingActions();
                ws = null;
                clearSocketTimers();
                tracker.pendingTimedEntryUntil = 0;
                if (disposed || status === 'paused') return;

                const code = Number(event?.code ?? 0);
                if (code === 4001) {
                    playedElsewhere = true;
                    if (config.standbyOn4001) {
                        status = 'standby';
                        const nowMs4001 = nowFn();
                        if (nowMs4001 - last4001At > STANDBY_4001_RESET_MS) consecutive4001 = 0;
                        last4001At = nowMs4001;
                        consecutive4001 += 1;
                        const standbySec = computeStandbySec(config.standbySec, consecutive4001);
                        pushLog('warn', `Sessao assumida no navegador (4001). Standby de ${standbySec}s${consecutive4001 > 1 ? ` (${consecutive4001}ª vez seguida, espera maior para não derrubar sua sessão)` : ''}...`);
                        scheduleReconnect(standbySec * 1000, 'Sessão aberta no navegador');
                    } else {
                        setPaused('other-place');
                        pushLog('warn', 'Sessão assumida no navegador (4001). Farm pausado.');
                    }
                    return;
                }

                const blocked = accountBlockReason({ code });
                if (blocked) {
                    stopForServerBlock(blocked);
                    return;
                }

                reconnectAttempt += 1;
                status = 'error';
                // O proxy do Windows pode ter mudado (VPN ligada ou desligada): o Hub confere antes da próxima tentativa.
                try { options.onConnectionLost?.(); } catch { /* ignore */ }
                const waitMs = serverGuard.reconnectWaitMs(computeReconnectDelay({ attempt: reconnectAttempt, code }));
                pushLog('warn', `Conexão fechada (código ${code}). Reconectando em ${Math.round(waitMs / 1000)}s...`);
                if (reconnectAttempt >= 2) {
                    const fetchImpl = options.fetch || globalThis.fetch;
                    if (typeof fetchImpl === 'function') {
                        Promise.resolve().then(() => fetchImpl('https://pokeidle.io/saude', { signal: AbortSignal.timeout(4000) }))
                            .then((res) => {
                                if (disposed) return;
                                serverHealth = {
                                    ok: Boolean(res?.ok),
                                    checkedAt: nowFn(),
                                    note: res?.ok ? 'Servidor respondeu /saude' : `HTTP ${res?.status ?? '?'}`,
                                };
                            })
                            .catch((err) => {
                                if (disposed) return;
                                serverHealth = {
                                    ok: false,
                                    checkedAt: nowFn(),
                                    note: err?.name === 'TimeoutError' ? 'Timeout em /saude' : (err?.message || 'Falha em /saude'),
                                };
                            });
                    }
                }
                scheduleReconnect(waitMs, `Conexão encerrada (código ${code})`, code);
            },
        });
        return true;
    };

    // Iniciar, Reconectar e abrir o jogo são pedidos explícitos: desfazem a pausa gravada.
    const SERVER_BLOCK_TEXT = {
        'server-ban': 'O jogo informou que esta conta está suspensa. O Nexo parou e não vai tentar de novo sozinho. Abra o jogo para ver o motivo e o prazo.',
        'server-network-ban': 'O jogo bloqueou esta rede ou provedor. O Nexo parou e não vai tentar de novo sozinho. Fale com o suporte do jogo.',
        'server-login': 'O jogo pediu para entrar de novo nesta conta. Entre pelo jogo e clique em Iniciar.',
        'server-terms': 'O jogo pediu o aceite dos Termos novos. Abra o jogo, leia, decida e depois clique em Iniciar.',
    };
    /** Bloqueio do jogo: para como a tela do jogo para. Só a pessoa religa. */
    const stopForServerBlock = (reason) => {
        auction.interrupt('o jogo bloqueou a conexão');
        clearReconnectTimer();
        clearSniperTimers();
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'server block');
        connectionMode = 'headless';
        setPaused(reason);
        pushLog('error', SERVER_BLOCK_TEXT[reason]);
    };

    /** Clique da pessoa e degrau da abertura: conecta na hora e marca a vez para as outras contas. */
    const connectNow = () => {
        let opened = false;
        reconnectGate.request({ account: paceAccount, immediate: true, run: () => { opened = openConnection(); } });
        return opened;
    };
    const start = () => {
        if (disposed) return false;
        runtimeStore.clearPause();
        return connectNow();
    };

    const reconnect = start;

    // Abertura do app: conecta sozinho, a não ser que o usuário tenha pausado esta conta.
    const startOnBoot = () => {
        if (disposed) return false;
        if (!session) {
            try { loadSession(false); } catch { /* openConnection abaixo registra o motivo */ }
        }
        if (config.useGameAutomations) {
            setPaused();
            pushLog('info', 'Esta conta usa as automações do jogo. Abra o jogo para elas funcionarem.');
            resumeLives();
            return false;
        }
        if (!runtimeStore.get(session?.nick).pausedByUser) return connectNow();
        setPaused();
        pushLog('info', 'A conta segue pausada: você pausou antes de fechar o app. Clique em Iniciar para voltar ao farm.');
        resumeLives();
        return false;
    };

    // Só byUser fica gravado. Login, importação, handoff e fechar o jogo também pausam, mas voltam na próxima abertura.
    const pause = ({ byUser = false } = {}) => {
        // A abertura confere pela sessão salva, então o nick dela vem primeiro
        if (byUser) runtimeStore.setPausedByUser(session?.nick || merger.getState()?.nick);
        auction.interrupt('a conta foi pausada', { alert: false });
        clearStartupTimers();
        clearReconnectTimer();
        clearSniperTimers();
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'paused by user');
        connectionMode = 'headless';
        setPaused();
        pushLog('info', byUser
            ? 'Farm pausado pelo usuário (conta livre no navegador; Auto-Lives segue ativo).'
            : 'Farm pausado (conta livre no navegador; Auto-Lives segue ativo).');
    };

    const attachBrowser = (opts = {}) => {
        if (disposed) return false;
        if (config.useGameAutomations) {
            pushLog('warn', 'Esta conta usa as automações do jogo. Abra o jogo dentro do Nexo, sem ligar o bot à janela do navegador.');
            return false;
        }
        runtimeStore.clearPause();
        clearReconnectTimer();
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'switching to browser bridge');
        connectionMode = 'browser-bridge';
        economyActive = false;
        field.reset();
        status = 'connecting';
        lastError = null;
        if (!stats.startedAt) stats.startedAt = nowFn();
        runSilentCookieRecoveryIfNeeded();
        pushLog('info', 'Ligando o bot à janela do jogo...');

        const ctrl = new AbortController();
        bridgeAbortCtrl = ctrl;
        if (!session) {
            try { loadSession(false); } catch { /* segue sem seed se nao houver sessao */ }
        }
        const seedSession = opts.seedSession !== false && session && session.token && session.nick
            ? {
                nick: session.nick,
                token: session.token,
                provedor: session.provedor || null,
                dispositivo: session.dispositivo || null,
            }
            : null;

        Promise.resolve(browserBridgeFactory({
            cwd,
            profileDir: opts.openWindow ? opts.profileDir : browserOptions.profileDir || opts.profileDir || undefined,
            targetId: opts.targetId,
            openWindow: opts.openWindow === true,
            seedSession,
            preferNewTarget: opts.preferNewTarget !== false,
            waitForTargetMs: opts.waitForTargetMs ?? 12_000,
            autoReloadIfMissedWs: opts.autoReloadIfMissedWs !== false,
            signal: ctrl.signal,
            onFrame: (raw) => {
                if (disposed || ctrl.signal.aborted || connectionMode !== 'browser-bridge') return;
                try {
                    handleMessage(raw);
                } catch {
                    // protege ipcOn contra frame malformado
                }
            },
            onDetach: () => {
                if (disposed || ctrl.signal.aborted || connectionMode !== 'browser-bridge') return;
                auction.interrupt('o jogo foi fechado');
                closeBridgeQuietly();
                if (status === 'bridge' || status === 'connecting') {
                    setPaused('game-closed');
                    pushLog('info', 'Janela do jogo fechada. Clique em Iniciar para farmar no Modo Eco.');
                }
            },
        }))
            .then((bridge) => {
                if (disposed || ctrl.signal.aborted || connectionMode !== 'browser-bridge') {
                    bridge?.close?.();
                    return;
                }
                activeBridge = bridge;
                if (!opts.waitForWelcome) status = 'bridge';
                ensureHuntGuideTimer();
                void checkHuntGuide();
                lastError = null;
                if (status === 'bridge') runTickForState(merger.getState());
                liveBridge.setPaused(false);
                if (config.liveEnabled) {
                    liveBridge.startTimer();
                    liveBridge.runOnce({ force: false });
                }
                pushLog('info', opts.waitForWelcome && status !== 'bridge'
                    ? 'Janela do jogo vinculada. Entre no PokeIdle para iniciar as automações.'
                    : 'Bot vinculado à janela do jogo.');
            })
            .catch((err) => {
                if (disposed || ctrl.signal.aborted || connectionMode !== 'browser-bridge') return;
                setPaused('link-failed');
                lastError = err?.message || 'Falha ao acoplar no navegador';
                pushLog('warn', `Não foi possível ligar o bot à janela do jogo (${lastError}). Farm pausado.`);
            });

        return true;
    };

    const openGame = async ({ linked = false } = {}) => {
        if (disposed || loginInProgress) return false;
        const exe = options.browserExecutablePath || findChromiumExecutable();
        if (!exe || (!options.browserLauncher && !existsSync(exe))) {
            pushLog('error', 'Chrome ou Edge não encontrado para abrir o jogo.');
            return false;
        }
        const profileDir = getIsolatedProfileDir();
        const activeExistingProfile = getExistingProfile();
        try {
            pause();
            if (activeExistingProfile && !linked) {
                await browserLauncher(activeExistingProfile.exe || desktopBrowser || exe, null, [LOGIN_URLS.pokeidle], activeExistingProfile, {
                    enableRemoteDebugging: false,
                });
                pushLog('info', 'Jogo aberto no seu perfil. Feche a aba e clique em Iniciar para farmar no Modo Eco.');
                return true;
            }
            if (linked) {
                const normalBrowser = activeExistingProfile && await connectActiveBrowserCdp({ profileDir: activeExistingProfile.root });
                if (normalBrowser) {
                    normalBrowser.cdp.close();
                    return attachBrowser({ profileDir: activeExistingProfile.root, openWindow: true, seedSession: false, waitForWelcome: true });
                }
                const isolatedBrowser = await connectActiveBrowserCdp({ profileDir });
                if (isolatedBrowser) isolatedBrowser.cdp.close();
                else await browserLauncher(exe, profileDir, ['about:blank']);
                pushLog('info', 'O navegador habitual não está disponível para vínculo. Abrindo o perfil separado do bot.');
                return attachBrowser({ profileDir, openWindow: true, seedSession: Boolean(session), waitForWelcome: true });
            }
            const active = await connectActiveBrowserCdp({ profileDir });
            let targetId;
            if (active) {
                try {
                    const target = await active.cdp.send('Target.createTarget', { url: LOGIN_URLS.pokeidle, newWindow: true });
                    targetId = target?.targetId;
                    if (!targetId) throw new Error('O navegador não abriu a janela do jogo.');
                } finally {
                    active.cdp.close();
                }
            } else {
                await browserLauncher(exe, profileDir, [LOGIN_URLS.pokeidle]);
            }
            return attachBrowser({
                profileDir, targetId, preferNewTarget: false, seedSession: Boolean(session),
                waitForWelcome: true, autoReloadIfMissedWs: false,
            });
        } catch (err) {
            lastError = err?.message || 'Falha ao abrir o jogo';
            pushLog('error', lastError);
            return false;
        }
    };

    const resolveBrowserLaunchTarget = ({ forLives = false } = {}) => {
        const activeExistingProfile = getExistingProfile();
        if (activeExistingProfile) {
            const exe = activeExistingProfile.exe || desktopBrowser || options.browserExecutablePath || findChromiumExecutable();
            return { exe, profileDir: null, existingProfile: activeExistingProfile };
        }
        const liveDir = getLiveProfileDir();
        const isoDir = getIsolatedProfileDir();
        const profileDir = forLives
            ? (existsSync(liveDir) ? liveDir : (existsSync(isoDir) ? isoDir : liveDir))
            : isoDir;
        const exe = resolveIsolatedExeForDir(profileDir);
        return { exe, profileDir, existingProfile: null };
    };

    const getVoteRemainingMs = (now = nowFn()) => {
        if (!voteState.ativo) return 0;
        if (voteState.availableAt > 0) return Math.max(0, voteState.availableAt - now);
        return Math.max(0, Number(voteState.esperaMs || 0));
    };

    const clearVoteTimers = () => {
        if (voteTimer) {
            clearTimeout(voteTimer);
            voteTimer = null;
        }
        if (voteRecheckTimer) {
            clearTimeout(voteRecheckTimer);
            voteRecheckTimer = null;
        }
        if (voteAbortCtrl) {
            try { voteAbortCtrl.abort(); } catch { /* ignore */ }
            voteAbortCtrl = null;
        }
    };

    const refreshVoteStatus = async ({ force = false } = {}) => {
        if (disposed || config.useGameAutomations) return voteState;
        if (voteInFlightPromise) return voteInFlightPromise;
        const fetcher = voteFetch || (force ? fetch : null);
        if (!fetcher) return voteState;
        const tok = session?.token || getRawSession()?.token || options.token || '';
        if (!tok) return voteState;
        const now = nowFn();
        if (!force && voteState.checkedAt > 0 && (now - voteState.checkedAt) < 5 * 60_000) {
            return voteState;
        }
        const ac = new AbortController();
        voteAbortCtrl = ac;
        const epoch = voteEpoch;
        const timeout = setTimeout(() => ac.abort(), 10_000);
        const run = (async () => {
            try {
                const resp = await fetcher('https://pokeidle.io/idlehub/me', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ token: tok }),
                    signal: ac.signal,
                });
                const data = await resp.json().catch(() => ({}));
                if (epoch !== voteEpoch) return voteState;
                if (!resp.ok || !data || typeof data !== 'object') {
                    voteState.error = data?.erro || `HTTP ${resp.status}`;
                    voteState.checkedAt = nowFn();
                    return voteState;
                }
                const tNow = nowFn();
                const esperaMs = Math.max(0, Number(data.esperaMs || 0));
                const ativo = Boolean(data.ativo);
                const url = typeof data.url === 'string' && /^https?:\/\//i.test(data.url) ? data.url : '';
                const available = ativo && esperaMs <= 0 && Boolean(url);
                const availKey = available ? `${data.votos ?? 0}:${data.noPar ?? 0}:${data.identificador || session?.nick || ''}` : '';
                const shouldNotify = available && availKey && availKey !== voteState.notifiedAvailableKey;
                voteState = {
                    checkedAt: tNow,
                    ativo,
                    esperaMs,
                    availableAt: esperaMs > 0 ? tNow + esperaMs : 0,
                    votos: Number(data.votos || 0),
                    noPar: Number(data.noPar || 0),
                    votosPorDiamante: Math.max(1, Number(data.votosPorDiamante || 2)),
                    porPar: Math.max(1, Number(data.porPar || 1)),
                    diamantes: Number(data.diamantes || 0),
                    url,
                    identificador: String(data.identificador || session?.nick || ''),
                    error: null,
                    notifiedAvailableKey: available ? availKey : '',
                };
                if (shouldNotify) {
                    pushLog('reward', 'Voto diário disponível no IdleHub.io! Clique em Votar para ganhar diamantes.');
                }
                return voteState;
            } catch (err) {
                if (!disposed && epoch === voteEpoch) {
                    voteState.error = err?.message || 'Erro ao consultar voto';
                }
                return voteState;
            } finally {
                clearTimeout(timeout);
                if (voteAbortCtrl === ac) voteAbortCtrl = null;
                if (voteInFlightPromise === run) voteInFlightPromise = null;
            }
        })();
        voteInFlightPromise = run;
        return run;
    };

    const ensureVoteTimer = () => {
        if (disposed || voteTimer || !voteFetch) return;
        const scheduleNext = () => {
            if (disposed || !voteFetch) return;
            voteTimer = setTimeout(() => {
                voteTimer = null;
                if (disposed) return;
                if (session?.token) {
                    const rem = getVoteRemainingMs();
                    const stale = !voteState.checkedAt || (nowFn() - voteState.checkedAt) >= 15 * 60_000;
                    if (stale || (voteState.availableAt > 0 && rem === 0)) {
                        void refreshVoteStatus({ force: true });
                    }
                }
                scheduleNext();
            }, humanPace.interval(60_000, { minFactor: 0.85, maxFactor: 1.45 }));
            voteTimer.unref?.();
        };
        scheduleNext();
    };

    const openVote = async () => {
        if (disposed || refuseForGameAutomations()) return false;
        if (!voteState.url || !voteState.checkedAt) {
            await refreshVoteStatus({ force: true });
        }
        const targetUrl = voteState.url;
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
            pushLog('warn', voteState.ativo === false && voteState.checkedAt
                ? 'O Vote & Ganhe ainda não está ativo no jogo.'
                : 'O link de voto do IdleHub.io aparece depois que a conta conecta.');
            return false;
        }
        const opened = await openExternalUrl(targetUrl, { forLives: false });
        if (opened) {
            pushLog('info', `Página de voto (IdleHub.io) aberta no navegador da conta (${voteState.identificador || session?.nick || 'conta'}).`);
            if (voteRecheckTimer) clearTimeout(voteRecheckTimer);
            voteRecheckTimer = setTimeout(() => {
                voteRecheckTimer = null;
                if (!disposed) void refreshVoteStatus({ force: true });
            }, 60_000);
            voteRecheckTimer.unref?.();
        }
        return opened;
    };

    const openExternalUrl = async (url, { forLives = false } = {}) => {
        if (disposed || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
        const { exe, profileDir, existingProfile } = resolveBrowserLaunchTarget({ forLives });
        if (!exe || (!options.browserLauncher && !existsSync(exe))) return false;
        try {
            await browserLauncher(exe, profileDir, [url], existingProfile, {
                enableRemoteDebugging: false,
            });
            return true;
        } catch (err) {
            pushLog('error', `Falha ao abrir link no navegador da conta: ${err.message}`);
            return false;
        }
    };

    const openLives = async (selectedUrl, { chatOnly = false } = {}) => {
        if (disposed) return false;
        const onlineUrls = liveBridge.officialLiveUrls();
        const knownChannelUrls = new Set(
            (liveBridge.getLivesSnapshot().channels || [])
                .filter((ch) => /^[a-z0-9_-]+$/i.test(ch.channel || ''))
                .map((ch) => (ch.platform === 'twitch' ? 'https://www.twitch.tv/' : 'https://kick.com/') + ch.channel)
        );
        const urls = selectedUrl === undefined
            ? onlineUrls
            : (onlineUrls.includes(selectedUrl) || knownChannelUrls.has(selectedUrl) ? [selectedUrl] : []);
        if (!urls.length) {
            pushLog('info', selectedUrl === undefined
                ? 'Nenhuma live oficial online recebida. Conecte ao Pokeidle e tente quando houver lives.'
                : 'O canal selecionado não consta mais na lista de lives oficiais online.');
            return false;
        }
        const { exe, profileDir, existingProfile } = resolveBrowserLaunchTarget({ forLives: true });
        if (!exe || (!options.browserLauncher && !existsSync(exe))) {
            pushLog('error', 'Chrome ou Edge não encontrado para abrir as lives.');
            return false;
        }
        try {
            const destinations = chatOnly ? urls.map((url) => {
                const channel = new URL(url);
                const name = channel.pathname.slice(1);
                return channel.hostname === 'kick.com'
                    ? `https://kick.com/popout/${name}/chat`
                    : `https://www.twitch.tv/popout/${name}/chat`;
            }) : urls;
            await browserLauncher(exe, profileDir, destinations, existingProfile, {
                enableRemoteDebugging: false,
            });
            const browserName = { chrome: 'Chrome', edge: 'Edge', brave: 'Brave' }[getBrowserKeyFromExe(exe)] || 'navegador';
            const targetDesc = existingProfile
                ? `em ${existingProfile.label || existingProfile.name}`
                : `no ${browserName} (perfil isolado desta conta)`;
            pushLog('info', chatOnly ? `Chat oficial aberto ${targetDesc}.`
                : `Abertura de ${urls.length} lives oficiais solicitada ${targetDesc}.`);
            return true;
        } catch (err) {
            pushLog('error', `Falha ao abrir lives: ${err.message}`);
            return false;
        }
    };

    const openPanel = async (port, { extensions = false, token = '' } = {}) => {
        const { exe, profileDir, existingProfile } = resolveBrowserLaunchTarget({ forLives: false });
        if (disposed || !exe || (!options.browserLauncher && !existsSync(exe))) return false;
        try {
            const url = extensions ? (/msedge\.exe$/i.test(exe) ? 'edge://extensions/' : 'chrome://extensions/') : buildPanelUrl(`http://localhost:${port}/`, token);
            await browserLauncher(exe, profileDir, [url], existingProfile, {
                enableRemoteDebugging: false,
            });
            return true;
        } catch (err) {
            pushLog('error', `Falha ao abrir o painel no navegador da conta: ${err.message}`);
            return false;
        }
    };

    const flushPendingHunt = (validatedGuide = null, myTurn = false) => {
        clearHuntFlushTimer();
        if (disposed || !pendingHuntSlug) return false;
        if (config.useGameAutomations) {
            cancelPendingHunt();
            return false;
        }
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline) return false;
        if (pendingGuideHunt && !canSendAutomaticHunt(pendingGuideHunt)) {
            cancelPendingHunt();
            return false;
        }
        const state = merger.getState();
        if (pendingGuideHunt?.source === 'shinybuff' && pendingGuideHunt?.phase === 'buff' &&
            !shinyBuffWindows(state, getLiveBuffsSnapshot(), getSyncedNowMs()).some((w) => w > 0)) {
            cancelPendingHunt();
            return false;
        }
        if (state?.noCentro === true && tracker.manualCenter === true) {
            pendingHuntSlug = null;
            pendingGuideHunt = null;
            return false;
        }
        if (pendingGuideHunt && huntReturnBlock(state, tracker, pendingHuntSlug, getSyncedNowMs())) {
            cancelPendingHunt();
            return false;
        }
        if (isInTimedActivity(state)) {
            schedulePendingHuntFlush(true);
            return false;
        }
        if (state?.huntSlug === pendingHuntSlug) {
            pendingHuntSlug = null;
            pendingGuideHunt = null;
            return true;
        }
        const waitMs = Math.max(
            huntWaitMs(state),
            topCatchSwapWaitMs(pendingGuideHunt),
            autoHuntReadyWaitMs(pendingGuideHunt),
            routineHuntCooldownWaitMs(pendingGuideHunt),
        );
        if (waitMs > 0 || hasFieldCatchPriority(state, { nextSlug: pendingHuntSlug, auto: Boolean(pendingGuideHunt) })) {
            schedulePendingHuntFlush();
            return false;
        }
        const slug = pendingHuntSlug;
        const guide = pendingGuideHunt;
        if (guide?.source === 'extension' && guide.signature && guide !== validatedGuide) {
            if (pendingGuideCheck === guide) return false;
            const bridge = activeBridge;
            if (status !== 'bridge' || typeof bridge?.readHuntGuide !== 'function') {
                cancelPendingHunt();
                return false;
            }
            pendingGuideCheck = guide;
            const metric = guide.metric === OPTIMIZED_METRIC ? 'xp' : guide.metric;
            void Promise.resolve().then(() => bridge.readHuntGuide(metric)).catch(() => null).then((ranked) => {
                if (pendingGuideCheck === guide) pendingGuideCheck = null;
                if (disposed || pendingGuideHunt !== guide || pendingHuntSlug !== slug) return;
                const best = guide.metric === OPTIMIZED_METRIC
                    ? applyOptimizedRanking(ranked, tracker.lastOptimizedContext || null)
                    : ranked;
                const current = merger.getState();
                if (activeBridge !== bridge || !best || best.slug !== slug || best.unsafe ||
                    String(best.pokemonId) !== String(current?.activeId) ||
                    (ranked?.extensionOptions?.signature || '') !== guide.signature) {
                    cancelPendingHunt();
                    void checkHuntGuide();
                    return;
                }
                flushPendingHunt(guide);
            });
            return false;
        }
        if (guide && !myTurn && config.farmObjective === 'topcatch') {
            return paced('topcatch', () => flushHuntTurn(validatedGuide)) === 'sent';
        }
        const huntLabel = catalog.huntNames?.[slug] || slug;
        pendingHuntSlug = null;
        pendingGuideHunt = null;
        if (sendFrame({ t: 'hunt.select', slug })) {
            tracker.manualCenter = false;
            huntSent = { slug, at: nowFn() };
            if (!guide) manualHuntRequest = { slug, expiresAt: nowFn() + 12_000 };
            if (guide && humanPace.enabled && isRoutineAutoHunt(guide)) {
                nextRoutineHuntSwapAt = nowFn() + humanPace.routineHuntSwapGap();
            }
            if (guide && guide.source !== 'objective' && config.huntGuideMode === 'auto' && huntGuideStatus?.slug === slug) {
                huntGuideSwapAt = nowFn();
                huntGuideTarget = slug;
                if (config.targetHuntSlug && config.targetHuntSlug !== slug) {
                    config = normalizeConfigPatch(config, { targetHuntSlug: slug });
                    saveConfigQuietly();
                }
            }
            pushLog('ok', `Troca de hunt enviada: ${huntLabel}`);
            return true;
        }
        // Nível abaixo do exigido não se resolve esperando: a troca é descartada.
        if (Number(state?.level) < Number(catalog.huntsBySlug?.[slug]?.nivel)) return false;
        pendingHuntSlug = slug;
        pendingGuideHunt = guide;
        // O pedido foi segurado por instantes: tenta de novo mesmo sem mensagem nova do jogo.
        huntFlushTimer = setTimeout(() => {
            huntFlushTimer = null;
            flushPendingHunt();
        }, 5_000);
        huntFlushTimer.unref?.();
        return false;
    };

    const schedulePendingHuntFlush = (defer = false) => {
        clearHuntFlushTimer();
        if (disposed || !pendingHuntSlug) return;
        const stNow = merger.getState();
        const lockWaitMs = huntWaitMs(stNow);
        const tcWaitMs = topCatchSwapWaitMs(pendingGuideHunt);
        const readyWaitMs = autoHuntReadyWaitMs(pendingGuideHunt);
        const routineWaitMs = routineHuntCooldownWaitMs(pendingGuideHunt);
        const waitMs = Math.max(lockWaitMs, tcWaitMs, readyWaitMs, routineWaitMs);
        const fieldBusy = hasFieldCatchPriority(stNow, { nextSlug: pendingHuntSlug, auto: Boolean(pendingGuideHunt) });
        const activityBusy = Boolean(defer) || isInTimedActivity(stNow);
        if (waitMs <= 0 && !fieldBusy && !activityBusy) {
            flushPendingHunt();
            return;
        }
        const alreadyHumanized = readyWaitMs >= waitMs || routineWaitMs >= waitMs;
        const delayMs = waitMs > 0
            ? Math.min(waitMs + (alreadyHumanized ? 40 : (80 + (pendingGuideHunt ? humanPace.autoHuntHesitation() : 0))), 15_000)
            : (pendingGuideHunt ? humanPace.huntRetryDelay(1300) : 1300);
        huntFlushTimer = setTimeout(() => {
            huntFlushTimer = null;
            flushPendingHunt();
        }, delayMs);
        huntFlushTimer.unref?.();
    };

    const cancelPendingHunt = () => {
        const had = Boolean(pendingHuntSlug);
        pendingHuntSlug = null;
        pendingGuideHunt = null;
        pendingGuideCheck = null;
        clearHuntFlushTimer();
        if (had) pushLog('info', 'Troca de hunt agendada cancelada.');
        return had;
    };

    const goCenter = () => {
        if (refuseForGameAutomations()) return false;
        const isOnline = status === 'connected' || status === 'bridge';
        if (!isOnline) {
            pushLog('warn', 'Centro Médico requer a conta conectada.');
            return false;
        }
        const state = merger.getState();
        if (state?.torre) {
            pushLog('warn', 'Torre Eterna ativa: use Sair da Torre antes de ir ao Centro.');
            return false;
        }
        if (state?.noCentro) {
            tracker.centerAssumed = false;
            tracker.manualCenter = true;
            tracker.pendingTimedEntryUntil = 0;
            cancelPendingHunt();
            if (sendFrame({ t: 'centro.curar' })) {
                pushLog('ok', 'Equipe curada no Centro Médico.');
                return true;
            }
            return false;
        }
        const combatMs = getCombatLockMs(state);
        if (combatMs > 0) {
            pushLog('warn', `Em combate: aguarde ${(combatMs / 1000).toFixed(1)}s para ir ao Centro Médico.`);
            return false;
        }
        if (hasFieldCatchPriority(state)) {
            pushLog('warn', 'Aguardando captura de caído/Shiny antes de ir ao Centro Médico.');
            return false;
        }
        if (sendFrame({ t: 'centro.ir' })) {
            tracker.centerAssumed = false;
            tracker.manualCenter = true;
            tracker.pendingTimedEntryUntil = 0;
            cancelPendingHunt();
            pushLog('ok', 'Indo para o Centro Médico.');
            return true;
        }
        return false;
    };

    /** Depois de uma queda, a volta automática só sai com poção ou Revive na mochila, como no jogo. */
    const waitForCure = (state) => {
        if (!state?.items || typeof state.items !== 'object') return; // mochila ainda não informada
        tracker.returnNeedsCure = true;
        if (tracker.cureWarned || huntReturnBlock(state, tracker, null, getSyncedNowMs()) !== 'itens') return;
        tracker.cureWarned = true;
        pushLog('warn', 'O time caiu e a mochila está sem poção e sem Revive: a conta fica no Centro até ter cura. Compre poção ou Revive, confira a Reposição e a reserva de gold, ou escolha uma hunt.');
    };

    const setHunt = (slug) => {
        const cleanSlug = typeof slug === 'string' && slug.trim() ? slug.trim() : null;
        if (!cleanSlug || refuseForGameAutomations()) return false;
        const huntLabel = catalog.huntNames?.[cleanSlug] || cleanSlug;
        const isOnline = status === 'connected' || status === 'bridge';
        pauseAutoBoss(tracker, getSyncedNowMs());
        tracker.huntTooStrong = null; // escolher a hunt na mão recomeça a conta, como no Mapa do jogo
        nextRoutineHuntSwapAt = -Infinity;
        if (isOnline) {
            const state = merger.getState();
            if (state?.torre) {
                pushLog('warn', 'Torre Eterna ativa: saia da Torre antes de trocar de hunt.');
                return false;
            }
            if (state?.mistico || state?.boss?.arena) {
                pushLog('warn', 'Conta dentro da arena: saia dela antes de trocar de hunt.');
                return false;
            }
            const waitMs = Math.max(getCombatLockMs(state), getHuntSwapLockMs());
            if (waitMs > 0) {
                pendingHuntSlug = cleanSlug;
                pendingGuideHunt = null;
                tracker.manualCenter = false;
                schedulePendingHuntFlush();
                pushLog('info', `Troca para ${huntLabel} agendada (aguardando ${(waitMs / 1000).toFixed(1)}s fora de combate).`);
                return true;
            }
            if (sendFrame({ t: 'hunt.select', slug: cleanSlug })) {
                cancelPendingHunt();
                tracker.manualCenter = false;
                manualHuntRequest = { slug: cleanSlug, expiresAt: nowFn() + 12_000 };
                pushLog('ok', `Troca de hunt enviada: ${huntLabel}`);
                return true;
            }
            return false;
        }
        config = normalizeConfigPatch(config, { targetHuntSlug: cleanSlug });
        persistConfig(configPath, config);
        pushLog('info', `Hunt escolhida para esta conta: ${huntLabel}`);
        return true;
    };

    const updateConfig = (rawPatch = {}) => {
        let patch = rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch) ? rawPatch : {};
        if (patch.sniperRuleEdit) {
            const edit = patch.sniperRuleEdit;
            const rules = config.sniperRules || [];
            if (!rules.some((rule) => rule.id === edit.id)) throw new Error('A regra do Sniper não está mais disponível.');
            patch = {
                ...patch,
                sniperRules: rules.map((rule) => rule.id === edit.id
                    ? { ...rule, ...edit, boughtQty: rule.boughtQty, enabled: edit.enabled ?? rule.enabled }
                    : rule),
            };
        } else if (patch.sniperRuleAdd) {
            const rules = config.sniperRules || [];
            if (rules.length >= 40) throw new Error('O Sniper aceita até 40 regras por conta.');
            patch = { ...patch, sniperRules: [...rules, { ...patch.sniperRuleAdd, boughtQty: 0 }] };
        } else if (patch.sniperRuleRemove) {
            patch = { ...patch, sniperRules: (config.sniperRules || []).filter((rule) => rule.id !== patch.sniperRuleRemove) };
        }
        const prevGuideMode = config.huntGuideMode;
        const prevGuideMetric = config.huntGuideMetric;
        const prevGuideSource = config.huntGuideSource;
        const prevOptHistory = config.huntOptUseHistory;
        const prevOptBestiary = config.huntOptUseBestiary;
        const prevOptCollection = config.huntOptUseCollection;
        const prevFarmObjective = config.farmObjective;
        const prevFarmObjectiveFocus = config.farmObjectiveFocus;
        const prevEasyStage = config.topCatchPreferEasyStage;
        const prevEcoMode = config.economyMode;
        const prevPingOnly = config.economyPingOnly;
        const prevCaidosEnabled = config.caidosEnabled;
        const prevLiveEnabled = config.liveEnabled;
        const prevBrowserProfile = config.browserProfile;
        const prevPotionsKey = JSON.stringify(config.preferredPotionIds || []);
        const prevPvpQueue = Boolean(config.pvpQueue);
        const prevPvpAutoTeam = Boolean(config.pvpAutoTeam);
        const prevPvpKeepAlive = Boolean(config.pvpKeepAlive);
        const prevPvpMonitorLevel = config.pvpMonitorLevel;
        const prevSniperEnabled = Boolean(config.sniperEnabled);
        const prevSniperInterval = Number(config.sniperIntervalSec || 30);
        const prevTrainerEnabled = Boolean(config.trainerEnabled);
        const prevGameAutomations = config.useGameAutomations === true;
        const prevConfig = config;
        const nextConfig = normalizeConfigPatch(config, patch);
        persistConfig(configPath, nextConfig);
        config = nextConfig;
        boughtCountUnsaved = false;
        const gameAutomationsChanged = prevGameAutomations !== config.useGameAutomations;
        // Ligar de novo no Hub, ou escolher outras poções aqui, devolve ao Nexo o que tinha sido mudado no jogo.
        restoreRuntimeTracker(merger.getState()); // sem conexão, o que está gravado ainda não foi lido
        for (const { id, keep } of HEAL_ITEMS) {
            if ((config[keep] && !prevConfig[keep]) || (config.ensureNativeAutoHeal && !prevConfig.ensureNativeAutoHeal)) resumeHealItem(tracker, id);
        }
        if (['preferredPotionIds', 'potionOptimize', 'restockPotionId'].some((key) => JSON.stringify(config[key]) !== JSON.stringify(prevConfig[key]))) {
            resumeHealItem(tracker, POTION_ORDER.id);
        }
        saveRuntimeTracker();
        dropWaitingActions(); // o próximo ciclo decide de novo com as opções novas
        if (gameAutomationsChanged && config.useGameAutomations) {
            enterGameAutomations();
            pushLog('info', status === 'bridge' || status === 'connecting'
                ? 'Automações do jogo em uso: o Nexo parou de mandar comandos nesta conta. Ligue as que quiser em Automações, na tela do jogo.'
                : 'Automações do jogo em uso: o Nexo parou de mandar comandos e fechou a conexão. Abra o jogo desta conta para elas funcionarem.');
        }
        if (prevSniperEnabled !== Boolean(config.sniperEnabled) || prevSniperInterval !== Number(config.sniperIntervalSec || 30) || patch.sniperRules !== undefined) {
            if (config.sniperEnabled && !config.useGameAutomations && (status === 'connected' || status === 'bridge')) {
                scheduleSniperTimer();
            } else if (!config.sniperEnabled) {
                clearSniperTimers({ onlySniper: true });
                pumpMarketQueue();
            }
        }
        if (config.trainerEnabled && (status === 'connected' || status === 'bridge') &&
            (!prevTrainerEnabled || patch.trainerQueue !== undefined || patch.trainerMode !== undefined || patch.trainerStepLevels !== undefined ||
                patch.trainerUseTeamSlots !== undefined || patch.trainerTeamPullCollection !== undefined ||
                patch.trainerUseExpShare !== undefined || patch.trainerUseHouses !== undefined ||
                patch.trainerTeamTargetLevel !== undefined || patch.trainerAutoEvolve !== undefined ||
                patch.trainerAutoCollection !== undefined || patch.trainerAutoTarget !== undefined || patch.trainerAutoMinNota !== undefined ||
                patch.trainerAutoRules !== undefined || patch.trainerAutoSkip !== undefined)) {
            const stNow = merger.getState();
            if (stNow) runTickForState(stNow);
        }
        if (!config.trainerEnabled || !config.trainerUseTeamSlots || config.economyPingOnly) {
            trainerTracker.trainerTeamSwapPending = null;
            tracker.trainerTeamSwapPending = null;
            clearTrainerCenterReturnTimer();
        }
        if (prevPvpQueue !== Boolean(config.pvpQueue)) {
            const wasInQueue = Boolean(tracker.pvp?.na);
            tracker.pvp = keepPvpBasics(tracker.pvp);
            if (config.pvpQueue) pushLog('info', 'Fila de PvP ligada: a conta entra na fila e volta depois de cada partida.');
            else {
                if (wasInQueue) sendActions([{ t: 'pvp.fila.sair' }]);
                pushLog('info', 'Fila de PvP desligada.');
            }
        }
        if (prevPvpKeepAlive !== Boolean(config.pvpKeepAlive)) {
            if (config.pvpKeepAlive) pushLog('info', 'PvP: partida antes das 24h ligada.');
            else {
                if (tracker.pvp?.keepAliveIn && tracker.pvp.na && !config.pvpQueue) sendActions([{ t: 'pvp.fila.sair' }]);
                if (tracker.pvp) tracker.pvp.keepAliveIn = false;
                pushLog('info', 'PvP: partida antes das 24h desligada.');
            }
        }
        if (prevPvpAutoTeam !== Boolean(config.pvpAutoTeam)) {
            if (config.pvpAutoTeam) {
                pushLog('info', 'PvP: atualização automática de time ligada.');
                if (status === 'connected' || status === 'bridge') {
                    const stNow = merger.getState();
                    if (stNow) runTickForState(stNow);
                }
            } else {
                pushLog('info', 'PvP: atualização automática de time desligada.');
            }
        }
        if (tracker.pvp?.halted && (config.pvpMonitor === false || prevPvpMonitorLevel !== config.pvpMonitorLevel)) {
            // Desligar o monitor (ou mudar a sensibilidade) libera a fila parada; se o novo nível ainda
            // achar o histórico perigoso, a próxima partida para de novo.
            tracker.pvp.halted = null;
            pushLog('info', 'Monitor de PvP: fila liberada de novo.');
        }
        if (JSON.stringify(config.preferredPotionIds || []) !== prevPotionsKey) {
            tracker.lastAutoSetAt = 0;
        }
        const guideChanged = prevGuideMode !== config.huntGuideMode
            || prevGuideMetric !== config.huntGuideMetric
            || prevGuideSource !== config.huntGuideSource
            || prevOptHistory !== config.huntOptUseHistory
            || prevOptBestiary !== config.huntOptUseBestiary
            || prevOptCollection !== config.huntOptUseCollection;
        const objectiveChanged = prevFarmObjective !== config.farmObjective || prevFarmObjectiveFocus !== config.farmObjectiveFocus;
        const easyStageChanged = prevEasyStage !== config.topCatchPreferEasyStage;
        if (pendingGuideHunt && (!canSendAutomaticHunt(pendingGuideHunt)
            || (pendingGuideHunt.source === 'objective' ? objectiveChanged || easyStageChanged : guideChanged))) {
            cancelPendingHunt();
        }
        if (guideChanged || objectiveChanged || (easyStageChanged && config.farmObjective === 'topcatch')) {
            nextRoutineHuntSwapAt = -Infinity;
            if (guideChanged) {
                clearHuntGuideConfirmTimer();
                huntGuideStatus = null;
                huntGuideRanking = null;
                huntGuideTarget = null;
                huntGuideSwapAt = null;
            }
            if ((guideChanged && config.huntGuideMode === 'auto') || (objectiveChanged && config.farmObjective !== 'off')) {
                tracker.manualCenter = false;
            }
            // Desligar o /hunt e a coleção tem que valer na hora: sem isto uma troca agendada por
            // coleção (Pokédex/Top Catch) continuava disparando mesmo com tudo desligado.
            if (config.huntGuideMode !== 'auto' && config.farmObjective === 'off') {
                huntGuideTarget = null;
                if (config.huntGuideMode === 'off') {
                    huntGuideRanking = null;
                    huntGuideStatus = null;
                    const curState = merger.getState();
                    if (config.targetHuntSlug && curState?.huntSlug && !curState?.noCentro && config.targetHuntSlug !== curState.huntSlug) {
                        config = normalizeConfigPatch(config, { targetHuntSlug: curState.huntSlug });
                        saveConfigQuietly();
                    }
                }
            }
            if (objectiveChanged) {
                objectiveTargetSlug = null;
                objectiveRotateFromSlug = null;
                objectiveLastDecision = null;
                objectiveLastLogKey = '';
                if (prevFarmObjectiveFocus !== config.farmObjectiveFocus) {
                    huntGuideRanking = null;
                }
            }
            const isOnlineNow = status === 'bridge' || status === 'connected';
            const needGuideNow = config.huntGuideMode !== 'off' || config.farmObjective !== 'off';
            if (needGuideNow && isOnlineNow) {
                ensureHuntGuideTimer();
                if (config.farmObjective === 'topcatch') {
                    requestTopCatchSync({ force: true, includeRanking: true });
                }
                void checkHuntGuide();
                if (config.farmObjective === 'pokedex' || config.farmObjective === 'topcatch' || config.farmObjective === 'bestiary' || config.farmObjective === 'team-pvp') {
                    const waitingInitialRank = Boolean(
                        huntGuideRequest &&
                        config.farmObjectiveFocus !== 'fast' &&
                        huntGuideRanking?.metric !== config.farmObjectiveFocus
                    );
                    evaluateFarmObjective({ triggerSwap: !waitingInitialRank });
                }
            } else if (!needGuideNow) {
                clearHuntGuideTimer();
            }
        }
        if (config.browserProfile !== prevBrowserProfile) {
            if (loginAbortCtrl) {
                try { loginAbortCtrl.abort(); } catch { /* ignore */ }
            }
            session = null;
            lastError = null;
            const activeExistingProfile = getExistingProfile();
            pushLog(
                'info',
                activeExistingProfile
                    ? `Perfil do navegador definido para ${activeExistingProfile.name}. Clique em "Usar sessão do Chrome" ou "Logar PokeIdle".`
                    : 'Perfil do navegador definido para o perfil isolado desta conta.'
            );
        }

        const state = merger.getState();
        const isLiveOnline = Boolean(
            (ws && ws.readyState === 1) ||
            (connectionMode === 'browser-bridge' && activeBridge && activeBridge.isReady())
        );
        const ecoChanged = config.economyMode !== prevEcoMode ||
            config.economyPingOnly !== prevPingOnly ||
            config.caidosEnabled !== prevCaidosEnabled;
        if (connectionMode !== 'browser-bridge' && ws && ws.readyState === 1 && ecoChanged) {
            const nextEco = resolveEconomyFlag(state);
            if (nextEco !== economyActive || config.economyMode !== prevEcoMode || config.economyPingOnly !== prevPingOnly) {
                economyActive = nextEco;
                if (!economyActive) {
                    campoFeedDegraded = false;
                    battleKillsWithoutCampo = 0;
                }
                sendFrame({ t: 'cliente.economia', ativo: economyActive });
                pushLog(
                    'info',
                    config.economyPingOnly
                        ? 'Modo Economia (So Ping): ON (apenas keepalive).'
                        : `Modo economia atualizado no servidor: ${economyActive ? 'ON' : 'OFF'}`
                );
            }
        }
        if (config.economyPingOnly && !prevPingOnly) {
            pushLog('warn', 'Modo Somente Ping ligado: captura, reposição, Passe, Prey e troca de hunt ficam pausados.');
        } else if (config.economyMode === 'on' && prevEcoMode !== 'on' && !config.economyPingOnly) {
            pushLog('warn', 'Economia do servidor ligada: a captura pode perder alguns Pokémon caídos.');
        }
        if (config.caidosEnabled === false && prevCaidosEnabled !== false) {
            pushLog('warn', 'Captura automática desligada: o bot não joga Pokébolas, nem em Shiny.');
        }
        if (config.liveEnabled !== prevLiveEnabled) {
            if (config.liveEnabled) {
                liveBridge.setPaused(false);
                liveBridge.startTimer();
                liveBridge.runOnce({ force: false });
            } else {
                liveBridge.stopTimer();
            }
        }
        if (gameAutomationsChanged && !config.useGameAutomations) {
            activeBridge?.setGameAutomations?.(false);
            if (isLiveOnline) scheduleSniperTimer();
            pushLog('info', isLiveOnline
                ? 'Automações do Nexo de volta nesta conta.'
                : 'Automações do Nexo de volta nesta conta. Clique em Iniciar ou abra o jogo.');
        }
        if (state && isLiveOnline) {
            runTickForState(state);
        }
        pushLog('info', 'Configurações salvas.');
        return { ...config };
    };

    /** Marca o que a pessoa pediu, para o recuo automático não segurar o clique dela. */
    const asPerson = (run) => (...args) => {
        const before = personActing;
        personActing = true;
        try { return run(...args); } finally { personActing = before; }
    };
    const triggerAction = asPerson((name, payload = {}) => {
        if (name === 'game-auto-set') return switchGameAutomation(payload);
        if (name === 'game-auto-apply') return gameSwitch.apply(payload?.changes, payload?.confirm, asPerson(switchGameAutomation));
        if (!LOCAL_ONLY_ACTIONS.has(name) && refuseForGameAutomations()) return false;
        if (name === 'auction-list') return auction.list(payload);
        if (name === 'auction-arm') return auction.arm(payload);
        if (name === 'auction-stop') {
            auction.stop('Lances automáticos desligados para este lote.');
            return true;
        }
        const state = merger.getState();
        const isOnline = Boolean(
            (ws && ws.readyState === 1) ||
            (connectionMode === 'browser-bridge' && activeBridge && activeBridge.isReady())
        );
        if (name === 'resume-pvp') {
            if (!isOnline || !config.pvpQueue || !tracker.pvp?.halted) return false;
            tracker.pvp = keepPvpBasics(tracker.pvp);
            const sent = sendActions(evaluatePvpQueue(tracker.pvp, config, nowFn(), { humanPace }));
            pushLog('info', 'Monitor de PvP: sessão de avaliação reiniciada.');
            return sent > 0;
        }
        if (name === 'restock') {
            if (!state || !isOnline) {
                pushLog('warn', 'Para repor itens, a conta precisa estar conectada.');
                return false;
            }
            tracker.lastRestockAt = 0;
            const actions = runTickForState(state, { ignorePingOnly: true, forceRestock: true });
            const bought = actions.filter((a) => a?.t === 'shop.buy');
            if (bought.length === 0) {
                const report = tracker.lastRestockReport;
                if (report?.blockedByGold) {
                    const goldFmt = formatIntBR(report.currentGold);
                    const reserveFmt = formatIntBR(report.reserveGold);
                    pushLog(
                        'warn',
                        `Sem gold para repor itens (${goldFmt} / reserva ${reserveFmt}). Reduza "Reserva mínima gold" em Automação.`
                    );
                } else if ([...inventoryRequests.values()].some((request) => request.type === 'shop.buy')) {
                    pushLog('info', 'Reposição: esperando o jogo confirmar as compras.');
                } else {
                    pushLog('info', 'Reposição: o estoque já está no alvo.');
                }
            }
            return true;
        }
        if (name === 'pass') {
            if (sendFrame({ t: 'passe.resgatar' })) {
                pushLog('reward', 'Passe Diário: resgate pedido.');
                return true;
            }
            pushLog('warn', 'Para resgatar o Passe, a conta precisa estar conectada.');
            return false;
        }
        if (name === 'prey') {
            if (!state || !isOnline) {
                pushLog('warn', 'Para usar a Prey, a conta precisa estar conectada.');
                return false;
            }
            tracker.lastPreyActionAt = 0;
            runTickForState(state, { ignorePingOnly: true, forcePrey: true });
            return true;
        }
        if (name === 'heal') {
            if (sendFrame({ t: 'centro.curar' })) {
                pushLog('info', 'Comando de cura no Centro enviado.');
                return true;
            }
            pushLog('warn', 'Para curar no Centro, a conta precisa estar conectada.');
            return false;
        }
        if (name === 'go-center') {
            return goCenter();
        }
        if (name === 'cancel-pending-hunt') {
            return cancelPendingHunt();
        }
        if (name === 'reload-session') {
            try {
                const activeExistingProfile = getExistingProfile();
                if (loginInProgress) {
                    loginAbortCtrl?.abort();
                }
                const current = readCurrentProfileGameSession();
                if (current) {
                    pause();
                    adoptGameSession(current);
                    pushLog(
                        'ok',
                        activeExistingProfile
                            ? `Sessão de ${current.nick} importada do perfil ${activeExistingProfile.name}. Feche a aba do jogo e clique em Iniciar.`
                            : `Sessão de ${current.nick} importada do perfil desta conta. Feche a aba do jogo e clique em Iniciar.`
                    );
                    return true;
                }
                if (activeExistingProfile) {
                    throw new Error(`Nenhuma sessão válida no perfil ${activeExistingProfile.name}. Entre no Pokeidle nesse perfil e tente novamente.`);
                }
                loadSession(true);
                pushLog('ok', `Sessão recarregada: ${session.nick}.`);
                return true;
            } catch (err) {
                lastError = err?.message || 'Não foi possível recarregar a sessão.';
                pushLog('error', lastError);
                return false;
            }
        }
        if (name === 'cancel-login') {
            if (!loginInProgress || !loginAbortCtrl) return false;
            try { loginAbortCtrl.abort(); } catch { /* ignore */ }
            pushLog('info', `Login (${loginInProgress}) cancelado.`);
            return true;
        }
        if (name === 'run-lives') {
            liveBridge.runOnce({ force: true });
            return true;
        }
        if (name === 'refresh-lives') {
            void liveBridge.refreshBalances();
            return true;
        }
        if (name === 'reset-stats') {
            const isOnlineNow = status === 'connected' || status === 'bridge';
            flushHuntSample(nowFn(), null, { clear: true });
            stats = createFreshStats(isOnlineNow ? nowFn() : null);
            dropCounts.clear();
            recentDrops.length = 0;
            recentRareDrops.length = 0;
            seenShinySlots.clear();
            pendingShinies.clear();
            sessionCapturedRolls.length = 0;
            sessionCapturedRollsSeq++;
            planCache.clear();
            derivedMemo.clear();
            advisorCache = { at: 0, key: '', value: null };
            sessionHighlights.collection = 0;
            sessionHighlights.topCatch = 0;
            sessionHighlights.bestiaryTiers = 0;
            ownShinies.length = 0;
            missedShinies.length = 0;
            recentCatches.length = 0;
            recentCollectionCatches.length = 0;
            recentCapturedById.clear();
            sniperRecentHits.length = 0;
            if (payload?.clearEvents !== false) {
                logs.length = 0;
            } else {
                pushLog('info', 'Estatísticas e drops da sessão zerados.');
            }
            return true;
        }
        if (name === 'refresh-vote') {
            void refreshVoteStatus({ force: true });
            return true;
        }
        if (name === 'refresh-topcatch') {
            const sent = requestTopCatchSync({ force: true, includeRanking: true });
            if (config.farmObjective !== 'off') void checkHuntGuide();
            return sent;
        }
        if (name === 'native-heal-resume') {
            const id = String(payload?.id ?? '');
            const st = merger.getState();
            restoreRuntimeTracker(st);
            if (!isHealId(id) || !resumeHealItem(tracker, id)) return false;
            saveRuntimeTracker();
            if (st) runTickForState(st);
            return true;
        }
        if (name === 'sniper-rule-release') {
            return releaseSniperRule(String(payload?.ruleId ?? ''));
        }
        if (name === 'sniper-scan-now') {
            return requestSniperSummary({ force: true });
        }
        if (name === 'trainer-step-now') {
            const st = merger.getState();
            if (!st) return false;
            runTickForState(st);
            return true;
        }
        if (name === 'outland-tier') {
            const tier = Number(payload?.tier);
            if (!Number.isFinite(tier) || tier <= 0) return false;
            return sendFrame({ t: 'outland.tier', tier });
        }
        if (name === 'prey-regions') {
            const regioes = Array.isArray(payload?.regioes) ? payload.regioes.filter(Boolean) : [];
            if (regioes.length < 2) {
                pushLog('warn', 'Prey: selecione pelo menos 2 regiões.');
                return false;
            }
            return sendFrame({ t: 'prey.regioes', cartela: Math.max(0, Math.min(1, Number(payload?.cartela ?? 0) || 0)), regioes });
        }
        if (name === 'craft-shiny-egg') {
            return sendFrame({ t: 'ovoShiny.fabricar' });
        }
        if (name === 'claim-all') {
            if (!isOnline) return false;
            const syncedNow = getSyncedNowMs();
            const passCanClaim = Boolean(state?.passe && computePassStatus(state.passe, Number(state.level || 0), syncedNow).canClaim);
            let sentAny = false;
            if (passCanClaim && sendFrame({ t: 'passe.resgatar' })) sentAny = true;
            if (sendFrame({ t: 'afiliado.recolher' })) sentAny = true;
            // Resgate automático ainda na fila não gastou os pontos: este sai no lugar dele.
            const sacrificeBlock = sacrificeRedeemBlock(state, config, isActionWaiting('sacrificio.resgatar') ? {} : tracker, syncedNow);
            if (sacrificeBlock === null && sendFrame({ t: 'sacrificio.resgatar' })) {
                tracker.lastSacrificeRedeemAt = syncedNow;
                sentAny = true;
            }
            if (sentAny) pushLog('reward', 'Resgate em lote enviado (Passe / Afiliado / Sacrifício).');
            if (sacrificeBlock === 'pontos' && Number(state?.automation?.sacrificio?.pts || 0) >= 50) {
                pushLog('info', 'Resgate em lote sem Sacrifício: os pontos ainda não chegaram ao mínimo configurado.');
            } else if (sacrificeBlock === 'boost') {
                pushLog('info', 'Resgate em lote sem Sacrifício: já há um boost ativo ou um resgate recente.');
            }
            return sentAny;
        }
        if (name === 'sacrifice-run') {
            if (!isOnline || !state) return false;
            if (!refreshDispositionPvpTeam()) {
                pushLog('warn', 'Aguardando a escalação salva do PvP. Tente novamente após a sincronização.');
                return false;
            }
        }
        if (name === 'sacrifice-run') {
            const pokes = Array.isArray(state.pokemons) ? state.pokemons : [];
            const pkById = new Map(pokes.filter((p) => p && p.id != null).map((p) => [String(p.id), p]));
            const busy = advisorBusyIds(state);
            const travados = new Set((Array.isArray(state.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(String));
            const isEligible = (pk) => Boolean(
                pk &&
                pk.id != null &&
                pk.slot == null &&
                !pk.anunciado &&
                !pk.ehTeste &&
                !pk.starter &&
                !busy.has(String(pk.id)) &&
                !travados.has(String(pk.id)) &&
                !isProtectedSpecial(pk)
            );
            let pokemonIds = [];
            const useSelectedPokemon = Array.isArray(payload?.pokemonIds);
            if (useSelectedPokemon) {
                for (const rawId of payload.pokemonIds) {
                    const pk = pkById.get(String(rawId));
                    if (isEligible(pk)) pokemonIds.push(pk.id);
                }
            } else {
                if (!advisorSpecies) {
                    pushLog('warn', 'Sacrifício rápido aguarda o catálogo para verificar a nota e o potencial dos Pokémon.');
                    return false;
                }
                const eligibleDepot = pokes.filter((pk) => {
                    if (!isEligible(pk)) return false;
                    const species = advisorSpecies.byId.get(Number(pk.speciesId));
                    return species && (!species.evolvesToId || Number.isFinite(planOf(pk)?.best?.nota));
                });
                if (eligibleDepot.length > 0) {
                    ensureMarketBase();
                    const advised = advisePokemons({
                        pokemons: eligibleDepot,
                        locationOf: (pk) => getPokemonLocation(pk, state),
                        species: advisorSpecies,
                        salesBySpecies: marketBase.salesBySpecies(),
                        sacrifice: state.automation?.sacrificio || {},
                        busyIds: busy,
                        nowMs: getSyncedNowMs(),
                        planOf,
                        stonePriceOf,
                        keepNota: MERCADO_POKEMON_MIN.nota,
                        keepFinalMult: config.dropKeepFinalMult,
                        netOf: advisorNetOf(),
                    });
                    pokemonIds = advised
                        .filter((r) => r.action === 'sacrificar' && !r.protectedSpecial)
                        .map((r) => r.id);
                }
            }
            pokemonIds = [...new Set(pokemonIds)].slice(0, 50);
            if (pokemonIds.length === 0) {
                pushLog('warn', useSelectedPokemon
                    ? 'Sacrifício: nenhum dos Pokémon selecionados atende aos critérios.'
                    : 'Sacrifício rápido: nenhum Pokémon do Depósito atende aos critérios sem abrir mão da nota de mercado.');
                return false;
            }
            if (sendPokemonDisposition({ t: 'sacrificio.sacrificar', pokemonIds }, state)) {
                pushLog('info', `Sacrifício enviado com ${pokemonIds.length} Pokémon do Depósito.`);
                return true;
            }
            return false;
        }
        if (name === 'sacrifice-bone') {
            return sendFrame({ t: 'sacrificio.osso', qtd: Math.max(1, Math.floor(Number(payload?.qtd) || 1)) });
        }
        if (name === 'auto-colecao') {
            const regra = sanitizeAutoCollectionRule(payload?.regra);
            if (!regra) return false;
            return sendFrame({ t: 'shop.autoColecao', regra });
        }
        if (name === 'auto-venda-depot') {
            return sendFrame({ t: 'shop.autoVendaDepot', ativo: Boolean(payload?.ativo) });
        }
        if (name === 'craft-shiny-stone') {
            return sendFrame({ t: 'shinyStone.fabricar', tipo: String(payload?.tipo || '') });
        }
        if (name === 'craft-mega') {
            const dex = Number(payload?.dex);
            if (!Number.isFinite(dex) || dex <= 0) return false;
            return sendFrame({
                t: 'mega.fabricar',
                dex,
                shiny: Boolean(payload?.shiny),
                ...(payload?.segunda ? { segunda: true } : {}),
            });
        }
        if (name === 'open-box') {
            return sendFrame({ t: 'caixa.abrir', id: payload?.id });
        }
        if (name === 'raid-enroll') {
            return sendFrame({ t: 'raid.inscrever' });
        }
        if (name === 'showdown-enroll') {
            return sendFrame({ t: 'showdown.inscrever', id: payload?.id ?? state?.showdown?.abertoId });
        }
        if (name === 'camp-enroll') {
            return sendFrame({ t: 'campeonato.inscrever', id: payload?.id });
        }
        if (name === 'boss-enter') {
            return sendFrame({ t: 'boss.entrar', key: payload?.key });
        }
        if (name === 'boss-auto') {
            return sendFrame({ t: 'boss.auto', ativo: Boolean(payload?.ativo), key: payload?.key });
        }
        if (name === 'boss-leave') {
            return sendFrame({ t: 'boss.sair' });
        }
        if (name === 'mistico-enter') {
            return sendFrame({ t: 'mistico.entrar' });
        }
        if (name === 'safari-enter') {
            const tickets = Math.max(1, Math.min(24, Math.floor(Number(payload?.tickets) || 6)));
            return sendFrame({ t: 'safari.entrar', tickets });
        }
        if (name === 'tower-info' || name === 'tower-ranking') {
            return requestTowerSync({ force: true, includeRanking: true });
        }
        if (name === 'tower-enter') {
            if (state?.torre) {
                pushLog('warn', 'Você já está dentro da Torre Eterna.');
                return false;
            }
            if (towerInfo && !towerInfo.ligada) {
                pushLog('warn', 'A Torre Eterna esta fechada no momento.');
                return false;
            }
            if (towerInfo?.usadaHoje && !towerInfo?.ativa) {
                pushLog('warn', 'A entrada de hoje na Torre Eterna já foi usada. Renova às 18h.');
                return false;
            }
            if (state?.boss?.arena || state?.mistico || state?.safari?.dentro || state?.casa?.dentro) {
                pushLog('warn', 'Torre Eterna: a conta está em outra atividade (boss, Safari, Casa ou Arena Mística). Peça a entrada quando ela terminar.');
                return false;
            }
            const tokensAvail = Math.max(0, Math.floor(Number(state?.items?.[TORRE_TOKEN_ID] ?? towerInfo?.tokens ?? 0)));
            const alvo = payload?.alvo === 'auto' || payload?.alvo == null
                ? suggestSafeTowerTarget(state, tokensAvail - raidTokenReserve(config, eventStatus.raid || state?.raid, getSyncedNowMs()))
                    ?? suggestSafeTowerTarget(state, tokensAvail)
                : Number(payload.alvo);
            if (!alvoTorreValido(alvo)) {
                pushLog('warn', 'Andar da Torre inválido.');
                return false;
            }
            const custo = custoDaTorre(alvo);
            if (custo == null || tokensAvail < custo) {
                pushLog('warn', `Boss Tokens insuficientes para Andar ${alvo} (precisa ${custo ?? '?'}, tem ${tokensAvail}).`);
                return false;
            }
            if (state?.noCentro === true) {
                if (sendFrame({ t: 'torre.entrar', alvo, auto: false })) {
                    pushLog('ok', `Torre Eterna: entrando rumo ao Andar ${alvo} (${custo} Boss Tokens).`);
                    return true;
                }
                return false;
            }
            const nowMs = getSyncedNowMs();
            tracker.towerPendingEntry = { target: alvo, manual: true, requestedAt: nowMs };
            if (getCombatLockMs(state) === 0 && !hasFieldCatchPriority(state)) {
                tracker.lastTowerCenterAt = nowMs;
                if (sendFrame({ t: 'centro.ir' })) {
                    pushLog('info', `Torre Eterna: indo ao Centro Pokémon para entrar no Andar ${alvo}...`);
                    return true;
                }
            }
            pushLog('info', `Torre Eterna: entrada no Andar ${alvo} agendada para assim que sair de combate.`);
            return true;
        }
        if (name === 'tower-leave') {
            const hadPending = Boolean(tracker.towerPendingEntry);
            tracker.towerPendingEntry = null;
            if (!state?.torre) {
                if (hadPending) pushLog('info', 'Entrada agendada na Torre Eterna cancelada.');
                return hadPending;
            }
            if (sendFrame({ t: 'torre.sair' })) {
                pushLog('warn', 'Torre Eterna: saindo da subida atual.');
                return true;
            }
            return false;
        }
        if (name === 'gym-info') {
            return sendFrame({ t: 'ginasio.info' });
        }
        if (name === 'gym-challenge') {
            tracker.arenaAt = nowFn();
            return sendFrame({ t: 'ginasio.desafiar', tipo: String(payload?.tipo || '').toUpperCase() });
        }
        if (name === 'bike-equip') {
            return sendFrame({ t: 'bicicleta.equipar', bicicletaId: payload?.bicicletaId ?? null });
        }
        if (name === 'bike-craft') {
            let ids = Array.isArray(payload?.bicicletaIds) ? payload.bicicletaIds : null;
            if (!ids && state) {
                const bikes = Array.isArray(state.bicicletas?.lista)
                    ? state.bicicletas.lista
                    : (Array.isArray(state.bicicletas) ? state.bicicletas : []);
                const equippedId = state.bicicletas?.equipadaId ?? state.bicicleta?.id ?? state.bicicletaId ?? null;
                const byRar = new Map();
                for (const b of bikes) {
                    if (!b || b.id == null || String(b.id) === String(equippedId) || b.anunciada) continue;
                    const rar = String(b.rar ?? b.raridade ?? b.rarity ?? 'comum').toLowerCase();
                    if (rar === 'lendaria' || rar === 'legendary') continue;
                    const arr = byRar.get(rar) || [];
                    arr.push(b.id);
                    byRar.set(rar, arr);
                }
                for (const arr of byRar.values()) {
                    if (arr.length >= 5) {
                        ids = arr.slice(0, 5);
                        break;
                    }
                }
            }
            if (!ids || ids.length < 5) {
                pushLog('warn', 'Bicicletas: faltam 5 exemplares livres da mesma raridade para craftar.');
                return false;
            }
            return sendFrame({ t: 'bicicleta.craftar', bicicletaIds: ids });
        }
        if (name === 'bike-fabricar') {
            return sendFrame({ t: 'bicicleta.fabricar' });
        }
        if (name === 'house-use') {
            return sendFrame({ t: 'casa.usar', casaId: Number(payload?.casaId), usar: true });
        }
        if (name === 'house-craft') {
            let ids = Array.isArray(payload?.casaIds) ? payload.casaIds : null;
            if (!ids && state) {
                const houses = Array.isArray(state.casa?.lista) ? state.casa.lista : [];
                const byRar = new Map();
                for (const h of houses) {
                    if (!h || h.id == null || h.anunciada || h.emUso) continue;
                    const rar = String(h.rar ?? h.raridade ?? h.rarity ?? 'comum').toLowerCase();
                    if (rar === 'lendaria' || rar === 'legendary') continue;
                    const arr = byRar.get(rar) || [];
                    arr.push(h.id);
                    byRar.set(rar, arr);
                }
                for (const arr of byRar.values()) {
                    if (arr.length >= 5) {
                        ids = arr.slice(0, 5);
                        break;
                    }
                }
            }
            if (!ids || ids.length < 5) {
                pushLog('warn', 'Casas: faltam 5 casas livres da mesma raridade para craftar.');
                return false;
            }
            return sendFrame({ t: 'casa.craftar', casaIds: ids });
        }
        if (name === 'house-fabricar') {
            return sendFrame({ t: 'casa.fabricar' });
        }
        if (name === 'team-active') {
            return sendFrame({ t: 'team.active', pokemonId: payload?.pokemonId });
        }
        if (name === 'evolve-pokemon') {
            if (pendingEvolution) {
                pushLog('warn', 'Evolução: aguardando a atualização da mochila e do Pokémon da evolução anterior.');
                return false;
            }
            return sendPokemonEvolution({ t: 'pokemon.evoluir', pokemonId: payload?.pokemonId, alvoId: Number(payload?.alvoId) });
        }
        if (name === 'refine-pokemon') {
            return sendFrame({ t: 'pokemon.refinar', pokemonId: payload?.pokemonId, stat: String(payload?.stat || '') });
        }
        if (name === 'zmove-toggle') {
            return sendFrame({ t: 'tm.categoria', pokemonId: payload?.pokemonId, fisico: Boolean(payload?.fisico) });
        }
        if (name === 'reduce-level') {
            return sendFrame({ t: 'pokemon.reduzirNivel', pokemonId: payload?.pokemonId, nivelAlvo: Number(payload?.nivelAlvo) });
        }
        if (name === 'pvp-save-formation') {
            return requestPvpTeam(payload?.pokemonIds, payload?.casas);
        }
        if (name === 'apply-pvp-team') {
            if (!isOnline || !state) return false;
            const plan = computeTeamBuilderPlan(state);
            const form = plan?.suggestedFormation;
            if (!form || !Array.isArray(form.pokemonIds) || form.pokemonIds.length === 0) {
                pushLog('warn', 'Montar Time PvP: nenhum Pokémon pronto para montar o time.');
                return false;
            }
            if (requestPvpTeam(form.pokemonIds, form.casas)) {
                pushLog('ok', `Formação PvP recomendada enviada (${form.pokemonIds.length} Pokémon).`);
                return true;
            }
            return false;
        }
        if (name === 'incubator-run') {
            if (!isOnline || !state) {
                pushLog('warn', 'Para usar a Chocadeira, a conta precisa estar conectada.');
                return false;
            }
            const inc = computeIncubatorStatus(state, getSyncedNowMs());
            const freeSlot = inc.slots.find((s) => !s.occupied);
            if (!freeSlot) {
                pushLog('warn', 'Chocadeira: nenhum slot livre no momento.');
                return false;
            }
            const bestEgg = (config.incubatorFirst && INCUBATOR_EGGS.find((e) => e.id === config.incubatorFirst && Number(inc.eggsInBag?.[e.id] || 0) > 0))
                || INCUBATOR_EGGS.find((e) => Number(inc.eggsInBag?.[e.id] || 0) > 0);
            if (!bestEgg) {
                pushLog('warn', 'Chocadeira: nenhum ovo na mochila.');
                return false;
            }
            if (sendFrame({ t: 'chocadeira.colocar', slot: freeSlot.slot, ovo: bestEgg.id })) {
                pushLog('reward', `Chocadeira: colocando ${bestEgg.nome} no slot ${freeSlot.slot + 1}.`);
                return true;
            }
            return false;
        }
        if (name === 'pokemon-mega') {
            return sendFrame({ t: 'pokemon.mega', pokemonId: payload?.pokemonId });
        }
        if (name === 'tm-apply') {
            return sendFrame({ t: 'tm.aplicar', pokemonId: payload?.pokemonId, itemId: Number(payload?.itemId) });
        }
        if (name === 'team-move') {
            return sendFrame({ t: 'team.move', pokemonId: payload?.pokemonId, slot: payload?.slot == null ? null : Number(payload.slot) });
        }
        if (name === 'raid-team-auto') {
            if (!isOnline || !state) return false;
            const best = selectBestRaidTeam(state.pokemons || [], advisorSpecies?.byId, 5, config.raidPinnedIds, raidBossFor(getSyncedNowMs()), poderNaRaid);
            if (!best.pokemonIds.length) {
                pushLog('warn', 'Raid: nenhum Pokémon disponível para escalar.');
                return false;
            }
            if (saveRaidTeam(best.pokemonIds)) {
                pushLog('ok', `Raid: time automático escalado (${best.pokemonIds.length} Pokémon).`);
                return true;
            }
            return false;
        }
        if (name === 'raid-team-save') {
            return saveRaidTeam(payload?.pokemonIds);
        }
        if (name === 'raid-refresh') {
            const a = sendFrame({ t: 'raid.info' });
            const b = sendFrame({ t: 'raid.fichas' });
            return Boolean(a || b);
        }
        if (name === 'treino-lutar') {
            const a = payload?.a ?? payload?.pokemonAId ?? payload?.pokemonIds?.[0];
            const b = payload?.b ?? payload?.pokemonBId ?? payload?.pokemonIds?.[1];
            return sendFrame({ t: 'treino.lutar', a, b });
        }
        if (name === 'market-edit') {
            return sendFrame({ t: 'market.editar', id: payload?.id, preco: Number(payload?.preco), moeda: payload?.moeda || 'gold' });
        }
        if (name === 'market-cancel') {
            return sendFrame({ t: 'market.cancelar', id: payload?.id });
        }
        if (name === 'market-cancel-batch') {
            const ids = Array.isArray(payload?.ids) ? payload.ids.slice(0, 50) : [];
            if (ids.length === 0) return false;
            clearTimeout(cancelBatchTimer);
            const step = () => {
                cancelBatchTimer = null;
                const sent = !disposed && sendFrame({ t: 'market.cancelar', id: ids.shift() });
                if (!sent || !ids.length) return sent;
                cancelBatchTimer = setTimeout(step, humanPace.marketCancelGap(options.marketCancelGapMs ?? MARKET_CANCEL_GAP_MS));
                cancelBatchTimer.unref?.();
                return true;
            };
            return step();
        }
        if (name === 'wiki-economy') {
            return sendFrame({ t: 'wiki.economia' });
        }
        if (name === 'bag-discard') {
            const id = Number(payload?.id ?? payload?.itemId);
            if (!Number.isFinite(id) || id <= 0) return false;
            return sendFrame({ t: 'bolsa.descartar', tipo: payload?.tipo || 'item', id, qtd: Math.max(1, Number(payload?.qtd) || 1) });
        }
        if (name === 'use-item') {
            return sendFrame({ t: 'item.use', itemId: Number(payload?.itemId) });
        }
        if (name === 'guild-boss-raid') {
            return sendFrame({ t: 'guild.bossRaid', pagina: Number(payload?.pagina || 1) });
        }
        return false;
    });

    // Conta sem nome e sem conectar costuma ser sessão que existe mas não abre (arquivo de outro PC/usuário,
    // corrompido) ou token vencido. Antes era silencioso; agora vira aviso com botão de recuperação.
    let lastSessionIssueKind = null;
    const buildSessionWarning = () => {
        if (session?.token) {
            lastSessionIssueKind = null;
            return null;
        }
        const found = memoDerived('sessionIssue', 'x', () => inspectSessionCache(
            options.sessionFile ? resolve(options.sessionFile) : resolve(cwd, '.pokebot-session.json'),
        ), { background: true, fallback: { state: 'missing' } });
        if (found.state !== 'unreadable' && found.state !== 'expired') {
            lastSessionIssueKind = null;
            return null;
        }
        const title = found.state === 'expired'
            ? `A sessão de ${found.nick || 'esta conta'} venceu`
            : 'A sessão desta conta existe, mas não abre';
        const detail = found.state === 'expired'
            ? 'O login salvo expirou, então a conta não conecta. Entre de novo no jogo (ou no PokeIdleMulti) e recupere as sessões.'
            : `Sem sessão a conta fica sem nome e não conecta: ${found.reason}. Recupere as sessões de outro app (PokeIdleMulti, IdleDeck, PokeGrid) ou entre de novo.`;
        if (lastSessionIssueKind !== found.state) {
            lastSessionIssueKind = found.state;
            pushLog('warn', `${title}. ${detail}`);
        }
        return {
            code: `session-${found.state}`,
            severity: 'danger',
            title,
            detail,
            fixAction: 'recover-sessions',
            fixLabel: 'Recuperar sessões',
        };
    };

    const DERIVED_MEMO_TTL_MS = 60_000;
    const derivedMemo = new Map();
    let featureTipsCache = { at: 0, config: null, online: false, list: [] };
    const derivedPending = new Set();
    const derivedErrorSeen = new Set();
    const allowColdBackground = !process.env.NODE_TEST_CONTEXT && options.syncDerived !== true;
    // `background`: sugestões caras (time PvP, formações, raid, ginásio) que mudam devagar.
    // Quando há valor anterior ou fallback seguro (fora dos testes), o snapshot devolve na hora
    // e o recálculo roda em fila compartilhada entre as contas, sem travar o event loop principal.
    const memoDerived = (name, sig, compute, { background = false, fallback } = {}) => {
        const t = nowFn();
        const hit = derivedMemo.get(name);
        if (hit && hit.sig === sig && t - hit.at < DERIVED_MEMO_TTL_MS) return hit.value;
        if (background && (hit || (allowColdBackground && fallback !== undefined))) {
            if (!derivedPending.has(name)) {
                derivedPending.add(name);
                enqueueDerivedRefresh(() => {
                    if (disposed) {
                        derivedPending.delete(name);
                        return;
                    }
                    try {
                        derivedMemo.set(name, { sig, at: nowFn(), value: compute() });
                    } catch (err) {
                        const errMsg = err?.message || String(err);
                        const errKey = `${name}:${errMsg}`;
                        if (!derivedErrorSeen.has(errKey)) {
                            if (derivedErrorSeen.size >= 100) derivedErrorSeen.clear();
                            derivedErrorSeen.add(errKey);
                            pushLog('warn', `Recálculo em segundo plano (${name}) falhou: ${errMsg}`);
                        }
                    } finally {
                        derivedPending.delete(name);
                    }
                });
            }
            return hit ? hit.value : fallback;
        }
        const value = compute();
        derivedMemo.set(name, { sig, at: t, value });
        return value;
    };

    // Lista estática de espécies (catálogo + o que a conta tem): ordenar ~1000 nomes com localeCompare
    // a cada snapshot era desperdício. Mesmo tamanho de catálogo e de lista = mesma lista.
    const getMemoizedMarketSpecies = (state) => memoDerived(
        'marketSpecies',
        `${Object.keys(catalog.pokemonNames || {}).length}|${(state?.pokemons || []).length}`,
        () => {
            const speciesById = new Map();
            for (const [idStr, nm] of Object.entries(catalog.pokemonNames || {})) {
                const idNum = Number(idStr);
                if (Number.isInteger(idNum) && idNum > 0 && nm) speciesById.set(idNum, String(nm));
            }
            for (const p of state?.pokemons || []) {
                const spId = Number(p?.speciesId ?? p?.pokeId ?? 0);
                const nm = p?.nome || p?.name;
                if (Number.isInteger(spId) && spId > 0 && nm && !speciesById.has(spId)) {
                    speciesById.set(spId, String(nm));
                }
            }
            return [...speciesById.entries()]
                .map(([id, name]) => ({ id, name }))
                .sort((a, b) => a.name.localeCompare(b.name));
        },
    );

    // Dicas: refeitas a cada 60 s, quando a configuração muda ou quando a conta entra e sai do ar.
    // Resultado igual devolve a MESMA lista, e o snapshot nem recalcula a assinatura dela.
    const getFeatureTips = ({ now, state, online, hours, lives, outland }) => {
        const hit = featureTipsCache;
        if (hit.config === config && hit.online === online && now >= hit.at && now - hit.at < FEATURE_TIPS_TTL_MS) return hit.list;
        const next = buildFeatureTips({
            now: getSyncedNowMs(),
            online,
            config,
            state,
            stats,
            hours,
            listings: ownListings,
            listingFees: spendLedger.fees,
            listingsAt: ownListingsAt,
            dailyFee: marketRulesOf(lastWelcome).diaria,
            lives,
            raid: eventStatus.raid || state?.raid || null,
            tower: towerInfo,
            outland,
        });
        const same = next.length === hit.list.length && next.every((tip, i) => tip.id === hit.list[i].id);
        featureTipsCache = { at: now, config, online, list: same ? hit.list : next };
        return featureTipsCache.list;
    };

    const getSnapshot = ({ includeHunts = true, advisorLists = true, includeCatalogs = true, lite = false } = {}) => {
        const now = nowFn();
        const state = merger.getState();
        const currentSlug = state?.huntSlug || tracker.lastHuntSlug || null;
        const allPokemons = Array.isArray(state?.pokemons) ? state.pokemons : [];
        const trainerQueueIds = (config.trainerQueue || []).length
            ? new Set((config.trainerQueue || []).map((q) => String(q?.pokemonId)))
            : null;
        const travadosSetSnap = new Set((Array.isArray(state?.automation?.pokemonTravado) ? state.automation.pokemonTravado : []).map(String));
        let active = null;
        let starterPoke = null;
        const teamPokes = [];
        const trainerSigParts = [];
        for (let i = 0; i < allPokemons.length; i++) {
            const p = allPokemons[i];
            if (!p) continue;
            if (!active && p.id === state?.activeId) active = p;
            if (!starterPoke && p.starter === true) starterPoke = p;
            if (p.slot != null) teamPokes.push(p);
            const idStr = p.id != null ? String(p.id) : null;
            if (idStr && (p.slot != null || (trainerQueueIds && trainerQueueIds.has(idStr)) || (config.trainerAutoCollection && travadosSetSnap.has(idStr)))) {
                trainerSigParts.push(`${p.id}:${p.slot ?? ''}:${p.level ?? p.nivel ?? 1}:${p.speciesId ?? 0}:${p.heldItemId ?? 0}`);
            }
        }
        const trainerPokeSig = trainerSigParts.join(',');
        const uptimeMs = stats.startedAt ? Math.max(0, now - stats.startedAt) : 0;
        const uptimeSec = Math.floor(uptimeMs / 1000);
        const hours = uptimeMs > 1000 ? uptimeMs / 3_600_000 : 0;
        const mins = uptimeMs > 1000 ? uptimeMs / 60_000 : 0;

        const payload = session?.payload || (session?.token ? decodeJwtPayload(session.token) : null);
        const safeConfig = { ...config };
        delete safeConfig.liveTwitchToken;
        delete safeConfig.liveKickToken;

        const activeExistingProfile = getExistingProfile();

        const avgKillSec = stats.killDeltaCount > 0
            ? Number((stats.killDeltaSumMs / stats.killDeltaCount / 1000).toFixed(2))
            : (stats.kills > 0 && uptimeSec > 0 ? Number((uptimeSec / stats.kills).toFixed(2)) : 0);
        const capturePerKillPct = stats.kills > 0
            ? Number(((stats.captures / stats.kills) * 100).toFixed(1))
            : 0;
        const killsPerCapture = stats.captures > 0
            ? Number((stats.kills / stats.captures).toFixed(2))
            : 0;
        const ballsPerCapture = stats.captures > 0
            ? Number((stats.ballsThrown / stats.captures).toFixed(2))
            : 0;
        const catchPerBallPct = stats.ballsThrown > 0
            ? Number(((stats.captures / stats.ballsThrown) * 100).toFixed(1))
            : 0;
        const netGold = stats.goldGained - stats.spentGold;
        const currentHuntInfo = currentSlug ? (catalog.huntsBySlug?.[currentSlug] || null) : null;
        const huntFocusInfo = resolveHuntFocus(currentHuntInfo, state);

        const hiddenCats = new Set(Array.isArray(config.dropHideCategories) ? config.dropHideCategories : []);
        const hiddenItems = new Set(Array.isArray(config.dropHideItems) ? config.dropHideItems : []);
        const isDropVisible = (entry) => !hiddenCats.has(entry.category) && !hiddenItems.has(entry.key);

        const featuredDrops = [];
        const featuredKeys = new Set();
        for (const item of SESSION_DROP_CATALOG) {
            const rec = dropCounts.get(item.key);
            const qty = rec?.qty || 0;
            if (item.area === huntFocusInfo.focus || qty > 0) {
                featuredKeys.add(item.key);
                const entry = {
                    key: item.key,
                    itemId: item.id,
                    name: item.name,
                    area: item.area,
                    category: item.area,
                    rare: true,
                    qty,
                    perHour: hours > 0 ? Number((qty / hours).toFixed(2)) : 0,
                    bagQty: Number(state?.items?.[item.id] || 0),
                    lastTime: rec?.lastAt ? formatLogTime(rec.lastAt) : null,
                };
                if (isDropVisible(entry)) featuredDrops.push(entry);
            }
        }
        for (const [key, rec] of dropCounts.entries()) {
            if (featuredKeys.has(key) || rec.qty <= 0) continue;
            const entry = {
                key,
                itemId: rec.itemId,
                name: rec.name,
                area: rec.area,
                category: rec.category || classifyDropCategory(null, rec.name),
                rare: rec.rare,
                qty: rec.qty,
                perHour: hours > 0 ? Number((rec.qty / hours).toFixed(2)) : 0,
                bagQty: rec.itemId != null ? Number(state?.items?.[rec.itemId] || 0) : null,
                lastTime: rec.lastAt ? formatLogTime(rec.lastAt) : null,
            };
            if (isDropVisible(entry)) featuredDrops.push(entry);
        }
        featuredDrops.sort((a, b) => (b.qty - a.qty) || Number(b.rare) - Number(a.rare) || a.name.localeCompare(b.name));
        for (const d of featuredDrops) {
            if (d.category !== 'stone' && !d.rare) continue;
            const leaders = huntHistoryStore.getDropLeaders?.(d.key, 3) || [];
            if (leaders.length) {
                d.where = leaders.map((l) => ({ hunt: catalog.huntNames?.[l.slug] || l.slug, qty: l.qty, per1k: l.per1k }));
            }
        }
        const visibleRecent = recentDrops.filter((r) => isDropVisible(r)).slice(0, 15);
        const visibleTotal = featuredDrops.reduce((sum, d) => sum + d.qty, 0);

        const isOnlineSnap = status === 'connected' || status === 'bridge';
        const combatLockMs = isOnlineSnap ? getCombatLockMs(state) : 0;
        const huntSwapLockMs = isOnlineSnap ? getHuntSwapLockMs() : 0;
        const normalizedProfileSetting = (!options.useExistingBrowser && config.browserProfile === 'isolated')
            ? ''
            : (config.browserProfile && activeExistingProfile?.id ? activeExistingProfile.id : (config.browserProfile || ''));

        const capStatus = memoDerived(
            'capStatus',
            `${(state?.pokemons || []).length}|${travadosSetSnap.size}|${state?.activeId ?? ''}|${Number(state?.level || 0)}|${JSON.stringify(state?.teto ?? null)}`,
            () => computeCapStatus(state?.pokemons || [], travadosSetSnap, state?.teto),
        );
        const capIntel = {
            ...capStatus,
            max: Number(state?.teto?.maxColecao) || TETO_COLECAO,
            depotPct: capStatus.depot.pct,
            colecaoPct: capStatus.colecao.pct,
        };

        const gameAutomations = describeGameAutomations({
            enabled: config.useGameAutomations,
            open: status === 'bridge',
            live: status === 'connected' || status === 'bridge',
            state,
            config,
            pvpHalted: Boolean(tracker.pvp?.halted),
            healOff: tracker.nativeHealOff,
            nowMs: getSyncedNowMs(),
        });
        gameAutomations.items = gameAutomations.items.map((item) => {
            const { failed, ...control } = (gameAutomations.ready && gameSwitch.describe(item.id, item.on)) || {};
            return { ...item, note: failed ? FAILED_NOTE : item.note, paused: item.on ? gameAlerts.reasonOf(item.id) : '', control: 'pending' in control ? control : null };
        });
        gameAutomations.apply = gameSwitch.progress();
        const modeWarnings = computeModeWarnings({
            config,
            status,
            mode: connectionMode,
            economyActive,
            campoFeedDegraded,
            capStatus,
            state,
        });

        const ballCap = Number(config.ballMaxGoldPerThrow) || 0;
        const nativeCapturing = Boolean(state?.loja?.vip && state?.automation?.autoBallSemParar);
        const captureWait = isOnlineSnap && !config.useGameAutomations && !config.economyPingOnly && config.caidosEnabled !== false && state?.balls && !nativeCapturing
            && pickHeadlessBallForCorpse({ level: catalog.huntsBySlug?.[currentSlug]?.nivel }, state.balls, config, state.gold, catalog.ballPrices) == null
            ? (ballCap > 0 && Object.values(state.balls).some((qty) => Number(qty) > 0)
                ? `Captura aguardando bolas permitidas até ${fmtBR(ballCap)} gold por arremesso.`
                : 'Captura aguardando estoque de bolas.')
            : '';
        const restock = tracker.lastRestockReport;
        const reserve = automaticGoldReserve();
        const restockWait = isOnlineSnap && !config.useGameAutomations && !config.economyPingOnly && config.restockEnabled && restock?.blockedByGold
            && getSyncedNowMs() - Number(restock.at || 0) < 30_000
            && restock.reserveGold === reserve && Number(state?.gold || 0) <= Number(restock.currentGold || 0)
            ? `Reposição parada: esperando gold acima da reserva de ${fmtBR(reserve)} gold.` : '';
        if (config.useGameAutomations) {
            // Avisos das opções do Nexo não valem aqui; só o de Depot cheio continua fazendo sentido.
            const kept = modeWarnings.filter((warning) => String(warning.code).startsWith('depot-cap'));
            modeWarnings.splice(0, modeWarnings.length, ...gameAutomationWarnings({ ...gameAutomations, open: gameAutomations.open || status === 'connecting' }), ...kept);
        }
        if (vipNotice && gameAutomations.ready) {
            const ended = vipNotice.code.startsWith('vip-ended');
            // Com as automações do jogo em uso, "Conta sem VIP ativo" já diz isso.
            if (!ended || !config.useGameAutomations) modeWarnings.push({ code: vipNotice.code, severity: 'warn', title: ended ? 'VIP acabou' : 'VIP perto de acabar', detail: vipNotice.text });
        }
        const sessionWarning = buildSessionWarning();
        if (sessionWarning) modeWarnings.unshift(sessionWarning);
        // Config ilegivel no boot: aviso no sino por 30 min (o log da conta guarda o caminho de vez).
        if (configUnreadable && Date.now() - configUnreadable.at < CONFIG_UNREADABLE_WARN_MS) {
            modeWarnings.push(configUnreadable.recovered
                ? { code: 'config-recovered', severity: 'warn', title: 'Configuração recuperada da cópia boa', detail: 'O arquivo de configuração estava ilegível e foi restaurado da última cópia boa. Confira se as opções da conta estão como você deixou.' }
                : { code: 'config-reset', severity: 'danger', title: 'Configuração voltou ao padrão', detail: 'O arquivo de configuração estava ilegível e não havia cópia boa. Revise as opções da conta; o arquivo estragado ficou guardado com o final .ilegivel.' });
        }

        const serverNowSnap = now + screenContext.clockOffsetMs();
        const weeklySetSnap = getEffectiveWeeklyCaughtSet();
        const colSummary = memoDerived(
            'colSummary',
            `${catalog.huntsList.length}|${Number(state?.level || 0)}|${Object.keys(state?.pokedex || {}).length}|${weeklySetSnap?.size || 0}|${optimisticPokedexKeys.size}|${(state?.huntsLiberadas || []).length}`,
            () => computeCollectionSummary({
                hunts: catalog.huntsList,
                trainerLevel: Number(state?.level || 0),
                pokedex: state?.pokedex || null,
                weeklyCaughtSet: weeklySetSnap,
                extraPokedexKeys: optimisticPokedexKeys,
                unlockedSlugs: state?.huntsLiberadas || null,
            }),
        );
        const tcWindow = getTopCatchWeekWindow(topCatchState.week || state?.topCatch?.s || null, serverNowSnap);
        const tcCount = Math.max(topCatchState.count, topCatchState.keys.size);
        const tcMilestone = getTopCatchMilestoneProgress(tcCount, topCatchState.paidMilestone);
        const tcRanking = computeTopCatchRankingPosition(
            state?.nick || session?.nick || '',
            tcCount,
            Number(state?.level || 0),
            topCatchState.rankingRows
        );
        const objDec = (config.farmObjective === 'pokedex' || config.farmObjective === 'topcatch' || config.farmObjective === 'bestiary' || config.farmObjective === 'team-pvp')
            ? (objectiveLastDecision || evaluateFarmObjective({ triggerSwap: false }))
            : null;
        const collectionSnap = {
            mode: config.farmObjective || 'off',
            focus: config.farmObjectiveFocus || 'xp',
            statusText: objDec?.statusText || '',
            loading: Boolean(objDec?.loading),
            completed: Boolean(objDec?.completed),
            usedHuntGuide: Boolean(objDec?.usedHuntGuide),
            targetSlug: objDec?.targetSlug || null,
            targetName: objDec?.targetName || null,
            targetLevel: Number(objDec?.targetLevel || 0),
            targetMetricLabel: objDec?.targetMetricLabel || '',
            currentMissing: Array.isArray(objDec?.currentMissing) ? objDec.currentMissing : [],
            pokedex: colSummary.pokedex,
            topCatch: {
                week: tcWindow.week,
                startMs: tcWindow.startMs,
                endMs: tcWindow.endMs,
                remainingMs: tcWindow.remainingMs,
                ending: tcWindow.ending,
                loaded: topCatchState.loaded,
                ini: topCatchState.ini,
                count: tcCount,
                unlockedTotal: colSummary.topCatch.unlockedTotal,
                unlockedCaptured: colSummary.topCatch.unlockedCaptured,
                unlockedMissing: colSummary.topCatch.unlockedMissing,
                unlockedPendingHunts: colSummary.topCatch.unlockedPendingHunts,
                pct: colSummary.topCatch.pct,
                milestone: tcMilestone,
                ranking: tcRanking,
                previousWeek: topCatchState.previousWeek,
            },
        };

        const houseOccSig = [...getHousePokemonIds(state)].sort().join(',');
        const xpTrainerPlan = memoDerived(
            'xpTrainerPlan',
            `${allPokemons.length}|${state?.activeId ?? ''}|${trainerPokeSig}|${houseOccSig}|${travadosSetSnap.size}|${advisorSpecies?.size || 0}|${config.trainerEnabled ? 1 : 0}|${config.trainerUseTeamSlots ? 1 : 0}|${config.trainerTeamPullCollection ? 1 : 0}|${config.trainerTeamTargetLevel}|${config.trainerAutoEvolve ? 1 : 0}|${config.trainerAutoCollection ? 1 : 0}|${config.trainerAutoTarget}|${config.trainerAutoMinNota}|${JSON.stringify(config.trainerAutoRules || [])}|${(config.trainerAutoSkip || []).length}|${config.trainerMode}|${config.trainerStepLevels}|${JSON.stringify(config.trainerQueue || [])}|${(state?.casa?.lista || []).length}|${Number(state?.items?.[XP_SHARE_HELD_ID] || 0)}`,
            () => evaluateTrainerPlan({
                state,
                config: { ...config, trainerEnabled: false },
                tracker: trainerTracker,
                nowMs: now + screenContext.clockOffsetMs(),
                catalog,
                speciesCatalog: advisorSpecies || null,
            }),
        );
        const locRank = { equipe: 0, colecao: 1, depot: 2 };
        const availablePokemons = lite
            ? []
            : memoDerived(
                'availablePokemons',
                `${allPokemons.length}|${state?.activeId ?? ''}|${advisorSpecies?.size || 0}|${xpTrainerPlan.summary.queue.map((q) => `${q.pokemonId}:${q.inHouse ? 1 : 0}`).join(',')}|${Object.keys(catalog.pokemonNames || {}).length}`,
                () => {
                    const inHouseQueueIds = new Set(
                        xpTrainerPlan.summary.queue
                            .filter((q) => q && q.inHouse)
                            .map((q) => String(q.pokemonId)),
                    );
                    return allPokemons
                        .filter((p) => p && p.id != null)
                        .map((p) => {
                            const spId = Number(p.speciesId || 0) || null;
                            const nm = p.apelido || p.nome || p.name || (spId != null ? catalog.pokemonNames?.[spId] : '') || `#${p.id}`;
                            const loc = getPokemonLocation(p, state);
                            const esp = spId != null ? advisorSpecies?.byId?.get(spId) || null : null;
                            const nota = notaOf(p, esp, spId != null ? (advisorSpecies?.ancestorsOf?.(spId) || []) : []);
                            return {
                                id: p.id,
                                speciesId: spId,
                                spriteDex: resolvePokemonSpriteDex(spId, nm, catalog.pokemonDexByName) || null,
                                name: nm,
                                level: Number(p.level ?? p.nivel ?? 1) || 1,
                                nota,
                                shiny: Boolean(p.shiny),
                                location: loc,
                                hasExpShare: Number(p.heldItemId) === XP_SHARE_HELD_ID,
                                inHouse: inHouseQueueIds.has(String(p.id)),
                                isActive: state?.activeId != null && String(state.activeId) === String(p.id),
                            };
                        })
                        .sort((a, b) =>
                            (locRank[a.location] - locRank[b.location])
                            || ((b.nota != null && b.nota >= 3.5 ? 1 : 0) - (a.nota != null && a.nota >= 3.5 ? 1 : 0))
                            || ((b.nota ?? -1) - (a.nota ?? -1))
                            || (b.level - a.level)
                            || a.name.localeCompare(b.name))
                        .slice(0, 150);
                },
                { background: true, fallback: [] },
            );

        const pendingByRule = sniperPendingQtyByRule();
        const heldRules = sniperHeldRules();
        const checkingRules = sniperCheckingRules();
        const enrichedSniperRules = (config.sniperRules || []).map((r) => {
            if (r.kind === 'pokemon') {
                const st = sniperPokemonStats[r.id] || null;
                return { ...r, currentMinPrice: st ? st.minPrice : null, avgPrice: null, pendingQty: pendingByRule.get(r.id) || 0, held: heldRules.has(r.id), checking: checkingRules.has(r.id) };
            }
            const sum = marketSummary?.[r.itemId] || marketSummary?.[String(r.itemId)] || null;
            const currentMinPrice = sum ? (r.currency === 'orb' ? (sum.minOrb ?? null) : (sum.minGold ?? null)) : null;
            const avgRaw = marketMedias?.[r.itemId] || marketMedias?.[String(r.itemId)] || null;
            const avgPrice = avgRaw ? (r.currency === 'orb' ? (avgRaw.orb ?? null) : (avgRaw.gold ?? null)) : null;
            return { ...r, currentMinPrice, avgPrice, pendingQty: pendingByRule.get(r.id) || 0, held: heldRules.has(r.id), checking: checkingRules.has(r.id) };
        });

        const marketSpeciesList = includeCatalogs ? getMemoizedMarketSpecies(state) : null;
        const catalogVersion = `${(catalog.marketItems || []).length}:${marketSpeciesList ? marketSpeciesList.length : Object.keys(catalog.pokemonNames || {}).length}`;

        // Intel de jogo consolidada (Fase 1)
        const seasonalWin = getSeasonalTypeWindow(serverNowSnap);
        const tipoDia = seasonalDayState?.tipo ?? state?.diaSazonal?.tipo ?? null;
        const activeEsp = active ? (advisorSpecies?.byId?.get(Number(active.speciesId)) || null) : null;
        const activeTypes = active
            ? (Array.isArray(active.tipos) && active.tipos.length ? active.tipos : [activeEsp?.type1, activeEsp?.type2].filter(Boolean))
            : [];
        const activeMult = tipoDia && activeTypes.length ? multDanoSazonal(tipoDia, activeTypes, []) : 1;
        const activeHasBuff = Boolean(tipoDia && activeTypes.some((t) => String(t).toUpperCase() === String(tipoDia).toUpperCase()));

        const pityRaw = state?.loja?.pityShiny ?? state?.automation?.pityShiny ?? state?.pityShiny ?? null;
        const pityIntel = pityRaw
            ? { ...resumoPityShiny(pityRaw, serverNowSnap), ...(latestPityNotice ? { notice: latestPityNotice } : {}) }
            : (latestPityNotice ? { ...resumoPityShiny(null, serverNowSnap), notice: latestPityNotice } : null);

        const trainerLevel = Number(state?.level || 0);
        const rawOutlandNum = Number(state?.outlandTier ?? state?.outland?.tier ?? state?.automation?.outlandTier ?? 0) || 0;
        const rawOutlandTier = rawOutlandNum >= 1 && rawOutlandNum <= 40 ? (100 + rawOutlandNum) : (rawOutlandNum || null);
        const curOutland = rawOutlandTier ? outlandTier(rawOutlandTier) : null;
        const unlockedOutland = OUTLAND_TIERS.filter((t) => tierOutlandValido(t.tier, trainerLevel));
        const suggestedOutland = unlockedOutland.length ? unlockedOutland[unlockedOutland.length - 1] : null;

        const inOutland = currentHuntInfo?.area === 'outland';
        const huntLevel = Number(currentHuntInfo?.nivel ?? currentHuntInfo?.level ?? 0);
        const eggStepVal = inOutland ? 0 : degrauFragmentoOvoShiny(huntLevel);
        const eggChanceVal = currentHuntInfo ? chanceFragmentoOvoShiny(currentHuntInfo) : 0;
        const nextEggInfo = inOutland ? null : proximoDegrauOvoShiny(huntLevel);

        const bestiaryRaw = state?.bestiario && typeof state.bestiario === 'object' ? state.bestiario : {};
        const killsPerMinSnap = mins > 0 ? stats.kills / mins : 0;
        const { bestiarySpecies, bestiaryPctTotal } = memoDerived(
            'bestiary',
            `${Object.keys(bestiaryRaw).length}|${Math.floor(stats.kills / 10)}|${Math.round(killsPerMinSnap)}`,
            () => {
                let pctTotal = 0;
                const species = [];
                for (const [rawId, val] of Object.entries(bestiaryRaw)) {
                    const kills = typeof val === 'object' && val !== null
                        ? Number(val.abates ?? val.kills ?? val.count ?? val.c ?? 0)
                        : Number(val || 0);
                    const prog = bestiaryProgress(kills, killsPerMinSnap);
                    pctTotal += prog.bonusPct;
                    const spId = Number(rawId) || null;
                    const nm = (spId != null ? catalog.pokemonNames?.[spId] : '') || val?.nome || val?.name || `#${rawId}`;
                    species.push({ speciesId: spId, name: nm, ...prog });
                }
                species.sort((a, b) => {
                    const aRem = a.next ? a.killsRemaining : Infinity;
                    const bRem = b.next ? b.killsRemaining : Infinity;
                    return (aRem - bRem) || (b.kills - a.kills);
                });
                return { bestiarySpecies: species, bestiaryPctTotal: pctTotal };
            },
            { background: true, fallback: { bestiarySpecies: [], bestiaryPctTotal: 0 } },
        );

        // Abates em media ate capturar cada especie da hunt atual, com a bola que o bot jogaria ali.
        const withCaptureOdds = (list) => {
            if (lite || !advisorSpecies?.byId || !currentHuntInfo || currentHuntInfo.area === 'outland') return list;
            const ballId = pickHeadlessBallForCorpse({ level: currentHuntInfo.nivel }, state?.balls, config, state?.gold, catalog.ballPrices);
            if (ballId == null) return list;
            const nowB = Date.now();
            const live = ['twitch', 'kick'].reduce((m, ch) => m * (Number(state?.[ch]?.bonus?.captura) > nowB ? 1.15 : 1), 1);
            const boost = (Number(state?.loja?.boosts?.captura ?? state?.loja?.boosts?.capture) > nowB ? 2 : 1) * live;
            return list.map((sp) => {
                if (!sp.inHunt || sp.speciesId == null) return sp;
                const ch = chanceCapturaDaEspecie(sp.speciesId, advisorSpecies.byId, ballId, boost);
                return ch > 0 ? { ...sp, killsPerCapture: Math.round(1 / ch), captureBallId: ballId } : sp;
            });
        };

        const bossRotation = lite ? null : buildBossRotation(state, serverNowSnap);

        const raidRaw = eventStatus.raid || state?.raid || null;
        const upcomingList = getUpcomingEvents(serverNowSnap);
        const nextRaid = upcomingList.find((e) => e.type === 'raid') || null;
        const nextShowdown = upcomingList.find((e) => e.type === 'showdown') || null;
        const showdownRaw = eventStatus.showdown || state?.showdown || null;
        let upcomingEvents;
        if (lite) {
            const forAlert = (ev, raw) => ev ? {
                startsAt: ev.startsAt, endsAt: ev.endsAt, active: ev.active, inscrito: Boolean(raw?.inscrito),
            } : null;
            upcomingEvents = { raid: forAlert(nextRaid, raidRaw), showdown: forAlert(nextShowdown, showdownRaw) };
        } else {
            const campRaw = eventStatus.camp || state?.campeonato || null;
            const enrichUpcoming = (ev, type, raw) => {
                if (!ev && !raw) return null;
                const base = ev ? { ...ev } : { type, hourBrt: null, startsAt: null, endsAt: null, active: false, inMs: null };
                const nowBrtDay = new Date(serverNowSnap - 3 * 3600_000).toISOString().slice(0, 10);
                const evBrtDay = base.startsAt ? new Date(base.startsAt - 3 * 3600_000).toISOString().slice(0, 10) : nowBrtDay;
                const daysAhead = Math.round((Date.parse(evBrtDay) - Date.parse(nowBrtDay)) / 86_400_000);
                const dayWord = daysAhead <= 0
                    ? 'Hoje'
                    : (daysAhead === 1
                        ? 'Amanhã'
                        : ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][new Date(Date.parse(evBrtDay)).getUTCDay()]);
                return {
                    ...base,
                    ...(type === 'showdown' ? { abertoId: raw?.abertoId ?? null } : {}),
                    ...(type === 'raid' ? { fichas: raidDetailState?.fichas ?? null } : {}),
                    dayLabel: base.hourBrt != null ? `${dayWord} ${base.hourBrt}h BRT` : dayWord,
                    closesAt: base.startsAt ?? null,
                    unlocked: type === 'showdown' ? trainerLevel >= 100 : true,
                    hasToken: type === 'raid' ? Number(state?.items?.[70000] || 0) >= 1 : true,
                    inscrito: Boolean(raw?.inscrito),
                    status: raw ?? null,
                };
            };
            upcomingEvents = {
                raid: enrichUpcoming(nextRaid, 'raid', raidRaw),
                showdown: enrichUpcoming(nextShowdown, 'showdown', showdownRaw),
                camp: campRaw ? { ...campRaw, inscrito: Boolean(campRaw.inscrito) } : null,
            };
        }

        const safariTickets = Number(state?.items?.[70095] || 0);
        const safariOptimal = optimalSafariTickets(safariTickets);
        const safariActiveUntil = Number(state?.safari?.ate ?? state?.safari?.fim ?? state?.safari?.prazo ?? 0) || null;

        const gymPodiums = gymState?.podios ?? gymState?.podiums ?? state?.ginasiosPodio ?? state?.podio ?? state?.ginasios ?? [];
        const gymBuffPct = prevGymBuffPct ?? 0;
        const gymCooldownAt = Number(gymState?.cooldownAte ?? gymState?.nextCooldownAt ?? state?.ginasioCooldownAte ?? 0) || null;

        const bikeList = Array.isArray(state?.bicicletas?.lista)
            ? state.bicicletas.lista
            : (Array.isArray(state?.bicicletas) ? state.bicicletas : (Array.isArray(state?.bikes) ? state.bikes : []));
        const equippedBikeId = state?.bicicletas?.equipadaId
            ?? state?.bicicleta?.id
            ?? state?.bicicletaId
            ?? bikeList.find((b) => b?.equipada)?.id
            ?? null;
        const bestBikeUpgrade = lite ? null : findBestBikeUpgrade(bikeList, equippedBikeId);
        const houseList = Array.isArray(state?.casa?.lista) ? state.casa.lista : [];
        const housesUsed = houseList.filter((c) => c && !c.anunciada && c.emUso !== false).length;
        const bestHouseAvailable = lite ? null : (houseList.find((c) => c && !c.anunciada && c.emUso === false) || null);
        const bestBikeName = bestBikeUpgrade?.upgrade
            ? (bestBikeUpgrade.upgrade.nome || bestBikeUpgrade.upgrade.name || bestBikeUpgrade.upgrade.raridade || bestBikeUpgrade.upgrade.rarity || `Bicicleta #${bestBikeUpgrade.upgrade.id}`)
            : null;
        const bestHouseName = bestHouseAvailable
            ? (bestHouseAvailable.nome || bestHouseAvailable.name || bestHouseAvailable.rar || bestHouseAvailable.raridade || bestHouseAvailable.rarity || `Casa #${bestHouseAvailable.id}`)
            : null;
        const bikeFragCount = Number(state?.items?.[70013] || 0);
        const houseFragCount = Number(state?.items?.[70019] || state?.items?.fragCasa || 0);
        const craftableSets = lite
            ? []
            : memoDerived(
                'craftableSets',
                `${Object.keys(state?.items || {}).length}|${bikeFragCount}|${houseFragCount}`,
                () => findCraftableSets(state?.items || {}, 5),
            );

        const evolutionDexReady = lite
            ? []
            : memoDerived(
                'evolutionDexReady',
                `${allPokemons.length}|${Object.keys(state?.pokedex || {}).length}|${Object.keys(state?.items || {}).length}`,
                () => buildEvolutionReadyList(state),
                { background: true, fallback: [] },
            );

        // Sugestões derivadas da lista inteira de Pokémon (time PvP, formações, raid): ~35 ms com 3000
        // Pokémon e mudam devagar. Recalcula quando muda o tamanho da lista, a equipe (id/slot/nível),
        // o nível do treinador ou o catálogo, ou depois do TTL (o HP muda a cada tique, não serve de chave).
        const derivedSig = `${allPokemons.length}|${trainerLevel}|${advisorSpecies?.byId?.size || 0}|`
            + teamPokes.map((p) => `${p.id}:${p.slot}:${p.level ?? p.nivel}`).join(',');
        const gymSource = {
            podiums: Array.isArray(gymPodiums) ? gymPodiums : [],
            nextCooldownAt: gymCooldownAt,
            lastChallengeAt: Number(gymState?.lastChallengeAt ?? gymState?.ultimoDesafioEm ?? state?.ginasioUltimoDesafioEm ?? 0) || 0,
        };
        const gymRec = lite
            ? null
            : memoDerived(
                'gymRec',
                `${derivedSig}|${Array.isArray(gymPodiums) ? gymPodiums.length : 0}|${gymCooldownAt || 0}|${Math.floor(serverNowSnap / 15_000)}`,
                () => recommendBestGymForTeam(teamPokes, gymSource, advisorSpecies?.byId, serverNowSnap),
                { background: true, fallback: null },
            );

        const pvpTeam = lite
            ? []
            : memoDerived(
                'pvpTeam',
                derivedSig,
                () => teamPokes.map((pk) => {
                    const esp = advisorSpecies?.byId?.get(Number(pk.speciesId)) || null;
                    const lv = Number(pk.level ?? pk.nivel ?? 1) || 1;
                    const bstRaw = Number(esp?.bst ?? pk.bst);
                    const bst = Number.isFinite(bstRaw) && bstRaw > 0
                        ? bstRaw
                        : ((Number(esp?.baseHp) || 0) + (Number(esp?.baseAtk) || 0) + (Number(esp?.baseDef) || 0)
                            + (Number(esp?.baseSpAtk) || 0) + (Number(esp?.baseSpDef) || 0) + (Number(esp?.baseSpeed) || 0));
                    return {
                        id: pk.id,
                        name: pk.apelido || pk.nome || pk.name || esp?.name || `#${pk.speciesId ?? pk.id}`,
                        level: lv,
                        bst,
                        refino: pk.refino || null,
                        tmElemental: Boolean(pk.tmElemental || pk.zmove || pk.zMove),
                        tmFisico: Boolean(pk.tmFisico ?? pk.fisico),
                        arenaLevel: effectiveArenaLevel(lv, 'ginasio'),
                        warLevel: effectiveArenaLevel(lv, 'guerra'),
                        passive: passivaParaEspecie(esp || pk),
                    };
                }),
            );
        const pvpRankIntel = computePvpRankIntel({ ...(state?.pvp || {}), ...(tracker.pvp || {}) }, serverNowSnap);
        const guildBoostUntil = Number(state?.guild?.boostAte || 0) || null;
        const guildBoostPct = guildBoostUntil && guildBoostUntil > serverNowSnap
            ? 10
            : (Number(state?.guildBonusPct || 0) || 0);
        const lootLeverage = computeLootLeverageInfo(huntLevel, Number(state?.bonusLootPct || 0) + guildBoostPct);

        const rawOwnListings = ownListings;
        const ownListingsIntel = memoDerived(
            'ownListingsIntel',
            `${ownListingsAt}|${rawOwnListings.length}|${Object.keys(marketSummary || {}).length}|${Object.keys(catalog.itemNames || {}).length}`,
            () => {
                const marketFloorFn = (listing) => {
                    if (!listing) return null;
                    if (listing.floorPrice != null || listing.piso != null) {
                        return Number(listing.floorPrice ?? listing.piso);
                    }
                    const cur = String(listing.moeda ?? listing.currency ?? 'gold').toLowerCase() === 'orb' ? 'orb' : 'gold';
                    const itemId = listing.itemId ?? listing.idItem ?? null;
                    if (itemId != null) {
                        const sum = marketSummary?.[itemId] || marketSummary?.[String(itemId)] || null;
                        if (sum) {
                            const floor = cur === 'orb' ? sum.minOrb : sum.minGold;
                            if (Number.isFinite(Number(floor)) && Number(floor) > 0) return Number(floor);
                        }
                    }
                    return null;
                };
                const ownListingsAnalysis = analyzeOwnListingsUndercut(rawOwnListings, marketFloorFn);
                const enrichedOwnListings = ownListingsAnalysis.listings.map((analyzed, idx) => {
                    const orig = rawOwnListings[idx] || {};
                    return {
                        ...analyzed,
                        name: orig.nome ?? orig.name ?? orig.descricao ?? (orig.itemId != null ? (catalog.itemNames?.[orig.itemId] || advisorItemNames?.[orig.itemId] || `Item #${orig.itemId}`) : (orig.speciesId != null ? (catalog.pokemonNames?.[orig.speciesId] || `#${orig.speciesId}`) : `Anuncio #${analyzed.id ?? idx}`)),
                        speciesId: orig.speciesId ?? orig.pokeId ?? null,
                        itemId: orig.itemId ?? orig.idItem ?? null,
                        qty: Number(orig.qtd ?? orig.qty ?? 1) || 1,
                        expiresAt: orig.expiraEm ?? orig.expiresAt ?? orig.ate ?? null,
                    };
                });
                return {
                    ...ownListingsAnalysis,
                    listings: enrichedOwnListings,
                    undercutListings: enrichedOwnListings.filter((l) => l.undercut),
                };
            },
        );

        const liveSnap = liveBridge.getLivesSnapshot?.() || null;
        const probGuide = lite
            ? null
            : computeAccountProbGuide({
                killsPerHour: hours > 0 ? Math.round(stats.kills / hours) : 0,
                huntLevel,
                isOutland: inOutland,
                captureBoost: Boolean(state?.loja?.captureBoost) || Number(state?.loja?.boosts?.captura ?? state?.loja?.boosts?.capture ?? 0) > serverNowSnap,
                lureActive: Boolean(state?.loja?.lure || Number(state?.loja?.boosts?.shiny ?? state?.loja?.lureAte ?? pityRaw?.lureExpiraEm ?? pityRaw?.lureAte ?? 0) > serverNowSnap),
                twitchShiny: Boolean(liveSnap?.twitch?.shiny || (Number(liveSnap?.activeBonuses?.twitch?.shiny || 0) > 0) || state?.twitch?.shiny),
                kickShiny: Boolean(liveSnap?.kick?.shiny || (Number(liveSnap?.activeBonuses?.kick?.shiny || 0) > 0) || state?.kick?.shiny),
            });

        const baseSpeed = active ? (Number(activeEsp?.baseSpeed ?? active.stats?.speed ?? 0) || 0) : 0;
        const ivSpeed = active ? (Number(active.ivs?.speed ?? active.ivSpeed ?? 1) || 1) : 1;
        const activePot = active ? (Number(active.potencia || 1) || 1) : 1;
        const potMults = [1, 1.05, 1.1, 1.25, 2];

        const passCanClaim = Boolean(state?.passe && computePassStatus(state.passe, trainerLevel, serverNowSnap).canClaim);
        const sacCanClaim = Number(state?.automation?.sacrificio?.pts || 0) >= 50;
        const affCanClaim = Boolean(state?.afiliado?.pendente || Number(state?.afiliado?.saldo || state?.afiliado?.gold || 0) > 0);

        const teamBuilderSnap = (!lite && state) ? memoDerived('teamBuilder', derivedSig, () => computeTeamBuilderPlan(state), { background: true, fallback: null }) : null;
        const probAlerts = [];
        if (humanCheckOpen) {
            probAlerts.push({
                id: 'human-check',
                level: 'danger',
                title: 'O jogo pediu uma verificação',
                detail: 'Abra a janela do jogo desta conta e resolva. Até lá, as ações automáticas que podem esperar ficam paradas.',
            });
        }
        for (const { type, until } of serverGuard.active()) {
            const time = new Date(until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            probAlerts.push({
                id: `server-hold-${type || 'all'}`,
                level: 'warn',
                title: type ? 'O jogo recusou uma ação várias vezes' : 'O jogo recusou muitos comandos',
                detail: type
                    ? `O Nexo parou de tentar (${type}) e volta às ${time}. As outras ações seguem.`
                    : `As ações automáticas desta conta voltam às ${time}.`,
            });
        }
        const termsPending = isTermsVersionOld(accountTermsVersion);
        if (termsPending) {
            probAlerts.push({
                id: 'terms-pending',
                level: 'danger',
                title: 'Termos de Uso pendentes',
                detail: 'Abra a conta no jogo para ler e aceitar os novos Termos antes que a sessão seja desconectada.',
            });
        }
        if (pityIntel?.ativo && !pityIntel.garantido && Number(pityIntel.restanteMs) > 0 && Number(pityIntel.restanteMs) <= 300_000) {
            probAlerts.push({
                id: 'lure-pity',
                level: 'good',
                title: 'Garantia do Shiny Boost quase pronta',
                detail: 'Se esta hora fechar sem Shiny, você ganha 50 Beast Balls.',
            });
        }
        const lureRisk = evaluateLureFractionRisk(pityRaw, serverNowSnap);
        if (lureRisk.atRisk) {
            probAlerts.push({
                id: 'lure-fraction-risk',
                level: 'warn',
                title: 'Você pode perder parte do Shiny Boost',
                detail: lureRisk.message,
            });
        }
        if (!inOutland && nextEggInfo && Number(nextEggInfo.deltaLevel) > 0 && Number(nextEggInfo.deltaLevel) <= 500) {
            probAlerts.push({
                id: 'egg-step',
                level: 'info',
                title: 'Ovo Shiny: próximo nível de chance perto',
                detail: `Faltam ${nextEggInfo.deltaLevel} níveis de hunt para cair mais fragmentos.`,
            });
        }
        if (safariTickets >= 6) {
            probAlerts.push({
                id: 'safari-6x',
                level: 'good',
                title: 'Safari: você tem 6 tickets ou mais',
                detail: 'Usar 6 tickets de uma vez dá 30 min de bônus e 3,04x de Shiny.',
            });
        }
        if (tipoDia && activeHasBuff) {
            probAlerts.push({
                id: 'seasonal-match',
                level: 'good',
                title: 'O dia favorece o seu Pokémon',
                detail: 'Ele causa 2x de dano e recebe 1/4 nas hunts do Mapa.',
            });
        }
        const bossTurnMs = bossRotation ? (Number(bossRotation.nextAt || 0) - serverNowSnap) : 0;
        if (bossRotation && trainerLevel >= 300 && bossTurnMs > 0 && bossTurnMs <= 3_600_000) {
            const minsLeft = Math.max(1, Math.round(bossTurnMs / 60_000));
            probAlerts.push({
                id: 'boss-rotation',
                level: 'info',
                title: 'Os Bosses do dia trocam em breve',
                detail: `Faltam ${minsLeft} min para a troca das 18h.`,
            });
        }
        if (gymRec?.cooldownReady && gymRec.recommendedType && (gymState != null || state?.ginasioCooldownAte != null || state?.ginasiosPodio != null || state?.ginasios != null)) {
            probAlerts.push({
                id: 'gym-cooldown-ready',
                level: 'good',
                title: `Ginásio ${gymRec.recommendedType} liberado`,
                detail: gymRec.recommendedSummary,
            });
        }
        if (gymLastLoss && now - gymLastLoss.at <= 3_600_000) {
            probAlerts.push({
                id: 'gym-lost',
                level: 'warn',
                title: 'Você saiu do pódio do Ginásio',
                detail: gymLastLoss.detail,
            });
        }
        if (tracker.pvp?.halted) {
            const h = tracker.pvp.halted;
            probAlerts.push({
                id: 'pvp-monitor-halt',
                level: 'warn',
                title: 'Fila de PvP parada pelo monitor',
                detail: `${h.reason} Desligue e ligue a fila para recomeçar.`,
            });
        }
        const pvpKeepAliveOk = config.pvpKeepAlive && !pvpRankIntel.decayActive
            && !tracker.pvp?.refusal && (pvpRankIntel.decayRemainingMs || 0) > 45 * 60_000;
        if (pvpRankIntel.decayWarning && !pvpKeepAliveOk) {
            probAlerts.push({
                id: 'pvp-decay',
                level: pvpRankIntel.decayActive ? 'danger' : 'warn',
                title: pvpRankIntel.decayActive ? 'Seu PR de PvP está caindo' : 'Seu PR de PvP vai começar a cair',
                detail: (config.pvpKeepAlive && tracker.pvp?.refusal)
                    ? `O jogo recusou a entrada na fila: ${tracker.pvp.refusal}`
                    : pvpRankIntel.decayActive
                    ? 'Faz mais de 24h sem partida ranqueada. Jogue uma para parar a queda.'
                    : `Faltam ${Math.ceil((pvpRankIntel.decayRemainingMs || 0) / 60_000)} min para completar 24h sem partida ranqueada.`,
            });
        }
        if (lootLeverage.active) {
            probAlerts.push({
                id: 'loot-leverage-25k',
                level: 'info',
                title: 'Hunts acima do Nv 25.000 rendem mais itens',
                detail: lootLeverage.summary,
            });
        }
        if (tracker.raidTokenMissing && config.autoRaidEnroll && Number(raidRaw?.edicao?.inscricoesAte) > serverNowSnap) {
            probAlerts.push({
                id: 'raid-token-missing',
                level: 'warn',
                title: 'Falta 1 Boss Token para a Raid',
                detail: 'As inscrições estão abertas. A conta entra sozinha se o token aparecer antes do fim do prazo.',
            });
        }
        const closingCandidates = [
            upcomingEvents?.raid && !upcomingEvents.raid.inscrito && upcomingEvents.raid.unlocked && Number.isFinite(upcomingEvents.raid.inMs) && upcomingEvents.raid.inMs > 0 && upcomingEvents.raid.inMs <= 1_800_000
                ? { label: 'Raid Gigantamax', inMs: upcomingEvents.raid.inMs }
                : null,
            upcomingEvents?.showdown && !upcomingEvents.showdown.inscrito && upcomingEvents.showdown.unlocked && Number.isFinite(upcomingEvents.showdown.inMs) && upcomingEvents.showdown.inMs > 0 && upcomingEvents.showdown.inMs <= 1_800_000
                ? { label: 'Showdown', inMs: upcomingEvents.showdown.inMs }
                : null,
        ].filter(Boolean);
        if (closingCandidates.length > 0) {
            const ev0 = closingCandidates[0];
            probAlerts.push({
                id: 'event-closing',
                level: 'warn',
                title: `${ev0.label} começa em ${Math.max(1, Math.ceil(ev0.inMs / 60_000))} min`,
                detail: 'Inscrição aberta e você ainda não está inscrito.',
            });
        }
        const serverHealthIntel = {
            ok: Boolean(serverHealth.ok),
            checkedAt: Number(serverHealth.checkedAt || 0),
            note: String(serverHealth.note || ''),
            reconnectAt,
            reconnectReason,
        };
        const blackFridayIntel = {
            active: isBlackFridayActive(serverNowSnap),
            pct: BLACK_FRIDAY.pct,
            endsAt: BLACK_FRIDAY.fim,
        };
        const diaSazonalIntel = {
            tipo: tipoDia,
            startsAt: seasonalDayState?.startsAt ?? state?.diaSazonal?.inicio ?? seasonalWin.startsAt,
            endsAt: seasonalDayState?.endsAt ?? state?.diaSazonal?.fim ?? seasonalWin.endsAt,
            activeHasBuff,
            activeMult,
        };
        const autoColecaoStateIntel = {
            regra: state?.automation?.autoColecao ?? state?.autoColecao ?? null,
            autoVendaDepot: Boolean(state?.automation?.autoVendaDepot),
        };
        const outlandTierBase = {
            current: curOutland ? curOutland.tier : rawOutlandTier,
            label: curOutland ? curOutland.rotulo : (rawOutlandTier ? `Outland ${rawOutlandTier - 100}` : null),
            mult: curOutland ? curOutland.mult : 1,
            suggested: suggestedOutland
                ? { tier: suggestedOutland.tier, label: suggestedOutland.rotulo, nivel: suggestedOutland.nivel, mult: suggestedOutland.mult }
                : null,
        };
        const towerIntel = (() => {
            const towerTokens = Math.max(0, Math.floor(Number(state?.items?.[TORRE_TOKEN_ID] ?? towerInfo?.tokens ?? 0)));
            const baseTower = {
                enabled: Boolean(towerLigada || towerInfo?.ligada || state?.torre),
                inTower: Boolean(state?.torre),
                active: Boolean(state?.torre || towerInfo?.ativa),
                usedToday: Boolean(towerInfo?.usadaHoje),
                floor: state?.torre ? Number(state.torre.andar || 1) : (towerInfo?.hoje?.andar || 0),
                target: state?.torre ? Number(state.torre.alvo || 0) : (towerInfo?.hoje?.alvo || 0),
                remaining: state?.torre ? Number(state.torre.restam ?? 0) : 0,
                floorLevel: state?.torre ? (nivelDoAndar(Number(state.torre.andar)) || 0) : 0,
                elapsedMs: state?.torre ? computeTowerElapsedMs(state.torre, serverNowSnap) : 0,
                tokens: towerTokens,
                nextResetAt: towerInfo?.proximaVirada || proximaViradaTorre(serverNowSnap),
                nearReset: torrePedeConfirmacao(serverNowSnap),
                pendingEntry: tracker.towerPendingEntry
                    ? { target: tracker.towerPendingEntry.target, manual: Boolean(tracker.towerPendingEntry.manual) }
                    : null,
            };
            if (lite) return baseTower;
            const rotToday = towerInfo?.rotacao ?? rotacaoDoDia(serverNowSnap) ?? 1;
            const rotTomorrow = towerInfo?.rotacaoAmanha ?? rotacaoDoDia(proximaViradaTorre(serverNowSnap)) ?? ((rotToday % 6) + 1);
            return {
                ...baseTower,
                rotationToday: getTowerRotationSummary(rotToday),
                rotationTomorrow: getTowerRotationSummary(rotTomorrow),
                suggestedTarget: suggestSafeTowerTarget(state, towerTokens - raidTokenReserve(config, raidRaw, serverNowSnap)),
                targets: CUSTOS_TORRE,
                today: towerInfo?.hoje || null,
                weeklyRecord: towerInfo?.recordeSemana || null,
                milestones: (towerInfo?.marcos || []).map((a) => ({
                    andar: a,
                    titulo: MARCOS_TORRE[a]?.titulo || '',
                    nome: NOMES_TITULO_TORRE[MARCOS_TORRE[a]?.titulo] || `Andar ${a}`,
                })),
                ranking: towerRanking,
                session: {
                    bossesDefeated: towerSession.bossesDefeated,
                    drops: towerSession.drops,
                    lastSummary: towerSession.lastSummary,
                },
            };
        })();
        const pvpMonitorIntel = {
            enabled: config.pvpQueue === true && config.pvpMonitor !== false,
            level: config.pvpMonitorLevel,
            halted: tracker.pvp?.halted || null,
            ...computePvpMonitor(tracker.pvp, config.pvpMonitorLevel),
            // ultimas 5 partidas da sessao (1 = vitoria, 0 = derrota), da mais antiga para a mais nova
            recent: (Array.isArray(tracker.pvp?.history) ? tracker.pvp.history : []).slice(-5).map((h) => (h.won ? 1 : 0)),
            queued: Boolean(tracker.pvp?.na),
            rankLabel: pickPvpRankLabel(state?.pvp),
            history: undefined,
        };

        const starterProgress = starterPoke ? (() => {
            const kills = Math.max(0, Math.floor(Number(starterPoke.abatesInicial) || 0));
            const ao2Ready = kills >= 150_000;
            const tmReady = kills >= 300_000;
            const nextTarget = ao2Ready ? (tmReady ? null : 300_000) : 150_000;
            return {
                id: starterPoke.id,
                name: starterPoke.apelido || starterPoke.nome || starterPoke.name || catalog.pokemonNames?.[starterPoke.speciesId] || `#${starterPoke.speciesId ?? '?'}`,
                kills,
                ao2Ready,
                tmReady,
                nextTarget,
                remaining: nextTarget != null ? Math.max(0, nextTarget - kills) : 0,
            };
        })() : null;

        const gameIntel = lite
            ? {
                termsPending,
                starterProgress,
                serverHealth: serverHealthIntel,
                blackFriday: blackFridayIntel,
                diaSazonal: diaSazonalIntel,
                pityShiny: pityIntel,
                cap: capIntel,
                gyms: { activeBuffPct: gymBuffPct, lastLoss: gymLastLoss },
                upcomingEvents,
                autoColecaoState: autoColecaoStateIntel,
                outlandTier: {
                    ...outlandTierBase,
                    tiers: [],
                },
                bestiary: {
                    species: [],
                    nextPctTotal: Math.round(bestiaryPctTotal * 100) / 100,
                },
                tower: towerIntel,
                pvpMeta: {
                    monitor: pvpMonitorIntel,
                    rankIntel: pvpRankIntel,
                    keepAlive: { enabled: config.pvpKeepAlive === true, hours: config.pvpKeepAliveHours, queued: Boolean(tracker.pvp?.keepAliveIn && tracker.pvp?.na) },
                    monthly: pvpMonthly,
                    autoTeamStatus: config.pvpAutoTeam && !config.economyPingOnly
                        ? tracker.pvp?.autoTeamStatus ?? { phase: 'loading', members: [] } : null,
                },
                raidDetail: {
                    enrolled: Boolean(raidRaw?.eu?.inscrito ?? raidRaw?.inscrito),
                    hasToken: Number(state?.items?.[70000] || 0) >= 1,
                },
                evolutionDexReady: [],
                ownListings: {
                    total: ownListingsIntel.total,
                    undercutCount: ownListingsIntel.undercutCount,
                    listings: [],
                    undercutListings: [],
                },
                teamBuilder: null,
                wikiEconomy: null,
                probGuide: null,
                probAlerts,
            }
            : {
                termsPending,
                starterProgress,
                serverHealth: serverHealthIntel,
                blackFriday: blackFridayIntel,
                diaSazonal: diaSazonalIntel,
                pityShiny: pityIntel,
                cap: capIntel,
                incubator: computeIncubatorStatus(state, serverNowSnap),
                autoColecaoState: autoColecaoStateIntel,
                outlandTier: {
                    ...outlandTierBase,
                    tiers: OUTLAND_TIERS.map((t) => ({
                        tier: t.tier,
                        numero: t.numero,
                        label: t.rotulo,
                        nivel: t.nivel,
                        mult: t.mult,
                        unlocked: tierOutlandValido(t.tier, trainerLevel),
                    })),
                },
                eggStep: {
                    step: eggStepVal,
                    maxSteps: 32,
                    chance: eggChanceVal,
                    fragments: Number(state?.items?.[70017] || 0),
                    nextLevel: nextEggInfo ? nextEggInfo.nextLevel : null,
                    nextStep: nextEggInfo ? nextEggInfo.nextStep : null,
                    deltaLevel: nextEggInfo ? nextEggInfo.deltaLevel : null,
                    inOutland,
                },
                bestiary: {
                    species: withCaptureOdds(orderBestiaryForHunt(bestiarySpecies, currentHuntInfo?.especies, killsPerMinSnap).slice(0, 50)),
                    nextPctTotal: Math.round(bestiaryPctTotal * 100) / 100,
                },
                bossRotation: { ...bossRotation, hubEnabled: config.autoBossEnabled, activeKey: state?.boss?.auto ? state.boss.autoKey ?? state.boss.key : state?.automation?.bossAuto },
                upcomingEvents,
                safari: {
                    tickets: safariTickets,
                    optimalBatch: safariOptimal,
                    bonusMin: Math.round((safariOptimal.durationMs || 0) / 60_000),
                    bonusAddedMin: (safariOptimal.bonusTickets || 0) * 30,
                    totalDurationMin: Math.round((safariOptimal.durationMs || 0) / 60_000),
                    multShiny: MULT_SHINY_TUDO_NO_SAFARI,
                    activeUntil: safariActiveUntil,
                },
                tower: towerIntel,
                gyms: {
                    podiums: Array.isArray(gymPodiums) ? gymPodiums : [],
                    activeBuffPct: gymBuffPct,
                    lastLoss: gymLastLoss,
                    nextCooldownAt: gymCooldownAt,
                    ...gymRec,
                },
                bikesAndHouses: {
                    equippedBikeId,
                    bestBikeUpgrade,
                    bestBikeId: bestBikeUpgrade?.upgrade?.id ?? null,
                    bestBikeName,
                    bikesCount: bikeList.length,
                    housesUsed,
                    maxHouses: MAX_CASAS_EM_USO,
                    housesTotal: houseList.length,
                    bestHouseId: bestHouseAvailable?.id ?? null,
                    bestHouseName,
                    craftableBikes: Math.floor(bikeFragCount / 5),
                    craftableHouses: Math.floor(houseFragCount / 5),
                    craftableSets,
                    bikeRates: BICICLETA_VELOCIDADE,
                    houseRates: CASA_XP_SHARE,
                    houseXp: lite ? [] : summarizeHouseXpShare(state),
                },
                evolutionDexReady,
                pvpMeta: {
                    passivesActive: serverNowSnap >= PASSIVAS_DESDE_MS,
                    passivesSince: PASSIVAS_DESDE_MS,
                    team: pvpTeam,
                    savedTeamIds: Array.isArray(tracker.pvp?.time) ? tracker.pvp.time : null,
                    autoTeamEnabled: Boolean(config.pvpAutoTeam),
                    autoTeamStatus: config.pvpAutoTeam && !config.economyPingOnly
                        ? tracker.pvp?.autoTeamStatus ?? { phase: 'loading', members: [] } : null,
                    casas: tracker.pvp?.casas ?? state?.pvp?.casas ?? state?.pvpFormacao?.casas ?? {},
                    rankIntel: pvpRankIntel,
                    keepAlive: { enabled: config.pvpKeepAlive === true, hours: config.pvpKeepAliveHours, queued: Boolean(tracker.pvp?.keepAliveIn && tracker.pvp?.na) },
                    monthly: pvpMonthly,
                    monitor: pvpMonitorIntel,
                    modeFormations: {
                        ginasio: memoDerived('pvpGinasio', derivedSig, () => buildPvpFormationForMode(state, 'ginasio', advisorSpecies?.byId), { background: true, fallback: null }),
                        guerra: memoDerived('pvpGuerra', derivedSig, () => buildPvpFormationForMode(state, 'guerra', advisorSpecies?.byId), { background: true, fallback: null }),
                        padrao: memoDerived('pvpPadrao', derivedSig, () => buildPvpFormationForMode(state, 'padrao', advisorSpecies?.byId), { background: true, fallback: null }),
                    },
                    lastTreinoResult,
                    guildBoostPct,
                    guildBoostUntil,
                },
                raidDetail: {
                    enrolled: Boolean(raidRaw?.eu?.inscrito ?? raidRaw?.inscrito),
                    hasToken: Number(state?.items?.[70000] || 0) >= 1,
                    fichas: raidDetailState?.fichas ?? null,
                    info: raidDetailState?.info ?? null,
                    confirmedIds: raidRaw?.eu?.equipeIds ?? [],
                    teamDeadline: raidRaw?.edicao?.equipeAte ?? null,
                    suggestedTeam: memoDerived('raidTeam', `${derivedSig}|${config.raidPinnedIds.join(',')}|${raidBossFor(getSyncedNowMs())?.dia ?? ''}`, () =>
                        selectBestRaidTeam(allPokemons, advisorSpecies?.byId, 5, config.raidPinnedIds, raidBossFor(getSyncedNowMs()), poderNaRaid), { background: true, fallback: [] }),
                },
                guildRaid: computeGuildRaidIntel((guildRaidState || state?.guild) ? { ...(state?.guild || {}), ...(guildRaidState || {}) } : null, serverNowSnap),
                ownListings: ownListingsIntel,
                wikiEconomy: wikiEconomyState,
                probGuide,
                sessionRolls: memoDerived('sessionRolls', String(sessionCapturedRollsSeq), () => summarizeSessionRolls(sessionCapturedRolls)),
                sessionHighlights: { ...sessionHighlights },
                lootLeverage,
                teamBuilder: teamBuilderSnap,
                probAlerts,
                activeStatsMeta: active ? {
                    id: active.id,
                    name: active.nome || active.name || catalog.pokemonNames?.[active.speciesId] || `#${active.speciesId ?? '?'}`,
                    level: Number(active.level ?? active.nivel ?? 0),
                    starter: Boolean(active.starter),
                    xp: Number(active.xp ?? active.exp ?? 0) || null,
                    xpNext: Number(active.xpNext ?? active.xpMax ?? active.expMax ?? 0) || null,
                    evolveLevel: Number(activeEsp?.evolveLevel || 0) || null,
                    evolveToName: activeEsp?.evolvesToId ? (advisorSpecies?.byId?.get(Number(activeEsp.evolvesToId))?.name || catalog.pokemonNames?.[activeEsp.evolvesToId] || null) : null,
                    xpGoals: computeXpGoalProjection({
                        level: Number(active.level ?? active.nivel ?? 1),
                        curXp: Number(active.xp ?? active.exp ?? 0),
                        xpNext: Number(active.xpNext ?? active.xpMax ?? active.expMax ?? 0),
                        trainerLevel,
                        starter: Boolean(active.starter),
                        evolveLevel: Number(activeEsp?.evolveLevel || 0),
                        evolveToName: activeEsp?.evolvesToId ? (advisorSpecies?.byId?.get(Number(activeEsp.evolvesToId))?.name || catalog.pokemonNames?.[activeEsp.evolvesToId] || null) : null,
                        xpPerHour: hours > 0 ? Math.round(stats.xpGained / hours) : 0,
                    }),
                    potencia: activePot,
                    potenciaMult: potMults[Math.max(0, Math.min(4, Math.round(activePot) - 1))] ?? 1,
                    baseSpeed,
                    ivSpeed,
                    speedCdrPct: baseSpeed > 0 ? Number(descontoDoSpeedPct(baseSpeed, ivSpeed).toFixed(2)) : 0,
                    maxSpeedCdrPct: baseSpeed > 0 ? Number(potencialDoSpeed(baseSpeed).toFixed(2)) : 7,
                    refino: active.refino || null,
                    nextRefine: sugerirProximoRefino(active.refino),
                    tmElemental: Boolean(active.tmElemental || active.zmove || active.zMove),
                    tmFisico: Boolean(active.tmFisico ?? active.fisico),
                } : null,
                claimPending: {
                    pass: passCanClaim,
                    sacrifice: sacCanClaim,
                    affiliate: affCanClaim,
                    count: Number(passCanClaim) + Number(sacCanClaim) + Number(affCanClaim),
                },
            };

        const rankedGuideSlice = !lite && Array.isArray(huntGuideRanking?.ranked) ? huntGuideRanking.ranked.slice(0, 15) : [];
        const huntGuideOut = huntGuideStatus || rankedGuideSlice.length ? { ...huntGuideStatus, ranked: rankedGuideSlice } : null;
        if (huntGuideOut) delete huntGuideOut.extensionSignature;
        const farmAlertData = state && isOnlineSnap && (config.farmAlerts?.loss || config.farmAlerts?.lowStock
            || config.farmAlerts?.emptyStock || config.farmAlerts?.blocked) ? (() => {
                const ballId = config.restockEnabled ? resolveRestockBallId(config, state.gold, huntLevel, catalog.ballPrices) : null;
                const restock = tracker.lastRestockReport;
                return {
                    ballId,
                    ballQty: ballId && state.balls ? Number(state.balls[ballId] || 0) : null,
                    ballUse: { ...stats.ballUses },
                    restockBlocked: Boolean(config.restockEnabled && restock?.blockedByGold && now - restock.at <= 120_000),
                };
            })() : null;

        const farmIdle = isOnlineSnap && config.farmAlerts?.idle ? farmIdleReason({
            state,
            team: teamPokes,
            inActivity: isInTimedActivity(state),
            centerChosen: tracker.manualCenter === true && tracker.centerAssumed !== true,
            arenaAt: tracker.arenaAt,
            now,
        }) : null;

        return {
            version: APP_VERSION,
            auction: auction.snapshot(),
            status,
            autoPause: status === 'paused' ? autoPause : null,
            lastGameDataAt: lastMsgAt || null,
            farmAlertData,
            farmIdle,
            mode: connectionMode,
            lastError,
            modeWarnings,
            gameAutomations,
            nativeHeal: describeNativeHeal(tracker),
            campoFeedDegraded,
            loginInProgress,
            browserProfile: activeExistingProfile?.name || null,
            browserProfileSetting: normalizedProfileSetting,
            browserProfileIdentity: activeExistingProfile?.id || '',
            browserAutomaticProfileIdentity: getExistingProfile('')?.id || '',
            browserProfiles: lite ? [] : buildBrowserProfileOptions(),
            huntGuide: huntGuideOut,
            collection: collectionSnap,
            gameIntel,
            featureTips: getFeatureTips({
                now, state, online: isOnlineSnap, hours, lives: liveSnap,
                outland: inOutland ? { current: rawOutlandTier, suggested: suggestedOutland?.tier ?? null } : null,
            }),
            xpTrainer: {
                ...xpTrainerPlan.summary,
                enabled: Boolean(config.trainerEnabled),
                teamPreview: config.trainerEnabled && config.trainerUseTeamSlots ? trainerTracker.teamPreview ?? null : null,
                trainerTeamSwapPending: Boolean(trainerTracker.trainerTeamSwapPending),
                expShareReadyAt: trainerTracker.lastExpShareAt ? trainerTracker.lastExpShareAt + 60_000 : null,
                availablePokemons,
            },
            automationWait: { capture: captureWait, restock: restockWait },
            restockActivity: tracker.lastRestockReport ? {
                at: tracker.lastRestockReport.at,
                blockedByGold: tracker.lastRestockReport.blockedByGold,
                reserveGold: tracker.lastRestockReport.reserveGold,
                requests: tracker.lastRestockReport.requests?.map((action) => ({ name: describeShopBuy(action), qty: action.qty })) || [],
            } : null,
            sniper: {
                enabled: Boolean(config.sniperEnabled),
                hideLotteryPopup: config.sniperHideLotteryPopup !== false,
                intervalSec: Number(config.sniperIntervalSec || 30),
                minGoldReserve: Number(config.sniperMinGoldReserve || 0),
                minOrbsReserve: Number(config.sniperMinOrbsReserve || 0),
                spentToday: spendLedger.spentOn(getSyncedNowMs()),
                gold: Number(state?.gold || 0),
                orbs: Number(state?.orbs || 0),
                rules: enrichedSniperRules,
                recentHits: sniperRecentHits,
                catalogVersion,
                marketItems: includeCatalogs ? (catalog.marketItems || []) : undefined,
                marketSpecies: includeCatalogs ? marketSpeciesList : undefined,
            },
            advisor: advisorLists ? buildAdvisorSnapshot(state) : buildAdvisorLite(state),
            session: session ? {
                nick: session.nick,
                contaId: payload?.contaId ?? null,
                provedor: session.provedor ?? payload?.provedor ?? null,
                dispositivo: session.dispositivo ?? null,
                source: session.source ?? null,
                exp: payload?.exp ?? null,
            } : null,
            trainer: {
                nick: state?.nick || session?.nick || '-',
                level: Number(state?.level || 0),
                gold: Number(state?.gold || 0),
                diamonds: Number(state?.diamonds || 0),
                huntSlug: currentSlug,
                activeHuntName: state?.noCentro ? null : (state?.torre
                    ? `Torre · Andar ${Number(state.torre.andar || 1)}/${Number(state.torre.alvo || 10)}`
                    : (state?.huntSlug ? catalog.huntNames?.[state.huntSlug] || state.huntSlug : null)),
                huntName: state?.torre
                    ? `Torre · Andar ${Number(state.torre.andar || 1)}/${Number(state.torre.alvo || 10)}`
                    : (currentSlug ? (catalog.huntNames?.[currentSlug] || currentSlug) : '-'),
                huntArea: state?.torre ? 'torre' : (currentHuntInfo?.area || ''),
                huntFocus: huntFocusInfo.focus,
                huntFocusLabel: huntFocusInfo.label,
                inTower: Boolean(state?.torre),
                noCentro: Boolean(state?.noCentro),
                combatLockMs,
                huntSwapLockMs,
                centroLivreAt: combatLockMs > 0 ? now + combatLockMs : 0,
                trocaHuntLivreAt: huntSwapLockMs > 0 ? now + huntSwapLockMs : 0,
                canGoCenter: isOnlineSnap && !state?.torre && (Boolean(state?.noCentro) || (Boolean(currentSlug) && combatLockMs === 0)),
                canSwapHunt: isOnlineSnap && !state?.torre && combatLockMs === 0 && huntSwapLockMs === 0,
                pendingHuntSlug,
                pendingHuntName: pendingHuntSlug ? (catalog.huntNames?.[pendingHuntSlug] || pendingHuntSlug) : null,
                requestedHunt: manualHuntRequest && {
                    name: catalog.huntNames?.[manualHuntRequest.slug] || manualHuntRequest.slug,
                    awaiting: now < manualHuntRequest.expiresAt,
                },
                vip: Boolean(state?.loja?.vip),
                economyActive,
            },
            activePokemon: active ? {
                id: active.id,
                speciesId: Number(active.speciesId || 0),
                spriteDex: resolvePokemonSpriteDex(active.speciesId, active.nome || active.name || catalog.pokemonNames?.[active.speciesId] || '', catalog.pokemonDexByName) || null,
                name: active.nome || active.name || catalog.pokemonNames?.[active.speciesId] || `#${active.speciesId ?? '?'}`,
                level: Number(active.level || 0),
                starter: Boolean(active.starter),
                hp: Number(active.hp) || 0,
                maxHp: Math.max(1, Number(active.maxHp) || 1),
                hpPercent: Math.max(0, Math.min(100, Math.round(((Number(active.hp) || 0) / Math.max(1, Number(active.maxHp) || 1)) * 100))),
                shiny: Boolean(active.shiny),
                xp: active.xp == null && active.exp == null ? null : Number(active.xp ?? active.exp),
                xpNext: Number(active.xpNext ?? active.xpMax ?? active.expMax ?? 0) || null,
                evolveLevel: Number(activeEsp?.evolveLevel || 0) || null,
                evolveToName: activeEsp?.evolvesToId ? (advisorSpecies?.byId?.get(Number(activeEsp.evolvesToId))?.name || catalog.pokemonNames?.[activeEsp.evolvesToId] || null) : null,
            } : null,
            inventory: {
                balls: {
                    1: Number(state?.balls?.[1] || 0),
                    2: Number(state?.balls?.[2] || 0),
                    3: Number(state?.balls?.[3] || 0),
                    4: Number(state?.balls?.[4] || 0),
                    5: Number(state?.balls?.[5] || 0),
                },
                items: {
                    [ITEM_IDS.SMALL_POTION]: Number(state?.items?.[ITEM_IDS.SMALL_POTION] || 0),
                    [ITEM_IDS.GREAT_POTION]: Number(state?.items?.[ITEM_IDS.GREAT_POTION] || 0),
                    [ITEM_IDS.ULTRA_POTION]: Number(state?.items?.[ITEM_IDS.ULTRA_POTION] || 0),
                    [ITEM_IDS.HYPER_POTION]: Number(state?.items?.[ITEM_IDS.HYPER_POTION] || 0),
                    [ITEM_IDS.ULTIMATE_POTION]: Number(state?.items?.[ITEM_IDS.ULTIMATE_POTION] || 0),
                    [ITEM_IDS.REVIVE]: Number(state?.items?.[ITEM_IDS.REVIVE] || 0),
                    [ITEM_IDS.MAX_REVIVE]: Number(state?.items?.[ITEM_IDS.MAX_REVIVE] || 0),
                    [ITEM_IDS.GOLDEN_POTION]: Number(state?.items?.[ITEM_IDS.GOLDEN_POTION] || 0),
                },
            },
            stats: {
                ...stats,
                uptimeSec,
                xpPerHour: hours > 0 ? Math.round(stats.xpGained / hours) : 0,
                xpTrainerPerHour: hours > 0 ? Math.round(stats.xpTrainerGained / hours) : 0,
                levelsGained: trackLevelsGained(state),
                goldPerHour: hours > 0 ? Math.round(stats.goldGained / hours) : 0,
                netGold,
                netGoldPerHour: hours > 0 ? Math.round(netGold / hours) : 0,
                killsPerMin: mins > 0 ? Number((stats.kills / mins).toFixed(2)) : 0,
                avgKillSec,
                capturePerKillPct,
                killsPerCapture,
                ballsPerCapture,
                catchPerBallPct,
                potionsPerHour: hours > 0 ? Number((stats.heals / hours).toFixed(1)) : 0,
                revivesPerHour: hours > 0 ? Number((stats.revivesUsed / hours).toFixed(1)) : 0,
            },
            drops: {
                focus: huntFocusInfo.focus,
                focusLabel: huntFocusInfo.label,
                total: visibleTotal,
                allTotal: stats.dropsTotal,
                rareCount: stats.rareDropsCount,
                hiddenCategories: [...hiddenCats],
                hiddenItems: [...hiddenItems],
                featured: featuredDrops,
                recent: visibleRecent,
                recentRare: recentRareDrops.slice(0, 15),
            },
            config: safeConfig,
            automation: {
                autoPotion: Boolean(state?.automation?.autoPotion),
                autoRevive: Boolean(state?.automation?.autoRevive),
                autoVoltarHunt: Boolean(state?.automation?.autoVoltarHunt),
                potionIds: Array.isArray(state?.automation?.potionIds) ? state.automation.potionIds.map(Number) : [],
                hpLimiar: Number(state?.automation?.hpLimiar || 0),
            },
            lives: liveSnap,
            vote: (() => {
                const remMs = getVoteRemainingMs(now);
                return {
                    checkedAt: voteState.checkedAt,
                    ativo: voteState.ativo,
                    available: Boolean(voteState.ativo && remMs === 0 && voteState.url),
                    remainingMs: remMs,
                    availableAt: remMs > 0 ? now + remMs : 0,
                    votos: voteState.votos,
                    noPar: voteState.noPar,
                    votosPorDiamante: voteState.votosPorDiamante,
                    porPar: voteState.porPar,
                    diamantes: voteState.diamantes,
                    url: voteState.url,
                    identificador: voteState.identificador,
                    error: voteState.error,
                };
            })(),
            hunts: includeHunts ? catalog.huntsList : undefined,
            huntsCount: catalog.huntsList.length,
            logs: logs.length > (lite ? 30 : 100) ? logs.slice(lite ? -30 : -100) : [...logs],
            recentShinies: [...recentShinies],
            ownShinies: [...ownShinies],
            missedShinies: [...missedShinies],
            collectionCatches: recentCollectionCatches.slice(0, 20),
            recentCatches: recentCatches.slice(0, 20),
        };
    };

    const attachExternalBridge = (bridge, { waitForWelcome = true } = {}) => {
        if (disposed || !bridge) return null;
        runtimeStore.clearPause();
        clearReconnectTimer();
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'switching to embedded webview');
        connectionMode = 'browser-bridge';
        economyActive = false;
        field.reset();
        status = waitForWelcome ? 'connecting' : 'bridge';
        lastError = null;
        if (!stats.startedAt) stats.startedAt = nowFn();
        activeBridge = bridge;
        bridge.setGameAutomations?.(config.useGameAutomations === true);
        ensureHuntGuideTimer();
        resumeLives();
        pushLog('info', 'Navegador embutido conectado. Aguardando jogo carregar...');
        return {
            onFrame: (raw) => {
                if (disposed || connectionMode !== 'browser-bridge' || activeBridge !== bridge) return;
                try {
                    handleMessage(raw);
                } catch {
                    // protege ipcOn contra frame malformado
                }
            },
            // Aqui quem fecha é o Hub, a pedido da pessoa; só a queda repetida do jogo conta como parada sozinha.
            onDetach: ({ crashed = false } = {}) => {
                if (disposed || activeBridge !== bridge) return;
                auction.interrupt('o jogo foi fechado');
                closeBridgeQuietly();
                connectionMode = 'headless';
                if (status === 'bridge' || status === 'connecting') {
                    setPaused(crashed ? 'game-crashed' : '');
                    pushLog('info', 'Navegador embutido desconectado.');
                }
            },
        };
    };

    const getRawSession = () => {
        if (!session) {
            try { loadSession(false); } catch { return null; }
        }
        return session?.token && session?.nick
            ? {
                nick: session.nick,
                token: session.token,
                provedor: session.provedor || null,
                dispositivo: session.dispositivo || null,
            }
            : null;
    };

    const getLiveCredentials = () => ({
        twitchToken: config.liveTwitchToken || '',
        twitchDeviceId: config.liveTwitchDeviceId || '',
        kickToken: config.liveKickToken || '',
    });

    const applySupportReferral = async (expectedNick) => {
        const token = session?.token;
        if (config.useGameAutomations || !token || !expectedNick || session.nick !== expectedNick || disposed || loginInProgress) {
            return { ok: false, outcome: 'unavailable' };
        }
        const request = (path, body = {}) => (options.fetch || globalThis.fetch)(`https://pokeidle.io/affiliate/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...body, token }),
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
        });
        try {
            const response = await request('me');
            if (!response.ok) return { ok: false, outcome: 'unavailable' };
            const status = await response.json();
            if (session?.token !== token || session.nick !== expectedNick || disposed || loginInProgress) {
                return { ok: false, outcome: 'unavailable' };
            }
            if (status?.indicadoPor) return { ok: true, outcome: 'existing' };
            if (typeof status?.podeAplicar !== 'boolean') return { ok: false, outcome: 'unavailable' };
            if (status?.podeAplicar !== true) return { ok: true, outcome: 'ineligible' };
            const applied = await request('aplicar', { code: POKEIDLE_REFERRAL_CODE });
            if (applied.ok) return { ok: true, outcome: 'applied' };
            const outcome = applied.status >= 400 && applied.status < 500 ? 'rejected' : 'unavailable';
            return { ok: false, outcome };
        } catch {
            return { ok: false, outcome: 'unavailable' };
        }
    };

    let autoReferralAttempt = null;
    const maybeApplySupportReferral = () => {
        const { nick, token } = session || {};
        const connectedNick = merger.getState()?.nick;
        if (!options.autoApplySupportReferral || !token || !nick || !connectedNick || disposed || loginInProgress
            || !['connected', 'bridge'].includes(status) || connectedNick.toLowerCase() !== nick.toLowerCase()) return;
        if (autoReferralAttempt?.token === token && (autoReferralAttempt.pending || nowFn() < autoReferralAttempt.retryAt)) return;
        const attempt = { token, pending: true, retryAt: nowFn() + 60_000 };
        autoReferralAttempt = attempt;
        void applySupportReferral(nick).then(({ outcome }) => {
            attempt.pending = false;
            if (outcome !== 'unavailable') attempt.retryAt = Infinity;
            if (!disposed && session?.token === token && outcome === 'applied') {
                pushLog('info', 'Código de apoiador aplicado em Indique & Ganhe.');
            }
        });
    };

    const syncWebviewSession = (rawObj) => {
        try {
            const parsed = parseImportedSessionInput(rawObj);
            if (session?.token === parsed.token && session?.nick === parsed.nick) return false;
            const cacheTarget = options.sessionFile ? resolve(options.sessionFile) : resolve(cwd, '.pokebot-session.json');
            saveSessionCache(cacheTarget, parsed);
            session = {
                ...parsed,
                payload: decodeJwtPayload(parsed.token),
                source: 'webview',
                cachePath: cacheTarget,
            };
            pushLog('ok', `Sessão de ${parsed.nick} sincronizada do navegador embutido.`);
            maybeApplySupportReferral();
            return true;
        } catch {
            return false;
        }
    };

    const stop = () => {
        // Amostra da hunt em andamento (até 5 min): sem isto, fechar o app a descartava
        try {
            flushHuntSample(nowFn(), null, { clear: true });
            if (!options.huntHistoryStore) huntHistoryStore.flush?.(); // o compartilhado é gravado por quem o criou
        } catch { /* ignore */ }
        disposed = true;
        gameSwitch.clear();
        auction.stop();
        runtimeStore.flush();
        if (loginAbortCtrl) {
            try {
                loginAbortCtrl.abort();
            } catch {
                // ignora erro ao abortar login
            }
            loginAbortCtrl = null;
        }
        liveBridge.dispose();
        clearVoteTimers();
        if (options.headlessHuntGuide === undefined) {
            try { headlessHuntGuide?.dispose?.(); } catch { /* ignore */ }
        }
        clearHuntFlushTimer();
        clearStartupTimers();
        clearCaptureReaction();
        clearPanelQueryTimer();
        clearHumanWakeupTimer();
        clearCampoDrainTimer();
        clearTrainerCenterReturnTimer();
        clearSniperTimers();
        clearTimeout(cancelBatchTimer);
        clearTimeout(towerChoiceTimer);
        clearInterval(sniperPendingTimer);
        sniperPendingTimer = null;
        clearAdvisorTimers();
        clearPublicSheetWaits();
        planCache.clear();
        derivedMemo.clear();
        derivedPending.clear();
        publicSheetCache.clear();
        pendingShinies.clear();
        seenShinySlots.clear();
        pendingGuideCheck = null;
        advisorCache = { at: 0, key: '', value: null };
        try { marketBase.save(); } catch { /* ignore */ }
        pendingHuntSlug = null;
        manualHuntRequest = null;
        clearReconnectTimer();
        closeBridgeQuietly();
        closeSocketQuietly(1000, 'shutdown');
        status = 'disconnected';
    };

    return {
        start,
        startOnBoot,
        reconnect,
        pause,
        attachBrowser,
        attachExternalBridge,
        getRawSession,
        getLiveCredentials,
        noteLiveChestClaimed: (channel, source) => liveBridge.noteChestClaimed(channel, source),
        noteKickChest: (info) => liveBridge.noteKickChest(info),
        noteLiveWatchSession: (channel, info) => liveBridge.noteWatchSession(channel, info),
        recheckKickFollow: (slug) => liveBridge.recheckKickFollow(slug),
        getMissedShinies: () => [...missedShinies],
        syncWebviewSession,
        openGame,
        openLives,
        openPanel,
        openExternalUrl,
        openVote,
        applySupportReferral,
        refreshVoteStatus,
        goCenter,
        cancelPendingHunt,
        setHunt: asPerson(setHunt),
        updateConfig,
        usesGameAutomations: () => config.useGameAutomations === true,
        triggerAction,
        startLogin,
        importSession,
        importLiveTokens,
        getHunts: () => catalog.huntsList,
        getBrowserProfileIdentity: (setting) => getExistingProfile(setting)?.id || '',
        getSnapshot,
        getSniperCatalogs: () => {
            const state = merger.getState();
            const marketSpecies = getMemoizedMarketSpecies(state);
            const marketItems = catalog.marketItems || [];
            return {
                catalogVersion: `${marketItems.length}:${marketSpecies.length}`,
                marketItems,
                marketSpecies,
            };
        },
        getAdvisor: () => buildAdvisorSnapshot(merger.getState()),
        pricePokemon: (query = {}) => {
            if (!advisorSpecies) {
                try {
                    const cached = marketBase.readSpeciesCache();
                    if (cached) applySpeciesCatalog(cached);
                } catch { /* sem cache */ }
            }
            ensureMarketBase();
            const state = merger.getState();
            const target = query?.pokemonId != null
                ? (state?.pokemons || []).find((p) => String(p.id) === String(query.pokemonId))
                : query;
            if (!target) return null;
            return pricePokemonDetailed(target, marketBase.salesBySpecies(), advisorSpecies, {
                nowMs: getSyncedNowMs(),
                netOf: advisorNetOf(),
            });
        },
        comparePokemon: (candidate = {}) => {
            if (!advisorSpecies) {
                try {
                    const cached = marketBase.readSpeciesCache();
                    if (cached) applySpeciesCatalog(cached);
                } catch { /* sem cache */ }
            }
            ensureMarketBase();
            const state = merger.getState();
            const activePk = (state?.pokemons || []).find((p) => String(p.id) === String(state?.activeId)) || state?.pokemons?.[0] || null;
            const bikeList = Array.isArray(state?.bicicletas?.lista)
                ? state.bicicletas.lista
                : (Array.isArray(state?.bicicletas) ? state.bicicletas : []);
            const eqId = state?.bicicletas?.equipadaId ?? state?.bicicleta?.id ?? state?.bicicletaId ?? null;
            const eqBike = state?.bicicleta || (eqId != null ? bikeList.find((b) => b && String(b.id) === String(eqId)) : null) || bikeList.find((b) => b?.equipada) || null;
            const bikeRarity = eqBike?.rar ?? eqBike?.raridade ?? eqBike?.rarity ?? null;
            return compareCandidatePokemon({
                activePk,
                candidate,
                state,
                welcome: lastWelcome,
                speciesIndex: advisorSpecies,
                salesBySpecies: marketBase.salesBySpecies(),
                speciesById: advisorSpecies?.byId || lastWelcome?.especies || null,
                typeChart: lastWelcome?.tabelaTipos || null,
                diaSazonal: seasonalDayState ?? state?.diaSazonal ?? null,
                bikeRarity,
                captureConfig: config,
                ballPrices: catalog.ballPrices,
                nowMs: getSyncedNowMs(),
            });
        },
        getDemandRadar: () => {
            if (!advisorSpecies) {
                try {
                    const cached = marketBase.readSpeciesCache();
                    if (cached) applySpeciesCatalog(cached);
                } catch { /* sem cache */ }
            }
            ensureMarketBase();
            return computeDemandRadar(marketBase.salesBySpecies(), advisorSpecies, { nowMs: getSyncedNowMs(), limit: 20 });
        },
        /** Lista de preços só com nomes: vendas por espécie e os Pokémon da Coleção e do Depot desta conta. */
        getPriceList: () => {
            if (!advisorSpecies) {
                try {
                    const cached = marketBase.readSpeciesCache();
                    if (cached) applySpeciesCatalog(cached);
                } catch { /* sem cache */ }
            }
            ensureMarketBase();
            const state = merger.getState();
            return {
                ...computePriceList({
                    salesBySpecies: marketBase.salesBySpecies(), speciesIndex: advisorSpecies, pokemons: state?.pokemons || [],
                    locationOf: (pk) => getPokemonLocation(pk, state), busyIds: advisorBusyIds(state),
                    prices: priceBook.all(), nowMs: getSyncedNowMs(), netOf: advisorNetOf(),
                }),
                base: marketBase.stats(),
            };
        },
        setPokemonPrice: ({ key, price } = {}) => priceBook.set(key, price),
        getItemMarket: ({ days = 7 } = {}) => {
            ensureMarketBase();
            const names = { ...advisorItemNames, ...(catalog.itemNames || {}) };
            for (const it of catalog.marketItems || []) if (it?.id && it.name) names[it.id] = it.name;
            return { ...computeItemMarket(marketBase.eachSale, { nowMs: getSyncedNowMs(), days, limit: 30, names }), base: marketBase.stats() };
        },
        simulatePvpLevel: (query = {}) => {
            if (!advisorSpecies) {
                try {
                    const cached = marketBase.readSpeciesCache();
                    if (cached) applySpeciesCatalog(cached);
                } catch { /* sem cache */ }
            }
            void ensureSpeciesCatalog();
            const state = merger.getState();
            const byId = advisorSpecies?.byId || lastWelcome?.especies || null;
            const welcomeById = lastWelcome?.especies || null;
            const lookupSpecIn = (src, numId) => (!src || !numId ? null : (src instanceof Map ? (src.get(numId) || null) : (src[numId] || src[String(numId)] || null)));
            const resolveSpec = (id) => {
                const numId = Number(id);
                const primary = lookupSpecIn(byId, numId);
                const secondary = lookupSpecIn(welcomeById, numId);
                if (!primary) return secondary;
                if (!Array.isArray(primary.attacks) && Array.isArray(secondary?.attacks)) {
                    return { ...primary, attacks: secondary.attacks };
                }
                return primary;
            };
            const accountPokes = Array.isArray(state?.pokemons) ? state.pokemons : [];
            const findAccountPoke = (id) => accountPokes.find((p) => p && String(p.id) === String(id)) || null;
            const pickedA = query?.pokemonId ? findAccountPoke(query.pokemonId) : null;
            const basePoke = pickedA ? { ...pickedA } : {
                speciesId: Number(query?.speciesId || 0),
                level: Math.max(1, Number(query?.level || 1)),
                potencia: Number(query?.potencia || 1),
                quality: Number(query?.quality || 1),
                iv: query?.ivs ? undefined : Number(query?.iv ?? 120),
                ivs: query?.ivs || undefined,
                shiny: Boolean(query?.shiny),
                refino: query?.refino || null,
                tmElemental: query?.tmElemental || null,
                tmFisico: Boolean(query?.tmFisico),
                desmoralizado: Boolean(query?.desmoralizado),
            };
            if (pickedA && query?.desmoralizado === true) {
                basePoke.desmoralizado = true;
            }
            const speciesA = resolveSpec(basePoke.speciesId);
            if (!speciesA) return null;

            let evolveSpecies = null;
            if (query?.simulateFinalEvo && advisorSpecies) {
                const plan = planFinalEvolution(basePoke, advisorSpecies, { pedras: lastWelcome?.pedrasEvolucao || {}, pedrasShiny: lastWelcome?.pedrasShiny || null, itemNames: catalog.itemNames || null, stonePrice: stonePriceOf });
                const finId = Number(plan?.best?.speciesId ?? 0);
                if (finId > 0 && finId !== Number(basePoke.speciesId)) {
                    evolveSpecies = resolveSpec(finId);
                }
            }
            const extraRefVal = Math.max(0, Math.floor(Number(query?.extraRefineAll) || 0));
            const extraRefine = extraRefVal > 0
                ? { hp: extraRefVal, atk: extraRefVal, def: extraRefVal, spAtk: extraRefVal, spDef: extraRefVal }
                : (query?.extraRefine || null);
            const targetLevel = Math.max(1, Math.min(99999, Math.floor(Number(query?.targetLevel || basePoke.level || 100))));

            const simulation = simulatePokemonAtLevel({
                pokemon: basePoke,
                species: speciesA,
                targetLevel,
                extraRefine,
                evolveSpecies,
            });
            let comparison = null;
            let compareName = null;
            if (query?.comparePokemonId) {
                const pickedB = findAccountPoke(query.comparePokemonId);
                const speciesB = pickedB ? resolveSpec(pickedB.speciesId) : null;
                if (pickedB && speciesB) {
                    comparison = comparePokemonPvpAtLevel({
                        pokemonA: basePoke,
                        speciesA,
                        evolveSpeciesA: evolveSpecies,
                        extraRefineA: extraRefine,
                        pokemonB: pickedB,
                        speciesB,
                        targetLevel,
                    });
                    compareName = pickedB?.nome || pickedB?.name || comparison.b.speciesName;
                }
            }
            return {
                ...simulation,
                comparison,
                pokemonName: pickedA?.nome || pickedA?.name || simulation.speciesName,
                compareName,
            };
        },
        previewAutoCollection,
        inspectShiny,
        stop,
    };
}

function readJsonBody(req) {
    return new Promise((resolveBody, rejectBody) => {
        const chunks = [];
        let size = 0;
        let settled = false;
        req.on('data', (chunk) => {
            if (settled) return;
            size += chunk.length;
            if (size > 262_144) {
                settled = true;
                chunks.length = 0;
                rejectBody(new Error('Body muito grande'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                resolveBody({});
                return;
            }
            try {
                resolveBody(JSON.parse(raw));
            } catch {
                rejectBody(new Error('O pedido enviado ao painel não é válido.'));
            }
        });
        req.on('error', (err) => {
            if (settled) return;
            settled = true;
            rejectBody(err);
        });
    });
}

function sendJson(res, statusCode, data) {
    const payload = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
    });
    res.end(payload);
}

/**
 * Sobe o servidor HTTP local do Dashboard Web + API de controle do motor headless.
 * @param {object} [options] Configuracoes de porta, host, autoStart e controlador customizado.
 * @returns {Promise<{ server: object, controller: object, port: number, host: string, url: string, close: () => Promise<void> }>} Instancia pronta.
 */
export async function startGuiServer(options = {}) {
    prepareNodeNetwork();
    const port = options.port ?? 17890;
    const host = options.host || '127.0.0.1';
    const autoStart = options.autoStart !== false;
    const dashboardPath = options.dashboardPath || DEFAULT_DASHBOARD_PATH;

    // Token desta execução: o launcher pode fornecer um (NEXO_API_TOKEN) para falar com o processo filho.
    const apiToken = normalizeProvidedToken(options.apiToken ?? process.env.NEXO_API_TOKEN) || generateApiToken();

    const controller = options.controller || createHeadlessController(options);
    const staticAssetCache = new Map();
    const readCachedAsset = (filePath, encoding = null, fallback = null) => {
        try {
            const { mtimeMs } = statSync(filePath);
            const hit = staticAssetCache.get(filePath);
            if (hit && hit.mtimeMs === mtimeMs && hit.encoding === encoding) return hit.content;
            const content = encoding ? readFileSync(filePath, encoding) : readFileSync(filePath);
            staticAssetCache.set(filePath, { mtimeMs, encoding, content });
            return content;
        } catch {
            staticAssetCache.delete(filePath);
            return fallback;
        }
    };
    const fallbackHtml = '<!doctype html><html><body><h1>PokeBot GUI</h1></body></html>';
    const cachedHtml = readCachedAsset(dashboardPath, 'utf8', fallbackHtml);

    let closePromise = null;
    let server;

    const close = async () => {
        if (closePromise) return closePromise;
        closePromise = (async () => {
            controller.stop();
            await new Promise((res) => {
                if (!server) {
                    res();
                    return;
                }
                const timer = setTimeout(res, 300);
                timer.unref?.();
                server.close(() => {
                    clearTimeout(timer);
                    res();
                });
                server.closeAllConnections?.();
            });
        })();
        return closePromise;
    };

    server = createServer(async (req, res) => {
        try {
        const urlPath = (req.url || '/').split('?')[0];
        const boundPort = server.address()?.port;
        const reqHost = String(req.headers.host || '').toLowerCase();
        const allowedHosts = [`${host.toLowerCase()}:${boundPort}`];
        if (host === '127.0.0.1') allowedHosts.push(`localhost:${boundPort}`);
        if (!allowedHosts.includes(reqHost) ||
            (req.headers.origin && req.headers.origin.toLowerCase() !== `http://${reqHost}`)) {
            sendJson(res, 403, { ok: false, error: 'O painel aceita apenas requisições locais da própria página.' });
            return;
        }

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        if (req.method === 'GET' && urlPath === '/') {
            // Link do painel (?nexo_token=...): troca o token por cookie HttpOnly e limpa a URL.
            const offered = new URL(req.url || '/', 'http://localhost').searchParams.get(TOKEN_QUERY_PARAM);
            if (offered !== null) {
                if (tokensMatch(apiToken, offered)) {
                    res.writeHead(302, {
                        Location: '/',
                        'Set-Cookie': sessionCookie(apiToken, boundPort),
                        'Cache-Control': 'no-store',
                        'Referrer-Policy': 'no-referrer',
                    });
                    res.end();
                    return;
                }
                res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end(UNAUTHORIZED_PAGE);
                return;
            }
            if (!isAuthorized(req, { token: apiToken, port: boundPort })) {
                res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                res.end(UNAUTHORIZED_PAGE);
                return;
            }
            const html = readCachedAsset(dashboardPath, 'utf8', cachedHtml);
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'X-Frame-Options': 'SAMEORIGIN',
                'Referrer-Policy': 'no-referrer',
            });
            res.end(html);
            return;
        }

        if (req.method === 'GET' && urlPath === '/assets/search-picker.js') {
            const content = readCachedAsset(SEARCH_PICKER_ASSET_PATH);
            if (content) {
                res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
                res.end(content);
                return;
            }
        }

        if (req.method === 'GET' && urlPath === '/assets/nexo-pokebot-icon.png') {
            const content = readCachedAsset(DEFAULT_ICON_PNG_PATH);
            if (content) {
                res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
                res.end(content);
                return;
            }
        }

        if (req.method === 'GET' && urlPath === '/favicon.ico') {
            const content = readCachedAsset(DEFAULT_ICON_ICO_PATH);
            if (content) {
                res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Cache-Control': 'public, max-age=3600' });
                res.end(content);
                return;
            }
        }

        if (urlPath.startsWith('/api/') && !isAuthorized(req, { token: apiToken, port: boundPort })) {
            sendJson(res, 401, { ok: false, error: 'Não autorizado: abra o painel pelo link do Nexo PokeBot.' });
            return;
        }

        if (req.method === 'GET' && urlPath === '/api/status') {
            sendJson(res, 200, controller.getSnapshot());
            return;
        }

        if (req.method === 'POST' && urlPath === '/api/action') {
            let body;
            try {
                body = await readJsonBody(req);
            } catch (err) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Pedido inválido' });
                return;
            }
            if (!body || typeof body !== 'object' || Array.isArray(body)) {
                sendJson(res, 400, { ok: false, error: 'O pedido enviado ao painel não é válido.' });
                return;
            }

            const action = String(body?.action || '');
            let ok = true;
            if (action === 'start' || action === 'reconnect') {
                ok = Boolean(controller.reconnect());
            } else if (action === 'pause') {
                controller.pause({ byUser: true });
            } else if (action === 'attach-browser') {
                ok = controller.attachBrowser(body || {});
            } else if (action === 'open-game') {
                ok = await controller.openGame();
            } else if (action === 'play-with-bot') {
                ok = await controller.openGame({ linked: true });
            } else if (action === 'open-lives') {
                ok = await controller.openLives(body.url);
            } else if (action === 'open-vote') {
                ok = await controller.openVote();
            } else if (action === 'refresh-vote') {
                await controller.refreshVoteStatus({ force: true });
                ok = true;
            } else if (action === 'open-live-chat') {
                ok = typeof body.url === 'string' && await controller.openLives(body.url, { chatOnly: true });
            } else if (action === 'open-panel') {
                ok = await controller.openPanel(boundPort, { token: apiToken });
            } else if (action === 'set-hunt') {
                ok = controller.setHunt(body.slug);
            } else if (action === 'go-center') {
                ok = controller.triggerAction('go-center');
            } else if (action === 'cancel-pending-hunt') {
                ok = controller.triggerAction('cancel-pending-hunt');
            } else if (action === 'set-config') {
                controller.updateConfig(body.config || body);
            } else if (action === 'restock-now') {
                ok = controller.triggerAction('restock');
            } else if (action === 'claim-pass') {
                ok = controller.triggerAction('pass');
            } else if (action === 'roll-prey') {
                ok = controller.triggerAction('prey');
            } else if (action === 'heal-now') {
                ok = controller.triggerAction('heal');
            } else if (action === 'reload-session') {
                ok = controller.triggerAction('reload-session');
            } else if (action === 'import-session') {
                const imported = controller.importSession(body || {});
                if (!imported?.ok) {
                    sendJson(res, 400, { ok: false, error: imported?.error || 'Sessão inválida', snapshot: controller.getSnapshot() });
                    return;
                }
                ok = true;
            } else if (action === 'import-live-tokens') {
                const imported = controller.importLiveTokens(body || {});
                if (!imported?.ok) {
                    sendJson(res, 400, { ok: false, error: imported?.error || 'Tokens inválidos', snapshot: controller.getSnapshot() });
                    return;
                }
                ok = true;
            } else if (action === 'cancel-login') {
                ok = controller.triggerAction('cancel-login');
            } else if (action === 'run-lives') {
                ok = controller.triggerAction('run-lives');
            } else if (action === 'refresh-lives') {
                ok = controller.triggerAction('refresh-lives');
            } else if (action === 'reset-stats') {
                ok = controller.triggerAction('reset-stats', body);
            } else if (action === 'refresh-topcatch') {
                ok = controller.triggerAction('refresh-topcatch');
            } else if (action === 'login-twitch') {
                ok = controller.startLogin('twitch', { interactive: body.interactive === true });
            } else if (action === 'login-kick') {
                ok = controller.startLogin('kick', { interactive: body.interactive === true });
            } else if (action === 'login-pokeidle') {
                ok = controller.startLogin('pokeidle', {
                    interactive: body.interactive === true,
                    forceBrowser: body.forceBrowser === true,
                    useReferral: body.useReferral === true,
                });
            } else if (action === 'oauth-login') {
                ok = controller.startLogin(body.provider);
            } else if (action === 'shutdown') {
                sendJson(res, 200, { ok: true, shuttingDown: true });
                setTimeout(() => {
                    close().then(() => {
                        if (typeof options.onShutdown === 'function') options.onShutdown();
                    }).catch(() => {});
                }, 50);
                return;
            } else if (controller.triggerAction(action, body?.payload || body)) {
                ok = true;
            } else {
                sendJson(res, 400, { ok: false, error: `Ação desconhecida: ${action}` });
                return;
            }

            sendJson(res, 200, { ok, snapshot: controller.getSnapshot() });
            return;
        }

        sendJson(res, 404, { ok: false, error: 'Endereço não encontrado' });
        } catch (err) {
            if (!res.headersSent && !res.writableEnded) {
                sendJson(res, 400, { ok: false, error: err?.message || 'Erro ao processar requisicao' });
            } else if (!res.writableEnded) {
                res.end();
            }
        }
    });

    try {
        await new Promise((resolveListen, rejectListen) => {
            server.once('error', rejectListen);
            server.listen(port, host, () => {
                server.removeListener('error', rejectListen);
                resolveListen();
            });
        });
    } catch (err) {
        // Quem chamou tenta outra porta com um controlador novo: este não pode seguir vivo gravando os mesmos arquivos.
        if (!options.controller) controller.stop();
        throw err;
    }

    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    const url = `http://${host}:${actualPort}`;

    if (autoStart) {
        controller.startOnBoot();
    }

    return { server, controller, port: actualPort, host, url, token: apiToken, panelUrl: buildPanelUrl(url, apiToken), close };
}

function openBrowserAppWindow(url, controller = null) {
    const exe = findChromiumExecutable();
    if (exe && existsSync(exe)) {
        const snap = controller?.getSnapshot?.({ includeHunts: false });
        const profileName = snap?.browserProfile || '';
        const args = [];
        if (profileName) args.push(`--profile-directory=${profileName}`);
        args.push(`--app=${url}`);
        const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
        child.unref();
        return true;
    }
    return false;
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isEntrypoint) {
    if (typeof WebSocket !== 'function') {
        throw new Error('Este Nexo PokeBot requer Node.js 22 ou superior.');
    }
    const argv = process.argv.slice(2);
    const accountIndex = argv.indexOf('--account');
    const account = accountIndex === -1 ? 1 : Number(argv[accountIndex + 1]);
    if (!Number.isInteger(account) || account < 1 || account > 4) {
        throw new Error('Use --account com um número de 1 a 4.');
    }
    let port = 17890;
    port += account - 1;
    const portIdx = argv.indexOf('--port');
    if (portIdx !== -1 && argv[portIdx + 1]) {
        const parsed = Number(argv[portIdx + 1]);
        if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    }
    const autoStart = !argv.includes('--no-autostart');
    const openApp = argv.includes('--open-app');
    let parentPid = 0;
    const parentIdx = argv.indexOf('--parent-pid');
    if (parentIdx !== -1 && argv[parentIdx + 1]) {
        const parsedPid = Number(argv[parentIdx + 1]);
        if (Number.isFinite(parsedPid) && parsedPid > 0) parentPid = parsedPid;
    }

    let parentWatchTimer = null;
    const stopAllAndExit = () => {
        if (parentWatchTimer) {
            clearInterval(parentWatchTimer);
            parentWatchTimer = null;
        }
        instance.close().catch(() => {}).then(() => process.exit(0));
    };

    const { dataRoot } = prepareDataRoot({
        legacyRoot: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'),
        log: (msg) => console.log(msg),
    });
    const instance = await startGuiServer({
        port,
        useExistingBrowser: accountIndex !== -1 && account === 1,
        enableBrowserProfilePicker: accountIndex !== -1,
        useEmbeddedBrowser: accountIndex !== -1,
        // Dados fora da pasta do app (que costuma estar no OneDrive): ver data-dir.mjs.
        cwd: account > 1 ? resolve(dataRoot, '.pokebot-accounts', String(account)) : dataRoot,
        ...(account > 1 ? { isolatedAccount: true } : {}),
        autoStart,
        autoLoginOnMissingSession: true,
        onShutdown: () => {
            if (parentWatchTimer) {
                clearInterval(parentWatchTimer);
                parentWatchTimer = null;
            }
            process.exit(0);
        },
    });

    if (parentPid > 0) {
        parentWatchTimer = setInterval(() => {
            try {
                process.kill(parentPid, 0);
            } catch {
                stopAllAndExit();
            }
        }, 5000);
        parentWatchTimer.unref?.();
    }

    console.log(`[Nexo PokeBot] Painel ativo em ${instance.panelUrl} (o link muda a cada execução)`);
    if (openApp) {
        openBrowserAppWindow(instance.panelUrl, instance.controller);
    }

    process.on('SIGINT', stopAllAndExit);
    process.on('SIGTERM', stopAllAndExit);
}

/**
 * Acha o nome do rank do PvP (ex.: Diamante) no estado do jogo. O campo muda de nome conforme a versão do servidor,
 * então olha os nomes conhecidos e, depois, qualquer chave de texto que lembre rank, tier, liga ou divisão.
 * Números e valores sem letras ficam de fora (PR e posição não são nome de rank).
 * @param {object} pvp Estado do PvP do jogo.
 * @returns {string|null}
 */
function pickPvpRankLabel(pvp) {
    if (!pvp || typeof pvp !== 'object') return null;
    const text = (v) => {
        if (typeof v === 'string') return /[A-Za-z\u00C0-\u024F]/.test(v) && v.trim().length <= 24 ? v.trim() : null;
        if (v && typeof v === 'object') {
            for (const k of ['nome', 'name', 'label', 'titulo', 'rotulo']) {
                const t = text(v[k]);
                if (t) return t;
            }
        }
        return null;
    };
    for (const k of ['tierNome', 'tierName', 'rankNome', 'rankName', 'ligaNome', 'liga', 'league', 'tier', 'rank', 'divisao', 'division']) {
        const t = text(pvp[k]);
        if (t) return t;
    }
    for (const [k, v] of Object.entries(pvp)) {
        if (/tier|rank|liga|league|divis/i.test(k) && !/escudo|shield|pos|decay|since|at$/i.test(k)) {
            const t = text(v);
            if (t) return t;
        }
    }
    return null;
}
