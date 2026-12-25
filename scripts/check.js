// Checks that everything the bot needs works on this computer. Run: node scripts/check.js
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { openAudio } from '../src/audio.js';
import { ffmpegPath, ROOT, ytdlpPath } from '../src/config.js';
import { loadLink, parseLink, resolveAudio, search } from '../src/sources/index.js';
import { parseCommand } from '../src/voice/intents.js';
import { installYtdlp } from '../src/ytdlp-install.js';
import { createSpeechDetector, loadTranscriber } from '../src/voice/transcriber.js';

const SPOKEN = {
  skip: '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',
  pause: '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',
};
const LOG = path.join(ROOT, 'check-results.txt');
fs.writeFileSync(LOG, '');
const say = (text) => { console.log(text); fs.appendFileSync(LOG, `${text}\r\n`); };
let failed = 0;
async function check(name, work) {
  const began = Date.now();
  try { say(`OK    ${name}: ${await work()} (${((Date.now() - began) / 1000).toFixed(1)}s)`); } catch (error) {
    failed++;
    say(`FAIL  ${name}: ${error.message.slice(-400)}`);
  }
}

async function hear(track) {
  const began = Date.now();
  const source = await resolveAudio(track);
  const found = Date.now() - began;
  let first;
  const audio = openAudio(source);
  let packets = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No sound. ${audio.problem()}`)), 20_000);
    audio.resource.playStream.on('data', () => { first ??= Date.now() - began; if (++packets === 250) { clearTimeout(timer); resolve(); } });
    audio.resource.playStream.on('end', () => { clearTimeout(timer); reject(new Error(`Stopped after ${packets / 50}s. ${audio.problem()}`)); });
  }).finally(() => audio.stop());
  return `found after ${(found / 1000).toFixed(1)}s, sound after ${(first / 1000).toFixed(1)}s, ${source.page}`;
}
const playlist = (url) => async () => {
  const { name, tracks } = await loadLink(parseLink(url));
  return `"${name}", ${tracks.length} songs, first is "${tracks[0].title}" by ${tracks[0].artist}`;
};
const wanted = { title: 'Mr. Brightside', artist: 'The Killers', durationMs: 222_000, playable: false, url: '', source: 'spotify' };

say(`Skipper check, ${process.platform} ${process.arch}, Node ${process.version}`);
await check('ffmpeg', () => {
  const run = spawnSync(ffmpegPath(), ['-version'], { encoding: 'utf8' });
  if (run.status !== 0) throw run.error ?? new Error(run.stderr);
  return run.stdout.split('\n')[0].slice(0, 60);
});
await check('Installing the newest yt-dlp', installYtdlp);
for (const turn of ['first', 'second']) {
  await check(`Starting yt-dlp, ${turn} time`, () => {
    const run = spawnSync(ytdlpPath(), ['--version'], { encoding: 'utf8' });
    if (run.status !== 0) throw run.error ?? new Error(run.stderr);
    return run.stdout.trim();
  });
}
for (const [want, mp3] of Object.entries(SPOKEN)) {
  await check(`Hearing "${want}"`, async () => {
    const { stdout } = spawnSync(ffmpegPath(), ['-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '16000', '-ac', '1', 'pipe:1'], { input: Buffer.from(mp3, 'base64'), maxBuffer: 1e8 });
    const samples = Float32Array.from({ length: stdout.length >> 1 }, (_, i) => stdout.readInt16LE(i * 2) / 32768);
    createSpeechDetector();
    const text = await (await loadTranscriber()).opinions(samples)[0]();
    if (parseCommand(text, { needsName: false })?.type !== want) throw new Error(`understood "${text}"`);
    return `understood "${text}"`;
  });
}
await check('Reaching Discord', async () => {
  const response = await fetch('https://discord.com/api/v10/gateway');
  if (!response.ok) throw new Error(`status ${response.status}`);
  return 'connected';
});
await check('Spotify playlist', playlist('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'));
await check('Apple Music playlist', playlist('https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb'));
await check('Apple Music album', playlist('https://music.apple.com/us/album/1/1440833098'));
await check('Deezer playlist', playlist('https://www.deezer.com/en/playlist/3155776842'));
await check('Playing a Spotify song', () => hear(wanted));
if (failed && !process.env.YOUTUBE_CLIENT) {
  say('      Trying other ways of asking YouTube...');
  const [track] = await search('The Killers Mr. Brightside', 'youtube').catch(() => []);
  for (const client of ['android_vr', 'web_safari', 'mweb', 'tv', 'web_embedded', 'ios']) {
    process.env.YOUTUBE_CLIENT = client;
    if (track) await check(`  YouTube as ${client}`, () => hear(track));
  }
  delete process.env.YOUTUBE_CLIENT;
}
await check('Searching YouTube', async () => (await search('never gonna give you up', 'youtube'))[0].title);
await check('Playing that song again', () => hear(wanted)); // the match is remembered, so this skips the search
await check('SoundCloud search and sound', async () => {
  const [track] = await search('lofi beats', 'soundcloud');
  if (!track) throw new Error('nothing found');
  return hear(track);
});
say(failed ? `${failed} check(s) failed.` : 'Everything works.');
process.exit(0);
