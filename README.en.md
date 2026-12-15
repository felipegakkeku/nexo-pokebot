<p align="center">
  <img src="assets/github-banner.webp" alt="Nexo PokeBot - Multi-Account Hub & Eco Headless Engine for PokeIdle" width="100%" />
</p>

<p align="center">
  <a href="README.md">🇧🇷 Português (BR)</a> &nbsp;|&nbsp; <strong>🇺🇸 English</strong>
</p>

<p align="center">
  <a href="https://github.com/felipegakkeku/nexo-pokebot/releases/latest"><img src="https://img.shields.io/badge/Release-v1.0.32-0ea5e9?style=for-the-badge&logo=github" alt="Release v1.0.32" /></a>
  <a href="README.md"><img src="https://img.shields.io/badge/Language-PT--BR%20%7C%20English-42e8d1?style=for-the-badge" alt="PT-BR & English" /></a>
  <img src="https://img.shields.io/badge/Tests-650%20Passing-22c55e?style=for-the-badge&logo=node.js&logoColor=white" alt="650 automated tests" />
  <img src="https://img.shields.io/badge/Ultra--Eco-~60%20MB%20RAM-10b981?style=for-the-badge" alt="Ultra-Eco Mode 60 MB RAM" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%2B%20Android-181919?style=for-the-badge&logo=windows&logoColor=white" alt="Windows and Android" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-64748b?style=for-the-badge" alt="AGPL-3.0 License" /></a>
  <a href="#support-the-project"><img src="https://img.shields.io/badge/Support-Card%20%7C%20Pix-ffb86b?style=for-the-badge&logo=mercadopago&logoColor=111" alt="Support the project" /></a>
</p>

<p align="center">
  <em>Built by a dedicated <a href="https://pokeidle.io/app">PokeIdle</a> player, focused on performance, multi-account organization and strict respect for server limits.</em>
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#key-features">Features</a> ·
  <a href="#pokeidle-terms-compliance">PokeIdle Rules</a> ·
  <a href="#performance--ram-footprint">Performance</a> ·
  <a href="#installation--usage">Installation</a> ·
  <a href="docs/CELULAR-ANDROID.md">Android Sync</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#support-the-project">Support</a>
</p>

---

## Screenshots

<p align="center">
  <img src="docs/telas/grade-colunas-jogo.webp" alt="Nexo PokeBot v1.0.32 Columns Grid (Indigo Theme) showing 4 live accounts, 9-slice RPG frames, live catch toast, sparklines, buffs and minimalist PvP" width="100%" />
  <br />
  <sub><b>Columns Grid (Indigo Theme, 4 live accounts)</b>: 9-slice RPG frames, HD unified header panorama, real-time XP/h, profit/h, kills and catch sparklines, live stream buffs, minimalist PvP (rank emblem + queue dot) and live catch toasts.</sub>
</p>

<p align="center">
  <img src="docs/telas/paineis.webp" alt="Nexo PokeBot Account Cards view (Abyssal Theme) with PvP and live buffs beside the active Pokemon, sparklines and recent events" width="100%" />
  <br />
  <sub><b>Account Summary Cards (Abyssal Theme)</b>: executive overview of all 4 accounts with PvP and live buffs beside the active Pokémon, 3 sparklines per account, recent events and floating alerts.</sub>
</p>

<p align="center">
  <img src="docs/telas/automacao-e-consultor.webp" alt="Nexo PokeBot Account Panel (Copper Theme) with full Overview and Automation cards" width="100%" />
  <br />
  <sub><b>Account Panel (Copper Theme)</b>: Overview and all automation modules side by side (Catch &amp; Heal, Restock &amp; Reserves, Team &amp; PvP, Daily Routines, Auto-Events, Lives, Region Prey and XP Trainer).</sub>
</p>

> [!NOTE]
> ### Open Source Transparency &amp; Security (AGPL-3.0)
>
> - **100% Open Source ([AGPL-3.0 License](LICENSE) · [NOTICE](NOTICE))**: all source code for the Electron Hub, headless WebSocket engine and Windows packager is publicly available here, and [GitHub Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest) are built transparently via GitHub Actions with **Ed25519** signature verification. Any derivative fork, desktop app or web service must preserve attribution and release its corresponding source code under AGPL-3.0.
> - **Local-only credentials**: sessions, cookies and preferences stay strictly on your machine inside `.pokebot-*` files (gitignored and excluded from builds), with zero external tracking or third-party servers.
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
      <h3>⚡ Eco Engine &amp; ~40 Simultaneous Streams</h3>
      <ul>
        <li><b>~400 MB RAM in Hub</b> or <b>~60 MB RAM in Ultra-Eco Mode</b> (single Node process, 0% GPU/Chromium).</li>
        <li><b>Direct WebSocket farm</b> for fallen Pokémon catching, smart restocking, daily pass, Prey and Center healing.</li>
        <li><b>~40 Twitch &amp; Kick streams with no video decoding</b>: lightweight protocol with smart buff balancing (XP, Catch &amp; Shiny) and watch-streak support.</li>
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
      <h3>📱 Android Companion &amp; Easy Migration</h3>
      <ul>
        <li><b><a href="docs/CELULAR-ANDROID.md">Android QR Code Sync</a></b>: run all 4 accounts in Termux over your home Wi-Fi with 6-digit PIN pairing or offline JSON export.</li>
        <li><b>1-click session importer</b> (<code>Recuperar Sessoes Nexo PokeBot.bat</code>) supporting PokeIdleMulti, IdleDeck and PokeGrid.</li>
        <li><b>Signed auto-updates</b> via GitHub Releases preserving all 4 accounts, sessions and preferences.</li>
        <li><b>IdleHub Vote &amp; Earn tracker</b> notifying when daily votes unlock across accounts.</li>
      </ul>
    </td>
  </tr>
</table>

---

## PokeIdle Terms Compliance

[PokeIdle's Terms of Service](https://pokeidle.io/terms) (Section 5, "Automation") **permit game and Market automation** as long as tools follow the same rules as manual players: no exploiting bugs, no bypassing game limits and no overloading servers. **Nexo PokeBot** is built around these principles:

| Terms Rule | How Nexo PokeBot Complies |
| --- | --- |
| **Up to 4 accounts per person &amp; network** | Hard-capped at 4 accounts (`conta1..4`). There is no option or mode to exceed this limit. |
| **Respect Market holds &amp; limits** | Market Sniper and Advisor strictly follow in-game trade holds, gold/gem reserves and hourly listing limits. |
| **No exploits or game tampering** | Uses the same WebSocket protocol as the official web app. Never reads/edits process memory or alters server RNG. |
| **No server flooding** | Respects combat timers, Pokémon Center cooldowns, `/hunt` switch delays and Twitch/Kick `Retry-After` rate limits. |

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
| **Nexo PokeBot Hub (4 accounts + 96 streams)** | **~283 MB RAM** | **~7x less RAM** | **0.7% CPU** (0% GPU in Eco) | Electron Hub + WebSocket engine + 96 channels (12 Kick + 12 Twitch per account), no video |
| **Nexo PokeBot Ultra-Eco (1 Process)** | **~60 MB RAM total** | **~33x less RAM** | Minimal (0% GPU) | Single Node process running all 4 accounts &amp; streams |

<p align="center">
  <img src="docs/telas/consumo-96-lives.png" alt="Windows Task Manager showing Nexo PokeBot running 4 accounts and 96 streams at 0.7% CPU and 282.6 MB RAM" />
  <br />
  <sub><b>Real Windows measurement:</b> 4 active accounts + 96 simultaneous streams (12 Kick and 12 Twitch per account) using <b>0.7% CPU</b>, <b>282.6 MB RAM</b> and <b>0.1 Mbps</b> network.</sub>
</p>

```mermaid
flowchart LR
  Hub["Nexo PokeBot Hub (~400 MB RAM)"] --> WS["4 Accounts via Native WebSocket (Catch, Restock, Pass, Prey, Center)"]
  Hub --> Streams["Lightweight Stream Engine (~40 Twitch &amp; Kick channels, no video)"]
  Hub --> Webview["Embedded Game + /hunt (on demand, closes in Eco Mode)"]
  Eco["Ultra-Eco Mode 1 Process (~60 MB RAM)"] --> WS
  Eco --> Streams
```

---

## More Views &amp; Themes

<table>
  <tr>
    <td width="50%"><img src="docs/telas/grade-colunas-vulcao.webp" alt="Columns Grid in Volcano Theme" /><br /><sub><b>Columns Grid (Volcano Theme)</b>: HD volcanic panorama, ember RPG frames and live catch toast.</sub></td>
    <td width="50%"><img src="docs/telas/grade-colunas-floresta.webp" alt="Columns Grid in Forest Theme" /><br /><sub><b>Columns Grid (Forest Theme)</b>: 4 live accounts with emerald palette and ornate frames.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/telas/grade-2x2-jogo.webp" alt="2x2 Grid in Copper Theme" /><br /><sub><b>2x2 Grid (Copper Theme)</b>: 4 live game slots in 2x2 layout with compact telemetry.</sub></td>
    <td width="50%"><img src="docs/telas/grade-2x2-oled.webp" alt="2x2 Grid in OLED Theme" /><br /><sub><b>2x2 Grid (OLED Black Theme)</b>: pure dark contrast keeping focus on games and KPIs.</sub></td>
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
    <td width="50%"><img src="docs/telas/hunt-objetivo.webp" alt="Hunt and collection objectives" /><br /><sub><b>Hunt &amp; Objectives</b>: Normal, Pokédex, Top Catch, Bestiary, PvP Team and auto <code>/hunt</code> rotation.</sub></td>
    <td width="50%"><img src="docs/telas/destaque-1-3.webp" alt="Focus 1+3 Grid layout" /><br /><sub><b>Focus 1+3 (Game + 3 Eco Panels)</b>: play actively on 1 account while 3 farm in Eco Mode.</sub></td>
  </tr>
</table>
</details>

---

## Installation &amp; Usage

### Option 1: Prebuilt Windows Package (no Node.js required)

1. Download **`Nexo-PokeBot-v1.0.32.zip`** from [GitHub Releases](https://github.com/felipegakkeku/nexo-pokebot/releases/latest).
2. **Extract the entire ZIP** into a local folder (e.g. `C:\Nexo-PokeBot`). Do not launch the `.exe` directly inside the archive.
3. Launch **`Nexo PokeBot.exe`**.
4. Open the top-right **More (`⋯`)** menu or **Settings** to switch the interface to **English** right away!
5. Click **Open Embedded** (or use **Connections**) to sign into Accounts 1 to 4, or run **`Recuperar Sessoes Nexo PokeBot.bat`** to import existing sessions from PokeIdleMulti, IdleDeck or PokeGrid.

### Option 2: Run from Source

Requirement: **Node.js 24 LTS** on Windows.

```powershell
npm.cmd ci          # install exact dependencies
npm.cmd run hub     # launch full Electron Hub
npm.cmd run eco     # launch Ultra-Eco 1-process daemon (~60 MB RAM)
npm.cmd run check   # run ESLint + build + 511 automated tests
```

---

## Architecture

| Path | Role |
| --- | --- |
| [`src/electron/`](src/electron/) | Electron desktop UI (`main.mjs`, `renderer.html`, `renderer.js`, `hub-ui.js`, `i18n.js`, `minihud.js`) with 4 isolated sessions, live PT-BR/EN switcher, Mini-HUD and `/hunt`. |
| [`src/headless/`](src/headless/) | WebSocket farm engine (`protocol-engine.mjs`), HTTP/API server (`gui-server.mjs`), multi-account daemon (`multi-daemon.mjs`), LAN mobile server (`mobile-daemon.mjs`) and `/hunt` worker. |
| [`src/modules/`](src/modules/) | Shared automation logic (`capture.js`, `restock.js`, `live-rewards.js`, `prey.js`, `boss-loot.js`, `trainer.js`, `sniper.js`, `advisor.js`, `tower.js`, etc.). |
| [`src/desktop/`](src/desktop/) | Windows C# launcher (`PokeBotApp.cs`), PE icon branding (`brand-runtime.mjs`), Ed25519 release verification and clean ZIP packager. |
| [`tests/`](tests/) | **511 automated tests** (`node --test` + `jsdom`) covering protocol, streams, Tower, Sniper, Trainer, full i18n coverage, signed updates and HUD. |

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

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🌎 International / Card Support</h3>
      <p>Support from any country via card or Mercado Pago:</p>
      <p><a href="https://link.mercadopago.com.br/felipeelesbao"><img src="https://img.shields.io/badge/Support%20via-Mercado%20Pago-009ee3?style=for-the-badge&logo=mercadopago&logoColor=white" alt="Support via Mercado Pago" /></a></p>
      <p><b>Direct link:</b> <a href="https://link.mercadopago.com.br/felipeelesbao"><code>link.mercadopago.com.br/felipeelesbao</code></a></p>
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

## Author &amp; License

Created by **Felipe** (`"gake"` in PokeIdle) · [LinkedIn](https://www.linkedin.com/in/felipeelesbao/) · [GitHub](https://github.com/felipegakkeku/nexo-pokebot)

Released under the **GNU AGPL-3.0 License** (`AGPL-3.0-only`). Any derivative desktop app, fork or web service reusing code or modules from this repository must keep visible attribution and publish its corresponding source code under AGPL-3.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
