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
