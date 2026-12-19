/* Hush: boot, session, routes. */
import { createApi, kindOf, KIND_WORDS } from './api.js?b=bae3df4f5a';
import { createStore, idbAdapter } from './store.js?b=bae3df4f5a';
import { createSync } from './sync.js?b=bae3df4f5a';
import { createRouter } from './router.js?b=bae3df4f5a';
import * as authScreens from './screens/auth.js?b=bae3df4f5a';
import * as chatScreens from './screens/chats.js?b=bae3df4f5a';
import * as profileScreens from './screens/profile.js?b=bae3df4f5a';
import * as peopleScreens from './screens/people.js?b=bae3df4f5a';
import * as settingsScreens from './screens/settings.js?b=bae3df4f5a';
import * as personScreens from './screens/person.js?b=bae3df4f5a';
import * as firstRun from './screens/firstrun.js?b=bae3df4f5a';
import * as feedScreens from './screens/feed.js?b=bae3df4f5a';
import * as storyScreens from './screens/stories.js?b=bae3df4f5a';
import { toast, tabbar, icon } from './ui.js?b=bae3df4f5a';
import * as theme from './theme.js?b=bae3df4f5a';
import { createBanner } from './banner.js?b=bae3df4f5a';
import { createCalls } from './calls.js?b=bae3df4f5a';
import * as groupScreens from './screens/groups.js?b=bae3df4f5a';

/* The Android wrapper reads this exact key and expects { access_token,
   refresh_token, expires_at, user } as JSON, re-reading it every fifteen
   seconds so a rotated token reaches its notification watcher. Renaming the
   key or changing that shape kills notifications with no error. */
const SESSION_KEY = 'hush-session-v2';
const THEME_KEY = 'hush-theme';

function bus() {
  const map = new Map();
  return {
    on(ev, fn) {
      if (!map.has(ev)) map.set(ev, new Set());
      map.get(ev).add(fn);
    },
    off(ev, fn) {
      if (map.has(ev)) map.get(ev).delete(fn);
    },
    emit(ev, data) {
      if (map.has(ev)) for (const fn of [...map.get(ev)]) fn(data);
    },
  };
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch (e) {
    return null;
  }
}

async function boot() {
  const app = document.getElementById('app');
  const api = createApi();
  const store = createStore(idbAdapter('hush'));
  const events = bus();

  let session = readSession();
  if (session && session.access_token) api.setSession(session);

  const state = {
    me: session && session.user
      ? { id: session.user.id, name: (session.user.email || '').split('@')[0] }
      : null,
  };

  const AUTH_ROUTES = new Set(['signin', 'signup', 'forgot', 'firstrun']);
  const sync = createSync({ store, api, me: () => (state.me ? state.me.id : null) });

  const ctx = {
    api,
    store,
    sync,
    bus: events,
    get me() {
      return state.me;
    },
    go: (name, params) => {
      /* a screen with nobody signed in cannot render: send them to sign in
         instead of letting it throw on a null account */
      if (!state.me && name !== 'signin' && name !== 'signup' && name !== 'forgot' && name !== 'firstrun') {
        return router.replace('signin');
      }
      return router.go(name, params);
    },
    back: () => router.back(),
    signedIn,
    signedOut,
    router: null,
    startSync: null,
  };

  const routes = {
    signin: () => authScreens.signin(ctx),
    signup: () => authScreens.signup(ctx),
    forgot: () => authScreens.forgot(ctx),
    chats: () => chatScreens.chatlist(ctx),
    /* the route is named "thread" on purpose: the Android wrapper watches for
       this name to know which chat is open and stay quiet about it */
    thread: (p) => chatScreens.thread(ctx, p),
    you: () => profileScreens.profile(ctx),
    edit: () => profileScreens.edit(ctx),
    viewer: (p) => chatScreens.viewer(ctx, p),
    newgroup: () => groupScreens.newgroup(ctx),
    groupinfo: (p) => groupScreens.groupinfo(ctx, p),
    friends: () => peopleScreens.friends(ctx),
    search: () => peopleScreens.search(ctx),
    settings: () => settingsScreens.settings(ctx),
    person: (p) => personScreens.person(ctx, p),
    firstrun: () => firstRun.themeStep(ctx),
    tutorial: () => firstRun.tutorial(ctx),
    feed: () => feedScreens.feed(ctx),
    story: (p) => storyScreens.story(ctx, p),
  };

  /* The tab bar is built once and lives outside the router, so a navigation
     never rebuilds it. That is what lets the pill travel instead of snapping. */
  const bar = tabbar(icon);
  document.body.appendChild(bar.el);


  const TAB_ROUTES = { chats: 'chats', feed: 'feed', friends: 'friends', you: 'you' };

  const router = createRouter(app, routes, {
    /* the one gate: a screen that needs an account cannot be entered without
       one, and the guard runs before any screen code does */
    guard(name) {
      return !!state.me || AUTH_ROUTES.has(name);
    },
    onChange(name) {
      document.body.dataset.route = name;
      const tab = TAB_ROUTES[name] || null;
      if (tab) {
        const wasVisible = !bar.el.hidden;
        bar.el.hidden = false;
        document.body.dataset.tabbar = 'on';
        /* the bar's width is zero while hidden, so the first placement after
           it appears is instant, and every tap after that slides */
        bar.set(tab, !wasVisible);
      } else {
        bar.el.hidden = true;
        document.body.dataset.tabbar = 'off';
      }
    },
  });

  /* a tab tap is a switch, not a push: the stack resets to that tab root so
     there is never a back control behind a tab */
  bar.el.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      const t = a.dataset.tab;
      if (!t || router.current === t) return;
      router.replace(t);
    });
  });

  ctx.router = null;
  ctx.startSync = null;

  function signedIn() {
    session = api.session;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {}
    state.me = {
      id: session.user.id,
      name: (session.user.email || '').split('@')[0],
    };
    /* back to where the ended session caught them, if that is where they were */
    let back = null;
    try {
      back = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      sessionStorage.removeItem(RETURN_KEY);
    } catch (e) {}
    if (back && back.name && !AUTH_ROUTES.has(back.name)) router.replace(back.name, back.params || {});
    else router.replace('chats');
    startSync();
    consumeInvite();
  }

  /* An invite link is ?invite=<username>. Opening it connects the two of you
     instead of leaving a request hanging, the way the old app did it. */
  async function consumeInvite() {
    let name = '';
    try { name = new URLSearchParams(location.search).get('invite') || ''; } catch (e) { return; }
    if (!name) return;
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    try {
      const res = await api.rpc('accept_invite', { inviter_username: name });
      const data = Array.isArray(res) ? res[0] : res;
      if (!data) return;
      if (data.error) { toast('that invite link has expired'); return; }
      if (data.self) return;
      if (data.username) toast('you are connected with @' + data.username);
    } catch (e) { /* an invite that fails changes nothing else */ }
  }

  /* the route they were on, so signing back in puts them there */
  const RETURN_KEY = 'hush-return';

  function signedOut() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
    const where = router.current;
    if (where && !AUTH_ROUTES.has(where)) {
      try {
        sessionStorage.setItem(RETURN_KEY, JSON.stringify({ name: where, params: router.currentParams || {} }));
      } catch (e) {}
    }
    /* nobody is signed in from this line on, and the screen goes before
       anything slow runs: no screen may render against a null account */
    state.me = null;
    router.replace('signin');
    store.clear().catch(() => {});
  }

  /* One sync pass now, then whenever the app comes back or the network does. */
  let syncTimer = null;
  /* say we are here, at most once a minute, so other people's headers can show
     a last seen that means something */
  let touched = 0;
  function touchPresence() {
    if (!api.session || !state.me) return;
    if (Date.now() - touched < 60000) return;
    touched = Date.now();
    api.touchPresence(state.me.id).catch(() => {});
  }
  ctx.touchPresence = touchPresence;

  function startSync() {
    touchPresence();
    const pass = async () => {
      try {
        const res = await sync.once();
        if (res.offline) return;
        events.emit('sync', res);
      } catch (e) {
        /* a dead session is not the same as being offline */
        if (e && e.status === 401) { sessionEnded(); return; }
        /* offline: the queue keeps its order and we try again later */
      }
    };
    pass();
    clearInterval(syncTimer);
    syncTimer = setInterval(pass, 15000);
    window.addEventListener('online', pass);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pass();
    });
  }

  /* the colours are the account's choice, painted before the network answers
     from the device copy, then corrected when the account row arrives */
  theme.boot();

  /* what you call someone lives on your account: loaded once, kept in memory,
     refreshed when it changes here. */
  const nicks = new Map();
  ctx.nickFor = (id) => nicks.get(id) || '';
  /* one answer to "what is this person called here": a nickname you set wins,
     then their own display name, then their handle, then the id */
  ctx.nameFor = (person, fallback) => {
    const id = person && (person.id || person.peer);
    const nick = id ? nicks.get(id) : '';
    if (nick) return nick;
    if (person && (person.display_name || person.username)) return person.display_name || person.username;
    return fallback || id || '';
  };
  ctx.nickSet = (id, name) => {
    if (name) nicks.set(id, name);
    else nicks.delete(id);
  };
  const blocked = new Set();
  ctx.isBlocked = (id) => blocked.has(id);
  ctx.setBlocked = (id, on) => {
    if (on) blocked.add(id);
    else blocked.delete(id);
    events.emit('blocked');
  };
  async function loadBlocked() {
    try {
      const rows = await api.blocks(state.me.id);
      blocked.clear();
      (rows || []).forEach((r) => { if (r.blocked) blocked.add(r.blocked); });
      events.emit('blocked');
    } catch (e) {}
  }
  ctx.reloadBlocked = loadBlocked;

  async function loadNicknames() {
    try {
      const rows = await api.nicknames(state.me.id);
      (rows || []).forEach((r) => { if (r.peer && r.nickname) nicks.set(r.peer, r.nickname); });
      events.emit('nicks');
    } catch (e) {}
  }
  ctx.reloadNicknames = loadNicknames;

  /* the in-app banner: a message that arrives while he is somewhere else */
  const banner = createBanner(ctx);
  banner.setRouter(router);
  ctx.banner = banner;
  events.on('sync', (res) => {
    if (res && res.added > 0) banner.maybe();
    /* the groups he is in can change; the ring channels follow them */
    ctx.store.getMeta('groups', []).then((groups) => calls.listenGroups(groups)).catch(() => {});
  });

  /* calls: one instance for the life of the app, so a ring can arrive from any
     screen and the floating window keeps running while he reads a chat */
  const calls = createCalls(ctx);
  ctx.calls = calls;

  ctx.router = router;
  ctx.startSync = startSync;

  /* a stored session can be past its expiry. Refresh it before the screens
     start asking for data, and if that fails end the session properly instead
     of leaving a shell where every read and write quietly fails. */
  function sessionEnded() {
    try { sessionStorage.setItem('hush-session-ended', '1'); } catch (e) {}
    signedOut();
  }
  ctx.sessionEnded = sessionEnded;
  if (api.onExpired) api.onExpired(sessionEnded);
  /* screens ask this instead of inventing words for an error */
  ctx.explain = (err) => {
    const kind = kindOf(err);
    if (kind === 'session') { sessionEnded(); return api.KIND_WORDS ? KIND_WORDS.session : 'your session ended. sign in again.'; }
    if (kind === 'offline') return KIND_WORDS.offline;
    return (err && err.message) ? err.message : 'that did not work.';
  };

  if (state.me) {
    if (session && session.expires_at && session.expires_at < Date.now() + 60000) {
      api.refresh().catch(() => sessionEnded());
    }
    router.replace(firstRun.firstRunDone(state.me.id) ? 'chats' : 'firstrun');
    api.profile(state.me.id).then((row) => theme.adoptAccount(row)).catch(() => {});
    loadNicknames();
    loadBlocked();
    startSync();
    /* an invite link has to work on a page that opens already signed in, which
       is how a link is opened from a message */
    consumeInvite();
    calls.listen();
  } else {
    router.replace('signin');
  }

  const bootEl = document.getElementById('boot');
  if (bootEl) {
    bootEl.classList.add('gone');
    setTimeout(() => bootEl.remove(), 400);
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }

  // a small hook so the smoke test can drive the same code the user does
  window.__hush = { ctx, router, store, api, sync, state };
}

boot().catch((e) => {
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML =
      '<section class="screen"><div class="auth"><div class="ttl">hush</div>' +
      '<div class="asub">could not start. close and open the app again.</div></div></section>';
  }
  console.error('hush boot', e);
});
