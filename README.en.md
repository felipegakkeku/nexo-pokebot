<p align="center">
  <img src="assets/github-banner.webp" alt="Nexo PokeBot - Multi-Account Hub & Eco Headless Engine for PokeIdle" width="100%" />
</p>

<p align="center">
  <a href="README.md">🇧🇷 Português (BR)</a> &nbsp;|&nbsp; <strong>🇺🇸 English</strong>
</p>

<p align="center">
  <a href="https://discord.gg/YQTKwbn5QY"><img src="assets/botao-discord-en.webp" alt="Join the Nexo Discord" width="35%" /></a>
  &nbsp;
  <a href="#support-the-project"><img src="assets/botao-apoiar-en.webp" alt="Support the project" width="35%" /></a>
</p>

<p align="center">
  <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest"><img src="https://img.shields.io/github/v/release/felipegakkeku/nexo-pokebot?label=Release&color=0ea5e9&style=for-the-badge&logo=github" alt="Latest Release" /></a>
  <a href="README.md"><img src="https://img.shields.io/badge/Language-PT--BR%20%7C%20English-42e8d1?style=for-the-badge" alt="PT-BR & English" /></a>
  <a href="https://github.com/felipegakkeku/nexo-pokebot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/felipegakkeku/nexo-pokebot/ci.yml?branch=main&label=Tests&style=for-the-badge&logo=githubactions&logoColor=white" alt="Automated tests status" /></a>
  <img src="https://img.shields.io/badge/Ultra--Eco-~60%20MB%20RAM-10b981?style=for-the-badge" alt="Ultra-Eco Mode 60 MB RAM" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%2B%20Android%20%2B%20iOS-181919?style=for-the-badge&logo=windows&logoColor=white" alt="Windows, Android and iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-64748b?style=for-the-badge" alt="AGPL-3.0 License" /></a>
</p>

<p align="center">
  <em>Built by a dedicated <a href="https://pokeidle.io/app">PokeIdle</a> player, focused on performance, multi-account organization and strict respect for server limits.</em>
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#key-features">Features</a> ·
  <a href="#pokeidle-terms">PokeIdle Rules</a> ·
  <a href="#performance--ram-footprint">Performance</a> ·
  <a href="#installation--usage">Installation</a> ·
  <a href="#mobile-android--ios">Mobile (Android &amp; iOS)</a> ·
  <a href="#guided-onboarding-7-step-wizard">Onboarding</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="https://discord.gg/YQTKwbn5QY">Discord</a> ·
  <a href="#support-the-project">Support</a>
</p>

---

## Screenshots

<p align="center">
  <img src="docs/video-telas/01-grade-colunas-floresta-4-contas.webp" alt="Nexo PokeBot Columns Grid (Forest Theme) showing 4 live accounts, 9-slice RPG frames, live catch toast, sparklines, buffs and minimalist PvP" width="100%" />
  <br />
  <sub><b>Columns Grid (Forest Theme, 4 live accounts)</b>: 9-slice RPG frames, HD unified header panorama, real-time XP/h, profit/h, kills and catch sparklines, live stream buffs, minimalist PvP queue and live catch toasts.</sub>
</p>

<p align="center">
  <img src="docs/video-telas/06-painel-e-jogo-cristal.webp" alt="Nexo PokeBot Panel + Game view (Crystal Theme) with active Pokemon, telemetry, live stream buffs, Pokedex, Top Catch and embedded game side by side" width="100%" />
  <br />
  <sub><b>Panel + Game (Crystal Theme)</b>: active Pokémon, performance and efficiency metrics, session drops, Kick &amp; Twitch live buffs (XP, Catch &amp; Shiny), Pokédex &amp; Top Catch, Bag and embedded game side by side.</sub>
</p>

<p align="center">
  <img src="docs/video-telas/04-grade-2x2-eclipse.webp" alt="Nexo PokeBot 2x2 Grid (Eclipse Theme) showing 4 live game windows, catch toast and compact sparklines" width="100%" />
  <br />
  <sub><b>2x2 Grid (Eclipse Theme)</b>: 4 live game windows in a 2x2 grid with compact telemetry, real-time sparklines and catch notifications.</sub>
</p>

> [!NOTE]
> ### Open Source Transparency &amp; Security (AGPL-3.0)
>
> - **100% Open Source ([AGPL-3.0 License](LICENSE) · [NOTICE](NOTICE))**: all source code for the Electron Hub, headless WebSocket engine and Windows packager is publicly available here, and [GitHub Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) are built transparently via GitHub Actions with **Ed25519** signature verification. Any derivative fork, desktop app or web service must preserve attribution and release its corresponding source code under AGPL-3.0.
> - **Local-only credentials**: sessions, cookies and preferences stay strictly on your machine inside `.pokebot-*` files in `%LOCALAPPDATA%\Nexo PokeBot` (gitignored and excluded from builds), with zero external tracking or third-party servers.
> - **Easy to audit**: inspect every file directly or run straight from source via Node.js (`npm ci` and `npm run hub`).

---

## Key Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🖥️ Multi-Account &amp; 32-Bit Pixel UI</h3>
      <ul>
        <li><b>4 isolated accounts in 1 window</b> (<code>persist:conta1..4</code>) without spawning heavy separate browser instances, synced with <b>PokeIdle v1.537.3</b>.</li>
        <li><b>4 layout modes with horizontal zero-scroll KPIs</b>: <i>Panel + Game</i>, <i>Grid</i> (Columns, 2x2, Rows, Focus 1+3), <i>Account Panel</i> and <i>Cards</i>, unified under the 32-bit pixel aesthetic.</li>
        <li><b>Deep customization</b>: <b>11 HD dark themes + 5 extra HD wallpapers</b> with 9-slice RPG frames, unified header panoramas, minimalist PvP rank emblems with queue indicator dot, per-account or unified accent colors, <b>Font Scale &amp; UI Density</b>, <b>Topbar auto-hide</b>, always-on-top Mini-HUD, and <b>Windows auto-start / start minimized to tray</b>.</li>
        <li><b>Live language switcher (English / PT-BR)</b> across Hub, Mini-HUD, pop-outs, tooltips and alerts.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Eco Engine &amp; up to 96 Simultaneous Streams</h3>
      <ul>
        <li><b>~283 MB RAM in Hub Eco Mode</b> or <b>~60 MB RAM in Ultra-Eco Mode</b> (single Node process, 0% GPU/Chromium).</li>
        <li><b>Direct WebSocket farm</b> for fallen Pokémon catching, smart restocking, daily pass, Prey and Center healing.</li>
        <li><b>Up to 96 Twitch &amp; Kick streams with no video decoding</b> (12 + 12 per account): lightweight protocol with smart buff balancing (XP, Catch &amp; Shiny) and watch-streak support.</li>
        <li><b>Resilient recovery</b>: auto-reloads stalled webviews and handles session error <code>4001</code> safely.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 Farm Intelligence, Trainer &amp; PvP</h3>
      <ul>
        <li><b>Native <code>/hunt for PokeIdle</code> integration</b> ranking hunts by XP/h, gold/h, shiny/h or Optimized both embedded and via Eco worker thread.</li>
        <li><b>Collection goals &amp; Trainer automation</b>: Complete Pokédex, weekly Top Catch, Bestiary tiers, PvP Team building, <b>Trainer team rotation from Collection + Auto-evolve</b>, and <b>Collection catch alerts</b>.</li>
        <li><b>Event automation &amp; PvP Level Simulator</b>: Eternal Tower, Raid, Showdown, daily Bosses, smart Safari, Mystic Arena, Gyms, ranked PvP queue monitor and <b>PvP level/power simulator</b> (PvE, PvP, Gym and Guild War).</li>
        <li><b>Economy Advisor &amp; Sniper</b>: 7-day market averages, final-evolution valuation, gold/gem reserves and listing renewals.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📱 Mobile (Android &amp; iOS), Onboarding &amp; Migration</h3>
      <ul>
        <li><b>Official Android App (<code>nexo-pokebot-mobile.apk</code>)</b>: available in the <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest">latest Release</a> with official app icon, guided QR Code pairing, remote control, <b>6 themes</b>, category sub-tabs and <b>4G/5G push notifications</b> away from home.</li>
        <li><b>iPhone / iPad (iOS)</b>: install as a Safari PWA (<b>Share &gt; Add to Home Screen</b>) + get 4G/5G alerts away from home via the free <b>ntfy</b> app from the App Store (on iOS, farming stays running on your PC with remote control).</li>
        <li><b>Guided Onboarding (7-step wizard)</b>: beginner-friendly setup for language/theme, account connection, farm preset, gold/Pokéball reserves &amp; <code>/hunt</code>, live stream buffs, alerts/Windows startup and Eco Mode.</li>
        <li><b>1-click session importer</b> (<code>Recuperar Sessoes Nexo PokeBot.bat</code>) for PokeIdleMulti, IdleDeck and PokeGrid, plus signed GitHub auto-updates.</li>
      </ul>
    </td>
  </tr>
</table>

---

## PokeIdle Terms

> [!WARNING]
> **Nexo PokeBot uses the same path as someone playing on the game screen.** It connects to the same PokeIdle server and sends the same commands the game's buttons send, checking the screen's locks and delays first. If you prefer, you can use only the automations available in the game itself.
>
> **What the Terms say:** Section 5 of the [PokeIdle Terms](https://pokeidle.io/terms), in the 28 December 2026 text, allows tools that only read data, metrics and analysis, and hubs for accessing the game. For playing, it only allows the game's own automations: no external program may send commands in the person's place, and PvP, Market, Tower, gyms, bosses and Top Catch are mentioned. Read the Terms and choose how you want to use Nexo: the account and the risk are yours.

**To use only the game's automations:** turn on "Use the game's own automations (VIP required)", under Automation, for each account. With it on, PokeIdle itself does the work, with the game open, and Nexo shows the data. The only command Nexo sends for that account is turning one of the game's automations on or off, and only when you click its button. To avoid even that, change the automations on the game screen. It is off by default.

With Nexo's own automations on, version 1.0.63 limits every command to what the game screen allows:

| Limit | How Nexo PokeBot does it |
| --- | --- |
| **Up to 4 accounts per person &amp; network** | Hard-capped at 4 accounts (`conta1..4`). There is no option to exceed it. |
| **Same locks as the screen** | Every command is checked before it is sent: delays between Pokémon, team and hunt changes, combat, level, VIP and fainted Pokémon. What the game's button would refuse is not sent. |
| **No Market bursts** | The Sniper runs one search every 5 s and one purchase per search, after 2 s. It does not return at the exact moment a listing is released. Cancelling and renewing go one at a time. |
| **PvP and Tower** | The PvP queue requires the minimum level and a team. The Tower bonus is only picked after 3 s. |
| **One automation, one owner** | If the game's own automation is on and active, Nexo does not do the same job on top of it. Whatever you turn off in the game's healing, Nexo leaves off. The "Who runs each one" list shows who handles each part. |
| **Codes and verification** | If the game asks for a code or a human check, you answer it. Nexo does not bypass it. |
| **No exploits** | Never alters memory or results. XP, gold, captures, shinies and drops are decided by the server. |

> [!IMPORTANT]
> **Two rules depend on you:**
> - **No VPNs, VPS or proxies**: PokeIdle Terms forbid them. Always run on your home PC or mobile device using your residential connection.
> - **4 accounts maximum total** across all devices on your network.

---

## Performance &amp; RAM Footprint

Standard multi-account tools keep multiple Chromium/WebView2 tabs and live video streams rendering simultaneously, pushing memory usage past **2 GB+ RAM**. **Nexo PokeBot** moves idle farming and stream tracking to lightweight direct protocols and loads visual game windows only when needed:

| Setup | Average RAM | Savings vs. Typical Apps | CPU / GPU Load | How It Works |
| --- | --- | --- | --- | --- |
| **Typical WebView2 / Browser Tabs** | **~2 GB+ RAM** | Baseline | High (DOM + video decoding) | 4 game windows + dozens of open stream tabs |
| **Nexo PokeBot Hub in Eco Mode (4 accounts + 96 streams)** | **~283 MB RAM** | **~7x less RAM** | **0.7% CPU** (0% GPU in Eco) | Electron Hub + WebSocket engine + 96 channels (12 Kick + 12 Twitch per account), no video |
| **Nexo PokeBot Ultra-Eco (1 Process)** | **~60 MB RAM total** | **~33x less RAM** | Minimal (0% GPU) | Single Node process running all 4 accounts &amp; streams |

<p align="center">
  <img src="docs/telas/consumo-96-lives.png" alt="Windows Task Manager showing Nexo PokeBot running 4 accounts and 96 streams at 0.7% CPU and 282.6 MB RAM" />
  <br />
  <sub><b>Real Windows measurement:</b> 4 active accounts + 96 simultaneous streams (12 Kick and 12 Twitch per account) using <b>0.7% CPU</b>, <b>282.6 MB RAM</b> and <b>0.1 Mbps</b> network.</sub>
</p>

```mermaid
flowchart LR
  Hub["Nexo PokeBot Hub (~283 MB RAM in Eco Mode)"] --> WS["4 Accounts via Native WebSocket (Catch, Restock, Pass, Prey, Center)"]
  Hub --> Streams["Lightweight Stream Engine (up to 96 Twitch &amp; Kick channels, no video)"]
  Hub --> Webview["Embedded Game + /hunt (on demand, closes in Eco Mode)"]
  Eco["Ultra-Eco Mode 1 Process (~60 MB RAM)"] --> WS
  Eco --> Streams
```

---

## More Views &amp; Themes

<table>
  <tr>
    <td width="50%"><img src="docs/video-telas/02-resumo-das-contas-floresta.webp" alt="Account Summary Cards in Forest Theme" /><br /><sub><b>Account Summary Cards (Forest Theme)</b>: executive view of all 4 accounts with XP/h, profit/h, catches per kill and recent events.</sub></td>
    <td width="50%"><img src="docs/video-telas/03-resumo-das-contas-eclipse.webp" alt="Account Summary Cards in Eclipse Theme" /><br /><sub><b>Account Summary Cards (Eclipse Theme)</b>: copper/eclipse palette with header panorama, live stream buffs and real-time log.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/video-telas/05-resumo-das-contas-cristal.webp" alt="Account Summary Cards in Crystal Theme" /><br /><sub><b>Account Summary Cards (Crystal Theme)</b>: purple crystal styling with session KPIs, PvP rank and compact per-account controls.</sub></td>
    <td width="50%"><img src="docs/telas/automacao-e-consultor.webp" alt="Account Panel in Copper Theme with full Automation modules" /><br /><sub><b>Account Panel (Copper Theme)</b>: Overview and all automation modules side by side (Catch &amp; Heal, Restock, Team &amp; PvP, Routines, Lives, Prey &amp; Trainer).</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/painel-e-jogo.webp" alt="Panel + Game in Abyssal Theme" /><br /><sub><b>Panel + Game (Abyssal Theme)</b>: Live Streams buff manager and full telemetry beside the embedded client.</sub></td>
    <td width="50%"><img src="docs/telas/consultor-economia.webp" alt="Economy Advisor with 50,000 real market sales" /><br /><sub><b>Economy Advisor</b>: 50,000 real market sales, quick/fair/max valuation and 7-day item averages.</sub></td>
  </tr>
</table>

<details>
<summary>See more screenshots (Buff Manager, Channels, Market Sniper, Alerts, Hunt Objectives &amp; Eco Mode)</summary>
<br />
<table>
  <tr>
    <td width="50%"><img src="docs/telas/lives.webp" alt="Smart Buff Manager for Twitch and Kick" /><br /><sub><b>Smart Buff Manager</b>: synchronized Kick &amp; Twitch targets (XP, Catch &amp; Shiny).</sub></td>
    <td width="50%"><img src="docs/telas/lives-canais.webp" alt="Official Kick and Twitch channels" /><br /><sub><b>Channels &amp; Chat</b>: live points tracking and per-channel buff overrides.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/sniper-mercado.webp" alt="Market Sniper for Gold and Gems" /><br /><sub><b>Market Sniper</b>: automated Gold &amp; Gem rules for items and Pokémon with live floor prices.</sub></td>
    <td width="50%"><img src="docs/telas/alertas.webp" alt="Custom alerts and sounds" /><br /><sub><b>Alerts &amp; Sounds</b>: per-category volume, custom audio, Hub/Windows/Bell routing and friend Shiny tracker.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/telas/hunt-objetivo.webp" alt="Hunt and collection objectives" /><br /><sub><b>Hunt &amp; Objectives</b>: Normal, Pokédex, Top Catch, Bestiary, PvP Team and auto <code>/hunt</code> rotation.</sub></td>
  </tr>
</table>
</details>

---

## Installation &amp; Usage

### Option 1: Prebuilt Windows Package (no Node.js required)

1. Download the **latest release `.zip`** (`Nexo-PokeBot-v*.zip`) from [GitHub Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest).
2. **Extract the entire ZIP** into a local folder (e.g. `C:\Nexo-PokeBot`). Do not launch the `.exe` directly inside the archive.
3. Launch **`Nexo PokeBot.exe`**. If Windows shows "Windows protected your PC", check that the ZIP came from this Releases page, then click **More info** and **Run anyway**: the warning appears because the `.exe` has no paid signature.
4. Open the top-right **More (`⋯`)** menu or **Settings** to switch the interface to **English** right away!
5. Click **Open Embedded** (or use **Connections**) to sign into Accounts 1 to 4, or run **`Recuperar Sessoes Nexo PokeBot.bat`** to import existing sessions from PokeIdleMulti, IdleDeck or PokeGrid.

### Guided Onboarding (7-Step Wizard)

On first launch (or from the help menu), a 7-step setup wizard configures everything for newcomers:

1. **Language & Theme**: pick English or PT-BR and choose your preferred Hub visual theme.
2. **PokeIdle Account**: sign into Account 1 in the embedded client or import existing sessions (expandable up to 4 accounts).
3. **Farm Preset**: apply a 1-click preset (*First Steps*, *Gold Farm*, *Shiny Hunt*, *Top Catch* or *Overnight AFK*).
4. **Gold Reserve, Balls & `/hunt`**: set your minimum gold reserve, Pokéball economy mode, fallen/Shiny auto-catch and `/hunt` rotation mode.
5. **Free Stream Buffs**: connect Twitch and Kick (or paste session tokens) to earn passive XP, Catch & Shiny bonuses.
6. **Alerts & Windows Startup**: configure Hub sound/toast notifications and optional Windows auto-start.
7. **Visual Mode, Eco Mode & Mobile**: pick *Panel + Game* or *Eco Mode (Headless)*, copy settings to Accounts 2 to 4 or launch mobile pairing.

### Mobile (Android & iOS)

Monitor and control your accounts from your phone with guided QR Code pairing in the Hub's **Mobile** tab:

- **Android (Official App `nexo-pokebot-mobile.apk`)**:
  - Download **`nexo-pokebot-mobile.apk`** from the [latest Release](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) or scan the QR Code in the Hub (PC and phone on the same Wi-Fi) to install with the official app icon and complete guided pairing. From 1.0.71 on, the app updates itself; anyone on an earlier version needs to uninstall and install it once more.
  - **Google Play Protect notice**: because this is an independent app outside the Play Store, Android may warn on first install. Simply tap **More details > Install anyway** (and allow **Unknown sources** if prompted).
  - Features **remote control**, **6 themes**, **category sub-tabs** and **4G/5G push notifications** away from home.
- **iPhone / iPad (iOS)**:
  - Scan the same QR Code in **Safari** and tap **Share > Add to Home Screen** to install the PWA.
  - Enable **4G/5G alerts away from home** using the free **ntfy** app from the App Store.
  - On iOS, farming stays running on your PC while you get full remote control and real-time 4G/5G notifications.

#### Farming on the phone only, with the PC off (Android)

The PC is only needed **the first time**, to sign in to your accounts and move them to the phone. After that it can stay off. Requires 64-bit Android 8 or newer. On iPhone, farming stays on the PC. The phone app is in Portuguese, so button names are shown as they appear on screen.

**On the PC, just once**

1. Open Nexo PokeBot and sign in to your accounts. Connect each account's **Twitch** and **Kick** too: they move to the phone along with it.
2. Click **Mobile** at the top of Nexo, then **Turn on phone access**. A QR Code appears.

**On the phone, on the same Wi-Fi as the PC**

3. Point the camera at the QR Code. On the page that opens, tap **Passo 1: Baixar o app** (download) and install it. If Android warns you, tap **More details > Install anyway**.
4. Go back to the page and tap **Passo 2: Conectar o app** (connect). Accept the notification and battery permissions: without them Android may close Nexo.
5. In the app, the notice **Você está no modo controle remoto** (remote control mode) means the PC is still the one farming. Tap **Sincronizar contas** (sync accounts).
6. Check the account list. If a stream is missing, tap **Vincular Twitch** or **Vincular Kick**: the sign-in opens on the PC screen.
7. Tap **Sincronizar e farmar neste celular** (sync and farm on this phone). The accounts stop on the PC and carry on on the phone.
8. Close Nexo on the PC. Done: you can turn the PC off and leave home, on Wi-Fi or 4G/5G.

**Good to know**

- **Restarted the phone?** Open the app and tap **Farmar neste celular** or **Religar o farm neste celular**.
- **To go back to the PC:** on your home Wi-Fi, open Nexo on the PC and, in the app, go to **Celular > Devolver o farm ao PC**. Do it right away, because Nexo on the PC starts the accounts by itself when it opens.
- **Never keep the same account on both at once:** the game drops one of the connections.
- **Accounts using the game's own automations** still need the PC.
- **Only want remote control?** Then keep the PC on, with away-from-home access enabled on the same QR Code screen.

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/telas/app-mobile-controle-remoto.jpg" alt="Nexo PokeBot Android App in PC Remote Control mode showing 4 accounts and session performance" width="320" /><br /><sub><b>Mobile App (PC Remote Control)</b>: switch between 4 accounts, themes, <b>Take over on mobile</b> button, incubator and live session performance.</sub></td>
    <td width="50%" align="center"><img src="docs/telas/app-mobile-pokemon-hunt.jpg" alt="Nexo PokeBot Android App showing active Pokemon, native /hunt ranking and farm intelligence" width="320" /><br /><sub><b>Active Pokémon &amp; Hunt</b>: live HP/XP, native <code>/hunt</code> ranking, hunt and ideal Outland selector, seasonal alerts and farm intelligence.</sub></td>
  </tr>
</table>

### Option 2: Run from Source

Requirement: **Node.js 24 LTS** on Windows.

```powershell
npm.cmd ci          # install exact dependencies
npm.cmd run hub     # launch full Electron Hub
npm.cmd run eco     # launch Ultra-Eco 1-process daemon (~60 MB RAM)
npm.cmd run check   # run ESLint + build + automated tests
npm.cmd run testar-abertura   # open isolated copies of the app and check that they reach the Hub
```

---

## Architecture

| Path | Role |
| --- | --- |
| [`src/electron/`](src/electron/) | Electron desktop UI (`main.mjs`, `renderer.html`, `renderer.js`, `hub-ui.js`, `i18n.js`, `minihud.js`) with 4 isolated sessions, live PT-BR/EN switcher, Mini-HUD and `/hunt`. |
| [`src/headless/`](src/headless/) | WebSocket farm engine (`protocol-engine.mjs`), HTTP/API server (`gui-server.mjs`), multi-account daemon (`multi-daemon.mjs`), LAN mobile server (`mobile-daemon.mjs`) and `/hunt` worker. |
| [`src/modules/`](src/modules/) | Shared automation logic (`capture.js`, `restock.js`, `live-rewards.js`, `prey.js`, `boss-loot.js`, `trainer.js`, `sniper.js`, `advisor.js`, `tower.js`, etc.). |
| [`src/desktop/`](src/desktop/) | Windows C# launcher (`PokeBotApp.cs`), PE icon branding (`brand-runtime.mjs`), Ed25519 release verification and clean ZIP packager. |
| [`tests/`](tests/) | **800+ automated tests** (`node --test` + `jsdom`) covering protocol, streams, Tower, Sniper, Trainer, full i18n coverage, signed updates and HUD. |

---

## Community &amp; Ecosystem Credits

Built for the **[PokeIdle (`pokeidle.io`)](https://pokeidle.io/app)** community, inspired by and compatible with open ecosystem tools:

- **[PokeGrid (`soufoka/PokeGrid`)](https://github.com/soufoka/PokeGrid)** &amp; **[PokeGrid-source](https://github.com/soufoka/PokeGrid-source)**
- **[pokeidleDeck (`darlanhms/pokeidleDeck`)](https://github.com/darlanhms/pokeidleDeck)**
- **[PokeIdleMulti (`artbruno35/PokeIdleMulti`)](https://github.com/artbruno35/PokeIdleMulti)**
- **[PokéIdle Hub &amp; `/hunt for PokeIdle`](https://pokeidleguide.io/#hunt)**

---

## Support the Project

Nexo PokeBot is 100% free, ad-free and open source (AGPL-3.0). If it saves your RAM and levels up your daily farm, consider supporting ongoing development:

<sub>Nexo is free. When they connect, eligible PokeIdle accounts support the project with our referral code.</sub>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🌎 International / Card Support</h3>
      <p>Support from any country via card or Mercado Pago:</p>
      <p><a href="https://link.mercadopago.com.br/felipeelesbao"><img src="https://img.shields.io/badge/Support%20via-Mercado%20Pago-009ee3?style=for-the-badge&logo=mercadopago&logoColor=white" alt="Support via Mercado Pago" /></a></p>
      <p><b>Direct link:</b> <a href="https://link.mercadopago.com.br/felipeelesbao"><code>link.mercadopago.com.br/felipeelesbao</code></a></p>
      <hr />
      <h3>🪙 Binance Pay</h3>
      <img src="docs/binance-qr.png" alt="Binance Pay QR Code to support Nexo PokeBot" width="150" />
      <br />
      <sub>Scan it with the <b>Binance app</b>. Before sending, check the name on screen: <b>User-11559587</b>.</sub>
      <hr />
      <h3>🎮 In-Game &amp; GitHub</h3>
      <ul>
        <li>Send Gold/Orbs to <b><code>"gake"</code></b> in PokeIdle 😄</li>
        <li>Drop a ⭐ <b>Star</b> on this repository!</li>
        <li>Open an Issue with feedback, bugs or ideas.</li>
      </ul>
    </td>
    <td width="50%" valign="top" align="center">
      <h3>🇧🇷 Brazil (Pix)</h3>
      <img src="docs/pix-qr.png" alt="QR Code Pix" width="165" />
      <br /><br />
      <b>Pix Random Key</b>
      <pre>0a2a3538-4d9e-4eeb-836e-5ee6136ab7ff</pre>
    </td>
  </tr>
</table>

---

## Contributing

Bug reports, ideas and code are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). Security issues follow [SECURITY.md](SECURITY.md).

---

## Author, credits &amp; license

Created by **Felipe** (`"gake"` in PokeIdle) · [LinkedIn](https://www.linkedin.com/in/felipeelesbao/) · [GitHub](https://github.com/felipegakkeku/nexo-pokebot)
Contributions: [Sprayscelo](https://github.com/Sprayscelo) (Jornada PokeNex panel and alerts).

Released under the **GNU AGPL-3.0 License** (`AGPL-3.0-only`). You are free to use, study, modify and redistribute it under these conditions:

| If you redistribute or derive | Condition |
| --- | --- |
| **Credits** | Keep `Based on Nexo PokeBot by Felipe (gake)` with a link to this repository, in the source and in the program. |
| **Open source** | Publish the complete source code under AGPL-3.0, including for websites, APIs and hosted services. |
| **Your own name and icon** | "Nexo PokeBot" and its logo identify the original project only. |
| **Clear origin** | State that it was modified and do not present it as an official release. |

Full terms: [LICENSE](LICENSE) and [NOTICE](NOTICE). Found a copy without credits or with closed source? [Open an issue](https://github.com/felipegakkeku/nexo-pokebot/issues/new/choose) with the link.
