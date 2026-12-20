import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const ROOT = process.cwd();
const metricsSrc = fs.readFileSync(path.join(ROOT, 'src/electron/metrics-format.js'), 'utf8');
const iconsSrc = fs.readFileSync(path.join(ROOT, 'src/electron/icons.js'), 'utf8');
const minihudHtml = fs.readFileSync(path.join(ROOT, 'src/electron/minihud.html'), 'utf8');
const minihudSrc = fs.readFileSync(path.join(ROOT, 'src/electron/minihud.js'), 'utf8');

function loadMetricsModule() {
    const mod = { exports: {} };
    const win = {};
    const glob = {};
    new Function('module', 'exports', 'window', 'globalThis', metricsSrc)(mod, mod.exports, win, glob);
    assert.ok(win.nexoMetrics, 'window.nexoMetrics deve ser anexado no browser');
    assert.strictEqual(mod.exports, win.nexoMetrics, 'module.exports deve expor a mesma API');
    return mod.exports;
}

test('metrics-format: fmtCompact e signedCompact formatam todas as escalas PT-BR corretamente', () => {
    const { fmtCompact, signedCompact } = loadMetricsModule();

    assert.equal(fmtCompact(0), '0');
    assert.equal(fmtCompact(-0), '0');
    assert.equal(fmtCompact(null), '0');
    assert.equal(fmtCompact(undefined), '0');
    assert.equal(fmtCompact(Number.NaN), '0');
    assert.equal(fmtCompact(42), '42');
    assert.equal(fmtCompact(999), '999');
    assert.equal(fmtCompact(-250), '-250');

    assert.equal(fmtCompact(1_000), '1,0k');
    assert.equal(fmtCompact(1_540), '1,5k');
    assert.equal(fmtCompact(9_900), '9,9k');

    assert.equal(fmtCompact(10_000), '10k');
    assert.equal(fmtCompact(125_400), '125k');
    assert.equal(fmtCompact(999_000), '999k');

    assert.equal(fmtCompact(1_000_000), '1,00M');
    assert.equal(fmtCompact(2_450_000), '2,45M');
    assert.equal(fmtCompact(12_400_000), '12,4M');
    assert.equal(fmtCompact(999_000_000), '999,0M');

    assert.equal(fmtCompact(1_000_000_000), '1,00B');
    assert.equal(fmtCompact(3_750_000_000), '3,75B');
    assert.equal(fmtCompact(2_500_000_000_000), '2,50T');

    assert.equal(signedCompact(0), '+0');
    assert.equal(signedCompact(Number.NaN), '+0');
    assert.equal(signedCompact(1_500), '+1,5k');
    assert.equal(signedCompact(-1_500), '-1,5k');
    assert.equal(signedCompact(12_400_000), '+12,4M');
    assert.equal(signedCompact(-2_500_000), '-2,50M');
});

test('metrics-format: normalizeAccountMetrics aplica fallbacks canonicos consistentes', () => {
    const { normalizeAccountMetrics } = loadMetricsModule();

    const empty = normalizeAccountMetrics(null);
    assert.deepEqual(empty, {
        xpPerHour: 0,
        netGoldPerHour: 0,
        captures: 0,
        kills: 0,
        capturePerKillPct: 0,
        shiniesCaptured: 0,
        shiniesSeen: 0,
        shiniesMissed: 0,
        killsPerMin: 0,
        secPerKill: 0,
    });

    const fallbackGold = normalizeAccountMetrics({
        xpPerHour: 150_000,
        goldPerHour: 45_000,
        captures: 25,
        kills: 100,
        shiniesSeen: 4,
        shiniesCaptured: 1,
        killsPerMin: 30,
    });
    assert.equal(fallbackGold.xpPerHour, 150_000);
    assert.equal(fallbackGold.netGoldPerHour, 45_000);
    assert.equal(fallbackGold.capturePerKillPct, 25);
    assert.equal(fallbackGold.shiniesSeen, 4);
    assert.equal(fallbackGold.shiniesCaptured, 1);
    assert.equal(fallbackGold.shiniesMissed, 3);
    assert.equal(fallbackGold.killsPerMin, 30);
    assert.equal(fallbackGold.secPerKill, 2);

    // netGoldPerHour explicito = 0 nao deve cair para goldPerHour
    const explicitZero = normalizeAccountMetrics({
        netGoldPerHour: 0,
        goldPerHour: 99_999,
        capturePerKillPct: 12.5,
        captures: 1,
        kills: 2,
        shiniesCaptured: 2,
        shiniesSeen: 0,
        secPerKill: 1.5,
    });
    assert.equal(explicitZero.netGoldPerHour, 0);
    assert.equal(explicitZero.capturePerKillPct, 12.5);
    assert.equal(explicitZero.shiniesSeen, 2);
    assert.equal(explicitZero.shiniesMissed, 0);
    assert.equal(explicitZero.secPerKill, 1.5);

    // String vazia e booleano nao devem mascarar fallbacks numericos
    const blankAndBool = normalizeAccountMetrics({
        netGoldPerHour: '',
        goldPerHour: 45_000,
        capturePerKillPct: '',
        captures: 10,
        kills: 40,
        secPerKill: false,
        killsPerMin: 20,
    });
    assert.equal(blankAndBool.netGoldPerHour, 45_000);
    assert.equal(blankAndBool.capturePerKillPct, 25);
    assert.equal(blankAndBool.secPerKill, 3);
});

test('metrics-format: fmtCompact promove arredondamento de borda sem exibir 1000k/1000,0M/1000,00B', () => {
    const { fmtCompact } = loadMetricsModule();
    assert.equal(fmtCompact(999_999), '1,00M');
    assert.equal(fmtCompact(999_950_000), '1,00B');
    assert.equal(fmtCompact(999_995_000_000), '1,00T');
    assert.equal(fmtCompact(-999_999), '-1,00M');
});

test('icons.js: 100% de paridade entre P e PXI_SRC (66 icones 10x10) e entre PXPAL e HZ (24 horizontes)', () => {
    // Extrai os blocos P, PXI_SRC, PXPAL e HZ diretamente para validar paridade 100%
    const extractBlock = (name) => {
        const re = new RegExp(`const\\s+${name}\\s*=\\s*(\\{[\\s\\S]*?\\n\\s*\\});`);
        const m = iconsSrc.match(re);
        assert.ok(m, `bloco ${name} encontrado em icons.js`);
        return vm.runInNewContext(`(${m[1]})`);
    };

    const P = extractBlock('P');
    const PXI_SRC = extractBlock('PXI_SRC');
    const PXPAL = extractBlock('PXPAL');
    const HZ = extractBlock('HZ');

    const pKeys = Object.keys(P).sort();
    const pxiKeys = Object.keys(PXI_SRC).sort();
    assert.equal(pKeys.length, 66, 'P deve conter 66 icones');
    assert.deepEqual(pxiKeys, pKeys, 'PXI_SRC deve ter 100% de paridade com P');

    for (const [name, mask] of Object.entries(PXI_SRC)) {
        const rows = mask.split(/\s+/).filter(Boolean);
        assert.equal(rows.length, 10, `mascara pixel ${name} deve ter 10 linhas`);
        for (const row of rows) {
            assert.equal(row.length, 10, `linha da mascara pixel ${name} deve ter 10 colunas`);
            assert.match(row, /^[.#]{10}$/, `mascara pixel ${name} usa apenas "." e "#"`);
        }
    }

    const palKeys = Object.keys(PXPAL).sort();
    const hzKeys = Object.keys(HZ).sort();
    assert.equal(palKeys.length, 24, 'PXPAL deve conter 24 backdrops');
    assert.deepEqual(hzKeys, palKeys, 'HZ deve ter 100% de paridade com PXPAL');
});

test('icons.js: troca de tema regenera #nexoPixelCustom e preserva habitatStyle=off', () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        runScripts: 'outside-only',
        url: 'https://nexo.test/renderer.html',
    });
    const { window } = dom;
    window.localStorage.setItem('nexo.backdrop', 'custom');
    window.localStorage.setItem('nexo.backdropCustom', JSON.stringify({ c1: '#ff0000', c2: '#00ff00', elem: 'lutador' }));

    let ink = '#0c1420';
    window.getComputedStyle = () => ({ getPropertyValue: (prop) => (prop === '--bt-ink' ? ink : '') });

    window.eval(iconsSrc);
    assert.equal(window.document.documentElement.dataset.habitatStyle, 'off');

    const styleEl = window.document.getElementById('nexoPixelCustom');
    assert.ok(styleEl, '#nexoPixelCustom criado');
    const beforeCss = styleEl.textContent;
    assert.ok(beforeCss.includes('--px-hor:url('), 'backdrop custom com elem=lutador inclui horizonte');

    ink = '#201008';
    window.nexoIcons.setTheme('cobre');
    const afterThemeCss = styleEl.textContent;
    assert.notEqual(afterThemeCss, beforeCss, 'setTheme regenera #nexoPixelCustom com novo --bt-ink');

    ink = '#000000';
    const ev = new window.Event('storage');
    Object.defineProperty(ev, 'key', { value: 'nexo.theme' });
    Object.defineProperty(ev, 'newValue', { value: 'oled' });
    window.dispatchEvent(ev);
    const afterStorageCss = styleEl.textContent;
    assert.notEqual(afterStorageCss, afterThemeCss, 'evento storage de tema regenera #nexoPixelCustom');

    window.close();
});

test('minihud: respeita ordem salva, usa nexoMetrics e renderiza .mh-status-pill fora da coluna numerica', async () => {
    const dom = new JSDOM(minihudHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only',
        url: 'https://nexo.test/minihud.html',
    });
    const { window } = dom;
    window.localStorage.setItem('nexo.gridState', JSON.stringify({ order: [3, 1, 4, 2] }));
    window.pokeHub = {
        getAllSnapshots: async () => ({
            1: {
                status: 'connected',
                trainer: { nick: 'Ash' },
                stats: { xpPerHour: 12_400_000, goldPerHour: -2_500_000, shiniesCaptured: 2 },
                activePokemon: { speciesId: 25, hpPercent: 80 },
            },
            3: {
                status: 'paused',
                session: { nick: 'Misty' },
                trainer: { nick: 'Misty' },
                stats: { xpPerHour: 0, netGoldPerHour: 0 },
                activePokemon: { speciesId: 121, hpPercent: 100 },
            },
            4: {
                status: 'error',
                session: { nick: 'Brock' },
                trainer: { nick: 'Brock' },
                stats: {},
            },
        }),
        showMain: async () => {},
        action: async () => {},
        closeMiniHud: async () => {},
    };

    window.eval(iconsSrc);
    window.eval(metricsSrc);
    window.eval(minihudSrc);
    await setImmediate();

    const rows = [...window.document.querySelectorAll('#mhList .mh-row')];
    assert.deepEqual(rows.map((r) => Number(r.dataset.acc)), [3, 1, 4], 'respeita ordem salva em nexo.gridState');

    // Conta 3 (pausada): usa .mh-status-pill e preserva classe .warn na .mh-row
    const row3 = rows[0];
    assert.ok(row3.classList.contains('warn'), 'linha pausada mantem classe .warn');
    assert.ok(row3.querySelector('.mh-num').dataset.accColor, '.mh-num recebe data-acc-color');
    assert.equal(row3.querySelector('.mh-status-pill')?.textContent, 'Pausado');
    assert.equal(row3.querySelectorAll('.mh-val').length, 0, 'linha pausada nao coloca texto em colunas numericas');

    // Conta 1 (rodando): formata XP/h e fallback goldPerHour via nexoMetrics
    const row1 = rows[1];
    assert.ok(row1.classList.contains('ok'), 'linha ativa mantem classe .ok');
    const vals1 = [...row1.querySelectorAll('.mh-val')].map((el) => el.textContent);
    assert.deepEqual(vals1, ['12,4M', '-2,50M', '★2']);
    assert.equal(row1.querySelector('.mh-status-pill'), null);

    // Conta 4 (erro): preserva .err e mostra .mh-status-pill
    const row4 = rows[2];
    assert.ok(row4.classList.contains('err'), 'linha em erro mantem classe .err');
    assert.equal(row4.querySelector('.mh-status-pill')?.textContent, 'Erro');

    assert.equal(window.document.getElementById('mhTotal').textContent, '1c · 12,4M XP/h · -2,50M ouro/h · ★2');

    window.close();
});

test('icons.js: fontScale e uiDensity persistem, aplicam no boot e sincronizam via storage', () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
        runScripts: 'outside-only',
        url: 'https://nexo.test/',
    });
    const { window } = dom;
    window.localStorage.setItem('nexo.fontScale', '110');
    window.localStorage.setItem('nexo.uiDensity', 'compact');
    window.eval(iconsSrc);

    const root = window.document.documentElement;
    assert.equal(root.dataset.fontScale, '110');
    assert.equal(root.dataset.uiDensity, 'compact');
    assert.equal(window.nexoIcons.getFontScale(), '110');
    assert.equal(window.nexoIcons.getUiDensity(), 'compact');

    window.nexoIcons.setFontScale('100');
    window.nexoIcons.setUiDensity('normal');
    assert.equal(root.dataset.fontScale, undefined);
    assert.equal(root.dataset.uiDensity, undefined);

    window.localStorage.setItem('nexo.fontScale', '85');
    window.dispatchEvent(new window.Event('storage'));
    window.nexoIcons.setFontScale('85');
    assert.equal(root.dataset.fontScale, '85');

    window.nexoIcons.setUiDensity('comfortable');
    assert.equal(root.dataset.uiDensity, 'comfortable');

    window.close();
});

test('styles.css e renderer.js: dock lateral sem sequestro de aspect-ratio e data-orient desinvertido', () => {
    const stylesSrc = fs.readFileSync(path.join(ROOT, 'src/electron/styles.css'), 'utf8');
    const rendererSrc = fs.readFileSync(path.join(ROOT, 'src/electron/renderer.js'), 'utf8');

    assert.equal(/max-aspect-ratio:\s*9\/10/.test(stylesSrc), false, 'nao pode bloquear dock lateral por aspect-ratio 9/10');
    assert.match(stylesSrc, /\.wv-sum-resizer\[data-orient="h"\][\s\S]*?ns-resize/, 'data-orient="h" deve ser barra horizontal (ns-resize)');
    assert.match(stylesSrc, /\.wv-sum-resizer\[data-orient="v"\][\s\S]*?col-resize/, 'data-orient="v" deve ser barra vertical (col-resize)');
    assert.match(rendererSrc, /SUMMARY_AUTO_COLLAPSE_WIDTH\s*=\s*340/, 'limiar de auto-colapso deve ser 340px');
});

test('sem travessao (U+2014) nos modulos de icones, metricas e Mini-HUD', () => {
    for (const [name, content] of [
        ['icons.js', iconsSrc],
        ['metrics-format.js', metricsSrc],
        ['minihud.html', minihudHtml],
        ['minihud.js', minihudSrc],
    ]) {
        assert.ok(!content.includes('\u2014'), `${name} nao pode conter travessao (U+2014)`);
    }
});
