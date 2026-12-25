// Lets the bot read your own private and collaborative Spotify playlists.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { config, ENV_FILE } from '../src/config.js';

const REDIRECT = 'http://127.0.0.1:8888/callback';
const { clientId, clientSecret } = config.spotify;
if (!clientId || !clientSecret) {
  console.error('Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to the .env file first. The README explains how.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const login = `https://accounts.spotify.com/authorize?${new URLSearchParams({
  client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, state,
  scope: 'playlist-read-private playlist-read-collaborative',
})}`;

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, REDIRECT);
  if (url.pathname !== '/callback') { response.writeHead(404).end(); return; }
  const finish = (message, code) => {
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end(message);
    console.log(message);
    server.close(() => process.exit(code));
  };
  if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) return finish('Spotify login was cancelled. Run the command again to retry.', 1);

  const reply = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: REDIRECT }),
  }).then((r) => r.json()).catch(() => ({}));
  if (!reply.refresh_token) return finish('Spotify didn\'t accept the login. Check the client ID and secret in .env, then try again.', 1);

  const text = fs.readFileSync(ENV_FILE, 'utf8');
  const line = `SPOTIFY_REFRESH_TOKEN=${reply.refresh_token}`;
  fs.writeFileSync(ENV_FILE, /^SPOTIFY_REFRESH_TOKEN=.*$/m.test(text) ? text.replace(/^SPOTIFY_REFRESH_TOKEN=.*$/m, () => line) : `${text}\n${line}\n`);
  finish('Spotify is connected. You can close this page and restart the bot.', 0);
});
server.listen(8888, '127.0.0.1', () => console.log(`Open this link and log in:\n\n${login}\n`));
server.on('error', (error) => { console.error(`Couldn't start the login page: ${error.message}`); process.exit(1); });
