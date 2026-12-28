// Avisos que o main e o motor geram em tempo de execucao: cada um precisa da traducao EN (regra i18n 100%).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const i18nSrc = readFileSync(new URL('../src/electron/i18n.js', import.meta.url), 'utf8');

test('i18n: avisos de crash.log, config ilegivel e sessao tem traducao EN', () => {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['Erro interno registrado, clique para ver o crash.log: boom: x is not a function',
            'Internal error logged, click to view crash.log: boom: x is not a function'],
        ['A configuração salva estava ilegível e voltou ao padrão. Cópia guardada em C:\\dados\\headless-config.json.ilegivel.',
            'The saved settings were unreadable and went back to defaults. Copy kept at C:\\dados\\headless-config.json.ilegivel.'],
        ['A configuração salva estava ilegível e foi recuperada da última cópia boa. O arquivo estragado ficou em C:\\dados\\headless-config.json.ilegivel.',
            'The saved settings were unreadable and were restored from the last good copy. The broken file was kept at C:\\dados\\headless-config.json.ilegivel.'],
        ['Configuração recuperada da cópia boa', 'Settings restored from the good copy'],
        ['Configuração voltou ao padrão', 'Settings went back to defaults'],
        ['Guardar, nesta ordem: Shiny 24h, Captura 3h, XP 30 min. Kick e Twitch completam os próprios buffs sem travar uma à outra.',
            'Keep, in this order: Shiny 24h, Catch 3h, XP 30 min. Kick and Twitch fill their own buffs without blocking each other.'],
        ['Guardar, nesta ordem: XP 1h, Captura 3h, Shiny 6h. Completa cada buff na Kick e na Twitch antes de avançar para o próximo.',
            'Keep, in this order: XP 1h, Catch 3h, Shiny 6h. Fills each buff on both Kick and Twitch before moving to the next one.'],
        ['meta XP 1h, Captura 3h, Shiny 30m', 'goal XP 1h, Catch 3h, Shiny 30m'],
        ['Desligado: só resgata um buff quando faltam 30 min ou menos.', 'Off: only redeems a buff when it has 30 min or less left.'],
        ['Shiny: Kick 1h 5m + Twitch 0m (meta individual: 24h 0m cada)', 'Shiny: Kick 1h 5m + Twitch 0m (individual goal: 24h 0m each)'],
        ['Captura: Kick 1h 5m + Twitch 0m (meta individual: 30m cada)', 'Catch: Kick 1h 5m + Twitch 0m (individual goal: 30m each)'],
        ['Espaço ocupado: Depot 92% · Coleção 40%. Com o Depot cheio, a captura para.', 'Space used: Depot 92% · Collection 40%. When the Depot is full, catching stops.'],
        ['guardando p/ XP (300 pts)', 'saving for XP (300 pts)'],
        ['completando CAPTURA até a meta', 'filling CATCH up to the goal'],
        ['aguardando SHINY na Kick', 'waiting for SHINY on Kick'],
        ['Tempo guardado de cada buff: Captura', 'Time kept for each buff: Catch'],
        ['Ordem de compra dos buffs: Comprar primeiro', 'Buff purchase order: Buy first'],
        ['Conta 1 · Gakke. O arquivo de configuração estava ilegível e foi restaurado da última cópia boa. Confira se as opções da conta estão como você deixou.',
            'Account 1 · Gakke. The settings file was unreadable and was restored from the last good copy. Check that the account options are as you left them.'],
        ['Conta 2 · Gakke. O arquivo de configuração estava ilegível e não havia cópia boa. Revise as opções da conta; o arquivo estragado ficou guardado com o final .ilegivel.',
            'Account 2 · Gakke. The settings file was unreadable and there was no good copy. Review the account options; the broken file was kept with the .ilegivel ending.'],
        ['A sessão de Gakke venceu', "Gakke's session expired"],
        ['A sessão desta conta existe, mas não abre', "This account's session exists but won't open"],
        ['Conta 3 · Gakke. O login salvo expirou, então a conta não conecta. Entre de novo no jogo (ou no PokeIdleMulti) e recupere as sessões.',
            'Account 3 · Gakke. The saved login expired, so the account cannot connect. Log in to the game again (or PokeIdleMulti) and recover the sessions.'],
        ['Conta 4 · Gakke. Sem sessão a conta fica sem nome e não conecta: o arquivo da sessão está corrompido. Recupere as sessões de outro app (PokeIdleMulti, IdleDeck, PokeGrid) ou entre de novo.',
            'Account 4 · Gakke. Without a session the account has no name and cannot connect: the session file is corrupted. Recover the sessions from another app (PokeIdleMulti, IdleDeck, PokeGrid) or log in again.'],
        ['Sessao assumida no navegador (4001). Standby de 90s (2ª vez seguida, espera maior para não derrubar sua sessão)...',
            'Session taken over in the browser (4001). Standby for 90s (2 times in a row, longer wait so your session is not dropped)...'],
        ['Sessao assumida no navegador (4001). Standby de 30s...', 'Session taken over in the browser (4001). Standby for 30s...'],
        ['Sniper não conseguiu comprar Mewtwo: sem ouro.', 'Sniper could not buy Mewtwo: sem ouro.'],
        ['Sniper não conseguiu comprar Mewtwo.', 'Sniper could not buy Mewtwo.'],
        ['O lance automático de Pikachu no leilão foi desligado porque a conexão com o jogo caiu. Confira Meus lances e reative se ainda quiser o lote.',
            'The auction auto-bid on Pikachu was turned off because the game connection dropped. Check My bids and turn it back on if you still want the lot.'],
        ['A conta segue pausada: você pausou antes de fechar o app. Clique em Iniciar para voltar ao farm.',
            'The account is still paused: you paused it before closing the app. Click Start to go back to farming.'],
        ['Outland: subindo para Elite (3x).', 'Outland: moving up to Elite (3x).'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});

test('i18n: aba Itens do mercado (valores curtos e rotulos) tem traducao EN', () => {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['47,7 mi', '47,7M'],
        ['81,6 mil', '81,6k'],
        ['2 tri', '2T'],
        ['30 mil – 48,5 mil', '30k – 48,5k'],
        ['Itens', 'Items'],
        ['7 dias', '7 days'],
        ['gemas', 'gems'],
        ['ouro', 'gold'],
        ['un.', 'units'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});

test('i18n: Bestiario da Hunt (titulo, degrau, abates por captura) tem traducao EN', () => {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['Bestiário da Hunt', 'Hunt Bestiary'],
        ['(degrau 2)', '(tier 2)'],
        ['Próximo ganho total: +1.25%', 'Next total gain: +1.25%'],
        ['1.234 / 5.000 · +0.5% · ~12m · ~273 abates/captura', '1.234 / 5.000 · +0.5% · ~12m · ~273 kills/capture'],
        ['PvP Mensal: vaga 123 · 2.500 gemas · até a vaga 100: 4.000 gemas', 'Monthly PvP: spot 123 · 2.500 gems · up to spot 100: 4.000 gems'],
        ['PvP Mensal: faltam 3 partidas válidas', 'Monthly PvP: 3 valid matches left'],
        ['Nv Ginásio: 120 × 110 (+9% para Charizard)', 'Gym Lv: 120 × 110 (+9% for Charizard)'],
        ['Nv Guerra: 100 × 100 (empate)', 'War Lv: 100 × 100 (tie)'],
        ['Com passiva', 'With passive'],
        ['2/5 completos no mapa', '2/5 complete on this map'],
        ['Faixa 150 a 580 gemas', 'Range 150 to 580 gems'],
        ['Twitch e Kick conectada com sucesso.', 'Twitch and Kick connected successfully.'],
        ['Atualização pronta: 3 mudanças', 'Update ready: 3 changes'],
        ['Reconexão em 30s', 'Reconnecting in 30s'],
        ['Pokédex: 412 espécies registradas', 'Pokédex: 412 species registered'],
        ['Simulador de Treino', 'Training Simulator'],
    ['Onde mais caiu: Rota 1 (3 · 1,5/1000 abates), Rota 2 (1)', 'Most drops at: Rota 1 (3 · 1,5/1000 kills), Rota 2 (1)'],
        ['50.000 vendas · atualizada há 3 min', '50.000 sales · updated 3 min ago'],
        ['1 venda · aguardando a 1ª leitura', '1 sale · waiting for 1st scan'],
        ['Casas: 3/5 (total 4, craft: 0) · XP por casa: lendaria 100% ~1,2M XP/h x2', 'Houses: 3/5 (total 4, craft: 0) · XP per house: legendary 100% ~1,2M XP/h x2'],
        ['08/12 Nv 75 P2: 370 gemas', '08/12 Lv 75 P2: 370 gems'],
        ['Passiva Recover', 'Passive Recover'],
        ['PvP Mensal: fora das 2.000 vagas premiadas', 'Monthly PvP: outside the 2.000 rewarded spots'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});

test('i18n: nick que começa com "Treinador" fica como está; botão do login é "Sign in"', () => {
    const html = readFileSync(new URL('../src/electron/renderer.html', import.meta.url), 'utf8');
    const loginButton = html.match(/<button[^>]*value="open"[^>]*>Entrar<\/button>/)[0];
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body>${loginButton}<script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n, document } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['Treinador Comprido', 'Treinador Comprido'],
        ['Conta 3 · Treinador Comprido', 'Account 3 · Treinador Comprido'],
        ['Treinador 48,2k/h · Sessão 1,2M', 'Trainer 48,2k/h · Session 1,2M'],
        ['Entrar', 'Enter'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    assert.equal(document.querySelector('button[value="open"]').textContent, 'Sign in');
    nexoI18n.setLang('pt-BR');
    assert.equal(document.querySelector('button[value="open"]').textContent, 'Entrar');
    dom.window.close();
});

test('i18n: frase com "Título: detalhe" usa a tradução da frase inteira, e o registro do motor sai em inglês', () => {
    const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head><title>x</title></head><body><script>${i18nSrc}</script></body></html>`, { runScripts: 'dangerously', url: 'http://localhost/' });
    const { nexoI18n } = dom.window;
    nexoI18n.setLang('en');
    const cases = [
        ['Destino dos drops', 'Drop routing'],
        ['Destino dos drops: Gyarados Nv 40 ficou no Depósito · Sacrifício exige nota atual >= 3,5.', 'Drop routing: Gyarados Lv 40 stayed in the Depot · Sacrifice needs a current score >= 3.5.'],
        ['Chocadeira: colocando Magikarp no slot 2.', 'Incubator: placing Magikarp in slot 2.'],
        ['Fechar o quadro Gold', 'Close Gold tile'],
        ['Treinador: Eevee entrou na Casa #2 (Nv 10 -> alvo Nv 100).', 'Trainer: Eevee entered House #2 (Lv 10 -> target Lv 100).'],
        ['Sniper Pokémon encontrou: ✦ Ditto Nv 5 por 1.200 gemas (Bia).', 'Pokémon Sniper found: ✦ Ditto Lv 5 for 1.200 gems (Bia).'],
        ['Torre Eterna: entrando rumo ao Andar 20 (3 Boss Tokens).', 'Eternal Tower: entering toward Floor 20 (3 Boss Tokens).'],
        ['próximo: XP na Kick, Captura na Twitch', 'next: XP on Kick, Catch on Twitch'],
    ];
    for (const [pt, en] of cases) assert.equal(nexoI18n.t(pt), en);
    dom.window.close();
});
