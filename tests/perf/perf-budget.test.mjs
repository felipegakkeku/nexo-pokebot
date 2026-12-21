// Alarme de desempenho: roda o bench do motor e falha se algo ficar ~10x mais lento que a linha de base
// (20/12/2026: snapshot hub 474 us, lite 259 us, batalha 13 us, campo 97 us, estado 83 us, 35 KB).
// Fica em tests/perf e roda sozinho depois da suite (npm run test:perf): em paralelo, a CPU do bench
// atrasava testes de tempo (Chrome real, retomada do updater).
// Folga larga de proposito: pega regressao grande (loop novo no snapshot, JSON gigante), nao ruido de maquina.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BUDGET = {
    'getSnapshot(hub, completo)': 5000,
    'getSnapshot(hub, lite)': 3000,
    'frame batalha (ataque+morte+drop)': 300,
    'frame campo': 1500,
    'frame estado (parcial)': 1500,
    snapshotKB: 120,
};

test('desempenho do motor dentro do orcamento (bench com 600 Pokemon)', { timeout: 120_000 }, () => {
    const script = fileURLToPath(new URL('../../scripts/bench-gui.mjs', import.meta.url));
    const out = execFileSync(process.execPath, [script], { env: { ...process.env, BENCH_JSON: '1' }, encoding: 'utf8', timeout: 110_000 });
    const results = JSON.parse(out.trim().split('\n').pop());
    for (const [key, max] of Object.entries(BUDGET)) {
        assert.ok(Number.isFinite(results[key]), `bench nao mediu ${key}`);
        assert.ok(results[key] <= max, `${key}: ${results[key].toFixed(1)} acima do orcamento ${max} (rode npm run bench)`);
    }
});
