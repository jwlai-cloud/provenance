// Bitbucket webhook receiver logic (ADR 0006, option 1). Pure functions, tested under node --test.
//
// Signature: Bitbucket's "Manage webhooks" page (read 2026-11-12): with a secret set, each delivery
// carries `X-Hub-Signature: <method>=<hex HMAC of the raw body>`, method sha256 today ("might change").
// Payload fields below are from Bitbucket's event-payload docs as we remember them; the receiver logs
// the event key and top-level fields of every delivery so the first real one confirms them.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mapPullRequest } from './bitbucket.js';

const ALGORITHMS = { sha256: 'sha256', sha512: 'sha512' };

// -> true only for a well-formed signature that matches. Constant-time compare.
export function verifySignature(secret, rawBody, header) {
  if (!secret || typeof rawBody !== 'string') return false;
  const m = String(header ?? '').match(/^([a-z0-9]+)=([0-9a-f]+)$/i);
  if (!m || !ALGORITHMS[m[1].toLowerCase()]) return false;
  const expected = createHmac(ALGORITHMS[m[1].toLowerCase()], secret).update(rawBody, 'utf8').digest();
  const given = Buffer.from(m[2], 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Forge web trigger headers are lowercase keys with arrays of values.
export const header = (headers, name) => [].concat(headers?.[name.toLowerCase()] ?? [])[0];

// repo:push -> [{ repo, branch, commits: [{ hash, message, date, author }], truncated }]
export function pushedCommits(payload) {
  const repo = payload?.repository?.full_name;
  return (payload?.push?.changes ?? [])
    .filter((c) => c?.new?.type === 'branch' && c.new.name)
    .map((c) => ({ repo, branch: c.new.name, commits: (c.commits ?? []).map((k) => ({ hash: k.hash, message: k.message ?? null, date: k.date, author: k.author })), truncated: !!c.truncated }));
}

const PR_EVENTS = ['pullrequest:created', 'pullrequest:updated', 'pullrequest:approved', 'pullrequest:unapproved', 'pullrequest:fulfilled', 'pullrequest:rejected'];
export const isPullRequestEvent = (eventKey) => PR_EVENTS.includes(eventKey);

/**
 * pullRequestChange({ eventKey, payload, commits, receivedAt }) -> change
 * `commits` are the stored commits of the PR's source branch (from earlier push events).
 * Bitbucket sends no merge time: for pullrequest:fulfilled the delivery time stands in for it.
 */
export function pullRequestChange({ eventKey, payload, commits, receivedAt }) {
  const pr = payload.pullrequest;
  const change = mapPullRequest({
    pr: eventKey === 'pullrequest:fulfilled' ? { ...pr, state: 'MERGED' } : pr,
    commits,
    mergedAt: eventKey === 'pullrequest:fulfilled' ? receivedAt : null,
    repo: payload.repository?.full_name ?? pr?.destination?.repository?.full_name ?? 'unknown',
  });
  // The approval event names who approved and when, even if participants lag behind.
  const ap = payload.approval;
  if (eventKey === 'pullrequest:approved' && ap?.user) {
    const id = ap.user.account_id;
    change.approvals = [...change.approvals.filter((a) => a.accountId !== id), { name: ap.user.display_name ?? 'unknown', accountId: id ?? '', type: ap.user.type ?? '', at: ap.date ?? receivedAt }];
  }
  if (eventKey === 'pullrequest:unapproved' && ap?.user) change.approvals = change.approvals.filter((a) => a.accountId !== ap.user.account_id);
  return { ...change, updatedOn: pr?.updated_on ?? receivedAt, lastEvent: eventKey };
}

/**
 * Merge a webhook change into the stored copy. Events can arrive late or out of order, so:
 * a merge time once seen is kept; commits are kept if the new event has none; an older event
 * (by updated_on) never replaces a newer copy.
 */
export function mergeWebhookChange(old, next) {
  if (!old) return next;
  if (Date.parse(next.updatedOn) < Date.parse(old.updatedOn)) return { ...old, mergedAt: old.mergedAt ?? next.mergedAt };
  return {
    ...next,
    mergedAt: next.mergedAt ?? old.mergedAt,
    commits: next.commits.length ? next.commits : old.commits,
    issueKeys: [...new Set([...(old.issueKeys ?? []), ...next.issueKeys])],
  };
}

// Jira project keys a change names (PROV-2 -> PROV).
export const projectsOf = (change) => [...new Set((change.issueKeys ?? []).map((k) => k.split('-')[0]))];
