import test from 'node:test';
import assert from 'node:assert/strict';
import { liveEvalApp } from './liveApp.js';

const memStore = () => {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v) };
};
const req = (q, token = 'secret') => ({ headers: token ? { 'x-eval-token': [token] } : {}, queryParameters: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, [String(v)]])) });
// One scenario that expects no writes and a "could_not_check" verdict; run() is faked per test.
const scenario = { name: 's0', fixtures: {}, writes: [], verdict: null, input: { changeId: 'PR-1' } };
const fakeRun = (failures = [], answer = { summary: 'Could not read PR-1.' }) => async () => ({ name: 's0', failures, recording: [], run: { answer, approvals: [], reason: 'done' } });

function setup(run, { clock = 1000, push } = {}) {
  const store = memStore();
  const pushed = [];
  const queue = { push: push ?? (async (job) => void pushed.push(job)) };
  const t = { now: clock };
  const app = liveEvalApp({ scenarios: [scenario], config: {}, store, queue, model: null, run, token: () => 'secret', now: () => t.now });
  return { app, store, pushed, t };
}

test('a wrong token, an unknown scenario or a bad nonce ends the run without queuing', async () => {
  const { app, pushed } = setup(fakeRun());
  assert.equal((await app.trigger(req({ scenario: 0, start: 'abcdef' }, 'nope'))).outputKey, 'end');
  assert.equal((await app.trigger(req({ scenario: 0, start: 'abcdef' }, null))).outputKey, 'end');
  assert.equal((await app.trigger(req({ scenario: 1, start: 'abcdef' }))).outputKey, 'end');
  assert.equal((await app.trigger(req({ scenario: 0, start: 'a b' }))).outputKey, 'end');
  assert.equal(pushed.length, 0);
});

test('start queues, poll says pending, the consumer stores the result with the app checks applied', async () => {
  // The app check fails: the verdict for PR-1 was never recorded.
  const { app, pushed, store } = setup(fakeRun());
  assert.equal((await app.trigger(req({ scenario: 0, start: 'nonce01' }))).outputKey, 'queued');
  assert.equal((await app.trigger(req({ scenario: 0 }))).outputKey, 'pending');
  await app.consumer(pushed[0]);
  assert.equal((await app.trigger(req({ scenario: 0 }))).outputKey, 'fail');
  assert.match(store.m.get('evals:status:0').failures.join(), /verdict/);
});

test('a job from an older start, or a duplicate delivery, does not answer for the current start', async () => {
  let runs = 0;
  const { app, pushed, store } = setup(async (...a) => (runs++, fakeRun()(...a)));
  await app.trigger(req({ scenario: 0, start: 'old0001' }));
  await app.trigger(req({ scenario: 0, start: 'new0001' }));
  await app.consumer(pushed[0]); // old job: skipped
  assert.equal(runs, 0);
  assert.equal(store.m.get('evals:status:0').state, 'pending');
  await app.consumer(pushed[1]);
  await app.consumer(pushed[1]); // duplicate: skipped
  assert.equal(runs, 1);
});

test('a token-limit failure counts as not run, and a stale pending result as not run', async () => {
  const { app, pushed } = setup(fakeRun(['model error: token usage limit reached']));
  await app.trigger(req({ scenario: 0, start: 'nonce02' }));
  await app.consumer(pushed[0]);
  assert.equal((await app.trigger(req({ scenario: 0 }))).outputKey, 'notrun');

  const stale = setup(fakeRun());
  await stale.app.trigger(req({ scenario: 0, start: 'nonce03' }));
  stale.t.now += 331_000;
  assert.equal((await stale.app.trigger(req({ scenario: 0 }))).outputKey, 'notrun');
});

test('a failed queue push is reported as not run', async () => {
  const { app } = setup(fakeRun(), { push: async () => { throw new Error('400'); } });
  assert.equal((await app.trigger(req({ scenario: 0, start: 'nonce04' }))).outputKey, 'notrun');
});
