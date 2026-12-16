/* Chat list and chat thread.
   Both read the device first and never wait on the network to show something.
   Sending is optimistic: the message appears at once as pending, the queue
   takes it out, and the row swaps to sent when the server answers. */
import { h, icon, esc, stamp, dayLabel, initial, toast } from '../ui.js';

function tabs(active) {
  const items = [
    ['chats', 'chats'],
    ['videos', 'feed'],
    ['friends', 'friends'],
    ['you', 'you'],
  ];
  return (
    '<nav>' +
    items
      .map(
        ([ic, label]) =>
          '<a class="' + (label === active ? 'on' : '') + '" data-tab="' + label + '">' +
          icon(ic) + '<span>' + label + '</span></a>'
      )
      .join('') +
    '</nav>'
  );
}

function row(chat, name) {
  const last = chat.last || {};
  const body = last.deleted_at ? 'message deleted' : last.body || (last.attachment_type ? last.attachment_type : '');
  return (
    '<div class="row" data-peer="' + esc(chat.peer) + '">' +
    '<div class="av">' + esc(initial(name)) + '</div>' +
    '<div class="mid"><div class="nm">' + esc(name) + '</div>' +
    '<div class="ms">' + esc(body) + '</div></div>' +
    '<span class="right"><div class="tm">' + esc(stamp(last.created_at)) + '</div>' +
    (chat.unread ? '<div class="badge">' + chat.unread + '</div>' : '') +
    '</span></div>'
  );
}

export function chatlist(ctx) {
  const el = h(
    '<section class="screen"><header><h1>chats</h1><span class="grow"></span>' +
      '<div class="disc" data-act="search">' + icon('search') + '</div>' +
      '<div class="me" data-act="you">' + esc(initial(ctx.me.name || '?')) + '</div></header>' +
      '<div class="list" id="list"><div class="empty">loading</div></div>' +
      tabs('chats') +
      '</section>'
  );
  const list = el.querySelector('#list');
  const names = new Map();

  async function nameFor(peer) {
    if (names.has(peer)) return names.get(peer);
    let name = peer;
    try {
      const rows = await ctx.api.profiles([peer]);
      if (rows && rows[0]) name = rows[0].username || rows[0].display_name || rows[0].name || peer;
    } catch (e) {
      /* offline: the id is still a fair label until the profile loads */
    }
    names.set(peer, name);
    return name;
  }

  async function render() {
    const chats = await ctx.store.chats(ctx.me.id);
    if (!chats.length) {
      list.innerHTML = '<div class="empty">no chats yet. find someone in friends.</div>';
      return;
    }
    const rows = [];
    let day = null;
    for (const c of chats) {
      const name = await nameFor(c.peer);
      const d = dayLabel(c.last.created_at);
      if (d !== day) {
        day = d;
        rows.push('<div class="day">' + esc(d) + '</div>');
      }
      rows.push(row(c, name));
    }
    list.innerHTML = rows.join('');
    list.querySelectorAll('.row').forEach((r) => {
      r.addEventListener('click', () => ctx.go('thread', { peer: r.dataset.peer, name: names.get(r.dataset.peer) }));
    });
  }

  el.querySelectorAll('[data-tab]').forEach((a) => {
    a.addEventListener('click', () => {
      const t = a.dataset.tab;
      if (t === 'chats') return;
      if (t === 'you') return ctx.go('you');
      toast(t + ' comes in a later build');
    });
  });
  el.querySelector('[data-act=search]').addEventListener('click', () => ctx.go('search'));
  el.querySelector('[data-act=you]').addEventListener('click', () => ctx.go('you'));

  render();
  const onSync = () => render();
  ctx.bus.on('sync', onSync);
  return {
    el,
    onLeave() {
      ctx.bus.off('sync', onSync);
    },
  };
}

/* ---- the thread -------------------------------------------------------- */

function bubble(m, me) {
  const out = m.sender === me;
  const cls = out ? 'out' : 'in';
  let inner = '';
  if (m.deleted_at) inner = '<div class="bub ' + cls + ' gone">message deleted</div>';
  else if (m.body) inner = '<div class="bub ' + cls + '">' + esc(m.body) + '</div>';
  else if (m.attachment_type) inner = '<div class="bub ' + cls + '">' + esc(m.attachment_type) + '</div>';
  const mark =
    out && m.status === 'pending'
      ? '<span class="tick">sending</span>'
      : out && m.status === 'failed'
      ? '<span class="tick bad">not sent</span>'
      : '';
  return (
    '<div class="grp ' + (out ? 'out' : '') + '" data-cid="' + esc(m.client_id || '') + '">' +
    inner +
    '<div class="stamp">' + esc(stamp(m.created_at)) + mark + '</div>' +
    '</div>'
  );
}

export function thread(ctx, params) {
  const peer = params.peer;
  const peerName = params.name || peer;
  const el = h(
    '<section class="screen">' +
      '<header class="chat"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      '<span class="av">' + esc(initial(peerName)) + '</span>' +
      '<span class="who"><span class="nm">' + esc(peerName) + '</span></span>' +
      '<span class="acts"><span class="icon">' + icon('call') + '</span><span class="icon">' + icon('video') + '</span></span>' +
      '</header>' +
      '<div class="threadwrap"><div class="thread" id="thread"></div></div>' +
      '<div class="composer"><input class="field" id="text" placeholder="message" autocomplete="off">' +
      '<div class="ctl" id="send">' + icon('mic').replace(/^<span[^>]*>|<\/span>$/g, '') + '</div></div>' +
      '</section>'
  );

  const list = el.querySelector('#thread');
  const input = el.querySelector('#text');
  const send = el.querySelector('#send');
  let hasMore = false;
  let loading = false;

  function atBottom() {
    return list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  }

  async function render({ keepScroll = false } = {}) {
    const stick = keepScroll ? atBottom() : true;
    const page = await ctx.store.thread(peer, ctx.me.id, { limit: 40 });
    hasMore = page.hasMore;
    list.innerHTML =
      page.messages.map((m) => bubble(m, ctx.me.id)).join('') || '<div class="empty">no messages yet</div>';
    if (stick) list.scrollTop = list.scrollHeight;
  }

  async function loadOlder() {
    if (!hasMore || loading) return;
    loading = true;
    const first = list.querySelector('.grp');
    const oldest = first && first.dataset.cid;
    const rows = await ctx.store.thread(peer, ctx.me.id, { limit: 200 });
    const msgs = rows.messages;
    if (msgs.length) {
      const before = list.scrollHeight;
      const keep = list.scrollTop;
      const page = await ctx.store.thread(peer, ctx.me.id, {
        limit: 40,
        before: msgs[0].created_at,
      });
      hasMore = page.hasMore;
      list.innerHTML =
        page.messages.map((m) => bubble(m, ctx.me.id)).join('') + list.innerHTML;
      list.scrollTop = list.scrollHeight - before + keep;
    }
    loading = false;
  }

  list.addEventListener('scroll', () => {
    if (list.scrollTop < 60) loadOlder();
  });

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());

  function refreshSend() {
    const typed = input.value.trim().length > 0;
    send.innerHTML = (typed ? icon('send') : icon('mic')).replace(/^<span[^>]*>|<\/span>$/g, '');
    send.classList.toggle('ready', typed);
  }

  async function doSend() {
    const body = input.value.trim();
    if (!body) return;
    input.value = '';
    refreshSend();
    const rec = await ctx.store.queueMessage({
      peer,
      sender: ctx.me.id,
      recipient: peer,
      body,
      created_at: new Date().toISOString(),
    });
    await render();
    ctx.bus.emit('sync');
    try {
      await ctx.sync.once();
    } catch (e) {
      /* stays pending; the next pass picks it up */
    }
    await render({ keepScroll: true });
    ctx.bus.emit('sync');
  }

  input.addEventListener('input', refreshSend);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSend();
  });
  send.addEventListener('click', doSend);

  render();
  /* opening the thread clears the unread on both sides */
  (async () => {
    try {
      await ctx.store.markPeerSeen(peer, ctx.me.id);
      await ctx.api.markSeen(ctx.me.id, peer);
      ctx.bus.emit('sync');
    } catch (e) {
      /* offline: the count clears next time the connection is there */
    }
  })();
  const onSync = () => render({ keepScroll: true });
  ctx.bus.on('sync', onSync);

  return {
    el,
    onEnter() {
      input.focus();
    },
    onLeave() {
      ctx.bus.off('sync', onSync);
    },
  };
}
