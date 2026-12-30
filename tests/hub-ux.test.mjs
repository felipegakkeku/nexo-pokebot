import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate, setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';

const base = new URL('../src/electron/', import.meta.url);
const html = readFileSync(new URL('renderer.html', base), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(([, name]) => readFileSync(new URL(name, base), 'utf8'));
const source = scripts.join('\n').replace(/^init\(\);$/m, 'window.rendererReady = init();')
    + '\nwindow.__hubTest = { pollSnapshots, snapshotsHave, hydrateSnapshots, checkStuckWebview, processActivityToasts, requestLivesRefresh, showToast };';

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

async function mountHub(t, initialSnapshots = savedAccounts()) {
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

    const calls = [];
    const snapshots = structuredClone(initialSnapshots);
    const actionReplies = new Map();
    const soundWrites = [];
    let onBellEvent;
    let onHubVisibility;
    let sound = { enabled: true, events: {} };
    window.pokeHub = new Proxy({
        getWebviewPreload: async () => '',
        onBellEvent: (handler) => { onBellEvent = handler; },
        onHubVisibility: (handler) => { onHubVisibility = handler; },
        getAllSnapshots: async () => structuredClone(snapshots),
        attachWebview: async (account) => {
            calls.push({ action: 'attach-webview', account });
            const reply = actionReplies.get(`attach-webview:${account}`);
            if (reply) return reply();
            snapshots[account].status = 'bridge';
            return { ok: true };
        },
        detachWebview: async (account, payload) => {
            calls.push({ action: 'detach-webview', account, payload: structuredClone(payload) });
            const reply = actionReplies.get(`detach-webview:${account}`);
            if (reply) return reply();
            snapshots[account].status = payload.startHeadless ? 'connected' : 'disconnected';
            return { ok: true, snapshots: structuredClone(snapshots) };
        },
        getSoundConfig: async () => structuredClone(sound),
        setSoundConfig: async (patch) => {
            const changes = structuredClone(patch);
            soundWrites.push(changes);
            if (changes.event && changes.channel) (sound.events[changes.event] ??= {})[changes.channel] = changes.value;
            if ('enabled' in changes) sound = { ...sound, enabled: changes.enabled };
            return structuredClone(sound);
        },
        action: async (account, action, payload) => {
            calls.push({ action, account, payload: structuredClone(payload) });
            const reply = actionReplies.get(`${action}:${account}`);
            if (reply) return reply();
            if (action === 'set-config') Object.assign(snapshots[account].config, payload.config);
            if (action === 'pause') snapshots[account].status = 'paused';
            if (action === 'start') snapshots[account].status = 'connected';
            return { ok: true, snapshots: structuredClone(snapshots) };
        },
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
    assert.ok(window.rendererReady, 'inicialização do renderer encontrada');
    await window.rendererReady;
    await setImmediate();

    const element = (selector) => {
        const node = window.document.querySelector(selector);
        assert.ok(node, `controle encontrado: ${selector}`);
        return node;
    };
    const click = async (selector) => {
        element(selector).click();
        await setImmediate();
    };
    const change = async (selector, value, type = 'change') => {
        const node = element(selector);
        if (typeof value === 'boolean') node.checked = value;
        else node.value = value;
        node.dispatchEvent(new window.Event(type, { bubbles: true }));
        await setImmediate();
    };
    const waitFor = async (predicate, message) => {
        const end = Date.now() + 2500;
        while (!predicate() && Date.now() < end) await setTimeout(20);
        assert.ok(predicate(), message);
    };
    // Diálogo de confirmação reutilizável (nexoConfirm): espera abrir e responde.
    const confirmDialog = async (choice = 'ok') => {
        await waitFor(() => window.document.querySelector('dialog[aria-labelledby="nxConfirmTitle"][open]'), 'confirmação aberta');
        await click(`dialog.nx-confirm [data-nx-confirm="${choice}"]`);
    };
    return { window, element, click, change, waitFor, confirmDialog, calls, snapshots, actionReplies, soundWrites, emitBell: (data) => onBellEvent(data), setHubOnScreen: (onScreen) => onHubVisibility(onScreen) };
}

test('perfil Primeiros passos mostra a prévia, aplica na conta em edição e permite desfazer', async (t) => {
    const { click, confirmDialog, waitFor, snapshots, element, window } = await mountHub(t);
    await click('[data-farm-preset="beginner"]');
    await waitFor(() => window.document.querySelector('dialog.nx-confirm[open] #nxConfirmMsg'), 'prévia do perfil aberta');
    assert.match(element('#nxConfirmMsg').textContent, /5 gold/);
    await confirmDialog('cancel');
    assert.equal(snapshots[1].config.potionOptimize, undefined);
    await click('[data-farm-preset="beginner"]');
    await confirmDialog();
    await waitFor(() => snapshots[1].config.potionOptimize, 'perfil aplicado');
    assert.equal(snapshots[1].config.ballMaxGoldPerThrow, 5);
    assert.equal(snapshots[1].config.dropRouteMode, 'sugerir');
    assert.equal(snapshots[2].config.potionOptimize, undefined);
    await click('#btnCfgUndo');
    await waitFor(() => snapshots[1].config.minGoldReserve === 1000, 'reserva anterior restaurada');
});

test('perfil salvo com o tempo geral das lives zera os tempos por buff e o Desfazer devolve os três', async (t) => {
    const accounts = savedAccounts();
    const own = { xp: 1, captura: 12, shiny: 72 };
    Object.assign(accounts[1].config, { liveTargetHours: 24, liveTargetHoursByKind: own });
    const { window, click, confirmDialog, waitFor, snapshots, element } = await mountHub(t, accounts);
    window.localStorage.setItem('nexo.farmPresets.v1', JSON.stringify({ Antigo: { liveTargetHours: 6 } }));
    element('#presetCustomList').innerHTML = '<button type="button" data-custom-preset="Antigo">Antigo</button>';
    await click('[data-custom-preset="Antigo"]');
    await confirmDialog();
    await waitFor(() => snapshots[1].config.liveTargetHours === 6, 'perfil aplicado');
    assert.deepEqual({ ...snapshots[1].config.liveTargetHoursByKind }, {});
    element('#cLiveHoursShiny').focus();
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#cLiveHoursShiny').value, '6', 'campo em foco mostra o valor da conta');
    await click('#btnCfgUndo');
    await waitFor(() => snapshots[1].config.liveTargetHours === 24, 'tempo geral restaurado');
    assert.deepEqual({ ...snapshots[1].config.liveTargetHoursByKind }, own);
});

test('configura o destino dos drops e a reposição zerada somente na conta escolhida', async (t) => {
    const accounts = savedAccounts();
    accounts[1].config.targetBalls = 50;
    accounts[2].config.targetBalls = 90;
    accounts[2].config.dropRest = 'vender';
    accounts[2].advisor = { enabled: true, drops: { enabled: true, recent: [{ id: 10, action: 'sacrifice', name: 'Lote teste', level: 10 }] } };
    const { click, change, element, snapshots, waitFor } = await mountHub(t, accounts);

    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('[data-settings-group="economy"]');
    assert.equal(element('#cDropRest').value, 'vender');
    assert.match(element('#dropRecentList').textContent, /Sacrifício/);
    await change('#cDropRest', 'sacrifice');
    await click('[data-settings-group="purchases"]');
    await change('#cTargetBalls', '0');

    await waitFor(() => snapshots[2].config.targetBalls === 0, 'alvo zero salvo');
    assert.equal(snapshots[2].config.dropRest, 'sacrifice');
    assert.equal(snapshots[1].config.dropRest, undefined);
    assert.equal(snapshots[1].config.targetBalls, 50);
});

test('cenário do Pokémon fica desativado nos cards mesmo com preferência antiga salva', async (t) => {
    const accounts = savedAccounts();
    for (const [index, dex] of [4, 3, 9, 25].entries()) {
        accounts[index + 1].activePokemon = { speciesId: dex, spriteDex: dex };
    }
    const { window } = await mountHub(t, accounts, { storage: { 'nexo.habitatStyle': 'animated' } });
    assert.equal(window.document.getElementById('habitatStyle'), null);
    assert.equal(window.document.documentElement.dataset.habitatStyle, 'off');
});

test('jogo que cai reabre sozinho; na 3ª queda a conta vai para o Modo Eco e avisa', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    const { window, element, click, calls, waitFor } = await mountHub(t, fixture);
    await click('[data-view="split"]');
    await waitFor(() => window.document.querySelector('#wv-body-1 webview'), 'jogo aberto');
    const game = element('#wv-body-1 webview');
    game.reload = () => {};
    const crash = (reason) => game.dispatchEvent(Object.assign(new window.Event('render-process-gone'), { details: { reason } }));
    crash('clean-exit');
    assert.doesNotMatch(element('#wv-body-1 .wv-load-status').textContent, /Reconectando/);
    crash('crashed');
    crash('oom');
    assert.match(element('#wv-body-1 .wv-load-status').textContent, /Reconectando o jogo/);
    assert.equal(calls.some((call) => call.action === 'detach-webview'), false);
    crash('killed');
    await waitFor(() => calls.some((call) => call.action === 'detach-webview' && call.account === 1), 'passa para o Eco');
    assert.equal(calls.find((call) => call.action === 'detach-webview').payload.startHeadless, true);
    assert.equal(calls.find((call) => call.action === 'detach-webview').payload.crashed, true);
    await waitFor(() => /caiu 3 vezes/.test(element('#toastStack').textContent), 'aviso');
    assert.equal(window.document.querySelector('#wv-body-1 webview'), null);
});

test('Painel + Jogo mostra XP da sessão e abre o jogo da conta que estava em segundo plano', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    fixture[1].activePokemon = { id: 101, name: 'Charizard', level: 2299, hp: 65, maxHp: 100, hpPercent: 65, xp: 0, xpNext: 200 };
    const { window, element, click, calls, waitFor, snapshots } = await mountHub(t, fixture);
    assert.equal(element('#pokeXpRow').hidden, false);
    assert.equal(element('#pokeXpTxt').textContent, '0 / 200 XP (0%)');
    assert.equal(element('#wv-ph-1 .wv-open-game').textContent, 'Abrir jogo');
    assert.equal(calls.some((call) => call.action === 'attach-webview'), false);
    await click('[data-view="split"]');
    await waitFor(() => calls.some((call) => call.action === 'attach-webview' && call.account === 1), 'jogo aberto explicitamente');
    assert.ok(element('#wv-body-1 webview'));
    assert.equal(element('#wv-body-1 webview').src, 'https://pokeidle.io/app?ref=F4GM4PK');
    assert.equal(element('#wv-body-1 webview').getAttribute('partition'), 'persist:conta1');
    assert.equal(element('#wv-ph-1').hidden, true);
    assert.match(element('#wv-body-1 .wv-load-status').textContent, /Carregando jogo/);
    const game = element('#wv-body-1 webview');
    game.dispatchEvent(Object.assign(new window.Event('did-fail-load'), { isMainFrame: true, errorCode: -106 }));
    assert.equal(element('#wv-body-1 .wv-load-status button').textContent, 'Tentar novamente');
    assert.equal(element('#wv-body-1 .wv-load-status button').hidden, false);
    game.dispatchEvent(Object.assign(new window.Event('ipc-message'), { channel: 'pb-ws-alive' }));
    assert.equal(element('#wv-body-1 .wv-load-status').hidden, true);
    snapshots[1].modeWarnings = [{ code: 'session-expired' }];
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#wv-body-1 .wv-load-status button').textContent, 'Reconectar no navegador');
    await click('#wv-body-1 .wv-load-status button');
    assert.ok(calls.some((call) => call.action === 'detach-webview' && call.account === 1));
    assert.ok(calls.some((call) => call.action === 'login-pokeidle' && call.account === 1 && call.payload.forceBrowser === true));
});

test('perfil visual recolhe cards por conta e restaura apenas o layout em uso', async (t) => {
    const { click, element } = await mountHub(t);
    const card = '[data-card="poke"]';
    await click(`${card} [data-card-act="collapse"]`);
    assert.ok(element(card).classList.contains('is-collapsed'));
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element(card).classList.contains('is-collapsed'), false);
    await click(`${card} [data-card-act="collapse"]`);
    await click('#btnOrganizeCards');
    await click('#btnResetAccountLayout');
    assert.equal(element(card).classList.contains('is-collapsed'), false);
    await click('.acc-tab[data-acc="1"]');
    assert.ok(element(card).classList.contains('is-collapsed'));
});

test('queda da conexão mantém a última leitura de HP, XP e hunt da conta', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    fixture[1].lastGameDataAt = Date.now();
    fixture[1].trainer.huntName = 'Wormadam Trash';
    fixture[1].activePokemon = { id: 101, name: 'Charizard', level: 2299, hp: 65, maxHp: 100, hpPercent: 65, xp: 100, xpNext: 200 };
    const { window, element, snapshots } = await mountHub(t, fixture);
    assert.equal(element('#pokeLastReading').hidden, true);
    snapshots[1].status = 'error';
    snapshots[1].activePokemon = null;
    snapshots[1].trainer.huntName = '';
    await window.__hubTest.pollSnapshots();
    assert.match(element('#pokeHpTxt').textContent, /65 \/ 100 HP/);
    assert.match(element('#pokeXpTxt').textContent, /100 \/ 200 XP/);
    assert.match(element('#huntLine').textContent, /Wormadam Trash/);
    assert.match(element('#pokeLastReading').textContent, /Última leitura às/);
});

test('os quatro modos preservam o jogo e só a confirmação do Eco inicia Headless', async (t) => {
    const { window, element, click, change, calls } = await mountHub(t);
    await click('.acc-tab[data-acc="2"]');
    await click('#btnToggleEmbedded');
    assert.deepEqual(calls, [{ action: 'attach-webview', account: 2 }]);
    const game = element('#wv-body-2 webview[partition="persist:conta2"]');

    for (const mode of ['grid', 'panel-only', 'panels-grid', 'split']) {
        await click(`[data-view="${mode}"]`);
        assert.ok(element('#workspace').classList.contains(`mode-${mode}`));
        assert.ok(game.isConnected, `jogo continua aberto no modo ${mode}`);
    }
    await change('#viewModeSelect', 'grid');
    assert.ok(element('#workspace').classList.contains('mode-grid'));
    await click('#btnAllHeadless');
    assert.ok(element('#ecoConfirm').open);
    assert.equal(calls.length, 1);
    await click('#btnCancelEco');
    assert.ok(!element('#ecoConfirm').open);
    assert.ok(game.isConnected);

    await click('#btnAllHeadless');
    await click('#btnConfirmEco');
    assert.deepEqual(calls.at(-1), {
        action: 'detach-webview', account: 2, payload: { startHeadless: true },
    });
    assert.equal(calls.length, 2);
    assert.equal(game.isConnected, false);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);
});

test('Guia de Hunt mostra a hunt ativa e salva a origem por conta', async (t) => {
    const accounts = savedAccounts();
    accounts[1].trainer.huntName = 'Snover';
    accounts[1].config.huntGuideMode = 'notify';
    accounts[1].config.huntGuideSource = 'extension';
    accounts[1].huntGuide = { note: 'Buizel', metric: 'xp', source: 'extension', appliedRegion: 'sinnoh' };
    const { element, click, change, waitFor, calls } = await mountHub(t, accounts);
    assert.match(element('#huntLine').textContent, /Hunt atual: Snover/);
    assert.match(element('#huntGuideLine').textContent, /Sugestão \/hunt: Buizel.*Extensão.*XP\/h.*sinnoh/);
    await click('[data-subtab="automation"]');
    await change('#cGuideSource', 'hub');
    await waitFor(() => calls.some(({ account, payload }) => account === 1 && payload.config?.huntGuideSource === 'hub'), 'origem salva para a conta selecionada');
});

test('Lives troca a lista focada antes que uma edição possa atingir outra conta', async (t) => {
    const accounts = savedAccounts();
    for (const account of [1, 2]) {
        const channel = `canal-${account}`;
        accounts[account].lives = { channels: [{ platform: 'kick', channel, key: `kick:${channel}` }] };
    }
    const { element, click, change, calls } = await mountHub(t, accounts);
    await click('[data-subtab="lives"]');
    element('#liveChannelList select').focus();
    await click('.acc-tab[data-acc="2"]');
    assert.match(element('#liveChannelList').textContent, /canal-2/);
    assert.doesNotMatch(element('#liveChannelList').textContent, /canal-1/);
    await change('#liveChannelList select', 'xp');
    const write = calls.find(({ payload }) => payload?.config?.liveChannelRewards);
    assert.equal(write.account, 2);
    assert.deepEqual(write.payload.config.liveChannelRewards, { 'kick:canal-2': 'xp' });
});

test('Lives e Conexões indicam que uma sessão expirada precisa ser reconectada', async (t) => {
    const accounts = savedAccounts();
    accounts[1].lives = {
        hasTwitchToken: true,
        hasKickToken: true,
        twitch: { canal: { error: 'Sessão expirada' } },
        channels: [],
    };
    const { element, click } = await mountHub(t, accounts);
    await click('[data-subtab="lives"]');
    assert.match(element('#liveAccessNote').textContent, /Twitch · Reconexão necessária/);
    await click('#btnSettings');
    await click('[data-settings-tab="connections"]');
    assert.equal(element('#twitchLoginState').dataset.state, 'attention');
    assert.equal(element('#twitchLoginState').textContent, 'Twitch · Reconexão necessária');
    assert.equal(element('#kickLoginState').dataset.state, 'connected');
});

test('farm parado no sino: volta à hunt pela última hunt, abre a conta e some quando volta a abater', async (t) => {
    const accounts = savedAccounts();
    Object.assign(accounts[2], { status: 'connected', farmIdle: 'center', stats: { kills: 3, lastKillAt: 1 } });
    Object.assign(accounts[2].trainer, { noCentro: true, huntSlug: 'kanto-1', canSwapHunt: true });
    const { element, click, calls, snapshots, window, waitFor, emitBell } = await mountHub(t, accounts);
    const alert = { event: 'accWarn', account: 2, text: 'Farm parado · Parada no Centro · sem abates há 8 min', farmAlert: { section: 'overview' } };
    emitBell(alert);
    await click('#btnBell');
    const labels = () => [...window.document.querySelectorAll('#bellList [data-acc="2"] [data-bell-act]')].map((b) => b.textContent);
    assert.deepEqual(labels(), ['Voltar à hunt', 'Ver conta']);
    await click('#bellList [data-acc="2"] [data-bell-act="0"]');
    await waitFor(() => calls.some(({ action }) => action === 'set-hunt'), 'pedido de volta enviado');
    const call = calls.find(({ action }) => action === 'set-hunt');
    assert.deepEqual([call.account, call.payload], [2, { slug: 'kanto-1' }]);
    assert.doesNotMatch(element('#bellList').textContent, /Farm parado/);

    // Em atividade própria (farmIdle nulo) a volta não é oferecida.
    snapshots[2].farmIdle = null;
    emitBell(alert);
    await waitFor(() => labels().join() === 'Ver conta', 'sem volta durante atividade');
    snapshots[2].stats.lastKillAt = Date.now() + 1000;
    await waitFor(() => labels().length === 0, 'pendência resolvida ao voltar a abater');
});

test('Resumo mostra o motivo do erro antes dos avisos e recua as taxas da conta parada', async (t) => {
    const accounts = savedAccounts();
    const modeWarnings = [{ code: 'x', severity: 'warn', title: 'Outro aviso', detail: 'Detalhe do aviso' }];
    Object.assign(accounts[1], { status: 'error', lastError: 'Servidor recusou a conexão', modeWarnings });
    accounts[2].status = 'error';
    Object.assign(accounts[3], { status: 'connected', modeWarnings });
    const { element, click } = await mountHub(t, accounts);
    await click('[data-view="panels-grid"]');
    const warn = (acc) => element(`.pcard[data-acc="${acc}"] .pcard-warn`);
    assert.equal(warn(1).textContent, '⚠ Servidor recusou a conexão');
    assert.ok(warn(1).classList.contains('err'));
    assert.match(warn(1).title, /Outro aviso\nDetalhe do aviso/);
    assert.equal(warn(2).textContent, '⚠ Conta com erro. Veja a Atividade.');
    assert.equal(warn(3).textContent, '⚠ Outro aviso');
    assert.ok(!warn(3).classList.contains('err'));
    assert.equal(warn(4).hidden, true);
    assert.ok(element('.pcard[data-acc="4"]').classList.contains('is-idle'));
    assert.ok(!element('.pcard[data-acc="3"]').classList.contains('is-idle'));
});

test('ajuste do aviso amarelo só é confirmado quando a conta aceita', async (t) => {
    const accounts = savedAccounts();
    accounts[1].modeWarnings = [{ code: 'revive-low-hp', severity: 'warn', title: 'Revive sem poção forte', detail: 'Detalhe', fixLabel: 'Deixar o bot escolher a poção', fixConfig: { potionOptimize: true } }];
    const { window, element, click, calls, actionReplies, waitFor } = await mountHub(t, accounts);
    const toasts = () => window.document.querySelector('#toastStack')?.textContent || '';
    const fix = element('#modeWarnBanner .mode-warn-actions button');
    assert.deepEqual([fix.textContent, fix.title, fix.getAttribute('aria-label')], ['Corrigir', 'Deixar o bot escolher a poção', 'Deixar o bot escolher a poção']);
    for (const [reply, text] of [
        [async () => ({ ok: false, error: 'Conta ocupada agora.' }), /Conta ocupada agora\./],
        [async () => { throw new Error('canal'); }, /Não foi possível aplicar\. Tente de novo\./],
    ]) {
        actionReplies.set('set-config:1', reply);
        await click('#modeWarnBanner .mode-warn-actions button');
        await waitFor(() => text.test(toasts()), 'falha avisada');
        assert.doesNotMatch(toasts(), /Ajuste aplicado/);
    }
    actionReplies.delete('set-config:1');
    await click('#modeWarnBanner .mode-warn-actions button');
    await waitFor(() => /Ajuste aplicado: Deixar o bot escolher a poção/.test(toasts()), 'sucesso confirmado');
    assert.deepEqual(calls.at(-1).payload.config, { potionOptimize: true });
});

test('conta nunca conectada não oferece Zerar sessão', async (t) => {
    const accounts = savedAccounts();
    accounts[1] = { status: 'disconnected', trainer: { nick: '-' }, session: null, stats: {}, config: {} };
    const { window, element, snapshots } = await mountHub(t, accounts);
    assert.equal(element('#btnResetSessionQuick').hidden, true);
    snapshots[1].session = { nick: 'Treinador 1' };
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#btnResetSessionQuick').hidden, false);
});

test('o sino junta o mesmo aviso entre contas, corrige cada uma e dispensa só as que estavam nele', async (t) => {
    const accounts = savedAccounts();
    const caidos = (fixConfig = { caidosEnabled: true }) => ({ code: 'campo-feed-missing', severity: 'warn', title: 'Pokémon caídos não aparecem', detail: 'Detalhe', fixLabel: 'Pedir a lista de novo', fixConfig });
    for (const acc of [1, 2, 3]) Object.assign(accounts[acc], { status: 'connected', modeWarnings: [caidos()] });
    Object.assign(accounts[4], { status: 'error', lastError: 'Servidor fora' });
    const { window, element, click, calls, snapshots, actionReplies, waitFor } = await mountHub(t, accounts);
    const titles = () => [...window.document.querySelectorAll('#bellList .bell-body b')].map((b) => b.textContent);
    const toasts = () => element('#toastStack').textContent;
    const at = (title) => titles().indexOf(title);
    const group = 'Pokémon caídos não aparecem · Contas 1, 2 e 3';
    await click('#btnBell');
    assert.deepEqual(titles().sort(), ['Conta com erro', group].sort());
    assert.equal(element('#bellTabNeedN').textContent, '2');
    assert.equal(window.nexoI18n.setLang('en'), 'en');
    assert.equal(window.nexoI18n.t(group), 'Fallen Pokémon not showing · Accounts 1, 2 and 3');
    assert.equal(window.nexoI18n.t('Corrigir nas 3'), 'Fix on all 3');
    window.nexoI18n.setLang('pt-BR');

    actionReplies.set('set-config:2', async () => ({ ok: false }));
    const fix = `[data-bell="${at(group)}"][data-bell-act="0"]`;
    assert.equal(element(fix).textContent, 'Corrigir nas 3');
    await click(fix);
    await waitFor(() => /Não foi possível aplicar na Conta 2\. Tente de novo\./.test(toasts()), 'diz qual conta falhou');
    assert.doesNotMatch(toasts(), /Ajuste aplicado/);
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [1, 2, 3]);
    actionReplies.delete('set-config:2');
    await click(fix);
    await waitFor(() => /Ajuste aplicado: Pedir a lista de novo/.test(toasts()), 'confirma com todas aceitas');

    await click(`[data-bell-dismiss="${at(group)}"]`);
    assert.deepEqual(titles(), ['Conta com erro']);
    snapshots[4].modeWarnings = [caidos()];
    await window.__hubTest.pollSnapshots();
    await waitFor(() => at('Pokémon caídos não aparecem') >= 0, 'volta só para a conta nova');
    assert.equal(titles().length, 2);

    // Ajuste diferente não junta
    snapshots[1].modeWarnings = [{ ...caidos({ caidosEnabled: false }), code: 'outro' }];
    snapshots[2].modeWarnings = [{ ...caidos({ caidosEnabled: true }), code: 'outro' }];
    await window.__hubTest.pollSnapshots();
    await waitFor(() => titles().length === 4, 'ajustes diferentes ficam por conta');
});

test('o sino guarda avisos importantes e abre as configurações da conta afetada', async (t) => {
    const accounts = savedAccounts();
    accounts[3].session.exp = Math.floor(Date.now() / 1000) - 60;
    const { element, click, emitBell, calls } = await mountHub(t, accounts);
    emitBell({ event: 'accWarn', account: 2, text: 'Estoque zerado · Ultra Ball', farmAlert: { section: 'automation' } });
    await click('#btnBell');
    assert.match(element('#bellList').textContent, /Sessão precisa de reconexão/);
    assert.match(element('#bellList').textContent, /Estoque zerado/);
    await click('[data-bell-tab="feed"]');
    await click('#btnBellClear');
    await click('[data-bell-tab="need"]');
    assert.match(element('#bellList').textContent, /Estoque zerado/);
    await click('#bellList [data-acc="2"] [data-bell-act="0"]');
    assert.equal(element('#automationSettingsAccount').value, '2');
    assert.equal(element('#settingsSectionTitle').textContent, 'Automação');
    element('#automationSettings').close();
    await click('#btnBell');
    assert.doesNotMatch(element('#bellList').textContent, /Estoque zerado/);
    assert.equal(element('#bellList [data-acc="3"] [data-bell-act="0"]').textContent, 'Reconectar');
    await click('#bellList [data-acc="3"] [data-bell-act="0"]');
    const login = calls.find(({ action }) => action === 'login-pokeidle');
    assert.deepEqual([login.account, login.payload], [3, { interactive: true }]);
    await click('#btnBell');
    await click('#bellList [data-acc="3"] [data-bell-act="1"]');
    assert.equal(element('#automationSettingsAccount').value, '3');
    assert.match(element('#settingsSectionTitle').textContent, /conexões/i);
    element('#automationSettings').close();
    await click('#btnBell');
    assert.match(element('#bellList').textContent, /Sessão precisa de reconexão/);
});

test('Hunt atual usa a confirmação do jogo quando o destino anterior ficou no perfil', async (t) => {
    const accounts = savedAccounts();
    accounts[1].status = 'connected';
    accounts[1].trainer = { ...accounts[1].trainer, huntName: 'Snover', activeHuntName: null, noCentro: true };
    accounts[1].config.huntGuideMode = 'notify';
    accounts[1].huntGuide = { note: 'Buizel', metric: 'xp' };
    const { element, click } = await mountHub(t, accounts);
    assert.equal(element('#huntLine').textContent, 'Hunt atual: Centro Médico');
    assert.match(element('#huntGuideLine').textContent, /Buizel/);
    await click('[data-view="grid"]');
    assert.doesNotMatch(element('#wv-slot-1 .wv-bar').textContent, /Snover/);
});

test('Sniper preenche, cancela e salva a edição de uma regra da conta ativa', async (t) => {
    const fixture = savedAccounts();
    const rule = {
        id: 'regra-pikachu', kind: 'pokemon', speciesId: 25, speciesName: 'Pikachu',
        minLevel: 10, maxLevel: 50, minNota: 4, minPower: 2, minIv: 80,
        onlyShiny: true, currency: 'orb', maxPrice: 15, maxQty: 2, autoBuy: false,
        boughtQty: 1, enabled: false,
    };
    fixture[1].config.sniperRules = [rule];
    fixture[1].sniper = { rules: [rule] };
    const { element, click, change, calls, actionReplies } = await mountHub(t, fixture);
    await click('[data-subtab="automation"]');
    await click('[data-sn-act="edit"]');
    assert.equal(element('#sniperPokeInput').value, 'Pikachu (#25)');
    assert.equal(element('#sniperMinPower').value, '2');
    assert.equal(element('#sniperOnlyShiny').checked, true);
    await click('#btnSniperCancelEdit');
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
    assert.equal(calls.length, 0);

    await click('[data-sn-act="edit"]');
    await change('#sniperMaxPrice', '20');
    actionReplies.set('set-config:1', () => ({ ok: false, error: 'Falha simulada' }));
    await click('#btnSniperAdd');
    assert.equal(element('#btnSniperAdd').textContent, 'Salvar regra');
    assert.equal(element('#sniperMaxPrice').value, '20');
    actionReplies.set('set-config:1', () => ({ ok: true }));
    await click('#btnSniperAdd');
    assert.deepEqual(calls.at(-1), {
        action: 'set-config', account: 1, payload: {
            config: { sniperRuleEdit: {
                id: rule.id, kind: rule.kind, speciesId: rule.speciesId, speciesName: rule.speciesName,
                minLevel: 10, maxLevel: 50, minNota: 4, minPower: 2, minIv: 80,
                onlyShiny: true, currency: 'orb', maxPrice: 20, maxQty: 2, autoBuy: false,
            } },
        },
    });
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
    await click('[data-sn-act="edit"]');
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
});

test('Auto-Venda só é enviada após a regra confirmada e para a conta que iniciou a edição', async (t) => {
    const { window, element, click, change, waitFor, confirmDialog, calls, snapshots, actionReplies } = await mountHub(t);
    window.pokeHub.previewAutoCollection = async () => ({ count: 0, examples: [], catalogLoaded: true });
    let acceptRule;
    actionReplies.set('auto-colecao:1', () => new Promise((resolve) => { acceptRule = resolve; }));
    actionReplies.set('auto-venda-depot:1', () => {
        snapshots[1].gameIntel.autoColecaoState.autoVendaDepot = true;
        return { ok: true };
    });
    await click('[data-subtab="automation"]');
    await change('#acAutoVendaDepot', true, 'input');
    await click('#btnApplyAutoCol');
    await confirmDialog();
    await waitFor(() => Boolean(acceptRule), 'regra enviada à conta inicial');
    assert.deepEqual(calls.map(({ action, account }) => [action, account]), [['auto-colecao', 1]]);
    await click('.acc-tab[data-acc="2"]');
    snapshots[1].gameIntel = { autoColecaoState: { regra: calls[0].payload.regra, autoVendaDepot: false } };
    acceptRule({ ok: true });
    await waitFor(() => /Conta 1 · confirmado/.test(element('#autoColecaoResult').textContent), 'confirmação da venda');
    assert.deepEqual(calls.map(({ action, account }) => [action, account]), [['auto-colecao', 1], ['auto-venda-depot', 1]]);

    actionReplies.set('auto-colecao:2', () => ({ ok: false }));
    await change('#acAutoVendaDepot', true, 'input');
    await click('#btnApplyAutoCol');
    await confirmDialog();
    await waitFor(() => /Conta 2 · regra sem confirmação/.test(element('#autoColecaoResult').textContent), 'falha de proteção exibida');
    assert.deepEqual(calls.map(({ action, account }) => [action, account]), [['auto-colecao', 1], ['auto-venda-depot', 1], ['auto-colecao', 2]]);
});

test('falha parcial no Eco mantém o jogo afetado e conclui a transição da outra conta', async (t) => {
    const { window, element, click, waitFor, calls, actionReplies } = await mountHub(t);
    await click('[data-view="grid"]');
    await click('[data-slot-act="game"][data-slot="1"]');
    await click('[data-slot-act="game"][data-slot="2"]');
    const failedGame = element('#wv-body-1 webview');
    actionReplies.set('detach-webview:1', () => ({ ok: false, error: 'Falha simulada' }));

    await click('#btnAllHeadless');
    assert.equal(element('#ecoConfirmAccounts').querySelectorAll('li').length, 2);
    await click('#btnConfirmEco');
    await waitFor(() => calls.filter(({ action }) => action === 'detach-webview').length === 2, 'ambos os jogos processados');
    assert.equal(failedGame.isConnected, true);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);
});

test('Configurações abre nos quatro modos e a edição contextual preserva a conta ativa', async (t) => {
    const { element, click, change, calls, snapshots } = await mountHub(t);
    for (const mode of ['split', 'grid', 'panel-only', 'panels-grid']) {
        await click(`[data-view="${mode}"]`);
        await click('#btnSettings');
        assert.ok(element('#automationSettings').open, `Configurações em ${mode}`);
        assert.equal(element('#automationSettingsAccount').value, '1');
        assert.ok(element('#workspace').classList.contains(`mode-${mode}`));
        element('#automationSettings').close();
    }

    await click('.pcard [data-open-settings][data-settings-account="3"]');
    assert.equal(element('#automationSettingsAccount').value, '3');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    assert.ok(element('#workspace').classList.contains('mode-panels-grid'));
    await change('#automationSettingsAccount', '4');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    assert.equal(element('#cReserve').value, '4000');
    await change('#cReserve', '17000', 'input');
    element('#automationSettings').close();
    await setImmediate();

    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [4]);
    assert.equal(snapshots[4].config.minGoldReserve, 17000);
    assert.equal(snapshots[1].config.minGoldReserve, 1000);

    await click('[data-view="grid"]');
    await click('[data-open-settings][data-settings-account="2"]');
    assert.equal(element('#automationSettingsAccount').value, '2');
    assert.ok(element('#workspace').classList.contains('mode-grid'));
    await click('#colModeRow [data-col-mode="topcatch"]');
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    assert.equal(snapshots[2].config.farmObjective, 'topcatch');
    assert.notEqual(snapshots[1].config.farmObjective, 'topcatch');
});

test('Controle de Hunt usa os dados e envia comandos da conta em edição', async (t) => {
    const fixture = savedAccounts();
    for (const acc of [1, 2]) {
        fixture[acc].status = 'connected';
        Object.assign(fixture[acc].trainer, { huntSlug: `atual-${acc}`, huntName: `Hunt ${acc}`, pendingHuntSlug: `pendente-${acc}` });
        fixture[acc].huntGuide = { ranked: [{ slug: `melhor-${acc}`, name: `Melhor ${acc}` }] };
        fixture[acc].gameIntel = {
            activeStatsMeta: { id: acc * 100 + 1 },
            pvpMeta: { team: [{ id: acc * 100 + 1, name: `Ativo ${acc}` }, { id: acc * 100 + 2, name: `Reserva ${acc}` }] },
        };
    }
    const { click, change, element, calls } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    assert.equal(element('#huntSelect').dataset.account, '2');
    assert.match(element('#pendingHuntText').textContent, /pendente-2/);
    assert.equal(element('#quickTeamSelect').value, '201');

    await click('#btnGoCenter');
    await click('#btnCancelPendingHunt');
    await click('#huntRankingList [data-rank-hunt="melhor-2"]');
    await change('#quickTeamSelect', '202');
    await click('#btnQuickZMove');

    assert.deepEqual(calls.map(({ account, action }) => [account, action]), [
        [2, 'go-center'], [2, 'cancel-pending-hunt'], [2, 'set-hunt'], [2, 'team-active'], [2, 'zmove-toggle'],
    ]);
    assert.equal(calls[2].payload.slug, 'melhor-2');
    assert.equal(calls[3].payload.pokemonId, 202);
    assert.equal(calls[4].payload.pokemonId, 201);
});

test('busca de Configurações navega até o controle de limite', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnSettings');
    await change('#settingsSearch', 'reserva de gold', 'input');
    const results = Array.from(window.document.querySelectorAll('[data-settings-result]'));
    const result = results.find((button) => /reserva/i.test(button.textContent));
    assert.ok(result, 'busca por reserva de gold encontra o campo');
    result.click();
    await setImmediate();
    const reserve = element('#cReserve');
    assert.equal(reserve.closest('[hidden], .hidden'), null);
    assert.equal(window.document.activeElement, reserve);
    assert.equal(element('#automationSettingsBody').dataset.configGroup, 'purchases');
});

test('busca de Configurações acha campos pelo nome do grupo', async (t) => {
    const { window, click, change } = await mountHub(t);
    // O .labels do jsdom varre a tela inteira a cada campo e levaria mais de um minuto por busca.
    const labels = new Map();
    for (const label of window.document.querySelectorAll('label')) {
        if (label.control) labels.set(label.control, [...(labels.get(label.control) || []), label]);
    }
    for (const type of ['HTMLInputElement', 'HTMLSelectElement', 'HTMLButtonElement']) {
        Object.defineProperty(window[type].prototype, 'labels', { get() { return labels.get(this) || []; } });
    }
    await click('#btnSettings');
    const find = async (query) => {
        await change('#settingsSearch', query, 'input');
        return Array.from(window.document.querySelectorAll('[data-settings-result]'));
    };
    const named = (list, name) => list.find((button) => button.querySelector('strong').textContent === name);
    assert.ok(named(await find('ordem de compra'), 'Ordem de compra dos buffs: Comprar primeiro'));
    const shiny = named(await find('tempo guardado'), 'Tempo guardado de cada buff: Shiny');
    assert.ok(shiny, 'busca por tempo guardado encontra o buff de shiny');
    window.nexoI18n.setLang('en');
    assert.equal(shiny.querySelector('strong').textContent, 'Time kept for each buff: Shiny');
    window.nexoI18n.setLang('pt-BR');
    shiny.click();
    await setImmediate();
    assert.equal(window.document.activeElement.id, 'cLiveHoursShiny');
});

test('Alertas do farm salvam sozinhos, sem perder mudança nem trocar de conta', async (t) => {
    const accounts = savedAccounts();
    for (const acc of [1, 2, 3, 4]) accounts[acc].config.farmAlerts = { idle: true, loss: false, idleMinutes: 8, windowMinutes: 10, lossPerHour: 5000, lowQty: 10 };
    const { window, element, click, change, calls, snapshots, actionReplies, waitFor } = await mountHub(t, accounts);
    await click('#btnSettings');
    await click('.settings-nav [data-settings-tab="notifications"]');
    await click('#settingsAlertGroups [data-settings-tab="farm-alerts"]');
    const field = (name) => `#farmAlertForm [name="${name}"]`;
    const sent = () => calls.filter(({ action, payload }) => action === 'set-config' && payload.config.farmAlerts);
    const status = () => element('#farmAlertStatus').textContent;
    assert.equal(window.document.querySelector('#farmAlertForm button'), null);
    await change(field('loss'), true);
    await waitFor(() => status() === 'Salvo', 'salvou sem botão');
    assert.equal(snapshots[1].config.farmAlerts.loss, true);

    // Vazio ou fora do limite não é enviado e volta ao valor real
    for (const bad of ['', '999']) {
        await change(field('idleMinutes'), bad);
        assert.equal(sent().length, 1);
        assert.equal(element(field('idleMinutes')).value, '8');
        assert.match(status(), /Não foi salvo/);
    }

    // Duas mudanças durante o envio e troca de conta no meio: o último estado vai para a conta 1
    let release;
    actionReplies.set('set-config:1', () => new Promise((resolve) => {
        release = () => { Object.assign(snapshots[1].config, structuredClone(sent().at(-1).payload.config)); resolve({ ok: true, snapshots: structuredClone(snapshots) }); };
    }));
    await change(field('lowStock'), true);
    await change(field('lowQty'), '25');
    await change(field('blocked'), true);
    assert.equal(sent().length, 2, 'um envio por vez');
    await change('#automationSettingsAccount', '2');
    assert.equal(element(field('lowQty')).value, '10', 'mostra a conta 2');
    release();
    await waitFor(() => sent().length === 3, 'reenvia o estado mais recente');
    release();
    await setTimeout(30);
    assert.equal(sent().length, 3);
    assert.ok(sent().every(({ account }) => account === 1));
    assert.deepEqual([snapshots[1].config.farmAlerts.lowQty, snapshots[1].config.farmAlerts.blocked, snapshots[1].config.farmAlerts.lowStock], [25, true, true]);
    assert.equal(snapshots[2].config.farmAlerts.lowQty, 10);
    assert.equal(element(field('lowQty')).value, '10');

    // Falha avisa e o controle volta ao que vale
    actionReplies.set('set-config:2', async () => ({ ok: false, error: 'Conta ocupada agora.' }));
    await change(field('connection'), true);
    await waitFor(() => /Falha ao salvar/.test(status()), 'falha à vista');
    assert.equal(element(field('connection')).checked, false);
    assert.match(element('#toastStack').textContent, /Conta ocupada agora/);
});

test('busca de Configurações acha a opção escondida e leva ao interruptor que a mostra', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnSettings');
    await change('#cRestock', false);
    await change('#settingsSearch', 'manter bolas', 'input');
    const result = Array.from(window.document.querySelectorAll('[data-settings-result]')).find((button) => /Manter bolas/.test(button.textContent));
    assert.match(result.textContent, /Ligue antes: Repor itens/);
    result.click();
    await setImmediate();
    assert.equal(window.document.activeElement, element('#cRestock'));
});

test('avisos ficam em uma seção com três grupos e desempenho vale para todas as contas', async (t) => {
    const { element, click } = await mountHub(t);
    await click('#btnSettings');
    await click('.settings-nav [data-settings-tab="notifications"]');
    await click('#settingsAlertGroups [data-settings-tab="farm-alerts"]');
    assert.equal(element('.settings-nav [data-settings-tab="notifications"]').getAttribute('aria-current'), 'page');
    assert.equal(element('#settingsAlertGroups [data-settings-tab="farm-alerts"]').getAttribute('aria-current'), 'page');
    assert.equal(element('#automationSettingsAccount').parentElement.hidden, false);
    await click('.settings-nav [data-settings-tab="performance"]');
    assert.equal(element('#settingsAlertGroups').hidden, true);
    assert.equal(element('#settingsAppScope').hidden, false);
    assert.equal(element('#perfGameFps').closest('[hidden], .hidden'), null);
});

test('Desempenho e busca de atualização avisam quando a chamada falha', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    const fail = async () => { throw new Error('canal fechado'); };
    window.pokeHub.getPerformancePrefs = async () => ({ gameFps: 60, ecoOnTray: false, closeAction: 'ask' });
    window.pokeHub.setPerformancePrefs = fail;
    await click('#btnSettings');
    await click('.settings-nav [data-settings-tab="performance"]');
    assert.equal(element('#perfStatus').hidden, true);
    await change('#perfGameFps', '30');
    await setTimeout(10);
    assert.equal(element('#perfStatus').hidden, false);
    assert.match(element('#perfStatus').textContent, /Não foi possível guardar/);
    assert.equal(element('#perfGameFps').value, '60', 'volta para o valor que vale');
    assert.match(element('#toastStack').textContent, /Não foi possível guardar/);
    window.pokeHub.setPerformancePrefs = async () => ({ gameFps: 30, ecoOnTray: false, closeAction: 'ask' });
    await change('#perfGameFps', '30');
    await setTimeout(10);
    assert.equal(element('#perfStatus').hidden, true);
    window.pokeHub.setAwake = fail;
    await change('#perfAwake', true);
    await setTimeout(10);
    assert.equal(element('#perfAwake').checked, false);
    assert.equal(element('#perfStatus').hidden, false);
    window.pokeHub.checkUpdate = fail;
    await click('#btnUpdateCheck');
    await setTimeout(10);
    assert.match(element('#updatePopDesc').textContent, /A busca por atualização falhou/);
    assert.equal(element('#btnUpdateCheck').disabled, false);
});

test('fechar Configurações em Perfis mantém os cartões da aba Automação acessíveis', async (t) => {
    const { element, click } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-group="profiles"]');
    assert.equal(element('[data-card="autoEvents"]').hidden, true);
    assert.equal(element('[data-card="buy"]').hidden, true);
    assert.equal(element('[data-card="presets"]').hidden, false);
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    await click('[data-subtab="automation"]');
    assert.ok(!element('#tab-automation').classList.contains('hidden'));
    assert.equal(element('#tab-automation [data-card="autoEvents"]').hidden, false);
    assert.equal(element('#tab-automation [data-card="buy"]').hidden, false);
});

test('salvamento rejeitado preserva o valor, permite tentar novamente e desfazer na mesma conta', async (t) => {
    const { window, element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    actionReplies.set('set-config:2', () => ({ ok: false, error: 'Conexão indisponível' }));
    await change('#cPass', true);
    await waitFor(() => window.document.querySelector('#btnCfgRetry'), 'falha inclui botão de nova tentativa');
    assert.equal(element('#cPass').checked, true);
    assert.equal(snapshots[2].config.dailyPassEnabled, false);

    actionReplies.delete('set-config:2');
    await click('#btnCfgRetry');
    await waitFor(() => window.document.querySelector('#btnCfgUndo'), 'sucesso inclui botão desfazer');
    assert.equal(snapshots[2].config.dailyPassEnabled, true);
    assert.equal(snapshots[1].config.dailyPassEnabled, false);
    await click('#btnCfgUndo');
    assert.equal(snapshots[2].config.dailyPassEnabled, false);
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [2, 2, 2]);

    await change('#cPass', true);
    await waitFor(() => snapshots[2].config.dailyPassEnabled, 'é possível refazer a mesma edição logo após desfazer');
});

test('resposta atrasada de uma conta preserva as alterações em outra conta', async (t) => {
    const { element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    const { promise, resolve } = Promise.withResolvers();
    actionReplies.set('set-config:2', () => promise);
    await change('#cReserve', '55000', 'input');
    await waitFor(() => calls.some(({ action, account }) => action === 'set-config' && account === 2), 'salvamento da conta 2 enviado');

    await change('#automationSettingsAccount', '3');
    assert.equal(element('#cReserve').value, '3000');
    await change('#cReserve', '66000', 'input');
    snapshots[2].config.minGoldReserve = 55000;
    resolve({ ok: true, snapshots: structuredClone(snapshots) });

    await waitFor(() => snapshots[3].config.minGoldReserve === 66000, 'alteração da conta 3 salva');
    assert.equal(element('#automationSettingsAccount').value, '3');
    assert.equal(element('#cReserve').value, '66000');
    assert.equal(snapshots[2].config.minGoldReserve, 55000);
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [2, 3]);
});

test('trocar conta enquanto o salvamento está pendente envia a edição seguinte uma vez', async (t) => {
    const { click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    const { promise, resolve } = Promise.withResolvers();
    actionReplies.set('set-config:2', () => promise);
    await change('#cReserve', '55000', 'input');
    await waitFor(() => calls.some(({ action }) => action === 'set-config'), 'primeira edição enviada');

    await change('#cReserve', '56000', 'input');
    await change('#automationSettingsAccount', '3');
    actionReplies.delete('set-config:2');
    snapshots[2].config.minGoldReserve = 55000;
    resolve({ ok: true, snapshots: structuredClone(snapshots) });
    await waitFor(() => snapshots[2].config.minGoldReserve === 56000, 'segunda edição salva');
    await setImmediate();

    const saves = calls.filter(({ action }) => action === 'set-config');
    assert.deepEqual(saves.map(({ account, payload }) => [account, payload.config.minGoldReserve]), [[2, 55000], [2, 56000]]);
});

test('cópia aplica somente nos destinos marcados e mostra falhas sem contabilizá-las como sucesso', async (t) => {
    const { element, click, change, waitFor, calls, snapshots, actionReplies } = await mountHub(t);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('#btnCopyCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(calls.filter(({ action }) => action === 'set-config').length, 0);

    await change('[data-copy-account="1"]', true);
    await change('[data-copy-account="3"]', true);
    await change('[data-copy-account="4"]', false);
    actionReplies.set('set-config:3', () => null);
    await click('#btnConfirmCfgCopy');
    await waitFor(() => /falh|não|erro/i.test(element('#copyConfigStatus').textContent), 'destino com falha sinalizado');
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account }) => account), [1, 3]);
    assert.equal(snapshots[1].config.minGoldReserve, 2000);
    assert.equal(snapshots[3].config.minGoldReserve, 3000);
    assert.equal(snapshots[4].config.minGoldReserve, 4000);
});

test('cópia permite incluir configurações e regras do Sniper do Mercado zerando boughtQty no destino', async (t) => {
    const fixture = savedAccounts();
    fixture[2].config = {
        ...fixture[2].config,
        sniperEnabled: true,
        sniperHideLotteryPopup: false,
        sniperIntervalSec: 15,
        sniperMinGoldReserve: 50000,
        sniperMinOrbsReserve: 10,
        sniperRules: [{
            id: 'sr_1',
            kind: 'item',
            itemId: 205,
            itemName: 'Revive',
            currency: 'gold',
            maxPrice: 1200,
            maxQty: 5,
            boughtQty: 3,
            autoBuy: true,
            enabled: true,
        }],
    };
    const { element, click, change, waitFor, snapshots } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('#btnCopyCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(element('#copyIncludeGeneral').checked, true);
    assert.equal(element('#copyIncludeSniper').checked, false);

    await change('#copyIncludeSniper', true);
    await change('[data-copy-account="1"]', true);
    await click('#btnConfirmCfgCopy');
    await waitFor(() => /Copiado/i.test(element('#copyConfigStatus').textContent), 'cópia com Sniper concluída');

    assert.equal(snapshots[1].config.minGoldReserve, 2000);
    assert.equal(snapshots[1].config.sniperEnabled, true);
    assert.equal(snapshots[1].config.sniperHideLotteryPopup, false);
    assert.equal(snapshots[1].config.sniperIntervalSec, 15);
    assert.equal(snapshots[1].config.sniperMinGoldReserve, 50000);
    assert.equal(snapshots[1].config.sniperMinOrbsReserve, 10);
    assert.equal(snapshots[1].config.sniperRules.length, 1);
    assert.equal(snapshots[1].config.sniperRules[0].itemId, 205);
    assert.equal(snapshots[1].config.sniperRules[0].boughtQty, 0);
    assert.equal(snapshots[2].config.sniperRules[0].boughtQty, 3);
});

test('botão de cópia no card do Sniper copia apenas o Sniper sem sobrescrever automação geral', async (t) => {
    const fixture = savedAccounts();
    fixture[1].config = {
        ...fixture[1].config,
        sniperEnabled: true,
        sniperHideLotteryPopup: true,
        sniperIntervalSec: 20,
        sniperMinGoldReserve: 75000,
        sniperMinOrbsReserve: 5,
        sniperRules: [{
            id: 'sr_pk_1',
            kind: 'pokemon',
            speciesId: 25,
            speciesName: 'Pikachu',
            minLevel: 10,
            maxLevel: 50,
            minNota: 4,
            minPower: 2,
            minIv: 80,
            onlyShiny: true,
            currency: 'orb',
            maxPrice: 15,
            maxQty: 2,
            boughtQty: 1,
            autoBuy: false,
            enabled: true,
        }],
    };
    const { element, click, change, waitFor, snapshots } = await mountHub(t, fixture);
    await click('#btnCopySniperCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(element('#copyIncludeSniper').checked, true);
    assert.equal(element('#copyIncludeGeneral').checked, false);

    await change('[data-copy-account="3"]', true);
    assert.equal(element('#btnConfirmCfgCopy').disabled, false);
    await change('#copyIncludeSniper', false);
    assert.equal(element('#btnConfirmCfgCopy').disabled, true);
    await change('#copyIncludeSniper', true);
    assert.equal(element('#btnConfirmCfgCopy').disabled, false);

    await click('#btnConfirmCfgCopy');
    await waitFor(() => /Copiado/i.test(element('#copyConfigStatus').textContent), 'cópia direta do Sniper concluída');

    assert.equal(snapshots[3].config.minGoldReserve, 3000);
    assert.equal(snapshots[3].config.sniperEnabled, true);
    assert.equal(snapshots[3].config.sniperIntervalSec, 20);
    assert.equal(snapshots[3].config.sniperMinGoldReserve, 75000);
    assert.equal(snapshots[3].config.sniperMinOrbsReserve, 5);
    assert.equal(snapshots[3].config.sniperRules[0].speciesId, 25);
    assert.equal(snapshots[3].config.sniperRules[0].onlyShiny, true);
    assert.equal(snapshots[3].config.sniperRules[0].boughtQty, 0);
});

test('cópia inclui Treinador (sem fila), Consultor/Drops e extras portáteis, nunca copia segredos e limpa rascunho no destino', async (t) => {
    const fixture = savedAccounts();
    fixture[2].config = {
        ...fixture[2].config,
        shinyBall: 'master',
        liveAutoClaimChest: true,
        liveTwitchToken: 'secret-token-acc2',
        liveKickToken: 'secret-kick-acc2',
        browserProfile: 'Profile 9',
        targetHuntSlug: 'sinnoh-buizel',
        trainerEnabled: true,
        trainerUseTeamSlots: true,
        trainerTeamPullCollection: true,
        trainerTeamTargetLevel: 400,
        trainerAutoEvolve: true,
        trainerMode: 'sequential',
        trainerStepLevels: 75,
        trainerQueue: [{ pokemonId: 999, targetLevel: 500 }],
        advisorEnabled: true,
        dropRouteEnabled: true,
        dropRouteMode: 'auto',
        dropKeepNota: 3.5,
        dropKeepFinalMult: 0,
        dropRest: 'vender',
        dropNotifyCategories: ['outland', 'boss'],
    };
    fixture[1].config = {
        ...fixture[1].config,
        liveTwitchToken: 'secret-token-acc1',
        browserProfile: 'Default',
        targetHuntSlug: 'kanto-1',
        trainerQueue: [{ pokemonId: 111, targetLevel: 200 }],
    };
    const { element, click, change, waitFor, snapshots } = await mountHub(t, fixture);

    await click('#btnSettings');
    // Cria um rascunho pendente na Conta 1 antes de trocar para Conta 2
    await change('#cReserve', '99999');
    await change('#automationSettingsAccount', '2');
    // Edita Destino de Drops na Conta 2 dentro das Configuracoes -> deve salvar na Conta 2, nao na Conta 1
    await change('#cDropKeepNota', '4.2');
    await waitFor(() => snapshots[2].config.dropKeepNota === 4.2, 'dropKeepNota salvo na conta em edicao (2)');
    assert.notEqual(snapshots[1].config.dropKeepNota, 4.2);

    await click('#btnCopyCfg');
    assert.ok(element('#copyConfigDialog').open);
    assert.equal(element('#copyIncludeGeneral').checked, true);
    assert.equal(element('#copyIncludeTrainer').checked, true);
    assert.equal(element('#copyIncludeDrops').checked, true);
    assert.equal(element('#copyIncludeSniper').checked, false);

    // Botao "Marcar todas" marca todos os destinos e muda para "Desmarcar todas"
    await click('#btnCopySelectAll');
    assert.equal(element('[data-copy-account="1"]').checked, true);
    assert.equal(element('[data-copy-account="3"]').checked, true);
    assert.equal(element('[data-copy-account="4"]').checked, true);
    assert.equal(element('#btnCopySelectAll').textContent, 'Desmarcar todas');

    await click('#btnConfirmCfgCopy');
    await waitFor(() => /Copiado/i.test(element('#copyConfigStatus').textContent), 'cópia completa concluída');

    // Conta 1 recebeu geral + extras + Treinador + Drops, preservando segredos e fila proprios
    assert.equal(snapshots[1].config.minGoldReserve, 2000);
    assert.equal(snapshots[1].config.shinyBall, 'master');
    assert.equal(snapshots[1].config.liveAutoClaimChest, true);
    assert.equal(snapshots[1].config.trainerEnabled, true);
    assert.equal(snapshots[1].config.trainerTeamPullCollection, true);
    assert.equal(snapshots[1].config.trainerTeamTargetLevel, 400);
    assert.equal(snapshots[1].config.trainerMode, 'sequential');
    assert.equal(snapshots[1].config.dropRouteEnabled, true);
    assert.equal(snapshots[1].config.dropRouteMode, 'auto');
    assert.equal(snapshots[1].config.dropKeepNota, 4.2);
    assert.equal(snapshots[1].config.dropRest, 'vender');
    assert.deepEqual(Array.from(snapshots[1].config.dropNotifyCategories), ['outland', 'boss']);
    assert.equal(snapshots[1].config.liveTwitchToken, 'secret-token-acc1', 'nunca sobrescreve token Twitch');
    assert.equal(snapshots[1].config.browserProfile, 'Default', 'nunca sobrescreve perfil de navegador');
    assert.equal(snapshots[1].config.targetHuntSlug, 'kanto-1', 'nunca sobrescreve hunt alvo');
    assert.deepEqual(Array.from(snapshots[1].config.trainerQueue), [{ pokemonId: 111, targetLevel: 200 }], 'nunca sobrescreve fila de Pokemon');
});

test('ações da Grade conectam, reconectam, retomam e abrem o jogo da conta indicada', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'disconnected';
    delete fixture[1].session;
    fixture[1].browserProfiles = [{ id: 'edge:Profile 3', label: 'Edge · Conta de farm' }];
    fixture[2].status = 'error';
    fixture[2].session.exp = Math.floor(Date.now() / 1000) - 60;
    fixture[4].status = 'connected';
    const { element, click, change, waitFor, calls } = await mountHub(t, fixture);
    await click('[data-view="grid"]');

    const actions = ['Conectar conta', 'Reconectar', 'Retomar farm', 'Abrir jogo'];
    for (const [index, label] of actions.entries()) {
        const selector = `[data-slot-act="primary"][data-slot="${index + 1}"]`;
        assert.equal(element(selector).textContent, label);
        assert.ok(element(selector).closest('.wv-bar'));
        assert.equal(element(`[data-slot-act="game"][data-slot="${index + 1}"]`).hidden, label === 'Abrir jogo');
        await click(selector);
        if (index === 0) {
            assert.equal(calls.length, 0);
            await waitFor(() => element('#firstLoginDialog').open, 'primeiro login explica o navegador externo');
            await change('#firstLoginProfile', 'edge:Profile 3');
            await click('#firstLoginDialog button[value="open"]');
            await waitFor(() => calls.some((call) => call.payload?.forceBrowser), 'login externo solicitado');
        }
    }
    assert.equal(element('#wv-body-4 webview').src, 'https://pokeidle.io/app?ref=F4GM4PK');
    assert.equal(element('#wv-body-4 webview').getAttribute('partition'), 'persist:conta4');
    assert.deepEqual(calls, [
        { action: 'set-config', account: 1, payload: { config: { browserProfile: 'edge:Profile 3' } } },
        { action: 'login-pokeidle', account: 1, payload: { interactive: true, forceBrowser: true, useReferral: true } },
        { action: 'login-pokeidle', account: 2, payload: { interactive: true } },
        { action: 'start', account: 3, payload: {} },
        { action: 'attach-webview', account: 4 },
    ]);
});

test('primeiro login tem um só botão, sempre com a indicação, e abre no perfil da conta vinculada', async (t) => {
    const fixture = savedAccounts();
    delete fixture[1].session;
    const { window, element, click, change, calls, waitFor } = await mountHub(t, fixture);
    const opened = [];
    const copied = [];
    window.pokeHub.openExternal = async (...args) => { opened.push(args); return true; };
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (value) => copied.push(value) } });

    await click('#btnSettings');
    assert.equal(element('#pokeReferral').hidden, true);
    await click('#btnLoginPokeIdle');
    await waitFor(() => element('#firstLoginDialog').open, 'primeiro login disponível');
    assert.equal(window.document.querySelectorAll('#firstLoginDialog button').length, 2, 'só Cancelar e Entrar');
    await click('#firstLoginDialog button.primary[value="open"]');
    await waitFor(() => calls.some((call) => call.payload?.useReferral), 'cadastro com indicação solicitado');
    assert.deepEqual(calls.find((call) => call.action === 'login-pokeidle'), {
        action: 'login-pokeidle', account: 1, payload: { interactive: true, forceBrowser: true, useReferral: true },
    });

    await change('#automationSettingsAccount', '2');
    assert.equal(element('#pokeReferral').hidden, false);
    await click('#btnOpenPokeReferral');
    await click('#btnCopyPokeReferral');
    assert.deepEqual(opened, [['https://pokeidle.io/?ref=F4GM4PK', 2]]);
    assert.deepEqual(copied, ['F4GM4PK']);
    assert.equal(calls.filter((call) => call.action === 'login-pokeidle').length, 1);
});

test('Apoiar: a aba Binance mostra só o QR dela, copia o link e diz que nome conferir', async (t) => {
    const { window, click } = await mountHub(t);
    const $ = (id) => window.document.getElementById(id);
    const copied = [];
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });
    await click('#btnPixToggle');
    assert.equal($('supportPaneBinance').classList.contains('hidden'), true);
    await click('[data-support-tab="binance"]');
    assert.equal($('supportPaneBinance').classList.contains('hidden'), false);
    assert.equal($('supportPanePix').classList.contains('hidden'), true);
    assert.equal($('supportPaneIntl').classList.contains('hidden'), true);
    assert.equal(window.document.querySelector('[data-support-tab][aria-selected="true"]').dataset.supportTab, 'binance');
    assert.match($('supportPaneBinance').textContent, /User-11559587/);
    await click('#copyBinance');
    assert.deepEqual(copied, ['https://app.binance.com/uni-qr/LUMLezYK']);
    assert.equal($('binanceUrlCode').textContent, copied[0]);
    for (const file of ['README.md', 'README.en.md']) assert.ok(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').includes('docs/binance-qr.png'), file);
    await click('[data-support-tab="pix"]');
    assert.equal($('supportPanePix').classList.contains('hidden'), false);
    assert.equal($('supportPaneBinance').classList.contains('hidden'), true);
});

test('Apoiar não exibe mais a seção de Indique & Ganhe no popover', async (t) => {
    const { window, click } = await mountHub(t);
    await click('#btnPixToggle');
    assert.equal(window.document.querySelector('.pix-referral'), null);
    assert.equal(window.document.querySelector('#supportReferralCode'), null);
    assert.equal(window.document.querySelector('#btnCopySupportReferral'), null);
});

test('Botão do Discord fica ao lado do Apoiar e abre o convite do Nexo', async (t) => {
    const { window, click } = await mountHub(t);
    const opened = [];
    window.pokeHub.openExternal = async (url) => { opened.push(url); return true; };
    const button = window.document.querySelector('#btnDiscord');
    assert.equal(button.previousElementSibling.id, 'pixSupport');
    await click('#btnDiscord');
    assert.deepEqual(opened, ['https://discord.gg/YQTKwbn5QY']);
});

test('Desligar a troca de hunt salva imediatamente apenas na conta em edição', async (t) => {
    const fixture = savedAccounts();
    for (const { config } of Object.values(fixture)) {
        Object.assign(config, { huntGuideMode: 'auto', farmObjective: 'topcatch' });
    }
    const { window, click, change, element, calls, snapshots, waitFor } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    assert.equal(element('.acc-tab.active').dataset.acc, '1');

    element('#huntGuideRow [data-guide-mode="off"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const save = calls.find(({ action }) => action === 'set-config');
    assert.equal(save?.account, 2);
    assert.equal(save?.payload.config.huntGuideMode, 'off');
    assert.equal(save?.payload.config.farmObjective, 'off');
    assert.equal(snapshots[1].config.huntGuideMode, 'auto');
    assert.equal(snapshots[1].config.farmObjective, 'topcatch');
    await waitFor(() => element('#cfgHint').classList.contains('ok'), 'desligamento confirmado');
});

test('Destaque 1+3 segue a conta ativa e permite destacar outra sem mudar a ordenação', async (t) => {
    const fixture = savedAccounts();
    fixture[3].trainer.level = 100;
    const { element, click, change } = await mountHub(t, fixture);
    await click('[data-view="grid"]');
    await change('#accSortSelect', 'level');
    await click('.acc-tab[data-acc="2"]');
    await click('[data-grid-layout="focus"]');
    assert.ok(element('#wv-slot-2').classList.contains('grid-featured'));
    assert.equal(element('#wv-slot-2').style.gridColumn, '1');
    assert.ok(element('[data-slot-act="feature"][data-slot="2"]').disabled);

    const trigger = element('#wv-slot-4 .wv-options-trigger');
    const menu = element('#' + trigger.getAttribute('popovertarget'));
    assert.equal(menu.getAttribute('popover'), 'auto');
    await click('#wv-slot-4 [data-slot-act="feature"]');
    assert.ok(element('.acc-tab[data-acc="4"]').classList.contains('active'));
    assert.ok(element('#wv-slot-4').classList.contains('grid-featured'));
    assert.equal(element('#wv-slot-4').style.gridColumn, '1');
    assert.equal(element('#accSortSelect').value, 'level');

    await click('[data-grid-layout="cols"]');
    assert.equal(element('#wv-slot-3').style.gridColumn, '1');
    assert.equal(element('#wv-slot-4').classList.contains('grid-featured'), false);
});

test('falha ao abrir jogo informa a conta afetada e permite nova tentativa', async (t) => {
    const { window, element, click, waitFor, calls, actionReplies } = await mountHub(t);
    await click('[data-view="grid"]');
    const selector = '[data-slot-act="game"][data-slot="2"]';
    actionReplies.set('attach-webview:2', () => ({ ok: false, error: 'Janela indisponível' }));
    await click(selector);
    await waitFor(() => element('#toastStack').textContent.includes('Janela indisponível'), 'erro de abertura exibido');
    assert.match(element('#toastStack').textContent, /Conta 2/);
    assert.equal(window.document.querySelector('#wv-body-2 webview'), null);

    actionReplies.delete('attach-webview:2');
    await click(selector);
    assert.ok(element('#wv-body-2 webview[partition="persist:conta2"]'));
    assert.deepEqual(calls.map(({ action, account }) => [action, account]), [['attach-webview', 2], ['attach-webview', 2]]);
});

test('preferências globais de notificações e conexões por conta acionam os serviços corretos', async (t) => {
    const { element, click, change, calls, soundWrites } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-tab="notifications"]');
    assert.equal(element('#settingsAppScope').hidden, false);
    await change('[data-alert-ch="toast"][data-alert-ev="shinyMiss"]', true);
    assert.ok(soundWrites.some(({ event, channel, value }) => event === 'shinyMiss' && channel === 'toast' && value === true));
    assert.equal(calls.length, 0);

    await click('[data-settings-tab="connections"]');
    await change('#automationSettingsAccount', '3');
    assert.equal(element('#settingsAppScope').hidden, true);
    await click('#btnLoginPokeIdle');
    assert.deepEqual(calls.at(-1), { action: 'login-pokeidle', account: 3, payload: { interactive: true } });
    await click('#btnSettingsMobile');
    assert.equal(element('#automationSettings').open, false);
    assert.equal(element('#mobileSyncModal').open, true);
});

test('Aparência altera o tema do Hub e cor de destaque se aplica apenas à conta em edição', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnSettings');
    await click('[data-settings-tab="appearance"]');
    assert.equal(window.document.querySelector('[data-settings-tab="accent"]'), null);
    await click('[data-theme-pick="grafite"]');
    assert.equal(window.nexoIcons.getTheme(), 'grafite');
    const graphite = element('[data-theme-pick="grafite"]');
    assert.equal(graphite.getAttribute('aria-checked'), 'true');
    assert.equal(graphite.tabIndex, 0);
    graphite.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(window.nexoIcons.getTheme(), 'oled');
    assert.equal(element('[data-theme-pick="oled"]').tabIndex, 0);
    assert.equal(graphite.tabIndex, -1);
    await click('.bg-sw[data-bg-pick="agua"]');
    assert.equal(window.document.documentElement.dataset.bgPick, 'agua');
    assert.equal(element('.bg-sw[data-bg-pick="agua"]').getAttribute('aria-checked'), 'true');

    await change('#automationSettingsAccount', '2');
    const activeAccent = window.nexoIcons.accountAccent(1);
    await change('#accentSwatches', 'petroleo');
    assert.equal(window.nexoIcons.accountAccent(2), 'petroleo');
    assert.equal(element('#accentSwatches').parentElement.dataset.accColor, 'petroleo');
    assert.equal(window.nexoIcons.accountAccent(1), activeAccent);
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    await click('[data-crest-pick="cristal"]');
    assert.equal(window.nexoIcons.getAccountCrest(2), 'cristal');
    assert.equal(window.nexoIcons.getAccountCrest(1), 'brasa');
    const crystal = element('[data-crest-pick="cristal"]');
    assert.equal(crystal.getAttribute('aria-checked'), 'true');
    crystal.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(window.nexoIcons.getAccountCrest(2), 'escudo');
    assert.equal(window.document.activeElement, element('[data-crest-pick="escudo"]'));
    assert.equal(JSON.parse(window.localStorage.getItem('nexo.crestByAcc'))['2'], 'escudo');
    await change('#chkAccentNotifOnly', true);
    await change('#uiAccentSwatches', 'lavanda');
    assert.equal(window.nexoIcons.getUiAccent(), 'lavanda');
    assert.equal(element('#uiAccentSwatches').parentElement.dataset.accColor, 'lavanda');
    assert.equal(window.nexoIcons.accountAccent(2), 'petroleo');
    assert.equal(window.document.querySelector('#layoutArtSelect'), null);
    assert.equal(window.document.querySelector('#topbarArtSelect'), null);
    await click('[data-theme-pick="abissal"]');
    assert.equal(window.nexoIcons.getBackdropPick(), 'agua');
    await change('#uiAccentSwatches', 'custom');
    await change('#uiAccentCustom', '#ed7a42');
    assert.equal(window.document.documentElement.dataset.accent, 'custom');
    assert.equal(window.document.documentElement.style.getPropertyValue('--ui-accent-custom'), '#ed7a42');
    assert.equal(element('#appearancePreview').dataset.accColor, 'custom');
    assert.equal(element('#appearancePreviewIdentity').dataset.accColor, 'petroleo');
});

test('Exibir dados controla os KPIs nas telas das contas e guarda a preferência', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('[data-view="grid"]');
    await click('#monitorDisplay summary');
    const kpis = '[data-monitor-section="kpis"]';
    assert.equal(element('#monitorDisplay').open, true);
    assert.equal(element(kpis).checked, true);

    await change(kpis, false);
    assert.equal(element('#wv-slot-1').dataset.monitorHidden, 'kpis');
    assert.equal(element('#wv-slot-2').dataset.monitorHidden, '');
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.monitorSectionsByAccount'))[1], ['kpis']);
    assert.equal(element('#stageLive-1').classList.contains('sl-hide-kpis'), true);
    assert.equal(element('#stageLive-1 .monitor-charts').querySelectorAll('.spark').length, 3);

    await click('[data-view="panels-grid"]');
    assert.equal(element('#monitorDisplay').open, false);
    assert.equal(element(kpis).checked, false);
    await click('#monitorDisplay summary');
    await change(kpis, true);
    assert.equal(element('#wv-slot-1').dataset.monitorHidden, '');
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.monitorSectionsByAccount'))[1], []);
});

test('a barra superior alterna o modo compacto e mantém os controles e a conta selecionável', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    const toggle = '#btnToggleTopbarCompact';
    const bar = element('#hubTopbar');
    assert.equal(bar.hasAttribute('data-compact'), false);
    await click(toggle);
    assert.equal(bar.hasAttribute('data-compact'), true);
    assert.equal(element('#windowBar').hidden, true);
    assert.equal(element('#windowBarRestore').hidden, true);
    assert.equal(element(toggle).getAttribute('aria-pressed'), 'true');
    assert.equal(element(toggle).title, 'Fixar barra expandida');
    assert.equal(window.localStorage.getItem('nexo.topCompact'), 'true');
    await click('#btnMore');
    await change('#compactViewSelect', 'grid');
    await click('#btnMore');
    await change('#compactGridLayout', 'cols');
    assert.equal(element('[data-grid-layout="cols"]').getAttribute('aria-pressed'), 'true');
    await change('#compactViewSelect', 'split');
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element('.acc-tab[data-acc="2"]').getAttribute('aria-pressed'), 'true');
    await click('#btnSettings');
    assert.equal(element('#automationSettings').open, true);
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    await click(toggle);
    assert.equal(bar.hasAttribute('data-compact'), false);
    assert.equal(element('#windowBar').hidden, false);
    assert.equal(element(toggle).getAttribute('aria-pressed'), 'false');
    assert.equal(element(toggle).title, 'Retrair barra (expande ao passar o mouse)');
    assert.equal(window.localStorage.getItem('nexo.topCompact'), 'false');
});

test('maximiza pelo cabeçalho e permite ocultar e restaurar os controles da Grade', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('[data-view="grid"]');
    const maxSelector = '#wv-slot-2 [data-slot-act="max"]';
    const max = element(maxSelector);
    assert.equal(max.closest('.wv-options'), null);
    await click(maxSelector);
    assert.equal(max.getAttribute('aria-pressed'), 'true');
    assert.ok(element('#wv-slot-1').classList.contains('grid-hidden'));
    await click(maxSelector);
    assert.equal(max.getAttribute('aria-pressed'), 'false');
    assert.ok(!element('#wv-slot-1').classList.contains('grid-hidden'));

    await click('#monitorDisplay summary');
    await change('[data-hub-region="actions"]', false);
    assert.ok(window.document.documentElement.hasAttribute('data-hide-grid-actions'));
    await change('[data-hub-region="topbar"]', false);
    assert.ok(element('#hubTopbar').hidden);
    await change('[data-hub-region="windowbar"]', false);
    assert.ok(element('#windowBar').hidden);
    assert.ok(!element('#windowBarRestore').hidden);
    assert.equal(window.document.activeElement, element('#btnRestoreWindowBar'));
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.hiddenInterface')), ['actions', 'topbar', 'windowbar']);

    await click('#btnRestoreWindowBar');
    assert.ok(!element('#windowBar').hidden);
    assert.ok(element('#windowBarRestore').hidden);
    assert.equal(window.document.activeElement, element('#monitorDisplay summary'));
    await click('#monitorDisplay summary');
    await change('[data-hub-region="topbar"]', true);
    await change('[data-hub-region="actions"]', true);
    assert.ok(!element('#hubTopbar').hidden);
    assert.ok(!window.document.documentElement.hasAttribute('data-hide-grid-actions'));
});

test('a barra de PvP fica fixa no resumo, atualiza a fila sem sumir e pode ser ocultada', async (t) => {
    const accounts = savedAccounts();
    accounts[1].gameIntel = { pvpMeta: { rankIntel: { pr: 1759, inQueue: false }, monitor: { rankLabel: 'diamante', queued: false } } };
    const { window, element, click, change, waitFor, snapshots } = await mountHub(t, accounts);
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    await click('#btnGridSummaryDensity');
    const summary = element('#wv-summary-1');
    assert.equal(summary.hidden, false);
    assert.equal(summary.dataset.sumDensity, 'full');

    let strip = summary.querySelector('.wv-sum-pvp');
    assert.ok(strip, 'faixa exibida de forma estável quando há dados de PvP');
    assert.match(strip.textContent, /diamante.*1\.759 PR.*Fora da fila/s);
    assert.doesNotMatch(strip.textContent, /sem partidas/);
    assert.equal(strip.querySelector('.pvp-row'), null);
    snapshots[1].gameIntel.pvpMeta.autoTeamStatus = { phase: 'confirmed', members: [{ id: 1, name: 'Charizard', power: 2580 }] };
    await waitFor(() => window.document.querySelector('#teamCard .pvp-auto-team summary'), 'detalhes da escalação');
    assert.equal(summary.querySelector('.pvp-auto-team'), null);
    assert.match(element('#teamCard .pvp-auto-team').textContent, /Escalação confirmada.*Charizard.*2\.580/s);

    snapshots[1].gameIntel.pvpMeta.rankIntel.inQueue = true;
    await waitFor(() => /Na fila/.test(summary.querySelector('.wv-sum-pvp')?.textContent || ''), 'status atualizado ao entrar na fila');
    snapshots[1].gameIntel.pvpMeta.rankIntel.inQueue = false;
    await waitFor(() => /Fora da fila/.test(summary.querySelector('.wv-sum-pvp')?.textContent || ''), 'faixa permanece estável ao sair da fila');

    // Pode ocultar direto pelo X da barra de PvP e restaurar pelo Exibir
    await click('#wv-summary-1 [data-monitor-hide="pvp"]');
    assert.match(element('#wv-slot-1').dataset.monitorHidden || '', /\bpvp\b/);
    assert.doesNotMatch(element('#wv-slot-2').dataset.monitorHidden || '', /\bpvp\b/);
    assert.equal(element('[data-monitor-section="pvp"]').checked, false);
    await click('#monitorDisplay summary');
    await change('[data-monitor-section="pvp"]', true);
    assert.doesNotMatch(element('#wv-slot-1').dataset.monitorHidden || '', /\bpvp\b/);
    assert.ok(summary.querySelector('.wv-sum-pvp'));
});

test('Grade guarda os quadros ocultos individualmente e Exibir acompanha a conta focada', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    await click('#btnToggleEmbedded');
    await click('.acc-tab[data-acc="2"]');
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    await click('#btnGridSummaryDensity');
    const card = (account) => `#wv-summary-${account} [data-sum-tile="xp"]`;
    assert.ok(element(card(1)));
    assert.ok(element(card(2)));
    await click(`${card(1)} .sum-x`);
    assert.equal(window.document.querySelector(card(1)), null);
    assert.ok(element(card(2)));
    assert.equal(element('#monitorTilesOptions [data-sum-tile-toggle="xp"]').checked, true);
    await click('.acc-tab[data-acc="1"]');
    assert.equal(element('#monitorTilesOptions [data-sum-tile-toggle="xp"]').checked, false);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.sumTilesByAccount'))[1].hidden, ['xp']);
    await click('#btnGridSummaryDensity');
    assert.equal(window.document.querySelector('#wv-summary-1 [data-sum-compact-tile="xp"]'), null);
    assert.ok(element('#wv-summary-2 [data-sum-compact-tile="xp"]'));
    await change('#monitorTilesOptions [data-sum-tile-toggle="xp"]', true);
    assert.ok(element('#wv-summary-1 [data-sum-compact-tile="xp"]'));
});

test('Grade mostra mais eventos e destaca apenas o último entre as contas visíveis', async (t) => {
    const accounts = savedAccounts();
    const now = Date.now();
    const capture = (id, ts, name) => ({ id, ts, kind: 'catch', text: `Capturado: ${name}` });
    accounts[1].logs = Array.from({ length: 9 }, (_, index) => capture(index + 1, now - 100 + index, `Chimchar ${index}`));
    accounts[2].logs = [capture(1, now - 3, 'Buizel')];
    const { window, element, click, waitFor, snapshots } = await mountHub(t, accounts);
    const latest = () => [...window.document.querySelectorAll('.ev-most-recent')];

    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    await click('#btnGridSummaryDensity');
    assert.equal(element('#wv-summary-1').querySelectorAll('[data-event-time]').length, 9);
    assert.equal(latest().length, 1);
    assert.equal(latest()[0].dataset.acc, '2');

    await click('#wv-slot-1 [data-slot-act="max"]');
    await waitFor(() => latest()[0]?.dataset.acc === '1', 'o destaque segue as contas que continuam visíveis');
    await click('#wv-slot-1 [data-slot-act="max"]');
    snapshots[1].logs.push(capture(10, now, 'Snover'));
    snapshots[1].logs.push(capture(11, now - 500, 'Evento recebido com atraso'));
    snapshots[2].logs.push(capture(2, now, 'Empate na outra conta'));
    await waitFor(() => latest()[0]?.textContent.includes('Snover'), 'o evento novo assume o destaque');
    assert.equal(latest().length, 1);
    assert.equal(latest()[0].dataset.acc, '1');
});

test('Grade mostra o ritmo recente nos quatro gráficos e sinaliza shiny escapado junto ao contador', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    fixture[1].stats = { kills: 500, uptimeSec: 1800, killsPerMin: 15, captures: 10, ballsThrown: 500,
        xpGained: 100_000, xpPerHour: 200_000, goldGained: 30_000, spentGold: 10_000, netGoldPerHour: 40_000 };
    const { window, click, element, snapshots } = await mountHub(t, fixture);
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    await click('#btnGridSummaryDensity');

    const stats = snapshots[1].stats;
    const start = Date.now();
    window.Date.now = () => start;
    await window.__hubTest.pollSnapshots();
    for (const [index, kills] of [3, 3, 3, 8, 8, 8, 8, 8].entries()) {
        window.Date.now = () => start + (index + 1) * 10_000;
        stats.uptimeSec += 10;
        stats.kills += kills;
        stats.xpGained += kills * 1_000;
        stats.goldGained += 50;
        stats.spentGold += index > 2 ? 600 : 25;
        stats.captures += index > 3 ? 1 : 0;
        await window.__hubTest.pollSnapshots();
    }
    const summary = '#wv-summary-1';
    const killGraph = element(`${summary} .spark.kills`);
    const rates = [...killGraph.querySelectorAll('.spark-hit title')].map((node) => node.textContent.match(/· ([\d.]+) \/h/)?.[1]);
    assert.ok(rates.includes('1080') || rates.includes('1.080'), rates.join(', '));
    assert.ok(new Set(rates).size > 1);
    assert.match(killGraph.getAttribute('aria-label'), /Ritmo recente de abates/);
    const graphPoint = (tone) => element(`${summary} .spark.${tone} .spark-hit title`).textContent;
    assert.match(graphPoint('xp'), /1\.080\.000 XP\/h/);
    assert.match(graphPoint('gold'), /9\.000 gold\/h/);
    assert.match([...window.document.querySelectorAll(`${summary} .spark.gold .spark-hit title`)].at(-1).textContent, /· -[\d.]+ gold\/h/);
    assert.match(graphPoint('catch'), /Capturas por abate no período recente/);
    assert.match(element(`${summary} [data-sum-tile="xp"] .hero-val`).textContent, /200\s*k/i);

    stats.shiniesSeen = 1;
    await window.__hubTest.pollSnapshots();
    const catchCard = element(`${summary} [data-sum-tile="catch"]`);
    assert.equal(catchCard.querySelector('.sum-shiny-inline .sum-shiny-miss').title, '1 escapou');
    assert.equal(catchCard.querySelector('.sum-shiny-extra'), null);

    snapshots[1].logs = [
        { id: 1, ts: start, kind: 'info', text: 'Destino dos drops: ficou no Depósito · evolução normal abaixo de 3,5.' },
        { id: 2, ts: start + 1, kind: 'info', text: 'Poções · Golden Potion recomendada · HP máximo acima de 3.000.' },
        { id: 3, ts: start + 2, kind: 'ok', text: 'Treinador: escalação solicitada · Bulbasaur da Coleção para treinar até Nv 200.' },
        { id: 4, ts: start + 3, kind: 'info', text: 'Estado de conexão atualizado' },
    ];
    await window.__hubTest.pollSnapshots();
    await click('[data-view="panel-only"]');
    await click('[data-subtab="activity"]');
    await click('#logViewMain [data-f="automation"]');
    assert.equal(window.document.querySelectorAll('#logViewMain .log-row').length, 3);
    assert.match(element('#logViewMain').textContent, /evolução normal abaixo de 3,5/);
    assert.doesNotMatch(element('#logViewMain').textContent, /Estado de conexão atualizado/);

    // Dá para marcar mais de um filtro; "Tudo" limpa e a escolha fica salva.
    snapshots[1].logs = [
        { id: 11, ts: start, kind: 'shiny', text: 'Shiny capturado: Pidgey' },
        { id: 12, ts: start + 1, kind: 'info', text: 'PvP: vitória contra Ana' },
        { id: 13, ts: start + 2, kind: 'reward', text: 'Drop: Gem' },
    ];
    await window.__hubTest.pollSnapshots();
    await click('#logViewMain [data-f="all"]');
    await click('#logViewMain [data-f="shiny"]');
    await click('#logViewMain [data-f="pvp"]');
    const rowsNow = () => window.document.querySelectorAll('#logViewMain .log-row').length;
    const pressed = () => [...window.document.querySelectorAll('#logViewMain .log-chip[aria-pressed="true"]')].map((b) => b.dataset.f);
    assert.deepEqual([rowsNow(), pressed()], [2, ['shiny', 'pvp']]);
    assert.match(window.localStorage.getItem('nexo.log.main') || '', /"filters":\["shiny","pvp"\]/);
    await click('#logViewMain [data-f="shiny"]');
    assert.deepEqual([rowsNow(), pressed()], [1, ['pvp']]);
    await click('#logViewMain [data-f="all"]');
    assert.deepEqual([rowsNow(), pressed()], [3, ['all']]);
});

test('Visão geral remove o resumo superior e Grade mantém o resumo da conta', async (t) => {
    const fixture = savedAccounts();
    fixture[1].status = 'connected';
    fixture[1].trainer.huntName = 'Rota 7';
    fixture[1].activePokemon = { speciesId: 25, name: 'Pikachu', level: 31 };
    fixture[1].collection = { mode: 'topcatch' };
    fixture[1].stats = { captures: 18 };
    const { window, element, click } = await mountHub(t, fixture);
    assert.equal(window.document.querySelector('#overviewSummary'), null);
    await click('[data-view="grid"]');
    const gradeSummary = element('#stageLive-1 .sl-account-summary');
    const summaryValues = Array.from(gradeSummary.querySelectorAll('dd'), (term) => term.textContent);
    assert.deepEqual(summaryValues, ['Farmando', 'Rota 7', 'Pikachu · Nv 31', '18 capturas na sessão']);
});

test('controles de mover reordenam os cartões e os transferem entre colunas', async (t) => {
    const { element, click, change } = await mountHub(t);
    const overview = element('#tab-overview');
    const cardSelector = '#tab-overview > [data-card="poke"]';
    const card = element(cardSelector);
    const currentOrder = () => Array.from(overview.querySelectorAll(':scope > [data-card]'), (item) => item.dataset.card);
    assert.equal(currentOrder()[0], 'poke');
    await click('#btnOrganizeCards');
    assert.equal(element('#btnOrganizeCards').getAttribute('aria-pressed'), 'true');
    await click(`${cardSelector} .card-move summary`);
    await click(`${cardSelector} [data-card-act="down"]`);
    assert.equal(currentOrder()[1], 'poke');
    await click(`${cardSelector} [data-card-act="up"]`);
    assert.equal(currentOrder()[0], 'poke');

    await click('[data-view="panel-only"]');
    const column = element(`${cardSelector} [data-card-column]`);
    assert.equal(column.hidden, false);
    await change(`${cardSelector} [data-card-column]`, 'activity');
    assert.ok(card.closest('.dock-extra-cards'));
    assert.equal(column.value, 'activity');
    await change('.dock-extra-cards [data-card="poke"] [data-card-column]', 'overview');
    assert.equal(card.parentElement, overview);
});

test('Configurações devolve à coluna de Atividade o cartão de preferências que foi movido', async (t) => {
    const { element, click, change } = await mountHub(t);
    await click('[data-view="panel-only"]');
    const prefs = element('#tab-automation [data-card="buy"]');
    await change('#tab-automation [data-card="buy"] [data-card-column]', 'activity');
    assert.ok(prefs.closest('.dock-extra-cards'));

    await click('#btnSettings');
    await click('[data-settings-group="purchases"]');
    assert.equal(prefs.parentElement, element('#automationSettingsBody'));
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    assert.ok(prefs.closest('.dock-extra-cards'));
    assert.equal(prefs.querySelector('[data-card-column]').value, 'activity');
});

test('a tela diz o que já tem e remonta os blocos que o principal marcou como iguais', async (t) => {
    const { window, waitFor } = await mountHub(t);
    const ask = [];
    const guide = Array.from({ length: 300 }, (_, i) => ({ id: i }));
    const cfg = Array.from({ length: 300 }, (_, i) => ({ k: i }));
    let tick = 0;
    window.pokeHub.getAllSnapshots = async (opts) => {
        ask.push(structuredClone(opts));
        tick += 1;
        const acc = (n) => ({ status: 'paused', trainer: { nick: `Treinador ${n}` }, session: { nick: `Treinador ${n}` }, config: { dailyPassEnabled: false } });
        if (tick === 1) {
            return { 1: { ...acc(1), cfgBig: cfg, gameIntel: { guide, tiny: 1 }, __h: { cfgBig: 'h1', 'gameIntel.guide': 'h2' } }, 2: acc(2), 3: acc(3), 4: acc(4) };
        }
        return { 1: { ...acc(1), cfgBig: { __same: 1 }, gameIntel: { guide: { __same: 1 }, tiny: 2 }, __h: { cfgBig: 'h1', 'gameIntel.guide': 'h2' } }, 2: acc(2), 3: acc(3), 4: acc(4) };
    };
    // Primeiro envio: nada em mãos, então `have` vem sem blocos; depois a tela devolve os hashes recebidos.
    await window.__hubTest.pollSnapshots();
    await window.__hubTest.pollSnapshots();
    await waitFor(() => ask.length >= 2, 'duas rodadas de pedido');
    assert.equal(ask[0].dedupe, true);
    assert.deepEqual(ask[1].have[1], { cfgBig: 'h1', 'gameIntel.guide': 'h2' });
    // Funções de apoio: o que não está guardado não é afirmado, e o marcador vira o bloco anterior.
    const have = window.__hubTest.snapshotsHave({ 1: { cfgBig: [1], __h: { cfgBig: 'a', 'gameIntel.guide': 'b', outro: 'c' }, gameIntel: {} }, 2: { x: 1 } });
    assert.deepEqual(JSON.parse(JSON.stringify(have)), { 1: { cfgBig: 'a' } });
    const merged = window.__hubTest.hydrateSnapshots(
        { 1: { cfgBig: [1, 2], gameIntel: { guide: [9] } } },
        { 1: { cfgBig: { __same: 1 }, gameIntel: { guide: { __same: 1 }, tiny: 3 } }, 2: { status: 'ok' } });
    assert.deepEqual(JSON.parse(JSON.stringify(merged)), { 1: { cfgBig: [1, 2], gameIntel: { guide: [9], tiny: 3 } }, 2: { status: 'ok' } });
});

test('cartões Treinador, Leilão, Sniper e Utilidades leem e gravam a conta escolhida em Editar conta', async (t) => {
    const fixture = savedAccounts();
    for (const n of [1, 2]) {
        const queue = [{ pokemonId: 10 * n, name: `Treino ${n}`, targetLevel: 50 }];
        const rules = [{ id: `regra-${n}`, kind: 'item', itemId: 200 + n, itemName: `Item ${n}`, currency: 'gold', maxPrice: 100, autoBuy: true, enabled: true }];
        Object.assign(fixture[n].config, { trainerQueue: queue, sniperRules: rules });
        fixture[n].xpTrainer = {
            enabled: true, mode: 'step', stepLevels: 50, availablePokemons: [],
            queue: queue.map((q) => ({ ...q, idStr: String(q.pokemonId), level: 10, location: 'equipe' })),
        };
        fixture[n].sniper = { rules, gold: 0, orbs: 0 };
        fixture[n].auction = { lots: [{ id: 900 + n, name: `Lote ${n}`, endsAt: Date.now() + 3_600_000 }] };
        fixture[n].gameIntel = { bikesAndHouses: { equippedBikeId: `bike-${n}` } };
    }
    const { window, element, click, change, waitFor, calls, snapshots } = await mountHub(t, fixture);
    const saves = (key) => calls.filter(({ action, payload }) => action === 'set-config' && key in (payload.config || {}));
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('[data-settings-group="team"]');
    assert.match(element('#trainerQueueList').textContent, /Treino 2/);
    assert.doesNotMatch(element('#trainerQueueList').textContent, /Treino 1/);
    await click('[data-settings-group="economy"]');
    assert.match(element('#sniperRulesList').textContent, /Item 2/);
    assert.doesNotMatch(element('#sniperRulesList').textContent, /Item 1/);
    assert.deepEqual(Array.from(element('#auctionLot').options).map((option) => option.value), ['', '902']);
    assert.match(element('#bikeHouseSummary').textContent, /bike-2/);

    // O ciclo de atualização segue desenhando a conta escolhida, não a ativa.
    await window.__hubTest.pollSnapshots();
    assert.match(element('#sniperRulesList').textContent, /Item 2/);
    assert.deepEqual(Array.from(element('#auctionLot').options).map((option) => option.value), ['', '902']);

    await change('#cSniperEnabled', true);
    await change('#cSniperInterval', '45');
    await click('[data-sn-act="toggle-on"]');
    await click('#auctionMine');
    await click('#btnBikeCraft');
    await click('[data-settings-group="team"]');
    await click('[data-tr-act="del"]');
    await change('#cTrainerEnabled', false);
    await waitFor(() => saves('trainerEnabled').length === 1, 'toggle do Treinador enviado');

    assert.deepEqual(saves('sniperEnabled').map(({ account }) => account), [2]);
    assert.deepEqual(saves('sniperIntervalSec').map(({ account }) => account), [2]);
    assert.deepEqual(saves('trainerEnabled').map(({ account }) => account), [2]);
    assert.deepEqual(saves('trainerQueue').map(({ account, payload }) => [account, payload.config.trainerQueue]), [[2, []]]);
    const rulesSaved = saves('sniperRuleEdit');
    assert.deepEqual(rulesSaved.map(({ account }) => account), [2]);
    assert.deepEqual(rulesSaved[0].payload.config.sniperRuleEdit, { id: 'regra-2', enabled: false });
    assert.deepEqual(calls.filter(({ action }) => ['auction-list', 'bike-craft'].includes(action)).map(({ action, account }) => [action, account]),
        [['auction-list', 2], ['bike-craft', 2]]);
    assert.equal(snapshots[1].config.sniperEnabled, undefined);
    assert.equal(snapshots[1].config.trainerEnabled, undefined);
    assert.equal(snapshots[1].config.trainerQueue.length, 1);

    // Voltar à conta 1 redesenha os cartões com os dados dela.
    await change('#automationSettingsAccount', '1');
    assert.match(element('#sniperRulesList').textContent, /Item 1/);
    assert.deepEqual(Array.from(element('#auctionLot').options).map((option) => option.value), ['', '901']);
    assert.match(element('#bikeHouseSummary').textContent, /bike-1/);
    await click('[data-settings-group="team"]');
    assert.match(element('#trainerQueueList').textContent, /Treino 1/);
});

test('adicionar regra do Sniper grava na conta escolhida e a edição não atravessa contas', async (t) => {
    const fixture = savedAccounts();
    const rule = { id: 'regra-2', kind: 'item', itemId: 202, itemName: 'Item 2', currency: 'gold', maxPrice: 100, autoBuy: false, enabled: true };
    fixture[2].config.sniperRules = [rule];
    fixture[2].sniper = { rules: [rule] };
    fixture[1].sniper = { rules: [] };
    const { element, click, change, waitFor, calls } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('[data-settings-group="economy"]');
    await click('[data-sn-act="edit"]');
    assert.equal(element('#sniperItemInput').value, 'Item 2 (#202)');
    assert.equal(element('#btnSniperAdd').textContent, 'Salvar regra');
    await change('#sniperMaxPrice', '150');
    await click('#btnSniperAdd');
    await waitFor(() => calls.some(({ payload }) => payload?.config?.sniperRuleEdit), 'edição enviada');
    assert.deepEqual(calls.filter(({ payload }) => payload?.config?.sniperRuleEdit).map(({ account, payload }) => [account, payload.config.sniperRuleEdit.maxPrice]), [[2, 150]]);

    await click('[data-sn-act="edit"]');
    assert.equal(element('#btnSniperAdd').textContent, 'Salvar regra');
    await change('#automationSettingsAccount', '3');
    assert.equal(element('#btnSniperAdd').textContent, 'Adicionar');
    assert.equal(element('#sniperItemInput').value, '');
});

test('Sniper: Auto sem quantidade máxima pede confirmação e regra sem resposta pode ser liberada', async (t) => {
    const fixture = savedAccounts();
    const base = { kind: 'item', currency: 'gold', maxPrice: 100, autoBuy: false, enabled: true, boughtQty: 0 };
    const rules = [
        { ...base, id: 'livre', itemId: 201, itemName: 'Item 1', maxQty: 0 },
        { ...base, id: 'limitada', itemId: 202, itemName: 'Item 2', maxQty: 5 },
        { ...base, id: 'presa', itemId: 203, itemName: 'Item 3', maxQty: 5, autoBuy: true },
    ];
    fixture[1].config.sniperRules = rules;
    fixture[1].config.sniperDailyMaxGold = 9000;
    fixture[1].sniper = { rules: rules.map((r) => (r.id === 'presa' ? { ...r, held: true, pendingQty: 2 } : r)), spentToday: { gold: 700, orb: 3 } };
    const { element, click, change, confirmDialog, calls } = await mountHub(t, fixture);
    await click('[data-subtab="automation"]');
    assert.equal(element('#cSniperDailyGold').value, '9000');
    assert.match(element('#sniperSpentToday').textContent, /700 gold e 3 gemas/);

    await click('[data-sn-act="toggle-auto"][data-sn-id="livre"]');
    assert.match(element('#nxConfirmTitle').textContent, /sem limite/);
    await confirmDialog('cancel');
    assert.equal(calls.length, 0);
    await click('[data-sn-act="toggle-auto"][data-sn-id="limitada"]');
    assert.deepEqual(calls.at(-1).payload.config, { sniperRuleEdit: { id: 'limitada', autoBuy: true } });
    await click('[data-sn-act="toggle-auto"][data-sn-id="livre"]');
    await confirmDialog();
    assert.deepEqual(calls.at(-1).payload.config, { sniperRuleEdit: { id: 'livre', autoBuy: true } });

    const before = calls.length;
    await change('#sniperItemInput', '#300');
    await change('#sniperMaxPrice', '50');
    await change('#sniperAutoBuy', true);
    await click('#btnSniperAdd');
    await confirmDialog('cancel');
    assert.equal(calls.length, before);

    assert.match(element('#sniperRulesList').textContent, /2 sem resposta, compra automática pausada/);
    await click('[data-sn-act="release"]');
    await confirmDialog();
    assert.deepEqual(calls.at(-1), { action: 'sniper-rule-release', account: 1, payload: { ruleId: 'presa' } });

    await change('#cSniperNotifyFound', false);
    assert.deepEqual(calls.at(-1).payload.config, { sniperNotifyFound: false });
    await change('#cSniperDailyOrbs', '40');
    assert.deepEqual(calls.at(-1).payload.config, { sniperDailyMaxOrbs: 40 });
});

test('ações destrutivas pedem confirmação: Cancelar e Esc não enviam nada, Confirmar executa', async (t) => {
    const { window, element, click, change, confirmDialog, waitFor, calls } = await mountHub(t);
    assert.equal(element('#btnResetSessionQuick').hidden, false);
    await click('#btnResetSessionQuick');
    const dialog = element('dialog[aria-labelledby="nxConfirmTitle"]');
    assert.ok(dialog.open);
    assert.equal(window.document.activeElement, element('dialog.nx-confirm [data-nx-confirm="cancel"]'), 'foco no botão seguro');
    assert.ok(element('dialog.nx-confirm [data-nx-confirm="ok"]').classList.contains('danger'));
    assert.match(element('#nxConfirmTitle').textContent, /Zerar sessão/);
    await click('dialog.nx-confirm [data-nx-confirm="cancel"]');
    assert.ok(!dialog.open);
    await click('#btnResetSessionQuick');
    dialog.close(); // Esc: o navegador fecha o diálogo sem valor de retorno
    await setImmediate();
    assert.equal(calls.length, 0);
    await click('#btnResetSessionQuick');
    await confirmDialog();
    await waitFor(() => calls.some(({ action }) => action === 'reset-stats'), 'sessão zerada após confirmar');
    assert.equal(window.document.querySelectorAll('dialog[aria-labelledby="nxConfirmTitle"]').length, 1, 'um único diálogo reaproveitado');

    assert.ok(element('#gridActionsMenu').contains(element('#btnGridResetAll')));
    await click('#btnGridResetAll');
    for (const account of [1, 2, 3, 4]) assert.match(element('#nxConfirmMsg').textContent, new RegExp(`Conta ${account} · Treinador ${account}`));
    await confirmDialog('cancel');
    assert.equal(calls.filter(({ action }) => action === 'reset-stats').length, 1);

    await click('#btnSettings');
    await change('#automationSettingsAccount', '3');
    await click('#btnClearWebview');
    await confirmDialog('cancel');
    assert.ok(!calls.some(({ action }) => action === 'clear-webview-data'));
    await click('#btnClearWebview');
    assert.match(element('#nxConfirmTitle').textContent, /Conta 3/);
    await confirmDialog();
    await waitFor(() => calls.some(({ action }) => action === 'clear-webview-data'), 'cache limpo após confirmar');
    assert.deepEqual(calls.filter(({ action }) => action === 'clear-webview-data').map(({ account }) => account), [3]);
});

test('excluir perfil e layout só acontece depois de confirmar', async (t) => {
    const { window, element, click, change, confirmDialog } = await mountHub(t);
    await change('#presetCustomName', 'Meu perfil', 'input');
    await click('#btnSavePreset');
    assert.ok(window.document.querySelector('[data-del-preset="Meu perfil"]'));
    await click('[data-del-preset="Meu perfil"]');
    await confirmDialog('cancel');
    assert.ok(window.document.querySelector('[data-del-preset="Meu perfil"]'), 'cancelar mantém o perfil');
    await click('[data-del-preset="Meu perfil"]');
    assert.match(element('#nxConfirmMsg').textContent, /Meu perfil/);
    await confirmDialog();
    assert.equal(window.document.querySelector('[data-del-preset="Meu perfil"]'), null);

    window.localStorage.setItem('nexo.layouts', JSON.stringify({ Salvo: {} }));
    await click('#btnSettings');
    await click('[data-settings-tab="display"]');
    await change('#layoutSelect', 'Salvo');
    await click('#btnLayoutDelete');
    await confirmDialog('cancel');
    assert.ok('Salvo' in JSON.parse(window.localStorage.getItem('nexo.layouts')));
    await click('#btnLayoutDelete');
    await confirmDialog();
    assert.ok(!('Salvo' in JSON.parse(window.localStorage.getItem('nexo.layouts'))));
});

test('lances automáticos do Leilão só são armados na conta escolhida depois de confirmar', async (t) => {
    const fixture = savedAccounts();
    fixture[2].auction = { lots: [{ id: 902, name: 'Lote 2', endsAt: Date.now() + 3_600_000 }] };
    const { window, element, click, change, confirmDialog, calls } = await mountHub(t, fixture);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    await click('[data-settings-group="economy"]');
    await change('#auctionLot', '902');
    await change('#auctionCap', '120', 'input');
    element('#auctionBidForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await setImmediate();
    assert.match(element('#nxConfirmMsg').textContent, /120 Gemas.*Lote 2.*#902/);
    await confirmDialog('cancel');
    assert.equal(calls.filter(({ action }) => action === 'auction-arm').length, 0);
    element('#auctionBidForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await setImmediate();
    await confirmDialog();
    await setImmediate();
    assert.deepEqual(calls.filter(({ action }) => action === 'auction-arm').map(({ account, payload }) => [account, payload]), [[2, { id: 902, cap: 120 }]]);
});

test('automações do jogo: a lista aparece fora do modo, recolhida, com quem age e a nota', async (t) => {
    const fixture = savedAccounts();
    const item = (id, name, on, owner, note = '') => ({ id, name, vip: true, on, owner, note });
    fixture[1].gameAutomations = {
        enabled: false, open: false, ready: true, vip: true,
        items: [
            item('pokebola', 'Pokebola', true, 'jogo', 'O Nexo ainda joga em shiny e nos que faltam.'),
            item('prey', 'Prey automática', false, 'nexo'),
            item('radar', 'Radar do RMT', true, 'ambos'),
            item('boss', 'Repetir boss', false, 'ninguem'),
            item('torre', 'Torre Eterna', null, null),
        ],
    };
    const { window, element, snapshots } = await mountHub(t, fixture);
    const details = element('#gameAutosDetails');
    const rows = () => [...window.document.querySelectorAll('#gameAutosList li')]
        .map((row) => [row.querySelector('b').textContent, row.querySelector('.game-auto-owner')?.textContent, row.querySelector('.game-auto-note')?.textContent]);
    assert.deepEqual([details.hidden, details.open, element('#gameAutosStatus').hidden], [false, false, true]);
    assert.equal(element('#gameAutosCount').textContent, '2 de 5 ligadas no jogo');
    assert.deepEqual(rows(), [
        ['Ligada', 'Quem age: o jogo', 'O Nexo ainda joga em shiny e nos que faltam.'],
        ['Desligada', 'Quem age: o Nexo', undefined],
        ['Ligada', 'Quem age: os dois', undefined],
        ['Desligada', 'Quem age: ninguém', undefined],
        ['Veja no jogo', undefined, undefined],
    ]);

    // O que a pessoa abriu continua aberto na leitura seguinte
    details.open = true;
    snapshots[1].gameAutomations.items[1].on = true;
    await window.__hubTest.pollSnapshots();
    assert.deepEqual([details.open, rows()[1][0]], [true, 'Ligada']);

    // Com o modo ligado vale a tela de sempre: resumo no texto e lista solta, só com o jogo aberto
    snapshots[1].config.useGameAutomations = true;
    Object.assign(snapshots[1].gameAutomations, { enabled: true, open: true });
    await window.__hubTest.pollSnapshots();
    assert.match(element('#gameAutosStatus').textContent, /^3 de 5 ligadas\. VIP ativo\. Ligue ou desligue na lista\.$/);
    assert.equal(element('#gameAutosNoButton').hidden, false, 'há linha sem botão');
    assert.deepEqual([details.hidden, details.open, details.classList.contains('is-fixed'), rows()[0][1]], [false, true, true, undefined]);
    snapshots[1].gameAutomations.open = false;
    await window.__hubTest.pollSnapshots();
    assert.equal(details.hidden, true);
    assert.match(element('#gameAutosStatus').textContent, /^Abra o jogo desta conta/);
});

test('automações do jogo: sem dados a lista some, e dado antigo sem dono não quebra a tela', async (t) => {
    const fixture = savedAccounts();
    fixture[1].gameAutomations = { enabled: false, open: false, vip: null, items: [{ id: 'pocao', name: 'Poção', vip: false, on: null }] };
    const { window, element, snapshots } = await mountHub(t, fixture);
    assert.equal(element('#gameAutosDetails').hidden, true);
    snapshots[1].gameAutomations.items[0].on = true;
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#gameAutosDetails').hidden, false);
    assert.equal(element('#gameAutosList li').textContent, 'PoçãoLivreLigada');
    assert.equal(window.document.querySelector('#gameAutosList [role="switch"]'), null, 'sem control não há botão');
});

function gameAutosFixture() {
    const fixture = savedAccounts();
    const control = (extra = {}) => ({ pending: false, pendingOn: null, blocked: '', confirm: '', modes: [], mode: '', ...extra });
    const item = (id, name, on, extra) => ({ id, name, vip: id !== 'pocao', on, owner: 'ninguem', note: '', control: extra === null ? null : control(extra) });
    for (const account of [1, 2]) {
        fixture[account].gameAutomations = {
            enabled: false, open: true, ready: true, vip: true,
            items: [
                item('pocao', 'Poção', false),
                item('autoColecao', 'Auto Coleção', false, { confirm: 'colecao' }),
                item('pokebola', 'Pokebola', false, { modes: [{ id: 'captura', name: 'Até capturar' }, { id: 'semParar', name: 'Sem parar' }] }),
                item('autoVenda', 'Auto Venda', false, { confirm: 'venda' }),
                item('torre', 'Torre Eterna', null, { blocked: 'Só dá para mudar durante a subida.' }),
                item('radar', 'Radar do RMT', false, null),
            ],
        };
    }
    return fixture;
}
const gameAutoSwitch = (id) => `[data-game-auto="${id}"] [role="switch"]`;
const gameAutoOf = (snapshots, account, id) => snapshots[account].gameAutomations.items.find((item) => item.id === id);
const gameAutoSent = (calls) => calls.filter(({ action }) => action === 'game-auto-set').map(({ account, payload }) => [account, payload]);

test('automações do jogo: o clique vai uma vez só para a conta em edição e o botão espera o jogo confirmar', async (t) => {
    const { window, element, click, change, snapshots, calls } = await mountHub(t, gameAutosFixture());
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    const potion = gameAutoSwitch('pocao');
    const state = () => [element(potion).getAttribute('aria-checked'), element(potion).getAttribute('aria-disabled'), element('[data-game-auto="pocao"] b').textContent];
    assert.equal(element(potion).getAttribute('aria-label'), 'Poção no jogo');
    assert.deepEqual(state(), ['false', 'false', 'Desligada']);

    element(potion).focus();
    element(potion).click();
    element(potion).click();
    assert.deepEqual(state(), ['false', 'true', 'Aguardando o jogo…'], 'nada de otimismo');
    await setImmediate();
    await click(potion);
    assert.deepEqual(gameAutoSent(calls), [[2, { id: 'pocao', on: true }]]);

    const node = element(potion);
    const potionItem = gameAutoOf(snapshots, 2, 'pocao');
    Object.assign(potionItem.control, { pending: true, pendingOn: true });
    await window.__hubTest.pollSnapshots();
    assert.deepEqual(state(), ['false', 'true', 'Aguardando o jogo…']);
    potionItem.on = true;
    Object.assign(potionItem.control, { pending: false, pendingOn: null });
    await window.__hubTest.pollSnapshots();
    assert.deepEqual(state(), ['true', 'false', 'Ligada']);
    assert.equal(element(potion), node, 'a linha não é refeita');
    assert.equal(window.document.activeElement, node, 'o foco continua no botão');

    // Outra conta: o estado é o dela, e desligar não pede confirmação
    await change('#automationSettingsAccount', '1');
    assert.deepEqual(state(), ['false', 'false', 'Desligada']);
    await change('#automationSettingsAccount', '2');
    await click(potion);
    assert.deepEqual(gameAutoSent(calls).at(-1), [2, { id: 'pocao', on: false }]);
});

test('automações do jogo: falha do jogo volta ao estado real com a nota, e recusa libera o botão na hora', async (t) => {
    const { window, element, click, snapshots, actionReplies, calls } = await mountHub(t, gameAutosFixture());
    const potion = gameAutoSwitch('pocao');
    await click(potion);
    const item = gameAutoOf(snapshots, 1, 'pocao');
    item.control.pending = true;
    await window.__hubTest.pollSnapshots();
    item.control.pending = false;
    item.note = 'O jogo não confirmou a última mudança. O que aparece aqui é o estado real.';
    await window.__hubTest.pollSnapshots();
    assert.equal(element('[data-game-auto="pocao"] b').textContent, 'Desligada');
    assert.equal(element('[data-game-auto="pocao"] .game-auto-note').textContent, item.note);
    assert.equal(element(potion).getAttribute('aria-disabled'), 'false');

    actionReplies.set('game-auto-set:1', () => ({ ok: false, error: 'Conta desconectada.' }));
    await click(potion);
    await setImmediate();
    assert.equal(gameAutoSent(calls).length, 2);
    assert.equal(element(potion).getAttribute('aria-disabled'), 'false');
    assert.match(element('#toastStack').textContent, /Conta desconectada\./);
});

test('automações do jogo: botão travado mostra o motivo e não manda nada; sem control não há botão', async (t) => {
    const { window, element, click, calls } = await mountHub(t, gameAutosFixture());
    const tower = element(gameAutoSwitch('torre'));
    assert.equal(tower.getAttribute('aria-disabled'), 'true');
    assert.equal(element('[data-game-auto="torre"] .game-auto-why').textContent, 'Só dá para mudar durante a subida.');
    assert.ok(tower.getAttribute('aria-describedby').split(' ').some((id) => window.document.getElementById(id)?.textContent === 'Só dá para mudar durante a subida.'));
    await click(gameAutoSwitch('torre'));
    assert.deepEqual(gameAutoSent(calls), []);
    assert.equal(window.document.querySelector(gameAutoSwitch('radar')), null);
});

test('automações do jogo: a Pokebola liga no modo escolhido e troca de modo já ligada', async (t) => {
    const { window, element, change, click, snapshots, calls } = await mountHub(t, gameAutosFixture());
    const mode = '[data-game-auto="pokebola"] select';
    assert.equal(element(mode).value, 'captura');
    await change(mode, 'semParar');
    await window.__hubTest.pollSnapshots();
    assert.deepEqual([element(mode).value, gameAutoSent(calls).length], ['semParar', 0], 'desligada, só guarda a escolha');
    await click(gameAutoSwitch('pokebola'));
    assert.deepEqual(gameAutoSent(calls), [[1, { id: 'pokebola', on: true, mode: 'semParar' }]]);

    const ball = gameAutoOf(snapshots, 1, 'pokebola');
    ball.on = true;
    ball.control.mode = 'semParar';
    await window.__hubTest.pollSnapshots();
    await change(mode, 'captura');
    assert.equal(element(mode).value, 'semParar', 'mostra o modo do jogo até ele confirmar');
    assert.deepEqual(gameAutoSent(calls).at(-1), [1, { id: 'pokebola', on: true, mode: 'captura' }]);
    ball.control.mode = 'captura';
    await window.__hubTest.pollSnapshots();
    assert.equal(element(mode).value, 'captura');
    await click(gameAutoSwitch('pokebola'));
    assert.deepEqual(gameAutoSent(calls).at(-1), [1, { id: 'pokebola', on: false }]);
});

test('automações do jogo: Auto Venda e Auto Coleção só ligam depois de confirmar, na conta do clique', async (t) => {
    const fixture = gameAutosFixture();
    const regra = { shiny: { on: true }, on: false };
    fixture[1].gameIntel = { autoColecaoState: { regra } };
    const { window, element, click, confirmDialog, waitFor, calls, snapshots } = await mountHub(t, fixture);
    const previews = [];
    window.pokeHub.previewAutoCollection = async (account, rule) => {
        previews.push([account, structuredClone(rule)]);
        return { count: 2, examples: [{ name: 'Pikachu', criteria: ['Shiny', 'Potência'] }, { name: 'Mew', criteria: ['Lendário'] }], catalogLoaded: true };
    };

    await click(gameAutoSwitch('autoVenda'));
    await waitFor(() => window.document.querySelector('dialog.nx-confirm[open]'), 'confirmação da venda');
    assert.ok(element('dialog.nx-confirm[open]').classList.contains('danger'));
    assert.match(element('#nxConfirmMsg').textContent, /vendidas ao NPC na hora\. Venda não tem volta\..*Auto Coleção do jogo está desligada/);
    await confirmDialog('cancel');
    await setImmediate();
    assert.deepEqual(gameAutoSent(calls), []);
    assert.equal(element(gameAutoSwitch('autoVenda')).getAttribute('aria-disabled'), 'false');

    // A conta em edição muda com a pergunta aberta: o pedido continua sendo da conta do clique
    await click(gameAutoSwitch('autoVenda'));
    await waitFor(() => window.document.querySelector('dialog.nx-confirm[open]'), 'confirmação da venda');
    assert.equal(element('#nxConfirmTitle').textContent, 'Ligar a Auto Venda na Conta 1?');
    await click('.acc-tab[data-acc="2"]');
    await confirmDialog();
    await setImmediate();
    assert.deepEqual(gameAutoSent(calls), [[1, { id: 'autoVenda', on: true, confirm: true }]]);
    assert.equal(element('[data-game-auto="autoVenda"] b').textContent, 'Desligada', 'a espera é só da conta 1');
    await click('.acc-tab[data-acc="1"]');

    await click(gameAutoSwitch('autoColecao'));
    await waitFor(() => window.document.querySelector('dialog.nx-confirm[open]'), 'confirmação da coleção');
    assert.deepEqual(previews, [[1, regra]]);
    assert.match(element('#nxConfirmMsg').textContent, /trancados na Coleção.*2 Pokémon do Depot passam.*Pikachu \(Shiny \+ Potência\), Mew \(Lendário\)/);
    await confirmDialog();
    await setImmediate();
    assert.deepEqual(gameAutoSent(calls).at(-1), [1, { id: 'autoColecao', on: true, confirm: true }]);

    // Desligar é direto
    gameAutoOf(snapshots, 1, 'autoVenda').on = true;
    await window.__hubTest.pollSnapshots();
    await click(gameAutoSwitch('autoVenda'));
    assert.equal(window.document.querySelector('dialog.nx-confirm[open]'), null);
    assert.deepEqual(gameAutoSent(calls).at(-1), [1, { id: 'autoVenda', on: false }]);
});

test('automações do jogo: Radar, Vender no RMT e tipo desconhecido perguntam antes de ligar, na lista e em várias contas', async (t) => {
    const fixture = gameAutosFixture();
    for (const account of [1, 2]) {
        const { items } = fixture[account].gameAutomations;
        const radar = items.find((item) => item.id === 'radar');
        const like = (id, name, confirm) => ({ ...radar, id, name, control: { pending: false, pendingOn: null, blocked: '', confirm, modes: [], mode: '' } });
        items.splice(items.indexOf(radar), 1, like('radar', 'Radar do RMT', account === 1 ? 'radar' : ''), like('anunciar', 'Vender no RMT', 'anuncio'), like('nova', 'Automação nova', 'constructor'));
    }
    const hub = await mountHub(t, fixture);
    const { window, element, click, confirmDialog, waitFor, calls, snapshots } = hub;
    assert.equal(element('#gameAutosNoButton').hidden, true, 'todas têm botão');
    const open = () => window.document.querySelector('dialog.nx-confirm[open]');
    const ask = async (id) => {
        await click(gameAutoSwitch(id));
        await waitFor(open, `confirmação de ${id}`);
        assert.ok(open().classList.contains('danger'));
        return [element('#nxConfirmTitle').textContent, element('#nxConfirmMsg').textContent, open().querySelector('[data-nx-confirm="ok"]').textContent];
    };
    let [title, text, button] = await ask('radar');
    assert.deepEqual([title, button], ['Ligar o Radar do RMT na Conta 1?', 'Ligar Radar']);
    assert.match(text, /gastar Coins ou Diamantes sem perguntar/);
    await confirmDialog('cancel');
    await setImmediate();
    [title, text, button] = await ask('nova');
    assert.deepEqual([title, button], ['Ligar Automação nova na Conta 1?', 'Ligar Automação nova']);
    assert.match(text, /pede confirmação antes de ligar/);
    await confirmDialog('cancel');
    await setImmediate();
    [title, text, button] = await ask('anunciar');
    assert.deepEqual([title, button], ['Ligar o Vender no RMT na Conta 1?', 'Ligar Vender no RMT']);
    assert.match(text, /anúncios de verdade.*Confira a lista no jogo/);
    assert.deepEqual(gameAutoSent(calls), []);
    await confirmDialog();
    await setImmediate();
    assert.deepEqual(gameAutoSent(calls), [[1, { id: 'anunciar', on: true, confirm: true }]]);

    // O Radar passa a comprar com a pergunta de outra coisa aberta: a resposta não vale para ele
    gameAutoOf(snapshots, 1, 'radar').control.confirm = 'outra';
    await window.__hubTest.pollSnapshots();
    await ask('radar');
    gameAutoOf(snapshots, 1, 'radar').control.confirm = 'radar';
    await window.__hubTest.pollSnapshots();
    await confirmDialog();
    await setImmediate();
    assert.equal(gameAutoSent(calls).length, 1);

    const { submit, pick, mark, applied } = gameApplyKit(hub);
    await click('#btnGameApplyOpen');
    await mark(1);
    await mark(2);
    await pick('radar', 'on');
    await submit();
    await waitFor(open, 'confirmação de várias');
    assert.equal(element('#nxConfirmTitle').textContent, 'Ligar Radar nestas contas?');
    assert.match(element('#nxConfirmMsg').textContent, /^Radar do RMT: Conta 1 \(/);
    assert.doesNotMatch(element('#nxConfirmMsg').textContent, /Conta 2/, 'na conta 2 o Radar não compra');
    await confirmDialog();
    await waitFor(() => applied().length === 2, 'as duas contas');
    const changes = [{ id: 'radar', on: true }];
    assert.deepEqual(applied(), [[1, { changes, confirm: true }], [2, { changes }]]);
});

test('automações do jogo: pausada aparece em destaque, com o motivo, e não conta como ligada', async (t) => {
    const fixture = gameAutosFixture();
    gameAutoOf(fixture, 1, 'pocao').on = true;
    Object.assign(gameAutoOf(fixture, 1, 'pokebola'), { on: true, paused: 'Bolas no fim.' });
    const { element } = await mountHub(t, fixture);
    const row = element('[data-game-auto="pokebola"]');
    assert.ok(row.classList.contains('is-paused'));
    assert.equal(row.querySelector('b').textContent, 'Pausada');
    assert.equal(row.querySelector('.game-auto-paused').textContent, 'Bolas no fim.');
    assert.match(row.querySelector('[role="switch"]').getAttribute('aria-describedby'), /gameAuto-pokebola-paused/);
    assert.equal(element('#gameAutosCount').textContent, '1 de 6 ligadas no jogo, 1 pausada');
});

function gameApplyKit(hub) {
    const { element, change, window } = hub;
    const accountBox = (acc) => `#gameApplyAccounts input[value="${acc}"]`;
    const submit = async () => {
        element('#gameApplyForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
        await setImmediate();
        await setImmediate();
    };
    return {
        submit,
        pick: (id, value) => change(`#gameApply-${id}`, value),
        account: (acc) => element(accountBox(acc)),
        mark: (acc) => hub.click(accountBox(acc)),
        state: (acc) => element(accountBox(acc)).closest('label').querySelector('small').textContent,
        applied: () => hub.calls.filter(({ action }) => action === 'game-auto-apply').map(({ account, payload }) => [account, payload]),
    };
}

test('automações do jogo: aplicar a várias contas manda uma ação por conta, só do que muda, e mostra o andamento', async (t) => {
    const fixture = gameAutosFixture();
    gameAutoOf(fixture, 1, 'pocao').on = true;
    fixture[3] = { ...fixture[3], status: 'disconnected' };
    const hub = await mountHub(t, fixture);
    const { window, element, click, snapshots } = hub;
    const { submit, pick, account, mark, state, applied } = gameApplyKit(hub);
    await click('#btnGameApplyOpen');
    assert.equal(element('#gameApplyDialog').open, true);
    assert.deepEqual([...element('#gameApplyItems').children].map((line) => line.dataset.gameApply), ['pocao', 'autoColecao', 'pokebola', 'autoVenda'], 'sem Boss, Torre e as sem control');
    assert.deepEqual([account(3).disabled, state(3)], [true, 'Conta desconectada']);
    assert.equal(element('#btnGameApplySend').disabled, true);
    await mark(1);
    await mark(2);
    await pick('pocao', 'off');
    const mode = element('[data-game-apply="pokebola"] select:not(.game-apply-action)');
    assert.equal(mode.hidden, true);
    await pick('pokebola', 'on');
    assert.equal(mode.hidden, false);
    mode.value = 'semParar';
    assert.equal(element('#btnGameApplySend').disabled, false);

    await submit();
    await submit();
    const ball = { id: 'pokebola', on: true, mode: 'semParar' };
    assert.deepEqual(applied(), [[1, { changes: [{ id: 'pocao', on: false }, ball] }]], 'a segunda conta espera');
    assert.equal(state(2), 'Na fila');
    assert.equal(state(1), 'Aguardando o jogo…');
    snapshots[1].gameAutomations.apply = { total: 2, done: 1, failed: [], running: true };
    await window.__hubTest.pollSnapshots();
    assert.equal(state(1), 'Aplicando: 1 de 2');
    snapshots[1].gameAutomations.apply = { total: 2, done: 2, failed: ['Pokebola'], running: false };
    await hub.waitFor(() => applied().length === 2, 'segunda conta');
    await window.__hubTest.pollSnapshots();
    assert.equal(state(1), 'O jogo não confirmou: Pokebola');
    assert.deepEqual(applied()[1], [2, { changes: [ball] }], 'o que já está como pedido não vai');
    snapshots[2].gameAutomations.apply = { total: 1, done: 1, failed: [], running: false };
    await window.__hubTest.pollSnapshots();
    assert.equal(state(2), 'Pronto');
});

test('automações do jogo: aplicar pede uma confirmação só, citando as contas, e fechar segura as que estão na fila', async (t) => {
    const hub = await mountHub(t, gameAutosFixture());
    const { window, element, click, confirmDialog, waitFor } = hub;
    const { submit, pick, mark, applied } = gameApplyKit(hub);
    window.pokeHub.previewAutoCollection = async () => ({ count: 3, examples: [], catalogLoaded: true });
    await click('#btnGameApplyOpen');
    await mark(1);
    await mark(2);
    await pick('autoVenda', 'on');
    const open = () => window.document.querySelector('dialog.nx-confirm[open]');
    await submit();
    await waitFor(open, 'confirmação');
    assert.ok(open().classList.contains('danger'));
    assert.match(element('#nxConfirmMsg').textContent, /Auto Venda: Conta 1 \(.+\), Conta 2 \(.*Venda não tem volta\..*Sem Auto Coleção no jogo/);
    await confirmDialog('cancel');
    await setImmediate();
    assert.deepEqual(applied(), []);

    await pick('autoColecao', 'on');
    await submit();
    await waitFor(open, 'confirmação');
    assert.equal(element('#nxConfirmTitle').textContent, 'Ligar estas automações nas contas marcadas?');
    assert.match(element('#nxConfirmMsg').textContent, /Auto Coleção: Conta 1 \(.+trancados na Coleção\.Conta 1, Pokémon do Depot que passam na regra agora: 3Conta 2/);
    assert.doesNotMatch(element('#nxConfirmMsg').textContent, /Sem Auto Coleção/);
    await confirmDialog();
    await waitFor(() => applied().length, 'primeira conta');
    assert.deepEqual(applied(), [[1, { changes: [{ id: 'autoColecao', on: true }, { id: 'autoVenda', on: true }], confirm: true }]], 'a Coleção vem antes da venda');
    await click('#btnGameApplyClose');
    await setTimeout(1700);
    assert.equal(applied().length, 1);
});

test('automações do jogo: motivos de pausa e avisos de VIP têm inglês', async (t) => {
    const { nexoI18n } = (await mountHub(t)).window;
    nexoI18n.setLang('en');
    // Todo motivo do arquivo entra aqui, também os que forem criados depois.
    const source = readFileSync(new URL('../src/headless/game-automation-alerts.mjs', import.meta.url), 'utf8');
    const values = { hora: '21:00', n: '2', custo: '2.500.000', nome: 'Pikachu' };
    const fill = (text) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
    const reasons = [...source.matchAll(/(?:\b(text|short): |const (?:COLLECTION_FULL|NEEDS_COINS) = )'([^']+)'/g)];
    assert.ok(reasons.length > 45, String(reasons.length));
    const portuguese = /[ãõçáéíóúâêôà]|\b(parou|porque|para|você|foi|com|sem|que|volta|limite|conta|espera|jogo)\b/i;
    for (const [, field, raw] of reasons) {
        const text = fill(raw);
        const english = nexoI18n.t(text);
        assert.notEqual(english, text);
        assert.doesNotMatch(english.replaceAll('Pokémon', ''), portuguese, text);
        if (field === 'text') assert.equal(nexoI18n.t(`Repor itens: ${text}`), `Restock items: ${english}`);
    }
    const expected = {
        'Voltar à hunt: voltou a funcionar.': 'Return to hunt: is working again.',
        'Prey automática: parou porque faltam Coins. A próxima roletada da cartela 2 custa 2.500.000.': 'Automatic Prey: stopped because there are not enough Coins. The next roll on card 2 costs 2.500.000.',
        'EXP Share: a Coleção está cheia, e um Pokémon perdeu a vez de receber o EXP Share.': 'EXP Share: the Collection is full, and a Pokémon missed its turn to receive the EXP Share.',
        'limite do dia, volta às 18:00': 'daily limit, back at 18:00',
        'perto da virada, volta às 18:00': 'close to the daily reset, back at 18:00',
        'evita o tipo do dia, volta às 18:00': 'avoiding the type of the day, back at 18:00',
        'VIP perto de acabar': 'VIP about to end',
        'VIP acabou': 'VIP ended',
        'O VIP acaba em 15/11 às 18:00. Vai parar: Pokebola.': 'VIP ends on 15/11 at 18:00. This will stop: Poké Ball.',
        'O VIP acabou em 15/11 às 18:00. Pararam: EXP Share, Auto Venda e Fila PvP.': 'VIP ended on 15/11 at 18:00. These stopped: EXP Share, Auto Sell and PvP queue.',
        'O VIP acaba em 15/11 às 18:00. Vão parar: Pokebola, Repor itens, EXP Share, Chocadeira, Auto Venda e mais 4.': 'VIP ends on 15/11 at 18:00. These will stop: Poké Ball, Restock items, EXP Share, Hatchery, Auto Sell and 4 more.',
    };
    assert.deepEqual(Object.fromEntries(Object.keys(expected).map((text) => [text, nexoI18n.t(text)])), expected);
    nexoI18n.setLang('pt-BR');
});

test('automações do jogo: textos novos têm inglês', async (t) => {
    const { window } = await mountHub(t);
    const { nexoI18n } = window;
    nexoI18n.setLang('en');
    const expected = {
        'Poção no jogo': 'Potion in the game',
        'Revive no jogo': 'Revive in the game',
        'Aguardando o jogo…': 'Waiting for the game…',
        'Precisa de VIP ativo.': 'Needs an active VIP.',
        'Só dá para mudar durante a subida.': 'Can only be changed during the climb.',
        'Escolha o boss no cartão de Bosses.': 'Choose the boss in the Bosses card.',
        'Marque as regras no cartão da Auto Coleção.': 'Set the rules in the Auto Collection card.',
        'O jogo não confirmou a última mudança. O que aparece aqui é o estado real.': 'The game did not confirm the last change. What you see here is the real state.',
        'Melhor hunt no jogo': 'Best hunt in the game',
        '4 de 19 ligadas no jogo, 1 pausada': '4 of 19 on in the game, 1 paused',
        '3 de 19 ligadas, 2 pausadas. VIP ativo. Ligue ou desligue na lista.': '3 of 19 on, 2 paused. VIP active. Turn them on or off in the list.',
        'Aplicando: 1 de 3': 'Applying: 1 of 3',
        'O jogo não confirmou: Poção, Fila PvP': 'The game did not confirm: Potion, PvP queue',
        'Auto Venda: Conta 1 (Ana), Conta 2 (Bia)': 'Auto Sell: Account 1 (Ana), Account 2 (Bia)',
        'Conta 1, Pokémon do Depot que passam na regra agora: 3': 'Account 1, Pokémon in the Depot that match the rule right now: 3',
        'Conta 2: não foi possível calcular a prévia agora': 'Account 2: could not calculate the preview right now',
        'Aplicar a várias contas': 'Apply to several accounts',
        'Não mexer': 'Leave as is',
        'Ligar': 'On',
        'Automação do jogo ligada: Poção.': 'Game automation turned on: Potion.',
        'Automação do jogo desligada: Revive.': 'Game automation turned off: Revive.',
        'O jogo não confirmou a mudança em Fila PvP. Nada foi repetido.': 'The game did not confirm the change to PvP queue. Nothing was repeated.',
        'O jogo recusou a mudança em Repetir boss.': 'The game refused the change to Repeat boss.',
        'Marque o que buscar no cartão da Prey.': 'Select what to look for in the Prey card.',
        'Marque os itens no cartão de Repor itens.': 'Select the items in the Restock items card.',
        'Escolha o ovo no cartão da Chocadeira.': 'Choose the egg in the Hatchery card.',
        'Monte a fila no cartão da EXP Share.': 'Set up the queue in the EXP Share card.',
        'Monte a fila no cartão da XP da Casa.': 'Set up the queue in the House XP card.',
        'Abra o cartão do Rodízio no jogo uma vez.': 'Open the Rotation card in the game once.',
        'Marque uma busca no cartão do Radar.': 'Select a search in the Radar card.',
        'Escolha os itens no cartão de Vender no RMT.': 'Choose the items in the Sell on RMT card.',
        'As que não têm botão se mudam na tela do jogo.': 'The ones without a button are changed on the game screen.',
        'Automação do jogo não mudada (Radar do RMT): marque uma busca no cartão do Radar.': 'Game automation not changed (RMT radar): select a search in the Radar card.',
        'Automação do jogo não mudada (Poção): faltou a sua confirmação.': 'Game automation not changed (Potion): your confirmation was missing.',
        'O jogo não tem mais a ação "Vender no RMT". O Nexo não enviou o comando.': 'The game no longer has the action "Sell on RMT". Nexo did not send the command.',
        'O jogo mudou a ação "Vender no RMT". O Nexo continua enviando, mas ela pode falhar até sair uma atualização.': 'The game changed the action "Sell on RMT". Nexo keeps sending it, but it may fail until an update is released.',
        'Esta conta usa as automações do jogo. O Nexo só manda o que você clicar na lista de automações do jogo.': 'This account uses the game\'s automations. Nexo only sends what you click in the game automations list.',
        'Ligar o Vender no RMT na Conta 3?': 'Turn on Sell on RMT on Account 3?',
        'Ligar Vender no RMT': 'Turn on Sell on RMT',
        'Ligar Auto Venda nestas contas?': 'Turn on Auto Sell on these accounts?',
        'Ligar estas automações nas contas marcadas?': 'Turn on these automations on the selected accounts?',
        'Ligar a Auto Venda na Conta 2?': 'Turn on Auto Sell on Account 2?',
        'Prévia: 1 Pokémon do Depot passa na regra agora.': 'Preview: 1 Pokémon in the Depot matches the rule right now.',
        'Exemplos: Pikachu (Shiny + Potência), Mew (Lendário).': 'Examples: Pikachu (Shiny + Potency), Mew (Legendary).',
        '3 de 19 ligadas. VIP ativo. Ligue ou desligue na lista.': '3 of 19 on. VIP active. Turn them on or off in the list.',
    };
    const actual = Object.fromEntries(Object.keys(expected).map((text) => [text, nexoI18n.t(text)]));
    for (const selector of ['#gameAutosHint', '#cUseGameAutomations + .toggle-copy .toggle-sub']) {
        const text = html.match(selector === '#gameAutosHint' ? /id="gameAutosHint">([^<]+)</ : /id="cUseGameAutomations".*?toggle-sub">([^<]+)</)[1];
        assert.notEqual(nexoI18n.t(text), text, selector);
    }
    nexoI18n.setLang('pt-BR');
    assert.deepEqual(actual, expected);
});

test('cura do jogo: Poção, Revive e Voltar à hunt salvam na conta em edição e dependem da chave geral', async (t) => {
    const fixture = savedAccounts();
    for (const account of [1, 2]) fixture[account].config.ensureNativeAutoHeal = true;
    fixture[2].config.keepAutoRevive = false;
    const { element, click, change, waitFor, snapshots, calls } = await mountHub(t, fixture);
    const boxes = () => ['#cKeepAutoPotion', '#cKeepAutoRevive', '#cKeepAutoReturn'].map((id) => element(id));
    assert.deepEqual(boxes().map((box) => [box.checked, box.disabled]), [[true, false], [true, false], [true, false]]);
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    assert.deepEqual(boxes().map((box) => box.checked), [true, false, true]);
    await change('#cKeepAutoReturn', false);
    await waitFor(() => snapshots[2].config.keepAutoReturn === false, 'Voltar à hunt salvo na conta 2');
    assert.deepEqual(calls.filter(({ action }) => action === 'set-config').map(({ account, payload }) => [account, payload.config]), [[2, { keepAutoReturn: false }]]);
    assert.equal(snapshots[1].config.keepAutoReturn, undefined);
    await change('#cNativeHeal', false);
    assert.deepEqual(boxes().map((box) => box.disabled), [true, true, true]);
    await waitFor(() => snapshots[2].config.ensureNativeAutoHeal === false, 'chave geral salva');
});

test('cura do jogo: o que a pessoa desligou aparece e Deixar com o Nexo devolve só aquele item', async (t) => {
    const fixture = savedAccounts();
    const heal = (...off) => ({
        items: [['pocao', 'Poção'], ['revive', 'Revive'], ['voltarHunt', 'Voltar à hunt'], ['ordemPocoes', 'Ordem das poções']]
            .map(([id, name]) => ({ id, name, off: off.includes(id) })),
    });
    for (const account of [1, 2]) fixture[account].config.ensureNativeAutoHeal = true;
    fixture[1].nativeHeal = heal('pocao', 'ordemPocoes');
    fixture[2].nativeHeal = heal('revive', 'voltarHunt');
    const { window, element, click, change, snapshots, calls } = await mountHub(t, fixture);
    const lines = () => [...window.document.querySelectorAll('#nativeHealOff li > span')].map((el) => el.textContent);
    assert.deepEqual(lines(), ['Você desligou a Poção no jogo. O Nexo não religa.', 'Você mudou a ordem das poções no jogo. O Nexo não mexe nela.']);
    await click('[data-native-heal-resume="ordemPocoes"]');
    await click('#btnSettings');
    await change('#automationSettingsAccount', '2');
    assert.deepEqual(lines(), ['Você desligou o Revive no jogo. O Nexo não religa.', 'Você desligou o Voltar à hunt no jogo. O Nexo não religa.']);
    await click('[data-native-heal-resume="voltarHunt"]');
    assert.deepEqual(calls.filter(({ action }) => action === 'native-heal-resume').map(({ account, payload }) => [account, payload]), [[1, { id: 'ordemPocoes' }], [2, { id: 'voltarHunt' }]]);

    // Desmarcado aqui, o item não é mais do Nexo; com tudo resolvido, a lista some
    snapshots[2].config.keepAutoRevive = false;
    snapshots[2].nativeHeal = heal('revive');
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#nativeHealOff').hidden, true);
});

test('acessibilidade: som da aba é botão irmão da aba e dicas não ficam dentro de label', async (t) => {
    const { window, element } = await mountHub(t);
    const doc = window.document;
    for (const acc of [1, 2, 3, 4]) {
        const audio = element(`#tabAudio-${acc}`);
        const tab = element(`.acc-tab[data-acc="${acc}"]`);
        assert.equal(audio.tagName, 'BUTTON');
        assert.equal(audio.type, 'button');
        assert.ok(audio.getAttribute('aria-label'));
        assert.equal(tab.closest('.acc-tab-wrap'), audio.closest('.acc-tab-wrap'));
        assert.ok(!tab.contains(audio), 'som não pode ficar dentro do botão da aba');
    }
    const tips = [...doc.querySelectorAll('button.tip')];
    assert.ok(tips.length > 0);
    assert.ok(tips.every((tip) => !tip.closest('label')), 'dica fora de label');
});

test('cartões ocultam, recolhem, alternam resumo e registro preserva cores distintas por conta', async (t) => {
    const accounts = savedAccounts();
    const now = Date.now();
    accounts[1].logs = [{ id: 1, ts: now - 10, kind: 'catch', text: 'Capturado: Pikachu' }];
    accounts[2].logs = [{ id: 2, ts: now - 5, kind: 'catch', text: 'Capturado: Snover' }];
    accounts[1].stats = { kills: 5, captures: 0 };
    const { window, element, click, change } = await mountHub(t, accounts);
    const doc = window.document;

    // Registro em 4 contas mantém data-acc-color distinto via accountIdentity mesmo com destaque igual
    await click('[data-subtab="activity"]');
    await click('#logViewMain .log-scope');
    await click('#btnSettings');
    await click('[data-settings-tab="appearance"]');
    await change('#accentSwatches', 'esmeralda');
    await click('#btnAccentAll');
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    const row1 = doc.querySelector('#logViewMain .log-row[data-acc="1"]');
    const row2 = doc.querySelector('#logViewMain .log-row[data-acc="2"]');
    assert.ok(row1 && row2);
    assert.notEqual(row1.dataset.accColor, row2.dataset.accColor);

    // Card activityLog tem ferramentas (resumir, recolher, fechar e restaurar)
    const actCard = element('[data-card="activityLog"]');
    await click('[data-card="activityLog"] [data-card-act="dense"]');
    assert.ok(actCard.classList.contains('is-resumo'));
    await click('[data-card="activityLog"] [data-card-act="collapse"]');
    assert.ok(actCard.classList.contains('is-collapsed'));
    await click('[data-card="activityLog"] [data-card-act="hide"]');
    assert.ok(actCard.classList.contains('card-off'));
    await click('#tab-activity [data-card-show="activityLog"]');
    assert.ok(!actCard.classList.contains('card-off'));

    // Grade: o modo completo também mostra o gráfico de abates.
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');
    const compactSparks = doc.querySelectorAll('#wv-summary-1 .compact-metrics .spark');
    assert.equal(compactSparks.length, 3);
    await click('#btnGridSummaryDensity');
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tools'), null);
    assert.equal(doc.querySelector('#wv-summary-1 .sum-closed'), null);
    assert.equal(doc.querySelectorAll('#wv-summary-1 .sum-tile .spark').length, 4);
    assert.ok(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="kills"] .spark'));
    assert.ok(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="drops"]'));
    assert.ok(doc.querySelector('#wv-summary-1 .wv-sum-poke .wv-sum-uptime [data-sum-uptime]'));
    assert.equal(doc.querySelector('#wv-summary-1 .monitor-summary > .wv-sum-buffs'), null);
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="uptime"]'), null);
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="shiny"]'), null);
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="time"]'), null);
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="stock"]'), null);
    const capTile = element('#wv-summary-1 .sum-tile[data-sum-tile="catch"]');
    assert.ok(capTile.querySelector('.sum-split-compact'));
    assert.equal(capTile.querySelectorAll('.sum-bar').length, 1);
    assert.equal((capTile.textContent.match(/sem capturas ainda/gi) || []).length, 1);
    const killsTileText = element('#wv-summary-1 .sum-tile[data-sum-tile="kills"]').textContent;
    assert.equal(killsTileText.includes('captura'), false);
    const allTileText = element('#wv-summary-1 .sum-tiles').textContent;
    assert.equal(/\bab\/cap\b|Trein\.|Cap\/abate/.test(allTileText), false);

    await click('#wv-summary-1 .sum-x[data-sum-id="xp"]');
    assert.equal(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="xp"]'), null);
    await click('#monitorDisplay summary');
    assert.equal(element('#monitorTilesOptions [data-sum-tile-toggle="xp"]').checked, false);
    await change('#monitorTilesOptions [data-sum-tile-toggle="xp"]', true);
    assert.ok(doc.querySelector('#wv-summary-1 .sum-tile[data-sum-tile="xp"]'));
    await click('#monitorTilesOptions [data-sum-act="edit"]');
    assert.equal(element('#monitorDisplay').open, false);
    assert.ok(doc.querySelector('#wv-summary-1 .sum-edit-bar'));
    await click('#wv-summary-1 .sum-edit-bar [data-sum-act="edit"]');
    assert.equal(doc.querySelector('#wv-summary-1 .sum-edit-bar'), null);

    // Resumo das contas mostra os 3 gráficos (XP/h, Lucro/h, Capturas)
    await click('[data-view="panels-grid"]');
    assert.equal(doc.querySelectorAll('.pcard[data-acc="1"] .pcard-stats dd [data-pcard-spark] .spark').length, 3);
    assert.equal(element('.pcard[data-acc="1"] .pcard-drops').hidden, true);

    // RESUMO_CARDS inclui hunt/sniper e exclui link; clicar em <h3> dentro de Configurações não recolhe o cartão
    assert.ok(doc.querySelector('.card[data-card="hunt"] [data-card-act="dense"]'));
    assert.ok(doc.querySelector('.card[data-card="sniper"] [data-card-act="dense"]'));
    assert.equal(doc.querySelector('.card[data-card="link"] [data-card-act="dense"]'), null);
    // Filtro de categoria na aba Automação não pode ocultar #soundCard em Configurações -> Notificações
    await click('[data-auto-cat="farm"]');
    assert.equal(element('#soundCard').classList.contains('auto-cat-hidden'), true);
    await click('#btnSettings');
    await click('[data-settings-tab="notifications"]');
    const mountedSound = element('#automationSettingsBody #soundCard');
    assert.equal(mountedSound.classList.contains('auto-cat-hidden'), false);
    assert.equal(mountedSound.hidden, false);
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    assert.equal(element('#soundCard').classList.contains('auto-cat-hidden'), true);
    await click('[data-auto-cat="all"]');

    await click('#btnSettings');
    await click('#automationSettingsBody .card[data-card="hunt"] h3');
    assert.equal(element('#automationSettingsBody .card[data-card="hunt"]').classList.contains('is-collapsed'), false);
    await click('#automationSettings button[aria-label="Fechar configurações"]');

    // Ordem fica dentro de Exibir e seletor de fonte funciona independente de efeitos
    assert.ok(element('#monitorDisplay').contains(element('#accSortSelect')));
    await click('#btnSettings');
    await click('[data-settings-tab="appearance"]');
    await change('#fontMode', 'clean');
    assert.equal(doc.documentElement.dataset.font, 'clean');
    assert.equal(window.localStorage.getItem('nexo.font'), 'clean');
    assert.notEqual(doc.documentElement.dataset.fx, 'off');
    await change('#fontMode', 'pixel');
    assert.equal(doc.documentElement.dataset.font, undefined);

    // accountIdentity preserva a cor explícita de uma conta posterior quando anteriores colidem
    await change('#automationSettingsAccount', '1');
    await change('#accentSwatches', 'esmeralda');
    await change('#automationSettingsAccount', '2');
    await change('#accentSwatches', 'esmeralda');
    await change('#automationSettingsAccount', '3');
    await change('#accentSwatches', 'azul');
    await change('#automationSettingsAccount', '4');
    await change('#accentSwatches', 'violeta');
    assert.equal(window.nexoIcons.accountIdentity(1), 'esmeralda');
    assert.notEqual(window.nexoIcons.accountIdentity(2), 'esmeralda');
    assert.notEqual(window.nexoIcons.accountIdentity(2), 'azul');
    assert.equal(window.nexoIcons.accountIdentity(3), 'azul');
    assert.equal(window.nexoIcons.accountIdentity(4), 'violeta');
});

test('toasts de captura e drop respeitam configuração por conta sem duplicar Coleção', async (t) => {
    const accounts = savedAccounts();
    accounts[1].config.dropNotifyCommon = true;
    accounts[2].config.dropNotifyCommon = true;
    const { window, element, click, change, calls, snapshots } = await mountHub(t, accounts);

    await click('#btnSettings');
    await click('[data-settings-tab="notifications"]');
    await change('#automationSettingsAccount', '1');
    assert.equal(element('#cNotifyCatchToast').checked, false);
    assert.equal(element('#cNotifyDropToast').checked, true);
    await change('#cNotifyCatchToast', true);
    assert.deepEqual(calls.at(-1), { action: 'set-config', account: 1, payload: { config: { notifyCatchToast: true } } });

    await change('#automationSettingsAccount', '2');
    await change('#cNotifyDropToast', false);
    assert.deepEqual(calls.at(-1), { action: 'set-config', account: 2, payload: { config: { notifyDropToast: false } } });
    await click('#automationSettings button[aria-label="Fechar configurações"]');

    const now = Date.now();
    snapshots[1].recentCatches = [
        { id: 1, ts: now, pokemonId: 'p1', speciesId: 1, spriteDex: 1, name: 'Bulbasaur', level: 12, hunt: 'Viridian', saleGold: 265794, rollParts: ['IV 20/31'], collection: false },
        { id: 2, ts: now + 1, pokemonId: 'p2', speciesId: 7, spriteDex: 7, name: 'Squirtle', level: 15, hunt: 'Cerulean', saleGold: 0, rollParts: [], collection: true },
    ];
    snapshots[1].collectionCatches = [
        { ts: now + 1, pokemonId: 'p2', speciesId: 7, spriteDex: 7, name: 'Squirtle', level: 15, shiny: false, hunt: 'Cerulean', rollParts: [] },
    ];
    snapshots[1].drops = {
        recent: [
            { id: 10, ts: now, name: 'Fire Stone', qty: 1, category: 'other', rare: false },
            { id: 11, ts: now + 1, name: 'Ovo Shiny', qty: 1, category: 'unova', rare: true },
        ],
    };
    snapshots[2].recentCatches = [
        { id: 1, ts: now, pokemonId: 'p3', speciesId: 4, spriteDex: 4, name: 'Charmander', level: 10, hunt: 'Pewter', saleGold: 0, rollParts: [], collection: false },
    ];
    snapshots[2].drops = {
        recent: [{ id: 12, ts: now, name: 'Outland Box', qty: 1, category: 'outland', rare: true }],
    };

    await window.__hubTest.pollSnapshots();
    const toasts = [...window.document.querySelectorAll('#toastStack .toast-item')];
    const catchToasts = toasts.filter((el) => el.classList.contains('catch'));
    assert.equal(catchToasts.length, 1);
    assert.equal(catchToasts[0].querySelector('.toast-cat-pill')?.textContent, 'CAPTURA');
    assert.equal(catchToasts[0].querySelectorAll('.sparkle').length, 0);
    assert.equal(catchToasts[0].querySelector('.toast-card-art img')?.dataset.spriteShiny, '0');
    assert.match(catchToasts[0].querySelector('.toast-sale')?.textContent, /Vendido por 265\.794 gold/);
    assert.match(catchToasts[0].textContent, /Bulbasaur/);
    assert.match(catchToasts[0].textContent, /C1 · Treinador 1/);
    assert.equal(toasts.some((el) => el.textContent.includes('Charmander')), false);
    assert.equal(toasts.some((el) => el.textContent.includes('Outland Box')), false);
    assert.equal(toasts.filter((el) => el.textContent.includes('Squirtle') && el.classList.contains('catch')).length, 0);
    assert.ok(toasts.some((el) => el.textContent.includes('Fire Stone') && el.querySelector('.toast-cat-pill')?.textContent === 'DROP'));
    assert.ok(toasts.some((el) => el.textContent.includes('Ovo Shiny') && el.querySelector('.toast-cat-pill')?.textContent === 'DROP RARO'));

    const serverSrc = readFileSync(new URL('../src/headless/gui-server.mjs', import.meta.url), 'utf8');
    assert.match(serverSrc, /'notifyCatchToast'/);
    assert.match(serverSrc, /'notifyDropToast'/);
    assert.match(serverSrc, /recentCatches:\s*recentCatches\.slice\(0, 20\)/);
    const stylesSrc = readFileSync(new URL('../src/electron/styles.css', import.meta.url), 'utf8');
    assert.match(stylesSrc, /\.toast-item\.catch\b/);
    assert.match(stylesSrc, /\.slot-toast\.catch\b/);
    assert.match(stylesSrc, /\.toast-item:not\(\.shiny\)\s+\.toast-card-art\b/);
});

test('aba de Eventos recentes permite regular altura por arraste e restaura com duplo clique', async (t) => {
    const { window, element, click } = await mountHub(t);
    const doc = window.document;
    await click('#btnToggleEmbedded');
    await click('[data-view="grid"]');

    const resizer = element('#wv-summary-1 .monitor-events-resizer[data-events-resize="1"]');
    const frame = element('#wv-summary-1 .monitor-summary-frame');
    const evBox = element('#wv-summary-1 .monitor-events');
    frame.getBoundingClientRect = () => ({ width: 280, height: 400, top: 0, bottom: 400, left: 0, right: 280 });
    evBox.getBoundingClientRect = () => ({ width: 280, height: 100, top: 300, bottom: 400, left: 0, right: 280 });

    const firePointer = (target, type, clientY) => {
        const ev = new window.Event(type, { bubbles: true, cancelable: true });
        ev.clientY = clientY;
        target.dispatchEvent(ev);
    };
    firePointer(resizer, 'pointerdown', 300);
    firePointer(doc, 'pointermove', 220);
    firePointer(doc, 'pointerup', 220);
    assert.equal(doc.documentElement.dataset.eventsH, '1');
    assert.equal(doc.documentElement.style.getPropertyValue('--monitor-events-h'), '180px');
    assert.equal(JSON.parse(window.localStorage.getItem('nexo.monitorEventsH')), 180);

    resizer.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    assert.equal(doc.documentElement.dataset.eventsH, undefined);
    assert.equal(doc.documentElement.style.getPropertyValue('--monitor-events-h'), '');
    assert.equal(JSON.parse(window.localStorage.getItem('nexo.monitorEventsH')), 0);
});

test('Painel da conta limpa largura inline do split (paneW) para nao esmagar colunas e restaura ao voltar para Painel + Jogo', async (t) => {
    const { window, element, click } = await mountHub(t);
    const pane = element('.control-pane');
    const grip = element('.control-pane > .pane-resizer');
    pane.getBoundingClientRect = () => ({ width: 470, height: 800, top: 0, bottom: 800, left: 0, right: 470 });
    grip.setPointerCapture = () => {};

    const firePointer = (target, type, clientX) => {
        const ev = new window.Event(type, { bubbles: true, cancelable: true });
        ev.clientX = clientX;
        ev.pointerId = 1;
        target.dispatchEvent(ev);
    };
    firePointer(grip, 'pointerdown', 470);
    firePointer(grip, 'pointermove', 560);
    pane.getBoundingClientRect = () => ({ width: 560, height: 800, top: 0, bottom: 800, left: 0, right: 560 });
    firePointer(grip, 'pointerup', 560);
    assert.equal(pane.style.width, '560px', 'em Painel + Jogo aplica paneW apos arrastar divisoria');

    await click('[data-view="panel-only"]');
    assert.equal(pane.classList.contains('docked'), true);
    assert.equal(pane.style.width, '', 'em Painel da conta limpa width inline para ocupar a tela toda');
    assert.equal(pane.style.maxWidth, '');
    assert.equal(pane.style.minWidth, '');

    await click('[data-view="split"]');
    assert.equal(pane.classList.contains('docked'), false);
    assert.equal(pane.style.width, '560px', 'ao voltar para Painel + Jogo restaura paneW');
});

test('Desempenho elimina duplicações de bolas/capturas/abates e só mostra bolas quando não arremessa em todo abate', async (t) => {
    const fixture = savedAccounts();
    fixture[1].config = { ...fixture[1].config, caidosEnabled: true };
    fixture[1].stats = {
        ...fixture[1].stats,
        uptimeSec: 395,
        kills: 52,
        killsPerMin: 7.89,
        avgKillSec: 7.44,
        captures: 2,
        capturePerKillPct: 3.8,
        ballsThrown: 52,
        ballsPerCapture: 26,
        xpGained: 82_000_000,
        xpPerHour: 746_600_000,
        xpTrainerPerHour: 746_600_000,
        heals: 6,
        revivesUsed: 0,
        playerDeaths: 0,
        potionsPerHour: 54.7,
    };
    fixture[2].config = { ...fixture[2].config, caidosEnabled: false };
    fixture[2].stats = {
        ...fixture[2].stats,
        uptimeSec: 400,
        kills: 60,
        captures: 0,
        ballsThrown: 0,
        xpPerHour: 500_000_000,
        xpTrainerPerHour: 900_000_000,
    };
    const { window, element, click, waitFor } = await mountHub(t, fixture);

    // 1) #effGrid tem apenas 3 chips (sem Bolas / captura) e Tempo ativo não repete capturas/abates
    assert.equal(window.document.querySelectorAll('#effGrid .eff-chip').length, 3);
    assert.equal(window.document.querySelector('#eBallCap'), null);
    assert.doesNotMatch(element('#eUptimeSub').textContent, /capturas|abates/i);
    assert.match(element('#eUptimeSub').textContent, /^desde \d{2}:\d{2}$/);

    // 2) Com ballsThrown === kills: sem "52 bolas", e XP de treinador aparece sempre que > 0 (mesmo igual ao do Pokémon)
    const catchHero1 = element('#heroKpis .hero.catch');
    assert.doesNotMatch(catchHero1.textContent, /bolas/i);
    assert.ok(element('#heroKpis .hero.xp .hero-sub'), 'XP treinador aparece no Hero XP/h mesmo quando igual ao XP do Pokémon');

    // 3) Na Conta 2 (caidosEnabled: false e XP treinador diferente): mostra "sem arremessar" e mostra XP treinador
    await click('.acc-tab[data-acc="2"]');
    await waitFor(() => /sem arremessar/i.test(element('#heroKpis .hero.catch').textContent), 'Hero Capturas avisa sem arremessar');
    assert.match(element('#eUptimeSub').textContent, /sem arremessar bolas/i);
    assert.ok(element('#heroKpis .hero.xp .hero-sub'), 'XP treinador diferente aparece no Hero XP/h');
});

test('Visão geral pareia Pokémon ativo + Desempenho, aba Hunt filtra Automação e espessura da fonte alterna', async (t) => {
    const { window, element, click, change } = await mountHub(t);
    const ovCards = Array.from(window.document.querySelectorAll('#tab-overview > .card[data-card]'), (c) => c.dataset.card);
    assert.equal(ovCards[0], 'poke');
    assert.equal(ovCards[1], 'perf');
    assert.equal(window.document.querySelector('#tab-overview #huntSelect'), null);
    assert.ok(window.document.querySelector('#tab-automation #huntControlCard #huntSelect'));

    await click('[data-subtab="automation"]');
    await click('#autoCatTabs [data-auto-cat="hunt"]');
    assert.equal(element('#huntControlCard').classList.contains('auto-cat-hidden'), false);
    assert.equal(element('#tab-automation [data-card="hunt"]').classList.contains('auto-cat-hidden'), false);
    assert.equal(element('#tab-automation [data-card="sniper"]').classList.contains('auto-cat-hidden'), true);

    await click('#btnSettings');
    await click('[data-settings-tab="appearance"]');
    await change('#fontWeight', 'bold');
    assert.equal(window.document.documentElement.dataset.fontWeight, 'bold');
    await change('#fontWeight', 'regular');
    assert.equal(window.document.documentElement.dataset.fontWeight, undefined);
});

test('Pokédex por Evolução exibe pendente/★/Shiny Stone e rastreador de Shiny de amigo notifica', async (t) => {
    const fixture = savedAccounts();
    fixture[1].gameIntel = {
        ...fixture[1].gameIntel,
        evolutionDexReady: [{
            pokemonId: 901,
            alvoId: 460,
            fromName: 'Snover',
            toName: 'Abomasnow',
            currentLevel: 752,
            requiredLevel: 3000,
            ready: false,
            shiny: true,
            stoneNeeded: 'Shiny Leaf Stone',
        }],
    };
    fixture[1].recentShinies = [{ ts: 1000, trainer: 'outro', name: 'Caterpie', level: 10, egg: false }];
    const { window, element, click, change, waitFor, snapshots } = await mountHub(t, fixture);

    const dexBox = element('#evolutionDexBox');
    assert.match(dexBox.textContent, /1 pendente/);
    assert.match(dexBox.textContent, /★/);
    assert.match(dexBox.textContent, /Shiny Leaf Stone/);
    assert.equal(dexBox.querySelector('button[data-evo-poke="901"]').disabled, true);

    await click('#btnSettings');
    await click('[data-settings-tab="notifications"]');
    await change('#friendShinyInput', 'AmigoVip', 'input');
    await click('#btnFriendShinyAdd');
    assert.match(element('#friendShinyList').textContent, /AmigoVip/);
    await click('#automationSettings button[aria-label="Fechar configurações"]');

    snapshots[1].recentShinies = [
        { ts: 2000, trainer: 'AmigoVip', name: 'Charizard', level: 500, egg: false },
        ...fixture[1].recentShinies,
    ];
    await window.__hubTest.pollSnapshots();
    await waitFor(() => /Shiny de amigo: AmigoVip/i.test(element('#toastStack').textContent), 'toast especial de shiny de amigo');

    // Atividade fixa também exibe Últimos shinies do servidor com selo de amigo e recolhe/expande
    await click('#btnPinActivityMenu');
    const dockShinyFeed = element('#activityDock #dockShinyFeed');
    assert.match(dockShinyFeed.textContent, /Charizard \(Nv 500\)/);
    assert.match(dockShinyFeed.textContent, /★ Amigo/);
    await click('#activityDock .dock-shiny-head');
    assert.equal(element('#dockShinySec').classList.contains('is-collapsed'), true);
    await click('#activityDock .dock-shiny-head');
    assert.equal(element('#dockShinySec').classList.contains('is-collapsed'), false);

    // Só shinies: a lista de atividades some, os shinies abrem mesmo se estavam recolhidos, e volta como estava
    await click('#activityDock .dock-shiny-head');
    await click('#activityDock [data-dock-act="toggle-log"]');
    assert.equal(element('#activityDock').classList.contains('log-hidden'), true);
    assert.equal(element('#dockShinySec').classList.contains('is-collapsed'), false);
    assert.equal(element('#activityDock [data-dock-act="toggle-log"]').textContent, 'Ver tudo');
    await click('#activityDock [data-dock-act="toggle-log"]');
    assert.equal(element('#activityDock').classList.contains('log-hidden'), false);
    assert.equal(element('#dockShinySec').classList.contains('is-collapsed'), true);
});

test('perfil externo automático de outro slot é bloqueado em Conexões e no primeiro login', async (t) => {
    const accounts = savedAccounts();
    const sharedProfile = { id: 'edge:Profile 3', label: 'Edge · Farm' };
    accounts[1].browserProfileIdentity = sharedProfile.id;
    accounts[2].browserProfiles = [{ id: '', label: 'Isolado' }, sharedProfile];
    accounts[2].session = null;
    const { window, element, click } = await mountHub(t, accounts);

    // O guia inicial (renderer.js) chama pelo hubUi com ?.: sem isto os botões falham em silêncio
    assert.equal(window.hubUi.openSettings, window.nexoHubUI.openSettings);
    window.nexoHubUI.openSettings('connections', 2);
    const option = element('#cBrowserProfile [value="edge:Profile 3"]');
    assert.equal(option.disabled, true);
    assert.match(option.textContent, /Conta 1/);
    await click('#btnLoginPokeIdle');
    assert.equal(element('#firstLoginDialog [value="edge:Profile 3"]').disabled, true);
    assert.equal(element('#firstLoginDialog [value="isolated"]').disabled, false);
});

test('resolução do watchdog exige a conexão real e ignora resultado de uma leitura atrasada', async (t) => {
    const { window, element, click } = await mountHub(t);
    await click('#btnToggleEmbedded');
    const wv = element('#wv-body-1 webview');
    const expired = () => { wv.__openSince = Date.now() - 120_000; };
    let reloads = 0;
    wv.reload = () => { reloads++; };
    expired();
    wv.executeJavaScript = async () => 'app';
    await window.__hubTest.checkStuckWebview(1, wv);
    assert.equal(reloads, 1);
    assert.equal(wv.__viewStatus, 'retrying');

    expired();
    let finishProbe;
    wv.executeJavaScript = () => new Promise((resolve) => { finishProbe = resolve; });
    const probe = window.__hubTest.checkStuckWebview(1, wv);
    const connected = new window.Event('ipc-message');
    connected.channel = 'pb-ws-alive';
    wv.dispatchEvent(connected);
    finishProbe('app');
    await probe;
    assert.equal(reloads, 1);
    assert.equal(wv.__viewStatus, 'ready');

    wv.dispatchEvent(new window.Event('did-start-loading'));
    assert.equal(wv.__viewStatus, 'ready');

    wv.__viewStatus = 'loading';
    expired();
    wv.executeJavaScript = async () => 'ready';
    await window.__hubTest.checkStuckWebview(1, wv);
    assert.equal(reloads, 1);
    assert.equal(wv.__viewStatus, 'ready');
    assert.equal(element('#wv-body-1 .wv-load-status').hidden, true);
});

test('Exibir PvP é isolado por conta e o separador de Painel + Jogo responde ao teclado', async (t) => {
    const { window, element, change, click } = await mountHub(t);
    const checkbox = '#monitorDisplayOptions [data-ev-toggle="pvp"]';
    assert.equal(element(checkbox).checked, false);
    await change(checkbox, true);
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element(checkbox).checked, false);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.stageEvFilterByAccount'))[1].includes('pvp'), true);
    await click('.acc-tab[data-acc="1"]');
    assert.equal(element(checkbox).checked, true);

    const separator = element('.pane-resizer');
    const pane = element('#controlPane');
    const key = (name) => separator.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true }));
    assert.equal(separator.tabIndex, 0);
    key('Home');
    assert.equal(pane.style.width, '380px');
    key('ArrowRight');
    assert.equal(pane.style.width, '404px');
});

test('modal Probabilidades mantém o foco e bloqueia atalhos de troca de conta', async (t) => {
    const { window, element, click } = await mountHub(t);
    const trigger = element('#btnProbGuide');
    trigger.focus();
    await click('#btnProbGuide');
    const modal = element('#probGuideModal');
    assert.equal(modal.open, true);
    assert.equal(window.document.activeElement, element('#btnCloseProbGuide'));
    window.document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: '2', bubbles: true }));
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
    await click('#btnCloseProbGuide');
    assert.equal(modal.open, false);
});

test('toast de shiny dentro da Grade consulta a conta que capturou', async (t) => {
    const { window, element, click, snapshots } = await mountHub(t);
    await click('.acc-tab[data-acc="2"]');
    await click('#btnToggleEmbedded');
    await click('.acc-tab[data-acc="1"]');
    await click('[data-view="grid"]');
    const requests = [];
    window.pokeHub.inspectShiny = async (account, entry) => { requests.push([account, entry.pokemonId]); return null; };
    window.__hubTest.processActivityToasts(snapshots);
    snapshots[2].ownShinies = [{ name: 'Snover', speciesId: 459, ts: Date.now(), pokemonId: 77 }];
    window.__hubTest.processActivityToasts(snapshots);
    await click('#wv-slot-2 .st-act');
    assert.deepEqual(requests, [[2, 77]]);
    assert.equal(element('.acc-tab.active').dataset.acc, '1');
});

test('botões rápidos mostram o motivo quando a ação é recusada, sem repetir aviso do registro', async (t) => {
    const { window, click, waitFor, snapshots, actionReplies } = await mountHub(t);
    let id = 0;
    const refuse = (text) => () => {
        snapshots[1].logs = [...(snapshots[1].logs || []), { id: id += 1, time: '10:00:00', kind: 'warn', text }];
        return { ok: false, snapshots: structuredClone(snapshots) };
    };
    const toasts = () => [...window.document.querySelectorAll('#toastStack > *')].map((el) => el.textContent);

    actionReplies.set('restock-now:1', refuse('Para repor itens, a conta precisa estar conectada.'));
    await click('#btnRestockNow');
    await waitFor(() => toasts().some((text) => /Para repor itens, a conta precisa estar conectada/.test(text)), 'motivo da recusa na tela');

    actionReplies.set('claim-pass:1', refuse('Em combate: aguarde 3.0s para ir ao Centro Médico.'));
    await click('#btnPassNow');
    await setImmediate();
    assert.equal(toasts().filter((text) => /Em combate/.test(text)).length, 1);
    assert.equal(toasts().some((text) => /Não foi possível executar agora/.test(text)), false);

    actionReplies.set('roll-prey:1', () => ({ ok: false, snapshots: structuredClone(snapshots) }));
    await click('#btnPreyNow');
    await waitFor(() => toasts().some((text) => /Não foi possível executar agora/.test(text)), 'recusa sem motivo também avisa');
});

test('aba Lives aberta não consulta a rede com o Hub fora da tela', async (t) => {
    const { window, click, calls, setHubOnScreen } = await mountHub(t);
    await click('[data-subtab="lives"]');
    const refreshes = () => calls.filter(({ action }) => action === 'refresh-lives').length;
    await setTimeout(30);
    const before = refreshes();
    setHubOnScreen(false);
    window.__hubTest.requestLivesRefresh();
    assert.equal(refreshes(), before);
    setHubOnScreen(true);
    window.__hubTest.requestLivesRefresh();
    assert.equal(refreshes(), before + 1);
});

test('resposta a um clique aparece por cima da janela aberta; aviso do farm não', async (t) => {
    const { window, click, element, waitFor, actionReplies } = await mountHub(t);
    const stack = element('#toastStack');
    const layer = [];
    stack.showPopover = () => layer.push('show');
    stack.hidePopover = () => layer.push('hide');
    await click('#btnSettings');
    window.__hubTest.showToast({ kind: 'reward', text: 'Caixinha +50 coletada.', account: 1, event: 'chest' });
    assert.equal(layer.includes('show'), false);
    actionReplies.set('restock-now:1', () => ({ ok: false }));
    await click('#btnRestockNow');
    await waitFor(() => layer.at(-1) === 'show', 'recusa sobe para a frente das Configurações');
});

const TIPS = [
    { id: 'prey', title: 'Prey automática', text: 'O bot pode rolar a Prey <img src=x onerror=alert(1)> sozinho.', target: 'cPrey', cost: 'gold' },
    { id: 'bolas', title: 'Manter bolas', text: 'Dá para manter um estoque de bolas.', target: 'cTargetBalls', cost: 'gemas' },
    { id: 'live', title: 'Lives', text: 'A coleta das lives está desligada.', target: 'cLives', cost: '' },
];
function accountsWithTips(tips = { 1: TIPS, 2: TIPS }) {
    const accounts = savedAccounts();
    for (const [acc, list] of Object.entries(tips)) accounts[acc].featureTips = structuredClone(list);
    return accounts;
}

test('dica: sem o campo ou com a lista vazia a linha não aparece', async (t) => {
    const { element, click, snapshots, window } = await mountHub(t, accountsWithTips({ 2: [] }));
    assert.equal(element('#featureTip').hidden, true);
    await click('.acc-tab[data-acc="2"]');
    assert.equal(element('#featureTip').hidden, true);
    // Entradas sem id ou sem texto e custo desconhecido não quebram a tela
    snapshots[2].featureTips = [null, { id: '', text: 'x' }, { id: 'y' }, { id: 'z', title: 'Só título', cost: 'constructor' }];
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#featureTip').hidden, false);
    assert.equal(element('#featureTipText').textContent, 'Só título');
    assert.equal(element('#featureTipTitle').hidden, true);
    assert.equal(element('#featureTipCost').hidden, true);
});

test('dica: mostra uma por vez como texto puro, com o custo, abaixo dos avisos', async (t) => {
    const { element, window } = await mountHub(t, accountsWithTips());
    const host = element('#featureTip');
    assert.equal(host.hidden, false);
    assert.equal(element('#featureTipText').textContent, TIPS[0].text);
    assert.equal(element('#featureTipTitle').textContent, TIPS[0].title);
    assert.equal(element('#featureTipTitle').hidden, false);
    assert.equal(host.querySelector('img'), null);
    assert.equal(element('#featureTipCost').textContent, 'Usa gold');
    assert.equal(host.getAttribute('role'), 'note');
    assert.equal(element('#modeWarnBanner').nextElementSibling, host);
    assert.equal(window.document.querySelectorAll('.feature-tip').length, 1);
});

test('dica: Ver abre Configurações na opção, sem ligar nada', async (t) => {
    const { element, click, calls, window } = await mountHub(t, accountsWithTips({ 1: [TIPS[2]], 2: [TIPS[1]], 3: [{ ...TIPS[0], target: 'idQueNaoExiste' }] }));
    const liveOn = element('#cLives').checked;
    await click('#btnFeatureTipSee');
    assert.equal(element('#automationSettings').open, true);
    assert.equal(window.document.activeElement, element('#cLives'));
    assert.equal(element('#cLives').closest('[hidden], .hidden'), null);
    assert.equal(element('#cLives').checked, liveOn);
    assert.ok(element('.setting-found').contains(element('#cLives')));
    element('#settingsSearch').focus();
    assert.equal(window.document.querySelector('.setting-found'), null, 'a moldura some ao sair da opção');
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    // Opção escondida: o foco vai para o interruptor que a mostra
    await click('.acc-tab[data-acc="2"]');
    element('#cRestock').checked = false;
    await click('#btnFeatureTipSee');
    assert.equal(element('#automationSettingsBody').dataset.configGroup, 'purchases');
    assert.ok([element('#cRestock'), element('#cTargetBalls')].includes(window.document.activeElement));
    await click('#automationSettings button[aria-label="Fechar configurações"]');
    // Alvo desconhecido ainda abre as Configurações
    await click('.acc-tab[data-acc="3"]');
    await click('#btnFeatureTipSee');
    assert.equal(element('#automationSettings').open, true);
    assert.equal(calls.some(({ action }) => action === 'set-config'), false);
});

test('dica: dispensar vale para a conta e a próxima só vem na próxima abertura', async (t) => {
    const { element, click, window } = await mountHub(t, accountsWithTips());
    const text = () => (element('#featureTip').hidden ? null : element('#featureTipText').textContent);
    await click('#btnFeatureTipDismiss');
    assert.equal(text(), null);
    await window.__hubTest.pollSnapshots();
    assert.equal(text(), null, 'não troca de dica na frente da pessoa');
    await click('.acc-tab[data-acc="2"]');
    assert.equal(text(), TIPS[0].text, 'a outra conta continua com a dica');
    await click('.acc-tab[data-acc="1"]');
    assert.equal(text(), TIPS[1].text);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('nexo.featureTipsDismissed')), { 1: ['prey'] });
});

test('dica: não troca quando a lista muda de ordem e some quando o recurso é ligado', async (t) => {
    const { element, snapshots, window } = await mountHub(t, accountsWithTips());
    const host = element('#featureTip');
    snapshots[1].featureTips.reverse();
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#featureTipText').textContent, TIPS[0].text);
    delete snapshots[1].featureTips;
    await window.__hubTest.pollSnapshots();
    assert.equal(host.hidden, false, 'conta fora do ar não faz a linha piscar');
    snapshots[1].featureTips = [structuredClone(TIPS[1])];
    await window.__hubTest.pollSnapshots();
    assert.equal(host.hidden, true);
    await window.__hubTest.pollSnapshots();
    assert.equal(host.hidden, true);
});

test('dica: a opção em Exibição desliga e traz de volta as dispensadas', async (t) => {
    const { element, click, change, window } = await mountHub(t, accountsWithTips());
    const restore = element('#btnRestoreTips');
    assert.equal(element('#cFeatureTips').checked, true);
    assert.equal(restore.disabled, true);
    await click('#btnFeatureTipDismiss');
    assert.equal(restore.disabled, false);
    await click('#btnSettings');
    await click('.settings-nav [data-settings-tab="display"]');
    assert.equal(element('#cFeatureTips').closest('[hidden], .hidden'), null);
    await change('#cFeatureTips', false);
    await click('.acc-tab[data-acc="2"]');
    await window.__hubTest.pollSnapshots();
    assert.equal(element('#featureTip').hidden, true);
    await change('#cFeatureTips', true);
    assert.equal(element('#featureTip').hidden, false);
    await click('.acc-tab[data-acc="1"]');
    assert.equal(element('#featureTipText').textContent, TIPS[1].text);
    await click('#btnRestoreTips');
    assert.equal(element('#featureTipText').textContent, TIPS[0].text);
    assert.equal(restore.disabled, true);
});

test('Enquanto você estava fora: conta parada vem no topo com motivo e Reconectar, e erro não some no limite', async (t) => {
    const initial = savedAccounts();
    const past = Date.now() - 60_000;
    for (const acc of [1, 2, 3]) Object.assign(initial[acc], { status: 'connected', stats: { startedAt: past, kills: 50, xpGained: 1000, captures: 2, lastKillAt: past }, logs: [] });
    const { window, element, click, waitFor, calls, snapshots } = await mountHub(t, initial);
    window.dispatchEvent(new window.Event('blur'));
    // O resumo só conta o que veio depois da saída: no mesmo milissegundo o aviso ficaria de fora
    for (const left = Date.now(); Date.now() <= left;) await setTimeout(1);
    const leftAt = Date.now();
    window.__hubTest.showToast({ kind: 'error', title: 'Conta 3', text: 'Falha ao comprar <itens>', account: 3 });
    for (let i = 0; i < 20; i += 1) window.hubUi.recordEvent({ kind: 'reward', event: 'rareDrop', text: `Drop ${i}`, account: 3, ts: leftAt + 1000 + i });
    Object.assign(snapshots[1], { status: 'error', lastError: 'Sessão expirada.', logs: [{ ts: leftAt + 5000, kind: 'error', text: 'Sessão expirada.' }] });
    Object.assign(snapshots[2].stats, { startedAt: leftAt + 2000, kills: 7, xpGained: 10 }); // zerada no meio
    await window.__hubTest.pollSnapshots();
    const real = window.Date.now;
    window.Date.now = () => real() + 40 * 60_000;
    window.dispatchEvent(new window.Event('focus'));
    await waitFor(() => window.document.querySelector('.ov-away'), 'resumo aberto');

    const stopped = [...window.document.querySelectorAll('.away-stopped li')];
    assert.equal(stopped.length, 1);
    assert.match(stopped[0].textContent, /Conta 1 Sessão precisa de reconexão/);
    assert.ok(stopped[0].querySelector('time'), 'hora vem do registro');
    const rows = [...window.document.querySelectorAll('.away-table tbody tr')].map((r) => r.textContent);
    assert.equal(rows.length, 3, 'todas as que farmavam aparecem; a pausada antes de sair, não');
    assert.match(rows[0], /^1 · /);
    assert.match(rows[1], /^2 · .*7/);
    const text = element('.ov-away').textContent;
    assert.match(text, /Conta 2: sessão zerada no período/);
    assert.match(text, /Falha ao comprar <itens>/);
    assert.equal(window.document.querySelectorAll('.away-list:not(.away-stopped) li').length, 12);
    window.Date.now = real;
    await click('[data-away-reconnect="1"]');
    await waitFor(() => calls.some((c) => c.action === 'login-pokeidle' && c.account === 1), 'mesma ação do sino');
    assert.equal(window.document.querySelector('#hubOverlay'), null);
});

test('Copiar diagnóstico: copia o texto do principal e avisa quando a área de transferência falha', async (t) => {
    const { window, click, waitFor } = await mountHub(t);
    const copied = [];
    let fail = false;
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (text) => { if (fail) throw new Error('negado'); copied.push(text); } }, configurable: true });
    window.pokeHub.getDiagnostics = async () => 'Nexo PokeBot 1.0';
    await click('#btnCopyDiagnostics');
    await waitFor(() => /Diagnóstico copiado/.test(window.document.body.textContent), 'aviso de cópia');
    assert.deepEqual(copied, ['Nexo PokeBot 1.0']);
    fail = true;
    await click('#btnCopyDiagnostics');
    await waitFor(() => /Não foi possível copiar para a área de transferência/.test(window.document.body.textContent), 'aviso de falha');
});

test('Guia inicial marca o tema em uso e o sino guarda o nome inteiro da conta no title', async (t) => {
    const nick = 'Treinador Comprido do Centro Leste de Kanto';
    const accounts = savedAccounts();
    Object.assign(accounts[2], { status: 'error', lastError: 'Falha de rede' });
    accounts[2].trainer = { ...accounts[2].trainer, nick };
    const { window, click } = await mountHub(t, accounts);
    const { document } = window;
    const cards = [...document.querySelectorAll('[data-ob-theme]')];
    assert.equal(cards.length, 6);
    assert.ok(cards.every((card) => card.querySelector('.ob-in-use')?.textContent === 'Em uso'));
    const css = readFileSync(new URL('styles.css', base), 'utf8');
    for (const card of cards) assert.ok(css.includes(`.ob-choice-card[data-ob-theme="${card.dataset.obTheme}"]`), card.dataset.obTheme);
    await click('#btnOpenOnboarding');
    await click('[data-ob-theme="floresta"]');
    assert.deepEqual(cards.filter((card) => card.classList.contains('active')).map((card) => card.dataset.obTheme), ['floresta']);

    await click('#btnBell');
    const pill = document.querySelector('.bell-popover .acc-pill[data-acc="2"]');
    assert.equal(pill.title, `Conta 2 · ${nick}`);
    assert.equal(pill.querySelector('span').textContent, pill.title);

    window.nexoI18n.setLang('en');
    assert.equal(window.nexoI18n.t('Última leitura às 14:05:06'), 'Last reading at 14:05:06');
    assert.equal(window.nexoI18n.t('Copiar diagnóstico'), 'Copy diagnostics');
    window.nexoI18n.setLang('pt-BR');
});
