// SPDX-License-Identifier: AGPL-3.0-only
// Entrada do bundle nodejs-mobile (Android APK): main.mjs. Sobe o daemon mobile em loopback.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const script = String(process.argv[1] || '').replace(/\\/g, '/');

if (script.endsWith('/main.mjs') || script === 'main.mjs') {
    process.env.NEXO_APP_ROOT = process.env.NEXO_APP_ROOT || resolve(HERE);
    process.env.NEXO_NO_LEGACY_MIGRATE = process.env.NEXO_NO_LEGACY_MIGRATE || '1';
    const host = process.env.NEXO_MOBILE_HOST || '127.0.0.1';
    const port = process.env.NEXO_MOBILE_PORT || '17899';
    const { runMobileDaemonCli } = await import('./mobile-daemon.mjs');
    await runMobileDaemonCli(['--host', host, '--port', String(port), ...process.argv.slice(2)], process.env);
}
