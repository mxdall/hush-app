/* Friends and search.
   Friends come from the friendships table and the profiles rows behind it.
   Search runs on the device first, so it works with no connection: it looks at
   chat names and at message bodies already stored. */
import { h, icon, esc, initial, avatar, toast } from '../ui.js?b=5544627064';

export function friends(ctx) {
  const el = h(
    '<section class="screen">' +
      '<header><h1>friends</h1><span class="grow"></span>' +
      '<div class="disc" data-act="find">' + icon('search') + '</div></header>' +
      '<div class="list" id="flist"><div class="empty">loading</div></div>' +
      '</section>'
  );

  const list = el.querySelector('#flist');
  el.querySelector('[data-act=find]').addEventListener('click', () => ctx.go('search'));

  const name = (p, id) => (ctx.nameFor ? ctx.nameFor(p, id) : p.display_name || p.username || id);

  function row(p, id, actionHtml) {
    const nm = name(p, id);
    return (
      '<div class="row frow" data-peer="' + esc(id) + '" data-name="' + esc(nm) + '">' +
      avatar(p, { cls: 'row-av' }) +
      '<div class="mid"><div class="nm">' + esc(nm) + '</div>' +
      '<div class="ms">' + esc(p.bio || '@' + (p.username || '')) + '</div></div>' +
      (actionHtml || '') +
      '</div>'
    );
  }

  async function load() {
    let rows = [];
    try {
      rows = await ctx.api.friendships(ctx.me.id);
    } catch (e) {
      const why = ctx.explain ? ctx.explain(e) : 'could not load your friends. try again.';
      list.innerHTML = '<div class="empty">' + why + '</div>';
      return;
    }
    const incoming = rows.filter((r) => r.status === 'pending' && r.addressee === ctx.me.id);
    const outgoing = rows.filter((r) => r.status === 'pending' && r.requester === ctx.me.id);
    const accepted = rows.filter((r) => r.status === 'accepted');
    const ids = [...new Set([...incoming, ...outgoing, ...accepted].map((r) => (r.requester === ctx.me.id ? r.addressee : r.requester)))];
    let people = [];
    if (ids.length) {
      try {
        people = await ctx.api.profiles(ids);
      } catch (e) {
        people = ids.map((id) => ({ id, username: id }));
      }
    }
    const byId = new Map(people.map((p) => [p.id, p]));
    const get = (id) => byId.get(id) || { id, username: id };
    const out = [];

    if (incoming.length) {
      out.push('<div class="sec"><div class="micro">wants to be friends</div></div>');
      incoming.forEach((r) => {
        out.push(row(get(r.requester), r.requester,
          '<span class="acts2"><button class="mini acc" data-do="accept" data-id="' + esc(r.id) + '">accept</button>' +
          '<button class="mini" data-do="decline" data-id="' + esc(r.id) + '">no</button></span>'));
      });
    }
    if (outgoing.length) {
      out.push('<div class="sec"><div class="micro">waiting on them</div></div>');
      outgoing.forEach((r) => {
        out.push(row(get(r.addressee), r.addressee,
          '<span class="acts2"><button class="mini" data-do="cancel" data-id="' + esc(r.id) + '">cancel</button></span>'));
      });
    }
    out.push('<div class="sec"><div class="micro">friends</div></div>');
    if (!accepted.length) {
      out.push('<div class="empty">no friends yet. when someone adds you, they show up here.</div>');
    } else {
      accepted.forEach((r) => {
        const id = r.requester === ctx.me.id ? r.addressee : r.requester;
        out.push(row(get(id), id, '<span class="right">' + icon('chats') + '</span>'));
      });
    }
    list.innerHTML = out.join('');

    list.querySelectorAll('[data-do]').forEach((b) => {
      b.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const what = b.dataset.do;
        b.disabled = true;
        try {
          if (what === 'accept') await ctx.api.answerFriend(b.dataset.id, true);
          else if (what === 'decline') await ctx.api.answerFriend(b.dataset.id, false);
          else if (what === 'cancel') await ctx.api.dropFriendship(b.dataset.id);
          await load();
        } catch (e) {
          b.disabled = false;
          toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'that did not work');
        }
      });
    });
    list.querySelectorAll('.row').forEach((r) => {
      r.addEventListener('click', () => ctx.go('person', { peer: r.dataset.peer, name: r.dataset.name }));
    });
  }

  load();
  if (ctx.bus && ctx.bus.on) ctx.bus.on('friends', () => load());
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
