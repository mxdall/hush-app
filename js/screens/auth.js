/* Sign in, create account, forgot password.
   The markup is the approved design set, unchanged: same classes, same
   spacing, same order. This module only adds the wiring - what happens on
   submit, what the button says while it works, and the one plain line that
   carries an error. */
import { h, icon, esc } from '../ui.js?b=76fad804a7';
import * as recovery from '../recovery.js?b=76fad804a7';

const SVG = /^<span[^>]*>|<\/span>$/g;

function page({ title, sub, fields = '', links = '', button, back = true }) {
  return (
    '<section class="screen">' +
    (back
      ? '<div class="atop"><span class="icon" data-back="1">' + icon('back').replace(SVG, '') + '</span></div>'
      : '<div class="atop"></div>') +
    '<div class="auth">' +
    '<div class="ttl">' + icon('plane') + esc(title) + '</div>' +
    (sub ? '<div class="asub">' + esc(sub) + '</div>' : '') +
    fields +
    '<div class="amsg"></div>' +
    '<div class="grow"></div>' +
    '</div>' +
    '<div class="abot">' +
    '<div class="btn" data-act="go">' + esc(button) + '</div>' +
    links +
    '</div>' +
    '</section>'
  );
}

function field({ at, placeholder, type = 'text', eye, name }) {
  return (
    '<div class="afld">' +
    (at ? '<span class="at">' + esc(at) + '</span>' : '') +
    '<input type="' + type + '" placeholder="' + esc(placeholder) + '" name="' + name + '" ' +
    'autocapitalize="none" autocorrect="off" spellcheck="false">' +
    (eye ? '<span class="eye" data-eye="1">' + icon('eye').replace(SVG, '') + '</span>' : '') +
    '</div>'
  );
}

function wireEye(el) {
  const eye = el.querySelector('[data-eye]');
  if (!eye) return;
  const input = eye.parentElement.querySelector('input');
  eye.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.innerHTML = (show ? icon('eyeoff') : icon('eye')).replace(SVG, '');
  });
}

function busy(btn, label) {
  btn.dataset.label = btn.textContent;
  btn.textContent = label;
  btn.style.opacity = '.55';
  btn.style.pointerEvents = 'none';
}
function ready(btn) {
  if (btn.dataset.label) btn.textContent = btn.dataset.label;
  btn.style.opacity = '';
  btn.style.pointerEvents = '';
}
function say(el, msg, bad) {
  const box = el.querySelector('.amsg');
  /* if the last session ended on its own, say why instead of looking like a
     fresh sign-in for no reason. This is the default line, so a later call
     with a message replaces it rather than the other way round. */
  let ended = '';
  try {
    if (sessionStorage.getItem('hush-session-ended')) {
      sessionStorage.removeItem('hush-session-ended');
      ended = 'your session ended. sign in again.';
      if (sessionStorage.getItem('hush-draft-profile')) ended += ' your edit is still here.';
    }
  } catch (e) {}
  box.textContent = msg || ended;
  box.classList.toggle('bad', !!bad);
}

function wireCommon(el, ctx) {
  wireEye(el);
  const back = el.querySelector('[data-back]');
  if (back) back.addEventListener('click', () => ctx.back());
  return {
    user: el.querySelector('input[name=username]'),
    pass: el.querySelector('input[name=password]'),
    code: el.querySelector('input[name=code]'),
    btn: el.querySelector('[data-act=go]'),
  };
}

export function signin(ctx) {
  const el = h(
    page({
      title: 'sign in',
      fields: field({ at: '@', placeholder: 'username', name: 'username' }) +
        field({ placeholder: 'password', type: 'password', eye: true, name: 'password' }),
      links:
        '<div class="lnk" data-act="signup">create an account</div>' +
        '<div class="lnk2" data-act="forgot">forgot your password?</div>',
      button: 'sign in',
      /* no session, nowhere to go back to */
      back: false,
    })
  );
  const { user, pass, btn } = wireCommon(el, ctx);
  say(el, '');
  el.querySelector('[data-act=signup]').addEventListener('click', () => ctx.go('signup'));
  el.querySelector('[data-act=forgot]').addEventListener('click', () => ctx.go('forgot'));

  async function submit() {
    const u = user.value.trim().toLowerCase();
    const p = pass.value;
    if (u.length < 3) return say(el, 'that username is too short', true);
    if (!p) return say(el, 'type your password', true);
    say(el, '');
    busy(btn, 'signing in');
    try {
      await ctx.api.signIn(u, p);
      ctx.signedIn();
    } catch (e) {
      ready(btn);
      const m = String(e.message || '');
      if (e.status === 0) return say(el, 'no connection. try again when you are back online.', true);
      if (/invalid|credentials|grant/i.test(m)) return say(el, 'that username and password do not match', true);
      return say(el, m || 'could not sign in', true);
    }
  }
  btn.addEventListener('click', submit);
  pass.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
  setTimeout(() => user.focus(), 80);
  return { el };
}

export function signup(ctx) {
  const el = h(
    page({
      title: 'create account',
      sub: 'a username is the whole account. no email, no phone number.',
      fields: field({ at: '@', placeholder: 'pick a username', name: 'username' }) +
        field({ placeholder: 'a password, 8 or more', type: 'password', eye: true, name: 'password' }),
      links: '<div class="lnk" data-act="signin">already have an account</div>',
      button: 'continue',
    })
  );
  const { user, pass, btn } = wireCommon(el, ctx);
  el.querySelector('[data-act=signin]').addEventListener('click', () => ctx.back());

  async function submit() {
    const u = user.value.trim().toLowerCase();
    const p = pass.value;
    if (!/^[a-z0-9._]{3,20}$/.test(u)) return say(el, 'letters and numbers, 3 to 20', true);
    if (p.length < 8) return say(el, 'a password needs 8 characters or more', true);
    say(el, '');
    busy(btn, 'creating');
    try {
      await ctx.api.signUp(u, p);
      ctx.signedIn();
    } catch (e) {
      ready(btn);
      const m = String(e.message || '');
      if (e.status === 0) return say(el, 'no connection. try again when you are back online.', true);
      if (/already|exists|registered/i.test(m)) return say(el, 'that username is taken', true);
      return say(el, m || 'could not create the account', true);
    }
  }
  btn.addEventListener('click', submit);
  pass.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
  setTimeout(() => user.focus(), 80);
  return { el };
}

export function forgot(ctx) {
  const el = h(
    page({
      title: 'forgot password',
      sub: 'the answer you set for your recovery question.',
      fields: field({ at: '@', placeholder: 'username', name: 'username' }) +
        field({ placeholder: 'recovery answer or code', name: 'code' }) +
        field({ placeholder: 'new password', type: 'password', eye: true, name: 'password' }),
      links: '<div class="lnk" data-act="back">back to sign in</div>',
      button: 'set the new password',
    })
  );
  const { user, code, pass, btn } = wireCommon(el, ctx);
  el.querySelector('[data-act=back]').addEventListener('click', () => ctx.back());

  /* his question, if this device knows it: the answer then becomes the code the
     backend checks, so he never has to remember a code he was shown once */
  let qtext = null;
  let looked = '';
  const look = async () => {
    const u = user.value.trim().toLowerCase();
    if (u.length < 3 || u === looked) return;
    looked = u;
    const q = await recovery.questionFor(ctx, u);
    if (!q) return;
    qtext = q;
    const sub = el.querySelector('.asub') || el.querySelector('.sub');
    if (sub) sub.textContent = 'your question: ' + q;
    code.placeholder = 'your answer';
  };
  user.addEventListener('blur', look);
  user.addEventListener('change', look);

  btn.addEventListener('click', async () => {
    const u = user.value.trim().toLowerCase();
    const typed = code.value.trim();
    const p = pass.value;
    if (u.length < 3) return say(el, 'type your username', true);
    if (typed.length < 2) return say(el, qtext ? 'type your answer' : 'type the recovery code', true);
    if (p.length < 8) return say(el, 'a password needs 8 characters or more', true);
    say(el, '');
    busy(btn, 'setting');
    try {
      const c = qtext ? await recovery.derive(qtext, typed) : typed.toUpperCase();
      await ctx.api.resetPassword(u, c, p);
      say(el, 'password changed. sign in with the new one.');
      setTimeout(() => ctx.back(), 900);
    } catch (e) {
      ready(btn);
      if (e.status === 0) return say(el, 'no connection. try again when you are back online.', true);
      return say(el, e.message || 'that code did not work', true);
    }
  });
  setTimeout(() => user.focus(), 80);
  return { el };
}
