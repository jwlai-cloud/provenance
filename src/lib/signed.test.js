import test from 'node:test';
import assert from 'node:assert/strict';
import { signedCopy, isSignedCopy, signedBodyKey, MAX_SIGNED_BODY } from './signed.js';
import { sha } from './webhook.js';

const page = { id: '123', version: 4, storage: '<h1>Record</h1><p>PR-112</p>' };
const signoff = { pageId: '123', version: 4, sha256: sha(page.storage) };

test('a small signed body is kept with its hash, and matches the sign-off', () => {
  const copy = signedCopy(page);
  assert.deepEqual(copy, { pageId: '123', version: 4, sha256: signoff.sha256, storage: page.storage });
  assert.equal(isSignedCopy(copy, signoff), true);
});

test('a body over the limit is not kept', () => {
  assert.equal(signedCopy({ ...page, storage: 'x'.repeat(MAX_SIGNED_BODY + 1) }), null);
  assert.ok(signedCopy({ ...page, storage: 'x'.repeat(MAX_SIGNED_BODY) }));
});

test('a copy that was changed, or belongs to another version, is not the signed body', () => {
  const copy = signedCopy(page);
  assert.equal(isSignedCopy({ ...copy, storage: `${copy.storage} ` }, signoff), false);
  assert.equal(isSignedCopy(copy, { ...signoff, version: 5 }), false);
  assert.equal(isSignedCopy(copy, { ...signoff, sha256: 'other' }), false);
  assert.equal(isSignedCopy(null, signoff), false);
});

test('the storage key is a hash: release names can hold any characters', () => {
  const k = signedBodyKey('PROV', 'release 2.3 / hotfix', '123', 4);
  assert.match(k, /^signed:[0-9a-f]{64}$/);
  assert.notEqual(k, signedBodyKey('PROV', 'release 2.3 / hotfix', '123', 5));
});
