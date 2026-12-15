import test from 'node:test';
import assert from 'node:assert/strict';
import { label, runners, checkChange, evaluate, coverage, trailers, isAgent } from './provenance.js';
import { HISTORY, REVIEWER_GROUPS, PEOPLE, withKeys } from './sample.js';

const keys = { REQ_TUBE: 'P-1', RC_TUBE: 'P-2', TEST_TUBE: 'P-3', REQ_BATTERY: 'P-4', RC_BATTERY: 'P-5', TEST_BATTERY: 'P-6', REQ_HISTORY: 'P-7' };
const history = withKeys(HISTORY, keys);
const byId = (id) => history.changes.find((c) => c.id === id);
const commit = (author, message = 'x') => ({ sha: 'abcdef123', author, date: '2026-10-01T00:00:00Z', message });
const change = (commits, extra = {}) => ({ id: 'C', issueKeys: ['P-2'], author: PEOPLE.sam, mergedAt: '2026-10-02T00:00:00Z', commits, approvals: [], ...extra });

test('trailers are read from any line', () => {
  assert.deepEqual(trailers('Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>'), [{ key: 'co-authored-by', value: 'Claude <noreply@anthropic.com>' }]);
});

test('labels follow the source priority and name the source', () => {
  assert.equal(label(byId('PR-112')).label, 'ai-authored');
  assert.match(label(byId('PR-112')).source, /agent account: Pumpline Agent/);
  assert.equal(label(change([commit(PEOPLE.sam, 'x\nAgent-Logs-Url: https://a/b')])).label, 'ai-authored');
  const assisted = label(byId('PR-118'));
  assert.equal(assisted.label, 'ai-assisted');
  assert.match(assisted.source, /Co-Authored-By.*Pumpline Assist \[bot\]/);
  assert.equal(label(change([commit(PEOPLE.sam, 'x\nAssisted-by: claude-code:claude-sonnet-5')])).label, 'ai-assisted');
  assert.equal(label(change([commit(PEOPLE.sam)])).label, 'human');
  assert.equal(label(change([commit(null)])).label, 'unknown');
  assert.equal(label(change([])).label, 'unknown');
});

test('a co-author who is a human does not make a change AI-assisted', () => {
  assert.equal(label(change([commit(PEOPLE.sam, 'x\nCo-Authored-By: Dana Lee <dana.lee@pump.example>')])).label, 'human');
});

test('a Jira agent session counts only inside the change window', () => {
  assert.match(label(byId('PR-121'), history.agentSessions).source, /Rovo Dev/);
  const old = [{ issueKey: 'P-7', tool: 'Rovo Dev', by: PEOPLE.alex, at: '2026-01-01T00:00:00Z' }];
  assert.equal(label(byId('PR-121'), old).label, 'human');
});

test('the PR author and AI-marked commit authors ran the agent', () => {
  const r = runners(change([commit(PEOPLE.alex, 'x\nCo-Authored-By: GitHub Copilot <c@github.com>')]));
  assert.deepEqual([...r].sort(), [PEOPLE.alex.email, PEOPLE.sam.email].sort());
});

const rcTube = { key: 'P-2', riskClass: 'C', testKeys: ['P-3'] };

test('demo PR-112: no passing test since merge and approver not in Class C reviewers', () => {
  const r = checkChange({ change: byId('PR-112'), riskControl: rcTube, history, reviewerGroups: REVIEWER_GROUPS });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.map((m) => m.code), ['test', 'qualified']);
  assert.match(r.missing[1].text, /not in Class C reviewers \(Alex Kim\)/);
});

test('approval only by the person who ran the agent is not independent', () => {
  const c = { ...byId('PR-112'), approvals: [{ ...PEOPLE.sam, at: '2026-10-20T13:00:00Z' }] };
  const r = checkChange({ change: c, riskControl: rcTube, history, reviewerGroups: REVIEWER_GROUPS });
  assert.equal(r.missing[0].code, 'independent');
  assert.match(r.missing[0].text, /Approved only by Sam Patel/);
});

test('bot approvals do not count', () => {
  const c = { ...byId('PR-112'), approvals: [{ name: 'ci[bot]', email: 'ci@bots', at: '2026-10-20T13:00:00Z' }] };
  assert.equal(checkChange({ change: c, riskControl: rcTube, history, reviewerGroups: REVIEWER_GROUPS }).missing[0].code, 'independent');
});

test('a test that passed before the merge does not count; a later pass does', () => {
  const fixed = {
    ...history,
    testRuns: [...history.testRuns, { id: 'RUN-9', testKey: 'P-3', result: 'passed', at: '2026-11-01T00:00:00Z' }],
    changes: history.changes.map((c) => (c.id === 'PR-112' ? { ...c, approvals: [...c.approvals, { ...PEOPLE.dana, at: '2026-10-30T00:00:00Z' }] } : c)),
  };
  const c = fixed.changes.find((x) => x.id === 'PR-112');
  assert.deepEqual(checkChange({ change: c, riskControl: rcTube, history: fixed, reviewerGroups: REVIEWER_GROUPS }), { ok: true, missing: [] });
  const failedLater = { ...fixed, testRuns: [...fixed.testRuns, { id: 'RUN-10', testKey: 'P-3', result: 'failed', at: '2026-11-02T00:00:00Z' }] };
  assert.equal(checkChange({ change: c, riskControl: rcTube, history: failedLater, reviewerGroups: REVIEWER_GROUPS }).missing[0].code, 'test');
});

test('no linked test and unmerged changes are named', () => {
  const r = checkChange({ change: { ...byId('PR-112'), mergedAt: null }, riskControl: { ...rcTube, testKeys: [] }, history, reviewerGroups: REVIEWER_GROUPS });
  assert.match(r.missing.find((m) => m.code === 'test').text, /No test linked to P-2/);
});

test('evaluate: human changes and non-risk-control unknowns are not flagged', () => {
  const tube = evaluate({ requirement: { key: 'P-1' }, riskControls: [rcTube], history, reviewerGroups: REVIEWER_GROUPS });
  assert.deepEqual(tube.changes.map((c) => [c.id, c.label]), [['PR-101', 'human'], ['PR-112', 'ai-authored']]);
  assert.deepEqual(tube.gaps.map((g) => g.id), ['GAP-PR-112-P-2-test', 'GAP-PR-112-P-2-qualified']);

  const battery = evaluate({ requirement: { key: 'P-4' }, riskControls: [{ key: 'P-5', riskClass: 'B', testKeys: ['P-6'] }], history, reviewerGroups: REVIEWER_GROUPS });
  assert.equal(battery.gaps.length, 0);

  const hist = evaluate({ requirement: { key: 'P-7' }, riskControls: [], history, reviewerGroups: REVIEWER_GROUPS });
  assert.deepEqual(hist.changes.map((c) => c.label), ['unknown', 'ai-assisted']);
  assert.equal(hist.gaps.length, 0);
});

test('unknown on a risk-control change is flagged like AI-written', () => {
  const h = { ...history, changes: [{ ...byId('PR-101'), id: 'PR-X', commits: [commit(null)], approvals: [] }] };
  const r = evaluate({ requirement: { key: 'P-1' }, riskControls: [rcTube], history: h, reviewerGroups: REVIEWER_GROUPS });
  assert.equal(r.changes[0].label, 'unknown');
  assert.ok(r.gaps.length > 0);
});

test('attribution coverage counts known labels', () => {
  assert.deepEqual(coverage(history), { known: 4, total: 5, percent: 80 });
});

test('claims without a known row ID are dropped', async () => {
  const { keepCited } = await import('./provenance.js');
  const r = keepCited(
    [
      { text: 'PR-112 was written by an agent.', rowIds: ['PR-112'] },
      { text: 'Everything was tested.', rowIds: [] },
      { text: 'PR-999 was fine.', rowIds: ['PR-999'] },
      { text: 'Mixed.', rowIds: ['PR-112', 'BOGUS'] },
    ],
    ['PR-112', 'RUN-1'],
  );
  assert.deepEqual(r, { claims: [{ text: 'PR-112 was written by an agent.', rowIds: ['PR-112'] }, { text: 'Mixed.', rowIds: ['PR-112'] }], dropped: 2 });
});

test('re-running demo data keeps the fix the user made (issue #19)', async () => {
  const { mergeDemoHistory } = await import('./sample.js');
  const fresh = { ...withKeys(HISTORY, keys), keyOf: keys };
  const fixed = {
    ...fresh,
    testRuns: [...fresh.testRuns, { id: 'RUN-3', testKey: 'P-3', result: 'passed', at: '2026-11-12T00:00:00Z' }],
    changes: fresh.changes.map((c) => (c.id === 'PR-112' ? { ...c, approvals: [...c.approvals, { ...PEOPLE.dana, at: '2026-11-12T00:00:00Z' }] } : c)),
  };
  const { history, kept } = mergeDemoHistory(fixed, fresh);
  assert.equal(kept, true);
  const pr112 = history.changes.find((c) => c.id === 'PR-112');
  assert.equal(checkChange({ change: pr112, riskControl: rcTube, history, reviewerGroups: REVIEWER_GROUPS }).ok, true);
  assert.equal(history.testRuns.length, 3);
  assert.equal(history.changes.length, fresh.changes.length);

  // A missing sample item comes back.
  assert.equal(mergeDemoHistory({ ...fixed, changes: fixed.changes.slice(1) }, fresh).history.changes.length, fresh.changes.length);

  // A recreated work item gets a new key: the user's run follows it instead of being wiped.
  const moved = mergeDemoHistory(fixed, { ...withKeys(HISTORY, { ...keys, TEST_TUBE: 'P-30' }), keyOf: { ...keys, TEST_TUBE: 'P-30' } });
  assert.equal(moved.kept, true);
  assert.deepEqual(moved.history.testRuns.filter((r) => r.testKey === 'P-30').map((r) => r.id), ['RUN-1', 'RUN-3']);

  // Nothing there yet: the sample as is.
  assert.equal(mergeDemoHistory({ changes: [], testRuns: [] }, fresh).kept, false);
});

test('history source names Bitbucket repositories when their changes are present', async () => {
  const { historySource } = await import('../data.js');
  assert.equal(historySource({ keyOf: {}, changes: [{ id: 'PR-1' }] }), 'Bundled sample history (demo data)');
  assert.equal(historySource({ changes: [{ id: 'PR-1' }] }), null);
  assert.equal(historySource({ keyOf: {}, changes: [{ id: 'PR-1' }, { id: 'acme/pump-PR-1', origin: 'bitbucket' }] }), 'Bundled sample history (demo data) and Bitbucket acme/pump');
  assert.equal(historySource({ changes: [{ id: 'acme/pump-PR-7', origin: 'bitbucket' }, { id: 'acme/pump-PR-8', origin: 'bitbucket' }] }), 'Bitbucket acme/pump');
  assert.equal(historySource({ changes: [] }), null);
});

test('sample changes carry no URL, and a re-run removes old sample links', async () => {
  const { mergeDemoHistory } = await import('./sample.js');
  assert.ok(HISTORY.changes.every((c) => c.url === null));
  const fresh = { ...withKeys(HISTORY, keys), keyOf: keys };
  const old = { ...fresh, changes: fresh.changes.map((c) => ({ ...c, url: 'https://bitbucket.org/pump-demo/firmware/pull-requests/1' })).concat({ id: 'acme/pump-PR-1', origin: 'bitbucket', url: 'https://x' }) };
  const { history } = mergeDemoHistory(old, fresh);
  assert.ok(history.changes.filter((c) => !c.origin).every((c) => c.url === null));
  // Titles come back from the sample; approvals the user added stay.
  const stale = { ...old, changes: old.changes.map((c) => (c.id === 'PR-112' ? { ...c, title: 'old title', approvals: [...c.approvals, { name: 'Dana Lee', email: 'dana.lee@pump.example', at: '2026-11-12T00:00:00Z' }] } : c)) };
  const pr112 = mergeDemoHistory(stale, fresh).history.changes.find((c) => c.id === 'PR-112');
  assert.equal(pr112.title, 'Faster blocked-tube detection');
  assert.equal(pr112.approvals.length, 2);
  assert.equal(history.changes.find((c) => c.origin).url, 'https://x');
});

test('mergeDemoHistory gives saved sample changes the sample diff, keeps their approvals, and leaves Bitbucket changes alone (#21)', async () => {
  const { mergeDemoHistory } = await import('./sample.js');
  const fresh = { keyOf: {}, changes: [{ id: 'PR-112', diff: [{ path: 'a.c', lines: [['+', 1, 'x']] }] }], testRuns: [], agentSessions: [] };
  const existing = {
    keyOf: {},
    changes: [
      { id: 'PR-112', title: 'kept', approvals: [{ name: 'Dana' }] },
      { id: 'ws/repo-PR-112', origin: 'bitbucket', title: 'real' },
    ],
    testRuns: [],
  };
  const { history } = mergeDemoHistory(existing, fresh);
  const sample = history.changes.find((c) => c.id === 'PR-112');
  assert.deepEqual(sample.diff, fresh.changes[0].diff);
  assert.deepEqual(sample.approvals, [{ name: 'Dana' }]);
  assert.equal('diff' in history.changes.find((c) => c.origin === 'bitbucket'), false);
});

test('the sample history leaves most of the 30,000-character property for Bitbucket changes (#21)', async () => {
  const { HISTORY } = await import('./sample.js');
  assert.ok(JSON.stringify(HISTORY).length < 8000, `${JSON.stringify(HISTORY).length} chars`);
});

test('demo data uses invented names only: no third-party product or company names (#97)', async () => {
  const { HISTORY, PEOPLE, ISSUES } = await import('./sample.js');
  const text = JSON.stringify({ HISTORY, PEOPLE, ISSUES });
  assert.doesNotMatch(text, /claude|copilot|anthropic|openai|chatgpt|gemini|cursor|codex|devin|github|gitlab|google|microsoft|amazon/i);
});

test('reloading demo data refreshes sample commits (new names) and keeps the approvals the user added', async () => {
  const { HISTORY, PEOPLE, mergeDemoHistory } = await import('./sample.js');
  const fresh = structuredClone(HISTORY);
  const old = structuredClone(HISTORY);
  const pr = old.changes.find((c) => c.id === 'PR-112');
  pr.commits = pr.commits.map((c) => ({ ...c, author: { name: 'Old Tool (agent)', email: 'old@pump.example' } }));
  pr.approvals.push({ ...PEOPLE.dana, at: '2026-12-01T00:00:00Z' });
  const { history } = mergeDemoHistory(old, fresh);
  const merged = history.changes.find((c) => c.id === 'PR-112');
  assert.equal(merged.commits[0].author.name, 'Pumpline Agent');
  assert.ok(merged.approvals.some((a) => a.name === 'Dana Lee'));
  assert.equal(label(merged).label, 'ai-authored');
});

test('the invented agent account still counts as an agent, and PR-112 keeps both gaps (#97)', async () => {
  const { HISTORY, PEOPLE, REVIEWER_GROUPS } = await import('./sample.js');
  assert.equal(isAgent(PEOPLE.agent), true);
  const change = HISTORY.changes.find((c) => c.id === 'PR-112');
  const r = checkChange({ change, riskControl: { key: 'RC_TUBE', riskClass: 'C', testKeys: ['TEST_TUBE'] }, history: HISTORY, reviewerGroups: REVIEWER_GROUPS });
  assert.deepEqual(r.missing.map((m) => m.code).sort(), ['qualified', 'test']);
});

test('no third-party product names in on-screen text: UI, record page, prompts, Rovo manifest text (#97)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const files = ['../frontend/home.jsx', '../frontend/panel.jsx', '../record.js', '../../prompts/agent.txt', '../agent/auditor.js', '../agent/evidence.js', '../demo.js'];
  const names = /\b(claude code|copilot|anthropic|openai|chatgpt|gemini|cursor|codex|devin|github)\b|claude opus/i;
  for (const f of files) {
    const hits = read(f).split('\n').filter((l) => names.test(l));
    assert.deepEqual(hits, [], f);
  }
  // The manifest's model id ("claude") is configuration, not shown; its text fields must be clean.
  const manifestText = read('../../manifest.yml').split('\n').filter((l) => /(description|name|title|conversationStarters|- ")/.test(l));
  assert.deepEqual(manifestText.filter((l) => names.test(l)), []);
});
