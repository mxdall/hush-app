/* Your profile, and editing it.
   Everything shown comes from the profiles row and the device: no counts are
   invented, and a number that cannot be read is left out rather than guessed. */
import { h, icon, esc, initial, toast, avatar, tabs } from '../ui.js';
import { compressImage, pickFile, stamp } from '../image.js';

const SVG = /^<span[^>]*>|<\/span>$/g;

function joined(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  return 'joined ' + months[d.getMonth()] + ' ' + d.getFullYear();
}

export function profile(ctx) {
  const el = h(
    '<section class="screen">' +
      '<div class="ptop"><span class="icon l" data-back="1">' + icon('back').replace(SVG, '') + '</span>' +
      '<span style="flex:1"></span>' +
      '<span class="icon r" data-act="edit">' + icon('edit').replace(SVG, '') + '</span></div>' +
      '<div class="pbanner" id="banner"></div>' +
      '<div class="phead"><div id="avwrap">' + avatar({ username: '?' }, { big: true }) + '</div>' +
      '<div class="pname" id="name"></div>' +
      '<div class="phandle" id="handle"></div>' +
      '<div class="stats" id="stats"></div>' +
      '<div class="pbtns"><div class="btn ghost" data-act="edit">edit profile</div></div></div>' +
      '<div class="pbody"><div class="sec"><div class="micro">account</div></div>' +
      '<div class="srow" data-act="recovery"><span class="i">' + icon('lock').replace(SVG, '') + '</span>' +
      '<span>recovery code</span><span class="val" id="rec"></span>' +
      '<span class="chev">' + icon('chev').replace(SVG, '') + '</span></div>' +
      '<div class="srow" data-act="password"><span class="i">' + icon('key').replace(SVG, '') + '</span>' +
      '<span>change password</span><span class="val"></span>' +
      '<span class="chev">' + icon('chev').replace(SVG, '') + '</span></div>' +
      '<div class="srow" data-act="theme"><span class="i">' + icon('theme').replace(SVG, '') + '</span>' +
      '<span>theme</span><span class="val" id="themeval">dark</span>' +
      '<span class="chev">' + icon('chev').replace(SVG, '') + '</span></div>' +
      '<div class="srow" data-act="out"><span class="i">' + icon('close').replace(SVG, '') + '</span>' +
      '<span>sign out</span><span class="val"></span></div>' +
      '</div>' + tabs('you', icon) + '</section>'
  );

  el.querySelectorAll('[data-tab]').forEach((a) => {
    a.addEventListener('click', () => {
      const t = a.dataset.tab;
      if (t === 'you') return;
      if (t === 'chats') return ctx.go('chats');
      if (t === 'friends') return ctx.go('friends');
      toast(t + ' comes in a later build');
    });
  });
  el.querySelectorAll('[data-act=edit]').forEach((b) =>
    b.addEventListener('click', () => ctx.go('edit'))
  );
  el.querySelector('[data-act=theme]').addEventListener('click', () => {
    const cur = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.mode = cur;
    localStorage.setItem('hush-theme', cur);
    el.querySelector('#themeval').textContent = cur;
  });
  el.querySelector('[data-act=out]').addEventListener('click', () => ctx.signedOut());
  el.querySelector('[data-act=recovery]').addEventListener('click', () => ctx.go('recovery'));
  el.querySelector('[data-act=password]').addEventListener('click', () => toast('changing the password comes in a later build'));
  el.querySelector('[data-act=theme]').addEventListener('dblclick', () => ctx.go('settings'));

  el.querySelector('#themeval').textContent = document.documentElement.dataset.mode || 'dark';

  /* tap the picture or the banner to change it */
  async function setPicture(kind) {
    const file = await pickFile({ accept: 'image/*' });
    if (!file) return;
    const wrap = kind === 'avatar' ? el.querySelector('#avwrap') : el.querySelector('#banner');
    wrap.classList.add('busy');
    try {
      const blob = await compressImage(file, kind === 'avatar' ? { max: 512, quality: 0.86 } : { max: 1600, quality: 0.8 });
      const ext = blob.type === 'image/png' ? 'png' : 'jpg';
      const path = kind + 's/' + ctx.me.id + '-' + stamp() + '.' + ext;
      const url = await ctx.api.upload(blob, path);
      const patch = kind === 'avatar' ? { avatar_url: url } : { banner_url: url };
      await ctx.api.updateProfile(ctx.me.id, patch);
      if (kind === 'avatar') wrap.innerHTML = avatar({ avatar_url: url, username: ctx.me.name }, { big: true });
      else {
        wrap.style.backgroundImage = 'url("' + url + '")';
        wrap.classList.add('has');
      }
      toast(kind === 'avatar' ? 'picture changed' : 'banner changed');
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back online.' : e.message || 'could not upload that');
    } finally {
      wrap.classList.remove('busy');
    }
  }

  el.querySelector('#avwrap').addEventListener('click', () => setPicture('avatar'));
  el.querySelector('#banner').addEventListener('click', () => setPicture('banner'));

  (async () => {
    let row = null;
    try {
      const rows = await ctx.api.profile(ctx.me.id);
      row = rows && rows[0];
    } catch (e) {
      /* offline: fall back to what we know */
    }
    const name = (row && (row.display_name || row.username)) || ctx.me.name || '';
    el.querySelector('#name').textContent = name;
    el.querySelector('#handle').textContent = row ? joined(row.created_at) : '';
    el.querySelector('#avwrap').innerHTML = avatar(row || { username: name }, { big: true });
    const banner = el.querySelector('#banner');
    if (row && row.banner_url) {
      banner.style.backgroundImage = 'url("' + row.banner_url + '")';
      banner.classList.add('has');
    }

    const chats = await ctx.store.chats(ctx.me.id);
    const stats = ['<div class="stat"><div class="n">' + chats.length + '</div><div class="l">chats</div></div>'];
    try {
      const friends = await ctx.api.friendCount(ctx.me.id);
      if (typeof friends === 'number') {
        stats.unshift('<div class="stat"><div class="n">' + friends + '</div><div class="l">friends</div></div>');
        stats.splice(1, 0, '<div class="vline"></div>');
      }
    } catch (e) {
      /* no count is better than a wrong one */
    }
    el.querySelector('#stats').innerHTML = stats.join('');
  })();

  return { el };
}

export function edit(ctx) {
  const el = h(
    '<section class="screen">' +
      '<div class="atop"><span class="icon" data-back="1">' + icon('back').replace(SVG, '') + '</span></div>' +
      '<div class="auth"><div class="ttl">' + icon('plane') + 'edit profile</div>' +
      '<div style="display:flex;justify-content:center;margin-top:26px" id="avwrap">' +
      avatar({ username: '?' }, { big: true }) + '</div>' +
      '<div class="afld"><span class="at">@</span><input id="username" readonly></div>' +
      '<div class="afld"><input id="display" placeholder="your name" autocapitalize="words"></div>' +
      '<div class="afld"><input id="bio" placeholder="a line about you"></div>' +
      '<div class="amsg"></div>' +
      '<div class="grow"></div></div>' +
      '<div class="abot"><div class="btn" data-act="save">save</div>' +
      '<div class="lnk2" data-act="cancel">cancel</div></div>' +
      '</section>'
  );
  const user = el.querySelector('#username');
  const display = el.querySelector('#display');
  const bio = el.querySelector('#bio');
  const btn = el.querySelector('[data-act=save]');
  const msg = el.querySelector('.amsg');
  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());
  el.querySelector('[data-act=cancel]').addEventListener('click', () => ctx.back());

  (async () => {
    try {
      const rows = await ctx.api.profile(ctx.me.id);
      const row = rows && rows[0];
      if (row) {
        user.value = row.username || ctx.me.name || '';
        display.value = row.display_name || '';
        bio.value = row.bio || '';
        el.querySelector('#avwrap').innerHTML = avatar(row, { big: true });
      }
    } catch (e) {
      msg.textContent = 'could not read your profile. it will save anyway.';
    }
  })();

  btn.addEventListener('click', async () => {
    msg.textContent = '';
    btn.textContent = 'saving';
    btn.style.opacity = '.55';
    btn.style.pointerEvents = 'none';
    try {
      await ctx.api.updateProfile(ctx.me.id, {
        display_name: display.value.trim() || null,
        bio: bio.value.trim(),
      });
      ctx.back();
    } catch (e) {
      btn.textContent = 'save';
      btn.style.opacity = '';
      btn.style.pointerEvents = '';
      msg.textContent = e.status === 0 ? 'no connection. try again when you are back online.' : e.message || 'could not save';
      msg.classList.add('bad');
    }
  });

  return { el };
}
