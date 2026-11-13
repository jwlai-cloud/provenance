// Bitbucket webhook receiver logic (ADR 0006, option 1). Pure functions, tested under node --test.
//
// Signature: Bitbucket's "Manage webhooks" page (read 2026-11-12): with a secret set, each delivery
// carries `X-Hub-Signature: <method>=<hex HMAC of the raw body>`, method sha256 today ("might change").
// Payload fields below are from Bitbucket's event-payload docs as we remember them; the receiver logs
// the event key and top-level fields of every delivery so the first real one confirms them.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { mapPullRequest } from './bitbucket.js';

const ALGORITHMS = { sha256: 'sha256', sha512: 'sha512' };

// Forge hands the web trigger the body without a trailing newline (seen on the dev site: a 461-byte
// post arrived as 460 bytes). A sender that signs a body ending in "\n" is accepted too; the
// signature still has to match the secret, so this widens nothing for someone without it.
export const verifyDelivery = (secret, body, header) => verifySignature(secret, body, header) || verifySignature(secret, `${body}\n`, header);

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

export const sha = (text) => createHash('sha256').update(String(text), 'utf8').digest('hex');
const HASH = /^[0-9a-f]{7,64}$/;
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
export const isRepoName = (s) => REPO.test(String(s ?? ''));

// The repo a delivery claims to be from, read before the signature check only to pick that repo's
// secret. Nothing else is trusted until the signature verifies.
export function claimedRepo(rawBody) {
  try {
    const name = JSON.parse(rawBody)?.repository?.full_name;
    return isRepoName(name) ? name : null;
  } catch {
    return null;
  }
}

// Only what the mapper reads: keeps queue messages and storage small.
const user = (u) => (u ? { display_name: u.display_name, account_id: u.account_id, type: u.type } : u);
const author = (a) => (a ? { raw: a.raw, user: user(a.user) } : a);

// repo:push -> [{ repo, branch, commits: [{ hash, message, date, author }], truncated }]
// ponytail: Bitbucket is believed to send only the newest 5 commits per push (truncated: true beyond).
// Commits never seen leave the change 'unknown'. Confirm on the first real delivery.
export function pushedCommits(payload) {
  const repo = payload?.repository?.full_name;
  return (payload?.push?.changes ?? [])
    .filter((c) => c?.new?.type === 'branch' && c.new.name)
    .map((c) => ({
      repo,
      branch: String(c.new.name),
      truncated: !!c.truncated,
      commits: (c.commits ?? [])
        .filter((k) => HASH.test(String(k?.hash ?? '')))
        .slice(0, 50)
        .map((k) => ({ hash: k.hash, message: k.message == null ? null : String(k.message).slice(0, 2000), date: k.date, author: author(k.author) })),
    }));
}

const PR_EVENTS = ['pullrequest:created', 'pullrequest:updated', 'pullrequest:approved', 'pullrequest:unapproved', 'pullrequest:fulfilled', 'pullrequest:rejected'];
export const isPullRequestEvent = (eventKey) => PR_EVENTS.includes(eventKey);

export function slimPullRequestPayload(payload) {
  const pr = payload?.pullrequest ?? {};
  const end = (e) => ({ branch: { name: e?.branch?.name }, repository: { full_name: e?.repository?.full_name } });
  return {
    pullrequest: {
      id: pr.id, title: String(pr.title ?? '').slice(0, 300), state: pr.state, author: user(pr.author), source: end(pr.source), destination: end(pr.destination),
      created_on: pr.created_on, updated_on: pr.updated_on, links: { html: { href: pr.links?.html?.href } },
      participants: (pr.participants ?? []).slice(0, 50).map((p) => ({ user: user(p.user), approved: !!p.approved, participated_on: p.participated_on })),
    },
    repository: { full_name: payload?.repository?.full_name },
    approval: payload?.approval ? { date: payload.approval.date, user: user(payload.approval.user) } : undefined,
  };
}

/**
 * The X-Event-Key header is not covered by the signature, so a signed body could be resent under
 * another event key. The body must agree with the key, or the event is ignored.
 */
export function consistent(eventKey, payload) {
  const pr = payload?.pullrequest;
  if (!pr || !Number.isFinite(Date.parse(pr.updated_on))) return false;
  const approvedBy = (id) => (pr.participants ?? []).some((p) => p.approved && p.user?.account_id === id);
  const who = payload.approval?.user?.account_id;
  if (eventKey === 'pullrequest:fulfilled') return pr.state === 'MERGED';
  if (eventKey === 'pullrequest:rejected') return pr.state === 'DECLINED';
  if (eventKey === 'pullrequest:approved') return !!who && approvedBy(who);
  if (eventKey === 'pullrequest:unapproved') return !!who && !approvedBy(who);
  return pr.state === 'OPEN';
}

/**
 * pullRequestChange({ eventKey, payload, commits, receivedAt }) -> change
 * `commits` are the stored commits of the PR's source branch (from earlier push events).
 * Bitbucket sends no merge time: for pullrequest:fulfilled the delivery time stands in for it.
 * ponytail: commits are matched by source branch name, so a reused branch name can bring in older
 * commits. The exact commit range needs the Bitbucket API, which this app cannot call (ADR 0006).
 */
export function pullRequestChange({ eventKey, payload, commits, receivedAt }) {
  const pr = payload.pullrequest;
  const change = mapPullRequest({
    pr,
    commits,
    mergedAt: eventKey === 'pullrequest:fulfilled' ? receivedAt : null,
    repo: payload.repository?.full_name ?? 'unknown',
  });
  // The approval event names who approved and when.
  const ap = payload.approval;
  if (eventKey === 'pullrequest:approved' && ap?.user) {
    const id = ap.user.account_id;
    change.approvals = [...change.approvals.filter((a) => a.accountId !== id), { name: ap.user.display_name ?? 'unknown', accountId: id ?? '', type: ap.user.type ?? '', at: ap.date ?? receivedAt }];
  }
  return { ...change, updatedOn: pr.updated_on, lastEvent: eventKey };
}

// Stored commits keep only what the rules read: who, when, and the trailer lines.
export const slimCommit = (c) => ({
  sha: c.sha,
  author: c.author,
  date: c.date,
  message: c.message == null ? null : c.message.split('\n').filter((l) => /^\s*[A-Za-z][A-Za-z-]*:\s*\S/.test(l)).join('\n').slice(0, 400),
});

/**
 * Merge a webhook change into the stored copy. Events can arrive late or out of order, so:
 * an older event (by updated_on) never replaces a newer copy; a merge time once seen is kept;
 * commits are kept if the new event has none; "created" and "updated" events never remove approvals.
 */
export function mergeWebhookChange(old, next) {
  if (!old) return next;
  if (!(Date.parse(next.updatedOn) >= Date.parse(old.updatedOn))) return { ...old, mergedAt: old.mergedAt ?? next.mergedAt };
  const approvalEvent = ['pullrequest:approved', 'pullrequest:unapproved', 'pullrequest:fulfilled'].includes(next.lastEvent);
  const seen = new Set(next.approvals.map((a) => a.accountId));
  return {
    ...next,
    mergedAt: next.mergedAt ?? old.mergedAt,
    commits: next.commits.length ? next.commits : old.commits,
    approvals: approvalEvent ? next.approvals : [...next.approvals, ...(old.approvals ?? []).filter((a) => !seen.has(a.accountId))],
    // With commits in hand the keys are complete; without them, keep the ones seen before.
    issueKeys: next.commits.length ? next.issueKeys : [...new Set([...(old.issueKeys ?? []), ...next.issueKeys])],
  };
}

// Jira project keys a change names (PROV-2 -> PROV), limited to the projects the repo is set up for.
export const projectsOf = (change, allowed) => [...new Set((change.issueKeys ?? []).map((k) => k.split('-')[0]))].filter((p) => !allowed || allowed.includes(p));

/**
 * A Jira project property holds 32,768 characters. Drop the oldest Bitbucket changes until the
 * history fits; sample data and test runs are never dropped. -> { history, evicted }
 */
export function fitHistory(history, maxChars = 30_000) {
  const changes = [...(history.changes ?? [])];
  const evicted = [];
  const size = () => JSON.stringify({ ...history, changes }).length;
  while (size() > maxChars) {
    const oldest = changes.filter((c) => c.origin === 'bitbucket').sort((a, b) => Date.parse(a.updatedOn ?? 0) - Date.parse(b.updatedOn ?? 0))[0];
    if (!oldest) break;
    changes.splice(changes.indexOf(oldest), 1);
    evicted.push(oldest.id);
  }
  return { history: { ...history, changes }, evicted, fits: size() <= maxChars };
}

/**
 * The PR's own commits (issue #42). A new branch's first push lists commits it inherited from the
 * destination branch, so those are dropped: a commit already seen on the destination branch before the
 * PR was created is not part of the PR. The PR's own commits reach the destination only when it merges,
 * which is after it was created, so they stay. Commits stored before seenAt existed count as older.
 */
export function commitsForPullRequest(sourceCommits, destinationCommits, createdOn) {
  const created = Date.parse(createdOn);
  // Without a usable creation time nothing can be told apart: keep every source commit.
  if (Number.isNaN(created)) return sourceCommits ?? [];
  const inherited = new Set(
    (destinationCommits ?? [])
      .filter((c) => !c.seenAt || !(Date.parse(c.seenAt) >= created))
      .map((c) => c.hash),
  );
  return (sourceCommits ?? []).filter((c) => !inherited.has(c.hash));
}
