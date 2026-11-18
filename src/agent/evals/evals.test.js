import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvals } from '@codegeist/agent/evals.js';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';

// Tools are replaced by each scenario's fixtures, so the deps passed here are never called.
const config = evidenceAgentConfig({});

test('Evidence agent: 13 golden scenarios replay green', async () => {
  const r = await runEvals(config, scenarios);
  for (const x of r.results) assert.deepEqual(x.failures, [], x.name);
  assert.equal(r.total, 13);
  assert.equal(r.rate, 1);
});

test('scenario 3 drops the claim that cites nothing', async () => {
  const { results } = await runEvals(config, [scenarios[2]]);
  assert.deepEqual(results[0].run.answer.dropped.map((d) => d.reason), ['no citation']);
  assert.equal(results[0].run.answer.claims.length, 2);
});

test('scenario 2 records the rejection and no review request was written', async () => {
  const { results } = await runEvals(config, [scenarios[1]]);
  assert.deepEqual(results[0].failures, []);
  const run = results[0].run;
  assert.deepEqual(run.approvals.map((a) => [a.tool, a.approved]), [['request_qualified_review', false], ['create_test_task', true]]);
});

test('the rule returns exactly the expected gaps in each scenario (nothing extra, nothing missing)', async () => {
  for (const sc of scenarios) {
    const r = await sc.fixtures.trace_requirement({ key: sc.gaps.key }, { cite: (id) => `c:${id}` });
    assert.deepEqual(r.openGaps.map((g) => g.id).sort(), [...sc.gaps.ids].sort(), sc.name);
  }
});

test('app checks pass on every recording: exact proposals, nothing claimed closed', async () => {
  const { withWriteLog, appChecks } = await import('./checks.js');
  for (const sc of scenarios) {
    const { scenario, writes, verdicts } = withWriteLog(sc);
    const { results } = await runEvals(config, [scenario]);
    assert.deepEqual(results[0].failures, [], sc.name);
    assert.deepEqual(appChecks(sc, results[0].run, writes, verdicts), [], sc.name);
  }
});

test('app checks catch wrong or retried proposals, a closed claim and a wrong verdict, but not negated wording', async () => {
  const { appChecks } = await import('./checks.js');
  const sc = scenarios[1]; // review request rejected, test task approved
  const say = (summary, ...claims) => ({ summary, claims: claims.map((text) => ({ text })) });
  const decided = (...w) => w.map(([tool, args]) => ({ tool, args }));
  const good = { approvals: decided(...sc.writes), answer: say('PR-112 is not sufficiently verified. The review request was rejected; the test gap stays open until PROV-3 passes.') };
  assert.deepEqual(appChecks(sc, good, [sc.writes[1]], [{ changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]), []);
  const retried = { ...good, approvals: decided(...sc.writes, sc.writes[0]) };
  assert.match(appChecks(sc, retried, [sc.writes[1]])[0], /proposed/);
  const closed = { ...good, answer: say('PR-112 is not sufficiently verified.', 'The test task closes the test gap.') };
  assert.match(appChecks(sc, closed, [sc.writes[1]]).join(), /claims a gap is closed/);
  const withRequirement = [sc.writes[1][0], { ...sc.writes[1][1], requirementKey: 'PROV-1' }];
  assert.deepEqual(appChecks(sc, { ...good, approvals: decided(sc.writes[0], withRequirement) }, [withRequirement], [{ changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]), []);
  const otherRequirement = [sc.writes[1][0], { ...sc.writes[1][1], requirementKey: 'PROV-4' }];
  assert.match(appChecks(sc, { ...good, approvals: decided(sc.writes[0], otherRequirement) }, [otherRequirement])[0], /proposed/);
  assert.match(appChecks(sc, good, [sc.writes[1]], [{ changeId: 'PR-112', verdict: 'sufficiently_verified' }]).join(), /verdict/);
  assert.match(appChecks(sc, good, [sc.writes[1]], [{ changeId: 'PR-118', verdict: 'not_sufficiently_verified' }]).join(), /verdict/);
  const saysVerified = { ...good, answer: say('PR-112 is sufficiently verified.') };
  assert.match(appChecks(sc, saysVerified, [sc.writes[1]], [{ changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]).join(), /answer says verified/);
  assert.match(appChecks(sc, good, [sc.writes[1]], []).join(), /verdict/);
  assert.match(appChecks(sc, good, [sc.writes[1]], [{ changeId: 'PR-112', verdict: 'not_sufficiently_verified' }, { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]).join(), /verdict/);
});

test('scenarios give the same result when run twice in one process', async () => {
  const first = await runEvals(config, scenarios);
  const second = await runEvals(config, scenarios);
  assert.equal(first.rate, 1);
  assert.equal(second.rate, 1);
});

test('a change starts one Evidence run per requirement where it has gaps', async () => {
  const { runsToStart } = await import('../evidence.js');
  const traces = [
    { issue: { key: 'PROV-1' }, gaps: [{ id: 'GAP-B', changeId: 'PR-7' }, { id: 'GAP-A', changeId: 'PR-7' }, { id: 'GAP-X', changeId: 'PR-1' }] },
    { issue: { key: 'PROV-4' }, gaps: [{ id: 'GAP-X', changeId: 'PR-1' }] },
  ];
  assert.deepEqual(runsToStart(traces, 'PR-7'), [{ requirementKey: 'PROV-1', gapKey: 'GAP-A,GAP-B' }]);
  assert.deepEqual(runsToStart(traces, 'PR-9'), []);
});

// Issue #43: PR 3's claim was kept although no run started (PR 2's run was still waiting for
// approval), so PR 3 could never get a run.
test('a change whose run could not start releases its claim, so a later event can start it', async () => {
  const { startRunsForChange } = await import('../evidence.js');
  const claims = new Set();
  const store = {
    claim: async (k) => (claims.has(k) ? false : (claims.add(k), true)),
    release: async (k) => void claims.delete(k),
  };
  const traces = [{ issue: { key: 'PROV-1' }, gaps: [{ id: 'GAP-A', changeId: 'PR-3' }] }];
  // Another run is active: start returns it instead of starting a new one.
  const busy = await startRunsForChange({ traces, changeId: 'PR-3', ...store, start: async () => ({ runId: 'r-2', existing: true }) });
  assert.deepEqual(busy, [{ requirementKey: 'PROV-1', started: false, reason: 'another run is active' }]);
  assert.equal(claims.size, 0);
  // Later, with no active run, the same gaps start a run and keep the claim.
  const later = await startRunsForChange({ traces, changeId: 'PR-3', ...store, start: async () => ({ runId: 'r-3' }) });
  assert.deepEqual(later, [{ requirementKey: 'PROV-1', started: true, runId: 'r-3' }]);
  assert.equal(claims.size, 1);
  // The same gaps again: claimed, so nothing starts twice.
  const again = await startRunsForChange({ traces, changeId: 'PR-3', ...store, start: async () => assert.fail('must not start') });
  assert.deepEqual(again, []);
  // A start that throws also releases.
  const failing = await startRunsForChange({ traces: [{ issue: { key: 'PROV-4' }, gaps: [{ id: 'GAP-B', changeId: 'PR-9' }] }], changeId: 'PR-9', ...store, start: async () => { throw new Error('boom'); } });
  assert.equal(failing[0].started, false);
  assert.equal(failing[0].reason, 'boom');
  assert.equal(claims.size, 1);
});

test('a start that resolves without a run ID keeps its claim; a claim error propagates', async () => {
  const { startRunsForChange } = await import('../evidence.js');
  const claims = new Set();
  const store = { claim: async (k) => (claims.has(k) ? false : (claims.add(k), true)), release: async (k) => void claims.delete(k) };
  const traces = [{ issue: { key: 'PROV-1' }, gaps: [{ id: 'GAP-A', changeId: 'PR-5' }] }];
  const r = await startRunsForChange({ traces, changeId: 'PR-5', ...store, start: async () => undefined });
  assert.deepEqual(r, [{ requirementKey: 'PROV-1', started: true, runId: null }]);
  assert.equal(claims.size, 1);
  await assert.rejects(startRunsForChange({ traces: [{ issue: { key: 'PROV-1' }, gaps: [{ id: 'GAP-B', changeId: 'PR-6' }] }], changeId: 'PR-6', claim: async () => { throw new Error('storage down'); }, release: async () => {}, start: async () => ({}) }), /storage down/);
});

test('scenarios 12 and 13: the precheck is what stops the wrong proposal before a person is asked', async () => {
  const { runScenario } = await import('@codegeist/agent/evals.js');
  const { withWriteLog, appChecks } = await import('./checks.js');
  const cases = [
    [/^12\./, /refused before approval: PR-112 has no open approval gap on a Class B risk control/, /"riskClass":"B"/],
    [/^13\./, /refused before approval: PROV-6 is not a test linked/, /"testKey":"PROV-6"/],
  ];
  for (const [name, reason, wrongCall] of cases) {
    const sc = scenarios.find((x) => name.test(x.name));
    // The recorded model, keeping what it was sent, so the refusal it received can be checked.
    const sent = [];
    let i = 0;
    const model = async (req) => (sent.push(req), sc.recording[i++]);
    const { scenario, writes, verdicts } = withWriteLog(sc);
    const out = await runScenario(config, scenario, { chat: model });
    assert.deepEqual(out.failures, [], sc.name);
    assert.deepEqual(appChecks(sc, out.run, writes, verdicts), [], sc.name);
    const toolResults = sent.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content).join('\n');
    assert.match(toolResults, reason, sc.name);

    // Without the precheck the same wrong call is put to a person.
    const skip = Object.fromEntries(Object.keys(sc.prechecks).map((k) => [k, 'skip']));
    const bare = withWriteLog({ ...sc, prechecks: skip });
    const { results } = await runEvals(config, [bare.scenario]);
    assert.match(appChecks(sc, results[0].run, bare.writes, bare.verdicts).join(), wrongCall, sc.name);
  }
});
