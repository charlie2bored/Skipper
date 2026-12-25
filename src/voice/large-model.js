// The more accurate speech model. It's a big download, so it arrives in the background after the bot is running.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL_DIR, ROOT } from '../config.js';

export const LARGE_DIR = path.join(MODEL_DIR, 'large');
export const LARGE = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2',
  sha256: '32138e576b4f074155bb3c51f3a7c242c741948b5fce2c6e670cfbf43ccd4775',
  files: ['encoder.int8.onnx', 'encoder.int8.weights', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt', 'ort.config', 'README.md'],
};
const DONE = path.join(LARGE_DIR, 'ready');
export const largeModelReady = () => fs.existsSync(DONE);
export const markReady = () => fs.writeFileSync(DONE, 'yes');

// It needs about 1 GB of memory while listening, so small computers keep the lighter model.
const roomy = () => os.totalmem() > 7 * 1024 ** 3;

let download = null;
/** Downloads the model if it's missing. A separate process does the work so the music doesn't stutter. */
export function getLargeModel() {
  if (largeModelReady()) return Promise.resolve(true);
  if (process.env.SMALL_VOICE_MODEL === '1' || !roomy()) return Promise.resolve(false);
  download ??= new Promise((resolve) => {
    console.log('Downloading a better speech model in the background (about 480 MB, once).');
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'get-voice-model.js')], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it'll just run at normal speed */ }
    let problem = '';
    child.stderr.on('data', (chunk) => { problem = (problem + chunk).slice(-500); });
    child.on('error', () => resolve(false));
    child.on('close', (code) => {
      download = null;
      console.log(code === 0 ? 'The better speech model is ready.' : `The better speech model couldn't be downloaded, so I'll try again next time. ${problem.trim()}`);
      resolve(code === 0);
    });
  });
  return download;
}
