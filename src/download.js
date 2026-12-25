import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import tar from 'tar-stream';
import bzip2 from 'unbzip2-stream';

/** Downloads to a file and checks it's exactly the file we expected. */
export async function download(url, file, sha256, label) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't download ${label} (${response.status}).`);
  const total = Number(response.headers.get('content-length'));
  const hash = createHash('sha256');
  const temp = `${file}.part`;
  let done = 0;
  let shown = -1;
  await pipeline(Readable.fromWeb(response.body), async function* watch(source) {
    for await (const chunk of source) {
      hash.update(chunk);
      done += chunk.length;
      const percent = total ? Math.floor(done / total * 100) : 0;
      if (percent !== shown && process.stdout.isTTY) process.stdout.write(`\r  ${label}: ${shown = percent}%`);
      yield chunk;
    }
  }, fs.createWriteStream(temp));
  if (process.stdout.isTTY) process.stdout.write('\r');
  if (hash.digest('hex') !== sha256) {
    fs.rmSync(temp, { force: true });
    throw new Error(`The download of ${label} was damaged. Run setup again.`);
  }
  fs.renameSync(temp, file);
  console.log(`  ${label}: done `);
}

/** Takes the listed files out of a .tar.bz2, then deletes it. */
export async function unpack(archive, folder, files) {
  const extract = tar.extract();
  const writes = [];
  extract.on('entry', (header, stream, next) => {
    const name = path.posix.basename(header.name);
    stream.on('end', next);
    if (header.type === 'file' && files.includes(name)) {
      const write = pipeline(stream, fs.createWriteStream(path.join(folder, name)));
      write.catch((error) => extract.destroy(error));
      writes.push(write);
    } else stream.resume();
  });
  await pipeline(fs.createReadStream(archive), bzip2(), extract);
  await Promise.all(writes);
  fs.rmSync(archive, { force: true });
}
