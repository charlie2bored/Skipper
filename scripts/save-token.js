// Used by Skipper.exe: reads a bot token, checks it with Discord, and saves it to .env.
import { saveSetting } from '../src/env-file.js';

const answer = (line) => { console.log(`@${line}`); process.exit(0); };

let token = '';
for await (const chunk of process.stdin) token += chunk;
token = token.trim().replace(/^"|"$/g, '').replace(/^Bot\s+/i, '');
if (!/^https?:/i.test(token)) token = token.replace(/[^\w.-]/g, ''); // spaces, line breaks and invisible characters
// Pasted two or three times in a row? Use one copy.
for (const times of [2, 3]) {
  const one = token.slice(0, token.length / times);
  if (token && one.repeat(times) === token) { token = one; break; }
}

const dots = token.split('.').length - 1;
if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
  const bot = 'The token is on the Bot page (left menu): click Reset Token, then Copy.';
  answer(`badtoken ${/^\d{15,22}$/.test(token) ? `That's the Application ID. ${bot}`
    : /^[0-9a-f]{64}$/i.test(token) ? `That's the Public Key. ${bot}`
      : /^[\w-]{32}$/.test(token) ? `That's the Client Secret from the OAuth2 page. ${bot}`
        : /^https?:/i.test(token) ? `That's a web link. ${bot}`
          : `What you pasted has ${token.length} characters and ${dots} dots. A bot token has about 72 characters and 2 dots. ${bot}`}`);
}
let response;
try {
  response = await fetch('https://discord.com/api/v10/users/@me', { headers: { authorization: `Bot ${token}` }, signal: AbortSignal.timeout(15_000) });
} catch { answer('badtoken I couldn\'t reach Discord to check the token. Check your internet connection and try again.'); }
if (response.status === 401) answer('badtoken That looks like a token, but Discord says it\'s out of date. Click Reset Token on the Bot page again, click Copy, and paste the new one here.');
if (!response.ok) answer(`badtoken Discord couldn't check the token right now (error ${response.status}). Try again in a minute.`);
saveSetting('DISCORD_TOKEN', token);
answer('saved');
