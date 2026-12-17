/* First run, for a new install only: pick light or dark, then a short
   tutorial, then the app. Existing users never see this; they get the version
   on the splash and land where they were. */
import { h, icon, esc } from '../ui.js?b=d3a4984995';

const KEY = 'hush-firstrun';

export function firstRunDone(userId) {
  try {
    const seen = JSON.parse(localStorage.getItem(KEY) || '{}');
    return !!seen[userId];
  } catch (e) {
    return false;
  }
}

export function markFirstRunDone(userId) {
  try {
    const seen = JSON.parse(localStorage.getItem(KEY) || '{}');
    seen[userId] = Date.now();
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch (e) {}
}

export function themeStep(ctx) {
  const el = h(
    '<section class="screen">' +
      '<div class="auth" style="padding-top:calc(56px + env(safe-area-inset-top,0px))">' +
      '<div class="ttl">' + icon('plane') + 'light or dark</div>' +
      '<div class="asub">you can change this whenever you want.</div>' +
      '<div class="picks" id="picks">' +
      '<button class="pick" data-mode="dark"><span class="sw dark"></span><span class="pl">dark</span></button>' +
      '<button class="pick" data-mode="light"><span class="sw light"></span><span class="pl">light</span></button>' +
      '</div>' +
      '<div class="grow"></div>' +
      '</div></section>'
  );
  el.querySelectorAll('.pick').forEach((b) => {
    b.addEventListener('click', () => {
      const mode = b.dataset.mode;
      document.documentElement.dataset.mode = mode;
      localStorage.setItem('hush-theme', mode);
      ctx.go('tutorial');
    });
  });
  return { el };
}

const SLIDES = [
  ['no numbers', 'no follower counts, no streaks you have to keep. just the people you actually talk to.'],
  ['quiet by default', 'no read receipts you did not ask for, no last seen games. what you send is yours.'],
  ['everything stays', 'your chats live on your phone, so they open with no connection and send when it comes back.'],
];

export function tutorial(ctx) {
  let step = 0;
  const el = h(
    '<section class="screen">' +
      '<div class="auth" style="padding-top:calc(56px + env(safe-area-inset-top,0px))">' +
      '<div class="ttl">' + icon('plane') + 'hush</div>' +
      '<div class="asub" id="sub"></div>' +
      '<div class="asub big" id="body" style="margin-top:18px"></div>' +
      '<div class="grow"></div>' +
      '<div class="dots" id="dots"></div>' +
      '</div>' +
      '<div class="abot"><div class="btn" id="next">next</div></div>' +
      '</section>'
  );
  const sub = el.querySelector('#sub');
  const body = el.querySelector('#body');
  const dots = el.querySelector('#dots');
  const next = el.querySelector('#next');

  function paint() {
    sub.textContent = SLIDES[step][0];
    body.textContent = SLIDES[step][1];
    dots.innerHTML = SLIDES.map((_, i) => '<i class="' + (i === step ? 'on' : '') + '"></i>').join('');
    next.textContent = step === SLIDES.length - 1 ? 'start' : 'next';
  }

  next.addEventListener('click', () => {
    if (step < SLIDES.length - 1) {
      step += 1;
      paint();
      return;
    }
    markFirstRunDone(ctx.me.id);
    ctx.router.replace('chats');
    ctx.startSync();
  });

  paint();
  return { el };
}
