/* Feed: the videos people have posted, newest first, from the same table the
   live app uses. A tile shows the poster if there is one. Without a poster it
   is a plain row with the same avatar in the same column; the play disc sits
   inline with the caption there. Never a blank box. */
import { h, icon, esc, avatar, stamp, toast, tabs } from '../ui.js';

export function feed(ctx) {
  const el = h(
    '<section class="screen">' +
      '<header><h1>feed</h1><span class="grow"></span></header>' +
      '<div class="list feed" id="feed"><div class="empty">loading</div></div>' +
      tabs('feed', icon) +
      '</section>'
  );
  const list = el.querySelector('#feed');

  el.querySelectorAll('[data-tab]').forEach((a) => {
    a.addEventListener('click', () => {
      const t = a.dataset.tab;
      if (t === 'feed') return;
      if (t === 'chats') return ctx.go('chats');
      if (t === 'friends') return ctx.go('friends');
      if (t === 'you') return ctx.go('you');
    });
  });

  (async () => {
    let rows = [];
    try {
      rows = await ctx.api.videos();
    } catch (e) {
      list.innerHTML = '<div class="empty">could not load the feed. no connection?</div>';
      return;
    }
    if (!rows || !rows.length) {
      list.innerHTML = '<div class="empty">nothing posted yet.</div>';
      return;
    }
    const owners = [...new Set(rows.map((r) => r.owner))];
    let people = [];
    try {
      people = await ctx.api.profiles(owners);
    } catch (e) {
      people = owners.map((id) => ({ id, username: id }));
    }
    const byId = new Map(people.map((p) => [p.id, p]));

    list.innerHTML = rows
      .map((v) => {
        const owner = byId.get(v.owner) || { id: v.owner, username: v.owner };
        const name = owner.display_name || owner.username || v.owner;
        const poster = v.poster_url
          ? '<div class="frame media"><img loading="lazy" src="' + esc(v.poster_url) + '" alt="">' +
            '<span class="vplay"><span class="play">' + icon('play') + '</span></span></div>'
          : '';
        const lead = avatar(owner, { cls: 'row-av' });
        const line = v.caption
          ? '<span class="pdot">' + icon('play') + '</span>' + esc(v.caption)
          : '<span class="pdot">' + icon('play') + '</span>video';
        return (
          '<div class="tile' + (v.poster_url ? '' : ' bare') + '" data-open="' + esc(v.video_url) + '" data-kind="video">' +
          poster +
          '<div class="tmeta">' + lead +
          '<div class="mid"><div class="nm">' + esc(name) + '</div>' +
          (v.poster_url
            ? (v.caption ? '<div class="ms">' + esc(v.caption) + '</div>' : '')
            : '<div class="ms">' + line + '</div>') + '</div>' +
          '<span class="tm">' + esc(stamp(v.created_at)) + '</span></div></div>'
        );
      })
      .join('');

    list.querySelectorAll('.tile').forEach((tile) => {
      tile.addEventListener('click', () =>
        ctx.go('viewer', { url: tile.dataset.open, kind: 'video' })
      );
    });
  })();

  return { el };
}
