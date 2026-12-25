// One-time setup for the Skipper window inside Discord. Gives this computer a permanent web
// address with Tailscale Funnel, and shares only Skipper's own page on it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const PORT = Number(process.env.WINDOW_PORT) || 8790;
const PLACES = ['C:\\Program Files\\Tailscale\\tailscale.exe', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/bin/tailscale', '/usr/local/bin/tailscale'];
const tailscale = PLACES.find((p) => fs.existsSync(p));
const run = (args, show = false) => spawnSync(tailscale, args, { encoding: 'utf8', stdio: show ? 'inherit' : 'pipe', windowsHide: true });
const stop = (text) => { console.log(`\n${text}\n`); process.exit(1); };
const status = () => { try { return JSON.parse(run(['status', '--json']).stdout); } catch { return {}; } };

if (!tailscale) stop('Tailscale isn\'t installed yet. Get it from https://tailscale.com/download, sign in, then open this again.');
if (status().BackendState !== 'Running') {
  console.log('Sign in to Tailscale in the browser page that opens...');
  run(['up'], true);
  if (status().BackendState !== 'Running') stop('Tailscale isn\'t connected. Open Tailscale, sign in, then open this again.');
}

console.log('\nTurning on this computer\'s web address for Skipper.');
console.log('If a link appears below, open it, approve Funnel, and come back here.\n');
const funnel = run(['funnel', '--bg', String(PORT)], true);
if (funnel.status !== 0) stop('That didn\'t work. If it says "Access denied", right-click the file and choose "Run as administrator".');

const host = status().Self?.DNSName?.replace(/\.$/, '');
if (!host) stop('Tailscale didn\'t give this computer an address. In Tailscale\'s DNS settings, turn on MagicDNS, then open this again.');
if (process.platform === 'win32') spawnSync('clip', { input: host });

console.log('\n==============================================================');
console.log(`  Your address:  ${host}`);
console.log('==============================================================');
console.log(`${process.platform === 'win32' ? '  It\'s copied, so you can paste it.\n' : ''}
  In the Discord Developer Portal, open your Skipper app:
  1. Activities > Settings: turn on Enable Activities.
  2. Activities > URL Mappings: paste the address as the Target for "/", then save.
  3. Turn Skipper off and on again.
`);
