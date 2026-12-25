import fs from 'node:fs';
import path from 'node:path';
import { ENV_FILE, ROOT } from './config.js';

/** Changes one line of the .env file, creating the file from the example if needed. */
export function saveSetting(name, value) {
  const file = fs.existsSync(ENV_FILE) ? ENV_FILE : path.join(ROOT, '.env.example');
  const text = fs.readFileSync(file, 'utf8');
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}=.*$`, 'm');
  fs.writeFileSync(ENV_FILE, pattern.test(text) ? text.replace(pattern, () => line) : `${text}\n${line}\n`, { mode: 0o600 });
}
