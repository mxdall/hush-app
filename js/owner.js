/* Who is the owner, answered by the database rather than by a column a client
   can write. The answer is asked per account, so a member list can show the
   badge to everyone, not only on his own screen. Cached per id for the session. */
const known = new Map();

export function cached(id) {
  return known.get(id) === true;
}

export async function load(ctx, ids) {
  const want = [...new Set((ids || []).filter((id) => id && !known.has(id)))];
  if (!want.length) return false;
  await Promise.all(
    want.map(async (id) => {
      try {
        const r = await ctx.api.rpc('is_owner', { uid: id });
        known.set(id, r === true || r === 'true');
      } catch (e) {
        known.set(id, false);
      }
    })
  );
  return true;
}

export function badge(id) {
  return known.get(id) === true ? '<span class="obadge">owner</span>' : '';
}
