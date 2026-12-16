/* Sync: drain the send queue, then pull what is new.
   Order matters. The queue goes out first so a message the user just sent is
   on the server before the pull asks for the latest rows. A network failure
   leaves the queue exactly as it was, still in order, and nothing is marked
   sent until the server has the row.
*/

export function createSync({ store, api, me, isBlocked }) {
  const meId = () => (typeof me === 'function' ? me() : me);
  let draining = false;

  async function drain() {
    if (draining) return { sent: 0, failed: 0, stopped: false };
    draining = true;
    let sent = 0;
    let failed = 0;
    let stopped = false;
    try {
      for (;;) {
        const batch = await store.nextOutbox(20);
        if (!batch.length) break;
        for (const m of batch) {
          /* a blocked person cannot be written to: the row leaves the queue
             marked failed rather than sitting there forever */
          if (!m.group_id && isBlocked && isBlocked(m.recipient)) {
            await store.markFailed(m.client_id, 'blocked');
            failed += 1;
            continue;
          }
          try {
            /* a group message goes to its own table; a direct one to messages */
            const row = m.group_id
              ? await api.sendGroupMessage({
                  group_id: m.group_id,
                  sender: m.sender,
                  channel_id: m.channel_id ?? null,
                  body: m.body ?? null,
                  attachment_url: m.attachment_url ?? null,
                  attachment_type: m.attachment_type ?? null,
                  attachment_meta: m.attachment_meta ?? null,
                  reply_to: m.reply_to ?? null,
                })
              : await api.sendMessage({
                  sender: m.sender,
                  recipient: m.recipient,
                  body: m.body ?? null,
                  attachment_url: m.attachment_url ?? null,
                  attachment_type: m.attachment_type ?? null,
                  attachment_meta: m.attachment_meta ?? null,
                  reply_to: m.reply_to ?? null,
                });
            await store.markSent(m.client_id, {
              id: row && row.id,
              created_at: (row && row.created_at) || m.created_at,
            });
            sent += 1;
          } catch (e) {
            if (e && e.permanent) {
              await store.markFailed(m.client_id, e.message || 'did not send');
              failed += 1;
            } else {
              /* no connection, or the server is unwell: stop here and keep
                 the rest of the queue in order for the next attempt */
              stopped = true;
              break;
            }
          }
        }
        if (stopped) break;
      }
    } finally {
      draining = false;
    }
    return { sent, failed, stopped };
  }

  async function pull({ limit = 200 } = {}) {
    const rows = (await api.messagesFor(meId(), { limit })).filter(
      (m) => !(isBlocked && m.sender && isBlocked(m.sender))
    );
    const added = await store.mergeServer(
      rows.map((r) => ({
        id: r.id,
        client_id: r.client_id || null,
        sender: r.sender,
        recipient: r.recipient,
        body: r.body,
        attachment_url: r.attachment_url,
        attachment_type: r.attachment_type,
        attachment_meta: r.attachment_meta,
        reply_to: r.reply_to,
        created_at: r.created_at,
        seen_at: r.seen_at ?? null,
        edited_at: r.edited_at ?? null,
        deleted_at: r.deleted_at ?? null,
      }))
    );
    /* groups: pulled separately and never allowed to break the direct
       messages. The rows are stored with peer = "group:<id>", which is how the
       chat list and the thread find them again. */
    let groupAdded = 0;
    try {
      const mine = await api.myGroups(meId());
      const ids = (mine || []).map((r) => r.group_id).filter(Boolean);
      if (ids.length) {
        const [gRows, groups, members, channels] = await Promise.all([
          api.groupMessages(ids, { limit: 300 }),
          api.groupsByIds(ids),
          api.groupMembers(ids),
          api.groupChannels(ids),
        ]);
        await store.setMeta('groups', groups || []);
        await store.setMeta('groupMembers', members || []);
        await store.setMeta('groupChannels', channels || []);
        groupAdded = await store.mergeServer(
          (gRows || []).map((r) => ({
            id: r.id,
            client_id: r.client_id || null,
            peer: 'group:' + r.group_id,
            group_id: r.group_id,
            channel_id: r.channel_id || null,
            sender: r.sender,
            recipient: null,
            body: r.body,
            attachment_url: r.attachment_url,
            attachment_type: r.attachment_type,
            attachment_meta: r.attachment_meta,
            reply_to: r.reply_to,
            created_at: r.created_at,
            seen_at: r.sender === meId() ? r.created_at : null,
          }))
        );
      } else {
        await store.setMeta('groups', []);
        await store.setMeta('groupMembers', []);
      }
    } catch (e) {
      /* the groups stay as they were on the device */
    }
    return { added: added + groupAdded, total: rows.length };
  }

  async function once() {
    const sent = await drain();
    let pulled = { added: 0, total: 0 };
    let offline = sent.stopped;
    let why = sent.stopped ? 'the queue could not go out' : null;
    if (!offline) {
      try {
        pulled = await pull();
      } catch (e) {
        offline = true;
        why = e && e.message ? e.message : 'no connection';
      }
    }
    return { ...sent, ...pulled, offline, why };
  }

  return { drain, pull, once };
}
