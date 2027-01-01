# Changelog

Uma linha por versão. Ao publicar, mova o conteúdo de "Unreleased" para a nova versão (o workflow usa o texto da seção como nota da Release).

## Unreleased

## 1.0.74

- Celular: uma conta com "Usar automações do jogo" ligado não passa para o celular, porque precisa do jogo aberto no PC. Antes, o app trocava de tela mesmo assim e aparecia sem nenhuma conta. Agora ele diz o motivo e não troca nada.
- Celular: botão "Ativar automações do Nexo" na lista de contas. Ele libera a conta para farmar no celular sem precisar mexer na configuração do PC.
- Celular: com as contas já farmando no celular, sincronizar de novo fica bloqueado até você devolver o farm ao PC, e o app mostra um atalho para abrir o farm do celular.
- Celular: um espaço vazio aparece como "Sem conta" em vez de "Erro".
- Celular: ao passar o farm do PC para o celular, as contas podiam parar no PC e não aparecer no celular. Acontecia quando o farm do celular já estava ligado: ele só lia as contas ao abrir. Agora ele as recebe também com o farm ligado.
- Celular: a conta que não conseguir iniciar no celular volta a farmar no PC, em vez de ficar parada nos dois. Se nenhuma conta estiver conectada no PC, o app avisa e não troca nada.
- Celular: o app espera até 45 s para o farm abrir, porque alguns celulares demoram logo depois de uma atualização. Se não abrir, a troca é cancelada e as contas voltam ao PC.
- Celular: "Salvar cópia das 4 contas" dizia que a cópia estava salva mesmo sem salvar nada no app do Android. Agora ele copia o texto e avisa quando não consegue.

## 1.0.73

- Celular: o QR Code não aponta mais para uma placa de rede virtual (VirtualBox, VMware, VPN ou hotspot do Windows). Nesses PCs, o celular mostrava "não é possível acessar esse site" mesmo no Wi-Fi certo.
- Celular: se o firewall do Windows estiver bloqueando o celular, a tela do QR Code avisa e mostra o botão Liberar o celular. O Windows pede a sua permissão, e a liberação vale só para aparelhos da mesma rede.

## 1.0.72

- Celular fora de casa: não fica mais preso em "Conectando". A Cloudflare está demorando para colocar endereços novos no ar, e o Nexo desistia em 1 minuto e recomeçava do zero. Agora ele segura o mesmo endereço até funcionar e mostra "Preparando" enquanto isso, o que pode levar 15 minutos ou mais.
- Celular fora de casa: se a Cloudflare recusar endereços novos por excesso de pedidos, a tela diz isso e o Nexo espera 10 minutos ou mais antes de pedir outro, em vez de insistir.
- Celular fora de casa: uma queda curta da internet de casa não troca mais o endereço.
- Windows: com o Nexo na bandeja ou minimizado, o Windows não o coloca mais em economia de energia nem no Modo de eficiência. Para o PC não suspender, continue usando Manter o PC acordado.
- Celular: quando o app só controla o PC, um aviso no alto diz que você está no modo controle remoto e leva a sincronizar as contas, para farmar fora de casa sem o PC.
- Celular: a aba Celular mostra quais contas já têm Twitch e Kick vinculadas e deixa vincular as que faltam. No Wi-Fi de casa, o login abre na tela do PC.
- Guia: novo passo a passo para farmar só com o celular, com o PC desligado (Android), no README. O PC só é necessário na primeira vez.

## 1.0.71

- Apoiar: nova aba com QR Code do Binance Pay, para escanear com o app da Binance.
- Conexão: depois de uma queda, as contas voltam uma por vez, com 5 a 14 s entre elas (8 a 20 s se o servidor reiniciou). Clicar em Iniciar continua conectando na hora.
- Abertura do app: 6 a 15 s entre uma conta e outra.
- Mercado: as contas do mesmo PC dividem o resumo usado pelo Sniper e o histórico do Advisor, em vez de cada uma pedir o seu.
- Sniper: nunca consulta antes do intervalo que você configurou. Com o Mercado parado por muitas rodadas, a espera sobe aos poucos até 3 a 5 min e volta ao normal com qualquer oferta.
- Leilão: o lance espera pelo menos 0,9 s. Se não der tempo antes do fim do lote, nada é enviado. Longe do fim, a consulta fica mais espaçada.
- Destino dos drops: o Depósito é arrumado em lotes, a cada 8 a 15 drops ou de 20 a 45 min, e os sacrifícios vão juntos num pedido só. Preço e configuração são conferidos de novo na saída. Com a Auto Venda do jogo ligada, sai na hora, como antes.
- Torre, Boss, Safari e Arena Mística: treino, drops, ovos e consultas de fundo esperam a saída. Na Torre, nenhuma troca de hunt é enviada.
- Treinador: a conta só cura e volta para a hunt depois que as trocas de equipe da fila saíram, e pula a cura se todos estão com a vida cheia.
- Equipe automática de PvP: só troca uma equipe completa se a nova for mais de 4% mais forte.
- Menus, Mercado e Drops: um pedido por vez entre eles, e a volta de uma pausa não solta tudo junto.
- Windows: o Nexo sempre aparece como Nexo PokeBot, com o ícone certo. Se algo o abrir pelo `electron.exe`, ele troca sozinho, e o atalho "Electron" do menu Iniciar é retirado mesmo se veio de outra pasta.
- App Android: ele se atualiza sozinho. Procura versão nova até duas vezes por dia, baixa no Wi-Fi, confere o arquivo e instala com o app fora da tela. Dependendo do celular, o Android pede uma confirmação.
- App Android: a atualização não interrompe o farm do celular. Ela espera ele parar, ou você toca em Atualizar agora e ele volta depois.
- App Android: nova tela Atualizações do app, com Atualizar sozinho, Baixar só no Wi-Fi e Procurar agora. Segure o dedo no ícone do app para abrir.
- App Android: desta vez ainda é preciso desinstalar, instalar de novo e parear com o PC. Se você farma no celular, devolva as contas ao PC antes. Depois desta versão, as próximas entram por cima.
- App Android: não pede mais a câmera e não fecha mais por inteiro quando o Android encerra a página para liberar memória.

## 1.0.70

- Automações do jogo: cada uma das 19 ganhou um botão para ligar e desligar sem sair do Nexo, no PC e no celular. O botão só muda quando o jogo confirma, e nada é repetido sozinho.
- Automações do jogo: as que têm configuração própria (Prey, Repor itens, Chocadeira, EXP Share, XP da Casa, Rodízio PvP, Radar, Vender no RMT) usam o que você montou no jogo. Sem isso, o botão diz o que falta.
- Automações do jogo: Auto Venda, Auto Coleção, Vender no RMT e o Radar que compra sozinho pedem confirmação antes de ligar.
- Automações do jogo: dá para aplicar as mesmas mudanças em várias contas, uma de cada vez e com intervalo entre elas. Se a Auto Coleção não ligar, a Auto Venda daquela conta não liga.
- Automações do jogo: quando uma para sozinha, a Atividade e a lista mostram o motivo, como falta de VIP, de gold ou de itens.
- VIP: aviso 24 h antes de acabar, com as automações do jogo que vão parar.
- Comandos do jogo: o Nexo confere no código público do PokeIdle se cada ação ainda existe. A que sumiu não é enviada e aparece na Atividade. Se não der para conferir, tudo segue como antes.
- Comandos do jogo: se os campos de uma ação mudarem, a Atividade avisa que ela pode falhar até sair uma atualização.
- Exportar CSV: saiu a opção "Pokémon (Servidor)", que dizia ter enviado e nunca baixava nada, porque o jogo não tem essa exportação. Drops, Sessão, Shinies e Mercado continuam.
- Mercado: saiu o botão Cotar Lote, que nunca mostrava resultado.

## 1.0.69

- Destino dos drops: só mexe no Pokémon que o jogo avisou como captura sua. O que veio de compra, leilão ou troca fica quieto no Depósito.
- Destino dos drops: sem nota ou com a evolução fora do catálogo, o Pokémon não é vendido, anunciado nem sacrificado.
- Preço sugerido: com só 2 vendas parecidas a confiança passa a ser baixa. O Pokémon não é anunciado, vendido ao NPC nem sacrificado por causa delas, e fica no Depósito para você decidir.
- Destino dos drops: o limite de anúncios por hora continua valendo depois de reabrir o app.
- Sniper: compra sem resposta do jogo é conferida no histórico de compras. A regra não fica mais travada à espera de um clique em Liberar quando o histórico resolve.
- Sniper: o saldo e a reserva são conferidos de novo na hora de comprar.
- Sniper: a regra de Pokémon compara o nome inteiro da espécie. "Mew" não pega mais Mewtwo, e um pedaço de nome, como "Char", deixa de valer.
- Sniper: com IV mínimo, uma página inteira sem ninguém que sirva leva à próxima, até a terceira.
- Sniper: gemas que o jogo já descontou não são mais reservadas de novo.
- Sniper: mudar uma regra não apaga mais as consultas de outras telas do Mercado que esperavam na fila.
- Atividade: dá para marcar mais de um filtro, escolher quais avisos do Sniper aparecem e deixar na tela só os shinies recentes.
- Repor agora: não compra em dobro o item que a reposição automática já tinha na fila.
- Raid: a equipe salva por você não é trocada pela automática.
- Resgatar tudo: leva também o Sacrifício que esperava a pausa dos menus.
- Treinador: se o jogo não concluir a troca de equipe em 2 minutos, a conta volta para a hunt e tenta de novo em 30 minutos.
- Treinador: a troca de equipe passa na frente das tarefas de rotina, para a conta não ficar parada no Centro.
- Captura: com três ou mais caídos no chão, as bolas saem em sequência mais rápida.
- Leilão: lance coberto ou recusado porque o preço subiu gera cotação nova, sempre dentro do seu teto.
- Ginásio: o prazo do desafio conta a partir do envio, e a recusa de outro pedido não gasta mais as 24 horas dele.
- Torre: a entrada pedida por você não tira a conta de um boss, Safari, Casa ou Arena Mística.
- Auto-Boss: espera o intervalo do jogo também depois de uma luta que você abriu.
- Centro: a conta volta para a hunt 15 s depois de pedir a cura, mesmo que a vida cheia não apareça.
- Arena Mística: entrada recusada pelo jogo é tentada em intervalos cada vez maiores, e Safari e Torre seguem nesse meio-tempo.
- Evolução para a Pokédex: usa o exemplar menos valioso. Equipe, Coleção, especiais, PvP, Raid, casa e fila do Treinador nunca são gastos.
- Equipe: a troca automática não acontece dentro de boss, Arena Mística, Torre ou Safari.
- Captura: um caído que nenhuma bola permitida pega, ou um shiny que já sumiu, não segura mais a troca de hunt, o Safari e a Torre.
- Raid e Showdown: a inscrição que não chegou a sair é tentada de novo em 15 s.
- Poção automática: o pedido que o jogo não aceita deixa de se repetir a cada 5 s.
- Modo terminal: conta suspensa, rede bloqueada, login ou Termos pendentes encerram com aviso, em vez de reconectar.
- Várias contas: ao trocar de conta no jogo embutido, a fila de ações da anterior é descartada.
- Hunt: um pedido de troca segurado por instantes é tentado de novo sozinho.
- Relógio do PC acertado para trás não para mais as automações.
- Userscript: a rotina automática não fecha a janela do jogo que você abriu.
- Userscript: o Market não abre à toa quando a meta é menor que o mínimo.
- Userscript: um shiny no meio do benchmark de áreas não encerra o teste. Ele espera e mede a área de novo.
- Automações do jogo: quando a do jogo está ligada e valendo, o Nexo deixa com ela e não repete o serviço. Vale para Repor itens, Resgate do Passe, Prey, Chocadeira, Fila PvP, Casa, EXP Share, Melhor hunt e Torre no automático.
- Automações do jogo: se um item zerar por 3 minutos ou o prêmio do Passe não sair em 10, o Nexo resolve.
- Automações do jogo: uma lista nova na Automação mostra quem age em cada uma, o jogo, o Nexo, os dois ou ninguém.
- Cura do jogo: se você desligar Poção, Revive ou Voltar à hunt no jogo, o Nexo não religa. Para devolver, use "Deixar com o Nexo".
- Cura do jogo: dá para escolher quais dos três o Nexo mantém ligados, e a ordem das poções que você montar no jogo é respeitada.

## 1.0.68

- Ritmo das automações: as consultas de menu e as ações que podem esperar deixam de sair em horário fixo e coladas umas nas outras. Os intervalos variam por conta, e a cada 45 a 90 min os menus sem urgência fazem uma pausa de 2 a 5 min. A captura espera em geral de 0,4 a 1,3 s antes de lançar a bola, e menos com shiny ou Pokémon perto de sumir. Poção e o que você clica continuam na hora.
- Várias contas: menus e tarefas diárias (Torre, Boss, Raid) não começam todos no mesmo instante.
- Sniper: o intervalo entre buscas se adapta ao movimento do mercado.
- Torre automática: percebe a virada das 18h sem precisar reabrir a conta e entra na subida do dia novo.
- Torre automática: espera até 30 s pela cura do Centro antes de entrar. A entrada pedida por você continua na hora.
- Torre: depois do chefe, com os vivos de vida cheia e um caído, escolhe reviver. Antes escolhia uma cura sem efeito.
- Torre: a consulta de informações não se repete mais enquanto espera a vez do ranking.
- Treinador: a troca de equipe já começada no Centro termina antes da pausa, e a conta volta para a hunt.
- Leilão: a vez entre contas fica guardada até o lance sair, e o plano não é abandonado se a conta ainda estiver sem nome logo depois de conectar.
- Ginásio: um desafio que não chegou a sair não apaga mais os prazos de 24 h dos outros ginásios.
- Auto-Boss: avisa quando a equipe não fica pronta no Centro em 3 minutos.
- Evolução automática mais leve: sem ninguém pronto, a lista é refeita no máximo a cada 10 s.

## 1.0.67

- PvP: a escalação automática e os botões de formação voltaram a funcionar com as cinco formações do jogo. O Nexo usa uma formação já montada quando ela serve e respeita os 30 min entre edições. Durante a espera, a fila segue com a equipe em campo.
- PvP: com o Rodízio do jogo ligado, a escalação automática não mexe nas suas formações.
- Pokémon guardados em qualquer uma das cinco formações não são mais vendidos nem sacrificados pelo Nexo.
- Venda ao NPC: o valor mostrado segue a regra nova do jogo (espécie e qualidade, shiny vale 10x), sem contar o nível, e usa os preços das espécies de Hoenn.
- Automações do jogo: a lista mostra as 19, com Melhor hunt, Prey automática e Resgate do Passe.
- Chocadeira: o Pokémon que nascer de ovo e não chegar a nota 3,5 na última evolução, sem contar mega, sai da Coleção e vai para o Depósito, antes de o Treinador começar a upar. Shiny e lendário ficam. Dá para desligar em Rotinas.
- Bloqueio do jogo: se a conta for suspensa, a rede for bloqueada ou o jogo pedir novo login ou aceite dos Termos, o Nexo para, avisa e só volta quando você clicar em Iniciar. Antes ele ficava tentando reconectar.
- Limite de contas da rede: a reconexão espera 30 s, como a tela do jogo, e 5 min depois de dez tentativas.
- Recusas do servidor: quando o jogo diz quanto esperar, o Nexo espera esse tempo inteiro. Quando recusa a mesma ação várias vezes, a ação automática espera cada vez mais (30 s, 2 min, 10 min, 30 min), com aviso nas pausas longas.
- Teto de 30 comandos automáticos a cada 10 s por conta. O que você clica não entra nessa conta.
- Hunt: depois de uma queda sem poção e sem Revive, a conta espera no Centro até ter cura, com aviso. Se o jogo disser que a hunt é forte demais, a volta automática para ela para por 1 h. A hunt que você escolhe vai na hora.
- Hunt: a troca automática espera até 8 s para cada caído levar a primeira bola.
- Arena Mística: a bola volta a sair no lendário caído, e o Nexo não tenta trocar de hunt com a conta dentro da arena.
- Centro: a cura não é pedida quando a equipe já está com a vida cheia.
- PvP: espera de 20 s entre as partidas, como o botão da tela (antes 5 s). Com "Ficar na fila" ligado, os prêmios prontos das quests de PvP são resgatados.
- Raid: a equipe automática é escolhida pelo mesmo poder que a tela da Raid mostra.
- Mercado: a renovação automática de anúncios volta a agir sozinha, com uma consulta por hora a "Meus anúncios". Quem já tem a opção ligada passa a pagar as diárias, dentro do limite escolhido.
- Mercado: a sincronização do Consultor respeita os 5 s entre buscas, e o Sniper não abre um item que a conta não tem como pagar.
- Destino dos drops: com "Anunciar no mercado" ligado, o Pokémon que costuma vender em gemas fica no Depósito para você anunciar, em vez de ser vendido ao NPC ou sacrificado.
- Auto-Boss refeito: antes ele pedia um boss que não existe no jogo e não tinha efeito. Agora leva a conta ao Centro, cura a equipe e usa o botão Desafiar no boss do dia que dá o prêmio escolhido, na maior região que a equipe aguenta. Para na reserva de Boss Tokens (10, dá para mudar) ou na primeira derrota do dia, e não usa a repetição VIP do jogo. Como passa a gastar tokens de verdade, ele vem desligado para todos nesta versão: quem quiser liga de novo em Rotinas.
- Bosses do dia: o cartão mostra os três bosses de cada região com o prêmio certo de cada um.
- Taxa em gemas: o valor líquido segue a conta do jogo, por faixa de preço (13% até 500, 10% até 5.000 e 7,5% acima).
- Consultor mais leve em contas com milhares de Pokémon.
- README: a seção de regras segue o texto dos Termos de 28/12/2026 e explica que cada ação depende do que você configurou.

## 1.0.66

- Lives: cada buff tem o próprio tempo guardado. Dá para escolher, por exemplo, 1 h de XP, 12 h de captura e 24 h de shiny. Quem já usava um tempo único continua com ele nos três até mudar. Vale no Hub e no painel web, e as barras mostram a meta de cada um.
- Lives: previsão dos buffs no cartão. Para cada buff marcado, mostra quando sai a próxima compra e quantas horas por dia os pontos sustentam, com aviso quando a meta não cabe na renda. Aparece depois de 24 h medidas.
- Lives: até 30 ao mesmo tempo em cada plataforma (antes 12). A tela mostra o custo somando as contas e avisa acima de 12.
- Captura: todo Pokémon caído leva bola, em qualquer modo, com as espécies que faltam primeiro. O jogo só decide se é shiny na hora do arremesso, então pular um caído era perder a chance. As bolas saem uma por vez, e a captura automática do VIP não é mais desligada pelo Nexo.
- Intervalo de 5 s entre contas no que mexe com outros jogadores: compra do Sniper, anúncio e renovação no Mercado, lance no Leilão, fila de PvP, Ginásio e troca de hunt no Top Catch. O que você clica continua na hora. O PvP perto do prazo de 24 h passa na frente.
- Compras, resgates e outras ações que podem esperar saem uma por vez em cada conta, com 0,7 s entre elas.
- Correção: uma compra ou evolução sem resposta do jogo travava a reposição de bolas e as evoluções até reabrir o Nexo.
- Correção: se a conexão caía durante uma atividade, a conta podia ficar parada no Centro em vez de voltar para a hunt.
- Correção: passe, prey, ovos e Torre automática insistiam sem parar quando o jogo recusava. Agora esperam cada vez mais entre as tentativas.
- Correção: a entrada na Torre pedida por você sumia sem aviso quando a conta estava em combate.
- Depot e Coleção: o limite certo é 5.000. Os avisos aparecem com 90% e 95% das vagas ocupadas.
- Raid: a equipe automática leva em conta o tipo do chefe do dia. Tabela do Sacrifício e passivas atualizadas com as do jogo.
- Verificação de pessoa do jogo: o Nexo avisa e segura compras, resgates e entradas automáticas até você resolver na janela do jogo. Ele nunca responde por você.
- Perfis: desfazer a troca de perfil devolve o tempo guardado de cada buff.

## 1.0.65

- Botão do Discord do Nexo no topo do Hub, ao lado de Apoiar: abre o convite do servidor no navegador.
- Aviso novo, em destaque: "Desligue o Eco do jogo e ligue só o Eco do Nexo". Aparece quando o Modo Economia é ligado na tela do jogo ou quando os Pokémon caídos param de aparecer com o jogo aberto, porque nesse caso o Nexo pode perder capturas.

## 1.0.64

- Top Catch: depois da captura que conta na semana, o Nexo espera 5 s antes de trocar de hunt, em vez de trocar no mesmo instante. Trocar de hunt pelo painel continua na hora. O script do navegador também espera 5 s.
- Troca de hunt automática: o mesmo pedido não sai mais duas vezes seguidas enquanto o jogo ainda não confirmou a troca.

## 1.0.63

- Termos do PokeIdle: o texto mudou em 27/12/2026 e agora só permite a automação do próprio jogo. O README explica o que isso muda. Para não usar automação de fora, ligue "Usar automações do jogo" em cada conta. Quem segue com as automações do Nexo deve ler os Termos antes: o risco é da conta.
- Novo: "Usar automações do jogo (precisa de VIP)", em Automação, no cartão "Automações do jogo". Com ela ligada, o Nexo não manda nenhum comando ao jogo naquela conta e quem age é o próprio PokeIdle, com o jogo aberto. O cartão mostra se o VIP está ativo e quais das 16 automações do jogo estão ligadas. Vem desligada: sem mexer nela, tudo continua como antes.
- Regras da tela: todo comando do Nexo passa por uma conferência antes de sair, com as mesmas travas da tela do jogo: espera entre trocas de Pokémon (3 s) e de ordem da equipe (10 s), combate e espera da hunt, nível, VIP, Pokémon desmaiado e verificação do Mercado. O que a tela não deixaria fazer não é enviado, e o motivo aparece na Atividade.
- Mercado no ritmo da tela: o Sniper faz uma busca por vez, a cada 5 s (o mesmo passo do botão Atualizar do jogo), em vez de várias no mesmo instante. Ele compra um anúncio por busca, depois de 2 s, e não volta mais no exato momento em que um anúncio é liberado. A compra em lote sem cotação saiu. Cancelar vários anúncios e renovar também vai um por vez.
- Torre: a vantagem do andar é escolhida depois de 3 s com a escolha aberta, e não no mesmo instante.
- PvP: a fila só é pedida com o nível mínimo e a equipe montada, como no botão do jogo.
- Código de verificação: se o jogo pedir o código para comprar, anunciar ou descartar, o Nexo para de tentar e avisa que a ação só sai pela tela do jogo.
- Cura: o Nexo não usa mais poção depois do Revive. Quem cura é a poção automática do próprio jogo.
- Economia do jogo: quando você liga a economia na tela do PokeIdle, o Nexo não interfere mais. Nesse modo o jogo não mostra os Pokémon caídos e a captura, que continua pelo que aparece nos combates, pode perder alguns; para pegar todos, desligue a economia.
- Oferenda removida do Nexo, porque saiu do jogo. Quem usava Oferenda no destino dos drops passa a deixar os Pokémon no Depósito.

## 1.0.62

- Novo: caixa de salve, em Lives, no cartão "Canais e chat". Escreva uma vez e o Nexo abre o chat de cada live ao vivo, da Twitch e da Kick, com o texto já copiado: você cola e envia. Depois do primeiro envio dá para ligar um lembrete a cada 4 horas. Nada é enviado sozinho.
- Novo: rendimento das lives. Mostra quantos pontos por hora cada canal rende, separando assistir de caixinha, e por quanto tempo cada buff ficou ativo. Aparece depois de 1 hora medida.
- Lives da Twitch: cada canal volta a receber o sinal de "assistindo" a cada minuto. Com muitas lives abertas ele saía só a cada 3 ou 4 minutos.
- Caçada: o bônus de loot de evento entra certo na conta do lucro.

## 1.0.61

- Novo: "Jogar 1 partida antes das 24h sem PvP". Quem tem 1500 PR ou mais perde pontos ao ficar 24h sem jogar: o Nexo entra na fila antes do prazo, joga uma e para. Vem desligado, em Equipe e PvP.
- Lives: escolha a ordem de compra dos buffs. O padrão agora é Shiny, Captura e XP; antes era sempre XP primeiro. A tela avisa quando um buff da ordem não está marcado para compra.
- Novo: "Preços por nome", em Mercado e economia. Coleção, Depot e todas as espécies em texto, com o preço em que venderam nos últimos 30 dias e um campo para anotar quanto você quer pedir em gemas. O seu preço aparece na ficha do shiny.
- Convite para apoiar o projeto: aparece no máximo uma vez por semana, com atalho para o Pix ou para copiar o nick "gake" e enviar pelo jogo. "Não mostrar mais" desliga de vez.
- Tela de abertura nova: um Pokémon shiny animado em destaque, sorteado a cada abertura, e outro correndo na barra com rastro de estrelas. A barra só avança quando uma etapa termina de verdade, e a janela não fica mais borrada com a escala do Windows acima de 100%.
- Celular: agora também avisa quando a Coleção está quase cheia, quando a Raid ou o Showdown vai fechar sem a conta inscrita e quando você perde um ginásio. Segue a opção "Windows" de cada aviso.
- Novo: aviso quando uma conta para sozinha, no PC e no celular, com o motivo. Pausa feita por você não avisa.
- Novo: "Resumo do dia no celular", com tempo farmando, ouro, capturas, shinies e o que ficou pendente. Vem desligado, em Contas e conexões, no cartão Celular.
- Raid: com a inscrição automática ligada, a Torre automática sempre deixa 1 Boss Token guardado. O Nexo avisa se faltar token com as inscrições abertas.
- Novo: desafio automático de Ginásio. Usa só o time que você salvou no ginásio, só com poder pelo menos 10% acima do líder, no máximo uma vez a cada 24 horas em cada um. Vem desligado, em Eventos automáticos.

## 1.0.60

- Novo: use o app do celular fora de casa, no 4G ou 5G. No PC, abra Celular e ligue "Usar fora de casa". Vem desligado, e na primeira vez o Nexo pede para baixar o programa oficial da Cloudflare (56 MB).
- O app Android troca sozinho entre o Wi-Fi e o acesso de fora. Só o painel passa pela Cloudflare: o jogo continua na internet da sua casa, sem VPN nem proxy.
- De fora, só entra celular já conectado ao PC. Copiar ou transferir contas e o código de 6 números continuam só no Wi-Fi.
- Conta caída, erro e shiny agora sempre avisam no celular. Aviso que falha por queda de rede é enviado de novo, e avisos repetidos viram um só.
- O app avisa quando o PC para de responder e quando ele volta. Isso vale com o acesso de fora ligado.
- O celular continua conectado depois que o PC reinicia ou o Nexo atualiza.
- Os avisos voltam sozinhos quando o celular reinicia. Botão "Enviar aviso de teste" no PC.
- **Android:** desinstale o app antigo, instale o novo e leia o QR Code em casa, no Wi-Fi. O Android não deixa instalar esta versão por cima da antiga.
- **iPhone:** leia o QR Code de fora de casa no PC. O endereço muda quando o PC ou o Nexo reinicia, e aí é preciso ler de novo.

## 1.0.58

- O Windows mostra "Nexo PokeBot" no lugar de "Electron": o app retira o atalho antigo que causava a troca de nome.
- Atualização que falha no meio volta sozinha para a versão anterior e reabre o app, sem deixar arquivos misturados. Antes de baixar, confere espaço em disco e permissão. Vale a partir da próxima atualização.
- Instalar por cima confere se o ZIP foi extraído por inteiro e pede ao app aberto para salvar antes de fechar.
- Se o app não conseguir abrir, agora ele diz o motivo e onde está o registro.
- O crash.log não guarda mais token, cookie, e-mail nem o nome do usuário do Windows.
- Melhor hunt mais confiável: um revive isolado não marca a hunt como arriscada, e o tempo pausado, boss, Casa e Safari não entram na medida. Hunt que dá prejuízo cai no ranking.
- Lucro da sessão passa a somar a venda automática das capturas.
- Troca automática de Pokémon e da Torre não fica mais alternando entre os mesmos dois.
- Objetivo de coleção não escolhe hunt ainda trancada, e a evolução para a Pokédex pula o Pokémon recusado por 30 minutos.
- O .bat do modo Eco funciona sem Node instalado.
- Celular com visual novo: as 4 contas cabem na tela, cada uma com o estado escrito, resumo no topo e o motivo quando uma conta dá erro.
- Celular: avisa quando perde a conexão com o PC e mostra a hora dos dados. "Zerar" pede confirmação.
- Sino: o mesmo aviso em várias contas vira um só, com "Corrigir nas 3". Sessão vencida ganhou "Reconectar".
- Alertas do farm salvam sozinhos.
- Resumo das contas mostra o motivo do erro, e os avisos amarelos cabem em uma linha.
- Visual do PC mais limpo: cabeçalho da conta em uma faixa, números maiores na Grade e menos caixas no Resumo.
- Limpa o cache dos navegadores de lives e login que ficou parado e grava menos no disco.
- Jogo aberto usa bem menos processador: os brilhos animados do jogo vêm desligados. Para religar: Configurações, Desempenho e início.
- Com você em outra janela, os jogos baixam para 30 quadros. O farm não muda.
- Modo Eco automático após 1 minuto na bandeja agora vem ligado. Os jogos voltam quando você reabre o Nexo.
- Jogo que cai reabre sozinho. Se cair 3 vezes em 10 minutos, a conta segue no Modo Eco e o Nexo avisa.
- Avisa quando o PC ficou suspenso com conta farmando, com os horários.
- Painel de desempenho mostra a RAM como o Gerenciador de Tarefas.
- "Enquanto você estava fora" mostra no topo as contas que pararam, com o motivo e "Reconectar".
- Botão "Copiar diagnóstico" no menu "...": texto pronto para pedir ajuda, sem nick, login nem token.
- Celular: "Corrigir" direto no aviso, e "Pausar todas" pede confirmação.
- Guia inicial mostra as cores de cada tema.

## 1.0.57

- Modo Eco: corrigida uma causa do erro de WebSocket, em PC com antivírus que inspeciona a conexão ou rede com proxy. O Eco agora segue os certificados e o proxy do Windows, e o erro diz o motivo.
- Novo: dicas. Uma linha na Visão geral avisa quando um recurso desligado ajudaria a conta naquele momento, como poção acabando ou ovo parado com vaga na chocadeira. Nada é ligado sozinho, e dá para desligar em Configurações, Exibição.
- Primeiro login mais simples, com um único botão "Entrar".
- Botões rápidos (Repor, Passe, Prey, Lives, Sniper e Centro) mostram o motivo quando a ação é recusada.
- Avisos aparecem por cima das Configurações e do guia inicial.
- Reconexão mais calma quando o servidor aceita e derruba em seguida.
- Sniper não faz compra nova enquanto a contagem anterior não estiver salva no disco.
- O app abre mesmo quando o Windows reserva a porta que ele usa.
- Os arquivos .bat de recuperação pedem ao app para salvar e fechar antes de encerrar.
- Mais de 200 textos traduzidos para o inglês, e "gold" com o mesmo nome em todas as telas.
- Resumo das contas: os botões do cartão não ficam mais cortados em telas de 1536x864 quando há aviso.
- Opções de desempenho e a busca de atualização avisam quando falham, e o controle volta ao valor real.
- Trocar de conta no mesmo espaço não herda mais o voto nem as esperas do treinador da conta anterior.
- Conta pausada ou caída para de rodar tarefas agendadas, e o CSV exportado sai da memória depois de baixado.
- Textos mais fáceis de ler: contraste corrigido em filtros, notas e no botão Abrir jogo.

## 1.0.56

Atenção: a renovação automática de anúncios (desligada por padrão) agora para quando as diárias somadas passariam de 25% do preço. Se você já usa, confira o limite em Automação.

- Fechar a janela com conta farmando agora pergunta: continuar na bandeja ou encerrar. Dá para lembrar a escolha e mudar depois em Configurações ou no menu da bandeja.
- Novo alerta "Farm parado": avisa depois de 8 minutos sem abates (ajustável), com o motivo provável e o botão "Voltar à hunt".
- Conta pausada por você continua pausada depois de atualizar ou reiniciar o app.
- Buff de Shiny: a conta volta à hunt anterior mesmo se o app reiniciar, e respeita a troca de hunt feita por você.
- Top Catch e Pokédex: as opções de bola originais voltam mesmo depois de reiniciar.
- Sniper: compra sem resposta do jogo continua reservada depois de reiniciar e pausa só a regra dela, com o botão "Liberar".
- Sniper: teto diário opcional de gold e gemas por conta, e confirmação ao ligar a compra automática sem quantidade máxima.
- Sniper: corrigido o caso em que mexer numa regra apagava a contagem de uma compra e permitia comprar além do máximo. Lotes contam cada anúncio.
- Mercado: a renovação de anúncios tem limite de custo (10, 25, 50 ou 100% do preço), para em 7 renovações nos anúncios em gemas e não repete o mesmo pedido sem parar.
- "Resgatar tudo" respeita o mínimo de pontos e o boost ativo do Sacrifício.
- Leilão: aviso quando uma queda de conexão desliga o lance automático.
- "Falha de conexão" avisa uma vez por queda e também quando o jogo recusa a sessão.
- Corrigido: fechar o Hub com live oculta aberta deixava o app sem janela; desligar o Windows perdia gravações do histórico; fechar o app descartava até 5 minutos da hunt em andamento.
- Celular: "Pausar todas" também segura contas em espera ou reconectando.
- Interface: nomes das contas e níveis dos Pokémon aparecem melhor em telas menores; a grade, o resumo e a barra sobre o jogo se ajustam à tela.
- Interface: painel da conta mais compacto, Resumo das contas com números maiores e Mini-HUD legível na largura mínima.
- Interface: posição do painel e do resumo reunida no menu "Layout", e menu "Exibir" sem rolagem.
- Configurações: avisos reunidos em um só lugar, nova seção "Desempenho e início", busca que acha opções escondidas e explicação do efeito nas opções.
- Guia inicial guarda as escolhas e pode ser retomado de onde parou.
- Textos mais simples em avisos, diálogos, registro, painel do celular e painel web. "Modo Eco" e "Jogo aberto" têm o mesmo nome em todo o Hub.
- Créditos, licença e link do código aparecem na janela de atualizações e no painel do celular.
- Bandeja: nova opção "Entrar no Modo Eco após 1 min na bandeja" (desligada por padrão). Fecha os jogos, mantém as contas farmando e reabre os mesmos jogos quando o Hub volta. Conta pausada continua pausada.
- Bandeja: um clique simples no ícone volta a abrir o Hub depois que o Modo Eco libera a janela; antes só o duplo clique funcionava.
- Bandeja: "Iniciar todas logadas" pula quem já está farmando; antes derrubava e refazia a conexão (e o lance automático de leilão).
- Sino: avisos que chegam com a janela liberada pelo Modo Eco ficam guardados (até 100) e aparecem quando o Hub volta. Antes se perdiam.
- Primeiro uso: "Conectar conta", "Importar perfil" e "Colar sessão" voltam a abrir Configurações; não faziam nada.
- Desempenho: o jogo embutido passa a desenhar no máximo 60 quadros por segundo (antes seguia a taxa do monitor, 164 num de 164 Hz). No menu da bandeja, "Jogo a 30 quadros por segundo" deixa ainda mais leve.
- Desempenho: com o Hub na bandeja, ou a conta fora da tela, o jogo para de gastar CPU com animações. O freio antigo só segurava a cena e deixava as animações contínuas rodando.
- Desempenho: as animações contínuas do jogo andam a 12 quadros por segundo, e os brilhos do Hub (borda das contas, topo, sino, áudio) andam em passos.

## 1.0.55

- Drops: pedras de evolução e drops raros passam a ser somados por hunt no histórico. Ao parar o mouse num item da grade de drops, aparece "Onde mais caiu" com as 3 melhores hunts e a taxa por 1000 abates (quando há abates medidos suficientes).
- Disco: o Chrome que o app abre para lives e login ganhou teto de 64 MB no cache HTTP, e o cache de código do perfil é apagado ao abrir quando passa de ~1000 arquivos (só com o Chrome fechado). Na conta 2 esse perfil tinha 1,8 GB.
- Disco: o cache de código do jogo de cada conta (chegou a ~740 MB por conta, 2,9 GB no total) é apagado ao abrir o app quando passa de ~1000 arquivos (~180 MB). O jogo recompila na primeira carga. A checagem custa ~6 ms.
- Disco: o registro de shinies do servidor (.pokebot-shiny-history.jsonl) ganhou teto de 4 MB; passando disso, ficam as ~3 semanas mais recentes. Antes crescia ~30 MB por ano sem limite.
- Inglês: avisos "Conta pausada" ("X is not farming."), "Versão X disponível" e a categoria "Shiny de amigo" do sino ganharam tradução. O teste de varredura passou a cobrir todos os scripts do Hub.
- Interface: os 15 estilos inline fixos que restavam no Hub (Torre, Treino de Batalha, utilidades, mercado) viraram classes; um teste impede que voltem.
- Desempenho: cada sincronização do consultor grava a base de mercado uma vez, no fim, em vez de duas (as médias vão junto).
- Desempenho: iniciar a sincronização do consultor não regrava mais a base de mercado inteira (8,5 MB) só para guardar o horário. Cada regravação evitada poupa ~60 ms de travada e ~9 MB de pico de memória.
- Desempenho: o histórico real das hunts grava no máximo uma vez a cada 15 s (antes regravava o arquivo a cada amostra e, com várias contas, podia adiar a gravação indefinidamente). Ao fechar o app, continua gravando tudo.
- Consultor: o selo "N vendas · atualizada há X" agora anda com o tempo (antes parava no "agora" até chegar venda nova) e ganhou tradução para o inglês.
- Fila de treino: o tempo estimado até o nível alvo agora acompanha a XP/h da sessão (antes ficava congelado até o Pokémon subir de nível).
- Desempenho: drops, drops recentes, ofertas do sniper e filtros do consultor só redesenham quando o conteúdo muda (antes refaziam o HTML a cada atualização, o que também fechava a dica aberta e piscava o hover).
- Inglês: 16 textos que ficavam em português ganharam tradução (atualização do Hub, reconexão, Pokédex, sequência de live, conexão Twitch/Kick, importação do celular, formação PvP, Simulador de Treino e abrir caixa). Achados por uma varredura automática dos textos do Hub.
- Bikes e Casas: o resumo mostra quanto cada casa ocupada repassa (porcentagem da raridade) e a XP/h estimada a partir da XP/h medida do ativo. O resumo inteiro agora tem tradução para inglês.
- Desempenho: a base de vendas do mercado guarda a chave de cada venda como número em vez de texto. Com 50 mil vendas, o heap da base caiu de 15,8 MB para 13,5 MB. Bases antigas são convertidas na leitura, sem perder nem duplicar vendas.
- Precificar Pokémon: abaixo das faixas de preço aparecem a menor e a maior venda usadas e as 3 vendas mais parecidas (data, nível, potência e preço), para conferir de onde saiu o número.
- Bestiário da Hunt: o título mostra quantas espécies do mapa atual já estão no degrau máximo (ex.: "2/5 completos no mapa").
- PvP, Simulador de Treino: abaixo dos dois seletores aparece a comparação lado a lado (nível de Ginásio, nível de Guerra e BST), com quanto um passa o outro. Atualiza na hora em que você troca o Pokémon.
- Consultor de Economia: novo filtro "Com passiva" e etiqueta com o nome da passiva PvP (espécies com BST até 500), para não vender nem sacrificar sem querer um Pokémon bom para montar time de PvP.
- PvP: o quadro de ranking ganhou o selo "PvP Mensal", com a sua vaga no Top Mensal, as gemas que ela paga e quanto paga a faixa de cima. Se ainda faltam partidas válidas, ou se você está fora das vagas premiadas, o selo avisa. O Hub pede esse dado ao jogo a cada 15 minutos, só para quem tem PR.
- Bestiário da Hunt: cada espécie do mapa atual mostra quantos abates, em média, faltam para uma captura com a bola que o bot jogaria ali (já com Capture Boost e bônus de live). Em inglês, o título, o degrau e o ganho total do quadro agora aparecem traduzidos.
- Bestiário da Hunt: o quadro agora mostra primeiro as espécies do mapa atual (inclusive as que ainda não têm abate), com quanto falta para o próximo degrau. Antes listava as espécies mais perto do degrau entre todas, mesmo de outros mapas.
- Níveis ganhos na sessão: o bloco XP/h de cada conta mostra quantos níveis o time e o treinador subiram desde o início da sessão ("Pokémon +4 nív. · Treinador +2 nív."). Zerar a sessão zera a contagem. Em inglês, "Sessão" e "gasto" nos blocos XP/h e Lucro/h passaram a ser traduzidos.
- Ferramentas de Mercado: nova aba Itens com os itens mais vendidos (pedras, Boss Token, fragmentos) em 1, 7 ou 30 dias, a partir da base local de vendas. Mostra a mediana do preço por unidade, a faixa P25 a P75, as unidades, o volume e a tendência contra a janela anterior. Ouro e gemas aparecem em linhas separadas, e os lotes ("44× Venom Stone") viram preço por unidade.
- Modo Eco mais leve: sem jogo embutido e com o Hub escondido na bandeja por 90 s, a janela do Hub é liberada (cerca de 160 a 200 MB a menos). Os motores seguem farmando; o ícone da bandeja abre o Hub de novo e os alertas sonoros tocam por um player do Windows sem janela. Medido numa instância limpa: de 522 MB para 367 MB de working set (137 MB privados, a coluna do Gerenciador de Tarefas). Mini-HUD ou janela destacada aberta mantêm o Hub. Ao liberar, entra no eco total: janelas de live (200 a 300 MB cada) também fecham.
- Atualização: download que caía logo depois de receber dados retomava de uma posição além do que estava gravado, e o pacote saía corrompido (a assinatura recusava e a atualização falhava). A retomada agora grava a fila antes de fechar e parte do tamanho real do arquivo.
## 1.0.54

- Erros soltos no processo principal não abrem mais o diálogo modal: `crash-guard.mjs` grava em `crash.log` (512 KB com rotação, repetições agrupadas por 1 minuto) e avisa no sino. Clicar no aviso abre o Explorer com o `crash.log` selecionado.
- `npm run bench` mede o custo de `getSnapshot` (hub/lite/default) e dos frames de batalha, campo e estado do motor, com conta sintética de 600 Pokémon.
- Grade: o rótulo "Mais recente" voltava em coluna larga por uma container query; saiu de vez, fica só o destaque de fundo.
- Gravação atômica (temporário + rename, com recuo para escrita direta se o antivírus travar o destino) no arquivo de sessão, no par do celular, nas preferências do celular, no estado das lives e na config de som: queda de energia no meio da gravação não deixa mais JSON truncado nem obriga a logar de novo.
- Config de conta ilegível (JSON quebrado) é recuperada sozinha da última cópia boa (`.bak`, regravada a cada carga bem-sucedida). Sem cópia boa, volta ao padrão. Nos dois casos, o arquivo estragado fica em `.ilegivel` e o log da conta avisa.
- Sinal de boot e marcador de update também com gravação atômica: o launcher não lê mais o sinal pela metade logo depois de um update. O estado da extensão do hunt idem, então ela não é mais baixada de novo à toa.
- Config ilegível também aparece no sino por 30 minutos depois de abrir o app (recuperada da cópia boa, ou voltou ao padrão), além do log da conta. Avisos do sino no formato "Conta N · nick. detalhe" agora traduzem o detalhe em EN.
- Avisos de sessão vencida ou ilegível no sino agora em EN (título, detalhe e os seis motivos de sessão ilegível).
- Registro da conta 100% em EN quando o app está em inglês: 122 textos do motor (Centro Médico, Torre, Sniper, sessão, Oferenda, PvP, lives e outros) ganharam tradução. Um teste extrai todo texto novo de log e aviso do motor e falha se ele não tiver EN.
- Alarme de desempenho no `npm run check`: o bench do motor roda com 600 Pokémon e falha se o snapshot ou os frames ficarem cerca de 10x mais lentos que a linha de base. Roda numa etapa própria depois da suíte (`npm run test:perf`), para a CPU do bench não atrasar os testes de tempo.
- Config de som, preferências do celular e estado das lives também têm cópia boa (`.bak`, gravada na primeira leitura válida): arquivo ilegível é restaurado dela em vez de voltar ao padrão, e o estragado fica em `.ilegivel`.
- Temporários órfãos (`arquivo.<pid>.tmp`) que sobram quando o processo morre no meio da gravação são apagados na próxima gravação daquele arquivo.
- Avisos novos (crash.log, config ilegível e recuperada) com tradução EN coberta por teste.
- Teste de fuzz do motor: cerca de 20 mil frames com campos de tipo errado, nenhum pode cair no catch de proteção.

## 1.0.53

- Auditoria completa (8 frentes + revisão final): reforços de segurança e contenção em `updater.mjs` (exigência de `https://`, bloqueio de downgrade em redirect, validação de offset `Content-Range` em HTTP 206, teto de 1024 bytes na assinatura e escape com aspas simples no PowerShell), `main-sync.mjs` (contenção de `rmSync` em `tmpdir()/nexo-update-*`), `avisos.mjs`, `sign-release.mjs`, `build-friend-zip.mjs` (bloqueio de `*.pem`/`.nexo-signing`), `jornada-link.mjs` (`readJsonWithLimit` de 256 KiB), `main.mjs` (bloqueio de subframes no topo de `trustedSender`), `gui-server.mjs` / `mobile-sync.mjs` (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `req.destroy()` em payload grande, rate-limit sem corrida e validação de `account`), `cdp-pipe.mjs` (teto de buffer 64 MiB) e `api-auth.mjs`.
- Robustez de runtime e economia: `Object.hasOwn` e `Number.isFinite` em `ball-selection.mjs`, `farm-presets.js`, `drop-router.mjs`, `evolution-plan.mjs`, `trainer-sniper.mjs`, `team-builder.mjs` e `native-hunt-analyser.mjs`; `workerTimeoutMs` (60s) em `hunt-guide.mjs`; guards de `state.running`/`paused` após `sleep` e remoção de em-dash em `hub-sheet.js` e `telemetry.js`; limpeza de listeners no remount do HUD e `.catch` em ações assíncronas.
- Hub UI, sino e acessibilidade: alerta `session:` mantido no sino até reconectar, null guards em `hub-ui.js`/`renderer.js`, e `.btn.eco-btn` migrado de `font-size: 0` para `clip-path: inset(50%)` no `.btn-txt`.
- Performance do Hub (4 jogos abertos): atualização in-place de sparklines (`updateSparkSlot`), `.wv-sum-buffs` e contadores (`fastDataSig`) sem rebuild de `innerHTML`, remoção do `checkVisibility()` em `highlightNewestMonitorEvent` e cache `topSlotSigs`/`lastTabOrderSig` em `renderTopTabsAndSlots`. Resultado medido: `renderWvSummaries` 29.9ms → 3.5ms, `abas e telas` 11.6ms → 0.3ms, `Desenhar a tela (p95)` 40.4ms → 14.8ms, mutações DOM/s 189.4 → 47.

## 1.0.52

- Buff de Shiny & Hunt: corrigidos os falsos-positivos em `pity.expiraEm` e `live.ate` que impediam o retorno automático da hunt ao acabar o buff de Shiny; corrigido rollback completo de `shinyBuffTries`/`shinyBuffHuntAt`/`shinyBuffReturnSlug`, limpeza ao trocar de conta, revalidação antes de enviar `phase === 'buff'`, recursão infinita em `flushPendingHunt`/`schedulePendingHuntFlush`, oscilação de 12 min no Bestiário, ping-pong sazonal vs `evaluateTeamAutoManage`, Safari com `[Infinity, curto]`, `captureBoost` + `lureActive`, `isInTimedActivity` com `pendingTimedEntryUntil` e limpeza em Centro manual/disconnect.
- Mercado, Economia, Drops, Evolução & PvP: taxa progressiva de Gemas (13%/10%/7,5%) agora usa o **nível** do Pokémon (não o preço), `dailyFeeGold` visível em `drop-router`, proteção P4+ / qualquer `heldItemId > 0` / `anunciado` / `ehTeste`, custo de pedra desconhecido != 0 (distinguindo evolução só por nível), `hasReliableOrbMarket` sem misturar gemas com gold, `baseDexFromSpeciesId`/`dexKeyOf` corrigidos para Megas `14xxx` (`14009 -> 9`), `LENDARIO_OU_MITICO_DEX` + `EVOLUCOES_RAMIFICADAS`, remoção de `?? pedras.NORMAL`, e `market-base` ordenado em O(added) sem travar `s.nota = null`.
- Treinador, Sniper & Performance: fim do ping-pong Centro <-> Hunt com Coleção cheia (`blockedRemove`), `trainerAutoMinNota` sem bypass de `nota == null`, `needLock` com cooldown de 5s, priorização de `autoBuy` e round-robin no Sniper, eliminação de `O(N*Q)`/`Set` duplicado em `getSnapshot`, cache de assets HTTP e `buildHeadlessTarGz`, poda de `listingExtensionRequests`/`sniperPending`/`dropCounts`, assinatura O(1) do feed Shiny no Hub e log deduplicado em `memoDerived`.
- Pontos cegos: `tokenExpiry` em `farm-alerts.mjs` aceitando `exp` em ms e s, encaminhamento seguro de `INT`/`TERM` com escalation e `termux-wake-unlock` em `scripts/termux-start.sh`, repasse das 7 prefs de lives e `try/catch` no `connect()` em `cli-runner.mjs`, poda de `pbTrackedGains` (`ref.deref()`) em `webview-preload.cjs`, auto-limpeza de `rt.kickTimer` em `live-rewards.js` e `.catch()` em `telemetry.js`.

## 1.0.51

- Notificações mais claras: shiny sem nome agora exibe **Shiny visto não capturado** (sem "Pokémon desconhecido" ou "?"), padronização `· Conta X` no sino/alertas, `Drop raro` no filtro do sino e remoção de placeholder `(Nv ?)`.
- Novo card **Lives assistidas agora** na aba Lives mostrando em tempo real quantas lives estão ativas por conta (`C1..C4`, Twitch + Kick + player de sequência).
- Organização sem esconder recursos: blocos de Sniper, Regras de anúncio de Drops e IVs da Auto-Coleção (além das subseções anteriores de `/hunt`, Captura, Lives, Treinador e Conexões) agora ficam sempre visíveis em subseções claras.
- Explicações e tooltips mais robustos: dicas próprias para iniciantes (marcos Nv 100/150/300, tipagem do dia e regra de ~3s fora de combate), tooltips com posicionamento inteligente e tradução EN completa, novas dicas para Torre Eterna, Boss, Safari, Treinador e Drops, e eliminação de textos contraditórios/duplicados.
- CI & Eco RAM: novo workflow `.github/workflows/ci.yml` em push/PR, `actions/cache@v4` pinado por SHA, `NEXO_ECO=1` propagado no Hub Eco, `hunt-guide-worker` encerrando em 30s ocioso no Eco, tetos/TTL em coleções de `gui-server.mjs` (incluindo limpeza em `Network.webSocketClosed`), `--max-old-space-size=192` no `.bat` Eco e testes de regressão em `tests/eco-and-sync-guards.test.mjs`.

## 1.0.50

- Correções da auditoria completa (HIGH e MEDIUM) em Electron, Mobile/Android/Segurança, Treinador/Drops/Economia/PvP e Core Headless/CLI.
- Otimizações para o orçamento de ~300 MB de RAM no modo eco e mobile: `MAX_PAYLOAD` do `ws-polyfill.mjs` reduzido para 32 MB com liberação de slabs, polling `/api/snapshots?lite=1` com skip de `renderAll()` sem mudança, cache em memória de `mobile-hub.html`/`farm-presets.js` por `mtimeMs`, limite `MAX_SALES` reduzido em `NEXO_MOBILE_DAEMON=1`/`NEXO_ECO=1` (10k) e encerramento ocioso do `hunt-guide-worker` após 90s.
- Novo helper compartilhado `src/headless/format-br.mjs` (`formatIntBR`/`formatCompactBR`) com fallback sem ICU para `nodejs-mobile`, trava automática contra escapes `\p{...}`/`\P{...}` em `scripts/build-mobile-node.mjs` e testes de regressão em `tests/audit-regression-guards.test.mjs`.
- Android & Hub Mobile: rollback automático das contas do PC se o takeover 1-clique falhar, persistência e exibição do último erro de boot do daemon (`.nexo-node-last-error.json`), tela offline diferenciada com botão de farm local e probe TCP antes do `loadLocalHub()`, validação de bridge unificada na UI thread exigindo `https://nexo.local`, além do redesign visual mobile, overview multi-contas (`Iniciar todas`/`Pausar todas`), Pokédex/Top Catch, Torre Eterna, filtros de eventos e botão de feedback (`Bugs e sugestões`) no PC e no celular.

## 1.0.49

- Corrigido `SyntaxError` em `/\p{L}/u` (`pickPvpRankLabel`) e adicionado fallback para `Intl.NumberFormat` no runtime `nodejs-mobile` sem ICU no Android, eliminando o `Erro interno.` em `/api/snapshots` ao assumir o farm pelo celular.

## 1.0.48

- App Android com motor de farm embutido (`nodejs-mobile` v18.20.4 arm64-v8a em processo dedicado `:node`), eliminando a necessidade de Termux ou runtime externo.
- Polyfill nativo RFC6455 de `WebSocket` (`src/headless/ws-polyfill.mjs`) com suporte a headers `Origin`/`User-Agent`, fragmentação e ping/pong para compatibilidade total com Node 18.
- Botão **Assumir no celular** funcionando em 1 clique: exporta sessões/configs do Hub do PC, grava handoff local, inicia o `NexoFarmService` e abre o Hub local em `127.0.0.1:17899`, com devolução para o PC via **Devolver farm para o PC**.
- Empacotamento automatizado via `npm run build:mobile-node` e workflows do GitHub Actions (`android-apk.yml` e `release.yml`).

## 1.0.47

- Treinador Automático e Auto-Coleção: `evaluateTrainerTeamRotation` passa a puxar e acompanhar Pokémon da Coleção com `trainerAutoCollection: true` (incluindo `speciesCatalog` para `trainerAutoMinNota` e ordenação por nota), `evaluateTrainerAutoEvolve` evolui Pokémon da Auto-Coleção em Casa/Exp. Share, corrigido o conflito com `trainerTeamPullCollection`/`trainerAutoSkip`, destravada a liberação de Casas e Exp. Share ao pular ou atingir a meta, corrigida a invalidação do cache `xpTrainerPlan` no HUD e evitado o vazamento de `trainerTeamSwapPending`.
- Sniper, Drops, Oferenda, Raid e Chocadeira: corrigido `TypeError` ao editar regras do Sniper (`sniperRuleEdit`), exigida nota atual >= 3,5 no sacrifício do Drop Router, `oferenda-run` manual passa a excluir anunciados/teste e respeitar `monoTypeOnly`, `selectBestRaidTeam` ignora anunciados/teste, `incubator-run` prioriza `config.incubatorFirst`, `autoExtendListings` ganhou TTL de 300s e o acoplamento `browser-bridge` mid-session inicia os timers do Sniper e Consultor.
- `/hunt`, Coletor, Centro Médico e Prey: corrigida a sinergia de Pokédex no `/hunt` otimizado, `huntGuideSource: 'hub'` força o motor nativo, `flushPendingHunt` respeita Torre/Místico e preserva o contexto otimizado, evitada a trava `manualCenter` após Torre/Safari/Boss/morte, Coletor filtra hunts bloqueadas por `requer` via `state.huntsLiberadas` e botão manual Rolar Prey funciona mesmo com Auto-Prey desligado.
- Electron, Mobile, CLI e Documentação: liberadas as ações `tower-*` no IPC do Electron, adicionada opção `Otimizado` no Hub Mobile, paridade do `cli-runner.mjs` (`catalog.typeChart`, `economyPingOnly` e drenagem de múltiplos caídos) e inclusão das telas reais do app Android nos READMEs.

## 1.0.46

- Wizard de Onboarding em 7 passos para iniciantes (idioma/tema ao vivo, conexão da Conta 1, estilo de farm em 1 clique, reserva de gold/bolas/`/hunt`, bônus das Lives Twitch/Kick, som/avisos/Windows e Modo Visual vs Eco + Celular + cópia para Contas 2-4).
- Suporte iOS (iPhone e iPad): detecção automática no QR Code com passo a passo para Tela de Início (Safari PWA) e alertas 4G/5G via app gratuito `ntfy`.
- Auditoria completa de estabilidade e segurança em todo o código (protocolo/CLI, servidor do Hub, `/hunt` e economia, PvP/Torre/Treinador/Sniper, sessões/DPAPI/extensão, Android APK/Mobile Hub, Electron/updater, isolamento multi-conta, acessibilidade/i18n e userscript).

## 1.0.45

- App Android (APK): ícone oficial do Nexo PokeBot, tela inicial guiada antes do primeiro pareamento, tela amigável quando o PC está offline e remoção das citações de Termux.
- Hub Celular e QR Code: instruções didáticas em 3 passos (instalar APK -> sincronizar até o fim) com aviso claro sobre o Google Play Protect para aplicativos independentes.
- Mobile Hub reorganizado: 6 temas (Nexo Escuro, Esmeralda, Ametista, Rubi, Safira e Claro), banner fixo do modo atual (Controle Remoto PC vs Celular Autônomo), aviso transparente do que funciona ou não no celular e sub-abas por categoria em todas as telas.

## 1.0.44

- Corrigido o Guia `/hunt` no modo headless: o worker agora recebe bicicleta equipada, tabela de bicicletas, bolas, gold, bônus da guild e Outland, preservando a região selecionada na extensão e mantendo a origem como Extensão ao desconectar o navegador embutido.

## 1.0.43

- Corrigido o erro de inicialização com o Windows (aspas duplicadas em caminhos com espaços no Registro) com reparo automático no boot.
- App Android (APK) + Push 4G/5G (`ntfy`): notificações no celular fora de casa enquanto o PC farma, pareamento seguro com confirmação via QR Code e inclusão do `nexo-pokebot-mobile.apk` na Release.
- Desempenho e acessibilidade: telemetria diferencia painel vs log, ações do Hub preservam hashes `__h`, resumo da Grade atualiza in-place sem recriar DOM, animações 100% GPU, Mini-HUD sem interativo aninhado, Mobile Hub renderiza só a aba ativa e Sincronizar tudo pede confirmação no boot.

## 1.0.42

- Conexão facilitada de Twitch e Kick para quem já está logado no navegador (botão direto com colagem inteligente para token, linha do DevTools, `document.cookie`, cURL ou JSON do Cookie-Editor, além de correção do login quando há perfil externo selecionado).
- Blindagem do processo principal, WebSockets e runners headless contra frames malformados e exceções não tratadas em handlers IPC/WS e loops de batalha.
- Proteção de leitura de storage (Hub UI, telemetria e lives) contra JSON corrompido e limpeza de missedShinies ao zerar a sessão.

## 1.0.41

- Corrigido o erro "A JavaScript error occurred in the main process" (Cannot create property on number) ao arremessar bola depois de trocar de sessão ou de conta.

## 1.0.40

- Instalador por usuário, sem administrador: aberto da pasta extraída do ZIP, o Nexo PokeBot.exe oferece instalar em %LOCALAPPDATA%\Programs\Nexo PokeBot, com atalho na Área de Trabalho e no Menu Iniciar e desinstalação por Aplicativos instalados. Com Não, continua abrindo da pasta. Contas e sessões ficam na pasta de dados.
- Atalhos que já apontam para outra cópia não são trocados nem apagados.

## 1.0.39

- Launcher com tela de abertura: o Nexo PokeBot.exe mostra o progresso enquanto o Hub sobe.
- Rollback automático: antes de aplicar um update, a versão atual fica guardada; se a nova não abrir o Hub em até 1 minuto (ou não carregar em 3), o launcher volta sozinho para a anterior e o Hub avisa o que aconteceu.
- O atalho Abrir Nexo PokeBot.bat passa a abrir pelo launcher.

## 1.0.38

- **Correção**: aberto por um atalho com o caminho em letra minúscula (`c:\...`), o Hub abria vazio, sem dados das contas. Agora abre normal de qualquer jeito.

## 1.0.37

- **Correção urgente**: a 1.0.36 fechava com erro logo ao abrir ("Session can only be received when app is ready"). O app volta a abrir normalmente.

## 1.0.36

- **Fila /hunt e Otimizar mapa**: o pedido de rota acha o nome exato antes do parecido (Route 1 não cai mais na Route 10), o benchmark escolhe a área segura que ganhou e a troca de área marca a otimização, sem repetir à toa.
- **Compra automática mais prudente**: respeita a reserva mínima de ouro, para de comprar ao chegar nela e espera 2 min quando a compra não confirma, em vez de insistir.
- **Radar RMT**: regra por nome casa a palavra inteira ("Mew" não pega "Mewtwo") e a compra automática dispara uma vez por anúncio.
- **Captura e nível**: leitura de nível aceita Nv, Lv, Nível e Level; a captura não fica travada quando a janela está oculta e um aviso leve não bloqueia o arremesso.
- **Decisões do motor**: venda, evolução e montagem de equipe descontam a taxa e o custo da pedra e usam o tipo do Pokémon certo; pedra que não existe na mochila não é dada como disponível.
- **App do celular**: corpo inválido não derruba o servidor, PIN muda sozinho depois de muitas tentativas erradas, Gerar novo PIN desconecta os celulares pareados, link de configuração vale uma vez e há limite de sessões ativas.
- **Segurança do Hub**: as telas do Hub não navegam para fora do app, o jogo embutido só navega no PokeIdle e nas páginas de login, as permissões do navegador ficam fechadas e o Hub só aceita comandos das próprias janelas.
- **Mais leve com a janela oculta**: mini-HUD, verificação de jogo travado, animações infinitas e o app do celular pausam quando não estão visíveis; o brilho que percorre a moldura ficou mais barato de desenhar e a grade compacta recalcula o layout uma vez só.
- **Acessibilidade**: contador de alertas e botões do celular com contraste AA, foco visível no app do celular, alvos de toque de 44 px e campos de 16 px (sem zoom no iPhone), ícones de Grade e Resumo das contas diferentes entre si.

## 1.0.35

- **Baú da Kick automático**: a recompensa diária da Kick é resgatada sozinha, numa janela que não aparece, uma conta por vez. Se a Kick pedir verificação de segurança, o app avisa para resgatar à mão.
- **Modo Eco mais leve com o app aberto**: depois de fechar os jogos pelo Modo Eco, o Hub desliga efeitos e animações, atualiza os dados a cada 5 s, fecha mini-HUD e janelas destacadas e não abre player de live. Tudo volta ao abrir um jogo.
- **Lives uma por vez**: só uma janela de live assistindo de cada vez, para gastar menos memória.
- **Correção**: o item Modo Eco da bandeja voltou a fechar os jogos embutidos.

## 1.0.34

- **Visual simples de volta**: o modo Desligados voltou em Efeitos visuais. Agora são três: Ligados, Sem animações (fundos, cards e molduras parados) e Desligados (visual simples). Quem foi migrado na 1.0.33 pode escolher de novo.

## 1.0.33

- **Treinar tudo da Coleção**: opção no Treinador que treina sozinha, até a meta, todo Pokémon que entra na Coleção (meta padrão, meta por espécie, nota mínima e lista de ignorados). Os itens automáticos aparecem com a tag Auto na fila.
- **Hunt do buff de Shiny**: com buff de Shiny ativo (Lure da loja, Twitch ou Kick) o bot troca para a hunt escolhida e, quando o buff acaba, volta para a hunt de antes. Escolha em Controle de Hunt. Respeita Torre, Centro e combate, e o Guia de Hunt não tira a conta da hunt do buff.
- **Conexão mais resistente**: a sessão rejeitada é relida até 2 vezes antes de parar, a espera do standby dobra a cada erro 4001 seguido (até 30 min) e há alerta opcional de sessão perto de vencer (2 h).
- **Grade**: novo layout Destaque no topo (1 tela grande em cima, as demais lado a lado).
- **Atividade fixa**: o card Últimos shinies do servidor agora tem altura ajustável (alça no topo, duplo clique restaura) e pode ser movido para cima ou para baixo da lista de eventos.
- **Efeitos visuais**: o modo sem visual nenhum saiu. O mínimo agora é Sem animações, que mantém fundos, cards e molduras, só parados. Quem usava o modo antigo foi migrado automaticamente.
- **Temas e acessibilidade**: texto discreto mais legível em grafite, oled, meia-noite e vulcão, contorno de campos com contraste, MiniHUD mais opaco, suporte a Reduzir movimento e a cores forçadas do Windows.
- **Mercado**: aviso único no log quando um arquivo da base está ilegível, em vez de falhar em silêncio.

## 1.0.32

- **Redução massiva de RAM e CPU**: cache compartilhado de espécies entre as 4 contas, teto otimizado na base de mercado (`50.000` vendas com `prune` sem alocações extras), reaproveitamento de snapshots leves em rotinas de fundo (baú automático, live watch e mobile), redução do cache de disco do Chromium (`64 MB`), throttling para `5 FPS` e polling de `10s` quando na bandeja, e cache LRU para SVGs de sparklines.
- **Faixa de PvP minimalista em todas as telas**: emblema `16x16` fixo por elo (sem espadinha redundante e sem encolher em colunas estreitas), placar só com números coloridos, bolinha de status da fila (verde piscando na fila, âmbar aguardando, cinza fora da fila) e tooltip completo com elo, PR, vitórias/derrotas, saldo e fila.
- **Mais espaço no palco Eco e no `Resumo das contas`**: `Ações do farm` integrado ao rodapé dos KPIs ao lado do PvP no palco Eco, cabeçalhos compactos em `Últimos eventos` e `Buffs das lives`, PvP e Buffs das lives ao lado do Pokémon ativo no `Resumo das contas`, e nome do Pokémon mantido em linha única na Grade.
- **Barra superior unificada e cores coerentes**: correção do auto-ocultar das barras no topo (`#hubHeaderBand` unificado), panoramas HD `1600x112` para os 5 wallpapers extras (`aurora`, `nebulosa`, `crepusculo`, `oceano`, `estrelas`), remoção dos 22 PNGs legados de `top/` e `layout/`, destaque do evento mais recente respeitando a cor unificada da interface quando cor por conta está só para notificações/atividades, e diagnóstico de conta ativa do `gh` no `sign-release`.

## 1.0.31

- **Visual HD e molduras RPG 9-slice**: todos os 11 temas e 5 cenários extras receberam ilustrações dedicadas em alta resolução (`1344x756` nas cenas de fundo, `1600x112` no panorama unificado da barra superior e `640x880` / `1280x384` nos slots da Grade), molduras RPG 9-slice com luz percorrendo o contorno (`frame-sweep`), detalhes internos nos cartões e destaque da cor da interface no nome `PokeBot`.
- **Grade, PvP e Exibir em todas as contas**: emblemas em pixel art por elo de PvP no cabeçalho do resumo, barra de buffs em largura completa no rodapé do Pokémon ativo, status de escalação automática de PvP movido para o cartão de equipe em Automação e opção **Aplicar em todas as contas** no menu `Exibir`.
- **Desempenho e inicialização assíncrona**: abertura da chave DPAPI (`warmMasterKeyAsync`) e carregamento da base de mercado (`loadAsync`) fora do event loop principal, cache compartilhado de perfis do navegador, particionamento de sub-blocos pesados no delta IPC (`lives.channels`, `xpTrainer.availablePokemons`, `gameIntel.pvpMeta.modeFormations`, etc.) e otimizações no loop de render e contenção de pintura CSS.
- **Automação e estabilidade**: fechamento automático do pop-up de sorteio do mercado no jogo, isolamento por conta reforçado, persistência mais segura no Windows, preferência pela hunt ativa quando o guia está desligado e roteamento de avisos de voto diário do IdleHub pelo canal de voto.

## 1.0.30

- **11 faixas em pixel art na barra de layouts**: a arte muda com o tema da interface e acompanha o Hub inclusive com papel de parede personalizado.
- **Painel responsivo por conta**: cards recolhidos deixam espaço para os próximos, o painel se adapta à largura disponível e cada conta pode restaurar seu próprio layout. A Grade ganha gráfico de abates e o resumo exibe os eventos abaixo das métricas.
- **XP e recuperação do jogo**: o painel mostra o progresso do Pokémon ativo, conserva a última leitura de HP, XP e hunt em caso de queda e oferece recuperação quando o jogo embutido falha. A primeira conexão abre o navegador externo e permite escolher um perfil para cada conta.
- **Farm e equipe**: o Treinador prioriza reservas da Coleção por nota e nível e retorna à equipe mais forte ao concluir o treino. Capturas abaixo da nota de venda vão para o Depósito quando uma evolução normal não atinge 3,5. Foram ajustados os presets, a estimativa de shiny por hora, a montagem de lotes de cinco para oferenda e a recomendação de poções.

- **Identidade, controles e notificações do Hub**: temas escuros com superfícies mais profundas, fundos pixelados mais presentes e cantos decorativos nas molduras; botões, foco, estados desativados e recolher/expandir mais claros. Atividade usa tipografia de leitura e agrupa etapas do mesmo sorteio do Sniper; toasts destacam a categoria, preservam a cor da conta e têm fechamento mais fácil. Conexões e Lives mantêm textos longos legíveis em painéis estreitos.
- **Lives, Conexões e estado de PvP**: o painel informa quantos pontos faltam para o próximo resgate; credenciais e limpeza de sessão ficam em Opções avançadas; quando o monitor interrompe a fila, o motivo aparece junto à opção de PvP.
- A Grade mantém gráficos independentes dos KPIs e deixa o histórico disponível no próprio cartão, com horário e um único destaque entre as contas visíveis.
- O Hub separa a hunt ativa, a sugestão do Guia, a troca agendada e o pedido que aguarda confirmação do jogo.
- Lives mantém ações e edição de bônus na conta de origem, mostra estado de vínculo e espera por limite de serviço, e une pedidos simultâneos de atualização.
- Alertas opcionais por conta acompanham prejuízo, estoque de bolas de reposição, falha de conexão e reposição bloqueada pela reserva.

## 1.0.28

- **Iniciar com o Windows e bandeja**: opção nativa para abrir o Hub junto com o Windows (podendo iniciar minimizado na bandeja), com persistência das preferências.
- **Treinador com rotação de equipe e Auto-evoluir**: troca os Pokémon da equipe por reservas a 5% de XP puxando somente da Coleção (ignorando o Depósito na fila e corrigindo o modo degrau), além de evoluir automaticamente quando todos os requisitos são atendidos.
- **Aviso de captura na Coleção e Simulador de PvP por nível**: notificação de captura na Coleção (Hub, Windows e sino, sem selo SHINY), simulador de PvP por nível com poder exato no PvE/PvP e correção do XP no sacrifício de shiny.
- **Sincronizado com o PokeIdle v1.537.3**: escolhas da Torre, skills dos iniciais, passivas de PvP, itens do leilão, Hoenn, Safari, Guia de Hunt, tier Outland e limite de sacrifício.
- **Identidade visual 32 bits unificada em todas as telas**: moldura pixel 32 bits e fonte escolhida pelo usuário padronizadas na `Grade` (Completo e Resumido), `Resumo das contas`, `Painel` e `Palco Eco`; 9 temas escuros polidos (incluindo OLED e Alto Contraste), 6 novas cores de destaque, 65/65 ícones pixelados e 24/24 horizontes de fundo.
- **Quadros horizontais sem barra de rolagem**: layout compacto de 2 linhas por KPI (valor + secundários lado a lado + 3 gráficos em XP/h, Lucro/h e Capturas), `Capturas + Shiny` integrados, `PvP` flat inline sem caixa roxa, buffs com ícones pixelados e chips exclusivos roxo (Twitch) e verde (Kick), e eventos mais limpos (sem rótulo "Mais recente" nem botão redundante de PvP fora do menu Exibir).
- **Modo Resumido e Resumo das contas corrigidos**: modo Resumido junta Capturas+Shiny e Abates+Ativo sem barra de rolagem; `Resumo das contas` passa para 2 colunas sem corte na borda direita, com barra de XP do Pokémon, PvP inline e chips coloridos de plataforma.
- **Dock lateral, auto-ocultar topo e escala da interface**: troca de lado do resumo (`Direita`, `Esquerda`, `Embaixo`, `Ocultar`) corrigida em todos os layouts, altura de eventos ajustável por arraste (salva separadamente para lateral e inferior), opção de auto-ocultar barras do topo por proximidade do mouse, e controles de `Tamanho da fonte` (85% a 120%) e `Densidade da interface` sincronizados sem piscar com Mini-HUD e pop-outs.
- **Estabilidade, acessibilidade e performance**: abas estáveis sem pulo lateral no hover, confirmação reutilizável antes de ações destrutivas (`nexoConfirm`), opções avançadas recolhíveis em Automação/Configurações, métricas unificadas (`nexoMetrics`), foco de teclado visível em todos os controles (inclusive com efeitos desligados), navegação por setas/Esc e telemetria sem recriação contínua de DOM/sprites.

## 1.0.27

- **Idioma English (PT-BR / English ao vivo)**: seletor de idioma no menu e nas Configurações traduzindo todo o Hub, Mini-HUD, pop-outs, tooltips e diálogos nativos, com restauração completa ao voltar para PT-BR.
- **Ferramentas de Mercado e Guias nativos**: Precificador Inteligente (faixa P25 venda rápida / P50 justo / P75 lucro máximo, líquido, liquidez e tendência 7d vs 30d), Comparador "Vale a pena?" (ROI 0 a 10 + tempo de payback direto no Consultor e nos hits do Sniper), Projeção de XP & Metas ao vivo (próximo nível, teto Nv+5, evolução, meta customizada e ETA na fila do Treinador), Radar de Demanda / Shiny WishList e métrica **Fragmentos/h (Ovo Shiny)** no `/hunt`.
- **Gameplay & HUD v1**: correção de contagem dupla de Shiny na captura (`findRecentOwnShiny`), filtro para ocultar notificações de PvP/fila em Eventos recentes, seleção multi-espécie no Auto-Prey por ranking e hunts liberadas, cura pós-Revive econômica, alinhamento Ultra Ball / resgate de equipe e selo de suprimentos + Torre/Centro na barra `.wv-hud`.
- **Apoio Internacional & Licença AGPL-3.0**: aba de apoio internacional (cartão / Mercado Pago) no app e no botão Sponsor do GitHub (`.github/FUNDING.yml`), README bilíngue (PT-BR e Inglês) e migração para **GNU AGPL-3.0** com `NOTICE` e cabeçalhos `SPDX`.
- **Capturas com detalhes nos Eventos recentes**: a linha "Capturado: Pokémon (Nv X)" agora traz Potência, IV, Qualidade e Nota (ex.: `P2 · IV 129 · Q 1,483 · N 2,538`), na mesma escrita do painel Capturas do jogo. Só aparecem os campos que o jogo informa; a nota é calculada pela espécie quando não vem pronta.
- **Torre Eterna (suporte completo e Auto-Torre diária)**: motor com as regras oficiais dos 100 andares e das 6 rotações diárias (virada às 18h BRT), travas de segurança dentro da Torre (bloqueia cura/revive, troca de hunt, Auto-Boss, Místico e Safari), mantém a captura dos Pokémon comuns, reordena a equipe automaticamente quando o ativo fica com HP crítico (<= 22%) ou em desvantagem elemental contra o chefe do andar, e traz Auto-Torre diária opcional (alvo seguro automático ou andar 10..100, entrada em 2 passos pelo Centro Pokémon, reserva mínima de Boss Tokens e trava nos últimos 30 min antes das 18h). Nova aba **Torre Eterna** em **Eventos, Bosses & PvP** com status ao vivo, chefes de hoje/amanhã, drops, conquistas e ranking semanal.
- **Modo Celular (Android/Termux + PWA) e Instalador LAN por QR Code**: daemon standalone (`nexo`) para rodar as 4 contas direto no celular (continua farmando no 4G/5G mesmo com o PC desligado ou sem internet), painel PWA responsivo para controle remoto e transferência de sessões PC <-> Celular sem conflito (pausa um lado ao transferir). O servidor do PC agora gera um QR Code e comando curto (`curl -s http://<IP>:17899/s/<codigo> | bash`) que baixa o runtime direto pela rede local, pareia sozinho e já puxa as 4 sessões ao iniciar (`--pull-on-boot`).
- **Sniper sem janela de "Sorteio da Liberação" na tela**: oculta por padrão o pop-up de sorteio sobre o jogo embutido ao dar lances no mercado, mantendo intacto o rastreio completo de ganhos/perdas no Sniper; há uma caixa de seleção no card do Sniper para reexibir a janela na hora sem recarregar.
- **Sem iniciar ou trocar hunt sozinho com automação desligada**: o bot não força mais uma hunt antiga salva ao reconectar (`welcome`) e não puxa a conta para fora do Centro Pokémon quando você foi manualmente ou com a cura automática desligada; em caso de morte durante o farm, continua recuperando apenas para a hunt em que a conta estava.
- **Sino com abas de Pendências e Notificações**: corrige a lista vazia do sino quando havia pendência de voto diário, adiciona aba **Notificações** (capturas agrupadas por conta, shinies, drops e avisos com filtro por conta), selo por conta nas abas, resumo no tooltip e canal **Sino** configurável em **Sons e alertas**.
- **Configurações reorganizadas, fluxos das contas e PvP compacto**: modal de Configurações com busca de opções, edição contextual por conta sem perder ajustes em respostas atrasadas, cópia seletiva para contas marcadas com aviso de falhas, preservação do jogo aberto ao alternar entre os 4 modos (só a confirmação do Eco inicia Headless), ações diretas na Grade, reordenação de cartões entre colunas, cor de destaque por conta separada do tema global e resumo de PvP na fila mais compacto.
- **Busca digitável e troca direta de hunt**: seletor digitável para hunts, itens e espécies no Hub e no painel web com troca direta.

## 1.0.26

- **Top Catch** prioriza as hunts liberadas de menor nível no modo Mais rápido. Depois de capturar uma espécie nova na semana, mantém a próxima troca planejada mesmo ao passar pelo Centro Médico.
- **Sniper do Mercado** ganhou filtros separados para nota decimal do Pokémon, potência, IV total e nível de treino.
- **Leilão dos Banidos** permite definir um teto em Gemas por lote e dar lances automáticos com base no mínimo atual do jogo.
- **Hub** alterna entre celular e PC conforme o espaço disponível. O zoom vale para ambos, e o modo celular ocupa a largura da coluna. O arraste salva a ordem das telas, a troca de conta dá prioridade ao jogo e as automações ficam em um modal no menu de três pontos.

- **Avisos do Raid e do Showdown na hora certa**: o aviso de "Raid Gigantamax fechando" saía todo dia; agora só vem na segunda às 16h (BRT) e o Showdown só na quarta às 20h. Os próximos eventos mostram o dia ("Segunda", "Quarta") em vez de sempre "Hoje".
- **Outros avisos desligáveis**: em Sons e alertas, o bloco "Outros avisos" liga ou desliga cada tipo: rotina (conexões, trocas), alertas de conta, avisos de live, evento fechando, depósito cheio, pity de shiny e ginásio perdido. As mensagens de rotina agora nascem desligadas no aviso flutuante (continuam na Atividade).
- **Troca de /hunt com "Desligar"**: no card Hunt e objetivo, a linha "Troca automática de /hunt" tem Desligar, Só avisar e Trocar sozinho. Desligar também zera o objetivo de coleção, para nada mudar de hunt sozinho.
- **Poção otimizada considera a Golden Potion**: ela ficava com cura zero na conta e nunca era escolhida, então o cálculo parava na Ultimate. Agora a cura vem do que o jogo informa (healAmount/healPct) e, sem esse dado, a Golden é tratada como cura total.
- **Grade sem rolagem e "Embaixo" de verdade**: as 4 telas dividem sempre a área inteira (2x2, Destaque, Colunas ou Linhas), sem barra de rolagem. O resumo "Embaixo" fica embaixo em qualquer tamanho de tela, e em tela baixa vira uma faixa só com o Pokémon e os 4 números.
- **Barra de janelas e brilho no resumo**: modo de exibição, posição da sidebar, layout da grade, resumo e ordem das contas agora ficam juntos numa barra só, do lado esquerdo, em vez de espalhados nos dois lados do topo. Os chips do resumo e o card de PvP ganharam brilho na própria cor, o PvP mostra o rank quando o jogo informa (ex.: Diamante I) e a tela deixa de pedir snapshots novos enquanto o anterior ainda não voltou.
- **Resumo da conta renovado e interface do jogo a 70%**: o resumo ganhou cards coloridos de XP/h, lucro, capturas e shinies, barra de XP do Pokémon, buffs da Twitch e Kick mais finos e um bloco de PvP com PR, rank (quando o jogo informa), fila e as 5 últimas partidas (V e X). O jogo embutido agora abre com a interface a 70% no layout de computador (opções 50 a 100%, Auto e layout de celular no menu e em um botão na barra de cada conta).
- **Monitor de PvP**: a fila ranqueada para sozinha quando a sessão começa a dar prejuízo. O cálculo usa o PR que o jogo realmente dá (cerca de +13 na vitória e -9 na derrota, equilíbrio perto de 41% de vitórias) e para por três motivos: derrotas seguidas acima do que a taxa de vitória da conta explica (4 a 7, menos quanto mais ela vence), últimas 10 partidas abaixo do equilíbrio com saldo negativo, ou queda grande de PR desde o melhor ponto da sessão. Ligado por padrão, com sensibilidade Cauteloso, Equilibrado ou Tolerante; para recomeçar, desligue e ligue a fila.
- **Som de captura**: um "plim" baixinho a cada captura comum, com no máximo um a cada 0,7 s mesmo com várias contas. Shiny continua com o som próprio. Configurável como os outros alertas (Som, Hub, Windows, volume próprio, trocar por link ou voltar ao padrão); nasce com volume em 35% e sem aviso no Hub nem no Windows.
- **Telas mais legíveis**: nenhum texto abaixo de 11px, botões com contraste suficiente em todas as cores de destaque e de conta, e cores dos botões acompanhando o tema. No modo fundo os cartões ficam sólidos, então o desenho não passa por trás dos números; menus e janelas por cima deixaram de usar desfoque, que pesava na placa de vídeo.
- **Grade em colunas**: quando a tela de uma conta fica estreita, o resumo desce para baixo do jogo sozinho (antes o jogo virava uma faixa fina) e volta para o lado quando a tela alarga. Rótulos da barra da grade por extenso e com dica.
- **Grade legível em qualquer tamanho**: cada tela tem um mínimo útil (330 px de largura, 280 a 400 px de altura conforme o layout); sem espaço, a grade rola em vez de espremer o jogo numa faixa baixa (Linhas) ou numa coluna estreita (Colunas), com a barra de ferramentas fixa no topo. O resumo "embaixo" passa para o lado em tela larga e baixa e fica só com Pokémon e 4 números em tela baixa e estreita; os KPIs não cortam mais o rótulo, o botão Headless não sai da borda, "Drops da sessão" não cai mais sobre "Buffs das lives", e o topo mostra o nome das contas e cabe em uma linha em janela estreita.
- **Atividade sem repetição**: a mesma mensagem de rotina em sequência vira uma linha com ×N. "Conectado" mostra o nome da hunt em vez do endereço técnico e não abre mais aviso flutuante.
- **Menos trabalho em segundo plano**: o resumo de cada tela não é mais redesenhado a cada segundo, e com o Hub minimizado ou na bandeja a tela é redesenhada a cada 10 s (alertas de shiny e som continuam na hora).
- **Navegador do bot sem porta de depuração**: o perfil separado do bot (login e jogo) deixou de abrir a porta de depuração remota, que qualquer programa do seu usuário poderia usar para controlar o navegador e ler as contas logadas. O bot agora fala com o navegador por um canal privado que só ele tem. Em troca, o navegador aberto pelo bot fecha junto com o bot (antes ele ficava aberto sozinho). Seu Chrome de uso diário não é afetado.
- **Sessão e tokens criptografados**: o arquivo de sessão e os tokens de live (Twitch/Kick) na configuração agora ficam criptografados no disco (AES-256-GCM), com a chave protegida pelo DPAPI do Windows: só a sua conta do Windows, neste PC, abre. Arquivos antigos em texto puro são convertidos sozinhos na primeira leitura. Sem DPAPI disponível, o app segue funcionando como antes e avisa no log.

- **Painel local protegido por token**: a API em `127.0.0.1` agora só responde a quem tem o token da execução (gerado a cada abertura). O botão **Abrir painel** do Hub e o endereço mostrado no console já levam o token; digitar `127.0.0.1:17890` direto no navegador mostra a página de acesso protegido. Outros programas da máquina não conseguem mais comandar o bot.
- **Dados fora do OneDrive**: sessões, cookies, perfis de navegador e configurações passam a ficar em `%LOCALAPPDATA%\Nexo PokeBot` em vez da pasta do programa (que no Desktop é sincronizada com a nuvem). Na primeira abertura os dados antigos são movidos sozinhos, com conferência antes de apagar a origem; se algo estiver em uso, tenta de novo na próxima vez. `NEXO_DATA_DIR` troca o local.

## 1.0.25

- **Correção urgente**: na 1.0.24 o Hub podia abrir em branco (só aparecia "Altura: média"). Era o botão de altura do card Últimos eventos apagando a página. Corrigido.
- **Mochila**: a Golden Potion agora aparece sempre, mesmo com quantidade 0.
## 1.0.24

- **Novo logo**: Pokébola azul flat com o N personalizado, sem o brilho e o relevo 3D. O ícone do app, da janela e do atalho foram atualizados.
- **Download de atualização não trava mais**: se a conexão parar, o Hub retoma de onde estava (até 5 tentativas) em vez de ficar parado em 13%. Se não der, mostra a mensagem de erro.
- **Avisos do Windows**: aviso quando a atualização do main está pronta para aplicar e quando o download de uma Release falha.
- **Últimos eventos com altura ajustável**: botão no cabeçalho alterna entre automática, baixa, média e alta.
- **Fonte uniforme**: botões e controles que ainda usavam a fonte antiga agora seguem a do Hub.
## 1.0.23

- **Hub acompanha o main sem esperar Release**: a cada 15 minutos (e ao abrir) o Hub confere commits novos no GitHub, baixa em segundo plano e mostra "Atualização pronta: N mudanças". Aplica ao reiniciar ou pelo botão "Reiniciar e aplicar". Mudanças de dependências continuam só pelas Releases.
- **Visual mais limpo**: fonte Segoe UI Variable, rótulos sem caixa alta, menos negrito e números alinhados.
- **Menos repetição**: saíram os cards "Gasto vs Bruto" e "Shinies sessão", o nick repetido no painel do Headless e buffs/drops duplicados.
- **Últimos eventos com filtro**: o painel do Headless mostra capturas e você escolhe o que entra.
- **Fundos novos**: gradientes, tipos de Pokémon e cores próprias (sempre escuro).
- **Reposição sem teto**: alvo de bolas, poções e revives não para em 5000, e dá para escolher abaixo de quanto o bot compra (vazio usa 35% do alvo).
- **Telas mais justas**: destaques não encostam nos cards e telas estreitas usam menos colunas.
## 1.0.22

- **Ficha completa do shiny de qualquer treinador**: clicar num shiny anunciado no servidor pede a ficha ao jogo (o mesmo pedido do clique no anúncio, sem abrir janela no jogo aberto) e mostra nota, IV, qualidade, potência, HP de combate, poder e os stats atuais com o IV de cada um. Anúncios de antes desta versão seguem só com espécie e nível.
- **Nome certo no aviso de shiny que escapou**: o aviso mostra o nome do Pokémon em vez de "Shiny", tirando o prefixo que o jogo às vezes manda e buscando pela espécie quando o nome vem vazio.
- **Sem falso "Shiny escapou" no centro**: em centro, casa, praça ou arena a contagem de fuga fica parada e recomeça quando o bot volta ao campo.
- **Gráficos na cor da própria conta**: telas da grade, cartões dos Painéis 2x2 e o painel do Headless usam a cor da sua conta, não a da conta selecionada.
- **Clique na conta troca o foco da grade**: no layout Foco a conta clicada vira a tela grande; com uma tela maximizada, ela passa a ser a maximizada; nos outros layouts uma conta oculta entra no lugar da ativa.
- **Listas suspensas no tema escuro**: as opções dos seletores abriam brancas com texto claro; agora seguem o tema.

## 1.0.21

- **/hunt já vem no Hub**: na primeira abertura o Hub baixa o /hunt da Chrome Web Store oficial para a pasta `.pokebot-hunt-ext`, carrega em todos os navegadores das contas e no avaliador headless, e confere atualização uma vez por dia. Não precisa mais instalar a extensão no Chrome. Sem internet, segue com a cópia que já tiver (ou com a do Chrome, se houver).
- **Vote & Ganhe só no aviso**: a barra saiu de Ações rápidas e os botões que abriam o IdleHub.io num navegador sem login foram retirados. Quando o voto libera, chega a notificação e o aviso no sino pedindo para votar pelo jogo.
- **Auto-update enxerga correções na mesma versão**: o pacote da Release agora leva o commit de onde saiu (`build-info.json`). Se a mesma versão for publicada de novo a partir de outro commit, o Hub oferece a correção ("Correção da vX disponível"). Vale a partir das instalações que já tiverem esse arquivo.

## 1.0.20

- **Sniper de Pokémon por nível (Gold e Gemas)**: monitoramento automático da vitrine oficial do Mercado da Comunidade (`market.listar` / `vitrine` / `market.comprar`) com filtro de nível mínimo e máximo, espécie opcional (ou qualquer Pokémon), opção **Só Shiny**, teto de preço, proteção contra anúncios da própria conta, respeito às reservas de saldo e reagendamento automático pós-retenção.
- **HUD do Sniper**: seletor `Item` / `Pokémon` na aba **Automação** para configurar regras por nível e acompanhar ofertas e compras recentes.
- **Compra automática espera o sorteio**: entrar no sorteio de um anúncio não conta mais como compra. O pedido fica como "Pedido enviado" ou "No sorteio", a regra mostra quantos estão aguardando, e só soma em "comprados" quando o jogo confirma (`mktSorteio` fim ou `marketComprado`). Perdeu o sorteio, foi recusado ou ficou sem resposta em 90s: aparece no histórico e no registro, sem gastar o limite da regra. O mesmo anúncio não é pedido de novo enquanto a disputa estiver aberta.
- **Consultor de Economia**: card novo na aba **Automação** que sugere, para cada Pokémon fora da equipe, se vale mais vender no mercado, evoluir, sacrificar ou mandar para o depot, com o motivo e os números (valor de depot, nota, pontos de sacrifício e preço estimado por vendas parecidas). A mochila mostra a média de 7 dias de cada item, o valor total e a saída no mercado. Filtro por sugestão e botão para desligar por conta. Só sugere: nada é vendido sozinho.
- **Base de mercado no PC**: o Hub lê o histórico global do mercado a cada 20 minutos (uma conta por vez, as outras aproveitam) e guarda as vendas dos últimos 30 dias em `.pokebot-market-base.json` na pasta do Hub, junto com o catálogo de espécies do jogo em `.pokebot-species-cache.json`. Históricos que você abre no jogo embutido também entram na base.
- **Forma final no consultor**: cada Pokémon mostra para onde evolui no fim (sem mega e até o nível 2.500), a nota que teria lá, as pedras do caminho com o preço médio e quanto a forma final vende no mercado. Entra a sugestão **Guardar** quando a nota final ou o valor da forma final compensam. **Evoluir** agora compara o mercado do evoluído (menos a pedra) com o valor de hoje, porque o depot paga pela espécie de captura e evoluir não muda esse valor. A sugestão de **Mercado** já desconta a taxa de 15% e a diária do anúncio.
- **Destino dos drops**: opção no Consultor que decide o que fazer com cada Pokémon que cair no depot depois de ligar: guardar na coleção (nota final ou valor da forma final acima do que você configurar), anunciar no mercado pelo preço da média (com % do preço, dias, lucro mínimo sobre o depot, confiança mínima e limite de anúncios por hora) ou o resto (deixar ou vender no depot). Modo **Só mostrar** (padrão) ou **Fazer sozinho**, uma ação a cada 2,5s. Nunca mexe em equipe, coleção, casa, Exp. Share, fila do Treinador, inicial; shiny, lendário e potência 5 vão para a coleção. Avisa quando a venda automática do depot do jogo está ligada, porque ela vende antes do Hub decidir.
- **Resumo de quando você esteve fora configurável**: o resumo ganhou caixas para escolher o que destacar (farm, shinies, compras e vendas, drops, lives e erros). As recompensas das lives vêm desligadas de início.
- **Compras e vendas no registro**: vendas suas no mercado e compras feitas fora do sniper aparecem no registro e no resumo de ausência.
- **Ficha do shiny com dados de verdade**: o card do shiny mostra raridade, tipo, status base, forma final e o preço de shinies da espécie na base de mercado. Quando o shiny é de uma conta do Hub, mostra também nota, IV, qualidade, potência e onde ele está. O campo "looktype" sumiu da ficha.
- **Hub mais leve**: o Consultor manda só o resumo a cada atualização da tela e a lista completa só com o card aberto (no máximo a cada 15s); as contas dividem a mesma base de mercado na memória e o arquivo grande só é lido quando muda. A tela só reescreve textos, classes e blocos quando o valor muda, e o relógio dos botões de Centro e Trocar hunt roda em décimos só durante a contagem.
- **Medidor de desempenho**: `Ctrl+Shift+D` abre um painel com CPU da GPU, do processo principal e da tela, atraso do processo principal, custo e tamanho do snapshot, tempo para desenhar a tela e mudanças no DOM por segundo, cada um com a sua meta e botão para copiar os números.

## 1.0.19

- **Treinador Automático (Exp. Share e Casas)**: fila configurável de Pokémon com nível alvo e estratégia em escadinha (de X em X níveis) ou sequencial, trocando Exp. Share (`70050`) respeitando o cooldown oficial de 60s e alocando Pokémon da Equipe/Coleção nos postos livres das Casas ativas sem mexer em Pokémon fora da fila.
- **Sniper do Mercado da Comunidade (Gold e Gemas)**: monitoramento automático de anúncios em `market.itens` e `market.item` com teto de preço, limite de quantidade, modo compra automática ou alerta, reservas mínimas de Gold e Gemas, reagendamento automático pós-retenção (`compravelEm`) e proteção contra anúncios da própria conta.
- **Interface e logs**: novos cards dedicados na aba **Automação** para gerenciar fila de treino e regras do sniper, além de categorias de registro e notificações específicas.

## 1.0.18

- **Notificações, categorias e cor por conta**: separação da categoria **Lives** no registro e nos avisos, remoção do alerta obsoleto de `"exige clique no navegador"`, toasts reposicionadas no topo direito (com escolha de posição no menu `⋯` e desvio automático do painel fixado), e destaque pela cor selecionada de cada conta.
- **Card do Shiny sob demanda e histórico**: toast de Shiny no servidor abre o card completo ao clicar (também disponível em **Últimos shinies do servidor**), com registro deduplicado em `.pokebot-shiny-history.jsonl` para consultas e análises futuras.
- **Filtros de Drops & Capturas**: personalize quais categorias notificam (Stones comuns ficam ocultas por padrão), itens específicos que sempre notificam e avisos de espécie nova.
- **Captura Pokédex, Top Catch e VIP**: correção da resolução de `speciesId` por nome nos modos de coleção, desbloqueio de arremessos em contas VIP com `autoBallAteCapturar`, sincronia de relógio nos corpos caídos, rotação de mapas estagnados e proteção de caídos/Shinies antes de trocar de mapa ou ir ao Centro Médico.
- **Motor de Lives e baús +50**: ajuste na janela de 55s dos pings da Twitch (para não pular minutos), separação de HLS/Spade da fila de GQL/429, suporte a lives da Kick sem `vod_id`, histerese nos buffs inteligentes e watcher automático de caixinhas mais leve.
- **Interface**: removido o botão duplicado de abrir jogo embutido fora da grade.

## 1.0.17

- Trocar de conta com o jogo embutido não congela mais a tela: as telas das contas ficam empilhadas e seguem rodando, então a troca é imediata e o jogo não precisa ser redimensionado de novo ao voltar.

## 1.0.16

- Cards com alça de arrastar: mude a ordem dentro de cada aba. A ordem fica salva (e vai junto nos Layouts); "Ordem padrão" no rodapé da aba desfaz.
- Cor de destaque por conta: cada conta tem a sua (azul, esmeralda, laranja e violeta de saída), no número da aba, no cabeçalho e na grade. Troque em Mais opções > Cor da conta; "Usar em todas" volta para uma cor só.
- Troca de aba mais leve com o jogo embutido: a aba aparece na hora e os dados chegam no quadro seguinte, cards fora da tela não são desenhados, e a barra sobre o jogo deixou de usar desfoque (que pesava a cada quadro do jogo).

## 1.0.15

- **Painel com largura arrastável**: no modo Painel + Jogo, arraste a borda direita do painel para alargar (até 72% da janela); duplo clique volta ao tamanho padrão.
- **Cards que fecham e recolhem**: cada card tem ⌄ para recolher (clicar no título também) e ✕ para fechar. Os fechados aparecem no rodapé da aba em **Cards fechados** e voltam com um clique. Layouts salvos guardam os cards e a largura do painel.
- **Layout que se ajusta à largura**: com espaço sobrando, os cards ficam lado a lado (2 colunas a partir de 900 px, 3 a partir de 1400 px) e os números de Desempenho, Mochila e Ações rápidas se espalham em mais colunas.
- **Visão geral só com dados**: ganhou o card **Buffs das lives** (tempo de XP, Captura e Shiny na Kick e na Twitch, bônus somado e próximo resgate) e uma etiqueta com o objetivo de coleção no card Pokédex e Top Catch.
- **Configuração foi para Automação**: o novo card **Hunt e objetivo**, no topo da Automação, reúne a troca de hunt, o Centro Médico e o objetivo de coleção (Normal, Completar Pokédex, Top Catch) com o trajeto.
- **Tela Headless**: a coluna da direita mostra também os buffs das lives e os últimos eventos preenchem a altura.

## 1.0.14

- **Poção mais econômica (restock otimizado)**: nova opção em **Poção para comprar**. Calcula o gold por HP que cada poção cura de verdade no Pokémon ativo (o que passa do HP que falta abaixo do limiar se perde) e compra e põe em 1º na fila do "Usar Poções" a que rende mais. Em Pokémon de muito HP a Small vira uma por segundo e sai mais cara que uma Hyper ou Ultimate; poção que cura menos de 10% do HP fica por último. O registro avisa quando a escolha muda.
- **Economizar Pokébolas** (desligado por padrão): para de forçar Ultra Ball em Pokémon de nível alto e respeita a **Bola dos arremessos**; na Automática usa Great (ou Poké sem gold). A tela avisa que isso pode deixar escapar shiny, já que o shiny é sorteado no arremesso.
- **Prioridade no restock**: com pouco gold, compra primeiro poção, depois revive e por último bola, para o farm não morrer por falta de cura.
- **Vigia do jogo travado**: se o jogo embutido ficar preso na tela de carregamento por 60 s (ou a página não carregar), recarrega sozinho e espera mais a cada vez, até 5 min; da 2ª vez em diante recarrega sem cache. Não mexe com o aviso de conta aberta em outro lugar.
- **Fila de PvP ranqueado** (Automação > Farm, desligada por padrão): entra na fila e volta depois de cada partida, respeitando a espera do jogo, mesmo sem VIP. Cada partida vai para o registro com o placar da sessão.

## 1.0.13

- **Bola do shiny revista**: o PokeIdle sorteia o shiny na hora do arremesso (o brilho só aparece quando a bola sai e, se ela não fecha, o shiny vai embora com o corpo). Não existe marca de shiny no caído antes da bola, então a opção **Bola shiny** saiu do Hub, do painel web e do HUD do userscript. A bola que tenta segurar o shiny é a **Bola dos arremessos** (antes "Bola comum"): bola melhor segura mais shinies e custa mais. Os textos de versões anteriores que falavam em "detecção de Shiny antes do arremesso" e "Bola Shiny" não valem mais.
- **Shiny que escapou** agora mostra de qual bola ele escapou, no registro e no sino do Hub.
- Avisos de **Economia do servidor** e **Feed de campo indisponível** reescritos: o que esses modos limitam é achar os caídos (o bot passa a usar os eventos de batalha e pode perder alguns), não a detecção de shiny.
- **Barra sobre o jogo solta**: arraste pela alça ⠿ para colocar a barra em qualquer ponto do jogo embutido (a posição fica salva; duplo clique na alça volta para cima). No menu ⋯ ela aparece como **Solta**, ao lado de Em cima, Embaixo e Desligada.
- **Zoom do jogo ajustado à tela**: em telas baixas da Grade (Linhas, Destaque 1+3, 2x2) o jogo embutido afasta o zoom sozinho para o mapa continuar visível. Dá para desligar em ⋯ > **Ajustar zoom do jogo à tela**.
- **Botões do topo conforme o estado**: farmando, some o **Iniciar Headless**; pausado, ele vira **Retomar Headless**; com o jogo aberto, o botão vira **Voltar para Headless**. O mesmo vale para o botão da tela Headless na Grade.
- **Tela Headless da Grade** ocupa a altura toda e mostra até 10 eventos recentes. Os cartões de **Painéis** ganharam títulos (Buffs das lives, Eventos recentes), números curtos (360 mil, 1,2 mi), **Lucro/h** em vermelho quando negativo e rótulos em português (Abates, Tempo/abate, Captura/abate, Tempo ativo).
- **Automação organizada por grupos**: Farm, Lives e Conexão nas rotinas; Captura e mercado, Hunt e coleção e Lives nas preferências. A **Bola dos arremessos** mostra nomes legíveis (Automática pelo gold, Poké Ball, Great Ball...).
- Textos mais claros: topo sem o contador de pings, "Economia do servidor ligada" só aparece quando está ligada, KPIs sem abreviações ("treinador", "poções · revives", "1 shiny") e logs de restock com acentos e o mesmo nome do campo da tela.

## 1.0.12

- **Completar Pokédex** captura espécies ainda sem registro e busca outra hunt quando termina as pendências do mapa.
- **Top Catch semanal** usa as capturas da semana, inclusive para espécies já registradas na Pokédex. Após uma captura nova, prioriza outro mapa elegível. O Hub e o painel web mostram prazo, progresso, marcos e posição quando o servidor disponibiliza o ranking.
- Nos dois modos, o usuário pode priorizar XP/h, ouro/h, shiny/h ou capturas rápidas. As três primeiras metas usam o ranking do `/hunt` quando disponível. Ao ativar um modo de coleção, o bot desliga a captura VIP do jogo que lançaria bolas fora do objetivo.
- **Lives Twitch e Kick** compartilham uma fila de requisições por plataforma. Ao receber HTTP 429, o bot respeita `Retry-After` e segura também as requisições já enfileiradas de outras contas. Sem esse cabeçalho, aplica espera progressiva.

## 1.0.11

Gestores de buffs da Kick e da Twitch desvinculados por padrão (com sincronização opcional):

- **Kick e Twitch independentes por padrão (`src/modules/live-rewards.js`, `gui-server.mjs`, `renderer.html`, `renderer.js`, `hub-ui.js`, `gui-dashboard.html`)**: cada plataforma agora gerencia exclusivamente a própria meta (`XP -> Captura -> Shiny`), sem travar resgates da Twitch quando falta tempo na Kick (nem vice-versa).
- **Sincronização opcional (`Sincronizar ordem dos buffs entre Kick e Twitch`)**: adicionada opção desligada por padrão em **Automação** (`liveSyncPlatforms`) para quem desejar fazer uma plataforma aguardar a outra concluir o buff atual antes de avançar para o próximo.

## 1.0.10

Gestão inteligente coordenada entre Kick e Twitch, novos sons padrão de alerta, correção de áudio no jogo embutido e ajustes de interface:

- **Gestão inteligente de buffs individual para Kick e Twitch (`src/modules/live-rewards.js`, `gui-server.mjs`, `renderer.js`, `hub-ui.js`)**: a meta (ex.: 24h ou 30 min para manter ligado) agora vale individualmente em cada plataforma porque os bônus se somam (+15% Kick + 15% Twitch). O bot prioriza a Kick e depois a Twitch em ordem fixa (`XP -> Captura -> Shiny`), acumula pontos sem vazar para o próximo buff durante o resgate otimista e só avança para o próximo buff quando a meta do buff atual estiver preenchida nas duas plataformas ativas. As barras dos cartões `Painéis` e o resumo da aba `Lives` também refletem o progresso combinado das duas plataformas e mostram quando uma plataforma está aguardando a outra.
- **Novos sons padrão de alerta (`src/electron/main.mjs`, `src/electron/renderer.js`)**: os 4 alertas principais já vêm pré-configurados com os sons do MyInstants (baixados e cacheados automaticamente em `.pokebot-sounds/` no primeiro uso, com fallback para bipe offline): **Erro** (`Low HP Pokemon`), **Shiny capturado** (`Pokemon Item Received`), **Drop raro** (`Ex Pull`) e **Shiny fugiu** (`Pokemon Escape`).
- **Áudio confiável no jogo embutido e em segundo plano (`src/electron/main.mjs`, `renderer.js`, `preload.cjs`, `gui-server.mjs`)**: habilitado `autoplay-policy=no-user-gesture-required` globalmente (inclusive nas webviews embutidas ao desmutar), removido `backgroundThrottling` da janela principal para alertas nunca travarem em 2º plano, adicionado fallback WebAudio (`AudioContext.decodeAudioData`), sincronização imediata de configuração entre janelas soltas, captura de `drop.raro` de Casa/Bicicleta Lendária ou Mítica via `recentRare` sem perda por filtro/sobreposição e registro de `shiny.captura` da própria conta (como Shiny chocado de ovo no jogo embutido).
- **Correções visuais na Grade e no topo (`src/electron/renderer.html`, `icons.js`, `renderer.js`, `styles.css`)**: corrigido o ícone duplicado no botão **Maximizar tela** dos slots na Grade (e hidratação idempotente em `icons.js`) e destacado o botão **Apoiar** no topo com coração maior preenchido em rosa e rótulo legível.

## 1.0.9

Correção definitiva das fotos/sprites de Pokémon e Shinies em todo o Hub, notificações, Mini-HUD e Painel Web:

- **Conversão completa dos IDs internos do PokeIdle para a National Dex (`src/headless/protocol-engine.mjs`, `gui-server.mjs`, `renderer.js`, `hub-ui.js`, `minihud.js`, `gui-dashboard.html`)**: resolve automaticamente Pokémon de Hoenn e gerações seguintes (`13xxx`, como Snorunt `#13361 -> #361`), todas as 58 variantes de Outland (`2001..2058` e legadas `10501..10547`, como Ancient Pupitar `#2033 -> #247`), Megas (`3xxx`, `9xxx`, `14xxx`), formas regionais/especiais (`1479`, `4xxx..12xxx`, Ogerpon `8017/9017/12017 -> #1017`) e fallback por nome quando o anúncio não informa `speciesId`.
- **Fallback automático em 4 níveis para sprites**: se um sprite pixel falhar ao carregar, qualquer imagem de Pokémon no Hub (abas, Desempenho, Atividade, toasts, Painéis, Headless, barra do jogo e Mini-HUD) tenta automaticamente `other/home/shiny`, `other/official-artwork/shiny` e sprite normal antes de desistir, sem quebrar ícones.

## 1.0.8

Correção de falso positivo no alerta **"Shiny visto e não capturado"** e controle de **volume individual por alerta**:

- **Filtro completo de entidades não selvagens no campo (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`)**: Pokémon pertencentes a outros jogadores no Centro Médico / Praça (`b.dn`), pets em treino na Casa (`b.ti`), Pokémon de PvP (`b.eq`), bonecos de treino (`b.bn`), NPCs (`cura`/`tm`/`depot`), Boss Arena e Arena Mística agora são ignorados na captura, no contador de Shinies vistos e no alerta de Shiny perdido, evitando falsos alertas como pets de nível alto de outros treinadores.
- **Proteção contra frames atrasados da Praça e sincronização de `shiniesSeen`**: deltas `campo` com tag de sala (`m.sl`) de outra cena são descartados (igual ao `deltaDaCenaAtual` do jogo), o campo é limpo ao receber um novo `welcome` e `shiniesSeen` passa a usar exatamente a mesma lista validada de Shinies selvagens que o rastreador de Shiny perdido.
- **Volume individual por alerta (`src/electron/main.mjs`, `renderer.html`, `renderer.js`, `styles.css`)**: cada um dos 6 alertas (Shiny perdido, Shiny capturado, Drop raro, Erro, Caixinha +50 e Voto) agora tem seu próprio controle deslizante de volume (`0%` a `100%`) com botão **Testar** ao lado, combinado com o **Volume geral** e salvo em `.pokebot-sounds/sounds.json`.

## 1.0.7

Interface nova do Hub, pensada para acompanhar as 4 contas de relance, e alerta de shiny visto e não capturado:

- **Shiny que escapou (`src/headless/gui-server.mjs`)**: quando um shiny aparece no campo e some sem captura (fugiu, o corpo expirou ou a bola falhou), vira um evento próprio no registro, no Hub e no Windows. O som pode ser trocado por qualquer link do myinstants.com ou de um arquivo .mp3.
- **Alertas por evento**: shiny perdido, shiny capturado, drop raro, erro, caixinha da live e voto diário. Cada um escolhe entre **Som**, **Hub** e **Windows**; a notificação do Windows sai com o Hub minimizado e o clique leva direto para a conta.
- **Bandeja**: o ícone muda de cor pelo estado das contas (verde, amarelo, vermelho), o menu mostra XP/h, ouro/h e shinies de cada conta e liga o mini-HUD.
- **Temas escuros e cor de destaque**: Marinho, Grafite, Preto OLED e Alto contraste, com 6 cores de destaque, no menu **⋯** do topo.
- **Topo enxuto**: abas de conta com o sprite do Pokémon ativo e borda pelo estado, ícones no lugar dos textos e a central **Precisa de você** (sino), que junta avisos de modo com botão **Corrigir**, erros, contas pausadas, caixinha para resgatar, voto e shinies que escaparam.
- **Números grandes**: XP/h, Lucro/h e Shinies no topo do Desempenho, com minicurva e tendência.
- **Painel vivo no Headless**: a tela de cada conta sem jogo aberto mostra Pokémon com anel de HP, ritmo, últimos eventos e drops da sessão.
- **Jogo embutido mais integrado**: barra fina sobre o jogo com HP, XP/h, lucro, abates e shinies (em cima, embaixo ou desligada); na Grade, os avisos aparecem dentro da tela da conta.
- **Registro legível**: filtros (Shiny, Recompensas, Avisos, Erros), busca, conta escolhida ou as 4, repetições agrupadas e hora relativa.
- **Layout livre**: Atividade fixa numa coluna ao lado (tecla **A**), **Só Painel** em até 3 colunas montadas arrastando as abas, layouts com nome e qualquer aba numa **janela solta**.
- **Mini-HUD**: janela pequena sempre visível com as 4 contas (tecla **H** ou pela bandeja).
- **Configuração que salva sozinha**: aviso "Salvo às HH:MM" com **Desfazer**, selo mostrando que a regra vale só para a conta escolhida e cópia para as outras contas com confirmação. O guia longo virou dicas ⓘ ao lado de cada opção.
- **Enquanto você estava fora**: depois de 30 min longe, um resumo por conta no lugar da rajada de avisos.
- **Atalhos de teclado**: 1 a 4, S/G/P/C, A, B, H, M, [ ] e **?** para ver a lista.

## 1.0.6

Atualização que aplica de verdade, aviso proativo de versão nova, grade livre das 4 contas, sequência de lives contada pela Twitch e gestor de buffs redesenhado:

- **Atualização que aplica (`src/desktop/updater.mjs`, `src/electron/main.mjs`)**: o script que troca os arquivos morria junto com o Hub ao fechar, e o app reabria na versão antiga. Agora ele roda fora da árvore de processos do Hub, e na abertura seguinte o Hub confere se a versão nova entrou (avisa com o caminho do log se não entrou). **Quem está na 1.0.4 ou 1.0.5 precisa baixar este ZIP e extrair por cima da pasta uma vez**; depois disso as atualizações aplicam sozinhas.
- **Launcher proativo**: o Hub confere versão nova a cada 30 min, mostra uma faixa no topo com **Atualizar agora**, **Novidades** e **Depois**, e manda notificação do Windows. Depois de atualizar, a faixa confirma a versão nova.
- **Grade livre (`src/electron/renderer.*`, `styles.css`)**: layouts 2x2, Destaque 1+3, Colunas e Linhas; divisórias que redimensionam (duplo clique centraliza); arrastar uma tela pela barra para trocar de lugar; maximizar e ocultar telas. Tudo fica salvo.
- **Som por conta**: ícone de alto-falante em cada aba e em cada tela (vermelho mudo, verde com som, pulsando quando toca), com clique para alternar e **Mutar todas** na grade.
- **Painéis 2x2**: as 4 contas em cartões lado a lado, sem abrir o jogo, com Pokémon ativo, HP, XP/h, lucro/h, kills, capturas, shinies, drops e botões de Iniciar/Pausar, Painel completo e Abrir jogo.
- **Sequência de lives na Twitch (`src/electron/main.mjs`)**: os pings simulados contavam minutos e pontos, mas não a sequência. Agora o Hub assiste os primeiros 15 min de cada transmissão no player real da Twitch, numa janela invisível da conta, em 160p e sem som (no máximo 2 ao mesmo tempo). A linha do canal mostra o andamento.
- **Seguir automático**: na mesma visita o Hub segue o canal se a conta ainda não segue. As duas opções ficam em Automação.
- **Pontos das lives sempre atualizados (`src/modules/live-rewards.js`, `src/headless/gui-server.mjs`)**: com a aba Lives aberta, os pontos de todos os canais são lidos a cada 20 s numa consulta leve, mesmo com o bot pausado.
- **Gestor inteligente de buffs**: barras por buff (XP, Captura, Shiny) na Twitch e no Kick mostrando o tempo guardado em relação à meta, qual buff é o próximo resgate e se o gestor está ligado.

## 1.0.5

Caixinha +50 da Twitch resgatada sozinha, sem abrir o chat, e notificações redesenhadas com a ficha do shiny capturado:

- **Caixinha +50 sem abrir o chat (`src/electron/main.mjs`)**: o clique na caixinha acontece dentro do chat popout da Twitch numa janela oculta da própria conta (sem foco, fora da barra de tarefas e sem capturar o mouse), passando na checagem anti-robô que barra o resgate pela API. O botão **Resgatar +50** da HUD resolve em 1 clique, e o chat leve visível só abre como plano B.
- **Resgate automático em segundo plano**: quando a Twitch marca a caixinha como manual, o Hub resgata sozinho, uma por vez entre as 4 contas, e espera 2 min (sem caixinha) ou 10 min (falha) antes de tentar de novo. Segue a opção de auto-resgate do baú.
- **Contador e log (`src/headless/gui-server.mjs`)**: caixinha resgatada pela HUD ou no automático entra em **Baús +50** e no log de recompensas.
- **Notificações novas (`src/electron/renderer.js`, `styles.css`)**: ícone e cor por tipo, barra de tempo que pausa com o mouse em cima, botão de fechar e rótulo de ação (**Resgatar agora**, **Abrir voto**).
- **Ficha do shiny capturado**: cartão dourado com sprite shiny animado, nível, hunt, número da Pokédex e os campos que o jogo envia do Pokémon; **Shiny no servidor** também mostra o sprite.

## 1.0.4

Captura garantida em todos os modos de economia, autorecuperação do feed de campo e avisos claros de limitações e capacidades na HUD:

- **Captura e detecção de Shiny garantidas em contas VIP no Modo Eco (`src/headless/gui-server.mjs`, `src/headless/cli-runner.mjs`)**: no modo `auto`, o Headless não ativa mais `cliente.economia: true` enquanto a captura de caídos estiver ligada, garantindo que contas VIP continuem recebendo `campo` com `sh: true` para priorizar Shinies e jogar a Bola Shiny.
- **Autorecuperação automática do feed de campo + fila AoE (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`, `src/electron/webview-preload.cjs`)**: fila de múltiplos slots em combate (`recentBattleSlots`) para abates simultâneos em fallback de batalha, watchdog que reativa o feed leve automaticamente caso `campo` suma durante o combate (mantendo 0% GPU no Modo Economia visual do jogo) e re-injeção garantida no `DOMContentLoaded`.
- **Avisos de limitações ao trocar de modo + guia de capacidades (`src/electron/renderer.html`, `renderer.js`, `styles.css`, `src/headless/gui-dashboard.html`)**: banner com botão 1-clique **Restaurar captura + Shiny**, toast instantâneo ao ativar modos que limitam funções (como **Economia do servidor** sem detecção prévia de Shiny ou **Somente Ping**), aviso nas abas de conta e cartão recolhível explicando como cada modo e capacidade do Nexo PokeBot funciona.

## 1.0.3

Correção de captura automática (**Auto-Catch**) com o **Modo Economia / ULTRA Economia** do PokeIdle ativado:

- **Auto-Catch ativo no Modo Economia / ULTRA Economia do jogo (`src/electron/webview-preload.cjs`, `src/electron/renderer.js`, `src/headless/gui-server.mjs`)**: mantém o canvas local do PokeIdle 100% desligado (0% GPU) quando o jogador ativa o Modo Economia do jogo, mas preserva o feed leve de caídos do servidor sempre que "Capturar Pokémon caídos" estiver ligado, garantindo o arremesso de Pokébolas (incluindo shinies).
- **Fallback por eventos de batalha no Modo Headless (`src/headless/protocol-engine.mjs`, `src/headless/gui-server.mjs`, `src/headless/cli-runner.mjs`)**: quando `cliente.economia: true` está ativo no servidor e os frames `campo` são omitidos, o rastreador de campo passa a identificar o slot caído pelos eventos `batalha` (`ataque` + `morte`) e disparar `ball.throw` automaticamente.

## 1.0.2

Popups leves direto na HUD para **Vote & Ganhe** e **Caixinha +50 da Twitch** sem abrir navegador externo nem player de vídeo:

- **Votar direto da HUD (`Votar aqui`)**: abre uma janela compacta (`560x740`) isolada por conta (`persist:conta1..4`) direto no `IdleHub.io` já com o nick preenchido para confirmação manual em segundos; ao fechar, atualiza automaticamente a contagem de votos e diamantes (mantendo botão `↗` opcional para navegador externo).
- **Resgatar caixinha `+50` da Twitch sem vídeo (`Resgatar +50 aqui`)**: abre apenas o chat popout leve (`400x580`, zero player de vídeo) já logado na conta Twitch daquela aba para clicar manualmente na caixinha verde `+50`, atualizando o saldo ao fechar.
- **Toasts flutuantes clicáveis**: notificações de caixinha `+50` disponível e voto diário liberado abrem o popup leve correspondente com 1 clique.

## 1.0.1

Correções de estabilidade no **Gestor Inteligente de Buffs** e isolamento multi-conta das lives:

- **Isolamento completo por conta nas lives (`src/modules/live-rewards.js`, `src/headless/gui-server.mjs`)**: cada uma das 4 contas agora mantém seu próprio estado de execução (pings da Twitch, WebSockets e leitura de pontos da Kick, `guardReads`, cooldowns de resgate, cache de integridade e `dispose` individual), eliminando o bloqueio mútuo entre a Conta 1 e as Contas 2 a 4.
- **Gestor Inteligente sem starvation de XP**: quando há buffs zerados ou atrasados disponíveis no canal (ex.: Captura ou Shiny), o gestor agora reserva os pontos do canal em vez de gastar repetidamente em XP, aplica desempate LRU em empates, mantém a mesma regra no `runBonusGuard` (canais offline), estima o bônus recém-resgatado imediatamente e respeita a meta no clique manual de **Coletar das lives**.
- **Visibilidade por canal na aba Lives**: exibe logo abaixo do canal o motivo de espera (ex.: `guardando p/ CAPTURA (500 pts)` ou `próx. CAPTURA (5000 pts · 10h)`).
- **Título e versão dinâmicos no Hub**: versão lida automaticamente do `package.json` na barra superior e título da janela.

## 1.0.0

Primeiro lançamento oficial do **Nexo PokeBot** (versão 1.0), desenvolvido especificamente para o **PokeIdle (`pokeidle.io`)**, consolidando a linhagem 6.x do userscript em um hub desktop multi-contas completo:

- **Identidade Nexo PokeBot e Processo Windows**:
  - Novo ícone original multi-resolução (`16` a `256 px`) em `assets/nexo-pokebot-icon.png` e `assets/nexo-pokebot.ico`.
  - Runtime Electron e launcher renomeados para `Nexo PokeBot.exe` com metadados PE (`FileDescription`, `ProductName`, `OriginalFilename`, ícone) e AUMID `com.nexo.pokebot` corretos no Gerenciador de Tarefas, Barra de Tarefas e Bandeja do Windows.
  - Pacote Windows pronto para distribuição (`npm run package:friend` -> `release/Nexo-PokeBot-v1.0.zip`) limpo (sem sessões, cookies ou credenciais locais) anexado automaticamente à Release pelo GitHub Actions.
- **Hub Multi-Contas em Electron (`src/electron/`, `Abrir Nexo PokeBot.bat`, `npm run hub`)**:
  - Janela única para até 4 contas isoladas (`persist:conta1..4`) com navegador embutido por conta, bandeja única por nick e 3 modos de exibição (Painel + Jogo, Grade 2x2 e Só Painel Eco).
  - Extensão `/hunt for PokeIdle` ativa também na tela embutida do jogo, além do cálculo em Worker thread no modo Headless Eco (`src/headless/hunt-guide-worker.mjs`).
  - **Centro Médico integrado à troca de hunt**: botão **Centro Médico** sincronizado à mesma contagem de saída de combate do jogo (`centroLivreEm` / `trocaHuntLivreEm`) e agendamento automático da troca de hunt quando o jogador está tomando dano.
  - **Perfil configurado respeitado**: abertura de lives oficiais (Twitch/Kick), chat, painel web, extensões e links externos sempre no perfil configurado da conta (`--user-data-dir` + `--profile-directory` ou perfil isolado de lives).
  - **Notificações toast de atividade**: toasts flutuantes (com toggle na aba Atividade) para shinies, drops raros, recompensas de live, trocas de hunt e alertas de erro/sessão.
  - Botão discreto **Apoiar** no topo com popover da chave Pix do projeto (ou gold para `"gake"` no jogo).
- **Modo Ultra-Eco em 1 Processo (`src/headless/multi-daemon.mjs`, `Abrir Nexo PokeBot Eco (1 Processo).bat`, `Nexo PokeBot.exe --eco`, `npm run eco`)**: roda as 4 contas em um único processo Node sem Electron/Chromium, com painel de drops e eficiência clicáveis.
- **Motor Headless WebSocket Standalone e Dashboard Web (`headless-farm.mjs`, `src/headless/`, `src/desktop/`)**:
  - Extrator de sessão/preferências, automação via WebSocket nativo (captura em caídos, restock, passe diário, prey, reconexão/`--standby` no `4001`), dashboard web em `http://127.0.0.1:17890` e ponte 1-click **Copiar Sessão Headless** no userscript (`window.PokeBot.exportarSessaoHeadless()`).
- **Alta eficiência de memória**: roda até **4 contas + cerca de 40 lives simultâneas (Twitch e Kick) com média de ~400 MB de RAM** no Hub (vs. ~2 GB+ em apps similares com múltiplas abas/WebView2) e **~60 MB de RAM total** no Modo Ultra-Eco em 1 processo.
- **Atualização automática via GitHub Releases (`src/desktop/updater.mjs`, `Nexo PokeBot.exe --update` e botão `Atualizar` no topo)**: verifica novas Releases automaticamente, baixa com barra de progresso, aplica os arquivos novos e reinicia o app preservando 100% das sessões e configurações locais (`.pokebot-*`).
- **Monitor de Vote & Ganhe (`IdleHub.io`) em 1 clique**: acompanha `/idlehub/me` e o evento `votoCreditado` nas 4 contas com contagem regressiva, toast automático quando liberar/creditar diamantes e botão para abrir o link oficial no perfil configurado da conta.
- **Importador / Recuperador de Sessões (`Recuperar Sessoes Nexo PokeBot.bat`)**: importa em 1 clique as 4 contas já logadas (**PokeIdle + Twitch + Kick**) de **PokeIdleMulti**, **IdleDeck**, **PokeGrid**, pastas antigas do PokeBot ou Lixeira do Windows, usando DPAPI local e o runtime embutido (`ELECTRON_RUN_AS_NODE=1` + `node:sqlite`) sem exigir Node.js instalado.
- **Referências da comunidade PokeIdle**: documentação e metadados atualizados com palavras-chave de PokeIdle e referências a `soufoka/PokeGrid`, `soufoka/PokeGrid-source`, `darlanhms/pokeidleDeck`, `artbruno35/PokeIdleMulti` e `/hunt for PokeIdle`.

## 6.8.1

- Melhorias no módulo `liveRewards`:
  - Listas oficiais fallback (`DEFAULT_TWITCH_OFFICIALS` e `DEFAULT_KICK_OFFICIALS`) + consulta em lote (`checkTwitchLiveBatch`) para descobrir lives no ar mesmo se o userscript carregar após o `welcome`.
  - Janela de confirmação de 5 min (`ConfirmWithin`) por plataforma evitando resgate duplo no mesmo ciclo + backoff de 30 min em caso de recusa.
  - Guarda de Bônus (`BonusGuard`) completa em canais extras/offline com pontos parados quando o bônus está prestes a vencer.
  - WebSocket da Kick agora envia `channel_handshake`, `ping` e `tracking.user.watch.livestream` imediatamente no evento `open` e mantém heartbeat a cada 15 s.

## 6.8.0

- Novo módulo `liveRewards` (`src/modules/live-rewards.js`) e aba **Lives** no HUD para farmar pontos e resgatar recompensas de live (Twitch e Kick) sem precisar manter a aba do stream aberta:
  - Twitch leve: envia ping `minute-watched` (`spade_url`) + `HEAD` no segmento HLS, coleta o baú `+50` (`claimCommunityPoints`) e resgata o bônus escolhido (`xp`, `captura` ou `shiny`) via GQL quando estiver perto de vencer.
  - Kick leve: mantém conexão WebSocket de espectador (`channel_handshake`, `ping` e `tracking.user.watch.livestream`) e resgata a recompensa via REST quando a guarda vencer.
  - Captura automática de cookies via `GM_cookie` (quando autorizado no Tampermonkey) ou tokens colados no HUD, além de leitura automática de canais ao vivo do WebSocket/modal do jogo.

## 6.7.0

- Seleção real de pokébola nos caídos (`#caidos-bolas` além de `#auto-ball-opts`), priorização de corpos prestes a expirar (`.acabando`) e fallback de leitura de bolas via `#caidos-bolas`.
- Configurações editáveis e persistentes no HUD (aba Módulos): Bola Normal, Bola Shiny, Nível para Ultra Ball, Alvo de Bolas, Alvo de Poções e Reserva de Gold.
- Novo módulo Auto-Prey (`src/modules/prey.js`): gira a roleta grátis do dia e seleciona o Pokémon adequado conforme hunt atual, fila ou nível.
- Auto-Loot de Boss atualizado para `#recompensa` (`#rc-todos` / `#rc-ok`) e Arena Mística (`#recompensa.rc-mistico` / `.mst-bola`), além de guardião no Restock para manter `#auto-revive`, `#auto-potion` e `#auto-voltar-hunt` ligados.

## 6.6.0

- Auto-Evoluir só confirma quando os requisitos (nível e pedra) estão ✓; desligado por padrão e sem trava de HP (Fase 0).
- Fase 2: todas as automações viraram módulos ES em `src/modules/` (agendador central, contrato de módulo, funções puras e `selectors.js`), com ESLint e 200+ testes; o `dist` agora é empacotado com esbuild. Comportamento mantido; os períodos passam a rodar no laço do agendador (100 ms de resolução).

## 6.5.0

- Projeto reorganizado em `src/` com build e testes; ficha copiada pelo botão nativo "Copiar p/ ChatGPT"; fila /hunt manual sem reload.

## 6.4.0

- Fila /hunt manual, copiar ficha para o Hub, auto-evoluir com trava de HP e aba Geral mais limpa.

## 6.3.0

- Versão base anterior ao projeto (arquivo único, hoje em `legacy/pokebot-v6.3.js`).
