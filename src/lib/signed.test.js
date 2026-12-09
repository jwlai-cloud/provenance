import test from 'node:test';
import assert from 'node:assert/strict';
import { signedCopy, isSignedCopy, signedBodyKey, MAX_SIGNED_BYTES } from './signed.js';
import { sha } from './webhook.js';

const page = { id: '123', version: 4, storage: '<h1>Record</h1><p>PR-112</p>' };
const signoff = { pageId: '123', version: 4, sha256: sha(page.storage) };

test('a small signed body is kept with its hash, and matches the sign-off', () => {
  const copy = signedCopy(page);
  assert.deepEqual(copy, { pageId: '123', version: 4, sha256: signoff.sha256, storage: page.storage });
  assert.equal(isSignedCopy(copy, signoff), true);
});

test('the limit is on stored bytes: multi-byte or quote-heavy bodies count more', () => {
  assert.ok(signedCopy({ ...page, storage: 'x'.repeat(200_000) }));
  assert.equal(signedCopy({ ...page, storage: 'x'.repeat(MAX_SIGNED_BYTES) }), null);
  assert.equal(signedCopy({ ...page, storage: '\u8a18'.repeat(100_000) }), null); // 3 bytes each
  assert.equal(signedCopy({ ...page, storage: '"'.repeat(120_000) }), null); // escaped to 2 bytes each
  const kept = signedCopy({ ...page, storage: '\u8a18'.repeat(70_000) });
  assert.ok(Buffer.byteLength(JSON.stringify(kept)) <= MAX_SIGNED_BYTES);
});

test('a copy that was changed, or belongs to another version, is not the signed body', () => {
  const copy = signedCopy(page);
  assert.equal(isSignedCopy({ ...copy, storage: `${copy.storage} ` }, signoff), false);
  assert.equal(isSignedCopy(copy, { ...signoff, version: 5 }), false);
  assert.equal(isSignedCopy(copy, { ...signoff, sha256: 'other' }), false);
  assert.equal(isSignedCopy(null, signoff), false);
});

test('one key per project and release; the parts cannot run together', () => {
  const k = signedBodyKey('PROV', 'release 2.3 / hotfix');
  assert.match(k, /^signed:[0-9a-f]{64}$/);
  assert.notEqual(signedBodyKey('PROV', 'a\nb'), signedBodyKey('PROV\na', 'b'));
  assert.equal(signedBodyKey('PROV', '2.3'), signedBodyKey('PROV', '2.3'));
});
