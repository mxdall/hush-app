/* Your profile, and editing it.
   Everything shown comes from the profiles row and the device: no counts are
   invented, and a number that cannot be read is left out rather than guessed. */
import { h, icon, esc, initial, toast, avatar } from '../ui.js';
import * as theme from '../theme.js';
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
      /* a tab root has no back control: the tab bar is the way out, and the
         edit action lives once, on the button below */
      '<div class="pbanner" id="banner"></div>' +
      '<div class="phead"><div id="avwrap">' + avatar({ username: '?' }, { big: true }) + '</div>' +
      '<div class="pname" id="name"></div>' +
      '<div class="psub" id="subline" hidden></div>' +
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
      '</div></section>'
  );

  el.querySelectorAll('[data-act=edit]').forEach((b) =>
    b.addEventListener('click', () => ctx.go('edit'))
  );
  /* the row opens the real control instead of flipping the mode behind a tap */
  el.querySelector('[data-act=theme]').addEventListener('click', () => ctx.go('settings'));
  el.querySelector('[data-act=out]').addEventListener('click', () => ctx.signedOut());
  el.querySelector('[data-act=recovery]').addEventListener('click', () => ctx.go('recovery'));
  el.querySelector('[data-act=password]').addEventListener('click', () => toast('changing the password comes in a later build'));

  el.querySelector('#themeval').textContent = theme.currentLabel();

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
    const wrap = el.querySelector('#avwrap');
    wrap.innerHTML = avatar(row || { username: name }, { big: true });
    if (row && row.ring && row.accent) {
      wrap.classList.add('ringed', row.ring);
      wrap.style.setProperty('--ring', row.accent);
    }
    const line = el.querySelector('#subline');
    const bits = [];
    if (row && row.pronouns) bits.push(row.pronouns);
    if (row && row.mood) bits.push(row.mood);
    if (line) {
      line.textContent = bits.join(' · ');
      line.hidden = bits.length === 0;
    }
    if (row && row.accent) {
      const nm = el.querySelector('#name');
      if (nm) nm.style.color = row.accent;
    }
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

const COLOURS = ['#4cd6ff','#5aa9ff','#b388ff','#ff6fa5','#ff8a3d','#ffc24b','#45e0a0','#a3e635'];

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
      '<div class="afld"><input id="pronouns" placeholder="pronouns (optional)" autocapitalize="none"></div>' +
      '<div class="afld"><input id="mood" placeholder="mood (optional)"></div>' +
      '<div class="pickrow"><span class="plbl">your colour</span><span class="swatches" id="swatches">' +
      COLOURS.map((c) => '<button class="sw" data-colour="' + c + '" style="background:' + c + '"></button>').join('') +
      '</span></div>' +
      '<div class="pickrow"><span class="plbl">picture ring</span><span class="ringpick" id="ringpick">' +
      [['none','none'],['solid','solid'],['glow','glow'],['gradient','gradient']].map(([id, label]) =>
        '<button class="rbtn" data-ring="' + id + '">' + label + '</button>').join('') +
      '</span></div>' +
      '<div class="amsg"></div>' +
      '<div class="grow"></div></div>' +
      '<div class="abot"><div class="btn" data-act="save">save</div>' +
      '<div class="lnk2" data-act="cancel">cancel</div></div>' +
      '</section>'
  );
  const user = el.querySelector('#username');
  const display = el.querySelector('#display');
  const bio = el.querySelector('#bio');
  const pronouns = el.querySelector('#pronouns');
  const mood = el.querySelector('#mood');
  let colour = '';
  let ring = 'none';
  const swatches = el.querySelector('#swatches');
  const ringpick = el.querySelector('#ringpick');
  function markColour() {
    swatches.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.colour === colour));
    ringpick.querySelectorAll('.rbtn').forEach((b) => b.classList.toggle('on', b.dataset.ring === ring));
  }
  swatches.addEventListener('click', (ev) => {
    const b = ev.target.closest('.sw');
    if (!b) return;
    colour = colour === b.dataset.colour ? '' : b.dataset.colour;
    markColour();
  });
  ringpick.addEventListener('click', (ev) => {
    const b = ev.target.closest('.rbtn');
    if (!b) return;
    ring = b.dataset.ring;
    markColour();
  });
  const btn = el.querySelector('[data-act=save]');
  const msg = el.querySelector('.amsg');
  el.querySelector('[data-act=cancel]').addEventListener('click', () => ctx.back());

  (async () => {
    try {
      const rows = await ctx.api.profile(ctx.me.id);
      const row = rows && rows[0];
      if (row) {
        user.value = row.username || ctx.me.name || '';
        display.value = row.display_name || '';
        bio.value = row.bio || '';
        pronouns.value = row.pronouns || '';
        mood.value = row.mood || '';
        colour = row.accent || '';
        ring = row.ring || 'none';
        markColour();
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
        pronouns: pronouns.value.trim() || null,
        mood: mood.value.trim() || null,
        accent: colour || null,
        ring: ring === 'none' ? null : ring,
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
