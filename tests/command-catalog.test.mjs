// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { buildFieldReference, createCommandCatalog, literalFields, NEXO_COMMANDS } from '../src/headless/command-catalog.mjs';
import { COMMAND_FIELDS } from '../src/headless/command-fields.mjs';

const MIN = 60_000;
const GONE = 'pvp.info';
const lines = (names) => names.map((name) => `enviar({ t: '${name}' });`).join('\n');
const without = (...gone) => NEXO_COMMANDS.filter((name) => !gone.includes(name));

/** Jogo de mentira: `files` por caminho; função recebe as opções do pedido. */
function fakeGame({ names = NEXO_COMMANDS, app = '', files = {}, version = '1.0.0', ...limits } = {}) {
    const game = {
        clock: 1_000_000,
        requests: [],
        logs: [],
        version,
        names,
        app,
        files: { '/extra.mjs': 'export const extra = 1;\n', ...files },
    };
    const main = () => `import { extra } from './extra.mjs';\n${lines(game.names)}\n${game.app}\n`;
    const fetch = async (url, init) => {
        const { origin, pathname } = new URL(url);
        assert.equal(origin, 'https://pokeidle.io');
        game.requests.push({ url, pathname, init });
        const custom = game.files[pathname];
        if (typeof custom === 'function') return custom(init);
        if (custom != null) return new Response(custom);
        if (pathname === '/saude') return Response.json({ versao: game.version });
        if (pathname === '/app') return new Response(`<html><script type="module" src="app.js?v=${game.version}"></script></html>`);
        if (pathname === '/app.js') return new Response(main());
        return new Response('nada', { status: 404 });
    };
    game.catalog = createCommandCatalog({
        fetch,
        now: () => game.clock,
        log: (level, text) => game.logs.push({ level, text }),
        minAppBytes: 500,
        minCommandTypes: 20,
        ...limits,
    });
    game.count = (pathname) => game.requests.filter((r) => r.pathname === pathname).length;
    game.readTwice = async () => {
        await game.catalog.refresh();
        game.clock += 6 * MIN;
        return game.catalog.refresh();
    };
    return game;
}

const allUnknown = (game) => {
    assert.equal(game.catalog.describe().ready, false);
    assert.notEqual(game.catalog.describe().reason, '');
    for (const name of NEXO_COMMANDS) assert.equal(game.catalog.status(name), 'unknown', name);
};

test('a lista de comandos acompanha o que o código do Nexo envia', () => {
    const dir = new URL('../src/headless/', import.meta.url);
    const sent = new Set();
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.mjs'))) {
        const source = readFileSync(new URL(file, dir), 'utf8');
        for (const m of source.matchAll(/\bt:\s*(?:[^,{}\n]*?\?\s*)?['"`]([a-zA-Z]+(?:\.[a-zA-Z]+)+)['"`](?:\s*:\s*['"`]([a-zA-Z]+(?:\.[a-zA-Z]+)+)['"`])?/g)) {
            for (const name of [m[1], m[2]]) if (name) sent.add(name);
        }
        // Chaves das automações do jogo: o comando vai como segundo argumento.
        for (const m of source.matchAll(/\b(?:withConfig|xpQueue)\('[^']+', '([^']+)'/g)) sent.add(m[1]);
    }
    assert.ok(sent.size > 80);
    assert.deepEqual([...sent].filter((name) => !NEXO_COMMANDS.includes(name)), [], 'inclua os comandos novos em NEXO_COMMANDS');
});

test('antes da primeira leitura nada é bloqueado', () => allUnknown(fakeGame()));

test('leitura completa reconhece os comandos e não identifica a conta', async () => {
    const game = fakeGame();
    const info = await game.catalog.refresh();
    assert.deepEqual([info.ready, info.version, info.checkedAt, info.reason], [true, '1.0.0', game.clock, '']);
    assert.equal(info.count, NEXO_COMMANDS.length);
    for (const name of NEXO_COMMANDS) assert.equal(game.catalog.status(name), 'known');
    for (const { init } of game.requests) {
        assert.equal(init.credentials, 'omit');
        assert.equal(init.redirect, 'error');
        assert.equal(init.headers, undefined);
    }
});

test('ausência só vira missing na segunda leitura, minutos depois, e avisa uma vez', async () => {
    const game = fakeGame({ names: without(GONE) });
    await game.catalog.refresh();
    assert.equal(game.catalog.status(GONE), 'unknown');
    game.clock += 2 * MIN;
    await game.catalog.refresh();
    assert.equal(game.count('/app.js'), 1);
    game.clock += 4 * MIN;
    const info = await game.catalog.refresh();
    assert.equal(game.count('/app.js'), 2);
    assert.equal(game.catalog.status(GONE), 'missing');
    assert.deepEqual(info.missing, [GONE]);
    assert.equal(game.catalog.status('pvp.mensal'), 'known');
    game.clock += 61 * MIN;
    await game.catalog.refresh();
    assert.equal(game.count('/app.js'), 3);
    assert.equal(game.logs.length, 1);
    assert.match(game.logs[0].text, /pvp\.info/);
});

test('jogo fora do ar na hora da segunda leitura não vira um pedido por chamada', async () => {
    const game = fakeGame({ names: without(GONE) });
    await game.catalog.refresh();
    game.files['/saude'] = () => new Response('', { status: 503 });
    game.clock += 6 * MIN;
    await game.catalog.refresh();
    const before = game.requests.length;
    await game.catalog.refresh();
    assert.equal(game.requests.length, before);
    assert.equal(game.catalog.status(GONE), 'unknown');
});

test('comando que volta deixa de ser missing, e ausência antiga perde a validade', async () => {
    const game = fakeGame({ names: without(GONE) });
    await game.readTwice();
    assert.equal(game.catalog.status(GONE), 'missing');
    game.clock += 121 * MIN;
    assert.equal(game.catalog.status(GONE), 'unknown');
    game.names = NEXO_COMMANDS;
    await game.catalog.refresh();
    assert.equal(game.catalog.status(GONE), 'known');
});

test('ping, comando sem ponto e tipo que o Nexo não conhece nunca são missing', async () => {
    const game = fakeGame();
    await game.readTwice();
    for (const type of ['ping', 'hello', 'pvp', 'nao.existe', '', null, undefined, 7, {}]) {
        assert.equal(game.catalog.status(type), 'unknown');
    }
});

test('acha comando em módulo importado, em import dinâmico e fora do campo t', async () => {
    const [a, b, c, d] = ['pvp.quest.resgatarTudo', 'raid.info', 'market.historicoCompras', 'torre.sair'];
    const game = fakeGame({
        names: without(a, b, c, d),
        app: `import {\n  quests,\n} from './quests.mjs';\nconst m = () => import(\`./tarde.mjs\${versao}\`);\nconst modos = { compras: { msg: '${c}' } };`,
        files: {
            '/quests.mjs': "export * from '../shared/fundo.mjs';\n",
            '/shared/fundo.mjs': lines([a]),
            '/tarde.mjs': `const html = "<b data-acao=\\"${d}\\">"; enviar({"t":"${b}"});`,
        },
    });
    await game.readTwice();
    for (const name of [a, b, c, d]) assert.equal(game.catalog.status(name), 'known', name);
});

for (const [label, app] of [
    ['template com prefixo', 'enviar({ t: `pvp.${acao}` });'],
    ['concatenação com prefixo', "const tipo = 'pvp.' + acao;"],
    ['final fixo em template', 'const tipo = `${area}.info`;'],
    ['final fixo em concatenação', "const tipo = area + '.info';"],
    ['prefixo sem ponto no campo t', 'enviar({ t: `pv${resto}` });'],
    ['nome inteiro montado', 'enviar({ t: `${area}.${acao}` });'],
]) {
    test(`nome montado não bloqueia: ${label}`, async () => {
        const game = fakeGame({ names: without(GONE), app });
        const info = await game.readTwice();
        assert.equal(info.ready, true);
        assert.equal(game.catalog.status(GONE), 'unknown');
    });
}

test('comando declarado como configuração conta como existente, mas fica sem conferência de campos', async () => {
    const configured = ['hunt.auto', 'prey.auto', 'compras.auto', 'chocadeira.auto', 'xpfila.salvar', 'casafila.salvar'];
    const card = configured.map((name) => `criar({ campo: 'x', comando: '${name}', sugerir });`).join('\n');
    const game = fakeGame({ names: without(...configured), app: `import './cartoes.mjs';`, files: { '/cartoes.mjs': card } });
    await game.readTwice();
    assert.equal(game.catalog.describe().ready, true);
    for (const name of configured) {
        assert.equal(game.catalog.status(name), 'known', name);
        assert.equal(game.catalog.fieldIssue({ t: name, qualquer: 1 }), null, name);
    }

    game.files['/cartoes.mjs'] = card.replace("'hunt.auto'", "'hunt.outra'");
    game.version = '1.0.1';
    game.clock += 6 * MIN;
    await game.readTwice();
    assert.equal(game.catalog.status('hunt.auto'), 'missing');
    assert.equal(game.catalog.status('prey.auto'), 'known');
});

test('só a câmera de identidade pode importar por variável', async () => {
    const loader = "import './resto.mjs';\nconst fa = await import(FACE_API.modulo);\nenviar({ t: 'pvp.info' });\n";
    const rest = "enviar({ t: 'boss.entrar' });\n";
    const names = without('pvp.info', 'boss.entrar');
    const camera = fakeGame({ names, app: "import './kyc-camera.mjs';", files: { '/kyc-camera.mjs': loader, '/resto.mjs': rest } });
    await camera.catalog.refresh();
    assert.equal(camera.catalog.describe().reason, '');
    // O resto do arquivo continua valendo: nomes e imports com caminho escrito.
    assert.equal(camera.catalog.status('pvp.info'), 'known');
    assert.equal(camera.catalog.status('boss.entrar'), 'known');

    for (const path of ['/outra-tela.mjs', '/shared/kyc-camera.mjs']) {
        const other = fakeGame({ names, app: `import '.${path}';`, files: { [path]: loader, '/resto.mjs': rest, '/shared/resto.mjs': rest } });
        await other.catalog.refresh();
        allUnknown(other);
    }

    const template = fakeGame({ names, app: "import './kyc-camera.mjs';", files: { '/kyc-camera.mjs': 'import(`./${nome}.mjs`);' } });
    await template.catalog.refresh();
    allUnknown(template);
});

test('texto traduzido com o mesmo nome não conta como comando nem como nome montado', async () => {
    const game = fakeGame({
        names: without('raid.inscrever'),
        app: "import './i18n.mjs';\nbt.textContent = t('raid.inscrever');\nx = t(`raid.${fase}`);",
        files: { '/i18n.mjs': "export const pt = {\n  'raid.inscrever': 'Inscrever',\n};\n" },
    });
    await game.readTwice();
    assert.equal(game.catalog.status('raid.inscrever'), 'missing');
});

const htmlPage = (body) => () => new Response(body, { headers: { 'content-type': 'text/html' } });
for (const [label, setup] of [
    ['módulo importado não veio', { files: { '/extra.mjs': () => new Response('', { status: 503 }) } }],
    ['módulo veio como página', { files: { '/extra.mjs': htmlPage('<!doctype html><p>oi</p>') } }],
    ['módulo veio vazio', { files: { '/extra.mjs': ' ' } }],
    ['falha de rede', { files: { '/app.js': () => { throw new TypeError('fetch failed'); } } }],
    ['página de verificação no lugar do jogo', { files: { '/app': htmlPage('<title>Aguarde</title>') } }],
    ['página com importmap', { files: { '/app': '<script type="importmap">{}</script><script type="module" src="app.js"></script>' } }],
    ['módulo em outro endereço', { app: "import x from 'https://exemplo.com/x.mjs';" }],
    ['import com caminho em variável', { app: 'const m = await import(caminho);' }],
    ['saude sem versão', { files: { '/saude': '{}' } }],
    ['saude ilegível', { files: { '/saude': '<html>' } }],
    ['app.js pequeno demais', { minAppBytes: 1_000_000 }],
    ['poucos tipos de comando', { minCommandTypes: 500 }],
    ['cobertura baixa', { names: NEXO_COMMANDS.slice(0, 70) }],
    ['arquivos demais', { maxFiles: 1 }],
    ['arquivo grande demais', { maxFileBytes: 600 }],
    ['total grande demais', { maxTotalBytes: 1500 }],
    ['código compactado', { files: { '/app.js': lines(without(GONE)).replaceAll('\n', '') } }],
    ['pedido que nunca responde', { requestTimeoutMs: 20, files: { '/extra.mjs': () => new Promise(() => {}) } }],
]) {
    test(`leitura sem garantia deixa tudo unknown: ${label}`, async () => {
        const game = fakeGame({ names: without(GONE), ...setup });
        await game.catalog.refresh();
        allUnknown(game);
        const before = game.requests.length;
        game.clock += 2 * MIN;
        await game.catalog.refresh();
        assert.equal(game.requests.length, before, 'espera antes de tentar de novo');
        game.clock += 10 * MIN;
        await game.catalog.refresh();
        assert.ok(game.requests.length > before);
        allUnknown(game);
    });
}

test('falha depois de confirmar uma ausência libera o comando', async () => {
    const game = fakeGame({ names: without(GONE) });
    await game.readTwice();
    assert.equal(game.catalog.status(GONE), 'missing');
    game.version = '1.0.1';
    game.files['/extra.mjs'] = () => new Response('', { status: 500 });
    game.clock += 11 * MIN;
    await game.catalog.refresh();
    allUnknown(game);
});

test('troca de versão no meio da leitura não vale', async () => {
    const game = fakeGame();
    game.files['/extra.mjs'] = () => {
        game.version = '1.0.1';
        return new Response('export const extra = 1;');
    };
    await game.catalog.refresh();
    allUnknown(game);
});

test('queda brusca de tipos entre versões deixa tudo unknown', async () => {
    const outros = Array.from({ length: 100 }, (_, i) => `outro.tipo${i}`);
    const game = fakeGame({ app: lines(outros) });
    await game.catalog.refresh();
    game.app = '';
    game.version = '1.0.1';
    await game.catalog.refresh({ version: '1.0.1' });
    allUnknown(game);
});

test('oito contas dividem a mesma leitura e só versão nova relê', async () => {
    const game = fakeGame();
    await Promise.all(Array.from({ length: 8 }, () => game.catalog.refresh({ version: 'v1.0.0' })));
    assert.equal(game.count('/app.js'), 1);
    const before = game.requests.length;
    await game.catalog.refresh();
    assert.equal(game.requests.length, before);
    game.clock += 11 * MIN;
    await game.catalog.refresh();
    assert.equal(game.count('/app.js'), 1);
    assert.equal(game.requests.length, before + 1);
    game.version = '1.0.1';
    await game.catalog.refresh({ version: '1.0.1' });
    assert.equal(game.count('/app.js'), 2);
    assert.equal(game.catalog.describe().version, '1.0.1');
    // Uma versão informada errada não pode virar um pedido por chamada.
    await game.catalog.refresh({ version: 'outra' });
    const after = game.requests.length;
    await game.catalog.refresh({ version: 'outra' });
    assert.equal(game.requests.length, after);
});

test('refresh nunca lança, nem com entrada estranha ou aviso quebrado', async () => {
    const game = fakeGame({ names: without(GONE), log: () => { throw new Error('x'); } });
    await game.catalog.refresh(null);
    game.clock += 6 * MIN;
    await game.catalog.refresh({ version: {} });
    assert.equal(game.catalog.status(GONE), 'missing');
});

test('nome e import cortados entre dois pedaços continuam sendo lidos', async () => {
    const names = without('raid.info');
    for (const pieceChars of [997, 1009, 1021]) {
        const game = fakeGame({
            names,
            pieceChars,
            app: `${'// enchimento\n'.repeat(60)}const m = () => import('./tarde.mjs');\n`.repeat(4),
            files: { '/tarde.mjs': lines(['raid.info']) },
        });
        const info = await game.catalog.refresh();
        assert.equal(info.reason, '');
        assert.equal(info.count, NEXO_COMMANDS.length);
    }
});

test('lê os campos de um literal e recusa o que não dá para confirmar', () => {
    const read = (code) => literalFields(code, 0);
    assert.deepEqual(read("{ t: 'x', slot, 'nome-x': 1, lista: [{ a: 1 }, (b, c)], fim, }"), ['t', 'slot', 'nome-x', 'lista', 'fim']);
    assert.deepEqual(read("{ a: `x${f({ b: `}` })}, y`, c: ok ? '},' : \"it's\", /* d: 1, */ e: n / 2, // f: 1\n g }"), ['a', 'c', 'e', 'g']);
    for (const code of ['{ t, ...extra }', '{ [chave]: 1 }', '{ a: /[}]/ }', '{ a: 1', '{ a: (1 }', 'x', `{ a: '${'x'.repeat(5000)}' }`]) {
        assert.equal(read(code), null, code);
    }
});

test('a referência embutida só tem comandos do Nexo e listas de campos', () => {
    assert.ok(Object.keys(COMMAND_FIELDS).length > 60);
    for (const [name, fields] of Object.entries(COMMAND_FIELDS)) {
        assert.ok(NEXO_COMMANDS.includes(name), name);
        assert.ok(Array.isArray(fields) && !fields.includes('t'), name);
    }
});

test('a referência une os usos e separa os comandos sem conferência', () => {
    const { fields, skipped } = buildFieldReference([
        "enviar({ t: 'team.move', pokemonId, slot }); enviar({ t: 'team.move', pokemonId, antes: 1 });",
        "enviar({ t: 'raid.info' }); if (m.t === 'raid.info') pintar(); x = t(ok ? 'raid.info' : 'raid.nada');",
        "enviar({ t: 'boss.auto', ...regra }); enviar({ t: 'boss.entrar', key }); const outro = { msg: 'boss.entrar' };",
    ]);
    assert.deepEqual(fields, { 'raid.info': [], 'team.move': ['antes', 'pokemonId', 'slot'] });
    for (const name of ['boss.auto', 'boss.entrar', 'boss.sair']) assert.ok(skipped.includes(name), name);
});

const TROCA = 'team.move';
const fieldGame = (app, extra = {}) => fakeGame({
    names: without(TROCA),
    app,
    fields: { [TROCA]: ['pokemonId', 'slot'] },
    ...extra,
});

test('campo que sumiu e campo novo obrigatório viram aviso, sem bloquear', async () => {
    const game = fieldGame("enviar({ t: 'team.move', pokemonId, posicao: 1, equipe, extra });\nenviar({ t: 'team.move', pokemonId, posicao, equipe });");
    const frame = { t: TROCA, pokemonId: 1, slot: 2 };
    assert.equal(game.catalog.fieldIssue(frame), null);
    await game.catalog.refresh();
    assert.deepEqual(game.catalog.fieldIssue(frame), { type: TROCA, missing: ['slot'], added: ['posicao', 'equipe'] });
    assert.deepEqual(game.catalog.fieldIssue({ t: TROCA, pokemonId: 1, slot: undefined, posicao: 1, equipe: 1 }), null);
    assert.equal(game.catalog.status(TROCA), 'known');
    for (const odd of [null, undefined, 'team.move', {}, { t: 5 }, { t: 'ping' }]) assert.equal(game.catalog.fieldIssue(odd), null);
});

for (const [label, app, frame] of [
    ['nada mudou', "enviar({ t: 'team.move', pokemonId, slot });", {}],
    ['diferença que já existia', "enviar({ t: 'team.move', pokemonId, slot });", { pokemonId: 1, antigo: 1 }],
    ['campo novo só em parte dos usos', "enviar({ t: 'team.move', pokemonId, slot });\nenviar({ t: 'team.move', pokemonId, slot, novo });", { pokemonId: 1, slot: 1 }],
    ['spread', "enviar({ t: 'team.move', ...pedido });", { pokemonId: 1, slot: 1 }],
    ['um uso fora do literal', "enviar({ t: 'team.move', pokemonId });\nconst msg = { t: modo.msg }; const modo = { msg: 'team.move' };", { slot: 1 }],
    ['nome que pode ser montado', "enviar({ t: 'team.move', pokemonId });\nenviar({ t: `team.${acao}`, slot });", { slot: 1 }],
]) {
    test(`campos sem aviso: ${label}`, async () => {
        const game = fieldGame(app);
        assert.equal((await game.catalog.refresh()).ready, true);
        assert.equal(game.catalog.fieldIssue({ t: TROCA, ...frame }), null);
    });
}

test('leitura incompleta e comando fora da referência não geram aviso de campo', async () => {
    const app = "enviar({ t: 'team.move', outro });";
    const partial = fieldGame(app, { files: { '/extra.mjs': () => new Response('', { status: 500 }) } });
    const noReference = fieldGame(app, { fields: {} });
    for (const game of [partial, noReference]) {
        await game.catalog.refresh();
        assert.equal(game.catalog.fieldIssue({ t: TROCA, slot: 1 }), null);
    }
});

test('literal cortado entre dois pedaços é lido inteiro', async () => {
    const long = `enviar({ t: 'team.move', pokemonId, ${Array.from({ length: 60 }, (_, i) => `campoComprido${i}: valor`).join(',\n ')}, slot });`;
    for (const pieceChars of [997, 1009, 1021]) {
        const game = fieldGame(long, { pieceChars });
        await game.catalog.refresh();
        assert.equal(game.catalog.fieldIssue({ t: TROCA, pokemonId: 1, slot: 1 }).missing.length, 0);
        assert.equal(game.catalog.fieldIssue({ t: TROCA, pokemonId: 1, slot: 1 }).added.length, 60);
    }
});
