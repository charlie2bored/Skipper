/** @typedef {{title:string, artist:string, durationMs:number, url:string, source:string, playable:boolean, album?:string, image?:string, requestedBy?:string}} Track */

export const makeTrack = ({ title, artist, album, image, durationMs, url, source, playable = false }) => ({
  title: String(title || 'Unknown title').trim(),
  artist: String(artist || '').trim(),
  durationMs: Math.max(0, Math.round(Number(durationMs) || 0)),
  url: url || '',
  source,
  playable, // true when `url` itself can be streamed (YouTube, SoundCloud)
  ...(album ? { album: String(album).trim() } : {}),
  ...(/^https:\/\//.test(image ?? '') ? { image } : {}), // missing pictures are looked up later, in art.js
});

export function formatDuration(ms) {
  if (!ms) return '–:––';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export const trackLabel = (t) => (t.artist ? `${t.title} – ${t.artist}` : t.title);

export function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const words = (text) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

// Versions people rarely mean unless they asked for them.
const UNWANTED = ['live', 'cover', 'karaoke', 'remix', 'nightcore', 'slowed', 'sped', 'reverb', '8d', 'instrumental', 'reaction', 'tutorial', 'lesson', 'mashup', 'bass', 'hour', 'hours', 'loop'];

/** Ranks search results by how likely each is to be the actual song. */
export function rankMatches(wanted, candidates) {
  const wantTitle = words(wanted.title.replace(/[([].*?(feat|ft|with|remaster).*?[)\]]/gi, ''));
  const wantArtist = words(wanted.artist);
  const wantAll = new Set([...words(wanted.title), ...wantArtist]);
  const covered = (need, have) => (need.length ? need.filter((w) => have.has(w)).length / need.length : 0);

  const score = (candidate, position) => {
    const have = new Set([...words(candidate.title), ...words(candidate.artist)]);
    let points = covered(wantTitle, have) * 50 + covered(wantArtist, have) * 25 - position;
    if (wanted.durationMs && candidate.durationMs) {
      const off = Math.abs(wanted.durationMs - candidate.durationMs) / 1000;
      points += off <= 3 ? 25 : off <= 10 ? 15 : off <= 30 ? 0 : -30;
    }
    if (/ - topic$/i.test(candidate.artist)) points += 8;
    if (/official audio/i.test(candidate.title)) points += 5;
    for (const word of UNWANTED) if (have.has(word) && !wantAll.has(word)) points -= 25;
    return points;
  };
  return candidates
    .map((candidate, i) => ({ candidate, points: score(candidate, i) }))
    .sort((a, b) => b.points - a.points)
    .map(({ candidate }) => candidate);
}
