import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';

const base = new URL('../src/electron/', import.meta.url);
const html = readFileSync(new URL('renderer.html', base), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(([, name]) => readFileSync(new URL(name, base), 'utf8'));
const source = scripts.join('\n').replace(/^init\(\);$/m, 'window.rendererReady = init();')
    + '\nwindow.__hubTest = { pollSnapshots };';

function createAccounts() {
    return Object.fromEntries([1, 2, 3, 4].map((account) => [
        account,
        {
            status: 'connected',
            trainer: { nick: `Treinador ${account}` },
            session: { nick: `Treinador ${account}` },
            config: { dailyPassEnabled: false, minGoldReserve: 1000 },
            activePokemon: {
                speciesId: 25,
                name: 'Pikachu',
                level: 50,
                hp: 80,
                maxHp: 100,
                hpPercent: 80,
                xp: 400,
                xpNext: 1000,
            },
            stats: {
                uptimeSec: 200,
                xpPerHour: 12000,
                netGoldPerHour: 3500,
                goldGained: 1000,
                netGold: 700,
                spentGold: 300,
                xpGained: 400,
                xpTrainerPerHour: 1500,
                xpTrainerGained: 50,
                kills: 10,
                captures: 2,
                avgKillSec: 12,
                shiniesCaptured: 0,
                shiniesSeen: 1,
            },
            drops: {
                rareCount: 3,
                featured: [
                    { key: 'stone_fire', name: 'Fire Stone', qty: 3, rare: true, perHour: 1.5, bagQty: 5 },
                ],
            },
        },
    ]));
}

async function mountHub(t, initialSnapshots) {
    const errors = [];
    const console = new VirtualConsole();
    console.on('jsdomError', (error) => errors.push(error));
    const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only',
        url: 'https://nexo.test/renderer.html',
        pretendToBeVisual: true,
        virtualConsole: console,
    });
    const { window } = dom;
    t.after(() => {
        window.close();
        assert.deepEqual(errors.map(({ message }) => message), []);
    });

    const snapshots = structuredClone(initialSnapshots);
    window.pokeHub = new Proxy({
        getWebviewPreload: async () => '',
        onBellEvent: () => {},
        getAllSnapshots: async () => structuredClone(snapshots),
        attachWebview: async (account) => {
            snapshots[account].status = 'bridge';
            return { ok: true };
        },
        getSoundConfig: async () => ({ enabled: true, events: {} }),
    }, { get: (target, key) => target[key] ?? (async () => null) });

    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function (returnValue = '') {
        this.returnValue = returnValue;
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };

    window.eval(source);
    assert.ok(window.rendererReady, 'inicializacao do renderer encontrada');
    await window.rendererReady;
    await setImmediate();

    return { window, snapshots };
}

test('Resumo da Grade atualiza contadores in-place sem recriar nos DOM (full e compact)', async (t) => {
    const { window, snapshots } = await mountHub(t, createAccounts());
    const doc = window.document;

    doc.querySelector('#btnToggleEmbedded').click();
    await setImmediate();
    doc.querySelector('[data-view="grid"]').click();
    await setImmediate();
    doc.querySelector('#btnGridSummaryDensity').click();
    await setImmediate();

    const summaryEl = doc.querySelector('#wv-summary-1 .monitor-summary');
    assert.ok(summaryEl, 'container .monitor-summary existe');
    assert.ok(summaryEl.querySelector('[data-sum-tile="xp"]'), 'modo full ativo');

    let addedNodes = 0;
    let removedNodes = 0;
    const observer = new window.MutationObserver((records) => {
        for (const rec of records) {
            addedNodes += rec.addedNodes.length;
            removedNodes += rec.removedNodes.length;
        }
    });
    observer.observe(summaryEl, { childList: true, subtree: true });

    // Tick 1: altera todos os contadores numericos sem mudar a estrutura
    Object.assign(snapshots[1].stats, {
        uptimeSec: 265,
        xpPerHour: 24500,
        netGoldPerHour: 8200,
        goldGained: 2500,
        netGold: 1900,
        spentGold: 600,
        xpGained: 1350,
        xpTrainerPerHour: 3100,
        xpTrainerGained: 180,
        kills: 25,
        captures: 7,
        avgKillSec: 7.4,
    });
    snapshots[1].drops.rareCount = 9;
    snapshots[1].drops.featured[0].qty = 9;
    snapshots[1].activePokemon.hp = 60;
    snapshots[1].activePokemon.hpPercent = 60;
    snapshots[1].activePokemon.xp = 750;

    const sigBeforeFull = doc.querySelector('#wv-summary-1').dataset.sig;
    await window.__hubTest.pollSnapshots();
    await setImmediate();

    assert.equal(doc.querySelector('#wv-summary-1').dataset.sig, sigBeforeFull, 'sig estrutural nao deve mudar no modo full');
    assert.equal(addedNodes, 0, 'nenhum no DOM adicionado no modo full');
    assert.equal(removedNodes, 0, 'nenhum no DOM removido no modo full');

    assert.match(summaryEl.querySelector('[data-sum-tile="xp"] [data-sum-val]').textContent, /25\s*k/i);
    assert.match(summaryEl.querySelector('[data-sum-tile="xp"] [data-sum-sub="total"]').textContent, /1[.,]35\s*k|1[.,]4\s*k/i);
    assert.match(summaryEl.querySelector('[data-sum-tile="xp"] [data-sum-sub="trainer"]').textContent, /3[.,]1\s*k\/h/i);
    assert.match(summaryEl.querySelector('[data-sum-tile="gold"] [data-sum-val]').textContent, /\+8[.,]2\s*k/i);
    assert.match(summaryEl.querySelector('[data-sum-tile="gold"] [data-sum-sub="spent"]').textContent, /600/);
    assert.equal(summaryEl.querySelector('[data-sum-tile="catch"] [data-sum-val]').textContent, '7');
    assert.equal(summaryEl.querySelector('[data-sum-tile="kills"] [data-sum-val]').textContent, '25');
    assert.equal(summaryEl.querySelector('[data-sum-tile="drops"] [data-sum-val]').textContent, '9');
    assert.equal(summaryEl.querySelector('[data-sum-tile="drops"] .sum-drop-chip b').textContent, 'x9');
    assert.equal(summaryEl.querySelector('[data-sum-hp-pct]').textContent, '60%');

    observer.disconnect();

    // Modo compacto: alterna densidade e observa novo tick numerico
    doc.querySelector('#btnGridSummaryDensity').click();
    await setImmediate();
    assert.equal(summaryEl.querySelector('[data-sum-tile="xp"]'), null);
    assert.ok(summaryEl.querySelector('[data-sum-compact-tile="xp"]'));

    addedNodes = 0;
    removedNodes = 0;
    observer.observe(summaryEl, { childList: true, subtree: true });

    Object.assign(snapshots[1].stats, {
        uptimeSec: 320,
        xpPerHour: 31000,
        netGoldPerHour: 9400,
        kills: 40,
        captures: 12,
    });
    snapshots[1].drops.rareCount = 14;
    snapshots[1].drops.featured[0].qty = 14;

    await window.__hubTest.pollSnapshots();
    await setImmediate();

    assert.equal(addedNodes, 0, 'nenhum no DOM adicionado no modo compact');
    assert.equal(removedNodes, 0, 'nenhum no DOM removido no modo compact');

    assert.match(summaryEl.querySelector('[data-sum-compact-tile="xp"] [data-sum-val]').textContent, /31\s*k/i);
    assert.match(summaryEl.querySelector('[data-sum-compact-tile="gold"] [data-sum-val]').textContent, /\+9[.,]4\s*k/i);
    assert.match(summaryEl.querySelector('[data-sum-compact-tile="catch"] [data-sum-val]').textContent, /^12\b/);
    assert.equal(summaryEl.querySelector('[data-sum-compact-tile="kills"] [data-sum-val]').textContent, '40');
    assert.equal(summaryEl.querySelector('[data-sum-compact-tile="drops"] [data-sum-val]').textContent, '14');

    observer.disconnect();
});
