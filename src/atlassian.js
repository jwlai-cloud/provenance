// Jira and Confluence REST calls. Product APIs only: no outside fetch.
import api, { route } from '@forge/api';

export { route };
export const asApp = () => api.asApp();
export const asUser = () => api.asUser();

async function call(client, product, path, options) {
  const res = await client[product](path, {
    method: options?.method ?? (options?.body ? 'POST' : 'GET'),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${product} ${res.status}: ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

export const jira = (client, path, options) => call(client, 'requestJira', path, options);
export const confluence = (client, path, options) => call(client, 'requestConfluence', path, options);

// Shared state lives in Jira project properties, not Forge storage: Forge storage is split
// per Atlassian app, and Rovo actions may run on the Confluence side (DDG ADR 0005).
// ponytail: one property per kind, max 32,768 characters each. The demo history is ~6 KB.
// Split per release once real Bitbucket history outgrows it.
export async function getProjectProperty(client, projectKey, name) {
  try {
    return (await jira(client, route`/rest/api/3/project/${projectKey}/properties/${name}`))?.value ?? null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function setProjectProperty(projectKey, name, value) {
  let lastError;
  // As the app first; as the user if the app may not administer the project.
  for (const client of [asApp, asUser]) {
    try {
      return await jira(client(), route`/rest/api/3/project/${projectKey}/properties/${name}`, { method: 'PUT', body: value });
    } catch (e) {
      lastError = e;
      if (![401, 403].includes(e.status)) throw e;
    }
  }
  throw lastError;
}

// Comment as the app. `parts` is a list of paragraphs; each a list of strings or { text, href }.
export function addComment(client, issueKey, parts) {
  const body = {
    type: 'doc',
    version: 1,
    content: parts.map((p) => ({
      type: 'paragraph',
      content: p.map((x) => {
        if (typeof x === 'string') return { type: 'text', text: x };
        if (x.mention) return { type: 'mention', attrs: { id: x.mention } }; // Jira shows the name and notifies
        return { type: 'text', text: x.text, marks: [{ type: 'link', attrs: { href: x.href } }] };
      }),
    })),
  };
  return jira(client, route`/rest/api/3/issue/${issueKey}/comment`, { body: { body } });
}

export const adf = (...paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
