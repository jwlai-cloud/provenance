import test from 'node:test';
import assert from 'node:assert/strict';
import { linkOf, withLinks } from './links.js';

test('linkOf: a Markdown link for an https url, inline code otherwise', () => {
  assert.equal(linkOf('PROV-1', 'https://x.atlassian.net/browse/PROV-1'), '[PROV-1](https://x.atlassian.net/browse/PROV-1)');
  assert.equal(linkOf('PR-112', null), '`PR-112`');
  assert.equal(linkOf('PR-112', undefined), '`PR-112`');
  assert.equal(linkOf('PR-9', 'javascript:alert(1)'), '`PR-9`');
  assert.equal(linkOf('PR-9', 'https://a/b c'), '`PR-9`');
  assert.equal(linkOf('PR-9', 'https://a/(b)'), '[PR-9](https://a/%28b%29)');
});

test('withLinks: rows without a url get no url and an inline-code link (the #48 case)', () => {
  const trace = {
    requirement: { key: 'PROV-1', url: 'https://x.atlassian.net/browse/PROV-1', cite: 'c1' },
    changes: [
      { id: 'PR-112', url: null, cite: 'c2', approvals: [{ id: 'PR-112-A1', cite: 'c3' }] },
      { id: 'ws/repo-PR-1', url: 'https://bitbucket.org/ws/repo/pull-requests/1', cite: 'c4' },
    ],
    openGaps: [{ id: 'GAP-1', changeId: 'PR-112', cite: 'c5' }],
    note: 'x',
  };
  const out = withLinks(trace);
  assert.equal(JSON.stringify(out).includes('"url"'), false);
  assert.equal(out.requirement.link, '[PROV-1](https://x.atlassian.net/browse/PROV-1)');
  assert.equal(out.changes[0].link, '`PR-112`');
  assert.equal(out.changes[0].approvals[0].link, '`PR-112-A1`');
  assert.equal(out.changes[1].link, '[ws/repo-PR-1](https://bitbucket.org/ws/repo/pull-requests/1)');
  assert.equal(out.openGaps[0].link, '`GAP-1`');
  assert.equal(out.note, 'x');
});

test('linkOf: ids and urls cannot break out of the link or code span', () => {
  assert.equal(linkOf('a]b`c\\d', null), '`abcd`');
  assert.equal(linkOf('PR-1', 'https://a/"x"'), '`PR-1`');
});

test('withLinks leaves nulls, primitives and non-plain objects alone', () => {
  const d = new Date(0);
  assert.equal(withLinks(null), null);
  assert.equal(withLinks('x'), 'x');
  assert.equal(withLinks(d), d);
  assert.deepEqual(withLinks({ cite: 'c' }), { cite: 'c' }); // no id: no link
});

test('every Rovo read action: no url left, every cited row has a link', async () => {
  const { makeTools } = await import('../agent/tools.js');
  const { fakeDeps } = await import('../agent/fakes.js');
  const { HISTORY, REVIEWER_GROUPS, withKeys } = await import('./sample.js');
  const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
  const graph = { 'PROV-1': { summary: 'Pump stops insulin when the tube is blocked', riskControls: [{ key: 'PROV-2', summary: 'rc', riskClass: 'C', tests: ['PROV-3'] }] } };
  const tools = makeTools(fakeDeps({ history: withKeys(HISTORY, keys), config: { reviewerGroups: REVIEWER_GROUPS }, graph }));
  const ctx = { cite: (id) => `c:${id}`, input: {} };
  const walk = (o, f) => (Array.isArray(o) ? o.forEach((v) => walk(v, f)) : o && typeof o === 'object' && (f(o), Object.values(o).forEach((v) => walk(v, f))));
  for (const [name, args] of [['trace_requirement', { key: 'PROV-1' }], ['explain_gap', { key: 'PROV-1' }], ['find_changes', {}], ['get_change', { changeId: 'PR-112' }], ['latest_test_runs', { testKey: 'PROV-3' }]]) {
    const out = withLinks(await tools[name].run(args, ctx));
    walk(out, (o) => {
      assert.equal('url' in o, false, `${name}: url left`);
      if ('cite' in o) assert.match(o.link ?? '', /^(`[^`]+`|\[[^\]]+\]\(https:\/\/\S+\))$/, `${name}: ${o.cite}`);
    });
  }
});

test('the Rovo actions run their output through withLinks', async () => {
  // index.js imports Forge packages, so it can't be loaded here: check its source instead.
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../index.js', import.meta.url), 'utf8'), /\.\.\.withLinks\(await tool\.run\(args, rovoCtx\)\)/);
  assert.match(readFileSync(new URL('../record.js', import.meta.url), 'utf8'), /links: c\.rowIds\.map\(\(id\) => linkOf\(/);
});
