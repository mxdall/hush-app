/* Settings. Every row here does something real; there are no decorative
   switches. Anything that needs a feature we have not built is not listed. */
import { h, icon, esc, toast } from '../ui.js';
import * as theme from '../theme.js';

const VERSION = '2.0.0';

export function settings(ctx) {
  const el = h(
    '<section class="screen">' +
      '<header class="push"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      '<h1>settings</h1><span class="grow"></span></header>' +
      '<div class="list">' +
      '<div class="sec"><div class="micro">theme</div></div>' +
      '<div class="themegrid" id="themegrid">' +
      theme.list().map((t) =>
        '<button class="sw" data-theme="' + t.id + '">' +
        '<span class="chip" style="background:' + t.bg + '"><i style="background:' + t.acc + '"></i></span>' +
        '<span class="lbl">' + t.label + '</span></button>'
      ).join('') +
      '</div>' +

      '<div class="sec"><div class="micro">storage</div></div>' +
      '<div class="srow" data-act="cache"><span class="i">' + icon('storage').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>clear the copy on this device</span><span class="val" id="cacheval"></span>' +
      '<span class="chev">' + icon('chev').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span></div>' +

      '<div class="sec"><div class="micro">about</div></div>' +
      '<div class="srow"><span class="i">' + icon('plane').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>hush</span><span class="val">' + VERSION + '</span></div>' +
      '<div class="srow"><span class="i">' + icon('storage').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>backend</span><span class="val" id="host">-</span></div>' +
      '</div></section>'
  );

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());

  /* the theme grid: one tap paints the whole app and saves it to the account */
  const grid = el.querySelector('#themegrid');
  function markTheme() {
    grid.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme.current()));
  }
  grid.addEventListener('click', (ev) => {
    const b = ev.target.closest('.sw');
    if (!b) return;
    theme.save(b.dataset.theme, ctx);
    markTheme();
  });
  markTheme();

  /* Clearing the device copy is safe: it deletes the local database and the
     cached shell, never anything on the server. The session stays, so the next
     sync rebuilds the list from the server. */
  el.querySelector('[data-act=cache]').addEventListener('click', async () => {
    const val = el.querySelector('#cacheval');
    val.textContent = 'clearing';
    try {
      await ctx.store.clear();
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      await ctx.sync.once();
      ctx.bus.emit('sync');
      val.textContent = 'cleared';
      toast('the copy on this device was cleared');
    } catch (e) {
      val.textContent = 'could not clear';
    }
  });

  try {
    el.querySelector('#host').textContent = new URL(ctx.api.baseUrl || 'https://hush').hostname.split('.')[0];
  } catch (e) {}

  return { el };
}
