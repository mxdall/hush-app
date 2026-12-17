/* Your profile, and editing it.
   Everything shown comes from the profiles row and the device: no counts are
   invented, and a number that cannot be read is left out rather than guessed. */
import { h, icon, esc, initial, toast, avatar } from '../ui.js';
import * as theme from '../theme.js';
import * as recovery from '../recovery.js';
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
      '<div class="pbanner" id="banner"><span class="icon pgear" data-act="settings">' + icon('gear') + '</span></div>' +
      '<div class="phead"><div id="avwrap">' + avatar({ username: '?' }, { big: true }) + '</div>' +
      '<div class="pname" id="name"></div>' +
      '<div class="psub" id="subline" hidden></div>' +
      '<div class="phandle" id="handle"></div>' +
      '<div class="stats" id="stats"></div>' +
      '<div class="pbtns"><div class="btn ghost" data-act="edit">edit profile</div></div></div>' +
      '<div class="pbody"><div class="sec"><div class="micro">account</div></div>' +
      '<div class="srow" data-act="recovery"><span class="i">' + icon('lock').replace(SVG, '') + '</span>' +
      '<span>recovery</span><span class="val" id="rec"></span>' +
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

  /* the gear is the way into settings, and it must not be swallowed by the
     banner behind it, which opens the picture picker */
  const gear = el.querySelector('[data-act=settings]');
  if (gear) gear.addEventListener('click', (e) => {
    e.stopPropagation();
    ctx.go('settings');
  });
  el.querySelectorAll('[data-act=edit]').forEach((b) =>
    b.addEventListener('click', () => ctx.go('edit'))
  );
  /* the row opens the real control instead of flipping the mode behind a tap */
  el.querySelector('[data-act=theme]').addEventListener('click', () => ctx.go('settings'));
  el.querySelector('[data-act=out]').addEventListener('click', () => ctx.signedOut());
  /* the recovery question opens where it is set, not on a route that does not
     exist, and the row says whether there is one */
  const recval = el.querySelector('#rec');
  /* set means there is a way back in, whether that is a question or the older
     code: this row must never read not set when a code exists */
  const paintRec = async () => {
    if (!recval) return;
    const q = await recovery.questionFor(ctx, await recovery.whoami(ctx));
    let code = false;
    try {
      code = !!(await ctx.api.rpc('has_recovery_code'));
    } catch (e) {}
    recval.textContent = q || code ? 'set' : 'not set';
  };
  paintRec();
  el.querySelector('[data-act=recovery]').addEventListener('click', () => {
    recovery.setupSheet(ctx, '', () => paintRec());
  });
  el.querySelector('[data-act=password]').addEventListener('click', () => passwordSheet(ctx));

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

/* changing the password, from the account rows: the one thing a person can do
   about a password they think someone else knows */
function passwordSheet(ctx) {
  const old = document.querySelector('.sheetwrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  wrap.innerHTML =
    '<div class="scrim" data-close="1"></div>' +
    '<div class="sheet pwsheet">' +
    '<div class="micro whead">new password</div>' +
    '<div class="rqfields"><input id="pwin" type="password" placeholder="8 characters or more" maxlength="72" autocomplete="new-password"></div>' +
    '<div class="rqfoot"><div class="btn" data-pw="save">set the new password</div><div class="rqsay" id="pwsay"></div></div>' +
    '</div>';
  document.body.appendChild(wrap);
  const input = wrap.querySelector('#pwin');
  const say = wrap.querySelector('#pwsay');
  setTimeout(() => input.focus(), 60);
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    if (!e.target.closest('[data-pw=save]')) return;
    const p = input.value;
    if (p.length < 8) { say.textContent = 'a password needs 8 characters or more'; return; }
    say.textContent = 'saving';
    try {
      await ctx.api.changePassword(p);
      say.textContent = 'changed';
      setTimeout(() => wrap.remove(), 600);
    } catch (err) {
      say.textContent = err && err.status === 0 ? 'no connection' : (err && err.message) || 'could not change it';
    }
  });
}
