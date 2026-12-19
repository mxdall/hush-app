/* Small DOM helpers. No framework: the design is markup, so the code builds
   markup and attaches one listener where it is needed. */
import { ICON } from './icons.js?b=bae3df4f5a';

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html).trim();
  return t.content.firstElementChild;
}

export function icon(name, cls = '') {
  return '<span class="icon ' + cls + '">' + (ICON[name] || '') + '</span>';
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* The clock in the status strip, so the app never shows a made-up time. */
export function statusBar() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return (
    '<div class="status"><span>' + hh + ':' + mm + '</span>' +
    '<span class="sig"><i></i><i></i><i></i></span></div>'
  );
}

export function toast(msg, ms = 2200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('<div class="toast" id="toast"></div>');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('on'), ms);
}

/* "now", "22:16", "tue", "12 dec" the way a chat list writes it. */
export function stamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const diff = Math.round((now - d) / 86400000);
  if (diff < 7) return days[d.getDay()];
  return d.getDate() + ' ' + ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][d.getMonth()];
}

export function dayLabel(iso) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'today';
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return 'yesterday';
  return ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][d.getDay()];
}

export function initial(name) {
  return (String(name || '?').trim()[0] || '?').toUpperCase();
}

/* An avatar: the real picture when there is one, the initial disc when there
   is not. Never a stock face, never a placeholder image. */
const url0 = (profile) => (profile && profile.avatar_url) || '';

export function avatar(profile, { big = false, cls = '' } = {}) {
  const url = url0(profile);
  const name = (profile && (profile.display_name || profile.username)) || '';
  /* has-img is what turns the picture into a cover-cropped fill of the disc.
     Without it the browser draws the photo at its own pixel size inside a
     44px circle, so a phone photo showed only its middle as a zoomed patch. */
  const klass = (big ? 'avbig' : 'av') + (url0(profile) ? ' has-img' : '') + (cls ? ' ' + cls : '');
  const tone = toneFor(profile && profile.id ? profile.id : name);
  const letter = esc(initial(name || '?'));
  /* the tone and the letter are always there, underneath the picture: when a
     picture fails to load the disc shows the person, never an empty circle */
  const base =
    '<div class="' + klass + ' tone" style="--tone:' + tone.bg + ';--tone-ink:' + tone.ink + '"' +
    ' data-initial="' + letter + '">' + letter;
  if (url) {
    return (
      base + '<img loading="lazy" src="' + esc(url) + '" alt="' + esc(name) +
      '" onerror="var d=this.parentNode;d.classList.remove(\'has-img\');this.remove();' +
      'd.textContent=d.dataset.initial||\'?\'"></div>'
    );
  }
  return base + '</div>';
}

/* Six fixed tones, each with its own ink so the letter always reads. A person
   keeps the same tone for as long as the same id comes back. */
const TONES = [
  { bg: '#4cd6ff', ink: '#04161c' },
  { bg: '#8b5cf6', ink: '#ffffff' },
  { bg: '#ff6ba8', ink: '#2a0410' },
  { bg: '#ffb84d', ink: '#2a1a00' },
  { bg: '#2dd4bf', ink: '#00201c' },
  { bg: '#5b8cff', ink: '#03102e' },
];

export function toneFor(key) {
  const s = String(key || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return TONES[h % TONES.length];
}

/* The tab bar. Every tab root carries it, so no tab is ever a dead end. */
/* The tab bar. One element, built once and never rebuilt, so the pill can
   travel from tab to tab. Only transform animates; a tap mid-flight retargets
   the same transition instead of restarting it, which is what makes a second
   tap in quick succession continue from where the pill is. */
export function tabbar(iconFn) {
  const items = [
    ['chats', 'chats'],
    ['videos', 'feed'],
    ['friends', 'friends'],
    ['you', 'you'],
  ];
  const el = h(
    '<nav class="tabbar" hidden><span class="tabpill"></span>' +
      items
        .map(
          ([ic, label]) =>
            '<a data-tab="' + label + '">' + iconFn(ic) + '<span>' + label + '</span></a>'
        )
        .join('') +
      '</nav>'
  );
  const pill = el.querySelector('.tabpill');

  function place(instant) {
    const a = el.querySelector('a.on');
    if (!a) {
      pill.style.opacity = '0';
      return;
    }
    const w = Math.round(a.offsetWidth - 26);
    const x = Math.round(a.offsetLeft + (a.offsetWidth - w) / 2);
    pill.style.width = w + 'px';
    if (instant) {
      const was = pill.style.transition;
      pill.style.transition = 'none';
      pill.style.transform = 'translateX(' + x + 'px)';
      pill.style.opacity = '1';
      void pill.offsetWidth;
      pill.style.transition = was;
      return;
    }
    pill.style.transform = 'translateX(' + x + 'px)';
    pill.style.opacity = '1';
  }

  return {
    el,
    set(active, instant) {
      const a = [...el.querySelectorAll('a')].find((n) => n.dataset.tab === active);
      if (!a) return;
      el.querySelectorAll('a').forEach((n) => n.classList.toggle('on', n === a));
      place(!!instant);
    },
  };
}
