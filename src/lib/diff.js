// Diffs from a Bitbucket Pipelines step (#21, ADR 0006): the step posts `git diff` of the pull request,
// signed with the repository's secret, to the same web trigger as the webhooks. Pure functions.
import { sha } from './webhook.js';

export const DIFF_EVENT = 'provenance:diff';
// Kept in Forge storage, not in the Jira project property (32 KB). Hashed: change IDs contain '/'.
export const diffKey = (changeId) => `bbdiff:${sha(changeId)}`;
export const MAX_DIFF_LINES = 300; // stored per change; get_diff shows the first 20
const MAX_TEXT = 200;

/**
 * parseUnifiedDiff(text) -> [{ path, lines: [[kind, n, text]] }]
 * kind '+' added (n = new line), '-' removed (n = old line), '=' context (n = new line).
 * Binary files and file headers are skipped. Stops at MAX_DIFF_LINES lines in all.
 */
export function parseUnifiedDiff(text) {
  const files = [];
  let file = null;
  let oldN = 0;
  let newN = 0;
  let total = 0;
  for (const line of String(text ?? '').split('\n')) {
    if (total >= MAX_DIFF_LINES) break;
    if (line.startsWith('diff --git ')) {
      file = null;
      continue;
    }
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '').trim();
      file = path === '/dev/null' ? null : { path: path.slice(0, 200), lines: [] };
      if (file) files.push(file);
      continue;
    }
    if (line.startsWith('--- ')) continue;
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      oldN = Number(hunk[1]);
      newN = Number(hunk[2]);
      continue;
    }
    if (!file || !oldN && !newN) continue;
    const body = line.slice(1, 1 + MAX_TEXT);
    if (line.startsWith('+')) file.lines.push(['+', newN++, body]);
    else if (line.startsWith('-')) file.lines.push(['-', oldN++, body]);
    else if (line.startsWith(' ')) file.lines.push(['=', (oldN++, newN++), body]);
    else continue; // "\ No newline at end of file" and anything else
    total++;
  }
  return files.filter((f) => f.lines.length);
}

/**
 * The body a Pipelines step posts: { repository: { full_name }, pullrequest: { id }, commit, diff }.
 * -> { repo, prId, commit, diff } or null when it isn't one.
 */
export function diffDelivery(payload) {
  const repo = payload?.repository?.full_name;
  const prId = payload?.pullrequest?.id;
  if (typeof repo !== 'string' || !Number.isInteger(prId) || prId < 1 || typeof payload?.diff !== 'string') return null;
  const commit = /^[0-9a-f]{7,64}$/.test(String(payload.commit ?? '')) ? payload.commit : null;
  return { repo, prId, commit, diff: payload.diff };
}
