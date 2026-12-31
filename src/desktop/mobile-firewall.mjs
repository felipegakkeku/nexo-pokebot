// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Quem fecha ou nega o aviso "Permitir acesso" do Windows fica com o celular barrado na porta do PC, e o
// celular só mostra "não é possível acessar esse site". Ler as regras não exige administrador; liberar exige,
// e só acontece quando a pessoa clica no botão e aceita a pergunta do Windows.
import { execFile } from 'node:child_process';

const READ_TIMEOUT_MS = 20_000;
const ALLOW_TIMEOUT_MS = 180_000; // inclui o tempo da pessoa responder ao Windows
// A tela do QR Code pede o estado a cada 2 s; barrado, confere mais vezes para o aviso sumir logo que for liberado.
const RECHECK_OPEN_MS = 60_000;
const RECHECK_MS = 10_000;
const TCP = 6;
const ANY_PROTOCOL = 256;
const RULE_NAME = 'NexoPokeBot-Celular';
const NOT_AUTHORIZED = 5;

/** Texto entre aspas simples do PowerShell, que também aceita as aspas curvas como fim de texto. */
function psQuote(text) {
    return `'${String(text).replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;
}

/** Lê os perfis de rede em uso e as regras de entrada que valem para o programa. */
export function buildReadScript(exePath) {
    return `$ErrorActionPreference='Stop'
$exe = ${psQuote(exePath)}
$fw = New-Object -ComObject HNetCfg.FwPolicy2
$active = $fw.CurrentProfileTypes
$profiles = @(foreach ($p in 1,2,4) { if ($active -band $p) { @{ id = $p; on = [bool]$fw.FirewallEnabled($p); blockAll = [bool]$fw.BlockAllInboundTraffic($p); allowByDefault = ($fw.DefaultInboundAction($p) -eq 1) } } })
$rules = @(foreach ($r in $fw.Rules) {
  if ($r.Direction -ne 1 -or -not $r.Enabled -or $r.serviceName) { continue }
  $app = [string]$r.ApplicationName
  $own = $app -and ([Environment]::ExpandEnvironmentVariables($app) -eq $exe)
  if ($app -and -not $own) { continue }
  if (-not $own -and (-not $r.LocalPorts -or $r.LocalPorts -eq '*')) { continue }
  @{ allow = ($r.Action -eq 1); protocol = [int]$r.Protocol; profiles = [long]$r.Profiles; ports = [string]$r.LocalPorts; remote = [string]$r.RemoteAddresses }
})
ConvertTo-Json -Compress -Depth 4 @{ profiles = $profiles; rules = $rules }`;
}

/**
 * Comando que roda como administrador. Vai entre aspas duplas para o Windows, então não pode ter nenhuma.
 * Desliga (não apaga) o bloqueio deste programa e libera só TCP, só para aparelhos da mesma rede.
 */
export function buildAllowCommand(exePath) {
    return [
        "$ErrorActionPreference='Stop'",
        `$exe=${psQuote(exePath)}`,
        'Get-NetFirewallApplicationFilter -PolicyStore PersistentStore'
            + ' | Where-Object { [Environment]::ExpandEnvironmentVariables([string]$_.Program) -eq $exe }'
            + ' | Get-NetFirewallRule'
            + " | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.Enabled -eq 'True' -and ($_ | Get-NetFirewallPortFilter).Protocol -in 'TCP','Any' }"
            + ' | Disable-NetFirewallRule',
        `Get-NetFirewallRule -PolicyStore PersistentStore -Name '${RULE_NAME}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule`,
        `New-NetFirewallRule -Name '${RULE_NAME}' -DisplayName 'Nexo PokeBot (celular)' -Direction Inbound -Action Allow -Program $exe -Protocol TCP -RemoteAddress LocalSubnet -Profile Any | Out-Null`,
    ].join('; ');
}

function matchesPort(ports, port) {
    if (!ports || ports === '*') return true;
    return ports.split(',').some((part) => {
        const [from, to = from] = part.trim().split('-').map(Number);
        return port >= from && port <= to;
    });
}

// Regra presa a endereços específicos não diz nada sobre o celular.
const coversLan = (remote) => !remote || remote === '*' || /localsubnet/i.test(remote);

/**
 * 'open': o celular passa. 'blocked': barrado, e liberar resolve. 'locked': o Windows está recusando toda
 * entrada e ignora qualquer liberação. 'unknown': não deu para ler.
 */
export function judgeFirewall(facts, port) {
    if (!Array.isArray(facts?.profiles) || !facts.profiles.length) return 'unknown';
    const rules = (Array.isArray(facts.rules) ? facts.rules : [])
        .filter((r) => (r.protocol === TCP || r.protocol === ANY_PROTOCOL) && matchesPort(r.ports, port) && coversLan(r.remote));
    let verdict = 'open';
    for (const profile of facts.profiles) {
        if (!profile.on) continue;
        if (profile.blockAll) return 'locked';
        const here = rules.filter((r) => r.profiles & profile.id);
        // No Windows, bloqueio vence liberação.
        const passes = !here.some((r) => !r.allow) && (profile.allowByDefault || here.some((r) => r.allow));
        if (!passes) verdict = 'blocked';
    }
    return verdict;
}

function runPowerShell(script, { env, timeout = READ_TIMEOUT_MS } = {}) {
    return new Promise((resolve, reject) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
            { windowsHide: true, timeout, env: { ...process.env, ...env } },
            (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
    });
}

/**
 * @param {object} deps
 * @param {string} deps.exePath Programa que abre a porta do celular.
 */
export function createMobileFirewall({ exePath, run = runPowerShell, log = () => {}, platform = process.platform, now = Date.now }) {
    const supported = platform === 'win32';
    let status = supported ? 'unknown' : 'open';
    let checkedAt = -Infinity;
    let checking = null;
    let allowing = null;

    async function read(port) {
        try {
            status = judgeFirewall(JSON.parse(await run(buildReadScript(exePath))), port);
        } catch (err) {
            // Sem PowerShell ou com o serviço de firewall trocado por um antivírus: melhor calar que acusar errado.
            status = 'unknown';
            log(`não consegui ler o firewall: ${err?.message || err}`);
        }
        checkedAt = now();
        return status;
    }

    function check(port) {
        if (!supported) return Promise.resolve(status);
        checking ??= read(port).finally(() => { checking = null; });
        return checking;
    }

    /** Confere em segundo plano, sem repetir antes da hora. */
    function refresh(port) {
        if (now() - checkedAt >= (status === 'open' ? RECHECK_OPEN_MS : RECHECK_MS)) void check(port);
    }

    async function requestAllow(port) {
        const command = `-NoProfile -NonInteractive -Command "${buildAllowCommand(exePath)}"`;
        const launcher = `try { $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -ArgumentList $env:NEXO_FIREWALL_ARGS -Verb RunAs -WindowStyle Hidden -Wait -PassThru } catch { exit ${NOT_AUTHORIZED} }`;
        try {
            await run(launcher, { env: { NEXO_FIREWALL_ARGS: command }, timeout: ALLOW_TIMEOUT_MS });
        } catch (err) {
            log(`a liberação no firewall não rodou: ${err?.message || err}`);
            await checking;
            await check(port);
            const denied = err?.code === NOT_AUTHORIZED;
            return { ok: status === 'open', status, reason: denied ? 'denied' : 'failed' };
        }
        // O que vale é a regra que ficou no Windows, não o comando ter terminado.
        await checking;
        await check(port);
        return { ok: status === 'open', status, reason: status === 'open' ? '' : 'still-blocked' };
    }

    function allow(port) {
        if (!supported) return Promise.resolve({ ok: true, status, reason: '' });
        allowing ??= requestAllow(port).finally(() => { allowing = null; });
        return allowing;
    }

    return { check, refresh, allow, getStatus: () => status };
}
