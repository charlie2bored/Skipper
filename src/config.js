import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_FILE = path.join(ROOT, '.env');
export const BIN_DIR = path.join(ROOT, 'bin');
export const MODEL_DIR = path.join(ROOT, 'models');
export const DATA_DIR = process.env.SKIPPER_DATA_DIR || path.join(ROOT, 'data');

if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const clampVolume = (value) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;
};
const sources = (process.env.AUDIO_SOURCES || 'youtube,soundcloud')
  .split(',').map((s) => s.trim().toLowerCase()).filter((s) => ['youtube', 'soundcloud'].includes(s));

export const config = {
  token: process.env.DISCORD_TOKEN?.trim(),
  spotify: {
    clientId: process.env.SPOTIFY_CLIENT_ID?.trim(),
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET?.trim(),
    refreshToken: process.env.SPOTIFY_REFRESH_TOKEN?.trim(),
  },
  audioSources: sources.length ? sources : ['youtube', 'soundcloud'],
  defaultVolume: clampVolume(process.env.DEFAULT_VOLUME),
  cookies: process.env.YTDLP_COOKIES?.trim(),
  leaveWhenIdleMs: 5 * 60_000,
  leaveWhenAloneMs: 2 * 60_000,
};

export function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  // The bundled Linux build crashes when it looks up a website's address, so use the system's.
  if (process.platform === 'linux') return 'ffmpeg';
  try {
    const bundled = createRequire(import.meta.url)('ffmpeg-static');
    if (bundled && fs.existsSync(bundled)) return bundled;
  } catch { /* fall through to the system copy */ }
  return 'ffmpeg';
}

export const YTDLP_VERSION_FILE = path.join(BIN_DIR, 'yt-dlp-version.txt');

export function ytdlpPath() {
  if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
  if (process.platform !== 'win32') return path.join(BIN_DIR, 'yt-dlp');
  try {
    const version = fs.readFileSync(YTDLP_VERSION_FILE, 'utf8').trim();
    return path.join(BIN_DIR, `yt-dlp-${version}`, 'yt-dlp.exe');
  } catch { return path.join(BIN_DIR, 'yt-dlp.exe'); }
}

/** An error whose message is written for the person using the bot. */
export class UserError extends Error {}
