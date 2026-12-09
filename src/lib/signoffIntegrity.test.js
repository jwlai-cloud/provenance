import test from 'node:test';
import assert from 'node:assert/strict';
import { generatedMark, editedAfterGeneration, checkSignoff } from './signoffIntegrity.js';
import { signedCopy } from './signed.js';
import { recordStatus } from './recordStatus.js';
import { signoffLabel } from './signoffState.js';
import { sha } from './webhook.js';

const page = { id: '7', version: 3, storage: '<p>record</p>' };

test('a page edited after Provenance generated it is flagged at sign-off', () => {
  const mark = generatedMark(page, sha);
  assert.equal(editedAfterGeneration(mark, page, sha), false);
  assert.equal(editedAfterGeneration(mark, { ...page, version: 4, storage: '<p>record, edited</p>' }, sha), true);
  assert.equal(editedAfterGeneration(mark, { ...page, storage: '<p>other</p>' }, sha), true);
  assert.equal(editedAfterGeneration(null, page, sha), null);
});

const signoff = { pageId: '7', version: 3, sha256: sha(page.storage), bodyKept: true, by: 'Dana' };
const copy = signedCopy(page);

test('checkSignoff: the stored sign-off is trusted; a changed project-property copy or kept copy is a problem', () => {
  assert.deepEqual(checkSignoff({ stored: signoff, shown: signoff, copy }).problems, []);
  assert.match(checkSignoff({ stored: signoff, shown: { ...signoff, sha256: 'forged' }, copy }).problems.join(), /project settings does not match/);
  assert.match(checkSignoff({ stored: signoff, shown: undefined, copy }).problems.join(), /project settings does not match/);
  assert.match(checkSignoff({ stored: signoff, shown: signoff, copy: { ...copy, storage: 'x' } }).problems.join(), /kept copy/);
  assert.match(checkSignoff({ stored: signoff, shown: signoff, copy: null }).problems.join(), /kept copy/);
  assert.deepEqual(checkSignoff({ stored: { ...signoff, bodyKept: false }, shown: { ...signoff, bodyKept: false }, copy: null }).problems, []);
  // Signed before this change: shown, with a note, no problem.
  const legacy = checkSignoff({ stored: undefined, shown: signoff, copy: null });
  assert.equal(legacy.signoff, signoff);
  assert.deepEqual(legacy.problems, []);
  assert.equal(checkSignoff({}).signoff, null);
});

test('recordStatus: a forged project-property sign-off is never shown as unchanged', async () => {
  const config = { records: { '2.3': { pageId: '7' } }, signoffs: { '2.3': { ...signoff, by: 'Mallory', sha256: sha('<p>forged</p>') } } };
  const getPage = async () => page;
  const [r] = await recordStatus(config, { getPage, hash: sha, getStored: async () => ({ signoff, copy }) });
  assert.equal(r.signoffState, 'unverified');
  assert.match(signoffLabel(r), /does not match the one Provenance kept/);
  // The trusted sign-off is the stored one.
  assert.equal(r.signoff.by, 'Dana');
  const [ok] = await recordStatus({ ...config, signoffs: { '2.3': signoff } }, { getPage, hash: sha, getStored: async () => ({ signoff, copy }) });
  assert.equal(ok.signoffState, 'unchanged');
  const [failed] = await recordStatus({ ...config, signoffs: { '2.3': signoff } }, { getPage, hash: sha, getStored: async () => { throw new Error('storage down'); } });
  assert.equal(failed.signoffState, 'unverified'); // the kept sign-off can't be read, so it can't be verified
  assert.match(failed.error, /storage down/);
});

test('the label says when the page was edited after generation', () => {
  const r = { signoffState: 'unchanged', signoff: { by: 'Dana', editedAfterGeneration: true } };
  assert.match(signoffLabel(r), /edited after Provenance generated it/);
});
