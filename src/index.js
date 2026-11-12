import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { randomUUID } from 'node:crypto';
import { asUser, route, jira } from './atlassian.js';
import { loadProject, saveHistory, saveConfig, syncGaps, trace, getIssue, projectSummary, labelledChanges, TYPES } from './data.js';
import { demoSetup, demoIssues, demoHistory, PROJECT_KEY, VALIDATOR_KEY } from './demo.js';
import { evidenceRows, writeNarrative, answerQuestion, recordBody, ensureSpace, upsertPage, getPage, sha256 } from './record.js';
import { DEMO_FIX_APPROVAL } from './lib/sample.js';

const resolver = new Resolver();
const queue = new Queue({ key: 'prov-jobs' });
const norm = (s) => String(s ?? '').trim();
const projectOf = (payload) => (norm(payload?.projectKey) || PROJECT_KEY).toUpperCase();

async function whoAmI() {
  try {
    return (await jira(asUser(), route`/rest/api/3/myself`)).displayName;
  } catch {
    return 'a Jira user';
  }
}

// "Changed since sign-off" (ADR 0003): compare the stored version and hash with the live page.
async function recordStatus(config) {
  const out = [];
  for (const [release, rec] of Object.entries(config.records ?? {})) {
    const so = config.signoffs?.[release];
    let changed = null;
    let error = null;
    if (so) {
      try {
        const page = await getPage(so.pageId);
        changed = page.version !== so.version || sha256(page.storage) !== so.sha256;
      } catch (e) {
        error = e.message;
      }
    }
    out.push({ release, ...rec, signoff: so ?? null, changedSinceSignoff: changed, error });
  }
  return out;
}

// ---------- Issue panel ----------

resolver.define('getPanel', async ({ context }) => {
  const key = context.extension?.issue?.key;
  const issue = await getIssue(key);
  const { history, config } = await loadProject(issue.projectKey);
  const isDemo = !!history.keyOf;
  if (issue.type === TYPES.test) {
    const runs = history.testRuns.filter((r) => r.testKey === key).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return { kind: 'test', issue, runs, isDemo };
  }
  if (![TYPES.requirement, TYPES.riskControl].includes(issue.type)) return { kind: 'other', issue };
  const t = await trace(key, { history, config });
  const records = issue.type === TYPES.requirement ? await recordStatus(config).catch(() => []) : [];
  return { kind: 'trace', ...t, records, isDemo, demoFix: isDemo ? DEMO_FIX_APPROVAL.changeId : null };
});

resolver.define('recordTestRun', async ({ payload, context }) => {
  const testKey = norm(context.extension?.issue?.key ?? payload.testKey);
  const result = payload.result === 'passed' ? 'passed' : 'failed';
  const issue = await getIssue(testKey);
  if (issue.type !== TYPES.test) throw new Error('Test runs can only be recorded on a Test work item.');
  const { history } = await loadProject(issue.projectKey);
  // ponytail: read-change-write of one property, no lock. Two runs recorded in the same second can
  // lose one. Move test runs to one Forge storage key each if teams record runs concurrently.
  const id = `RUN-${Math.max(0, ...history.testRuns.map((r) => Number(String(r.id).replace(/\D/g, '')) || 0)) + 1}`;
  history.testRuns.push({ id, testKey, result, at: new Date().toISOString(), by: await whoAmI() });
  await saveHistory(issue.projectKey, history);
  await syncGaps(issue.projectKey);
  return { id };
});

// Demo only: the Class C reviewer approves PR-112. Real approvals come from Bitbucket.
resolver.define('demoApprove', async ({ context }) => {
  const issue = await getIssue(context.extension?.issue?.key);
  const { history } = await loadProject(issue.projectKey);
  if (!history.keyOf) throw new Error('Only available on demo data.');
  const change = history.changes.find((c) => c.id === DEMO_FIX_APPROVAL.changeId);
  if (!change.approvals.some((a) => a.email === DEMO_FIX_APPROVAL.approval.email)) {
    change.approvals.push({ ...DEMO_FIX_APPROVAL.approval, at: new Date().toISOString() });
    await saveHistory(issue.projectKey, history);
  }
  return syncGaps(issue.projectKey);
});

// ---------- Global page ----------

// Validator extension key for the workflow rule: same app and environment as this module.
function validatorKeyFrom(context) {
  const m = String(context.localId ?? '').match(/^(ari:cloud:ecosystem::extension\/[^/]+\/[^/]+\/static\/)/);
  if (m) return `${m[1]}${VALIDATOR_KEY}`;
  if (context.appId && context.environmentId) return `ari:cloud:ecosystem::extension/${context.appId}/${context.environmentId}/static/${VALIDATOR_KEY}`;
  console.warn(`no validator key from context: ${JSON.stringify(Object.keys(context))} localId=${context.localId}`);
  return null;
}

resolver.define('demoSetup', ({ context }) => demoSetup({ accountId: context.accountId, validatorKey: validatorKeyFrom(context) }));
resolver.define('demoIssues', () => demoIssues());
resolver.define('demoHistory', ({ payload }) => demoHistory({ keyOf: payload.keyOf }));

resolver.define('getProject', async ({ payload }) => {
  const projectKey = projectOf(payload);
  try {
    await jira(asUser(), route`/rest/api/3/project/${projectKey}`);
  } catch (e) {
    if (e.status === 404) return { projectKey, missing: true };
    throw e;
  }
  const s = await projectSummary(projectKey);
  return {
    projectKey,
    coverage: s.coverage,
    changes: s.changes,
    reviewerGroups: s.config.reviewerGroups,
    gaps: s.traces.flatMap((t) => t.gaps.map((g) => ({ ...g, requirement: t.issue.key }))),
    requirements: s.traces.map((t) => ({ key: t.issue.key, summary: t.issue.summary, url: t.issue.url, status: t.issue.status, gaps: t.gaps.length })),
    releases: [...new Set(s.history.changes.map((c) => c.release).filter(Boolean))].sort(),
    records: await recordStatus(s.config).catch(() => []),
    historySource: s.history.source ?? null,
  };
});

resolver.define('saveReviewerGroups', async ({ payload }) => {
  const projectKey = projectOf(payload);
  const { config } = await loadProject(projectKey);
  const groups = {};
  for (const [k, v] of Object.entries(payload.groups ?? {})) {
    if (!/^[A-D]$/.test(k)) continue;
    groups[k] = String(v).split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));
  }
  await saveConfig(projectKey, { ...config, reviewerGroups: groups });
  await syncGaps(projectKey);
  return { ok: true };
});

const recordTitle = (projectKey, release) => `Change-control record: ${projectKey} release ${release}`;

// Step 1 of the record: tables now (as the user), narrative later (async, Opus 5).
resolver.define('generateRecord', async ({ payload }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  if (!release) throw new Error('Choose a release.');
  const summary = await projectSummary(projectKey);
  const rows = evidenceRows(summary, release);
  const space = await ensureSpace();
  const page = await upsertPage({ spaceId: space.id, pageId: summary.config.records?.[release]?.pageId, title: recordTitle(projectKey, release), storage: recordBody({ summary, rows, release, projectKey }) });
  const signoffs = { ...summary.config.signoffs };
  delete signoffs[release]; // a regenerated record needs a new sign-off
  await saveConfig(projectKey, { ...summary.config, records: { ...summary.config.records, [release]: { pageId: page.id, url: page.url, spaceId: space.id } }, signoffs });
  const jobId = randomUUID();
  await kvs.set(`job:${jobId}`, { status: 'pending' });
  await queue.push({ body: { type: 'narrative', jobId, rows, release } });
  return { jobId, pageId: page.id, url: page.url };
});

resolver.define('getJob', async ({ payload }) => (await kvs.get(`job:${String(payload.jobId)}`)) ?? { status: 'pending' });

// Step 2: put the narrative into the page.
resolver.define('finishRecord', async ({ payload }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  const job = await kvs.get(`job:${String(payload.jobId)}`);
  if (job?.status !== 'done') throw new Error('The summary is not ready yet.');
  const summary = await projectSummary(projectKey);
  const rows = evidenceRows(summary, release);
  // Keep only sentences whose rows still exist after any data change since the job started.
  const ids = new Set(rows.map((r) => r.id));
  const narrative = { ...job.narrative, claims: job.narrative.claims.filter((c) => c.rowIds.every((id) => ids.has(id))) };
  const rec = summary.config.records?.[release];
  const page = await upsertPage({ pageId: rec?.pageId, spaceId: rec?.spaceId, title: recordTitle(projectKey, release), storage: recordBody({ summary, rows, release, narrative, projectKey }) });
  return { url: page.url, source: job.source, kept: narrative.claims.length, dropped: job.narrative.dropped };
});

resolver.define('signOff', async ({ payload }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  const { config } = await loadProject(projectKey);
  const rec = config.records?.[release];
  if (!rec) throw new Error('Generate the record first.');
  const page = await getPage(rec.pageId);
  const signoffs = { ...config.signoffs, [release]: { pageId: page.id, version: page.version, sha256: sha256(page.storage), by: await whoAmI(), at: new Date().toISOString() } };
  await saveConfig(projectKey, { ...config, signoffs });
  return signoffs[release];
});

export const handler = resolver.getDefinitions();

// ---------- Async consumer: model calls longer than a resolver allows ----------

export async function runJob(event) {
  const body = event.body ?? {};
  if (body.type !== 'narrative') return console.warn(`unknown job type: ${body.type}`);
  try {
    const narrative = await writeNarrative(body.rows, body.release);
    console.log(`narrative ${body.release}: ${narrative.claims.length} kept, ${narrative.dropped} dropped (${narrative.source}${narrative.reason ? `: ${narrative.reason}` : ''})`);
    await kvs.set(`job:${body.jobId}`, { status: 'done', narrative: { claims: narrative.claims, dropped: narrative.dropped }, source: narrative.source });
  } catch (e) {
    console.error(`narrative failed: ${e.message}`);
    await kvs.set(`job:${body.jobId}`, { status: 'error', error: 'Could not write the summary. The tables are complete; try again.' });
  }
}

// ---------- Workflow validator: Requirement -> Verified (ADR 0002, 0004) ----------

export async function validateVerified(args) {
  const key = args?.issue?.key;
  try {
    const issue = await getIssue(key);
    if (issue.type !== TYPES.requirement) return { result: true };
    const t = await trace(key);
    if (!t.gaps.length) return { result: true };
    const lines = t.gaps.map((g) => `${g.changeId} on ${g.riskControl}: ${g.text}`);
    return { result: false, errorMessage: `Provenance: ${key} cannot be marked Verified. ${t.gaps.length} verification gap${t.gaps.length === 1 ? '' : 's'} open: ${lines.join('; ')}.` };
  } catch (e) {
    // Fail closed: a regulated gate must not open because the check could not run.
    console.error(`validator failed for ${key}: ${e.message}`);
    return { result: false, errorMessage: `Provenance could not check ${key} (${e.message.slice(0, 120)}). Try again.` };
  }
}

// ---------- Rovo actions (ADR 0005) ----------

const actionKey = (payload) => norm(payload?.key ?? payload?.issueKey).toUpperCase();

export async function traceRequirementAction(payload) {
  const key = actionKey(payload);
  if (!key) return { error: 'Give a requirement work item key, e.g. PROV-1.' };
  const t = await trace(key);
  return {
    note: 'Cite row IDs (issue keys, change IDs like PR-112, approval IDs like PR-112-A1, test run IDs like RUN-2, gap IDs) for every claim.',
    requirement: t.issue,
    riskControls: t.riskControls.map(({ testKeys, ...rc }) => rc),
    changes: t.changes,
    openGaps: t.gaps,
  };
}

export async function explainGapAction(payload) {
  const key = actionKey(payload);
  if (!key) return { error: 'Give a requirement or risk control key.' };
  const t = await trace(key);
  return {
    workItem: t.issue,
    rule: 'An AI-authored, AI-assisted or unknown change on a risk control needs all three: (1) approval by a human who did not run the agent, (2) a linked test that passed after the change merged, (3) an approver in the reviewer group for the risk class.',
    openGaps: t.gaps.map((g) => ({ ...g, change: t.changes.find((c) => c.id === g.changeId) })),
    verdict: t.gaps.length ? 'Not sufficiently verified' : 'Sufficiently verified',
  };
}

export async function findChangesAction(payload) {
  // ponytail: defaults to the demo project. Ask for projectKey once teams use several projects.
  const { history } = await loadProject(projectOf(payload));
  const want = (v) => norm(v).toLowerCase();
  const lbl = want(payload?.label);
  const comp = want(payload?.component);
  const rel = want(payload?.release);
  const changes = labelledChanges(history).filter(
    (c) =>
      (!lbl || c.label === lbl || (lbl === 'ai' && c.label.startsWith('ai-'))) &&
      (!comp || want(c.component).includes(comp) || want(c.title).includes(comp)) &&
      (!rel || want(c.release) === rel),
  );
  return { count: changes.length, changes };
}

export async function answerAuditQuestionAction(payload) {
  const question = norm(payload?.question).slice(0, 1000);
  if (!question) return { error: 'Give the auditor question.' };
  const summary = await projectSummary(projectOf(payload));
  const rows = evidenceRows(summary, norm(payload?.release) || null);
  return { question, ...(await answerQuestion(question, rows)) };
}
