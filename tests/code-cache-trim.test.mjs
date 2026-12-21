import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trimChromeProfileCaches, trimPartitionCodeCaches } from '../src/headless/code-cache-trim.mjs';

test('trimPartitionCodeCaches: apaga so o Code Cache que passou do teto', () => {
    const ud = mkdtempSync(join(tmpdir(), 'nexo-ud-'));
    try {
        const big = join(ud, 'Partitions', 'conta1', 'Code Cache', 'js');
        const small = join(ud, 'Partitions', 'conta2', 'Code Cache', 'js');
        const http = join(ud, 'Partitions', 'conta1', 'Cache');
        for (const d of [big, small, http]) mkdirSync(d, { recursive: true });
        for (const n of ['a', 'b', 'c', 'd']) writeFileSync(join(big, n), 'x');
        writeFileSync(join(small, 'a'), 'x');
        for (const n of ['a', 'b', 'c', 'd']) writeFileSync(join(http, n), 'x');
        const out = trimPartitionCodeCaches(ud, 2);
        assert.deepEqual(out.map((o) => o.partition), ['conta1']);
        assert.equal(existsSync(join(ud, 'Partitions', 'conta1', 'Code Cache')), false);
        assert.ok(existsSync(small), 'abaixo do teto fica');
        assert.ok(existsSync(http), 'cache HTTP nao e tocado');
        assert.deepEqual(trimPartitionCodeCaches(join(ud, 'nao-existe')), []);
    } finally {
        rmSync(ud, { recursive: true, force: true });
    }
});

test('trimChromeProfileCaches: limpa o Code Cache do perfil fechado e respeita o lockfile', () => {
    const p = mkdtempSync(join(tmpdir(), 'nexo-prof-'));
    try {
        const cc = join(p, 'Default', 'Code Cache', 'js');
        mkdirSync(cc, { recursive: true });
        for (const n of ['a', 'b', 'c']) writeFileSync(join(cc, n), 'x');
        writeFileSync(join(p, 'lockfile'), '');
        assert.equal(trimChromeProfileCaches(p, 1), 0, 'Chrome aberto: nao mexe');
        assert.ok(existsSync(cc));
        rmSync(join(p, 'lockfile'));
        assert.equal(trimChromeProfileCaches(p, 1), 1);
        assert.equal(existsSync(join(p, 'Default', 'Code Cache')), false);
    } finally {
        rmSync(p, { recursive: true, force: true });
    }
});
