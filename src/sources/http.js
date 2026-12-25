import { UserError } from '../config.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36';

export async function get(url, { headers = {}, ...options } = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { 'user-agent': UA, 'accept-language': 'en', ...headers },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new UserError(`I couldn't reach ${new URL(url).hostname}. Try again in a moment.`);
  }
  return response;
}

/** Reads the contents of `<script id="…">` from a page. */
export function scriptJson(html, id) {
  const tag = html.match(new RegExp(`<script[^>]*\\bid=["']?${id}["']?[^>]*>([\\s\\S]*?)</script>`, 'i'));
  if (!tag) return null;
  try { return JSON.parse(tag[1]); } catch { return null; }
}
