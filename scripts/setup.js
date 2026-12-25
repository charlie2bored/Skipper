import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { config, ENV_FILE, ffmpegPath, MODEL_DIR, ROOT, ytdlpPath } from '../src/config.js';
import { saveSetting } from '../src/env-file.js';
import { download, unpack } from '../src/download.js';
import { installYtdlp } from '../src/ytdlp-install.js';

const SPEECH = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2',
  sha256: '43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891',
  files: ['encoder_model.ort', 'decoder_model_merged.ort', 'tokens.txt', 'LICENSE'],
};
const DETECTOR = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
};
const onlyIfNeeded = process.argv.includes('--if-needed');

async function getSpeechModel() {
  fs.mkdirSync(MODEL_DIR, { recursive: true });
  await download(DETECTOR.url, path.join(MODEL_DIR, 'silero_vad.onnx'), DETECTOR.sha256, 'Speech detector (2 of 3)');
  const archive = path.join(MODEL_DIR, 'speech.tar.bz2');
  await download(SPEECH.url, archive, SPEECH.sha256, 'Speech model (106 MB, 3 of 3)');
  console.log('  Unpacking the speech model...');
  await unpack(archive, MODEL_DIR, SPEECH.files);
}

async function askForToken() {
  if (!process.stdin.isTTY) {
    console.log('Add your bot token to the .env file (DISCORD_TOKEN=...), then start the bot again.');
    if (!fs.existsSync(ENV_FILE)) saveSetting('DISCORD_TOKEN', '');
    process.exit(1);
  }
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\nPaste your Discord bot token. The README, step 2, shows where to get it.');
  const token = (await prompt.question(config.token ? 'Token (press Enter to keep the current one): ' : 'Token: ')).trim().replace(/^"|"$/g, '');
  prompt.close();
  if (!token && config.token) return;
  if (token.split('.').length !== 3) {
    console.error('That doesn\'t look like a bot token. It has three parts with dots between them. Run setup again to retry.');
    process.exit(1);
  }
  saveSetting('DISCORD_TOKEN', token);
  console.log('Saved to the .env file. Keep that file private: anyone with the token controls your bot.');
}

try {
  const needHelper = !fs.existsSync(ytdlpPath());
  const needModel = ['silero_vad.onnx', ...SPEECH.files].some((f) => !fs.existsSync(path.join(MODEL_DIR, f)))
    || fs.existsSync(path.join(MODEL_DIR, 'speech.tar.bz2')); // unpacking was interrupted
  if (needHelper || needModel) console.log('Getting what the bot needs. This happens once.');
  if (needHelper) {
    await installYtdlp();
    console.log('  Audio helper (yt-dlp, 1 of 3): done');
  }
  if (needModel) await getSpeechModel();

  const hasFfmpeg = () => !spawnSync(ffmpegPath(), ['-version']).error;
  if (!hasFfmpeg()) {
    if (process.platform === 'linux') {
      throw new Error('ffmpeg isn\'t installed. On Ubuntu, Debian or Raspberry Pi, run: sudo apt install ffmpeg');
    }
    // Some npm versions skip the step that downloads ffmpeg.
    console.log('  Getting ffmpeg...');
    spawnSync(process.execPath, ['install.js'], { cwd: path.join(ROOT, 'node_modules', 'ffmpeg-static'), stdio: 'inherit' });
    if (!hasFfmpeg()) throw new Error('ffmpeg couldn\'t be downloaded.');
  }
  if (!config.token || !onlyIfNeeded) await askForToken();
  if (!onlyIfNeeded) console.log('\nSetup is done. Start the bot with: npm start');
} catch (error) {
  console.error(`\nSetup didn't finish: ${error.message}\nFix that or check your internet connection, then try again.`);
  process.exit(1);
}
