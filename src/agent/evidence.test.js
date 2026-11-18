import test from 'node:test';
import assert from 'node:assert/strict';
import { waitingForQueue } from './evidence.js';

test('waitingForQueue only while a run whose pushes all failed is still queued', () => {
  assert.equal(waitingForQueue({ queued: false }, { status: 'queued' }), true);
  assert.equal(waitingForQueue({ queued: false }, { status: 'running' }), false); // the sweep pushed it
  assert.equal(waitingForQueue({ queued: true }, { status: 'queued' }), false);
  assert.equal(waitingForQueue({}, { status: 'queued' }), false); // runs stored before the flag existed
  assert.equal(waitingForQueue(null, null), false);
});

test('safetyCalls keeps only accepted record_safety_call events', async () => {
  const { safetyCalls } = await import('./evidence.js');
  const ok = { kind: 'tool', tool: 'record_safety_call', ok: true, args: { riskControl: 'PROV-2', touches: 'yes', lineIds: ['PR-112:a.c:+1'], reason: 'r' } };
  const trace = [ok, { ...ok, ok: false }, { kind: 'tool', tool: 'get_diff', ok: true, args: {} }, { kind: 'model' }];
  assert.deepEqual(safetyCalls(trace), [{ riskControl: 'PROV-2', touches: 'yes', lineIds: ['PR-112:a.c:+1'], reason: 'r' }]);
  assert.deepEqual(safetyCalls(undefined), []);
});

test('safetyCalls shows one card per risk control: the last accepted call wins', async () => {
  const { safetyCalls } = await import('./evidence.js');
  const call = (touches, rc = 'PROV-2') => ({ kind: 'tool', tool: 'record_safety_call', ok: true, args: { riskControl: rc, touches, lineIds: [], reason: touches } });
  assert.deepEqual(safetyCalls([call('no'), call('yes', 'prov-2'), call('unclear', 'PROV-5')]).map((c) => [c.riskControl, c.touches]), [['PROV-2', 'yes'], ['PROV-5', 'unclear']]);
});
