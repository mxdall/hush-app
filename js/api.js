/* Hush backend client. Direct REST against the existing Supabase project, so
   there is no vendor library in the bundle and every call is one fetch.

   The backend is the same project the live app uses: same URL, same
   publishable key, same username-to-email mapping. Nothing here creates or
   resets anything.
*/

export const SUPABASE_URL = 'https://qgdicbumwnqahjxunlma.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_NG2WJjrm8GZln2cGJtO0dA_Ik0KyUwx';
export const EMAIL_DOMAIN = 'hush.local';

export function emailFor(username) {
  return String(username || '').trim().toLowerCase() + '@' + EMAIL_DOMAIN;
}

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status || 0;
    this.body = body || null;
  }
  /* A request the server refused for a reason retrying will not fix. */
  get permanent() {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429;
  }
}

/* One place decides what a failure was, so no screen has to guess. */
export function kindOf(err) {
  if (!err) return 'refused';
  if (err.status === 401) return 'session';
  if (err.status === 0) return 'offline';
  return 'refused';
}

export const KIND_WORDS = {
  session: 'your session ended. sign in again.',
  offline: 'no connection. try again when the signal is back.',
};

const defaultFetch = (...args) => fetch(...args);

/* A stand-in backend for tests: `?api=http://127.0.0.1:8099` points the same
   code at a local server. Without it the app talks to the real project. */
export function apiBase() {
  return baseUrl();
}

function baseUrl() {
  if (typeof window === 'undefined') return SUPABASE_URL;
  const q = new URLSearchParams(window.location.search).get('api');
  return q || window.__HUSH_API_URL || SUPABASE_URL;
}

export function createApi({ url = baseUrl(), key = SUPABASE_KEY, fetchImpl = defaultFetch, session = null } = {}) {
  let auth = session; // { access_token, refresh_token, expires_at, user }
  /* the app hangs its "session ended" screen off this, so a refused token
     ends the session from any screen instead of each one guessing */
  let expiredHook = null;
  function sessionExpired() {
    auth = null;
    try { if (expiredHook) expiredHook(); } catch (e) {}
    throw new ApiError('session expired', 401, null);
  }

  async function request(path, { method = 'GET', body, headers = {}, auth: needsAuth = true, retry = true } = {}) {
    /* no session is not a permission problem: say what it is, so the app can
       send the person to sign in instead of showing a database error */
    if (needsAuth && !auth) sessionExpired();
    const h = { apikey: key, ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (needsAuth && auth && auth.access_token) h.Authorization = 'Bearer ' + auth.access_token;

    let res;
    try {
      res = await fetchImpl(url + path, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError('no connection', 0, null);
    }

    if (res.status === 401 && needsAuth && auth && auth.refresh_token && retry) {
      /* one refresh and one retry. If the refresh itself fails the session is
         gone: say so, rather than letting every later call fail quietly. */
      try {
        await refresh();
      } catch (e) {
        sessionExpired();
      }
      return request(path, { method, body, headers, auth: needsAuth, retry: false });
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (e) {
      data = text;
    }
    if (!res.ok) {
      const msg = (data && (data.message || data.msg || data.error_description || data.error)) || 'request failed';
      throw new ApiError(msg, res.status, data);
    }
    return data;
  }

  const api = {
    get session() {
      return auth;
    },
    setSession(s) {
      auth = s;
      return auth;
    },
    onExpired(fn) {
      expiredHook = fn;
      return api;
    },

    /* ---- auth ---------------------------------------------------------- */
    async signIn(username, password) {
      const data = await request('/auth/v1/token?grant_type=password', {
        method: 'POST',
        body: { email: emailFor(username), password },
        auth: false,
      });
      auth = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Date.now() + (data.expires_in || 3600) * 1000,
        user: data.user,
      };
      return auth;
    },

    async signUp(username, password) {
      const data = await request('/auth/v1/signup', {
        method: 'POST',
        body: { email: emailFor(username), password },
        auth: false,
      });
      if (data && data.access_token) {
        auth = {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_at: Date.now() + (data.expires_in || 3600) * 1000,
          user: data.user,
        };
        /* the database makes a profile row on signup with a generated handle,
           so the name they chose has to be written onto it: without this a new
           account is called user<8 hex characters> everywhere */
        try {
          await api.update('profiles', 'id=eq.' + encodeURIComponent(data.user.id), {
            username: String(username).trim().toLowerCase(),
            display_name: String(username).trim().toLowerCase(),
          });
        } catch (e) {
          /* offline: the handle stays generated until the next sign-in */
        }
      }
      return data;
    },

    /* the account's own password, changed by the signed-in person */
    async changePassword(password) {
      return request('/auth/v1/user', { method: 'PUT', body: { password } });
    },

    async refresh() {
      if (!auth || !auth.refresh_token) throw new ApiError('session expired', 401, null);
      const data = await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: auth.refresh_token },
        auth: false,
      });
      auth = {
        ...auth,
        access_token: data.access_token,
        refresh_token: data.refresh_token || auth.refresh_token,
        expires_at: Date.now() + (data.expires_in || 3600) * 1000,
        user: data.user || auth.user,
      };
      return auth;
    },

    async signOut() {
      const had = auth;
      auth = null;
      if (had && had.access_token) {
        try {
          await request('/auth/v1/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + had.access_token }, auth: false });
        } catch (e) {
          /* signing out locally is enough if the network is gone */
        }
      }
      return true;
    },

    /* ---- tables -------------------------------------------------------- */
    select(table, query) {
      return request('/rest/v1/' + table + '?' + query);
    },
    insert(table, row, { returning = true } = {}) {
      return request('/rest/v1/' + table, {
        method: 'POST',
        body: row,
        headers: { Prefer: returning ? 'return=representation' : 'return=minimal' },
      });
    },
    /* a delete reports the rows it actually removed, so a write the database
       refuses cannot be mistaken for a write that happened */
    remove(table, query) {
      return request('/rest/v1/' + table + '?' + query, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
    },
    update(table, query, patch) {
      return request('/rest/v1/' + table + '?' + query, {
        method: 'PATCH',
        body: patch,
        headers: { Prefer: 'return=representation' },
      });
    },

    /* ---- messages ------------------------------------------------------ */
    async messagesFor(userId, { limit = 200 } = {}) {
      const q =
        'select=*&or=(sender.eq.' + encodeURIComponent(userId) +
        ',recipient.eq.' + encodeURIComponent(userId) + ')&order=created_at.desc&limit=' + limit;
      return api.select('messages', q);
    },

    async threadWith(userId, peerId, { before = null, limit = 30 } = {}) {
      const pair =
        'or=(and(sender.eq.' + encodeURIComponent(userId) + ',recipient.eq.' + encodeURIComponent(peerId) +
        '),and(sender.eq.' + encodeURIComponent(peerId) + ',recipient.eq.' + encodeURIComponent(userId) + '))';
      const q = 'select=*&' + pair + (before ? '&created_at=lt.' + encodeURIComponent(before) : '') +
        '&order=created_at.desc&limit=' + limit;
      const rows = await api.select('messages', q);
      return (rows || []).reverse();
    },

    /* The reset runs on the project's reset-password function: it checks the
       recovery code and sets the new password server side. */
    resetPassword(username, code, password) {
      return request('/functions/v1/reset-password', {
        method: 'POST',
        body: { username: String(username).trim().toLowerCase(), code: String(code).trim().toUpperCase(), new_password: password },
        auth: false,
      });
    },

    sendMessage(row) {
      return api.insert('messages', row).then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },

    /* Upload to the "media" bucket, the one the live app already writes to.
       The path is ours: kind/user/time.ext, so nothing overwrites anything. */
    async upload(blob, path) {
      const h = {
        apikey: key,
        Authorization: 'Bearer ' + (auth && auth.access_token ? auth.access_token : ''),
        'Content-Type': blob.type || 'application/octet-stream',
        'x-upsert': 'false',
      };
      const res = await fetchImpl(url + '/storage/v1/object/media/' + path, {
        method: 'POST',
        headers: h,
        body: blob,
      });
      if (!res.ok) {
        let msg = 'upload failed';
        try {
          const j = await res.json();
          msg = j.message || j.error || msg;
        } catch (e) {}
        throw new ApiError(msg, res.status, null);
      }
      return url + '/storage/v1/object/public/media/' + path;
    },

    profile(id) {
      return api.select('profiles', 'select=*&id=eq.' + encodeURIComponent(id) + '&limit=1');
    },

    /* one call to a database function; used where a rule has to run on the
       server rather than in the client */
    rpc(name, body) {
      return request('/rest/v1/rpc/' + encodeURIComponent(name), { method: 'POST', body: body || {} });
    },

    updateProfile(id, patch) {
      return api.update('profiles', 'id=eq.' + encodeURIComponent(id), patch);
    },

    /* typing: one row per pair, overwritten as you type */
    typingWith(me, peer) {
      return api.select(
        'typing',
        'select=user_id,updated_at&user_id=eq.' + encodeURIComponent(peer) + '&peer_id=eq.' + encodeURIComponent(me) + '&limit=1'
      );
    },
    async setTyping(me, peer) {
      const q = 'user_id=eq.' + encodeURIComponent(me) + '&peer_id=eq.' + encodeURIComponent(peer);
      const rows = await api.select('typing', 'select=user_id&' + q + '&limit=1');
      const row = { user_id: me, peer_id: peer, updated_at: new Date().toISOString() };
      if (rows && rows.length) return api.update('typing', q, { updated_at: row.updated_at });
      return api.insert('typing', row);
    },

    /* blocking: the row that stops their messages reaching you */
    blocks(me) {
      return api.select('blocks', 'select=blocked&blocker=eq.' + encodeURIComponent(me));
    },
    block(me, peer) {
      return api.insert('blocks', { blocker: me, blocked: peer });
    },
    unblock(me, peer) {
      return api.remove('blocks', 'blocker=eq.' + encodeURIComponent(me) + '&blocked=eq.' + encodeURIComponent(peer));
    },

    /* friendships: request, accept, decline, remove */
    addFriend(me, peer) {
      return api.insert('friendships', { requester: me, addressee: peer, status: 'pending' });
    },
    answerFriend(id, accepted) {
      return api.update('friendships', 'id=eq.' + encodeURIComponent(id), {
        status: accepted ? 'accepted' : 'declined',
        responded_at: new Date().toISOString(),
      });
    },
    dropFriendship(id) {
      return api.remove('friendships', 'id=eq.' + encodeURIComponent(id));
    },

    /* what you call someone, stored on your account, not theirs */
    nicknames(owner) {
      return api.select('nicknames', 'select=peer,nickname&owner=eq.' + encodeURIComponent(owner));
    },

    async setNickname(owner, peer, nickname) {
      const q = 'owner=eq.' + encodeURIComponent(owner) + '&peer=eq.' + encodeURIComponent(peer);
      if (!nickname) return api.remove('nicknames', q);
      const rows = await api.select('nicknames', 'select=peer&' + q + '&limit=1');
      if (rows && rows.length) return api.update('nicknames', q, { nickname });
      return api.insert('nicknames', { owner, peer, nickname });
    },

    /* one wallpaper per conversation, stored on the account */
    chatTheme(owner, peer) {
      return api.select(
        'chat_themes',
        'select=theme&owner=eq.' + encodeURIComponent(owner) + '&peer=eq.' + encodeURIComponent(peer) + '&limit=1'
      );
    },

    async setChatTheme(owner, peer, theme) {
      const q = 'owner=eq.' + encodeURIComponent(owner) + '&peer=eq.' + encodeURIComponent(peer);
      const rows = await api.chatTheme(owner, peer);
      if (rows && rows.length) return api.update('chat_themes', q, { theme });
      return api.insert('chat_themes', { owner, peer, theme });
    },

    videos(limit = 40) {
      return api.select(
        'videos',
        'select=id,owner,video_url,poster_url,caption,created_at,audience,pinned,featured&order=created_at.desc&limit=' + limit
      );
    },

    /* Stories that have not expired yet. With an owner, that person's own
       stories; without, everyone's, newest first. */
    stories(owner) {
      const now = encodeURIComponent(new Date().toISOString());
      const mine = owner ? '&owner=eq.' + encodeURIComponent(owner) : '';
      return api.select(
        'stories',
        'select=id,owner,kind,media_url,caption,audience,created_at,expires_at' +
          '&expires_at=gt.' + now + mine + '&order=created_at.desc&limit=60'
      );
    },

    /* posting a story: one row, live for a day, the same shape the old app
       wrote */
    addStory(owner, url) {
      return api.insert('stories', {
        owner,
        kind: 'image',
        media_url: url,
        caption: '',
        audience: 'friends',
      }).then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },

    /* which stories this account has already seen, from the server, so a story
       watched on one device is not new on the next */
    storyViews(viewer) {
      return api.select('story_views', 'select=story_id&viewer=eq.' + encodeURIComponent(viewer));
    },
    markStorySeen(storyId, viewer) {
      return api.insert('story_views', { story_id: storyId, viewer });
    },

    /* Accepted friendships either way round. */
    friendships(id) {
      return api.select(
        'friendships',
        'select=requester,addressee,status&or=(requester.eq.' + encodeURIComponent(id) +
          ',addressee.eq.' + encodeURIComponent(id) + ')&status=eq.accepted'
      );
    },

    /* How many friends, straight from the friendships table. Counted, never
       guessed: if the read fails the profile simply does not show it. */
    async friendCount(id) {
      const rows = await api.select(
        'friendships',
        'select=requester,addressee,status&or=(requester.eq.' + encodeURIComponent(id) +
          ',addressee.eq.' + encodeURIComponent(id) + ')&status=eq.accepted'
      );
      return Array.isArray(rows) ? rows.length : undefined;
    },

    /* Mark what the other person sent as seen, so their ticks and our unread
       count agree. */
    /* presence: when someone was last around, and whether they let anyone see
       it. One row per account in the presence table, which the old client and
       this one share. */
    presenceFor(ids) {
      const list = (ids || []).filter(Boolean);
      if (!list.length) return Promise.resolve([]);
      return api.select('presence', 'select=user_id,last_seen,visible&user_id=in.(' + list.join(',') + ')');
    },
    async touchPresence(me) {
      const now = new Date().toISOString();
      const rows = await api.update('presence', 'user_id=eq.' + encodeURIComponent(me), { last_seen: now });
      if (!rows || !rows.length) {
        try {
          await api.insert('presence', { user_id: me, last_seen: now, visible: true });
        } catch (e) {}
      }
      return now;
    },
    async setPresenceVisible(me, on) {
      const rows = await api.update('presence', 'user_id=eq.' + encodeURIComponent(me), { visible: !!on });
      if (!rows || !rows.length) {
        await api.insert('presence', { user_id: me, visible: !!on, last_seen: new Date().toISOString() });
      }
      return !!on;
    },
    markSeen(me, peer) {
      return api.update(
        'messages',
        'recipient=eq.' + encodeURIComponent(me) + '&sender=eq.' + encodeURIComponent(peer) + '&seen_at=is.null',
        { seen_at: new Date().toISOString() }
      );
    },

    /* ---- groups --------------------------------------------------------- */
    /* The groups this person is in, and the rows behind them. Groups are
       additive: a failure here must never take the direct messages with it. */
    myGroups(me) {
      return api.select('group_members', 'select=group_id&user_id=eq.' + encodeURIComponent(me));
    },
    groupsByIds(ids) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const list = ids.map(encodeURIComponent).join(',');
      return api.select('groups', 'select=*&id=in.(' + list + ')&archived=eq.false');
    },
    groupMembers(ids) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const list = ids.map(encodeURIComponent).join(',');
      return api.select('group_members', 'select=group_id,user_id,joined_at&group_id=in.(' + list + ')');
    },
    groupChannels(ids) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const list = ids.map(encodeURIComponent).join(',');
      return api.select('group_channels', 'select=id,group_id,name,kind,position&group_id=in.(' + list + ')&order=position.asc');
    },
    groupMessages(ids, { limit = 200 } = {}) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const list = ids.map(encodeURIComponent).join(',');
      return api.select(
        'group_messages',
        'select=*&group_id=in.(' + list + ')&order=created_at.desc&limit=' + limit
      );
    },
    sendGroupMessage(row) {
      return api.insert('group_messages', row).then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },
    createGroup({ name, emoji, createdBy }) {
      return api.insert('groups', { name, emoji: emoji || '\ud83d\udc65', created_by: createdBy })
        .then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },
    addGroupMember(groupId, userId) {
      return api.insert('group_members', { group_id: groupId, user_id: userId }, { returning: false });
    },
    leaveGroup(groupId, userId) {
      return api.remove(
        'group_members',
        'group_id=eq.' + encodeURIComponent(groupId) + '&user_id=eq.' + encodeURIComponent(userId)
      );
    },
    updateGroup(groupId, patch) {
      return api.update('groups', 'id=eq.' + encodeURIComponent(groupId), patch);
    },
    addGroupChannel(groupId, { name = 'general', kind = 'text', position = 0, createdBy = null } = {}) {
      return api.insert('group_channels', {
        group_id: groupId, name, kind, position, created_by: createdBy,
      }).then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },

    /* group channels through the database's own functions, the way the old
       client read them: the plain table does not carry who may see what, and
       these do. channel_pins returns the pinned messages of one channel. */
    groupChannelsFor(groupId) {
      return api.rpc('group_channels_for', { p_group: groupId });
    },
    channelCreate(groupId, name) {
      return api.rpc('channel_create', { p_group: groupId, p_name: name, p_kind: 'text' });
    },
    channelRename(id, name) {
      return api.rpc('channel_rename', { p_channel: id, p_name: name });
    },
    channelDelete(id) {
      return api.rpc('channel_delete', { p_channel: id });
    },
    channelPins(id) {
      return api.rpc('channel_pins', { p_channel: id });
    },
    /* days in a row where both people wrote, read from the chat_streaks view
       so every client shows the same number instead of counting messages */
    streaks() {
      return api.select('chat_streaks', 'select=user_a,user_b,count,counted_today');
    },

    /* stickers a person made from their own photos: one row per sticker */
    stickers(owner) {
      return api.select('stickers', 'select=id,url&owner=eq.' + encodeURIComponent(owner) + '&order=id.desc');
    },
    addSticker(owner, url) {
      return api.insert('stickers', { owner, url }).then((rows) => (Array.isArray(rows) ? rows[0] : rows));
    },

    /* who may use a channel. No rows for a channel means everyone in the group
       gets in; once it names roles, only those roles do. */
    rolesCatalog() {
      return api.rpc('roles_catalog', {});
    },
    channelPerms(id) {
      return api.rpc('channel_perms', { p_channel: id });
    },
    channelPermSet(id, role) {
      return api.rpc('channel_perm_set', { p_channel: id, p_role: role, p_can_read: true, p_can_post: true });
    },
    channelPermClear(id, role) {
      return api.rpc('channel_perm_clear', { p_channel: id, p_role: role });
    },

    pinMessage(id, on) {
      return api.rpc('message_pin', { p_message: id, p_pinned: !!on });
    },

    /* reactions: the database holds one per person per message, so a new one
       replaces the old rather than stacking */
    reactionsFor(ids) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const q = 'select=message_id,user_id,emoji&message_id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
      return api.select('message_reactions', q);
    },
    async react(messageId, emoji, me) {
      await api.remove('message_reactions', 'message_id=eq.' + encodeURIComponent(messageId) + '&user_id=eq.' + encodeURIComponent(me));
      return api.insert('message_reactions', { message_id: messageId, user_id: me, emoji });
    },
    unreact(messageId, me) {
      return api.remove('message_reactions', 'message_id=eq.' + encodeURIComponent(messageId) + '&user_id=eq.' + encodeURIComponent(me));
    },
    marksFor(ids, me) {
      if (!ids || !ids.length) return Promise.resolve([]);
      const q = 'select=message_id,kind&user_id=eq.' + encodeURIComponent(me) +
        '&message_id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
      return api.select('message_marks', q);
    },
    async setMark(messageId, me, kind, on) {
      const filter = 'message_id=eq.' + encodeURIComponent(messageId) + '&user_id=eq.' + encodeURIComponent(me) + '&kind=eq.' + encodeURIComponent(kind);
      await api.remove('message_marks', filter);
      if (on) return api.insert('message_marks', { message_id: messageId, user_id: me, kind });
      return null;
    },
    /* chat preferences: muted_until and archived_at, one row per chat. The
       same table, columns and conflict key the old client used. */
    prefs(me) {
      return api.select('chat_prefs', 'select=*&user_id=eq.' + encodeURIComponent(me));
    },
    async setPref(me, peer, patch) {
      const q = 'user_id=eq.' + encodeURIComponent(me) + '&peer=eq.' + encodeURIComponent(peer);
      const rows = await api.update('chat_prefs', q, patch);
      if (rows && rows.length) return rows[0];
      const made = await api.insert('chat_prefs', Object.assign({ user_id: me, peer }, patch));
      return made && made[0];
    },
    editMessage(id, body) {
      return api.update('messages', 'id=eq.' + encodeURIComponent(id), { body, edited_at: new Date().toISOString() });
    },
    deleteMessage(id) {
      return api.update('messages', 'id=eq.' + encodeURIComponent(id), { deleted_at: new Date().toISOString() });
    },
    forwardMessage(me, to, src, body) {
      return api.insert('messages', {
        sender: me,
        recipient: to,
        body: body === undefined ? src.body : body,
        attachment_url: src.attachment_url || null,
        attachment_type: src.attachment_type || null,
        attachment_meta: src.attachment_meta || null,
        forwarded_from: src.sender,
        created_at: new Date().toISOString(),
      });
    },

    async profiles(ids) {
      if (!ids.length) return [];
      const q = 'select=*&id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
      return api.select('profiles', q);
    },
  };

  return api;
}
