import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { randomUUID } from 'node:crypto';
import { asUser, route, jira } from './atlassian.js';
import { checkAccess } from './lib/access.js';
import { loadProject, saveHistory, saveConfig, syncGaps, trace, getIssue, projectSummary, labelledChanges, historySource, TYPES } from './data.js';
import { demoSetup, demoIssues, demoHistory, PROJECT_KEY, VALIDATOR_KEY } from './demo.js';
import { withLinks } from './lib/links.js';
import { signedCopy, signedBodyKey } from './lib/signed.js';
import { generatedMark, editedAfterGeneration, generatedKey, signoffStoreKey, alreadySigned } from './lib/signoffIntegrity.js';
import { parseReviewerGroups } from './lib/reviewerGroups.js';
import { recordStatus as recordStatusOf } from './lib/recordStatus.js';
import { isProjectAdmin, isJiraAdmin, supersede } from './lib/permissions.js';
import { evidenceRows, writeNarrative, answerQuestion, recordBody, ensureSpace, upsertPage, getPage, sha256 } from './record.js';
import { DEMO_FIX_APPROVAL } from './lib/sample.js';
import { makeTools } from './agent/tools.js';
import { deps } from './agent/deps.js';
import { onBitbucket, storePushes, storePullRequest, bitbucketSetup } from './webhook.js';
import { agent, startEvidence, evidenceView } from './agent/run.js';
import { auditor, startAudit, waitForAudit, runOfHandle, cachedFallback, keepFallback } from './agent/auditorRun.js';
import { FINISHED, auditResult, ruleCheck, RULE_CHECK_NOTE, parseHandle, PROJECT_KEY as PROJECT_KEY_RE, cleanRelease } from './agent/auditor.js';
import { defineTools, checkArgs } from '@codegeist/agent';

// One queue for both agents: each job names its agent (#23).
export const agentStep = (event, context) => (event?.body?.agent === 'auditor' ? auditor : agent).step(event, context);
// Re-pushes runs whose queue push or step job was lost; one agent's failure doesn't skip the other's.
export const agentSweep = async () => {
  for (const r of await Promise.allSettled([agent.sweep(), auditor.sweep()])) if (r.status === 'rejected') console.warn(`sweep failed: ${r.reason?.message ?? r.reason}`);
};
export { liveEvals, liveEvalsRun, auditorEvals, auditorEvalsRun } from './agent/evals/live.js';

export { onBitbucket };

const tools = makeTools(deps);
const definedTools = defineTools(Object.values(tools));

const resolver = new Resolver();
const queue = new Queue({ key: 'prov-jobs' });
const norm = (s) => String(s ?? '').trim();
const projectOf = (payload) => (norm(payload?.projectKey) || PROJECT_KEY).toUpperCase();

// Only project admins (or Jira admins) change evidence (#68). Checked as the signed-in user.
// Fails closed: if the permission check itself fails, the action is refused with a plain message.
async function permissionsOf(path) {
  try {
    return await jira(asUser(), path);
  } catch (e) {
    console.warn(`permission check failed: ${e.message}`);
    return null;
  }
}
async function requireProjectAdmin(projectKey, what) {
  const res = await permissionsOf(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS,ADMINISTER`);
  if (!isProjectAdmin(res)) throw new Error(`Only project or Jira admins of ${projectKey} can ${what}.`);
}
// Loading demo data creates issue types and a workflow on the site: Jira admins only.
async function requireJiraAdmin(what) {
  const res = await permissionsOf(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!isJiraAdmin(res)) throw new Error(`Only Jira admins can ${what}.`);
}

async function whoAmI() {
  try {
    return (await jira(asUser(), route`/rest/api/3/myself`)).displayName;
  } catch {
    return 'a Jira user';
  }
}

// "Changed since sign-off" (ADR 0003): compare the stored version and hash with the live page.
// Sign-off state per record: src/lib/recordStatus.js (#70).
// The trusted sign-off and the kept copy come from Forge storage (#79).
const recordStatus = (config, projectKey) =>
  recordStatusOf(config, {
    getPage,
    hash: sha256,
    getStored: async (release) => ({ signoff: await kvs.get(signoffStoreKey(projectKey, release)), copy: await kvs.get(signedBodyKey(projectKey, release)), mark: await kvs.get(generatedKey(projectKey, release)) }),
  });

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
  const records = issue.type === TYPES.requirement ? await recordStatus(config, issue.projectKey).catch((e) => (console.warn(`record status failed: ${e.message}`), [])) : [];
  const evidence = issue.type === TYPES.requirement ? await evidenceView(key).catch((e) => (console.warn(`evidence view ${key}: ${e.message}`), null)) : null;
  return { kind: 'trace', ...t, records, isDemo, demoFix: isDemo ? DEMO_FIX_APPROVAL.changeId : null, evidence };
});

// ---------- Evidence agent ----------

// Runs belong to a requirement; anyone who can open the work item may see its run.
async function requirementOf(context) {
  const issue = await getIssue(context.extension?.issue?.key);
  if (issue.type !== TYPES.requirement) throw new Error('The Evidence agent runs on Requirement work items.');
  return issue;
}

resolver.define('evidenceRun', async ({ context }) => evidenceView((await requirementOf(context)).key));

resolver.define('startEvidence', async ({ payload, context }) => {
  const issue = await requirementOf(context);
  await requireProjectAdmin(issue.projectKey, 'start the Evidence agent (it spends model calls)');
  const t = await trace(issue.key);
  const changeId = String(payload?.changeId ?? '');
  if (!t.gaps.some((g) => g.changeId === changeId)) throw new Error(`${changeId} has no open gap on ${issue.key}.`);
  await startEvidence({ changeId, requirementKey: issue.key, projectKey: issue.projectKey, startedBy: context.accountId });
  return evidenceView(issue.key);
});

// Approve or reject a proposed write. The runtime checks canApprove (project admins) as this user.
resolver.define('decideEvidence', async ({ payload, context }) => {
  const issue = await requirementOf(context);
  const view = await evidenceView(issue.key);
  if (!view || view.runId !== payload?.runId) throw new Error('That run is not the current run for this requirement.');
  const who = { accountId: context.accountId, ...(payload.approve ? {} : { reason: String(payload.reason ?? 'Rejected by QA/RA').slice(0, 300) }) };
  if (payload.approve) await agent.approve(view.runId, String(payload.callId), who);
  else await agent.reject(view.runId, String(payload.callId), who);
  return evidenceView(issue.key);
});

resolver.define('recordTestRun', async ({ payload, context }) => {
  const testKey = norm(context.extension?.issue?.key ?? payload.testKey);
  const result = payload.result === 'passed' ? 'passed' : 'failed';
  const issue = await getIssue(testKey);
  if (issue.type !== TYPES.test) throw new Error('Test runs can only be recorded on a Test work item.');
  await requireProjectAdmin(issue.projectKey, 'record test runs');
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
  await requireProjectAdmin(issue.projectKey, 'add the demo approval');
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

resolver.define('demoSetup', async ({ context }) => {
  await requireJiraAdmin('load demo data');
  return demoSetup({ accountId: context.accountId, validatorKey: validatorKeyFrom(context) });
});
resolver.define('demoIssues', async () => {
  await requireJiraAdmin('load demo data');
  return demoIssues();
});
resolver.define('demoHistory', async ({ payload }) => {
  await requireJiraAdmin('load demo data');
  return demoHistory({ keyOf: payload.keyOf });
});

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
    records: await recordStatus(s.config, projectKey).catch((e) => (console.warn(`record status failed: ${e.message}`), [])),
    historySource: historySource(s.history),
  };
});

resolver.define('bitbucketSetup', async ({ payload }) => {
  await requireJiraAdmin('connect a repository'); // bitbucketSetup checks again before it writes
  return bitbucketSetup({ projectKey: projectOf(payload), repo: payload?.repo, rotate: payload?.rotate === true });
});

resolver.define('saveReviewerGroups', async ({ payload }) => {
  const projectKey = projectOf(payload);
  await requireProjectAdmin(projectKey, 'change reviewer groups');
  const { config } = await loadProject(projectKey);
  // Emails or Atlassian account IDs; classes the form doesn't send keep their list (#72).
  const { groups, rejected } = parseReviewerGroups(payload.groups, config.reviewerGroups);
  if (rejected.length) throw new Error(`Not an email address or Atlassian account ID: ${rejected.slice(0, 5).join(', ')}. Nothing was saved.`);
  await saveConfig(projectKey, { ...config, reviewerGroups: groups });
  await syncGaps(projectKey);
  return { ok: true };
});

const recordTitle = (projectKey, release) => `Change-control record: ${projectKey} release ${release}`;

// Step 1 of the record: tables now (as the user), narrative later (async, Opus 5).
resolver.define('generateRecord', async ({ payload, context }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  if (!release) throw new Error('Choose a release.');
  await requireProjectAdmin(projectKey, 'generate the change-control record');
  const summary = await projectSummary(projectKey);
  const rows = evidenceRows(summary, release);
  const space = await ensureSpace();
  const page = await upsertPage({ spaceId: space.id, pageId: summary.config.records?.[release]?.pageId, title: recordTitle(projectKey, release), storage: recordBody({ summary, rows, release, projectKey }) });
  // A regenerated record needs a new sign-off. The old one is kept as superseded, with its hash (#68);
  // the trail takes the kept sign-off, not the editable property copy (#79).
  const kept = await kvs.get(signoffStoreKey(projectKey, release));
  const before = kept ? { ...summary.config, signoffs: { ...summary.config.signoffs, [release]: kept } } : summary.config;
  const config = supersede(before, release, { reason: 'record regenerated', by: await whoAmI(), byAccountId: context.accountId ?? null });
  // What Provenance generated, so a sign-off can tell if the page was edited before it (#79). The kept
  // sign-off goes first, so a failure never leaves it next to a newer page.
  await kvs.delete(signoffStoreKey(projectKey, release));
  await kvs.set(generatedKey(projectKey, release), generatedMark(page, sha256));
  await saveConfig(projectKey, { ...config, records: { ...config.records, [release]: { pageId: page.id, url: page.url, spaceId: space.id } } });
  await kvs.delete(signedBodyKey(projectKey, release)).catch((e) => console.warn(`old signed copy not deleted: ${e.message}`));
  const jobId = randomUUID();
  await kvs.set(`job:${jobId}`, { status: 'pending' });
  await queue.push({ body: { type: 'narrative', jobId, rows, release } });
  return { jobId, pageId: page.id, url: page.url };
});

// Job IDs are UUIDs we created; anything else never reaches a storage key.
const jobIdOf = (v) => {
  const id = String(v ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error('Unknown job.');
  return id;
};

resolver.define('getJob', async ({ payload }) => (await kvs.get(`job:${jobIdOf(payload.jobId)}`)) ?? { status: 'pending' });

// Step 2: put the narrative into the page.
resolver.define('finishRecord', async ({ payload }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  await requireProjectAdmin(projectKey, 'write the change-control record');
  const job = await kvs.get(`job:${jobIdOf(payload.jobId)}`);
  if (job?.status !== 'done') throw new Error('The summary is not ready yet.');
  const summary = await projectSummary(projectKey);
  const rows = evidenceRows(summary, release);
  // Keep only sentences whose rows still exist after any data change since the job started.
  const ids = new Set(rows.map((r) => r.id));
  const narrative = { ...job.narrative, claims: job.narrative.claims.filter((c) => c.rowIds.every((id) => ids.has(id))) };
  const rec = summary.config.records?.[release];
  const page = await upsertPage({ pageId: rec?.pageId, spaceId: rec?.spaceId, title: recordTitle(projectKey, release), storage: recordBody({ summary, rows, release, narrative, projectKey }) });
  await kvs.set(generatedKey(projectKey, release), generatedMark(page, sha256));
  return { url: page.url, source: job.source, kept: narrative.claims.length, dropped: job.narrative.dropped };
});

resolver.define('signOff', async ({ payload, context }) => {
  const projectKey = projectOf(payload);
  const release = norm(payload.release);
  await requireProjectAdmin(projectKey, 'sign off the record');
  if (!context.accountId) throw new Error('Sign-off needs a signed-in Atlassian account.');
  const { config: current } = await loadProject(projectKey);
  const rec = current.records?.[release];
  if (!rec) throw new Error('Generate the record first.');
  const page = await getPage(rec.pageId);
  const pageHash = sha256(page.storage);
  const kept = await kvs.get(signoffStoreKey(projectKey, release));
  // Signing the same unchanged page again changes nothing, but only when the kept sign-off matches it.
  // The project property is never copied into Forge storage (#79); without a kept one, sign again.
  if (alreadySigned(kept, page, pageHash) && current.signoffs?.[release]?.sha256 === kept.sha256) return kept;
  // An earlier sign-off is kept as superseded: the kept one if there is one, not the editable property copy.
  const before = kept ? { ...current, signoffs: { ...current.signoffs, [release]: kept } } : current;
  const config = supersede(before, release, { reason: 'signed off again', by: await whoAmI(), byAccountId: context.accountId });
  // ADR 0008: keep the signed body itself when it is small. Optional: a failure never blocks the sign-off.
  let bodyKept = false;
  const copy = signedCopy(page);
  if (copy) {
    try {
      await kvs.set(signedBodyKey(projectKey, release), copy);
      bodyKept = true;
    } catch (e) {
      console.warn(`signed copy not kept for ${projectKey} ${release}: ${e.message}`);
    }
  }
  // Signed as it is, but marked when someone edited the page after Provenance generated it (#79).
  const edited = editedAfterGeneration(await kvs.get(generatedKey(projectKey, release)), page, sha256);
  const entry = { pageId: page.id, version: page.version, sha256: pageHash, bodyKept, editedAfterGeneration: edited, by: await whoAmI(), byAccountId: context.accountId ?? null, at: new Date().toISOString() };
  // The trusted copy is in Forge storage; the project property keeps one for display, checked against it.
  await kvs.set(signoffStoreKey(projectKey, release), entry);
  const signoffs = { ...config.signoffs, [release]: entry };
  await saveConfig(projectKey, { ...config, signoffs });
  return entry;
});

export const handler = resolver.getDefinitions();

// ---------- Async consumer: model calls longer than a resolver allows ----------

export async function runJob(event) {
  const body = event.body ?? {};
  if (body.type === 'bitbucket-push') return storePushes(body);
  if (body.type === 'bitbucket-pr') return storePullRequest(body);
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

// Rovo actions run the same read tools as the agent (shared ADR 0008). Rovo has no run, so a
// citation token is the row ID itself. Only read tools are exposed to Rovo.
const rovoCtx = { runId: 'rovo', callId: 'rovo', input: {}, idempotencyKey: 'rovo', cite: (id) => id, asApp: () => null, log: (m) => console.log(m) };
// Read as the person asking first: Rovo actions answer from app-level reads (#81).
const userCanRead = (args) => checkAccess(args, (kind, key) => jira(asUser(), kind === 'project' ? route`/rest/api/3/project/${key}` : route`/rest/api/3/issue/${key}?fields=project`), PROJECT_KEY);
const viaTool = (tool) => {
  // Rovo has no approval gate, so only read tools may back an action (shared ADR 0008).
  if (tool.effect !== 'read') throw new Error(`${tool.name} is not a read tool`);
  return async (payload) => {
  const input = { ...payload, ...(payload?.issueKey && !payload?.key ? { key: payload.issueKey } : {}) }; // old callers sent issueKey
  const bad = Object.keys(tool.schema.properties).filter((k) => input[k] != null && typeof input[k] !== 'string');
  if (bad.length) return { error: `${bad.join(', ')} must be text.` };
  const args = Object.fromEntries(Object.keys(tool.schema.properties).filter((k) => input[k] != null && input[k] !== '').map((k) => [k, input[k]]));
  const missing = (tool.schema.required ?? []).filter((k) => !args[k]);
  if (missing.length) return { error: `Missing ${missing.join(', ')}.` };
  // Same schema check as the agent runtime, so Rovo inputs meet the same patterns and enums.
  const checked = checkArgs(definedTools.get(tool.name), args);
  if (!checked.ok) return { error: checked.error };
  const denied = await userCanRead(args);
  if (denied) return denied;
  try {
    return { note: 'Show each row you cite by its "link" text, copied exactly.', ...withLinks(await tool.run(args, rovoCtx)) };
  } catch (e) {
    return { error: e.message };
  }
  };
};

export const traceRequirementAction = viaTool(tools.trace_requirement);
export const explainGapAction = viaTool(tools.explain_gap);
export const findChangesAction = viaTool(tools.find_changes);
export const getChangeAction = viaTool(tools.get_change);
export const latestTestRunsAction = viaTool(tools.latest_test_runs);

// Auditor mode (#23): a multi-step agent run over the read tools, started here and awaited for up to
// 15 s; a longer run is picked up with check_audit_answer and its handle. The one-call answer (ADR 0005)
// is the fallback, kept per run so it is paid for once, and is used outright when the Forge variable
// AUDIT_ANSWER_MODE is "single". Rovo action functions have 25 s in all, so the fallback's model call
// (up to 17 s) only runs when enough time is left; otherwise Rovo is told to check again.
async function oneCallAnswer(question, payload, summary, note) {
  const rows = evidenceRows(summary ?? (await projectSummary(projectOf(payload))), cleanRelease(payload?.release));
  const { citedIds, ...answer } = await answerQuestion(question, rows);
  return { question, via: 'one call', ...(note && { note }), ...answer, ruleCheck: ruleCheck(citedIds ?? [], rows), ruleCheckNote: RULE_CHECK_NOTE };
}

async function agentAnswer(question, payload, runId, handle, startedAt) {
  const later = (note) => ({ question, status: 'working', handle, note });
  const run = await waitForAudit(runId, Math.max(0, 15_000 - (Date.now() - startedAt)));
  if (run && !FINISHED.includes(run.status)) return later('The Auditor agent is still reading the evidence. Call check_audit_answer with this handle in about 20 seconds.');
  const summary = await projectSummary(projectOf(payload));
  const byId = new Map(evidenceRows(summary, null).map((r) => [r.id, r.url]));
  // The rule check is scoped to the release asked about, like the one-call answer.
  const result = auditResult(run, (id) => byId.get(id) ?? null, evidenceRows(summary, cleanRelease(payload?.release)));
  if (result) return { question, via: 'agent', handle, ...result, ruleCheckNote: RULE_CHECK_NOTE };
  const cached = await cachedFallback(runId);
  if (cached) return cached;
  if (Date.now() - startedAt > 6_000) return later('The Auditor agent did not finish with a cited answer. Call check_audit_answer with this handle once more for the one-call answer.');
  const answer = await oneCallAnswer(question, payload, summary, `The Auditor agent did not finish with a cited answer (${run?.reason ?? run?.status ?? 'no run'}); this is the one-call answer.`);
  await keepFallback(runId, answer);
  return answer;
}

export async function answerAuditQuestionAction(payload) {
  const startedAt = Date.now();
  const question = norm(payload?.question).slice(0, 1000);
  if (!question) return { error: 'Give the auditor question.' };
  if (payload?.projectKey && !PROJECT_KEY_RE.test(norm(payload.projectKey))) return { error: 'projectKey must be a Jira project key, for example PROV.' };
  const denied = await userCanRead({ projectKey: projectOf(payload) });
  if (denied) return denied;
  if (process.env.AUDIT_ANSWER_MODE === 'single') return oneCallAnswer(question, payload);
  let started;
  try {
    started = await startAudit({ question, release: cleanRelease(payload?.release), projectKey: projectOf(payload) });
  } catch (e) {
    console.warn(`auditor agent could not start: ${e.message}`);
    return oneCallAnswer(question, payload, null, 'The Auditor agent could not start; this is the one-call answer.');
  }
  // A failed queue push: the sweep starts the run within about 10 minutes.
  if (started.queued === false) return { question, status: 'working', handle: started.handle, note: 'The Auditor agent is queued. Call check_audit_answer with this handle in a few minutes.' };
  return agentAnswer(question, payload, started.runId, started.handle, startedAt);
}

export async function checkAuditAnswerAction(payload) {
  const startedAt = Date.now();
  const parsed = parseHandle(payload?.handle);
  const runId = parsed && (await runOfHandle(parsed));
  if (!runId) return { error: 'Give the handle that answer_audit_question returned.' };
  const run = await auditor.get(runId);
  if (!run) return { error: 'That Auditor run is gone.' };
  // A handle can be passed on: the answer is only for someone who can see that project.
  const denied = await userCanRead({ projectKey: run.input?.projectKey ?? PROJECT_KEY });
  if (denied) return denied;
  const question = run.goal?.replace(/^Auditor question[^:]*: /, '') ?? '';
  return agentAnswer(question, { projectKey: run.input?.projectKey, release: run.input?.release }, runId, norm(payload.handle), startedAt);
}
