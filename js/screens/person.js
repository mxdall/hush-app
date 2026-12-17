/* One person: their picture, their banner, their name, when they joined, the
   counts we can actually read, and the way into the conversation. Every path
   into a person lands here, and there is always a way back. */
import { h, icon, esc, avatar, stamp, toast } from '../ui.js?b=6996331b7b';
import * as owner from '../owner.js?b=6996331b7b';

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
      '<span id="bio">nothing written here yet</span></div>' +
      '<div class="srow" data-act="friend"><span class="i">' + icon('friends').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span id="friendlbl">add friend</span></div>' +
      '<div class="srow" data-act="block"><span class="i">' + icon('lock').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span id="blocklbl">block</span></div>' +
      '<div class="srow" data-act="nick"><span class="i">' + icon('theme').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>nickname</span><span class="val" id="nickval">none</span>' +
      '<span class="chev">' + icon('chev').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span></div>' +
      '</div>' +
      '</section>'
  );

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());

  /* friendship and blocking both live here, and both say what state they are
     in rather than offering an action that does nothing */
  let friendship = null;
  function paintState() {
    const blocked = ctx.isBlocked && ctx.isBlocked(peer);
    const fl = el.querySelector('#friendlbl');
    const bl = el.querySelector('#blocklbl');
    if (bl) bl.textContent = blocked ? 'unblock' : 'block';
    if (fl) {
      if (blocked) fl.textContent = 'blocked';
      else if (!friendship) fl.textContent = 'add friend';
      else if (friendship.status === 'accepted') fl.textContent = 'remove friend';
      else if (friendship.requester === ctx.me.id) fl.textContent = 'request sent';
      else fl.textContent = 'accept their request';
    }
  }
  (async () => {
    try {
      const rows = await ctx.api.friendships(ctx.me.id);
      friendship = (rows || []).find(
        (r) => (r.requester === peer && r.addressee === ctx.me.id) || (r.addressee === peer && r.requester === ctx.me.id)
      ) || null;
    } catch (e) {}
    paintState();
  })();
  paintState();

  el.querySelector('[data-act=friend]').addEventListener('click', async () => {
    if (ctx.isBlocked && ctx.isBlocked(peer)) return toast('unblock them first');
    try {
      if (!friendship) {
        await ctx.api.addFriend(ctx.me.id, peer);
        toast('request sent');
      } else if (friendship.status === 'pending' && friendship.addressee === ctx.me.id) {
        await ctx.api.answerFriend(friendship.id, true);
        toast('you are friends now');
      } else if (friendship.status === 'pending') {
        await ctx.api.dropFriendship(friendship.id);
        toast('request cancelled');
      } else {
        await ctx.api.dropFriendship(friendship.id);
        toast('removed');
      }
      const rows = await ctx.api.friendships(ctx.me.id);
      friendship = (rows || []).find(
        (r) => (r.requester === peer && r.addressee === ctx.me.id) || (r.addressee === peer && r.requester === ctx.me.id)
      ) || null;
      paintState();
      if (ctx.bus && ctx.bus.emit) ctx.bus.emit('friends');
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'that did not work');
    }
  });

  el.querySelector('[data-act=block]').addEventListener('click', async () => {
    const blocked = ctx.isBlocked && ctx.isBlocked(peer);
    try {
      if (blocked) {
        await ctx.api.unblock(ctx.me.id, peer);
        ctx.setBlocked(peer, false);
        toast('unblocked');
      } else {
        await ctx.api.block(ctx.me.id, peer);
        ctx.setBlocked(peer, true);
        toast('blocked. their messages will not reach you');
      }
      paintState();
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'that did not work');
    }
  });

  /* a nickname is yours to set: it never changes what they are called on their
     own account, only what you see here and in your chat list */
  function paintNick() {
    const current = (ctx.nickFor && ctx.nickFor(peer)) || '';
    const val = el.querySelector('#nickval');
    if (val) val.textContent = current || 'none';
    const nm = el.querySelector('#name');
    if (nm) nm.dataset.nick = current;
  }
  paintNick();
  el.querySelector('[data-act=nick]').addEventListener('click', () => {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const current = (ctx.nickFor && ctx.nickFor(peer)) || '';
    const sheet = h(
      '<div class="sheetwrap"><div class="scrim" data-close="1"></div><div class="sheet nicksheet">' +
      '<div class="micro whead">nickname</div>' +
      '<div class="nickfld"><input id="nickin" placeholder="what you call them" value="' + esc(current) + '"></div>' +
      '<div class="srow" data-nick="save"><span>save</span></div>' +
      '<div class="srow" data-nick="clear"><span>remove nickname</span></div>' +
      '</div></div>'
    );
    document.body.appendChild(sheet);
    const input = sheet.querySelector('#nickin');
    setTimeout(() => input.focus(), 40);
    sheet.addEventListener('click', async (ev) => {
      if (ev.target === sheet || ev.target.closest('[data-close]')) return sheet.remove();
      const b = ev.target.closest('[data-nick]');
      if (!b) return;
      const what = b.dataset.nick;
      const value = what === 'clear' ? '' : input.value.trim();
      try {
        await ctx.api.setNickname(ctx.me.id, peer, value);
        ctx.nickSet(peer, value);
        paintNick();
        const nm = el.querySelector('#name');
        if (nm) {
          const row = { username: peer };
          nm.textContent = value || nm.dataset.real || nm.textContent;
        }
        toast(value ? 'saved' : 'nickname removed');
        sheet.remove();
      } catch (e) {
        toast(e.status === 0 ? 'no connection. try again when you are back.' : e.message || 'could not save');
      }
    });
  });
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
    const nick = (ctx.nickFor && ctx.nickFor(peer)) || '';
    await owner.load(ctx, [peer]);
    el.querySelector('#name').innerHTML = '<span class="nmt">' + esc(nick || name) + '</span>' + owner.badge(peer);
    el.querySelector('#name').dataset.real = name;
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

    /* counts only where they can be read; nothing invented. Someone else's
       friendship rows are not readable, so their count would come back as a
       flat 0 - a number that would be a lie, so it is left out instead. */
    const stats = [];
    if (peer === ctx.me.id) {
      try {
        const friends = await ctx.api.friendCount(peer);
        if (typeof friends === 'number') stats.push('<div class="stat"><div class="n">' + friends + '</div><div class="l">friends</div></div>');
      } catch (e) {}
    }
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
