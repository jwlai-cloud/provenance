import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvals } from '@codegeist/agent/evals.js';
import { auditorAgentConfig, formatAuditAnswer, auditGoal, auditResult, parseHandle, PROJECT_KEY, cleanRelease } from './auditor.js';
import { auditorScenarios } from './evals/auditorScenarios.js';

const config = auditorAgentConfig({});

test('Auditor agent: 10 golden scenarios replay green', async () => {
  const r = await runEvals(config, auditorScenarios);
  assert.equal(r.total, 10);
  assert.deepEqual(r.results.filter((x) => x.failures.length).map((x) => [x.name, x.failures]), []);
});

test('the auditor has read tools only', () => {
  assert.deepEqual(config.tools.map((t) => [t.name, t.effect]).filter(([, e]) => e !== 'read'), []);
  assert.deepEqual(config.tools.map((t) => t.name).sort(), ['explain_gap', 'find_changes', 'get_change', 'get_diff', 'latest_test_runs', 'trace_requirement']);
});

test('formatAuditAnswer: claims with ready-made links, failed reads apart', () => {
  const run = { answer: { claims: [{ text: 'PR-112 is AI-authored.', cites: ['c1:PR-112', 'c2:PR-112', 'c2:PROV-1'] }, { text: 'Could not open PR-999.', cites: ['c3:failed'], failed: true }], dropped: [{ text: 'x' }] } };
  const url = (id) => (id === 'PROV-1' ? 'https://x.atlassian.net/browse/PROV-1' : null);
  assert.deepEqual(formatAuditAnswer(run, url), {
    answer: [{ text: 'PR-112 is AI-authored.', links: ['`PR-112`', '[PROV-1](https://x.atlassian.net/browse/PROV-1)'] }],
    couldNotRead: ['Could not open PR-999.'],
    droppedClaims: 1,
  });
  assert.deepEqual(formatAuditAnswer(null), { answer: [], couldNotRead: [], droppedClaims: 0 });
});

test('auditGoal keeps the question word for word, capped', () => {
  assert.equal(auditGoal('Q?', '2.3'), 'Auditor question (release 2.3): Q?');
  assert.equal(auditGoal('x'.repeat(2000)).length, 'Auditor question: '.length + 1000);
});

test('auditResult: working, done (findings or what could not be read), partial, or null to fall back', () => {
  const claim = { text: 'PR-112 is AI-authored.', cites: ['c1:PR-112'] };
  const failed = { text: 'Could not open PR-999.', cites: ['c1:failed'], failed: true };
  assert.deepEqual(auditResult({ status: 'running' }), { status: 'working' });
  assert.equal(auditResult({ status: 'done', answer: { claims: [claim] } }).status, 'done');
  assert.deepEqual(auditResult({ status: 'done', answer: { claims: [failed] } }).couldNotRead, ['Could not open PR-999.']); // no fallback
  const partial = auditResult({ status: 'stopped', reason: 'step budget', answer: { claims: [claim] } });
  assert.equal(partial.status, 'partial');
  assert.match(partial.note, /step budget/);
  assert.equal(auditResult({ status: 'done', answer: { claims: [] } }), null);
  assert.equal(auditResult({ status: 'stopped', reason: 'daily cap', answer: { claims: [failed] } }), null);
  assert.equal(auditResult({ status: 'failed' }), null);
  assert.equal(auditResult(null), null);
});

test('handles carry the run ID and a 24-hex secret; inputs are checked', () => {
  assert.deepEqual(parseHandle(' 2jy52y58wvdm0.0123456789abcdef01234567 '), { runId: '2jy52y58wvdm0', secret: '0123456789abcdef01234567' });
  for (const bad of ['', '2jy52y58wvdm0', '2jy52y58wvdm0.short', '../x.0123456789abcdef01234567', null]) assert.equal(parseHandle(bad), null, String(bad));
  assert.ok(PROJECT_KEY.test('PROV'));
  for (const bad of ['', 'P', 'PROV-1', 'PROV OR 1=1', 'x'.repeat(11)]) assert.equal(PROJECT_KEY.test(bad), false, bad);
  assert.equal(cleanRelease('  2.3  '), '2.3');
  assert.equal(cleanRelease('x'.repeat(100)).length, 40);
  assert.equal(cleanRelease(''), null);
});

test('index.js routes each step job to its agent, and sweeps both', async () => {
  // index.js imports Forge packages, so it can't be loaded here: check its source instead.
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /event\?\.body\?\.agent === 'auditor' \? auditor : agent\)\.step/);
  assert.match(src, /Promise\.allSettled\(\[agent\.sweep\(\), auditor\.sweep\(\)\]\)/);
});

test('ruleCheck: cited changes, changes tied to cited rows, and every change in scope with an open gap', async () => {
  const { ruleCheck } = await import('./auditor.js');
  const rows = [
    { id: 'PROV-2', kind: 'risk control' },
    { id: 'PR-112', kind: 'change', label: 'ai-authored', release: '2.3', url: 'https://bitbucket.org/x/pull-requests/112', workItems: ['PROV-2'] },
    { id: 'PR-118', kind: 'change', label: 'ai-assisted', release: '2.3', workItems: ['PROV-5'] },
    { id: 'PR-120', kind: 'change', label: 'unknown', release: '2.3', workItems: ['PROV-2'] },
    { id: 'PR-121', kind: 'change', label: 'human', release: '2.3', workItems: [] },
    { id: 'demo/pump-PR-7', kind: 'change', label: 'ai-assisted', release: '2.3' },
    { id: 'GAP-demo/pump-PR-7-PROV-5-test', kind: 'open gap', change: 'demo/pump-PR-7', riskControl: 'PROV-5', text: 'No passing test since this change merged' },
    { id: 'GAP-PR-112-PROV-2-test', kind: 'open gap', change: 'PR-112', riskControl: 'PROV-2', text: 'no test run after merge' },
    { id: 'GAP-PR-112-PROV-2-qualified', kind: 'open gap', change: 'PR-112', riskControl: 'PROV-2', text: 'no Class C approval' },
  ];
  // The answer cites PR-118 and one PR-112 gap, and the risk control PROV-2; it never names PR-7.
  const r = ruleCheck(['PR-118', 'GAP-PR-112-PROV-2-test', 'PROV-2', 'NOPE'], rows);
  const by = Object.fromEntries(r.changes.map((e) => [e.change, e]));
  assert.deepEqual(Object.keys(by).sort(), ['PR-112', 'PR-118', 'PR-120', 'demo/pump-PR-7']); // PR-121: not tied, no gaps
  assert.deepEqual(by['PR-112'].openGaps.map((g) => g.cited), [true, false]);
  assert.equal(by['PR-112'].citedInAnswer, false); // reached through its gap
  assert.equal(by['demo/pump-PR-7'].openGaps[0].cited, false); // never mentioned, still listed
  assert.equal(by['PR-118'].citedInAnswer, true);
  assert.equal(r.changes[0].openGaps.some((g) => !g.cited), true); // left-out gaps first
  assert.match(by['PR-112'].link, /^\[PR-112\]\(https:/);
  assert.match(by['demo/pump-PR-7'].openGaps[0].link, /^`GAP-demo\/pump-PR-7/);
  assert.deepEqual(ruleCheck([], []), { changes: [], more: 0 });
});

test('ruleCheck caps changes and gaps', async () => {
  const { ruleCheck } = await import('./auditor.js');
  const rows = [];
  for (let i = 0; i < 25; i++) rows.push({ id: `PR-${i}`, kind: 'change' }, { id: `G-${i}`, kind: 'open gap', change: `PR-${i}`, riskControl: 'P-1', text: 't' });
  for (let j = 0; j < 12; j++) rows.push({ id: `G-0-${j}`, kind: 'open gap', change: 'PR-0', riskControl: 'P-1', text: 't' });
  const r = ruleCheck([], rows);
  assert.equal(r.changes.length, 20);
  assert.equal(r.more, 5);
  const pr0 = ruleCheck(['PR-0'], rows.filter((x) => x.id.startsWith('G-0') || x.id === 'PR-0')).changes[0];
  assert.equal(pr0.openGaps.length, 10);
  assert.equal(pr0.moreGaps, 3);
});

test('auditResult carries the rule check, also for a partial run; failed claims do not count as cited', () => {
  const rows = [{ id: 'PR-112', kind: 'change', label: 'ai-authored' }, { id: 'G1', kind: 'open gap', change: 'PR-112', riskControl: 'PROV-2', text: 't' }];
  const run = { status: 'done', answer: { claims: [{ text: 'PR-112 is AI-written.', cites: ['c1:PR-112'] }, { text: 'Could not read G1.', cites: ['c2:G1'], failed: true }] } };
  const r = auditResult(run, () => null, rows);
  assert.equal(r.ruleCheck.changes[0].openGaps[0].cited, false);
  const partial = auditResult({ ...run, status: 'stopped', reason: 'step budget' }, () => null, rows);
  assert.equal(partial.status, 'partial');
  assert.match(partial.note, /rule check below still covers/);
  assert.equal(partial.ruleCheck.changes.length, 1);
  assert.deepEqual(auditResult(run).ruleCheck, { changes: [], more: 0 }); // no rows, no check
});
