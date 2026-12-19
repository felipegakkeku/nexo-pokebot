// SPDX-License-Identifier: AGPL-3.0-only
// Gera o projeto nodejs-mobile (Node 18, arm64) embutido no APK Android.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.env.NEXO_NODE_OUTDIR || join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'nodejs-project'));
const H = join(ROOT, 'src', 'headless');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'assets'), { recursive: true });

await build({
    entryPoints: {
        main: join(H, 'mobile-node-main.mjs'),
        'hunt-guide-worker': join(H, 'hunt-guide-worker.mjs'),
        'native-hunt-analyser': join(H, 'native-hunt-analyser.mjs'),
    },
    outdir: OUT,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    splitting: false,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    logLevel: 'info',
    legalComments: 'none',
    banner: {
        js: "import { createRequire as __nexoCreateRequire } from 'node:module';\nconst require = __nexoCreateRequire(import.meta.url);",
    },
});

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
writeFileSync(join(OUT, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, type: 'module', private: true }, null, 2) + '\n');
cpSync(join(H, 'mobile-hub.html'), join(OUT, 'mobile-hub.html'));
cpSync(join(H, 'farm-presets.js'), join(OUT, 'farm-presets.js'));
const icon = join(ROOT, 'assets', 'nexo-pokebot-icon.png');
if (existsSync(icon)) cpSync(icon, join(OUT, 'assets', 'nexo-pokebot-icon.png'));
// nodejs-mobile v18.20.4 arm64 nao tem ICU completo: escapes \p{...}/\P{...} derrubam o runtime no boot.
const unicodePropRe = /\\[pP]\{/;
for (const file of ['main.mjs', 'hunt-guide-worker.mjs', 'native-hunt-analyser.mjs']) {
    const content = readFileSync(join(OUT, file), 'utf8');
    const match = unicodePropRe.exec(content);
    if (match) {
        const line = content.slice(0, match.index).split('\n').length;
        throw new Error(`[build-mobile-node] Escape Unicode nao suportado pelo nodejs-mobile em ${file}:${line}: ${match[0]}`);
    }
}

console.log(`[build-mobile-node] OK -> ${OUT}`);
