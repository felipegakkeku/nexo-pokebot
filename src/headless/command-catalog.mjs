// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Confere se um comando ainda existe no jogo lendo o código público da tela (só texto, nada é executado).
// Na dúvida responde 'unknown', que nunca bloqueia: 'missing' exige duas leituras completas separadas.
// Também percebe quando os campos de um comando mudaram em relação a command-fields.mjs. Isso só avisa, nunca bloqueia.
import { setImmediate as nextTurn } from 'node:timers/promises';
import { COMMAND_FIELDS } from './command-fields.mjs';

const ORIGIN = 'https://pokeidle.io';
const PAGE_URL = `${ORIGIN}/app`;
const HEALTH_URL = `${ORIGIN}/saude`;
const MAIN_SCRIPT = '/app.js';
const DICTIONARY = '/i18n.mjs';
// A câmera da verificação de identidade carrega uma biblioteca de rosto por variável. De lá não sai comando do farm.
const LIBRARY_LOADERS = new Set(['/kyc-camera.mjs']);

/** De quanto em quanto tempo chamar refresh(); o próprio módulo decide quando baixar algo. */
export const CATALOG_POLL_MS = 5 * 60_000;

const DEFAULTS = Object.freeze({
    checkMs: 10 * 60_000, // intervalo entre consultas da versão do jogo
    retryMs: 10 * 60_000, // espera depois de uma leitura que não deu certo
    confirmMs: 5 * 60_000, // distância mínima entre as duas leituras que provam uma ausência
    recheckMs: 60 * 60_000, // com comando ausente, relê mesmo sem versão nova
    missingTtlMs: 2 * 60 * 60_000, // ausência sem leitura recente deixa de valer
    requestTimeoutMs: 20_000,
    totalTimeoutMs: 120_000,
    maxFiles: 400,
    maxFileBytes: 8 * 1024 * 1024,
    maxTotalBytes: 32 * 1024 * 1024,
    concurrency: 4,
    minAppBytes: 1_000_000,
    minCommandTypes: 100, // tipos distintos escritos como t: 'x' (244 só no app.js da v1.595.14)
    minCoverage: 0.9, // parte dos comandos do Nexo que precisa aparecer
    maxTypeDrop: 0.2, // queda aceita de tipos entre duas leituras completas
    pieceChars: 128 * 1024,
});
const PIECE_OVERLAP = 400;
const MAX_LITERAL = 4000;
const MAX_AVG_LINE = 400; // acima disso o código foi compactado (hoje a média é 32)

/** Comandos que o Nexo envia. O teste compara com o código: comando novo entra aqui. */
export const NEXO_COMMANDS = Object.freeze([
    'afiliado.recolher', 'anunciar.auto', 'auto.set', 'ball.throw', 'bicicleta.craftar', 'bicicleta.equipar',
    'bicicleta.fabricar', 'bolsa.descartar', 'boss.auto', 'boss.entrar', 'boss.sair', 'caixa.abrir', 'campeonato.inscrever',
    'casa.craftar', 'casa.fabricar', 'casa.usar', 'casafila.salvar', 'centro.curar', 'centro.ir', 'chat.verPokemon',
    'chocadeira.auto', 'chocadeira.colocar', 'cliente.economia', 'colecao.mover', 'compras.auto',
    'ginasio.desafiar', 'ginasio.info', 'ginasio.painel', 'guild.bossRaid', 'hunt.auto', 'hunt.select', 'item.use',
    'leilao.lance', 'leilao.listar', 'leilao.lote', 'market.cancelar', 'market.comprar', 'market.criar',
    'market.editar', 'market.estender', 'market.historicoCompras', 'market.historicoGlobal', 'market.item', 'market.itens',
    'market.listar', 'market.medias', 'market.meus', 'mega.fabricar', 'mistico.bola', 'mistico.entrar', 'outland.tier',
    'ovoShiny.fabricar', 'passe.auto', 'passe.resgatar', 'pokemon.evoluir', 'pokemon.mega', 'pokemon.reduzirNivel',
    'pokemon.refinar', 'prey.auto', 'prey.escolher', 'prey.regioes', 'prey.roletar', 'pvp.fila.entrar', 'pvp.fila.sair',
    'pvp.formacao.salvar', 'pvp.formacao.usar', 'pvp.formacoes', 'pvp.info', 'pvp.mensal', 'pvp.quest.resgatarTudo',
    'pvp.rodizio', 'radar.salvar', 'raid.equipe', 'raid.fichas', 'raid.info', 'raid.inscrever', 'ranking.pedir',
    'sacrificio.osso', 'sacrificio.resgatar', 'sacrificio.sacrificar', 'safari.entrar', 'shinyStone.fabricar',
    'shop.autoColecao', 'shop.autoVendaDepot', 'shop.buy', 'shop.sellPokemon', 'showdown.info', 'showdown.inscrever',
    'team.active', 'team.move', 'tm.aplicar', 'tm.categoria', 'topcatch.pedir', 'torre.entrar', 'torre.escolher',
    'torre.info', 'torre.modo', 'torre.sair', 'treino.lutar', 'wiki.economia', 'xpfila.salvar', 'xpshare.escolher',
    'xpshareheld.equipar', 'xpshareheld.remover',
]);

/** Leitura recusada, com motivo que pode ser mostrado à pessoa. */
class ReadError extends Error {}

const QUOTED_NAME = /['"`]([a-zA-Z][\w-]*(?:\.[\w-]+)+)\\?['"`]/g;
const TYPED_NAME = /\bt['"]?\s*:\s*['"`]([a-zA-Z][\w-]*(?:\.[\w-]+)+)['"`]/g;
const COMPARED = /(?:\bcase|[=!]=)\s*$/; // tratar uma resposta do jogo não é enviar
// Nomes montados: `pvp.${x}`, 'pvp.' + x, `${x}.info`, x + '.info' e t: `${a}.${b}`.
const BUILT_HEAD = /`([a-zA-Z][\w-]*(?:\.[\w-]*)*)\$\{|(['"])([a-zA-Z][\w-]*(?:\.[\w-]*)*)\2\s*\+/g;
const BUILT_TAIL = /(?:\}|\+\s*['"`])((?:\.[a-zA-Z][\w-]*)+)['"`]/g;
const BUILT_WHOLE = /\bt['"]?\s*:\s*(?:`\$\{[^}`]*\}\.\$\{|[\w$.]+\s*\+\s*(['"])\.\1)/;
// t('raid.info'), t(`pvp.${x}`) e t(ok ? 'raid.inscrever' : ...) buscam texto traduzido, não enviam nada.
const TRANSLATION_CALL = /(?<![\w$])(?:t|temChave)\(\s*(?:[^();{}]*[?:]\s*)?$/;
const TYPE_POSITION = /\bt['"]?\s*:\s*$/;
const STATIC_IMPORT = /\b(?:from|import)\s*(['"])((?:\.{0,2}\/|https?:)[^'"\s]{1,300})\1/g;
const DYNAMIC_IMPORT = /(?<![\w$.])import\s*\(\s*(?:(['"`])([^'"`$\s]*)(\1|\$\{))?/g;

/**
 * Lê os nomes de campo de um objeto literal, sem executar nada.
 * @param {string} code Código.
 * @param {number} open Posição do `{`.
 * @returns {string[]|null} Campos do primeiro nível; null quando há spread, chave calculada ou trecho que não dá para ler.
 */
export function literalFields(code, open) {
    if (code[open] !== '{') return null;
    const end = Math.min(code.length, open + MAX_LITERAL);
    const fields = [];
    const stack = ['}'];
    let atKey = true;
    let last = '{';
    for (let i = open + 1; i < end; i += 1) {
        const c = code[i];
        if (/\s/.test(c)) continue;
        if (c === '/') {
            const close = code[i + 1] === '/' ? code.indexOf('\n', i) : code[i + 1] === '*' ? code.indexOf('*/', i + 2) + 1 : 0;
            if (close > 0) {
                i = close;
                continue;
            }
            if (!/[\w$)\]]/.test(last)) return null; // expressão regular
        }
        if (atKey && c !== '}') {
            const key = /^(?:([a-zA-Z_$][\w$]*)|(['"])([\w$.-]+)\2)\s*(?=[:,}(])/.exec(code.slice(i, i + 120));
            if (!key) return null;
            fields.push(key[1] ?? key[3]);
            i += key[0].length - 1;
            atKey = false;
            last = 'a';
            continue;
        }
        if (c === "'" || c === '"') {
            for (i += 1; i < end && code[i] !== c; i += 1) if (code[i] === '\\') i += 1;
        } else if (c === '`') {
            stack.push('`');
            i = endOfTemplateText(code, i + 1, end);
            if (code[i] === '`') stack.pop();
            else stack.push('${');
        } else if (c === '{' || c === '(' || c === '[') {
            stack.push({ '{': '}', '(': ')', '[': ']' }[c]);
        } else if (c === '}' || c === ')' || c === ']') {
            const expected = stack.pop();
            if (expected === '${' && c === '}') {
                i = endOfTemplateText(code, i + 1, end);
                if (code[i] === '`') stack.pop();
                else stack.push('${');
            } else if (expected !== c) return null;
            if (!stack.length) return fields;
        } else if (c === ',' && stack.length === 1) atKey = true;
        last = c;
    }
    return null;
}

/** Fim do trecho de texto de um template: a crase final ou o `{` de `${`. */
function endOfTemplateText(code, from, end) {
    for (let i = from; i < end; i += 1) {
        if (code[i] === '\\') i += 1;
        else if (code[i] === '`') return i;
        else if (code[i] === '$' && code[i + 1] === '{') return i + 1;
    }
    return end;
}

/** Campos do objeto em que está o `t: 'comando'` achado em `at`; null se o `t` não abre o objeto. */
export function fieldsAround(code, at) {
    let open = at - 1;
    while (open >= 0 && /[\s'"]/.test(code[open])) open -= 1;
    return literalFields(code, open)?.filter((name) => name !== 't') ?? null;
}

const newScan = () => ({ found: new Set(), types: new Set(), heads: new Set(), tails: new Set(), fields: new Map(), opaque: new Set() });

/** Coleta de um pedaço de código. Repetir um trecho não muda o resultado, então os pedaços podem se sobrepor. */
function scanPiece(code, from, to, wanted, out, dictionary) {
    const text = code.slice(from, to);
    const before = (m) => code.slice(Math.max(0, from + m.index - 160), from + m.index);
    for (const m of text.matchAll(QUOTED_NAME)) {
        const name = m[1];
        if (!wanted.has(name)) continue;
        const previous = before(m);
        const after = from + m.index + m[0].length;
        // Texto traduzido com o mesmo nome (na chamada ou no dicionário) não prova que o comando existe.
        if (TRANSLATION_CALL.test(previous)) continue;
        if (dictionary && /^\s*:/.test(code.slice(after, after + 8))) continue;
        out.found.add(name);
        if (COMPARED.test(previous)) continue;
        const key = TYPE_POSITION.exec(previous);
        const fields = key && /^\s*[,}]/.test(code.slice(after, after + 40)) ? fieldsAround(code, from + m.index - previous.length + key.index) : null;
        if (!fields) out.opaque.add(name);
        else if (!out.fields.has(name)) out.fields.set(name, { all: new Set(fields), always: new Set(fields) });
        else {
            const seen = out.fields.get(name);
            for (const field of fields) seen.all.add(field);
            for (const field of seen.always) if (!fields.includes(field)) seen.always.delete(field);
        }
    }
    for (const m of text.matchAll(TYPED_NAME)) out.types.add(m[1]);
    for (const m of text.matchAll(BUILT_HEAD)) {
        const head = m[1] ?? m[3];
        const previous = before(m);
        if (TRANSLATION_CALL.test(previous)) continue;
        if (head.includes('.') || TYPE_POSITION.test(previous)) out.heads.add(head);
    }
    for (const m of text.matchAll(BUILT_TAIL)) out.tails.add(m[1]);
    if (BUILT_WHOLE.test(text)) out.heads.add('');
}

const isBuilt = (out, name) => [...out.heads].some((head) => name.startsWith(head)) || [...out.tails].some((tail) => name.endsWith(tail));

/** Campos confirmáveis por comando: `{ all, always }`. Fica de fora o que é montado fora do literal. */
function confirmableFields(out) {
    return new Map([...out.fields].filter(([name]) => !out.opaque.has(name) && !isBuilt(out, name)));
}

/**
 * Gera a referência de command-fields.mjs a partir dos textos do jogo.
 * @param {string[]} sources Código do app.js e dos módulos.
 * @returns {{ fields: Record<string, string[]>, skipped: string[] }}
 */
export function buildFieldReference(sources) {
    const wanted = new Set(NEXO_COMMANDS);
    const out = newScan();
    for (const code of sources) scanPiece(code, 0, code.length, wanted, out, false);
    const fields = confirmableFields(out);
    return {
        fields: Object.fromEntries([...fields].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, { all }]) => [name, [...all].sort()])),
        skipped: NEXO_COMMANDS.filter((name) => !fields.has(name)),
    };
}

function importsOf(text, baseUrl, isLast) {
    const urls = new Set();
    const add = (spec) => {
        const url = new URL(spec, baseUrl);
        if (url.origin !== ORIGIN) throw new ReadError('O jogo passou a carregar código de outro endereço.');
        if (!/\.(?:json|css|wasm)$/.test(url.pathname)) urls.add(url.href);
    };
    for (const m of text.matchAll(STATIC_IMPORT)) add(m[2]);
    for (const m of text.matchAll(DYNAMIC_IMPORT)) {
        if (!isLast && m.index > text.length - PIECE_OVERLAP / 2) continue; // cortado no fim: o próximo pedaço repete este trecho
        // `./x.mjs${versao}` ainda diz qual é o arquivo; caminho em variável não diz.
        if (!m[2] && LIBRARY_LOADERS.has(new URL(baseUrl).pathname)) continue;
        if (!m[2] || (m[3] === '${' && !/\.m?js$/.test(m[2]))) throw new ReadError('O jogo carrega um arquivo que não deu para identificar.');
        add(m[2]);
    }
    return urls;
}

function scriptsOf(html) {
    if (/<script\b[^>]*\btype\s*=\s*["']?importmap/i.test(html)) throw new ReadError('A página do jogo mudou de formato.');
    const urls = [];
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
        const src = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
        if (!src) continue;
        const url = new URL(src, PAGE_URL);
        if (url.origin === ORIGIN) urls.push(url);
        else if (/\btype\s*=\s*["']?module/i.test(tag)) throw new ReadError('O jogo passou a carregar código de outro endereço.');
    }
    return urls;
}

const averageLine = (text) => {
    let lines = 1;
    for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lines += 1;
    return text.length / lines;
};
const cleanVersion = (value) => String(value ?? '').trim().replace(/^v/i, '').slice(0, 40);

/**
 * Cria o catálogo de comandos do jogo. Use um só por processo: as contas dividem a mesma leitura.
 * @param {object} [options] fetch, now, log(nivel, texto) e os limites de DEFAULTS.
 * @returns {{ refresh: (hint?: { version?: string }) => Promise<object>, status: (type: string) => 'known'|'missing'|'unknown', describe: () => object, fieldIssue: (frame: object) => { type: string, missing: string[], added: string[] }|null }}
 */
export function createCommandCatalog(options = {}) {
    const limits = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) if (Number.isFinite(options[key])) limits[key] = options[key];
    const doFetch = options.fetch || globalThis.fetch;
    const now = options.now || Date.now;
    const wanted = new Set((options.commands || NEXO_COMMANDS).filter((name) => name.includes('.')));

    const reference = new Map(Object.entries(options.fields || COMMAND_FIELDS));

    let result = null; // última leitura completa: { version, checkedAt, known, count, missing, changes }
    let reason = 'O código do jogo ainda não foi lido.';
    let inFlight = null;
    let versionCheckedAt = -Infinity;
    let failedAt = -Infinity;
    let lastHint = '';
    let baselineTypes = 0;
    const absentSince = new Map(); // comando -> hora da primeira leitura completa sem ele

    const warned = new Set();

    const log = (level, text) => {
        try { options.log?.(level, text); } catch { /* o aviso não pode derrubar a leitura */ }
    };

    const download = async (url, budget) => {
        const left = Math.min(limits.requestTimeoutMs, budget.deadline - performance.now());
        if (left <= 0) throw new ReadError('A leitura do jogo demorou demais.');
        const abort = new AbortController();
        let timer;
        const expired = new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(new ReadError('A leitura do jogo demorou demais.'));
                abort.abort();
            }, left);
        });
        const read = async () => {
            const res = await doFetch(url, {
                signal: abort.signal,
                redirect: 'error',
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                cache: 'no-store',
            });
            if (!res?.ok) throw new ReadError(`O jogo respondeu HTTP ${res?.status ?? '?'} ao ler o código.`);
            if (res.url && new URL(res.url).origin !== ORIGIN) throw new ReadError('O jogo desviou a leitura para outro endereço.');
            const tooBig = () => new ReadError('O código do jogo passou do tamanho esperado.');
            if (Number(res.headers?.get?.('content-length')) > limits.maxFileBytes) throw tooBig();
            const chunks = [];
            let bytes = 0;
            const take = (chunk) => {
                bytes += chunk.byteLength;
                budget.bytes += chunk.byteLength;
                if (bytes > limits.maxFileBytes || budget.bytes > limits.maxTotalBytes) throw tooBig();
                chunks.push(chunk);
            };
            if (res.body?.[Symbol.asyncIterator]) for await (const chunk of res.body) take(chunk);
            else take(Buffer.from(await res.text()));
            return { text: Buffer.concat(chunks).toString('utf8'), bytes, type: String(res.headers?.get?.('content-type') || '') };
        };
        try {
            return await Promise.race([read(), expired]);
        } catch (err) {
            abort.abort();
            throw err;
        } finally {
            clearTimeout(timer);
        }
    };

    const newBudget = () => ({ bytes: 0, deadline: performance.now() + limits.totalTimeoutMs });

    const readVersion = async (budget) => {
        const version = cleanVersion(JSON.parse((await download(HEALTH_URL, budget)).text)?.versao);
        if (!version) throw new ReadError('O jogo não informou a versão.');
        return version;
    };

    const scan = async (text, out, url, enqueue) => {
        for (let at = 0; at < text.length; at += limits.pieceChars) {
            const from = Math.max(0, at - PIECE_OVERLAP);
            for (const href of importsOf(text.slice(from, at + limits.pieceChars), url.href, at + limits.pieceChars >= text.length)) enqueue(href);
            scanPiece(text, from, at + limits.pieceChars, wanted, out, url.pathname === DICTIONARY);
            await nextTurn(); // devolve a vez à thread principal entre os pedaços
        }
    };

    const readGame = async (version, budget) => {
        const out = newScan();
        const page = await download(PAGE_URL, budget);
        const queue = [];
        const seen = new Set();
        const enqueue = (href) => {
            const url = new URL(href);
            if (seen.has(url.pathname)) return;
            if (seen.size >= limits.maxFiles) throw new ReadError('O jogo tem mais arquivos do que o esperado.');
            seen.add(url.pathname);
            queue.push(url);
        };
        const scripts = scriptsOf(page.text);
        const main = scripts.find((url) => url.pathname === MAIN_SCRIPT);
        if (!main) throw new ReadError('A página do jogo mudou de formato.');
        const pageVersion = cleanVersion(main.searchParams.get('v'));
        if (pageVersion && pageVersion !== version) throw new ReadError('O jogo está trocando de versão.');
        for (const url of scripts) enqueue(url);
        await scan(page.text, out, new URL(PAGE_URL), enqueue);

        const readFile = async (url) => {
            const file = await download(url.href, budget);
            if (!file.text.trim() || /text\/html/i.test(file.type) || /^\s*</.test(file.text)) {
                throw new ReadError('Um arquivo do jogo não veio como código.');
            }
            if (url.pathname === MAIN_SCRIPT) {
                if (file.bytes < limits.minAppBytes) throw new ReadError('O código do jogo veio menor do que o esperado.');
                if (averageLine(file.text) > MAX_AVG_LINE) throw new ReadError('O código do jogo está compactado e não dá para conferir.');
            }
            await nextTurn();
            await scan(file.text, out, url, enqueue);
        };
        const running = new Set();
        try {
            while (queue.length || running.size) {
                while (queue.length && running.size < limits.concurrency) {
                    const job = readFile(queue.shift()).finally(() => running.delete(job));
                    running.add(job);
                }
                await Promise.race(running);
            }
        } catch (err) {
            budget.deadline = -Infinity; // uma falha já invalida a leitura: nada novo é baixado
            await Promise.allSettled(running);
            throw err;
        }
        if (await readVersion(budget) !== version) throw new ReadError('O jogo está trocando de versão.');
        return out;
    };

    /** Só o que mudou desde a referência: diferença antiga que funciona não vira aviso. */
    const fieldChanges = (out) => {
        const changes = new Map();
        for (const [name, { all, always }] of confirmableFields(out)) {
            const before = reference.get(name);
            if (!before) continue;
            const removed = before.filter((field) => !all.has(field));
            const added = [...always].filter((field) => !before.includes(field));
            if (removed.length || added.length) changes.set(name, JSON.parse(JSON.stringify({ removed, added })));
        }
        return changes;
    };

    const accept = (version, out) => {
        if (out.types.size < limits.minCommandTypes || out.found.size < wanted.size * limits.minCoverage) {
            throw new ReadError('Poucos comandos conhecidos apareceram no código do jogo.');
        }
        if (out.types.size < baselineTypes * (1 - limits.maxTypeDrop)) {
            throw new ReadError('O código do jogo mudou demais desde a última leitura.');
        }
        baselineTypes = out.types.size;
        const at = now();
        const missing = new Set();
        for (const name of wanted) {
            if (out.found.has(name) || isBuilt(out, name)) {
                absentSince.delete(name);
                continue;
            }
            if (!absentSince.has(name)) absentSince.set(name, at);
            if (at - absentSince.get(name) >= limits.confirmMs) missing.add(name);
        }
        const fresh = [...missing].filter((name) => !warned.has(name));
        for (const name of warned) if (!absentSince.has(name)) warned.delete(name);
        for (const name of fresh) warned.add(name);
        // Os nomes saem de recortes do código: a cópia por JSON solta o texto original da memória.
        const known = new Set(JSON.parse(JSON.stringify([...out.types, ...out.found])));
        result = { version, checkedAt: at, known, count: out.types.size, missing, changes: fieldChanges(out) };
        reason = '';
        if (fresh.length) log('warn', `O jogo não tem mais: ${fresh.join(', ')}. O Nexo deixa de enviar.`);
    };

    const confirmDue = (at) => [...absentSince].some(([name, since]) => !result.missing.has(name) && at - since >= limits.confirmMs)
        || (result.missing.size > 0 && at - result.checkedAt >= limits.recheckMs);

    const run = async (hint) => {
        const at = now();
        const hinted = Boolean(hint) && hint !== lastHint && hint !== result?.version;
        if (hint) lastHint = hint;
        const reread = Boolean(result) && confirmDue(at) && at - versionCheckedAt >= 60_000;
        if (!hinted && !reread) {
            if (result ? at - versionCheckedAt < limits.checkMs : at - failedAt < limits.retryMs) return;
        }
        const budget = newBudget();
        versionCheckedAt = at;
        let version;
        try {
            version = await readVersion(budget);
        } catch (err) {
            // Sem saber a versão, a leitura anterior continua valendo só até o prazo dela.
            if (!result) throw err;
            return;
        }
        if (result?.version === version && !reread) return;
        if (result && result.version !== version) {
            result = null;
            reason = 'O jogo mudou de versão e o código está sendo lido de novo.';
        }
        accept(version, await readGame(version, budget));
    };

    const describe = () => ({
        ready: Boolean(result),
        count: result?.count ?? 0,
        checkedAt: result?.checkedAt ?? null,
        version: result?.version ?? null,
        reason,
        missing: result ? [...result.missing].filter((name) => status(name) === 'missing') : [],
    });

    function status(type) {
        if (!result || typeof type !== 'string') return 'unknown';
        if (result.known.has(type)) return 'known';
        if (result.missing.has(type) && now() - result.checkedAt < limits.missingTtlMs) return 'missing';
        return 'unknown';
    }

    /** Aviso sobre campos que mudaram no jogo; null quando está tudo igual ou não dá para confirmar. Nunca bloqueia. */
    function fieldIssue(frame) {
        const change = result?.changes.get(frame?.t);
        if (!change) return null;
        const sent = Object.keys(frame).filter((field) => frame[field] !== undefined);
        const missing = change.removed.filter((field) => sent.includes(field));
        const added = change.added.filter((field) => !sent.includes(field));
        return missing.length || added.length ? { type: frame.t, missing, added } : null;
    }

    function refresh(hint) {
        inFlight ||= run(cleanVersion(hint?.version))
            .catch((err) => {
                result = null;
                failedAt = now();
                reason = err instanceof ReadError ? err.message : 'Não deu para ler o código do jogo agora.';
            })
            .then(() => {
                inFlight = null;
                return describe();
            });
        return inFlight;
    }

    return { refresh, status, describe, fieldIssue };
}
