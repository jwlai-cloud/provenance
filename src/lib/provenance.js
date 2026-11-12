// Pure rules: labelling (ADR 0001 as amended by 0004) and the sufficiency check (ADR 0004).
// No Forge imports, so it runs under plain `node --test`.

// ponytail: name/email pattern for agent accounts and AI tools. Extend the list as tools appear;
// AMP agent identities become source 0 once Atlassian publishes them.
const AI = /\b(copilot|rovo ?dev|claude|cursor|codex|devin|gemini|chatgpt|openai)\b|\[bot\]|noreply@anthropic\.com/i;

// A person is { name, email?, accountId?, type? }. Bitbucket hides emails, so approvers are
// matched by Atlassian account ID; commit authors usually by email. Reviewer groups may list either.
export const isAgent = (person) => !!person && (person.type === 'app_user' || AI.test(`${person.name ?? ''} ${person.email ?? ''}`));
const idsOf = (p) => [p?.email, p?.accountId].filter(Boolean).map((x) => String(x).toLowerCase());
const short = (sha) => String(sha ?? '').slice(0, 7);

// Trailers: "Key: value" lines anywhere in the commit message.
export function trailers(message) {
  const out = [];
  for (const line of String(message ?? '').split('\n')) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z-]*):\s*(.+?)\s*$/);
    if (m) out.push({ key: m[1].toLowerCase(), value: m[2] });
  }
  return out;
}

// Agent sessions that count for a change: same work item, from a day before the first
// commit until the merge.
function sessionsFor(change, sessions) {
  const dates = (change.commits ?? []).map((c) => Date.parse(c.date)).filter(Number.isFinite);
  const from = (dates.length ? Math.min(...dates) : Date.parse(change.mergedAt ?? 0)) - 24 * 3600_000;
  const to = change.mergedAt ? Date.parse(change.mergedAt) : Infinity;
  return (sessions ?? []).filter((s) => (change.issueKeys ?? []).includes(s.issueKey) && Date.parse(s.at) >= from && Date.parse(s.at) <= to);
}

/**
 * label(change, agentSessions) -> { label, source }
 * label is 'ai-authored' | 'ai-assisted' | 'human' | 'unknown'; source says which evidence set it.
 */
export function label(change, agentSessions = []) {
  const commits = change.commits ?? [];
  for (const c of commits) {
    if (isAgent(c.author)) return { label: 'ai-authored', source: `Commit ${short(c.sha)} author is an agent account: ${c.author.name}` };
  }
  for (const c of commits) {
    if (trailers(c.message).some((t) => t.key === 'agent-logs-url')) return { label: 'ai-authored', source: `Agent-Logs-Url trailer on commit ${short(c.sha)}` };
  }
  for (const c of commits) {
    const t = trailers(c.message).find((x) => ['co-authored-by', 'assisted-by'].includes(x.key) && AI.test(x.value));
    if (t) return { label: 'ai-assisted', source: `${t.key === 'assisted-by' ? 'Assisted-by' : 'Co-Authored-By'} trailer on commit ${short(c.sha)}: ${t.value}` };
  }
  const s = sessionsFor(change, agentSessions)[0];
  if (s) return { label: 'ai-assisted', source: `Jira agent session: ${s.tool} on ${s.issueKey}, run by ${s.by?.name ?? 'unknown'}` };
  if (!commits.length || commits.some((c) => !c.author?.name || !c.author?.email)) {
    return { label: 'unknown', source: commits.length ? 'Commit author missing' : 'No commits recorded for this change' };
  }
  // A missing message (e.g. a truncated webhook payload) means trailers could not be read.
  if (commits.some((c) => c.message == null)) return { label: 'unknown', source: 'Commit message missing, so AI trailers could not be checked' };
  return { label: 'human', source: 'Human commit authors, no AI markers' };
}

// People who ran the agent for this change: the PR author, human authors of AI-marked
// commits, and whoever ran a linked agent session.
// People who ran the agent for this change: the PR author, human authors of AI-marked
// commits, and whoever ran a linked agent session.
export function runnerPeople(change, agentSessions = []) {
  const people = [];
  if (change.author && !isAgent(change.author)) people.push(change.author);
  for (const c of change.commits ?? []) {
    const marked = trailers(c.message).some((t) => t.key === 'agent-logs-url' || (['co-authored-by', 'assisted-by'].includes(t.key) && AI.test(t.value)));
    if (marked && c.author && !isAgent(c.author)) people.push(c.author);
  }
  for (const s of sessionsFor(change, agentSessions)) if (s.by) people.push(s.by);
  return people;
}

export const runners = (change, agentSessions = []) => new Set(runnerPeople(change, agentSessions).flatMap(idsOf));

export const needsCheck = (lbl) => lbl !== 'human';

// Latest run of a test, by time.
export function latestRun(testKey, testRuns = []) {
  return testRuns.filter((r) => r.testKey === testKey).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
}

/**
 * checkChange({ change, riskControl, history, reviewerGroups }) -> { ok, missing: [{ code, text }] }
 * riskControl: { key, riskClass, testKeys }. reviewerGroups: { [riskClass]: [emails] }.
 */
export function checkChange({ change, riskControl, history, reviewerGroups = {} }) {
  const sessions = history.agentSessions ?? [];
  const ran = runners(change, sessions);
  const approvals = change.approvals ?? [];
  // Fail closed when identities cannot be compared: an approver with no ID, or a runner known only by
  // email while the approver is known only by account ID (Bitbucket hides approver emails).
  const emailOnlyRunner = runnerPeople(change, sessions).some((p) => p.email && !p.accountId);
  const comparable = (a) => idsOf(a).length > 0 && !(emailOnlyRunner && !a.email);
  const independent = approvals.filter((a) => !isAgent(a) && comparable(a) && !idsOf(a).some((id) => ran.has(id)));
  const missing = [];

  if (!independent.length) {
    missing.push({
      code: 'independent',
      text: approvals.length
        ? approvals.some((a) => !isAgent(a) && !comparable(a))
          ? `Cannot confirm ${approvals.map((a) => a.name).sort().join(', ')} did not run the agent: the agent runner has no linked account`
          : `Approved only by ${approvals.map((a) => a.name).sort().join(', ')}, who ran the agent or is a bot`
        : 'No human approval',
    });
  }

  const merged = change.mergedAt ? Date.parse(change.mergedAt) : NaN;
  const testKeys = riskControl.testKeys ?? [];
  const passedAfter = testKeys.some((k) => {
    const r = latestRun(k, history.testRuns);
    return r && r.result === 'passed' && Date.parse(r.at) > merged;
  });
  if (!passedAfter) {
    missing.push({
      code: 'test',
      text: !testKeys.length
        ? `No test linked to ${riskControl.key}`
        : Number.isNaN(merged)
          ? 'Change not merged yet'
          : `No passing test since this change merged (${testKeys.join(', ')})`,
    });
  }

  const group = (reviewerGroups[riskControl.riskClass] ?? []).map((e) => String(e).toLowerCase());
  if (!independent.some((a) => idsOf(a).some((id) => group.includes(id)))) {
    missing.push({
      code: 'qualified',
      text: independent.length
        ? `Approver not in Class ${riskControl.riskClass} reviewers (${independent.map((a) => a.name).sort().join(', ')})`
        : `No approval from Class ${riskControl.riskClass} reviewers`,
    });
  }
  return { ok: missing.length === 0, missing };
}

/**
 * evaluate({ requirement, riskControls, history, reviewerGroups })
 * requirement: { key }. riskControls: [{ key, riskClass, testKeys }].
 * -> { changes: [{ id, label, source, checks: [{ riskControl, ok, missing }] }], gaps: [{ id, changeId, riskControl, code, text }] }
 * A change belongs to the requirement when it names the requirement or one of its risk controls.
 * A change naming only the requirement is held against every risk control (conservative).
 */
export function evaluate({ requirement, riskControls, history, reviewerGroups }) {
  const keys = new Set([requirement.key, ...riskControls.map((r) => r.key)]);
  const changes = [];
  const gaps = [];
  for (const change of history.changes ?? []) {
    if (!(change.issueKeys ?? []).some((k) => keys.has(k))) continue;
    const { label: lbl, source } = label(change, history.agentSessions);
    const direct = riskControls.filter((r) => change.issueKeys.includes(r.key));
    const rcs = direct.length ? direct : change.issueKeys.includes(requirement.key) ? riskControls : [];
    const checks = needsCheck(lbl)
      ? rcs.map((rc) => ({ riskControl: rc.key, riskClass: rc.riskClass, ...checkChange({ change, riskControl: rc, history, reviewerGroups }) }))
      : [];
    for (const c of checks) for (const m of c.missing) gaps.push({ id: `GAP-${change.id}-${c.riskControl}-${m.code}`, changeId: change.id, riskControl: c.riskControl, ...m });
    changes.push({ id: change.id, label: lbl, source, checks });
  }
  return { changes, gaps };
}

// Share of changes with known authorship (ADR 0004).
export function coverage(history) {
  const all = history.changes ?? [];
  const known = all.filter((c) => label(c, history.agentSessions).label !== 'unknown').length;
  return { known, total: all.length, percent: all.length ? Math.round((100 * known) / all.length) : 0 };
}

// Model output rule (ADR 0003, 0005): every claim must cite at least one known row ID,
// and only known IDs survive. Claims citing nothing real are dropped.
export function keepCited(claims, validIds) {
  const valid = new Set(validIds);
  const kept = [];
  let dropped = 0;
  for (const c of claims ?? []) {
    const rowIds = (Array.isArray(c?.rowIds) ? c.rowIds : []).map(String).filter((id) => valid.has(id));
    const text = String(c?.text ?? '').trim();
    if (text && rowIds.length) kept.push({ text, rowIds });
    else dropped++;
  }
  return { claims: kept, dropped };
}
