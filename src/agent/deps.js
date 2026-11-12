// Real data access for the agent tools: Jira REST as the app (shared runtime: use asApp in steps).
import { asApp, route, jira, adf, addComment as postComment } from '../atlassian.js';
import { trace, loadProject, labelledChanges, searchKeys, getIssue } from '../data.js';

const textOf = (body) => JSON.stringify(body ?? '').replace(/"type":"[^"]*"|[{}[\]",:]|text|content|version|doc|paragraph/g, ' ').replace(/\s+/g, ' ');

export const deps = {
  trace,
  loadProject,
  labelledChanges,
  findIssues: searchKeys,
  getIssue,
  async listComments(key) {
    const res = await jira(asApp(), route`/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=50`);
    return (res.comments ?? []).map((c) => ({ id: c.id, text: textOf(c.body) }));
  },
  async addComment(key, paragraphs) {
    return { id: (await postComment(asApp(), key, paragraphs)).id };
  },
  // A Task linked to the test. Projects without a Task type get a comment on the test instead.
  async createTask({ projectKey, summary, text, linkTo }) {
    try {
      const created = await jira(asApp(), route`/rest/api/3/issue`, {
        body: { fields: { project: { key: projectKey }, issuetype: { name: 'Task' }, summary, description: adf(text), labels: ['provenance-task'] } },
      });
      await jira(asApp(), route`/rest/api/3/issueLink`, { body: { type: { name: 'Relates' }, inwardIssue: { key: linkTo }, outwardIssue: { key: created.key } } });
      return created.key;
    } catch (e) {
      if (e.status !== 400) throw e;
      await postComment(asApp(), linkTo, [[`${summary}. ${text}`]]);
      return linkTo;
    }
  },
};
