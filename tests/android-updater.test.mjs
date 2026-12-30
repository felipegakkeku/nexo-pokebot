// SPDX-License-Identifier: AGPL-3.0-only
// O Kotlin só compila no GitHub. Aqui ficam as conferências que dá para fazer lendo os arquivos do projeto Android.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const MAIN = 'android/app/src/main';
const KOTLIN = join(MAIN, 'java/com/nexopokebot/mobile');
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const kt = (name) => read(join(KOTLIN, `${name}.kt`));

const rules = kt('UpdateRules');
const updater = kt('AppUpdater');
const activity = kt('MainActivity');
const pages = kt('NativePages');
const manifest = read(join(MAIN, 'AndroidManifest.xml'));

/** Regex escrita em Kotlin como texto comum, trazida para o JS. */
function kotlinRegex(source, name) {
    const raw = source.match(new RegExp(`val ${name} = Regex\\("(.+)"\\)`))?.[1];
    assert.ok(raw, `${name} não encontrada`);
    return new RegExp(raw.replace(/\\\\/g, '\\'));
}

/** Corpo de uma função a partir da assinatura, até a chave que a fecha no mesmo recuo. */
function body(source, signature) {
    const start = source.indexOf(signature);
    assert.ok(start >= 0, `${signature} não encontrada`);
    const indent = source.slice(source.lastIndexOf('\n', start) + 1, start).match(/^ */)[0];
    return source.slice(start, source.indexOf(`\n${indent}}\n`, start));
}

function assertOrder(text, ...parts) {
    let last = -1;
    for (const part of parts) {
        const at = text.indexOf(part, last + 1);
        assert.ok(at > last, `fora de ordem ou ausente: ${part}`);
        last = at;
    }
}

test('atualização do APK: tag, hash e versionCode seguem as mesmas regras do build', () => {
    const tag = kotlinRegex(rules, 'TAG_RE');
    const toCode = (raw) => {
        const m = tag.exec(raw);
        return m ? Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]) : 0;
    };
    assert.equal(toCode('v1.0.71'), 10071);
    assert.equal(toCode('2.3.4'), 20304);
    for (const bad of ['v1.0', 'v1.0.100', 'v1.0.71-beta', 'latest', 'v1.0.71/../x', '']) assert.equal(toCode(bad), 0, bad);
    assert.match(rules, /toLong\(\) \* 10_000 \+ parts\[2\]\.toLong\(\) \* 100 \+ parts\[3\]/);
    assert.match(read('android/app/build.gradle.kts'), /major \* 10000 \+ minor \* 100 \+ patch/);

    const digest = kotlinRegex(rules, 'DIGEST_RE');
    assert.ok(digest.test(`sha256:${'a'.repeat(64)}`));
    for (const bad of ['null', '', 'a'.repeat(64), `sha512:${'a'.repeat(64)}`, `sha256:${'a'.repeat(63)}`]) assert.ok(!digest.test(bad), bad);
});

test('atualização do APK: só o repositório do Nexo e só endereços do GitHub', () => {
    assert.match(rules, /REPO = "felipegakkeku\/nexo-pokebot"/);
    assert.match(rules, /ASSET_NAME = "nexo-pokebot-mobile\.apk"/);
    const hosts = [...rules.match(/DOWNLOAD_HOSTS = setOf\(([\s\S]*?)\)/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(hosts, ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
    assert.match(rules, /url\.protocol == "https"/);
    assert.match(rules, /url\.userInfo == null/);
    assert.ok(!/http:\/\//.test(rules + updater), 'nenhum endereço sem https');
    // Cada salto é conferido antes de abrir a conexão, e nenhuma conexão segue redirecionamento sozinha
    const fetchApk = body(updater, 'private fun fetchApk(');
    assertOrder(fetchApk, 'isDownloadUrl(address)', 'openConnection()', 'instanceFollowRedirects = false', 'address = URL(url, next)');
    const opened = updater.match(/openConnection\(\)/g).length;
    assert.equal(updater.match(/instanceFollowRedirects = false/g).length, opened);
    assert.equal(updater.match(/conn\.disconnect\(\)/g).length, opened);
});

test('atualização do APK: procura no máximo a cada 12 h, com ETag e espera crescente', () => {
    assert.match(rules, /CHECK_EVERY_MS = 12L \* 60 \* 60 \* 1000/);
    assert.match(rules, /RETRY_MIN_MS = 60L \* 60 \* 1000/);
    assert.match(updater, /If-None-Match/);
    const check = body(updater, 'private fun check(');
    assert.match(check, /now \+ UpdateRules\.CHECK_EVERY_MS/);
    assert.match(check, /now \+ UpdateRules\.retryDelayMs\(fails\)/);
    // O download automático que falhou também espera, para não gastar dados em laço
    assert.match(body(updater, 'private fun obtain('), /isDue\(System\.currentTimeMillis\(\), p\.getLong\(KEY_NEXT_DOWNLOAD/);
});

test('atualização do APK: tamanho, hash, pacote e assinatura antes de instalar', () => {
    assertOrder(body(updater, 'private fun download('), 'part.length() != release.size', 'sha256Of(part) != release.sha256', 'renameTo(apk)');
    const inspect = body(updater, 'private fun inspect(');
    for (const part of ['fresh.packageName == app.packageName', 'code == release.code', 'code > PackageInfoCompat', 'freshSigners != signersOf(installed)']) {
        assert.ok(inspect.includes(part), part);
    }
    const install = body(updater, 'private fun install(');
    assertOrder(install, 'inspect(app, apk, release)', 'blockText(p, release) != null) return', 'createSession(params)', 'hex(digest.digest()) != release.sha256', 'session.commit(');
    assert.match(install, /catch \(e: Exception\) \{\s+endSession\(app, p, id\)/);
    assert.match(body(updater, 'private fun endSession('), /abandonSession\(id\)/);
    assert.match(body(updater, 'private fun blockText('), /release\.sha256\.isEmpty\(\)/);
});

test('atualização do APK: não interrompe o farm e religa o que estava ligado', () => {
    assertOrder(body(rules, 'fun stepWhenReady('), 'appVisible -> Step.OFFER', 'farmRunning -> Step.WAIT_FARM', 'Step.SILENT', 'Step.NOTIFY');
    assert.match(updater, /putBoolean\(KEY_RESUME_FARM, NexoFarmService\.isRunning\(app\)\)/);
    assert.match(body(updater, 'fun onAppReplaced('), /if \(resumeFarm\) NexoFarmService\.start\(context\)/);
    const boot = kt('BootReceiver');
    assertOrder(boot, 'ACTION_MY_PACKAGE_REPLACED ->', 'NexoPushService.startIfConfigured(context)', 'AppUpdater.onAppReplaced(context)');
    assert.match(body(kt('NexoFarmService'), 'override fun onDestroy('), /ACTION_FARM_STOPPED[\s\S]*killProcess/);
});

test('atualização do APK: receiver fechado e PendingIntent mutável só para o instalador', () => {
    assert.match(manifest, /android:name="\.UpdateReceiver"\s+android:exported="false"/);
    assert.match(manifest, /REQUEST_INSTALL_PACKAGES/);
    assert.match(manifest, /UPDATE_PACKAGES_WITHOUT_USER_ACTION/);
    assert.ok(!manifest.includes('android.permission.CAMERA'), 'o painel não usa a câmera');
    assert.match(updater, /SDK_INT >= Build\.VERSION_CODES\.S\) \{\s+params\.setRequireUserAction/);
    const all = readdirSync(KOTLIN).map((file) => read(join(KOTLIN, file))).join('\n');
    assert.equal(all.match(/FLAG_MUTABLE/g).length, 1);
    assert.match(body(updater, 'private fun statusIntent('), /FLAG_MUTABLE[\s\S]*Intent\(app, UpdateReceiver::class\.java\)/);
});

test('telas do app: todo botão tem ponte, e só a tela do próprio app comanda a instalação', () => {
    const exposed = new Set([...activity.matchAll(/@JavascriptInterface\s+fun (\w+)\(/g)].map((m) => m[1]));
    for (const [, name] of pages.matchAll(/NexoAndroid\.(\w+)\(/g)) assert.ok(exposed.has(name), name);
    for (const name of ['getUpdateState', 'setAutoUpdate', 'setUpdateWifiOnly', 'checkAppUpdate', 'installAppUpdate', 'openReleasePage', 'closeAppUpdates']) {
        const at = activity.indexOf(`fun ${name}(`);
        assert.match(activity.slice(at, at + 160), /isTrustedLocalOnboardingUri\(readCurrentWebViewUri\(\)\)/, name);
    }
});

test('tela de atualizações mostra o estado e libera só os botões que valem', () => {
    const source = body(pages, 'fun updates()') + '\n';
    const [html, script] = [...source.matchAll(/"""([\s\S]*?)"""/g)].map((m) => m[1]);
    const calls = [];
    const state = {
        installed: '1.0.71', auto: true, wifiOnly: false, busy: false,
        text: 'A versão <b>1.0.72</b> está pronta', canInstall: true, openPage: false,
    };
    const dom = new JSDOM(`<body>${html}${script}</body>`, {
        runScripts: 'dangerously',
        beforeParse(win) {
            win.NexoAndroid = {
                getUpdateState: () => JSON.stringify(state),
                installAppUpdate: () => calls.push('install'),
                setAutoUpdate: (on) => calls.push(`auto:${on}`),
            };
        },
    });
    const $ = (id) => dom.window.document.getElementById(id);
    assert.equal($('installed').textContent, '1.0.71');
    assert.equal($('status').textContent, state.text, 'texto nunca vira HTML');
    assert.equal($('auto').checked, true);
    assert.equal($('wifiOnly').checked, false);
    assert.equal($('installBtn').classList.contains('hidden'), false);
    assert.equal($('pageBtn').classList.contains('hidden'), true);
    $('installBtn').click();
    $('auto').click();
    assert.deepEqual(calls, ['install', 'auto:false']);

    Object.assign(state, { auto: false, busy: true, canInstall: false, openPage: true });
    dom.window.nexoUpdateChanged();
    assert.equal($('installBtn').classList.contains('hidden'), true);
    assert.equal($('pageBtn').classList.contains('hidden'), false);
    assert.equal($('checkBtn').disabled, true);
    assert.equal($('wifiOnly').disabled, true);
    dom.window.close();
});

test('projeto Android: textos e recursos citados existem, sem travessão', () => {
    const strings = read(join(MAIN, 'res/values/strings.xml'));
    const names = new Set([...strings.matchAll(/<string name="(\w+)"/g)].map((m) => m[1]));
    const shortcuts = read(join(MAIN, 'res/xml/shortcuts.xml'));
    const files = readdirSync(KOTLIN).map((file) => join(KOTLIN, file));
    for (const file of files) {
        for (const [, name] of read(file).matchAll(/R\.string\.(\w+)/g)) assert.ok(names.has(name), `${name} em ${file}`);
    }
    for (const [, name] of shortcuts.matchAll(/@string\/(\w+)/g)) assert.ok(names.has(name), name);
    for (const [, name] of manifest.matchAll(/@xml\/(\w+)/g)) assert.ok(existsSync(join(MAIN, `res/xml/${name}.xml`)), name);
    assert.ok(shortcuts.includes(activity.match(/ACTION_UPDATES = "([^"]+)"/)[1]));
    const others = ['AndroidManifest.xml', 'res/values/strings.xml', 'res/xml/shortcuts.xml', 'res/xml/network_security_config.xml'];
    for (const file of [...files, ...others.map((name) => join(MAIN, name)), 'tests/android-updater.test.mjs']) {
        assert.equal(read(file).includes('\u2014'), false, file);
    }
});

test('APK publicado é o release, assinado pela chave fixa quando ela existe', () => {
    const gradle = read('android/app/build.gradle.kts');
    assert.match(body(gradle, 'release {'), /signingConfigs\.findByName\("nexo"\) \?: signingConfigs\.getByName\("debug"\)/);
    assert.match(body(gradle, 'release {'), /isMinifyEnabled = false/);
    for (const file of ['.github/workflows/android-apk.yml', '.github/workflows/release.yml']) {
        const yml = read(file);
        assert.match(yml, /gradle assembleRelease /, file);
        assert.match(yml, /apk\/release\/app-release\.apk/, file);
        assert.ok(!/assembleDebug|app-debug/.test(yml), file);
        // Trocar a chave deixa todo mundo sem atualização: as duas montagens conferem a mesma impressão digital
        assert.match(yml, /apksigner[\s\S]*?3f5cae0a4d5c086a69d4d31bfe7792cc920c25ada5204c0e756db59723834e4c/, file);
    }
});
