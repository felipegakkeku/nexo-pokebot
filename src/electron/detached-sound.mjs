// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Som sem janela: quando o Modo Eco libera a janela do Hub (economia de RAM), o alerta sonoro toca por
// um PowerShell oculto com o MediaPlayer do Windows (mp3, wav, ogg com codec). O processo vive só os
// segundos do som e sai sozinho.

const PLAY_SECONDS = 6;

/** Volume final (0..1) a partir da config de som: volume geral x volume do evento. */
export function detachedSoundVolume(cfg, event) {
    const n = (v, d) => (v != null && Number.isFinite(Number(v)) ? Number(v) : d);
    const vol = n(cfg?.volume, 0.8) * n(cfg?.events?.[event]?.volume, 1);
    return Math.min(1, Math.max(0, vol));
}

/** [exe, args] do PowerShell que toca o arquivo. Caminho entre aspas simples (aspas internas dobradas). */
export function buildDetachedSoundCommand(filePath, volume) {
    const path = String(filePath || '');
    if (!path || /[\r\n\0]/.test(path)) return null;
    const quoted = `'${path.replace(/'/g, "''")}'`;
    const vol = Math.min(1, Math.max(0, Number(volume) || 0)).toFixed(2);
    const script = [
        'Add-Type -AssemblyName PresentationCore',
        '$p = New-Object System.Windows.Media.MediaPlayer',
        `$p.Open([Uri]${quoted})`,
        `$p.Volume = ${vol}`,
        '$p.Play()',
        `Start-Sleep -Seconds ${PLAY_SECONDS}`,
        '$p.Close()',
    ].join('; ');
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script]];
}

/** Toca sem janela, no máximo um som a cada `minGapMs`. Devolve true se disparou. */
export function createDetachedSoundPlayer({ spawnImpl, platform = process.platform, minGapMs = 1500, now = () => Date.now() } = {}) {
    let lastAt = 0;
    return function play(filePath, volume) {
        if (platform !== 'win32' || typeof spawnImpl !== 'function') return false;
        if (now() - lastAt < minGapMs) return false;
        const cmd = buildDetachedSoundCommand(filePath, volume);
        if (!cmd) return false;
        lastAt = now();
        try {
            const child = spawnImpl(cmd[0], cmd[1], { windowsHide: true, stdio: 'ignore', detached: false });
            child?.on?.('error', () => {});
            child?.unref?.();
            return true;
        } catch {
            return false;
        }
    };
}
