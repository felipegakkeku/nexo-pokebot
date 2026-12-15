<p align="center">
  <img src="assets/github-banner.webp" alt="Nexo PokeBot - Hub Multi-Contas e Motor Eco Headless para PokeIdle" width="100%" />
</p>

<p align="center">
  <strong>🇧🇷 Português (BR)</strong> &nbsp;|&nbsp; <a href="README.en.md">🇺🇸 English</a>
</p>

<p align="center">
  <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest"><img src="https://img.shields.io/badge/Release-v1.0.32-0ea5e9?style=for-the-badge&logo=github" alt="Release v1.0.32" /></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/Idioma-PT--BR%20%7C%20English-42e8d1?style=for-the-badge" alt="PT-BR e English" /></a>
  <img src="https://img.shields.io/badge/Testes-650%20Checks-22c55e?style=for-the-badge&logo=node.js&logoColor=white" alt="650 testes automatizados" />
  <img src="https://img.shields.io/badge/Ultra--Eco-~60%20MB%20RAM-10b981?style=for-the-badge" alt="Modo Ultra-Eco 60 MB RAM" />
  <img src="https://img.shields.io/badge/Plataforma-Windows%20%2B%20Android-181919?style=for-the-badge&logo=windows&logoColor=white" alt="Windows e Android" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licença-AGPL--3.0-64748b?style=for-the-badge" alt="Licença AGPL-3.0" /></a>
  <a href="#apoiar-o-projeto"><img src="https://img.shields.io/badge/Apoiar-Pix%20%7C%20Card-ffb86b?style=for-the-badge&logo=mercadopago&logoColor=111" alt="Apoiar o projeto" /></a>
</p>

<p align="center">
  <em>Feito por quem joga e ama o <a href="https://pokeidle.io/app">PokeIdle</a>, com foco em desempenho, organização e respeito total ao servidor.</em>
</p>

<p align="center">
  <a href="#visual-em-ação">Telas</a> ·
  <a href="#recursos-principais">Recursos</a> ·
  <a href="#dentro-das-regras-do-pokeidle">Regras do PokeIdle</a> ·
  <a href="#performance-e-consumo-de-ram">Performance</a> ·
  <a href="#instalação-e-execução">Instalação</a> ·
  <a href="docs/CELULAR-ANDROID.md">Android (QR Code)</a> ·
  <a href="#arquitetura-do-projeto">Arquitetura</a> ·
  <a href="#apoiar-o-projeto">Apoiar</a>
</p>

---

## Visual em ação

<p align="center">
  <img src="docs/telas/grade-colunas-jogo.webp" alt="Nexo PokeBot em modo Grade Colunas 32-bit com 4 contas ao vivo, gráficos de XP/h, Lucro/h, buffs e PvP" width="100%" />
  <br />
  <sub><b>Grade em Colunas (4 contas ao vivo, visual 32-bit)</b>: cada conta com cor própria, gráficos de XP/h, lucro/h e capturas em tempo real, buffs das lives, PvP inline e eventos recentes.</sub>
</p>

<p align="center">
  <img src="docs/telas/painel-e-jogo.webp" alt="Nexo PokeBot em modo Painel + Jogo com telemetria completa, Guia de Hunt híbrido e toast de captura ao vivo" width="100%" />
  <br />
  <sub><b>Painel + Jogo</b>: telemetria completa ao lado do jogo embutido, Guia de Hunt híbrido (extensão + Hub + histórico real), Outland Tier, Chocadeira e notificações de captura ao vivo.</sub>
</p>

<p align="center">
  <img src="docs/telas/destaque-1-3.webp" alt="Nexo PokeBot em modo Destaque 1+3 com 1 conta no jogo e 3 contas no Palco Eco" width="100%" />
  <br />
  <sub><b>Destaque 1+3 (Jogo + 3 Palcos Eco)</b>: jogue na conta principal enquanto as outras 3 farmam no Modo Eco com painéis completos em tempo real.</sub>
</p>

> [!NOTE]
> ### Transparência, Código Aberto e Segurança (AGPL-3.0)
>
> - **100% Open Source ([Licença AGPL-3.0](LICENSE) · [NOTICE](NOTICE))**: todo o código-fonte do Hub Electron, do motor Headless WebSocket e do empacotamento Windows está público aqui e os binários da aba [Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) são compilados diretamente por build aberto do GitHub Actions com assinatura digital **Ed25519**. Qualquer fork, aplicativo ou serviço web derivado precisa manter os créditos ao projeto original e abrir o código-fonte sob a mesma licença AGPL-3.0.
> - **Zero coleta de dados**: suas sessões, cookies e tokens ficam apenas localmente em arquivos `.pokebot-*` na sua pasta (ignorados pelo Git e bloqueados do empacotamento), sem telemetria pessoal e sem servidor intermediário.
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
      <h3>⚡ Motor Eco &amp; ~40 Lives Simultâneas</h3>
      <ul>
        <li><b>~400 MB de RAM no Hub</b> ou <b>~60 MB no Modo Ultra-Eco</b> (1 processo Node puro, 0% GPU/Chromium).</li>
        <li><b>WebSocket direto</b> para captura em caídos, restock inteligente, passe diário, prey e Centro Médico.</li>
        <li><b>~40 lives Twitch e Kick sem player de vídeo</b>: coleta pontos por protocolo leve com gestor inteligente de bônus (XP, Captura e Shiny) e seguidor de sequência.</li>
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
      <h3>🌍 Bilíngue (PT-BR / EN) &amp; Celular Android</h3>
      <ul>
        <li><b>Troca ao vivo PT-BR / English</b> em todo o Hub, pop-outs, tooltips, notificações e Mini-HUD (em 1 clique no menu).</li>
        <li><b><a href="docs/CELULAR-ANDROID.md">Sincronização Android por QR Code</a></b>: rode suas 4 contas no Termux pela rede Wi-Fi de casa, com pareamento por PIN e backup offline em JSON.</li>
        <li><b>Importador 1 clique</b> (<code>Recuperar Sessoes Nexo PokeBot.bat</code>) compatível com PokeIdleMulti, IdleDeck e PokeGrid.</li>
        <li><b>Atualização nativa</b> via GitHub Releases assinadas sem perder sessões, presets ou histórico.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Dentro das regras do PokeIdle

Os [Termos do PokeIdle](https://pokeidle.io/terms) (seção 5, "Automação") **permitem automações no jogo e no Mercado**, desde que sigam as mesmas regras de quem joga manualmente: sem explorar falhas, sem burlar limites do jogo e sem sobrecarregar o servidor. O **Nexo PokeBot** foi arquitetado em cima desses limites:

| Regra dos Termos | Como o Nexo PokeBot cumpre |
| --- | --- |
| **Até 4 contas por pessoa e por rede** | O Hub e o Modo Eco possuem teto fixo de 4 contas (`conta1..4`). Não existe opção para exceder esse limite. |
| **Respeitar travas e retenções do Mercado** | Sniper e Consultor só operam no que o jogo libera, respeitando retenção de moedas, reserva mínima e limite de anúncios/hora. |
| **Não explorar falhas nem modificar o jogo** | Comunica-se pelo mesmo protocolo WebSocket da página oficial. Não altera memória, não injeta resultados e não lê pacotes privados. |
| **Não sobrecarregar o servidor** | Respeita tempo de combate, cooldown do Centro Médico e troca de `/hunt`, além de `Retry-After` e limites da Twitch e da Kick. |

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
| **Nexo PokeBot Hub (4 contas + 96 lives)** | **~283 MB de RAM** | **~7x menos RAM** | **0,7% CPU** (0% GPU no Eco) | Hub desktop + motor WebSocket + 96 canais (12 Kick + 12 Twitch por conta) sem vídeo |
| **Nexo PokeBot Ultra-Eco (1 Processo)** | **~60 MB de RAM total** | **~33x menos RAM** | Mínima (0% GPU) | 1 processo Node puro mantendo as 4 contas e lives em 2º plano |

<p align="center">
  <img src="docs/telas/consumo-96-lives.png" alt="Gerenciador de Tarefas do Windows mostrando Nexo PokeBot com 4 contas e 96 lives consumindo 0,7% de CPU e 282,6 MB de RAM" />
  <br />
  <sub><b>Medição real no Windows:</b> 4 contas ativas + 96 lives simultâneas (12 Kick e 12 Twitch por conta) usando <b>0,7% de CPU</b>, <b>282,6 MB de RAM</b> e <b>0,1 Mbps</b> de rede.</sub>
</p>

```mermaid
flowchart LR
  Hub["Nexo PokeBot Hub (~400 MB RAM)"] --> WS["4 Contas WebSocket Nativo (Captura, Restock, Passe, Prey, Centro)"]
  Hub --> Lives["Motor Lives Leve (~40 canais Twitch e Kick sem vídeo)"]
  Hub --> Webview["Jogo Embutido + /hunt (sob demanda, fecha no Modo Eco)"]
  Eco["Modo Ultra-Eco 1 Processo (~60 MB RAM)"] --> WS
  Eco --> Lives
```

---

## Mais telas do Hub

<table>
  <tr>
    <td width="50%"><img src="docs/telas/paineis.webp" alt="Tela Painéis com 4 cartões resumidos" /><br /><sub><b>Painéis</b>: visão executiva das 4 contas com Atividade ao lado.</sub></td>
    <td width="50%"><img src="docs/telas/destaque-1-3.webp" alt="Grade Destaque 1+3 com 1 conta no jogo e 3 em Eco" /><br /><sub><b>Destaque 1+3</b>: jogue manualmente em 1 conta enquanto as outras 3 farmam no Modo Eco.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/automacao-e-consultor.webp" alt="Aba Automação e Consultor de Economia" /><br /><sub><b>Automação &amp; Consultor</b>: rotinas, limites, presets e análise de mercado no mesmo lugar.</sub></td>
    <td width="50%"><img src="docs/telas/lives.webp" alt="Aba Lives com gestor inteligente de buffs Twitch e Kick" /><br /><sub><b>Lives</b>: gestor de bônus (XP, Captura e Shiny) sincronizado entre Twitch e Kick.</sub></td>
  </tr>
</table>

<details>
<summary>Ver mais capturas (Grade Eco, Ficha do Shiny e modo anterior)</summary>
<br />
<table>
  <tr>
    <td width="60%"><img src="docs/telas/grade-colunas-eco.webp" alt="Grade em colunas no Modo Eco" /><br /><sub><b>Colunas no Modo Eco</b>: 4 contas farmando sem abrir WebViews do jogo.</sub></td>
    <td width="40%"><img src="docs/telas/ficha-shiny.webp" alt="Ficha detalhada de Shiny" /><br /><sub><b>Ficha do Shiny</b>: IVs, qualidade, potência, nota e cotação.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/telas/grade-2x2-jogo.webp" alt="Grade 2x2 com 4 jogos abertos" /><br /><sub><b>Grade 2x2</b>: disposição clássica dos 4 slots lado a lado.</sub></td>
  </tr>
</table>
</details>

---

## Instalação e execução

### Opção 1: Windows pronto para usar (sem precisar instalar Node.js)

1. Baixe **`Nexo-PokeBot-v1.0.32.zip`** na página de [Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest).
2. **Extraia todo o ZIP** para uma pasta local (ex.: `C:\Nexo-PokeBot`). Não execute o `.exe` direto de dentro do ZIP.
3. Abra **`Nexo PokeBot.exe`**.
4. Clique em **Abrir no Embutido** (ou vá em **Conexões**) para conectar suas contas, ou use o migrador em 1 clique abaixo.

### Migrar ou recuperar contas em 1 clique

Execute **`Recuperar Sessoes Nexo PokeBot.bat`** (na raiz do app):
- Importa sessões (**PokeIdle + Twitch + Kick**) de **[PokeIdleMulti](https://github.com/artbruno35/PokeIdleMulti)**, **IdleDeck** e **PokeGrid** com descriptografia DPAPI local do Windows.
- Recupera pastas antigas do PokeBot ou sessões da Lixeira do Windows (`$Recycle.Bin`) sem depender de Node.js externo.

### Celular Android (Termux + QR Code na rede Wi-Fi)

Quer acompanhar ou rodar as 4 contas no celular usando a internet de casa? Acesse **Celular** na barra superior do Hub e escaneie o QR Code no Termux. Veja o guia completo em [docs/CELULAR-ANDROID.md](docs/CELULAR-ANDROID.md).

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
| [`tests/`](tests/) | **511 testes automatizados** (`node --test` + `jsdom`) cobrindo protocolo, lives, Torre Eterna, Sniper, Treinador, i18n completo, updates assinados e HUD. |
| [`assets/`](assets/) e [`docs/`](docs/) | Vetor e ícones originais, banner GitHub SVG, capturas de tela e guias. |

### Desenvolvimento e empacotamento

```powershell
npm.cmd ci                   # instala dependências exatas do package-lock.json
npm.cmd run check            # ESLint + build + 511 testes automatizados
npm.cmd run brand:runtime    # aplica ícone e metadados PE no runtime Electron
npm.cmd run build:exe        # compila Nexo PokeBot.exe
npm.cmd run package:friend   # gera release/Nexo-PokeBot-v1.0.32.zip limpo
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
      <h3>🎮 In-Game &amp; Comunidade</h3>
      <ul>
        <li>Envie gold para <b><code>"gake"</code></b> dentro do PokeIdle 😄</li>
        <li>Deixe uma ⭐ <b>Star</b> aqui no repositório!</li>
        <li>Abra uma Issue com bugs ou sugestões de melhoria.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Autor & Licença

Desenvolvido por **Felipe** (`"gake"` no PokeIdle) · [LinkedIn](https://www.linkedin.com/in/felipeelesbao/) · [GitHub](https://github.com/felipegakkeku/nexo-pokebot)

Distribuído sob a licença **GNU AGPL-3.0** (`AGPL-3.0-only`). Cópias, forks, apps ou serviços web que reutilizem código ou módulos deste projeto devem preservar créditos e abrir o código-fonte correspondente sob a mesma licença. Consulte [LICENSE](LICENSE) e [NOTICE](NOTICE).
