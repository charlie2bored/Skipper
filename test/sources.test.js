import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { config } from '../src/config.js';
import { loadLink, parseLink } from '../src/sources/index.js';
import { rankMatches } from '../src/tracks.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const asked = [];
function answer(routes) {
  asked.length = 0;
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const route = Object.entries(routes).find(([start]) => String(url).startsWith(start));
    if (!route) throw new Error(`Unexpected request to ${url}`);
    const [status, body, headers] = route[1];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  };
}
const load = (text) => loadLink(parseLink(text));

test('recognises links', () => {
  assert.equal(parseLink('never gonna give you up'), null);
  assert.equal(parseLink('<https://youtu.be/abc>').hostname, 'youtu.be');
  assert.equal(parseLink('spotify:playlist:37i9').pathname, '/playlist/37i9');
});

test('refuses links to anywhere else', async () => {
  for (const bad of ['http://localhost:8080/', 'http://169.254.169.254/', 'https://notspotify.com/playlist/1', 'https://spotify.com.evil.example/playlist/1']) {
    await assert.rejects(load(bad), /I know Spotify/, bad);
  }
  answer({ 'https://spotify.link/': [302, '', { location: 'http://127.0.0.1/' }] });
  await assert.rejects(load('https://spotify.link/xyz'), /short link/);
});

const embed = (entity) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></html>`;

test('Spotify without keys reads the public player', async () => {
  answer({ 'https://open.spotify.com/embed/playlist/abc': [200, embed({ name: 'Mix', trackList: [
    { title: 'One', subtitle: 'A,\u00a0B', duration: 61000, uri: 'spotify:track:t1' }, { title: 'Two', subtitle: 'C', duration: 5000, uri: 'spotify:track:t2' },
  ] })] });
  const result = await load('https://open.spotify.com/intl-de/playlist/abc?si=1');
  assert.equal(result.name, 'Mix');
  assert.deepEqual(result.tracks[0], { title: 'One', artist: 'A, B', durationMs: 61000, url: 'https://open.spotify.com/track/t1', source: 'spotify', playable: false });
  assert.equal(result.tracks.length, 2);
});

test('Spotify with keys follows every page, and falls back when the API hides a playlist', async () => {
  Object.assign(config.spotify, { clientId: 'id', clientSecret: 'secret' });
  const item = (n, key = 'item') => ({ [key]: { name: `S${n}`, type: 'track', artists: [{ name: 'X' }], duration_ms: 1000, external_urls: { spotify: `https://open.spotify.com/track/${n}` } } });
  answer({
    'https://accounts.spotify.com/api/token': [200, { access_token: 't', expires_in: 3600 }],
    'https://api.spotify.com/v1/playlists/abc?fields=name': [200, { name: 'Long one' }],
    'https://api.spotify.com/v1/playlists/abc/items?limit=50': [200, { items: [item(1), { item: null }], next: 'https://api.spotify.com/v1/playlists/abc/items?offset=50' }],
    'https://api.spotify.com/v1/playlists/abc/items?offset=50': [200, { items: [item(2, 'track')], next: null }],
    'https://api.spotify.com/v1/playlists/editorial': [404, {}],
    'https://open.spotify.com/embed/playlist/editorial': [200, embed({ name: 'Hits', trackList: [{ title: 'Z', subtitle: 'Y', duration: 1, uri: 'spotify:track:z' }] })],
  });
  assert.deepEqual((await load('https://open.spotify.com/playlist/abc')).tracks.map((t) => t.title), ['S1', 'S2']);
  assert.equal((await load('https://open.spotify.com/playlist/editorial')).name, 'Hits');
  Object.assign(config.spotify, { clientId: undefined, clientSecret: undefined });
});

test('Apple Music songs, albums and playlists', async () => {
  const song = { kind: 'song', trackName: 'Love', artistName: 'B', trackTimeMillis: 140173, trackViewUrl: 'https://music.apple.com/us/song/1' };
  const page = [{ data: { seoData: { appleTitle: 'Road trip', ogSongs: [{ id: '7', attributes: { name: 'Drive', artistName: 'Q', durationInMillis: 1000, url: 'https://music.apple.com/us/song/7' } }] },
    sections: [{ itemKind: 'trackLockup', items: [
      { title: 'Drive', subtitleLinks: [{ title: 'Q' }], duration: 1000, contentDescriptor: { url: 'u', identifiers: { storeAdamID: '7' } } },
      { title: 'Go', subtitleLinks: [{ title: 'R' }], duration: 2000, contentDescriptor: { url: 'v', identifiers: { storeAdamID: '8' } } }] }] } }];
  answer({
    'https://itunes.apple.com/lookup?id=5&': [200, { results: [song] }],
    'https://itunes.apple.com/lookup?id=9&': [200, { results: [{ wrapperType: 'collection', collectionName: 'Album' }, song, song] }],
    'https://music.apple.com/gb/playlist/pl.u-1': [200, `<script type="application/json" id="serialized-server-data">${JSON.stringify(page)}</script>`],
  });
  assert.equal((await load('https://music.apple.com/us/album/x/9?i=5')).single, true);
  const album = await load('https://music.apple.com/us/album/x/9');
  assert.deepEqual([album.name, album.tracks.length], ['Album', 2]);
  const list = await load('https://music.apple.com/gb/playlist/road-trip/pl.u-1');
  assert.equal(list.name, 'Road trip');
  assert.deepEqual(list.tracks.map((t) => t.title), ['Drive', 'Go']);
  await assert.rejects(load('https://music.apple.com/library/playlist/p.abc'), /hasn't been shared/);
});

test('Deezer', async () => {
  answer({
    'https://api.deezer.com/playlist/3/tracks': [200, { data: [{ title: 'D', artist: { name: 'E' }, duration: 10, link: 'https://www.deezer.com/track/1' }] }],
    'https://api.deezer.com/playlist/3': [200, { title: 'Dz' }],
    'https://api.deezer.com/album/4': [200, { error: { code: 800 } }],
  });
  assert.equal((await load('https://www.deezer.com/en/playlist/3')).tracks[0].durationMs, 10000);
  await assert.rejects(load('https://www.deezer.com/album/4'), /Deezer couldn't/);
});

test('prefers the real song over covers and live versions', () => {
  const wanted = { title: 'Mr. Brightside', artist: 'The Killers', durationMs: 222_000 };
  const best = rankMatches(wanted, [
    { title: 'Mr. Brightside (Karaoke Version)', artist: 'Sing King', durationMs: 222_000 },
    { title: 'The Killers - Mr. Brightside (Live at Glastonbury)', artist: 'BBC', durationMs: 290_000 },
    { title: 'Mr. Brightside', artist: 'The Killers - Topic', durationMs: 223_000 },
  ])[0];
  assert.match(best.artist, /Topic/);
});

test('songs imported from a file get covers', async () => {
  const { parseList } = await import('../src/import-list.js');
  const { ensureArt } = await import('../src/art.js');
  // The columns TuneMyMusic writes.
  const tracks = parseList(Buffer.from('Track name,Artist name,Album,Playlist name,Type,ISRC,Apple - id\n"Love, Me",B,Al,Favorite Songs,Favorite,X1,55\nPlain,C,,Favorite Songs,Favorite,X2,\n'));
  assert.deepEqual(tracks.map((t) => [t.title, t.artist, t.source]), [['Love, Me', 'B', 'apple'], ['Plain', 'C', 'custom']]);
  answer({
    'https://itunes.apple.com/lookup?id=55&': [200, { results: [{ trackId: 55, trackName: 'Love, Me', trackTimeMillis: 180_000, artworkUrl100: 'https://is1.mzstatic.com/a/100x100bb.jpg' }] }],
    'https://api.deezer.com/search?': [200, { data: [{ duration: 200, album: { title: 'Found', cover_medium: 'https://e.dzcdn.net/c.jpg' } }] }],
  });
  assert.equal(await ensureArt(tracks), true);
  assert.deepEqual(tracks.map((t) => t.image), ['https://is1.mzstatic.com/a/300x300bb.jpg', 'https://e.dzcdn.net/c.jpg']);
  assert.equal(tracks[0].durationMs, 180_000);
  assert.deepEqual([tracks[1].album, tracks[1].durationMs], ['Found', 200_000]);
});
