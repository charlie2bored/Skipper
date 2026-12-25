import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MODEL_DIR, UserError } from '../config.js';
import { LARGE_DIR, largeModelReady } from './large-model.js';

const require = createRequire(import.meta.url);
const FILES = {
  encoder: path.join(MODEL_DIR, 'encoder_model.ort'),
  decoder: path.join(MODEL_DIR, 'decoder_model_merged.ort'),
  tokens: path.join(MODEL_DIR, 'tokens.txt'),
  vad: path.join(MODEL_DIR, 'silero_vad.onnx'),
};
const MAX_WAITING = 6;
let loading;

function sherpa() {
  try { return require('sherpa-onnx-node'); } catch {
    throw new UserError('Voice commands aren\'t supported on this computer. Everything else still works.');
  }
}

/** Loads the speech model once, the first time any server turns voice commands on. */
export function loadTranscriber() {
  loading ??= create().catch((error) => { loading = null; throw error; });
  return loading;
}

const exists = (files) => files.every((file) => fs.existsSync(file));
const model = (config, threads) => ({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: { ...config, numThreads: threads, provider: 'cpu' },
});

async function create() {
  if (!exists(Object.values(FILES))) {
    throw new UserError('The speech model isn\'t installed yet. Run setup again on the computer hosting the bot.');
  }
  const { OfflineRecognizer } = sherpa();
  const small = await OfflineRecognizer.createAsync(model({
    moonshine: { encoder: FILES.encoder, mergedDecoder: FILES.decoder }, tokens: FILES.tokens,
  }, 2));
  let large = null;
  const loadLarge = async () => {
    if (large || !largeModelReady()) return;
    const file = (name) => path.join(LARGE_DIR, name);
    large = await OfflineRecognizer.createAsync(model({
      transducer: { encoder: file('encoder.int8.onnx'), decoder: file('decoder.int8.onnx'), joiner: file('joiner.int8.onnx') },
      tokens: file('tokens.txt'), modelType: 'nemo_transducer',
    }, Math.max(2, Math.min(4, Math.floor(os.availableParallelism() / 2)))));
  };
  await loadLarge().catch((error) => console.error('The better speech model didn\'t load:', error.message));

  let queue = Promise.resolve();
  let waiting = 0;
  const run = (recognizer, samples) => {
    if (waiting >= MAX_WAITING) return Promise.resolve(''); // too far behind to be useful
    waiting++;
    const job = queue.then(async () => {
      const stream = recognizer.createStream();
      stream.acceptWaveform({ samples, sampleRate: 16000 });
      await recognizer.decodeAsync(stream);
      return recognizer.getResult(stream).text.trim();
    }).finally(() => { waiting--; });
    queue = job.catch(() => {});
    return job;
  };
  return {
    loadLarge,
    /**
     * Audio is turned into text in memory on this computer and then dropped.
     * Returns one function per model. They mishear different things, so the second
     * is worth asking when the first one didn't catch a command.
     */
    opinions: (samples) => [large, small].filter(Boolean).map((recognizer) => () => run(recognizer, samples)),
  };
}

/** Finds where speech starts and stops, so game noise and keyboards aren't transcribed. */
export function createSpeechDetector() {
  const { Vad } = sherpa();
  return new Vad({
    sileroVad: {
      model: FILES.vad, threshold: 0.45, minSpeechDuration: 0.12, minSilenceDuration: 0.55,
      windowSize: 512, maxSpeechDuration: 10,
    },
    sampleRate: 16000, numThreads: 1, provider: 'cpu', debug: 0,
  }, 20);
}
