/* Themes: eleven of them. Each one is a full set of tokens, not a tint on the
   default, and each carries its own accent so nothing flattens to grey in
   light mode or loses its colour in dark. The choice belongs to the account
   (profiles.app_theme) and is mirrored on the device so the app opens in the
   right colours before the network answers. */

const KEY = 'hush-theme';

const THEMES = [
  { id: 'void', label: 'void', mode: 'dark',
    bg: '#000000', surface: '#0c0c0c', raise: '#141414', line: '#1e1e1e', line2: '#2a2a2a',
    hair: '#242424', fill: '#1a1a1a', tx: '#ffffff', tx2: '#8a8a8a', tx3: '#4d4d4d', inv: '#000000',
    acc: '#4cd6ff', accInk: '#04161c', acc2: '#8b5cf6' },
  { id: 'abyss', label: 'abyss', mode: 'dark',
    bg: '#050a12', surface: '#0b1220', raise: '#111a2b', line: '#16233a', line2: '#1d2f4b',
    hair: '#1a2a42', fill: '#101a2a', tx: '#f2f7ff', tx2: '#8298b5', tx3: '#4a5d78', inv: '#04121f',
    acc: '#5aa9ff', accInk: '#04121f', acc2: '#7d5cff' },
  { id: 'ember', label: 'ember', mode: 'dark',
    bg: '#0a0605', surface: '#140d0a', raise: '#1c1310', line: '#261914', line2: '#33221b',
    hair: '#2a1c16', fill: '#1a1210', tx: '#fff6f1', tx2: '#b09284', tx3: '#6b5348', inv: '#160a04',
    acc: '#ff8a3d', accInk: '#1a0a02', acc2: '#ff4d6d' },
  { id: 'moss', label: 'moss', mode: 'dark',
    bg: '#050b08', surface: '#0a1410', raise: '#101c16', line: '#17271f', line2: '#20362b',
    hair: '#1b2e25', fill: '#0f1a15', tx: '#f0fff8', tx2: '#84a596', tx3: '#4a6357', inv: '#03110a',
    acc: '#45e0a0', accInk: '#03140c', acc2: '#23c8b5' },
  { id: 'grape', label: 'grape', mode: 'dark',
    bg: '#0a0713', surface: '#120d1e', raise: '#1a1429', line: '#241c36', line2: '#312647',
    hair: '#281f3d', fill: '#161028', tx: '#f7f2ff', tx2: '#9c8cb8', tx3: '#5d4f76', inv: '#0c0518',
    acc: '#b388ff', accInk: '#12052b', acc2: '#ff8ae0' },
  { id: 'rose', label: 'rose', mode: 'dark',
    bg: '#0c0609', surface: '#150b10', raise: '#1e1016', line: '#2a1720', line2: '#3a2029',
    hair: '#301b23', fill: '#1a0f14', tx: '#fff3f7', tx2: '#b58a9b', tx3: '#6d4f5b', inv: '#190509',
    acc: '#ff6fa5', accInk: '#1d0410', acc2: '#ff9f5a' },
  { id: 'daylight', label: 'daylight', mode: 'light',
    bg: '#ffffff', surface: '#f4f4f4', raise: '#ececec', line: '#e2e2e2', line2: '#d2d2d2',
    hair: '#e8e8e8', fill: '#efefef', tx: '#0a0a0a', tx2: '#6b6b6b', tx3: '#9a9a9a', inv: '#ffffff',
    acc: '#0a6e92', accInk: '#ffffff', acc2: '#1487b8' },
  { id: 'sand', label: 'sand', mode: 'light',
    bg: '#f8f2e8', surface: '#f1e8da', raise: '#e9dfcd', line: '#ded2bd', line2: '#cdbfa6',
    hair: '#e2d7c4', fill: '#ece2d1', tx: '#241a10', tx2: '#7b6a55', tx3: '#a89478', inv: '#fbf6ee',
    acc: '#b4552a', accInk: '#fffaf5', acc2: '#d98a3d' },
  { id: 'mint', label: 'mint', mode: 'light',
    bg: '#f2fbf6', surface: '#e8f5ee', raise: '#ddeee4', line: '#cfe4d8', line2: '#b9d6c7',
    hair: '#d6e9de', fill: '#e3f1ea', tx: '#07231a', tx2: '#4f7568', tx3: '#87a89a', inv: '#fbfffd',
    acc: '#12855a', accInk: '#ffffff', acc2: '#0f9c8a' },
  { id: 'paper', label: 'paper', mode: 'light',
    bg: '#fbfbfd', surface: '#f2f3f8', raise: '#e9eaf2', line: '#dfe0ec', line2: '#cbcddd',
    hair: '#e4e5ef', fill: '#edeef6', tx: '#0b0c14', tx2: '#5f6280', tx3: '#9296b0', inv: '#ffffff',
    acc: '#4b57e0', accInk: '#ffffff', acc2: '#8a4be0' },
  { id: 'graphite', label: 'graphite', mode: 'light',
    bg: '#ececee', surface: '#e3e3e6', raise: '#d8d8dd', line: '#cdcdd3', line2: '#b9b9c2',
    hair: '#d2d2d8', fill: '#dedee3', tx: '#141417', tx2: '#5c5c66', tx3: '#8b8b96', inv: '#ffffff',
    acc: '#6a3bff', accInk: '#ffffff', acc2: '#b03bff' },
];

/* one accent, three derived values, so every theme keeps the same
   relationships the default has: a hairline, a soft fill and a glow */
function derived(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return {
    '--acc-line': 'rgba(' + r + ', ' + g + ', ' + b + ', .55)',
    '--acc-soft': 'rgba(' + r + ', ' + g + ', ' + b + ', .14)',
    '--acc-glow': '0 0 14px rgba(' + r + ', ' + g + ', ' + b + ', .30)',
  };
}

/* the old app stored its own theme names; his account still carries one */
const LEGACY = { crimson: 'rose', midnight: 'abyss', forest: 'moss', sunset: 'ember', ocean: 'abyss', mono: 'void', light: 'daylight' };

let active = 'void';

export function byId(id) {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

export function current() {
  return active;
}

export function currentLabel() {
  return byId(active).label;
}

export function list() {
  return THEMES;
}

/* Painted on the body as inline values: they beat both the :root defaults and
   the body[data-mode] fallbacks, so one mechanism owns the colours. */
export function apply(id) {
  const t = byId(id);
  active = t.id;
  const b = document.body;
  b.dataset.mode = t.mode;
  b.dataset.theme = t.id;
  const vars = {
    '--bg': t.bg, '--surface': t.surface, '--raise': t.raise,
    '--line': t.line, '--line2': t.line2, '--hair': t.hair, '--fill': t.fill,
    '--tx': t.tx, '--tx2': t.tx2, '--tx3': t.tx3, '--inv': t.inv,
    '--acc': t.acc, '--acc-ink': t.accInk, '--acc-2': t.acc2,
    '--acc-grad': 'linear-gradient(135deg, ' + t.acc + ' 0%, ' + t.acc2 + ' 100%)',
  };
  Object.assign(vars, derived(t.acc));
  for (const k of Object.keys(vars)) b.style.setProperty(k, vars[k]);
  try { localStorage.setItem(KEY, t.id); } catch (e) {}
  return t;
}

/* The account is the source of truth once it has answered; the device copy is
   only there so the first paint is not the wrong colour. */
export function save(id, ctx) {
  const t = apply(id);
  if (ctx && ctx.api && ctx.me) {
    ctx.api.updateProfile(ctx.me.id, { app_theme: t.id }).catch(() => {});
  }
  return t;
}

export function boot() {
  let id = 'void';
  try { id = localStorage.getItem(KEY) || 'void'; } catch (e) {}
  apply(id);
  return id;
}

export function adoptAccount(row) {
  if (!row || !row.app_theme) return;
  const id = LEGACY[row.app_theme] || row.app_theme;
  if (id !== active) apply(id);
}
