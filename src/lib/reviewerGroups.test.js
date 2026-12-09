import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewerGroups, isReviewerId, reviewerParts } from './reviewerGroups.js';
import { checkChange } from './provenance.js';

const ACC = '712020:f8fd6e2d-7aa5-40aa-8806-c798c370e440';

test('emails and account IDs are kept; anything else is rejected', () => {
  const { groups, rejected } = parseReviewerGroups({ C: `Dana.Lee@Pump.example, ${ACC}; 5b10ac8d82e05b22cc7d4ef5  bob  x@y` });
  assert.deepEqual(groups.C, ['dana.lee@pump.example', ACC, '5b10ac8d82e05b22cc7d4ef5']);
  assert.deepEqual(rejected, ['bob', 'x@y']);
  for (const bad of ['', 'a@b', '123:', 'PROV-1', '<script>', 'a,b@c.com'.split(',')[0]]) assert.equal(isReviewerId(bad), false, bad);
});

test('classes the form does not send keep their list (Class D is not deleted)', () => {
  const existing = { A: ['a@x.com'], D: ['d@x.com'] };
  const { groups } = parseReviewerGroups({ A: '', B: 'b@x.com', C: ACC }, existing);
  assert.deepEqual(groups, { A: [], B: ['b@x.com'], C: [ACC], D: ['d@x.com'] });
  assert.deepEqual(parseReviewerGroups(JSON.parse('{"E":"e@x.com","__proto__":"x"}'), {}).groups, {}); // only A to D, even an own __proto__ key
});

test('duplicates are dropped', () => {
  assert.deepEqual(parseReviewerGroups({ B: 'b@x.com B@X.com' }).groups.B, ['b@x.com']);
});

test('a Bitbucket approval by account ID clears the qualified gap once the account ID is in the group', () => {
  const change = {
    id: 'ws/repo-PR-1',
    mergedAt: '2026-11-12T12:00:00Z',
    author: { name: 'Sam', accountId: 'acc-sam' },
    commits: [{ sha: 'aaaaaaa', author: { name: 'Sam', accountId: 'acc-sam' }, message: 'x\n\nCo-Authored-By: Claude <noreply@anthropic.com>' }],
    approvals: [{ name: 'Dana Lee', accountId: ACC, at: '2026-11-12T11:00:00Z' }],
  };
  const rc = { key: 'PROV-2', riskClass: 'C', testKeys: [] };
  const missing = (groups) => checkChange({ change, riskControl: rc, history: { testRuns: [], agentSessions: [] }, reviewerGroups: groups }).missing.map((m) => m.code);
  assert.ok(missing({ C: ['dana.lee@pump.example'] }).includes('qualified'));
  assert.ok(!missing(parseReviewerGroups({ C: ACC }).groups).includes('qualified'));
});

test('index.js saves reviewer groups through parseReviewerGroups and refuses rejected entries', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ parseReviewerGroups \} from '\.\/lib\/reviewerGroups\.js';/);
  assert.match(src, /parseReviewerGroups\(payload\.groups, config\.reviewerGroups\)/);
  assert.match(src, /if \(rejected\.length\) throw/);
});

test('reviewerParts: account IDs become mentions, emails stay text', () => {
  assert.deepEqual(reviewerParts(['a@x.com', ACC]), ['a@x.com', ', ', { mention: ACC }]);
  assert.deepEqual(reviewerParts([]), []);
});

test('the review request comment mentions account-ID reviewers', async () => {
  const { makeTools } = await import('../agent/tools.js');
  const { fakeDeps } = await import('../agent/fakes.js');
  const { HISTORY, withKeys } = await import('./sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const graph = { 'PROV-1': { summary: 'r', riskControls: [{ key: 'PROV-2', summary: 'rc', riskClass: 'C', tests: ['PROV-3'] }] } };
  const tools = makeTools(fakeDeps({ history: withKeys(HISTORY, keys), config: { reviewerGroups: { C: ['dana@x.com', ACC] } }, graph }));
  const ctx = { cite: (id) => `c:${id}`, input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' }, idempotencyKey: 'k1' };
  const r = await tools.request_qualified_review.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'C' }, ctx);
  assert.match(r.readBack, new RegExp(`dana@x\\.com, @${ACC}`));
});

test('adfText reads mentions back', async () => {
  const { adfText } = await import('./adf.js');
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Reviewers: ' }, { type: 'mention', attrs: { id: ACC, text: '@Dana Lee' } }, { type: 'text', text: ', ' }, { type: 'mention', attrs: { id: ACC } }] }] };
  assert.equal(adfText(doc), `Reviewers: @Dana Lee, @${ACC}\n`);
});
