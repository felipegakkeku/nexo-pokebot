import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const base = new URL('../src/electron/', import.meta.url);
const html = readFileSync(new URL('minihud.html', base), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
const iconsJs = readFileSync(new URL('icons.js', base), 'utf8');
const hudJs = readFileSync(new URL('minihud.js', base), 'utf8');

async function mountMiniHud(t, accents = { 1: 'rosa', 2: 'violeta' }) {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://nexo.test/minihud.html', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const shown = [];
    window.localStorage.setItem('nexo.accentByAcc', JSON.stringify(accents));
    window.pokeHub = {
        getAllSnapshots: async () => ({
            1: { status: 'connected', session: { nick: 'Ash' }, trainer: { nick: 'Ash' }, stats: { xpPerHour: 1200 } },
            2: { status: 'paused', session: { nick: 'Misty' }, trainer: { nick: 'Misty' }, stats: {} },
        }),
        showMain: async (acc) => { shown.push(acc); },
        action: async () => ({}),
        closeMiniHud: async () => {},
    };
    window.eval(iconsJs);
    window.eval(hudJs);
    for (let i = 0; i < 40 && !window.document.querySelector('.mh-row'); i += 1) await setTimeout(25);
    return { window, shown };
}

test('mini-HUD: linhas sem role="button" e foco via .mh-focus-btn com cor da conta', async (t) => {
    const { window, shown } = await mountMiniHud(t);
    const rows = [...window.document.querySelectorAll('.mh-row')];
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((row) => row.dataset.accColor), ['rosa', 'violeta']);
    for (const row of rows) {
        assert.equal(row.getAttribute('role'), null);
        assert.equal(row.getAttribute('tabindex'), null);
        const focusBtn = row.querySelector('.mh-focus-btn');
        assert.ok(focusBtn, 'linha deve conter .mh-focus-btn');
        assert.equal(focusBtn.tagName, 'BUTTON');
        assert.equal(focusBtn.getAttribute('type'), 'button');
        assert.match(focusBtn.getAttribute('aria-label'), /^Mostrar Conta \d no Hub$/);
    }
    const press = (el, key) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const focusBtn0 = rows[0].querySelector('.mh-focus-btn');
    const focusBtn1 = rows[1].querySelector('.mh-focus-btn');
    press(focusBtn0, 'Enter');
    press(focusBtn1, ' ');
    press(focusBtn1, 'a');
    assert.deepEqual(shown, [1, 2]);
    // Enter dentro do botão de ação não abre o Hub: o botão tem a própria ação.
    press(rows[0].querySelector('[data-mh-act]'), 'Enter');
    assert.deepEqual(shown, [1, 2]);
    // Clique em .mh-focus-btn aciona showMain uma única vez, e clique na linha (mouse) também funciona.
    focusBtn0.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    rows[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(shown, [1, 2, 1, 2]);
});

test('mini-HUD: a atualização periódica não derruba o foco do teclado', async (t) => {
    const { window } = await mountMiniHud(t);
    const focusBtn = window.document.querySelector('.mh-row[data-acc="2"] .mh-focus-btn');
    focusBtn.focus();
    assert.equal(window.document.activeElement, focusBtn);
    await setTimeout(2300);
    assert.ok(window.document.activeElement?.classList.contains('mh-focus-btn'));
    assert.equal(window.document.activeElement?.closest('.mh-row')?.dataset?.acc, '2');
});

test('mini-HUD: tolera hpPercent NaN, modeWarnings nulos e snapshot vazio sem quebrar', async (t) => {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://nexo.test/minihud.html', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    window.pokeHub = {
        getAllSnapshots: async () => ({
            1: {
                status: 'connected',
                session: { nick: 'Ash' },
                trainer: { nick: 'Ash' },
                modeWarnings: [null, { severity: 'danger', title: 'Alerta teste' }],
                activePokemon: { speciesId: 25, hpPercent: 'abc' },
                stats: { xpPerHour: 100 },
            },
        }),
        showMain: async () => {},
        action: async () => ({}),
        closeMiniHud: async () => {},
    };
    window.eval(iconsJs);
    window.eval(hudJs);
    for (let i = 0; i < 40 && !window.document.querySelector('.mh-row'); i += 1) await setTimeout(25);
    const row = window.document.querySelector('.mh-row[data-acc="1"]');
    assert.ok(row, 'linha renderizada mesmo com modeWarnings nulo e hpPercent NaN');
    assert.ok(row.classList.contains('err'));
    assert.equal(row.querySelector('.mh-hp i')?.style.width, '0%');
});
