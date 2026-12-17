/* The recovery question: one question he picks, one answer only he knows, and
   that answer is what the backend checks when a password is lost.

   The backend keeps only a hash, so the answer is turned into the code before
   it leaves the device: the same question and the same answer always make the
   same code, and nothing readable is stored anywhere. The question text is
   kept on this device so the reset screen can show it back to him, and, once
   the database change in supabase-policies.sql is applied, on the account too
   so it follows him to another device. */

export const QUESTIONS = [
  'the name of your first pet',
  'the name of your first school',
  'the street you grew up on',
  'the nickname only your family used',
  'your favourite teacher',
  'the first song you ever loved',
  'the town your mother was born in',
];

const KEY = 'hush-recovery-question';

/* the name the reset screen will be given: the account's own username, which
   is the local part of the address it signs in with */
export async function whoami(ctx) {
  const me = (ctx && ctx.me) || {};
  if (me.username) return String(me.username).toLowerCase();
  const local = String(me.email || '').split('@')[0];
  if (local) return local.toLowerCase();
  try {
    const rows = await ctx.api.profiles([me.id]);
    if (rows && rows[0] && rows[0].username) return String(rows[0].username).toLowerCase();
  } catch (e) {}
  return String(me.id || '').toLowerCase();
}

/* an answer is compared loosely: case, spacing and punctuation are not part of
   what he remembers, so they are not part of what is hashed */
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function derive(question, answer) {
  const seed = 'hush|' + normalize(question) + '|' + normalize(answer);
  const bytes = new TextEncoder().encode(seed);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function cache(question) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}');
    return all[question] || null;
  } catch (e) {
    return null;
  }
}

function remember(username, question) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}');
    all[username] = question;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch (e) {}
}

/* what he picked, from this device first, then from the account if the
   database change is in place */
export async function questionFor(ctx, username) {
  const local = cache(username);
  if (local) return local;
  try {
    const rows = await ctx.api.rpc('recovery_question_for', { u: username });
    const text = Array.isArray(rows) ? rows[0] && rows[0].recovery_question_for : rows;
    return text || null;
  } catch (e) {
    return null;
  }
}

/* one answer to "is there a way back in", used by every row that shows it, so
   two rows can never disagree about the same account */
export async function state(ctx) {
  const question = await questionFor(ctx, await whoami(ctx));
  let code = false;
  try {
    code = !!(await ctx.api.rpc('has_recovery_code'));
  } catch (e) {}
  const text = question ? 'question set' : code ? 'code only' : 'not set';
  return { question, code, text };
}

export async function save(ctx, username, question, answer) {
  const code = await derive(question, answer);
  remember(username, question);
  try {
    await ctx.api.rpc('set_recovery_question', { q: question, a: code });
  } catch (e) {
    /* the database change is not applied yet: the answer still works as the
       code, it just cannot follow him to another device */
    await ctx.api.rpc('set_recovery_code', { code });
  }
  return code;
}

/* the sheet that sets it: pick a question, or write your own, then answer it */
export function setupSheet(ctx, current, onDone) {
  const old = document.querySelector('.sheetwrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'sheetwrap';
  wrap.innerHTML =
    '<div class="scrim" data-close="1"></div>' +
    '<div class="sheet rsheet">' +
    '<div class="micro whead">recovery question</div>' +
    '<div class="rqlist">' +
    QUESTIONS.map(
      (q) => '<button class="rq" data-q="' + q + '"><span class="rqt">' + q + '</span><span class="tick2">✓</span></button>'
    ).join('') +
    '</div>' +
    '<div class="rqfields">' +
    '<div class="rqown"><input id="rqown" placeholder="or write your own question" maxlength="90"></div>' +
    '<div class="rqans"><input id="rqans" placeholder="your answer" maxlength="90" autocomplete="off"></div>' +
    '</div>' +
    '<div class="rqfoot"><div class="btn" data-rq="save">save the question</div><div class="rqsay" id="rqsay"></div></div>' +
    '</div>';
  document.body.appendChild(wrap);
  const own = wrap.querySelector('#rqown');
  const ans = wrap.querySelector('#rqans');
  const say = wrap.querySelector('#rqsay');
  let picked = current || '';
  const paint = () => wrap.querySelectorAll('.rq').forEach((b) => b.classList.toggle('on', b.dataset.q === picked && !own.value.trim()));
  paint();
  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) return wrap.remove();
    const q = e.target.closest('[data-q]');
    if (q) {
      picked = q.dataset.q;
      own.value = '';
      paint();
      return;
    }
    const save_ = e.target.closest('[data-rq=save]');
    if (!save_) return;
    const question = (own.value.trim() || picked || '').trim();
    if (question.length < 6) {
      say.textContent = 'pick one above';
      return;
    }
    if (normalize(ans.value).length < 2) {
      say.textContent = 'type your answer';
      return;
    }
    say.textContent = 'saving';
    try {
      await save(ctx, await whoami(ctx), question, ans.value);
      say.textContent = 'saved';
      if (onDone) onDone(question);
      setTimeout(() => wrap.remove(), 500);
    } catch (err) {
      say.textContent = err && err.status === 0 ? 'no connection' : 'could not save';
    }
  });
  return wrap;
}
