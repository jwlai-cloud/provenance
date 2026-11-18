import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyCap, DEFAULT_DAILY_CAP } from './cap.js';

const quiet = () => {};

test('dailyCap reads LLM_DAILY_CAP, 0 included', () => {
  assert.equal(dailyCap({ LLM_DAILY_CAP: '0' }, quiet), 0);
  assert.equal(dailyCap({ LLM_DAILY_CAP: ' 7 ' }, quiet), 7);
  assert.equal(dailyCap({ LLM_DAILY_CAP: '1000' }, quiet), 1000);
});

test('dailyCap keeps the default when the variable is missing', () => {
  for (const v of [undefined, '', ' ']) assert.equal(dailyCap({ LLM_DAILY_CAP: v }, quiet), DEFAULT_DAILY_CAP);
});

test('dailyCap refuses anything but a whole number up to 1000, and warns', () => {
  for (const v of ['-1', '2.5', 'ten', 'O', '0x10', '1e3', '1e20', '1001']) {
    const warnings = [];
    assert.equal(dailyCap({ LLM_DAILY_CAP: v }, (m) => warnings.push(m)), DEFAULT_DAILY_CAP, v);
    assert.equal(warnings.length, 1, v);
  }
});
