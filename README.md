<p align="center">
  <img src="assets/github-banner.webp" alt="Nexo PokeBot - Hub Multi-Contas e Motor Eco Headless para PokeIdle" width="100%" />
</p>

<p align="center">
  <strong>🇧🇷 Português (BR)</strong> &nbsp;|&nbsp; <a href="README.en.md">🇺🇸 English</a>
</p>

<p align="center">
  <a href="https://discord.gg/YQTKwbn5QY"><img src="assets/botao-discord.webp" alt="Entrar no Discord do Nexo" width="35%" /></a>
  &nbsp;
  <a href="#apoiar-o-projeto"><img src="assets/botao-apoiar.webp" alt="Apoiar o projeto" width="35%" /></a>
</p>

<p align="center">
  <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest"><img src="https://img.shields.io/github/v/release/felipegakkeku/nexo-pokebot?label=Release&color=0ea5e9&style=for-the-badge&logo=github" alt="Última Release" /></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/Idioma-PT--BR%20%7C%20English-42e8d1?style=for-the-badge" alt="PT-BR e English" /></a>
  <a href="https://github.com/felipegakkeku/nexo-pokebot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/felipegakkeku/nexo-pokebot/ci.yml?branch=main&label=Testes&style=for-the-badge&logo=githubactions&logoColor=white" alt="Situação dos testes automatizados" /></a>
  <img src="https://img.shields.io/badge/Ultra--Eco-~60%20MB%20RAM-10b981?style=for-the-badge" alt="Modo Ultra-Eco 60 MB RAM" />
  <img src="https://img.shields.io/badge/Plataforma-Windows%20%2B%20Android%20%2B%20iOS-181919?style=for-the-badge&logo=windows&logoColor=white" alt="Windows, Android e iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licença-AGPL--3.0-64748b?style=for-the-badge" alt="Licença AGPL-3.0" /></a>
</p>

<p align="center">
  <em>Feito por quem joga e ama o <a href="https://pokeidle.io/app">PokeIdle</a>, com foco em desempenho, organização e respeito total ao servidor.</em>
</p>

<p align="center">
  <a href="#visual-em-ação">Telas</a> ·
  <a href="#recursos-principais">Recursos</a> ·
  <a href="#regras-do-pokeidle">Regras do PokeIdle</a> ·
  <a href="#performance-e-consumo-de-ram">Performance</a> ·
  <a href="#instalação-e-execução">Instalação</a> ·
  <a href="#celular-android--ios">Celular (Android &amp; iOS)</a> ·
  <a href="#guia-inicial-onboarding-em-7-passos">Guia Inicial</a> ·
  <a href="#arquitetura-do-projeto">Arquitetura</a> ·
  <a href="https://discord.gg/YQTKwbn5QY">Discord</a> ·
  <a href="#apoiar-o-projeto">Apoiar</a>
</p>

---

## Visual em ação

<p align="center">
  <img src="docs/video-telas/01-grade-colunas-floresta-4-contas.webp" alt="Nexo PokeBot em modo Grade Colunas (Tema Floresta) com 4 contas ao vivo, molduras RPG 9-slice, toast de captura, gráficos de XP/h, Lucro/h, buffs e PvP minimalista" width="100%" />
  <br />
  <sub><b>Grade em Colunas (Tema Floresta, 4 contas ao vivo)</b>: molduras RPG 9-slice, panorama HD no topo, gráficos de XP/h, lucro/h, abates e capturas em tempo real, buffs das lives, fila PvP minimalista e toast de captura ao vivo.</sub>
</p>

<p align="center">
  <img src="docs/video-telas/06-painel-e-jogo-cristal.webp" alt="Nexo PokeBot em modo Painel + Jogo (Tema Cristal) com telemetria completa, buffs das lives, Pokédex, Top Catch e jogo embutido lado a lado" width="100%" />
  <br />
  <sub><b>Painel + Jogo (Tema Cristal)</b>: Pokémon ativo, Desempenho e eficiência, Drops da sessão, Buffs das lives (XP, Captura e Shiny na Kick e Twitch), Pokédex &amp; Top Catch, Mochila e jogo embutido lado a lado.</sub>
</p>

<p align="center">
  <img src="docs/video-telas/04-grade-2x2-eclipse.webp" alt="Nexo PokeBot em modo Grade 2x2 (Tema Eclipse) com 4 jogos ao vivo, toast de captura e gráficos compactos" width="100%" />
  <br />
  <sub><b>Grade 2x2 (Tema Eclipse)</b>: 4 instâncias de jogo simultâneas em grade 2x2 com resumo compacto, gráficos em tempo real e notificação de captura.</sub>
</p>

> [!NOTE]
> ### Transparência, Código Aberto e Segurança (AGPL-3.0)
>
> - **100% Open Source ([Licença AGPL-3.0](LICENSE) · [NOTICE](NOTICE))**: todo o código-fonte do Hub Electron, do motor Headless WebSocket e do empacotamento Windows está público aqui e os binários da aba [Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) são compilados diretamente por build aberto do GitHub Actions com assinatura digital **Ed25519**. Qualquer fork, aplicativo ou serviço web derivado precisa manter os créditos ao projeto original e abrir o código-fonte sob a mesma licença AGPL-3.0.
> - **Zero coleta de dados**: suas sessões, cookies e tokens ficam apenas localmente em arquivos `.pokebot-*` em `%LOCALAPPDATA%\Nexo PokeBot` (fora da pasta do app e bloqueados do empacotamento), sem telemetria pessoal e sem servidor intermediário.
> - **Totalmente auditável**: qualquer jogador ou ferramenta de análise pode inspecionar o repositório linha por linha, ou ainda optar por rodar direto pelo código-fonte com Node.js (`npm ci` e `npm run hub`).

---

## Recursos principais

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🖥️ Multi-Conta &amp; Interface Premium</h3>
      <ul>
        <li><b>4 contas isoladas em 1 janela</b> (<code>persist:conta1..4</code>), sem abrir múltiplos navegadores pesados.</li>
        <li><b>4 layouts flexíveis</b>: <i>Painel + Jogo</i>, <i>Grade</i> (Colunas, 2x2, Linhas, Destaque 1+3), <i>Só Painel</i> e <i>Painéis</i>.</li>
        <li><b>Mini-HUD flutuante</b> sempre visível, barra sobre o jogo arrastável e modo compacto com um clique.</li>
        <li><b>11 temas HD + 5 cenários extras</b> (Marinho, Grafite, Preto OLED, Alto Contraste, Índigo, Floresta, Cobre, Meia-Noite, Vulcão, Abissal, Eclipse + Aurora, Nebulosa, Crepúsculo, Oceano e Estrelas) com molduras RPG 9-slice, panoramas unificados no topo, auto-ocultar das barras e cor unificada ou por conta.</li>
        <li><b>Faixa de PvP minimalista e Palco Eco compacto</b>: emblemas em pixel art por elo, placar colorido e bolinha de status da fila em todas as telas, além de <code>Aplicar em todas as contas</code> no menu Exibir.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Motor Eco &amp; até 96 Lives Simultâneas</h3>
      <ul>
        <li><b>~283 MB de RAM no Modo Eco do Hub</b> ou <b>~60 MB no Modo Ultra-Eco</b> (1 processo Node puro, 0% GPU/Chromium).</li>
        <li><b>WebSocket direto</b> para captura em caídos, restock inteligente, passe diário, prey e Centro Médico.</li>
        <li><b>Até 96 lives Twitch e Kick sem player de vídeo</b> (12 + 12 por conta): coleta pontos por protocolo leve com gestor inteligente de bônus (XP, Captura e Shiny) e seguidor de sequência.</li>
        <li><b>Resiliência</b>: recuperação automática de carregamento travado e espera segura no código <code>4001</code>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 Inteligência de Farm &amp; Eventos</h3>
      <ul>
        <li><b>Guia <code>/hunt for PokeIdle</code> nativo</b>: ranking XP/h, ouro/h, shiny/h e Otimizado tanto no jogo embutido quanto em Worker no Modo Eco.</li>
        <li><b>Modos de objetivo</b>: farm normal, Completar Pokédex, Top Catch semanal, Bestiário e Time PvP.</li>
        <li><b>Rotinas completas</b>: Torre Eterna, Raid, Showdown, Bosses, Safari inteligente, Arena Mística, Ginásios e fila PvP com monitor de sequência.</li>
        <li><b>Consultor de Economia &amp; Mercado</b>: média de 7 dias, análise de forma final, Sniper com trava de reserva/retenção e renovação de anúncios.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📱 Celular (Android &amp; iOS), Guia Inicial &amp; Bilíngue</h3>
      <ul>
        <li><b>App Android oficial (<code>nexo-pokebot-mobile.apk</code>)</b>: disponível na <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest">última Release</a> com ícone oficial, pareamento guiado por QR Code, controle remoto, <b>6 temas</b>, sub-abas por categoria e <b>notificações Push 4G/5G</b> fora de casa.</li>
        <li><b>iPhone / iPad (iOS)</b>: PWA direto no Safari (<b>Compartilhar &gt; Adicionar à Tela de Início</b>) + alertas 4G/5G fora de casa via app gratuito <b>ntfy</b> da App Store (no iOS o farm permanece no PC com controle remoto).</li>
        <li><b>Guia Inicial (Onboarding em 7 passos)</b>: assistente guiado para iniciantes escolherem idioma/tema, conectar conta, preset de farm, reserva de gold/bolas/<code>/hunt</code>, bônus das lives, alertas/Windows e Modo Eco.</li>
        <li><b>Troca ao vivo PT-BR / English</b>, importador em 1 clique (PokeIdleMulti, IdleDeck e PokeGrid) e atualização nativa via Releases assinadas.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Regras do PokeIdle

> [!WARNING]
> **O Nexo PokeBot usa o mesmo caminho de quem joga pela tela.** Ele se conecta ao mesmo servidor do PokeIdle e envia os mesmos comandos que os botões do jogo enviam, conferindo antes as travas e esperas da tela. Se preferir, você pode usar apenas as automações disponíveis no próprio jogo.
>
> **O que dizem os Termos:** a seção 5 dos [Termos do PokeIdle](https://pokeidle.io/terms), no texto de 28/12/2026, permite ferramentas que só consultam dados, métricas e análises, e os hubs de acesso ao jogo. Para jogar, ela só permite as automações do próprio jogo: nenhum programa externo pode mandar comandos no lugar da pessoa, e PvP, Mercado, Torre, ginásios, bosses e Top Catch são citados. Leia os Termos e escolha como quer usar o Nexo: a conta e o risco são seus.

**Como o Nexo age:** você escolhe as ações e os critérios de cada conta, e o Nexo executa o que está marcado. Nos modos automáticos (melhor hunt, escalação por poder, escolha da Torre), você define o critério e ele aplica. Fila e escalação de PvP, Sniper, Ginásio, Raid, Boss e entrada na Torre vêm desligados: só funcionam depois que você liga. Captura, reposição, cura, Passe, Prey, chocadeira, ovo shiny, escolha de vantagem e troca de equipe dentro da Torre e as lives já vêm ligados: confira e desmarque o que não quiser. Cada ação para quando você desmarca.

**Para usar apenas as automações do jogo:** ligue "Usar automações do jogo (precisa de VIP)", em Automação, em cada conta. Com ela ligada, quem age é o próprio PokeIdle, com o jogo aberto, e o Nexo mostra os dados. O único comando que ele manda naquela conta é o de ligar ou desligar uma automação do jogo, e só quando você clica no botão dela. Para não mandar nem isso, mude as automações pela tela do jogo. Ela vem desligada.

Com as automações do Nexo ligadas, cada versão desde a 1.0.63 limita cada comando ao que a tela do jogo permite:

| Limite | Como o Nexo PokeBot faz |
| --- | --- |
| **Até 4 contas por pessoa e por rede** | O Hub e o Modo Eco têm teto fixo de 4 contas (`conta1..4`). Não existe opção para passar disso. |
| **Mesmas travas da tela** | Todo comando é conferido antes de sair: espera entre trocas de Pokémon, de equipe e de hunt, combate, nível, VIP e Pokémon desmaiado. O que o botão do jogo recusaria não é enviado. |
| **Mercado sem rajada** | O Sniper faz uma busca a cada 5 s e uma compra por busca, depois de 2 s. Não volta no instante exato em que um anúncio é liberado. Cancelar e renovar vai um por vez. |
| **PvP e Torre** | A fila de PvP exige nível mínimo e equipe montada. Cada formação só é editada 30 min depois da última mudança, como na tela. A vantagem da Torre só é escolhida depois de 3 s. |
| **Uma automação, um dono** | Se a automação do próprio jogo está ligada e valendo, o Nexo não faz o mesmo serviço em cima dela. O que você desliga na cura do jogo, ele não religa. A lista "Quem age em cada uma" mostra quem cuida de cada parte. |
| **Bloqueio e recusa** | Conta suspensa ou rede bloqueada: o Nexo para e só volta quando você clicar em Iniciar. Se o jogo pede para esperar, ele espera o tempo pedido. Recusa repetida faz a ação automática esperar cada vez mais. Cada conta manda no máximo 30 comandos automáticos a cada 10 s. |
| **Código e verificação** | Se o jogo pedir código ou verificação, quem responde é você. O Nexo não contorna. |
| **Não explorar falhas** | Não altera memória nem resultados. XP, gold, captura, shiny e drops são decididos pelo servidor. |

> [!IMPORTANT]
> **Boas práticas que dependem de você ao usar:**
> - **Sem VPN, VPS ou proxy**: os Termos proíbem jogar por essas conexões. Rode sempre no seu próprio PC ou celular (Wi-Fi/dados móveis de casa).
> - **Máximo de 4 contas no total** somando todos os aparelhos da sua rede.

### O que o Nexo PokeBot é (e o que não é)

- **Não altera chances ou valores do servidor**: XP, gold, captura, shiny e drops são decididos exclusivamente pelo servidor do PokeIdle. Um exemplo transparente dentro do próprio Hub é o aviso de que o **shiny é sorteado no arremesso** (sem promessas irreais).
- **Conexões externas transparentes**: conecta-se apenas ao PokeIdle, Twitch, Kick, GitHub (releases/atualizações) e ao canal de avisos oficiais assinados do projeto.

---

## Performance e consumo de RAM

Apps multi-contas tradicionais mantêm vários processos Chromium/WebView2 e players de vídeo abertos ao mesmo tempo, levando o consumo para **2 GB+ de RAM**. O **Nexo PokeBot** substitui abas ociosas por protocolo leve e abre o jogo visual apenas sob demanda:

| Cenário | Consumo médio de RAM | Economia vs. apps comuns | Carga de CPU / GPU | Como funciona |
| --- | --- | --- | --- | --- |
| **Apps comuns (WebView2 / múltiplas abas)** | **~2 GB+ de RAM** | Baseline | Alta (DOM + decodificação de vídeo) | 4 janelas de jogo + dezenas de abas de stream abertas |
| **Nexo PokeBot Hub no Modo Eco (4 contas + 96 lives)** | **~283 MB de RAM** | **~7x menos RAM** | **0,7% CPU** (0% GPU no Eco) | Hub desktop + motor WebSocket + 96 canais (12 Kick + 12 Twitch por conta) sem vídeo |
| **Nexo PokeBot Ultra-Eco (1 Processo)** | **~60 MB de RAM total** | **~33x menos RAM** | Mínima (0% GPU) | 1 processo Node puro mantendo as 4 contas e lives em 2º plano |

<p align="center">
  <img src="docs/telas/consumo-96-lives.png" alt="Gerenciador de Tarefas do Windows mostrando Nexo PokeBot com 4 contas e 96 lives consumindo 0,7% de CPU e 282,6 MB de RAM" />
  <br />
  <sub><b>Medição real no Windows:</b> 4 contas ativas + 96 lives simultâneas (12 Kick e 12 Twitch por conta) usando <b>0,7% de CPU</b>, <b>282,6 MB de RAM</b> e <b>0,1 Mbps</b> de rede.</sub>
</p>

```mermaid
flowchart LR
  Hub["Nexo PokeBot Hub (~283 MB RAM no Modo Eco)"] --> WS["4 Contas WebSocket Nativo (Captura, Restock, Passe, Prey, Centro)"]
  Hub --> Lives["Motor Lives Leve (até 96 canais Twitch e Kick sem vídeo)"]
  Hub --> Webview["Jogo Embutido + /hunt (sob demanda, fecha no Modo Eco)"]
  Eco["Modo Ultra-Eco 1 Processo (~60 MB RAM)"] --> WS
  Eco --> Lives
```

---

## Mais telas e temas do Hub

<table>
  <tr>
    <td width="50%"><img src="docs/video-telas/02-resumo-das-contas-floresta.webp" alt="Resumo das contas no Tema Floresta" /><br /><sub><b>Resumo das Contas (Tema Floresta)</b>: visão executiva das 4 contas com gráficos de XP/h, lucro/h, capturas por abate e eventos recentes.</sub></td>
    <td width="50%"><img src="docs/video-telas/03-resumo-das-contas-eclipse.webp" alt="Resumo das contas no Tema Eclipse" /><br /><sub><b>Resumo das Contas (Tema Eclipse)</b>: paleta cobre/eclipse com panorama no topo, buffs das lives e histórico em tempo real.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/video-telas/05-resumo-das-contas-cristal.webp" alt="Resumo das contas no Tema Cristal" /><br /><sub><b>Resumo das Contas (Tema Cristal)</b>: visual roxo cristal com KPIs de sessão, PR/PvP e resumo compacto por conta.</sub></td>
    <td width="50%"><img src="docs/telas/automacao-e-consultor.webp" alt="Painel da conta no Tema Cobre com Automação completa" /><br /><sub><b>Painel da Conta (Tema Cobre)</b>: Visão geral e automações completas (Captura, Compras, Equipe, PvP, Rotinas, Lives, Prey e Treinador).</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/painel-e-jogo.webp" alt="Painel + Jogo no Tema Abissal" /><br /><sub><b>Painel + Jogo (Tema Abissal)</b>: aba Lives e telemetria completa ao lado do jogo embutido.</sub></td>
    <td width="50%"><img src="docs/telas/consultor-economia.webp" alt="Consultor de Economia com 50.000 vendas" /><br /><sub><b>Consultor de Economia</b>: avaliação por 50.000 vendas reais do mercado, preço rápido/justo/máximo e média de 7 dias dos itens.</sub></td>
  </tr>
</table>

<details>
<summary>Ver mais capturas (Gestor de Buffs, Canais, Sniper, Alertas, Hunt e Modo Eco)</summary>
<br />
<table>
  <tr>
    <td width="50%"><img src="docs/telas/lives.webp" alt="Gestor inteligente de buffs Twitch e Kick" /><br /><sub><b>Gestor inteligente de buffs</b>: metas sincronizadas entre Kick e Twitch (XP, Captura e Shiny).</sub></td>
    <td width="50%"><img src="docs/telas/lives-canais.webp" alt="Canais oficiais Kick e Twitch" /><br /><sub><b>Canais e chat</b>: acompanhamento de pontos em tempo real e escolha de buff por canal.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/sniper-mercado.webp" alt="Sniper do Mercado em Gold e Gemas" /><br /><sub><b>Sniper do Mercado</b>: regras automáticas por item ou Pokémon em Gold e Gemas com menor preço atual.</sub></td>
    <td width="50%"><img src="docs/telas/alertas.webp" alt="Alertas e sons personalizados por categoria" /><br /><sub><b>Alertas e sons</b>: volume individual, som customizado, Hub, Windows e Sino por categoria + rastreador de Shiny de amigos.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/telas/hunt-objetivo.webp" alt="Hunt e objetivo de coleção" /><br /><sub><b>Hunt e objetivo</b>: Normal, Completar Pokédex, Top Catch, Bestiário, Time PvP e troca automática de <code>/hunt</code>.</sub></td>
  </tr>
</table>
</details>

---

## Instalação e execução

### Opção 1: Windows pronto para usar (sem precisar instalar Node.js)

1. Baixe o arquivo **`.zip` da última release** (`Nexo-PokeBot-v*.zip`) na página de [Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest).
2. **Extraia todo o ZIP** para uma pasta local (ex.: `C:\Nexo-PokeBot`). Não execute o `.exe` direto de dentro do ZIP.
3. Abra **`Nexo PokeBot.exe`**. Se o Windows mostrar "O Windows protegeu o computador", confira se o ZIP veio desta página de Releases, clique em **Mais informações** e em **Executar assim mesmo**: o aviso aparece porque o `.exe` não tem assinatura paga.
4. Clique em **Abrir no Embutido** (ou vá em **Conexões**) para conectar suas contas, ou use o migrador em 1 clique abaixo.

### Guia Inicial (Onboarding em 7 passos)

Ao abrir o Hub pela primeira vez (ou pelo menu de ajuda), um assistente guiado configura tudo para você em 7 passos:

1. **Idioma e tema**: escolha PT-BR ou English e o tema visual do Hub.
2. **Conta do PokeIdle**: conecte a Conta 1 pelo jogo embutido ou importe sessões (com suporte para expandir até 4 contas).
3. **Preset de farm**: selecione em 1 clique entre *Primeiros passos*, *Farm de Ouro*, *Caça Shiny*, *Top Catch* ou *Madrugada AFK*.
4. **Reserva de gold, bolas e `/hunt`**: defina reserva mínima de gold, economia de Pokébolas, captura automática de caídos/Shinies e modo de troca de `/hunt`.
5. **Bônus das lives**: conecte Twitch e Kick (ou cole tokens) para ativar bônus passivos de XP, Captura e Shiny.
6. **Alertas e Windows**: configure som/notificações no Hub e opção de iniciar junto com o Windows.
7. **Modo Visual, Modo Eco e Celular**: escolha entre *Painel + Jogo* ou *Modo Eco (Headless)*, copie configs para as Contas 2 a 4 ou abra o pareamento mobile.

### Migrar ou recuperar contas em 1 clique

Execute **`Recuperar Sessoes Nexo PokeBot.bat`** (na raiz do app):
- Importa sessões (**PokeIdle + Twitch + Kick**) de **[PokeIdleMulti](https://github.com/artbruno35/PokeIdleMulti)**, **IdleDeck** e **PokeGrid** com descriptografia DPAPI local do Windows.
- Recupera pastas antigas do PokeBot ou sessões da Lixeira do Windows (`$Recycle.Bin`) sem depender de Node.js externo.

### Celular (Android & iOS)

Acompanhe e controle suas contas pelo celular com pareamento guiado por QR Code na aba **Celular** do Hub:

- **Android (App oficial `nexo-pokebot-mobile.apk`)**:
  - Baixe **`nexo-pokebot-mobile.apk`** na [última Release](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) ou escaneie o QR Code no Hub (PC e celular no mesmo Wi-Fi) para instalar com o ícone oficial e fazer o pareamento guiado. A partir da 1.0.71 o app se atualiza sozinho; quem tem uma versão anterior precisa desinstalar e instalar de novo uma vez.
  - **Aviso do Google Play Protect**: por ser um aplicativo independente fora da Play Store, o Android pode exibir um aviso na primeira instalação. Basta tocar em **Mais detalhes > Instalar assim mesmo** (e liberar **Fontes desconhecidas** se solicitado).
  - Inclui **controle remoto**, **6 temas**, **sub-abas por categoria** e **notificações Push 4G/5G** fora de casa.
- **iPhone / iPad (iOS)**:
  - Escaneie o mesmo QR Code no **Safari** e toque em **Compartilhar > Adicionar à Tela de Início** para usar como PWA.
  - Ative **alertas 4G/5G fora de casa** usando o aplicativo gratuito **ntfy** da App Store.
  - No iOS, o farm permanece rodando no PC enquanto você acompanha tudo por controle remoto e notificações em tempo real.

#### Farmar só com o celular, com o PC desligado (Android)

O PC só é necessário **na primeira vez**, para entrar nas contas e passá-las ao celular. Depois ele pode ficar desligado. Precisa de Android 8 ou mais novo, de 64 bits. No iPhone o farm continua no PC.

**No PC, uma vez só**

1. Abra o Nexo PokeBot e entre nas suas contas. Conecte também a **Twitch** e a **Kick** de cada uma: elas vão junto para o celular.
2. Clique em **Celular**, no alto do Nexo, e em **Ligar acesso pelo celular**. Vai aparecer um QR Code.

**No celular, no mesmo Wi-Fi do PC**

3. Aponte a câmera para o QR Code. Na página que abrir, toque em **Passo 1: Baixar o app** e instale. Se o Android avisar, toque em **Mais detalhes > Instalar assim mesmo**.
4. Volte à página e toque em **Passo 2: Conectar o app**. Aceite as permissões de notificação e de bateria: sem elas o Android pode fechar o Nexo.
5. No app, o aviso **Você está no modo controle remoto** significa que quem farma ainda é o PC. Toque em **Sincronizar contas**.
6. Confira a lista das contas. Se faltar alguma live, toque em **Vincular Twitch** ou **Vincular Kick**: o login abre na tela do PC.
7. Toque em **Sincronizar e farmar neste celular**. As contas param no PC e continuam no celular.
8. Feche o Nexo no PC. Pronto: pode desligar o PC e sair de casa, no Wi-Fi ou no 4G/5G.

**Bom saber**

- **Reiniciou o celular?** Abra o app e toque em **Farmar neste celular** ou **Religar o farm neste celular**.
- **Para voltar ao PC:** no Wi-Fi de casa, abra o Nexo no PC e, no app, vá em **Celular > Devolver o farm ao PC**. Faça isso logo, porque o Nexo do PC liga as contas sozinho ao abrir.
- **Nunca deixe a mesma conta nos dois ao mesmo tempo:** o jogo derruba uma das conexões.
- **Contas que usam as automações do próprio jogo** continuam precisando do PC.
- **Só controlar de longe?** Então o PC fica ligado, com **Usar fora de casa** ativado na mesma tela do QR Code.

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/telas/app-mobile-controle-remoto.jpg" alt="App Android do Nexo PokeBot em Controle Remoto PC com 4 contas e desempenho da sessão" width="320" /><br /><sub><b>App Mobile (Controle Remoto PC)</b>: troca entre 4 contas, modo escuro/temas, botão <b>Assumir no celular</b>, chocadeira e desempenho da sessão em tempo real.</sub></td>
    <td width="50%" align="center"><img src="docs/telas/app-mobile-pokemon-hunt.jpg" alt="App Android do Nexo PokeBot com Pokémon ativo, ranking /hunt nativo e inteligência de farm" width="320" /><br /><sub><b>Pokémon Ativo &amp; Hunt</b>: HP/XP ao vivo, ranking <code>/hunt</code> nativo, seletor de hunt e Outland ideal, alertas sazonais e inteligência de farm.</sub></td>
  </tr>
</table>

### Opção 2: Rodar direto pelo código-fonte

Pré-requisito: **Node.js 24 LTS** no Windows.

```powershell
# Clonar e instalar dependências
npm.cmd ci

# Abrir o Hub completo (4 contas + interface Electron)
npm.cmd run hub

# Ou rodar no Modo Ultra-Eco (~60 MB RAM, sem janela gráfica)
npm.cmd run eco
```

*(Também estão incluídos os atalhos `Abrir Nexo PokeBot.bat` e `Abrir Nexo PokeBot Eco (1 Processo).bat`.)*

---

## Arquitetura do projeto

| Pasta / Arquivo | Responsabilidade |
| --- | --- |
| [`src/electron/`](src/electron/) | Shell Electron (`main.mjs`, `renderer.html`, `renderer.js`, `hub-ui.js`, `i18n.js`, `minihud.js`, `preload.cjs`, `webview-preload.cjs`) com 4 partições isoladas, Mini-HUD, tradução ao vivo PT-BR/EN e `/hunt`. |
| [`src/headless/`](src/headless/) | Motor WebSocket (`protocol-engine.mjs`), servidor de estado/API (`gui-server.mjs`), daemon multi-conta (`multi-daemon.mjs`), servidor mobile LAN (`mobile-daemon.mjs`), extrator de sessão (`session-extractor.mjs`) e Worker `/hunt`. |
| [`src/modules/`](src/modules/) | Módulos de regras compartilhadas (`capture.js`, `restock.js`, `live-rewards.js`, `prey.js`, `boss-loot.js`, `trainer.js`, `sniper.js`, `advisor.js`, `tower.js`, etc.). |
| [`src/desktop/`](src/desktop/) | Launcher Windows C# (`PokeBotApp.cs`), patch PE de ícone/metadados (`brand-runtime.mjs`), assinatura Ed25519 e empacotador ZIP (`build-friend-zip.mjs`). |
| [`tests/`](tests/) | **Mais de 800 testes automatizados** (`node --test` + `jsdom`) cobrindo protocolo, lives, Torre Eterna, Sniper, Treinador, i18n completo, updates assinados e HUD. |
| [`assets/`](assets/) e [`docs/`](docs/) | Vetor e ícones originais, banner GitHub SVG, capturas de tela e guias, como o [Termux no Android](docs/CELULAR-ANDROID.md). |

### Desenvolvimento e empacotamento

```powershell
npm.cmd ci                   # instala dependências exatas do package-lock.json
npm.cmd run check            # ESLint + build + testes automatizados
npm.cmd run testar-abertura  # abre cópias isoladas do app e confere se chegam ao Hub
npm.cmd run brand:runtime    # aplica ícone e metadados PE no runtime Electron
npm.cmd run build:exe        # compila Nexo PokeBot.exe
npm.cmd run package:friend   # gera release/Nexo-PokeBot-vX.Y.Z.zip limpo
```

O workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) valida `npm ci`, `npm run check`, confere a tag contra o `package.json`, gera o pacote Windows e publica a Release assinada automaticamente.

---

## Referências e ecossistema PokeIdle

O **Nexo PokeBot** foi criado para a comunidade do **[PokeIdle (`pokeidle.io`)](https://pokeidle.io/app)** e reconhece os projetos abertos que ajudaram a construir esse ecossistema:

- **[PokeGrid (`soufoka/PokeGrid`)](https://github.com/soufoka/PokeGrid)** e **[PokeGrid-source (`soufoka/PokeGrid-source`)](https://github.com/soufoka/PokeGrid-source)**
- **[pokeidleDeck (`darlanhms/pokeidleDeck`)](https://github.com/darlanhms/pokeidleDeck)**
- **[PokeIdleMulti (`artbruno35/PokeIdleMulti`)](https://github.com/artbruno35/PokeIdleMulti)**
- **[PokéIdle Hub e extensão `/hunt for PokeIdle`](https://pokeidleguide.io/#hunt)**

---

## Apoiar o projeto

O Nexo PokeBot é 100% gratuito, sem anúncios e mantido de jogador para jogador. Se ele economiza sua RAM e melhora seu farm diário, você pode apoiar o desenvolvimento contínuo:

<sub>O Nexo é gratuito. Ao conectar, contas elegíveis do PokeIdle apoiam o projeto com o nosso código de indicação.</sub>

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <h3>🇧🇷 Brasil (Pix)</h3>
      <img src="docs/pix-qr.png" alt="QR Code Pix para apoiar o Nexo PokeBot" width="170" />
      <br /><br />
      <b>Chave Pix Aleatória</b>
      <pre>0a2a3538-4d9e-4eeb-836e-5ee6136ab7ff</pre>
      <sub><b>Pix Copia e Cola (valor livre):</b><br /><code>00020126580014br.gov.bcb.pix01360a2a3538-4d9e-4eeb-836e-5ee6136ab7ff5204000053039865802BR5912NEXO TORRENT6006BRASIL62070503***63040F5D</code></sub>
    </td>
    <td width="50%" valign="top">
      <h3>🌎 Internacional / Cartão</h3>
      <p>De qualquer país, via cartão ou saldo Mercado Pago:</p>
      <p><a href="https://link.mercadopago.com.br/felipeelesbao"><img src="https://img.shields.io/badge/Apoiar%20via-Mercado%20Pago-009ee3?style=for-the-badge&logo=mercadopago&logoColor=white" alt="Apoiar via Mercado Pago" /></a></p>
      <p><b>Link direto:</b> <a href="https://link.mercadopago.com.br/felipeelesbao"><code>link.mercadopago.com.br/felipeelesbao</code></a></p>
      <hr />
      <h3>🪙 Binance Pay</h3>
      <img src="docs/binance-qr.png" alt="QR Code do Binance Pay para apoiar o Nexo PokeBot" width="150" />
      <br />
      <sub>Escaneie com o <b>app da Binance</b>. Antes de enviar, confira o nome na tela: <b>User-11559587</b>.</sub>
      <hr />
      <h3>🎮 In-Game &amp; Comunidade</h3>
      <ul>
        <li>Entre no <a href="https://discord.gg/YQTKwbn5QY"><b>Discord do Nexo</b></a> para tirar dúvidas e mandar suas capturas.</li>
        <li>Envie gold para <b><code>"gake"</code></b> dentro do PokeIdle 😄</li>
        <li>Deixe uma ⭐ <b>Star</b> aqui no repositório!</li>
        <li>Abra uma Issue com bugs ou sugestões de melhoria.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Contribuir

Bugs, ideias e código são bem-vindos: comece pelo [CONTRIBUTING.md](CONTRIBUTING.md). Falhas de segurança têm caminho próprio no [SECURITY.md](SECURITY.md), e as mudanças de cada versão estão no [CHANGELOG.md](CHANGELOG.md).

---

## Autor, créditos e licença

Desenvolvido por **Felipe** (`"gake"` no PokeIdle) · [LinkedIn](https://www.linkedin.com/in/felipeelesbao/) · [GitHub](https://github.com/felipegakkeku/nexo-pokebot)
Contribuições: [Sprayscelo](https://github.com/Sprayscelo) (painel e alertas da Jornada PokeNex).

Distribuído sob a licença **GNU AGPL-3.0** (`AGPL-3.0-only`). Usar, estudar, modificar e redistribuir é livre, com estas condições:

| Quem redistribui ou deriva | Condição |
| --- | --- |
| **Créditos** | Manter `Based on Nexo PokeBot by Felipe (gake)` com o link deste repositório, no código e no programa. |
| **Código aberto** | Publicar o código-fonte completo sob AGPL-3.0, inclusive em site, API ou serviço hospedado. |
| **Nome e ícone próprios** | "Nexo PokeBot" e o logo identificam só o projeto original. |
| **Origem clara** | Avisar que foi modificado e não se passar por versão oficial. |

Os termos completos estão em [LICENSE](LICENSE) e [NOTICE](NOTICE). Encontrou uma cópia sem créditos ou de código fechado? [Abra uma issue](https://github.com/felipegakkeku/nexo-pokebot/issues/new/choose) com o link.
