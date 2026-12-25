const $ = (id) => document.getElementById(id);
const ROW = 56;
const PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>';
const NEXT = '<svg viewBox="0 0 24 24"><path d="M3 5h12v2.4H3zM3 10.8h12v2.4H3zM3 16.6h7V19H3zM14 14.5l7 4-7 4z"/></svg>';
const ADD = '<svg viewBox="0 0 24 24"><path d="M10.7 4h2.6v6.7H20v2.6h-6.7V20h-2.6v-6.7H4v-2.6h6.7z"/></svg>';

let pass = null;
let root = './';
let state = null;
let stateAt = 0;
let open = null; // the playlist on screen, or "queue"
let songs = []; // [title, artist, album, durationMs]
let art = new Map(); // song index -> [picture, album, durationMs]
let asked = new Set();
let shown = []; // indexes that match the search
let picked = -1; // where the arrow keys are, as a position in `shown`
let volumeHeld = 0;

/* ---- talking to the bot ---- */

async function call(path, body) {
  const response = await fetch(`${root}api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(pass ? { 'x-skipper-pass': pass } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({ error: 'Skipper isn\'t answering. Check that it\'s turned on.' }));
  if (!response.ok) throw Object.assign(new Error(data.error || 'That didn\'t work. Try again.'), { status: response.status });
  return data;
}

async function act(body) {
  try {
    const result = await call('do', body);
    if (result.say) toast(result.say);
    apply(result.state);
    if (result.open) show(result.open);
    return true;
  } catch (error) { toast(error.message); return false; }
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

/* ---- small helpers ---- */

function remember(name, value) { try { localStorage.setItem(name, value); } catch { /* not allowed here, so it starts fresh next time */ } }
function recall(name) { try { return localStorage.getItem(name); } catch { return null; } }

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const countText = (n) => `${n.toLocaleString()} song${n === 1 ? '' : 's'}`;
function setArt(element, path) {
  const value = path ? `url("${root}${path}")` : '';
  if (element.dataset.art !== value) { element.dataset.art = value; element.style.backgroundImage = value; }
}
function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/* ---- the list ---- */

async function show(id) {
  open = id;
  if (id !== 'none') remember('open', id);
  songs = []; art = new Map(); asked = new Set(); picked = -1;
  $('search').value = '';
  $('list').scrollTop = 0;
  drawSide();
  filter();
  if (id === 'none') return;
  try {
    const { tracks } = await call(`list?id=${encodeURIComponent(id)}`);
    if (open !== id) return;
    songs = tracks;
    filter();
    if (id === 'queue') $('list').scrollTop = Math.max(0, state.index - 1) * ROW;
  } catch (error) { if (open === id) toast(error.message); }
}

function filter() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  shown = [];
  songs.forEach((song, i) => {
    const text = `${song[0]} ${song[1]} ${song[2] || art.get(i)?.[1] || ''}`.toLowerCase();
    if (words.every((w) => text.includes(w))) shown.push(i);
  });
  picked = -1;
  $('rows').style.height = `${shown.length * ROW}px`;
  const list = state?.playlists.find((p) => p.id === open);
  $('name').textContent = open === 'queue' ? 'Up next' : list?.name ?? 'Skipper';
  $('count').textContent = words.length ? `${shown.length.toLocaleString()} of ${countText(songs.length)}` : songs.length ? countText(songs.length) : '';
  const loaded = songs.length || open === 'queue' || (list && !list.count);
  $('empty').hidden = !loaded || shown.length > 0;
  $('empty').textContent = words.length ? 'No songs match. Try fewer words.' : open === 'queue' ? 'The queue is empty. Pick a playlist and press Play.' : 'This playlist is empty.';
  $('playAll').hidden = $('mix').hidden = open === 'queue' || open === 'none' || !open;
  if (open === 'none') {
    $('name').textContent = state.me === null ? 'Who\'s there?' : 'Your playlists';
    $('empty').hidden = false;
    $('empty').textContent = state.me === null
      ? 'Skipper can\'t tell who you are, so it\'s keeping everyone\'s playlists private. Whoever runs it needs to turn on Proxy Authentication in the Developer Portal, under Activities > Settings.'
      : 'You don\'t have any playlists here yet. Paste a playlist link on the left, or type /playlist import in Discord. Only you can see the playlists you add.';
  }
  draw();
}

const isPlaying = (i) => {
  const now = state?.playing;
  if (!now) return false;
  return open === 'queue' ? i === state.index : songs[i][0] === now.title && songs[i][1] === now.artist;
};

/** Only the rows on screen exist, so thousands of songs scroll smoothly. */
function draw() {
  const list = $('list');
  const first = Math.max(0, Math.floor(list.scrollTop / ROW) - 6);
  const last = Math.min(shown.length, Math.ceil((list.scrollTop + list.clientHeight) / ROW) + 6);
  const old = new Map([...$('rows').children].map((r) => [Number(r.dataset.at), r]));
  for (let at = first; at < last; at++) {
    const i = shown[at];
    let row = old.get(at);
    old.delete(at);
    if (!row || row.dataset.song !== `${open}/${i}/${songs[i][0]}`) {
      row?.remove();
      row = buildRow(i, at);
      $('rows').append(row);
    }
    const extra = art.get(i);
    setArt(row.firstChild, extra?.[0]);
    row.children[2].textContent = songs[i][2] || extra?.[1] || '';
    row.children[3].textContent = songs[i][3] || extra?.[2] ? clock(songs[i][3] || extra[2]) : '';
    row.classList.toggle('playing', isPlaying(i));
    row.classList.toggle('picked', at === picked);
  }
  for (const row of old.values()) row.remove();
  clearTimeout(draw.timer);
  draw.timer = setTimeout(() => wantArt(first, last), 90); // wait until the scrolling slows down
}

function buildRow(i, at) {
  const row = make('div', 'song');
  row.setAttribute('role', 'option');
  row.dataset.at = at;
  row.dataset.song = `${open}/${i}/${songs[i][0]}`;
  row.style.top = `${at * ROW}px`;
  const picture = make('div', 'art');
  picture.innerHTML = PLAY;
  const words = make('div', 'words');
  words.append(make('span', 'title', songs[i][0]), make('span', '', songs[i][1]));
  const more = make('div', 'more');
  if (open !== 'queue') {
    for (const [icon, where, label] of [[NEXT, 'next', 'Play next'], [ADD, 'end', 'Add to queue']]) {
      const button = make('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', `${label}: ${songs[i][0]}`);
      button.innerHTML = icon;
      button.addEventListener('click', (event) => { event.stopPropagation(); act({ do: 'play', playlist: open, index: i, where }); });
      more.append(button);
    }
  }
  row.append(picture, words, make('span', 'album'), make('span', 'time'), more);
  row.title = `${songs[i][0]}, ${songs[i][1]}`;
  row.addEventListener('click', () => playSong(i));
  return row;
}

function playSong(i) {
  toast(`Loading ${songs[i][0]}`);
  act(open === 'queue' ? { do: 'play', playlist: 'queue', index: i } : { do: 'from', playlist: open, index: i });
}

async function wantArt(first, last) {
  const id = open;
  const missing = shown.slice(first, last).filter((i) => !asked.has(i));
  if (!missing.length) return;
  // Ask in runs of neighbours, because the bot answers a stretch of songs at a time.
  const runs = [];
  for (const i of [...missing].sort((a, b) => a - b)) {
    if (!runs.length || i >= runs.at(-1) + 60) runs.push(i);
  }
  for (const from of runs) for (let i = from; i < from + 60; i++) asked.add(i);
  await Promise.all(runs.map(async (from) => {
    try {
      const { rows } = await call(`art?id=${encodeURIComponent(id)}&from=${from}`);
      if (open !== id) return;
      let waiting = false;
      rows.forEach((r, n) => {
        art.set(from + n, r);
        if (r[0] === null) { asked.delete(from + n); waiting = true; } // still being looked up
      });
      if (waiting) setTimeout(() => open === id && draw(), 2500);
    } catch { for (let i = from; i < from + 60; i++) asked.delete(i); }
  }));
  if (open === id) draw();
}

/* ---- the side and the player ---- */

function drawSide() {
  if (!state) return;
  const entries = [...state.playlists.map((p) => ({ ...p, sub: countText(p.count) })),
    { id: 'queue', name: 'Up next', sub: state.queue ? `${Math.max(0, state.queue - state.index - 1).toLocaleString()} waiting` : 'Empty', image: state.playing?.image }];
  const signature = JSON.stringify([entries, open]);
  if (drawSide.last === signature) return;
  drawSide.last = signature;
  $('playlists').replaceChildren(...entries.map((p) => {
    const button = make('button');
    button.type = 'button';
    button.setAttribute('aria-current', String(p.id === open));
    const picture = make('div', 'art');
    setArt(picture, p.image);
    const words = make('div', 'words');
    words.append(make('span', '', p.name), make('span', '', p.sub));
    button.append(picture, words);
    button.addEventListener('click', () => show(p.id));
    return button;
  }));
  setArt($('cover'), entries.find((p) => p.id === open)?.image);
}

function apply(next) {
  const before = state;
  state = next;
  stateAt = performance.now();
  const now = state.playing;
  $('owner').textContent = state.me ? `${state.me}'s playlists` : 'Playlists';
  $('nowTitle').textContent = now?.title ?? 'Nothing playing';
  $('nowArtist').textContent = now ? now.artist : 'Join a voice channel and pick a song';
  setArt($('nowArt'), now?.image);
  document.body.classList.toggle('on', Boolean(now && !now.paused));
  $('loop').classList.toggle('lit', state.loop !== 'off');
  $('loop').classList.toggle('one', state.loop === 'song');
  $('loop').title = { off: 'Repeat is off', queue: 'Repeating the queue', song: 'Repeating this song' }[state.loop];
  $('voice').classList.toggle('lit', state.voice);
  $('voice').title = state.voice ? 'Voice commands are on' : 'Voice commands are off';
  if (performance.now() > volumeHeld) $('volume').value = state.volume;
  drawSide();

  const list = state.playlists.find((p) => p.id === open);
  const old = before?.playlists.find((p) => p.id === open);
  const gone = !open || (open === 'none' ? state.playlists.length > 0 || before?.me !== state.me : open !== 'queue' && !list);
  const changed = open === 'queue' ? before && before.queue !== state.queue : old && list && old.count !== list.count;
  if (gone) {
    const last = recall('open');
    show(state.playlists.some((p) => p.id === last) ? last : state.playlists[0]?.id ?? 'none');
  } else if (changed) show(open);
  else if (open !== 'none') draw();
}

function tick() {
  const now = state?.playing;
  const running = now && !now.paused && !now.loading;
  const at = now ? Math.min(now.positionMs + (running ? performance.now() - stateAt : 0), now.durationMs || Infinity) : 0;
  $('at').textContent = now?.loading ? 'Loading' : clock(at);
  $('length').textContent = now?.durationMs ? clock(now.durationMs) : '';
  $('fill').style.width = now?.durationMs ? `${at / now.durationMs * 100}%` : '0';
}

/* ---- buttons ---- */

for (const id of ['toggle', 'skip', 'previous', 'shuffle', 'loop', 'voice']) $(id).addEventListener('click', () => act({ do: id }));
$('playAll').addEventListener('click', () => act({ do: 'from', playlist: open, index: 0 }));
$('mix').addEventListener('click', () => act({ do: 'mix', playlist: open }));
$('search').addEventListener('input', () => { $('list').scrollTop = 0; filter(); });
$('list').addEventListener('scroll', draw, { passive: true });
new ResizeObserver(() => {
  document.body.style.setProperty('--bar', `${$('list').offsetWidth - $('list').clientWidth}px`); // keeps the headings over their columns
  draw();
}).observe($('list'));

let volumeTimer;
$('volume').addEventListener('input', () => {
  volumeHeld = performance.now() + 2500;
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => act({ do: 'volume', value: Number($('volume').value) }), 150);
});

$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('add').querySelector('button');
  button.disabled = true;
  toast('Loading that playlist');
  if (await act({ do: 'add', link: $('link').value })) $('link').value = '';
  button.disabled = false;
});

$('list').addEventListener('keydown', (event) => {
  const moves = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };
  if (event.key in moves) {
    event.preventDefault();
    picked = Math.min(shown.length - 1, Math.max(0, picked + moves[event.key]));
    const top = picked * ROW;
    if (top < $('list').scrollTop) $('list').scrollTop = top;
    if (top + ROW > $('list').scrollTop + $('list').clientHeight) $('list').scrollTop = top + ROW - $('list').clientHeight;
    draw();
  } else if (event.key === 'Enter' && shown[picked] !== undefined && event.target === $('list')) playSong(shown[picked]);
});

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
  $('theme').setAttribute('aria-pressed', String(theme === 'dark'));
  remember('theme', theme);
}
$('theme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
setTheme(recall('theme') === 'dark' ? 'dark' : 'light');

/* ---- starting up ---- */

async function refresh() {
  try { apply(await call('state')); } catch (error) {
    if (error.status === 401) await connect().catch(() => {});
    else if (state?.playing) state.playing.paused = true;
  }
}

async function connect() {
  const instance = new URLSearchParams(location.search).get('instance_id');
  pass = null;
  // Older Discord apps only let the window reach the bot through "/.proxy/".
  let failure;
  for (const base of ['./', './.proxy/']) {
    root = base;
    try {
      const answer = await call('hello', { instance });
      pass = answer.pass;
      if (answer.open) remember('open', answer.open);
      return;
    } catch (error) { failure = error; }
  }
  throw failure;
}

async function start() {
  try {
    const sdk = new window.DiscordSDK(document.body.dataset.app);
    await Promise.race([sdk.ready(), new Promise((r) => { setTimeout(r, 5000); })]);
  } catch { /* opened outside Discord, where connect() explains what to do */ }
  try {
    await connect();
    await refresh();
  } catch (error) {
    $('name').textContent = 'Can\'t connect';
    $('empty').hidden = false;
    $('empty').textContent = error.message;
    return;
  }
  setInterval(tick, 250);
  setInterval(() => { if (!document.hidden) refresh(); }, 1500);
}
start();
