// Diffs from a Bitbucket Pipelines step (#21, ADR 0006): the step posts `git diff` of the pull request,
// signed with the repository's Pipelines secret (not the webhook secret, #75), to the same web trigger as the webhooks. Pure functions.
import { sha } from './webhook.js';

export const DIFF_EVENT = 'provenance:diff';
// Kept in Forge storage, not in the Jira project property (32 KB). Hashed: change IDs contain '/'.
export const diffKey = (changeId) => `bbdiff:${sha(changeId)}`;
export const MAX_DIFF_LINES = 300; // lines of any kind stored per change; get_diff shows the first 20
const MAX_TEXT = 200;

const MAX_STORED_CHARS = 150_000; // well under the 240 KB KVS value limit, even with JSON escaping

// git quotes unusual paths ("b/caf\303\251.c"): drop the quotes and the b/ prefix, keep the escapes.
const pathOf = (raw) => raw.trim().replace(/^"(.*)"$/, '$1').replace(/^b\//, '');

/**
 * parseUnifiedDiff(text, { cut }) -> { files: [{ path, lines: [[kind, n, text]] }], truncated, paths }
 * kind '+' added (n = new line), '-' removed (n = old line), '=' context (n = new line).
 * Inside a hunk, lines are counted against the hunk header, so content such as "+++ x" or "-- x" is
 * never read as a file header. Deleted and binary files are skipped. At most MAX_DIFF_LINES lines of
 * any kind, and MAX_STORED_CHARS in all, are kept; `truncated` says when anything was left out
 * (including `cut`: the sender cut the raw diff), and `paths` lists every file the diff names.
 */
export function parseUnifiedDiff(text, { cut = false } = {}) {
  const files = [];
  const paths = [];
  let file = null;
  let oldN = 0;
  let newN = 0;
  let oldLeft = 0;
  let newLeft = 0;
  let total = 0;
  let size = 0;
  let truncated = !!cut;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    // git prefixes every content line, so this only happens when a hunk header over-counted.
    if (line.startsWith('diff --git ')) oldLeft = newLeft = 0;
    if (oldLeft > 0 || newLeft > 0) {
      const kind = line[0] === '+' ? '+' : line[0] === '-' ? '-' : line[0] === ' ' || line === '' ? '=' : null;
      if (!kind) continue; // "\ No newline at end of file"
      const n = kind === '-' ? oldN++ : (kind === '=' && oldN++, newN++);
      if (kind !== '+') oldLeft--;
      if (kind !== '-') newLeft--;
      if (!file) continue;
      const entry = [kind, n, line.slice(1, 1 + MAX_TEXT)];
      const cost = JSON.stringify(entry).length;
      if (total >= MAX_DIFF_LINES || size + cost > MAX_STORED_CHARS) {
        truncated = true;
        continue;
      }
      file.lines.push(entry);
      total++;
      size += cost;
      continue;
    }
    if (line.startsWith('diff --git ')) {
      file = null;
      continue;
    }
    if (line.startsWith('+++ ')) {
      const path = pathOf(line.slice(4));
      file = path === '/dev/null' ? null : { path: path.slice(0, 200), lines: [] };
      if (file) {
        files.push(file);
        paths.push(file.path);
      }
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      oldN = Number(hunk[1]);
      newN = Number(hunk[3]);
      oldLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      newLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
    }
  }
  return { files: files.filter((f) => f.lines.length), truncated, paths: paths.slice(0, 100) };
}

/**
 * The body a Pipelines step posts: { repository: { full_name }, pullrequest: { id }, commit, diff, cut }.
 * -> { repo, prId, commit, diff } or null when it isn't one.
 */
export function diffDelivery(payload) {
  const repo = payload?.repository?.full_name;
  const prId = payload?.pullrequest?.id;
  if (typeof repo !== 'string' || !Number.isInteger(prId) || prId < 1 || typeof payload?.diff !== 'string') return null;
  const commit = /^[0-9a-f]{7,64}$/.test(String(payload.commit ?? '')) ? payload.commit : null;
  return { repo, prId, commit, diff: payload.diff, cut: payload.cut === true };
}

/**
 * Is a stored diff for the change's latest known commit? A diff from an older push would describe
 * code the pull request no longer has. -> { current, note }
 * The latest commit is the newest by date among the commits the webhooks stored for the change.
 */
export function diffFreshness(stored, change) {
  const latest = [...(change?.commits ?? [])].filter((c) => c?.sha).sort((a, b) => Date.parse(b.date ?? 0) - Date.parse(a.date ?? 0))[0]?.sha;
  if (!stored?.commit || !latest) return { current: true, note: 'The commit of this diff could not be compared with the pull request.' };
  const same = latest.startsWith(stored.commit) || stored.commit.startsWith(latest);
  return same ? { current: true } : { current: false, note: `The stored diff is from commit ${stored.commit.slice(0, 12)}, not the latest commit ${latest.slice(0, 12)}: it waits for the next Pipelines run.` };
}

// Which of a repository's two secrets signs an event (issue #75): the Pipelines secret signs only the
// diff event, and the webhook secret only Bitbucket's own events. Anyone who can run pipelines can read
// the Pipelines secret, so it must never be able to sign an approval or a merge.
export const secretKindFor = (eventKey) => (eventKey === DIFF_EVENT ? 'pipelines' : 'webhook');
