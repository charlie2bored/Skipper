import { UserError } from './config.js';
import { makeTrack } from './tracks.js';

const COLUMNS = {
  title: ['track name', 'name', 'title', 'song', 'song name', 'track', 'track title'],
  artist: ['artist name(s)', 'artist name', 'artist', 'artists', 'artist(s)'],
  album: ['album name', 'album', 'album title'],
  duration: ['track duration (ms)', 'duration (ms)', 'duration_ms', 'duration', 'time', 'total time', 'length'],
  appleId: ['apple - id', 'apple id', 'apple music id'],
  url: ['track uri', 'spotify uri', 'url', 'link', 'spotify - id'],
};

function splitRows(text, separator) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) { row.push(cell); cell = ''; } else if (c === '\n') { rows.push([...row, cell]); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some(Boolean));
}

function milliseconds(value, column) {
  if (/^\d+(:\d{1,2}){1,2}$/.test(value)) return value.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
  const n = Number(value) || 0;
  return column?.includes('ms') || n > 10_000 ? n : n * 1000; // iTunes writes seconds
}

/** Reads songs from an exported list: CSV, iTunes' tab-separated text, or lines like "Artist - Song". */
export function parseList(buffer) {
  const utf16 = (buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer.length > 3 && buffer[1] === 0 && buffer[3] === 0);
  const text = buffer.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const firstLine = text.split('\n', 1)[0];
  const separator = ['\t', ';', ','].find((s) => firstLine.includes(s));

  if (separator) {
    const [header, ...rows] = splitRows(text, separator);
    const names = header.map((h) => h.toLowerCase());
    const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, options]) => [key, options.map((o) => names.indexOf(o)).find((i) => i >= 0) ?? -1]));
    if (at.title >= 0) {
      return rows.filter((r) => r[at.title]).map((r) => {
        const id = r[at.url]?.match(/^(?:spotify:track:)?([A-Za-z0-9]{22})$/)?.[1];
        const apple = r[at.appleId]?.match(/^\d+$/)?.[0];
        const url = apple ? `https://music.apple.com/us/song/${apple}` : id ? `https://open.spotify.com/track/${id}` : /^https:\/\//.test(r[at.url] ?? '') ? r[at.url] : '';
        return makeTrack({
          title: r[at.title], artist: r[at.artist]?.replace(/;/g, ', '), album: r[at.album], url,
          durationMs: milliseconds(r[at.duration] ?? '', names[at.duration]), source: apple ? 'apple' : id ? 'spotify' : 'custom',
        });
      });
    }
  }
  const tracks = text.split('\n').map((l) => l.trim().replace(/^\d+[.)]\s+/, '')).filter(Boolean).map((line) => {
    const [artist, ...title] = line.split(/\s+[-–—]\s+/);
    return title.length ? makeTrack({ title: title.join(' - '), artist, source: 'custom' }) : makeTrack({ title: line, source: 'custom' });
  });
  if (!tracks.length || text.includes('\0')) throw new UserError('I couldn\'t find any songs in that file. Use a CSV or text file with one song per line.');
  return tracks;
}
