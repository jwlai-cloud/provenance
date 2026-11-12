import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTools } from './tools.js';
import { evaluate, label } from '../lib/provenance.js';
import { HISTORY, REVIEWER_GROUPS, withKeys } from '../lib/sample.js';

const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
const history = withKeys(HISTORY, keys);
const config = { reviewerGroups: REVIEWER_GROUPS };

// Fake deps built from the sample data and the real rules.
function fakeDeps() {
  const comments = [];
  const tasks = [];
  const rc = { key: 'PROV-2', summary: 'rc', url: 'u2', riskClass: 'C', testKeys: ['PROV-3'], tests: [{ key: 'PROV-3', summary: 't', url: 'u3', latestRun: history.testRuns[0] }] };
  return {
    comments,
    tasks,
    trace: async (key) => {
      const { changes, gaps } = evaluate({ requirement: { key }, riskControls: [rc], history, reviewerGroups: REVIEWER_GROUPS });
      return {
        issue: { key, summary: 'Pump stops insulin when the tube is blocked', url: 'u1' },
        riskControls: [rc],
        changes: changes.map((c) => ({ ...c, title: c.id, url: null, approvals: [{ id: `${c.id}-A1`, name: 'x', at: null }] })),
        gaps,
      };
    },
    loadProject: async () => ({ history, config }),
    labelledChanges: (h) => h.changes.map((c) => ({ ...c, ...label(c, h.agentSessions), approvals: [] })),
    memo: (() => {
      const m = new Map();
      return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v) };
    })(),
    taskType: true,
    addComment: async (key, parts) => {
      const c = { id: String(comments.length + 1), key, text: parts.map((p) => p.join('')).join('\n') };
      comments.push(c);
      return { id: c.id };
    },
    getComment: async (key, id) => comments.find((c) => c.id === id),
    async hasTaskType() {
      return this.taskType;
    },
    createTask: async (t) => {
      tasks.push({ ...t, key: `PROV-${50 + tasks.length}`, links: [] });
      return tasks.at(-1).key;
    },
    ensureLink: async (from, to) => {
      const t = tasks.find((x) => x.key === to);
      if (!t.links.some((l) => l.key === from)) t.links.push({ key: from });
    },
    getIssue: async (key) => {
      const t = tasks.find((x) => x.key === key);
      return { key, summary: t?.summary, status: 'To Do', links: t?.links ?? [] };
    },
  };
}

const ctx = (callId = 'c1') => {
  const cited = [];
  return { runId: 'r1', callId, input: {}, idempotencyKey: `r1:${callId}`, cited, cite: (id) => (cited.push(id), `${callId}:${id}`), log() {} };
};

test('every tool follows the contract', () => {
  const tools = Object.values(makeTools(fakeDeps()));
  assert.equal(tools.length, 7);
  for (const t of tools) {
    assert.match(t.name, /^[a-z][a-z0-9_]{0,63}$/);
    assert.ok(['read', 'write', 'irreversible'].includes(t.effect));
    assert.equal(t.schema.type, 'object');
    assert.equal(typeof t.run, 'function');
  }
  assert.deepEqual(tools.filter((t) => t.effect !== 'read').map((t) => [t.name, t.effect]), [['request_qualified_review', 'irreversible'], ['create_test_task', 'write']]);
});

test('trace_requirement cites the requirement, changes, approvals, tests, runs and gaps', async () => {
  const c = ctx();
  const r = await makeTools(fakeDeps()).trace_requirement.run({ key: 'prov-1' }, c);
  assert.equal(r.requirement.cite, 'c1:PROV-1');
  assert.ok(c.cited.includes('PR-112') && c.cited.includes('PR-112-A1') && c.cited.includes('RUN-1') && c.cited.includes('PROV-3'));
  assert.deepEqual(r.openGaps.map((g) => g.cite), ['c1:GAP-PR-112-PROV-2-test', 'c1:GAP-PR-112-PROV-2-qualified']);
});

test('explain_gap gives the verdict and the change behind each gap', async () => {
  const r = await makeTools(fakeDeps()).explain_gap.run({ key: 'PROV-1' }, ctx());
  assert.match(r.verdict, /cannot be marked Verified/);
  assert.equal(r.openGaps[0].change.label, 'ai-authored');
});

test('find_changes filters AI-written alarm changes in release 2.3', async () => {
  const r = await makeTools(fakeDeps()).find_changes.run({ label: 'ai', component: 'alarm', release: '2.3' }, ctx());
  assert.deepEqual(r.changes.map((c) => c.id), ['PR-112', 'PR-118']);
});

test('get_change returns commits with trailers and its label; unknown IDs throw', async () => {
  const tools = makeTools(fakeDeps());
  const r = await tools.get_change.run({ changeId: 'PR-118' }, ctx());
  assert.equal(r.label, 'ai-assisted');
  assert.match(r.commits[0].message, /Co-Authored-By: GitHub Copilot/);
  await assert.rejects(tools.get_change.run({ changeId: 'PR-999' }, ctx()), /No change PR-999/);
});

test('latest_test_runs lists runs newest first', async () => {
  const r = await makeTools(fakeDeps()).latest_test_runs.run({ testKey: 'PROV-3' }, ctx());
  assert.equal(r.latest, 'RUN-1');
});

test('request_qualified_review names the Class C reviewers, reads back, and does not post twice on retry', async () => {
  const d = fakeDeps();
  const tool = makeTools(d).request_qualified_review;
  const r = await tool.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'c' }, ctx('c7'));
  assert.match(r.readBack, /dana\.lee@pump\.example/);
  const again = await tool.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'C' }, ctx('c7'));
  assert.equal(again.repeated, true);
  assert.equal(d.comments.length, 1);
  await assert.rejects(tool.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'D' }, ctx('c8')), /No reviewers configured/);
});

test('create_test_task creates one linked task, once', async () => {
  const d = fakeDeps();
  const tool = makeTools(d).create_test_task;
  const r = await tool.run({ testKey: 'PROV-3', changeId: 'PR-112' }, ctx());
  assert.deepEqual(r.readBack, { summary: 'Run PROV-3 after PR-112 merged', status: 'To Do', linkedTo: 'PROV-3' });
  await tool.run({ testKey: 'PROV-3', changeId: 'PR-112' }, ctx());
  assert.equal(d.tasks.length, 1);
});

test('create_test_task comments on the test when the project has no Task type, and says so', async () => {
  const d = fakeDeps();
  d.taskType = false;
  const r = await makeTools(d).create_test_task.run({ testKey: 'PROV-3', changeId: 'PR-112' }, ctx());
  assert.equal(r.taskKey, null);
  assert.equal(r.fallback, 'comment on the test');
  assert.match(r.readBack, /Run PROV-3 after PR-112 merged/);
  assert.equal(d.tasks.length, 0);
});

test('IDs from the model are checked before they reach JQL or REST', async () => {
  const tools = makeTools(fakeDeps());
  await assert.rejects(tools.create_test_task.run({ testKey: 'PROV-3', changeId: 'x" OR project = SECRET' }, ctx()), /Not a change ID/);
  await assert.rejects(tools.trace_requirement.run({ key: 'PROV-1/../../x' }, ctx()), /Not a work item key/);
});

test('lists are capped and say how many were left out', async () => {
  const d = fakeDeps();
  const many = { ...history, changes: Array.from({ length: 40 }, (_, i) => ({ ...history.changes[1], id: `PR-${i}` })) };
  d.loadProject = async () => ({ history: many, config });
  const r = await makeTools(d).find_changes.run({}, ctx());
  assert.equal(r.count, 40);
  assert.equal(r.changes.length, 15);
  assert.equal(r.truncated, 25);
  assert.ok(JSON.stringify(r).length < 8192);
});

test('adfText keeps the words of a comment', async () => {
  const { adfText } = await import('../lib/adf.js');
  const body = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A [document] with: content, text' }] }] };
  assert.equal(adfText(body), 'A [document] with: content, text\n');
});
