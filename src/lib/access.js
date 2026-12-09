// Rovo actions read evidence as the app, so they first check that the person asking can see it (#81).
// Fable review S8: the same check getProject makes, for the project and any work item named.

const KEY = /^[A-Z][A-Z0-9]{1,9}-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9]{1,9}$/;
const up = (s) => String(s ?? '').trim().toUpperCase();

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
 * read(kind, key) reads as the user and throws when they can't. Any failure denies: a 404 is how
 * Jira says "not visible to you", and an error we can't read is not a yes. -> null or { error }
 */
export async function checkAccess(args, read, defaultProject) {
  const { projects, issues } = accessTargets(args, defaultProject);
  for (const [kind, keys] of [['project', projects], ['issue', issues]]) {
    for (const key of keys) {
      try {
        await read(kind, key);
      } catch (e) {
        if (e.status && e.status !== 404 && e.status !== 403 && e.status !== 401) console.warn(`access check for ${kind} ${key} failed: ${e.message}`);
        return { error: `You don't have access to ${kind === 'project' ? 'project' : 'work item'} ${key}, or it doesn't exist.` };
      }
    }
  }
  return null;
}
