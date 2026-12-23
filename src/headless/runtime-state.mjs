// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Estado de execucao da conta que precisa sobreviver ao reinicio: pausa pedida pelo usuario, hunt de
// retorno do buff de Shiny e as opcoes nativas de bola que o objetivo de colecao desligou.
// Um arquivo por conta, preso ao nick: outro login le vazio e so substitui o conteudo quando grava.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { writeFileAtomic } from './atomic-write.mjs';

export const RUNTIME_STATE_FILE = '.pokebot-runtime-state.json';
const VERSION = 1;
/** Hunt de retorno sem confirmacao ha mais tempo que isto nao vale mais. */
export const SHINY_RETURN_MAX_AGE_MS = 6 * 3_600_000;
/** Com o buff ativo a data so e renovada neste intervalo, para nao gravar em disco a cada quadro. */
const SHINY_RETURN_TOUCH_MS = 3_600_000;

export const runtimeIdentity = (nick) => String(nick || '').trim().toLowerCase();

const isSlug = (value) => typeof value === 'string' && value.length > 0 && value.length <= 120;

function cleanShinyReturn(value) {
    if (!value || !isSlug(value.slug) || !isSlug(value.target)) return null;
    const at = Number(value.at);
    return Number.isFinite(at) && at > 0 ? { slug: value.slug, target: value.target, at } : null;
}

function cleanAutoBall(value) {
    if (!value || typeof value.autoBallAteCapturar !== 'boolean' || typeof value.autoBallSemParar !== 'boolean') return null;
    // Os dois desligados nao sao original de ninguem: nao ha o que devolver.
    if (!value.autoBallAteCapturar && !value.autoBallSemParar) return null;
    return { autoBallAteCapturar: value.autoBallAteCapturar, autoBallSemParar: value.autoBallSemParar };
}

const emptyData = (nick = '') => ({ nick, pausedByUser: false, shinyReturn: null, savedAutoBall: null });

/**
 * @param {object} options
 * @param {string|null} options.filePath Arquivo da conta; null mantem so em memoria.
 * @param {() => number} [options.now] Relogio.
 * @param {(err: Error) => void} [options.onError] Falha de gravacao (o estado segue em memoria).
 */
export function createRuntimeStateStore({ filePath = null, now = Date.now, onError } = {}) {
    let data = emptyData();
    if (filePath) {
        try {
            const raw = JSON.parse(readFileSync(filePath, 'utf8'));
            if (raw?.version === VERSION && runtimeIdentity(raw.nick)) {
                data = {
                    nick: runtimeIdentity(raw.nick),
                    pausedByUser: raw.pausedByUser === true,
                    shinyReturn: cleanShinyReturn(raw.shinyReturn),
                    savedAutoBall: cleanAutoBall(raw.savedAutoBall),
                };
            }
        } catch { /* ausente ou corrompido: comeca vazio */ }
    }
    let written = JSON.stringify(data);

    const save = () => {
        const content = JSON.stringify(data);
        if (!filePath || content === written) return;
        try {
            mkdirSync(dirname(filePath), { recursive: true });
            writeFileAtomic(filePath, `${JSON.stringify({ version: VERSION, ...data })}\n`, { encoding: 'utf8', mode: 0o600 });
            written = content;
        } catch (err) {
            onError?.(err);
        }
    };

    const own = (nick) => {
        const id = runtimeIdentity(nick);
        return id && data.nick === id ? data : emptyData(id);
    };

    const commit = (next) => {
        if (JSON.stringify(next) === JSON.stringify(own(next.nick))) return;
        data = next;
        save();
    };

    return {
        get: (nick) => ({ ...own(nick) }),
        setPausedByUser(nick) {
            if (runtimeIdentity(nick)) commit({ ...own(nick), pausedByUser: true });
        },
        // Iniciar vale mesmo sem saber quem e a conta (sessao ilegivel): solta a pausa que estiver gravada.
        clearPause() {
            if (data.pausedByUser) commit({ ...data, pausedByUser: false });
        },
        setSavedAutoBall(nick, value) {
            const saved = own(nick).savedAutoBall;
            if (!runtimeIdentity(nick) || (!saved && !value)) return;
            const next = cleanAutoBall(value);
            if (saved?.autoBallAteCapturar === next?.autoBallAteCapturar && saved?.autoBallSemParar === next?.autoBallSemParar) return;
            commit({ ...own(nick), savedAutoBall: next });
        },
        setShinyReturn(nick, value) {
            const saved = own(nick).shinyReturn;
            if (!runtimeIdentity(nick) || (!saved && !value)) return;
            const at = now();
            if (saved && value && saved.slug === value.slug && saved.target === value.target
                && at >= saved.at && at - saved.at < SHINY_RETURN_TOUCH_MS) return;
            commit({ ...own(nick), shinyReturn: value ? cleanShinyReturn({ ...value, at }) : null });
        },
        flush: save,
    };
}
