// SPDX-License-Identifier: AGPL-3.0-only
// Captura telas do Hub com 4 contas simuladas, sem conectar em conta nenhuma.
// Uso, na raiz do projeto: "node_modules/electron/dist/Nexo PokeBot.exe" scripts/ui-shot.cjs <pasta-saida> [cenas.json]
// Cada cena: { nome, largura, altura, tema, idioma, modo: 'split|grid|panel-only|panels-grid', jogos: [1,2], js, espera, vazio }
//   js    = código rodado na página antes da foto (abrir diálogo, trocar aba). O valor devolvido sai no console.
//   pagina = 'minihud.html' fotografa o Mini-HUD; busca = { popout: 'activity', acc: '1' } fotografa uma janela destacada.
//   vazio = true mostra o Hub sem nenhuma conta conectada (primeiro uso).
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = join(__dirname, '..');
const OUT = resolve(process.argv[2] || 'ui-shots');
const SCENES = process.argv[3] ? JSON.parse(readFileSync(resolve(process.argv[3]), 'utf8')) : [
    { nome: 'grade', modo: 'grid', jogos: [1, 2, 3, 4] },
    { nome: 'painel-jogo', modo: 'split', jogos: [1] },
    { nome: 'painel-conta', modo: 'panel-only' },
    { nome: 'resumo', modo: 'panels-grid' },
];
// Na saída o Windows ainda segura os arquivos do perfil: quem limpa é a rodada seguinte (1 h de folga para as simultâneas)
for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith('nexo-ui-shot-')) continue;
    const dir = join(tmpdir(), name);
    try { if (Date.now() - statSync(dir).mtimeMs > 3600_000) rmSync(dir, { recursive: true, force: true }); } catch { /* em uso */ }
}
const TMP = mkdtempSync(join(tmpdir(), 'nexo-ui-shot-'));
app.setPath('userData', join(TMP, 'ud'));
// Só as imagens públicas dos sprites passam; jogo e serviços ficam sem endereço
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE raw.githubusercontent.com');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const NICKS = ['Aline', 'Bruno', 'Treinador Comprido', 'Duda'];
const LEAD = [[6, 'Charizard'], [9, 'Blastoise'], [3, 'Venusaur'], [25, 'Pikachu']];
const HUNTS = [[413, 'Wormadam'], [391, 'Monferno'], [419, 'Floatzel'], [456, 'Finneon']];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function createAccount(createHeadlessController, i) {
    const nick = NICKS[i];
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const token = `${b64({ alg: 'none' })}.${b64({ nick, contaId: i + 1, provedor: 'google', exp })}.x`;
    const dir = join(TMP, `c${i + 1}`);
    mkdirSync(dir, { recursive: true });
    // Vendas de mentira para a tela de preços ter números
    const sales = Array.from({ length: 600 }, (_, k) => ({
        k: `p${k}`, t: 'p', em: Date.now() - k * 3_000_000, sp: 1 + (k * 7) % 61, lv: 50 + (k % 40), sh: k % 3 === 0 ? 1 : 0, pot: k % 5 + 1, nota: 5, pr: 90 + (k * 37) % 1400, m: k % 4 ? 'orb' : 'gold',
    })).reverse();
    writeFileSync(join(dir, '.pokebot-market-base.json'), JSON.stringify({ v: 1, lastSyncAt: Date.now(), sales }));
    let ws;
    const [pokeId, nome] = LEAD[i];
    const pokemons = Array.from({ length: 60 }, (_, k) => ({
        id: 1000 + k, speciesId: k ? k + 1 : pokeId, nome: k ? `Pokemon ${k}` : nome, level: k ? 50 + k : 2300 + i * 120,
        hp: 420 + i * 120, maxHp: 900, shiny: k % 17 === 0, ivs: { hp: 20, atk: 21, def: 22, spa: 23, spd: 24, spe: 25 },
        local: k < 6 ? 'equipe' : (k % 3 ? 'depot' : 'colecao'),
    }));
    const hunts = HUNTS.map(([id, n], k) => ({ slug: `h${k}`, nome: n, nivel: 1000 + k * 250, especies: [{ pokeId: id, nome: n, pontos: 5 }] }));
    const welcome = {
        t: 'welcome', hunts, catalogoBolas: [{ id: 1, nome: 'Poke Ball', priceGold: 5 }, { id: 4, nome: 'Ultra Ball', priceGold: 130 }],
        estado: { cheio: true, nick, level: 2281 + i * 100, gold: 195_875_396 + i * 9e7, diamonds: 28 * i, huntSlug: `h${i}`, activeId: 1000, balls: { 1: 500, 4: 1200 }, items: { 200: 30 }, automation: {}, pokemons },
    };
    const controller = createHeadlessController({
        cwd: dir, configPath: join(dir, 'cfg.json'), liveRunner: async () => {}, liveDisposer: () => {},
        fetch: async () => { throw new Error('sem rede'); },
        resolveSession: () => ({ nick, token, provedor: 'google', dispositivo: 'd', prefs: {}, payload: { nick, exp }, source: 'mock', cachePath: join(dir, 's.json') }),
        wsFactory: () => {
            ws = { readyState: 1, send() {}, close() { this.readyState = 3; } };
            queueMicrotask(() => { ws.onopen?.(); ws.onmessage?.({ data: JSON.stringify(welcome) }); });
            return ws;
        },
    });
    await controller.start?.();
    await wait(200);
    for (let k = 0; k < 230 + i * 60; k += 1) {
        ws?.onmessage?.({ data: JSON.stringify({ t: 'batalha', ev: [{ k: 'ataque' }, { k: 'morte', quem: 'selvagem', xpPokemon: 500_000, xpTreinador: 500_000, ouro: 4005, drops: [{ itemId: 200, qtd: 1 }] }] }) });
    }
    return controller;
}

// Dicas de recurso desligado, no formato que o motor entrega em cada conta
const TIPS = [
    { id: 'potion-restock', title: 'As poções estão acabando', text: 'No ritmo desta sessão elas não duram mais uma hora. A reposição automática compra antes de faltar.', target: 'cRestock', cost: 'gold' },
    { id: 'prey', title: 'Prey automática', text: 'O bot pode rolar a Prey da hunt atual e trocar quando ela acaba.', target: 'cPrey', cost: 'gold' },
    { id: 'lives', title: 'Bônus das lives', text: 'Ligue a coleta das lives para ganhar bônus de XP, captura e Shiny.', target: 'cLives', cost: '' },
];

function accountSnapshot(controller, i, embedded, full) {
    const s = structuredClone(controller.getSnapshot({ includeHunts: full, includeCatalogs: full }));
    s.account = i + 1;
    s.port = 0;
    s.embeddedActive = embedded.has(i + 1);
    if (embedded.has(i + 1) && s.status === 'connected') s.status = 'bridge';
    // Sessão de ~28 minutos, para os cartões mostrarem números do tamanho real
    const st = s.stats || {};
    Object.assign(st, {
        startedAt: Date.now() - 1_703_000, uptimeSec: 1703, xpPerHour: 701_100_000 / (i + 1), xpGained: 331_800_000 / (i + 1),
        goldPerHour: 3_440_000 / (i + 1), netGoldPerHour: i === 2 ? -183_000 : 3_440_000 / (i + 1), goldGained: 1_630_000 / (i + 1), spentGold: 57_000 * (i + 1),
        kills: 421 - i * 60, killsPerHour: 890 - i * 120, captures: 4 - i, shiniesCaptured: i === 1 ? 1 : 0,
    });
    s.featureTips = structuredClone(TIPS);
    return s;
}

const EMPTY = { status: 'disconnected', trainer: { nick: '-' }, session: null, stats: {}, config: {} };
const PRELOAD = `
const { ipcRenderer } = require('electron');
const listen = new Set(['onJornadaState','onJornadaAlert','onBellEvent','onPlaySound','onSoundConfigChanged','onUpdateState','onUpdateOpen','onAviso','onHubVisibility','onEcoAllHeadless','onFocusAccount','onMobileHandoffPaused','onMiniHudState','onWebviewSend','onWebviewReadHunt']);
window.pokeHub = new Proxy({}, { get: (_t, name) => listen.has(name)
    ? (cb) => { (window.__uiHandlers ||= {})[name] = cb; return () => {}; }
    : (...args) => ipcRenderer.invoke('ui-shot', String(name), JSON.parse(JSON.stringify(args))) });
`;

app.whenReady().then(async () => {
    mkdirSync(OUT, { recursive: true });
    const preload = join(TMP, 'preload.cjs');
    writeFileSync(preload, PRELOAD);
    const load = (p) => import(pathToFileURL(join(ROOT, p)).href);
    (await load('src/headless/secret-store.mjs')).setSecretKeyProvider?.(() => Buffer.alloc(32, 7));
    const { createHeadlessController } = await load('src/headless/gui-server.mjs');
    const controllers = [];
    for (let i = 0; i < 4; i += 1) controllers.push(await createAccount(createHeadlessController, i));

    let scene = {};
    const embedded = new Set();
    const snaps = () => Object.fromEntries(controllers.map((c, i) => [i + 1, scene.vazio ? { ...structuredClone(EMPTY), account: i + 1, config: c.getSnapshot({ includeHunts: false }).config } : accountSnapshot(c, i, embedded, true)]));
    const sound = { enabled: true, events: {} };
    ipcMain.handle('ui-shot', (_ev, name, args) => {
        if (name === 'getAllSnapshots') return snaps();
        if (name === 'getPriceList' || name === 'setPokemonPrice') return controllers[Number(args[0]) - 1][name](name === 'getPriceList' ? undefined : { key: args[1], price: args[2] });
        if (name === 'attachWebview') { embedded.add(Number(args[0])); return { ok: true }; }
        if (name === 'detachWebview') { embedded.delete(Number(args[0])); return { ok: true, headlessStarted: true, snapshots: snaps() }; }
        if (name === 'action') return { ok: true, snapshots: snaps() };
        if (name === 'getSoundConfig' || name === 'setSoundConfig') return sound;
        if (name === 'getWebviewPreload') return '';
        if (name === 'getUpdateState') return { status: 'up-to-date', currentVersion: '1.0.61', latestVersion: '1.0.61', hasUpdate: false };
        if (name === 'getAutoStart') return { supported: true, enabled: false, startMinimized: false };
        if (name === 'getAwake') return false;
        if (name === 'getPerformancePrefs') return { gameFps: 60, ecoOnTray: true, closeAction: 'ask' };
        if (/^(take|get)/.test(name)) return null;
        return null;
    });
    // O jogo vira uma página lisa no lugar da real
    for (let i = 1; i <= 4; i += 1) {
        session.fromPartition(`persist:conta${i}`).protocol.handle('https', () => new Response(`<body style="margin:0;display:grid;place-items:center;height:100vh;background:#2c5a34;color:#fff;font:24px sans-serif">Jogo da conta ${i}</body>`, { headers: { 'content-type': 'text/html' } }));
    }

    for (scene of SCENES) {
        embedded.clear();
        const win = new BrowserWindow({
            width: scene.largura || 1920, height: scene.altura || 1040, useContentSize: true, show: false, x: 0, y: 0,
            webPreferences: { preload, contextIsolation: false, sandbox: false, webviewTag: true, backgroundThrottling: false, offscreen: false },
        });
        const errors = [];
        const pagina = join(ROOT, 'src/electron', scene.pagina || 'renderer.html');
        const principal = !scene.pagina && !scene.busca;
        win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') errors.push(e.message.slice(0, 400)); });
        try {
            await win.loadFile(pagina, { query: scene.busca || {} });
            const run = (js) => win.webContents.executeJavaScript(js);
            const prefs = { 'nexo.theme': scene.tema || 'abissal', 'nexo.lang': scene.idioma || 'pt', 'nexo.onboardingDone': scene.vazio ? '0' : '1' };
            await run(`localStorage.clear();for (const [k, v] of Object.entries(${JSON.stringify(prefs)})) localStorage.setItem(k, v);`);
            await win.loadFile(pagina, { query: scene.busca || {} });
            await wait(1200);
            // PC ocupado: só segue quando o Hub terminou de ligar os botões e recebeu as contas
            for (let k = 0; principal && k < 40 && !(await run('Object.keys(snapshots).length')); k += 1) await wait(250);
            if (principal) await run(`document.querySelector('[data-view="${scene.modo || 'split'}"]')?.click()`);
            for (const acc of scene.jogos || []) await run(`openEmbeddedForAccount(${Number(acc)})`);
            if (scene.jogos?.length) await wait(700);
            if (principal) await run('for (const [acc, wv] of webviews) { wv.__openSince = null; wv.__viewStatus = "ready"; renderWebviewStatus(acc); }');
            win.showInactive();
            if (!scene.pagina) await run('void pollSnapshots()');
            await wait(500);
            const result = scene.js ? await run(`(async () => { ${scene.js} })()`) : undefined;
            await wait(scene.espera || 700);
            // A primeira captura pode devolver um quadro velho quando outra janela cobre esta
            await win.webContents.capturePage();
            await wait(150);
            const img = await win.webContents.capturePage();
            writeFileSync(join(OUT, `${scene.nome}.png`), img.toPNG());
            console.log(`[ui-shot] ${scene.nome}`, result === undefined ? '' : JSON.stringify(result), errors.length ? `ERROS ${JSON.stringify(errors.slice(0, 4))}` : '');
        } catch (err) {
            console.log(`[ui-shot] ${scene.nome} FALHOU`, err?.message);
        }
        win.destroy();
    }
    for (const c of controllers) { try { await c.stop?.(); } catch { /* encerrando */ } }
    app.on('quit', () => { try { rmSync(TMP, { recursive: true, force: true }); } catch { /* o SO limpa depois */ } });
    app.exit(0);
});
app.on('window-all-closed', () => {});
