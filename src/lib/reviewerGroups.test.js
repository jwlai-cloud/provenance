import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReviewerGroups, isReviewerId } from './reviewerGroups.js';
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
  assert.deepEqual(parseReviewerGroups({ E: 'e@x.com', __proto__: 'x' }, {}).groups, {}); // only A to D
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
