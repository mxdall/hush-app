/* Chat backgrounds: eighteen presets, a photo of your own, and none. The
   choice belongs to one conversation, so it is stored per peer: on the device
   for an instant paint, and in chat_themes (owner, peer, theme) so it follows
   the account to another device.

   Every preset is drawn with gradients rather than image files: nothing to
   download, nothing to keep in sync with the theme, and it reads under the
   bubbles in both dark and light because the layer is dimmed. */

const KEY = 'hush-wall-';

export const PRESETS = [
  { id: 'none', label: 'none', css: 'none' },
  { id: 'dusk', label: 'dusk', css: 'linear-gradient(160deg, #0b1020 0%, #1b2a4a 100%)' },
  { id: 'abyss', label: 'abyss', css: 'radial-gradient(120% 80% at 50% 120%, #0d2a4a 0%, #05080f 70%)' },
  { id: 'ember', label: 'ember', css: 'radial-gradient(110% 80% at 50% 115%, #3a1508 0%, #0a0605 72%)' },
  { id: 'moss', label: 'moss', css: 'radial-gradient(120% 90% at 20% 110%, #0d2f22 0%, #050b08 70%)' },
  { id: 'grape', label: 'grape', css: 'linear-gradient(200deg, #1a0f33 0%, #0a0713 70%)' },
  { id: 'rose', label: 'rose', css: 'radial-gradient(110% 90% at 80% 0%, #33101f 0%, #0c0609 70%)' },
  { id: 'graphite', label: 'graphite', css: 'linear-gradient(180deg, #14161c 0%, #08090c 100%)' },
  { id: 'dots', label: 'dots', css: 'radial-gradient(rgba(255,255,255,.10) 1px, transparent 1px) 0 0 / 16px 16px, #07090d' },
  { id: 'grid', label: 'grid', css: 'repeating-linear-gradient(0deg, rgba(255,255,255,.06) 0 1px, transparent 1px 22px), repeating-linear-gradient(90deg, rgba(255,255,255,.06) 0 1px, transparent 1px 22px), #07090d' },
  { id: 'stripes', label: 'stripes', css: 'repeating-linear-gradient(135deg, rgba(255,255,255,.07) 0 10px, transparent 10px 26px), #07090d' },
  { id: 'ripple', label: 'ripple', css: 'repeating-radial-gradient(circle at 50% 120%, rgba(255,255,255,.07) 0 1px, transparent 1px 26px), #06080c' },
  { id: 'halo', label: 'halo', css: 'radial-gradient(60% 40% at 50% 0%, rgba(255,255,255,.10) 0%, transparent 70%), #07090d' },
  { id: 'glow-low', label: 'glow', css: 'radial-gradient(70% 45% at 50% 100%, rgba(255,255,255,.12) 0%, transparent 70%), #07090d' },
  { id: 'split', label: 'split', css: 'linear-gradient(180deg, #0b0f18 0 50%, #070a10 50% 100%)' },
  { id: 'stardust', label: 'stardust', css: 'radial-gradient(1.4px 1.4px at 20% 30%, rgba(255,255,255,.35) 50%, transparent 51%) 0 0 / 90px 90px, radial-gradient(1.2px 1.2px at 70% 70%, rgba(255,255,255,.25) 50%, transparent 51%) 0 0 / 130px 130px, #06080d' },
  { id: 'waves', label: 'waves', css: 'repeating-linear-gradient(115deg, rgba(255,255,255,.05) 0 2px, transparent 2px 18px), linear-gradient(160deg, #0a1420, #06090f)' },
  { id: 'linen', label: 'linen', css: 'repeating-linear-gradient(45deg, rgba(255,255,255,.05) 0 1px, transparent 1px 6px), repeating-linear-gradient(-45deg, rgba(255,255,255,.04) 0 1px, transparent 1px 6px), #080a0e' },
];

export const PHOTO = 'photo';

export function byId(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}

/* What is stored per chat: a preset id, 'photo', or 'photo:<url>'. */
export function localGet(peer) {
  try {
    return localStorage.getItem(KEY + peer) || 'none';
  } catch (e) {
    return 'none';
  }
}

export function localSet(peer, value) {
  try {
    localStorage.setItem(KEY + peer, value);
  } catch (e) {}
}

export function isPhoto(value) {
  return typeof value === 'string' && (value === PHOTO || value.startsWith(PHOTO + ':'));
}

export function photoUrl(value) {
  return value.startsWith(PHOTO + ':') ? value.slice(PHOTO.length + 1) : '';
}

/* The css for one stored value, ready for a background shorthand. */
export function css(value) {
  if (isPhoto(value)) {
    const url = photoUrl(value);
    if (!url) return 'none';
    return 'url("' + url + '") center / cover no-repeat';
  }
  return byId(value).css;
}

/* Read once per thread from the account, so a wallpaper set on another device
   arrives; the device copy is the first paint. */
export async function load(ctx, peer) {
  const local = localGet(peer);
  if (!ctx || !ctx.api || !ctx.me) return local;
  try {
    const rows = await ctx.api.chatTheme(ctx.me.id, peer);
    const row = rows && rows[0];
    if (row && row.theme) {
      localSet(peer, row.theme);
      return row.theme;
    }
  } catch (e) {}
  return local;
}

export async function save(ctx, peer, value) {
  localSet(peer, value);
  if (ctx && ctx.api && ctx.me) {
    try {
      await ctx.api.setChatTheme(ctx.me.id, peer, value);
    } catch (e) {}
  }
  return value;
}
