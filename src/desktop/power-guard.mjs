// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// O Windows pode pôr em economia de energia (EcoQoS, "Modo de eficiência") o programa que está sem janela na tela:
// processador mais lento e relógio menos preciso, justo com o Nexo farmando na bandeja. A API oficial
// SetProcessInformation deixa cada programa recusar isso para os próprios processos. Não exige administrador
// e vale só enquanto o processo existir.
import { execFile } from 'node:child_process';

const APPLY_DELAY_MS = 5000;
const RECHECK_MS = 60_000;
const RUN_TIMEOUT_MS = 30_000;

/** Script que recusa a economia nos PIDs dados e desfaz a prioridade "Baixa" que o Modo de eficiência aplica. */
export function buildPowerScript(pids) {
    const list = pids.map(Number).filter((pid) => Number.isInteger(pid) && pid > 4).join(',');
    // ProcessPowerThrottling = 4. Controle 5 = velocidade (1) + precisão do relógio (4); estado 0 = nunca economizar.
    return `$ErrorActionPreference='Stop'
Add-Type -Namespace Nexo -Name Power -MemberDefinition '
[StructLayout(LayoutKind.Sequential)] public struct State { public uint Version; public uint Control; public uint Value; }
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
[DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr handle, int kind, ref State state, int size);'
foreach ($id in @(${list})) {
  $h = [Nexo.Power]::OpenProcess(0x200, $false, $id)
  if ($h -eq [IntPtr]::Zero) { continue }
  $s = New-Object 'Nexo.Power+State'; $s.Version = 1; $s.Control = 5; $s.Value = 0
  $ok = [Nexo.Power]::SetProcessInformation($h, 4, [ref]$s, 12)
  [void][Nexo.Power]::CloseHandle($h)
  try { $p = Get-Process -Id $id; if ($p.PriorityClass -eq 'Idle') { $p.PriorityClass = 'Normal' } } catch { }
  if ($ok) { $id }
}`;
}

function runPowerShell(script) {
    return new Promise((resolve, reject) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
            { windowsHide: true, timeout: RUN_TIMEOUT_MS }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
    });
}

/**
 * Mantém os processos do app fora da economia de energia do Windows.
 * @param {object} deps
 * @param {() => Array<{ pid: number, creationTime?: number }>} deps.getProcesses app.getAppMetrics do Electron.
 */
export function createPowerGuard({
    getProcesses,
    run = runPowerShell,
    log = () => {},
    platform = process.platform,
    delayMs = APPLY_DELAY_MS,
    recheckMs = RECHECK_MS,
} = {}) {
    // O número do processo pode ser reaproveitado pelo Windows: a hora de criação separa um do outro.
    const keyOf = (p) => `${p.pid}:${p.creationTime ?? 0}`;
    let done = new Set();
    let timer = null;
    let recheck = null;
    let running = false;
    let again = false;
    let warned = false;

    async function apply() {
        timer = null;
        if (running) {
            again = true;
            return;
        }
        const processes = getProcesses();
        const pending = processes.filter((p) => !done.has(keyOf(p)));
        const alive = new Set(processes.map(keyOf));
        done = new Set([...done].filter((key) => alive.has(key)));
        if (!pending.length) return;
        running = true;
        try {
            const out = await run(buildPowerScript(pending.map((p) => p.pid)));
            const applied = new Set(out.split(/\s+/).filter(Boolean).map(Number));
            for (const p of pending) if (applied.has(p.pid)) done.add(keyOf(p));
        } catch (err) {
            // Sem PowerShell (empresa que bloqueia) o app segue como antes; insistir a cada minuto só gastaria CPU.
            for (const p of pending) done.add(keyOf(p));
            if (!warned) log(`[energia] O Windows não aceitou a proteção contra economia de energia: ${err?.code || err?.message || err}`);
            warned = true;
        } finally {
            running = false;
            if (again) {
                again = false;
                schedule();
            }
        }
    }

    function schedule() {
        if (platform !== 'win32' || timer) return;
        timer = setTimeout(() => { void apply(); }, delayMs);
        timer.unref?.();
    }

    return {
        start() {
            schedule();
            if (platform !== 'win32' || recheck) return;
            recheck = setInterval(schedule, recheckMs); // processo novo (jogo reaberto) só gera PowerShell quando existe
            recheck.unref?.();
        },
        /** O Hub saiu da tela: refaz em todos, porque é aí que o Windows (ou o próprio Chromium) economiza. */
        reapply() {
            done.clear();
            schedule();
        },
        stop() {
            clearTimeout(timer);
            clearInterval(recheck);
            timer = null;
            recheck = null;
        },
    };
}
