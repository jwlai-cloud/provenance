import test from 'node:test';
import assert from 'node:assert/strict';
import { isProjectAdmin, isJiraAdmin, supersede, MAX_SUPERSEDED } from './permissions.js';

const perms = (projectAdmin, jiraAdmin) => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: projectAdmin }, ADMINISTER: { havePermission: jiraAdmin } } });

test('project admins and Jira admins may change evidence; nobody else', () => {
  assert.equal(isProjectAdmin(perms(true, false)), true);
  assert.equal(isProjectAdmin(perms(false, true)), true);
  assert.equal(isProjectAdmin(perms(false, false)), false);
  for (const bad of [null, undefined, {}, { permissions: {} }, { permissions: { ADMINISTER_PROJECTS: { havePermission: 'yes' } } }, { permissions: { ADMINISTER: { havePermission: 1 } } }]) assert.equal(isProjectAdmin(bad), false);
  assert.equal(isJiraAdmin(perms(true, false)), false);
  assert.equal(isJiraAdmin(perms(false, true)), true);
});

test('supersede keeps the old sign-off with when, why and who, marks its copy gone, and drops the live one', () => {
  const config = { signoffs: { '2.3': { sha256: 'a', by: 'Dana', bodyKept: true }, '2.2': { sha256: 'b' } }, other: 1 };
  const next = supersede(config, '2.3', { reason: 'record regenerated', by: 'Sam', byAccountId: 'acc-sam', at: 'T1' });
  assert.equal(next.signoffs['2.3'], undefined);
  assert.deepEqual(next.signoffs['2.2'], { sha256: 'b' });
  assert.deepEqual(next.supersededSignoffs['2.3'], [{ sha256: 'a', by: 'Dana', bodyKept: false, supersededAt: 'T1', supersededBy: 'record regenerated', supersededByName: 'Sam', supersededByAccountId: 'acc-sam' }]);
  assert.equal(next.other, 1);
  assert.equal(supersede(next, '2.3', { reason: 'again' }), next); // nothing live to supersede
});

test('supersede keeps at most 30 entries in all, oldest dropped first, and says so', () => {
  let config = {};
  const logs = [];
  for (let i = 0; i < MAX_SUPERSEDED + 5; i++) {
    const r = i % 2 ? 'a' : 'b';
    config = supersede({ ...config, signoffs: { [r]: { n: i } } }, r, { reason: 'x', at: `T${String(i).padStart(3, '0')}` }, (m) => logs.push(m));
  }
  const all = Object.values(config.supersededSignoffs).flat();
  assert.equal(all.length, MAX_SUPERSEDED);
  assert.equal(Math.min(...all.map((e) => e.n)), 5);
  assert.ok(logs.length > 0);
});

test('every resolver in index.js that writes or spends checks the user first', async () => {
  // index.js imports Forge packages, so it can't be loaded here: check its source, resolver by resolver.
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const defines = (src.match(/resolver\.define\(/g) ?? []).length;
  const blocks = src.split(/\nresolver\.define\(/).slice(1).map((b) => b.split(/\n\}\);\n/)[0]);
  assert.equal(blocks.length, defines, 'every resolver.define starts a line, so each one is checked');
  assert.ok(blocks.length >= 15);
  const writes = /saveHistory\(|saveConfig\(|upsertPage\(|demoSetup\(|demoIssues\(|demoHistory\(|bitbucketSetup\(|kvs\.(set|delete)\(|queue\.push\(|startEvidence\(|addComment\(|syncGaps\(/;
  const checks = /await (requireProjectAdmin|requireJiraAdmin)\(|await agent\.(approve|reject)\(/; // the runtime checks canApprove
  const nameOf = (b) => b.match(/^['"]([^'"]+)/)?.[1];
  const unguarded = blocks.filter((b) => writes.test(b) && !checks.test(b)).map(nameOf);
  assert.deepEqual(unguarded, []);
  for (const b of blocks.filter((x) => writes.test(x))) assert.ok(b.search(checks) < b.search(writes), `${nameOf(b)}: check before write`);
});

test('signOff and generateRecord never use config before it is declared (a TDZ error broke sign-off)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  for (const name of ['signOff', 'generateRecord']) {
    const block = src.split(/\nresolver\.define\(/).find((b) => b.startsWith(`'${name}'`));
    const declared = block.search(/const config\b/);
    const firstUse = block.search(/[^.\w]config\./);
    assert.ok(declared >= 0 && (firstUse < 0 || firstUse > declared), `${name}: config used at ${firstUse}, declared at ${declared}`);
  }
});
