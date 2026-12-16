/* Small DOM helpers. No framework: the design is markup, so the code builds
   markup and attaches one listener where it is needed. */
import { ICON } from './icons.js';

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
export function avatar(profile, { big = false, cls = '' } = {}) {
  const url = profile && (profile.avatar_url || '');
  const name = (profile && (profile.display_name || profile.username)) || '';
  const klass = (big ? 'avbig' : 'av') + (cls ? ' ' + cls : '');
  if (url) {
    return (
      '<div class="' + klass + ' has-img"><img loading="lazy" src="' + esc(url) + '" alt="' +
      esc(name) + '" onerror="this.parentNode.classList.remove(\'has-img\');this.remove()"></div>'
    );
  }
  return '<div class="' + klass + '">' + esc(initial(name || '?')) + '</div>';
}

/* The tab bar. Every tab root carries it, so no tab is ever a dead end. */
export function tabs(active, iconFn) {
  const items = [
    ['chats', 'chats'],
    ['videos', 'feed'],
    ['friends', 'friends'],
    ['you', 'you'],
  ];
  return (
    '<nav>' +
    items
      .map(
        ([ic, label]) =>
          '<a class="' + (label === active ? 'on' : '') + '" data-tab="' + label + '">' +
          iconFn(ic) + '<span>' + label + '</span></a>'
      )
      .join('') +
    '</nav>'
  );
}
