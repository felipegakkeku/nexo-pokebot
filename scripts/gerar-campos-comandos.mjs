// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Regera src/headless/command-fields.mjs a partir de uma cópia do código do jogo (app.js, os módulos .mjs e as subpastas, como shared/).
// Uso: node scripts/gerar-campos-comandos.mjs <pasta com o app.js> <versão do jogo>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFieldReference } from '../src/headless/command-catalog.mjs';

const [, , dir, version] = process.argv;
if (!dir || !version) {
    console.error('Uso: node scripts/gerar-campos-comandos.mjs <pasta com o app.js> <versão do jogo>');
    process.exit(1);
}
const files = readdirSync(dir, { recursive: true }).filter((name) => /\.m?js$/.test(name) && name !== 'i18n.mjs').sort();
if (!files.includes('app.js')) throw new Error(`Não há app.js em ${dir}`);
const { fields, skipped } = buildFieldReference(files.map((name) => readFileSync(join(dir, name), 'utf8')));
const rows = Object.entries(fields).map(([name, list]) => `    '${name}': [${list.map((field) => `'${field}'`).join(', ')}],`);

writeFileSync(new URL('../src/headless/command-fields.mjs', import.meta.url), `// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Campos que a tela do jogo (v${version}) usa em cada comando que o Nexo envia. Arquivo gerado, não edite à mão.
// Para regerar: node scripts/gerar-campos-comandos.mjs <pasta com o app.js> <versão do jogo>
export const COMMAND_FIELDS = Object.freeze({
${rows.join('\n')}
});
`);
console.log(`${rows.length} comandos com campos conferidos.`);
console.log(`Sem conferência de campos (${skipped.length}): ${skipped.join(', ')}`);
