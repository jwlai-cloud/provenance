import test from 'node:test';
import assert from 'node:assert/strict';
import { isProjectAdmin, isJiraAdmin, supersede, MAX_SUPERSEDED } from './permissions.js';

const perms = (projectAdmin, jiraAdmin) => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: projectAdmin }, ADMINISTER: { havePermission: jiraAdmin } } });

test('project admins and Jira admins may change evidence; nobody else', () => {
  assert.equal(isProjectAdmin(perms(true, false)), true);
  assert.equal(isProjectAdmin(perms(false, true)), true);
  assert.equal(isProjectAdmin(perms(false, false)), false);
  for (const bad of [null, undefined, {}, { permissions: {} }, { permissions: { ADMINISTER_PROJECTS: { havePermission: 'yes' } } }]) assert.equal(isProjectAdmin(bad), bad?.permissions?.ADMINISTER_PROJECTS?.havePermission === 'yes');
  assert.equal(isJiraAdmin(perms(true, false)), false);
  assert.equal(isJiraAdmin(perms(false, true)), true);
});

test('supersede keeps the old sign-off with when and why, and drops the live one', () => {
  const config = { signoffs: { '2.3': { sha256: 'a', by: 'Dana' }, '2.2': { sha256: 'b' } }, other: 1 };
  const next = supersede(config, '2.3', 'record regenerated', 'T1');
  assert.equal(next.signoffs['2.3'], undefined);
  assert.deepEqual(next.signoffs['2.2'], { sha256: 'b' });
  assert.deepEqual(next.supersededSignoffs['2.3'], [{ sha256: 'a', by: 'Dana', supersededAt: 'T1', supersededBy: 'record regenerated' }]);
  assert.equal(next.other, 1);
  assert.equal(supersede(next, '2.3', 'again'), next); // nothing live to supersede
});

test('supersede keeps only the last 10 per release', () => {
  let config = {};
  for (let i = 0; i < MAX_SUPERSEDED + 3; i++) config = supersede({ ...config, signoffs: { r: { n: i } } }, 'r', 'x', `T${i}`);
  assert.equal(config.supersededSignoffs.r.length, MAX_SUPERSEDED);
  assert.equal(config.supersededSignoffs.r[0].n, 3);
});

test('every resolver in index.js that writes evidence checks the user first', async () => {
  // index.js imports Forge packages, so it can't be loaded here: check its source, resolver by resolver.
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const blocks = src.split(/\nresolver\.define\(/).slice(1).map((b) => b.split(/\n\}\);\n/)[0]);
  const writes = /saveHistory\(|saveConfig\(|upsertPage\(|demoSetup\(|demoIssues\(|demoHistory\(|kvs\.set\(signedBodyKey/;
  const checks = /requireProjectAdmin\(|requireJiraAdmin\(|bitbucketSetup\(/; // bitbucketSetup checks Jira admin itself
  const unguarded = blocks.filter((b) => writes.test(b) && !checks.test(b)).map((b) => b.slice(1, b.indexOf("'", 1)));
  assert.deepEqual(unguarded, []);
  // The check comes before the write in each guarded resolver.
  for (const b of blocks.filter((x) => writes.test(x) && checks.test(x))) assert.ok(b.search(checks) < b.search(writes), b.slice(0, 40));
});
