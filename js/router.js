/* Routes: one screen at a time, sliding the way the design does.
   Every screen is a full-height .screen; the stack keeps back working and the
   animation is the same 300ms curve everywhere. */
const DUR = 300;

export function createRouter(root, routes, { onChange, guard } = {}) {
  const stack = [];
  /* The browser's own back, the phone's edge swipe and Safari's toolbar button
     all pop history. Without a listener the app never noticed and the gesture
     looked dead, so every pushed screen gets a history entry and a pop closes
     the screen it belongs to. */
  let popping = false;
  function push(name) {
    if (popping) return;
    try {
      history.pushState({ hush: name, depth: stack.length }, '');
    } catch (e) {}
  }
  window.addEventListener('popstate', () => {
    popping = true;
    try {
      router.back(true);
    } finally {
      popping = false;
    }
  });

  function screenFor(name, params) {
    const route = routes[name];
    if (!route) throw new Error('no route ' + name);
    const built = route(params || {});
    const wrap = document.createElement('div');
    wrap.className = 'rt';
    wrap.dataset.route = name;
    wrap.appendChild(built.el);
    return { wrap, built };
  }

  function mount(name, params, dir) {
    const { wrap, built } = screenFor(name, params);
    const prev = root.querySelector('.rt.on');
    wrap.classList.add('on', dir === 'back' ? 'back' : 'fwd');
    root.appendChild(wrap);
    if (prev) {
      prev.classList.remove('on');
      prev.classList.add(dir === 'back' ? 'leave-back' : 'leave');
      setTimeout(() => prev.remove(), DUR + 20);
      if (stack.length && stack[stack.length - 1].built.onLeave) {
        try {
          stack[stack.length - 1].built.onLeave();
        } catch (e) {}
      }
    }
    if (built.onEnter) built.onEnter();
    return { wrap, built };
  }

  const router = {
    go(name, params = {}) {
      /* no screen renders without a session: the guard sends them to sign in
         before any screen code runs, so no screen has to cope with a null
         account */
      if (guard && !guard(name)) {
        if (name !== 'signin') return router.replace('signin');
        return null;
      }
      const entry = mount(name, params, 'fwd');
      stack.push({ name, params, ...entry });
      push(name);
      if (onChange) onChange(name, params);
      return entry;
    },
    replace(name, params = {}) {
      stack.length = 0;
      root.innerHTML = '';
      try { history.replaceState({ hush: name, depth: 0 }, ''); } catch (e) {}
      return router.go(name, params);
    },
    back(fromHistory) {
      if (stack.length < 2) return false;
      const cur = stack.pop();
      const target = stack.pop();
      const { wrap, built } = mount(target.name, target.params, 'back');
      stack.push({ name: target.name, params: target.params, wrap, built });
      cur.wrap.remove();
      if (onChange) onChange(target.name, target.params);
      /* a back the app started has to walk history back with it, or the next
         gesture pops a stale entry and the screens drift apart */
      if (!fromHistory) {
        try { history.back(); } catch (e) {}
      }
      return true;
    },
    get depth() {
      return stack.length;
    },
    get current() {
      return stack.length ? stack[stack.length - 1].name : null;
    },
    get currentParams() {
      return stack.length ? stack[stack.length - 1].params : null;
    },
  };
  return router;
}
