// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
'use strict';
// Traducao ao vivo PT-BR <-> English para Hub, pop-outs e Mini-HUD (sem em-dash, CSP-safe).
(function () {
    const STORAGE_KEY = 'nexo.lang';
    const SUPPORTED = ['pt-BR', 'en'];
    const root = document.documentElement;

    const EXACT_EN = {
        // Barra superior, menu Mais opcoes, Sino, Updates e Apoio
        'Configurações': 'Settings',
        'Modo Eco': 'Eco Mode',
        'Celular': 'Mobile',
        'Notificações': 'Notifications',
        'Notificações (tecla B)': 'Notifications (key B)',
        'Dispensar tudo': 'Dismiss all',
        'Limpar': 'Clear',
        'Apaga a lista de notificações': 'Clears the notifications list',
        'Escolher o que aparece no sino': 'Choose what appears in the bell',
        'Precisa de você': 'Needs your attention',
        'Atualizações': 'Updates',
        'Atualizações do Nexo PokeBot': 'Nexo PokeBot Updates',
        'Atualização do Nexo PokeBot': 'Nexo PokeBot Update',
        'Atualização disponível': 'Update available',
        'Verificando Releases do GitHub...': 'Checking GitHub Releases...',
        'Sincronizar tudo': 'Sync all changes',
        'Recebe cada mudança do GitHub assim que sai, sem esperar a Release. Essas mudanças não passam pela assinatura do dono; ligue só se acompanha o desenvolvimento.': 'Receives every GitHub change as soon as it lands, without waiting for a Release. These updates skip owner signing; enable only if you follow active development.',
        'Suas 4 contas, sessões e configurações ficam preservadas.': 'Your 4 accounts, sessions and settings stay preserved.',
        'Baixar e atualizar': 'Download and update',
        'Verificar': 'Check',
        'Apoiar': 'Support',
        'Apoiar o desenvolvimento': 'Support development',
        'Apoiar o desenvolvimento do Nexo PokeBot': 'Support Nexo PokeBot development',
        'Apoiar o Nexo PokeBot': 'Support Nexo PokeBot',
        'Meio de apoio': 'Support method',
        'Escaneie o QR Code ou copie a chave Pix aleatória:': 'Scan the QR Code or copy the Pix key:',
        'Apoie de qualquer país via cartão ou Mercado Pago:': 'Support from any country via card or Mercado Pago:',
        'Abrir link de apoio (Mercado Pago)': 'Open support link (Mercado Pago)',
        'Brasil (Pix)': 'Brazil (Pix)',
        'International / Card': 'International / Card',
        'Copiar': 'Copy',
        'Chave Pix copiada ✓': 'Pix key copied ✓',
        'Link copiado ✓': 'Link copied ✓',
        'Selecione a chave para copiar.': 'Select the key to copy.',
        'Selecione o link para copiar.': 'Select the link to copy.',
        'Ou se preferir envie gold para "gake" no jogo': 'Or send Gold/Orbs to "gake" in-game',
        'Auto-ocultar barras no topo': 'Auto-hide top bars',
        'Opções avançadas': 'Advanced options',
        'Mais opções': 'More options',
        'Idioma / Language': 'Language / Idioma',
        'Configurações de automação': 'Automation settings',
        'Fechar configurações': 'Close settings',
        'Seções de configurações': 'Settings sections',
        'Conta das configurações': 'Settings account',
        'Categorias de automação': 'Automation categories',
        'Aparência': 'Appearance',
        'Exibição': 'Display',
        'Jornada PokeNex': 'PokeNex Journey',
        'Contas': 'Accounts',

        // Temas, cores, cenario e fundo
        'Tema': 'Theme',
        'Cor da': 'Color for',
        'Marinho': 'Navy',
        'Grafite': 'Graphite',
        'Preto OLED': 'OLED Black',
        'Contraste': 'High Contrast',
        'Índigo': 'Indigo',
        'Floresta': 'Forest',
        'Cobre': 'Copper',
        'Meia-Noite': 'Midnight',
        'Vulcão': 'Volcano',
        'Crepúsculo': 'Twilight',
        'Tema Marinho': 'Navy theme',
        'Tema Grafite': 'Graphite theme',
        'Tema Preto OLED': 'OLED Black theme',
        'Tema Contraste': 'High Contrast theme',
        'Tema Índigo': 'Indigo theme',
        'Tema Floresta': 'Forest theme',
        'Tema Cobre': 'Copper theme',
        'Tema Meia-Noite': 'Midnight theme',
        'Tema Vulcão': 'Volcano theme',
        'Nebulosa': 'Nebula',
        'Oceano': 'Ocean',
        'Quadros do resumo': 'Summary tiles',
        'Reorganizar quadros': 'Reorder tiles',
        'Concluir reorganização': 'Done reordering',
        'Arraste os quadros': 'Drag tiles',
        'Barra de PvP': 'PvP bar',
        'Fora da fila': 'Not queued',
        'Ocultar barra de PvP': 'Hide PvP bar',
        'Ocultar barra de PvP (reative em Exibir)': 'Hide PvP bar (re-enable in Display)',
        'Arraste para regular a altura dos eventos (duplo clique restaura)': 'Drag to resize events height (double-click resets)',
        'Fonte da interface': 'Interface font',
        'Troca apenas a fonte sem desligar fundos, bordas e efeitos visuais.': 'Switches font style only without disabling backgrounds, borders or visual effects.',
        'Pixel 32-bit (padrão)': 'Pixel 32-bit (default)',
        'Limpa (máxima leitura)': 'Clean (high legibility)',
        'Geométrica (títulos nítidos)': 'Geometric (crisp headings)',
        'Tamanho da fonte': 'Font size',
        'Ajusta o tamanho das fontes em todas as telas e no Mini-HUD': 'Adjusts font size across all screens and Mini-HUD',
        '85% · Compacta': '85% · Compact',
        '92% · Reduzida': '92% · Small',
        '100% · Padrão': '100% · Default',
        '110% · Grande': '110% · Large',
        '120% · Extra grande': '120% · Extra large',
        'Densidade da interface': 'Interface density',
        'Ajusta espaçamentos, altura dos gráficos e compactação dos cartões': 'Adjusts spacing, chart heights and card compactness',
        'Compacta · cabe mais na tela': 'Compact · fits more on screen',
        'Padrão · equilibrada': 'Default · balanced',
        'Confortável · mais respiro': 'Comfortable · more breathing room',
        'Aplica esta cor a todas as contas': 'Apply this color to all accounts',
        'Cor de destaque da conta': 'Account accent color',
        'Cor da conta': 'Account color',
        'Efeitos visuais': 'Visual effects',
        'Brilhos, bordas, camadas dos fundos e animações. Desligados deixa o visual simples e mais leve.': 'Glows, borders, background layers and animations. Off keeps the look plain and lighter.',
        'Ligados · brilhos e animações lentas': 'On · glows and slow animations',
        'Reduzidos · camadas sem animação': 'Reduced · layers, no animation',
        'Desligados · visual simples': 'Off · plain look',
        'Usar em todas': 'Apply to all',
        'Fundo': 'Background',
        'Fundo por tipo': 'Background by type',
        'Desenho do fundo': 'Background pattern',
        'Intensidade do fundo': 'Background intensity',
        'Liso': 'Solid',
        'Liso: só as cores do tema': 'Solid: theme colors only',
        'Estrelas': 'Stars',
        'Seu': 'Custom',
        'Escolha as suas cores': 'Pick your custom colors',
        'Tipos de Pokémon': 'Pokémon Types',
        'Fogo': 'Fire',
        'Água': 'Water',
        'Planta': 'Grass',
        'Elétrico': 'Electric',
        'Gelo': 'Ice',
        'Lutador': 'Fighting',
        'Venenoso': 'Poison',
        'Terra': 'Ground',
        'Voador': 'Flying',
        'Psíquico': 'Psychic',
        'Inseto': 'Bug',
        'Pedra': 'Rock',
        'Fantasma': 'Ghost',
        'Dragão': 'Dragon',
        'Sombrio': 'Dark',
        'Aço': 'Steel',
        'Fada': 'Fairy',
        'Pokébola': 'Pokéball',
        'Cor 1': 'Color 1',
        'Cor 2': 'Color 2',
        'Sem desenho': 'No pattern',
        'Sutil': 'Subtle',
        'Médio': 'Medium',
        'Forte': 'Strong',
        'O fundo combina com o tema acima e continua sempre escuro.': 'Background blends with the active dark theme.',

        // Exibicao, barra sobre o jogo, sidebar, escala e layouts
        'Barra sobre o jogo': 'In-game overlay bar',
        'Posição da barra sobre o jogo': 'In-game overlay bar position',
        'Posição da sidebar no modo Painel + Jogo': 'Sidebar position in Panel + Game mode',
        'Posição da sidebar': 'Sidebar position',
        'Em cima': 'Top',
        'Embaixo': 'Bottom',
        'Solta': 'Floating',
        'Desligada': 'Off',
        'Arraste pela alça ⠿ para soltar a barra onde quiser. Duplo clique na alça volta para cima.': 'Drag the ⠿ handle to move freely. Double-click to dock back at top.',
        'Arraste a barra pela alça para qualquer ponto do jogo': 'Drag the bar handle anywhere over the game',
        'Esquerda': 'Left',
        'Direita': 'Right',
        'Removida': 'Hidden',
        'Sidebar (Painel + Jogo)': 'Sidebar (Panel + Game)',
        'Sidebar à esquerda': 'Sidebar on left',
        'Sidebar à direita': 'Sidebar on right',
        'Remover sidebar no modo Painel + Jogo': 'Remove sidebar in Panel + Game mode',
        'Diminui os menus do jogo para sobrar mais mapa. O padrão é 70%.': 'Shrinks in-game menus to leave more room for the map. Default is 70%.',
        'Escala da interface do jogo embutido': 'Embedded game interface scale',
        'Interface do jogo (zoom)': 'Game interface (zoom)',
        'Afasta o zoom só em telas baixas': 'Zooms out only on short viewports',
        'Layout preferido do jogo embutido': 'Preferred embedded game layout',
        'Layout automático': 'Auto layout',
        'Layout de PC': 'Desktop layout',
        'Layout de celular': 'Mobile layout',
        'Muda entre PC e celular conforme o espaço de cada tela': 'Switches between desktop and mobile depending on viewport space',
        'Mantém o layout de PC; telas estreitas podem rolar na horizontal': 'Keeps desktop layout; narrow screens may scroll horizontally',
        'Mantém o layout de celular com a escala selecionada': 'Keeps mobile layout at the selected scale',
        'Avisos flutuantes no Hub': 'Floating alerts in Hub',
        'Posição dos avisos flutuantes': 'Floating alerts position',
        'Exibir avisos no Hub': 'Show alerts in Hub',
        'Topo dir.': 'Top right',
        'Topo centro': 'Top center',
        'Base dir.': 'Bottom right',
        'Desligados': 'Off',
        'Notificar Shiny no servidor': 'Notify Server Shinies',
        'Layouts salvos': 'Saved layouts',
        'Escolha um layout': 'Choose a layout',
        'Nenhum layout salvo': 'No saved layouts',
        'Nome do layout': 'Layout name',
        'Salvar': 'Save',
        'Salvar o layout atual com um nome': 'Save current layout with a name',
        'Salvar layout': 'Save layout',
        'Excluir o layout escolhido': 'Delete selected layout',
        'Excluir layout': 'Delete layout',
        'Atividade fixa ao lado': 'Pin Activity side panel',
        'Fixar a Atividade numa coluna ao lado (tecla A)': 'Pin Activity to a side column (key A)',
        'Fixar a Atividade ao lado': 'Pin Activity side panel',
        'Mini-HUD sempre visível': 'Always-on-top Mini-HUD',
        'Manter o PC acordado': 'Keep PC awake',
        'Impedir o Windows de suspender enquanto farma': 'Prevent Windows from sleeping while farming',
        'Minimizar para a bandeja': 'Minimize to tray',
        'Atalhos do teclado': 'Keyboard shortcuts',

        // Barra de modos, grade e controles de telas
        'Modo de exibição': 'View mode',
        'Painel + Jogo': 'Panel + Game',
        'Painel ao lado do jogo (tecla S)': 'Panel beside game (key S)',
        'As 4 telas do jogo em grade (tecla G)': 'All 4 game screens in grid (key G)',
        'Colunas personalizáveis da conta (tecla P)': 'Customizable account columns (key P)',
        'As 4 contas em cartões lado a lado (tecla C)': 'All 4 accounts side-by-side cards (key C)',
        'Grade': 'Grid',
        'Painel da conta': 'Account panel',
        'Resumo das contas': 'Accounts overview',
        'Remover': 'Hide',
        'Organizar grade': 'Arrange grid',
        'Layout da grade': 'Grid layout',
        'Destaque 1+3': 'Focus 1+3',
        'A conta selecionada fica em destaque e as outras ficam ao lado': 'Focused account stays large with the others beside it',
        'Todas lado a lado': 'All side by side',
        'Todas empilhadas': 'All stacked',
        'Colunas': 'Columns',
        'Linhas': 'Rows',
        'Posição do resumo': 'Summary position',
        'Ocultar': 'Hide',
        'Resumo à direita em todas as contas': 'Summary on the right for all accounts',
        'Resumo à direita em todas as contas (cada conta pode mudar no próprio resumo)': 'Summary on the right for all accounts (each account can override)',
        'Resumo à esquerda em todas as contas': 'Summary on the left for all accounts',
        'Resumo embaixo do jogo em todas as contas': 'Summary below the game for all accounts',
        'Esconde o resumo em todas as contas (o jogo ocupa a tela toda)': 'Hides summary on all accounts (game fills the viewport)',
        'Resumo à direita do jogo': 'Summary to the right of the game',
        'Resumo à esquerda do jogo': 'Summary to the left of the game',
        'Resumo embaixo do jogo': 'Summary below the game',
        'Ocultar resumo do jogo': 'Hide game summary',
        'Janela estreita: exibindo embaixo': 'Narrow window: showing below',
        'Ses.': 'Sess.',
        'Detalhes do resumo': 'Summary detail',
        'Resumido': 'Compact',
        'Completo': 'Full',
        'Alternar entre visão resumida e completa em todas as contas': 'Toggle compact and full summary on all accounts',
        'Restaurar grade padrão': 'Reset default grid',
        'Volta para 2x2, ordem 1 a 4 e todas visíveis': 'Resets to 2x2, order 1 to 4, all visible',
        'Ordem': 'Order',
        'Ordem das contas': 'Account order',
        'Ordenar contas': 'Sort accounts',
        'Organiza a ordem visual das contas sem alterar os vínculos 1 a 4': 'Reorders accounts visually without changing slots 1 to 4',
        'Nível (Treinador)': 'Level (Trainer)',
        'Nível (Pokémon)': 'Level (Pokémon)',
        'Nome (A-Z)': 'Name (A-Z)',
        'Exibir': 'View',
        'Dados nas telas das contas': 'Account monitor panels',
        'Interface': 'Interface',
        'Botões dos cartões da Grade': 'Grid card buttons',
        'Barra superior': 'Top bar',
        'Barra de modos e layout': 'Mode and layout bar',
        'Ocultas': 'Hidden',
        'Silenciar todas': 'Mute all',
        'Ligar som de todas': 'Unmute all',
        'Som em todas': 'Unmute all',
        'Som ligado': 'Sound on',
        'Mudo': 'Muted',
        'tocando agora': 'playing now',
        'Silencia ou liga o som de todas as telas de jogo': 'Mute or unmute all game screens',
        'Mostrar barra de modos e layout': 'Show mode & layout bar',
        'Mover jogos abertos para o modo Eco': 'Move open games to Eco Mode',
        'Rodar no celular Android (Termux + Sincronização Wi-Fi com QR Code)': 'Run on Android (Termux + Wi-Fi QR Code Sync)',
        'Nova versão disponível': 'New version available',
        'Atualizar agora': 'Update now',
        'Novidades': 'Release notes',
        'Depois': 'Later',
        'Fechar aviso': 'Dismiss alert',
        'Fechar aviso Black Friday': 'Dismiss Black Friday alert',
        'Black Friday ativa no servidor': 'Black Friday active on server',
        'Mostrar Painel': 'Show Panel',
        'Mostrar sidebar de controle': 'Show control sidebar',
        'Painéis das 4 contas': '4-account panels',
        'Arraste para redimensionar · duplo clique centraliza': 'Drag to resize · double-click centers',
        'Arraste para trocar de lugar': 'Drag to swap position',
        'Arraste para redimensionar a sidebar · duplo clique volta ao padrão': 'Drag to resize sidebar · double-click resets width',
        'Arraste para mudar a largura · duplo clique iguala': 'Drag to resize width · double-click equalizes',
        'Arraste para mudar a altura · duplo clique iguala': 'Drag to resize height · double-click equalizes',
        'Arraste para mudar a largura': 'Drag to resize width',
        'Arraste para alargar o painel · duplo clique volta ao tamanho padrão': 'Drag to widen panel · double-click resets width',
        'Largura do painel': 'Panel width',
        'Arraste a barra de uma tela para trocar de lugar · arraste a divisória para redimensionar': 'Drag a screen header to swap · drag divider to resize',
        'Maximizar tela': 'Maximize screen',
        'Voltar à grade': 'Back to grid',
        'Ocultar resumo': 'Hide summary',
        'Mostrar ou ocultar o resumo desta conta': 'Show or hide this account summary',
        'Alternar a escala da interface do jogo': 'Toggle game interface scale',
        'Conta em destaque': 'Focused account',
        'Nenhum jogo aberto na grade': 'No game open in grid',
        'Mostrar de novo na grade': 'Show again in grid',
        'Todas as telas estão ocultas: clique numa conta em Ocultas para trazer de volta.': 'All screens are hidden: click an account under Hidden to restore.',
        'Tela maximizada: clique em ⤡ na barra dela para voltar à grade.': 'Screen maximized: click ⤡ in its header to return to grid.',
        'Selecionar esta conta': 'Select this account',

        // Status e acoes das contas
        'Farmando': 'Farming',
        'Embutido': 'Embedded',
        'Conectando': 'Connecting',
        'Conectando…': 'Connecting...',
        'Em espera': 'Standby',
        'Pausado': 'Paused',
        'Erro': 'Error',
        'Ativa': 'Active',
        'Pausada': 'Paused',
        'Ativo': 'Active',
        'Inativo': 'Inactive',
        'Inativa': 'Inactive',
        'Conectada': 'Connected',
        'Desconectada': 'Disconnected',
        'Iniciar em segundo plano': 'Start in background',
        'Abrir no Embutido': 'Open Embedded',
        'Voltar para Headless': 'Switch to Headless',
        'Segundo plano': 'Background',
        'Jogo aberto': 'Game open',
        'Retomar em segundo plano': 'Resume in background',
        'Pausar': 'Pause',
        'Retomar': 'Resume',
        'Retomar farm': 'Resume farm',
        'Iniciar farm': 'Start farm',
        'Conectar conta': 'Connect account',
        'Conectar PokeIdle': 'Connect PokeIdle',
        'Reconectar': 'Reconnect',
        'Trocar conta': 'Switch account',
        'Usar sessão do Chrome': 'Use Chrome session',
        'Cancelar login': 'Cancel login',
        'Sem sessão': 'No session',
        'Sessão precisa de atenção': 'Session needs attention',
        'Perfil isolado desta conta': 'Isolated profile for this account',
        'Conta vinculada': 'Linked account',
        'Resgatar tudo': 'Claim all',
        'Visão geral': 'Overview',
        'Automação': 'Automation',
        'Conexões': 'Connections',
        'Atividade': 'Activity',
        'Probabilidades': 'Rates & Odds',
        'Painel': 'Panel',
        'Painel Web': 'Web Panel',
        'Carregando conta...': 'Loading account...',
        'Abrir Hub': 'Open Hub',
        'Abrir o Hub': 'Open Hub',
        'Mostrar o Hub': 'Show Hub',
        'Fechar mini-HUD': 'Close mini-HUD',
        'Alternar modo compacto': 'Toggle compact mode',
        'Nenhuma conta ativa': 'No active accounts',
        'Guia de probabilidades da conta e placar de rolagens': 'Account probability guide and roll tracker',
        'Destaques:': 'Highlights:',
        'Enviado para a Coleção': 'Sent to Collection',
        'Captura comum': 'Regular catch',
        'Coleção': 'Collection',
        'Resgatar passe, sacrifício e recompensas pendentes': 'Claim pass, sacrifice and pending rewards',
        'Soltar esta aba numa janela própria': 'Pop out this tab into its own window',
        'Soltar esta aba numa janela': 'Pop out this tab',
        'Soltar numa janela': 'Pop out window',
        'Soltar este painel numa janela': 'Pop out this panel',
        'Abrir o histórico em outra janela': 'Open history in another window',
        'Resumo da conta': 'Account summary',
        'Adicionar coluna (até 3). Arraste uma aba para uma coluna para trocar o painel.': 'Add column (up to 3). Drag a tab onto a column to switch panel.',

        // Cards Visao Geral, Desempenho, Drops, Mochila, Acoes e Atividade
        'Pokémon ativo e hunt': 'Active Pokémon & Hunt',
        'Pokémon ativo': 'Active Pokémon',
        'Aguardando Pokémon': 'Waiting for Pokémon',
        'Trocar Pokémon ativo da equipe': 'Switch active team Pokémon',
        'Trocar Pokémon ativo': 'Switch active Pokémon',
        'Alternar Z-Move Físico ou Especial': 'Toggle Physical or Special Z-Move',
        'Z-Move: Físico': 'Z-Move: Physical',
        'Z-Move: Especial': 'Z-Move: Special',
        'Selecionar Tier da Outland': 'Select Outland Tier',
        'Trocar hunt': 'Switch hunt',
        'Buscar hunt': 'Search hunt',
        'Buscar hunt por nome': 'Search hunt by name',
        'Centro Médico': 'Pokémon Center',
        'Ir para o Centro Médico (disponível ao sair de combate, mesma contagem da troca de hunt)': 'Go to Pokémon Center (available out of combat, shares cooldown with hunt switch)',
        'Centro': 'Center',
        'No Centro': 'At Center',
        'Curar no Centro': 'Heal at Center',
        'Cancelar': 'Cancel',
        'Buffs das lives': 'Live stream buffs',
        'Como mostrar os buffs': 'How to display buffs',
        'Detalhado': 'Detailed',
        'Ver lives': 'View lives',
        'Abrir a aba Lives com canais e o gestor de buffs': 'Open Lives tab with channels and buff manager',
        'Conecte a conta para ver os buffs.': 'Connect account to see buffs.',
        'Sem dados das lives ainda.': 'No live stream data yet.',
        'Pokédex & Top Catch': 'Pokédex & Top Catch',
        'Pokédex e Top Catch': 'Pokédex & Top Catch',
        'Sem dados': 'No data',
        'Top Catch (semana)': 'Top Catch (weekly)',
        'conecte para sincronizar': 'connect to sync',
        'Ranking Top Catch': 'Top Catch Rank',
        'sem ranking': 'unranked',
        'Pokédex: conecte para carregar hunts liberadas': 'Pokédex: connect to load unlocked hunts',
        'Objetivo de coleção. Muda em Automação, no card Hunt e objetivo': 'Collection objective. Configure under Automation > Hunt & Objective',
        'Tempo restante da semana atual do evento Top Catch (reseta domingo 00h Brasília)': 'Time left in this Top Catch week (resets Sunday 00:00 BRT)',
        'Atualizar lista semanal e ranking do Top Catch': 'Refresh weekly list and Top Catch rank',
        'Líder do Top Catch semanal!': 'Weekly Top Catch leader!',
        'Sem captura': 'No catches',
        'Todos concluídos ✓': 'All completed ✓',
        'clique em ↻ para carregar lista semanal': 'click ↻ to load weekly list',
        'clique em ↻ para buscar ranking': 'click ↻ to load ranking',
        'Virando semana...': 'Rolling over week...',
        'Desempenho e eficiência': 'Performance & Efficiency',
        'Desempenho': 'Performance',
        'Gráficos': 'Charts',
        'Lucro/h': 'Profit/h',
        'Zerar sessão': 'Reset session',
        'Zerar contadores e drops desta sessão': 'Reset counters and drops for this session',
        'Zerar recordes históricos desta conta': 'Reset historical records for this account',
        // Confirmações (nexoConfirm)
        'Confirmar': 'Confirm',
        'Excluir': 'Delete',
        'Excluir perfil': 'Delete profile',
        'Zerar recordes': 'Reset records',
        'Limpar cache': 'Clear cache',
        'Limpar notificações': 'Clear notifications',
        'Apaga todas as notificações da lista do sino.': 'Deletes every notification in the bell list.',
        'Zera os contadores e os drops desta sessão. Isso não pode ser desfeito.': 'Resets the counters and drops for this session. This cannot be undone.',
        'O jogo embutido será fechado e o login e os dados salvos dele serão apagados. Você precisará entrar no PokeIdle de novo.': 'The embedded game will be closed and its login and saved data will be deleted. You will need to sign in to PokeIdle again.',
        'Prévia estimada dos Pokémon que podem ir para a Coleção:': 'Estimated preview of the Pokémon that can go to the Collection:',
        'Abates': 'Kills',
        'Abates na sessão': 'Session kills',
        'Tempo ativo': 'Uptime',
        'Tempo da sessão': 'Session uptime',
        'nesta sessão': 'this session',
        'XP na sessão': 'Session XP',
        'XP por hora': 'XP per hour',
        'XP do Pokémon por hora desde o início da sessão. A curva mostra o ritmo a cada 30 s.': 'Pokémon XP/h since session start. Curve updates every 30s.',
        'XP do Pokémon até o próximo nível': 'Pokémon XP to next level',
        'Lucro na sessão': 'Session profit',
        'Lucro por hora': 'Profit per hour',
        'Ouro ganho menos o gasto em itens, por hora.': 'Gold earned minus item spend, per hour.',
        'Já descontado o gasto em itens': 'After item restock costs',
        'Capturas': 'Catches',
        'Capturas e Shinies': 'Catches & Shinies',
        'Capturas na sessão e taxa de capturas por abate. A curva mostra a variação de capturas por abate a cada 30 s.': 'Session catches and catch-per-kill rate. Curve updates every 30s.',
        'Capturas por abate': 'Catch per kill',
        'Captura/abate': 'Catch/kill',
        'Tempo / abate': 'Time / kill',
        'Tempo/abate': 'Time/kill',
        'Capturas / abate': 'Catch / kill',
        'Cap./abate': 'Catch/kill',
        'sem amostras': 'no samples',
        'aguardando abates': 'waiting for kills',
        'sem capturas ainda': 'no catches yet',
        'sem capturas': 'no catches',
        'Bolas / captura': 'Balls / catch',
        'Bolas/cap.': 'Balls/catch',
        'Bolas/Poç./Rev.': 'Balls/Pot./Rev.',
        'Tempo por abate': 'Time per kill',
        'Média por abate': 'Average per kill',
        'Bolas por captura': 'Balls per catch',
        'Bolas por captura:': 'Balls per catch:',
        'Bolas em estoque': 'Balls in stock',
        'vitórias': 'wins',
        'derrotas': 'losses',
        'Poções em estoque': 'Potions in stock',
        'Revives em estoque': 'Revives in stock',
        'Bolas / Poções (clique para repor)': 'Balls / Potions (click to restock)',
        'Bolas': 'Balls',
        'Sobrevivência': 'Survival',
        'Shinies na sessão': 'Session Shinies',
        'Shinies capturados e vistos nesta sessão.': 'Shinies caught and seen this session.',
        'Shinies capturados / vistos': 'Shinies caught / seen',
        'Shinies capturados': 'Shinies caught',
        'capturado': 'caught',
        'capturados': 'caught',
        'visto': 'seen',
        'vistos': 'seen',
        'Ritmo': 'Pace',
        'aguardando': 'waiting',
        'Vistos e não capturados': 'Seen and missed',
        'Estável': 'Steady',
        'Drops da sessão': 'Session Drops',
        'Drops da sessão: nenhum ainda': 'Session drops: none yet',
        'Nenhum drop ainda nesta sessão.': 'No drops yet this session.',
        'sem drop ainda': 'no drops yet',
        'Drops': 'Drops',
        'Ovo Shiny': 'Shiny Egg',
        'Outros': 'Others',
        'Mostrar ocultos': 'Show hidden',
        'Mochila': 'Bag',
        'Descartar item': 'Discard item',
        'Descartar Item': 'Discard Item',
        'ID do item': 'Item ID',
        'ID do item para descartar': 'Item ID to discard',
        'Quantidade para descartar': 'Amount to discard',
        'Pedras de evolução comuns (Fire, Water, Thunder...)': 'Common evolution stones (Fire, Water, Thunder...)',
        'Pedras de evolução comuns': 'Common evolution stones',
        'Conta': 'Account',
        'Modo Headless': 'Headless Mode',
        'Hunt atual': 'Current hunt',
        'Hunt ativa': 'Active hunt',
        'Origem': 'Origin',
        'Mapa': 'Map',
        'Escala': 'Scale',
        'Janela PR': 'PR window',
        'Rotação': 'Rotation',
        'Prêmio': 'Prize',
        'Sugestão /hunt': '/hunt suggestion',
        'Limitação ativa': 'Active limitation',
        'Sobre esta opção': 'About this option',
        'Capacidade': 'Capacity',
        'Atenção': 'Warning',
        'Modo': 'Mode',
        'Falha': 'Failed',
        'Falha ao salvar': 'Save failed',
        'Falha ao desfazer': 'Undo failed',
        'Falha ao aplicar perfil': 'Failed to apply preset',
        'Salvo às': 'Saved at',
        'Checado às': 'Checked at',
        'Volume do alerta': 'Alert volume',
        'Link do som': 'Sound link',
        'Ações rápidas': 'Quick actions',
        'Repor': 'Restock',
        'Repor itens': 'Restock items',
        'Repor bolas, poções e revives': 'Restock balls, potions and revives',
        'Repor suprimentos agora': 'Restock supplies now',
        'Mover esta conta para o modo Eco': 'Switch account to Eco Mode',
        'Ver o painel desta conta': 'Open account panel',
        'Esconder a barra (volta no menu ⋯)': 'Hide overlay bar (restore in More menu)',
        'Esconder a barra sobre o jogo': 'Hide in-game overlay bar',
        'Resgatar passe': 'Claim pass',
        'Rolar Prey': 'Roll Prey',
        'Rolar ou escolher Prey': 'Roll or choose Prey',
        'Abrir jogo embutido desta conta': 'Open embedded game for this account',
        'Inverte Eventos e Buffs/Drops de lado': 'Swap Events and Buffs/Drops sides',
        'Alterna entre 2 colunas ou 1 coluna': 'Toggle between 2 columns or 1 column',
        'Coletar das lives': 'Collect live rewards',
        'Eventos, Bosses & PvP': 'Events, Bosses & PvP',
        'Eventos, Bosses e PvP': 'Events, Bosses & PvP',
        'Seções de eventos e meta': 'Event & meta sections',
        'Torre Eterna': 'Eternal Tower',
        'Ginásios': 'Gyms',
        'PvP Meta': 'PvP Meta',
        'Safari & Místico': 'Safari & Mystic',
        'Últimos eventos': 'Recent events',
        'Eventos recentes': 'Recent events',
        'O que aparece aqui': 'Filter events here',
        'Ocultar PvP': 'Hide PvP',
        'PvP oculto': 'PvP hidden',
        'Mostrar PvP em Eventos recentes': 'Show PvP in Recent events',
        'Mostrar ou ocultar eventos e notificações da fila de PvP em Eventos recentes': 'Show or hide PvP queue events and notices in Recent events',
        'Drops e bônus': 'Drops & bonus',
        'Hunt e loja': 'Hunt & shop',
        'Avisos': 'Alerts',
        'Tudo': 'All',
        'Todas': 'All',
        'Drops & Marcos': 'Drops & Milestones',
        'Drops & Capturas': 'Drops & Catches',
        'Farm & Hunt': 'Farm & Hunt',
        'Erros': 'Errors',
        'PvP AVISO': 'PvP ALERT',
        'BÔNUS': 'BONUS',
        'ERRO LIVE': 'LIVE ERROR',
        'Inverter': 'Swap sides',
        '1 coluna': '1 column',
        'Abrir jogo': 'Open game',
        'Mostrar jogo': 'Show game',
        'Mostrar resumo': 'Show summary',
        'Ativar som': 'Unmute',
        'Silenciar': 'Mute',
        'Recarregar jogo': 'Reload game',
        'Configurar conta': 'Account settings',
        'Destacar esta conta': 'Focus this account',
        'Ocultar da grade': 'Hide from grid',
        'Aguardando dados da conta.': 'Waiting for account data.',
        'Nenhum capturado ainda': 'None caught yet',
        'Mais recente': 'Latest',
        'Sem eventos ainda.': 'No events yet.',
        'Nada com esse filtro.': 'Nothing matching this filter.',
        'Nada dessa conta ainda.': 'Nothing from this account yet.',
        'Nada desse tipo ainda nesta sessão.': 'Nothing of this type yet this session.',
        'Escolha acima o que mostrar aqui.': 'Choose above what to show here.',
        'Nenhum evento especial no período.': 'No special events in this period.',
        'Filtrar registro': 'Filter log',
        'Buscar no registro': 'Search log',
        'Alternar entre a conta escolhida e as 4 contas': 'Toggle between selected account and all 4 accounts',
        '4 contas': '4 accounts',

        // Automacao, Perfis, Hunt, Rotinas, PvP, Economia, Eventos, Prey, Sacrificio, Refino, Treinador, Leilao, Sniper, Consultor
        'As alterações são salvas automaticamente.': 'Changes are saved automatically.',
        'Alterações pendentes': 'Pending changes',
        'Alterações salvas': 'Changes saved',
        'Nenhuma confirmação do aplicativo.': 'No confirmation from app.',
        'Alteração desfeita': 'Change reverted',
        'Copiar para outras contas': 'Copy to other accounts',
        'Perfis de Farm (Presets)': 'Farm Presets',
        'Perfis de Farm': 'Farm Presets',
        'Madrugada AFK': 'Overnight AFK',
        'Outland Lucro': 'Outland Profit',
        'Manual': 'Manual',
        'Salvar perfil': 'Save preset',
        'Salvar config atual como perfil...': 'Save current config as preset...',
        'Nome do perfil customizado': 'Custom preset name',
        'Objetivo Top Catch, captura ativa, Ultra/auto e troca automática de /hunt': 'Top Catch objective, auto-catch, Ultra/auto balls and automatic /hunt switch',
        'Foco em ouro, economia de bolas, craft de Ovo Shiny, otimização de Bike/Casas e renovação de anúncios': 'Gold focus, ball savings, Shiny Egg craft, Bike/House optimization and listing renewal',
        'Foco em Shiny/h, captura com Ultra Ball, craft de Ovo Shiny e entrada no Místico': 'Shiny/h focus, Ultra Ball catch, Shiny Egg craft and auto Mystic Arena',
        'Reserva mínima alta (250k), estoque reforçado de poções e revives, standby no erro 4001': 'High min reserve (250k), boosted potion/revive stock, standby on error 4001',
        'Hunt e objetivo': 'Hunt & Objective',
        'Objetivo de farm': 'Farm objective',
        'Objetivo de coleção': 'Collection objective',
        'Completar Pokédex': 'Complete Pokédex',
        'Completar espécies': 'Complete species',
        'Bestiário': 'Bestiary',
        'Time PvP': 'PvP Team',
        'Montar Time PvP': 'Build PvP Team',
        'Trajeto (/hunt)': 'Route (/hunt)',
        'Trajeto da coleção (/hunt)': 'Collection route (/hunt)',
        'Ouro/h (/hunt)': 'Gold/h (/hunt)',
        'Ouro/h': 'Gold/h',
        'XP + captura': 'XP + catch',
        'Otimizado (XP + captura)': 'Optimized (XP + catch)',
        'Otimizado: XP + captura (/hunt)': 'Optimized: XP + catch (/hunt)',
        'Mais rápido (menor nível da hunt)': 'Fastest (lowest hunt level)',
        'Troca automática de /hunt': 'Auto-switch /hunt',
        'Acompanhamento da /hunt': '/hunt tracking',
        'Desligar': 'Off',
        'Desligado': 'Off',
        'Desligado (farm normal)': 'Off (normal farm)',
        'Modo Top Catch (semanal)': 'Top Catch Mode (weekly)',
        'Modo Top Catch': 'Top Catch Mode',
        'Bestiário (degraus 25k/50k/100k)': 'Bestiary (25k/50k/100k tiers)',
        'Montar Time PvP (até 5 slots)': 'Build PvP Team (up to 5 slots)',
        'Só avisar': 'Warn only',
        'Trocar sozinho': 'Auto-switch',
        'Trocar automaticamente': 'Auto-switch',
        'Prioridade /hunt': '/hunt priority',
        'Opções do Guia': 'Guide options',
        'Seguir opções da extensão no jogo': 'Follow in-game extension options',
        'Usar só o cálculo do Hub': 'Use Hub calculation only',
        'Híbrido (Extensão + Hub + Histórico)': 'Hybrid (Extension + Hub + History)',
        'Cálculo Otimizado': 'Optimized Calculation',
        'Cruzar com histórico real das hunts': 'Cross-reference with real hunt history',
        'Considerar Bestiário próximo de degrau': 'Factor in Bestiary near next tier',
        'Considerar faltantes de Coleção / Top Catch': 'Factor in missing Collection / Top Catch',
        'Cálculo do Hub': 'Hub calculation',
        'Extensão': 'Extension',
        'Híbrido': 'Hybrid',
        'Medido': 'Measured',
        'todas as regiões': 'all regions',
        'Desliga o acompanhamento do /hunt e o objetivo de coleção: o bot não troca nem sugere hunt sozinho': 'Disables /hunt tracking and collection objective: bot will not switch or suggest hunts automatically',
        'Só avisa quando o /hunt recomenda outro mapa': 'Only warns when /hunt recommends a different map',
        'Troca de hunt sozinho, sempre fora de combate': 'Auto-switches hunts whenever out of combat',
        'Alterna entre farm normal, Completar Pokédex, Modo Top Catch e Bestiário (degraus 25k/50k/100k).': 'Switch between normal farm, Complete Pokédex, Top Catch Mode and Bestiary (25k/50k/100k tiers).',
        'Define qual trajeto do /hunt priorizar ao escolher o próximo mapa da Pokédex ou Top Catch (XP/h, Ouro/h, Shiny/h, Otimizado: XP + captura, ou menor nível).': 'Sets which /hunt route metric to prioritize when picking the next Pokédex or Top Catch map (XP/h, Gold/h, Shiny/h, Optimized, or lowest level).',
        'Acompanha a recomendação do /hunt: só avisa ou troca de hunt sozinho, sempre no tempo exato de saída de combate.': 'Tracks /hunt recommendations: warn only or auto-switch right when out of combat.',
        'O que o /hunt deve priorizar ao recomendar hunt. "Otimizado" junta o melhor XP/h com a maior captura/h (média das duas, de 0 a 100).': 'What /hunt prioritizes when recommending maps. "Optimized" blends best XP/h and catch/h (0-100 average).',
        'A prioridade XP, Ouro, Shiny ou Otimizado é escolhida no Hub. No modo Extensão, o Guia também usa as opções de simulação e a região selecionadas no jogo.': 'XP, Gold, Shiny or Optimized priority is chosen in Hub. In Extension mode, Guide also uses in-game simulation options and region.',
        'O objetivo de coleção acima ainda troca de hunt. Escolha "Normal" ou "Desligar" para parar de vez.': 'The collection objective above still switches hunts. Set it to "Off" to stop completely.',
        'Rotinas automáticas': 'Automatic routines',
        'Regras de snipe': 'Snipe rules',
        'Captura e cura': 'Catching & healing',
        'Compras e reservas': 'Purchases & reserves',
        'Rotinas diárias e ovos': 'Daily routines & eggs',
        'Equipe e PvP': 'Team & PvP',
        'Otimização e economia': 'Optimization & economy',
        'Conexão e modo economia': 'Connection & economy mode',
        'Prioridade do /hunt': '/hunt priority',
        'Reserva': 'Reserve',
        'Raid e Showdown': 'Raid & Showdown',
        'Místico, Boss e Safari': 'Mystic, Boss & Safari',
        'PvP ranqueado': 'Ranked PvP',
        'Coleta': 'Collection',
        'Buffs': 'Buffs',
        'Canais': 'Channels',
        'Farm e hunt': 'Farm & hunt',
        'Rotinas e eventos': 'Routines & events',
        'Mercado e economia': 'Market & economy',
        'Perfis': 'Profiles',
        'Manter bolas até': 'Keep balls up to',
        'Manter poções até': 'Keep potions up to',
        'Manter revives até': 'Keep revives up to',
        'Reserva mínima de gold': 'Minimum gold reserve',
        'Alvo da Torre': 'Tower target',
        'Pontos mínimos para resgatar': 'Minimum points to redeem',
        'Teto de gold por arremesso comum (0 = sem limite)': 'Gold cap per common throw (0 = no limit)',
        'Teto por arremesso': 'Max spend per throw',
        'Rotinas': 'Routines',
        'Capturar Pokémon caídos': 'Catch fallen Pokémon',
        'O shiny é sorteado no arremesso: toda bola jogada é uma chance (funciona também no Modo Economia do jogo com 0% GPU)': 'Shiny odds roll per throw: every ball thrown is a chance (also works in game Eco Mode with 0% GPU)',
        'Usar cura e Revive do jogo': 'Use in-game auto-heal and Revive',
        'Repor itens no mercado': 'Auto-restock items in shop',
        'Resgatar o passe diário': 'Claim daily pass',
        'Rolar o Prey diário': 'Roll daily Prey',
        'Escolha do Prey': 'Prey selection',
        'Hunt atual, depois melhor hunt liberada': 'Current hunt, then best unlocked hunt',
        'Só a espécie da hunt atual': 'Current hunt species only',
        'Rolar e deixar a escolha manual': 'Roll and leave manual pick',
        'Chocar ovos da mochila nos slots livres': 'Incubate eggs in free slots',
        'Priorizar ovo': 'Prioritize egg',
        'Auto-troca para Pokémon do Dia Sazonal (Mapa)': 'Auto-swap for Seasonal Day type (Map)',
        'Auto-gestão da equipe': 'Auto-manage team',
        'Auto-gestão da equipe (teto Nv+5 exceto Starter / HP baixo / fraqueza)': 'Auto-manage team (Lv+5 cap except Starter / low HP / weakness)',
        'Poção após Revive comum': 'Potion after regular Revive',
        'Usar Poção logo após Revive normal (205 = 10% HP)': 'Use Potion right after normal Revive (205 = 10% HP)',
        'Auto-Oferenda se Depot lotar': 'Auto-Offering when Depot fills',
        'Ocultar popup de Sorteio no jogo': 'Hide Release Lottery popup in game',
        'Uma bola revelou um shiny, mas não fechou a captura e ele saiu do campo.': 'A ball revealed a shiny, but missed the capture and it fled the field.',
        'Som suave em capturas comuns (no máximo 1 a cada 0,7 s).': 'Soft sound on common catches (at most 1 every 0.7 s).',
        'Quando uma captura vai direto para a Coleção (Auto-Coleção).': 'When a catch goes straight to Collection (Auto-Collection).',
        'Outland, ovo shiny, boss e outros itens raros.': 'Outland, shiny egg, boss and other rare items.',
        'Notificar capturas desta conta no Hub (toast)': 'Notify catches for this account in Hub (toast)',
        'Notificar drops de itens desta conta no Hub (toast)': 'Notify item drops for this account in Hub (toast)',
        'Auto-evoluir espécies pendentes na Pokédex': 'Auto-evolve missing Pokédex species',
        'Preferir estágios mais fáceis no Top Catch': 'Prefer easier stages on Top Catch',
        'Ficar na fila do PvP ranqueado': 'Stay in ranked PvP queue',
        'Atualizar time de PvP automaticamente': 'Auto-update PvP team',
        'PvP: atualização automática de time ligada.': 'PvP: automatic team update enabled.',
        'PvP: atualização automática de time desligada.': 'PvP: automatic team update disabled.',
        'Mantém sempre os 5 Pokémon mais fortes da conta salvos na escalação do PvP, preservando as casas do tabuleiro.': 'Always keeps your 5 strongest Pokémon saved in the PvP lineup while preserving board positions.',
        'Monitora o poder de PvP da conta e salva automaticamente os 5 Pokémon mais fortes na escalação do PvP sempre que surgir um time superior.': 'Monitors your account PvP power and automatically saves the 5 strongest Pokémon to the PvP lineup whenever a stronger team is available.',
        'Usa as 4 vagas reservas da equipe (5 no total, sem mexer no ativo) para dividir XP em 5% por abate. Não remove quem bateu a meta se não houver substituto melhor; mantém os mais fortes upando.': 'Uses the 4 reserve team slots (5 total, never touching the active Pokémon) for 5% passive XP per kill. Never removes a Pokémon that reached its target if no better replacement is waiting; keeps the strongest leveling.',
        'Entra na fila e volta depois de cada partida, respeitando a espera do jogo. Funciona sem VIP; o resultado de cada partida vai para o registro.': 'Re-queues after every match respecting game cooldown. Works without VIP; each match result is logged.',
        'Monitor de PvP: parar a fila se começar a perder demais': 'PvP Monitor: stop queue on heavy losing streak',
        'Vitória rende mais PR do que a derrota tira (cerca de +13 e -9). O monitor calcula, com as partidas da sessão, quantas derrotas seguidas já passam do normal e para a fila antes do prejuízo crescer. Para recomeçar, desligue e ligue a fila.': 'Wins grant more PR than losses deduct (~+13 vs -9). The monitor detects unusual losing streaks from session stats and pauses queueing before losses snowball. Toggle off/on to resume.',
        'Sensibilidade do monitor de PvP': 'PvP monitor sensitivity',
        'Cauteloso (para cedo)': 'Cautious (stops early)',
        'Equilibrado': 'Balanced',
        'Tolerante (aguenta mais sequência ruim)': 'Tolerant (allows longer streak)',
        'Economizar Pokébolas': 'Save Pokéballs',
        'Pode deixar escapar shiny: o shiny é sorteado no arremesso e bola mais fraca segura menos. Desligado, todo Pokémon de nível alto recebe Ultra Ball.': 'May let shinies escape: weaker balls have lower catch rate. When off, high-level Pokémon always use Ultra Ball.',
        'Teto em gold por arremesso comum (0 = sem limite)': 'Max gold per regular throw (0 = unlimited)',
        'Otimização e Economia': 'Optimization & Economy',
        'Fabricar Ovo Shiny ao juntar 10 fragmentos': 'Craft Shiny Egg at 10 fragments',
        'Resgatar barra de Sacrifício automaticamente': 'Auto-claim Sacrifice bar',
        'Girar Oferenda com 5 Pokémon elegíveis do mesmo tipo quando o Depot estiver em alerta': 'Auto-Offering 5 matching Pokémon when Depot is near full',
        'Equipar melhor Bicicleta e otimizar Casas': 'Equip best Bike & optimize Houses',
        'Renovar anúncios do mercado antes de expirar': 'Extend market listings before expiry',
        'Eventos automáticos': 'Automatic events',
        'Inscrever automaticamente na Raid (segunda 16h)': 'Auto-enroll Raid (Mon 16:00 BRT)',
        'Enviar melhor equipe na Raid automaticamente (segunda)': 'Auto-submit best Raid team (Monday)',
        'Inscrever automaticamente no Showdown (quarta 20h)': 'Auto-enroll Showdown (Wed 20:00 BRT)',
        'Entrar no Místico automaticamente quando disponível': 'Auto-enter Mystic Arena when ready',
        'Auto-Boss na rotação das 18h BRT': 'Auto-Boss on 18:00 BRT rotation',
        'Prêmio do Auto-Boss': 'Auto-Boss reward',
        'Fragmento Mega': 'Mega Fragment',
        'Auto-Safari inteligente (6x tickets com Lure + Twitch + Kick)': 'Smart Auto-Safari (6x batch with Lure + Twitch + Kick)',
        'Reserva de Safari Tickets': 'Safari Ticket reserve',
        'Auto-Torre Eterna diária (1x/dia, 18h BRT)': 'Daily Auto-Eternal Tower (18:00 BRT)',
        'Alvo da Auto-Torre Eterna': 'Auto-Eternal Tower target',
        'Alvo seguro (auto)': 'Safe target (auto)',
        'Torre inteira 100 (10 tokens)': 'Full Tower 100 (10 tokens)',
        'Reordenar equipe automaticamente na Torre (HP e matchup)': 'Auto-reorder Tower team (HP & matchup)',
        'Evitar entrar na Torre faltando < 30 min para virar 18h': 'Avoid entering Tower < 30 min before reset',
        'Reservar Boss Tokens mínimos para Raid': 'Reserve minimum Boss Tokens for Raid',
        'Reservar Boss Tokens mínimos': 'Minimum Boss Tokens reserve',
        'Coletar recompensas de lives': 'Collect live stream rewards',
        'Contar a sequência de lives (Twitch)': 'Keep live watch streak (Twitch)',
        'Assiste os primeiros 15 min de cada live no player real da Twitch, invisível, em 160p e sem som': 'Watches the first 15 min of each Twitch stream in a hidden 160p muted player to keep watch streak',
        'Seguir automaticamente os canais das lives': 'Auto-follow live channels',
        'Seguir canais automaticamente (Twitch) e avisar na Kick': 'Auto-follow channels (Twitch) and alert on Kick',
        'Segue automaticamente na Twitch e avisa quais canais da Kick ainda faltam seguir para abrir com 1 clique pelo Hub.': 'Auto-follows on Twitch and alerts which Kick channels are not followed yet so you can open them in 1 click from the Hub.',
        'Balancear buffs das lives até a meta': 'Balance live buffs to target',
        'Sincronizar ordem dos buffs entre Kick e Twitch': 'Sync buff order across Kick & Twitch',
        'Conexão': 'Connection',
        'Ativar economia do servidor': 'Enable server economy mode',
        'Limita: corta o feed de campo no Headless e acha os caídos pelo fallback de batalha (pode perder alguns)': 'Limitation: disables Headless field feed and relies on battle fallback for fallen Pokémon (may miss some)',
        'Corta o feed de campo no servidor no modo Headless (economiza banda, mas o bot passa a achar os caídos pelos eventos de batalha e pode perder alguns; no jogo embutido o Modo Economia visual já preserva a captura com 0% GPU)': 'Reduces server field feed in Headless mode to save bandwidth (relies on battle events and may miss some fallen spawns; embedded Eco Mode keeps 100% catches at 0% GPU)',
        'Só enviar ping no modo economia': 'Ping-only economy mode',
        'Limita: pausa captura, restock, passe, prey e /hunt (mantém só a conexão viva e as lives)': 'Limitation: pauses catching, restock, pass, prey and /hunt (keeps connection & lives active)',
        'Entrar em espera no erro 4001': 'Standby on 4001 error',

        // Preferencias e limites
        'Preferências': 'Preferences',
        'Preferências da conta': 'Account preferences',
        'Preferências e limites': 'Preferences & Limits',
        'Captura e mercado': 'Catching & Shop',
        'Bola dos arremessos': 'Throw ball',
        'Automática (pelo gold)': 'Auto (by gold)',
        'Alvo bolas': 'Target balls',
        'Comprar bolas abaixo de': 'Buy balls below',
        'Alvo poções': 'Target potions',
        'Comprar poções abaixo de': 'Buy potions below',
        'Poção para comprar': 'Potion to buy',
        'Poções usadas no Auto-Heal': 'Potions used by Auto-Heal',
        'Mais econômica (gold por HP)': 'Most economical (gold per HP)',
        'Mais econômica': 'Most economical',
        'Automático (1ª marcada)': 'Auto (1st checked)',
        'Reserva mínima gold': 'Min gold reserve',
        'Alvo revives': 'Target revives',
        'Comprar revives abaixo de': 'Buy revives below',
        'Meta por buff (lives)': 'Target per buff (lives)',
        'Pacote das lives': 'Live reward bundle',
        'Inteligente (preenche a meta)': 'Smart (fill to target)',
        'Mais barato (1h)': 'Cheapest (1h)',
        'Maior que couber (até 10h)': 'Largest that fits (up to 10h)',
        '30 min (só manter ligado)': '30 min (keep active)',
        '24 horas (1 dia por buff)': '24 hours (1 day per buff)',
        '48 horas (2 dias por buff)': '48 hours (2 days per buff)',
        '72 horas (3 dias por buff)': '72 hours (3 days per buff)',
        '168 horas (7 dias por buff)': '168 hours (7 days per buff)',
        'Canais extras Twitch': 'Extra Twitch channels',
        'Canais extras Kick': 'Extra Kick channels',
        'Buffs padrão na Twitch': 'Default Twitch buffs',
        'Buffs padrão na Kick': 'Default Kick buffs',
        'Captura (+15%)': 'Catch (+15%)',
        'estacam com Twitch': 'stack with Twitch',
        'vazio = usa as do jogo': 'blank = use in-game defaults',
        'Salvar alterações': 'Save changes',
        'Buscar configuração': 'Search settings',
        'Nenhuma configuração encontrada.': 'No matching setting found.',
        'Ex.: reserva de gold': 'e.g. gold reserve',
        '35% do alvo': '35% of target',

        // Help tooltips (hub-ui.js)
        'Liga a cura automática e o Revive do próprio jogo, com as poções marcadas mais abaixo.': 'Enables in-game auto-heal and Revive using the potions checked below.',
        'Compra bolas, poções e revives no mercado quando ficam abaixo dos alvos, sem passar da reserva mínima de gold.': 'Buys balls, potions and revives when below thresholds without spending below min gold reserve.',
        'Resgata a recompensa diária do passe assim que libera.': 'Claims the daily pass reward as soon as it unlocks.',
        'Rola o Prey diário automaticamente.': 'Automatically rolls the daily Prey.',
        'Coloca ovos da mochila nos slots livres da chocadeira automaticamente (prioridade: Shiny > P4 > P3 > P2).': 'Places eggs from bag into free incubator slots automatically (priority: Shiny > P4 > P3 > P2).',
        'Em hunts do Mapa (fora da Outland), troca automaticamente para o Pokémon saudável da equipe do tipo do Dia Sazonal (2x dano e 1/4 recebido), respeitando teto Nv+5.': 'On Map hunts (outside Outland), swaps to a healthy team Pokémon matching the Seasonal Day type (2x dmg dealt, 1/4 taken), respecting Lv+5 cap.',
        'Gerencia trocas automáticas na equipe ao atingir teto Nv+5 (exceto Starter), com HP <= 25% sem poção ou em desvantagem elemental forte.': 'Auto-swaps active Pokémon at Lv+5 cap (except Starter), <=25% HP with no potions, or heavy type disadvantage.',
        'Usa uma poção imediatamente após um Revive normal (que devolve só 10% do HP) quando o HP ativo estiver abaixo de 40%.': 'Uses a potion right after a normal Revive (10% HP) whenever active HP is below 40%.',
        'Evolui automaticamente espécies prontas na equipe/coleção que ainda faltam na Pokédex.': 'Automatically evolves ready Pokémon in team/collection that are missing from Pokédex.',
        'No foco Mais rápido, usa o estágio mais fácil para desempatar hunts do mesmo nível. Nos outros focos, prioriza o estágio mais fácil na rota.': 'In Fastest focus, prefers easier stages to break level ties. In other focuses, prefers easier stages on route.',
        'Assiste Twitch e Kick em protocolo leve (sem vídeo, ~40 lives para 4 contas) e resgata as recompensas.': 'Watches Twitch & Kick via lightweight protocol (no video, ~40 streams across 4 accounts) and claims rewards.',
        'Assiste os primeiros 15 min de cada live no player real da Twitch, invisível, em 160p e sem som, para contar a sequência.': 'Watches first 15 min of each Twitch stream in a hidden 160p muted player to maintain streak.',
        'Aplica a meta de forma independente na Kick e na Twitch: cada plataforma completa os próprios buffs na ordem (XP, depois Captura, depois Shiny) sem travar a outra.': 'Applies targets independently on Kick and Twitch: each platform completes XP, Catch, then Shiny without blocking the other.',
        'Opcional: quando marcado junto com o gestor inteligente, faz uma plataforma aguardar a outra bater a meta do buff atual antes de avançar para o próximo.': 'Optional: keeps Kick and Twitch synchronized on each buff tier before advancing to the next.',
        'Com a economia ligada, só mantém a conexão viva e as lives. Pausa captura, restock, passe, prey e /hunt.': 'In Ping-only mode, keeps connection & streams alive while pausing catching, restock, pass, prey and /hunt.',
        'Quando o servidor devolve o erro 4001 (sessão em outro lugar), espera em vez de reconectar sem parar.': 'When server returns error 4001 (logged in elsewhere), pauses instead of reconnecting endlessly.',
        'Quantas bolas manter na mochila. O restock completa até esse número.': 'Target ball count to keep in bag. Restock buys up to this amount.',
        'Quantas poções manter. 0 desliga a compra de poções.': 'Target potion count to keep. 0 disables buying potions.',
        'Quantos revives manter. 0 desliga a compra.': 'Target revive count to keep. 0 disables buying revives.',
        'Quando as bolas caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.': 'Triggers ball restock when below this amount. Blank uses 35% of target.',
        'Quando as poções caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.': 'Triggers potion restock when below this amount. Blank uses 35% of target.',
        'Quando os revives caírem abaixo deste número, o bot compra até o alvo. Vazio usa 35% do alvo.': 'Triggers revive restock when below this amount. Blank uses 35% of target.',
        'O restock nunca deixa o gold abaixo deste valor.': 'Restock never spends gold below this reserve.',
        'Fabrica automaticamente um Ovo Shiny sempre que juntar 10 fragmentos.': 'Automatically crafts a Shiny Egg whenever you collect 10 fragments.',
        'Resgata automaticamente a barra de Sacrifício ao atingir >= 50 pontos (sem boost ativo).': 'Automatically claims Sacrifice bar at >= 50 pts (when no boost is active).',
        'Gira com cinco Pokémon elegíveis do mesmo tipo quando o Depot estiver em alerta ou cheio.': 'Runs Offering with 5 eligible same-type Pokémon when Depot is near full.',
        'Equipa automaticamente a melhor Bicicleta e otimiza o uso das Casas.': 'Automatically equips the best Bike and optimizes Houses.',
        'Pede um dia extra quando faltam menos de seis horas e o saldo cobre a diária acima da reserva.': 'Extends market listings with < 6h left when gold above reserve covers the daily fee.',
        'Inscreve a conta na janela da edição informada pelo jogo se houver Boss Token.': 'Enrolls account during the Raid registration window if a Boss Token is available.',
        'Sugere e envia uma equipe na janela da edição quando ainda não há uma equipe salva.': 'Builds and submits a Raid team during registration when none is saved yet.',
        'Inscreve automaticamente a conta no Showdown semanal (quarta 20h).': 'Automatically enrolls account in weekly Showdown (Wed 20:00 BRT).',
        'Entra automaticamente no Místico quando estiver disponível.': 'Automatically enters Mystic Arena when available.',
        'Na rotação diária das 18h BRT, ativa o Auto-Boss na maior região desbloqueada com o prêmio escolhido (Fragmento Mega, TM ou Tickets).': 'At 18:00 BRT daily rotation, activates Auto-Boss on highest unlocked region with chosen prize.',
        'Ajusta o lote de Safari à duração dos bônus Shiny e respeita a reserva de tickets.': 'Matches Safari batch size to active Shiny buff duration while keeping ticket reserve.',
        'Quantas horas guardar de cada buff das lives.': 'Target hours to stockpile for each live buff.',
        'Qual pacote de recompensa comprar com os pontos das lives.': 'Which reward bundle to buy with live watch points.',

        // Prey, Auto-Colecao, Sacrificio, Refino, Treinador, Leilao, Sniper, Consultor
        'Prey por Região & Auto-Coleção': 'Prey by Region & Auto-Collection',
        'Prey por Região': 'Prey by Region',
        'Prey e Auto-Coleção': 'Prey & Auto-Collection',
        'Cartela 1': 'Card 1',
        'Cartela 2': 'Card 2',
        'Cartela do Prey': 'Prey card',
        'Aplicar Prey': 'Apply Prey',
        'Editor de Auto-Coleção & Auto-Venda Depot': 'Auto-Collection & Depot Auto-Sell Editor',
        'A Auto-Coleção guarda Pokémon que atendem a pelo menos um critério. A regra pode mover Pokémon que já estão no Depot.': 'Auto-Collection keeps Pokémon matching at least one rule. Applying can move matching Pokémon already in Depot.',
        'Lendário': 'Legendary',
        'Usar nota potencial': 'Use potential rating',
        'Auto-Venda Depot': 'Depot Auto-Sell',
        'Potência mín.': 'Min power',
        'Qualidade mín.': 'Min quality',
        'Nota mín. (0 desliga)': 'Min score (0 = off)',
        'Nota mín.': 'Min score',
        'Nota mínima, por exemplo 3,5': 'Minimum score, e.g. 3.5',
        'P mín.': 'Min P',
        'Potência mínima': 'Minimum power',
        'IV mín.': 'Min IV',
        'IV mínimo por atributo': 'Minimum IV per stat',
        'Soma mínima dos IVs': 'Minimum IV sum',
        'Prévia da coleção': 'Preview collection',
        'Aplicar': 'Apply',
        'Aplicar nas 4 contas': 'Apply to all 4 accounts',
        'Sacrifício, Refino & Utilidades': 'Sacrifice, Refine & Utilities',
        'Sacrifício, Refino e Utilidades': 'Sacrifice, Refine & Utilities',
        'Sacrifício & Oferenda (5/5)': 'Sacrifice & Offering (5/5)',
        'Sacrifício': 'Sacrifice',
        'Sacrificar elegíveis': 'Sacrifice eligible',
        'Sacrificar': 'Sacrifice',
        'Usar Osso (+20% XP)': 'Use Bone (+20% XP)',
        'Quantidade de Ossos': 'Bone quantity',
        'Só monotipo': 'Monotype only',
        'Girar Oferenda (5/5)': 'Roll Offering (5/5)',
        'Conecte a conta para ver bicicletas e casas.': 'Connect account to view bikes and houses.',
        'Equipar melhor': 'Equip best',
        'Fabricar Bike': 'Craft Bike',
        'Refino Cúbico (500 * n^3) & Nível': 'Cubic Refine (500 * n^3) & Level',
        'Conecte a conta para calcular o próximo refino ótimo.': 'Connect account to calculate next optimal refine.',
        'Ativar Mega': 'Activate Mega',
        'Número da Pokédex para Mega': 'Pokédex number for Mega',
        'Reduzir nível': 'Lower level',
        'Nível alvo para reduzir': 'Target level to lower to',
        'Aplicar TM': 'Apply TM',
        'ID do TM': 'TM ID',
        'ID do item TM': 'TM item ID',
        'Limpeza Rápida de Emergência': 'Emergency Quick Clean',
        'Limpar Depot': 'Clean Depot',
        'Oferenda Tudo': 'Offer All',
        'Oferenda Protegidos': 'Offer Protected',
        'CSV: Sessão': 'CSV: Session',
        'CSV: Pokémon (Servidor)': 'CSV: Pokémon (Server)',
        'Tipo de relatório CSV': 'CSV report type',
        'Abrir caixa': 'Open box',
        'ID da caixa': 'Box ID',
        'Fabricar Stone': 'Craft Stone',
        'Tipo da Shiny Stone': 'Shiny Stone type',
        'Treinador (Exp. Share, Casas e Equipe)': 'Trainer (Exp. Share, Houses & Team)',
        'Treinador': 'Trainer',
        'Ativar treinador automático': 'Enable Auto-Trainer',
        'Equipa Exp. Share, preenche Casas, rotaciona reservas da Equipe (5% XP) e evolui automaticamente.': 'Equips Exp. Share, fills Houses, rotates Team reserve slots (5% XP) and auto-evolves.',
        'Usar Exp. Share': 'Use Exp. Share',
        'Usar Casas': 'Use Houses',
        'Rotacionar Equipe (5% XP)': 'Rotate Team (5% XP)',
        'Puxar da Coleção': 'Pull from Collection',
        'Auto-Evoluir': 'Auto-Evolve',
        'Alvo da Coleção': 'Collection Target Level',
        'Estratégia da fila': 'Queue strategy',
        'Escadinha (sobe em degraus iguais)': 'Staircase (levels in equal steps)',
        'Sequencial (1 até o alvo, depois próximo)': 'Sequential (max one to target, then next)',
        'Degrau (níveis por rodada)': 'Step (levels per round)',
        'Buscar Pokémon': 'Search Pokémon',
        'Buscar Pokémon para treinar': 'Search Pokémon to train',
        'Nível alvo': 'Target level',
        'Treino mín.': 'Min train',
        'Treino máx.': 'Max train',
        'Nível mínimo de treino': 'Minimum training level',
        'Nível máximo de treino': 'Maximum training level',
        'Equipe': 'Team',
        'Coleção': 'Collection',
        'Na fila': 'In queue',
        'Concluído': 'Completed',
        'Na Casa': 'In House',
        'Todos já estão na fila': 'All are already queued',
        'Conecte para listar Pokémon': 'Connect to list Pokémon',
        'Nenhum Pokémon na fila de treino. Escolha um acima e defina o nível alvo.': 'No Pokémon in training queue. Pick one above and set target level.',
        'Leilão dos Banidos': 'Banned Auction',
        'Leilão': 'Auction',
        'Buscar lotes': 'Fetch lots',
        'Buscar Pokémon no leilão': 'Search Pokémon in auction',
        'Lote do leilão': 'Auction lot',
        'Escolher lote': 'Select lot',
        'Ativar lances': 'Enable auto-bid',
        'Teto em Gemas': 'Max Gems',
        'Lance total máximo em Gemas': 'Maximum total bid in Gems',
        'Gold 0 · Gemas 0': 'Gold 0 · Gems 0',
        'Ocultar janela de "Sorteio da Liberação" na tela do jogo': 'Hide "Release Draw" popup inside game screen',
        'Ação indisponível. Confira a conexão, o lote e o teto.': 'Action unavailable. Check connection, lot and cap.',
        'Sniper do Mercado': 'Market Sniper',
        'Sniper do Mercado (Gold e Gemas)': 'Market Sniper (Gold & Gems)',
        'Ativar Sniper do Mercado': 'Enable Market Sniper',
        'Buscar agora': 'Scan now',
        'Reserva Gemas': 'Gem reserve',
        'Editando regra do Sniper': 'Editing Sniper rule',
        'Tipo de alvo': 'Target type',
        'Item': 'Item',
        'Só Shiny': 'Shiny only',
        'Gemas': 'Gems',
        'Moeda': 'Currency',
        'Auto-comprar': 'Auto-buy',
        'Salvar regra': 'Save rule',
        'Cancelar edição': 'Cancel edit',
        'Buscar item por nome ou #ID': 'Search item by name or #ID',
        'Nome do item no mercado': 'Market item name',
        'Buscar Pokémon (vazio = qualquer)': 'Search Pokémon (blank = any)',
        'Espécie do Pokémon (opcional)': 'Pokémon species (optional)',
        'Qualquer Pokémon': 'Any Pokémon',
        'Preço máx.': 'Max price',
        'Preço máximo por unidade': 'Maximum unit price',
        'Quantidade máxima a comprar (0 = sem limite)': 'Max quantity to buy (0 = unlimited)',
        'Quantidade máxima': 'Max quantity',
        'Nenhuma regra de snipe criada. Escolha Item ou Pokémon, moeda e preço máximo acima.': 'No snipe rules yet. Pick Item or Pokémon, currency and max price above.',
        'Editar': 'Edit',
        'Alternar compra automática / só avisar': 'Toggle auto-buy / alert only',
        'Não comprou': 'Not bought',
        'Sem resultado': 'No result',
        'Consultor de Economia': 'Economy Advisor',
        'Ativar consultor': 'Enable advisor',
        'Meus Anúncios & Wiki Economia': 'My Listings & Economy Wiki',
        'Cancelar Undercuts': 'Cancel Undercuts',
        'Cotar Lote': 'Price Batch',
        'Mercado': 'Market',
        'Evoluir': 'Evolve',
        'Guardar': 'Keep',
        'Vender': 'Sell',
        'Anunciar': 'List',
        'Conecte a conta para ver seus anúncios no mercado.': 'Connect account to see your market listings.',
        'Nenhum anúncio próprio ativo encontrado.': 'No active own listings found.',
        'Base local vazia': 'Local database empty',
        'Junta as vendas do histórico global do mercado numa base no seu PC (compartilhada entre as contas) e compara com depot, sacrifício e evolução. É só sugestão: nada é vendido sozinho.': 'Collects global market history into a local database (shared across accounts) and compares with depot, sacrifice and evolution. Suggestion only: nothing auto-sells.',
        'Itens da mochila': 'Bag items',
        'média de 7 dias do mercado': '7-day market average',
        'Decidir o destino dos Pokémon que dropam': 'Auto-decide fate of dropped Pokémon',
        'Só mostrar': 'Show only',
        'A venda automática do depot do jogo está ligada: ela vende na captura, antes do Hub decidir. Só passa por aqui o que a autocoleção do jogo segurar.': 'In-game Depot Auto-Sell is on: it sells on catch before Hub decides. Only Pokémon kept by auto-collection reach here.',
        'Olha só os Pokémon que caírem depois de ligar. Considera a evolução final sem mega e até o nível 2.500. Nunca mexe em equipe, coleção, casa, Exp. Share, fila do Treinador ou inicial.': 'Only evaluates newly caught Pokémon after enabling. Considers final non-mega evolution up to Lv 2,500. Never touches team, collection, house, Exp. Share, Trainer queue or starter.',
        'Guardar se a nota final for ≥': 'Keep if final score >=',
        'Guardar se a final vender ×': 'Keep if final sells for x',
        'Quantas vezes o valor de hoje a forma final precisa vender (já tirando as pedras). 0 desliga.': 'Multiplier vs today value needed for final evolution (minus stone costs). 0 disables.',
        'O resto': 'Everything else',
        'Deixar no depot': 'Leave in depot',
        'Vender no depot': 'Sell in depot',
        'Anunciar no mercado quando compensa': 'List on market when profitable',
        'Preço (% da média)': 'Price (% of avg)',
        'Dias de anúncio': 'Listing days',
        'Lucro mín. sobre o depot (%)': 'Min profit vs depot (%)',
        'Confiança mínima': 'Min confidence',
        'Média': 'Medium',
        'Anúncios por hora': 'Listings per hour',
        'Vale para as 4 contas': 'Applies to all 4 accounts',
        'Filtrar sugestões de Pokémon': 'Filter Pokémon suggestions',
        'Como agir': 'Action mode',
        'Mostrar mais': 'Show more',
        'Mostrar todos': 'Show all',
        'Mostrar menos': 'Show less',
        'Consultor desligado nesta conta.': 'Advisor disabled on this account.',
        'aguardando a 1ª leitura': 'waiting for 1st scan',
        'Montando a lista...': 'Building list...',
        'Nenhum Pokémon fora da equipe para avaliar.': 'No Pokémon outside team to evaluate.',
        'Carregando o catálogo de espécies do jogo...': 'Loading in-game species catalog...',
        'sugestão': 'suggestion',
        'não enviado': 'not sent',

        // Alertas e Sons (Notificacoes / Lives)
        'Alertas': 'Alerts',
        'Configurar notificações': 'Notification settings',
        'Tocar sons de alerta': 'Play alert sounds',
        'Tocar som': 'Play sound',
        'Aviso dentro do Hub': 'In-Hub toast',
        'Aviso do Windows quando o Hub não está em foco': 'Windows alert when Hub is unfocused',
        'Guardar na lista do sino (aba Notificações)': 'Keep in bell list (Notifications tab)',
        'Volume geral (escala todos os alertas)': 'Master volume (scales all alerts)',
        'Tipo de aviso': 'Notification type',
        'Filtrar por conta': 'Filter by account',
        'Shiny visto e não capturado': 'Shiny seen & missed',
        'Som': 'Sound',
        'Som escolhido': 'Custom sound',
        'Uma bola revelou um shiny, mas não fechou a captura e ele saiu do campo com o corpo.': 'A ball revealed a shiny, but failed to catch and it fled.',
        'Som padrão': 'Default sound',
        '· trocar som': '· change sound',
        'Usar link': 'Use link',
        'Padrão': 'Default',
        'Voltar para o som padrão': 'Reset to default sound',
        'Testar com este volume': 'Test at this volume',
        'Cole um link do myinstants.com ou de um arquivo .mp3': 'Paste a myinstants.com link or .mp3 URL',
        'Cole um link primeiro.': 'Paste a link first.',
        'Baixando o som...': 'Downloading sound...',
        'Voltou para o som padrão.': 'Reverted to default sound.',
        'Shiny capturado': 'Shiny caught',
        'Uma das contas capturou um shiny.': 'One of your accounts caught a shiny.',
        'Captura': 'Catch',
        'Um "plim" baixinho a cada captura comum (no máximo um a cada 0,7 s). Shiny tem som próprio.': 'A soft chime per normal catch (max once every 0.7s). Shinies use their own sound.',
        'Pokémon na Coleção': 'Pokémon for Collection',
        'Quando um Pokémon capturado vai direto para a Coleção (Auto-Coleção).': 'When a caught Pokémon is sent straight to Collection (Auto-Collection).',
        'Drop raro': 'Rare drop',
        'Item raro caiu (Outland, ovo shiny, boss e parecidos).': 'Rare item dropped (Outland, shiny egg, boss, etc.).',
        'Erro na conta': 'Account error',
        'Falha de sessão, desconexão ou erro do bot.': 'Session failure, disconnect or bot error.',
        'Caixinha +50 na live': '+50 Chest on live',
        'Caixinha da Twitch liberada para resgatar.': 'Twitch +50 Chest ready to claim.',
        'Voto diário liberado': 'Daily vote available',
        'O Vote & Ganhe do IdleHub.io liberou.': 'IdleHub.io Vote & Earn is ready.',
        'Voto diário': 'Daily vote',
        'Voto diário liberado. Vote pelo jogo, no menu Vote & Ganhe.': 'Daily vote ready. Vote in-game via Vote & Earn menu.',
        'Outros avisos': 'Other notices',
        'Desligue os tipos que incomodam. "Hub" é o aviso dentro do app; "Windows" aparece quando o Hub não está em foco.': 'Turn off unwanted types. "Hub" is an in-app alert; "Windows" shows when Hub is unfocused.',
        'Rotina do bot': 'Bot routine',
        'Troca de hunt, centro médico, equipe curada, Pokédex, Top Catch e "/hunt recomenda".': 'Hunt switches, Pokémon Center, team healed, Pokédex, Top Catch and "/hunt recommends".',
        'Avisos da conta': 'Account alerts',
        'Aviso da conta': 'Account alert',
        'Sessão, combate, desconexão, falhas e limites.': 'Session, combat, disconnect, failures and limits.',
        'Bônus, cookies, sincronização e erros da Twitch/Kick.': 'Rewards, cookies, sync and Twitch/Kick errors.',
        'Raid e Showdown fechando': 'Raid & Showdown closing',
        'Raid Gigantamax (segunda 16h) e Showdown (quarta 20h), só se a conta não estiver inscrita.': 'Gigantamax Raid (Mon 16:00 BRT) and Showdown (Wed 20:00 BRT), only if not enrolled.',
        'Capacidade crítica': 'Critical capacity',
        'Depósito ou Coleção passando de 95%.': 'Depot or Collection above 95%.',
        'Garantia de Lure ativada.': 'Lure pity guarantee triggered.',
        'Ginásio perdido': 'Gym lost',
        'O bônus de ginásio caiu.': 'Your gym bonus dropped.',
        'Personalizar notificações de Drops & Capturas': 'Customize Drops & Catches notifications',
        'Escolha quais categorias de itens notificam (Stones comuns ficam ocultas por padrão) e destaque capturas inéditas.': 'Choose which item categories notify (common Stones hidden by default) and highlight new species catches.',
        'Notificar também drops comuns das categorias marcadas': 'Also notify common drops from checked categories',
        'Notificar capturas de espécie nova (Pokédex / Top Catch)': 'Notify new species catches (Pokédex / Top Catch)',
        'Sempre notificar estes itens (separados por vírgula)': 'Always notify these items (comma-separated)',
        'Ex: Ovo Shiny, Fire Stone, Master Ball': 'e.g. Ovo Shiny, Fire Stone, Master Ball',

        // Conexoes, Lives, Celular e Jornada
        'Contas vinculadas': 'Linked accounts',
        'Perfil externo do Chrome, Edge ou Brave (opcional)': 'External Chrome, Edge or Brave profile (optional)',
        'Colar sessão': 'Paste session',
        'Recarregar sessão': 'Reload session',
        'Limpar cache embutido': 'Clear embedded cache',
        'Cole abaixo o token de sessão da Twitch (auth-token) e/ou da Kick (session_token):': 'Paste your Twitch (auth-token) and/or Kick (session_token) session token below:',
        'Cole abaixo o código da sessão copiado do navegador ou de outro computador:': 'Paste the session code copied from your browser or another computer below:',
        'Escolha um buff diferente por live abaixo (salva na hora):': 'Pick a custom buff per stream below (saves immediately):',
        'Lembrar de visitar o chat a cada 20 min': 'Remind me to visit chat every 20 min',
        'Conectar Twitch': 'Connect Twitch',
        'Conectar Kick': 'Connect Kick',
        'Salvar tokens': 'Save tokens',
        'Importar': 'Import',
        'Recompensas da conta': 'Account rewards',
        'Minutos assistidos': 'Minutes watched',
        'Baús +50': '+50 Chests',
        'Resgates': 'Redeemed',
        'Canais e chat': 'Channels & chat',
        'Abrir Lives Oficiais': 'Open Official Streams',
        'Abrir chat': 'Open chat',
        'Abrir live': 'Open stream',
        'Aguardando canais da conta.': 'Waiting for account channels.',
        'Padrão da plataforma': 'Platform default',
        'Só XP (+15%)': 'XP only (+15%)',
        'Só Captura (+15%)': 'Catch only (+15%)',
        'Só Shiny (+15%)': 'Shiny only (+15%)',
        'Todos (XP + Cap + Shiny)': 'All (XP + Catch + Shiny)',
        'Não resgatar (só pts)': 'Hold (pts only)',
        'XP + Captura': 'XP + Catch',
        'Captura + Shiny': 'Catch + Shiny',
        'Gestor Inteligente de Buffs ligado': 'Smart Buff Manager enabled',
        'Nenhum buff marcado': 'No buff selected',
        '✓ Todos na meta': '✓ All at target',
        'não coletado': 'not collected',
        'não coleta': 'not collecting',
        'sem conta': 'no account',
        'sem buff': 'no buff',
        'sem': 'none',
        'Azul': 'Blue',
        'Destaque azul': 'Blue accent',
        'Ciano': 'Cyan',
        'Destaque ciano': 'Cyan accent',
        'Violeta': 'Violet',
        'Destaque violeta': 'Violet accent',
        'Rosa': 'Pink',
        'Destaque rosa': 'Pink accent',
        'Esmeralda': 'Emerald',
        'Destaque esmeralda': 'Emerald accent',
        'Laranja': 'Orange',
        'Destaque laranja': 'Orange accent',
        'Vermelho': 'Red',
        'Destaque vermelho': 'Red accent',
        'Amarelo': 'Yellow',
        'Destaque amarelo': 'Yellow accent',
        'Lima': 'Lime',
        'Destaque lima': 'Lime accent',
        'Turquesa': 'Teal',
        'Destaque turquesa': 'Teal accent',
        'Magenta': 'Magenta',
        'Destaque magenta': 'Magenta accent',
        'Ardósia': 'Slate',
        'Destaque ardósia': 'Slate accent',
        'Guardado desta conta': 'Saved for this account',
        'próximo': 'next',
        'Cada plataforma com o buff ativo soma +15%': 'Each active platform adds +15%',
        'Quanto de cada buff das lives já foi assistido, perto da meta': 'Watch progress for each live buff toward target',
        'Resgatar +50': 'Claim +50',
        'Resgatar agora': 'Claim now',
        'Caixinha +50 detectada (resgate automático em andamento)': '+50 Chest detected (auto-claiming in progress)',
        'Caixinha +50 disponível: clique em Resgatar +50': '+50 Chest available: click Claim +50',
        'Resgata a caixinha +50 direto daqui, sem abrir o chat. Se a Twitch recusar, abre o chat leve como plano B.': 'Claims the +50 chest right here without opening chat. Falls back to light chat if Twitch refuses.',
        'Falha ao resgatar a caixinha.': 'Failed to claim +50 chest.',
        'Esta conta segue o canal na Twitch.': 'This account follows the channel on Twitch.',
        'Esta conta segue o canal na Kick.': 'This account follows the channel on Kick.',
        'Esta conta ainda não segue este canal na Kick.': 'This account does not follow this channel on Kick yet.',
        'Sem follow': 'Not following',
        'Seguir': 'Follow',
        'Seguir agora': 'Follow now',
        'Abrir Lives': 'Open Lives',
        'Abre o canal da Kick no Hub para você clicar em Seguir. Ao fechar, o status atualiza sozinho.': 'Opens the Kick channel inside the Hub so you can click Follow. Status refreshes automatically when closed.',
        'Lucro líquido total na sessão': 'Total net profit this session',
        'XP total ganho na sessão': 'Total XP gained this session',
        'Zerar sessão do Hub e do jogo, capturas do jogo e eventos desta conta': 'Reset Hub and game session, game catches, and events for this account',
        'Zerar sessão do Hub e do jogo, capturas e eventos desta conta': 'Reset Hub and game session, catches, and events for this account',
        'Zerar sessão do Hub e do jogo, capturas e eventos de todas as 4 contas': 'Reset Hub and game session, catches, and events for all 4 accounts',
        'Zerar todas': 'Reset all',
        'Zerar': 'Reset',
        'Zera os contadores, drops, eventos do Hub, a sessão do jogo e as capturas do jogo desta conta. Isso não pode ser desfeito.': 'Resets counters, drops, Hub events, game session, and game captures for this account. This cannot be undone.',
        'Zera os contadores, drops, eventos do Hub, a sessão do jogo e as capturas do jogo das 4 contas. Isso não pode ser desfeito.': 'Resets counters, drops, Hub events, game session, and game captures for all 4 accounts. This cannot be undone.',
        'Zerar sessão (4 contas)': 'Reset session (4 accounts)',
        'Sessão zerada': 'Session reset',
        'Contadores, eventos do Hub, sessão e capturas do jogo zerados.': 'Counters, Hub events, game session, and game captures cleared.',
        'Contadores, eventos do Hub, sessão e capturas do jogo zerados nas 4 contas.': 'Counters, Hub events, game session, and game captures cleared for all 4 accounts.',
        'Volume do jogo': 'Game volume',
        'Volume apenas dos sons e notificações dentro do jogo PokeIdle': 'Volume for in-game PokeIdle sounds and notifications only',
        'Usar cores apenas para notificações e eventos': 'Use account colors only for notifications and events',
        'Cor de destaque da interface': 'Interface accent color',
        'Assistindo no player real da Twitch (invisível, sem som) para a live contar na sequência.': 'Watching in hidden muted Twitch player so stream counts toward streak.',
        '✓ Sequência': '✓ Streak',
        '! Sequência': '! Streak',
        'Bônus de': 'Bonus of',

        // Celular / Mobile Sync
        'Celular (Android & Sincronização LAN)': 'Mobile (Android & LAN Sync)',
        'Configurar celular': 'Mobile setup',
        'Ligar servidor Celular': 'Start Mobile server',
        'Servidor Celular desligado.': 'Mobile server stopped.',
        'Servidor Celular ativo na rede Wi-Fi!': 'Mobile server active on Wi-Fi!',
        'Servidor Celular ativo na rede Wi-Fi (clique para ver QR Code e PIN)': 'Mobile server active on Wi-Fi (click for QR Code & PIN)',
        'Ativo na rede Wi-Fi': 'Active on Wi-Fi',
        'Novo PIN / QR': 'New PIN / QR',
        'Novo PIN e QR Code gerados.': 'New PIN & QR Code generated.',
        'PIN de pareamento (6 dígitos)': 'Pairing PIN (6 digits)',
        'Link do QR (Instalador + Controle Remoto)': 'QR Link (Installer + Remote Control)',
        'URL local na rede Wi-Fi': 'Local Wi-Fi URL',
        'Aponte a câmera do celular para escolher entre': 'Point your phone camera to choose between',
        'Instalação automática no Android': 'Automatic Android setup',
        '(baixa direto do PC e puxa as 4 sessões) ou': '(downloads straight from PC and pulls all 4 sessions) or',
        'Android em 1 passo (sem depender do GitHub)': '1-step Android setup (no GitHub needed)',
        'Ligue o servidor acima, instale o Termux (F-Droid) no celular e cole o comando direto da sua rede Wi-Fi:': 'Start the server above, install Termux (F-Droid) on Android and paste this command over your Wi-Fi:',
        'Instale o Termux (F-Droid), cole este comando curto (baixa direto do seu PC, ja pareia e puxa as 4 sessoes):': 'Install Termux (F-Droid) and paste this short command (downloads from your PC, pairs & imports all 4 sessions):',
        'Depois de instalado uma vez, sempre que quiser rodar no celular digite apenas': 'Once installed, whenever you want to run it on mobile just type',
        'no Termux e abra': 'in Termux and open',
        'no Chrome.': 'in Chrome.',
        'Backup Offline (sem Wi-Fi / importar JSON do celular)': 'Offline Backup (no Wi-Fi / import mobile JSON)',
        'Copiar pacote + Pausar PC': 'Copy bundle + Pause PC',
        'Copiar pacote sem pausar': 'Copy bundle without pausing',
        'Importar JSON para o PC': 'Import JSON to PC',
        'Cole aqui o JSON exportado do celular para importar no PC...': 'Paste JSON exported from mobile here to import to PC...',
        'Sincronização entre o PC e o Android para todas as contas.': 'Sync between PC and Android across all accounts.',
        'Confirmar Modo Eco': 'Confirm Eco Mode',
        'Veja o que acontece com cada jogo embutido ao confirmar.': 'Review what happens to each open embedded game before confirming.',
        'Nenhum jogo embutido está aberto.': 'No embedded game is open.',
        'permanece pausada': 'remains paused',
        'o jogo fecha e a conta precisa ser conectada': 'game closes and account needs reconnecting',

        // Jornada PokeNex
        'Consulte a caça automática da sua Jornada e receba alertas.': 'Check your Journey auto-hunt status and get alerts.',
        'Sem vínculo.': 'Not linked.',
        'Endereço HTTPS do PokeNex': 'PokeNex HTTPS URL',
        'Token de leitura da Jornada': 'Journey read token',
        'Atualizar': 'Refresh',
        'Em exploração': 'Exploring',
        'Caça pausada': 'Hunt paused',
        'Nenhuma caça automática para mostrar': 'No auto-hunt to display',
        'Último progresso em': 'Last progress at',
        'Resumo da caça': 'Hunt summary',

        // Modais: Copiar configs, Editar conta, Registro, Ficha Shiny, Shinies servidor, Atalhos
        'Contas e conexões': 'Accounts & Connections',
        'Editar conta': 'Edit account',
        'Copiar configurações': 'Copy settings',
        'Substitui nas contas escolhidas apenas os blocos marcados abaixo.': 'Overwrites only the checked sections on the selected target accounts.',
        'Automação geral (rotinas, limites, objetivo e lives)': 'General automation (routines, limits, objective & lives)',
        'Treinador automático (Exp. Share, Casas, Equipe e Coleção, sem fila)': 'Auto Trainer (Exp. Share, Houses, Team & Collection, without queue)',
        'Consultor de Economia, Destino dos drops e filtros de alerta': 'Economy Advisor, Drop Routing & alert filters',
        'Marcar todas': 'Select all',
        'Desmarcar todas': 'Unselect all',
        'Farm e captura': 'Farm & catching',
        'Compras e limites': 'Shopping & limits',
        'Sniper do Mercado (regras, reservas e intervalo)': 'Market Sniper (rules, reserves & interval)',
        'O que copiar': 'What to copy',
        'Contas de destino': 'Target accounts',
        'Registro de eventos': 'Event log',
        'Últimos shinies do servidor': 'Recent server Shinies',
        'Shinies do servidor': 'Server Shinies',
        'Shiny no servidor': 'Server Shiny',
        'Ficha do Shiny': 'Shiny Card',
        'Fechar': 'Close',
        'Fechar ficha': 'Close card',
        'Fechar guia': 'Close guide',
        'Fechar notificação': 'Dismiss notification',
        'Remover da lista': 'Remove from list',
        'Remover notificação': 'Remove notification',
        'Dispensar aviso': 'Dismiss alert',
        'Gênero': 'Gender',
        'HP máx.': 'Max HP',
        'Origem: Captura': 'Origin: Catch',
        'Buscando a ficha do Pokémon...': 'Fetching Pokémon card...',
        'Sem dados extras deste shiny.': 'No extra data for this shiny.',
        'Não consegui ler os dados agora.': 'Could not load data right now.',
        'Clique para abrir o card completo deste shiny': 'Click to view full shiny card',
        'Aguardando o próximo anúncio do servidor. O histórico começa quando a conta se conecta.': 'Waiting for next server announcement. History starts once connected.',
        'Ver card do drop': 'View drop card',
        'Ver ficha': 'View card',
        'Ver atualização': 'View update',
        'Ver conta': 'View account',
        'Ver registro': 'View log',
        'Iniciar de novo': 'Restart',

        // Bell, Eventos, Torre, Raids, Ginasios, Safari, PvP Meta, Mode Warnings, Misc UI
        'Enquanto você estava fora': 'While you were away',
        'Avisos de modo e configuração': 'Mode & settings notices',
        'Conta com erro': 'Account error',
        'Conta pausada': 'Account paused',
        'Recuperar sessões': 'Recover sessions',
        'Abre o assistente que importa as contas do PokeIdleMulti, IdleDeck ou PokeGrid. O Nexo fecha durante a importação.': 'Opens the wizard to import accounts from PokeIdleMulti, IdleDeck or PokeGrid. Nexo closes during import.',
        'Restaurar modo completo': 'Restore full mode',
        'Captura automática restaurada.': 'Auto-catch restored.',
        'Limitação ativa: Modo Somente Ping': 'Active limitation: Ping-Only Mode',
        'Pausa captura automática, restock, passe diário, prey e /hunt (mantém só a conexão viva e as lives).': 'Pauses auto-catch, restock, daily pass, prey and /hunt (keeps connection & live streams alive).',
        'Limitação ativa: Captura automática desligada': 'Active limitation: Auto-catch disabled',
        'O bot não vai lançar Pokébolas em Pokémon caídos nem em Shinies.': 'The bot will not throw Pokéballs at fallen Pokémon or Shinies.',
        'Limitação ativa: Economia do servidor (caídos pelo fallback de batalha)': 'Active limitation: Server economy (battle fallback for fallen spawns)',
        'A opção reduz as atualizações do campo. O Hub usa eventos de batalha como alternativa e pode perder caídos. Desmarque para manter o feed de campo no Headless.': 'Reduces field feed updates. Hub falls back to battle events and may miss some fallen Pokémon. Uncheck to keep full Headless field feed.',
        'Modo completo: captura garantida': 'Full mode: guaranteed catching',
        'nada pendente': 'nothing pending',
        'Escaping': 'Escaping',
        'Sair': 'Leave',
        'Sair da Torre': 'Leave Tower',
        'Sair da Torre Eterna': 'Leave Eternal Tower',
        'Atualizar Torre Eterna': 'Refresh Eternal Tower',
        'Entrar': 'Enter',
        'Entrada usada hoje': 'Today entry used',
        'Entrada disponível hoje': 'Entry available today',
        'Alvo recomendado para sua equipe': 'Recommended target for your team',
        'Sem recorde semanal registrado ainda.': 'No weekly record yet.',
        'Clique em Atualizar para carregar o ranking semanal.': 'Click Refresh to load weekly ranking.',
        'Nenhum drop raro na subida atual.': 'No rare drops in current run.',
        'Conquistas: conclua andares 20, 60 e 100 para desbloquear títulos/outfits.': 'Achievements: clear floors 20, 60 and 100 to unlock titles/outfits.',
        'Atenção: faltam menos de 30 min para a virada das 18h BRT.': 'Warning: less than 30 min until 18:00 BRT reset.',
        'Equipe confirmada pelo jogo': 'Team confirmed by game',
        'Equipe ainda sem confirmação': 'Team pending confirmation',
        'Conecte para calcular a melhor equipe PvE para Raid.': 'Connect to compute best PvE Raid team.',
        'Sem dados da guilda no momento. Clique em Atualizar se estiver em guilda.': 'No guild data right now. Click Refresh if you are in a guild.',
        'Não inscrito': 'Not enrolled',
        'Disponível': 'Available',
        'Sem data informada': 'No date provided',
        'Conecte a conta para carregar os bosses de hoje.': 'Connect account to load today bosses.',
        'Outland (sem Ovo Shiny)': 'Outland (no Shiny Egg)',
        'Nenhum pódio ativo no momento.': 'No active podium right now.',
        'Tipo do ginásio para desafiar': 'Gym type to challenge',
        'Decaimento 24h: Ativo!': '24h Decay: Active!',
        'Decaimento 24h: Sem dados': '24h Decay: No data',
        'Conecte a conta para analisar a equipe no meta PvP.': 'Connect account to analyze team for PvP meta.',
        'Modo: Padrão': 'Mode: Standard',
        'Modo: Ginásio ^0,45': 'Mode: Gym ^0.45',
        'Modo: Guerra ^0,20': 'Mode: War ^0.20',
        'Modo da formação PvP': 'PvP formation mode',
        'Slot de formação PvP': 'PvP formation slot',
        'Pokémon A para treino': 'Pokémon A to train',
        'Pokémon B para treino': 'Pokémon B to train',
        'Modo ativo': 'Active mode',
        'Aplicar time no PvP': 'Apply team to PvP',
        'Amanhã': 'Tomorrow',
        'nenhum upgrade': 'no upgrades',
        'Selecione um Pokémon para calcular o próximo refino.': 'Select a Pokémon to calculate next refine.',
        'Craft / Evento / Boss': 'Craft / Event / Boss',
        'Boss / Evento / Caixa': 'Boss / Event / Box',
        'Captura garantida': 'Guaranteed catch',
        'Rotação 3 dias': '3-day rotation',
        'Boss Lendário': 'Legendary Boss',
        'Uso equipe PvP': 'PvP team usage',
        'Drop de mapa (Stones)': 'Map drop (Stones)',
        'Drop de mapa': 'Map drop',
        'Farm por conta': 'Farm per account',
        'O que destacar no resumo': 'What to highlight in summary',
        'Escolher a conta': 'Switch account',
        'Aba anterior / próxima': 'Previous / next tab',
        'Resumo': 'Summary',
        'Mostrar de novo': 'Show again',
        'Ordem padrão': 'Default order',
        'Versão resumida. Clique para ver a detalhada': 'Compact view. Click for detailed',
        'Versão detalhada. Clique para resumir': 'Detailed view. Click for compact',
        'Recolher ou abrir (clique no título também)': 'Collapse or expand (click title too)',
        'Arraste para mudar a ordem dos cards': 'Drag to reorder cards',
        'Conectado ao servidor': 'Connected to server',
        'Rodando em segundo plano.': 'Running in background.',
        'Conecte o PokeIdle para carregar esta conta.': 'Connect PokeIdle to load this account.',
        'O jogo está fechado.': 'Game is closed.',
        'Solicitação concluída.': 'Request completed.',
        'Não foi possível concluir.': 'Could not complete.',
        'Não foi possível concluir a ação.': 'Could not complete action.',
        'Não foi possível abrir o jogo.': 'Could not open game.',
        'Ação falhou': 'Action failed',
        'Não foi possível executar agora.': 'Could not execute right now.',
        'Comando enviado com sucesso.': 'Command sent successfully.',
        'Mostrar jogo no Hub': 'Show game in Hub',
        'Pausar automação': 'Pause automation',
        'Retomar automação': 'Resume automation',
        'Aplicando...': 'Applying...',
        'Verificando atualizações': 'Checking for updates',
        'Consultando Releases e mudanças novas no GitHub...': 'Checking GitHub Releases and commits...',
        'Validando pacote antes de aplicar...': 'Validating package before applying...',
        'Aplicando atualização': 'Applying update',
        'Fechando para atualizar e reabrir automaticamente...': 'Closing to update and relaunch automatically...',
        'Erro na atualização': 'Update error',
        'Não foi possível consultar o GitHub agora.': 'Could not reach GitHub right now.',
        'Mudanças prontas': 'Changes ready',
        'Tentar de novo': 'Try again',
        'Reiniciar e aplicar': 'Restart and apply',
        'Pasta de desenvolvimento: atualize com git pull.': 'Dev workspace: update with git pull.',
        'Hub sincronizado com as últimas mudanças': 'Hub synced with latest commits',
        'CPU da tela do Hub': 'Hub renderer CPU',
        'Atraso do principal (p95)': 'Main process lag (p95)',
        'Snapshot enviado à tela (p95)': 'Snapshot sent to renderer (p95)',
        'Desenhar a tela (p95)': 'Paint frame time (p95)',
        'Mudanças no DOM por segundo': 'DOM mutations per second',
        'Copiar números': 'Copy metrics',
        'painel da conta': 'account panel',
        'abas e telas': 'tabs & screens',
        'resumo das contas': 'accounts overview',
        'barra da grade': 'grid toolbar',

        // Frases dinamicas restantes de hub-ui.js e renderer.js
        'Alguns tipos estão desligados na engrenagem.': 'Some notification types are turned off in settings.',
        'Nada novo. Capturas, shiny, drops e avisos aparecem aqui, conforme o que você deixar ligado na engrenagem.': 'Nothing new. Catches, shinies, drops and alerts enabled in settings appear here.',
        'A configuração da conta de origem ainda precisa ser salva. Revise a origem e tente novamente.': 'Source account settings must be saved first. Review source and try again.',
        'Vitória': 'Victory',
        'aviso da conta': 'account alert',
        'Jogo roda em segundo plano e mantém o feed de campo para a captura automática.': 'Game runs in background and keeps the field feed for auto-catching.',
        'Falha ao iniciar o Headless. Confira a sessão e reconecte.': 'Failed to start Headless. Check your session and reconnect.',
        'Jogos embutidos fechados. Veja na barra o estado de cada conta.': 'Embedded games closed. Check the top bar for account status.',
        'Falha ao ativar o modo Eco.': 'Failed to enable Eco Mode.',
        'Falha ao fechar o jogo embutido.': 'Failed to close embedded game.',
        'Preparando equipe': 'Preparing team',
        'Não consegui abrir o assistente.': 'Could not open the import wizard.',
        'Gestor Inteligente de Buffs ligado.': 'Smart Buff Manager enabled.',
        'Mostra o jogo desta conta aqui dentro': 'Displays this account game inside the Hub',
        'na meta': 'at target',
        'guardando': 'saving',
        'acabando': 'expiring',
        'Falha em /saude': 'Failed on /saude',
        'Sem equipe': 'No team',
        '+50 Beast Balls/h comprada sem Shiny': '+50 Beast Balls/h bought without Shiny',
        'Pendente': 'Pending',
        'Região': 'Region',
        'Par': 'Type',
        'Medida': 'Metric',
        'Agora': 'Now',
        'Meta': 'Target',
        'Nada para copiar no momento.': 'Nothing to copy right now.',
        'Não foi possível copiar para a área de transferência.': 'Could not copy to clipboard.',
        'Clique em Atualizar agora na faixa do topo. Suas contas ficam preservadas.': 'Click Update now in the top banner. Your accounts stay preserved.',
        'Clique em Verificar para buscar Releases e mudanças novas no GitHub.': 'Click Check to look for new Releases and changes on GitHub.',
        'Próximo lembrete em 20 minutos.': 'Next reminder in 20 minutes.',
        'Hora de visitar o chat. Escolha um canal ao vivo.': 'Time to visit chat. Pick a live channel.',
        'Este modo corta o feed de campo no Headless e o bot passa a achar os caídos pelos eventos de batalha, podendo perder alguns.': 'This mode cuts Headless field feed and relies on battle events for fallen spawns, which may miss some.',
        'Pausa captura, restock, passe, prey e /hunt, mantendo só a conexão viva e as lives.': 'Pauses catching, restock, pass, prey and /hunt, keeping only connection & live streams alive.',
        'Captura automática desmarcada': 'Auto-catch unchecked',
        'Informe um preço máximo válido.': 'Enter a valid maximum price.',
        'Tente salvar novamente.': 'Try saving again.',
        'Regra atualizada.': 'Rule updated.',
        'Sniper Pokémon': 'Pokémon Sniper',
        'Informe um nível mínimo válido (≥ 1).': 'Enter a valid minimum level (>= 1).',
        'O máximo de treino deve ser maior ou igual ao mínimo.': 'Max training level must be >= minimum.',
        'Escolha um item válido da lista ou informe #ID.': 'Pick a valid item from the list or enter #ID.',
        'Tokens inválidos.': 'Invalid tokens.',
        'Sessão inválida.': 'Invalid session.',
        'Troca de Pokémon ativo': 'Switch active Pokémon',
        'Falha ao alternar servidor Celular.': 'Failed to toggle Mobile server.',
        'Erro ao alternar servidor Celular.': 'Error toggling Mobile server.',
        'Falha ao gerar novo PIN.': 'Failed to generate new PIN.',
        'Pacote JSON copiado e contas do PC pausadas!': 'JSON bundle copied and PC accounts paused!',
        'Falha ao exportar pacote.': 'Failed to export bundle.',
        'Pacote JSON copiado (PC mantido ativo).': 'JSON bundle copied (PC kept active).',
        'Cole o JSON exportado do celular primeiro.': 'Paste JSON exported from mobile first.',
        'JSON inválido ou incompatível.': 'Invalid or incompatible JSON.',
        'Erro ao importar JSON.': 'Error importing JSON.',
        'Evolução Pokédex': 'Pokédex Evolution',
        'Inscrição Raid': 'Raid Enrollment',
        'Equipe Raid': 'Raid Team',
        'Inscrição Showdown': 'Showdown Enrollment',
        'Inscrição Campeonato': 'Tournament Enrollment',
        'Místico': 'Mystic Arena',
        'Time PvP recomendado': 'Recommended PvP Team',
        'Formação PvP': 'PvP Formation',
        'Formações PvP': 'PvP Formations',
        'Selecione dois Pokémon da equipe.': 'Select two Pokémon from your team.',
        'Entrar no Boss': 'Join Boss',
        'Sair do Boss': 'Leave Boss',
        'Escolha pelo menos 2 regiões.': 'Choose at least 2 regions.',
        'Informe uma nota mínima para usar a nota potencial.': 'Enter a minimum score to use potential rating.',
        'Após confirmar a regra, o Hub ativa a venda automática das capturas que o jogo enviar ao Depot.': 'After confirming, Hub enables auto-sell for future catches sent to Depot.',
        'A Auto-Venda ficará desligada.': 'Auto-Sell will remain disabled.',
        'Aguardando confirmação do jogo…': 'Waiting for game confirmation...',
        'Informe o ID do item.': 'Enter the item ID.',
        'Nenhuma bicicleta melhor disponível para equipar.': 'No better bike available to equip.',
        'Nenhuma casa disponível para preencher.': 'No available house slot to fill.',
        'Selecione um Pokémon.': 'Select a Pokémon.',
        'Selecione um Pokémon e informe o ID do TM.': 'Select a Pokémon and enter the TM ID.',
        'Informe um Pokémon e um nível alvo válido.': 'Select a Pokémon and enter a valid target level.',
        'Sem dados disponíveis para exportar.': 'No data available to export.',
        'Reajustar Anúncio': 'Reprice Listing',
        'Informe um preço válido (>= 1).': 'Enter a valid price (>= 1).',
        'Informe o número da Pokédex.': 'Enter the Pokédex number.',
        'PokeNex indisponível. A consulta será refeita.': 'PokeNex unavailable. Retrying soon.',
        'Token expirado ou revogado. Vincule um novo token.': 'Token expired or revoked. Link a new token.',
        'A resposta da Jornada não pôde ser lida.': 'Could not parse Journey response.',
        'Não foi possível apagar o vínculo salvo. Tente desvincular novamente.': 'Could not clear saved link. Try unlinking again.',
        'Informe a origem HTTPS e um token de leitura válido.': 'Enter HTTPS origin and a valid read token.',
        'O vínculo fica disponível até fechar o app.': 'Link stays active until app closes.',
        'O Hub não conseguiu abrir o vínculo da Jornada.': 'Hub could not open the Journey link.',

        // Ferramentas do Guia (XP Metas, Precificador, Vale a pena, Radar & Fragmentos/h)
        'Projeção de XP e Metas': 'XP & Goal Projections',
        'Meta Nv': 'Target Lv',
        'ex: 2000': 'e.g. 2000',
        'Nível alvo para projeção de XP': 'Target level for XP projection',
        'Fragmentos/h (Ovo Shiny)': 'Fragments/h (Shiny Egg)',
        'Fragmentos/h': 'Fragments/h',
        'Ferramentas de Mercado: Precificador · Vale a pena? · Radar de Demanda': 'Market Tools: Pricer · Worth It? · Demand Radar',
        'Ferramentas de Mercado': 'Market Tools',
        'Precificador': 'Pricer',
        'Vale a pena?': 'Worth It?',
        'Radar & WishList': 'Radar & WishList',
        'Espécie': 'Species',
        'Nível': 'Level',
        'Nota (0-10)': 'Score (0-10)',
        'ex: 5,5': 'e.g. 5.5',
        'Potência': 'Potency',
        'Calcular preço': 'Calculate price',
        'Escolha uma espécie e clique em Calcular preço.': 'Pick a species and click Calculate price.',
        'IV total': 'Total IV',
        'ex: 150': 'e.g. 150',
        'ex: 1,45': 'e.g. 1.45',
        'Shinies': 'Shinies',
        'Megas': 'Megas',
        'Candidato': 'Candidate',
        'ex: 6,0': 'e.g. 6.0',
        'Preço pedido': 'Asking price',
        'Opcional': 'Optional',
        'Comparar com ativo': 'Compare with active',
        'Compare o rendimento de XP/h, Ouro/h e retorno contra seu Pokémon ativo.': 'Compare XP/h, Gold/h and payback ROI against your active Pokémon.',
        'Shinies com maior procura e liquidez nos últimos 7 e 30 dias.': 'Most traded Shinies by liquidity over the last 7 and 30 days.',
        'WishList vazia. Clique em ★ abaixo para acompanhar shinies em alta.': 'WishList empty. Click ★ below to track trending shinies.',
        'Sem vendas suficientes de shinies ainda. Clique em Atualizar após sincronizar o histórico.': 'Not enough shiny sales data yet. Click Refresh after syncing history.',
        'Remover da WishList': 'Remove from WishList',
        'Na WishList': 'In WishList',
        '☆ WishList': '☆ WishList',
        'Alta procura': 'High demand',
        'Venda rápida': 'Quick sell',
        'Preço justo': 'Fair price',
        'Lucro máx.': 'Max profit',
        'Alta liquidez': 'High liquidity',
        'Liquidez média': 'Medium liquidity',
        'Liquidez baixa': 'Low liquidity',
        'Excelente upgrade': 'Excellent upgrade',
        'Vale a pena': 'Worth it',
        'Margem justa': 'Thin margin',
        'Não compensa': 'Not worth it',
        'Selecione uma espécie válida da lista.': 'Select a valid species from the list.',
        'Calculando faixa de preço...': 'Calculating price band...',
        'Simulando comparação...': 'Simulating comparison...',
        'Não foi possível calcular o preço agora.': 'Could not calculate price right now.',
        'Não foi possível simular a comparação agora.': 'Could not simulate comparison right now.',
        'Pontos mínimos do Auto-Sacrifício': 'Auto-Sacrifice minimum points',
        '50 pts (8h)': '50 pts (8h)',
        '125 pts (24h)': '125 pts (24h)',
        '250 pts (60h)': '250 pts (60h)',
        '500 pts (144h)': '500 pts (144h)',
        '1.000 pts (336h)': '1,000 pts (336h)',
        'Subir tier da Outland automaticamente ao atingir o nível': 'Automatically raise Outland tier on level-up',
        'Auto-Safari inteligente (6x tickets com buffs ativos)': 'Smart Auto-Safari (6x tickets with active buffs)',
        'Ferramentas de Mercado & PvP: Precificador · Vale a pena? · Simulador PvP · Radar': 'Market & PvP Tools: Pricer · Worth It? · PvP Simulator · Radar',
        'Ferramentas de Mercado e PvP': 'Market and PvP Tools',
        'Simulador PvP': 'PvP Simulator',
        'Pokémon da conta': 'Account Pokémon',
        'Personalizado do catálogo': 'Custom from catalog',
        'Nível alvo (X)': 'Target level (X)',
        '+Refino extra': '+Extra refine',
        'Comparar com': 'Compare with',
        'Sem comparação': 'No comparison',
        '+100': '+100',
        '500': '500',
        '1.000': '1,000',
        '5.000': '5,000',
        '10.000': '10,000',
        '50.000': '50,000',
        'Nível atual': 'Current level',
        'Qualidade': 'Quality',
        'IVs totais (6-192)': 'Total IVs (6-192)',
        'Desmoralizado (-10%)': 'Demoralized (-10%)',
        'Simular evolução final': 'Simulate final evolution',
        'Simular poder': 'Simulate power',
        'Escolha um Pokémon da conta ou do catálogo e informe o nível alvo X para projetar o Poder no PvE e o Poder no PvP.': 'Pick an account or catalog Pokémon and enter target level X to project PvE Power and PvP Power.',
        'Selecione um Pokémon válido ou da conta para simular.': 'Select a valid catalog or account Pokémon to simulate.',
        'Simulando poder PvP...': 'Simulating PvP power...',
        'Poder no PvE': 'PvE Power',
        'Poder no PvP': 'PvP Power',
        'Vencedor PvP': 'PvP Winner',
        'Melhor golpe PvP': 'Best PvP move',
        'Empate': 'Tie',
        'Ginásio': 'Gym',
        'Guerra': 'War',
        'Vencedor Ginásio': 'Gym Winner',
        'Iniciar com o Windows': 'Start with Windows',
        'Abrir o Nexo PokeBot automaticamente ao ligar o Windows': 'Launch Nexo PokeBot automatically when Windows starts',
        'Iniciar minimizado na bandeja': 'Start minimized to tray',
        'Quando iniciar com o Windows, abrir direto na bandeja sem mostrar janela': 'When launched at Windows startup, start directly in system tray without showing window',
        'Inicialização automática suportada apenas no Windows e macOS.': 'Automatic startup is supported only on Windows and macOS.',

        // KPIs horizontais, resumo dinamico, tooltips v1.0.28 e controles extras
        'Estoque': 'Stock',
        'Poções': 'Potions',
        'usadas': 'used',
        'usada': 'used',
        'por captura': 'per catch',
        'Aguardando': 'Waiting',
        'Concluir': 'Done',
        'Fechados': 'Hidden',
        'Trazer o quadro de volta': 'Restore tile',
        'Todos os quadros estão ocultos. Reative em Exibir.': 'All tiles are hidden. Re-enable under View.',
        'Arraste os quadros para mudar a ordem': 'Drag tiles to reorder',
        'Voltar à ordem e aos quadros padrão': 'Reset to default order and tiles',
        'Fechar este quadro': 'Close this tile',
        'Fechar coluna': 'Close column',
        'Fechar esta coluna': 'Close this column',
        'Nenhum evento dos tipos selecionados.': 'No events for the selected types.',
        'Bolas lançadas': 'Balls thrown',
        'Bolas lançadas na sessão': 'Balls thrown this session',
        'Bolas lançadas na sessão (média por captura)': 'Balls thrown this session (avg per catch)',
        'XP do treinador por hora': 'Trainer XP per hour',
        'Gasto em itens na sessão': 'Item spend this session',
        'Média de bolas lançadas por captura': 'Average balls thrown per catch',
        'Bolas em estoque na mochila': 'Balls in bag stock',
        'Poções de cura em estoque': 'Healing potions in stock',
        'Tempo ativo nesta sessão': 'Active time this session',
        'Ir ao Centro Pokémon': 'Go to Pokémon Center',
        'Arraste para mover a barra (duplo clique volta para cima)': 'Drag to move bar (double-click docks top)',
        'Resgatar': 'Claim',
        'XP do Pokémon por hora desde o início da sessão. A curva mostra o ritmo, atualizada a cada 10 s.': 'Pokémon XP/h since session start. Curve updates every 10s.',
        'Capturas na sessão e taxa de capturas por abate. A curva mostra a taxa de capturas por abate da sessão, atualizada a cada 10 s.': 'Session catches and catch-per-kill rate. Curve updates every 10s.',
        'Escolhe Poké/Great/Super Ball para poupar ouro em Pokémon comuns; desligue para arremessar sempre a bola máxima e maximizar shinies.': 'Picks Poké/Great/Super Ball to save gold on regular Pokémon; disable to always throw max ball and maximize shiny odds.',
        'Equipa Exp. Share, preenche Casas disponíveis, rotaciona reservas da Equipe (5% XP) e evolui automaticamente conforme suas opções.': 'Equips Exp. Share, fills available Houses, rotates Team reserves (5% XP) and auto-evolves based on your options.',
        'Quando faltar candidato na fila manual, puxa Pokémon travados na Coleção abaixo do alvo para upar junto.': 'When the manual queue runs out, pulls locked Collection Pokémon below the target level to train along.',
        'Evolui automaticamente Pokémon em treino na fila ou Coleção apenas em evoluções lineares seguras (nunca evolui shinies).': 'Automatically evolves Pokémon training in queue or Collection along safe linear evolutions only (never evolves shinies).',
        'Com Auto-Venda ligada, capturas que não atendem às regras da Auto-Coleção podem ser vendidas automaticamente ao entrar no Depot.': 'With Auto-Sell enabled, catches that do not match Auto-Collection rules may be sold automatically upon entering Depot.',
        'Alterna entre farm normal, Completar Pokédex, Modo Top Catch, Bestiário e Time PvP.': 'Switches between normal farm, Complete Pokédex, Top Catch Mode, Bestiary and PvP Team.',
        'Acompanha a recomendação do /hunt: só avisa ou troca de hunt sozinho fora de combate.': 'Tracks /hunt recommendations: warn only or auto-switch out of combat.',
        'A Auto-Coleção guarda Pokémon que atendem a pelo menos um critério e pode mover do Depot.': 'Auto-Collection keeps Pokémon matching at least one rule and can move them from Depot.',
        'Derrota': 'Defeat',
        'Fechar este card. Ele volta pelo rodapé da aba.': 'Close this card. Restore it from the tab footer.',
        'Maior sequência sem morrer': 'Longest no-death streak',
        'Última leitura desta conta': 'Last reading for this account',
        'Aguardando login no navegador…': 'Waiting for browser login...',
        'Faça login no Chrome e feche a janela…': 'Sign in on Chrome and close the window...',
        'Reconectar PokeIdle': 'Reconnect PokeIdle',
        'Reconectar Twitch': 'Reconnect Twitch',
        'Reconectar Kick': 'Reconnect Kick',
        'Ocultar este item': 'Hide this item',
        'Aviso': 'Alert',
        'Ativar/pausar regra': 'Enable/pause rule',
        'só mostrando': 'view only',
        'Ligado': 'On',
        'COLEÇÃO': 'COLLECTION',
        'Outland / Mercado': 'Outland / Market',
        'Com saldo limitado, a reposição prioriza poções, revives e bolas, nessa ordem.': 'On low balance, restock prioritizes potions, revives and balls, in that order.',
        'Potência do Pokémon ativo': 'Active Pokémon potency',
        'Pokémon para fixar na Raid': 'Pokémon to pin in Raid',
        'Mudanças baixadas': 'Changes downloaded',
        'Com essa opção desmarcada, o bot deixa de jogar Pokébolas em caídos e Shinies.': 'With this unchecked, the bot stops throwing Pokéballs at fallen Pokémon and Shinies.',
        'Retomar PvP': 'Resume PvP',
        'Oferenda 5/5': 'Offering 5/5',
        'Abrir': 'Open',
        'Novo preço': 'New price',
    };

    const translateRecursive = (text) => translateLine(String(text || '').trim());

    const MULTILINE_PATTERNS_EN = [
        [/^Aplicar em (.+?)\? Prévia estimada dos Pokémon que podem ir para a Coleção:\n\n([\s\S]+?)\n\n(.+)$/, (_, t, prev, tail) => {
            const tailEn = tail.includes('ativa')
                ? 'After confirming, Hub enables auto-sell for future catches sent to Depot.'
                : 'Auto-Sell will remain disabled.';
            return `Apply to ${translateRecursive(t)}? Preview of Depot Pokémon matching this rule:\n\n${prev}\n\n${tailEn}`;
        }],
    ];

    const PATTERNS_EN = [
        [/^Conta (\d+)$/, 'Account $1'],
        [/^Som da Conta (\d+)$/, 'Account $1 sound'],
        [/^(.+) · Farmando em segundo plano$/, '$1 · Farming in the background'],
        [/^(\d+)c$/, '$1 acc'],
        [/^Só a Conta (\d+)$/, 'Account $1 only'],
        [/^Cor da Conta (\d+)$/, 'Account $1 color'],
        [/^Maximizar tela da Conta (\d+)$/, 'Maximize Account $1 screen'],
        [/^Opções da Conta (\d+)$/, 'Account $1 options'],
        [/^Ações da Conta (\d+)$/, 'Account $1 actions'],
        [/^Configurar Conta (\d+)$/, 'Configure Account $1'],
        [/^Mostrar Conta (\d+) no Hub$/, 'Show Account $1 in Hub'],
        [/^(Pausar|Retomar) Conta (\d+)$/, (_, act, acc) => `${act === 'Pausar' ? 'Pause' : 'Resume'} Account ${acc}`],
        [/^Modo Economia do jogo · Conta (\d+)$/, 'Game Eco Mode · Account $1'],
        [/^Tipo (.+)$/, (_, tp) => `${translateRecursive(tp)} Type`],
        [/^Configurações aplicadas na Conta (\d+)\.$/, 'Settings applied to Account $1.'],
        [/^(\d+) de 4 contas$/, '$1 of 4 accounts'],
        [/^há (\d+)\s*min$/, '$1 min ago'],
        [/^há (\d+)\s*h$/, '$1 h ago'],
        [/^há (\d+)\s*d$/, '$1 d ago'],
        [/^há (\d+)s$/, '$1s ago'],
        [/^agora$/, 'now'],
        [/^(\d+)\s+min$/, '$1 min'],
        [/^(\d+)h pendentes?$/, '$1h pending'],
        [/^(\d+)\s+horas por buff$/, '$1 hours per buff'],
        [/^Priorizar (\d+h)$/, 'Prioritize $1'],
        [/^(\d+) notificações? novas?(?: \(sino\))?$/, (_, n) => `${n} new notification${Number(n) === 1 ? '' : 's'}`],
        [/^(\d+) pendências?$/, (_, n) => `${n} pending`],
        [/^1 regra$/, '1 rule'],
        [/^(\d+) regras$/, '$1 rules'],
        [/^(\d+)\/(\d+) selecionadas \(mín\. (\d+)\)$/, '$1/$2 selected (min. $3)'],
        [/^Painel da coluna (\d+)$/, 'Column $1 panel'],
        [/^Cartões de (.+)$/, (_, src) => `Cards from ${translateRecursive(src)}`],
        [/^Auto-Prey \(Cartela (\d+)\):\s*(.+)$/, (_, c, rest) => `Auto-Prey (Card ${c}): ${translateRecursive(rest)}`],
        [/^(\d+)\s*\/\s*(\d+)\s+vistos$/, '$1 / $2 seen'],
        [/^\/\s*(\d+)\s+vistos$/, '/ $1 seen'],
        [/^1 a cada ([\d.,]+) abates$/, '1 every $1 kills'],
        [/^Média de ([\d.,]+) abates por captura$/, 'Avg $1 kills per catch'],
        [/^([\d.,]+) abates por captura(?: · (.+) cada)?$/, (m, k, t) => `${k} kills per catch${t ? ` · ${t} each` : ''}`],
        [/^(?:Tempo por captura (\S+) · )?(\d+) bolas$/, (_, t, b) => `${t ? `Time per catch ${t} · ` : ''}${b} balls`],
        [/^([\d.,]+s?%?)\s*\/\s*abate$/, '$1 / kill'],
        [/^([\d.,]+%)\s+acerto\/bola$/, '$1 catch/ball'],
        [/^Ses\.\s+(.+)$/, (_, rest) => `Sess. ${translateRecursive(rest)}`],
        [/^Kick · Sem follow · (.+)$/, (_, a) => `Kick · Not following · ${translateRecursive(a)}`],
        [/^Kick · (\d+) canais sem follow · (.+)$/, (_, n, a) => `Kick · ${n} unfollowed channels · ${translateRecursive(a)}`],
        [/^Ainda não segue (.+) na Kick\.$/, 'Not following $1 on Kick yet.'],
        [/^Ainda não segue na Kick: (.+)\.$/, 'Not following on Kick yet: $1.'],
        [/^Lives: agora seguindo (.+) na Kick\.$/, 'Lives: now following $1 on Kick.'],
        [/^PvP: time atualizado automaticamente com os (\d+) mais fortes \((.+)\)\.$/, 'PvP: team auto-updated with the $1 strongest ($2).'],
        [/^-(.+?)\s+gasto$/, (_, amt) => `-${translateRecursive(amt)} spent`],
        [/^(\d+(?:[.,]\d+)?)\s+usadas?$/, '$1 used'],
        [/^([\d.,]+)\s+por captura$/, '$1 per catch'],
        [/^Shinies:\s*(\d+)\s+capturados?\s*·\s*(\d+)\s+vistos?$/, 'Shinies: $1 caught · $2 seen'],
        [/^Shinies:\s*(\d+)\s+capturados?\s+de\s+(\d+)\s+vistos?\.?$/, 'Shinies: $1 caught of $2 seen.'],
        [/^Poções\s+(.+?)\s*·\s*Rev\s+(.+)$/, 'Potions $1 · Rev $2'],
        [/^Poções\s+(.+)$/, 'Potions $1'],
        [/^XP do Pokémon por hora desde o início da sessão\. Treinador:\s*\+(.+?)\s*\((.+?)\/h\)\.$/, (_, g, r) => `Pokémon XP/h since session start. Trainer: +${translateRecursive(g)} (${translateRecursive(r)}/h).`],
        [/^Ouro ganho menos o gasto em itens, por hora\. Bruto:\s*\+(.+?)\s*·\s*Gasto:\s*(.+?)\.$/, (_, g, s) => `Gold earned minus item spend, per hour. Gross: +${translateRecursive(g)} · Spent: ${translateRecursive(s)}.`],
        [/^Capturas na sessão e taxa por abate \((.+?)\)\.(?: Tempo por captura:\s*(.+?)\.)?(?: Shinies:\s*(\d+)\s+capturados?\s+de\s+(\d+)\s+vistos?\.)?$/, (_, pct, tpc, cap, seen) => {
            let out = `Session catches and catch-per-kill rate (${pct}).`;
            if (tpc) out += ` Time per catch: ${tpc}.`;
            if (cap !== undefined && seen !== undefined) out += ` Shinies: ${cap} caught of ${seen} seen.`;
            return out;
        }],
        [/^Abates na sessão(?: · média de (.+?) por abate)?(?: · (.+?) abates\/h)?\.$/, (_, avg, kph) => {
            let out = 'Session kills';
            if (avg) out += ` · avg ${avg} per kill`;
            if (kph) out += ` · ${translateRecursive(kph)} kills/h`;
            return `${out}.`;
        }],
        [/^Fechar o quadro (.+)$/, (_, lbl) => `Close ${translateRecursive(lbl)} tile`],
        [/^Excluir perfil (.+)$/, 'Delete preset $1'],
        [/^Resumo ou detalhado:\s*(.+)$/, (_, name) => `Compact or detailed: ${translateRecursive(name)}`],
        [/^Maior Lucro\/h \((.+)\)$/, 'Best Profit/h ($1)'],
        [/^Maior sequência sem morte \((.+)\)$/, 'Longest no-death streak ($1)'],
        [/^(?:Últimas partidas:\s*(.+?)\.\s*)?Saldo:\s*(.+?) PR$/, (_, rec, net) => `${rec ? `Recent matches: ${rec}. ` : ''}Net: ${net} PR`],
        [/^primeira às (.+)$/, 'first at $1'],
        [/^próxima em (.+)$/, 'next in $1'],
        [/^até 18h BRT \((.+)\)$/, 'until 18:00 BRT ($1)'],
        [/^Espécie #(\d+)$/, 'Species #$1'],
        [/^\+\s*(.+)$/, (full, lbl) => (Object.hasOwn(EXACT_EN, lbl) ? `+ ${EXACT_EN[lbl]}` : full)],
        [/^Fechar (.+)$/, (full, name) => (Object.hasOwn(EXACT_EN, name) ? `Close ${EXACT_EN[name]}` : full)],
        [/^(\d+) shinies · (\d+) bolas$/, '$1 shinies · $2 balls'],
        [/^(\d+) poções · (\d+) revives$/, '$1 potions · $2 revives'],
        [/^(\d+) mortes$/, '$1 deaths'],
        [/^(\d+) capturas na sessão$/, '$1 catches this session'],
        [/^(\d+) abates na sessão$/, '$1 kills this session'],
        [/^([\d.,]+)\s+espécies na semana$/, '$1 species this week'],
        [/^([\d.,]+)\s+espécies$/, '$1 species'],
        [/^(\d+) escaparam$/, '$1 escaped'],
        [/^1 escapou$/, '1 escaped'],
        [/^(\+\d+)\s+capturas?$/, '$1 catches'],
        [/^(\d+) baús \+50$/, '$1 +50 chests'],
        [/^Treinador (.+)$/, (_, rest) => `Trainer ${translateRecursive(rest)}`],
        [/^Marco:\s*(\d+)\s*\/\s*(\d+)$/, 'Milestone: $1 / $2'],
        [/^Andar (\d+) \((\d+) tokens?\)$/, (_, f, t) => `Floor ${f} (${t} ${Number(t) === 1 ? 'token' : 'tokens'})`],
        [/^Torre A(\d+)$/, 'Tower F$1'],
        [/^Torre · Andar (\d+)\/(\d+)$/, 'Tower · Floor $1/$2'],
        [/^Entrar na Torre \(Andar (\d+)\)$/, 'Enter Tower (Floor $1)'],
        [/^Indo ao Centro -> Andar (\d+)$/, 'Going to Center -> Floor $1'],
        [/^Andar (\d+)$/, 'Floor $1'],
        [/^Bolas:\s*(\d+)\s*\|\s*Poções:\s*(\d+)\s*\|\s*Revives:\s*(\d+)\s*\(clique para repor\)$/, 'Balls: $1 | Potions: $2 | Revives: $3 (click to restock)'],
        [/^([A-Za-zÀ-ÿ0-9\s.'-]+):\s*(\d+)\s+na sessão\s*\(([\d.,]+)\/h\)$/, '$1: $2 in session ($3/h)'],
        [/^bolsa:\s*(.+)$/, 'bag: $1'],
        [/^(\d+) ocultos?$/, (_, n) => `${n} hidden`],
        [/^restaurar$/, 'restore'],
        [/^Salvo às (.+)$/, 'Saved at $1'],
        [/^Checado às (.+)$/, 'Checked at $1'],
        [/^Subindo (\d+)% nos últimos minutos$/, 'Up $1% in recent minutes'],
        [/^Caindo (\d+)% nos últimos minutos$/, 'Down $1% in recent minutes'],
        [/^Sem morte:\s*(.+)$/, 'No-death streak: $1'],
        [/^Cap\/abate:\s*(.+)$/, 'Catch/kill: $1'],
        [/^Mostrar todos \((.+)\)$/, 'Show all ($1)'],
        [/^saída (.+)$/, 'liquidity $1'],
        [/^Barra de sacrifício:\s*(.+)$/, 'Sacrifice bar: $1'],
        [/^Slot (\d+) \(vazio\)$/, 'Slot $1 (empty)'],
        [/^Slot (\d+) está vazio\.$/, 'Slot $1 is empty.'],
        [/^Formação salva no Slot (\d+)\.$/, 'Formation saved to Slot $1.'],
        [/^Desafiar Ginásio (.+)$/, 'Challenge $1 Gym'],
        [/^Ginásio:\s*(.+)$/, 'Gym: $1'],
        [/^Nv Ginásio:\s*(.+)$/, 'Gym Lv: $1'],
        [/^Comparação no Nv ([\d.,]+)$/, 'Comparison at Lv $1'],
        [/^Poder no PvE \((.+)\)$/, 'PvE Power ($1)'],
        [/^Poder no PvP \((.+)\)$/, 'PvP Power ($1)'],
        [/^atual: (.+?) · conta como Nv ([\d.,]+)$/, 'current: $1 · counts as Lv $2'],
        [/^Poder PvE \((.+)\)$/, 'PvE Power ($1)'],
        [/^Poder Ginásio · Nv efet\. (.+?) \((.+)\)$/, 'Gym Power · Eff. Lv $1 ($2)'],
        [/^Guerra de Guilda · Nv efet\. (.+?) \((.+)\)$/, 'Guild War · Eff. Lv $1 ($2)'],
        [/^atual: (.+)$/, 'current: $1'],
        [/^Hoje (\d+)h BRT$/, 'Today $1:00 BRT'],
        [/^Semana Top Catch (.*)$/, 'Top Catch Week $1'],
        [/^Bestiário (\d+)%$/, 'Bestiary $1%'],
        [/^1º lugar:\s*(.+)$/, '1st place: $1'],
        [/^Baixando (\d+)%$/, 'Downloading $1%'],
        [/^Correção da v([^\s]+) disponível$/, 'Hotfix v$1 available'],
        [/^Nova versão disponível:\s*(.+)$/, 'New version available: $1'],
        [/^Correção da (.+)$/, 'Hotfix $1'],
        [/^Nova Release:\s*(.+)$/, 'New Release: $1'],
        [/^Nova versão:\s*(.+)$/, 'New version: $1'],
        [/^Versão ([^\s]+) pronta para instalar(.*)\.$/, 'Version $1 ready to install$2.'],
        [/^Ativos?:\s*(\d+)$/, 'Active: $1'],
        [/^(\d+) ativos?$/, '$1 active'],
        [/^Limitação ativa:\s*(.+) exige captura automática$/, 'Active limitation: $1 requires auto-catch'],
        [/^Não foi possível salvar (.+)$/, 'Could not save $1'],
        [/^Capturado SHINY:\s*(.+)$/, 'Caught SHINY: $1'],
        [/^Capturado:\s*(.+)$/, 'Caught: $1'],
        [/^Capturas avaliadas:\s*(.+)$/, 'Evaluated catches: $1'],
        [/^Esperado:\s*(.+)$/, 'Expected: $1'],
        [/^Loot Nv 25k\+ \((.+)\)$/, 'Loot Lv 25k+ ($1)'],
        [/^Restock enviado:\s*(.+)$/, 'Restock sent: $1'],
        [/^Vendido por (.+)$/, 'Sold for $1'],
        [/^Vendido \((.+)\)$/, 'Sold ($1)'],
        [/^(.+?) escapou$/, '$1 escaped'],
        [/^(.+?) capturado$/, '$1 caught'],
        [/^Volume deste alerta:\s*(\d+)%\s*\(efetivo:\s*(\d+)% com geral em (\d+)%\)$/, 'Alert volume: $1% (effective: $2% with master at $3%)'],
        [/^Ativar lances de até (.+) Gemas no total para (.+) \(lote #(\d+)\)\?$/, 'Enable auto-bids up to $1 Gems total for $2 (lot #$3)?'],
        [/^Sair da Torre Eterna agora\? Os Boss Tokens gastos não voltam\.$/, 'Leave Eternal Tower now? Spent Boss Tokens will not be refunded.'],
        [/^Limpar cache embutido da Conta (\d+)\?$/, 'Clear embedded cache for Account $1?'],
        [/^Apaga os recordes históricos da Conta (\d+) neste computador\. Isso não pode ser desfeito\.$/, 'Deletes the historical records of Account $1 on this computer. This cannot be undone.'],
        [/^Excluir o (layout|perfil) "(.+)"\? Isso não pode ser desfeito\.$/, (_, kind, name) => `Delete ${kind === 'layout' ? 'layout' : 'profile'} "${name}"? This cannot be undone.`],
        [/^Aplicar em (.+)\?$/, (_, list) => `Apply to ${list.replace(/Conta (\d+)/g, 'Account $1')}?`],
        [/^(.+) · (.+) · (\d{2}:\d{2})$/, (_, tr, kind, tm) => `${tr} · ${kind === 'Ovo' ? 'Egg' : (kind === 'Captura' ? 'Catch' : kind)} · ${tm}`],
        [/^(.+)\s*\((.+)\)$/, (full, a, b) => {
            const ta = translateAtom(a.trim());
            const tb = translateLine(b.trim());
            if (ta !== a.trim() || tb !== b.trim()) return `${ta} (${tb})`;
            return full;
        }],
        [/\btecla ([A-Za-z0-9+]+)\b/gi, 'key $1'],
        [/\bNv\s*([\d.,]+|\?)\b/g, 'Lv $1'],
        [/\bouro\/h\b/g, 'gold/h'],
        [/\babates\/h\b/g, 'kills/h'],
        [/\bpoç\/h\b/g, 'pot/h'],
        [/\bpor captura\b/g, 'per catch'],
        [/\bbolas\b/g, 'balls'],
        [/\bpoções\b/g, 'potions'],
        [/\brevives\b/g, 'revives'],
        [/\babates\b/g, 'kills'],
        [/\b(\d+(?:,\d+)?)\s+mil\b/g, '$1k'],
        [/\b(\d+(?:,\d+)?)\s+mi\b/g, '$1M'],
        [/\b(\d+(?:,\d+)?)\s+bi\b/g, '$1B'],
    ];

    const origText = new WeakMap();
    const origAttrs = new WeakMap();
    const origDataI18n = new WeakMap();
    let origDocTitle = null;
    const TRACK_ATTRS = ['title', 'placeholder', 'aria-label'];
    const SKIP_CONTENT_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'KBD', 'TEXTAREA', 'WEBVIEW', 'SVG', 'CANVAS']);
    const SKIP_ATTR_TAGS = new Set(['SCRIPT', 'STYLE', 'WEBVIEW']);
    const TELEMETRY_ONLY_SELECTOR = '.spark, svg.spark';

    let currentLang = 'pt-BR';
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (SUPPORTED.includes(saved)) currentLang = saved;
    } catch { /* ignore */ }

    const applyLangRoot = (lang) => {
        root.lang = lang;
        root.dataset.lang = lang;
    };
    applyLangRoot(currentLang);

    function translateLeaf(leaf) {
        if (!leaf) return leaf;
        if (Object.hasOwn(EXACT_EN, leaf)) return EXACT_EN[leaf];
        let out = leaf;
        for (const [re, rep] of PATTERNS_EN) {
            out = out.replace(re, rep);
        }
        return out;
    }

    function translateAtom(atom) {
        if (!atom) return atom;
        if (Object.hasOwn(EXACT_EN, atom)) return EXACT_EN[atom];
        const punctM = atom.match(/^([\s\S]+?)(\.\.\.|…|[:?!])$/);
        if (punctM) {
            const base = punctM[1];
            const punct = punctM[2];
            if (Object.hasOwn(EXACT_EN, base)) return EXACT_EN[base] + punct;
        }
        const colonIdx = atom.indexOf(': ');
        if (colonIdx > 0) {
            const leftRaw = atom.slice(0, colonIdx);
            if (Object.hasOwn(EXACT_EN, leftRaw)) {
                return `${EXACT_EN[leftRaw]}: ${translateLine(atom.slice(colonIdx + 2))}`;
            }
        }
        const leafOut = translateLeaf(atom);
        if (leafOut !== atom) return leafOut;
        if (colonIdx > 0) {
            const leftRaw = atom.slice(0, colonIdx);
            const rightRaw = atom.slice(colonIdx + 2);
            const left = translateLeaf(leftRaw);
            const right = translateLine(rightRaw);
            if (left !== leftRaw || right !== rightRaw) {
                return `${left}: ${right}`;
            }
        }
        return atom;
    }

    function translateLine(seg) {
        if (!seg) return seg;
        const collapsed = seg.replace(/\s+/g, ' ').trim();
        if (!collapsed) return seg;
        if (Object.hasOwn(EXACT_EN, collapsed)) return EXACT_EN[collapsed];
        if (collapsed.includes(' · ')) {
            const parts = collapsed.split(' · ');
            const mapped = parts.map((p) => translateAtom(p.trim()));
            if (mapped.some((v, idx) => v !== parts[idx].trim())) {
                return mapped.join(' · ');
            }
        }
        if (collapsed.includes(' | ')) {
            const parts = collapsed.split(' | ');
            const mapped = parts.map((p) => translateAtom(p.trim()));
            if (mapped.some((v, idx) => v !== parts[idx].trim())) {
                return mapped.join(' | ');
            }
        }
        return translateAtom(collapsed);
    }

    function translateString(raw) {
        if (currentLang !== 'en' || typeof raw !== 'string') return raw;
        const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
        if (!m) return raw;
        const [, lead, core, trail] = m;
        if (!core || !/[A-Za-zÀ-ÿ]/.test(core)) return raw;
        if (Object.hasOwn(EXACT_EN, core)) return `${lead}${EXACT_EN[core]}${trail}`;
        const norm = core.replace(/\s+/g, ' ');
        if (norm !== core && Object.hasOwn(EXACT_EN, norm)) return `${lead}${EXACT_EN[norm]}${trail}`;

        if (core.includes('\n')) {
            let multiOut = core;
            for (const [re, rep] of MULTILINE_PATTERNS_EN) multiOut = multiOut.replace(re, rep);
            if (multiOut !== core) return `${lead}${multiOut}${trail}`;
            const lines = core.split('\n');
            let changed = false;
            const mappedLines = lines.map((line) => {
                const lm = line.match(/^([ \t]*)(.*?)([ \t]*)$/);
                if (!lm || !lm[2]) return line;
                const tr = translateLine(lm[2]);
                if (tr !== lm[2].replace(/\s+/g, ' ')) changed = true;
                return `${lm[1]}${tr}${lm[3]}`;
            });
            if (changed) return `${lead}${mappedLines.join('\n')}${trail}`;
        }

        const out = translateLine(norm);
        return `${lead}${out}${trail}`;
    }

    const isAttrSkippedEl = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (SKIP_ATTR_TAGS.has(el.tagName)) return true;
        return Boolean(el.closest?.('[data-no-i18n]'));
    };

    const isTextSkippedEl = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (SKIP_CONTENT_TAGS.has(el.tagName)) return true;
        return Boolean(el.closest?.(`[data-no-i18n], code, kbd, textarea, webview, ${TELEMETRY_ONLY_SELECTOR}`));
    };

    const touchedTexts = new Set();
    const touchedEls = new Set();
    const touchedDataI18n = new Set();

    function applyDataI18n(el) {
        if (!el || el.nodeType !== 1) return false;
        const key = el.getAttribute('data-i18n');
        if (!key) return false;
        if (currentLang === 'pt-BR') {
            if (origDataI18n.has(el)) {
                const orig = origDataI18n.get(el);
                if (el.textContent !== orig) el.textContent = orig;
                origDataI18n.delete(el);
            }
            return true;
        }
        if (!origDataI18n.has(el)) origDataI18n.set(el, el.textContent || '');
        const target = Object.hasOwn(EXACT_EN, key) ? EXACT_EN[key] : translateString(origDataI18n.get(el));
        if (el.textContent !== target) el.textContent = target;
        touchedDataI18n.add(el);
        return true;
    }

    function applyTextNode(node) {
        if (!node || node.nodeType !== 3) return;
        const parent = node.parentElement;
        if (!parent || isTextSkippedEl(parent)) return;
        if (currentLang === 'pt-BR') {
            if (origText.has(node)) {
                const orig = origText.get(node);
                if (node.nodeValue !== orig) node.nodeValue = orig;
                origText.delete(node);
            }
            return;
        }
        const cur = node.nodeValue || '';
        if (!origText.has(node)) {
            origText.set(node, cur);
        } else {
            const prevTranslated = translateString(origText.get(node));
            if (cur !== prevTranslated && cur !== origText.get(node)) {
                origText.set(node, cur);
            }
        }
        const target = translateString(origText.get(node));
        if (cur !== target) node.nodeValue = target;
        touchedTexts.add(node);
    }

    function applyElementAttrs(el) {
        if (!el || el.nodeType !== 1 || isAttrSkippedEl(el)) return;
        if (currentLang === 'pt-BR') {
            const map = origAttrs.get(el);
            if (map) {
                for (const attr of TRACK_ATTRS) {
                    if (attr in map) {
                        const v = map[attr];
                        if (v == null) el.removeAttribute(attr);
                        else if (el.getAttribute(attr) !== v) el.setAttribute(attr, v);
                    }
                }
                origAttrs.delete(el);
            }
            return;
        }
        let map = origAttrs.get(el);
        for (const attr of TRACK_ATTRS) {
            const cur = el.getAttribute(attr);
            if (cur == null) continue;
            if (!map) { map = {}; origAttrs.set(el, map); }
            if (!(attr in map)) {
                map[attr] = cur;
            } else if (cur !== translateString(map[attr]) && cur !== map[attr]) {
                map[attr] = cur;
            }
            const next = translateString(map[attr]);
            if (cur !== next) el.setAttribute(attr, next);
            touchedEls.add(el);
        }
    }

    function walkSubtree(node) {
        if (!node) return;
        if (node.nodeType === 3) {
            applyTextNode(node);
            return;
        }
        if (node.nodeType !== 1 || isAttrSkippedEl(node)) return;
        if (currentLang === 'pt-BR' && node.matches?.('.wv-summary, .spark')) return;
        if (node.matches?.(TELEMETRY_ONLY_SELECTOR)) return;
        applyElementAttrs(node);
        if (applyDataI18n(node)) return;
        if (SKIP_CONTENT_TAGS.has(node.tagName)) return;
        for (let child = node.firstChild; child; child = child.nextSibling) {
            walkSubtree(child);
        }
    }

    let observer = null;
    let queued = false;
    let rafId = null;
    const pendingNodes = new Set();

    function flushQueue() {
        queued = false;
        rafId = null;
        if (currentLang !== 'en') {
            pendingNodes.clear();
            return;
        }
        const batch = [...pendingNodes];
        pendingNodes.clear();
        for (const n of batch) {
            if (n.isConnected) walkSubtree(n);
        }
    }

    function scheduleFlush() {
        if (queued) return;
        queued = true;
        if (typeof requestAnimationFrame === 'function') {
            rafId = requestAnimationFrame(flushQueue);
        } else {
            rafId = setTimeout(flushQueue, 0);
        }
    }

    function shouldSkipMutationTarget(target) {
        if (!target) return true;
        const el = target.nodeType === 1 ? target : target.parentElement;
        if (!el) return true;
        if (currentLang !== 'en') return true;
        return Boolean(el.closest?.(TELEMETRY_ONLY_SELECTOR));
    }

    function ensureObserver() {
        if (observer || !document.body || typeof MutationObserver !== 'function') return;
        observer = new MutationObserver((mutations) => {
            if (currentLang !== 'en') return;
            for (const m of mutations) {
                if (shouldSkipMutationTarget(m.target)) continue;
                if (m.type === 'characterData') {
                    pendingNodes.add(m.target);
                } else if (m.type === 'attributes') {
                    applyElementAttrs(m.target);
                } else if (m.type === 'childList') {
                    for (const added of m.addedNodes) {
                        if (!shouldSkipMutationTarget(added)) pendingNodes.add(added);
                    }
                }
            }
            if (pendingNodes.size > 0) scheduleFlush();
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: TRACK_ATTRS,
        });
    }

    function stopObserver() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (rafId !== null) {
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
            else clearTimeout(rafId);
            rafId = null;
        }
        pendingNodes.clear();
        queued = false;
    }

    function restoreAll() {
        for (const el of touchedDataI18n) applyDataI18n(el);
        touchedDataI18n.clear();
        for (const node of touchedTexts) applyTextNode(node);
        touchedTexts.clear();
        for (const el of touchedEls) applyElementAttrs(el);
        touchedEls.clear();
        if (origDocTitle !== null) {
            if (document.title !== origDocTitle) document.title = origDocTitle;
            origDocTitle = null;
        }
    }

    function applyDocTitle() {
        if (!document.title) return;
        if (origDocTitle === null) {
            origDocTitle = document.title;
        } else {
            const prevTranslated = translateString(origDocTitle);
            if (document.title !== prevTranslated && document.title !== origDocTitle) {
                origDocTitle = document.title;
            }
        }
        const nextTitle = translateString(origDocTitle);
        if (document.title !== nextTitle) document.title = nextTitle;
    }

    function applyCurrentLanguage() {
        if (!document.body) return;
        if (currentLang === 'en') {
            applyDocTitle();
            walkSubtree(document.body);
            ensureObserver();
        } else {
            stopObserver();
            restoreAll();
        }
    }

    function setLang(lang, { persist = true } = {}) {
        const next = SUPPORTED.includes(lang) ? lang : 'pt-BR';
        const changed = next !== currentLang;
        currentLang = next;
        applyLangRoot(next);
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
        }
        applyCurrentLanguage();
        if (changed) {
            try {
                window.dispatchEvent(new CustomEvent('nexo:lang-change', { detail: { lang: next } }));
            } catch { /* ignore */ }
        }
        return next;
    }

    window.nexoI18n = {
        getLang: () => currentLang,
        setLang: (lang) => setLang(lang, { persist: true }),
        t: translateString,
        SUPPORTED,
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyCurrentLanguage, { once: true });
    } else {
        applyCurrentLanguage();
    }

    window.addEventListener('storage', (ev) => {
        if (ev.key === STORAGE_KEY) {
            setLang(ev.newValue || 'pt-BR', { persist: false });
        }
    });
})();
