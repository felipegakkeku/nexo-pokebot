// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Auto-updater de Releases do GitHub para o Nexo PokeBot (preserva 100% das sessoes .pokebot-*).
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { sha256File, verifyUpdateSignature } from './update-signature.mjs';

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_APP_ROOT = resolve(HERE, '..', '..');
export const DEFAULT_UPDATE_REPO = 'felipegakkeku/nexo-pokebot';

/**
 * Normaliza versao semver (ex: "v1.2.0" -> { major: 1, minor: 2, patch: 0, prerelease: '' }).
 * @param {string} raw Texto da versao ou tag.
 * @returns {{ major: number, minor: number, patch: number, prerelease: string, raw: string }}
 */
export function parseSemver(raw) {
    const clean = String(raw || '').trim().replace(/^v/i, '');
    const [core, ...preParts] = clean.split('-');
    const [maj = '0', min = '0', pat = '0'] = core.split('.');
    return {
        major: Number.parseInt(maj, 10) || 0,
        minor: Number.parseInt(min, 10) || 0,
        patch: Number.parseInt(pat, 10) || 0,
        prerelease: preParts.join('-').trim(),
        raw: clean,
    };
}

/**
 * Compara duas versoes semver. Retorna >0 se a > b, <0 se a < b, 0 se iguais.
 * @param {string} a Versao A.
 * @param {string} b Versao B.
 * @returns {number}
 */
export function compareSemver(a, b) {
    const va = parseSemver(a);
    const vb = parseSemver(b);
    if (va.major !== vb.major) return va.major - vb.major;
    if (va.minor !== vb.minor) return va.minor - vb.minor;
    if (va.patch !== vb.patch) return va.patch - vb.patch;
    if (va.prerelease === vb.prerelease) return 0;
    if (!va.prerelease) return 1;
    if (!vb.prerelease) return -1;
    return va.prerelease.localeCompare(vb.prerelease);
}

/**
 * Le a versao instalada a partir do package.json na raiz do app.
 * @param {string} [rootDir] Pasta raiz do app.
 * @returns {string}
 */
export function readInstalledVersion(rootDir = DEFAULT_APP_ROOT) {
    try {
        const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
        return String(pkg?.version || '1.0.0').trim();
    } catch {
        return '1.0.0';
    }
}

/** Arquivo que o pacote da Release leva com o commit de onde foi gerado. */
export const BUILD_INFO_FILE = 'build-info.json';

/** Commit e versão do pacote instalado (null quando a pasta não tem o arquivo, ex.: versões antigas ou git). */
export function readInstalledBuild(rootDir = DEFAULT_APP_ROOT) {
    try {
        const info = JSON.parse(readFileSync(join(rootDir, BUILD_INFO_FILE), 'utf8'));
        const commit = String(info?.commit || '').trim().toLowerCase();
        return { version: String(info?.version || ''), commit: /^[0-9a-f]{7,40}$/.test(commit) ? commit : '' };
    } catch {
        return { version: '', commit: '' };
    }
}

const REPO_NAME_RE = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i;
function isValidRepo(repo) {
    return REPO_NAME_RE.test(String(repo || '').trim());
}

/**
 * Compara dois commits no GitHub. status: ahead (head à frente), behind, identical ou diverged.
 * @returns {Promise<{status:string, aheadBy:number, behindBy:number, headSha:string, lastMessage:string}|null>}
 */
export async function compareCommits({ repo = DEFAULT_UPDATE_REPO, base, head, fetchImpl = fetch, signal, version = '' } = {}) {
    if (!base || !head || !isValidRepo(repo)) return null;
    try {
        const res = await fetchImpl(`https://api.github.com/repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Nexo-PokeBot/${version || 'updater'}` },
            signal,
        });
        if (!res?.ok) return null;
        const j = await res.json();
        const commits = Array.isArray(j?.commits) ? j.commits : [];
        const last = commits[commits.length - 1];
        return {
            status: String(j?.status || ''),
            aheadBy: Number(j?.ahead_by) || 0,
            behindBy: Number(j?.behind_by) || 0,
            headSha: String(last?.sha || '').toLowerCase(),
            lastMessage: String(last?.commit?.message || '').split('\n')[0].slice(0, 140),
        };
    } catch {
        return null;
    }
}

/** Mesmo commit? Aceita um dos lados abreviado. */
export function sameCommit(a, b) {
    const x = String(a || '').toLowerCase();
    const y = String(b || '').toLowerCase();
    if (!x || !y) return true; // sem os dois lados não dá para afirmar que mudou
    return x.startsWith(y) || y.startsWith(x);
}

/**
 * Escolhe o asset ZIP principal do Windows em uma Release do GitHub.
 * @param {object} release JSON da GitHub Releases API.
 * @returns {{ name: string, size: number, downloadUrl: string, sigUrl: string } | null} sigUrl vazio = Release ainda sem assinatura.
 */
export function selectReleaseZipAsset(release) {
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const valid = assets.filter((a) => (
        a &&
        typeof a.name === 'string' &&
        typeof a.browser_download_url === 'string' &&
        /^https:\/\//i.test(a.browser_download_url)
    ));
    const preferred = valid.find((a) => /^Nexo-PokeBot-.*\.zip$/i.test(a.name))
        || valid.find((a) => /\.zip$/i.test(a.name));
    if (!preferred) return null;
    const sig = valid.find((a) => a.name === `${preferred.name}.sig`);
    return {
        name: preferred.name,
        size: Number(preferred.size || 0),
        downloadUrl: preferred.browser_download_url,
        sigUrl: sig ? sig.browser_download_url : '',
    };
}

/**
 * Consulta a GitHub Releases API para verificar se ha versao mais nova disponivel.
 * @param {object} [options] Opcoes de checagem.
 * @returns {Promise<object>}
 */
export async function checkForUpdate(options = {}) {
    const rootDir = resolve(options.rootDir || DEFAULT_APP_ROOT);
    const repo = String(options.repo || DEFAULT_UPDATE_REPO).trim();
    const fetchImpl = options.fetchImpl || fetch;
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 12_000;
    const currentVersion = String(options.currentVersion || readInstalledVersion(rootDir));
    const isGitRepo = existsSync(join(rootDir, '.git'));
    if (!isValidRepo(repo)) {
        return {
            ok: false,
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            isGitRepo,
            asset: null,
            releaseUrl: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/latest`,
            error: 'Repositorio de atualizacao invalido.',
        };
    }
    const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        const res = await fetchImpl(apiUrl, {
            headers: {
                Accept: 'application/vnd.github+json',
                'User-Agent': `Nexo-PokeBot/${currentVersion}`,
            },
            signal: ac.signal,
        });
        if (!res.ok) {
            throw new Error(`GitHub API retornou HTTP ${res.status}`);
        }
        const release = await res.json();
        const tagName = String(release?.tag_name || '').trim();
        const latestVersion = parseSemver(tagName || release?.name || currentVersion).raw || currentVersion;
        const asset = selectReleaseZipAsset(release);
        const cmp = compareSemver(latestVersion, currentVersion);
        // Além do número: mesma versão publicada de novo a partir de outro commit também é atualização.
        const installedCommit = String(options.installedCommit ?? readInstalledBuild(rootDir).commit ?? '');
        let latestCommit = '';
        if (cmp === 0 && installedCommit && tagName) {
            try {
                const r = await fetchImpl(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(tagName)}`, {
                    headers: { Accept: 'application/vnd.github.sha', 'User-Agent': `Nexo-PokeBot/${currentVersion}` },
                    signal: ac.signal,
                });
                const txt = r?.ok && typeof r.text === 'function' ? String(await r.text()).trim().toLowerCase() : '';
                if (/^[0-9a-f]{40}$/.test(txt)) latestCommit = txt;
            } catch {
                // sem o commit da tag, vale só a versão
            }
        }
        let rebuild = cmp === 0 && Boolean(latestCommit) && !sameCommit(latestCommit, installedCommit);
        if (rebuild) {
            // Quem segue o main pode estar à frente da tag: aí a "correção" seria voltar no tempo.
            const rel = await compareCommits({ repo, base: installedCommit, head: latestCommit, fetchImpl, signal: ac.signal, version: currentVersion });
            if (rel && rel.status !== 'ahead' && rel.status !== 'diverged') rebuild = false;
        }
        // Release com pacote mas sem assinatura do dono ainda não é oferecida: o app não instalaria mesmo.
        const awaitingSignature = Boolean(asset) && !asset.sigUrl;
        const hasUpdate = (cmp > 0 || rebuild) && !awaitingSignature;
        const releaseUrl = typeof release?.html_url === 'string' && /^https:\/\//i.test(release.html_url)
            ? release.html_url
            : `https://github.com/${repo}/releases/latest`;
        return {
            ok: true,
            currentVersion,
            latestVersion,
            tagName: tagName || `v${latestVersion}`,
            releaseName: String(release?.name || `Nexo PokeBot v${latestVersion}`),
            releaseNotes: String(release?.body || '').trim(),
            releaseUrl,
            publishedAt: release?.published_at || null,
            hasUpdate,
            awaitingSignature,
            rebuild,
            installedCommit,
            latestCommit,
            updateId: rebuild ? `${latestVersion}+${latestCommit.slice(0, 7)}` : latestVersion,
            isGitRepo,
            asset,
        };
    } catch (err) {
        return {
            ok: false,
            currentVersion,
            latestVersion: currentVersion,
            hasUpdate: false,
            isGitRepo,
            asset: null,
            releaseUrl: `https://github.com/${repo}/releases/latest`,
            error: err?.name === 'AbortError' ? 'Tempo esgotado ao consultar GitHub Releases.' : (err?.message || String(err)),
        };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Localiza a raiz valida do Nexo PokeBot dentro de uma pasta extraida de ZIP.
 * @param {string} extractDir Pasta onde o ZIP foi extraido.
 * @returns {string}
 */
export function findExtractedAppRoot(extractDir) {
    const isAppRoot = (dir) => (
        existsSync(join(dir, 'package.json')) &&
        existsSync(join(dir, 'src', 'electron', 'main.mjs'))
    );
    if (isAppRoot(extractDir)) return extractDir;
    const entries = readdirSync(extractDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    for (const entry of entries) {
        const sub = join(extractDir, entry.name);
        if (isAppRoot(sub)) return sub;
    }
    throw new Error('Pacote ZIP invalido: arquivos do Nexo PokeBot nao encontrados apos extracao.');
}

function escapePsSingle(str) {
    return String(str || '').replace(/'/g, "''");
}

/**
 * Gera script PowerShell seguro para aplicar a atualizacao preservando 100% das pastas/arquivos .pokebot-*.
 * @param {object} params Parametros de aplicacao.
 * @returns {string}
 */
export function buildWindowsApplyScript({
    stageRoot,
    appDir,
    launchExe,
    waitPids = [],
    tempRoot,
    logPath = join(tmpdir(), 'nexo-pokebot-last-update.log'),
    mirrorDirs = ['src', 'assets', 'docs', 'dist', 'node_modules\\electron\\dist'],
    copyDirs = [],
}) {
    const psList = (arr) => arr.map((d) => `'${escapePsSingle(String(d))}'`).join(', ');
    const pidList = (Array.isArray(waitPids) ? waitPids : [])
        .map((p) => Number.parseInt(String(p), 10))
        .filter((p) => Number.isFinite(p) && p > 0);
    const pidArrayPs = pidList.length > 0 ? `@(${pidList.join(', ')})` : '@()';

    return [
        '$ErrorActionPreference = "Stop"',
        `$stageRoot = '${escapePsSingle(resolve(stageRoot))}'`,
        `$appDir = '${escapePsSingle(resolve(appDir))}'`,
        `$launchExe = '${escapePsSingle(resolve(launchExe))}'`,
        `$tempRoot = '${escapePsSingle(resolve(tempRoot))}'`,
        `$logPath = '${escapePsSingle(resolve(logPath))}'`,
        `$waitPids = ${pidArrayPs}`,
        '',
        'function Write-Log($msg) {',
        '    $line = ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg)',
        '    try { Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8 } catch {}',
        '}',
        '',
        'function Start-App {',
        '    if (Test-Path -LiteralPath $launchExe) {',
        '        Start-Process -FilePath $launchExe -WorkingDirectory $appDir',
        '        Write-Log "Relancado: $launchExe"',
        '    } else {',
        '        $fallbackBat = Join-Path $appDir "Abrir Nexo PokeBot.bat"',
        '        if (Test-Path -LiteralPath $fallbackBat) {',
        '            Start-Process -FilePath $fallbackBat -WorkingDirectory $appDir',
        '            Write-Log "Relancado: $fallbackBat"',
        '        }',
        '    }',
        '}',
        '',
        '# Falhou no meio da troca: devolve a versao guardada, para nunca ficar metade de cada uma',
        'function Restore-Previous {',
        '    foreach ($sub in $script:saved) {',
        '        $null = robocopy (Join-Path $rbDir "files\\$sub") (Join-Path $appDir $sub) /MIR /R:6 /W:1 /NFL /NDL /NJH /NJS /NC /NS',
        '        if ($LASTEXITCODE -ge 8) { throw "restaurar $sub (robocopy exit $LASTEXITCODE)" }',
        '    }',
        '    Get-ChildItem -LiteralPath (Join-Path $rbDir "root") -File -Force | ForEach-Object {',
        '        $dst = Join-Path $appDir $_.Name',
        '        $same = (Test-Path -LiteralPath $dst) -and ((Get-Item -LiteralPath $dst -Force).Length -eq $_.Length) -and ((Get-Item -LiteralPath $dst -Force).LastWriteTimeUtc -eq $_.LastWriteTimeUtc)',
        '        if (-not $same) { Copy-Item -LiteralPath $_.FullName -Destination $dst -Force }',
        '    }',
        '    Remove-Item -LiteralPath $rbDir -Recurse -Force -ErrorAction SilentlyContinue',
        '    Write-Log "Versao anterior restaurada."',
        '}',
        '',
        '$rbDir = Join-Path $appDir ".pokebot-rollback"',
        '$script:saved = @()',
        '$rbReady = $false',
        '$changing = $false',
        'Write-Log "Iniciando atualizacao em $appDir"',
        'try {',
        '    # 1. Aguarda encerramento dos processos atuais (ate 20s)',
        '    $deadline = (Get-Date).AddSeconds(20)',
        '    while ((Get-Date) -lt $deadline) {',
        '        $alive = @()',
        '        foreach ($wpid in $waitPids) {',
        '            if (Get-Process -Id $wpid -ErrorAction SilentlyContinue) { $alive += $wpid }',
        '        }',
        '        if ($alive.Count -eq 0) { break }',
        '        Start-Sleep -Milliseconds 350',
        '    }',
        '    # Fecha qualquer processo remanescente executando de dentro desta pasta do app',
        '    $appPrefix = $appDir.TrimEnd("\\", "/") + "\\"',
        '    try {',
        '        Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {',
        '            $_.ExecutablePath -and $_.ExecutablePath.StartsWith($appPrefix, [System.StringComparison]::OrdinalIgnoreCase)',
        '        } | ForEach-Object {',
        '            Write-Log ("Encerrando processo residual PID " + $_.ProcessId + " (" + $_.Name + ")")',
        '            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue',
        '        }',
        '    } catch {}',
        '    Start-Sleep -Milliseconds 700',
        '',
        '    # 2. Backup leve das sessoes e configs antes de aplicar (nunca remove os originais)',
        '    $backupDir = Join-Path $appDir ".pokebot-update-backup"',
        '    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null',
        '    foreach ($f in @(".pokebot-session.json", ".pokebot-headless-config.json")) {',
        '        $src = Join-Path $appDir $f',
        '        if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $backupDir $f) -Force -ErrorAction SilentlyContinue }',
        '    }',
        '    foreach ($acc in 2..4) {',
        '        $accSrc = Join-Path $appDir ".pokebot-accounts\\$acc"',
        '        if (Test-Path -LiteralPath $accSrc) {',
        '            $accBak = Join-Path $backupDir "accounts\\$acc"',
        '            New-Item -ItemType Directory -Path $accBak -Force | Out-Null',
        '            foreach ($f in @(".pokebot-session.json", ".pokebot-headless-config.json")) {',
        '                $sf = Join-Path $accSrc $f',
        '                if (Test-Path -LiteralPath $sf) { Copy-Item -LiteralPath $sf -Destination (Join-Path $accBak $f) -Force -ErrorAction SilentlyContinue }',
        '            }',
        '        }',
        '    }',
        '',
        '    # 2b. Guarda a versao atual para o launcher voltar sozinho se a nova nao abrir (probation.json)',
        '    try {',
        '        if (Test-Path -LiteralPath $rbDir) { Remove-Item -LiteralPath $rbDir -Recurse -Force -ErrorAction SilentlyContinue }',
        '        if (Test-Path -LiteralPath $launchExe) {',
        '            $rbFiles = Join-Path $rbDir "files"',
        `            foreach ($sub in @(${psList([...mirrorDirs, ...copyDirs].filter((d) => d !== 'docs'))})) {`,
        '                $cur = Join-Path $appDir $sub',
        '                $new = Join-Path $stageRoot $sub',
        '                if (-not (Test-Path -LiteralPath $cur) -or -not (Test-Path -LiteralPath $new)) { continue }',
        '                if ($sub -eq "node_modules\\electron\\dist") {',
        '                    # Runtime igual nos dois lados: o update nao mexe nele, nao precisa copiar 300 MB',
        '                    $va = Join-Path $cur "version"; $vb = Join-Path $new "version"',
        '                    if ((Test-Path -LiteralPath $va) -and (Test-Path -LiteralPath $vb) -and ((Get-Content -LiteralPath $va -Raw).Trim() -eq (Get-Content -LiteralPath $vb -Raw).Trim())) { continue }',
        '                }',
        '                $null = robocopy $cur (Join-Path $rbFiles $sub) /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS /NC /NS',
        '                if ($LASTEXITCODE -ge 8) { throw "copia de $sub (robocopy exit $LASTEXITCODE)" }',
        '                $script:saved += $sub',
        '            }',
        '            $rbRoot = Join-Path $rbDir "root"',
        '            New-Item -ItemType Directory -Path $rbRoot -Force | Out-Null',
        '            Get-ChildItem -LiteralPath $appDir -File -Force | ForEach-Object {',
        '                if ($_.Name -match "^\\.pokebot-|^\\.git|^\\.env|\\.log$") { return }',
        '                Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $rbRoot $_.Name) -Force',
        '            }',
        '            $fromVer = ""; $toVer = ""',
        '            try { $fromVer = [string]((Get-Content -LiteralPath (Join-Path $appDir "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) } catch {}',
        '            try { $toVer = [string]((Get-Content -LiteralPath (Join-Path $stageRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json).version) } catch {}',
        '            $epoch = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()',
        '            $probation = @{ from = $fromVer; to = $toVer; at = $epoch; dirs = @($saved) } | ConvertTo-Json -Compress',
        '            [System.IO.File]::WriteAllText((Join-Path $rbDir "probation.json"), $probation, (New-Object System.Text.UTF8Encoding($false)))',
        '            Write-Log ("Versao anterior guardada para rollback (" + $fromVer + " -> " + $toVer + "): " + ($saved -join ", "))',
        '            $rbReady = $true',
        '        }',
        '    } catch {',
        '        Remove-Item -LiteralPath $rbDir -Recurse -Force -ErrorAction SilentlyContinue',
        '        throw ("Nao deu para guardar a versao atual, nada foi alterado: " + $_.Exception.Message)',
        '    }',
        '',
        '    # 3. Atualiza somente subpastas de codigo/runtime (JAMAIS faz /MIR na raiz para preservar .pokebot-*)',
        '    $changing = $true',
        `    foreach ($sub in @(${psList(mirrorDirs)})) {`,
        '        $sDir = Join-Path $stageRoot $sub',
        '        if (Test-Path -LiteralPath $sDir) {',
        '            $dDir = Join-Path $appDir $sub',
        '            New-Item -ItemType Directory -Path $dDir -Force | Out-Null',
        '            $null = robocopy $sDir $dDir /MIR /R:6 /W:1 /NFL /NDL /NJH /NJS /NC /NS',
        '            if ($LASTEXITCODE -ge 8) { throw "Falha ao atualizar pasta $sub (robocopy exit $LASTEXITCODE)" }',
        '            Write-Log "Atualizado: $sub"',
        '        }',
        '    }',
        '',
        ...(copyDirs.length ? [
            '    # 3b. Pastas que recebem arquivos novos sem apagar os que só existem no pacote da Release',
            `    foreach ($sub in @(${psList(copyDirs)})) {`,
            '        $sDir = Join-Path $stageRoot $sub',
            '        if (Test-Path -LiteralPath $sDir) {',
            '            $dDir = Join-Path $appDir $sub',
            '            New-Item -ItemType Directory -Path $dDir -Force | Out-Null',
            '            $null = robocopy $sDir $dDir /E /R:6 /W:1 /NFL /NDL /NJH /NJS /NC /NS',
            '            if ($LASTEXITCODE -ge 8) { throw "Falha ao atualizar pasta $sub (robocopy exit $LASTEXITCODE)" }',
            '            Write-Log "Atualizado (sem apagar): $sub"',
            '        }',
            '    }',
            '',
        ] : []),
        '    # 4. Atualiza arquivos soltos da raiz (bloqueando qualquer nome .pokebot-*, .git*, .env*)',
        '    Get-ChildItem -LiteralPath $stageRoot -File -Force | ForEach-Object {',
        '        if ($_.Name -match "^\\.pokebot-|^\\.git|^\\.env") { return }',
        '        $dst = Join-Path $appDir $_.Name',
        '        for ($try = 1; $try -le 6; $try++) {',
        '            try {',
        '                Copy-Item -LiteralPath $_.FullName -Destination $dst -Force',
        '                break',
        '            } catch {',
        '                if ($try -eq 6) { throw }',
        '                Start-Sleep -Milliseconds 600',
        '            }',
        '        }',
        '    }',
        '    Write-Log "Arquivos da raiz atualizados com sucesso."',
        '',
        '    # 5. Reabre o Nexo PokeBot atualizado',
        '    Start-App',
        '} catch {',
        '    Write-Log ("ERRO: " + $_.Exception.Message)',
        '    # Se restaurar tambem falhar, a copia fica guardada e o launcher tenta de novo ao abrir',
        '    if ($changing -and $rbReady) { try { Restore-Previous } catch { Write-Log ("ERRO ao restaurar: " + $_.Exception.Message) } }',
        '    try { Start-App } catch { Write-Log ("ERRO ao reabrir: " + $_.Exception.Message) }',
        '    exit 1',
        '} finally {',
        '    Start-Sleep -Milliseconds 500',
        '    if ($tempRoot -and (Test-Path -LiteralPath $tempRoot)) {',
        '        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue',
        '    }',
        '}',
        '',
    ].join('\r\n');
}

/**
 * Confere, antes de baixar, se dá para gravar na pasta do app e se há espaço (cópia da versão atual + nova).
 * @returns {string|null} Motivo em português, ou null quando pode seguir.
 */
export function updateBlocker({ rootDir, assetSize = 0, tempDir = tmpdir(), statfs = statfsSync }) {
    const probe = join(rootDir, `.pokebot-write-test-${process.pid}`);
    try {
        writeFileSync(probe, '1');
        rmSync(probe, { force: true });
    } catch {
        return 'O Windows não deixou gravar na pasta do Nexo. Confira a permissão da pasta ou o antivírus.';
    }
    const need = Math.max(0, Number(assetSize) || 0) * 4;
    for (const dir of [rootDir, tempDir]) {
        let free;
        try { const s = statfs(dir); free = Number(s.bavail) * Number(s.bsize); } catch { continue; }
        if (free < need) {
            const mb = (n) => Math.ceil(n / 1024 / 1024);
            return `Falta espaço em disco para atualizar: precisa de ${mb(need)} MB e há ${mb(free)} MB livres.`;
        }
    }
    return null;
}

/**
 * Baixa um arquivo com callback de progresso.
 * Se a conexao ficar parada (sem bytes por `stallMs`), aborta e retoma de onde parou (Range),
 * ate `retries` vezes, em vez de ficar travada para sempre.
 * @param {string} url URL HTTPS do arquivo.
 * @param {string} destPath Caminho de destino.
 * @param {object} [options] Opcoes de download.
 */
export async function downloadFileWithProgress(url, destPath, options = {}) {
    if (!/^https:\/\//i.test(String(url || ''))) {
        throw new Error('Download da atualizacao exige endereco https.');
    }
    const fetchImpl = options.fetchImpl || fetch;
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const stallMs = Number(options.stallMs) > 0 ? Number(options.stallMs) : 30_000;
    const retries = Number.isInteger(options.retries) && options.retries >= 0 ? options.retries : 5;
    mkdirSync(dirname(destPath), { recursive: true });
    let downloadedBytes = 0;
    let totalBytes = Number(options.expectedSize || 0);
    let lastEmit = 0;

    const emitProgress = (force = false) => {
        const now = Date.now();
        if (!force && now - lastEmit < 150) return;
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
        onProgress({ phase: 'downloading', downloadedBytes, totalBytes, percent });
    };

    for (let attempt = 0; ; attempt++) {
        const ctrl = new AbortController();
        const onUserAbort = () => ctrl.abort();
        if (options.signal) {
            if (options.signal.aborted) throw new Error('Download cancelado.');
            options.signal.addEventListener('abort', onUserAbort, { once: true });
        }
        let stalled = false;
        let timer = null;
        const arm = () => {
            clearTimeout(timer);
            timer = setTimeout(() => { stalled = true; ctrl.abort(); }, stallMs);
        };
        let out = null;
        let outErr = null;
        let reader = null;
        try {
            arm();
            const headers = { 'User-Agent': 'Nexo-PokeBot-Updater' };
            if (downloadedBytes > 0) headers.Range = `bytes=${downloadedBytes}-`;
            const res = await fetchImpl(url, { redirect: 'follow', headers, signal: ctrl.signal });
            if (res.url && /^http:/i.test(String(res.url))) {
                throw new Error('Redirecionamento inseguro (http) ao baixar atualizacao.');
            }
            if (!res.ok) throw new Error(`Falha ao baixar atualizacao (HTTP ${res.status}).`);
            let resumed = downloadedBytes > 0 && res.status === 206;
            const len = Number(res.headers?.get?.('content-length') || 0);
            if (resumed) {
                const cr = String(res.headers?.get?.('content-range') || '');
                const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)\s*$/i.exec(cr);
                if (!m || Number(m[1]) !== downloadedBytes) {
                    resumed = false;
                    downloadedBytes = 0; // servidor retornou Range inesperado: recomeca do zero
                    if (len > 0) totalBytes = len;
                } else if (m[3] !== '*') {
                    totalBytes = Number(m[3]);
                }
            } else {
                if (downloadedBytes > 0) downloadedBytes = 0; // servidor ignorou o Range: recomeca
                if (len > 0) totalBytes = len;
            }
            out = createWriteStream(destPath, { flags: resumed ? 'a' : 'w' });
            out.on('error', (err) => { outErr = err; });
            if (res.body && typeof res.body.getReader === 'function') {
                reader = res.body.getReader();
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (outErr) throw outErr;
                    arm();
                    const chunk = Buffer.from(value);
                    downloadedBytes += chunk.length;
                    if (!out.write(chunk)) {
                        await new Promise((resDrain, rejDrain) => {
                            if (outErr) { rejDrain(outErr); return; }
                            const onDrain = () => { out.removeListener('error', onErr); resDrain(); };
                            const onErr = (e) => { out.removeListener('drain', onDrain); rejDrain(e); };
                            out.once('drain', onDrain);
                            out.once('error', onErr);
                        });
                    }
                    emitProgress(false);
                }
            } else {
                const buf = Buffer.from(await res.arrayBuffer());
                downloadedBytes += buf.length;
                out.write(buf);
            }
            if (outErr) throw outErr;
            clearTimeout(timer);
            await new Promise((resEnd, rejEnd) => {
                out.once('error', rejEnd);
                out.end(resEnd);
            });
            if (totalBytes > 0 && downloadedBytes < totalBytes) {
                throw new Error('Download incompleto (conexao encerrada antes do fim).');
            }
            emitProgress(true);
            return { downloadedBytes, totalBytes: totalBytes || downloadedBytes };
        } catch (err) {
            clearTimeout(timer);
            if (reader) {
                await reader.cancel?.().catch(() => {});
            }
            if (out && !out.closed && !out.destroyed) {
                // end() grava o que ainda está na fila antes de fechar; destroy() descartaria esses bytes
                // e a retomada pediria um Range além do que existe no disco (arquivo final corrompido).
                await new Promise((r) => {
                    const done = () => {
                        out.off?.('error', done);
                        out.off?.('close', done);
                        r();
                    };
                    out.once('error', done);
                    out.once('close', done);
                    if (outErr) out.destroy(); else out.end();
                });
            }
            // Retoma do que está de fato no disco, não do que foi contado.
            if (downloadedBytes > 0) {
                try { downloadedBytes = statSync(destPath).size; } catch { downloadedBytes = 0; }
            }
            if (options.signal?.aborted) throw new Error('Download cancelado.');
            const retryable = stalled || /incompleto|terminated|fetch failed|aborted|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket/i.test(`${err?.message} ${err?.cause?.code || ''}`);
            if (!retryable || attempt >= retries) {
                throw stalled ? new Error('Download parou de responder. Verifique a conexao e tente de novo.') : err;
            }
            await new Promise((r) => setTimeout(r, Math.min(4000, 500 * (attempt + 1))));
        } finally {
            clearTimeout(timer);
            options.signal?.removeEventListener?.('abort', onUserAbort);
        }
    }
}
/** Baixa a assinatura (texto pequeno em base64). Recusa resposta grande para não encher a memória. */
async function fetchSignatureText(url, fetchImpl, signal) {
    if (!/^https:\/\//i.test(String(url || ''))) throw new Error('Assinatura da atualização sem endereço https.');
    const res = await fetchImpl(url, { redirect: 'follow', headers: { 'User-Agent': 'Nexo-PokeBot-Updater' }, signal });
    if (res?.url && /^http:/i.test(String(res.url))) {
        throw new Error('Redirecionamento inseguro (http) ao baixar assinatura.');
    }
    if (!res?.ok) throw new Error(`Falha ao baixar a assinatura da atualização (HTTP ${res?.status}).`);
    const maxBytes = 1024;
    const declaredLen = Number(res.headers?.get?.('content-length') || 0);
    if (declaredLen > maxBytes) throw new Error('Assinatura da atualização inválida (grande demais).');
    let text;
    if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const buf = Buffer.from(value);
                total += buf.length;
                if (total > maxBytes) {
                    await reader.cancel?.().catch(() => {});
                    throw new Error('Assinatura da atualização inválida (grande demais).');
                }
                chunks.push(buf);
            }
        } finally {
            reader.releaseLock?.();
        }
        text = Buffer.concat(chunks).toString('utf8');
    } else {
        text = String(await res.text());
        if (text.length > maxBytes) throw new Error('Assinatura da atualização inválida (grande demais).');
    }
    return text.trim();
}

/**
 * Confere se o ZIP baixado foi assinado pelo dono para esta tag. Lança erro se não foi.
 * @param {{ zipPath: string, releaseInfo: object, fetchImpl?: typeof fetch, signal?: AbortSignal, publicKey?: string }} params
 */
export async function verifyDownloadedUpdate({ zipPath, releaseInfo, fetchImpl = fetch, signal, publicKey }) {
    const tag = String(releaseInfo?.tagName || '').trim();
    const sigUrl = releaseInfo?.asset?.sigUrl;
    if (!tag || !sigUrl) {
        throw new Error('Esta Release ainda não foi assinada pelo dono. A atualização não foi instalada.');
    }
    const [sha256, signature] = await Promise.all([sha256File(zipPath), fetchSignatureText(sigUrl, fetchImpl, signal)]);
    if (!verifyUpdateSignature({ tag, sha256, signature, ...(publicKey ? { publicKey } : {}) })) {
        throw new Error('Assinatura da atualização inválida: o pacote não foi instalado.');
    }
}

async function extractZipWindows(zipPath, extractDir, execFileImpl = execFileAsync) {
    mkdirSync(extractDir, { recursive: true });
    try {
        await execFileImpl('tar.exe', ['-xf', zipPath, '-C', extractDir], { windowsHide: true });
        return;
    } catch {
        // fallback para PowerShell Expand-Archive em sistemas sem tar.exe
    }
    const cmd = `Expand-Archive -LiteralPath '${escapePsSingle(zipPath)}' -DestinationPath '${escapePsSingle(extractDir)}' -Force`;
    await execFileImpl('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { windowsHide: true });
}

/**
 * Baixa, extrai, valida o pacote da Release e gera o script apply-update.ps1 pronto para executar.
 * @param {object} options Opcoes de staging.
 * @returns {Promise<{ ok: boolean, scriptPath: string, tempRoot: string, stageRoot: string, version: string }>}
 */
export async function downloadAndStageUpdate(options = {}) {
    const rootDir = resolve(options.rootDir || DEFAULT_APP_ROOT);
    const releaseInfo = options.releaseInfo;
    if (!releaseInfo?.asset?.downloadUrl) {
        throw new Error('Release nao contem um pacote ZIP do Nexo PokeBot para Windows.');
    }
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const stamp = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const tempRoot = join(tmpdir(), `nexo-update-${stamp}`);
    const rawZipName = basename(String(releaseInfo.asset.name || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const safeZipName = (rawZipName && rawZipName !== '.' && rawZipName !== '..') ? rawZipName : 'Nexo-PokeBot-update.zip';
    const zipPath = join(tempRoot, safeZipName);
    const extractDir = join(tempRoot, 'extracted');
    mkdirSync(tempRoot, { recursive: true });

    try {
        await downloadFileWithProgress(releaseInfo.asset.downloadUrl, zipPath, {
            fetchImpl: options.fetchImpl,
            expectedSize: releaseInfo.asset.size,
            signal: options.signal,
            onProgress,
        });
        // Só extrai e aplica o que o dono assinou. allowUnsigned existe apenas para o main-sync (opt-in, veja main-sync.mjs).
        if (options.allowUnsigned !== true) {
            await verifyDownloadedUpdate({
                zipPath,
                releaseInfo,
                fetchImpl: options.fetchImpl || fetch,
                signal: options.signal,
                publicKey: options.publicKey,
            });
        }
        onProgress({ phase: 'extracting', percent: 100 });
        await extractZipWindows(zipPath, extractDir, options.execFileImpl);
        const stageRoot = findExtractedAppRoot(extractDir);
        if (typeof options.prepareStage === 'function') await options.prepareStage(stageRoot);
        const launchExe = join(rootDir, 'Nexo PokeBot.exe');
        const scriptPath = join(tempRoot, 'apply-update.ps1');
        const scriptContent = buildWindowsApplyScript({
            stageRoot,
            appDir: rootDir,
            launchExe,
            waitPids: options.waitPids || [process.pid],
            tempRoot,
            ...(options.applyOptions || {}),
        });
        // UTF-8 com BOM para Windows PowerShell 5.1 interpretar acentos corretamente
        writeFileSync(scriptPath, `\uFEFF${scriptContent}`, 'utf8');
        onProgress({ phase: 'ready', percent: 100 });
        return {
            ok: true,
            scriptPath,
            tempRoot,
            stageRoot,
            version: releaseInfo.latestVersion || releaseInfo.tagName || '',
        };
    } catch (err) {
        rmSync(tempRoot, { recursive: true, force: true });
        throw err;
    }
}

/**
 * Monta o comando PowerShell que cria o processo do apply-update.ps1 via WMI (Win32_Process.Create).
 * O processo nasce filho do WmiPrvSE, fora da arvore e do Job Object do app: sobrevive ao app fechar.
 * @param {string} scriptPath Caminho do apply-update.ps1.
 * @returns {string}
 */
export function buildDetachedLaunchCommand(scriptPath) {
    const resolvedScript = resolve(scriptPath);
    if (/["\r\n]/.test(resolvedScript)) {
        throw new Error('Caminho invalido para o script de atualizacao.');
    }
    const cmdLine = `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${resolvedScript}"`;
    return [
        "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }",
        `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${escapePsSingle(cmdLine)}'; ProcessStartupInformation = $si }`,
        'if ($r.ReturnValue -ne 0) { exit 1 }',
        'Write-Output $r.ProcessId',
    ].join('; ');
}

/**
 * Dispara o script que aplica a atualizacao depois que o app fechar.
 * Antes era um spawn "detached", mas o PowerShell morria junto com o app (mesmo Job
 * Object do processo pai) e o update nunca era aplicado. Agora cria via WMI e so
 * cai no spawn se o WMI falhar.
 * @param {string} scriptPath Caminho do apply-update.ps1.
 * @param {object} [options] Opcoes (execFileImpl/spawnImpl para teste).
 * @returns {Promise<{ pid: number, method: 'wmi' | 'spawn' }>}
 */
export async function launchApplyUpdateScript(scriptPath, options = {}) {
    const execFileImpl = options.execFileImpl || execFileAsync;
    const spawnImpl = options.spawnImpl || spawn;
    try {
        const { stdout } = await execFileImpl(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', buildDetachedLaunchCommand(scriptPath)],
            { windowsHide: true, timeout: 20_000 }
        );
        const pid = Number.parseInt(String(stdout || '').trim().split(/\s+/).pop(), 10);
        if (Number.isFinite(pid) && pid > 0) return { pid, method: 'wmi' };
    } catch {
        // segue para o spawn
    }
    const child = spawnImpl(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
        { detached: true, stdio: 'ignore', windowsHide: true }
    );
    child.on?.('error', () => {});
    child.unref?.();
    return { pid: Number(child.pid) || 0, method: 'spawn' };
}

async function runCli() {
    const args = new Set(process.argv.slice(2));
    const apply = args.has('--apply');
    const force = args.has('--force');
    const info = await checkForUpdate({ rootDir: DEFAULT_APP_ROOT });
    if (!info.ok) {
        console.error(`[Nexo Updater] Erro: ${info.error}`);
        process.exit(1);
    }
    console.log(`[Nexo Updater] Instalado: v${info.currentVersion} | Ultima Release: v${info.latestVersion}`);
    if (!info.hasUpdate && !force) {
        console.log('[Nexo Updater] Voce ja esta na versao mais recente.');
        return;
    }
    if (!apply) {
        console.log(`[Nexo Updater] Nova versao disponivel: ${info.releaseUrl}`);
        return;
    }
    if (info.isGitRepo && !force) {
        console.log('[Nexo Updater] Pasta Git detectada (.git). Use "git pull" ou passe --force.');
        return;
    }
    const staged = await downloadAndStageUpdate({
        rootDir: DEFAULT_APP_ROOT,
        releaseInfo: info,
        waitPids: [process.pid],
        onProgress: (p) => {
            if (p.phase === 'downloading') {
                process.stdout.write(`\r[Nexo Updater] Baixando... ${p.percent}%`);
            } else if (p.phase === 'extracting') {
                process.stdout.write('\n[Nexo Updater] Extraindo pacote...\n');
            }
        },
    });
    console.log(`[Nexo Updater] Aplicando atualizacao para v${staged.version}...`);
    await launchApplyUpdateScript(staged.scriptPath);
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isCli) {
    runCli().catch((err) => {
        console.error(`[Nexo Updater] Falha: ${err?.message || err}`);
        process.exit(1);
    });
}
