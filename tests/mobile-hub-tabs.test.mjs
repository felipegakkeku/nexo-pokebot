import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const htmlPath = path.resolve(process.cwd(), 'src/headless/mobile-hub.html');
const rawHtml = fs.readFileSync(htmlPath, 'utf8');

function makeSnapshot({
  status = 'connected',
  gold = 100,
  pokeName = 'Pikachu',
  pokeLevel = 15,
  caidosEnabled = false,
  alertId = 'a1',
  alertTitle = 'Alerta 1',
  pvpSummary = 'Prontos: 1/5',
} = {}) {
  return {
    status,
    trainer: {
      nick: 'Ash',
      level: 50,
      gold,
      huntName: 'Viridian',
      huntSlug: 'viridian',
      noCentro: false,
      economyActive: true,
    },
    activePokemon: {
      name: pokeName,
      level: pokeLevel,
      hp: 80,
      maxHp: 100,
      hpPercent: 80,
      speciesId: 25,
    },
    config: {
      caidosEnabled,
    },
    stats: {},
    gameIntel: {
      probAlerts: alertTitle ? [{ id: alertId, title: alertTitle, level: 'warn' }] : [],
      teamBuilder: {
        readyCount: 1,
        summaryText: pvpSummary,
        slots: [],
      },
    },
  };
}

function createMobileHubDom(snapshotsQueue) {
  let snapIndex = 0;
  let currentSnap = snapshotsQueue[0];

  const patchedHtml = rawHtml
    .replace('<script src="/farm-presets.js"></script>', '<script>window.nexoFarmPresets = {};</script>');

  const dom = new JSDOM(patchedHtml, {
    url: 'http://127.0.0.1:3000/',
    runScripts: 'dangerously',
    beforeParse(win) {
      win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      win.fetch = async (url) => {
        const u = String(url);
        if (u === '/api/info') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, role: 'pc', deviceName: 'TestPC', authRequired: false }),
          };
        }
        if (u === '/api/local-token') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, token: 'test-token', role: 'pc', deviceName: 'TestPC' }),
          };
        }
        if (u.startsWith('/api/snapshots')) {
          currentSnap = snapshotsQueue[Math.min(snapIndex, snapshotsQueue.length - 1)];
          snapIndex += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              role: 'pc',
              deviceName: 'TestPC',
              accounts: { '1': currentSnap },
              accountsSummary: [{ account: 1, status: currentSnap.status, nick: 'Ash', level: 50 }],
            }),
          };
        }
        if (u.startsWith('/api/hunts')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, hunts: [] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        };
      };
    },
  });

  return { dom, getSnapshotCalls: () => snapIndex };
}

async function flushAsync() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
  }
}

test('mobile-hub only redraws active tab on poll and renders dirty tabs on switch', async (t) => {
  const snap1 = makeSnapshot({
    status: 'paused',
    gold: 100,
    pokeName: 'Pikachu',
    pokeLevel: 15,
    caidosEnabled: false,
    alertId: 'a1',
    alertTitle: 'Alerta Inicial',
    pvpSummary: 'Prontos: 1/5',
  });

  const snap2 = makeSnapshot({
    status: 'connected',
    gold: 999,
    pokeName: 'Charizard',
    pokeLevel: 72,
    caidosEnabled: true,
    alertId: 'a2',
    alertTitle: 'Alerta Novo',
    pvpSummary: 'Prontos: 5/5',
  });

  const { dom, getSnapshotCalls } = createMobileHubDom([snap1, snap2]);
  t.after(() => dom.window.close());

  const { document } = dom.window;
  await flushAsync();

  // Bootstrap com aba 'geral' ativa e dados do snap1 (sem fallback/double-fetch silencioso)
  assert.equal(getSnapshotCalls(), 1, 'bootstrap deve buscar /api/snapshots exatamente uma vez');
  assert.match(document.getElementById('pokeName').textContent, /Pikachu/);
  assert.equal(document.getElementById('trainerGoldBadge').textContent, '100 gold');
  assert.match(document.getElementById('alertsStack').textContent, /Alerta Inicial/);
  assert.equal(document.getElementById('syncLabel').textContent, 'Ao vivo');
  assert.equal(document.getElementById('btnStartPause').textContent, 'Iniciar');

  // Troca para a aba 'automacao' (estava suja do primeiro renderAll)
  document.querySelector('.nav-btn[data-tab="automacao"]').click();
  const caidosCheckbox = document.querySelector('#switchesList input[data-cfg-key="caidosEnabled"]');
  assert.equal(caidosCheckbox.checked, false);

  // Dispara novo poll (snap2) enquanto 'automacao' esta ativa
  document.getElementById('btnManualRefresh').click();
  await flushAsync();

  // Aba ativa ('automacao') e elementos globais (status, sync, alertas) devem atualizar na hora
  assert.equal(caidosCheckbox.checked, true);
  assert.equal(document.getElementById('btnStartPause').textContent, 'Pausar');
  assert.equal(document.getElementById('syncLabel').textContent, 'Ao vivo');
  assert.match(document.getElementById('alertsStack').textContent, /Alerta Novo/);
  assert.doesNotMatch(document.getElementById('alertsStack').textContent, /Alerta Inicial/);

  // Abas ocultas ('geral' e 'eventos') NAO devem ter sido redesenhadas durante o poll
  assert.match(document.getElementById('pokeName').textContent, /Pikachu/);
  assert.equal(document.getElementById('trainerGoldBadge').textContent, '100 gold');
  assert.doesNotMatch(document.getElementById('pvpTeamHost').textContent, /Prontos: 5\/5/);

  // Ao trocar para 'geral' (que ficou suja), ela renderiza imediatamente com snap2
  document.querySelector('.nav-btn[data-tab="geral"]').click();
  assert.match(document.getElementById('pokeName').textContent, /Charizard/);
  assert.equal(document.getElementById('trainerGoldBadge').textContent, '999 gold');

  // Ao trocar para 'eventos' (que tambem ficou suja), ela renderiza imediatamente com snap2
  document.querySelector('.nav-btn[data-tab="eventos"]').click();
  assert.match(document.getElementById('pvpTeamHost').textContent, /Prontos: 5\/5/);
});

function mountWithActions(t, snapshots, reply) {
  const { dom } = createMobileHubDom(snapshots);
  t.after(() => dom.window.close());
  const { window } = dom;
  const posts = [];
  const baseFetch = window.fetch;
  window.fetch = async (url, opts) => {
    if (opts?.method !== 'POST') return baseFetch(url, opts);
    const body = JSON.parse(opts.body);
    posts.push({ url: String(url), body });
    const { status = 200, json } = await reply(body);
    return { ok: status < 400, status, json: async () => json };
  };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function (value) {
    if (value !== undefined) this.returnValue = value;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  return { window, document: window.document, posts };
}

test('mobile-hub: Corrigir envia o ajuste do aviso uma vez e só confirma quando o PC aceita', async (t) => {
  const snap = makeSnapshot({ alertTitle: '' });
  snap.modeWarnings = [
    { code: 'caidos-disabled', severity: 'warn', title: 'Captura <b>desligada</b>', detail: 'x', fixLabel: 'Reativar "captura"', fixConfig: { caidosEnabled: true } },
    { code: 'sem-ajuste', severity: 'warn', title: 'Só aviso' },
  ];
  let result = { status: 400, json: { ok: false, error: 'Conta ocupada.' } };
  const { document, posts } = mountWithActions(t, [snap], async () => { await new Promise((r) => setTimeout(r, 20)); return result; });
  await flushAsync();
  const buttons = () => document.querySelectorAll('[data-alert-fix]');
  assert.equal(buttons().length, 1);
  assert.equal(document.querySelector('#alertsStack b b'), null, 'título escapado');

  buttons()[0].click();
  assert.equal(buttons()[0].disabled, true);
  buttons()[0].disabled = false;
  buttons()[0].click();
  await flushAsync();
  assert.equal(posts.length, 1, 'toque duplo não envia duas vezes');
  assert.deepEqual(posts[0], { url: '/api/action', body: { account: 1, action: 'set-config', payload: { config: { caidosEnabled: true } } } });
  assert.match(document.body.textContent, /Conta ocupada\./);
  assert.equal(document.querySelectorAll('.toast.ok').length, 0);
  assert.equal(buttons()[0].disabled, false);

  result = { json: { ok: true } };
  buttons()[0].click();
  await flushAsync();
  assert.match(document.querySelector('.toast.ok').textContent, /Ajuste salvo/);
});

test('mobile-hub: Pausar todas só envia depois de confirmar', async (t) => {
  const { document, posts } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true, paused: [1] } }));
  await flushAsync();
  const dialog = document.getElementById('pauseAllConfirm');
  document.getElementById('btnPauseAll').click();
  assert.equal(dialog.open, true);
  dialog.close();
  await flushAsync();
  assert.equal(posts.length, 0);
  document.getElementById('btnPauseAll').click();
  dialog.close('pause');
  await flushAsync();
  assert.deepEqual(posts, [{ url: '/api/actions/bulk', body: { action: 'pause-all' } }]);
});
