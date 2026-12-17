/* Groups: making one, and the sheet behind a group's name.
   The thread itself is the same screen as a direct chat, because a group is a
   conversation with more people in it, not a different thing. */
import { h, icon, esc, toast, avatar, initial, toneFor } from '../ui.js?b=5e08de4e4f';
import * as owner from '../owner.js?b=5e08de4e4f';

/* The group's face: its emoji on the same disc the app uses for people, so a
   group sits in the chat list without a new kind of object. */
export function groupAvatar(group, { big = false, cls = '' } = {}) {
  const klass = (big ? 'avbig' : 'av') + ' grpav' + (cls ? ' ' + cls : '');
  const emoji = (group && group.emoji) || '';
  /* his groups carry the default people emoji, which says nothing about which
     group it is. A name letter on the same disc the people use reads at a
     glance; a custom emoji, if he ever set one, still wins. */
  const custom = emoji && emoji !== '👥';
  const letter = initial((group && group.name) || '?').toUpperCase();
  const tone = toneFor((group && group.id) || (group && group.name) || '');
  return (
    '<div class="' + klass + ' tone" style="--tone:' + tone.bg + ';--tone-ink:' + tone.ink + '">' +
    (custom ? esc(emoji) : esc(letter)) + '</div>'
  );
}

const subLine = (p, ctx) => {
  const named = (ctx && ctx.nickFor && ctx.nickFor(p && p.id)) || (p && p.display_name);
  if (named) return '';
  return '<div class="ms">@' + esc((p && p.username) || '') + '</div>';
};


function nameOf(row, ctx) {
  const nick = ctx.nickFor ? ctx.nickFor(row.id) : '';
  return nick || row.display_name || row.username || row.id;
}

/* A name is a name. The handle under it was printing generated ids like
   @user11f04baf at strangers, which reads as a leak. The handle shows only
   where it is the way to find someone, and only when there is no name to show. */

/* Friends, once, as rows: the picker and the member list both read this. */
async function friendsOf(ctx) {
  const links = (await ctx.api.friendships(ctx.me.id)) || [];
  const ids = links.map((l) => (l.requester === ctx.me.id ? l.addressee : l.requester));
  if (!ids.length) return [];
  const rows = (await ctx.api.profiles(ids)) || [];
  rows.sort((a, b) => nameOf(a, ctx).localeCompare(nameOf(b, ctx)));
  return rows;
}

export function newgroup(ctx) {
  const el = h(
    '<section class="screen"><header class="chat"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      '<span class="who"><span class="nm">new group</span></span>' +
      '<span class="acts"><button class="ghost" id="mk" disabled>create</button></span></header>' +
      '<div class="pbody"><div class="gname"><input id="gname" placeholder="group name" maxlength="48" autocomplete="off"></div>' +
      '<div class="glabel">add people</div>' +
      '<div class="list" id="people"><div class="empty">loading friends</div></div></div></section>'
  );
  const picked = new Set();
  const mk = el.querySelector('#mk');
  const nameIn = el.querySelector('#gname');
  const people = el.querySelector('#people');

  function refresh() {
    const ok = nameIn.value.trim().length > 0 && picked.size > 0;
    mk.disabled = !ok;
    mk.classList.toggle('on', ok);
  }
  nameIn.addEventListener('input', refresh);

  (async () => {
    let rows = [];
    try {
      rows = await friendsOf(ctx);
    } catch (e) {
      people.innerHTML = '<div class="empty">could not load your friends. try again when the connection is back.</div>';
      return;
    }
    if (!rows.length) {
      people.innerHTML = '<div class="empty">no friends yet. add someone from friends first.</div>';
      return;
    }
    people.innerHTML = rows
      .map(
        (p) =>
          '<div class="row sel" data-id="' + esc(p.id) + '">' + avatar(p) +
          '<div class="mid"><div class="nm">' + esc(nameOf(p, ctx)) + '</div>' +
          subLine(p, ctx) + '</div>' +
          '<span class="chk">' + icon('check') + '</span></div>'
      )
      .join('');
    people.querySelectorAll('.sel').forEach((row) => {
      row.addEventListener('click', () => {
        const id = row.dataset.id;
        if (picked.has(id)) picked.delete(id);
        else picked.add(id);
        row.classList.toggle('on', picked.has(id));
        refresh();
      });
    });
  })();

  mk.addEventListener('click', async () => {
    const name = nameIn.value.trim();
    if (!name || !picked.size) return;
    mk.disabled = true;
    mk.textContent = 'making';
    try {
      const group = await ctx.api.createGroup({ name, createdBy: ctx.me.id });
      if (!group || !group.id) throw new Error('no group came back');
      await ctx.api.addGroupMember(group.id, ctx.me.id);
      for (const id of picked) await ctx.api.addGroupMember(group.id, id);
      /* the old app reads groups through a channel, so a new group gets the
         same "general" channel it would have made itself. Without it the
         messages would be invisible in the old build during the handover. */
      let channel = null;
      try {
        channel = await ctx.api.addGroupChannel(group.id, { createdBy: ctx.me.id });
      } catch (e) {
        /* a group without a channel still works here; the old app just shows
           nothing for it */
      }
      const meta = (await ctx.store.getMeta('groups', [])) || [];
      await ctx.store.setMeta('groups', meta.concat([group]));
      const chans = (await ctx.store.getMeta('groupChannels', [])) || [];
      if (channel && channel.id) await ctx.store.setMeta('groupChannels', chans.concat([channel]));
      const mem = (await ctx.store.getMeta('groupMembers', [])) || [];
      await ctx.store.setMeta(
        'groupMembers',
        mem.concat([{ group_id: group.id, user_id: ctx.me.id }].concat([...picked].map((id) => ({ group_id: group.id, user_id: id }))))
      );
      ctx.router.replace('thread', { group: group.id });
      toast('group made');
    } catch (e) {
      mk.disabled = false;
      mk.textContent = 'create';
      toast(e && e.message ? e.message : 'could not make the group');
    }
  });

  return { el, onEnter() { nameIn.focus(); } };
}

export function groupinfo(ctx, params) {
  const groupId = params.group;
  const el = h(
    '<section class="screen"><header class="chat"><span class="icon" data-back="1">' + icon('back') + '</span>' +
      '<span class="who"><span class="nm">group info</span></span></header>' +
      '<div class="pbody" id="body"><div class="empty">loading</div></div></section>'
  );
  const body = el.querySelector('#body');
  /* a pushed screen carries a back chevron and it has to work: this one was
     drawn and never wired */
  el.querySelector('[data-back]').addEventListener('click', () => ctx.back());

  async function read() {
    const groups = (await ctx.store.getMeta('groups', [])) || [];
    const members = (await ctx.store.getMeta('groupMembers', [])) || [];
    const group = groups.find((g) => g.id === groupId) || { id: groupId, name: 'group', emoji: '👥' };
    const ids = members.filter((m) => m.group_id === groupId).map((m) => m.user_id);
    await owner.load(ctx, ids);
    let people = [];
    if (ids.length) {
      try {
        people = (await ctx.api.profiles(ids)) || [];
      } catch (e) {
        people = ids.map((id) => ({ id, username: id }));
      }
    }
    people.sort((a, b) => nameOf(a, ctx).localeCompare(nameOf(b, ctx)));
    return { group, people, ids };
  }

  async function render() {
    const { group, people, ids } = await read();
    const mine = group.created_by === ctx.me.id;
    body.innerHTML =
      '<div class="ginfo"><div class="gface">' + groupAvatar(group, { big: true }) + '</div>' +
      '<div class="gnamebox"><input class="gnameedit" id="rename" value="' + esc(group.name) + '" maxlength="48"' +
      (mine ? '' : ' readonly') + '></div>' +
      '<div class="gsub">' + people.length + ' member' + (people.length === 1 ? '' : 's') + '</div></div>' +
      '<div class="glabel">members</div>' +
      '<div class="list">' +
      people
        .map(
          (p) =>
            '<div class="row">' + avatar(p) +
            '<div class="mid"><div class="nm">' + esc(nameOf(p, ctx)) + owner.badge(p.id) + '</div>' +
            subLine(p, ctx) + '</div>' +
            (mine && p.id !== ctx.me.id ? '<button class="mini rm" data-rm="' + esc(p.id) + '">remove</button>' : '') +
            '</div>'
        )
        .join('') +
      '</div>' +
      '<div class="list gacts">' +
      '<div class="row act" id="addmem"><div class="mid"><div class="nm">add member</div></div><span class="chev">' + icon('chev') + '</span></div>' +
      '<div class="row note"><div class="mid"><div class="nm">group calls</div>' +
      '<div class="ms">call everyone from the group header. up to four people, one connection each.</div></div></div>' +
      '<div class="row act" id="leave"><div class="mid"><div class="nm bad">leave group</div></div></div>' +
      '</div>' +
      '<div class="list gacts" id="pickbox"></div>';

    const rename = body.querySelector('#rename');
    if (mine && rename) {
      rename.addEventListener('change', async () => {
        const name = rename.value.trim();
        if (!name || name === group.name) return;
        try {
          await ctx.api.updateGroup(groupId, { name });
          const groups = (await ctx.store.getMeta('groups', [])) || [];
          await ctx.store.setMeta('groups', groups.map((g) => (g.id === groupId ? { ...g, name } : g)));
          toast('name changed');
          render();
        } catch (e) {
          toast('could not change the name');
          rename.value = group.name;
        }
      });
    }

    body.querySelectorAll('[data-rm]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = b.dataset.rm;
        b.disabled = true;
        try {
          await ctx.api.leaveGroup(groupId, id);
          const members = (await ctx.store.getMeta('groupMembers', [])) || [];
          await ctx.store.setMeta(
            'groupMembers',
            members.filter((m) => !(m.group_id === groupId && m.user_id === id))
          );
          toast('removed');
          render();
        } catch (e) {
          b.disabled = false;
          toast('could not remove them');
        }
      });
    });

    const addBtn = body.querySelector('#addmem');
    if (addBtn) {
      addBtn.addEventListener('click', async () => {
        const box = body.querySelector('#pickbox');
        if (box.dataset.open === '1') {
          box.innerHTML = '';
          box.dataset.open = '0';
          return;
        }
        box.dataset.open = '1';
        box.innerHTML = '<div class="empty">loading friends</div>';
        let rows = [];
        try {
          rows = await friendsOf(ctx);
        } catch (e) {
          box.innerHTML = '<div class="empty">could not load your friends</div>';
          return;
        }
        const have = new Set(ids);
        const free = rows.filter((p) => !have.has(p.id));
        if (!free.length) {
          box.innerHTML = '<div class="empty">every friend is already in this group</div>';
          return;
        }
        box.innerHTML = free
          .map(
            (p) =>
              '<div class="row sel" data-add="' + esc(p.id) + '">' + avatar(p) +
              '<div class="mid"><div class="nm">' + esc(nameOf(p, ctx)) + '</div>' +
              '<div class="ms">@' + esc(p.username || '') + '</div></div>' +
              '<span class="chk">' + icon('check') + '</span></div>'
          )
          .join('');
        box.querySelectorAll('[data-add]').forEach((row) => {
          row.addEventListener('click', async () => {
            const id = row.dataset.add;
            row.classList.add('on');
            try {
              await ctx.api.addGroupMember(groupId, id);
              const members = (await ctx.store.getMeta('groupMembers', [])) || [];
              await ctx.store.setMeta('groupMembers', members.concat([{ group_id: groupId, user_id: id }]));
              toast('added');
              render();
            } catch (e) {
              row.classList.remove('on');
              toast('could not add them');
            }
          });
        });
      });
    }

    body.querySelector('#leave').addEventListener('click', async () => {
      try {
        const gone = await ctx.api.leaveGroup(groupId, ctx.me.id);
        /* the database is the only thing that decides this: if it removed no
           row, say so and leave the group in place instead of pretending */
        if (Array.isArray(gone) && gone.length === 0) {
          toast('could not leave: the server did not remove you');
          return;
        }
        const members = (await ctx.store.getMeta('groupMembers', [])) || [];
        await ctx.store.setMeta(
          'groupMembers',
          members.filter((m) => !(m.group_id === groupId && m.user_id === ctx.me.id))
        );
        const groups = (await ctx.store.getMeta('groups', [])) || [];
        await ctx.store.setMeta('groups', groups.filter((g) => g.id !== groupId));
        toast('you left the group');
        ctx.router.replace('chats');
      } catch (e) {
        toast('could not leave right now');
      }
    });
  }

  render();
  return { el };
}
