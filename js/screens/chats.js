/* Chat list and chat thread.
   Both read the device first and never wait on the network to show something.
   Sending is optimistic: the message appears at once as pending, the queue
   takes it out, and the row swaps to sent when the server answers. */
import { h, icon, esc, stamp, dayLabel, initial, toast, avatar } from '../ui.js?b=f3725d6f4e';
import * as msgactions from '../msgactions.js?b=f3725d6f4e';
import { mountStories } from './stories.js?b=f3725d6f4e';
import { compressImage, pickFile, stamp as tick } from '../image.js?b=f3725d6f4e';
import * as wallpapers from '../wallpapers.js?b=f3725d6f4e';
import { groupAvatar } from './groups.js?b=f3725d6f4e';
import * as presence from '../presence.js?b=f3725d6f4e';
import * as owner from '../owner.js?b=f3725d6f4e';

/* the thread menu's glyph, chosen from what the icon set actually has */
const MENU_ICON = 'dots';

/* one presence timer for the thread on screen, replaced on every open */
let presenceTimer = null;


/* Chat preferences: muted_until and archived_at, one row per chat, the same
   table the old client wrote to (user_id, peer, muted_until, archived_at).
   Held in memory and mirrored on the device, so the mute mark is still there
   on a cold start with no network. */
let prefs = new Map();
/* streaks: days in a row where both people wrote, from the database's own view */
let streaks = new Map();
let streaksToday = new Map();
async function loadStreaks(ctx) {
  try {
    const rows = await ctx.api.streaks();
    streaks = new Map();
    streaksToday = new Map();
    (rows || []).forEach((r) => {
      const peer = r.user_a === ctx.me.id ? r.user_b : r.user_a;
      streaks.set(peer, Number(r.count) || 0);
      streaksToday.set(peer, !!r.counted_today);
    });
  } catch (e) {
    /* no streaks read: the chips simply do not appear */
  }
}
function streakChip(peer) {
  const n = streaks.get(peer) || 0;
  if (n < 2) return '';
  const counted = !!streaksToday.get(peer);
  return (
    '<span class="streakchip' + (counted ? '' : ' stale') + '" title="' +
    (counted ? n + ' days in a row, today counted' : n + ' days in a row, today not counted yet') +
    '">' + '\ud83d\udd25 ' + n + '</span>'
  );
}
let showArchived = false;
function prefFor(peer) { return prefs.get(peer) || {}; }
function isMuted(peer) {
  const u = prefFor(peer).muted_until;
  return !!u && new Date(u).getTime() > Date.now();
}
function isArchived(peer) { return !!prefFor(peer).archived_at; }
async function loadPrefs(ctx) {
  try {
    const rows = await ctx.api.prefs(ctx.me.id);
    prefs = new Map((rows || []).map((r) => [r.peer, r]));
    await ctx.store.setMeta('chatPrefs', rows || []);
  } catch (e) {
    const cached = (await ctx.store.getMeta('chatPrefs', [])) || [];
    prefs = new Map(cached.map((r) => [r.peer, r]));
  }
}
async function savePref(ctx, peer, patch) {
  const cur = prefFor(peer);
  prefs.set(peer, Object.assign({}, cur, patch, { peer }));   /* paint at once */
  try {
    await ctx.api.setPref(ctx.me.id, peer, patch);
    await ctx.store.setMeta('chatPrefs', Array.from(prefs.values()));
    return true;
  } catch (e) {
    prefs.set(peer, cur);                           /* put it back if refused */
    throw e;
  }
}

function row(chat, profile, name, muted) {
  const last = chat.last || {};
  const words = { image: 'photo', photo: 'photo', video: 'video', voice: 'voice note', audio: 'voice note', file: 'file' };
  const body = last.deleted_at
    ? 'message deleted'
    : last.body || (last.attachment_type ? words[String(last.attachment_type).toLowerCase()] || 'attachment' : '');
  return (
    // data-peer is a contract with the Android wrapper: it is the only place
    // the peer exists in the DOM, and the watcher reads it to know which chat
    // is open. Renaming it silently kills notifications.
    '<div class="row" data-peer="' + esc(chat.peer) + '">' +
    '<span class="avwrap">' + avatar(profile, { cls: 'row-av' }) + presence.dot(profile && profile.presence) + '</span>' +
    '<div class="mid"><div class="nm"><span class="nmt">' + esc(name) + '</span>' +
    streakChip(chat.peer) +
    (muted ? '<span class="muteico" aria-label="muted">' + icon('mute') + '</span>' : '') +
    owner.badge(profile && profile.id) + '</div>' +
    '<div class="ms">' + esc(body) + '</div></div>' +
    '<span class="right"><div class="tm">' + esc(stamp(last.created_at)) + '</div>' +
    (chat.unread ? '<div class="badge">' + chat.unread + '</div>' : '') +
    '</span></div>'
  );
}

function groupRow(chat, group, who, name, bodyText, muted) {
  const last = chat.last || {};
  return (
    '<div class="row" data-peer="' + esc(chat.peer) + '" data-group="' + esc(chat.group) + '">' +
    groupAvatar(group, { cls: 'row-av' }) +
    '<div class="mid"><div class="nm">' + esc(name) +
    (muted ? '<span class="muteico" aria-label="muted">' + icon('mute') + '</span>' : '') + '</div>' +
    '<div class="ms">' + (who ? '<span class="snd">' + esc(who) + ': </span>' : '') + esc(bodyText) + '</div></div>' +
    '<span class="right"><div class="tm">' + esc(stamp(last.created_at)) + '</div>' +
    (chat.unread ? '<div class="badge">' + chat.unread + '</div>' : '') +
    '</span></div>'
  );
}

export function chatlist(ctx) {
  const el = h(
    '<section class="screen"><header><h1>chats</h1><span class="grow"></span>' +
      '<div class="disc" data-act="new">' + icon('plus') + '</div>' +
      '<div class="disc" data-act="search">' + icon('search') + '</div>' +
      '<div class="me" data-act="you">' + esc(initial(ctx.me.name || '?')) + '</div></header>' +
      '<div class="list" id="list"><div class="empty">loading</div></div>' +
      '' +
      '</section>'
  );
  const list = el.querySelector('#list');
  const people = new Map();

  async function personFor(peer) {
    if (people.has(peer)) return people.get(peer);
    let row = { id: peer, username: peer };
    try {
      const rows = await ctx.api.profiles([peer]);
      if (rows && rows[0]) row = rows[0];
    } catch (e) {
      /* offline: the id is still a fair label until the profile loads */
    }
    const name = (ctx.nickFor && ctx.nickFor(peer)) || row.display_name || row.username || peer;
    const person = { row, name };
    people.set(peer, person);
    return person;
  }

  async function render() {
    const all = await ctx.store.chats(ctx.me.id);
    await loadPrefs(ctx);
    await loadStreaks(ctx);
    const archived = all.filter((c) => isArchived(c.peer));
    const archivedCount = archived.length;
    /* archived chats leave the list, the way the old app hid them: the entry
       at the top is closed until it is tapped, and only then do they appear,
       inside it */
    const chats = all.filter((c) => !isArchived(c.peer));
    if (!all.length) {
      list.innerHTML = '<div class="empty">no chats yet. find someone in friends.</div>';
      return;
    }
    const groups = (await ctx.store.getMeta('groups', [])) || [];
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const rows = [];
    let day = null;
    for (const c of chats) {
      const d = dayLabel(c.last.created_at);
      if (d !== day) {
        day = d;
        rows.push('<div class="day">' + esc(d) + '</div>');
      }
      if (c.group) {
        const group = groupById.get(c.group) || { id: c.group, name: 'group', emoji: '👥' };
        const who = c.last && c.last.sender !== ctx.me.id ? (await personFor(c.last.sender)).name : '';
        const body = c.last && c.last.body
          ? c.last.body
          : c.last && c.last.attachment_type
          ? { image: 'photo', photo: 'photo', video: 'video', voice: 'voice note', audio: 'voice note' }[String(c.last.attachment_type).toLowerCase()] || 'attachment'
          : '';
        rows.push(groupRow(c, group, who, group.name, String(body).slice(0, 90), isMuted(c.peer)));
        continue;
      }
      const person = await personFor(c.peer);
      rows.push(row(c, person.row, person.name, isMuted(c.peer)));
    }
    await owner.load(ctx, all.map((c) => c.peer));
    let inside = '';
    if (archivedCount && showArchived) {
      const inner = [];
      for (const c of archived) {
        if (c.group) {
          const group = groupById.get(c.group) || { id: c.group, name: 'group', emoji: '\ud83d\udc65' };
          inner.push(groupRow(c, group, '', group.name, '', isMuted(c.peer)));
          continue;
        }
        const person = await personFor(c.peer);
        inner.push(row(c, person.row, person.name, isMuted(c.peer)));
      }
      inside = '<div class="archwrap">' + inner.join('') + '</div>';
    }
    let html = rows.join('');
    if (archivedCount) {
      html =
        '<div class="row archrow" data-arch="1">' +
          '<span class="avwrap"><span class="row-av archnum">' + archivedCount + '</span></span>' +
          '<div class="mid"><div class="nm"><span class="nmt">archived</span></div>' +
          '<div class="ms">' + archivedCount + (archivedCount === 1 ? ' chat' : ' chats') +
          (showArchived ? ' shown' : '') + '</div></div>' +
          '<span class="right"><span class="chev">' + (showArchived ? '\u2304' : '\u203a') + '</span></span>' +
        '</div>' + inside + html;
    }
    if (!html) {
      list.innerHTML = '<div class="empty">no chats yet. find someone in friends.</div>';
      return;
    }
    list.innerHTML = html;
    const archRow = list.querySelector('[data-arch]');
    if (archRow) {
      archRow.addEventListener('click', () => {
        showArchived = !showArchived;
        render();
      });
    }
    list.querySelectorAll('.row').forEach((r) => {
      r.addEventListener('click', (e) => {
        if (r.dataset.arch) return;
        if (r.dataset.group) {
          const group = groupById.get(r.dataset.group);
          return ctx.go('thread', { group: r.dataset.group, name: group ? group.name : 'group' });
        }
        const person = people.get(r.dataset.peer);
        const name = person ? person.name : r.dataset.peer;
        // the picture or the name opens the person; anywhere else opens the chat
        const onIdentity = e.target.closest('.row-av, .nm');
        if (onIdentity) return ctx.go('person', { peer: r.dataset.peer, name });
        ctx.go('thread', { peer: r.dataset.peer, name });
      });
    });
  }

  el.querySelector('[data-act=search]').addEventListener('click', () => ctx.go('search'));
  el.querySelector('[data-act=new]').addEventListener('click', () => ctx.go('newgroup'));
  el.querySelector('[data-act=you]').addEventListener('click', () => ctx.go('you'));

  render();
  mountStories(ctx, el);
  (async () => {
    try {
      const rows = await ctx.api.profile(ctx.me.id);
      const me = rows && rows[0];
      if (me && me.avatar_url) {
        const disc = el.querySelector('.me');
        if (disc) {
          disc.classList.add('has-img');
          disc.textContent = '';
          const img = document.createElement('img');
          img.src = me.avatar_url;
          img.alt = '';
          img.onerror = () => {
            disc.classList.remove('has-img');
            disc.textContent = initial(ctx.me.name || '?');
          };
          disc.appendChild(img);
        }
      }
    } catch (e) {
      /* offline: the initial stays */
    }
  })();
  const onSync = () => render();
  if (ctx.bus && ctx.bus.on) ctx.bus.on('nicks', () => render());
  ctx.bus.on('sync', onSync);
  return {
    el,
    onLeave() {
      ctx.bus.off('sync', onSync);
    },
  };
}

/* ---- the thread -------------------------------------------------------- */

function attachment(m) {
  const type = (m.attachment_type || '').toLowerCase();
  const url = m.attachment_url || '';
  const meta = m.attachment_meta || {};
  if (!url) return '';

  /* a sticker is a picture sent as one: no frame and no bubble fill, just the
     cut-out, the way the old app drew it */
  if (meta.sticker) {
    return '<img class="bubble-sticker" loading="lazy" src="' + esc(url) + '" alt="" ' +
      'onerror="this.classList.add(\'failed\')">';
  }
  if (type === 'image' || type === 'photo' || /^image\//.test(type)) {
    return (
      '<div class="frame media" data-open="' + esc(url) + '" data-kind="image">' +
      '<img loading="lazy" src="' + esc(url) + '" alt="" ' +
      'onload="var f=this.parentNode,w=this.naturalWidth,h=this.naturalHeight;if(w&&h){var s=Math.min(232/w,420/h);f.style.width=Math.round(w*s)+\'px\';f.style.height=Math.round(h*s)+\'px\';f.style.aspectRatio=\'auto\'}" ' +
      'onerror="var f=this.parentNode;f.classList.add(\'failed\');f.removeAttribute(\'data-open\');this.remove()">' +
      '</div>'
    );
  }
  /* a video plays where it was sent, the way the old app drew it: the player
     itself in the bubble with the phone's own controls. Tapping it plays; the
     corner button is the only thing that opens the full-screen viewer. */
  if (type === 'video') {
    const dur = meta.duration ? Math.round(meta.duration) + 's' : '';
    return (
      '<div class="frame media vframe">' +
      '<video class="bubble-video" src="' + esc(url) + '" controls playsinline preload="metadata" ' +
      'onloadedmetadata="var f=this.parentNode;if(this.videoWidth&&this.videoHeight){f.style.aspectRatio=this.videoWidth+'/'+this.videoHeight;}" ' +
      'onerror="var f=this.parentNode;f.classList.add(\'failed\')"></video>' +
      (dur ? '<span class="vdur">' + esc(dur) + '</span>' : '') +
      '<button class="vexpand" data-open="' + esc(url) + '" data-kind="video" aria-label="open full screen">' +
      '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="butt"><path d="M7.5 3.5H3.5v4M12.5 16.5h4v-4M16.5 7.5v-4h-4M3.5 12.5v4h4"/></svg>' +
      '</button>' +
      '</div>'
    );
  }
  if (type === 'audio' || type === 'voice' || type === 'voice_note') {
    const dur = meta.duration ? Math.round(meta.duration) + 's' : '';
    return (
      '<div class="voice" data-audio="' + esc(url) + '">' +
      '<span class="play">' + icon('play').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span class="wave">' + new Array(28).fill('<i></i>').join('') + '</span>' +
      (dur ? '<span class="dur">' + esc(dur) + '</span>' : '') +
      '</div>'
    );
  }
  const name = meta.name || meta.filename || type || 'file';
  return '<div class="file"><span>' + esc(name) + '</span></div>';
}


/* A timestamp belongs on the first message, on a new day, or after a gap of
   fifteen minutes - measured from the message before it in this thread, never
   from a fixed clock bucket. */
const GAP_MS = 15 * 60 * 1000;
function needsStamp(m, prev) {
  if (!prev) return true;
  const t = new Date(m.created_at || 0).getTime();
  const p = new Date(prev.created_at || 0).getTime();
  if (!t || !p) return true;
  if (dayLabel(m.created_at) !== dayLabel(prev.created_at)) return true;
  return t - p >= GAP_MS;
}

/* One place builds the thread body, so the gap rule and the day dividers
   cannot drift apart between the first paint and a paged-in chunk. */
function threadHtml(messages, me, opts) {
  let prev = null;
  let day = null;
  const byId = new Map();
  messages.forEach((m) => { if (m.id) byId.set(m.id, m); });
  return messages
    .map((m) => {
      const d = dayLabel(m.created_at);
      let out = '';
      if (d && d !== day) {
        day = d;
        out += '<div class="day">' + esc(d) + '</div>';
        /* a new day starts a new run: in a group the speaker is named again
           after the divider, or a reply from the same person would look like
           it belongs to yesterday's name */
        prev = null;
      }
      out += bubble(m, me, prev, byId, opts);
      prev = m;
      return out;
    })
    .join('');
}

const MEDIA_WORD = { image: 'a photo', photo: 'a photo', video: 'a video', audio: 'a voice note', voice: 'a voice note', file: 'a file' };
function mediaWord(type) {
  return MEDIA_WORD[String(type || '').toLowerCase()] || 'a message';
}

function quoteFor(m, byId) {
  if (!m.reply_to) return '';
  const src = byId && byId.get(m.reply_to);
  const text = src ? (src.body || mediaWord(src.attachment_type)) : 'an earlier message';
  return '<div class="quote"><span class="qi">reply</span><span class="qt">' + esc(String(text).slice(0, 120)) + '</span></div>';
}

function bubble(m, me, prev, byId, opts) {
  const out = m.sender === me;
  const names = (opts && opts.names) || null;
  const cls = out ? 'out' : 'in';
  let inner = '';
  if (m.deleted_at) {
    inner = '<div class="bub ' + cls + ' gone">message deleted</div>';
  } else {
    const media = attachment(m);
    /* the quote belongs inside the bubble, not floating above it */
    const q = quoteFor(m, byId);
    if (media) {
      const isSticker = !!(m.attachment_meta && m.attachment_meta.sticker);
      inner =
        '<div class="bub ' + cls + (isSticker ? ' sticker' : m.body ? ' with-media' : ' media-only') + '">' +
        q +
        media +
        (m.forwarded_from ? '<div class="fwd">forwarded</div>' : '') +
        (m.body ? '<div class="cap">' + esc(m.body) + '</div>' : '') +
        '</div>';
    } else if (m.body) {
      const fwd = m.forwarded_from ? '<div class="fwd">forwarded</div>' : '';
      inner = '<div class="bub ' + cls + '">' + fwd + q + esc(m.body) + '</div>';
    } else {
      inner = '';
    }
  }
  /* own messages say where they got to: one tick sent, two ticks seen, and a
     word when something did not leave the phone */
  const mark =
    out && m.status === 'pending'
      ? '<span class="tick">sending</span>'
      : out && m.status === 'failed'
      ? '<span class="tick bad">not sent</span>'
      : out
      ? '<span class="tick' + (m.seen_at ? ' seen' : '') + '">' + (m.seen_at ? '\u2713\u2713' : '\u2713') + '</span>'
      : '';
  if (!inner) return '';
  const fresh = m.created_at && Date.now() - new Date(m.created_at).getTime() < 2500;
  /* a time is worth showing when it tells you something: the first message,
     a new day, or a gap of a quarter of an hour. Otherwise the row stays clean
     and the tick still gets its place. */
  const show = needsStamp(m, prev);
  const line = (show ? esc(stamp(m.created_at)) : '') + (m.edited_at ? '<span class="ed">edited</span>' : '') + mark;
  const rx = (opts && opts.rx && m.id) ? opts.rx.get(m.id) : null;
  /* one chip per emoji with a count, not a column of chips: five people
     reacting with the same heart is one heart and a five */
  const tally = new Map();
  (rx || []).forEach((r) => tally.set(r.emoji, (tally.get(r.emoji) || 0) + 1));
  const rxHtml = tally.size
    ? '<div class="rxs" data-mid="' + esc(m.id) + '">' +
      [...tally.entries()].map(([emoji, n]) =>
        '<span class="rx1" data-rx="' + esc(emoji) + '">' + emoji + (n > 1 ? '<b>' + n + '</b>' : '') + '</span>'
      ).join('') + '</div>'
    : '';
  /* in a group the reader has to know who is talking: the name goes over the
     first bubble of a run, in that person's own colour, and stops repeating
     until someone else speaks */
  const speaker =
    names && !out && (!prev || prev.sender !== m.sender)
      ? '<div class="sname">' + esc(names.get(m.sender) || '') + '</div>'
      : '';
  return (
    '<div class="grp ' + (out ? 'out' : '') + (fresh ? ' fresh' : '') + (out ? '' : ' in-side') + '" data-cid="' + esc(m.client_id || '') + '" data-id="' + esc(m.id || '') + '">' +
    speaker +
    inner +
    rxHtml +
    (line ? '<div class="stamp">' + line + '</div>' : '') +
    '</div>'
  );
}

export function thread(ctx, params) {
  const groupId = params.group || null;
  const peer = groupId ? 'group:' + groupId : params.peer;
  const peerName = params.name || peer;
  const group = groupId
    ? ((ctx.storeGroups || []).find((g) => g.id === groupId) || { id: groupId, name: peerName, emoji: '👥' })
    : null;
  const el = h(
    '<section class="screen">' +
      '<header class="chat"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      (groupId ? groupAvatar(group) : avatar(params.profile || { username: peerName })) +
      '<span class="who"><span class="nm">' + esc(groupId ? group.name : peerName) + (groupId ? '' : owner.badge(peer)) + '</span>' +
      (groupId ? '<span class="sub" id="gsub"></span>' : '<span class="sub" id="psub"></span>') + '</span>' +
      '<span class="acts">' +
      '<span class="icon" data-act="call">' + icon('call') + '</span>' +
      '<span class="icon" data-act="video">' + icon('video') + '</span>' +
      '<span class="icon" data-act="wall">' + icon('theme') + '</span>' +
      '<span class="icon" data-act="menu">' + icon(MENU_ICON) + '</span>' +
      '</span>' +
      '</header>' +
      '<div class="threadbg" id="threadbg"></div>' +
      '<div class="threadwrap"><div class="thread" id="thread"></div></div>' +
      '<div class="composer"><div class="add" id="add">' + icon('plus').replace(/^<span[^>]*>|<\/span>$/g, '') + '</div>' +
      '<textarea class="field" id="text" rows="1" placeholder="message" autocomplete="off"></textarea>' +
      '<div class="ctl" id="send">' + icon('mic').replace(/^<span[^>]*>|<\/span>$/g, '') + '</div></div>' +
      '</section>'
  );

  /* the old app kept pinned messages per account in a direct chat, and listed
     them from the thread menu. The bar under the header is the same idea, and
     it only appears when there is something pinned. */
  const pinbar = h('<div class="pinbar" id="pinbar" hidden></div>');
  const threadwrap = el.querySelector('.threadwrap');
  el.insertBefore(pinbar, threadwrap);
  let pinned = [];

  /* a group is read one channel at a time, the way the old app did it, and
     the strip under the header is where you move between them */
  let channels = [];
  let activeChannelId = null;
  const pinsFor = new Map();
  const chstrip = h('<div class="chstrip" id="chstrip" hidden></div>');
  if (groupId) el.insertBefore(chstrip, pinbar);

  const list = el.querySelector('#thread');
  const input = el.querySelector('#text');
  const send = el.querySelector('#send');
  /* the header answers to the same resolver as the list, so a nickname shows
     here too and changes the moment it is set */
  const headName = el.querySelector('header .who .nm');
  const paintName = () => {
    const nick = ctx.nickFor ? ctx.nickFor(peer) : '';
    headName.textContent = nick || peerName;
  };
  if (groupId) {
    /* the group's own name and how many are in it, from what the device holds;
       tapping the header opens the members */
    const paintGroup = async () => {
      const groups = (await ctx.store.getMeta('groups', [])) || [];
      const members = (await ctx.store.getMeta('groupMembers', [])) || [];
      const g = groups.find((x) => x.id === groupId);
      if (g) headName.textContent = g.name;
      const n = members.filter((m) => m.group_id === groupId).length;
      const sub = el.querySelector('#gsub');
      if (sub) sub.textContent = n ? n + (n === 1 ? ' member' : ' members') : '';
    };
    paintGroup();
    ctx.bus.on('sync', paintGroup);
    el.querySelector('header.chat .who').addEventListener('click', () =>
      ctx.go('groupinfo', { group: groupId, name: group ? group.name : peerName })
    );
    el.querySelector('header.chat .grpav').addEventListener('click', () =>
      ctx.go('groupinfo', { group: groupId, name: group ? group.name : peerName })
    );
  } else {
    paintName();
    if (ctx.bus && ctx.bus.on) ctx.bus.on('nicks', paintName);
    /* when they were last around, from the presence table, refreshed while the
       thread is open. A row that is not there means they hid it, so nothing
       is printed rather than a guess. */
    const psub = el.querySelector('#psub');
    const ago = (ms) => {
      const m = Math.floor(ms / 60000);
      if (m < 1) return 'just now';
      if (m < 60) return m + 'm ago';
      const h = Math.floor(m / 60);
      if (h < 24) return h + 'h ago';
      const d = Math.floor(h / 24);
      return d === 1 ? 'yesterday' : d + 'd ago';
    };
    const paintPresence = async () => {
      if (!psub) return;
      try {
        const rows = await ctx.api.presenceFor([peer]);
        const r = rows && rows[0];
        if (!r) { psub.textContent = ''; return; }
        const age = Date.now() - new Date(r.last_seen).getTime();
        psub.textContent = age < 90000 ? 'online' : 'last seen ' + ago(age);
      } catch (e) {}
    };
    paintPresence();
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = setInterval(paintPresence, 30000);
  }
  if (ctx.banner) ctx.banner.setOpenPeer(peer);
  /* who is who in a group: one map, filled from the profiles behind the
     members, and falling back to the nickname then the username */
  let speakerNames = new Map();
  async function loadSpeakerNames(messages) {
    if (!groupId) return;
    const ids = [...new Set(messages.map((m) => m.sender).filter((id) => id && id !== ctx.me.id))];
    const known = new Set([...speakerNames.keys()]);
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length) {
      try {
        const rows = (await ctx.api.profiles(missing)) || [];
        for (const r of rows) {
          const nick = ctx.nickFor ? ctx.nickFor(r.id) : '';
          speakerNames.set(r.id, nick || r.display_name || r.username || r.id);
        }
      } catch (e) {
        for (const id of missing) speakerNames.set(id, id);
      }
    }
  }
  const bg = el.querySelector('#threadbg');

  /* Pinned to the newest message. Pictures and voice rows arrive after the
     first paint and grow the thread, so a single scroll after render is not
     enough: stay pinned while the person is at the bottom, and stop pinning the
     moment they scroll up to read. */
  /* A scroll event also fires when we move the thread ourselves, so it cannot
     be the signal for "the person scrolled up". Their own finger or wheel is:
     until they touch it, the newest message stays in view, pictures and all. */
  let stuck = true;
  function pinBottom() {
    if (stuck) list.scrollTop = list.scrollHeight;
  }
  const release = () => { stuck = false; };
  list.addEventListener('wheel', release, { passive: true });
  list.addEventListener('touchstart', release, { passive: true });
  list.addEventListener('mousedown', release);
  list.addEventListener('scroll', () => {
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 60) stuck = true;
  });
  list.addEventListener('load', () => requestAnimationFrame(pinBottom), true);
  if (window.MutationObserver) {
    new MutationObserver(() => requestAnimationFrame(pinBottom)).observe(list, { childList: true, subtree: true });
  }

  /* the wallpaper: painted from the device copy at once, then corrected from
     the account, so a chat opens in the right background with no flash */
  let wall = wallpapers.localGet(peer);
  function paintWall(value) {
    wall = value;
    const css = wallpapers.css(value);
    bg.style.background = css === 'none' ? 'none' : css;
    bg.classList.toggle('on', css !== 'none');
    el.classList.toggle('wallon', css !== 'none');
  }
  paintWall(wall);
  wallpapers.load(ctx, peer).then((v) => { if (v !== wall) paintWall(v); }).catch(() => {});

  function wallSheet() {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">chat background</div>' +
        '<div class="wallgrid">' +
        wallpapers.PRESETS.map((w) =>
          '<button class="wsw' + (w.id === wall ? ' on' : '') + '" data-wall="' + w.id + '">' +
          '<span class="wchip" style="background:' + (w.css === 'none' ? 'transparent' : w.css) + '"></span>' +
          '<span class="wlbl">' + w.label + '</span></button>'
        ).join('') +
        '</div>' +
        '<div class="srow" data-wall="photo"><span class="i">' + icon('plus').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>use your own photo</span></div>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    const close = () => sheet.remove();
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return close();
      const b = ev.target.closest('[data-wall]');
      if (!b) return;
      const id = b.dataset.wall;
      if (id === 'photo') {
        const file = await pickFile({ accept: 'image/*' });
        if (!file) return;
        toast('sending your photo up');
        try {
          const blob = await compressImage(file, { max: 1600, quality: 0.8 });
          const url = await ctx.api.upload(blob, ctx.me.id + '/wallpaper-' + Date.now() + '.jpg');
          await wallpapers.save(ctx, peer, 'photo:' + url);
          paintWall('photo:' + url);
          close();
        } catch (e) {
          toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'that did not upload');
        }
        return;
      }
      await wallpapers.save(ctx, peer, id);
      paintWall(id);
      sheet.querySelectorAll('.wsw').forEach((n) => n.classList.toggle('on', n.dataset.wall === id));
      close();
    });
  }
  el.querySelector('[data-act=wall]').addEventListener('click', wallSheet);

  /* blocked: the thread still shows what was said before, the way in is shut,
     and the way out is one tap */
  function paintBlocked() {
    const on = ctx.isBlocked && ctx.isBlocked(peer);
    const old = el.querySelector('.blockedbar');
    if (old) old.remove();
    el.classList.toggle('isblocked', !!on);
    el.querySelectorAll('[data-act=call], [data-act=video]').forEach((b) => {
      b.classList.toggle('off', !!on);
      if (!b.dataset.wired) {
        b.dataset.wired = '1';
        b.addEventListener('click', () => {
          if (ctx.isBlocked && ctx.isBlocked(peer)) {
            toast('you blocked them. unblock to call.');
            return;
          }
          const kind = b.dataset.act === 'video' ? 'video' : 'audio';
          if (!ctx.calls) return;
          if (groupId) ctx.calls.startGroup(groupId, kind);
          else ctx.calls.start(peer, kind);
        });
      }
    });
    if (!on) {
      if (list.querySelector('.empty.blocked')) render();
      return;
    }
    const empty = list.querySelector('.empty');
    if (empty) empty.textContent = 'you blocked them, so this thread is closed.';
    const bar = h(
      '<div class="blockedbar"><span>you blocked them. their messages will not reach you.</span>' +
      '<button class="mini" data-act="unblock">unblock</button></div>'
    );
    bar.querySelector('[data-act=unblock]').addEventListener('click', async () => {
      try {
        await ctx.api.unblock(ctx.me.id, peer);
        ctx.setBlocked(peer, false);
        paintBlocked();
        toast('unblocked');
      } catch (e) {
        toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'that did not work');
      }
    });
    el.querySelector('.composer').before(bar);
    /* the bar takes height off the thread, so keep the newest message in view */
    list.scrollTop = list.scrollHeight;
  }
  paintBlocked();
  if (ctx.bus && ctx.bus.on) ctx.bus.on('blocked', paintBlocked);
  let hasMore = false;
  let loading = false;

  function atBottom() {
    return list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  }

  let rxMap = new Map();

  function paintPins() {
    if (!pinned.length) {
      pinbar.hidden = true;
      pinbar.innerHTML = '';
      return;
    }
    pinbar.hidden = false;
    pinbar.innerHTML =
      '<span class="pi">' + icon('lock').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span class="pt">' + pinned.length + ' pinned</span>';
  }

  function pinsSheet() {
    if (!pinned.length) return;
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">pinned messages</div>' +
        pinned
          .map(
            (m) =>
              '<div class="srow pined"><span class="i">' + icon('chats').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
              '<span class="ptxt">' + esc(m.body || MEDIA_WORD[String(m.attachment_type || '').toLowerCase()] || 'a message') + '</span>' +
              '<button class="mini" data-unpin="' + esc(m.id) + '">unpin</button></div>'
          )
          .join('') +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      const b = ev.target.closest('[data-unpin]');
      if (!b) return;
      try {
        if (groupId) {
          await ctx.api.pinMessage(b.dataset.unpin, false);
          await loadChannelPins();
        } else {
          await ctx.api.setMark(b.dataset.unpin, ctx.me.id, 'pin', false);
          pinned = pinned.filter((m) => m.id !== b.dataset.unpin);
          paintPins();
        }
        sheet.remove();
        toast('unpinned');
      } catch (e) {
        toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not unpin');
      }
    });
  }
  pinbar.addEventListener('click', pinsSheet);

  /* ---- channels ------------------------------------------------------- */
  function paintChstrip() {
    if (!groupId || !channels.length) { chstrip.hidden = true; chstrip.innerHTML = ''; return; }
    chstrip.hidden = false;
    chstrip.innerHTML = channels
      .map((c) =>
        '<button class="chchip' + (c.id === activeChannelId ? ' on' : '') + (c.locked ? ' locked' : '') + '" data-ch="' + esc(c.id) + '">' +
        '<span class="chhash">' + (c.locked ? icon('lock').replace(/^<span[^>]*>|<\/span>$/g, '') : '#') + '</span>' +
        '<span class="chname">' + esc(c.name) + '</span>' +
        (pinsFor.get(c.id) ? '<span class="chpins">' + pinsFor.get(c.id) + '</span>' : '') +
        '</button>'
      )
      .join('') +
      '<button class="chadd" data-ch-new="1" aria-label="new channel">+</button>';
    const on = chstrip.querySelector('.chchip.on');
    if (on) chstrip.scrollLeft = Math.max(0, on.offsetLeft - 40);
  }

  async function loadChannelPins() {
    if (!activeChannelId) { pinned = []; paintPins(); return; }
    try {
      const rows = await ctx.api.channelPins(activeChannelId);
      pinned = Array.isArray(rows) ? rows : [];
      pinsFor.set(activeChannelId, pinned.length);
    } catch (e) {
      pinned = [];
    }
    paintPins();
    paintChstrip();
  }

  async function loadChannels(prefer) {
    if (!groupId) return;
    try {
      const list = await ctx.api.groupChannelsFor(groupId);
      channels = Array.isArray(list) ? list : [];
    } catch (e) {
      channels = [];
    }
    const saved = prefer || localStorage.getItem('hush.channel.' + groupId);
    const open =
      channels.find((c) => c.id === saved && !c.locked) ||
      channels.find((c) => !c.locked) ||
      channels[0] ||
      null;
    activeChannelId = open ? open.id : null;
    if (open) localStorage.setItem('hush.channel.' + groupId, open.id);
    paintChstrip();
    await loadChannelPins();
  }

  async function switchChannel(id) {
    const c = channels.find((x) => x.id === id);
    if (!c || c.id === activeChannelId) return;
    if (c.locked) { toast('that channel is for other roles.'); return; }
    activeChannelId = id;
    localStorage.setItem('hush.channel.' + groupId, id);
    await loadChannelPins();
    paintChstrip();
    await render();
  }

  /* one small sheet for a name, the way the old app asked for one */
  function askName(title, value, onOk) {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">' + esc(title) + '</div>' +
        '<input class="askin" id="askin" type="text" value="' + esc(value || '') + '" placeholder="name" autocomplete="off">' +
        '<button class="mopt" data-ok="1">save</button>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    const input = sheet.querySelector('#askin');
    const go = async () => {
      const v = input.value.trim();
      if (!v) { toast('give the channel a name.'); return; }
      sheet.remove();
      await onOk(v);
    };
    sheet.addEventListener('click', (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      if (ev.target.closest('[data-ok]')) go();
    });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    setTimeout(() => input.focus(), 60);
  }

  function confirmSheet(text, onYes) {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">' + esc(text) + '</div>' +
        '<button class="mopt" data-yes="1">delete</button>' +
        '<button class="mopt" data-close="1">cancel</button>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      if (ev.target.closest('[data-yes]')) { sheet.remove(); onYes(); }
    });
  }

  /* Who may use a channel, the old app's rule kept: no roles ticked means the
     whole group gets in, and once a channel names roles only those get in. */
  async function lockSheet(channelId, name) {
    let catalog = [];
    let current = [];
    let forced = null;
    try {
      const groups = (await ctx.store.getMeta('groups', [])) || [];
      const g = groups.find((x) => x.id === groupId);
      const mine = g && g.created_by === ctx.me.id;
      const both = await Promise.all([
        ctx.api.rolesCatalog(),
        ctx.api.channelPerms(channelId),
        mine ? ctx.api.profile(ctx.me.id) : Promise.resolve([]),
      ]);
      catalog = Array.isArray(both[0]) ? both[0] : [];
      current = Array.isArray(both[1]) ? both[1] : [];
      /* The creator of the group keeps their own role on every channel. The
         site owner is already let through by the server, so this is for the
         ordinary person who made a group: without it they can tick a role
         nobody has and shut themselves out of their own channel, with no way
         back inside the app. */
      const me = mine && both[2] && both[2][0];
      if (me && me.role && me.role !== 'owner') forced = me.role;
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not read the roles');
      return;
    }
    const allowed = new Set(current.filter((r) => r.can_read).map((r) => r.role));
    /* the creator's own row is one this sheet put there, or will, and it comes
       off again when the list empties: no roles means everyone, which is the
       old app's way back to an open channel */
    let forcedWritten = false;
    /* a channel that already names roles but not the creator's own is repaired
       as soon as they open this sheet */
    if (forced && allowed.size && !allowed.has(forced)) {
      try {
        await ctx.api.channelPermSet(channelId, forced);
        allowed.add(forced);
        forcedWritten = true;
      } catch (e) {
        /* the sheet still shows the truth below */
      }
    }
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h('<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet"><div id="lockbody"></div></div></div>');
    document.body.appendChild(sheet);
    const body = sheet.querySelector('#lockbody');
    const paint = () => {
      body.innerHTML =
        /* the way out sits at the top of the sheet and stays there while the
           list scrolls, so it never needs a scroll to be found */
        '<div class="wheadbar"><div class="micro whead">who can use #' + esc(name) + '</div>' +
        '<button class="wdone" data-close="1">done</button></div>' +
        '<div class="chnote">' + (allowed.size
          ? 'only these roles get in. everyone else cannot read or post here.'
          : forced
          ? 'nobody ticked: everyone in this group can read and post here. your own role stays on the list the moment you name any.'
          : 'nobody ticked: everyone in this group can read and post here.') + '</div>' +
        (forced
          ? '<div class="chnote">you made this group, so your own role always stays on this list.</div>'
          : '') +
        catalog.map((r) => {
          const on = allowed.has(r.key) || r.key === forced;
          const pinned = r.key === forced;
          return (
            '<button class="mopt chrole' + (on ? ' on' : '') + (pinned ? ' forced' : '') + '"' +
            (pinned ? ' aria-disabled="true"' : ' data-role="' + esc(r.key) + '"') + '>' +
            '<span class="rlbl">' + esc(r.label || r.key) + '</span>' +
            (on ? '<span class="rtick">' + icon('check').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' : '') +
            '</button>'
          );
        }).join('');
    };
    paint();
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) {
        sheet.remove();
        await loadChannels();
        await render();
        return;
      }
      const b = ev.target.closest('[data-role]');
      if (!b) return;
      const role = b.dataset.role;
      const on = !allowed.has(role);
      try {
        /* the first role named on a channel takes the creator's own role with
           it, so naming a role can never shut them out of their own channel */
        if (on && forced && !allowed.has(forced)) {
          await ctx.api.channelPermSet(channelId, forced);
          allowed.add(forced);
          forcedWritten = true;
        }
        if (on) await ctx.api.channelPermSet(channelId, role);
        else await ctx.api.channelPermClear(channelId, role);
        /* the last role off means the channel is open to the group again, so
           the creator's own row comes off with it */
        if (!on) {
          allowed.delete(role);
          /* the creator's own row is not a choice, so when it is all that is
             left the channel goes back to the whole group, the way clearing
             every role used to */
          if (forced && allowed.size === 1 && allowed.has(forced)) allowed.delete(forced);
          if (!allowed.size && forced) {
            await ctx.api.channelPermClear(channelId, forced);
            allowed.delete(forced);
            forcedWritten = false;
          }
        }
      } catch (e) {
        toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not change that');
        return;
      }
      if (on) allowed.add(role);
      paint();
    });
  }

  function channelsSheet() {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">channels</div>' +
        channels
          .map(
            (c) =>
              '<div class="chrow"><button class="mopt chpick" data-ch-open="' + esc(c.id) + '">' +
              '<span class="chhash">' + (c.locked ? 'locked' : '#') + '</span>' + esc(c.name) + '</button>' +
              '<button class="mini" data-ch-rename="' + esc(c.id) + '">rename</button>' +
              '<button class="mini" data-ch-who="' + esc(c.id) + '">who</button>' +
              (channels.length > 1 ? '<button class="mini" data-ch-del="' + esc(c.id) + '">delete</button>' : '') +
              '</div>'
          )
          .join('') +
        '<button class="mopt" data-ch-new="1">+ new channel</button>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      if (ev.target.closest('[data-ch-new]')) {
        sheet.remove();
        askName('new channel', '', async (name) => {
          try {
            /* the new channel opens, the way the old app left you in it */
            const made = await ctx.api.channelCreate(groupId, name);
            const madeId = Array.isArray(made) ? (made[0] && made[0].id) || made[0] : (made && made.id) || null;
            await loadChannels(madeId || undefined);
            await render();
            toast('#' + name.toLowerCase().replace(/\s+/g, '-') + ' created');
          } catch (e) {
            toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not create that channel');
          }
        });
        return;
      }
      const open = ev.target.closest('[data-ch-open]');
      if (open) { sheet.remove(); await switchChannel(open.dataset.chOpen); return; }
      const who = ev.target.closest('[data-ch-who]');
      if (who) {
        const id = who.dataset.chWho;
        const c = channels.find((x) => x.id === id);
        sheet.remove();
        lockSheet(id, c ? c.name : '');
        return;
      }
      const ren = ev.target.closest('[data-ch-rename]');
      if (ren) {
        const id = ren.dataset.chRename;
        const c = channels.find((x) => x.id === id);
        sheet.remove();
        askName('rename channel', c ? c.name : '', async (name) => {
          try {
            await ctx.api.channelRename(id, name);
            await loadChannels(id);
            await render();
            toast('renamed');
          } catch (e) {
            toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not rename that');
          }
        });
        return;
      }
      const del = ev.target.closest('[data-ch-del]');
      if (del) {
        const id = del.dataset.chDel;
        const c = channels.find((x) => x.id === id);
        sheet.remove();
        confirmSheet('delete #' + (c ? c.name : '') + '? its messages move to the first channel. nothing is lost.', async () => {
          try {
            await ctx.api.channelDelete(id);
            await loadChannels();
            await render();
            toast('channel deleted');
          } catch (e) {
            toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not delete that');
          }
        });
      }
    });
  }

  chstrip.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-ch-new]')) return channelsSheet();
    const b = ev.target.closest('[data-ch]');
    if (b) switchChannel(b.dataset.ch);
  });

  /* the chat menu, where the old app kept mute and archive: mute is eight
     hours at a time, and archiving takes the chat out of the list */
  function menuSheet() {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const muted = isMuted(peer);
    const archived = isArchived(peer);
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="micro whead">' + esc(groupId ? group.name : peerName) + '</div>' +
        (groupId ? '<button class="mopt" data-open="channels">channels</button>' : '') +
        '<button class="mopt" data-pref="mute">' + (muted ? 'unmute notifications' : 'mute for 8 hours') + '</button>' +
        '<button class="mopt" data-pref="archive">' + (archived ? 'unarchive chat' : 'archive chat') + '</button>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      if (ev.target.closest('[data-open=channels]')) { sheet.remove(); return channelsSheet(); }
      const b = ev.target.closest('[data-pref]');
      if (!b) return;
      const which = b.dataset.pref;
      sheet.remove();
      const now = Date.now();
      const patch = which === 'mute'
        ? { muted_until: muted ? null : new Date(now + 8 * 3600 * 1000).toISOString() }
        : { archived_at: archived ? null : new Date(now).toISOString() };
      try {
        await savePref(ctx, peer, patch);
        if (which === 'mute') toast(patch.muted_until ? 'muted for 8 hours' : 'notifications back on');
        else {
          toast(patch.archived_at ? 'archived' : 'unarchived');
          if (patch.archived_at) ctx.go('chats');
        }
      } catch (e) {
        toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not save that');
      }
    });
  }
  el.querySelector('[data-act=menu]').addEventListener('click', menuSheet);
  loadPrefs(ctx);

  async function render({ keepScroll = false } = {}) {
    const stick = keepScroll ? atBottom() : true;
    const page = await ctx.store.thread(peer, ctx.me.id, { limit: 40 });
    hasMore = page.hasMore;
    /* one channel at a time. A message from before channels existed carries
       none, and it belongs to the group's first channel and no other: a
       channel-less message that followed you into every channel would read as
       if it had moved with you. */
    const firstChannelId = channels.length ? channels[0].id : null;
    const shown = groupId && activeChannelId
      ? page.messages.filter((m) =>
          m.channel_id ? m.channel_id === activeChannelId : activeChannelId === firstChannelId
        )
      : page.messages;
    await loadSpeakerNames(shown);
    /* what people put on these messages, read once per paint */
    const ids = shown.map((m) => m.id).filter(Boolean);
    try {
      const rows = await ctx.api.reactionsFor(ids);
      rxMap = new Map();
      (rows || []).forEach((r) => {
        if (!rxMap.has(r.message_id)) rxMap.set(r.message_id, []);
        rxMap.get(r.message_id).push(r);
      });
    } catch (e) {
      rxMap = new Map();
    }
    /* pins are per account in a direct chat, the way the old app had them */
    if (!groupId) {
      try {
        const marks = await ctx.api.marksFor(ids, ctx.me.id);
        const byId = new Map(shown.map((m) => [m.id, m]));
        pinned = (marks || []).filter((m) => m.kind === 'pin').map((m) => byId.get(m.message_id)).filter(Boolean);
      } catch (e) {
        pinned = [];
      }
      paintPins();
    }
    list.innerHTML =
      threadHtml(shown, ctx.me.id, { rx: rxMap, names: groupId ? speakerNames : null }) ||
      '<div class="empty">no messages yet</div>';
    /* the dots were inside the list that just got replaced */
    dots = null;
    if (stick) { stuck = true; requestAnimationFrame(pinBottom); }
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
        threadHtml(page.messages, ctx.me.id, { rx: rxMap, names: groupId ? speakerNames : null }) + list.innerHTML;
      list.scrollTop = list.scrollHeight - before + keep;
    }
    loading = false;
  }

  list.addEventListener('scroll', () => {
    if (list.scrollTop < 60) loadOlder();
  });

  el.querySelector('[data-back]').addEventListener('click', () => {
    if (ctx.banner) ctx.banner.setOpenPeer(null);
    ctx.back();
  });

  /* ---- attachments ---------------------------------------------------- */
  /* The sheet only carries what the app can actually do. Voice notes need a
     recorder and contacts need a permission flow, so they are not here yet:
     a row that does nothing is worse than a row that is not there. */
  function openSheet() {
    const sheet = h(
      '<div class="sheetwrap">' +
        '<div class="scrim" data-close="1"></div>' +
        '<div class="sheet">' +
        '<div class="srow" data-pick="photo"><span class="i">' + icon('camera').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>photo</span></div>' +
        '<div class="srow" data-pick="video"><span class="i">' + icon('videos').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>video</span></div>' +
        '<div class="srow" data-pick="file"><span class="i">' + icon('storage').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>file</span></div>' +
        '<div class="srow" data-pick="sticker"><span class="i">' + icon('heart').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>sticker</span></div>' +
        '</div></div>'
    );
    el.appendChild(sheet);
    const close = () => {
      sheet.classList.add('closing');
      setTimeout(() => sheet.remove(), 300);
    };
    sheet.querySelector('[data-close]').addEventListener('click', close);
    sheet.querySelectorAll('[data-pick]').forEach((rowEl) => {
      rowEl.addEventListener('click', async () => {
        const kind = rowEl.dataset.pick;
        close();
        if (kind === 'sticker') return stickerSheet();
        const accept = kind === 'photo' ? 'image/*' : kind === 'video' ? 'video/*' : '*/*';
        const file = await pickFile({ accept });
        if (file) await sendAttachment(file, kind);
      });
    });
  }

  /* ---- stickers ------------------------------------------------------- */
  /* The old app's shape: a grid of the stickers you made, a button to make one
     from a photo, and a close. A sticker is a square cut from a picture, sent
     as a message with attachment_meta.sticker so it draws without a frame. */
  let stickerList = null;

  function stickerSheet() {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet wallsheet">' +
        '<div class="wheadbar"><div class="micro whead">stickers</div>' +
        '<button class="wdone" data-close="1">done</button></div>' +
        '<div class="stkgrid" id="stkgrid"></div>' +
        '<button class="mopt" data-stk-new="1">make a sticker from a photo</button>' +
        '</div></div>'
    );
    document.body.appendChild(sheet);
    const grid = sheet.querySelector('#stkgrid');
    const paint = () => {
      if (!stickerList) { grid.innerHTML = '<div class="stkempty">reading your stickers…</div>'; return; }
      grid.innerHTML = stickerList.length
        ? stickerList
            .map((st) => '<button class="stkcell" data-stk="' + esc(st.url) + '"><img src="' + esc(st.url) + '" alt=""></button>')
            .join('')
        : '<div class="stkempty">no stickers yet. make one from a photo.</div>';
    };
    paint();
    ctx.api
      .stickers(ctx.me.id)
      .then((rows) => { stickerList = rows || []; paint(); })
      .catch(() => { stickerList = []; grid.innerHTML = '<div class="stkempty">could not read your stickers.</div>'; });
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      if (ev.target.closest('[data-stk-new]')) {
        sheet.remove();
        const file = await pickFile({ accept: 'image/*' });
        if (file) makeSticker(file);
        return;
      }
      const b = ev.target.closest('[data-stk]');
      if (!b) return;
      sheet.remove();
      await sendSticker(b.dataset.stk);
    });
  }

  function cropSquare(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const side = Math.min(img.width, img.height);
          const size = Math.min(512, side);
          const cv = document.createElement('canvas');
          cv.width = size;
          cv.height = size;
          cv.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
          cv.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/png');
        } catch (e) { reject(e); }
      };
      img.onerror = () => reject(new Error('bad image'));
      img.src = URL.createObjectURL(file);
    });
  }

  async function makeSticker(file) {
    toast('making your sticker…');
    try {
      const blob = await cropSquare(file);
      const url = await ctx.api.upload(blob, ctx.me.id + '/sticker-' + Date.now() + '.png');
      try {
        const row = await ctx.api.addSticker(ctx.me.id, url);
        stickerList = [row].concat(stickerList || []).filter(Boolean);
        toast('sticker saved');
      } catch (e) {
        /* the picture is up but the row was refused: say so rather than
           pretending it was kept */
        toast('could not save that sticker.');
        return;
      }
      stickerSheet();
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not make that sticker.');
    }
  }

  async function sendSticker(url) {
    if (!url) return;
    await ctx.store.queueMessage({
      peer,
      group_id: groupId || undefined,
      channel_id: groupId ? activeChannelId : null,
      sender: ctx.me.id,
      recipient: groupId ? null : peer,
      body: null,
      attachment_url: url,
      attachment_type: 'image',
      attachment_meta: { sticker: true },
      created_at: new Date().toISOString(),
    });
    await render();
    ctx.bus.emit('sync');
    try { await ctx.sync.once(); } catch (e) { /* stays pending */ }
    await render({ keepScroll: true });
    ctx.bus.emit('sync');
  }

  /* One path for a picked file: compress pictures, upload, then send the
     message with its attachment. Errors are shown, never swallowed. */
  async function sendAttachment(file, kind) {
    const MAX = 25 * 1024 * 1024;
    if (file.size > MAX) {
      toast('that file is too big. 25 MB is the limit.');
      return;
    }
    toast(kind === 'photo' ? 'sending photo' : 'sending ' + kind);
    try {
      const blob = kind === 'photo' ? await compressImage(file) : file;
      const ext = (blob.type && blob.type.split('/')[1]) || (file.name || '').split('.').pop() || 'bin';
      const clean = String(ext).replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin';
      const path = ctx.me.id + '/chat-' + tick() + '.' + clean;
      const url = await ctx.api.upload(blob, path);
      const type = kind === 'photo' ? 'image' : kind === 'video' ? 'video' : 'file';
      const meta = kind === 'file' ? { name: file.name, size: file.size, mime: file.type } : { size: blob.size, mime: blob.type };
      /* in a group the message belongs to the group and the channel that is
         open, never to a recipient handle: 'group:<id>' is not a uuid and the
         row was rejected for it */
      await ctx.store.queueMessage({
        peer,
        group_id: groupId || undefined,
        channel_id: groupId ? activeChannelId : null,
        sender: ctx.me.id,
        recipient: groupId ? null : peer,
        body: null,
        attachment_url: url,
        attachment_type: type,
        attachment_meta: meta,
        created_at: new Date().toISOString(),
      });
      await render();
      ctx.bus.emit('sync');
      await ctx.sync.once();
      await render({ keepScroll: true });
      ctx.bus.emit('sync');
    } catch (e) {
      toast(e.status === 0 ? 'no connection. it will send when you are back.' : e.message || 'that did not send');
    }
  }
  // a test seam, the same code the sheet calls
  el._sendAttachment = sendAttachment;

  /* a long press opens the message menu; a plain tap still arms a reply */
  let lpTimer = null;
  let lpFired = false;
  const stopLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
  list.addEventListener('pointerdown', (e) => {
    const grp = e.target.closest('.grp');
    if (!grp || (!grp.dataset.id && !grp.dataset.cid)) return;
    lpFired = false;
    stopLp();
    lpTimer = setTimeout(async () => {
      lpFired = true;
      const page = await ctx.store.thread(peer, ctx.me.id, { limit: 60 });
      /* a message that never reached the server has no id of its own, only the
         local one it was made with */
      const msg = grp.dataset.id
        ? page.messages.find((x) => x.id === grp.dataset.id)
        : page.messages.find((x) => x.client_id === grp.dataset.cid);
      if (!msg) return;
      msgactions.openMenu(ctx, msg, {
        groupPin: !!groupId,
        onDone: () => {
          render({ keepScroll: true });
          if (groupId) loadChannelPins();
        },
        onReply: (m2) => { replyTo = m2; paintReply(); input.focus(); },
      });
    }, 420);
  }, { passive: true });
  ['pointerup', 'pointercancel', 'pointermove', 'pointerleave', 'scroll'].forEach((ev) =>
    list.addEventListener(ev, stopLp, { passive: true })
  );

  /* a message that says "not sent" is tapped to send it again: the words were
     an admission with nothing behind them before */
  async function sendAgain(clientId) {
    const rec = await ctx.store.retry(clientId);
    if (!rec) return;
    toast('sending again');
    await render({ keepScroll: true });
    ctx.bus.emit('sync');
    try { await ctx.sync.once(); } catch (err) { /* it stays in the queue */ }
    await render({ keepScroll: true });
    ctx.bus.emit('sync');
  }

  list.addEventListener('click', async (e) => {
    if (lpFired) { lpFired = false; return; }
    const failed = e.target.closest('.grp[data-cid]');
    if (failed && !failed.dataset.id) { await sendAgain(failed.dataset.cid); return; }
    const chip = e.target.closest('.rxs .rx1');
    if (chip) {
      const mid = chip.parentElement.dataset.mid;
      const emoji = chip.dataset.rx;
      try {
        const mine = await ctx.api.reactionsFor([mid]);
        const has = (mine || []).some((r) => r.user_id === ctx.me.id && r.emoji === emoji);
        if (has) await ctx.api.unreact(mid, ctx.me.id);
        else await ctx.api.react(mid, emoji, ctx.me.id);
        await render({ keepScroll: true });
      } catch (err) {
        toast(err.status === 0 ? 'no connection' : 'could not change that');
      }
      return;
    }

    const open = e.target.closest('[data-open]');
    if (open) {
      ctx.go('viewer', { url: open.dataset.open, kind: open.dataset.kind });
      return;
    }
    const grp = e.target.closest('.grp');
    if (grp && grp.dataset.id && !e.target.closest('[data-open], [data-audio]')) {
      const page = await ctx.store.thread(peer, ctx.me.id, { limit: 60 });
      const m = page.messages.find((x) => x.id === grp.dataset.id);
      if (m) {
        replyTo = m;
        paintReply();
        input.focus();
      }
      return;
    }
    const audio = e.target.closest('[data-audio]');
    if (audio) playVoice(audio);
  });

  /* voice notes play in place; the bar fills as it goes, nothing faked */
  let current = null;
  function playVoice(box) {
    const url = box.dataset.audio;
    if (current && current.box === box) {
      current.el.paused ? current.el.play() : current.el.pause();
      return;
    }
    if (current) {
      current.el.pause();
      current.box.querySelectorAll('.wave i').forEach((i) => i.classList.remove('p'));
    }
    const el = new Audio(url);
    current = { el, box };
    el.addEventListener('timeupdate', () => {
      const bars = box.querySelectorAll('.wave i');
      const n = Math.round((el.currentTime / (el.duration || 1)) * bars.length);
      bars.forEach((b, i) => b.classList.toggle('p', i < n));
    });
    el.addEventListener('ended', () => {
      box.querySelectorAll('.wave i').forEach((i) => i.classList.remove('p'));
    });
    el.play().catch(() => {
      box.classList.add('bad');
    });
  }

  /* ---- reply -------------------------------------------------------- */
  let replyTo = null;
  function paintReply() {
    const old = el.querySelector('.replybar');
    if (old) old.remove();
    if (!replyTo) return;
    const bar = h(
      '<div class="replybar"><span class="qi">reply</span>' +
      '<span class="qt">' + esc(String(replyTo.body || mediaWord(replyTo.attachment_type)).slice(0, 90)) + '</span>' +
      '<button class="mini x" data-act="noreply">' + icon('close').replace(/^<span[^>]*>|<\/span>$/g, '') + '</button></div>'
    );
    bar.querySelector('[data-act=noreply]').addEventListener('click', () => {
      replyTo = null;
      paintReply();
    });
    el.querySelector('.composer').before(bar);
  }

  /* ---- typing ------------------------------------------------------- */
  /* one row per pair, overwritten as you type, and read back while the thread
     is open. The dots are only shown for a row from the last six seconds, so a
     closed tab cannot leave them stuck on. */
  let typingSent = 0;
  let typingTimer = null;
  let dots = null;
  function showDots(on) {
    if (on && !dots) {
      dots = h('<div class="typingdots"><i></i><i></i><i></i></div>');
      list.appendChild(dots);
      /* the row is new, so its height is only known after layout: scroll on
         the next frame or the dots stay under the composer's edge */
      requestAnimationFrame(pinBottom);
    } else if (!on && dots) {
      dots.remove();
      dots = null;
    }
  }
  async function pollTyping() {
    if (document.hidden || groupId) return;
    try {
      const rows = await ctx.api.typingWith(ctx.me.id, peer);
      const row = rows && rows[0];
      const fresh = row && Date.now() - new Date(row.updated_at).getTime() < 6000;
      showDots(!!fresh);
    } catch (e) {}
  }
  const typingPoll = setInterval(pollTyping, 3500);
  pollTyping();
  const stopTyping = () => {
    clearInterval(typingPoll);
    clearTimeout(typingTimer);
  };
  el._onLeave = stopTyping;

  function noteTyping() {
    if (groupId) return;
    const now = Date.now();
    if (now - typingSent < 2000) return;
    typingSent = now;
    ctx.api.setTyping(ctx.me.id, peer).catch(() => {});
  }

  function refreshSend() {
    const typed = input.value.trim().length > 0;
    send.innerHTML = (typed ? icon('send') : icon('mic')).replace(/^<span[^>]*>|<\/span>$/g, '');
    send.classList.toggle('ready', typed);
  }

  async function doSend() {
    const body = input.value.trim();
    if (!body) return;
    const replyId = replyTo ? replyTo.id : null;
    input.value = '';
    input.style.height = 'auto';
    replyTo = null;
    paintReply();
    refreshSend();
    const channelId = groupId ? activeChannelId : null;
    const rec = await ctx.store.queueMessage({
      peer,
      group_id: groupId || undefined,
      channel_id: channelId,
      sender: ctx.me.id,
      recipient: groupId ? null : peer,
      body,
      reply_to: replyId,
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

  el.querySelector('#add').addEventListener('click', openSheet);
  /* Enter makes a new line. Only the arrow sends, which is what the design
     asks for and what stops a half-written message going out by accident. */
  input.addEventListener('input', () => {
    refreshSend();
    noteTyping();
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 132) + 'px';
  });
  send.addEventListener('click', doSend);

  if (groupId) loadChannels().then(() => render());
  else render();
  /* the header shows the real picture as soon as the profile is here */
  (async () => {
    try {
      const rows = await ctx.api.profiles([peer]);
      if (rows && rows[0]) {
        const head = el.querySelector('header.chat .av, header.chat .avbig');
        if (head) head.outerHTML = avatar(rows[0]);
        /* the name too: a route that arrives with only a peer id (the Android
           wrapper, a banner tap) would otherwise show the raw uuid */
        const nmEl = el.querySelector('header.chat .who .nm');
        if (nmEl) nmEl.textContent = (ctx.nickFor && ctx.nickFor(peer)) || rows[0].display_name || rows[0].username || peer;
      }
    } catch (e) {
      /* offline: the initial stays, which is the honest empty state */
    }
  })();
  /* opening the thread clears the unread on both sides */
  (async () => {
    try {
      if (groupId) {
        await ctx.store.markGroupSeen(groupId, ctx.me.id);
      } else {
        await ctx.store.markPeerSeen(peer, ctx.me.id);
        await ctx.api.markSeen(ctx.me.id, peer);
      }
      ctx.bus.emit('sync');
    } catch (e) {
      /* offline: the count clears next time the connection is there */
    }
  })();
  /* A message that lands while this thread is open is already being read, so
     it is marked seen on the way in. Without this the chat list kept its old
     count and its old preview: the thread showed the message, the list behind
     it still said four unread. */
  /* someone started a call in this group: say so here, with one tap in */
  if (groupId && ctx.bus) {
    ctx.bus.on('gcall', (p) => {
      if (!p || p.groupId !== groupId) return;
      if (el.querySelector('.gcallbar')) return;
      const bar = h(
        '<div class="gcallbar"><span class="gdot"></span><span class="gtxt">a group call started</span>' +
        '<button class="mini join">join</button></div>'
      );
      bar.querySelector('.join').addEventListener('click', () => {
        bar.remove();
        if (ctx.calls) ctx.calls.joinGroup({ id: p.id, groupId: p.groupId, kind: p.kind, title: p.title });
      });
      el.querySelector('.composer').before(bar);
      list.scrollTop = list.scrollHeight;
    });
  }
  const onSync = async () => {
    await render({ keepScroll: true });
    try {
      if (groupId) await ctx.store.markGroupSeen(groupId, ctx.me.id);
      else await ctx.store.markPeerSeen(peer, ctx.me.id);
    } catch (e) {
      /* the count clears next time the thread opens */
    }
  };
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

/* Full screen for one picture or one video. Nothing to invent here: the media
   is either there or the screen says it could not load. */
export function viewer(ctx, params) {
  const kind = params.kind === 'video' ? 'video' : 'image';
  const url = params.url || '';
  const el = h(
    '<section class="screen viewer">' +
      '<div class="vtop"><span class="icon" data-back="1">' + icon('close') + '</span></div>' +
      '<div class="vbody">' +
      (kind === 'video'
        ? '<video src="' + esc(url) + '" controls autoplay playsinline></video>'
        : '<img src="' + esc(url) + '" alt="">') +
      '<div class="vmsg">could not load it. the file may have expired.</div>' +
      '</div></section>'
  );
  const media = el.querySelector('img,video');
  media.addEventListener('error', () => el.classList.add('bad'));
  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());
  return { el };
}
