// Map Bitbucket Cloud REST 2.0 responses to the change shape the rules use (ADR 0001).
// Field names are from the Bitbucket OpenAPI spec (api.bitbucket.org/swagger.json, 2026-11-12):
// pullrequest { id, title, state, author, source.branch.name, destination.branch.name,
// merge_commit.hash, participants[{ user, approved, participated_on }], links.html.href },
// commit { hash, date, message, author { raw, user } }, account { type, display_name, account_id }.

// Lookarounds instead of \b so keys next to '_' (feat_PROV-2) are found. Non-Jira tokens such as
// UTF-8 can match; they are harmless because only keys of linked work items are used.
const KEY = /(?<![A-Za-z0-9])[A-Z][A-Z0-9]{1,9}-\d+(?![A-Za-z0-9])/g;

// "Name <email>" -> { name, email }
export function parseRaw(raw) {
  const m = String(raw ?? '').match(/^\s*(.*?)\s*<([^>]*)>\s*$/);
  return m ? { name: m[1] || m[2], email: m[2] } : { name: String(raw ?? '').trim(), email: '' };
}

export const person = (account) =>
  account ? { name: account.display_name ?? account.nickname ?? 'unknown', accountId: account.account_id ?? '', type: account.type ?? '' } : null;

// Commit author: email from the raw header; account ID when Bitbucket linked it to a user.
function commitAuthor(author) {
  if (!author) return null;
  const raw = parseRaw(author.raw);
  const u = person(author.user);
  if (!raw.name && !u) return null;
  return { name: u?.name ?? raw.name, email: raw.email, ...(u ? { accountId: u.accountId, type: u.type } : {}) };
}

export const issueKeysIn = (...texts) => [...new Set(texts.join('\n').match(KEY) ?? [])];

// release/2.3 or release-2.3 -> "2.3"
export const releaseOf = (branch) => String(branch ?? '').match(/^releases?[/-](.+)$/i)?.[1] ?? null;

/**
 * mapPullRequest({ pr, commits, mergedAt, repo }) -> change
 * `repo` is the full name, workspace/slug. `mergedAt` is the merge commit's date: Bitbucket has no
 * merged_on, and updated_on moves on every comment, so there is no fallback. Unknown stays null.
 */
export function mapPullRequest({ pr, commits, mergedAt, repo }) {
  const cs = (commits ?? []).map((c) => ({ sha: c.hash, author: commitAuthor(c.author), date: c.date, message: c.message ?? null }));
  return {
    id: `${repo}-PR-${pr.id}`,
    origin: 'bitbucket',
    title: pr.title,
    url: pr.links?.html?.href ?? null,
    release: releaseOf(pr.destination?.branch?.name),
    component: null,
    issueKeys: issueKeysIn(pr.title, pr.source?.branch?.name ?? '', ...cs.map((c) => c.message)),
    author: person(pr.author),
    mergedAt: pr.state === 'MERGED' ? mergedAt ?? null : null,
    commits: cs,
    approvals: (pr.participants ?? []).filter((p) => p.approved).map((p) => ({ ...person(p.user), at: p.participated_on ?? null })),
  };
}

// Replace changes from the same source by ID, keep everything else (sample data, test runs).
// ponytail: last write wins. A webhook reader must keep the newer record (by updated_on) so a late
// event for an old copy cannot clear mergedAt; the REST reader always reads the current PR.
export function mergeChanges(history, changes) {
  const incoming = [...new Map(changes.map((c) => [c.id, c])).values()];
  const ids = new Set(incoming.map((c) => c.id));
  return { ...history, changes: [...(history.changes ?? []).filter((c) => !ids.has(c.id)), ...incoming] };
}
