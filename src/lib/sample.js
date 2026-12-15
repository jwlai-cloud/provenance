// Bundled demo data (shared ADR 0003): a small insulin-pump project and its change history.
// Issue references are symbolic (REQ_TUBE...) and swapped for the real keys at import.

export const ISSUES = [
  { ref: 'REQ_TUBE', type: 'Requirement', summary: 'Pump stops insulin when the tube is blocked', text: 'If the tube to the patient is blocked, the pump stops delivering insulin and sounds an alarm.' },
  { ref: 'RC_TUBE', type: 'Risk Control', riskClass: 'C', summary: 'Detect a blocked tube from rising pressure and stop the motor within 2 seconds', text: 'Risk: insulin builds up behind a blocked tube and is delivered all at once when it clears. Control: stop the motor when pressure rises above the limit.', links: ['REQ_TUBE'] },
  { ref: 'TEST_TUBE', type: 'Test', summary: 'Blocked-tube test: pump stops within 2 seconds of a pressure rise', text: 'Clamp the tube on the test rig and check the motor stops and the alarm sounds within 2 seconds.', links: ['RC_TUBE'] },
  { ref: 'REQ_BATTERY', type: 'Requirement', summary: 'Pump warns the user 30 minutes before the battery runs out', text: 'The user gets a sound and an on-screen warning 30 minutes before the battery is empty.' },
  { ref: 'RC_BATTERY', type: 'Risk Control', riskClass: 'B', summary: 'Low-battery alarm sounds and shows on screen', text: 'Risk: the pump stops without warning. Control: alarm at 30 minutes of charge left.', links: ['REQ_BATTERY'] },
  { ref: 'TEST_BATTERY', type: 'Test', summary: 'Low-battery test: alarm at 30 minutes of charge left', text: 'Run the pump on a simulated battery and check the alarm.', links: ['RC_BATTERY'] },
  { ref: 'REQ_HISTORY', type: 'Requirement', summary: 'Pump shows the last 30 doses on the history screen', text: 'The user can see the time and size of the last 30 doses.' },
];

const p = (name, email, extra = {}) => ({ name, email, ...extra });
export const PEOPLE = {
  sam: p('Sam Patel', 'sam.patel@pump.example'),
  alex: p('Alex Kim', 'alex.kim@pump.example'),
  dana: p('Dana Lee', 'dana.lee@pump.example'),
  priya: p('Priya Shah', 'priya.shah@pump.example'),
  // Invented names only (#97): no third-party product names in the demo. An app user is an agent account,
  // as Bitbucket marks apps; a [bot] co-author is an AI tool (src/lib/provenance.js).
  agent: p('Pumpline Agent', 'pumpline-agent@pump.example', { type: 'app_user' }),
};

export const REVIEWER_GROUPS = {
  A: [PEOPLE.alex.email, PEOPLE.priya.email, PEOPLE.dana.email],
  B: [PEOPLE.priya.email, PEOPLE.dana.email],
  C: [PEOPLE.dana.email],
};

// Sample changes have no URL: they are not in a real repository, and a link would be broken.

export const HISTORY = {
  source: 'Bundled sample history (demo data)',
  changes: [
    {
      id: 'PR-101',
      title: 'Add pressure check to the delivery loop',
      url: null,
      release: '2.2',
      component: 'Alarms',
      issueKeys: ['RC_TUBE'],
      author: PEOPLE.sam,
      mergedAt: '2026-09-02T10:00:00Z',
      commits: [{ sha: 'a1c9e0f2b7', author: PEOPLE.sam, date: '2026-09-01T15:00:00Z', message: 'Add pressure check to the delivery loop\n\nRefs RC_TUBE' }],
      approvals: [{ ...PEOPLE.dana, at: '2026-09-02T09:30:00Z' }],
    },
    {
      id: 'PR-112',
      title: 'Faster blocked-tube detection',
      url: null,
      release: '2.3',
      component: 'Alarms',
      issueKeys: ['RC_TUBE'],
      author: PEOPLE.sam,
      mergedAt: '2026-10-20T14:00:00Z',
      commits: [
        {
          sha: 'c47d1e88aa',
          author: PEOPLE.agent,
          date: '2026-10-19T11:00:00Z',
          message: 'Detect a blocked tube from the pressure slope, not a fixed limit\n\nRefs RC_TUBE\nAgent-Logs-Url: https://agents.pump.example/sessions/8812',
        },
      ],
      approvals: [{ ...PEOPLE.alex, at: '2026-10-20T13:00:00Z' }],
      // Sample diff (#21): [kind, line number, text]; '+' added, '-' removed, '=' unchanged. Real
      // Bitbucket changes have no diff yet (the source is open, ADR 0006).
      diff: [
        {
          path: 'firmware/occlusion.c',
          lines: [
            ['=', 38, 'void check_occlusion(const pressure_window_t *window) {'],
            ['-', 39, '  if (latest_pressure(window) > OCCLUSION_LIMIT_KPA) {'],
            ['+', 39, '  if (pressure_slope(window) > OCCLUSION_SLOPE_KPA_PER_S) {'],
            ['=', 40, '    motor_stop(MOTOR_STOP_OCCLUSION);'],
            ['=', 41, '    alarm_raise(ALARM_OCCLUSION);'],
            ['=', 42, '  }'],
          ],
        },
        { path: 'firmware/config.h', lines: [['+', 12, '#define OCCLUSION_SLOPE_KPA_PER_S 8']] },
      ],
    },
    {
      id: 'PR-118',
      title: 'Low-battery alarm at 30 minutes',
      url: null,
      release: '2.3',
      component: 'Alarms',
      issueKeys: ['RC_BATTERY'],
      author: PEOPLE.alex,
      mergedAt: '2026-10-22T09:00:00Z',
      commits: [
        {
          sha: 'e02b55f1c3',
          author: PEOPLE.alex,
          date: '2026-10-21T16:00:00Z',
          message: 'Sound the low-battery alarm at 30 minutes left\n\nRefs RC_BATTERY\nCo-Authored-By: Pumpline Assist [bot] <pumpline-assist@pump.example>',
        },
      ],
      approvals: [{ ...PEOPLE.priya, at: '2026-10-22T08:00:00Z' }],
      diff: [
        {
          path: 'ui/battery_screen.c',
          lines: [
            ['=', 20, 'void draw_battery_icon(int minutes_left) {'],
            ['-', 21, '  set_icon_colour(minutes_left < 30 ? RED : GREEN);'],
            ['+', 21, '  set_icon_colour(minutes_left < 30 ? AMBER : GREEN);'],
            ['=', 22, '}'],
          ],
        },
      ],
    },
    {
      id: 'PR-120',
      title: 'History screen shows 30 doses',
      url: null,
      release: '2.3',
      component: 'History screen',
      issueKeys: ['REQ_HISTORY'],
      author: PEOPLE.priya,
      mergedAt: '2026-10-25T12:00:00Z',
      // Squash-imported from an old mirror: commit author was lost.
      commits: [{ sha: '9f3a21bb04', author: null, date: '2026-10-25T11:00:00Z', message: 'History screen: keep 30 entries\n\nRefs REQ_HISTORY' }],
      approvals: [{ ...PEOPLE.alex, at: '2026-10-25T11:30:00Z' }],
    },
    {
      id: 'PR-121',
      title: 'Show dose times in the user time zone',
      url: null,
      release: '2.3',
      component: 'History screen',
      issueKeys: ['REQ_HISTORY'],
      author: PEOPLE.alex,
      mergedAt: '2026-10-28T12:00:00Z',
      commits: [{ sha: '5b8e7c0d19', author: PEOPLE.alex, date: '2026-10-28T10:00:00Z', message: 'Dose times in local time zone\n\nRefs REQ_HISTORY' }],
      approvals: [{ ...PEOPLE.priya, at: '2026-10-28T11:00:00Z' }],
    },
  ],
  agentSessions: [{ issueKey: 'REQ_HISTORY', tool: 'Rovo Dev', by: PEOPLE.alex, at: '2026-10-28T09:00:00Z' }],
  testRuns: [
    { id: 'RUN-1', testKey: 'TEST_TUBE', result: 'passed', at: '2026-09-03T10:00:00Z', by: 'Test rig 2' },
    { id: 'RUN-2', testKey: 'TEST_BATTERY', result: 'passed', at: '2026-10-23T10:00:00Z', by: 'Test rig 1' },
  ],
};

// The demo fix for PR-112: a Class C reviewer approves.
export const DEMO_FIX_APPROVAL = { changeId: 'PR-112', approval: PEOPLE.dana };

// Swap symbolic refs for real issue keys.
export function withKeys(history, keyOf) {
  const k = (ref) => keyOf[ref] ?? ref;
  return {
    ...history,
    changes: history.changes.map((c) => ({
      ...c,
      issueKeys: c.issueKeys.map(k),
      commits: c.commits.map((m) => ({ ...m, message: m.message.replace(/\b(REQ|RC|TEST)_[A-Z]+\b/g, k) })),
    })),
    agentSessions: history.agentSessions.map((s) => ({ ...s, issueKey: k(s.issueKey) })),
    testRuns: history.testRuns.map((r) => ({ ...r, testKey: k(r.testKey) })),
  };
}

/**
 * Re-running Load demo data must not undo what the user did (issue #19).
 * Existing changes, approvals and test runs are kept. If a demo work item was recreated with a new
 * key, the old key is rewritten to the new one. Only sample items that are missing are added.
 * -> { history, kept }
 */
export function mergeDemoHistory(existing, fresh) {
  const hasData = (existing?.changes?.length ?? 0) + (existing?.testRuns?.length ?? 0) > 0;
  if (!hasData) return { history: fresh, kept: false };
  const moved = {};
  for (const [ref, key] of Object.entries(fresh.keyOf ?? {})) {
    const old = existing.keyOf?.[ref];
    if (old && old !== key) moved[old] = key;
  }
  const k = (key) => moved[key] ?? key;
  const old = {
    changes: (existing.changes ?? []).map((c) => ({ ...c, issueKeys: (c.issueKeys ?? []).map(k) })),
    agentSessions: (existing.agentSessions ?? []).map((x) => ({ ...x, issueKey: k(x.issueKey) })),
    testRuns: (existing.testRuns ?? []).map((r) => ({ ...r, testKey: k(r.testKey) })),
  };
  const add = (have = [], next = [], id) => {
    const ids = new Set(have.map(id));
    return [...have, ...next.filter((x) => !ids.has(id(x)))];
  };
  return {
    kept: true,
    history: {
      ...existing,
      keyOf: fresh.keyOf,
      source: existing.source && existing.source !== fresh.source ? existing.source : fresh.source,
      // Sample changes take the sample's current fields (approvals the user added are kept);
      // changes from Bitbucket are left as they are.
      changes: add(
        old.changes.map((c) => {
          const f = fresh.changes.find((x) => x.id === c.id);
          return f && !c.origin ? { ...c, url: f.url, title: f.title, commits: f.commits, ...(f.diff && { diff: f.diff }) } : c; // diff: #21; commits: #97
        }),
        fresh.changes,
        (c) => c.id,
      ),
      agentSessions: add(old.agentSessions, fresh.agentSessions, (x) => `${x.issueKey}@${x.at}`),
      // ponytail: test runs dedupe by ID. Sample runs are fixed at RUN-1 and RUN-2 and user runs
      // take the next free number, so they cannot collide unless the sample grows.
      testRuns: add(old.testRuns, fresh.testRuns, (r) => r.id),
    },
  };
}
