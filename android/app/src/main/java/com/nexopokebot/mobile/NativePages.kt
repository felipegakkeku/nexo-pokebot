// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

/** Telas do próprio app, usadas quando o painel não pode ser aberto. Só o endereço vem de fora, sempre escapado. */
internal object NativePages {

    private fun escapeHtml(raw: String): String = raw
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    private fun page(body: String, accent: String = "#38bdf8", script: String = ""): String = """
        <!doctype html>
        <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
          <style>
            :root{color-scheme:dark;--bg:#050607;--bg-elev:#0b0c0c;--card:#121418;--card-2:#181b21;--line:#232732;--txt:#f3f4f6;--muted:#9ca3af;--pri:#38bdf8;--accent:$accent}
            *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
            body{margin:0;padding:calc(22px + env(safe-area-inset-top,0px)) 16px calc(28px + env(safe-area-inset-bottom,0px));font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;background:var(--bg);color:var(--txt);line-height:1.45}
            .wrap{max-width:480px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
            .card{background:var(--card);border:1px solid var(--line);border-top:2px solid var(--accent);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px}
            .card.sec{border-top:1px solid var(--line)}
            h1{margin:0;font-size:1.2rem;font-weight:800;letter-spacing:-.2px}
            h2{margin:0;font-size:1rem;font-weight:800}
            p{margin:0;font-size:.88rem;color:var(--muted)}
            ol,ul{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:.88rem}
            b{color:#fff}
            code{background:var(--bg-elev);border:1px solid var(--line);padding:8px 10px;border-radius:8px;font-family:Menlo,Consolas,monospace;font-size:.8rem;color:#7dd3fc;word-break:break-all}
            label{font-size:.8rem;color:var(--muted);display:flex;flex-direction:column;gap:5px;font-weight:600}
            input{width:100%;min-height:48px;padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg-elev);color:var(--txt);font-size:16px;outline:none}
            input:focus{border-color:var(--pri)}
            label.row{flex-direction:row;align-items:center;justify-content:space-between;gap:12px;min-height:48px;font-size:.92rem;color:var(--txt)}
            label.row input{width:24px;min-height:24px;height:24px;flex:none;accent-color:#0ea5e9}
            .hidden{display:none}
            .btn{width:100%;min-height:48px;border-radius:11px;font-weight:700;font-size:.95rem;background:var(--card-2);color:var(--txt);border:1px solid var(--line)}
            .btn.pri{background:#0369a1;border-color:#0ea5e9;color:#fff}
            .btn:active{opacity:.8}
            .btn:disabled{opacity:.6}
            .err{color:#fca5a5;font-size:.84rem}
            .err:empty{display:none}
            .spinner{width:28px;height:28px;border:3px solid rgba(56,189,248,.22);border-top-color:var(--pri);border-radius:50%;animation:spin .85s linear infinite}
            @keyframes spin{to{transform:rotate(360deg)}}
          </style>
        </head>
        <body>
          <div class="wrap">
            $body
          </div>
          $script
        </body>
        </html>
    """.trimIndent()

    private const val UPDATES_BUTTON =
        """<button class="btn" type="button" onclick="NexoAndroid.openAppUpdates()">Atualizações do app</button>"""

    private fun waiting(title: String, text: String): String = page(
        """
        <div class="card" role="status">
          <div class="spinner" aria-hidden="true"></div>
          <h1>$title</h1>
          <p>$text</p>
        </div>
        """
    )

    fun searching(): String = waiting("Procurando o seu PC", "Primeiro no Wi-Fi e depois pela internet.")

    fun localStarting(): String = waiting(
        "Ligando o farm neste celular",
        "Leva alguns segundos na primeira vez."
    )

    fun onboarding(): String = page(
        """
        <div class="card">
          <h1>Conecte o app ao seu PC</h1>
          <ol>
            <li>Deixe o celular no <b>mesmo Wi-Fi do PC</b>. A primeira conexão precisa ser feita em casa.</li>
            <li>No Nexo PokeBot do PC, abra <b>Celular</b> e ligue o servidor do celular.</li>
            <li>Aponte a câmera do celular para o <b>QR Code</b>, abra o link e toque em <b>Sincronizar no App instalado</b>.</li>
          </ol>
          <p>Depois disso o app recebe os avisos do PC em qualquer lugar. Com o acesso fora de casa ligado no PC, o painel também abre no 4G/5G.</p>
        </div>
        <div class="card sec">
          <h2>Conectar pelo endereço</h2>
          <label>Endereço que aparece no PC
            <input id="urlInput" type="url" inputmode="url" placeholder="http://192.168.0.10:17910" autocomplete="off" autocapitalize="none" spellcheck="false" />
          </label>
          <p>O código de 6 números é pedido na próxima tela.</p>
          <div class="err" id="errMsg" role="alert"></div>
          <button class="btn pri" type="button" onclick="submitPair()">Conectar ao PC</button>
        </div>
        $UPDATES_BUTTON
        """,
        script = """
          <script>
            function submitPair() {
              var typed = document.getElementById('urlInput').value.trim();
              var err = document.getElementById('errMsg');
              if (!typed) { err.textContent = 'Digite o endereço que aparece no PC.'; return; }
              if (!/^https?:\/\//i.test(typed)) typed = 'http://' + typed;
              if (!window.NexoAndroid || !NexoAndroid.pairManual(typed)) {
                err.textContent = 'Endereço não aceito. Copie igual ao que aparece no PC, por exemplo http://192.168.0.10:17910.';
              }
            }
            document.getElementById('urlInput').addEventListener('keydown', function (e) {
              if (e.key === 'Enter') submitPair();
            });
          </script>
        """
    )

    private class Copy(val title: String, val body: String)

    private fun copyFor(reason: RemoteAccess.Reason): Copy = when (reason) {
        RemoteAccess.Reason.NO_INTERNET -> Copy(
            "O celular está sem internet",
            """
            <p>Ligue o Wi-Fi ou os dados móveis. O painel abre sozinho quando a conexão voltar.</p>
            <p>Se a internet parece funcionar, a rede atual pode estar bloqueando o acesso. Teste com os dados móveis.</p>
            """
        )
        RemoteAccess.Reason.NOT_SET_UP -> Copy(
            "O PC não foi encontrado no Wi-Fi",
            """
            <ul>
              <li>Confira se o PC está ligado, com o Nexo PokeBot aberto e o servidor do celular ligado.</li>
              <li>Coloque o celular no <b>mesmo Wi-Fi do PC</b>.</li>
            </ul>
            <p>Para abrir o painel fora de casa, ligue o acesso fora de casa no PC e abra este app uma vez no Wi-Fi de casa.</p>
            """
        )
        RemoteAccess.Reason.REMOTE_OFF -> Copy(
            "O acesso fora de casa está desligado",
            """
            <ul>
              <li><b>Em casa:</b> coloque o celular no mesmo Wi-Fi do PC e confira se o servidor do celular está ligado.</li>
              <li><b>Fora de casa:</b> o acesso precisa ser ligado no PC, na tela <b>Celular</b>.</li>
            </ul>
            <p>Os avisos do farm continuam chegando.</p>
            """
        )
        RemoteAccess.Reason.PC_DOWN -> Copy(
            "O PC não está respondendo",
            """
            <p>Este celular tem internet, mas o PC não respondeu. Ele pode estar:</p>
            <ul>
              <li>desligado ou em suspensão;</li>
              <li>sem internet em casa;</li>
              <li>com o Nexo PokeBot fechado.</li>
            </ul>
            <p>O painel abre sozinho quando o PC voltar.</p>
            """
        )
        RemoteAccess.Reason.RECONNECT -> Copy(
            "Conecte de novo ao PC",
            """
            <p>O código de conexão mudou no PC, e a conexão salva neste celular não vale mais.</p>
            <p>No Wi-Fi de casa, abra <b>Celular</b> no Nexo PokeBot do PC e leia o <b>QR Code</b> novo.</p>
            """
        )
    }

    fun offline(reason: RemoteAccess.Reason, lanOrigin: String, canFarmHere: Boolean): String {
        val copy = copyFor(reason)
        val needsPairing = reason == RemoteAccess.Reason.RECONNECT
        val showsAddress = reason == RemoteAccess.Reason.NOT_SET_UP
        val setupClass = if (needsPairing) "btn pri" else "btn"
        val retryClass = if (needsPairing) "btn" else "btn pri"
        val setup = """<button class="$setupClass" type="button" onclick="NexoAndroid.openSetup()">Conectar de novo ou a outro PC</button>"""
        val retry = """<button class="$retryClass" id="retryBtn" type="button" onclick="retryNow()">Tentar de novo</button>"""
        return page(
            """
            <div class="card">
              <h1>${copy.title}</h1>
              ${copy.body}
              ${if (showsAddress) "<p>Endereço salvo:</p><code>${escapeHtml(lanOrigin)}</code>" else ""}
              ${if (needsPairing) setup + retry else retry + setup}
              ${if (canFarmHere) """<button class="btn" type="button" onclick="NexoAndroid.startLocalFarmOffline()">Farmar neste celular</button>""" else ""}
              <p id="retryHint" role="status"></p>
            </div>
            $UPDATES_BUTTON
            """,
            accent = "#f59e0b",
            script = retryScript("retryHub", "10,20,40,60")
        )
    }

    fun localOffline(lastError: String, canFarmHere: Boolean): String = page(
        """
        <div class="card">
          <h1>O farm neste celular não respondeu</h1>
          <p>Ele pode estar ligando ou ter parado.</p>
          ${if (lastError.isNotEmpty()) """<div class="err"><b>Último erro:</b> ${escapeHtml(lastError)}</div>""" else ""}
          <button class="btn pri" id="retryBtn" type="button" onclick="retryNow()">Tentar de novo</button>
          ${if (canFarmHere) """<button class="btn" type="button" onclick="NexoAndroid.startLocalFarmOffline()">Religar o farm neste celular</button>""" else ""}
          <button class="btn" type="button" onclick="NexoAndroid.openSetup()">Conectar a um PC</button>
          <p id="retryHint" role="status"></p>
        </div>
        $UPDATES_BUTTON
        """,
        accent = "#f59e0b",
        script = retryScript("retryLocalHub", "2,4,8,15,30")
    )

    /** Os textos e o que cada botão pode fazer vêm de AppUpdater.state(); o app chama nexoUpdateChanged() a cada mudança. */
    fun updates(): String = page(
        """
        <div class="card">
          <h1>Atualizações do app</h1>
          <p>Versão instalada: <b id="installed"></b></p>
          <p id="status" role="status"></p>
          <button class="btn pri hidden" id="installBtn" type="button" onclick="NexoAndroid.installAppUpdate()">Atualizar agora</button>
          <button class="btn pri hidden" id="pageBtn" type="button" onclick="NexoAndroid.openReleasePage()">Abrir a página da versão</button>
          <button class="btn" id="checkBtn" type="button" onclick="NexoAndroid.checkAppUpdate()">Procurar agora</button>
        </div>
        <div class="card sec">
          <label class="row">Atualizar sozinho
            <input id="auto" type="checkbox" role="switch" onchange="NexoAndroid.setAutoUpdate(this.checked)" />
          </label>
          <label class="row">Baixar só no Wi-Fi
            <input id="wifiOnly" type="checkbox" role="switch" onchange="NexoAndroid.setUpdateWifiOnly(this.checked)" />
          </label>
          <p>O app procura versão nova até duas vezes por dia e não interrompe o farm deste celular. Na primeira vez, o Android pede para você permitir a instalação. Dependendo do aparelho, ele pede uma confirmação a cada versão.</p>
        </div>
        <button class="btn" type="button" onclick="NexoAndroid.closeAppUpdates()">Voltar ao painel</button>
        """,
        script = """
          <script>
            (function () {
              function el(id) { return document.getElementById(id); }
              function show(id, on) { el(id).classList.toggle('hidden', !on); }
              window.nexoUpdateChanged = function () {
                var raw = NexoAndroid.getUpdateState();
                // Logo ao abrir, a ponte ainda pode não reconhecer esta tela
                if (!raw) { setTimeout(window.nexoUpdateChanged, 400); return; }
                var s = JSON.parse(raw);
                el('installed').textContent = s.installed;
                el('status').textContent = s.text;
                el('auto').checked = s.auto;
                el('wifiOnly').checked = s.wifiOnly;
                el('wifiOnly').disabled = !s.auto;
                show('installBtn', s.canInstall);
                show('pageBtn', s.openPage);
                el('installBtn').disabled = s.busy;
                el('checkBtn').disabled = s.busy;
              };
              window.nexoUpdateChanged();
            })();
          </script>
        """
    )

    /** O app chama nexoRetryDone() quando a tentativa falha pelo mesmo motivo, sem recarregar a tela. */
    private fun retryScript(method: String, delaysSec: String): String = """
          <script>
            (function () {
              var delays = [$delaysSec], turn = 0, timer = null;
              var btn = document.getElementById('retryBtn'), hint = document.getElementById('retryHint');
              function plan() {
                var sec = delays[Math.min(turn, delays.length - 1)];
                turn++;
                hint.textContent = 'Nova tentativa automática em ' + sec + ' segundos.';
                clearTimeout(timer);
                timer = setTimeout(retryNow, sec * 1000);
              }
              window.retryNow = function () {
                clearTimeout(timer);
                btn.disabled = true;
                btn.textContent = 'Procurando...';
                hint.textContent = '';
                NexoAndroid.$method();
                timer = setTimeout(window.nexoRetryDone, 45000);
              };
              window.nexoRetryDone = function () {
                btn.disabled = false;
                btn.textContent = 'Tentar de novo';
                plan();
              };
              plan();
            })();
          </script>
    """
}
