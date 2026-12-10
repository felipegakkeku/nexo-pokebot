# Revisão do Hub

Referência de código e linha de base em `78193b8` (1.0.28). As seis imagens históricas em [telas](telas/) mostram jogos autenticados e servem de referência para a hierarquia. As comparações desta revisão usam dados fictícios idênticos nos dois renderers.

## Auditoria priorizada

| Ordem | Estado | Tela e código | Como reproduzir e impacto | Aceitação |
| --- | --- | --- | --- | --- |
| P0 | Bug confirmado | Lives, `renderer.js` | Foque o seletor de recompensa da conta 1 e mude para a conta 2 sem transferir o foco para outro campo. A lista anterior podia continuar interativa e gravar no perfil ativo. | A troca substitui a lista de origem. Pedido pendente envia uma vez para a conta de origem e uma falha permite editar novamente. |
| P0 | Bug confirmado | Hunt, `gui-server.mjs` e `renderer.js` | Agende uma troca durante o bloqueio de combate e a cancele. No fluxo antigo o destino já havia sido gravado no perfil. Uma tentativa na Torre também podia alterar o perfil mesmo com resposta de falha. | O destino online é gravado quando chega confirmação do jogo. Agendamento, envio e espera aparecem como estados distintos. |
| P1 | Bug confirmado | Lives, `createLiveRewardsBridge` | Faça o ciclo automático aguardar enquanto o operador chama a mesma rotina. O segundo pedido podia limpar os eventos que o primeiro ainda ia publicar. | A conta executa um ciclo e preserva seus eventos. Outra conta segue seu próprio ciclo, sujeita ao limite compartilhado da plataforma. |
| P1 | Bug confirmado | Grade e Desempenho, `hub-ui.js` | Alimente a sessão com diferentes ritmos. A curva de XP e ouro usava deltas de aproximadamente 60 s. O número ao lado usava a sessão inteira. | Curva e KPI usam a mesma grandeza. Zero, perda e aquecimento têm apresentações distintas. |
| P1 | Bug confirmado | Grade, `styles.css` e `hub-ui.js` | Use 2×2 em 1366×768 a 125% ou Linhas numa janela baixa. A lista de eventos era ocultada ou limitada por seletores de posição. | O histórico continua alcançável com rolagem local. A seleção pelo timestamp exclui contas e blocos ocultos. |
| P1 | Bug confirmado | Sons e sino, `main.mjs` | Altere o canal de Shiny de amigo. A interface reconhecia o evento, mas o processo principal descartava a edição dessa chave. | A chave é reconhecida na normalização e na gravação. O renderer mantém uma instalação dos listeners de amigos. |
| P2 | Bug confirmado | Exibir dados, `hub-ui.js` e `styles.css` | Desmarque KPIs com gráficos marcados. As curvas desapareciam junto com o bloco de valores. | Os dois controles persistem separadamente. A Grade desenha gráficos avulsos quando os KPIs estão ocultos. |
| P2 | Oportunidade | Configurações → Alertas do farm, `farm-alerts.mjs` | Compare duas contas com saldo e estoques diferentes. Um aviso sem contexto confunde prejuízo sustentado, compra isolada ou falta da bola selecionada. | Preferências começam desligadas. Os avisos identificam conta, evidência e caminho de investigação. |
| P2 | Hipótese a reproduzir | Jogo ativo, HUD e Mini-HUD, `main.mjs`, `game-viewport.js` e `minihud.js` | Compare o palco e a área coberta pelo HUD com jogo autenticado, incluindo pop-out e redimensionamento. | Medir o espaço efetivo e verificar acesso a botões do jogo após abrir, mover, fechar e reabrir. A revisão isolada mede o palco sem jogo. |
| P2 | Hipótese a reproduzir | Android e Ultra-Eco, `mobile-sync.mjs` e `multi-daemon.mjs` | Passe duas contas entre PC e Android, simule rejeição parcial e restaure o dispositivo de origem. | Somente as contas assumidas pelo destino param na origem. O Android precisa de teste em dispositivo para confirmar interação e retomada. |

A central do sino, os atalhos e a ação de maximizar pelo cabeçalho já existem. Na linha de base, as quatro abas ainda tinham numeração e status em 1366×768 a 125%. Os nomes das contas fora de foco desapareciam. O problema histórico de área vazia no jogo autenticado continua como hipótese. Em relação às fotos, a Grade preserva molduras por conta, as três séries e a lista por conta. A comparação isolada deixa o jogo fechado ou usa dados simulados.

As capturas enviadas durante a revisão mostram a 1.0.28 em uso. Em Colunas, o resumo inferior mantém HP, XP, métricas e apenas uma linha do histórico em alguns cartões. No Destaque 1+3, as três contas secundárias chegam aos eventos antes de exibir todo o bloco de KPIs. No resumo à esquerda, a largura reduzida pede uma coluna com rolagem própria. A revisão acrescenta uma densidade de contingência para resumos largos e baixos e mantém duas linhas no cabeçalho de contas estreitas, com a hunt visível abaixo do nome.

## Organização e leitura

- **Grade confortável** mantém três séries lado a lado quando há espaço e reserva a parte inferior para eventos. **Grade compacta** recolhe os filtros em um controle identificável e mantém o restante no cartão rolável. O cabeçalho mantém conta, hunt confirmada, estado e ação.
- **Painel + Jogo** concentra os detalhes na área do painel quando o jogo está fechado. **Configurações** mantém as seções de aplicativo separadas do seletor **Editar conta**. **Lives** mantém o escopo visível junto aos totais.
- **Espera** aparece no envio da hunt, no ciclo de Lives e na suspensão temporária por plataforma. **Falha** deixa o fluxo acionável. **Offline** e **Aguardando status** distinguem informação confirmada e canal ainda sem leitura. A Grade mantém a ação de conexão na conta correspondente.
- Os temas Fogo, Planta e Água reaproveitam os motivos pixel existentes no contorno e no rodapé do cartão. A área de HP, XP e gráficos mantém as superfícies já usadas no Hub. Efeitos desligados removem a decoração adicional. O destaque do evento usa movimento curto no modo Animado, respeitando as preferências do sistema e a pausa do Hub.

## Métricas e gatilhos

| Leitura | Fonte e período |
| --- | --- |
| XP/h e lucro/h | `stats.xpPerHour` e `stats.netGoldPerHour`. Contadores da sessão por hora de atividade. Lucro usa ouro creditado menos custo de itens contabilizado. O sinal distingue prejuízo, e `…` indica os primeiros 60 s nos cartões de monitoramento. |
| Capturas e abates | Totais confirmados da sessão. A curva de capturas representa o percentual capturas ÷ abates. Amostras de curva surgem a cada 10 s com até 30 min de retenção. |
| Shinies e tempo ativo | Vistos, capturados e escapados na sessão. O tempo vem de `stats.uptimeSec`. |
| Estoque | Leitura do inventário da bola escolhida pela rotina de reposição. Estimativa usa os arremessos observados do mesmo item, a partir de três unidades e um minuto. Uma bola abaixo do limite pode coexistir com estoque de outro tipo. |
| Idade | O cabeçalho sinaliza dados atrasados após 45 s sem tráfego recebido do jogo, em sessão ativa. A série é local à janela. O histórico mostra o horário de cada evento e empates usam a ordem estável do slot. |
| Prejuízo e rotina bloqueada | O monitor usa duas metades da janela configurada com atividade e prejuízo em ambas. A rotina inicialmente coberta é a reposição parada pela reserva de ouro, a partir do relatório recente do motor. Condição precisa persistir 10 s e cada tipo tem intervalo mínimo de 60 s após normalização. |

## Caminhos de execução

O renderer envia conta e ação pelo preload. O processo principal roteia para o controlador por conta. A sessão Embutida usa a ponte do webview. Headless e Eco usam o controlador com WebSocket próprio, e fechar o jogo no Eco só conclui após a transição aceita para a conta. Ultra-Eco usa o daemon e suas instâncias dos controladores, sem bandeja nem sino Electron. O Mini-HUD e pop-outs são outras janelas do mesmo processo principal. O mobile usa a API local e o protocolo de pareamento e transferência.

Twitch e Kick passam pela ponte de Lives da conta, com seleção de canais, requisições de progresso, resgate e sincronização de bônus nos caminhos já suportados. O campo de próximo ciclo vem do agendador local. A espera 429 vem de `Retry-After` quando disponível. A indicação de resgate vem da resposta da plataforma. Os bônus ativos vêm do estado do jogo e continuam em uma área própria. A caixinha Twitch tem caminho de chat autenticado no Electron como alternativa quando necessário. Seguir canal na Kick e consentir com login pedem ação da pessoa. Os novos alertas opt-in rodam no processo principal do Hub, inclusive para contas em Headless. A entrega desses alertas no Ultra-Eco e no Android requer integração própria.

## Lotes e verificação

| Lote | Implementação | Verificação |
| --- | --- | --- |
| Isolamento | Pinagem da conta em Lives, troca de lista com foco, descarte de consulta obsoleta em mudança de escopo e confirmação da troca manual de hunt | `hub-ux.test.mjs`, `headless.test.mjs`, `tower-engine.test.mjs` |
| Componentes | Curvas de sessão, controles independentes, lista rolável, timestamps e decoração sob os efeitos existentes | `hub-ux.test.mjs`, `metrics-format.test.mjs`, `captura-detalhe.test.mjs` e capturas Electron |
| Desempenho | Renderização de blocos visíveis, campos de card em cache, remoção de instalações duplicadas e atualização de eventos quando a lista muda | `perf-meter.test.mjs`, `snapshot-delta.test.mjs` e medições antes/depois |
| Lives e alertas | Ciclo concorrente deduplicado, estado de vínculo, bloqueio por plataforma e monitor opt-in por conta | `live-rewards.test.mjs`, `farm-alerts.test.mjs`, `bell.test.mjs` e `bell-renderer.test.mjs` |
