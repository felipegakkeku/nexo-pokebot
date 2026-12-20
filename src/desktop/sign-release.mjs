// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
// Assina e publica uma Release (rodar na máquina do dono, nunca no CI).
//
// Fluxo: o workflow "release" gera o ZIP e deixa a Release como RASCUNHO (invisível para o auto-update).
// Este script baixa o ZIP do rascunho, mostra tag e SHA-256, assina com a chave privada local e só então
// sobe o .sig e publica. A chave privada nunca fica no GitHub: quem invadir a conta ou o repositório
// não consegue fabricar uma atualização que os apps aceitem.
//
// Uso: npm run sign-release -- v1.0.27 [--key caminho.pem] [--yes]
// Chave padrão: %USERPROFILE%\.nexo-signing\update-private.pem (ou a variável NEXO_SIGNING_KEY).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { DEFAULT_UPDATE_REPO } from './updater.mjs';
import { sha256File, signUpdate, verifyUpdateSignature } from './update-signature.mjs';

function resolveGithubToken() {
    const envToken = String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
    if (envToken) return envToken;
    try {
        const cliToken = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (cliToken) return cliToken;
    } catch { /* fallback abaixo */ }
    throw new Error('Token GitHub não encontrado. Rode `gh auth login` ou defina GH_TOKEN.');
}

async function ghFetch(url, token, { method = 'GET', accept = 'application/vnd.github+json', contentType, body, redirect = 'follow', timeoutMs = 30_000 } = {}) {
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'nexo-pokebot-signer',
    };
    if (contentType) headers['Content-Type'] = contentType;
    const res = await fetch(url, { method, headers, body, redirect, signal: AbortSignal.timeout(timeoutMs) });
    return res;
}

async function ghJson(url, token, opts = {}) {
    const res = await ghFetch(url, token, opts);
    const txt = await res.text();
    let parsed = null;
    try { parsed = txt ? JSON.parse(txt) : null; } catch { /* texto simples */ }
    if (!res.ok) {
        const msg = parsed?.message || txt || `HTTP ${res.status}`;
        throw new Error(`GitHub API ${res.status}: ${msg}`);
    }
    return parsed;
}

async function downloadReleaseAsset(assetId, repo, token, destPath) {
    const url = `https://api.github.com/repos/${repo}/releases/assets/${assetId}`;
    const res = await ghFetch(url, token, { accept: 'application/octet-stream', redirect: 'manual' });
    let binRes = res;
    if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || !/^https:\/\//i.test(loc)) throw new Error('Redirecionamento invalido ou sem https ao baixar asset.');
        binRes = await fetch(loc, { headers: { 'User-Agent': 'nexo-pokebot-signer' }, signal: AbortSignal.timeout(300_000) });
    }
    if (!binRes.ok) throw new Error(`Falha ao baixar asset (${binRes.status}).`);
    const buf = Buffer.from(await binRes.arrayBuffer());
    writeFileSync(destPath, buf);
}

async function main() {
    const argv = process.argv.slice(2);
    const flag = (name) => argv.includes(name);
    const valueOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
    const tag = argv.find((a, i) => /^v\d+\.\d+\.\d+$/.test(a) && argv[i - 1] !== '--key') || '';
    if (!tag) throw new Error('Informe a tag da Release, ex.: npm run sign-release -- v1.0.27');

    const keyPath = valueOf('--key') || process.env.NEXO_SIGNING_KEY || join(homedir(), '.nexo-signing', 'update-private.pem');
    if (!existsSync(keyPath)) throw new Error(`Chave privada não encontrada em ${keyPath}`);
    const privateKeyPem = readFileSync(keyPath, 'utf8');
    const token = resolveGithubToken();

    const repo = DEFAULT_UPDATE_REPO;
    const releases = await ghJson(`https://api.github.com/repos/${repo}/releases?per_page=30`, token);
    const rel = Array.isArray(releases) ? releases.find((r) => r?.tag_name === tag) : null;
    if (!rel) {
        const owner = repo.split('/')[0];
        let hint = '';
        try {
            const me = await ghJson('https://api.github.com/user', token);
            if (me?.login && me.login.toLowerCase() !== owner.toLowerCase()) {
                hint = ` Conta ativa no gh: "${me.login}" (esperada: "${owner}"). Se a release ainda for rascunho, rode: gh auth switch -u ${owner}`;
            }
        } catch { /* diagnostico opcional */ }
        throw new Error(`Release ${tag} não encontrada em ${repo}.${hint}`);
    }

    const zip = (rel.assets || []).find((a) => /^Nexo-PokeBot-.*\.zip$/i.test(a.name));
    if (!zip) throw new Error('A Release não tem o pacote Nexo-PokeBot-*.zip. O workflow terminou?');
    const sigName = `${zip.name}.sig`;

    const work = mkdtempSync(join(tmpdir(), 'nexo-sign-'));
    try {
        const zipPath = join(work, basename(zip.name));
        await downloadReleaseAsset(zip.id, repo, token, zipPath);
        const sha256 = await sha256File(zipPath);
        const commitObj = await ghJson(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(tag)}`, token);
        const tagCommit = String(commitObj?.sha || '').trim();

        console.log(`Release:  ${tag}${rel.draft ? ' (rascunho)' : ' (já publicada)'}`);
        console.log(`Commit:   ${tagCommit}`);
        console.log(`Pacote:   ${zip.name} (${(statSync(zipPath).size / 1048576).toFixed(1)} MB)`);
        console.log(`SHA-256:  ${sha256}`);

        if (!flag('--yes')) {
            const rl = createInterface({ input: process.stdin, output: process.stdout });
            try {
                const ans = (await rl.question('Foi você quem gerou essa tag e esse commit é o esperado? Assinar? (s/N) ')).trim().toLowerCase();
                if (ans !== 's' && ans !== 'sim') throw new Error('Cancelado, nada foi assinado.');
            } finally {
                rl.close();
            }
        }

        const signature = signUpdate({ tag, sha256, privateKeyPem });
        if (!verifyUpdateSignature({ tag, sha256, signature })) {
            throw new Error('A assinatura gerada não confere com a chave pública do app (UPDATE_SIGNING_PUBLIC_KEY). Chave errada?');
        }

        const existingSig = (rel.assets || []).find((a) => a.name === sigName);
        if (existingSig) {
            const delRes = await ghFetch(`https://api.github.com/repos/${repo}/releases/assets/${existingSig.id}`, token, { method: 'DELETE' });
            if (!delRes.ok && delRes.status !== 404) throw new Error(`Falha ao remover ${sigName} anterior (${delRes.status}).`);
        }

        await ghJson(
            `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(sigName)}`,
            token,
            { method: 'POST', contentType: 'text/plain; charset=utf-8', body: `${signature}\n` },
        );

        let finalUrl = rel.html_url;
        if (rel.draft) {
            const published = await ghJson(`https://api.github.com/repos/${repo}/releases/${rel.id}`, token, {
                method: 'PATCH',
                contentType: 'application/json',
                body: JSON.stringify({ draft: false }),
            });
            finalUrl = published?.html_url || finalUrl;
        }
        console.log(`Assinada e publicada: ${finalUrl}`);
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

main().catch((err) => {
    console.error(`[sign-release] ${err?.message || err}`);
    process.exit(1);
});
