/* Hush offline store.
   One small interface over key/value rows, so the browser runs it on IndexedDB
   and the tests run it in memory. Nothing here talks to the network.

   Records
     msg   { client_id, id, peer, sender, recipient, body, attachment_url,
             attachment_type, attachment_meta, reply_to, created_at, status, error }
           client_id is made on the device and never changes.
           id is the server row id, filled in when the send lands.
           status is pending | sent | failed.
     out   { client_id, created_at }  the send queue, oldest first
     meta  { k, v }                   cursors and settings
*/

const MSG = 'msg';
const OUT = 'out';
const META = 'meta';

function nowIso() {
  return new Date().toISOString();
}

function newClientId() {
  const rnd = Math.random().toString(36).slice(2, 10);
  return 'c-' + Date.now().toString(36) + '-' + rnd;
}

export function createStore(adapter) {
  const store = {
    adapter,

    /* ---- meta ---------------------------------------------------------- */
    async getMeta(k, fallback = null) {
      const row = await adapter.get(META, k);
      return row ? row.v : fallback;
    },
    async setMeta(k, v) {
      await adapter.put(META, { k, v });
      return v;
    },

    /* ---- writing a message --------------------------------------------- */
    /* Put a local or server message in place. A server row that carries a
       client_id replaces the optimistic row instead of doubling it. */
    async putMessage(m) {
      const rec = { status: 'sent', ...m };
      if (!rec.created_at) rec.created_at = nowIso();

      // is this row already here, as a server row or as our own optimistic one?
      let existing = rec.id ? await adapter.get(MSG, 'id:' + rec.id) : null;
      if (!existing && rec.client_id) existing = await adapter.getBy(MSG, 'client_id', rec.client_id);

      if (existing) {
        const merged = { ...existing, ...rec };
        if (existing.created_at) merged.created_at = existing.created_at;
        await adapter.del(MSG, existing.key);
        merged.key = rec.id ? 'id:' + rec.id : existing.key;
        await adapter.put(MSG, merged);
        return merged;
      }

      rec.key = rec.id ? 'id:' + rec.id : 'c:' + rec.client_id;
      await adapter.put(MSG, rec);
      return rec;
    },

    /* Queue a message the user just sent, before the network has it. */
    async queueMessage(m) {
      const rec = {
        ...m,
        client_id: m.client_id || newClientId(),
        created_at: m.created_at || nowIso(),
        status: 'pending',
      };
      rec.key = 'c:' + rec.client_id;
      await adapter.put(MSG, rec);
      await adapter.put(OUT, { client_id: rec.client_id, created_at: rec.created_at });
      return rec;
    },

    async nextOutbox(limit = 20) {
      const rows = await adapter.list(OUT, { order: 'created_at' });
      const out = [];
      for (const row of rows.slice(0, limit)) {
        const m = await adapter.getBy(MSG, 'client_id', row.client_id);
        if (m) out.push(m);
      }
      return out;
    },

    async outboxSize() {
      return (await adapter.list(OUT, { order: 'created_at' })).length;
    },

    /* The send landed: swap the optimistic row for the server one. */
    async markSent(clientId, serverRow) {
      const local = await adapter.getBy(MSG, 'client_id', clientId);
      await adapter.del(OUT, clientId);
      if (!local) return null;
      const merged = {
        ...local,
        ...serverRow,
        client_id: clientId,
        status: 'sent',
        error: null,
      };
      await adapter.del(MSG, local.key);
      merged.key = serverRow && serverRow.id ? 'id:' + serverRow.id : local.key;
      await adapter.put(MSG, merged);
      return merged;
    },

    async markFailed(clientId, error) {
      const local = await adapter.getBy(MSG, 'client_id', clientId);
      await adapter.del(OUT, clientId);
      if (!local) return null;
      const rec = { ...local, status: 'failed', error: error || 'did not send' };
      await adapter.put(MSG, rec);
      return rec;
    },

    /* Throw away a message that never reached the server: there is no row to
       delete there, only this copy on the phone. */
    async discard(clientId) {
      const local = await adapter.getBy(MSG, 'client_id', clientId);
      await adapter.del(OUT, clientId);
      if (local) await adapter.del(MSG, local.key);
      return !!local;
    },

    /* Put a failed message back at the end of the queue. */
    async retry(clientId) {
      const local = await adapter.getBy(MSG, 'client_id', clientId);
      if (!local) return null;
      const rec = { ...local, status: 'pending', error: null };
      await adapter.put(MSG, rec);
      await adapter.put(OUT, { client_id: clientId, created_at: local.created_at });
      return rec;
    },

    /* ---- reading ------------------------------------------------------- */
    /* A thread, oldest at the top. before = the created_at of the oldest row
       already on screen, for paging upwards. */
    async thread(peer, me, { before = null, limit = 30 } = {}) {
      const rows = await adapter.list(MSG, { order: 'created_at' });
      const mine = rows.filter(
        (m) =>
          (m.sender === me && m.recipient === peer) ||
          (m.sender === peer && m.recipient === me) ||
          (m.peer === peer)
      );
      const upto = before ? mine.filter((m) => m.created_at < before) : mine;
      const page = upto.slice(-limit);
      return { messages: page, hasMore: upto.length > page.length };
    },

    /* The chat list, newest chat first, from what is on the device. */
    async chats(me) {
      const rows = await adapter.list(MSG, { order: 'created_at' });
      const byPeer = new Map();
      for (const m of rows) {
        /* a group message carries its conversation in peer ("group:<id>"),
           because a group has no single other person to be the peer */
        const isGroup = m.peer && String(m.peer).startsWith('group:');
        const peer = isGroup ? m.peer : m.sender === me ? m.recipient : m.sender;
        if (!peer || peer === me) continue;
        const cur = byPeer.get(peer);
        if (!cur || cur.last.created_at < m.created_at) {
          byPeer.set(peer, { peer, last: m });
        }
      }
      const list = [...byPeer.values()].map((c) => {
        const isGroup = String(c.peer).startsWith('group:');
        return {
          peer: c.peer,
          group: isGroup ? String(c.peer).slice(6) : null,
          last: c.last,
          unread: isGroup
            ? rows.filter((m) => m.peer === c.peer && m.sender !== me && m.seen_at == null).length
            : rows.filter((m) => m.sender === c.peer && m.recipient === me && m.seen_at == null).length,
        };
      });
      list.sort((a, b) => (a.last.created_at < b.last.created_at ? 1 : -1));
      return list;
    },

    /* Everything this group holds, marked seen on the device. */
    async markGroupSeen(groupId, me, at) {
      const key = 'group:' + groupId;
      const rows = await adapter.list(MSG, { order: 'created_at' });
      const when = at || nowIso();
      let n = 0;
      for (const m of rows) {
        if (m.peer === key && m.sender !== me && m.seen_at == null) {
          await adapter.put(MSG, { ...m, seen_at: when });
          n += 1;
        }
      }
      return n;
    },

    /* Merge a batch from the server. Server rows carry client_id when they
       came from this device, so a resync never doubles a message. */
    async mergeServer(rows) {
      let added = 0;
      for (const row of rows) {
        const known =
          (row.id && (await adapter.get(MSG, 'id:' + row.id))) ||
          (row.client_id && (await adapter.getBy(MSG, 'client_id', row.client_id)));
        await store.putMessage(row);
        if (!known) added += 1;
      }
      return added;
    },

    /* Everything this peer sent me is now seen, on the device. */
    async markPeerSeen(peer, me, at) {
      const rows = await adapter.list(MSG, { order: 'created_at' });
      const when = at || nowIso();
      let n = 0;
      for (const m of rows) {
        if (m.sender === peer && m.recipient === me && m.seen_at == null) {
          await adapter.put(MSG, { ...m, seen_at: when });
          n += 1;
        }
      }
      return n;
    },

    async clear() {
      await adapter.clear();
    },
  };
  return store;
}

/* ---- adapters ---------------------------------------------------------- */

export function memoryAdapter() {
  const tables = { [MSG]: new Map(), [OUT]: new Map(), [META]: new Map() };
  const keyOf = (t, row) => (t === META ? row.k : t === OUT ? row.client_id : row.key);
  return {
    async put(t, row) {
      tables[t].set(keyOf(t, row), { ...row });
    },
    async get(t, key) {
      const row = tables[t].get(key);
      return row ? { ...row } : null;
    },
    async getBy(t, field, value) {
      for (const row of tables[t].values()) if (row[field] === value) return { ...row };
      return null;
    },
    async del(t, key) {
      tables[t].delete(key);
    },
    async list(t, { order } = {}) {
      const rows = [...tables[t].values()].map((r) => ({ ...r }));
      if (order) rows.sort((a, b) => (a[order] < b[order] ? -1 : a[order] > b[order] ? 1 : 0));
      return rows;
    },
    async clear() {
      for (const t of Object.keys(tables)) tables[t].clear();
    },
  };
}

/* IndexedDB: two object stores plus meta, keyed the way the store expects. */
export function idbAdapter(name = 'hush') {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MSG)) db.createObjectStore(MSG, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(OUT)) db.createObjectStore(OUT, { keyPath: 'client_id' });
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'k' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  /* One operation, resolved when the transaction commits, with the request's
     own result - never the request object. */
  function op(storeName, mode, run) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          let request;
          let t;
          try {
            t = db.transaction(storeName, mode);
            request = run(t.objectStore(storeName));
          } catch (e) {
            reject(e);
            return;
          }
          t.oncomplete = () => resolve(request ? request.result : undefined);
          t.onerror = () => reject(t.error || new Error('indexeddb failed'));
          t.onabort = () => reject(t.error || new Error('indexeddb aborted'));
        })
    );
  }

  const adapter = {
    put(t, row) {
      return op(t, 'readwrite', (s) => s.put(row));
    },
    get(t, key) {
      if (key === undefined || key === null) return Promise.resolve(null);
      return op(t, 'readonly', (s) => s.get(key)).then((r) => (r === undefined ? null : r));
    },
    del(t, key) {
      if (key === undefined || key === null) return Promise.resolve();
      return op(t, 'readwrite', (s) => s.delete(key));
    },
    list(t, { order } = {}) {
      return op(t, 'readonly', (s) => s.getAll()).then((rows) => {
        const out = (rows || []).map((r) => ({ ...r }));
        if (order) out.sort((a, b) => (a[order] < b[order] ? -1 : a[order] > b[order] ? 1 : 0));
        return out;
      });
    },
    async getBy(t, field, value) {
      if (value === undefined || value === null) return null;
      const rows = await adapter.list(t);
      return rows.find((r) => r[field] === value) || null;
    },
    async clear() {
      for (const t of [MSG, OUT, META]) await op(t, 'readwrite', (s) => s.clear());
    },
  };
  return adapter;
}
