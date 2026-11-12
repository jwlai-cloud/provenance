import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifySignature, header, pushedCommits, pullRequestChange, mergeWebhookChange, projectsOf } from './webhook.js';
import { label, checkChange } from './provenance.js';

test("Bitbucket's published signature test vector verifies", () => {
  // From Bitbucket's "Manage webhooks" page.
  const sig = 'sha256=a4771c39fbe90f317c7824e83ddef3caae9cb3d976c214ace1f2937e133263c9';
  assert.equal(verifySignature("It's a Secret to Everybody", 'Hello World!', sig), true);
});

test('wrong secret, changed body, bad format, unknown method and no secret all fail', () => {
  const body = '{"a":1}';
  const sig = `sha256=${createHmac('sha256', 's3cret').update(body).digest('hex')}`;
  assert.equal(verifySignature('s3cret', body, sig), true);
  assert.equal(verifySignature('other', body, sig), false);
  assert.equal(verifySignature('s3cret', '{"a":2}', sig), false);
  assert.equal(verifySignature('s3cret', body, sig.replace('sha256=', '')), false);
  assert.equal(verifySignature('s3cret', body, sig.replace('sha256', 'md5')), false);
  assert.equal(verifySignature('s3cret', body, 'sha256=abcd'), false);
  assert.equal(verifySignature('', body, sig), false);
  assert.equal(verifySignature('s3cret', body, undefined), false);
});

test('Forge headers are lowercase arrays', () => {
  assert.equal(header({ 'x-event-key': ['repo:push'] }, 'X-Event-Key'), 'repo:push');
  assert.equal(header({}, 'X-Event-Key'), undefined);
});

const sam = { type: 'user', display_name: 'Sam Patel', account_id: 'acc:sam' };
const dana = { type: 'user', display_name: 'Dana Lee', account_id: 'acc:dana' };
const repository = { full_name: 'acme/pump' };
const push = {
  repository,
  push: {
    changes: [
      {
        new: { type: 'branch', name: 'feature/PROV-2-slope' },
        truncated: false,
        commits: [{ hash: 'abc1234567', date: '2026-11-10T10:00:00Z', message: 'Slope detection\n\nRefs PROV-2\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { raw: 'Sam Patel <sam@acme.test>', user: sam } }],
      },
      { new: null, commits: [] }, // a deleted branch
    ],
  },
};
const pr = {
  id: 7,
  title: 'Faster blocked-tube detection',
  state: 'OPEN',
  author: sam,
  source: { branch: { name: 'feature/PROV-2-slope' } },
  destination: { branch: { name: 'release/2.3' } },
  updated_on: '2026-11-11T10:00:00Z',
  links: { html: { href: 'https://bitbucket.org/acme/pump/pull-requests/7' } },
  participants: [],
};

test('push events give commits per branch; deleted branches are skipped', () => {
  const r = pushedCommits(push);
  assert.equal(r.length, 1);
  assert.equal(r[0].repo, 'acme/pump');
  assert.equal(r[0].commits[0].hash, 'abc1234567');
});

test('approved then fulfilled: labelled, approved by Dana, merge time = delivery time, flag clears with a later test', () => {
  const commits = pushedCommits(push)[0].commits;
  const approved = pullRequestChange({ eventKey: 'pullrequest:approved', payload: { pullrequest: pr, repository, approval: { date: '2026-11-11T09:00:00Z', user: dana } }, commits, receivedAt: '2026-11-11T09:00:01Z' });
  const fulfilled = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, updated_on: '2026-11-11T12:00:00Z', participants: [{ user: dana, approved: true, participated_on: '2026-11-11T09:00:00Z' }] }, repository }, commits, receivedAt: '2026-11-11T12:00:02Z' });
  const c = mergeWebhookChange(approved, fulfilled);
  assert.equal(c.id, 'acme/pump-PR-7');
  assert.equal(c.mergedAt, '2026-11-11T12:00:02Z');
  assert.deepEqual(projectsOf(c), ['PROV']);
  assert.match(label(c).source, /Co-Authored-By trailer on commit abc1234: Claude/);

  const rc = { key: 'PROV-2', riskClass: 'C', testKeys: ['PROV-3'] };
  const groups = { C: ['acc:dana'] };
  assert.deepEqual(checkChange({ change: c, riskControl: rc, history: { testRuns: [] }, reviewerGroups: groups }).missing.map((m) => m.code), ['test']);
  const later = { testRuns: [{ id: 'RUN-9', testKey: 'PROV-3', result: 'passed', at: '2026-11-12T00:00:00Z' }] };
  assert.equal(checkChange({ change: c, riskControl: rc, history: later, reviewerGroups: groups }).ok, true);
});

test('a late, older event never wipes the merge or the commits', () => {
  const commits = pushedCommits(push)[0].commits;
  const merged = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, updated_on: '2026-11-11T12:00:00Z' }, repository }, commits, receivedAt: '2026-11-11T12:00:02Z' });
  const stale = pullRequestChange({ eventKey: 'pullrequest:updated', payload: { pullrequest: pr, repository }, commits: [], receivedAt: '2026-11-11T12:00:05Z' });
  const kept = mergeWebhookChange(merged, stale);
  assert.equal(kept.mergedAt, '2026-11-11T12:00:02Z');
  assert.equal(kept.commits.length, 1);
});

test('unapproved removes the approval', () => {
  const withApproval = { ...pr, participants: [{ user: dana, approved: true, participated_on: '2026-11-11T09:00:00Z' }] };
  const c = pullRequestChange({ eventKey: 'pullrequest:unapproved', payload: { pullrequest: withApproval, repository, approval: { user: dana } }, commits: [], receivedAt: 'x' });
  assert.equal(c.approvals.length, 0);
});

test('commits never seen in a push leave the change unknown, not human', () => {
  const c = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, title: 'PROV-2 fix' }, repository }, commits: [], receivedAt: '2026-11-11T12:00:00Z' });
  assert.equal(label(c).label, 'unknown');
});
