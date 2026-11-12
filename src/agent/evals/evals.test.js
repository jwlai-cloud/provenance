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
  const run = results[0].run;
  assert.deepEqual(run.approvals.map((a) => [a.tool, a.approved]), [['request_qualified_review', false], ['create_test_task', true]]);
});
