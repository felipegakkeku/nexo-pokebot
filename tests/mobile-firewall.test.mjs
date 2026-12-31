import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { buildAllowCommand, buildReadScript, createMobileFirewall, judgeFirewall } from '../src/desktop/mobile-firewall.mjs';

const EXE = 'C:\\Users\\Ana\\Programs\\Nexo PokeBot\\Nexo PokeBot.exe';
const PORT = 17899;
const PUBLIC = 4;
const net = (extra = {}) => ({ id: PUBLIC, on: true, blockAll: false, allowByDefault: false, ...extra });
const rule = (extra = {}) => ({ allow: true, protocol: 6, profiles: PUBLIC, ports: '*', remote: '*', ...extra });
const judge = (profiles, rules = []) => judgeFirewall({ profiles, rules }, PORT);

test('judgeFirewall: sem regra de liberação o celular fica barrado, e bloqueio vence liberação', () => {
    assert.equal(judge([net()]), 'blocked');
    assert.equal(judge([net()], [rule()]), 'open');
    assert.equal(judge([net()], [rule(), rule({ allow: false })]), 'blocked');
    assert.equal(judge([net()], [rule({ remote: 'LocalSubnet' })]), 'open');
});

test('judgeFirewall: regra de outra rede, outra porta, UDP ou endereço específico não conta', () => {
    for (const other of [{ profiles: 2 }, { ports: '80,443' }, { protocol: 17 }, { remote: '10.1.1.1/255.255.255.255' }]) {
        assert.equal(judge([net()], [rule(other)]), 'blocked', JSON.stringify(other));
        assert.equal(judge([net()], [rule(), rule({ allow: false, ...other })]), 'open', JSON.stringify(other));
    }
    assert.equal(judge([net()], [rule({ ports: '80,17000-18000' })]), 'open');
});

test('judgeFirewall: firewall desligado passa, recusa total não tem botão e leitura vazia não acusa ninguém', () => {
    assert.equal(judge([net({ on: false })]), 'open');
    assert.equal(judge([net({ allowByDefault: true })]), 'open');
    assert.equal(judge([net({ blockAll: true })], [rule()]), 'locked');
    assert.equal(judge([]), 'unknown');
    assert.equal(judgeFirewall(null, PORT), 'unknown');
});

test('comando de administrador: sem aspas duplas, caminho não escapa do texto e libera só a rede local', () => {
    const cmd = buildAllowCommand("C:\\Users\\D'Ávila\u2019; calc\\Nexo.exe");
    assert.ok(!cmd.includes('"'));
    assert.ok(cmd.includes("$exe='C:\\Users\\D''Ávila\u2019\u2019; calc\\Nexo.exe'"));
    assert.match(cmd, /-RemoteAddress LocalSubnet/);
    assert.match(cmd, /-Protocol TCP/);
    // Regra alheia é desligada, nunca apagada; só a nossa, pelo nome fixo, é recriada.
    assert.equal(cmd.match(/Remove-NetFirewallRule/g).length, 1);
    assert.match(cmd, /-Name 'NexoPokeBot-Celular' -ErrorAction SilentlyContinue \| Remove-NetFirewallRule/);
});

function fakeWindows({ rules = [], allowError = null, addsRule = true } = {}) {
    const calls = { read: 0, allow: 0 };
    const run = async (script, opts) => {
        if (!script.includes('RunAs')) {
            calls.read += 1;
            return JSON.stringify({ profiles: [net()], rules });
        }
        calls.allow += 1;
        assert.match(opts.env.NEXO_FIREWALL_ARGS, /^-NoProfile -NonInteractive -Command ".*"$/);
        if (allowError) throw allowError;
        if (addsRule) rules.push(rule({ remote: 'LocalSubnet' }));
        return '';
    };
    return { calls, run };
}

test('allow: só diz que liberou depois de reler a regra no Windows', async () => {
    const good = fakeWindows();
    const fw = createMobileFirewall({ exePath: EXE, platform: 'win32', run: good.run });
    assert.equal(await fw.check(PORT), 'blocked');
    const [a, b] = await Promise.all([fw.allow(PORT), fw.allow(PORT)]);
    assert.deepEqual(a, { ok: true, status: 'open', reason: '' });
    assert.equal(a, b);
    assert.equal(good.calls.allow, 1, 'dois cliques não abrem duas perguntas do Windows');

    const company = fakeWindows({ addsRule: false });
    assert.equal((await createMobileFirewall({ exePath: EXE, platform: 'win32', run: company.run }).allow(PORT)).reason, 'still-blocked');

    const no = fakeWindows({ allowError: Object.assign(new Error('x'), { code: 5 }) });
    const denied = await createMobileFirewall({ exePath: EXE, platform: 'win32', run: no.run }).allow(PORT);
    assert.deepEqual(denied, { ok: false, status: 'blocked', reason: 'denied' });
});

test('refresh: a tela pede a cada 2 s, mas o Windows só é consultado a cada 10 s barrado e 60 s liberado', async () => {
    let clock = 0;
    const win = fakeWindows();
    const fw = createMobileFirewall({ exePath: EXE, platform: 'win32', run: win.run, now: () => clock });
    const tick = async (at) => {
        clock = at;
        fw.refresh(PORT);
        await new Promise((r) => { setImmediate(r); });
        return win.calls.read;
    };
    assert.equal(await tick(0), 1);
    assert.equal(await tick(9_000), 1);
    assert.equal(await tick(10_000), 2);
    await fw.allow(PORT);
    const after = win.calls.read;
    assert.equal(await tick(60_000), after);
    assert.equal(await tick(70_000), after + 1);
});

test('fora do Windows ou sem conseguir ler, não mostra aviso', async () => {
    const never = () => assert.fail('não deveria rodar nada');
    assert.equal(await createMobileFirewall({ exePath: EXE, platform: 'linux', run: never }).check(PORT), 'open');
    const broken = createMobileFirewall({ exePath: EXE, platform: 'win32', run: async () => { throw new Error('sem PowerShell'); } });
    assert.equal(await broken.check(PORT), 'unknown');
});

test('Windows de verdade: a leitura funciona sem administrador e o comando de liberar é PowerShell válido', { skip: process.platform !== 'win32' }, async () => {
    const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true });
    const facts = JSON.parse(ps(buildReadScript(EXE)));
    assert.ok(Array.isArray(facts.profiles) && Array.isArray(facts.rules));
    const errors = ps(`$e=$null; [void][Management.Automation.Language.Parser]::ParseInput(@'\n${buildAllowCommand(EXE)}\n'@, [ref]$null, [ref]$e); $e.Count`);
    assert.equal(errors.trim(), '0');
});
