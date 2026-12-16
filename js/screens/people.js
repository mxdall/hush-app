/* Friends and search.
   Friends come from the friendships table and the profiles rows behind it.
   Search runs on the device first, so it works with no connection: it looks at
   chat names and at message bodies already stored. */
import { h, icon, esc, initial, avatar, toast, tabs } from '../ui.js';

export function friends(ctx) {
  const el = h(
    '<section class="screen">' +
      '<header><h1>friends</h1><span class="grow"></span>' +
      '<div class="disc" data-act="find">' + icon('search') + '</div></header>' +
      '<div class="list" id="flist"><div class="empty">loading</div></div>' +
      '<nav><a data-tab="chats">' + icon('chats') + '<span>chats</span></a>' +
      '<a data-tab="feed">' + icon('videos') + '<span>feed</span></a>' +
      '<a class="on">' + icon('friends') + '<span>friends</span></a>' +
      '<a data-tab="you">' + icon('you') + '<span>you</span></a></nav>' +
      '</section>'
  );

  const list = el.querySelector('#flist');
  el.querySelectorAll('[data-tab]').forEach((a) => {
    a.addEventListener('click', () => {
      const t = a.dataset.tab;
      if (t === 'chats') return ctx.go('chats');
      if (t === 'you') return ctx.go('you');
      if (t === 'feed') return ctx.go('feed');
    });
  });
  el.querySelector('[data-act=find]').addEventListener('click', () => ctx.go('search'));

  (async () => {
    let rows = [];
    try {
      rows = await ctx.api.friendships(ctx.me.id);
    } catch (e) {
      list.innerHTML = '<div class="empty">could not load your friends. no connection?</div>';
      return;
    }
    if (!rows.length) {
      list.innerHTML = '<div class="empty">no friends yet. when someone adds you, they show up here.</div>';
      return;
    }
    const ids = rows.map((r) => (r.requester === ctx.me.id ? r.addressee : r.requester));
    let people = [];
    try {
      people = await ctx.api.profiles(ids);
    } catch (e) {
      people = ids.map((id) => ({ id, username: id }));
    }
    const byId = new Map(people.map((p) => [p.id, p]));
    list.innerHTML = ids
      .map((id) => {
        const p = byId.get(id) || { id, username: id };
        const name = p.display_name || p.username || id;
        return (
          '<div class="row" data-peer="' + esc(id) + '" data-name="' + esc(name) + '">' +
          avatar(p, { cls: 'row-av' }) +
          '<div class="mid"><div class="nm">' + esc(name) + '</div>' +
          '<div class="ms">' + esc(p.bio || '@' + (p.username || '')) + '</div></div>' +
          '<span class="right">' + icon('chats') + '</span></div>'
        );
      })
      .join('');
    list.querySelectorAll('.row').forEach((r) => {
      r.addEventListener('click', () => ctx.go('person', { peer: r.dataset.peer, name: r.dataset.name }));
    });
  })();

  return { el };
}

export function search(ctx) {
  const el = h(
    '<section class="screen">' +
      '<header class="search"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      '<input class="field" id="q" placeholder="search" autocomplete="off"></header>' +
      '<div class="list" id="results"><div class="empty">type to search your chats</div></div>' +
      '</section>'
  );
  const input = el.querySelector('#q');
  const results = el.querySelector('#results');
  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());

  let people = new Map();

  async function run() {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      results.innerHTML = '<div class="empty">type to search your chats</div>';
      return;
    }
    const chats = await ctx.store.chats(ctx.me.id);
    const hits = [];
    for (const c of chats) {
      let person = people.get(c.peer);
      if (!person) {
        try {
          const rows = await ctx.api.profiles([c.peer]);
          person = (rows && rows[0]) || { id: c.peer, username: c.peer };
        } catch (e) {
          person = { id: c.peer, username: c.peer };
        }
        people.set(c.peer, person);
      }
      const name = person.display_name || person.username || c.peer;
      if (name.toLowerCase().includes(q)) {
        hits.push({ kind: 'chat', person, name, line: c.last.body || '', at: c.last.created_at });
      }
      const thread = await ctx.store.thread(c.peer, ctx.me.id, { limit: 400 });
      for (const m of thread.messages) {
        if (m.body && m.body.toLowerCase().includes(q)) {
          hits.push({ kind: 'message', person, name, line: m.body, at: m.created_at, peer: c.peer });
        }
      }
    }
    if (!hits.length) {
      results.innerHTML = '<div class="empty">nothing matched</div>';
      return;
    }
    hits.sort((a, b) => (a.at < b.at ? 1 : -1));
    results.innerHTML = hits
      .slice(0, 60)
      .map(
        (hit) =>
          '<div class="row" data-peer="' + esc(hit.person.id) + '" data-name="' + esc(hit.name) + '">' +
          avatar(hit.person, { cls: 'row-av' }) +
          '<div class="mid"><div class="nm">' + esc(hit.name) + '</div>' +
          '<div class="ms">' + esc(hit.line.slice(0, 90)) + '</div></div></div>'
      )
      .join('');
    results.querySelectorAll('.row').forEach((r) => {
      r.addEventListener('click', () => ctx.go('thread', { peer: r.dataset.peer, name: r.dataset.name }));
    });
  }

  let t = null;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(run, 140);
  });
  setTimeout(() => input.focus(), 80);
  return { el };
}
