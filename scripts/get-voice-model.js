// Downloads the more accurate speech model. The bot starts this by itself.
import fs from 'node:fs';
import path from 'node:path';
import { download, unpack } from '../src/download.js';
import { LARGE, LARGE_DIR, largeModelReady, markReady } from '../src/voice/large-model.js';

if (!largeModelReady()) {
  fs.mkdirSync(LARGE_DIR, { recursive: true });
  const archive = path.join(LARGE_DIR, 'download.tar.bz2');
  await download(LARGE.url, archive, LARGE.sha256, 'Better speech model');
  await unpack(archive, LARGE_DIR, LARGE.files);
  if (!LARGE.files.every((f) => fs.existsSync(path.join(LARGE_DIR, f)))) throw new Error('Some files are missing from the speech model.');
  markReady();
}
