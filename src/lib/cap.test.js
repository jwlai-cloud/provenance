import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyCap, DEFAULT_DAILY_CAP } from './cap.js';

test('dailyCap reads LLM_DAILY_CAP, 0 included', () => {
  assert.equal(dailyCap({ LLM_DAILY_CAP: '0' }), 0);
  assert.equal(dailyCap({ LLM_DAILY_CAP: ' 7 ' }), 7);
});

test('dailyCap keeps the default when the variable is missing or not a whole number', () => {
  for (const v of [undefined, '', ' ', '-1', '2.5', 'ten']) assert.equal(dailyCap({ LLM_DAILY_CAP: v }), DEFAULT_DAILY_CAP, String(v));
});
