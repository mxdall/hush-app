/* What a long press on a bubble opens: the reactions row, then the actions the
   old app had and this one lost, edit, copy, forward, pin, star and delete.
   Everything here writes to the tables the backend already has, so nothing in
   this file needs a schema change. */
import { icon, esc } from './ui.js?b=938deb8044';

const EMOJI = ['❤️', '😂', '😮', '😢', '👍', '😡'];

function sheet(html) {
  const old = document.querySelector('.sheetwrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  wrap.innerHTML = '<div class="scrim" data-close="1"></div>' + html;
  document.body.appendChild(wrap);
  /* a sheet opened by a held press is created while the finger is still down,
     so the click that ends that same gesture lands on the new scrim and shuts
     it again. Swallow clicks on the scrim for the first moment only. */
  wrap.dataset.t0 = String(Date.now());
  wrap.addEventListener('click', (e) => {
    /* the finger that opened this sheet is still down when it appears, so the
       click that ends that gesture lands on whatever is under it: the scrim or,
       worse, an emoji. Swallow every click for the first moment of the sheet. */
    if (Date.now() - Number(wrap.dataset.t0) < 450) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
  return wrap;
}

export function openMenu(ctx, m, { onDone, onReply, names, groupPin } = {}) {
  const me = ctx.me.id;
  const mine = m.sender === me;
  const done = () => { if (onDone) onDone(); };
  /* a message that never reached the server: there is nothing to react to,
     edit, forward or pin, so it gets copy and a delete that clears it away */
  if (!m.id) {
    const gone = sheet(
      '<div class="sheet msheet">' +
        (m.body ? '<div class="srow" data-mact="copy"><span class="i">' + icon('chats').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>copy text</span></div>' : '') +
        '<div class="srow" data-mact="discard"><span class="i">' + icon('bin').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span class="bad">delete</span></div>' +
      '</div>'
    );
    gone.addEventListener('click', async (e) => {
      if (e.target === gone || e.target.closest('[data-close]')) return gone.remove();
      const act = e.target.closest('[data-mact]');
      if (!act) return;
      const what = act.dataset.mact;
      gone.remove();
      if (what === 'copy') {
        try { await navigator.clipboard.writeText(m.body || ''); ctx.toast && ctx.toast('copied'); } catch (err) { ctx.toast && ctx.toast('could not copy'); }
        return;
      }
      if (what === 'discard') {
        try { await ctx.store.discard(m.client_id); done(); }
        catch (err) { ctx.toast && ctx.toast('could not remove that'); }
      }
    });
    return gone;
  }

  const wrap = sheet(
    '<div class="sheet msheet">' +
      '<div class="rxrow">' +
        EMOJI.map((e) => '<button class="rx" data-rx="' + e + '">' + e + '</button>').join('') +
      '</div>' +
      (mine && m.body && !m.attachment_type
        ? '<div class="srow" data-mact="edit"><span class="i">' + icon('edit').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>edit</span></div>'
        : '') +
      (m.body ? '<div class="srow" data-mact="copy"><span class="i">' + icon('chats').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>copy text</span></div>' : '') +
      '<div class="srow" data-mact="reply"><span class="i">' + icon('reply').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>reply</span></div>' +
      '<div class="srow" data-mact="forward"><span class="i">' + icon('plane').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>forward</span></div>' +
      '<div class="srow" data-mact="pin"><span class="i">' + icon('lock').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>pin</span></div>' +
      '<div class="srow" data-mact="star"><span class="i">' + icon('heart').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span>star</span></div>' +
      (mine ? '<div class="srow" data-mact="delete"><span class="i">' + icon('bin').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span><span class="bad">delete</span></div>' : '') +
    '</div>'
  );

  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    const rx = e.target.closest('[data-rx]');
    if (rx) {
      const emoji = rx.dataset.rx;
      wrap.remove();
      try {
        await ctx.api.react(m.id, emoji, me);
        done();
      } catch (err) {
        if (ctx.toast) ctx.toast(err.status === 0 ? 'no connection' : 'could not react');
      }
      return;
    }
    const act = e.target.closest('[data-mact]');
    if (!act) return;
    const what = act.dataset.mact;
    wrap.remove();
    if (what === 'reply') return onReply && onReply(m);
    if (what === 'copy') {
      try { await navigator.clipboard.writeText(m.body || ''); ctx.toast && ctx.toast('copied'); } catch (err) { ctx.toast && ctx.toast('could not copy'); }
      return;
    }
    if (what === 'edit') return editSheet(ctx, m, done);
    if (what === 'forward') return forwardSheet(ctx, m, done);
    if (what === 'pin') {
      /* a group pins onto the message itself, per channel, the way the old app
         did; a direct chat pins per account */
      try {
        if (groupPin) await ctx.api.pinMessage(m.id, true);
        else await ctx.api.setMark(m.id, me, 'pin', true);
        ctx.toast && ctx.toast('pinned');
        done();
      } catch (err) { ctx.toast && ctx.toast('could not pin'); }
      return;
    }
    if (what === 'star') {
      try {
        await ctx.api.setMark(m.id, me, 'star', true);
        ctx.toast && ctx.toast('starred');
        done();
      } catch (err) { ctx.toast && ctx.toast('could not star'); }
      return;
    }
    if (what === 'delete') {
      try {
        await ctx.api.deleteMessage(m.id);
        done();
      } catch (err) { ctx.toast && ctx.toast('could not delete'); }
    }
  });
  return wrap;
}

function editSheet(ctx, m, done) {
  const wrap = sheet(
    '<div class="sheet esheet"><div class="micro whead">edit message</div>' +
      '<div class="rqfields"><textarea id="edin" rows="3">' + esc(m.body || '') + '</textarea></div>' +
      '<div class="rqfoot"><div class="btn" data-e="save">save</div><div class="rqsay" id="edsay"></div></div></div>'
  );
  const input = wrap.querySelector('#edin');
  const say = wrap.querySelector('#edsay');
  setTimeout(() => input.focus(), 60);
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    if (!e.target.closest('[data-e=save]')) return;
    const body = input.value.trim();
    if (!body) { say.textContent = 'a message needs words'; return; }
    say.textContent = 'saving';
    try {
      await ctx.api.editMessage(m.id, body);
      wrap.remove();
      done();
    } catch (err) { say.textContent = err.status === 0 ? 'no connection' : 'could not save'; }
  });
}

function forwardSheet(ctx, m, done) {
  const chats = (ctx.storeChats || []).filter((c) => c.peer && c.peer !== 'group:');
  const wrap = sheet(
    '<div class="sheet fsheet"><div class="micro whead">forward to</div>' +
      (chats.length
        ? chats.slice(0, 20).map((c) =>
            '<div class="srow" data-fwd="' + esc(c.peer) + '"><span>' + esc(c.name || c.peer) + '</span></div>'
          ).join('')
        : '<div class="srow"><span>no chats to forward to</span></div>') +
      '</div>'
  );
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    const row = e.target.closest('[data-fwd]');
    if (!row) return;
    const to = row.dataset.fwd;
    wrap.remove();
    try {
      await ctx.api.forwardMessage(ctx.me.id, to, m);
      ctx.toast && ctx.toast('forwarded');
      done();
    } catch (err) { ctx.toast && ctx.toast(err.status === 0 ? 'no connection' : 'could not forward'); }
  });
}
