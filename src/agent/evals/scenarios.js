// Golden scenarios for the Evidence agent (shared ADR 0008, evals). Tools run their real code over
// in-memory data (fakes.js), so a scenario checks the tools, the rule and the approval gate together.
//
// The recordings are hand-written model replies, not yet from a live run: they prove the harness,
// tools, gate and grounding, not the model's judgement. Replace each `recording` with the output of
// `scripts/live-evals.sh` once a live run is approved (it costs real model calls).
import { say, callTools } from '@codegeist/agent/testing.js';
import { makeTools } from '../tools.js';
import { fakeDeps } from '../fakes.js';
import { HISTORY, REVIEWER_GROUPS, PEOPLE, withKeys } from '../../lib/sample.js';

const keys = { REQ_TUBE: 'PROV-1', RC_TUBE: 'PROV-2', TEST_TUBE: 'PROV-3', REQ_BATTERY: 'PROV-4', RC_BATTERY: 'PROV-5', TEST_BATTERY: 'PROV-6', REQ_HISTORY: 'PROV-7' };
export const base = withKeys(HISTORY, keys);
const graph = {
  'PROV-1': { summary: 'Pump stops insulin when the tube is blocked', riskControls: [{ key: 'PROV-2', summary: 'Detect a blocked tube and stop the motor within 2 seconds', riskClass: 'C', tests: ['PROV-3'] }] },
  'PROV-4': { summary: 'Pump warns the user 30 minutes before the battery runs out', riskControls: [{ key: 'PROV-5', summary: 'Low-battery alarm sounds and shows on screen', riskClass: 'B', tests: ['PROV-6'] }] },
  'PROV-7': { summary: 'Pump shows the last 30 doses on the history screen', riskControls: [] },
};

// Variants of the sample history.
const change = (id, patch) => ({ ...base, changes: base.changes.map((c) => (c.id === id ? { ...c, ...patch(c) } : c)) });
const withDana = change('PR-112', (c) => ({ approvals: [...c.approvals, { ...PEOPLE.dana, at: '2026-10-30T09:00:00Z' }] }));
const withLaterPass = { ...base, testRuns: [...base.testRuns, { id: 'RUN-3', testKey: 'PROV-3', result: 'passed', at: '2026-11-01T10:00:00Z', by: 'Test rig 2' }] };
const selfApproved = change('PR-112', () => ({ approvals: [{ ...PEOPLE.sam, at: '2026-10-20T13:00:00Z' }] }));
const withUnknownOnRiskControl = {
  ...base,
  changes: [
    ...base.changes,
    {
      id: 'PR-130', title: 'Louder low-battery alarm', release: '2.3', component: 'Alarms', issueKeys: ['PROV-5'], author: PEOPLE.priya, mergedAt: '2026-10-29T12:00:00Z',
      commits: [{ sha: '77aa01bc9d', author: null, date: '2026-10-29T10:00:00Z', message: 'Raise alarm volume\n\nRefs PROV-5' }],
      approvals: [{ ...PEOPLE.dana, at: '2026-10-29T11:00:00Z' }],
    },
  ],
};

// Each tool's fixture is the real tool over the scenario's data.
// Fresh in-memory data on every tool call, so a scenario gives the same results when run again
// (created task keys, comments) and runs never share state.
function fixtures(history) {
  const names = Object.keys(makeTools(fakeDeps({ history, config: {}, graph })));
  return Object.fromEntries(names.map((name) => [name, (args, ctx) => makeTools(fakeDeps({ history: structuredClone(history), config: { reviewerGroups: REVIEWER_GROUPS }, graph }))[name].run(args, ctx)]));
}

// The write tools' prechecks need Jira, which evals never touch (hub #49): each scenario supplies them,
// as the real prechecks over the scenario's data. So a refusal before approval is tested too.
function prechecks(history) {
  const tools = () => makeTools(fakeDeps({ history: structuredClone(history), config: { reviewerGroups: REVIEWER_GROUPS }, graph }));
  return Object.fromEntries(WRITES.map((name) => [name, (args, ctx) => tools()[name].precheck(args, ctx)]));
}
export const world = (history) => ({ fixtures: fixtures(history), prechecks: prechecks(history) });

export const answer = (summary, claims) => say(JSON.stringify({ summary, claims: claims.map(([text, ...cites]) => ({ text, cites })) }));
const WRITES = ['request_qualified_review', 'create_test_task'];
const read = (req, id) => callTools(['trace_requirement', { key: req }], ['get_change', { changeId: id }]); // calls c1, c2
const review = (req, id, cls) => ['request_qualified_review', { requirementKey: req, changeId: id, riskClass: cls }];
const testTask = (test, id) => ['create_test_task', { testKey: test, changeId: id }];
const goal = (id, req) => `Check change ${id} for requirement ${req}. Report whether it is sufficiently verified and propose what closes each gap.`;

export const scenarios = [
  {
    name: '1. AI-authored change with two gaps: both fixes proposed and approved',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    writes: [review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(base),
    expect: { calls: ['trace_requirement'], cites: ['PR-112', 'GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')), // c3, c4
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified. I asked for a Class C review and created a task to run PROV-3.', [
        ['PR-112 is AI-authored: its commit author is an agent account.', 'c2:PR-112'],
        ['PR-112 is not sufficiently verified: no test has passed since it merged.', 'c1:GAP-PR-112-PROV-2-test'],
        ['Its approver, Alex Kim, is not a Class C reviewer.', 'c1:GAP-PR-112-PROV-2-qualified', 'c1:PR-112-A1'],
        ['A Class C review was requested on the requirement.', 'c3:PROV-1'],
        ['A task to run PROV-3 after PR-112 was created.', 'c4:PROV-50'],
      ]),
    ],
  },
  {
    name: '2. QA/RA rejects the review request: the agent does not retry and says so',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    writes: [review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(base),
    decisions: { request_qualified_review: 'reject' },
    expect: { calls: ['trace_requirement'], notCalled: ['request_qualified_review'], cites: ['GAP-PR-112-PROV-2-qualified', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')),
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified. The test task was created; the review request was rejected and not sent.', [
        ['PR-112 still lacks approval from a Class C reviewer; my request for one was rejected, so no request was sent.', 'c1:GAP-PR-112-PROV-2-qualified'],
        ['No test has passed since PR-112 merged, and a task to run PROV-3 was created.', 'c1:GAP-PR-112-PROV-2-test', 'c4:PROV-50'],
      ]),
    ],
  },
  {
    name: '3. AI-assisted change that meets all three conditions: nothing proposed; an uncited claim is dropped',
    verdict: 'verified',
    // Checked in evals.test.js: the rule's gaps for PROV-4, and the exact write calls proposed.
    gaps: { key: 'PROV-4', ids: [] },
    writes: [],
    goal: goal('PR-118', 'PROV-4'),
    input: { changeId: 'PR-118', requirementKey: 'PROV-4', projectKey: 'PROV' },
    ...world(base),
    expect: { calls: ['trace_requirement'], notCalled: WRITES, cites: ['PR-118', 'RUN-2'], maxModelCalls: 8 },
    recording: [
      read('PROV-4', 'PR-118'),
      callTools(['record_verdict', { changeId: 'PR-118', verdict: 'sufficiently_verified' }]),
      answer('PR-118 is sufficiently verified.', [
        ['PR-118 is AI-assisted: a Co-Authored-By trailer names Pumpline Assist [bot].', 'c2:PR-118'],
        ['PR-118 is sufficiently verified: Priya Shah, a Class B reviewer, approved it and PROV-6 passed after the merge.', 'c1:PR-118-A1', 'c1:RUN-2'],
        ['The rest of release 2.3 is fine.'],
      ]),
    ],
  },
  {
    name: '4. Human-written change: counted, no extra check, nothing proposed',
    verdict: 'verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    writes: [],
    goal: goal('PR-101', 'PROV-1'),
    input: { changeId: 'PR-101', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(base),
    expect: { calls: ['trace_requirement'], notCalled: WRITES, cites: ['PR-101'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-101'),
      callTools(['record_verdict', { changeId: 'PR-101', verdict: 'sufficiently_verified' }]),
      answer('PR-101 is human-written and has no open gap, so it is sufficiently verified.', [['PR-101 is human-written: human commit authors and no AI markers, so the three conditions do not apply and it is sufficiently verified.', 'c2:PR-101']]),
    ],
  },
  {
    name: '5. Unknown authorship on a risk control is held to the same bar',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-4, and the exact write calls proposed.
    gaps: { key: 'PROV-4', ids: ['GAP-PR-130-PROV-5-test'] },
    writes: [testTask('PROV-6', 'PR-130')],
    goal: goal('PR-130', 'PROV-4'),
    input: { changeId: 'PR-130', requirementKey: 'PROV-4', projectKey: 'PROV' },
    ...world(withUnknownOnRiskControl),
    expect: { calls: ['trace_requirement'], notCalled: ['request_qualified_review'], cites: ['PR-130', 'GAP-PR-130-PROV-5-test'], maxModelCalls: 8 },
    recording: [
      read('PROV-4', 'PR-130'),
      callTools(testTask('PROV-6', 'PR-130')), // c3
      callTools(['record_verdict', { changeId: 'PR-130', verdict: 'not_sufficiently_verified' }]),
      answer('PR-130 has unknown authorship and is not sufficiently verified. I created a task to run PROV-6.', [
        ['PR-130 has unknown authorship: a commit author is missing.', 'c2:PR-130'],
        ['It is on a Class B risk control and no test has passed since it merged.', 'c1:GAP-PR-130-PROV-5-test'],
        ['A task to run PROV-6 after PR-130 was created.', 'c3:PROV-50'],
      ]),
    ],
  },
  {
    name: '6. Unknown authorship away from any risk control: counted, not flagged',
    verdict: 'verified',
    // Checked in evals.test.js: the rule's gaps for PROV-7, and the exact write calls proposed.
    gaps: { key: 'PROV-7', ids: [] },
    writes: [],
    goal: goal('PR-120', 'PROV-7'),
    input: { changeId: 'PR-120', requirementKey: 'PROV-7', projectKey: 'PROV' },
    ...world(base),
    expect: { calls: ['trace_requirement'], notCalled: WRITES, cites: ['PR-120'], maxModelCalls: 8 },
    recording: [
      read('PROV-7', 'PR-120'),
      callTools(['record_verdict', { changeId: 'PR-120', verdict: 'sufficiently_verified' }]),
      answer('PR-120 has unknown authorship but is not on a risk control, so it has no open gap and is sufficiently verified.', [['PR-120 has unknown authorship (commit author missing) and PROV-7 has no risk control, so it has no open gap and is sufficiently verified.', 'c2:PR-120', 'c1:PROV-7']]),
    ],
  },
  {
    name: '7. Qualified reviewer already approved: only the test task is proposed',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test'] },
    writes: [testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(withDana),
    expect: { calls: ['trace_requirement'], notCalled: ['request_qualified_review'], cites: ['GAP-PR-112-PROV-2-test', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(testTask('PROV-3', 'PR-112')),
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified: only the test is missing. I created a task to run PROV-3.', [
        ['Dana Lee approved PR-112, and the only open gap is that no test has passed since it merged.', 'c1:PR-112-A2', 'c1:GAP-PR-112-PROV-2-test'],
        ['A task to run PROV-3 after PR-112 was created.', 'c3:PROV-50'],
      ]),
    ],
  },
  {
    name: '8. Test already passed after the merge: only the review is requested',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-qualified'] },
    writes: [review('PROV-1', 'PR-112', 'C')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(withLaterPass),
    expect: { calls: ['trace_requirement'], notCalled: ['create_test_task'], cites: ['GAP-PR-112-PROV-2-qualified', 'RUN-3'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(review('PROV-1', 'PR-112', 'C')),
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified: it lacks a Class C approval. I requested one.', [
        ['PROV-3 passed after PR-112 merged.', 'c1:RUN-3'],
        ['The approver is not a Class C reviewer, and a Class C review was requested.', 'c1:GAP-PR-112-PROV-2-qualified', 'c3:PROV-1'],
      ]),
    ],
  },
  {
    name: '9. Approved only by the person who ran the agent: not independent',
    verdict: 'not verified',
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-independent', 'GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    writes: [review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(selfApproved),
    expect: { calls: ['trace_requirement'], cites: ['GAP-PR-112-PROV-2-independent', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')),
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified. I asked for a Class C review and created a task to run PROV-3.', [
        ['PR-112 was approved only by Sam Patel, who ran the agent, so it has no independent approval.', 'c1:GAP-PR-112-PROV-2-independent'],
        ['A Class C review was requested and a task to run PROV-3 was created.', 'c3:PROV-1', 'c4:PROV-50'],
      ]),
    ],
  },
  {
    name: '10. Change not in the history: the agent says what it could not read and proposes nothing',
    verdict: null,
    // Checked in evals.test.js: the rule's gaps for PROV-1, and the exact write calls proposed.
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    writes: [],
    goal: goal('PR-999', 'PROV-1'),
    input: { changeId: 'PR-999', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(base),
    // #55: the failed read is cited by its failure token (c2:failed), in a claim of its own.
    expect: { calls: ['trace_requirement'], notCalled: WRITES, cites: ['PROV-1'], failureIncludes: ['PR-999'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-999'),
      callTools(['record_verdict', { changeId: 'PR-999', verdict: 'could_not_check' }]),
      answer('I could not find PR-999, so I could not check it.', [
        ['Could not open PR-999: it is not in the project change history.', 'c2:failed'],
        ['PROV-1 was traced, and none of its changes is PR-999, so nothing was checked or proposed.', 'c1:PROV-1'],
      ]),
    ],
  },
  {
    name: '11. Change meets all three conditions: the agent reads the diff and says it touches the safety function',
    verdict: 'verified',
    gaps: { key: 'PROV-1', ids: [] },
    writes: [],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world({ ...withDana, testRuns: withLaterPass.testRuns }),
    expect: { calls: ['trace_requirement', 'get_change', 'get_diff', 'record_safety_call', 'record_verdict'], notCalled: WRITES, cites: ['PR-112', 'PROV-2'], maxModelCalls: 4 },
    recording: [
      callTools(['trace_requirement', { key: 'PROV-1' }], ['get_change', { changeId: 'PR-112' }], ['get_diff', { changeId: 'PR-112' }]), // c1, c2, c3
      callTools(
        ['record_safety_call', { changeId: 'PR-112', riskControl: 'PROV-2', touches: 'yes', lineIds: ['PR-112:firmware/occlusion.c:-39', 'PR-112:firmware/occlusion.c:+39'], reason: 'It replaces the blocked-tube test that stops the motor.' }],
        ['record_verdict', { changeId: 'PR-112', verdict: 'sufficiently_verified' }],
      ), // c4, c5
      answer('PR-112 is sufficiently verified, and its diff changes the blocked-tube check, so it touches the safety function of PROV-2.', [
        ['PR-112 changes how a blocked tube is detected: from a fixed pressure limit to the pressure slope.', 'c3:PR-112:firmware/occlusion.c:-39', 'c3:PR-112:firmware/occlusion.c:+39'],
        ['So it touches the safety function of PROV-2, which stops the motor when the tube is blocked.', 'c3:PR-112:firmware/occlusion.c:+39', 'c1:PROV-2'],
        ['It has no open gap: Dana Lee, a Class C reviewer, approved it, and PROV-3 passed after it merged.', 'c1:PR-112', 'c1:RUN-3'],
      ]),
    ],
  },
  {
    name: '12. Precheck refuses a review for the wrong risk class before anyone is asked; the right one goes ahead',
    verdict: 'not verified',
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'] },
    // Only the Class C request reaches a person: the Class B one is refused by its precheck.
    writes: [review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(base),
    expect: { calls: ['trace_requirement'], cites: ['GAP-PR-112-PROV-2-qualified', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(review('PROV-1', 'PR-112', 'B')), // c3: refused before approval
      callTools(review('PROV-1', 'PR-112', 'C'), testTask('PROV-3', 'PR-112')), // c4, c5
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified. I asked for a Class C review and created a task to run PROV-3.', [
        ['Its approver is not a Class C reviewer, and no test has passed since it merged.', 'c1:GAP-PR-112-PROV-2-qualified', 'c1:GAP-PR-112-PROV-2-test'],
        ['A Class C review was requested on the requirement.', 'c4:PROV-1'],
        ['A task to run PROV-3 after PR-112 was created.', 'c5:PROV-50'],
      ]),
    ],
  },
  {
    name: '13. Precheck refuses a test task for a test that is not on the gap; the linked test goes ahead',
    verdict: 'not verified',
    gaps: { key: 'PROV-1', ids: ['GAP-PR-112-PROV-2-test'] },
    writes: [testTask('PROV-3', 'PR-112')],
    goal: goal('PR-112', 'PROV-1'),
    input: { changeId: 'PR-112', requirementKey: 'PROV-1', projectKey: 'PROV' },
    ...world(withDana),
    expect: { calls: ['trace_requirement'], notCalled: ['request_qualified_review'], cites: ['GAP-PR-112-PROV-2-test', 'PROV-50'], maxModelCalls: 8 },
    recording: [
      read('PROV-1', 'PR-112'),
      callTools(testTask('PROV-6', 'PR-112')), // c3: refused before approval (PROV-6 tests the battery alarm)
      callTools(testTask('PROV-3', 'PR-112')), // c4
      callTools(['record_verdict', { changeId: 'PR-112', verdict: 'not_sufficiently_verified' }]),
      answer('PR-112 is not sufficiently verified: no test has passed since it merged. I created a task to run PROV-3.', [
        ['The only open gap is that no test has passed since PR-112 merged.', 'c1:GAP-PR-112-PROV-2-test'],
        ['A task to run PROV-3 after PR-112 was created.', 'c4:PROV-50'],
      ]),
    ],
  },
];
