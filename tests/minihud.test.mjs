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

test('mini-HUD: linhas são botões de teclado e levam a cor da conta', async (t) => {
    const { window, shown } = await mountMiniHud(t);
    const rows = [...window.document.querySelectorAll('.mh-row')];
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map((row) => row.dataset.accColor), ['rosa', 'violeta']);
    for (const row of rows) {
        assert.equal(row.getAttribute('role'), 'button');
        assert.equal(row.tabIndex, 0);
        assert.match(row.getAttribute('aria-label'), /^Mostrar Conta \d no Hub$/);
    }
    const press = (el, key) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press(rows[0], 'Enter');
    press(rows[1], ' ');
    press(rows[1], 'a');
    assert.deepEqual(shown, [1, 2]);
    // Enter dentro do botão de ação não abre o Hub: o botão tem a própria ação.
    press(rows[0].querySelector('[data-mh-act]'), 'Enter');
    assert.deepEqual(shown, [1, 2]);
    rows[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(shown, [1, 2, 2]);
});

test('mini-HUD: a atualização periódica não derruba o foco do teclado', async (t) => {
    const { window } = await mountMiniHud(t);
    const row = window.document.querySelector('.mh-row[data-acc="2"]');
    row.focus();
    assert.equal(window.document.activeElement, row);
    await setTimeout(2300);
    assert.equal(window.document.activeElement?.dataset?.acc, '2');
    assert.ok(window.document.activeElement.classList.contains('mh-row'));
});
