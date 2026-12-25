import { UserError } from '../config.js';
import { makeTrack } from '../tracks.js';
import { get, scriptJson } from './http.js';

/** Apple's picture addresses have blanks for the size: ".../{w}x{h}bb.{f}". */
const picture = (artwork) => (artwork?.dictionary ?? artwork)?.url
  ?.replace('{w}', '300').replace('{h}', '300').replace('{c}', 'bb').replace('{f}', 'jpg');

export const fromItunes = (song) => makeTrack({
  title: song.trackName,
  album: song.collectionName,
  image: song.artworkUrl100?.replace(/\/\d+x\d+(bb)?\./, '/300x300bb.'),
  artist: song.artistName,
  durationMs: song.trackTimeMillis,
  url: song.trackViewUrl,
  source: 'apple',
});

export async function lookup(ids, country, entity = 'song') {
  const query = new URLSearchParams({ id: ids, country, entity, limit: '200' });
  const response = await get(`https://itunes.apple.com/lookup?${query}`);
  if (!response.ok) throw new UserError('Apple Music isn\'t answering right now. Try again in a moment.');
  return (await response.json()).results ?? [];
}

/** Finds the song list in the data that every public Apple Music page carries. */
export function parsePlaylistPage(html) {
  const data = scriptJson(html, 'serialized-server-data');
  if (!data) return null;
  const songs = new Map();
  let name;
  let image;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node.appleTitle === 'string') { name ??= node.appleTitle; image ??= picture({ url: node.artworkUrl }); }
    // Page rows ("track lockups") and the catalog entries behind the page.
    const row = node.title && Array.isArray(node.subtitleLinks) && node.duration;
    const entry = node.attributes?.name && node.attributes?.artistName && node.attributes?.durationInMillis;
    if (row) {
      const url = node.contentDescriptor?.url ?? '';
      const id = String(node.contentDescriptor?.identifiers?.storeAdamID ?? url ?? node.title);
      if (!songs.has(id)) songs.set(id, makeTrack({
        title: node.title, artist: node.subtitleLinks.map((a) => a.title).join(', '),
        durationMs: node.duration, url, source: 'apple', image: picture(node.artwork),
        album: node.tertiaryLinks?.[0]?.title,
      }));
    } else if (entry) {
      const a = node.attributes;
      const id = String(node.id ?? a.url);
      if (!songs.has(id)) songs.set(id, makeTrack({
        title: a.name, artist: a.artistName, durationMs: a.durationInMillis, url: a.url, source: 'apple',
        album: a.albumName, image: picture(a.artwork),
      }));
    }
    Object.values(node).forEach(visit);
  };
  visit(data);
  name ??= html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/)?.[1];
  // The page only lists the start of a very long playlist, but it says how many songs there are.
  const total = Number((html.match(/<meta[^>]+content="[^"]*?([\d,.]+) songs?\b/i)?.[1] ?? '').replace(/[,.]/g, '')) || 0;
  return { name: name || 'Apple Music playlist', image, total, tracks: [...songs.values()] };
}

export async function loadApple(url) {
  const parts = url.pathname.split('/').filter(Boolean);
  const country = /^[a-z]{2}$/.test(parts[0]) ? parts.shift() : 'us';
  const [type] = parts;
  const id = parts.at(-1);
  const songId = url.searchParams.get('i') || (type === 'song' ? id : null);

  if (songId && /^\d+$/.test(songId)) {
    const song = (await lookup(songId, country)).find((r) => r.trackName);
    if (!song) throw new UserError('Apple Music couldn\'t find that song.');
    return { name: song.trackName, tracks: [fromItunes(song)], single: true };
  }
  if (type === 'album' && /^\d+$/.test(id)) {
    const results = await lookup(id, country);
    const tracks = results.filter((r) => r.kind === 'song').map(fromItunes);
    if (!tracks.length) throw new UserError('Apple Music couldn\'t find that album.');
    return { name: results[0].collectionName, image: tracks[0].image, tracks };
  }
  if (type === 'playlist' && /^pl\.[\w-]+$/.test(id)) {
    const response = await get(`https://music.apple.com/${country}/playlist/${id}`);
    const result = response.ok ? parsePlaylistPage(await response.text()) : null;
    if (result?.tracks.length) return { ...result, partial: result.total > result.tracks.length };
    throw new UserError('I couldn\'t read that Apple Music playlist. In Apple Music, open the playlist, turn on "Show on My Profile", then use Share > Copy Link.');
  }
  throw new UserError('I can open Apple Music songs, albums and shared playlists. That link is something else, or a playlist that hasn\'t been shared yet.');
}
