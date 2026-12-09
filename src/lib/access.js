// Rovo actions read evidence as the app, so they first check that the person asking can see it (#81).
// Fable review S8: the same check getProject makes, for the project and any work item named.

const KEY = /^[A-Z][A-Z0-9]{1,9}-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9]{1,9}$/;
const up = (s) => String(s ?? '').trim().toUpperCase();

/** A link filter: only work items in this project (the trace follows links as the app). */
export const inProject = (projectKey) => (link) => String(link?.key ?? '').split('-')[0] === projectKey;

/** What to read as the user before answering: { projects: [key], issues: [key] }. */
export function accessTargets(args = {}, defaultProject = 'PROV') {
  const issues = [args.key, args.testKey, args.issueKey].map(up).filter((k) => KEY.test(k));
  const projects = new Set(issues.map((k) => k.split('-')[0]));
  const p = up(args.projectKey);
  if (PROJECT.test(p)) projects.add(p);
  // The tools fall back to the demo project when nothing names one; that one is checked too.
  if (!projects.size) projects.add(defaultProject);
  return { projects: [...projects], issues: [...new Set(issues)] };
}

/**
 * read(kind, key) reads as the user and throws when they can't; an issue read returns the issue, so a
 * moved work item's real project is checked too. Any failure denies: a 404 is how Jira says "not
 * visible to you", and an error we can't read is not a yes. -> null or { error }
 */
export async function checkAccess(args, read, defaultProject) {
  const { projects, issues } = accessTargets(args, defaultProject);
  const deny = (kind, key) => (e) => {
    if (e.status === 401) throw Object.assign(new Error('consent'), { denied: { error: 'Provenance could not read Jira as you. Open the Provenance page in Jira once to give the app consent, then ask again.' } });
    if (e.status && ![403, 404].includes(e.status)) console.warn(`access check for ${kind} ${key} failed: ${e.message}`);
    throw Object.assign(new Error('denied'), { denied: { error: `You don't have access to ${kind === 'project' ? 'project' : 'work item'} ${key}, or it doesn't exist.` } });
  };
  const readProject = (key) => read('project', key).catch(deny('project', key));
  try {
    const found = await Promise.all([...projects.map(readProject), ...issues.map((key) => read('issue', key).catch(deny('issue', key)))]);
    const moved = [...new Set(found.slice(projects.length).map((i) => i?.fields?.project?.key).filter((p) => p && !projects.includes(p)))];
    await Promise.all(moved.map(readProject));
    return null;
  } catch (e) {
    if (e.denied) return e.denied;
    throw e;
  }
}
