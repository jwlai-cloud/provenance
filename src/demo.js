// "Load demo data" (shared ADR 0003). Three short steps, each well under the 25 s resolver
// limit, run as the current user (a Jira admin). Safe to run twice.
import { randomUUID } from 'node:crypto';
import { asApp, asUser, route, jira, adf } from './atlassian.js';
import { loadProject, saveHistory, saveConfig, syncGaps, searchKeys, getIssue, TYPES } from './data.js';
import { ISSUES, HISTORY, REVIEWER_GROUPS, withKeys, mergeDemoHistory } from './lib/sample.js';

export const PROJECT_KEY = 'PROV';
const PROJECT_NAME = 'Insulin Pump (Provenance demo)';
const WORKFLOW = 'Provenance requirement workflow (demo)';
const WORKFLOW_SCHEME = 'Provenance demo workflow scheme';
const ISSUE_TYPE_SCHEME = 'Provenance demo issue types';
export const VALIDATOR_KEY = 'prov-verified-validator';

const DESCRIPTIONS = {
  [TYPES.requirement]: 'What the product must do (Provenance).',
  [TYPES.riskControl]: 'A control that reduces a hazard. Label risk-class-A to risk-class-C (Provenance).',
  [TYPES.test]: 'A verification test for a risk control (Provenance).',
};

async function ensureIssueTypes(user) {
  const all = await jira(user, route`/rest/api/3/issuetype`);
  const ids = {};
  for (const name of Object.values(TYPES)) {
    const found = all.find((t) => t.name === name && !t.scope);
    ids[name] = found ? found.id : (await jira(user, route`/rest/api/3/issuetype`, { body: { name, description: DESCRIPTIONS[name], type: 'standard' } })).id;
  }
  // Task, if the site has it, for "run test" tasks the agent proposes (create_test_task).
  const task = all.find((t) => t.name === 'Task' && !t.scope);
  if (task) ids.Task = task.id;
  return ids;
}

// The Requirement workflow: To Do -> In Progress -> Verified, with our validator on "Mark verified".
async function ensureWorkflow(user, validatorKey) {
  const found = await jira(user, route`/rest/api/3/workflows/search?workflowName=${WORKFLOW}`);
  if ((found.values ?? []).some((w) => w.name === WORKFLOW)) return { created: false };
  const statuses = await jira(user, route`/rest/api/3/status`);
  const ref = (name, category) => {
    const s = statuses.find((x) => x.name.toLowerCase() === name.toLowerCase());
    return { ...(s ? { id: s.id } : {}), name, statusCategory: category, statusReference: name.replace(/\s/g, '-').toLowerCase(), description: '' };
  };
  const st = [ref('To Do', 'TODO'), ref('In Progress', 'IN_PROGRESS'), ref('Verified', 'DONE')];
  const [todo, doing, verified] = st.map((s) => s.statusReference);
  const validators = validatorKey
    ? [{ ruleKey: 'forge:expression-validator', parameters: { key: validatorKey, config: '{}', id: randomUUID(), disabled: 'false', tag: '' } }]
    : [];
  const t = (id, name, type, to, from = [], extra = {}) => ({
    id, name, type, toStatusReference: to, description: '', actions: [], triggers: [], properties: {}, validators: [],
    links: from.map((f) => ({ fromStatusReference: f })),
    ...extra,
  });
  await jira(user, route`/rest/api/3/workflows/create`, {
    body: {
      scope: { type: 'GLOBAL' },
      statuses: st,
      workflows: [
        {
          name: WORKFLOW,
          description: 'Created by Provenance demo data. "Mark verified" is blocked while a verification gap is open.',
          startPointLayout: { x: -100, y: -150 },
          statuses: st.map((s, i) => ({ statusReference: s.statusReference, layout: { x: 120 + i * 200, y: 0 }, properties: {} })),
          transitions: [
            t('1', 'Create', 'INITIAL', todo),
            t('11', 'Start work', 'DIRECTED', doing, [todo]),
            t('21', 'Mark verified', 'DIRECTED', verified, [todo, doing], { validators }),
            t('31', 'Reopen', 'GLOBAL', todo),
          ],
        },
      ],
    },
  });
  return { created: true };
}

async function findWorkflowScheme(user) {
  const res = await jira(user, route`/rest/api/3/workflowscheme?maxResults=50`);
  return (res.values ?? []).find((s) => s.name === WORKFLOW_SCHEME);
}

async function findIssueTypeScheme(user) {
  const res = await jira(user, route`/rest/api/3/issuetypescheme?maxResults=50&queryString=${ISSUE_TYPE_SCHEME}`);
  return (res.values ?? []).find((s) => s.name === ISSUE_TYPE_SCHEME);
}

// Step 1: issue types, workflow with "Verified" and the validator, schemes, project.
export async function demoSetup({ accountId, validatorKey }) {
  const user = asUser();
  const typeIds = await ensureIssueTypes(user);
  try {
    const p = await jira(user, route`/rest/api/3/project/${PROJECT_KEY}`);
    return { projectKey: p.key, existed: true, validator: 'unchanged' };
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const wf = await ensureWorkflow(user, validatorKey);
  const wfScheme = (await findWorkflowScheme(user)) ?? (await jira(user, route`/rest/api/3/workflowscheme`, { body: { name: WORKFLOW_SCHEME, description: 'Provenance demo data', defaultWorkflow: WORKFLOW } }));
  const itScheme =
    (await findIssueTypeScheme(user))?.id ??
    (
      await jira(user, route`/rest/api/3/issuetypescheme`, {
        body: { name: ISSUE_TYPE_SCHEME, description: 'Provenance demo data', defaultIssueTypeId: typeIds[TYPES.requirement], issueTypeIds: Object.values(typeIds) },
      })
    ).issueTypeSchemeId;
  await jira(user, route`/rest/api/3/project`, {
    body: {
      key: PROJECT_KEY,
      name: PROJECT_NAME,
      description: 'Demo data created by Provenance. Safe to delete.',
      projectTypeKey: 'software',
      leadAccountId: accountId,
      assigneeType: 'UNASSIGNED',
      issueTypeScheme: Number(itScheme),
      workflowScheme: Number(wfScheme.id),
    },
  });
  return { projectKey: PROJECT_KEY, existed: false, validator: validatorKey ? (wf.created ? 'added' : 'existing workflow') : 'missing' };
}

// Step 2: requirements, risk controls, tests and their links. On a re-run, demo items are found
// by the keys stored at the last import first, then by summary; missing links are added again.
async function findDemoItem(item, storedKey) {
  if (storedKey) {
    try {
      const i = await jira(asApp(), route`/rest/api/3/issue/${storedKey}?fields=summary,project`);
      if (i.fields.project?.key === PROJECT_KEY && i.fields.summary === item.summary) return storedKey;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
  return (await searchKeys(`project = "${PROJECT_KEY}" AND summary ~ "\\"${item.summary.replace(/"/g, '')}\\"" AND labels = provenance-demo ORDER BY key ASC`))[0];
}

export async function demoIssues() {
  const user = asUser();
  const stored = (await loadProject(PROJECT_KEY)).history.keyOf ?? {};
  const keyOf = {};
  for (const item of ISSUES) {
    keyOf[item.ref] = await findDemoItem(item, stored[item.ref]);
    if (!keyOf[item.ref]) {
      keyOf[item.ref] = (
        await jira(user, route`/rest/api/3/issue`, {
          body: {
            fields: {
              project: { key: PROJECT_KEY },
              issuetype: { name: item.type },
              summary: item.summary,
              description: adf(item.text, 'Demo data created by Provenance.'),
              labels: ['provenance-demo', ...(item.riskClass ? [`risk-class-${item.riskClass}`] : [])],
            },
          },
        })
      ).key;
    }
    const linked = new Set((await getIssue(keyOf[item.ref])).links.map((l) => l.key));
    for (const target of item.links ?? []) {
      if (linked.has(keyOf[target])) continue;
      await jira(user, route`/rest/api/3/issueLink`, { body: { type: { name: 'Relates' }, inwardIssue: { key: keyOf[target] }, outwardIssue: { key: keyOf[item.ref] } } });
    }
  }
  return { keyOf };
}

// Step 3: import the bundled change history and reviewer groups, then check and comment.
// Running it again keeps approvals, test runs and reviewer groups the user changed (issue #19).
export async function demoHistory({ keyOf }) {
  const { history: existing, config } = await loadProject(PROJECT_KEY);
  const { history, kept } = mergeDemoHistory(existing, { ...withKeys(HISTORY, keyOf), keyOf });
  await saveHistory(PROJECT_KEY, { ...history, importedAt: new Date().toISOString() });
  const hasGroups = Object.values(config.reviewerGroups ?? {}).some((g) => g?.length);
  await saveConfig(PROJECT_KEY, kept && hasGroups ? config : { ...config, reviewerGroups: REVIEWER_GROUPS, commented: kept ? config.commented : [] });
  return { ...(await syncGaps(PROJECT_KEY)), kept };
}
