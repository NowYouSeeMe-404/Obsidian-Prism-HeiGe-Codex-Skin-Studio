function keys(value, allowed) { if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(k => !allowed.includes(k))) throw new Error('Invalid usage schema'); }
function count(n) { if (n == null) return null; if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid usage count'); return n; }
function timestamp(value) {
  if (value == null) return null;
  // Date.parse also accepts loose numeric dates and silently rolls February 30 forward.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('Invalid usage time');
  const day = value.slice(0, 10);
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error('Invalid usage time');
  return new Date(value).toISOString();
}
function opaque(value) { if (value == null) return null; if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/.test(value)) throw new Error('Invalid usage identifier'); return value; }
function window(value) {
  if (value == null) return { usedPercent: null, resetsAt: null };
  keys(value, ['usedPercent', 'resetsAt']); const percent = value.usedPercent ?? null;
  if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) throw new Error('Invalid usage percent');
  return { usedPercent: percent, resetsAt: timestamp(value.resetsAt) };
}
export function recordUsage(value) {
  keys(value, ['time', 'context', 'primary', 'secondary', 'model', 'hostId', 'threadId']);
  const context = value.context ?? {}; keys(context, ['used', 'limit']);
  return { time: timestamp(value.time) ?? new Date().toISOString(), context: { used: count(context.used), limit: count(context.limit) }, primary: window(value.primary), secondary: window(value.secondary), model: opaque(value.model), hostId: opaque(value.hostId), threadId: opaque(value.threadId) };
}
export function validateUsage(value) {
  if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid usage history');
  return value.map(item => { if (typeof item?.time !== 'string') throw new Error('Invalid usage time'); return recordUsage(item); });
}
export function historyUsage(items, params) {
  keys(params, ['limit', 'since', 'hostId', 'threadId']); const limit = params.limit ?? 100;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid history limit');
  const since = timestamp(params.since); const hostId = opaque(params.hostId); const threadId = opaque(params.threadId);
  return { items: structuredClone(items.filter(i => (!since || i.time >= since) && (!hostId || i.hostId === hostId) && (!threadId || i.threadId === threadId)).slice(-limit)), retained: items.length, maxRetained: 1000 };
}
