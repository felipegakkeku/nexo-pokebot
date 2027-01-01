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

function createMobileHubDom(snapshotsQueue, { url = 'http://127.0.0.1:3000/', summary = {}, info = {}, bridge = null } = {}) {
  let snapIndex = 0;
  let currentSnap = snapshotsQueue[0];

  const patchedHtml = rawHtml
    .replace('<script src="/farm-presets.js"></script>', '<script>window.nexoFarmPresets = {};</script>');

  const dom = new JSDOM(patchedHtml, {
    url,
    runScripts: 'dangerously',
    beforeParse(win) {
      if (bridge) win.NexoAndroid = bridge;
      win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      win.fetch = async (url) => {
        const u = String(url);
        if (u === '/api/info') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, role: 'pc', deviceName: 'TestPC', authRequired: false, ...info }),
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
              role: info.role || 'pc',
              deviceName: 'TestPC',
              accounts: { '1': currentSnap },
              accountsSummary: [{ account: 1, status: currentSnap.status, nick: 'Ash', level: 50, ...summary }],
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

function mountWithActions(t, snapshots, reply, options) {
  const { dom } = createMobileHubDom(snapshots, options);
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

test('mobile-hub: automações do jogo ligam pela lista, sem otimismo e com confirmação na venda e na coleção', async (t) => {
  const control = (extra = {}) => ({ pending: false, pendingOn: null, blocked: '', confirm: '', modes: [], mode: '', ...extra });
  const item = (id, name, on, extra) => ({ id, name, vip: id !== 'pocao', on, owner: 'ninguem', note: '', control: extra === null ? null : control(extra) });
  const snap = makeSnapshot({ alertTitle: '' });
  snap.gameAutomations = {
    enabled: false, open: true, ready: true, vip: true,
    items: [
      item('pocao', 'Poção', false),
      item('pokebola', 'Pokebola', false, { modes: [{ id: 'captura', name: 'Até capturar' }, { id: 'semParar', name: 'Sem parar' }] }),
      item('autoVenda', 'Auto Venda', false, { confirm: 'venda' }),
      item('autoColecao', 'Auto Coleção', false, { confirm: 'colecao' }),
      item('torre', 'Torre Eterna', null, { blocked: 'Só dá para mudar durante a subida.' }),
      { ...item('radar', 'Radar do RMT', true, null), control: undefined, note: 'Nota do radar.' },
      { ...item('compras', 'Repor itens', true, null), paused: 'Sem dinheiro para repor.' },
    ],
  };
  const { window, document, posts } = mountWithActions(t, [snap], async () => ({ json: { ok: true } }));
  await flushAsync();
  document.querySelector('.nav-btn[data-tab="automacao"]').click();
  const row = (id) => document.querySelector(`[data-game-auto="${id}"]`);
  const box = (id) => row(id).querySelector('input');
  const sent = () => posts.map(({ body }) => [body.account, body.action, body.payload]);
  const refresh = async () => { document.getElementById('btnManualRefresh').click(); await flushAsync(); };
  assert.equal(document.getElementById('gameAutosCard').classList.contains('hidden'), false);
  assert.equal(document.getElementById('gameAutosCount').textContent, '1 de 7 ligadas, 1 pausada');
  assert.equal(document.getElementById('gameAutosDetails').open, false);
  assert.equal(row('radar').querySelector('input'), null);
  assert.match(row('radar').textContent, /Quem age: ninguém\s*Nota do radar\./);

  assert.ok(row('compras').classList.contains('is-paused'));
  assert.match(row('compras').textContent, /Pausada[\s\S]*Sem dinheiro para repor\./);

  const potion = box('pocao');
  potion.focus();
  potion.click();
  potion.click();
  assert.deepEqual([potion.checked, potion.getAttribute('aria-disabled')], [false, 'true']);
  assert.match(row('pocao').textContent, /Aguardando o jogo…/);
  await flushAsync();
  assert.deepEqual(sent(), [[1, 'game-auto-set', { id: 'pocao', on: true }]]);
  snap.gameAutomations.items[0].on = true;
  await refresh();
  assert.deepEqual([potion.checked, potion.getAttribute('aria-disabled')], [true, 'false']);
  assert.equal(document.activeElement, potion);

  box('torre').click();
  assert.equal(box('torre').checked, false);
  assert.match(row('torre').textContent, /Só dá para mudar durante a subida\./);

  const mode = row('pokebola').querySelector('select');
  mode.value = 'semParar';
  mode.dispatchEvent(new window.Event('change', { bubbles: true }));
  box('pokebola').click();
  await flushAsync();
  assert.deepEqual(sent().slice(1), [[1, 'game-auto-set', { id: 'pokebola', on: true, mode: 'semParar' }]]);

  const dialog = document.getElementById('gameAutoConfirm');
  box('autoVenda').click();
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent, /Conta 1\?.*Venda não tem volta\./s);
  dialog.close();
  await flushAsync();
  assert.equal(posts.length, 2, 'cancelar não envia');
  box('autoVenda').click();
  dialog.close('on');
  await flushAsync();
  assert.deepEqual(sent().at(-1), [1, 'game-auto-set', { id: 'autoVenda', on: true, confirm: true }]);
  box('autoColecao').click();
  assert.match(dialog.textContent, /trancados na Coleção\..*No celular não há prévia\./s);
  dialog.close('on');
  await flushAsync();
  assert.deepEqual(sent().at(-1), [1, 'game-auto-set', { id: 'autoColecao', on: true, confirm: true }]);

  assert.equal(document.getElementById('gameAutosNoButton').hidden, false);
  const { items } = snap.gameAutomations;
  items.splice(items.findIndex(({ id }) => id === 'radar'), 2,
    item('radar', 'Radar do RMT', false, { confirm: 'radar' }), item('anunciar', 'Vender no RMT', false, { confirm: 'anuncio' }), item('nova', 'Automação nova', false, { confirm: 'outra' }));
  await refresh();
  assert.equal(document.getElementById('gameAutosNoButton').hidden, true);
  const before = posts.length;
  for (const [id, text, button] of [
    ['radar', /Ligar o Radar do RMT na Conta 1\?[\s\S]*gastar Coins ou Diamantes sem perguntar/, 'Ligar Radar'],
    ['anunciar', /Ligar o Vender no RMT na Conta 1\?[\s\S]*Confira a lista no jogo/, 'Ligar Vender no RMT'],
    ['nova', /Ligar Automação nova na Conta 1\?[\s\S]*pede confirmação antes de ligar/, 'Ligar Automação nova'],
  ]) {
    box(id).click();
    assert.equal(dialog.open, true);
    assert.match(dialog.textContent, text);
    assert.equal(document.getElementById('gameAutoConfirmOk').textContent, button);
    dialog.close();
    await flushAsync();
    assert.equal(posts.length, before);
    box(id).click();
    dialog.close('on');
    await flushAsync();
    assert.deepEqual(sent().at(-1), [1, 'game-auto-set', { id, on: true, confirm: true }]);
    posts.length = before;
  }
});

const syncOptions = (via, summary = {}) => ({
  url: via === 'remote' ? 'https://abc.trycloudflare.com/' : 'http://192.168.0.10:17910/',
  info: { via },
  summary: { hasSession: true, hasTwitch: true, hasKick: false, ...summary },
});

test('mobile-hub: no controle remoto, o aviso de sincronizar aparece no alto e leva às contas', async (t) => {
  const { document, posts } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), syncOptions('lan'));
  await flushAsync();
  const notice = document.getElementById('syncNotice');
  assert.equal(notice.classList.contains('hidden'), false);
  assert.match(notice.textContent, /Você está no modo controle remoto[\s\S]*Para farmar fora de casa sem ele, sincronize suas contas\./);
  document.getElementById('btnSyncNotice').click();
  assert.equal(document.getElementById('tabSync').classList.contains('hidden'), false);
  assert.equal(notice.classList.contains('hidden'), true, 'na própria tela de sincronizar o aviso sai');

  const list = document.getElementById('syncAccList');
  assert.match(list.textContent, /Ash\s*Twitch vinculada\s*Vincular Kick/);
  list.querySelector('[data-link-provider="kick"]').click();
  await flushAsync();
  assert.deepEqual(posts, [{ url: '/api/action', body: { account: 1, action: 'login-kick', payload: {} } }]);
  assert.match(document.querySelector('.toast.ok').textContent, /login da Kick da Conta 1 abriu no PC/);

  document.querySelector('.nav-btn[data-tab="eventos"]').click();
  assert.equal(notice.classList.contains('hidden'), false);
  document.getElementById('btnSyncNoticeClose').click();
  document.querySelector('.nav-btn[data-tab="geral"]').click();
  assert.equal(notice.classList.contains('hidden'), true, 'fechado, só volta na próxima abertura');
});

test('mobile-hub: conta com automações do jogo fica "Só no PC" e o botão volta para as do Nexo', async (t) => {
  const { document, posts } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), syncOptions('lan', { gameAutomations: true }));
  await flushAsync();
  document.querySelector('.nav-btn[data-tab="sync"]').click();
  assert.match(document.getElementById('syncAccList').textContent, /Ash\s*Só no PC\s*Ativar automações do Nexo/);
  document.querySelector('[data-nexo-auto="1"]').click();
  await flushAsync();
  assert.deepEqual(posts, [{
    url: '/api/action',
    body: { account: 1, action: 'set-config', payload: { config: { useGameAutomations: false } } },
  }]);
  assert.match(document.querySelector('.toast.ok').textContent, /Automações do Nexo ativadas na Conta 1/);
});

test('mobile-hub: com contas farmando no celular, sincronizar de novo fica bloqueado', async (t) => {
  let farming = 0;
  let opened = 0;
  const options = syncOptions('lan');
  options.bridge = {
    hasLocalRuntime: () => true,
    isLocalFarmRunning: () => true,
    getLocalFarmAccounts: () => farming,
    openLocalHub: () => { opened += 1; },
    saveHandoffForLocalFarm: () => assert.fail('não pode sobrescrever as contas do celular'),
  };
  const { document, posts } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), options);
  await flushAsync();
  document.querySelector('.nav-btn[data-tab="sync"]').click();
  const sync = document.getElementById('btnModeAssumeMobile');
  assert.equal(sync.disabled, false, 'farm ligado sem conta não bloqueia');
  assert.equal(document.getElementById('btnOpenPhoneFarm').classList.contains('hidden'), true);

  // As contas subiram depois do último desenho: o toque confere de novo
  farming = 2;
  sync.click();
  await flushAsync();
  assert.equal(sync.disabled, true);
  assert.equal(sync.textContent, 'Contas já sincronizadas');
  assert.equal(document.getElementById('modeSyncedHint').classList.contains('hidden'), false);
  assert.deepEqual(posts, []);
  document.getElementById('btnOpenPhoneFarm').click();
  assert.equal(opened, 1);
});

test('mobile-hub: no painel do celular, trazer do PC trava só enquanto há conta farmando', async (t) => {
  for (const farmActive of [true, false]) {
    const options = syncOptions('lan', { farmActive });
    options.info.role = 'mobile';
    const { document } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), options);
    await flushAsync();
    document.querySelector('.nav-btn[data-tab="sync"]').click();
    assert.equal(document.getElementById('btnPullHandoff').disabled, farmActive);
    assert.equal(document.getElementById('btnPullCopy').disabled, farmActive);
    assert.equal(document.getElementById('btnPushHandoff').disabled, false);
  }
});

test('mobile-hub: espaço vazio no farm do celular é "Sem conta", não erro', async (t) => {
  const empty = { ...makeSnapshot(), status: 'error', trainer: { nick: '-' } };
  const options = syncOptions('lan', { nick: null, hasSession: false });
  options.info.role = 'mobile';
  const { document } = mountWithActions(t, [empty], async () => ({ json: { ok: true } }), options);
  await flushAsync();
  const tab = document.querySelector('#accSwitcher [data-acc="1"]');
  assert.match(tab.textContent, /Sem conta/);
  assert.equal(tab.classList.contains('bad'), false);
});

test('mobile-hub: fora de casa o aviso manda para o Wi-Fi e não oferece vincular', async (t) => {
  const { document } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), syncOptions('remote'));
  await flushAsync();
  assert.match(document.getElementById('syncNoticeText').textContent, /no Wi-Fi de casa/);
  document.getElementById('btnSyncNotice').click();
  assert.equal(document.querySelectorAll('[data-link-acc]').length, 0);
  assert.match(document.getElementById('syncAccList').textContent, /Kick não vinculada/);
});

test('mobile-hub: com o farm no celular não há aviso, e vincular leva ao campo da conta', async (t) => {
  const options = syncOptions('lan');
  options.info.role = 'mobile';
  const { document, posts } = mountWithActions(t, [makeSnapshot()], async () => ({ json: { ok: true } }), options);
  await flushAsync();
  assert.equal(document.getElementById('syncNotice').classList.contains('hidden'), true);
  document.querySelector('.nav-btn[data-tab="sync"]').click();
  document.querySelector('[data-link-provider="kick"]').click();
  await flushAsync();
  assert.equal(document.activeElement.id, 'kkTokenInput');
  assert.equal(posts.filter((p) => p.url === '/api/action').length, 0);
});
