/* Settings. Every row here does something real; there are no decorative
   switches. Anything that needs a feature we have not built is not listed. */
import { h, icon, esc, toast } from '../ui.js?b=e15eda1488';
import * as theme from '../theme.js?b=e15eda1488';
import * as presence from '../presence.js?b=e15eda1488';
import * as recovery from '../recovery.js?b=e15eda1488';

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

      '<div class="sec"><div class="micro">you</div></div>' +
      '<div class="srow" data-act="status"><span class="i" id="pdot">' + presence.dot('online') + '</span>' +
      '<span class="sl">status</span><span class="sv" id="pval">online</span>' + icon('chev') + '</div>' +

      '<div class="sec"><div class="micro">storage</div></div>' +
      '<div class="srow" data-act="cache"><span class="i">' + icon('bin').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>clear the copy on this device</span><span class="val" id="cacheval"></span>' +
      '<span class="chev">' + icon('chev').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span></div>' +

      '<div class="sec"><div class="micro">privacy</div></div>' +
      '<div class="srow" data-act="lastseen"><span class="i">' + icon('eye').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>show when I was last seen</span><span class="val" id="lsval">on</span></div>' +

      '<div class="sec"><div class="micro">about</div></div>' +
      '<div class="srow"><span class="i">' + icon('plane').replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>' +
      '<span>hush</span><span class="val">' + VERSION + '</span></div>' +
      '</div></section>'
  );

  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());


  /* the status row: what he is right now, saved to the account */
  const pval = el.querySelector('#pval');
  const paintStatus = async () => {
    const s = await presence.mine(ctx);
    if (pval) pval.textContent = presence.label(s).toLowerCase();
    /* the dot has to say the same thing as the word next to it */
    const d = el.querySelector('#pdot');
    if (d) d.innerHTML = presence.dot(s) || '<span class="pdot offline"></span>';
  };
  paintStatus();
  const statusRow = el.querySelector('[data-act=status]');
  if (statusRow) {
    statusRow.addEventListener('click', async () => {
      const s = await presence.mine(ctx);
      presence.sheet(ctx, s, () => paintStatus());
    });
  }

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
  /* the hide switch for last seen: the row reads the presence row, and turning
     it off makes other people's headers show nothing at all */
  const lsRow = el.querySelector('[data-act=lastseen]');
  const lsVal = el.querySelector('#lsval');
  const paintLastSeen = async () => {
    try {
      const rows = await ctx.api.presenceFor([ctx.me.id]);
      const r = rows && rows[0];
      lsVal.textContent = r && r.visible === false ? 'off' : 'on';
    } catch (e) {
      lsVal.textContent = 'on';
    }
  };
  paintLastSeen();
  lsRow.addEventListener('click', async () => {
    const now = lsVal.textContent === 'on';
    lsVal.textContent = now ? 'off' : 'on';
    try {
      await ctx.api.setPresenceVisible(ctx.me.id, !now);
    } catch (e) {
      lsVal.textContent = now ? 'on' : 'off';
      toast('could not change that');
    }
  });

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

  return { el };
}
