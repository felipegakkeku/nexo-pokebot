// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Abre cópias descartáveis do app e confere se ele chega ao Hub, sem encostar no Nexo em uso.
// Uso: npm run testar-abertura   (-- --escondido abre só na bandeja; -- --segundos=20 muda o tempo que ele precisa ficar de pé)
//
// Pasta de dados vazia não basta para isolar: sem sessão, o app procura uma no Chrome da pessoa e conecta a
// conta real. Por isso as pastas do usuário também apontam para dentro da cópia.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { START_MINIMIZED_FLAG } from '../src/desktop/autostart.mjs';
import { STALE_SHORTCUT_NAME } from '../src/desktop/stale-shortcut.mjs';

const run = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BRANDED = 'Nexo PokeBot.exe';
const HUB_TIMEOUT_MS = 40_000;
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** `C:\x` vira `c:\x`: a 1.0.36 fechava ao abrir quando o caminho vinha assim. */
export const lowerDrive = (file) => file.replace(/^[A-Z]:/, (drive) => drive.toLowerCase());

/**
 * Ambiente em que o app não enxerga nada da pessoa: nem dados do Nexo, nem navegadores, nem chaves do terminal.
 * @param {object} env Ambiente de origem.
 * @param {string} dir Pasta descartável do cenário.
 * @returns {object} Ambiente novo, sem alterar o de origem.
 */
export function isolatedEnv(env, dir) {
    const home = join(dir, 'casa');
    const own = {
        USERPROFILE: home,
        HOME: home,
        LOCALAPPDATA: join(home, 'AppData', 'Local'),
        APPDATA: join(home, 'AppData', 'Roaming'),
        TEMP: join(home, 'AppData', 'Local', 'Temp'),
        TMP: join(home, 'AppData', 'Local', 'Temp'),
        NEXO_DATA_DIR: join(dir, 'dados'),
    };
    const kept = Object.entries(env).filter(([key]) => {
        const name = key.toUpperCase(); // no Windows o nome não diferencia maiúsculas
        return !(name in own) && !/^(POKEIDLE_|NEXO_|ELECTRON_|NODE_)/.test(name);
    });
    return { ...Object.fromEntries(kept), ...own };
}

/** Sessões que apareceram na pasta de dados: qualquer uma significa que o isolamento furou. */
export function findSessions(dataDir) {
    if (!existsSync(dataDir)) return [];
    return readdirSync(dataDir, { recursive: true }).map(String).filter((rel) => /session.*\.json/i.test(basename(rel)));
}

const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

/** O que o app não pode mudar no Windows da pessoa durante o teste. */
async function machineState() {
    const lnk = join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', STALE_SHORTCUT_NAME);
    const autostart = await run('reg', ['query', RUN_KEY, '/v', 'com.nexo.pokebot'], { windowsHide: true }).then((r) => r.stdout.trim(), () => '');
    return { shortcut: existsSync(lnk) ? statSync(lnk).mtimeMs : 0, autostart };
}

/** Processos do app abertos por este teste, achados pelo nome único da pasta. */
async function ownProcesses(tag) {
    const ps = `Get-CimInstance Win32_Process -Filter "Name='${BRANDED}' OR Name='electron.exe'" | Where-Object { $_.CommandLine -like '*${tag}*' } | ForEach-Object { "$($_.ProcessId)|$($_.Name)" }`;
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    return stdout.split(/\r?\n/).filter(Boolean).map((line) => ({ pid: Number(line.split('|')[0]), name: line.split('|')[1] }));
}

function prepareCopy(dir) {
    const app = join(dir, 'app');
    for (const sub of ['app', 'dados', join('casa', 'AppData', 'Roaming'), join('casa', 'AppData', 'Local', 'Temp')]) mkdirSync(join(dir, sub), { recursive: true });
    for (const rel of ['src', 'assets', 'dist', 'package.json', 'headless-farm.mjs']) {
        if (existsSync(join(ROOT, rel))) cpSync(join(ROOT, rel), join(app, rel), { recursive: true });
    }
    symlinkSync(join(ROOT, 'node_modules'), join(app, 'node_modules'), 'junction');
    return app;
}

async function checkScenario({ dir, exe, lower, hidden, aliveMs }) {
    const app = prepareCopy(dir);
    const fix = lower ? lowerDrive : (file) => file;
    const args = [fix(join(app, 'src', 'electron', 'main.mjs')), '--mute-audio', ...(hidden ? [START_MINIMIZED_FLAG] : [])];
    const child = spawn(fix(join(app, 'node_modules', 'electron', 'dist', exe)), args, { cwd: fix(app), env: isolatedEnv(process.env, dir), stdio: 'ignore' });
    let exit = null;
    child.on('error', (err) => { exit = err.message; });
    child.on('exit', (code) => { exit = code; });

    const problems = [];
    const startedAt = Date.now();
    const signalFile = join(app, '.pokebot-boot-ok.json');
    let signal = null;
    while (Date.now() - startedAt < HUB_TIMEOUT_MS) {
        signal = readJson(signalFile);
        // Pelo electron.exe, o primeiro processo passa a vez e sai com 0: aí quem conta é o do sinal
        if (signal?.stage === 'hub' || (exit !== null && !(exe !== BRANDED && exit === 0))) break;
        await sleep(200);
    }
    const hubMs = Date.now() - startedAt;
    if (signal?.stage !== 'hub') problems.push(`não chegou ao Hub (parou em "${signal?.stage || 'nada'}"${exit === null ? '' : `, saída ${exit}`})`);
    else {
        await sleep(aliveMs);
        const alive = await run('tasklist', ['/FI', `PID eq ${signal.pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }).then((r) => r.stdout, () => '');
        if (!alive.includes(`"${signal.pid}"`)) problems.push('fechou sozinho depois de abrir o Hub');
        else if (!alive.includes(BRANDED)) problems.push(`rodou com outro nome de processo: ${alive.split(',')[0]}`);
    }
    const sessions = findSessions(join(dir, 'dados'));
    if (sessions.length) problems.push(`achou uma sessão que não devia: ${sessions.join(', ')}`);
    const crash = join(dir, 'dados', '.pokebot-hub-data', 'crash.log');
    if (existsSync(crash) && statSync(crash).size) problems.push(`gravou erro no crash.log:\n${readFileSync(crash, 'utf8').slice(0, 1500)}`);
    return { hubMs, problems };
}

/** Desfaz a junção antes de apagar: a limpeza nunca pode entrar no node_modules de verdade. */
async function removeCopies(base) {
    for (const name of readdirSync(base)) {
        const link = join(base, name, 'app', 'node_modules');
        if (existsSync(link)) rmdirSync(link);
        if (existsSync(link)) throw new Error(`Junção ainda existe em ${link}: nada foi apagado.`);
    }
    // O app abre um PowerShell próprio, que ainda segura a pasta por um instante depois que ele sai
    for (let left = 30; ; left -= 1) {
        try { rmSync(base, { recursive: true, force: true }); return; } catch (err) {
            if (!left) throw new Error(`a cópia ficou em ${base}: ${err.code}`, { cause: err });
            await sleep(500);
        }
    }
}

async function main() {
    if (process.platform !== 'win32') throw new Error('Este teste só roda no Windows.');
    const hidden = process.argv.includes('--escondido');
    const seconds = Number(process.argv.find((arg) => arg.startsWith('--segundos='))?.split('=')[1]) || 15;
    const electronDist = join(ROOT, 'node_modules', 'electron', 'dist');
    if (!existsSync(join(electronDist, BRANDED))) throw new Error('Falta o executável do Nexo. Rode antes: npm run brand:runtime');
    const scenarios = [
        { name: 'caminho normal', exe: BRANDED },
        { name: 'caminho com c: minúsculo', exe: BRANDED, lower: true },
        ...(existsSync(join(electronDist, 'electron.exe')) ? [{ name: 'aberto pelo electron.exe', exe: 'electron.exe' }] : []),
    ];
    // realpath: o TEMP pode vir no formato curto (GAKKE~1), e a busca dos processos usa o nome da pasta
    const base = mkdtempSync(join(realpathSync.native(tmpdir()), 'nexo-abertura-'));
    const before = await machineState();
    let failed = false;
    try {
        const results = await Promise.all(scenarios.map((s, i) => checkScenario({ ...s, hidden, aliveMs: seconds * 1000, dir: join(base, String(i + 1)) })
            .catch((err) => ({ hubMs: 0, problems: [`o teste não rodou: ${err.message}`] }))));
        results.forEach(({ hubMs, problems }, i) => {
            if (problems.length) failed = true;
            console.log(problems.length ? `FALHOU  ${scenarios[i].name}` : `OK      ${scenarios[i].name}: Hub em ${(hubMs / 1000).toFixed(1)} s e de pé por mais ${seconds} s`);
            for (const text of problems) console.log(`        ${text}`);
        });
    } finally {
        for (const { pid } of await ownProcesses(basename(base))) {
            try { process.kill(pid, 'SIGKILL'); } catch { /* já saiu junto com o principal */ }
        }
        await removeCopies(base);
    }
    const after = await machineState();
    if (after.shortcut !== before.shortcut) { failed = true; console.log(`FALHOU  o teste mexeu no atalho ${STALE_SHORTCUT_NAME} do menu Iniciar`); }
    if (after.autostart !== before.autostart) { failed = true; console.log('FALHOU  o teste mexeu no início automático do Nexo'); }
    process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    await main().catch((err) => { console.error(`FALHOU  ${err.message}`); process.exitCode = 1; });
}
