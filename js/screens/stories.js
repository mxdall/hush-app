/* Stories: what people posted in the last day, as a strip of rings at the top
   of the chat list, and a full-screen viewer that walks through one person's
   stories in order. A story that has expired is not in the list at all; the
   query asks the server for the live ones and the app never invents one. */
import { h, icon, esc, avatar, stamp, toast } from '../ui.js?b=37469eb326';
import { compressImage, pickFile } from '../image.js?b=37469eb326';

const seenKey = (uid) => 'hush-story-seen-' + uid;

export function loadSeen(uid) {
  try {
    const raw = localStorage.getItem(seenKey(uid));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

export function rememberSeen(uid, storyId) {
  try {
    const list = loadSeen(uid);
    if (list.indexOf(storyId) === -1) list.push(storyId);
    localStorage.setItem(seenKey(uid), JSON.stringify(list.slice(-400)));
  } catch (e) {}
}

/* One ring: the gradient ring around the picture, dimmed once seen. */
export function storyRing(person, { seen = false, you = false, label = '' } = {}) {
  const name = label || person.display_name || person.username || person.id;
  return (
    '<button class="story' + (seen ? ' seen' : '') + '" data-owner="' + esc(person.id) + '">' +
    '<span class="ring">' + avatar(person, { cls: 'story-av' }) + '</span>' +
    '<span class="sname">' + esc(you ? 'your story' : name) + '</span></button>'
  );
}

/* The strip. It renders nothing at all when nobody has a live story, so the
   chat list never carries an empty shelf. */
export async function mountStories(ctx, host) {
  let rows = [];
  try {
    rows = await ctx.api.stories();
  } catch (e) {
    return; /* offline: the strip simply is not there */
  }
  rows = rows || [];

  const byOwner = new Map();
  for (const s of rows) {
    if (!byOwner.has(s.owner)) byOwner.set(s.owner, []);
    byOwner.get(s.owner).push(s);
  }
  /* your own ring always leads the strip: a plus when you have nothing up,
     the ring itself when you do, the way the old app's did */
  const mineRows = byOwner.get(ctx.me.id) || [];
  const owners = [...byOwner.keys()].filter((id) => id !== ctx.me.id);
  let people = [];
  try {
    people = await ctx.api.profiles(owners);
  } catch (e) {
    people = owners.map((id) => ({ id, username: id }));
  }
  const byId = new Map(people.map((p) => [p.id, p]));

  /* seen rings come from the device and from the server: the device copy keeps
     them right with no connection, and the server copy means a story watched on
     another phone is not new here */
  const seenSet = new Set(loadSeen(ctx.me.id));
  try {
    const mine = await ctx.api.storyViews(ctx.me.id);
    (mine || []).forEach((r) => seenSet.add(r.story_id));
  } catch (e) {
    /* offline: the device copy stands on its own */
  }

  const strip = document.createElement('div');
  strip.className = 'stories';
  const mineAllSeen = mineRows.length > 0 && mineRows.every((s) => seenSet.has(s.id));
  const myRing =
    '<button class="story mine' + (mineRows.length ? (mineAllSeen ? ' seen' : '') : ' empty') + '" data-mine="1">' +
    '<span class="ring">' + avatar({ id: ctx.me.id, username: ctx.me.name || 'you' }, { cls: 'story-av' }) +
    (mineRows.length ? '' : '<span class="story-plus">+</span>') + '</span>' +
    '<span class="sname">your story</span></button>';
  strip.innerHTML = myRing + owners
    .map((id) => {
      const person = byId.get(id) || { id, username: id };
      const mine = id === ctx.me.id;
      const allSeen = byOwner.get(id).every((s) => seenSet.has(s.id));
      const label = mine ? '' : (ctx.nameFor ? ctx.nameFor(person) : '');
      return storyRing(person, { seen: allSeen, you: mine, label });
    })
    .join('');
  /* the strip sits between the header rule and the list, never above the title */
  const head = host.querySelector('header');
  const list = host.querySelector('.list');
  if (head && list) list.before(strip);
  else if (head) head.after(strip);
  else host.prepend(strip);

  strip.querySelectorAll('.story').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.mine) {
        if (mineRows.length) return ctx.go('story', { owner: ctx.me.id });
        return postStory(ctx, strip);
      }
      ctx.go('story', { owner: b.dataset.owner });
    });
  });
}

/* Posting a story: pick a picture, shrink it, upload it, write the row, then
   put the strip back with your ring live. Every step says what went wrong
   rather than failing quietly. */
export async function postStory(ctx, strip) {
  const file = await pickFile({ accept: 'image/*' });
  if (!file) return;
  toast('posting your story…');
  try {
    const blob = await compressImage(file);
    const url = await ctx.api.upload(blob, ctx.me.id + '/story-' + Date.now() + '.jpg');
    await ctx.api.addStory(ctx.me.id, url);
    toast('your story is up');
    if (strip && strip.parentNode) {
      const host = strip.parentNode;
      strip.remove();
      mountStories(ctx, host);
    }
  } catch (e) {
    toast(e.status === 0 ? 'no connection. try again when you are back.' : 'could not post that story');
  }
}

/* The viewer: one person's live stories, oldest first, five seconds each, tap
   the right side to go on and the left side to go back. */
export function story(ctx, params) {
  const owner = params.owner;
  const el = h(
    '<section class="screen storyview">' +
      '<div class="bars" id="bars"></div>' +
      '<div class="shead"><span class="icon" data-back="1">' + icon('close') + '</span>' +
      '<div class="swho" id="swho"></div><span class="stime" id="stime"></span></div>' +
      '<div class="sframe" id="sframe"><img id="simg" alt=""></div>' +
      '<div class="scap" id="scap"></div>' +
      '<div class="stap left" id="prev"></div><div class="stap right" id="next"></div>' +
      '</section>'
  );
  const bars = el.querySelector('#bars');
  const img = el.querySelector('#simg');
  const cap = el.querySelector('#scap');
  const who = el.querySelector('#swho');
  const time = el.querySelector('#stime');

  let list = [];
  let i = 0;
  let timer = null;

  function stop() {
    clearTimeout(timer);
    timer = null;
  }

  function paintBars() {
    bars.innerHTML = list
      .map((s, n) => '<span class="bar' + (n < i ? ' done' : '') + (n === i ? ' now' : '') + '"></span>')
      .join('');
  }

  function show(n) {
    stop();
    if (n < 0) return ctx.back();
    if (n >= list.length) return ctx.back();
    i = n;
    const s = list[i];
    paintBars();
    img.src = s.media_url;
    img.classList.remove('gone');
    cap.textContent = s.caption || '';
    cap.style.display = s.caption ? 'block' : 'none';
    time.textContent = stamp(s.created_at);
    const bar = bars.children[i];
    if (bar) {
      /* the bar fills over the five seconds the story is on screen */
      bar.classList.add('now');
      void bar.offsetWidth;
      bar.classList.add('fill');
    }
    rememberSeen(ctx.me.id, s.id);
    /* your own story is not a view: the old app never recorded one, and
       counting yourself would inflate the number the owner sees */
    if (s.owner !== ctx.me.id && ctx.api.markStorySeen) {
      ctx.api.markStorySeen(s.id, ctx.me.id).catch(() => {});
    }
    timer = setTimeout(() => show(i + 1), 5000);
  }

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());
  el.querySelector('#next').addEventListener('click', () => show(i + 1));
  el.querySelector('#prev').addEventListener('click', () => show(i - 1));

  (async () => {
    try {
      list = await ctx.api.stories(owner);
    } catch (e) {
      list = [];
    }
    if (!list || !list.length) {
      el.innerHTML =
        '<section class="screen storyview"><div class="sempty">this story is gone.</div></section>';
      el.querySelector('.storyview').addEventListener('click', () => ctx.back());
      return;
    }
    /* one run is one person, even if a server ever ignores the owner filter */
    list = list.filter((s) => s.owner === owner);
    list.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    try {
      const rows = await ctx.api.profiles([owner]);
      const person = (rows && rows[0]) || { id: owner, username: owner };
      who.innerHTML = avatar(person, { cls: 'story-av sm' }) +
        '<span class="nm">' + esc((ctx.nameFor && ctx.nameFor(person, owner)) || person.username || owner) + '</span>';
    } catch (e) {
      who.textContent = owner;
    }
    show(0);
  })();

  return {
    el,
    onLeave() {
      stop();
    },
  };
}
