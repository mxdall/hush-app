/* Presence: what he is, and what everyone else is, in one small place.
   Stored on the profile row so it follows him to any device, and read from the
   profile rows the app already fetches, so a dot never costs a second request. */

export const STATUSES = [
  ['online', 'Online'],
  ['away', 'Away'],
  ['dnd', 'Do not disturb'],
  ['offline', 'Appear offline'],
];

const LABEL = Object.fromEntries(STATUSES);

export function label(status) {
  return LABEL[status] || 'Online';
}

/* the dot: filled for online, hollow for away, a line for do not disturb, and
   nothing at all for appear offline, because that is the point of it */
export function dot(status) {
  const s = status || 'online';
  if (s === 'offline') return '';
  const cls = s === 'online' ? 'on' : s === 'away' ? 'away' : s === 'dnd' ? 'dnd' : 'on';
  return '<span class="pdot ' + cls + '" title="' + label(s) + '"></span>';
}

export async function mine(ctx) {
  try {
    const rows = await ctx.api.profile(ctx.me.id);
    const me = rows && rows[0];
    return (me && me.presence) || 'online';
  } catch (e) {
    return 'online';
  }
}

export async function set(ctx, status) {
  await ctx.api.updateProfile(ctx.me.id, { presence: status });
  if (ctx.bus) ctx.bus.emit('presence', status);
  return status;
}

/* a sheet with the four choices, from wherever it is asked for */
export function sheet(ctx, current, onPick) {
  const old = document.querySelector('.sheetwrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  wrap.innerHTML =
    '<div class="scrim" data-close="1"></div><div class="sheet psheet"><div class="micro whead">status</div>' +
    STATUSES.map(
      (s) =>
        '<button class="prow' + (s[0] === current ? ' on' : '') + '" data-p="' + s[0] + '">' +
        '<span class="pdotbig ' + s[0] + '"></span><span class="pl">' + s[1] + '</span>' +
        (s[0] === current ? '<span class="tick2">' + '✓' + '</span>' : '') + '</button>'
    ).join('') +
    '</div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    const b = e.target.closest('[data-p]');
    if (!b) return;
    const pick = b.dataset.p;
    wrap.remove();
    try {
      await set(ctx, pick);
      if (onPick) onPick(pick);
    } catch (err) {
      if (typeof window !== 'undefined' && window.toast) window.toast('could not save that');
    }
  });
  return wrap;
}
