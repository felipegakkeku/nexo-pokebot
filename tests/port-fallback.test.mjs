import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { startGuiServer } from '../src/headless/gui-server.mjs';
import { SPEND_LEDGER_FILE } from '../src/headless/spend-ledger.mjs';

const mainSrc = readFileSync(new URL('../src/electron/main.mjs', import.meta.url), 'utf8');

test('porta ocupada ou reservada pelo Windows cai para uma porta livre em vez de impedir a abertura', async () => {
    const start = mainSrc.indexOf('const isPortUnavailable');
    const end = mainSrc.indexOf('\n}\n', start) + 3;
    assert.ok(start > 0 && end > start);
    const open = async (code) => {
        const ports = [];
        const ctx = {
            DATA_ROOT: 'dados', resolve: join, sharedHuntGuide: null, sharedHuntHistory: null, commandCatalog: null, servers: new Map(),
            startGuiServer: async (opts) => {
                ports.push(opts.port);
                if (opts.port !== 0) throw Object.assign(new Error(code), { code });
                return { port: 5, controller: { getRawSession: () => null } };
            },
        };
        runInNewContext(`${mainSrc.slice(start, end)}; globalThis.run = startAccountServer;`, ctx);
        await ctx.run(1);
        return ports;
    };
    assert.deepEqual(await open('EADDRINUSE'), [17890, 0]);
    assert.deepEqual(await open('EACCES'), [17890, 0]);
    await assert.rejects(open('EINVAL'), /EINVAL/);
});

test('servidor que não consegue a porta encerra o próprio controlador', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-porta-'));
    const busy = createServer();
    await new Promise((r) => busy.listen(0, '127.0.0.1', r));
    const realSet = globalThis.setInterval;
    const realClear = globalThis.clearInterval;
    const live = new Set();
    globalThis.setInterval = (...args) => { const timer = realSet(...args); live.add(timer); return timer; };
    globalThis.clearInterval = (timer) => { live.delete(timer); realClear(timer); };
    t.after(async () => {
        for (const timer of live) realClear(timer);
        globalThis.setInterval = realSet;
        globalThis.clearInterval = realClear;
        await new Promise((r) => busy.close(r));
        rmSync(dir, { recursive: true, force: true });
    });
    const now = Date.now();
    // Uma compra sem resposta faz o controlador nascer com o relógio que regrava o livro de gastos.
    writeFileSync(join(dir, SPEND_LEDGER_FILE), JSON.stringify({
        v: 1, spent: {}, fees: {},
        pending: [{ expireAt: now + 600_000, purchase: { listingId: 'a1', ruleId: 'r1', qty: 1, price: 10, currency: 'gold', ts: now } }],
    }));
    await assert.rejects(startGuiServer({
        cwd: dir, port: busy.address().port, autoStart: false, autoLoginOnMissingSession: false,
        disableBrowserProfileSync: true, disableVotePolling: true, headlessHuntGuide: null,
        fetch: async () => { throw new Error('sem rede no teste'); },
        resolveSession: () => { throw new Error('sem sessão'); },
    }), { code: 'EADDRINUSE' });
    assert.equal(live.size, 0, 'nenhum relógio do controlador descartado continua vivo');
});
