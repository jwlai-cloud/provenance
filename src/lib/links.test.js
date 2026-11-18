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
