/* One person: their picture, their banner, their name, when they joined, the
   counts we can actually read, and the way into the conversation. Every path
   into a person lands here, and there is always a way back. */
import { h, icon, esc, avatar, stamp, toast } from '../ui.js';

export function person(ctx, params) {
  const peer = params.peer;
  const fallback = params.name || peer;
  const el = h(
    '<section class="screen">' +
      '<div class="ptop"><span class="icon l" data-back="1">' + icon('back') + '</span>' +
      '<span style="flex:1"></span></div>' +
      '<div class="pbanner" id="banner"></div>' +
      '<div class="phead"><div id="avwrap">' + avatar({ username: fallback }, { big: true }) + '</div>' +
      '<div class="pname" id="name">' + esc(fallback) + '</div>' +
      '<div class="phandle" id="handle"></div>' +
      '<div class="stats" id="stats"></div>' +
      '<div class="pbtns"><div class="btn" data-act="message">message</div></div></div>' +
      '<div class="pbody"><div class="sec"><div class="micro">about</div></div>' +
      '<div class="srow" id="bio-row"><span class="i">' + icon('plane').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span id="bio">nothing written here yet</span></div></div>' +
      '</section>'
  );

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());
  el.querySelector('[data-act=message]').addEventListener('click', () =>
    ctx.go('thread', { peer, name: el.querySelector('#name').textContent })
  );

  (async () => {
    let row = null;
    try {
      const rows = await ctx.api.profile(peer);
      row = rows && rows[0];
    } catch (e) {
      /* offline: the id and the initial are the honest fallback */
    }
    if (!row) return;
    const name = row.display_name || row.username || peer;
    el.querySelector('#name').textContent = name;
    el.querySelector('#avwrap').innerHTML = avatar(row, { big: true });
    if (row.banner_url) {
      const banner = el.querySelector('#banner');
      banner.style.backgroundImage = 'url("' + row.banner_url + '")';
      banner.classList.add('has');
    }
    if (row.created_at) {
      const d = new Date(row.created_at);
      const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      el.querySelector('#handle').textContent = 'joined ' + months[d.getMonth()] + ' ' + d.getFullYear();
    }
    if (row.bio && row.bio.trim()) el.querySelector('#bio').textContent = row.bio.trim();

    /* counts only where they can be read; nothing invented */
    const stats = [];
    try {
      const friends = await ctx.api.friendCount(peer);
      if (typeof friends === 'number') stats.push('<div class="stat"><div class="n">' + friends + '</div><div class="l">friends</div></div>');
    } catch (e) {}
    const chats = await ctx.store.chats(ctx.me.id);
    if (chats.some((c) => c.peer === peer)) {
      if (stats.length) stats.push('<div class="vline"></div>');
      const unread = chats.find((c) => c.peer === peer).unread || 0;
      stats.push('<div class="stat"><div class="n">' + unread + '</div><div class="l">unread from them</div></div>');
    }
    if (stats.length) el.querySelector('#stats').innerHTML = stats.join('');
  })();

  return { el };
}
