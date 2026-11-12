import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvals } from '@codegeist/agent/evals.js';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';

// Tools are replaced by each scenario's fixtures, so the deps passed here are never called.
const config = evidenceAgentConfig({});

test('Evidence agent: 10 golden scenarios replay green', async () => {
  const r = await runEvals(config, scenarios);
  for (const x of r.results) assert.deepEqual(x.failures, [], x.name);
  assert.equal(r.total, 10);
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

test('write tools are called with exactly the expected arguments, approved or not', async () => {
  for (const sc of scenarios) {
    const seen = [];
    const fx = Object.fromEntries(Object.entries(sc.fixtures).map(([n, f]) => [n, (args, ctx) => (n.startsWith('request_') || n.startsWith('create_') ? seen.push([n, args]) : 0, f(args, ctx))]));
    await runEvals(config, [{ ...sc, fixtures: fx }]);
    const approved = sc.writes.filter(([n]) => sc.decisions?.[n] !== 'reject');
    assert.deepEqual(seen, approved, sc.name);
  }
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
