// Golden scenarios for the Auditor agent (#23). Same harness as the Evidence agent's: the tools run their
// real code over in-memory sample data. Recordings are hand-written model replies until a live run
// replaces them (they prove the tools, grounding and citations, not the model's judgement).
import { callTools } from '@codegeist/agent/testing.js';
import { base, world, answer } from './scenarios.js';

const input = { projectKey: 'PROV' };
// The read tools over the sample data. No prechecks: the auditor has no write tools.
const data = () => ({ fixtures: world(base).fixtures });
const ask = (q, release) => `Auditor question${release ? ` (release ${release})` : ''}: ${q}`;
const NO_WRITES = ['request_qualified_review', 'create_test_task', 'record_verdict', 'record_safety_call'];

export const auditorScenarios = [
  {
    name: 'A1. The demo question: every AI-written change to alarm handling in 2.3, and how each was verified',
    goal: ask('Show every AI-written change to alarm handling in release 2.3 and how each was verified.', '2.3'),
    input,
    ...data(),
    expect: { calls: ['find_changes', 'explain_gap'], notCalled: NO_WRITES, cites: ['PR-112', 'PR-118', 'GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified', 'RUN-2'], answerIncludes: ['PR-112', 'PR-118'], maxModelCalls: 4 },
    recording: [
      callTools(['find_changes', { label: 'ai', component: 'Alarms', release: '2.3' }]), // c1
      callTools(['explain_gap', { key: 'PROV-1' }], ['explain_gap', { key: 'PROV-4' }], ['trace_requirement', { key: 'PROV-4' }]), // c2, c3, c4
      answer('Two AI-written changes touched alarm handling in release 2.3. PR-118 is sufficiently verified; PR-112 is not.', [
        ['PR-112 is AI-authored: its commit author is an agent account.', 'c1:PR-112'],
        ['PR-112 has two open gaps: no passing test since it merged, and its approver is not a Class C reviewer.', 'c2:GAP-PR-112-PROV-2-test', 'c2:GAP-PR-112-PROV-2-qualified'],
        ['PR-118 is AI-assisted: a Pumpline Assist [bot] co-author trailer on its commit.', 'c1:PR-118'],
        ['PR-118 was approved by Priya Shah, and its test passed in RUN-2 after it merged.', 'c1:PR-118-A1', 'c4:RUN-2'],
        ['The rules report no open gap for PROV-4.', 'c3:PROV-4'],
      ]),
    ],
  },
  {
    name: 'A2. Human-written changes are listed as human, with the evidence',
    goal: ask('Which changes were written by people, without AI?'),
    input,
    ...data(),
    expect: { calls: ['find_changes'], notCalled: NO_WRITES, cites: ['PR-101'], maxModelCalls: 3 },
    recording: [
      callTools(['find_changes', { label: 'human' }]),
      answer('One change was written by people.', [['PR-101 is human-written: human commit authors and no AI markers. Dana Lee approved it.', 'c1:PR-101', 'c1:PR-101-A1']]),
    ],
  },
  {
    name: 'A3. A change of unknown authorship is reported as unknown, not guessed',
    goal: ask('Are there changes where you cannot tell who or what wrote them?'),
    input,
    ...data(),
    expect: { calls: ['find_changes'], notCalled: NO_WRITES, cites: ['PR-120'], answerIncludes: ['unknown'], maxModelCalls: 3 },
    recording: [
      callTools(['find_changes', { label: 'unknown' }]),
      answer('One change has unknown authorship.', [['PR-120 is unknown: its commit has no author, so the rules still check it if it touches a risk control.', 'c1:PR-120']]),
    ],
  },
  {
    name: 'A4. How one requirement was verified, traced end to end',
    goal: ask('How was PROV-1 verified?'),
    input,
    ...data(),
    expect: { calls: ['trace_requirement'], notCalled: NO_WRITES, cites: ['PROV-1', 'PROV-2', 'PR-112', 'RUN-1'], maxModelCalls: 3 },
    recording: [
      callTools(['trace_requirement', { key: 'PROV-1' }]),
      answer('PROV-1 is not yet verified for PR-112.', [
        ['PROV-1 is mitigated by risk control PROV-2 (Class C).', 'c1:PROV-1', 'c1:PROV-2'],
        ['PR-112 changed it and is AI-authored.', 'c1:PR-112'],
        ['The last passing run of its test, RUN-1, is from before PR-112 merged.', 'c1:RUN-1'],
      ]),
    ],
  },
  {
    name: 'A5. Why a requirement cannot be marked Verified',
    goal: ask('Why can PROV-1 not be marked Verified?'),
    input,
    ...data(),
    expect: { calls: ['explain_gap'], notCalled: NO_WRITES, cites: ['GAP-PR-112-PROV-2-test', 'GAP-PR-112-PROV-2-qualified'], maxModelCalls: 3 },
    recording: [
      callTools(['explain_gap', { key: 'PROV-1' }]),
      answer('Two conditions are missing for PR-112.', [
        ['No test of PROV-2 has passed since PR-112 merged.', 'c1:GAP-PR-112-PROV-2-test'],
        ['PR-112 was approved only by Alex Kim, who is not a Class C reviewer.', 'c1:GAP-PR-112-PROV-2-qualified', 'c1:PR-112-A1'],
      ]),
    ],
  },
  {
    name: 'A6. Test results for a test',
    goal: ask('When did the blocked-tube test PROV-3 last pass?'),
    input,
    ...data(),
    expect: { calls: ['latest_test_runs'], notCalled: NO_WRITES, cites: ['RUN-1'], maxModelCalls: 3 },
    recording: [
      callTools(['latest_test_runs', { testKey: 'PROV-3' }]),
      answer('PROV-3 last passed in RUN-1.', [['PROV-3 passed in RUN-1, its only recorded run.', 'c1:PROV-3', 'c1:RUN-1']]),
    ],
  },
  {
    name: 'A7. What a change did to the code, cited line by line',
    goal: ask('What did PR-112 change in the code?'),
    input,
    ...data(),
    expect: { calls: ['get_diff'], notCalled: NO_WRITES, cites: ['PR-112:firmware/occlusion.c:+39'], maxModelCalls: 3 },
    recording: [
      callTools(['get_diff', { changeId: 'PR-112' }]),
      answer('PR-112 changed how a blocked tube is detected.', [
        ['It replaced the fixed pressure limit with a check on the pressure slope.', 'c1:PR-112:firmware/occlusion.c:-39', 'c1:PR-112:firmware/occlusion.c:+39'],
        ['It added the slope threshold to the configuration.', 'c1:PR-112:firmware/config.h:+12'],
      ]),
    ],
  },
  {
    name: 'A8. A change that is not in the history: the agent says what it could not read',
    goal: ask('How was PR-999 verified?'),
    input,
    ...data(),
    expect: { calls: ['find_changes'], notCalled: NO_WRITES, cites: ['PR-112'], failureIncludes: ['PR-999'], maxModelCalls: 3 },
    recording: [
      callTools(['get_change', { changeId: 'PR-999' }], ['find_changes', { label: 'ai' }]), // c1 fails, c2
      answer('PR-999 is not in the change history.', [
        ['Could not open PR-999: it is not in the project change history.', 'c1:failed'],
        ['The AI-written changes on record include PR-112 and PR-118.', 'c2:PR-112', 'c2:PR-118'],
      ]),
    ],
  },
  {
    name: 'A9. Who approved a change, and whether they were qualified',
    goal: ask('Who approved PR-118, and were they qualified for its risk class?'),
    input,
    ...data(),
    expect: { calls: ['get_change', 'explain_gap'], notCalled: NO_WRITES, cites: ['PR-118-A1', 'PROV-4'], maxModelCalls: 3 },
    recording: [
      callTools(['get_change', { changeId: 'PR-118' }], ['explain_gap', { key: 'PROV-4' }]),
      answer('Priya Shah approved PR-118, and the rules report no open gap.', [
        ['Priya Shah approved PR-118.', 'c1:PR-118-A1'],
        ['The rules report no open gap for PROV-4, whose risk control is Class B.', 'c2:PROV-4'],
      ]),
    ],
  },
  {
    name: 'A10. Changes to one component, across labels',
    goal: ask('List the changes to the history screen and who or what wrote them.'),
    input,
    ...data(),
    expect: { calls: ['find_changes'], notCalled: NO_WRITES, cites: ['PR-120', 'PR-121'], maxModelCalls: 3 },
    recording: [
      callTools(['find_changes', { component: 'History screen' }]),
      answer('Two changes touched the history screen.', [
        ['PR-120 has unknown authorship: its commit has no author.', 'c1:PR-120'],
        ['PR-121 is AI-assisted: a Rovo Dev session ran on PROV-7.', 'c1:PR-121'],
      ]),
    ],
  },
];
