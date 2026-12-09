// Reads the trace graph from Jira and the change history from project properties,
// then runs the pure rules. Used by the panel, the validator, the Rovo actions and the record.
import { createHash } from 'node:crypto';
import { asApp, route, jira, getProjectProperty, setProjectProperty, addComment } from './atlassian.js';
import { evaluate, label, coverage, latestRun } from './lib/provenance.js';
import { inProject } from './lib/access.js';

export const HISTORY = 'provenance-history';
export const CONFIG = 'provenance-config';
export const TYPES = { requirement: 'Requirement', riskControl: 'Risk Control', test: 'Test' };

const EMPTY_HISTORY = { changes: [], agentSessions: [], testRuns: [] };

export async function loadProject(projectKey) {
  const [history, config] = await Promise.all([getProjectProperty(asApp(), projectKey, HISTORY), getProjectProperty(asApp(), projectKey, CONFIG)]);
  return { history: { ...EMPTY_HISTORY, ...(history ?? {}) }, config: { reviewerGroups: {}, signoffs: {}, records: {}, commented: [], ...(config ?? {}) } };
}

export const saveHistory = (projectKey, history) => setProjectProperty(projectKey, HISTORY, history);
export const saveConfig = (projectKey, config) => setProjectProperty(projectKey, CONFIG, config);

let siteUrlCache;
export async function siteUrl() {
  siteUrlCache ??= (await jira(asApp(), route`/rest/api/3/serverInfo`)).baseUrl;
  return siteUrlCache;
}

const FIELDS = 'summary,status,issuetype,labels,issuelinks,project';

export async function getIssue(key) {
  const i = await jira(asApp(), route`/rest/api/3/issue/${key}?fields=${FIELDS}`);
  return {
    id: i.id,
    key: i.key,
    summary: i.fields.summary,
    status: i.fields.status?.name,
    type: i.fields.issuetype?.name,
    labels: i.fields.labels ?? [],
    projectKey: i.fields.project?.key,
    links: (i.fields.issuelinks ?? [])
      .map((l) => l.inwardIssue ?? l.outwardIssue)
      .filter(Boolean)
      .map((x) => ({ key: x.key, summary: x.fields?.summary, type: x.fields?.issuetype?.name })),
  };
}

export const riskClassOf = (labels) => (labels.map((l) => l.match(/^risk-class-([a-d])$/i)).find(Boolean)?.[1] ?? '').toUpperCase();

export async function searchKeys(jql) {
  const res = await jira(asApp(), route`/rest/api/3/search/jql`, { body: { jql, fields: ['summary'], maxResults: 100 } });
  return (res.issues ?? []).map((i) => i.key);
}

/**
 * trace(key): the requirement (or risk control) with its risk controls, tests, changes,
 * labels and gaps. Every row has an ID the agent and the record can cite.
 */
export async function trace(key, loaded) {
  const issue = await getIssue(key);
  const { history, config } = loaded ?? (await loadProject(issue.projectKey));
  const base = await siteUrl();
  const url = (k) => `${base}/browse/${k}`;

  // Only links inside this project: the trace is read as the app, and the person asking was checked
  // against this project only (#81). A project's history only covers its own work items anyway.
  const own = inProject(issue.projectKey);
  let rcKeys = [];
  if (issue.type === TYPES.requirement) rcKeys = issue.links.filter((l) => l.type === TYPES.riskControl && own(l)).map((l) => l.key);
  if (issue.type === TYPES.riskControl) rcKeys = [issue.key];
  const rcIssues = await Promise.all(rcKeys.map((k) => (k === issue.key ? issue : getIssue(k))));
  const riskControls = rcIssues.map((rc) => ({
    key: rc.key,
    summary: rc.summary,
    url: url(rc.key),
    riskClass: riskClassOf(rc.labels),
    testKeys: rc.links.filter((l) => l.type === TYPES.test && own(l)).map((l) => l.key),
    tests: rc.links
      .filter((l) => l.type === TYPES.test && own(l))
      .map((t) => ({ key: t.key, summary: t.summary, url: url(t.key), latestRun: latestRun(t.key, history.testRuns) ?? null })),
  }));

  const requirementKey = issue.type === TYPES.riskControl ? issue.links.find((l) => l.type === TYPES.requirement && own(l))?.key ?? issue.key : issue.key;
  const { changes, gaps } = evaluate({ requirement: { key: issue.key }, riskControls, history, reviewerGroups: config.reviewerGroups });
  const full = changes.map((c) => {
    const raw = history.changes.find((x) => x.id === c.id);
    return {
      ...c,
      title: raw.title,
      url: raw.url,
      release: raw.release,
      component: raw.component,
      mergedAt: raw.mergedAt,
      author: raw.author?.name ?? 'unknown',
      approvals: (raw.approvals ?? []).map((a, i) => ({ id: `${raw.id}-A${i + 1}`, name: a.name, at: a.at })),
    };
  });
  return {
    issue: { key: issue.key, summary: issue.summary, status: issue.status, type: issue.type, url: url(issue.key), projectKey: issue.projectKey },
    requirementKey,
    riskControls,
    changes: full,
    gaps,
    historySource: historySource(history),
  };
}

// All changes in a project, labelled, for find_changes and the record.
export function labelledChanges(history) {
  return history.changes.map((c) => ({
    id: c.id,
    title: c.title,
    url: c.url,
    release: c.release,
    component: c.component,
    issueKeys: c.issueKeys,
    mergedAt: c.mergedAt,
    author: c.author?.name ?? 'unknown',
    approvals: (c.approvals ?? []).map((a, i) => ({ id: `${c.id}-A${i + 1}`, name: a.name, at: a.at })),
    ...label(c, history.agentSessions),
  }));
}

export async function projectSummary(projectKey) {
  const loaded = await loadProject(projectKey);
  const reqKeys = await searchKeys(`project = "${projectKey}" AND issuetype = "${TYPES.requirement}" ORDER BY key ASC`);
  const traces = await Promise.all(reqKeys.map((k) => trace(k, loaded)));
  return { ...loaded, traces, coverage: coverage(loaded.history), changes: labelledChanges(loaded.history) };
}

// What the change history comes from, from the data itself: sample data, Bitbucket repositories or both.
export function historySource(history) {
  const parts = [];
  if (history.keyOf) parts.push('bundled sample history (demo data)');
  const repos = [...new Set((history.changes ?? []).filter((c) => c.origin === 'bitbucket').map((c) => c.id.replace(/-PR-\d+$/, '')))];
  if (repos.length) parts.push(`Bitbucket ${repos.join(', ')}`);
  return parts.length ? parts.join(' and ').replace(/^./, (c) => c.toUpperCase()) : null;
}

// A reported gap is remembered with a hash of its wording, so a gap whose wording changes (for example
// "Change not merged yet" becoming "No passing test since this change merged") is reported again.
const gapMark = (issueKey, g) => `${issueKey}:${g.id}#${createHash('sha256').update(g.text).digest('hex').slice(0, 12)}`;
const reported = (before, issueKey, g) => before.has(gapMark(issueKey, g)) || before.has(`${issueKey}:${g.id}`); // older marks had no hash

/**
 * Recompute gaps for the project and comment on each requirement and risk control where a
 * gap is newly open or its wording changed. The issue panel is collapsed by default, so a comment is
 * how people see it.
 */
export async function syncGaps(projectKey) {
  const summary = await projectSummary(projectKey);
  const before = new Set(summary.config.commented ?? []);
  const seenIds = new Set([...before].map((m) => m.split('#')[0]));
  const now = [];
  for (const t of summary.traces) {
    const fresh = t.gaps.filter((g) => !reported(before, t.issue.key, g));
    // Gaps already reported stay reported; new ones count only once their comment is posted,
    // so a failed comment is tried again next time.
    now.push(...t.gaps.filter((g) => reported(before, t.issue.key, g)).map((g) => gapMark(t.issue.key, g)));
    if (!fresh.length) continue;
    const changed = fresh.every((g) => seenIds.has(`${t.issue.key}:${g.id}`));
    let posted = true;
    for (const target of new Set([t.issue.key, ...fresh.map((g) => g.riskControl)])) {
      await addComment(asApp(), target, [
        [`Provenance: ${changed ? 'a verification gap changed' : 'a verification gap opened'} on ${t.issue.key} (${t.issue.summary}).`],
        ...fresh.map((g) => {
          const c = t.changes.find((x) => x.id === g.changeId);
          return [`${seenIds.has(`${t.issue.key}:${g.id}`) ? 'Now: ' : ''}${g.changeId} (${c?.label}, ${c?.source}) on risk control ${g.riskControl}: ${g.text}.`];
        }),
        [`"Verified" is blocked until these are closed. Open the Provenance panel on ${t.issue.key} for details.`],
      ]).catch((e) => {
        posted = false;
        console.warn(`could not comment on ${target}: ${e.message}`);
      });
    }
    if (posted) now.push(...fresh.map((g) => gapMark(t.issue.key, g)));
  }
  // Keep only open gaps, so a gap that closes and opens again is reported again.
  await saveConfig(projectKey, { ...summary.config, commented: now });
  return { open: summary.traces.reduce((n, t) => n + t.gaps.length, 0), traces: summary.traces };
}
