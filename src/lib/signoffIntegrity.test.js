import test from 'node:test';
import assert from 'node:assert/strict';
import { generatedMark, editedAfterGeneration, checkSignoff, alreadySigned } from './signoffIntegrity.js';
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
  assert.match(checkSignoff({ stored: signoff, shown: { ...signoff, sha256: 'forged' }, copy }).problems.join(), /project settings is missing or does not match/);
  assert.match(checkSignoff({ stored: signoff, shown: undefined, copy }).problems.join(), /project settings is missing or does not match/);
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
  assert.match(signoffLabel(r), /missing or does not match the one Provenance kept/);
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

test('a property-only sign-off on a record made since this change is never trusted (no laundering via regenerate)', () => {
  const forged = { ...signoff, by: 'Mallory' };
  const r = checkSignoff({ stored: undefined, shown: forged, copy: null, hasMark: true });
  assert.match(r.problems.join(), /not one Provenance kept/);
  // An older record (no mark) is shown, with a note saying so.
  const old = checkSignoff({ stored: undefined, shown: signoff, copy: null, hasMark: false });
  assert.deepEqual(old.problems, []);
  assert.match(old.notes.join(), /before sign-offs were kept/);
});

test('recordStatus: a forged property sign-off after regenerate shows could-not-verify; the legacy note is shown', async () => {
  const config = { records: { '2.3': { pageId: '7' } }, signoffs: { '2.3': { ...signoff, by: 'Mallory' } } };
  const getPage = async () => page;
  const [forged] = await recordStatus(config, { getPage, hash: sha, getStored: async () => ({ mark: generatedMark(page, sha) }) });
  assert.equal(forged.signoffState, 'unverified');
  assert.match(signoffLabel(forged), /not one Provenance kept/);
  const [legacy] = await recordStatus(config, { getPage, hash: sha, getStored: async () => ({}) });
  assert.equal(legacy.signoffState, 'unchanged');
  assert.match(signoffLabel(legacy), /before sign-offs were kept in Forge storage/);
  // Kept sign-off unreadable and nothing in the property: not "not signed off", and no crash.
  const [unknown] = await recordStatus({ records: { '2.3': { pageId: '7' } } }, { getPage, hash: sha, getStored: async () => { throw new Error('down'); } });
  assert.equal(unknown.signoffState, 'unverified');
  assert.match(signoffLabel(unknown), /the sign-off, but the kept sign-off could not be read/);
});

test('alreadySigned: only a kept sign-off that matches the live page', () => {
  const hash = sha(page.storage);
  assert.equal(alreadySigned(signoff, page, hash), true);
  assert.equal(alreadySigned(undefined, page, hash), false); // the property is never enough
  assert.equal(alreadySigned({ ...signoff, version: 2 }, page, hash), false);
  assert.equal(alreadySigned(signoff, page, 'other'), false);
});

test('the label says when the edit check was not available', () => {
  assert.match(signoffLabel({ signoffState: 'unchanged', signoff: { by: 'Dana', editedAfterGeneration: null } }), /were not checked/);
});

test('index.js: signOff never copies the property into Forge storage; regenerate deletes the kept sign-off first', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const block = (name) => src.split(/\nresolver\.define\(/).find((b) => b.startsWith(`'${name}'`));
  assert.doesNotMatch(block('signOff'), /kvs\.set\(signoffStoreKey\(projectKey, release\), live\)/);
  const gen = block('generateRecord');
  assert.ok(gen.indexOf('kvs.delete(signoffStoreKey') < gen.indexOf('saveConfig('), 'kept sign-off deleted before the config is saved');
});
