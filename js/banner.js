/* The in-app banner: when a message arrives while the app is open and the
   person is not looking at that conversation, a small card slides in at the top
   with who it is from and what they said. Tapping it opens the thread. It goes
   away on its own, or with a swipe up.

   Nothing here fires for a message in the thread you are already reading, for
   your own message, or for someone you blocked. */

export function createBanner(ctx) {
  let el = null;
  let timer = null;
  let current = null;

  function remove() {
    clearTimeout(timer);
    if (!el) return;
    const node = el;
    el = null;
    current = null;
    node.classList.add('out');
    setTimeout(() => node.remove(), 260);
  }

  function show({ person, name, body, peer, onOpen }) {
    remove();
    current = peer;
    el = document.createElement('div');
    el.className = 'appbanner';
    el.innerHTML =
      '<div class="bav">' + (person && person.avatar_url
        ? '<img src="' + person.avatar_url.replace(/"/g, '') + '" alt="">'
        : '<span>' + ((name || '?').trim().charAt(0) || '?').toUpperCase() + '</span>') + '</div>' +
      '<div class="bmid"><div class="bnm">' + (name || '') + '</div>' +
      '<div class="bms">' + (body || '') + '</div></div>';
    el.addEventListener('click', () => {
      remove();
      if (onOpen) onOpen();
    });
    let sy = null;
    el.addEventListener('touchstart', (e) => { sy = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (sy !== null && sy - e.changedTouches[0].clientY > 24) remove();
      sy = null;
    });
    document.body.appendChild(el);
    requestAnimationFrame(() => el && el.classList.add('in'));
    timer = setTimeout(remove, 4600);
  }

  /* called after a sync pass that brought something new */
  async function maybe() {
    try {
      const chats = await ctx.store.chats(ctx.me.id);
      const top = chats && chats[0];
      if (!top || !top.last) return;
      const m = top.last;
      if (!m || m.sender === ctx.me.id) return;
      if (ctx.isBlocked && ctx.isBlocked(m.sender)) return;
      if (router.current === 'thread' && openPeer && openPeer === m.sender) return;
      const rows = await ctx.api.profiles([m.sender]);
      const person = (rows && rows[0]) || { id: m.sender, username: m.sender };
      const name = ctx.nameFor ? ctx.nameFor(person, m.sender) : person.username;
      const body = m.body || (m.attachment_type ? 'sent a ' + (m.attachment_type === 'image' ? 'photo' : m.attachment_type) : 'sent a message');
      show({
        person,
        name,
        body: String(body).slice(0, 90),
        peer: m.sender,
        onOpen: () => router.go('thread', { peer: m.sender, name }),
      });
    } catch (e) {}
  }

  /* the thread screen tells us which conversation is on screen */
  let router = null;
  let openPeer = null;
  return {
    maybe,
    setRouter(r) { router = r; },
    setOpenPeer(p) { openPeer = p; },
    hide: remove,
    get visible() { return !!el; },
  };
}
