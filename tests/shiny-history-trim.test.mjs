import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { trimJsonlTail } from '../src/headless/gui-server.mjs';

test('trimJsonlTail: abaixo do teto nao mexe; acima fica so o fim, em linhas inteiras', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nexo-jsonl-'));
    try {
        const f = join(dir, 'h.jsonl');
        const lines = Array.from({ length: 200 }, (_, i) => JSON.stringify({ i, pad: 'x'.repeat(40) }));
        writeFileSync(f, `${lines.join('\n')}\n`);
        assert.equal(trimJsonlTail(f, 1_000_000, 500_000), false);
        assert.equal(trimJsonlTail(f, 4000, 2000), true);
        const kept = readFileSync(f, 'utf8').split('\n').filter(Boolean);
        assert.ok(kept.length > 10 && kept.length < 200);
        for (const l of kept) JSON.parse(l);
        assert.equal(JSON.parse(kept.at(-1)).i, 199, 'a linha mais nova fica');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
