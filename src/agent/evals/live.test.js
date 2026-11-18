// The live eval path (hub liveEvalHandlers + liveChecks), driven by a recorded model instead of a paid
// one: the app's own checks must still decide pass or fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { liveEvalHandlers } from '@codegeist/agent/evals.js';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';
import { liveChecks } from './checks.js';

const memKvs = () => {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k) };
};
const recorded = (sc) => {
  let i = 0;
  return async () => sc.recording[i++];
};

async function runLive(sc) {
  const kvs = memKvs();
  const jobs = [];
  const evals = liveEvalHandlers({ agentConfig: evidenceAgentConfig({}), scenarios: [sc], chat: recorded(sc), kvs, queue: { push: async (j) => void jobs.push(j) }, checks: liveChecks, token: () => 'secret', log() {} });
  const req = (q) => ({ headers: { 'x-eval-token': ['secret'] }, queryParameters: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, [v]])) });
  assert.equal((await evals.trigger(req({ scenario: '0', start: 'nonce01' }))).outputKey, 'queued');
  await evals.consumer(jobs[0]);
  return kvs.m.get('evals:status:0');
}

test('a recorded scenario passes the live path with the app checks', async () => {
  const status = await runLive(scenarios[0]);
  assert.equal(status.state, 'pass', JSON.stringify(status.failures));
});

test('an app check fails a live scenario the shared checks would pass', async () => {
  // Same recording, but the scenario expects a different verdict: only appChecks can see that.
  const sc = { ...scenarios[0], verdict: scenarios[0].verdict === 'verified' ? 'not verified' : 'verified' };
  const status = await runLive(sc);
  assert.equal(status.state, 'fail');
  assert.match(status.failures.join(), /verdict/);
});
