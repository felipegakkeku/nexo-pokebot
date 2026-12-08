'use strict';
// Traducao ao vivo PT-BR <-> English para Hub, pop-outs e Mini-HUD (sem em-dash, CSP-safe).
(function () {
    const STORAGE_KEY = 'nexo.lang';
    const SUPPORTED = ['pt-BR', 'en'];
    const root = document.documentElement;

    const EXACT_EN = {
        // Barra superior e menus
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
        'Verificando Releases do GitHub...': 'Checking GitHub Releases...',
        'Sincronizar tudo': 'Sync all changes',
        'Suas 4 contas, sessões e configurações ficam preservadas.': 'Your 4 accounts, sessions and settings stay preserved.',
        'Baixar e atualizar': 'Download and update',
        'Verificar': 'Check',
        'Apoiar': 'Support',
        'Apoiar o desenvolvimento': 'Support development',
        'Apoiar o desenvolvimento do Nexo PokeBot': 'Support Nexo PokeBot development',
        'Apoiar o Nexo PokeBot': 'Support Nexo PokeBot',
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
        'Ou se preferir envie gold para "gake" no jogo kkkkkkk': 'Or send Gold/Orbs to "gake" in-game :)',
        'Mais opções': 'More options',
        'Configurações de automação': 'Automation settings',
        'Aparência': 'Appearance',
        'Exibição': 'Display',
        'Jornada PokeNex': 'PokeNex Journey',
        'Tema': 'Theme',
        'Marinho': 'Navy',
        'Grafite': 'Graphite',
        'Preto OLED': 'OLED Black',
        'Contraste': 'High Contrast',
        'Índigo': 'Indigo',
        'Floresta': 'Forest',
        'Cobre': 'Copper',
        'Cenário do Pokémon': 'Pokémon backdrop',
        'Desempenho · sem cenário': 'Performance · no scene',
        'Ilustrado · cenário estático': 'Illustrated · static scene',
        'Animado · cenário com partículas': 'Animated · particle scene',
        'Usar em todas': 'Apply to all',
        'Fundo': 'Background',
        'Liso': 'Solid',
        'Estrelas': 'Stars',
        'Seu': 'Custom',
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
        'Barra sobre o jogo': 'In-game overlay bar',
        'Em cima': 'Top',
        'Embaixo': 'Bottom',
        'Solta': 'Floating',
        'Desligada': 'Off',
        'Arraste pela alça ⠿ para soltar a barra onde quiser. Duplo clique na alça volta para cima.': 'Drag the ⠿ handle to move freely. Double-click to dock back at top.',
        'Esquerda': 'Left',
        'Direita': 'Right',
        'Removida': 'Hidden',
        'Interface do jogo (zoom)': 'Game interface (zoom)',
        'Layout automático': 'Auto layout',
        'Layout de PC': 'Desktop layout',
        'Layout de celular': 'Mobile layout',
        'Avisos flutuantes no Hub': 'Floating alerts in Hub',
        'Exibir avisos no Hub': 'Show alerts in Hub',
        'Topo dir.': 'Top right',
        'Topo centro': 'Top center',
        'Base dir.': 'Bottom right',
        'Desligados': 'Off',
        'Notificar Shiny no servidor': 'Notify Server Shinies',
        'Layouts salvos': 'Saved layouts',
        'Escolha um layout': 'Choose a layout',
        'Salvar': 'Save',
        'Atividade fixa ao lado': 'Pin Activity side panel',
        'Mini-HUD sempre visível': 'Always-on-top Mini-HUD',
        'Manter o PC acordado': 'Keep PC awake',
        'Minimizar para a bandeja': 'Minimize to tray',
        'Atalhos do teclado': 'Keyboard shortcuts',

        // Barra de modos e grade
        'Painel + Jogo': 'Panel + Game',
        'Grade': 'Grid',
        'Painel da conta': 'Account panel',
        'Resumo das contas': 'Accounts overview',
        'Remover': 'Hide',
        'Destaque 1+3': 'Focus 1+3',
        'Colunas': 'Columns',
        'Linhas': 'Rows',
        'Posição do resumo': 'Summary position',
        'Ocultar': 'Hide',
        'Detalhes do resumo': 'Summary detail',
        'Resumido': 'Compact',
        'Completo': 'Full',
        'Restaurar grade padrão': 'Reset default grid',
        'Ordem': 'Order',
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
        'Mostrar barra de modos e layout': 'Show mode & layout bar',
        'Nova versão disponível': 'New version available',
        'Atualizar agora': 'Update now',
        'Novidades': 'Release notes',
        'Depois': 'Later',
        'Black Friday ativa no servidor': 'Black Friday active on server',
        'Mostrar Painel': 'Show Panel',

        // Status e acoes das contas
        'Farmando': 'Farming',
        'Embutido': 'Embedded',
        'Conectando': 'Connecting',
        'Em espera': 'Standby',
        'Pausado': 'Paused',
        'Erro': 'Error',
        'Iniciar Headless': 'Start Headless',
        'Abrir no Embutido': 'Open Embedded',
        'Pausar': 'Pause',
        'Retomar': 'Resume',
        'Retomar farm': 'Resume farm',
        'Iniciar farm': 'Start farm',
        'Conectar conta': 'Connect account',
        'Reconectar': 'Reconnect',
        'Resgatar tudo': 'Claim all',
        'Visão geral': 'Overview',
        'Automação': 'Automation',
        'Conexões': 'Connections',
        'Atividade': 'Activity',
        'Probabilidades': 'Rates & Odds',
        'Painel Web': 'Web Panel',
        'Carregando conta...': 'Loading account...',
        'Abrir Hub': 'Open Hub',
        'Abrir o Hub': 'Open Hub',
        'Fechar mini-HUD': 'Close mini-HUD',
        'Alternar modo compacto': 'Toggle compact mode',
        'Nenhuma conta ativa': 'No active accounts',

        // Cards Visao Geral e Atividade
        'Pokémon ativo e hunt': 'Active Pokémon & Hunt',
        'Pokémon ativo': 'Active Pokémon',
        'Aguardando Pokémon': 'Waiting for Pokémon',
        'Trocar hunt': 'Switch hunt',
        'Centro Médico': 'Pokémon Center',
        'Centro': 'Center',
        'Cancelar': 'Cancel',
        'Buffs das lives': 'Live stream buffs',
        'Detalhado': 'Detailed',
        'Ver lives': 'View lives',
        'Conecte a conta para ver os buffs.': 'Connect account to see buffs.',
        'Pokédex & Top Catch': 'Pokédex & Top Catch',
        'Pokédex e Top Catch': 'Pokédex & Top Catch',
        'Sem dados': 'No data',
        'Top Catch (semana)': 'Top Catch (weekly)',
        'conecte para sincronizar': 'connect to sync',
        'Ranking Top Catch': 'Top Catch Rank',
        'sem ranking': 'unranked',
        'Pokédex: conecte para carregar hunts liberadas': 'Pokédex: connect to load unlocked hunts',
        'Desempenho e eficiência': 'Performance & Efficiency',
        'Desempenho': 'Performance',
        'Zerar sessão': 'Reset session',
        'Abates': 'Kills',
        'XP na sessão': 'Session XP',
        'XP por hora': 'XP per hour',
        'Lucro na sessão': 'Session profit',
        'Lucro por hora': 'Profit per hour',
        'Já descontado o gasto em itens': 'After item restock costs',
        'Capturas': 'Catches',
        'Tempo / abate': 'Time / kill',
        'Tempo/abate': 'Time/kill',
        'Capturas / abate': 'Catch / kill',
        'Cap./abate': 'Catch/kill',
        'sem amostras': 'no samples',
        'aguardando abates': 'waiting for kills',
        'sem capturas ainda': 'no catches yet',
        'Bolas / captura': 'Balls / catch',
        'Bolas/cap.': 'Balls/catch',
        'Sobrevivência': 'Survival',
        'Drops da sessão': 'Session Drops',
        'Drops da sessão: nenhum ainda': 'Session drops: none yet',
        'Nenhum drop ainda nesta sessão.': 'No drops yet this session.',
        'Ovo Shiny': 'Shiny Egg',
        'Outros': 'Others',
        'Mostrar ocultos': 'Show hidden',
        'Mochila': 'Bag',
        'Descartar item': 'Discard item',
        'Ações rápidas': 'Quick actions',
        'Repor itens': 'Restock items',
        'Repor suprimentos agora': 'Restock supplies now',
        'Ir ao Centro Pokémon': 'Go to Pokémon Center',
        'Mover esta conta para o modo Eco': 'Switch account to Eco Mode',
        'Ver o painel desta conta': 'Open account panel',
        'Esconder a barra (volta no menu ⋯)': 'Hide overlay bar (restore in More menu)',
        'Resgatar passe': 'Claim pass',
        'Rolar Prey': 'Roll Prey',
        'Coletar das lives': 'Collect live rewards',
        'Eventos, Bosses & PvP': 'Events, Bosses & PvP',
        'Eventos, Bosses e PvP': 'Events, Bosses & PvP',
        'Torre Eterna': 'Eternal Tower',
        'Ginásios': 'Gyms',
        'Últimos eventos': 'Recent events',
        'Eventos recentes': 'Recent events',
        'Ocultar PvP': 'Hide PvP',
        'PvP oculto': 'PvP hidden',
        'Mostrar PvP em Eventos recentes': 'Show PvP in Recent events',
        'Drops e bônus': 'Drops & bonus',
        'Hunt e loja': 'Hunt & shop',
        'Avisos': 'Alerts',
        'Tudo': 'All',
        'Drops & Marcos': 'Drops & Milestones',
        'Farm & Hunt': 'Farm & Hunt',
        'Erros': 'Errors',
        'Inverter': 'Swap sides',
        '1 coluna': '1 column',
        'Abrir jogo': 'Open game',
        'Mostrar jogo': 'Show game',
        'Mostrar resumo': 'Show summary',
        'Ativar som': 'Unmute',
        'Recarregar jogo': 'Reload game',
        'Configurar conta': 'Account settings',
        'Destacar esta conta': 'Focus this account',
        'Ocultar da grade': 'Hide from grid',
        'Aguardando dados da conta.': 'Waiting for account data.',
        'Nenhum capturado ainda': 'None caught yet',
        'Mais recente': 'Latest',

        // Automacao, preferencias e recursos
        'As alterações são salvas automaticamente.': 'Changes are saved automatically.',
        'Copiar para outras contas': 'Copy to other accounts',
        'Perfis de Farm (Presets)': 'Farm Presets',
        'Perfis de Farm': 'Farm Presets',
        'Madrugada AFK': 'Overnight AFK',
        'Outland Lucro': 'Outland Profit',
        'Salvar perfil': 'Save preset',
        'Hunt e objetivo': 'Hunt & Objective',
        'Objetivo de coleção': 'Collection objective',
        'Completar Pokédex': 'Complete Pokédex',
        'Bestiário': 'Bestiary',
        'Time PvP': 'PvP Team',
        'Trajeto (/hunt)': 'Route (/hunt)',
        'Ouro/h (/hunt)': 'Gold/h (/hunt)',
        'Otimizado: XP + captura (/hunt)': 'Optimized: XP + catch (/hunt)',
        'Mais rápido (menor nível da hunt)': 'Fastest (lowest hunt level)',
        'Troca automática de /hunt': 'Auto-switch /hunt',
        'Desligar': 'Off',
        'Só avisar': 'Warn only',
        'Trocar sozinho': 'Auto-switch',
        'Opções do Guia': 'Guide options',
        'Seguir opções da extensão no jogo': 'Follow in-game extension options',
        'Usar só o cálculo do Hub': 'Use Hub calculation only',
        'Rotinas automáticas': 'Automatic routines',
        'Rotinas': 'Routines',
        'Capturar Pokémon caídos': 'Catch fallen Pokémon',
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
        'Auto-gestão da equipe (teto Nv+5 exceto Starter / HP baixo / fraqueza)': 'Auto-manage team (Lv+5 cap except Starter / low HP / weakness)',
        'Usar Poção logo após Revive normal (205 = 10% HP)': 'Use Potion right after normal Revive (205 = 10% HP)',
        'Auto-evoluir espécies pendentes na Pokédex': 'Auto-evolve missing Pokédex species',
        'Preferir estágios mais fáceis no Top Catch': 'Prefer easier stages on Top Catch',
        'Ficar na fila do PvP ranqueado': 'Stay in ranked PvP queue',
        'Monitor de PvP: parar a fila se começar a perder demais': 'PvP Monitor: stop queue on heavy losing streak',
        'Sensibilidade do monitor de PvP': 'PvP monitor sensitivity',
        'Cauteloso (para cedo)': 'Cautious (stops early)',
        'Equilibrado': 'Balanced',
        'Tolerante (aguenta mais sequência ruim)': 'Tolerant (allows longer streak)',
        'Economizar Pokébolas': 'Save Pokéballs',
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
        'Fragmento Mega': 'Mega Fragment',
        'Auto-Safari inteligente (6x tickets com Lure + Twitch + Kick)': 'Smart Auto-Safari (6x batch with Lure + Twitch + Kick)',
        'Reserva de Safari Tickets': 'Safari Ticket reserve',
        'Auto-Torre Eterna diária (1x/dia, 18h BRT)': 'Daily Auto-Eternal Tower (18:00 BRT)',
        'Alvo seguro (auto)': 'Safe target (auto)',
        'Torre inteira 100 (10 tokens)': 'Full Tower 100 (10 tokens)',
        'Reordenar equipe automaticamente na Torre (HP e matchup)': 'Auto-reorder Tower team (HP & matchup)',
        'Evitar entrar na Torre faltando < 30 min para virar 18h': 'Avoid entering Tower < 30 min before reset',
        'Reservar Boss Tokens mínimos para Raid': 'Reserve minimum Boss Tokens for Raid',
        'Coletar recompensas de lives': 'Collect live stream rewards',
        'Contar a sequência de lives (Twitch)': 'Keep live watch streak (Twitch)',
        'Seguir automaticamente os canais das lives': 'Auto-follow live channels',
        'Balancear buffs das lives até a meta': 'Balance live buffs to target',
        'Sincronizar ordem dos buffs entre Kick e Twitch': 'Sync buff order across Kick & Twitch',
        'Conexão': 'Connection',
        'Ativar economia do servidor': 'Enable server economy mode',
        'Só enviar ping no modo economia': 'Ping-only economy mode',
        'Entrar em espera no erro 4001': 'Standby on 4001 error',
        'Preferências': 'Preferences',
        'Preferências e limites': 'Preferences & Limits',
        'Captura e mercado': 'Catching & Shop',
        'Bola dos arremessos': 'Throw ball',
        'Automática (pelo gold)': 'Auto (by gold)',
        'Alvo bolas': 'Target balls',
        'Comprar bolas abaixo de': 'Buy balls below',
        'Alvo poções': 'Target potions',
        'Comprar poções abaixo de': 'Buy potions below',
        'Poção para comprar': 'Potion to buy',
        'Mais econômica (gold por HP)': 'Most economical (gold per HP)',
        'Automático (1ª marcada)': 'Auto (1st checked)',
        'Reserva mínima gold': 'Min gold reserve',
        'Alvo revives': 'Target revives',
        'Comprar revives abaixo de': 'Buy revives below',
        'Meta por buff (lives)': 'Target per buff (lives)',
        'Pacote das lives': 'Live reward bundle',
        'Inteligente (preenche a meta)': 'Smart (fill to target)',
        'Mais barato (1h)': 'Cheapest (1h)',
        'Maior que couber (até 10h)': 'Largest that fits (up to 10h)',
        'Salvar alterações': 'Save changes',
        'Buscar configuração': 'Search settings',
        'Aplicativo': 'App',
        'Conta': 'Account',
        'Drops e capturas': 'Drops & Catches',
        'Contas e conexões': 'Accounts & Connections',
        'Cor da conta': 'Account color',
        'Editar conta': 'Edit account',
        'Copiar configurações': 'Copy settings',
        'O que copiar': 'What to copy',
        'Contas de destino': 'Target accounts',
        'Registro de eventos': 'Event log',
        'Configurar notificações': 'Notification settings',
        'Últimos shinies do servidor': 'Recent server Shinies',
        'Ficha do Shiny': 'Shiny Card',
        'Fechar': 'Close',
        'Sniper do Mercado': 'Market Sniper',
        'Sniper do Mercado (Gold e Gemas)': 'Market Sniper (Gold & Gems)',
        'Ativar Sniper do Mercado': 'Enable Market Sniper',
        'Buscar agora': 'Scan now',
        'Consultor de Economia': 'Economy Advisor',
        'Ativar consultor': 'Enable advisor',
        'Mostrar mais': 'Show more',
        'Alertas': 'Alerts',
        'Contas vinculadas': 'Linked accounts',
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
        'Buscar hunt por nome': 'Search hunt by name',
        'Pausar automação': 'Pause automation',
        'Retomar automação': 'Resume automation',
        'Mostrar jogo no Hub': 'Show game in Hub',
    };

    const PATTERNS_EN = [
        [/^Conta (\d+)$/, 'Account $1'],
        [/^Conta (\d+) · (.+)$/, 'Account $1 · $2'],
        [/^Só a Conta (\d+)$/, 'Account $1 only'],
        [/^Cor da Conta (\d+)$/, 'Account $1 color'],
        [/^(\d+) de 4 contas$/, '$1 of 4 accounts'],
        [/^há (\d+) min$/, '$1 min ago'],
        [/^há (\d+) h$/, '$1 h ago'],
        [/^há (\d+) d$/, '$1 d ago'],
        [/^agora$/, 'now'],
        [/^1 a cada ([\d.,]+) abates$/, '1 every $1 kills'],
        [/^Treinador (.+)$/, 'Trainer $1'],
        [/^Hunt ativa:\s*(.+)$/, 'Active hunt: $1'],
        [/^Hunt atual:\s*(.+)$/, 'Current hunt: $1'],
        [/^Drops da sessão:\s*(.+)$/, 'Session drops: $1'],
        [/^(\d+)\s*\/\s*(\d+)\s+vistos$/, '$1 / $2 seen'],
        [/^\/\s*(\d+)\s+vistos$/, '/ $1 seen'],
        [/^(\d+)c · (.+)$/, '$1 acc · $2'],
        [/^(\d+)\/9 selecionadas \(mín\. 2\)$/, '$1/9 selected (min. 2)'],
        [/^(\d+) shinies · (\d+) bolas$/, '$1 shinies · $2 balls'],
        [/^(\d+) poções · (\d+) revives$/, '$1 potions · $2 revives'],
        [/^(\d+) mortes$/, '$1 deaths'],
        [/^Marco:\s*(\d+)\s*\/\s*(\d+)$/, 'Milestone: $1 / $2'],
        [/^Andar (\d+) \((\d+) tokens?\)$/, (_, f, t) => `Floor ${f} (${t} ${Number(t) === 1 ? 'token' : 'tokens'})`],
        [/^Torre A(\d+)$/, 'Tower F$1'],
        [/^Torre · Andar (\d+)\/(\d+)$/, 'Tower · Floor $1/$2'],
        [/^Bolas:\s*(\d+)\s*\|\s*Poções:\s*(\d+)\s*\|\s*Revives:\s*(\d+)\s*\(clique para repor\)$/, 'Balls: $1 | Potions: $2 | Revives: $3 (click to restock)'],
        [/^Shiny no servidor:\s*(.+)$/, 'Server Shiny: $1'],
        [/^Seu Shiny:\s*(.+)$/, 'Your Shiny: $1'],
        [/^Auto-Prey \(Cartela (\d+)\):\s*(.+)$/, 'Auto-Prey (Card $1): $2'],
        [/^Escala:\s*(.+)$/, 'Scale: $1'],
        [/\bNv\s*(\d+|\?)\b/g, 'Lv $1'],
        [/\bouro\/h\b/g, 'gold/h'],
        [/\b(\d+(?:,\d+)?)\s+mil\b/g, '$1k'],
        [/\b(\d+(?:,\d+)?)\s+mi\b/g, '$1M'],
        [/\b(\d+(?:,\d+)?)\s+bi\b/g, '$1B'],
    ];

    const origText = new WeakMap();
    const origAttrs = new WeakMap();
    const TRACK_ATTRS = ['title', 'placeholder', 'aria-label'];
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'KBD', 'TEXTAREA', 'WEBVIEW']);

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

    function translateSegment(core) {
        if (Object.hasOwn(EXACT_EN, core)) return EXACT_EN[core];
        let out = core;
        for (const [re, rep] of PATTERNS_EN) {
            out = out.replace(re, rep);
        }
        return out;
    }

    function translateString(raw) {
        if (currentLang !== 'en' || typeof raw !== 'string') return raw;
        const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
        if (!m) return raw;
        const [, lead, core, trail] = m;
        if (!core || !/[A-Za-zÀ-ÿ]/.test(core)) return raw;
        if (Object.hasOwn(EXACT_EN, core)) return `${lead}${EXACT_EN[core]}${trail}`;
        let translated = translateSegment(core);
        if (translated === core && core.includes(' · ')) {
            const parts = core.split(' · ');
            const mapped = parts.map((p) => translateSegment(p));
            if (mapped.some((v, idx) => v !== parts[idx])) {
                translated = mapped.join(' · ');
            }
        }
        return `${lead}${translated}${trail}`;
    }

    const isSkippedEl = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (SKIP_TAGS.has(el.tagName)) return true;
        return Boolean(el.closest?.('[data-no-i18n], code, kbd, textarea, webview'));
    };

    const touchedTexts = new Set();
    const touchedEls = new Set();

    function applyTextNode(node) {
        if (!node || node.nodeType !== 3) return;
        const parent = node.parentElement;
        if (!parent || isSkippedEl(parent)) return;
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
        if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
        if (el.hasAttribute?.('data-no-i18n')) return;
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
        if (node.nodeType !== 1 || isSkippedEl(node)) return;
        applyElementAttrs(node);
        for (let child = node.firstChild; child; child = child.nextSibling) {
            walkSubtree(child);
        }
    }

    let observer = null;
    let queued = false;
    const pendingNodes = new Set();

    function flushQueue() {
        queued = false;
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

    function ensureObserver() {
        if (observer || !document.body || typeof MutationObserver !== 'function') return;
        observer = new MutationObserver((mutations) => {
            if (currentLang !== 'en') return;
            for (const m of mutations) {
                if (m.type === 'characterData') {
                    pendingNodes.add(m.target);
                } else if (m.type === 'attributes') {
                    applyElementAttrs(m.target);
                } else if (m.type === 'childList') {
                    for (const added of m.addedNodes) pendingNodes.add(added);
                }
            }
            if (pendingNodes.size > 0 && !queued) {
                queued = true;
                queueMicrotask(flushQueue);
            }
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
        pendingNodes.clear();
        queued = false;
    }

    function restoreAll() {
        for (const node of touchedTexts) applyTextNode(node);
        touchedTexts.clear();
        for (const el of touchedEls) applyElementAttrs(el);
        touchedEls.clear();
    }

    function applyCurrentLanguage() {
        if (!document.body) return;
        if (currentLang === 'en') {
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
