// Evidence agent and Auditor tools (issue #20), in the shape of the shared runtime's tool contract
// (hub packages/shared/agent/README.md, published 2026-11-12). Until the runtime is vendored they
// back the Rovo actions; then `createAgent({ tools: Object.values(tools) })` takes them as they are.
//
// AI investigates and proposes; the three-condition rule in lib/provenance.js decides; writes wait
// for a person (effect 'write'). Every item a person might open is registered with ctx.cite.
//
// Data access is injected (`makeTools(deps)`), so the tools run under `node --test` with fakes.
// src/agent/deps.js holds the real Jira-backed deps.

import { label as labelChange, latestRun } from '../lib/provenance.js';

const RULE =
  'An AI-authored, AI-assisted or unknown change on a risk control needs all three: (1) approval by a human who did not run the agent, (2) a linked test that passed after the change merged, (3) an approver in the reviewer group for the risk class.';
const DEFAULT_PROJECT = 'PROV'; // ponytail: the demo project; tools take projectKey when teams have more
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });
const up = (s) => String(s ?? '').trim().toUpperCase();
const trim = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n)}…` : String(s ?? ''));

// Attach citation tokens to everything a trace returns.
function citeTrace(t, ctx) {
  const c = (id) => ctx.cite(id);
  return {
    requirement: { ...t.issue, cite: c(t.issue.key) },
    riskControls: t.riskControls.map(({ testKeys, ...rc }) => ({
      ...rc,
      cite: c(rc.key),
      tests: rc.tests.map((x) => ({ ...x, cite: c(x.key), latestRun: x.latestRun && { ...x.latestRun, cite: c(x.latestRun.id) } })),
    })),
    changes: t.changes.map((ch) => ({ ...ch, cite: c(ch.id), approvals: ch.approvals.map((a) => ({ ...a, cite: c(a.id) })) })),
    openGaps: t.gaps.map((g) => ({ ...g, cite: c(g.id) })),
  };
}

export function makeTools(deps) {
  const trace_requirement = {
    name: 'trace_requirement',
    description:
      'Trace a requirement (or risk control) work item to its risk controls, tests and latest test runs, the code changes that name it (with AI authorship label and the evidence that set it), approvals, and open verification gaps.',
    effect: 'read',
    schema: obj({ key: str('Work item key of a requirement or risk control, e.g. PROV-1') }, ['key']),
    async run({ key }, ctx) {
      return citeTrace(await deps.trace(up(key)), ctx);
    },
  };

  const explain_gap = {
    name: 'explain_gap',
    description: 'Explain which of the three verification conditions are missing for each AI-written or unknown change on a requirement or risk control, and whether it can be marked Verified.',
    effect: 'read',
    schema: obj({ key: str('Work item key of a requirement or risk control') }, ['key']),
    async run({ key }, ctx) {
      const t = await deps.trace(up(key));
      return {
        workItem: { ...t.issue, cite: ctx.cite(t.issue.key) },
        rule: RULE,
        verdict: t.gaps.length ? 'Not sufficiently verified: cannot be marked Verified' : 'Sufficiently verified',
        openGaps: t.gaps.map((g) => {
          const ch = t.changes.find((x) => x.id === g.changeId);
          return { ...g, cite: ctx.cite(g.id), change: ch && { id: ch.id, title: ch.title, label: ch.label, source: ch.source, url: ch.url, cite: ctx.cite(ch.id) } };
        }),
      };
    },
  };

  const find_changes = {
    name: 'find_changes',
    description: 'List code changes in a project, filtered by authorship label (human, ai-authored, ai-assisted, unknown, or "ai" for any AI-written), component or topic, and release.',
    effect: 'read',
    schema: obj({
      label: str('human, ai-authored, ai-assisted, unknown, or ai'),
      component: str('Component or topic word, e.g. Alarms'),
      release: str('Release, e.g. 2.3'),
      projectKey: str('Jira project key; defaults to PROV'),
    }),
    async run(args, ctx) {
      const { history } = await deps.loadProject(up(args.projectKey) || DEFAULT_PROJECT);
      const want = (v) => String(v ?? '').trim().toLowerCase();
      const [lbl, comp, rel] = [want(args.label), want(args.component), want(args.release)];
      const changes = deps
        .labelledChanges(history)
        .filter(
          (c) =>
            (!lbl || c.label === lbl || (lbl === 'ai' && c.label.startsWith('ai-'))) &&
            (!comp || want(c.component).includes(comp) || want(c.title).includes(comp)) &&
            (!rel || want(c.release) === rel),
        )
        .map((c) => ({ ...c, cite: ctx.cite(c.id), approvals: c.approvals.map((a) => ({ ...a, cite: ctx.cite(a.id) })) }));
      return { count: changes.length, changes };
    },
  };

  const get_change = {
    name: 'get_change',
    description:
      'Read one code change in full: commits with authors and messages (AI trailers), approvals with times, merge time, linked work items, and its authorship label with the evidence. The code diff is not available yet (ADR 0006).',
    effect: 'read',
    schema: obj({ changeId: str('Change ID, e.g. PR-112'), projectKey: str('Jira project key; defaults to PROV') }, ['changeId']),
    async run({ changeId, projectKey }, ctx) {
      const { history } = await deps.loadProject(up(projectKey) || DEFAULT_PROJECT);
      const c = history.changes.find((x) => x.id === changeId);
      if (!c) throw new Error(`No change ${changeId} in the project history.`);
      const { label, source } = labelChange(c, history.agentSessions);
      return {
        id: c.id,
        cite: ctx.cite(c.id),
        title: c.title,
        url: c.url,
        release: c.release,
        component: c.component,
        workItems: (c.issueKeys ?? []).map((k) => ({ key: k, cite: ctx.cite(k) })),
        author: c.author?.name ?? 'unknown',
        mergedAt: c.mergedAt,
        label,
        labelSource: source,
        commits: (c.commits ?? []).map((m) => ({ sha: m.sha, author: m.author?.name ?? 'unknown', date: m.date, message: trim(m.message, 600) })),
        approvals: (c.approvals ?? []).map((a, i) => ({ id: `${c.id}-A${i + 1}`, cite: ctx.cite(`${c.id}-A${i + 1}`), name: a.name, at: a.at })),
        diff: null,
      };
    },
  };

  const latest_test_runs = {
    name: 'latest_test_runs',
    description: 'List the recorded runs of a Test work item, newest first, with result and time.',
    effect: 'read',
    schema: obj({ testKey: str('Test work item key, e.g. PROV-3'), projectKey: str('Jira project key; defaults to PROV') }, ['testKey']),
    async run({ testKey, projectKey }, ctx) {
      const key = up(testKey);
      const { history } = await deps.loadProject(up(projectKey) || DEFAULT_PROJECT);
      const runs = history.testRuns.filter((r) => r.testKey === key).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      return { test: { key, cite: ctx.cite(key) }, latest: latestRun(key, history.testRuns)?.id ?? null, runs: runs.slice(0, 20).map((r) => ({ ...r, cite: ctx.cite(r.id) })) };
    },
  };

  // --- Remediation proposals (write: the runtime pauses for a person's approval) ---

  // Reviewers can't be requested on the Bitbucket PR itself (ADR 0006), so the request goes on the
  // requirement where QA/RA and the reviewers see it.
  const request_qualified_review = {
    name: 'request_qualified_review',
    description:
      "Ask the qualified reviewers for a risk class to review a change, with a comment on the requirement naming the change, the gap and the reviewers. Use when a gap says 'Approver not in Class X reviewers' or 'No human approval'.",
    effect: 'write',
    schema: obj({ requirementKey: str('Requirement work item key'), changeId: str('Change ID, e.g. PR-112'), riskClass: str('Risk class letter, A to D') }, ['requirementKey', 'changeId', 'riskClass']),
    async run({ requirementKey, changeId, riskClass }, ctx) {
      const key = up(requirementKey);
      const cls = up(riskClass);
      const { config } = await deps.loadProject(key.split('-')[0]);
      const reviewers = config.reviewerGroups?.[cls] ?? [];
      if (!reviewers.length) throw new Error(`No reviewers configured for Class ${cls}.`);
      const marker = `[provenance ${ctx.idempotencyKey}]`;
      const existing = (await deps.listComments(key)).find((c) => c.text.includes(marker));
      const comment =
        existing ??
        (await deps.addComment(key, [
          [`Provenance asks for a Class ${cls} review of ${changeId}.`],
          [`Qualified reviewers: ${reviewers.join(', ')}. Please review and approve the pull request, or record why not.`],
          [marker],
        ]));
      const readBack = (await deps.listComments(key)).find((c) => c.id === comment.id);
      return { cite: ctx.cite(key), commentId: comment.id, readBack: readBack ? trim(readBack.text, 300) : null };
    },
  };

  const create_test_task = {
    name: 'create_test_task',
    description: 'Create a Jira task to run a linked test after a change merged, when a gap says there is no passing test since the change. Links the task to the test.',
    effect: 'write',
    schema: obj({ testKey: str('Test work item key'), changeId: str('Change ID the run must follow') }, ['testKey', 'changeId']),
    async run({ testKey, changeId }, ctx) {
      const key = up(testKey);
      const summary = `Run ${key} after ${changeId} merged`;
      const found = await deps.findIssues(`project = "${key.split('-')[0]}" AND labels = provenance-task AND summary ~ "\\"${summary}\\"" AND statusCategory != Done`);
      const task =
        found[0] ??
        (await deps.createTask({
          projectKey: key.split('-')[0],
          summary,
          text: `Provenance: ${changeId} changed code under the risk control that ${key} verifies, and ${key} has not passed since. Run it and record the result on ${key}. [provenance ${ctx.idempotencyKey}]`,
          linkTo: key,
        }));
      const readBack = await deps.getIssue(task);
      return { cite: ctx.cite(task), taskKey: task, readBack: { summary: readBack.summary, status: readBack.status } };
    },
  };

  return { trace_requirement, explain_gap, find_changes, get_change, latest_test_runs, request_qualified_review, create_test_task };
}
