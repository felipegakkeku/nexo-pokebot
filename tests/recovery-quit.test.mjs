import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const mainSrc = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');
const slice = (src, from, to) => {
    const start = src.indexOf(from);
    assert.ok(start >= 0, `trecho não encontrado: ${from}`);
    const end = src.indexOf(to, start);
    assert.ok(end > start, `fim não encontrado: ${to}`);
    return src.slice(start, end + to.length);
};

function runSingleLock({ hasLock, argv }) {
    const calls = [];
    const block = slice(mainSrc, "const QUIT_ARG = '--nexo-quit';", 'process.exit(0);\n}');
    runInNewContext(block, {
        app: { requestSingleInstanceLock: () => hasLock, quit: () => calls.push('quit') },
        process: { argv, exit: () => calls.push('exit') },
    });
    return calls;
}

test('--nexo-quit nunca abre o app, mesmo sem outra instância', () => {
    assert.deepEqual(runSingleLock({ hasLock: true, argv: ['nexo', 'main.mjs'] }), []);
    assert.deepEqual(runSingleLock({ hasLock: true, argv: ['nexo', 'main.mjs', '--nexo-quit'] }), ['quit', 'exit']);
    assert.deepEqual(runSingleLock({ hasLock: false, argv: ['nexo', 'main.mjs'] }), ['quit', 'exit']);
});

test('a instância aberta fecha salvando com --nexo-quit e só mostra a janela numa segunda abertura', () => {
    const calls = [];
    let handler = null;
    const ctx = {
        QUIT_ARG: '--nexo-quit',
        isQuitting: false,
        app: { on: (_name, fn) => { handler = fn; }, quit: () => calls.push('quit') },
        showMainWindow: () => calls.push('show'),
    };
    runInNewContext(slice(mainSrc, "app.on('second-instance'", '\n});'), ctx);
    handler({}, ['nexo', 'main.mjs']);
    assert.deepEqual([calls, ctx.isQuitting], [['show'], false]);
    handler({}, ['nexo', 'main.mjs', '--nexo-quit']);
    assert.deepEqual([calls, ctx.isQuitting], [['show', 'quit'], true]);
});

for (const name of ['Recuperar Sessoes Nexo PokeBot.bat', 'Restaurar Config Nexo PokeBot.bat']) {
    test(`${name} pede para salvar e fechar antes de matar o app`, () => {
        const bat = readFileSync(new URL(`../${encodeURIComponent(name)}`, import.meta.url), 'utf8');
        const guard = bat.indexOf("if ($env:NEXO_RECOVERY_NO_KILL -ne '1')");
        const ask = bat.indexOf('Request-NexoQuit', guard);
        const kill = bat.indexOf('Stop-Process', guard);
        assert.ok(guard > 0 && ask > guard && kill > ask, 'o pedido vem dentro do bloco e antes do encerramento forçado');
        assert.match(bat, /ArgumentList \('"\{0\}" --nexo-quit' -f \$mainFile\)/);
        assert.doesNotMatch(bat.replace(/\r\n/g, ''), /\n/, 'o .bat continua com CRLF');
    });
}
