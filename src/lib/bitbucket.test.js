import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPullRequest, parseRaw, issueKeysIn, releaseOf, mergeChanges } from './bitbucket.js';
import { label, checkChange } from './provenance.js';

// Shaped like Bitbucket Cloud REST 2.0 responses.
const sam = { type: 'user', display_name: 'Sam Patel', account_id: '712020:sam' };
const dana = { type: 'user', display_name: 'Dana Lee', account_id: '712020:dana' };
const rovo = { type: 'app_user', display_name: 'Rovo Dev', account_id: '712020:rovo' };
const pr = {
  id: 42,
  title: 'PROV-2 Faster blocked-tube detection',
  state: 'MERGED',
  author: sam,
  source: { branch: { name: 'feature/PROV-2-slope' } },
  destination: { branch: { name: 'release/2.3' } },
  merge_commit: { hash: 'mmm' },
  updated_on: '2026-11-02T00:00:00Z',
  links: { html: { href: 'https://bitbucket.org/acme/pump/pull-requests/42' } },
  participants: [
    { user: sam, role: 'PARTICIPANT', approved: false, participated_on: '2026-11-01T09:00:00Z' },
    { user: dana, role: 'REVIEWER', approved: true, participated_on: '2026-11-01T10:00:00Z' },
  ],
};
const commits = [
  { hash: 'abc1234567', date: '2026-10-31T10:00:00Z', message: 'Slope detection\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { raw: 'Sam Patel <sam@acme.test>', user: sam } },
];

test('raw author headers and keys', () => {
  assert.deepEqual(parseRaw('Sam Patel <sam@acme.test>'), { name: 'Sam Patel', email: 'sam@acme.test' });
  assert.deepEqual(issueKeysIn('PROV-2 x', 'feature/PROV-2-y', 'Refs ABC-10'), ['PROV-2', 'ABC-10']);
  assert.equal(releaseOf('release/2.3'), '2.3');
  assert.equal(releaseOf('main'), null);
  assert.equal(releaseOf('releases/2.4'), '2.4');
  assert.deepEqual(issueKeysIn('feat_PROV-7_x'), ['PROV-7']);
});

test('a merged PR maps to a change the rules can label and check', () => {
  const c = mapPullRequest({ pr, commits, mergedAt: '2026-11-01T12:00:00Z', repo: 'acme/pump' });
  assert.equal(c.id, 'acme/pump-PR-42');
  assert.equal(c.release, '2.3');
  assert.deepEqual(c.issueKeys, ['PROV-2']);
  assert.equal(c.mergedAt, '2026-11-01T12:00:00Z');
  assert.deepEqual(c.approvals, [{ name: 'Dana Lee', accountId: '712020:dana', type: 'user', at: '2026-11-01T10:00:00Z' }]);
  const l = label(c);
  assert.equal(l.label, 'ai-assisted');
  assert.match(l.source, /Co-Authored-By trailer on commit abc1234: Claude/);

  // Reviewer groups can list Atlassian account IDs, since Bitbucket hides approver emails.
  const history = { testRuns: [{ id: 'RUN-1', testKey: 'PROV-3', result: 'passed', at: '2026-11-03T00:00:00Z' }] };
  const ok = checkChange({ change: c, riskControl: { key: 'PROV-2', riskClass: 'C', testKeys: ['PROV-3'] }, history, reviewerGroups: { C: ['712020:dana'] } });
  assert.deepEqual(ok, { ok: true, missing: [] });
});

test('the PR author approving is not independent, matched by account ID', () => {
  const selfApproved = { ...pr, participants: [{ user: sam, approved: true, participated_on: '2026-11-01T10:00:00Z' }] };
  const c = mapPullRequest({ pr: selfApproved, commits, mergedAt: '2026-11-01T12:00:00Z', repo: 'acme/pump' });
  const r = checkChange({ change: c, riskControl: { key: 'PROV-2', riskClass: 'C', testKeys: [] }, history: {}, reviewerGroups: { C: ['712020:sam'] } });
  assert.equal(r.missing[0].code, 'independent');
});

test('an app account as commit author is AI-authored', () => {
  const c = mapPullRequest({ pr, commits: [{ ...commits[0], message: 'x', author: { raw: 'Rovo Dev <noreply@atlassian.test>', user: rovo } }], repo: 'acme/pump' });
  assert.equal(label(c).label, 'ai-authored');
});

test('an open PR has no merge time, and a missing author is unknown', () => {
  const c = mapPullRequest({ pr: { ...pr, state: 'OPEN' }, commits: [{ hash: 'z', date: '2026-10-31T10:00:00Z', message: 'x', author: null }], repo: 'acme/pump' });
  assert.equal(c.mergedAt, null);
  assert.equal(label(c).label, 'unknown');
});

test('re-import replaces the same PR and keeps other changes', () => {
  const h = mergeChanges({ changes: [{ id: 'PR-101' }, { id: 'acme/pump-PR-42', title: 'old' }], testRuns: [1] }, [{ id: 'acme/pump-PR-42', title: 'new' }]);
  assert.deepEqual(h, { changes: [{ id: 'PR-101' }, { id: 'acme/pump-PR-42', title: 'new' }], testRuns: [1] });
});

test('no merge commit date means no merge time, not updated_on', () => {
  assert.equal(mapPullRequest({ pr, commits, repo: 'acme/pump' }).mergedAt, null);
});

test('a commit without a message is unknown, not human', () => {
  const c = mapPullRequest({ pr, commits: [{ ...commits[0], message: undefined }], mergedAt: '2026-11-01T12:00:00Z', repo: 'acme/pump' });
  assert.equal(label(c).label, 'unknown');
});

test('approval fails closed when the agent runner is known only by email', () => {
  const emailOnly = [{ ...commits[0], author: { raw: 'Sam Patel <sam@acme.test>' } }];
  const c = mapPullRequest({ pr: { ...pr, author: null }, commits: emailOnly, mergedAt: '2026-11-01T12:00:00Z', repo: 'acme/pump' });
  const r = checkChange({ change: c, riskControl: { key: 'PROV-2', riskClass: 'C', testKeys: [] }, history: {}, reviewerGroups: { C: ['712020:dana'] } });
  assert.equal(r.missing[0].code, 'independent');
  assert.match(r.missing[0].text, /Cannot confirm Dana Lee/);
});

test('duplicate incoming changes keep one copy', () => {
  assert.deepEqual(mergeChanges({ changes: [] }, [{ id: 'a', n: 1 }, { id: 'a', n: 2 }]).changes, [{ id: 'a', n: 2 }]);
});
