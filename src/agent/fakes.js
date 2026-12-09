// In-memory data access for the agent tools: the real rules over a given history and trace graph.
// Used by the tool tests and by the golden eval scenarios, so evals run the real tool code.
import { evaluate, label, latestRun } from '../lib/provenance.js';

/**
 * fakeDeps({ history, config, graph })
 * graph: { [requirementKey]: { summary, riskControls: [{ key, summary, riskClass, tests: [testKey] }] } }
 */
export function fakeDeps({ history, config, graph, diffs = {} }) {
  const comments = [];
  const tasks = [];
  const memo = new Map();
  const approvalsOf = (c) => (c.approvals ?? []).map((a, i) => ({ id: `${c.id}-A${i + 1}`, name: a.name, at: a.at }));
  const node = (key) => {
    if (graph[key]) return { requirement: key, ...graph[key] };
    for (const [req, g] of Object.entries(graph)) {
      const rc = g.riskControls.find((r) => r.key === key);
      if (rc) return { requirement: req, summary: rc.summary, riskControls: [rc] };
    }
    throw new Error(`jira 404: ${key} does not exist`);
  };
  return {
    comments,
    tasks,
    taskType: true,
    async trace(key) {
      const n = node(key);
      const riskControls = n.riskControls.map((rc) => ({
        key: rc.key, summary: rc.summary, url: `https://site.test/browse/${rc.key}`, riskClass: rc.riskClass, testKeys: rc.tests,
        tests: rc.tests.map((t) => ({ key: t, summary: `Test ${t}`, url: `https://site.test/browse/${t}`, latestRun: latestRun(t, history.testRuns) ?? null })),
      }));
      const { changes, gaps } = evaluate({ requirement: { key }, riskControls, history, reviewerGroups: config.reviewerGroups });
      return {
        issue: { key, summary: n.summary, status: 'In Progress', type: graph[key] ? 'Requirement' : 'Risk Control', url: `https://site.test/browse/${key}`, projectKey: key.split('-')[0] },
        riskControls,
        changes: changes.map((c) => {
          const raw = history.changes.find((x) => x.id === c.id);
          return { ...c, title: raw.title, url: raw.url ?? null, release: raw.release, component: raw.component, mergedAt: raw.mergedAt, author: raw.author?.name ?? 'unknown', approvals: approvalsOf(raw) };
        }),
        gaps,
      };
    },
    loadProject: async () => ({ history, config }),
    labelledChanges: (h) => h.changes.map((c) => ({ ...c, author: c.author?.name ?? 'unknown', ...label(c, h.agentSessions), approvals: approvalsOf(c) })),
    storedDiff: async (changeId) => diffs[changeId] ?? null, // Pipelines diffs (#21)
    memo: { get: async (k) => memo.get(k), set: async (k, v) => void memo.set(k, v) },
    addComment: async (key, parts) => {
      const text = (x) => (typeof x === 'string' ? x : x.mention ? `@${x.mention}` : x.text);
      const c = { id: String(comments.length + 1), key, parts, text: parts.map((p) => p.map(text).join('')).join('\n') };
      comments.push(c);
      return { id: c.id };
    },
    getComment: async (key, id) => comments.find((c) => c.id === id),
    async hasTaskType() {
      return this.taskType;
    },
    createTask: async (t) => {
      tasks.push({ ...t, key: `${t.projectKey}-${50 + tasks.length}`, links: [] });
      return tasks.at(-1).key;
    },
    ensureLink: async (from, to) => {
      const t = tasks.find((x) => x.key === to);
      if (!t.links.some((l) => l.key === from)) t.links.push({ key: from });
    },
    getIssue: async (key) => {
      const t = tasks.find((x) => x.key === key);
      return { key, summary: t?.summary, status: 'To Do', links: t?.links ?? [] };
    },
  };
}
