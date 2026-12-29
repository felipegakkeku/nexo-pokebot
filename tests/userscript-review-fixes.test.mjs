// Correções da revisão do userscript: janela da pessoa, Market abrindo à toa e benchmark interrompido por Shiny.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { smartRestock } from '../src/modules/restock.js';
import { otimizarRegiao } from '../src/modules/map-hop-optimize.js';
import * as pure from '../src/modules/pure.js';
import { makeConfig, makeCtx, makeMapGame, makeState } from './fake-ctx.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lerFragmento = (nome) => readFileSync(join(root, 'src', nome), 'utf8');

// --- 1. withModalLock ---

// Junta os fragmentos no mesmo escopo, como o build.mjs faz, mas lendo de src/ (o dist só muda no build)
const carregarFragmentos = () => {
    const { window } = new JSDOM('<!doctype html><body></body>', { url: 'https://pokeidle.io/app', pretendToBeVisual: true });
    Object.defineProperty(window.HTMLElement.prototype, 'offsetParent', { get() { return this.parentNode; } });
    const state = makeState();
    const CONFIG = makeConfig();
    const deps = {
        window,
        document: window.document,
        KeyboardEvent: window.KeyboardEvent,
        HUD_ID: 'pokebot-hud',
        state,
        CONFIG,
        updateHud: () => {},
        processCaidos: () => {},
        normalizeText: pure.normalizeText,
        parseNumber: pure.parseNumber,
        parseSignedNumber: pure.parseSignedNumber,
    };
    const corpo = `${lerFragmento('10-utils.js')}\n${lerFragmento('20-session-reader.js')}\nreturn { withModalLock, closeActiveModal, getVisibleModal };`;
    const api = new Function(...Object.keys(deps), corpo)(...Object.values(deps));
    const abrir = (fecha = true) => {
        const box = window.document.createElement('div');
        box.className = 'modal-caixa';
        box.innerHTML = '<button aria-label="fechar" style="opacity:1">x</button>';
        if (fecha) box.querySelector('button').addEventListener('click', () => box.remove());
        window.document.body.appendChild(box);
        return box;
    };
    return { ...api, state, abrir };
};

test('trava: rotina automática não roda nem fecha a janela que a pessoa abriu, e roda depois que ela fecha', async () => {
    const { withModalLock, closeActiveModal, state, abrir } = carregarFragmentos();
    let rodadas = 0;
    const rotina = async () => { rodadas++; await closeActiveModal(); return 'ok'; };
    const janela = abrir();

    assert.equal(await withModalLock('Chocadeira', rotina), null);
    assert.equal(rodadas, 0);
    assert.equal(janela.isConnected, true, 'a janela da pessoa continua aberta');
    assert.equal(state.modalLockOwner, null, 'e a trava não fica presa');

    janela.remove();
    assert.equal(await withModalLock('Chocadeira', rotina), 'ok');
    assert.equal(rodadas, 1);
});

test('trava: ação pedida pela pessoa (force) roda mesmo com a janela aberta', async () => {
    const { withModalLock, abrir } = carregarFragmentos();
    abrir();
    assert.equal(await withModalLock('Restock', async () => 'ok', { force: true }), 'ok');
});

test('trava: janela que o bot não conseguiu fechar não trava as próximas rotinas; a próxima da pessoa é respeitada', async () => {
    const { withModalLock, closeActiveModal, abrir } = carregarFragmentos();
    let resto = null;
    await withModalLock('Prey', async () => {
        resto = abrir(false); // o jogo ignora o clique de fechar
        await closeActiveModal();
    });
    assert.equal(resto.isConnected, true);
    assert.equal(await withModalLock('Chocadeira', async () => 'ok'), 'ok', 'a janela é do próprio bot');

    resto.remove();
    abrir();
    assert.equal(await withModalLock('Chocadeira', async () => 'ok'), null, 'essa é da pessoa');
});

// --- 2. Restock ---

const marketCtx = ({ potions, targetPotions, noMarket = potions, temBotao = true }) => {
    const log = { aberturas: 0, compras: 0 };
    const card = {
        count: noMarket,
        querySelector: (sel) => (sel === '.mk-nome' ? { textContent: 'Small Potion' } : sel === '.mk-tem' ? { textContent: String(card.count) } : null),
        querySelectorAll: (sel) => (sel === 'button' && temBotao ? [{ textContent: 'Comprar', click: () => { log.compras++; card.count += 10; } }] : []),
    };
    let aberto = false;
    const config = makeConfig({
        restock: {
            enabled: true, minBalls: 10, targetBalls: 50, restockSmallPotion: true, minPotions: 10, targetPotions,
            restockRevive: false, minRevives: 5, targetRevives: 20, batchButton: '×10', maxPurchases: 6,
            buyConfirmTimeoutMs: 2600, closeMarketAfter: true,
        },
        delays: { uiMinMs: 0, uiMaxMs: 0 },
    });
    const { ctx } = makeCtx({
        config,
        state: makeState({ stats: { purchases: 0 } }),
        dom: {
            $: (sel) => (sel === '#mk-modos' && aberto ? {} : null),
            $$: (sel) => (sel === '#mk-corpo .mk-card' ? [card] : []),
            closeActiveModal: async () => { aberto = false; },
            findMenuButtonByImg: () => ({ click: () => { log.aberturas++; aberto = true; } }),
            getTargetBallTier: () => ({ itemName: 'Poke Ball', chipIndex: 0 }),
            getInventorySnapshot: () => ({ balls: [99], smallPotions: potions, totalRevives: 9 }),
        },
    });
    return { ctx, log, card };
};

test('restock: meta de poções abaixo do mínimo e já batida não abre o Market', async () => {
    for (const [potions, targetPotions] of [[5, 5], [8, 5], [0, 0]]) {
        const { ctx, log } = marketCtx({ potions, targetPotions });
        await smartRestock(ctx);
        assert.deepEqual(log, { aberturas: 0, compras: 0 }, `estoque ${potions}, meta ${targetPotions}`);
    }
});

test('restock: abaixo da meta pequena ainda compra um lote só', async () => {
    const { ctx, log, card } = marketCtx({ potions: 4, targetPotions: 5 });
    await smartRestock(ctx);
    assert.deepEqual(log, { aberturas: 1, compras: 1 });
    assert.equal(card.count, 14);
    assert.equal(ctx.state.restockBackoffUntil, undefined, 'comprou: sem recuo');
});

test('restock: visita ao Market sem compra espera antes de abrir de novo', async () => {
    mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 });
    try {
        // sem botão de comprar (falta gold) e contador do Market acima do lido na tela
        for (const opts of [{ potions: 2, targetPotions: 40, temBotao: false }, { potions: 2, targetPotions: 40, noMarket: 40 }]) {
            const { ctx, log } = marketCtx(opts);
            await smartRestock(ctx);
            mock.timers.tick(15_000);
            await smartRestock(ctx);
            assert.deepEqual(log, { aberturas: 1, compras: 0 });
            mock.timers.tick(120_000);
            await smartRestock(ctx);
            assert.equal(log.aberturas, 2, 'passado o recuo, tenta de novo');
        }
    } finally {
        mock.timers.reset();
    }
});

// --- 3. Benchmark interrompido ---

const REGIONS = {
    Kanto: [{ level: 5, title: 'Rota 1' }, { level: 10, title: 'Floresta' }],
    Johto: [{ level: 12, title: 'Rota 29' }],
};

// Taxa constante de 60 abates/min; `aoDormir` deixa o teste ligar e desligar o Shiny (ou uma janela) no tempo falso
const benchmark = async (aoDormir) => {
    mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_700_000_000_000 });
    const origTable = console.table;
    let tabela = null;
    console.table = (rows) => { tabela = rows; };
    try {
        const inicio = Date.now();
        const { game, dom } = makeMapGame(REGIONS);
        const config = makeConfig();
        config.shinyGuard.enabled = true;
        config.map.maxAreasToTest = 3;
        config.map.warmupMaxSec = 2;
        const extra = { abates: 0 };
        const janela = { aberta: null, fechadasPeloBot: 0 };
        const { ctx } = makeCtx({
            config,
            sleep: async (ms) => {
                mock.timers.tick(ms);
                aoDormir({ ctx, game, extra, janela, ms, t: Date.now() - inicio });
            },
            dom: {
                ...dom,
                getVisibleModal: () => janela.aberta || dom.getVisibleModal(),
                closeActiveModal: async () => {
                    if (janela.aberta) {
                        janela.aberta = null;
                        janela.fechadasPeloBot++;
                    }
                    await dom.closeActiveModal();
                },
                readNativeSessionPanel: () => {
                    const abates = Math.floor((Date.now() - inicio) / 1000) + extra.abates;
                    return { abates, xpPokemon: abates * 100, gold: 0, lucro: 0, capturas: 0, shiniesVistos: 0, pocoesUsadas: 0, revivesUsados: 0 };
                },
            },
        });
        const winner = await otimizarRegiao(ctx, { force: true });
        return { winner, tabela, game, ctx, janela, duracao: Date.now() - inicio };
    } finally {
        console.table = origTable;
        mock.timers.reset();
    }
};

test('benchmark: Shiny no meio da medição descarta a amostra, espera e mede a mesma área de novo', async () => {
    let shinyAte = 0;
    let visto = false;
    const r = await benchmark(({ ctx, game, extra, ms, t }) => {
        // aparece na segunda área durante a medição (passos de 1 s) e distorce o contador
        if (!visto && game.clicks.length === 2 && ms === 1000) {
            visto = true;
            extra.abates += 5000;
            ctx.state.shinyAlertActive = true;
            shinyAte = t + 10_000;
        } else if (ctx.state.shinyAlertActive && t >= shinyAte) {
            ctx.state.shinyAlertActive = false;
        }
    });
    assert.equal(visto, true);
    assert.ok(r.winner, 'o benchmark terminou em vez de ser abandonado');
    assert.deepEqual(r.tabela.map((x) => x.regiao).sort(), ['Floresta · nível 10', 'Rota 1 · nível 5', 'Rota 29 · nível 12']);
    for (const linha of r.tabela) assert.ok(linha.abatesMin < 200, `amostra contaminada entrou na nota: ${linha.abatesMin}`);
    for (const rec of Object.values(r.ctx.state.history)) assert.ok(rec.abatesMin < 200, 'nem foi para o histórico');
});

test('benchmark: Shiny durante o aquecimento também retoma', async () => {
    let fase = 0;
    const r = await benchmark(({ ctx, ms }) => {
        if (fase === 0 && ms === 450) { fase = 1; ctx.state.shinyAlertActive = true; }
        else if (fase === 1 && ms === 1000) { fase = 2; ctx.state.shinyAlertActive = false; }
    });
    assert.equal(fase, 2);
    assert.equal(r.tabela.length, 3);
});

test('benchmark: Shiny que nunca sai de campo não prende o bot', async () => {
    const r = await benchmark(({ ctx, ms }) => { if (ms === 1000) ctx.state.shinyAlertActive = true; });
    assert.equal(r.winner, null);
    assert.equal(r.ctx.state.modalLockOwner, null);
    assert.ok(r.duracao < 240_000, `desistiu em ${r.duracao} ms`);
});

test('benchmark: Shiny aparecendo em toda medição tem limite de recomeços e não registra nada', async () => {
    const r = await benchmark(({ ctx, ms }) => { if (ms === 1000) ctx.state.shinyAlertActive = !ctx.state.shinyAlertActive; });
    assert.equal(r.winner, null);
    assert.equal(r.tabela, null);
    assert.deepEqual(r.ctx.state.history, {});
});

test('benchmark: espera a pessoa fechar a janela que abriu durante a medição', async () => {
    let fechaEm = 0;
    const r = await benchmark(({ janela, ms, t }) => {
        if (!fechaEm && ms === 1000) { janela.aberta = { querySelector: () => null }; fechaEm = t + 20_000; }
        else if (janela.aberta && t >= fechaEm) janela.aberta = null;
    });
    assert.ok(fechaEm > 0);
    assert.equal(r.janela.fechadasPeloBot, 0);
    assert.equal(r.tabela.length, 3);
});
