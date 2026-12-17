/* Your profile, and editing it.
   Everything shown comes from the profiles row and the device: no counts are
   invented, and a number that cannot be read is left out rather than guessed. */
import { h, icon, esc, initial, toast, avatar } from '../ui.js?b=37469eb326';
import * as theme from '../theme.js?b=37469eb326';
import * as recovery from '../recovery.js?b=37469eb326';
import * as owner from '../owner.js?b=37469eb326';
import { compressImage, avatarSquare, pickFile, stamp } from '../image.js?b=37469eb326';

const SVG = /^<span[^>]*>|<\/span>$/g;

function joined(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  return 'joined ' + months[d.getMonth()] + ' ' + d.getFullYear();
}

export function profile(ctx) {
  const el = h(
    '<section class="screen pme">' +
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
      '<div class="srow" data-act="invite"><span class="i">' + icon('plane').replace(SVG, '') + '</span>' +
      '<span>invite a friend</span><span class="val">send your link</span>' +
      '<span class="chev">' + icon('chev').replace(SVG, '') + '</span></div>' +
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
    const st = await recovery.state(ctx);
    recval.textContent = st.text;
  };
  paintRec();
  /* the old app's invite: a link with your username in it, and whoever opens
     it is connected to you straight away instead of waiting to be accepted */
  el.querySelector('[data-act=invite]').addEventListener('click', async () => {
    /* the username is on the profile row, not on the session, so read it from
       there and only then build the link */
    let name = (ctx.me && ctx.me.username) || '';
    if (!name) {
      try {
        const rows = await ctx.api.profile(ctx.me.id);
        name = (rows && rows[0] && rows[0].username) || '';
      } catch (e) { /* offline */ }
    }
    if (!name) { ctx.toast && ctx.toast('your username did not load. try again in a moment.'); return; }
    const link = location.origin + location.pathname.replace(/index\.html$/, '') + '?invite=' + encodeURIComponent(name);
    if (navigator.share) {
      try { await navigator.share({ title: 'Hush', text: 'Message me on Hush', url: link }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    /* no share sheet on this device: show the link itself, big enough to read
       and copy, rather than a toast that carries a long url past the eye */
    inviteSheet(link);
  });

  function inviteSheet(link) {
    const old = document.querySelector('.sheetwrap');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.className = 'sheetwrap';
    wrap.innerHTML =
      '<div class="scrim" data-close="1"></div>' +
      '<div class="sheet isheet">' +
        '<div class="micro whead">invite a friend</div>' +
        '<p class="isay">send this to someone. opening it connects you both.</p>' +
        '<div class="ilink" id="ilink"></div>' +
        '<div class="btn" data-icopy="1">copy link</div>' +
        '<div class="mopt" data-close="1">close</div>' +
      '</div>';
    document.body.appendChild(wrap);
    const box = wrap.querySelector('#ilink');
    box.textContent = link;
    wrap.addEventListener('click', async (e) => {
      if (e.target.closest('[data-close]') || e.target === wrap) return wrap.remove();
      if (e.target.closest('[data-icopy]')) {
        try {
          await navigator.clipboard.writeText(link);
          ctx.toast && ctx.toast('invite link copied');
          wrap.remove();
        } catch (err) { ctx.toast && ctx.toast('could not copy. the link is on screen.'); }
      }
    });
  }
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
      /* an avatar is stored already square, framed where a face sits, so the
         disc never has to crop a tall photo down to a patch of it */
      const blob = kind === 'avatar'
        ? await avatarSquare(file)
        : await compressImage(file, { max: 1600, quality: 0.8 });
      const ext = blob.type === 'image/png' ? 'png' : 'jpg';
      /* the storage policy allows a write only under a folder named after the
         account, so the path starts with the id, the way the old client's did */
      const path = ctx.me.id + '/' + kind + '-' + stamp() + '.' + ext;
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
    await owner.load(ctx, [ctx.me.id]);
    el.querySelector('#name').innerHTML = '<span class="nmt">' + esc(name) + '</span>' + owner.badge(ctx.me.id);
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
    /* the chosen banner style is what shows when there is no picture, so the
       picker has to be visible on this screen, not only in the editor */
    banner.classList.add('bs-' + ((row && row.banner_style) || 'aurora'));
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

/* the old editor's own values, kept as they were so an existing profile reads
   back the same ring, banner and colour it was saved with */
const COLOURS = ['#ffb86b','#6f7cff','#ff6b6b','#7ee787','#57d4ff','#c084fc','#ff8bd1','#f4f4f6'];
const EMOJIS = ['🙂','😎','🔥','🌙','🎧','👾','🕊️','🌊','⚡','🖤','🍒','🐍','🎮','💫','🦴','🥀','🪐','🌵'];
const RINGS = [['none','none'],['glow','glow'],['dash','dashed'],['thick','bold'],['double','double']];
const BANNERS = ['aurora','sunset','ocean','forest','candy','mono'];

export function edit(ctx) {
  const el = h(
    '<section class="screen pedit">' +
      '<div class="ebar">' +
        '<span class="icon" data-back="1">' + icon('close').replace(SVG, '') + '</span>' +
        '<div class="etitle">edit profile</div>' +
        '<button class="esave" data-act="save">save</button>' +
      '</div>' +
      '<div class="ebody">' +
        '<div class="ecard">' +
          '<div class="epvb bs-aurora" id="pvb"></div>' +
          '<div class="epva" id="pva"></div>' +
          '<div class="epvn" id="pvn"></div>' +
          '<div class="epvh" id="pvh"></div>' +
        '</div>' +
        '<div class="elab">banner</div>' +
        '<div class="ebtns"><button class="ebtn" data-act="bannerup">upload image</button>' +
        '<button class="ebtn" data-act="bannerrm">remove</button></div>' +
        '<div class="elab">picture</div>' +
        '<div class="ebtns"><button class="ebtn" data-act="avup">upload image</button>' +
        '<button class="ebtn" data-act="avemoji">use an emoji</button></div>' +
        '<div class="eemojis" id="emojis">' +
          EMOJIS.map((e) => '<button class="eemoji" data-emoji="' + e + '">' + e + '</button>').join('') +
        '</div>' +
        '<div class="elab">colour</div>' +
        '<div class="esw" id="swatches">' +
          COLOURS.map((c) => '<button class="eswc" data-colour="' + c + '" style="background:' + c + '"></button>').join('') +
          '<label class="epick"><input type="color" id="anycolour" value="#4cd6ff"><span>pick any colour</span></label>' +
        '</div>' +
        '<div class="elab">picture ring</div>' +
        '<div class="erings" id="rings">' +
          RINGS.map(([id, label]) =>
            '<button class="ering" data-ring="' + id + '"><span class="erdot r-' + id + '"></span><span>' + label + '</span></button>').join('') +
        '</div>' +
        '<div class="elab">banner style</div>' +
        '<div class="ehint">used when you have no banner picture.</div>' +
        '<div class="ebstyles" id="bstyles">' +
          BANNERS.map((b) => '<button class="ebs bs-' + b + '" data-banner="' + b + '"></button>').join('') +
        '</div>' +
        '<div class="efld"><div class="elab2">display name</div><input id="display" autocapitalize="words"></div>' +
        '<div class="efld"><div class="elab2">username</div><input id="username" readonly>' +
          '<div class="ehint">friends find you with this.</div></div>' +
        '<div class="efld"><div class="elab2">about</div><textarea id="bio" maxlength="190" rows="4"></textarea>' +
          '<div class="ehint" id="bcount">0/190</div></div>' +
        '<div class="efld"><div class="elab2">pronouns</div>' +
          '<input id="pronouns" placeholder="he/him, she/her, they/them" autocapitalize="none"></div>' +
        '<div class="efld"><div class="elab2">link</div><input id="link" placeholder="https://" autocapitalize="none"></div>' +
        '<button class="ebsave" data-act="save2">save changes</button>' +
        '<div class="ecancel" data-act="cancel">cancel</div>' +
      '</div>' +
    '</section>'
  );

  const draft = {
    display_name: '', username: '', bio: '', pronouns: '', link: '',
    accent: '', ring: 'none', banner_style: 'aurora',
    avatar_emoji: '', avatar_url: '', banner_url: '',
  };

  const pvb = el.querySelector('#pvb');
  const pva = el.querySelector('#pva');
  const display = el.querySelector('#display');
  const bio = el.querySelector('#bio');
  const pronouns = el.querySelector('#pronouns');
  const link = el.querySelector('#link');
  const bcount = el.querySelector('#bcount');

  /* the card is the profile as it will look, drawn from the draft on every
     change, which is what makes the screen show him what he is making */
  function paint() {
    pvb.className = 'epvb bs-' + (draft.banner_style || 'aurora');
    pvb.style.backgroundImage = draft.banner_url ? 'url("' + draft.banner_url + '")' : '';
    pvb.classList.toggle('has', !!draft.banner_url);
    pva.className = 'epva r-' + (draft.ring || 'none');
    pva.style.setProperty('--ring', draft.accent || '#4cd6ff');
    if (draft.avatar_url) {
      pva.innerHTML = avatar({ avatar_url: draft.avatar_url, username: draft.display_name || draft.username }, { big: true });
    } else if (draft.avatar_emoji) {
      pva.innerHTML = '<div class="avbig emo">' + draft.avatar_emoji + '</div>';
    } else {
      pva.innerHTML = avatar({ username: draft.display_name || draft.username || '?' }, { big: true });
    }
    el.querySelector('#pvn').textContent = draft.display_name || draft.username || '';
    el.querySelector('#pvh').textContent = '@' + (draft.username || '');
    el.querySelectorAll('.eswc').forEach((b) => b.classList.toggle('on', b.dataset.colour === draft.accent));
    el.querySelectorAll('.ering').forEach((b) => b.classList.toggle('on', b.dataset.ring === draft.ring));
    el.querySelectorAll('.ebs').forEach((b) => b.classList.toggle('on', b.dataset.banner === draft.banner_style));
    el.querySelectorAll('.eemoji').forEach((b) => b.classList.toggle('on', !draft.avatar_url && b.dataset.emoji === draft.avatar_emoji));
    bcount.textContent = String((bio.value || '').length) + '/190';
    keep();
  }

  /* what he typed survives a session ending: it is kept here and put back when
     he opens this screen again after signing in */
  let ready = false;
  function keep() {
    if (!ready) return;
    try { sessionStorage.setItem('hush-draft-profile', JSON.stringify(draft)); } catch (e) {}
  }
  function drop() {
    try { sessionStorage.removeItem('hush-draft-profile'); } catch (e) {}
  }

  (async () => {
    try {
      const rows = await ctx.api.profile(ctx.me.id);
      const row = (rows && rows[0]) || {};
      Object.keys(draft).forEach((k) => {
        if (row[k] !== undefined && row[k] !== null) draft[k] = row[k];
      });
      draft.username = row.username || ctx.me.name || '';
      display.value = draft.display_name || '';
      bio.value = draft.bio || '';
      pronouns.value = draft.pronouns || '';
      link.value = draft.link || '';
      el.querySelector('#username').value = draft.username;
      if (/^#[0-9a-f]{6}$/i.test(draft.accent || '')) el.querySelector('#anycolour').value = draft.accent;
      /* a draft kept from before the session ended wins over the saved row */
      try {
        const kept = JSON.parse(sessionStorage.getItem('hush-draft-profile') || 'null');
        if (kept && typeof kept === 'object') {
          Object.keys(draft).forEach((k) => { if (kept[k] !== undefined && kept[k] !== null) draft[k] = kept[k]; });
          display.value = draft.display_name || display.value;
          bio.value = draft.bio || bio.value;
          pronouns.value = draft.pronouns || pronouns.value;
          link.value = draft.link || link.value;
        }
      } catch (e) {}
      ready = true;
      paint();
    } catch (e) {
      toast(ctx.explain ? ctx.explain(e) : 'could not read your profile. nothing will be saved until this works.');
    }
  })();

  bio.addEventListener('input', () => { draft.bio = bio.value; bcount.textContent = String(bio.value.length) + '/190'; });
  display.addEventListener('input', () => { draft.display_name = display.value; paint(); });
  pronouns.addEventListener('input', () => { draft.pronouns = pronouns.value; });
  link.addEventListener('input', () => { draft.link = link.value; });

  el.querySelector('#emojis').addEventListener('click', (e) => {
    const b = e.target.closest('.eemoji');
    if (!b) return;
    draft.avatar_emoji = b.dataset.emoji;
    draft.avatar_url = '';
    paint();
  });
  el.querySelector('#swatches').addEventListener('click', (e) => {
    const b = e.target.closest('.eswc');
    if (!b) return;
    draft.accent = draft.accent === b.dataset.colour ? '' : b.dataset.colour;
    paint();
  });
  el.querySelector('#anycolour').addEventListener('input', (e) => {
    draft.accent = e.target.value;
    paint();
  });
  el.querySelector('#rings').addEventListener('click', (e) => {
    const b = e.target.closest('.ering');
    if (!b) return;
    draft.ring = b.dataset.ring;
    paint();
  });
  el.querySelector('#bstyles').addEventListener('click', (e) => {
    const b = e.target.closest('.ebs');
    if (!b) return;
    draft.banner_style = b.dataset.banner;
    paint();
  });

  async function upload(kind) {
    const file = await pickFile({ accept: 'image/*' });
    if (!file) return;
    try {
      /* an avatar is stored already square, framed where a face sits, so the
         disc never has to crop a tall photo down to a patch of it */
      const blob = kind === 'avatar'
        ? await avatarSquare(file)
        : await compressImage(file, { max: 1600, quality: 0.8 });
      const ext = blob.type === 'image/png' ? 'png' : 'jpg';
      /* the storage policy allows a write only under a folder named after the
         account, so the path starts with the id, the way the old client's did */
      const path = ctx.me.id + '/' + kind + '-' + stamp() + '.' + ext;
      const url = await ctx.api.upload(blob, path);
      if (kind === 'avatar') { draft.avatar_url = url; draft.avatar_emoji = ''; }
      else draft.banner_url = url;
      paint();
    } catch (e) {
      toast(e.status === 0 ? 'no connection. try again when you are back online.' : e.message || 'could not upload that');
    }
  }

  /* the cross in the top bar is the same way back as cancel */
  const closeBtn = el.querySelector('[data-back]');
  if (closeBtn) closeBtn.addEventListener('click', () => ctx.back());

  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const what = act.dataset.act;
    if (what === 'bannerup') return upload('banner');
    if (what === 'avup') return upload('avatar');
    if (what === 'avemoji') {
      el.querySelector('#emojis').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (what === 'bannerrm') { draft.banner_url = ''; paint(); return; }
    if (what === 'cancel') { drop(); return ctx.back(); }
    if (what === 'save' || what === 'save2') return save();
  });

  let saving = false;
  async function save() {
    if (saving) return;
    saving = true;
    el.querySelectorAll('[data-act=save],[data-act=save2]').forEach((b) => { b.textContent = 'saving'; });
    try {
      await ctx.api.updateProfile(ctx.me.id, {
        display_name: display.value.trim() || draft.username,
        bio: bio.value,
        pronouns: pronouns.value,
        link: link.value,
        accent: draft.accent || null,
        ring: draft.ring || 'none',
        banner_style: draft.banner_style || 'aurora',
        /* the column is not-null and the old client always stored an emoji,
           so an empty pick keeps the default rather than sending null */
        avatar_emoji: draft.avatar_emoji || '🙂',
        avatar_url: draft.avatar_url || null,
        banner_url: draft.banner_url || null,
      });
      drop();
      toast('profile saved');
      ctx.back();
    } catch (e) {
      /* what the database says is not something he should ever read */
      try { console.error('profile save failed', e); } catch (err) {}
      toast(e && e.status === 0 ? 'no connection. nothing was changed. it will save when you are back.' : 'could not save your profile. nothing was changed.');
      el.querySelectorAll('[data-act=save],[data-act=save2]').forEach((b) => { b.textContent = b.dataset.act === 'save' ? 'save' : 'save changes'; });
      saving = false;
    }
  }

  return { el };
}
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
