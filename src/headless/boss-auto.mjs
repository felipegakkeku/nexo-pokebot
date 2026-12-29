// Auto-Boss: usa o botão "Desafiar" da tela de Boss, uma luta por vez, sem ligar a repetição VIP do jogo.
import { towerTokenReserve } from './tower-engine.mjs';
import { selectBestAutoBoss } from './pvp-meta.mjs';

export const BOSS_TOKEN_RESERVE_DEFAULT = 10; // o que a Torre inteira custa
const BETWEEN_FIGHTS_MS = 12_000; // o jogo pede 10 s entre uma luta e outra
const REFUSAL_MS = 15_000; // sem entrar nesse tempo, o jogo recusou
const MAX_REFUSALS = 2;
const REST_MS = 30 * 60_000;
const PENDING_MS = 3 * 60_000;
const CENTER_RETRY_MS = 5_000;
const MAX_PENALTY = 2; // a partir daqui a tela pinta o aviso da equipe de vermelho

/** Boss Tokens que o Auto-Boss não gasta: a maior entre a reserva dele, a da Torre e a da Raid. */
export function bossTokenReserve(config = {}, raid = null, nowMs = Date.now()) {
    const own = Number(config?.autoBossReserveTokens ?? BOSS_TOKEN_RESERVE_DEFAULT);
    return Math.max(0, Number.isFinite(own) ? Math.floor(own) : BOSS_TOKEN_RESERVE_DEFAULT, towerTokenReserve(config, raid, nowMs));
}

/** Quanto a equipe apanha a mais neste boss, pela conta que a tela mostra (1 = sem penalidade). */
export function bossTeamPenalty(state, boss) {
    const teamLevel = Number(boss?.teamLevel);
    const ideal = Number(boss?.equipeIdeal);
    if (!(teamLevel > 0) || !(ideal > 0)) return 1;
    const strength = (Array.isArray(state?.pokemons) ? state.pokemons : [])
        .filter((pk) => pk && pk.slot != null)
        .reduce((sum, pk) => sum + Math.min(1, (Number(pk.level) || 0) / teamLevel), 0);
    return 3 ** Math.max(0, ideal - strength);
}

/** A pessoa escolheu uma hunt no meio da série: o Auto-Boss sai da frente por 30 minutos. */
export function pauseAutoBoss(tracker, nowMs = Date.now()) {
    if (!tracker.bossPendingEntry && !tracker.bossFight) return;
    tracker.bossPendingEntry = null;
    tracker.bossFight = null;
    if (tracker.autoBossDay) tracker.autoBossDay.until = Math.max(tracker.autoBossDay.until, nowMs + REST_MS);
}

function pickBoss(state, bossRotation, config) {
    const regions = (bossRotation?.regions || [])
        .map((region) => ({ ...region, bosses: (region.bosses || []).filter((b) => b?.key && bossTeamPenalty(state, b) < MAX_PENALTY) }))
        .filter((region) => region.bosses.length > 0);
    const best = selectBestAutoBoss({ regions }, state.level ?? 0, config.autoBossPrize || 'mega');
    return best ? regions.flatMap((region) => region.bosses).find((b) => b.key === best.key) ?? null : null;
}

const winsOf = (state, key) => Number(state?.boss?.vitorias?.[key]) || 0;

function teamReady(state) {
    const team = (Array.isArray(state.pokemons) ? state.pokemons : []).filter((pk) => pk && pk.slot != null);
    return team.length > 0 && team.every((pk) => pk.morto !== true && Number(pk.maxHp) > 0 && Number(pk.hp) >= Number(pk.maxHp));
}

function busyElsewhere(state, tracker, nowMs) {
    return Boolean(
        state.torre || state.mistico || state.casa?.dentro || state.safari?.dentro
        || Number(state.safari?.ate ?? state.safari?.fim ?? state.safari?.prazo ?? 0) > nowMs
        || tracker.towerPendingEntry || tracker.trainerTeamSwapPending
        || Number(tracker.pendingTimedEntryUntil || 0) > nowMs
    );
}

/**
 * Leva a conta ao Centro, espera a cura e desafia o boss escolhido até sobrar só a reserva de Boss Tokens.
 * Uma derrota (ou sair da arena) encerra o dia: a entrada não volta. Avisos saem por `tracker.bossNotice`.
 * Enquanto `tracker.bossPendingEntry` existe, a volta automática à hunt espera.
 * @returns {Array<object>} Ações WS (`centro.ir` ou `boss.entrar`).
 */
export function evaluateAutoBoss(state, { bossRotation = null, raid = null, config = {}, tracker = {}, nowMs = Date.now(), combatLockMs = 0, hasCatchPriority = false, humanPace = null } = {}) {
    if (!state) return [];
    // state.boss.auto é a repetição do próprio jogo, ligada pela pessoa: o Nexo não entra no meio.
    if (config.autoBossEnabled !== true || state.boss?.auto || !bossRotation) {
        tracker.bossPendingEntry = null;
        tracker.bossFight = null;
        return [];
    }

    const day = bossRotation.dayKey;
    if (!tracker.autoBossDay || tracker.autoBossDay.day !== day) tracker.autoBossDay = { day, until: 0, refusals: 0, told: false };
    const today = tracker.autoBossDay;
    const stop = (until, notice) => {
        tracker.bossPendingEntry = null;
        tracker.bossFight = null;
        today.until = until;
        if (notice) tracker.bossNotice = notice;
        return [];
    };

    const fight = tracker.bossFight;
    if (state.boss?.arena) {
        if (fight) {
            fight.inside = true;
            fight.endedAt = 0;
            today.refusals = 0;
        } else {
            tracker.manualBossAt = nowMs; // luta aberta pela pessoa: o jogo pede a mesma espera depois dela
        }
        tracker.bossPendingEntry = null;
        return [];
    }
    if (fight && !fight.inside) {
        if (nowMs - fight.sentAt < REFUSAL_MS) return [];
        today.refusals += 1;
        tracker.bossFight = null;
        if (today.refusals >= MAX_REFUSALS) {
            today.refusals = 0;
            return stop(nowMs + REST_MS, 'Auto-Boss: o jogo não abriu a luta 2 vezes seguidas. Nova tentativa em 30 minutos.');
        }
    } else if (fight) {
        if (!fight.endedAt) {
            fight.endedAt = nowMs;
            fight.waitMs = humanPace?.enabled ? humanPace.bossBetweenFights(BETWEEN_FIGHTS_MS) : BETWEEN_FIGHTS_MS;
            tracker.bossPendingEntry = { requestedAt: nowMs };
        }
        const waitMs = Math.max(11_000, Number(fight.waitMs) || BETWEEN_FIGHTS_MS);
        if (nowMs - fight.endedAt < waitMs) return [];
        const won = Number(tracker.bossWonAt || 0) >= fight.sentAt || winsOf(state, fight.key) > fight.wins;
        if (!won) return stop(Infinity, 'Auto-Boss: a luta terminou sem vitória. Ele só volta depois da troca das 18h, para não gastar mais Boss Tokens.');
        tracker.bossFight = null;
    }

    if (nowMs < today.until) {
        tracker.bossPendingEntry = null;
        return [];
    }
    const pending = tracker.bossPendingEntry;
    if (!pending && !fight && humanPace?.enabled) {
        const dayStartMs = Number(bossRotation.nextAt) > 0
            ? Number(bossRotation.nextAt) - 86_400_000
            : (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
                ? Date.parse(`${day}T00:00:00Z`) - 3 * 3_600_000
                : NaN);
        const offsetMs = humanPace.dailyWindowOffset('bossDay', String(day || 'default'));
        if (Number.isFinite(dayStartMs) && nowMs >= dayStartMs && nowMs - dayStartMs < offsetMs) {
            return [];
        }
    }
    if (tracker.manualCenter || busyElsewhere(state, tracker, nowMs)) {
        tracker.bossPendingEntry = null;
        return [];
    }
    if (pending && nowMs - pending.requestedAt > PENDING_MS) {
        return stop(nowMs + REST_MS, 'Auto-Boss: a equipe não ficou pronta no Centro em 3 minutos. Nova tentativa em 30 minutos.');
    }

    const boss = pickBoss(state, bossRotation, config);
    const cost = Number(boss?.entrada?.qtd);
    const reserve = bossTokenReserve(config, raid, nowMs);
    const tokens = Math.floor(Number(state.items?.[boss?.entrada?.itemId]) || 0);
    if (!boss || !(cost > 0) || tokens - cost < reserve) {
        tracker.bossPendingEntry = null;
        if (!today.told && state.items && state.level != null) {
            today.told = true;
            tracker.bossNotice = boss
                ? `Auto-Boss: a conta tem ${tokens} Boss Tokens e guarda ${reserve}. Ele espera até sobrar.`
                : 'Auto-Boss: nenhum boss com o prêmio escolhido combina com o nível do treinador e da equipe.';
        }
        return [];
    }

    if (state.noCentro === true) {
        if (!pending) tracker.bossPendingEntry = { requestedAt: nowMs };
        const curPending = tracker.bossPendingEntry;
        if (nowMs < Number(state.centroLivreEm || 0) || !teamReady(state)) return [];
        if (nowMs - Number(tracker.manualBossAt || 0) < BETWEEN_FIGHTS_MS) return [];
        if (humanPace?.enabled) {
            if (!curPending.readyAt) {
                curPending.readyAt = nowMs;
                curPending.readyPauseMs = humanPace.centerReadyPause();
            }
            if (nowMs - curPending.readyAt < Number(curPending.readyPauseMs || 0)) return [];
        }
        curPending.readyAt = 0;
        curPending.readyPauseMs = 0;
        tracker.bossFight = { key: boss.key, sentAt: nowMs, wins: winsOf(state, boss.key), inside: false, endedAt: 0 };
        return [{ t: 'boss.entrar', key: boss.key }];
    }
    const centerCooldownBlocked = nowMs - Number(tracker.lastBossCenterAt || 0) < CENTER_RETRY_MS
        || (tracker.nextBossCenterAt != null && nowMs < Number(tracker.nextBossCenterAt));
    if (combatLockMs > 0 || hasCatchPriority || centerCooldownBlocked) return [];
    tracker.lastBossCenterAt = nowMs;
    tracker.nextBossCenterAt = nowMs + (humanPace?.enabled
        ? humanPace.cooldown(CENTER_RETRY_MS, { maxExtra: 0.65 })
        : CENTER_RETRY_MS);
    if (!pending) tracker.bossPendingEntry = { requestedAt: nowMs };
    return [{ t: 'centro.ir' }];
}
