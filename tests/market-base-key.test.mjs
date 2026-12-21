import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMarketBase, saleKey, MARKET_BASE_FILE } from '../src/headless/market-base.mjs';

test('saleKey: numero estavel, distinto por venda e idempotente', () => {
    const a = saleKey('p|1|10|500|Ash');
    assert.equal(typeof a, 'number');
    assert.ok(Number.isSafeInteger(a));
    assert.equal(saleKey('p|1|10|500|Ash'), a);
    assert.notEqual(saleKey('p|1|10|501|Ash'), a);
    assert.equal(saleKey(a), a);
    const seen = new Set();
    for (let i = 0; i < 50_000; i++) seen.add(saleKey(`p|${1_797_000_000_000 + i}|${i}|${i * 7}|v${i % 97}`));
    assert.equal(seen.size, 50_000, 'sem colisao em 50 mil chaves');
});

test('market-base: chave numerica, sem duplicar e base antiga com chave em texto convertida', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-mkey-'));
    try {
        const now = Date.now();
        const linha = { tipo: 'pokemon', em: now - 1000, bruto: 500, moeda: 'gold', pokemonId: 77, vendedor: 'Ash', ficha: { speciesId: 4, level: 10 } };
        const legacyKey = `p|${linha.em}|77|500|Ash`;
        writeFileSync(join(dir, MARKET_BASE_FILE), JSON.stringify({
            v: 1, lastSyncAt: 0, syncBy: null, medias: null,
            sales: [{ k: legacyKey, t: 'p', em: linha.em, sp: 4, lv: 10, sh: 0, iv: null, q: null, pot: null, pr: 500, m: 'gold' }],
        }));
        const base = createMarketBase({ cwd: dir, nowFn: () => now });
        base.load({ force: true });
        assert.equal(base.stats().total, 1);
        assert.ok(base.hasKey(legacyKey), 'chave antiga achada pelo texto');
        assert.equal(base.ingestHistory([linha]), 0, 'a mesma venda nao entra de novo');
        assert.equal(base.ingestHistory([{ ...linha, bruto: 600 }]), 1);
        const keys = [];
        base.eachSale((s) => keys.push(s.k));
        assert.ok(keys.every((k) => typeof k === 'number'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('market-base: marcar a sincronizacao nao regrava a base grande', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-mb-sync-'));
    try {
        let now = 1_700_000_000_000;
        writeFileSync(join(dir, MARKET_BASE_FILE), JSON.stringify({ v: 1, lastSyncAt: 0, syncBy: null, medias: null, sales: [] }));
        const base = createMarketBase({ cwd: dir, nowFn: () => now });
        base.load({ force: true });
        const before = statSync(join(dir, MARKET_BASE_FILE)).mtimeMs;
        base.markSynced('conta-1');
        assert.equal(base.save(), false, 'nada a gravar na base so pelo horario');
        assert.equal(statSync(join(dir, MARKET_BASE_FILE)).mtimeMs, before);
        assert.ok(base.syncedRecently(60_000));
        now += 1000;
        const other = createMarketBase({ cwd: dir, nowFn: () => now });
        other.load({ force: true });
        assert.equal(other.stats().lastSyncAt, now - 1000, 'outra instancia le o horario do arquivo pequeno');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
