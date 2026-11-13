import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifySignature, verifyDelivery, header, pushedCommits, pullRequestChange, mergeWebhookChange, projectsOf, claimedRepo, consistent, slimPullRequestPayload, slimCommit, fitHistory } from './webhook.js';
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
  const fulfilled = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, state: 'MERGED', updated_on: '2026-11-11T12:00:00Z', participants: [{ user: dana, approved: true, participated_on: '2026-11-11T09:00:00Z' }] }, repository }, commits, receivedAt: '2026-11-11T12:00:02Z' });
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
  const merged = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, state: 'MERGED', updated_on: '2026-11-11T12:00:00Z' }, repository }, commits, receivedAt: '2026-11-11T12:00:02Z' });
  const stale = pullRequestChange({ eventKey: 'pullrequest:updated', payload: { pullrequest: pr, repository }, commits: [], receivedAt: '2026-11-11T12:00:05Z' });
  const kept = mergeWebhookChange(merged, stale);
  assert.equal(kept.mergedAt, '2026-11-11T12:00:02Z');
  assert.equal(kept.commits.length, 1);
});

test('unapproved removes the approval; a later plain update does not drop one', () => {
  const approved = pullRequestChange({ eventKey: 'pullrequest:approved', payload: { pullrequest: pr, repository, approval: { date: '2026-11-11T09:00:00Z', user: dana } }, commits: [], receivedAt: 'x' });
  const updated = pullRequestChange({ eventKey: 'pullrequest:updated', payload: { pullrequest: { ...pr, updated_on: '2026-11-11T11:00:00Z' }, repository }, commits: [], receivedAt: 'x' });
  assert.equal(mergeWebhookChange(approved, updated).approvals.length, 1);
  const unapproved = pullRequestChange({ eventKey: 'pullrequest:unapproved', payload: { pullrequest: { ...pr, updated_on: '2026-11-11T11:30:00Z' }, repository, approval: { user: dana } }, commits: [], receivedAt: 'x' });
  assert.equal(mergeWebhookChange(approved, unapproved).approvals.length, 0);
});

test('commits never seen in a push leave the change unknown, not human', () => {
  const c = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: { ...pr, state: 'MERGED', title: 'PROV-2 fix' }, repository }, commits: [], receivedAt: '2026-11-11T12:00:00Z' });
  assert.equal(label(c).label, 'unknown');
});

test('the event key must agree with the signed body', () => {
  const open = { pullrequest: pr, repository };
  const merged = { pullrequest: { ...pr, state: 'MERGED' }, repository };
  assert.equal(consistent('pullrequest:fulfilled', open), false); // an "updated" body resent as "merged"
  assert.equal(consistent('pullrequest:fulfilled', merged), true);
  assert.equal(consistent('pullrequest:updated', merged), false);
  const approvedBody = { pullrequest: { ...pr, participants: [{ user: dana, approved: true }] }, repository, approval: { user: dana } };
  const withdrawnBody = { pullrequest: pr, repository, approval: { user: dana } };
  assert.equal(consistent('pullrequest:approved', approvedBody), true);
  assert.equal(consistent('pullrequest:approved', withdrawnBody), false); // an "unapproved" body resent as "approved"
  assert.equal(consistent('pullrequest:unapproved', withdrawnBody), true);
  assert.equal(consistent('pullrequest:updated', { pullrequest: { ...pr, updated_on: 'not a date' }, repository }), false);
});

test('the claimed repo is read only to pick a secret, and odd names are refused', () => {
  assert.equal(claimedRepo(JSON.stringify({ repository })), 'acme/pump');
  assert.equal(claimedRepo(JSON.stringify({ repository: { full_name: '../x y' } })), null);
  assert.equal(claimedRepo('not json'), null);
});

test('a repo writes only to the projects it is connected to', () => {
  const c = { issueKeys: ['PROV-2', 'SECRET-1', 'UTF-8'] };
  assert.deepEqual(projectsOf(c, ['PROV']), ['PROV']);
  assert.deepEqual(projectsOf(c, []), []);
});

test('payloads and commits are slimmed before queueing and storing', () => {
  const fat = { pullrequest: { ...pr, author: { ...sam, links: { avatar: 'x'.repeat(5000) } }, description: 'y'.repeat(50000) }, repository: { full_name: 'acme/pump', big: 'z'.repeat(9000) } };
  assert.ok(JSON.stringify(slimPullRequestPayload(fat)).length < 1500);
  const c = slimCommit({ sha: 'a', author: null, date: 'd', message: 'Long prose here\n\nRefs PROV-2\nCo-Authored-By: Claude <noreply@anthropic.com>' });
  assert.equal(c.message, 'Co-Authored-By: Claude <noreply@anthropic.com>');
  assert.equal(slimCommit({ sha: 'a', message: null }).message, null);
  assert.equal(pushedCommits({ repository, push: { changes: [{ new: { type: 'branch', name: 'b' }, commits: [{ hash: '../bad' }, { hash: 'abc1234' }] }] } })[0].commits.length, 1);
});

test('history is kept under the project property limit by dropping the oldest Bitbucket changes', () => {
  const big = (id, at) => ({ id, origin: 'bitbucket', updatedOn: at, pad: 'x'.repeat(9000) });
  const h = { changes: [{ id: 'PR-101', pad: 'x'.repeat(2000) }, big('a', '2026-01-01T00:00:00Z'), big('b', '2026-02-01T00:00:00Z'), big('c', '2026-03-01T00:00:00Z'), big('d', '2026-04-01T00:00:00Z')], testRuns: [] };
  const r = fitHistory(h);
  assert.deepEqual(r.evicted, ['a']);
  assert.deepEqual(r.history.changes.map((c) => c.id), ['PR-101', 'b', 'c', 'd']);
  assert.equal(r.fits, true);
  assert.equal(fitHistory({ changes: [{ id: 'sample', pad: 'x'.repeat(40000) }] }).fits, false);
});

test('a body signed with a trailing newline still verifies after Forge strips it', () => {
  const sent = '{"a":1}\n';
  const sig = `sha256=${createHmac('sha256', 's3cret').update(sent).digest('hex')}`;
  assert.equal(verifyDelivery('s3cret', '{"a":1}', sig), true);
  assert.equal(verifyDelivery('other', '{"a":1}', sig), false);
});

test('the newline allowance is exactly one newline, and still needs the secret', () => {
  const body = '{"a":1}';
  const sign = (text, key = 's3cret') => `sha256=${createHmac('sha256', key).update(text).digest('hex')}`;
  assert.equal(verifyDelivery('s3cret', body, sign(body)), true);
  assert.equal(verifyDelivery('s3cret', body, sign(`${body}\n\n`)), false);
  assert.equal(verifyDelivery('s3cret', body, sign(`${body} `)), false);
  assert.equal(verifyDelivery('', body, sign(body, '')), false);
  assert.equal(verifyDelivery(undefined, body, sign(body)), false);
  assert.equal(verifyDelivery('s3cret', body, undefined), false);
  assert.equal(verifyDelivery('s3cret', body, 'sha256=zz'), false);
});

// Issue #42, with the commit shapes seen on the dev site: a new branch's first push also lists commits
// it inherited from main, so PR 2 was labelled from PR 1's commit 8280838.
test('a PR is labelled from its own commits, not ones already on the destination branch', async () => {
  const { commitsForPullRequest } = await import('./webhook.js');
  const ai = (hash, date, seenAt) => ({ hash, date, seenAt, message: 'x\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { raw: 'Junwei Lai <j@x.test>', user: { type: 'user', display_name: 'Junwei Lai', account_id: 'acc:j' } } });
  const plain = (hash, date, seenAt) => ({ ...ai(hash, date, seenAt), message: 'x' });
  const source = [plain('28bf440c00', '2026-11-12T12:00:30Z'), ai('8280838d00', '2026-11-12T12:23:46Z'), plain('31e42e4f00', '2026-11-13T04:14:51Z')];
  // On main: PR 1's commit arrived with PR 1's merge (before PR 3 was created); PR 3's own commit only arrives with its merge.
  const main = [ai('8280838d00', '2026-11-12T12:23:46Z', '2026-11-12T12:36:36Z'), plain('31e42e4f00', '2026-11-13T04:14:51Z', '2026-11-13T04:15:18Z')];
  const own = commitsForPullRequest(source, main, '2026-11-13T04:15:07Z');
  assert.deepEqual(own.map((c) => c.hash), ['28bf440c00', '31e42e4f00']);
  const pr = { id: 3, title: 'new.txt edited online with Bitbucket PROV-2', state: 'MERGED', author: { type: 'user', display_name: 'Junwei Lai', account_id: 'acc:j' }, source: { branch: { name: 'b' } }, destination: { branch: { name: 'main' } }, created_on: '2026-11-13T04:15:07Z', updated_on: '2026-11-13T04:15:18Z', participants: [] };
  const change = pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: pr, repository }, commits: own, receivedAt: '2026-11-13T04:15:18Z' });
  assert.equal(label(change).label, 'human');
  // Commits stored before this fix have no seenAt: if they are on the destination, they count as older.
  assert.deepEqual(commitsForPullRequest(source, [{ ...main[0], seenAt: undefined }], '2026-11-13T04:15:07Z').map((c) => c.hash), ['28bf440c00', '31e42e4f00']);
});

test('commit filtering keeps everything without a usable creation time, and a PR with no own commits is unknown', async () => {
  const { commitsForPullRequest } = await import('./webhook.js');
  const src = [{ hash: 'aaaaaaa1' }, { hash: 'bbbbbbb2' }];
  const dst = [{ hash: 'aaaaaaa1', seenAt: '2026-01-01T00:00:00Z' }];
  assert.deepEqual(commitsForPullRequest(src, dst, undefined).length, 2);
  assert.deepEqual(commitsForPullRequest(src, dst, 'not a date').length, 2);
  // Seen on the destination at the exact creation time counts as the PR's own.
  assert.equal(commitsForPullRequest(src, [{ hash: 'aaaaaaa1', seenAt: '2026-11-13T04:15:07Z' }], '2026-11-13T04:15:07Z').length, 2);
  // Every commit already on the destination: no own commits, so the label is unknown, not human.
  const none = commitsForPullRequest(src, src.map((c) => ({ ...c, seenAt: '2026-01-01T00:00:00Z' })), '2026-11-13T04:15:07Z');
  assert.equal(none.length, 0);
  const pr = { id: 4, title: 'PROV-2 x', state: 'MERGED', author: { type: 'user', display_name: 'J', account_id: 'acc:j' }, source: { branch: { name: 'b' } }, destination: { branch: { name: 'main' } }, created_on: '2026-11-13T04:15:07Z', updated_on: '2026-11-13T04:16:00Z', participants: [] };
  assert.equal(label(pullRequestChange({ eventKey: 'pullrequest:fulfilled', payload: { pullrequest: pr, repository }, commits: none, receivedAt: 'x' })).label, 'unknown');
});
