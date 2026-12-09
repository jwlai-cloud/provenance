import test from 'node:test';
import assert from 'node:assert/strict';
import { recordStatus } from './recordStatus.js';

const hash = (s) => `h:${s}`;
const config = {
  records: { '2.2': { pageId: 'p2' }, '2.3': { pageId: 'p3' }, '2.4': { pageId: 'p4' }, '2.5': { pageId: 'p5' }, '2.6': { pageId: 'p6' } },
  signoffs: {
    '2.2': { pageId: 'p2', version: 3, sha256: 'h:body', by: 'Dana' },
    '2.3': { pageId: 'p3', version: 3, sha256: 'h:body', by: 'Dana' },
    '2.4': { pageId: 'p4', version: 3, sha256: 'h:body', by: 'Dana' },
    '2.5': { pageId: 'p5', version: 3, sha256: 'h:', by: 'Dana' },
  },
};
const pages = { p2: { version: 3, storage: 'body' }, p3: { version: 4, storage: 'edited' }, p5: { version: 3, storage: '' } };
const getPage = async (id) => {
  if (!pages[id]) throw new Error(`page ${id} not found`);
  return pages[id];
};

test('recordStatus: unchanged, changed, could not verify (unreadable or no body), not signed off', async () => {
  const byRelease = Object.fromEntries((await recordStatus(config, { getPage, hash })).map((r) => [r.release, r]));
  assert.equal(byRelease['2.2'].signoffState, 'unchanged');
  assert.equal(byRelease['2.3'].signoffState, 'changed');
  assert.equal(byRelease['2.3'].changedSinceSignoff, true);
  assert.equal(byRelease['2.4'].signoffState, 'unverified'); // the page can't be read
  assert.match(byRelease['2.4'].error, /not found/);
  assert.equal(byRelease['2.4'].changedSinceSignoff, false);
  assert.equal(byRelease['2.5'].signoffState, 'unverified'); // no body: not hashed as '' and called a match
  assert.equal(byRelease['2.6'].signoffState, 'none');
  assert.deepEqual(await recordStatus({}, { getPage, hash }), []);
});
