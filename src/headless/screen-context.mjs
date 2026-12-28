// Dados que a conferência da tela (screen-rules.mjs) precisa a cada comando: relógio do jogo, travas da troca de hunt,
// esperas entre cliques e ações que pedem código. O app e o terminal montam tudo por aqui, para nenhum conferir pela metade.
import { noteScreenAction, screenRefusal } from './screen-rules.mjs';

const COMBAT_REARM_MS = 3_000;

/**
 * @param {{nowFn?:()=>number, getState:()=>object|null, field:object, catalog:object, getPvp?:()=>object|null, feedReliable?:()=>boolean}} deps
 *   feedReliable: false quando o mapa não chega (economia ligada ou envio falhando); aí vale só o horário do jogo.
 */
export function createScreenContext({ nowFn = Date.now, getState, field, catalog, getPvp = () => null, feedReliable = () => true }) {
    let clockOffsetMs = 0;
    let centroLivreEm = 0;
    let trocaHuntLivreEm = 0;
    let ondaSeq = 0;
    let combateOndaSeq = 0;
    let fieldSeen = false;
    const marks = {};
    const codeNeeded = new Set(); // ações que o jogo passou a pedir com código de verificação

    const nowMs = () => nowFn() + clockOffsetMs;
    const syncClock = (serverTs) => {
        const ts = Number(serverTs);
        if (Number.isFinite(ts) && ts > 1_000_000_000_000) clockOffsetMs = ts - nowFn();
    };
    const hasLiveMob = () => field.getMobs().some((mob) => !mob.morto && Number(mob.hp ?? 0) > 0);
    const combatLockMs = (state = getState()) => {
        if (!state || state.noCentro || (!state.huntSlug && !state.safari?.dentro) || state.casa?.dentro || state.boss?.arena || state.torre) {
            return 0;
        }
        if (feedReliable() && fieldSeen && (!hasLiveMob() || combateOndaSeq < ondaSeq)) return 0;
        return Math.max(0, Math.round(centroLivreEm - nowMs()));
    };
    const huntSwapLockMs = () => Math.max(0, Math.round(trocaHuntLivreEm - nowMs()));
    const huntWaitMs = (state = getState()) => Math.max(combatLockMs(state), huntSwapLockMs());
    /** Cada ataque segura a troca de hunt por mais 3 s, como na tela. */
    const noteAttack = () => {
        const state = getState();
        if (!state?.huntSlug || state.noCentro || state.torre) return;
        combateOndaSeq = ondaSeq;
        centroLivreEm = Math.max(centroLivreEm, nowMs() + COMBAT_REARM_MS);
    };
    /** Lê os horários do estado que chegou, já juntado ao anterior. */
    const noteState = (rawEstado, mergedState) => {
        if (rawEstado?.servidorAgora != null) syncClock(rawEstado.servidorAgora);
        if (rawEstado?.trocaHuntLivreEm != null) trocaHuntLivreEm = Number(rawEstado.trocaHuntLivreEm) || 0;
        const inHunt = Boolean(
            (mergedState?.huntSlug || mergedState?.safari?.dentro) &&
            !mergedState?.noCentro &&
            !mergedState?.casa?.dentro &&
            !mergedState?.boss?.arena &&
            !mergedState?.torre
        );
        if (!inHunt) {
            centroLivreEm = 0;
            ondaSeq = 0;
            combateOndaSeq = 0;
            return;
        }
        if (rawEstado?.ondaSeq != null) ondaSeq = Number(rawEstado.ondaSeq) || 0;
        if (rawEstado?.combateOndaSeq != null) combateOndaSeq = Number(rawEstado.combateOndaSeq) || 0;
        if (rawEstado?.centroLivreEm != null) {
            const carimbo = Number(rawEstado.centroLivreEm) || 0;
            const refNow = Number(rawEstado?.servidorAgora) || nowMs();
            centroLivreEm = carimbo <= refNow ? carimbo : Math.max(centroLivreEm, carimbo);
        }
    };
    /** Campo recebido do jogo: acerta o relógio e passa a valer o que está no mapa. */
    const noteField = (serverTs) => {
        if (serverTs != null) syncClock(serverTs);
        fieldSeen = true;
    };

    return {
        nowMs,
        clockOffsetMs: () => clockOffsetMs,
        syncClock,
        combatLockMs,
        huntSwapLockMs,
        huntWaitMs,
        noteAttack,
        noteState,
        noteField,
        codeNeeded,
        /** @returns {{code:string, text:string}|null} motivo para não enviar agora */
        refusal: (frame) => {
            const state = getState();
            return screenRefusal(frame, {
                state,
                nowMs: nowMs(),
                huntWaitMs: frame?.t === 'hunt.select' ? huntWaitMs(state) : 0,
                huntLevel: catalog.huntsBySlug?.[frame?.slug]?.nivel,
                marks,
                pvp: getPvp(),
                codeNeeded,
            });
        },
        /** Chamar só depois de enviado. */
        noteSent: (frame) => noteScreenAction(frame, { state: getState(), nowMs: nowMs(), marks }),
    };
}
