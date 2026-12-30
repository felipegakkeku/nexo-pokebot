// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Liga e desliga as automações do próprio PokeIdle, só por clique da pessoa. Um comando por clique: quem diz se
// valeu é o estado do jogo, e sem confirmação nada é repetido.
import { CAMPOS_AUTO_SET } from './protocol-engine.mjs';
import { gameAutomation } from './game-automations.mjs';
import { hasActiveVip } from './screen-rules.mjs';

/** Prazo para o jogo confirmar um clique. */
export const SWITCH_REPLY_MS = 8_000;
const FAILED_NOTE_MS = 2 * 60_000;
const NEEDS_VIP = 'Precisa de VIP ativo.';
export const FAILED_NOTE = 'O jogo não confirmou a última mudança. O que aparece aqui é o estado real.';

/** Únicos comandos que passam com "Usar automações do jogo" ligado, e só por clique. A página tem a mesma lista. */
export const SWITCH_FRAMES = new Set([
    'auto.set', 'shop.autoColecao', 'shop.autoVendaDepot', 'boss.auto', 'torre.modo', 'passe.auto', 'hunt.auto', 'prey.auto',
    'compras.auto', 'chocadeira.auto', 'xpfila.salvar', 'casafila.salvar', 'pvp.rodizio', 'radar.salvar', 'anunciar.auto',
]);
/** Eventos em que o jogo devolve a configuração gravada, e o campo dela em automation. */
export const CONFIG_EVENTS = Object.freeze({
    melhorHunt: 'huntAuto', preyAuto: 'preyAuto', comprasAuto: 'reposicao', chocaAuto: 'chocaAuto', anunciar: 'anunciar',
});
/** Comando de cada evento com recusa própria. */
export const REFUSAL_EVENTS = Object.freeze({
    melhorHunt: 'hunt.auto', preyAuto: 'prey.auto', comprasAuto: 'compras.auto', chocaAuto: 'chocadeira.auto',
    anunciar: 'anunciar.auto', filaXp: 'xpfila.salvar', filaCasa: 'casafila.salvar',
});
/** Dependem do momento de cada conta: ficam fora do "Aplicar a várias contas". */
const ONE_BY_ONE = new Set(['boss', 'torre']);
const BATCH_GAP_MS = 700;

const BALL_MODES = Object.freeze([{ id: 'captura', name: 'Até capturar' }, { id: 'semParar', name: 'Sem parar' }]);
const ballMode = (automation) => (automation?.autoBallSemParar ? 'semParar' : (automation?.autoBallAteCapturar || automation?.autoBall ? 'captura' : ''));
const ballPatch = (on, mode) => ({ autoBallAteCapturar: on && mode === 'captura', autoBallSemParar: on && mode === 'semParar' });
const bossKey = (state) => state?.boss?.autoKey ?? null;
const hasCollectionRule = (state) => Object.entries(state?.automation?.autoColecao || {}).some(([key, rule]) => key !== 'on' && rule?.on === true);

/** Automação com configuração própria: o jogo troca tudo de uma vez, então vai a gravada com o liga/desliga novo. */
const withConfig = (field, type, ready, missing, { build, ...extra } = {}) => ({
    blocked: (state, on) => (!state.automation[field] || (on && !ready(state.automation[field])) ? missing : ''),
    frame: (state, on, ctx) => (build ? build(state.automation[field], on, ctx) : { t: type, ...state.automation[field], on }),
    ...extra,
});
const xpQueue = (field, type, missing) => withConfig(field, type, (c) => c.fila?.length > 0, missing, {
    build: ({ alvo, fila, alvos, nunca }, on, { seq }) => ({ t: type, n: seq, on, alvo, fila, alvos: alvos ?? {}, nunca: nunca ?? [] }),
});
const PREY_SQUARES = ['pokemon', 'bonus', 'estrelas'];

// patch = campos do auto.set; frame = comando próprio; blocked = o que falta para ligar ou mudar.
const SWITCHES = Object.freeze({
    pokebola: { patch: (on, mode) => ballPatch(on, mode) },
    pocao: { patch: (on) => ({ autoPotion: on }) },
    revive: { patch: (on) => ({ autoRevive: on }) },
    voltarHunt: { patch: (on) => ({ autoVoltarHunt: on }) },
    pvpFila: { patch: (on) => ({ pvpAutoFila: on }) },
    autoColecao: {
        confirm: 'colecao',
        blocked: (state, on) => (on && !hasCollectionRule(state) ? 'Marque as regras no cartão da Auto Coleção.' : ''),
        frame: (state, on) => ({ t: 'shop.autoColecao', regra: { ...state.automation.autoColecao, on } }),
    },
    autoVenda: { confirm: 'venda', frame: (_state, on) => ({ t: 'shop.autoVendaDepot', ativo: on }) },
    boss: {
        blocked: (state) => (bossKey(state) == null ? 'Escolha o boss no cartão de Bosses.' : ''),
        frame: (state, on) => ({ t: 'boss.auto', ativo: on, key: bossKey(state) }),
    },
    torre: {
        blocked: (state) => (state.torre ? '' : 'Só dá para mudar durante a subida.'),
        frame: (_state, on) => ({ t: 'torre.modo', auto: on }),
    },
    passe: { frame: (_state, on) => ({ t: 'passe.auto', ativo: on }) },
    melhorHunt: { frame: (state, on) => ({ t: 'hunt.auto', por: 'xp', ...state.automation.huntAuto, on }) },
    prey: withConfig('preyAuto', 'prey.auto', (c) => (c.cartelas || []).some((card) => PREY_SQUARES.some((key) => card?.[key]?.on)),
        'Marque o que buscar no cartão da Prey.'),
    compras: withConfig('reposicao', 'compras.auto', (c) => Object.values(c.itens || {}).some((item) => item?.on), 'Marque os itens no cartão de Repor itens.'),
    chocadeira: withConfig('chocaAuto', 'chocadeira.auto', (c) => Boolean(c.ovo), 'Escolha o ovo no cartão da Chocadeira.'),
    expShare: xpQueue('filaXp', 'xpfila.salvar', 'Monte a fila no cartão da EXP Share.'),
    casa: xpQueue('filaCasa', 'casafila.salvar', 'Monte a fila no cartão da XP da Casa.'),
    pvpRodizio: {
        blocked: (_state, on, { rotation }) => (on && !rotation?.modo ? 'Abra o cartão do Rodízio no jogo uma vez.' : ''),
        frame: (_state, on, { rotation: r }) => (on
            ? { t: 'pvp.rodizio', ligado: true, modo: r.modo, ordem: r.modo === 'fixo' ? r.ordem ?? [] : [], derrotas: r.derrotas ?? 1 }
            : { t: 'pvp.rodizio', ligado: false }),
    },
    radar: withConfig('radar', 'radar.salvar', (c) => (c.buscas || []).some((search) => search?.on), 'Marque uma busca no cartão do Radar.', {
        // Só avisar não gasta nada; comprar sozinho, sim.
        confirm: (state) => ((state.automation.radar?.buscas || []).some((search) => search?.on && search.comprar) ? 'radar' : ''),
        build: (radar, on) => ({ t: 'radar.salvar', radar: { ...radar, on } }),
    }),
    anunciar: withConfig('anunciar', 'anunciar.auto', (c) => c.itens?.length > 0, 'Escolha os itens no cartão de Vender no RMT.', { confirm: 'anuncio' }),
});

const blockedReason = (item, state, on, nowMs, ctx) => SWITCHES[item.id].blocked?.(state, on, ctx)
    || (on && item.vip && !hasActiveVip(state, nowMs) ? NEEDS_VIP : '');
const confirmKind = (id, state) => {
    const { confirm = '' } = SWITCHES[id];
    return typeof confirm === 'function' ? (state?.automation ? confirm(state) : '') : confirm;
};

/** O jogo troca todas as opções do auto.set de uma vez: o pacote leva o estado atual mais o que foi clicado. */
function autoSetFrame(automation, patch) {
    const frame = { t: 'auto.set' };
    for (const field of CAMPOS_AUTO_SET) if (automation[field] !== undefined) frame[field] = automation[field];
    // autoBall é o campo antigo da mesma escolha: ligado, a Pokebola continuaria valendo depois de desligar.
    if (frame.autoBall && patch.autoBallSemParar === false && patch.autoBallAteCapturar === false) frame.autoBall = false;
    return Object.assign(frame, patch);
}

/**
 * Cliques nas automações do jogo de uma conta.
 * @param {{ getState: () => object|null, now: () => number, serverNow?: () => number, send: (frame: object) => boolean,
 *   onSent?: Function, onSettled?: (id: string, on: boolean, name: string) => void, onFailed?: (name: string, refused: boolean) => void,
 *   getRotation?: () => object|null, replyMs?: number, batchGapMs?: number }} deps
 *   getRotation = Rodízio PvP como o jogo informou por último.
 */
export function createGameAutomationSwitch({ getState, now, serverNow = now, send, onSent, onSettled, onFailed, getRotation, replyMs = SWITCH_REPLY_MS, batchGapMs = BATCH_GAP_MS }) {
    const pending = new Map(); // id -> { on, mode, patch, type, at, timer }
    const failedAt = new Map();
    let seq = 0;
    let batch = null; // { queue, run, current, timer, report }
    const context = () => ({ rotation: getRotation?.() ?? null, seq });

    const matches = (state, id, { on, mode }) => gameAutomation(id).read(state) === on
        && (id !== 'pokebola' || !on || ballMode(state.automation) === mode);
    const drop = (id) => {
        clearTimeout(pending.get(id)?.timer);
        pending.delete(id);
    };
    const fail = (id, refused) => {
        drop(id);
        failedAt.set(id, now());
        onFailed?.(gameAutomation(id).name, refused);
        batchDone(id, false);
    };
    const endBatch = () => {
        clearTimeout(batch?.timer);
        if (batch) batch.report.running = false;
    };
    const batchDone = (id, ok) => {
        if (!batch?.report.running || batch.current?.id !== id) return;
        batch.report.done += 1;
        if (!ok) {
            batch.report.failed.push(gameAutomation(id).name);
            // Sem a Coleção ligada, a venda pegaria o que a pessoa quis proteger.
            if (id === 'autoColecao' && batch.current.on) {
                const sale = batch.queue.findIndex((change) => change.id === 'autoVenda' && change.on);
                if (sale >= 0) {
                    batch.queue.splice(sale, 1);
                    batch.report.done += 1;
                    batch.report.failed.push(gameAutomation('autoVenda').name);
                }
            }
        }
        batch.current = null;
        if (!batch.queue.length) return endBatch();
        batch.timer = setTimeout(nextInBatch, batchGapMs);
        batch.timer.unref?.();
    };
    const nextInBatch = () => {
        const change = batch.queue.shift();
        batch.current = change;
        const state = getState();
        if (state?.automation && matches(state, change.id, change)) return batchDone(change.id, true);
        if (!batch.run(change)) batchDone(change.id, false);
    };

    return {
        /** @returns {string} '' quando o comando saiu; senão, o motivo (ou 'pendente' e 'envio', que não viram aviso) */
        request({ id, on, mode = '', confirm = false } = {}) {
            const item = gameAutomation(id);
            const rule = Object.hasOwn(SWITCHES, String(id)) ? SWITCHES[id] : null;
            if (!item || !rule || typeof on !== 'boolean') return 'pedido';
            const state = getState();
            if (!state?.automation || typeof state.automation !== 'object') return 'conexao';
            if (pending.has(id)) return 'pendente';
            if (id === 'pokebola' && on && !BALL_MODES.some((entry) => entry.id === mode)) return 'pedido';
            seq += 1;
            const blocked = blockedReason(item, state, on, serverNow(), context());
            if (blocked) return blocked;
            if (on && confirmKind(id, state) && confirm !== true) return 'confirmar';
            const patch = rule.patch?.(on, mode) ?? null;
            // Outro clique ainda sem resposta não pode ser desfeito por este pacote.
            const automation = Object.assign({ ...state.automation }, ...[...pending.values()].map((entry) => entry.patch));
            const frame = patch ? autoSetFrame(automation, patch) : rule.frame(state, on, context());
            if (!send(frame)) return 'envio';
            failedAt.delete(id);
            const entry = { on, mode, patch, type: frame.t, at: now(), timer: setTimeout(() => {
                if (pending.get(id) === entry) fail(id, false);
            }, replyMs) };
            entry.timer.unref?.();
            pending.set(id, entry);
            onSent?.(id, on);
            return '';
        },
        /** Chamar a cada estado novo do jogo. */
        settle() {
            const state = getState();
            if (!state?.automation) return;
            for (const [id, entry] of [...pending]) {
                if (!matches(state, id, entry)) continue;
                drop(id);
                onSettled?.(id, entry.on, gameAutomation(id).name);
                batchDone(id, true);
            }
        },
        /** O jogo recusou um comando: só vale para o clique quando não há dúvida de que era o dele. */
        refused(type) {
            const hits = [...pending].filter(([, entry]) => entry.type === type);
            if (hits.length !== 1) return false;
            fail(hits[0][0], true);
            return true;
        },
        /**
         * Aplica várias mudanças, uma por vez e na ordem recebida.
         * @param {(change: object) => boolean} run faz um pedido, igual ao clique
         */
        apply(changes, confirm, run) {
            if (batch?.report.running || !Array.isArray(changes)) return false;
            const queue = changes.filter((change) => change && Object.hasOwn(SWITCHES, String(change.id)) && !ONE_BY_ONE.has(change.id) && typeof change.on === 'boolean')
                .map(({ id, on, mode = '' }) => ({ id, on, mode, confirm: confirm === true }));
            if (!queue.length || queue.length !== changes.length || new Set(queue.map((change) => change.id)).size !== queue.length) return false;
            batch = { queue, run, current: null, timer: null, report: { total: queue.length, done: 0, failed: [], running: true } };
            nextInBatch();
            return true;
        },
        isPending: (id) => pending.has(id),
        progress: () => (batch ? { ...batch.report, failed: [...batch.report.failed] } : null),
        /** Há um auto.set de clique sem resposta: outro pacote agora levaria o valor antigo. */
        holdsAutoSet: () => [...pending.values()].some((entry) => entry.patch),
        clear() {
            endBatch();
            batch = null;
            for (const id of [...pending.keys()]) drop(id);
            failedAt.clear();
        },
        /** Botão de cada automação para a tela; null quando a mudança é só no jogo. */
        describe(id, current) {
            if (!Object.hasOwn(SWITCHES, id)) return null;
            const state = getState();
            const entry = pending.get(id);
            const failed = failedAt.get(id);
            return {
                pending: Boolean(entry),
                pendingOn: entry ? entry.on : null,
                blocked: state?.automation ? blockedReason(gameAutomation(id), state, current !== true, serverNow(), context()) : '',
                confirm: confirmKind(id, state),
                modes: id === 'pokebola' ? BALL_MODES : [],
                mode: id === 'pokebola' ? ballMode(state?.automation) : '',
                failed: failed != null && now() - failed < FAILED_NOTE_MS,
            };
        },
    };
}
