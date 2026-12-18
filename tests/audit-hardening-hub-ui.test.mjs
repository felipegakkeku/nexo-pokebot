import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate, setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';

const base = new URL('../src/electron/', import.meta.url);
const html = readFileSync(new URL('renderer.html', base), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(([, name]) => readFileSync(new URL(name, base), 'utf8'));
const source = scripts.join('\n').replace(/^init\(\);$/m, 'window.rendererReady = init();');

const CORRUPTED_VALUES = ['null', '0', '[]'];
const OBJECT_KEYS = [
    'nexo.bellDismissed',
    'nexo.layouts',
    'nexo.farmPresets.v1',
    'nexo.stageEvFilterByAccount',
    'nexo.stagePrefs',
    'nexo.monitorSectionsByAccount',
    'nexo.hudXY',
    'nexo.awayCats',
    'nexo.sumTilesByAccount',
    'nexo.records.v1',
    'nexo.accountLayouts.v1',
];

function savedAccounts() {
    return Object.fromEntries([1, 2, 3, 4].map((account) => [
        account,
        {
            status: 'paused',
            trainer: { nick: `Treinador ${account}` },
            session: { nick: `Treinador ${account}` },
            config: { dailyPassEnabled: false, minGoldReserve: account * 1000 },
        },
    ]));
}

async function mountWithCorruptedStorage(t, rawPayload) {
    const errors = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => errors.push(error));

    const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
        runScripts: 'outside-only',
        url: 'https://nexo.test/renderer.html',
        pretendToBeVisual: true,
        virtualConsole,
    });
    const { window } = dom;
    t.after(() => {
        window.close();
        assert.deepEqual(errors.map(({ message }) => message), []);
    });

    for (const key of OBJECT_KEYS) {
        window.localStorage.setItem(key, rawPayload);
    }

    const snapshots = savedAccounts();
    window.pokeHub = new Proxy({
        getWebviewPreload: async () => '',
        onBellEvent: () => {},
        getAllSnapshots: async () => structuredClone(snapshots),
        getSoundConfig: async () => ({ enabled: true, events: {} }),
        action: async () => ({ ok: true, snapshots: structuredClone(snapshots) }),
    }, { get: (target, key) => target[key] ?? (async () => null) });

    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function (returnValue = '') {
        this.returnValue = returnValue;
        this.open = false;
        this.dispatchEvent(new window.Event('close'));
    };
    window.document.addEventListener('submit', (event) => {
        if (event.target.getAttribute('method') !== 'dialog') return;
        event.preventDefault();
        event.target.closest('dialog')?.close(event.submitter?.value);
    });

    window.eval(source);
    assert.ok(window.rendererReady, 'rendererReady definido');
    await window.rendererReady;
    await setImmediate();

    const waitFor = async (predicate, message) => {
        const end = Date.now() + 2500;
        while (!predicate() && Date.now() < end) await setTimeout(20);
        assert.ok(predicate(), message);
    };
    const confirmDialog = async (choice = 'ok') => {
        await waitFor(() => window.document.querySelector('dialog[aria-labelledby="nxConfirmTitle"][open]'), 'confirmacao aberta');
        window.document.querySelector(`dialog.nx-confirm [data-nx-confirm="${choice}"]`).click();
        await setImmediate();
    };

    return { window, confirmDialog };
}

for (const payload of CORRUPTED_VALUES) {
    test(`bootstrap, layouts e presets sobrevivem a localStorage corrompido com ${payload}`, async (t) => {
        const { window, confirmDialog } = await mountWithCorruptedStorage(t, payload);
        const doc = window.document;

        // Salvar e excluir layout nomeado
        doc.querySelector('#btnLayoutSave').click();
        await setImmediate();
        doc.querySelector('#layoutName').value = 'MeuLayout';
        doc.querySelector('#btnLayoutNameOk').click();
        await setImmediate();

        const savedLayouts = JSON.parse(window.localStorage.getItem('nexo.layouts'));
        assert.equal(Array.isArray(savedLayouts), false);
        assert.ok(savedLayouts && typeof savedLayouts === 'object');
        assert.ok(savedLayouts.MeuLayout, 'layout salvo em objeto valido');
        assert.equal(doc.querySelector('#layoutSelect').value, 'MeuLayout');

        doc.querySelector('#btnLayoutDelete').click();
        await confirmDialog('ok');
        const afterDeleteLayouts = JSON.parse(window.localStorage.getItem('nexo.layouts'));
        assert.equal(afterDeleteLayouts.MeuLayout, undefined);

        // Salvar e excluir perfil customizado
        doc.querySelector('#presetCustomName').value = 'MeuPerfil';
        doc.querySelector('#btnSavePreset').click();
        await setImmediate();

        const savedPresets = JSON.parse(window.localStorage.getItem('nexo.farmPresets.v1'));
        assert.equal(Array.isArray(savedPresets), false);
        assert.ok(savedPresets && typeof savedPresets === 'object');
        assert.ok(savedPresets.MeuPerfil, 'perfil salvo em objeto valido');

        const delBtn = doc.querySelector('#presetCustomList button[data-del-preset="MeuPerfil"]');
        assert.ok(delBtn, 'botao de excluir perfil renderizado');
        delBtn.click();
        await confirmDialog('ok');
        const afterDeletePresets = JSON.parse(window.localStorage.getItem('nexo.farmPresets.v1'));
        assert.equal(afterDeletePresets.MeuPerfil, undefined);
    });
}
