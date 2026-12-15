import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTools } from './tools.js';
import { fakeDeps as makeFakes } from './fakes.js';
import { HISTORY, REVIEWER_GROUPS, withKeys } from '../lib/sample.js';

const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
const history = withKeys(HISTORY, keys);
const config = { reviewerGroups: REVIEWER_GROUPS };

const graph = { 'PROV-1': { summary: 'Pump stops insulin when the tube is blocked', riskControls: [{ key: 'PROV-2', summary: 'rc', riskClass: 'C', tests: ['PROV-3'] }] } };
const fakeDeps = () => makeFakes({ history, config, graph });

const ctx = (callId = 'c1') => {
  const cited = [];
  return { runId: 'r1', callId, input: {}, idempotencyKey: `r1:${callId}`, cited, cite: (id) => (cited.push(id), `${callId}:${id}`), log() {} };
};

test('every tool follows the contract', () => {
  const tools = Object.values(makeTools(fakeDeps()));
  assert.equal(tools.length, 10);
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
  assert.match(r.commits[0].message, /Co-Authored-By: Pumpline Assist \[bot\]/);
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
  await assert.rejects(tool.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'D' }, ctx('c8')), /no open approval gap on a Class D/);
});

test('create_test_task creates one linked task, once', async () => {
  const d = fakeDeps();
  const tool = makeTools(d).create_test_task;
  const r = await tool.run({ testKey: 'PROV-3', changeId: 'PR-112', requirementKey: 'PROV-1' }, ctx());
  assert.deepEqual(r.readBack, { summary: 'Run PROV-3 after PR-112 merged', status: 'To Do', linkedTo: 'PROV-3' });
  await tool.run({ testKey: 'PROV-3', changeId: 'PR-112', requirementKey: 'PROV-1' }, ctx());
  assert.equal(d.tasks.length, 1);
});

test('create_test_task comments on the test when the project has no Task type, and says so', async () => {
  const d = fakeDeps();
  d.taskType = false;
  const r = await makeTools(d).create_test_task.run({ testKey: 'PROV-3', changeId: 'PR-112', requirementKey: 'PROV-1' }, ctx());
  assert.equal(r.taskKey, null);
  assert.equal(r.fallback, 'comment on the test');
  assert.match(r.readBack, /Run PROV-3 after PR-112 merged/);
  assert.equal(d.tasks.length, 0);
});

test('IDs from the model are checked before they reach JQL or REST', async () => {
  const tools = makeTools(fakeDeps());
  await assert.rejects(tools.create_test_task.run({ testKey: 'PROV-3', changeId: 'x" OR project = SECRET', requirementKey: 'PROV-1' }, ctx()), /Not a change ID/);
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

test('a non-Jira project key from the model falls back to the run project', async () => {
  let asked;
  const d = fakeDeps();
  const load = d.loadProject;
  d.loadProject = async (k) => ((asked = k), load(k));
  await makeTools(d).get_change.run({ changeId: 'PR-118', projectKey: 'demo-ws/pump-firmware' }, { ...ctx(), input: { projectKey: 'PROV' } });
  assert.equal(asked, 'PROV');
});

test('writes are bound to the run: requirement, change, risk class and linked test', async () => {
  const tools = makeTools(fakeDeps());
  const run = { ...ctx('c9'), input: { requirementKey: 'PROV-1', changeId: 'PR-112', projectKey: 'PROV' } };
  await assert.rejects(tools.request_qualified_review.run({ requirementKey: 'PROV-4', changeId: 'PR-112', riskClass: 'C' }, run), /This run is about PROV-1/);
  await assert.rejects(tools.request_qualified_review.run({ requirementKey: 'PROV-1', changeId: 'PR-101', riskClass: 'C' }, run), /This run is about PR-112/);
  await assert.rejects(tools.request_qualified_review.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'A' }, run), /no open approval gap on a Class A/);
  await assert.rejects(tools.create_test_task.run({ testKey: 'PROV-6', changeId: 'PR-112' }, run), /PROV-6 is not a test linked/);
  assert.equal((await tools.create_test_task.run({ testKey: 'PROV-3', changeId: 'PR-112' }, run)).taskKey, 'PROV-50');
});

test('record_verdict is checked by the rules', async () => {
  const tools = makeTools(fakeDeps());
  const run = { ...ctx('c9'), input: { requirementKey: 'PROV-1', changeId: 'PR-112', projectKey: 'PROV' } };
  await assert.rejects(tools.record_verdict.run({ changeId: 'PR-112', verdict: 'sufficiently_verified' }, run), /rules say not_sufficiently_verified/);
  assert.equal((await tools.record_verdict.run({ changeId: 'PR-112', verdict: 'not_sufficiently_verified' }, run)).recorded, true);
  const missing = { ...run, input: { ...run.input, changeId: 'PR-999' } };
  assert.equal((await tools.record_verdict.run({ changeId: 'PR-999', verdict: 'could_not_check' }, missing)).recorded, true);
});

test('crafted out-of-scope keys are refused in code, beyond what schema patterns can check', async () => {
  const tools = makeTools(fakeDeps());
  const run = { ...ctx('c9'), input: { requirementKey: 'PROV-1', changeId: 'PR-112', projectKey: 'PROV' } };
  await assert.rejects(tools.trace_requirement.run({ key: 'HR-7' }, run), /outside this run's project PROV/);
  await assert.rejects(tools.explain_gap.run({ key: 'SECRET-1' }, run), /outside this run's project/);
  await assert.rejects(tools.latest_test_runs.run({ testKey: 'FIN-3' }, run), /outside this run's project/);
  await assert.rejects(tools.create_test_task.run({ testKey: 'FIN-3', changeId: 'PR-112' }, run), /outside this run's project/);
  await assert.rejects(tools.trace_requirement.run({ key: 'PROV-1 OR project = HR' }, run), /Not a work item key/);
  await assert.rejects(tools.get_change.run({ changeId: 'PR-112" OR 1=1' }, run), /Not a change ID/);
  // Without a run (Rovo actions), keys from any project the app can read are allowed.
  assert.equal((await tools.trace_requirement.run({ key: 'PROV-1' }, ctx())).requirement.key, 'PROV-1');
});

test('the runtime checks argument patterns before a tool runs', async () => {
  const { defineTools, checkArgs } = await import('@codegeist/agent');
  const defined = defineTools(Object.values(makeTools(fakeDeps())));
  const tool = (n) => defined.get(n);
  assert.equal(checkArgs(tool('trace_requirement'), { key: 'PROV-1' }).ok, true);
  assert.equal(checkArgs(tool('trace_requirement'), { key: 'PROV-1 OR project = HR' }).ok, false);
  assert.equal(checkArgs(tool('get_change'), { changeId: 'PR-112" OR 1=1' }).ok, false);
  assert.equal(checkArgs(tool('find_changes'), { label: 'everything' }).ok, false);
  assert.equal(checkArgs(tool('request_qualified_review'), { requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'Z' }).ok, false);
  assert.equal(checkArgs(tool('get_change'), { changeId: 'PR-112', extra: 1 }).ok, false);
  assert.equal(checkArgs(tool('find_changes'), { label: 'AI', release: 'Release 2.4' }).ok, true);
  assert.equal(checkArgs(tool('get_change'), { changeId: 'one-atlas-vzzq/pump-firmware-PR-1' }).ok, true);
});

test('get_diff: cited lines for a change with a diff, and "not available" without one (#21)', async () => {
  const tools = makeTools(fakeDeps());
  const c = ctx();
  const r = await tools.get_diff.run({ changeId: 'PR-112' }, c);
  assert.equal(r.available, true);
  const line = r.files[0].lines.find((l) => l.kind === '+');
  assert.equal(line.id, 'PR-112:firmware/occlusion.c:+39');
  assert.equal(line.cite, 'c1:PR-112:firmware/occlusion.c:+39');
  const none = await tools.get_diff.run({ changeId: 'PR-101' }, ctx());
  assert.equal(none.available, false);
  await assert.rejects(tools.get_diff.run({ changeId: 'PR-999' }, ctx()), /No change PR-999/);
});

test('record_safety_call: checks the lines, the risk control and the run', async () => {
  const tools = makeTools(fakeDeps());
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  const ok = await tools.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'yes', lineIds: ['PR-112:firmware/occlusion.c:+39'], reason: 'Changes the occlusion test.' }, run);
  assert.equal(ok.recorded, true);
  const call = (args) => tools.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'yes', lineIds: ['PR-112:firmware/occlusion.c:+39'], reason: 'r', ...args }, run);
  await assert.rejects(call({ lineIds: ['PR-112:firmware/occlusion.c:+99'] }), /Not lines get_diff showed/);
  await assert.rejects(call({ lineIds: [] }), /at least one changed/);
  await assert.rejects(call({ lineIds: ['PR-112:firmware/occlusion.c:=40'] }), /at least one changed/); // context lines only
  await assert.rejects(call({ riskControl: 'PROV-1' }), /not a risk control of PROV-1/); // the requirement itself
  await assert.rejects(call({ riskControl: 'PROV-5' }), /PROV-5 is not a risk control of PROV-1/);
  await assert.rejects(call({ changeId: 'PR-118', lineIds: [] }), /This run is about PR-112/);
  await assert.rejects(tools.record_safety_call.run({ changeId: 'PR-101', riskControl: 'PROV-2', touches: 'no', lineIds: [], reason: 'r' }, ctx()), /no stored diff/);
  const unclear = await tools.record_safety_call.run({ changeId: 'PR-101', riskControl: 'PROV-2', touches: 'unclear', lineIds: [], reason: 'No diff.' }, ctx());
  assert.equal(unclear.recorded, true);
  assert.equal('cite' in ok, false); // no token of its own: claims cite the diff lines
});

test('get_diff shows at most 20 lines and stays under the runtime cut; only shown lines can be cited (#21)', async () => {
  const { HISTORY: H, withKeys: wk } = await import('../lib/sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const h = wk(H, keys);
  const long = Array.from({ length: 50 }, (_, i) => ['+', i + 1, `x = ${'y'.repeat(300)};`]);
  const big = { ...h, changes: h.changes.map((c) => (c.id === 'PR-112' ? { ...c, diff: [{ path: `src/${'deep/'.repeat(40)}a.c`, lines: long }] } : c)) };
  const tools = makeTools(makeFakes({ history: big, config, graph }));
  const r = await tools.get_diff.run({ changeId: 'PR-112' }, ctx());
  assert.equal(r.files[0].lines.length, 20);
  assert.equal(r.linesNotShown, 30);
  assert.ok(JSON.stringify(r).length < 8000, `${JSON.stringify(r).length} chars`);
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  const shownId = r.files[0].lines[0].id;
  assert.ok(shownId.length <= 300);
  assert.equal((await tools.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'yes', lineIds: [shownId], reason: 'r' }, run)).recorded, true);
  const hidden = shownId.replace(/\+1$/, '+45');
  await assert.rejects(tools.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'yes', lineIds: [hidden], reason: 'r' }, run), /Not lines get_diff showed/);
});

test('get_diff reads a Bitbucket change diff posted by Pipelines, and only for Bitbucket changes (#21)', async () => {
  const { HISTORY: H, withKeys: wk } = await import('../lib/sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const h = wk(H, keys);
  const bb = { id: 'ws/pump-PR-4', origin: 'bitbucket', title: 'x', issueKeys: ['PROV-2'], commits: [], approvals: [] };
  const files = [{ path: 'firmware/occlusion.c', lines: [['+', 39, 'if (slope > LIMIT) {']] }];
  const posted = { files, truncated: true, paths: ['firmware/occlusion.c', 'docs/x.md'], commit: 'bbbbbbb2222' };
  const bbChange = { ...bb, commits: [{ sha: 'aaaaaaa1111', date: '2026-11-01T00:00:00Z' }, { sha: 'bbbbbbb2222', date: '2026-11-02T00:00:00Z' }] };
  const diffs = { 'ws/pump-PR-4': posted, 'PR-101': posted }; // PR-101 is sample data: its own (missing) diff wins
  const tools = makeTools(makeFakes({ history: { ...h, changes: [...h.changes, bbChange] }, config, graph, diffs }));
  const r = await tools.get_diff.run({ changeId: 'ws/pump-PR-4' }, ctx());
  assert.equal(r.available, true);
  assert.equal(r.files[0].lines[0].id, 'ws/pump-PR-4:firmware/occlusion.c:+39');
  assert.match(r.diffCut, /first part/);
  assert.deepEqual(r.allFiles, ['firmware/occlusion.c', 'docs/x.md']);
  assert.equal((await tools.get_diff.run({ changeId: 'PR-101' }, ctx())).available, false);

  // A diff from an older push is not shown, and the safety call can only be unclear.
  const stale = makeTools(makeFakes({ history: { ...h, changes: [...h.changes, bbChange] }, config, graph, diffs: { 'ws/pump-PR-4': { ...posted, commit: 'aaaaaaa1111' } } }));
  const s = await stale.get_diff.run({ changeId: 'ws/pump-PR-4' }, ctx());
  assert.equal(s.available, false);
  assert.match(s.note, /next Pipelines run/);
});

test('write prechecks: a rule refusal returns its reason, a Jira error is rethrown (fails closed), a valid call goes ahead', async () => {
  const tools = makeTools(fakeDeps());
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  assert.match(await tools.request_qualified_review.precheck({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'B' }, run), /no open approval gap on a Class B/);
  assert.equal(await tools.request_qualified_review.precheck({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'C' }, run), undefined);
  assert.match(await tools.create_test_task.precheck({ testKey: 'PROV-6', changeId: 'PR-112' }, run), /PROV-6 is not a test linked/);
  assert.equal(await tools.create_test_task.precheck({ testKey: 'PROV-3', changeId: 'PR-112' }, run), undefined);
  assert.match(await tools.create_test_task.precheck({ testKey: 'PROV-3', changeId: 'PR-118' }, run), /This run is about PR-112/);
  const down = makeTools({ ...fakeDeps(), trace: async () => { throw new Error('Jira 503'); } });
  await assert.rejects(down.create_test_task.precheck({ testKey: 'PROV-3', changeId: 'PR-112' }, run), /Jira 503/);
  // The same rules still hold in run(), after approval.
  await assert.rejects(tools.request_qualified_review.run({ requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'B' }, run), /no open approval gap/);
});

test('write prechecks never write and give the same answer when run twice', async () => {
  const noWrite = () => { throw new Error('a precheck must not write'); };
  const tools = makeTools({ ...fakeDeps(), addComment: noWrite, createTask: noWrite, ensureLink: noWrite, memo: { get: noWrite, set: noWrite } });
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  for (const [tool, args] of [['request_qualified_review', { requirementKey: 'PROV-1', changeId: 'PR-112', riskClass: 'C' }], ['create_test_task', { testKey: 'PROV-6', changeId: 'PR-112' }]]) {
    const first = await tools[tool].precheck(args, run);
    assert.equal(await tools[tool].precheck(args, run), first, tool);
  }
});

test('safety call: "no" is refused unless the whole diff was shown; changed lines come first (#77)', async () => {
  const { HISTORY: H, withKeys: wk } = await import('../lib/sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const h = wk(H, keys);
  // 25 context lines, then the one changed line that matters: it must still be shown.
  const lines = [...Array.from({ length: 25 }, (_, i) => ['=', i + 1, `ctx ${i}`]), ['+', 26, 'motor_stop_disabled = 1;']];
  const big = { ...h, changes: h.changes.map((c) => (c.id === 'PR-112' ? { ...c, diff: [{ path: 'a.c', lines }] } : c)) };
  const tools = makeTools(makeFakes({ history: big, config, graph }));
  const r = await tools.get_diff.run({ changeId: 'PR-112' }, ctx());
  const shown = r.files[0].lines;
  assert.equal(shown.length, 20);
  assert.ok(shown.some((l) => l.id === 'PR-112:a.c:+26'), 'the changed line is shown even after 25 context lines');
  assert.deepEqual(shown.map((l) => l.n), [...shown.map((l) => l.n)].sort((a, b) => a - b)); // still in diff order
  assert.equal(r.linesNotShown, 6);
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  const call = (touches) => tools.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches, lineIds: ['PR-112:a.c:+26'], reason: 'r' }, run);
  await assert.rejects(call('no'), /Only part of PR-112's diff was shown \(6 lines left out\)/);
  assert.equal((await call('yes')).recorded, true); // a shown line that touches it is enough for yes
  // The sample diff fits: "no" is accepted there.
  const small = makeTools(makeFakes({ history: h, config, graph }));
  assert.equal((await small.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'no', lineIds: ['PR-112:firmware/occlusion.c:+39'], reason: 'r' }, run)).recorded, true);
});

test('safety call: "no" is refused when the stored Bitbucket diff was cut (#77)', async () => {
  const { HISTORY: H, withKeys: wk } = await import('../lib/sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const h = wk(H, keys);
  const bb = { id: 'ws/r-PR-4', origin: 'bitbucket', title: 'x', issueKeys: ['PROV-2'], commits: [{ sha: 'bbbbbbb2222', date: '2026-11-02T00:00:00Z' }], approvals: [] };
  const diffs = { 'ws/r-PR-4': { files: [{ path: 'a.c', lines: [['+', 1, 'x']] }], truncated: true, paths: ['a.c', 'b.c'], commit: 'bbbbbbb2222' } };
  const t = makeTools(makeFakes({ history: { ...h, changes: [...h.changes, bb] }, config, graph, diffs }));
  const run = { ...ctx(), input: { changeId: 'ws/r-PR-4', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  await assert.rejects(t.record_safety_call.run({ changeId: 'ws/r-PR-4', riskControl: 'PROV-2', touches: 'no', lineIds: ['ws/r-PR-4:a.c:+1'], reason: 'r' }, run), /the stored diff was cut/);
});

test('get_change points to get_diff instead of saying the diff is not available', async () => {
  const r = await makeTools(fakeDeps()).get_change.run({ changeId: 'PR-112' }, ctx());
  assert.equal('diff' in r, false);
  assert.match(makeTools(fakeDeps()).get_change.description, /use get_diff/);
});

test('safety call: "no" is refused when a shown line was shortened, or when only changed lines fit (#77)', async () => {
  const { HISTORY: H, withKeys: wk } = await import('../lib/sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const h = wk(H, keys);
  const run = { ...ctx(), input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' } };
  const withDiff = (lines) => makeTools(makeFakes({ history: { ...h, changes: h.changes.map((c) => (c.id === 'PR-112' ? { ...c, diff: [{ path: 'a.c', lines }] } : c)) }, config, graph }));
  const long = withDiff([['+', 1, `x = 1; // ${'y'.repeat(200)} motor_stop disabled`]]);
  await assert.rejects(long.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'no', lineIds: ['PR-112:a.c:+1'], reason: 'r' }, run), /1 long lines shortened/);
  const many = withDiff(Array.from({ length: 25 }, (_, i) => ['+', i + 1, `l${i}`]));
  const r = await many.get_diff.run({ changeId: 'PR-112' }, ctx());
  assert.equal(r.files[0].lines.length, 20);
  assert.equal(r.files[0].lines.every((l) => l.kind === '+'), true);
  assert.equal('cut' in r.files[0].lines[0], false); // the internal flag is not shown to the model
  await assert.rejects(many.record_safety_call.run({ changeId: 'PR-112', riskControl: 'PROV-2', touches: 'no', lineIds: ['PR-112:a.c:+1'], reason: 'r' }, run), /5 lines left out/);
});
