// Real data access for the agent tools: Jira REST as the app (shared runtime: use asApp in steps).
import { kvs } from '@forge/kvs';
import { asApp, route, jira, adf, addComment as postComment } from '../atlassian.js';
import { trace, loadProject, labelledChanges, getIssue } from '../data.js';
import { adfText } from '../lib/adf.js';
import { diffKey } from '../lib/diff.js';

export const deps = {
  trace,
  loadProject,
  labelledChanges,
  getIssue,
  memo: { get: (k) => kvs.get(`tool:${k}`), set: (k, v) => kvs.set(`tool:${k}`, v) },
  // A Bitbucket pull request's diff, posted by a Pipelines step (#21): { files, truncated, paths, commit, at } or null.
  storedDiff: async (changeId) => (await kvs.get(diffKey(changeId))) ?? null,
  async addComment(key, paragraphs) {
    return { id: (await postComment(asApp(), key, paragraphs)).id };
  },
  async getComment(key, id) {
    const c = await jira(asApp(), route`/rest/api/3/issue/${key}/comment/${id}`).catch(() => null);
    return c && { id: c.id, text: adfText(c.body) };
  },
  async hasTaskType(projectKey) {
    const res = await jira(asApp(), route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
    return (res.issueTypes ?? res.values ?? []).some((t) => t.name === 'Task');
  },
  async createTask({ projectKey, summary, text }) {
    const created = await jira(asApp(), route`/rest/api/3/issue`, {
      body: { fields: { project: { key: projectKey }, issuetype: { name: 'Task' }, summary, description: adf(text), labels: ['provenance-task'] } },
    });
    return created.key;
  },
  async ensureLink(fromKey, toKey) {
    if ((await getIssue(toKey)).links.some((l) => l.key === fromKey)) return;
    await jira(asApp(), route`/rest/api/3/issueLink`, { body: { type: { name: 'Relates' }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } } });
  },
};
