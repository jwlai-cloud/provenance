import test from 'node:test';
import assert from 'node:assert/strict';
import { signoffState, signoffLabel, SIGNOFF } from './signoffState.js';

const so = { version: 4, sha256: 'abc', by: 'Dana', bodyKept: true };

test('signoffState: none, unchanged, changed, or could not verify', () => {
  assert.equal(signoffState(null, { version: 4, sha256: 'abc' }), SIGNOFF.NONE);
  assert.equal(signoffState(so, { version: 4, sha256: 'abc' }), SIGNOFF.UNCHANGED);
  assert.equal(signoffState(so, { version: 5, sha256: 'abc' }), SIGNOFF.CHANGED);
  assert.equal(signoffState(so, { version: 4, sha256: 'def' }), SIGNOFF.CHANGED);
  for (const unreadable of [null, undefined, {}, { version: 4 }]) assert.equal(signoffState(so, unreadable), SIGNOFF.UNVERIFIED);
});

test('signoffLabel never says unchanged unless the page was verified', () => {
  assert.equal(signoffLabel({ signoff: null, signoffState: SIGNOFF.NONE }), 'not signed off');
  assert.match(signoffLabel({ signoff: so, signoffState: SIGNOFF.UNCHANGED }), /unchanged; a copy was kept/);
  assert.match(signoffLabel({ signoff: so, signoffState: SIGNOFF.CHANGED }), /changed since sign-off/);
  assert.match(signoffLabel({ signoff: so, signoffState: SIGNOFF.UNVERIFIED }), /could not be read/);
  // An older server reply without signoffState: a sign-off is not assumed unchanged.
  assert.match(signoffLabel({ signoff: so }), /could not be read/);
  assert.equal(signoffLabel({}), 'not signed off');
});

test('index.js uses the tested recordStatus and logs its errors (a missing import once emptied the list)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /from '\.\/lib\/recordStatus\.js'/);
  assert.doesNotMatch(src, /recordStatus\([^)]*\)\.catch\(\(\) => \[\]\)/); // nowhere hidden
});
