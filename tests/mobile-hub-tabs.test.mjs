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
