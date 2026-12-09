// Change-control record (ADR 0003) and Auditor mode answers (ADR 0005).
// Tables come from code. The model writes only prose, and every sentence must cite a row ID.
import { createHash } from 'node:crypto';
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { createLlm, MODELS } from '@codegeist/llm';
import { asUser, route, confluence } from './atlassian.js';
import { keepCited } from './lib/provenance.js';
import { isAccountId } from './lib/reviewerGroups.js';
import { historySource } from './data.js';
import { dailyCap } from './lib/cap.js';
import { linkOf } from './lib/links.js';

export const llm = createLlm({ chat, store: kvs, dailyCap: dailyCap() });

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const a = (href, text) => (href ? `<a href="${esc(href)}">${esc(text)}</a>` : esc(text));
const day = (iso) => (iso ? String(iso).slice(0, 10) : '');
const table = (head, rows) =>
  `<table><tbody><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// Rows the record and the agent can cite, keyed by ID.
export function evidenceRows(summary, release) {
  const rows = [];
  const inRelease = (c) => !release || c.release === release;
  for (const t of summary.traces) {
    rows.push({ id: t.issue.key, kind: 'requirement', text: t.issue.summary, status: t.issue.status, url: t.issue.url });
    for (const rc of t.riskControls) {
      rows.push({ id: rc.key, kind: 'risk control', text: rc.summary, riskClass: rc.riskClass, requirement: t.issue.key, url: rc.url });
      for (const test of rc.tests) rows.push({ id: test.key, kind: 'test', text: test.summary, riskControl: rc.key, url: test.url });
    }
    for (const g of t.gaps) if (inRelease(summary.changes.find((c) => c.id === g.changeId) ?? {})) rows.push({ id: g.id, kind: 'open gap', change: g.changeId, riskControl: g.riskControl, text: g.text });
  }
  for (const c of summary.changes.filter(inRelease)) {
    rows.push({ id: c.id, kind: 'change', text: c.title, label: c.label, labelSource: c.source, release: c.release, component: c.component, workItems: c.issueKeys, author: c.author, mergedAt: c.mergedAt, url: c.url });
    for (const ap of c.approvals) rows.push({ id: ap.id, kind: 'approval', change: c.id, approver: ap.name, at: ap.at });
  }
  for (const r of summary.history.testRuns ?? []) rows.push({ id: r.id, kind: 'test run', test: r.testKey, result: r.result, at: r.at, by: r.by });
  // Unique by ID (a test can sit under two risk controls).
  return [...new Map(rows.map((r) => [r.id, r])).values()];
}

const CITE_RULES = `Rules:
- Use only the evidence rows given. Never invent changes, people, tests or results.
- Every sentence must cite the row IDs it relies on in "rowIds". A sentence with no row ID is deleted.
- If the evidence does not answer something, say so plainly and cite the rows you checked.
- Plain language a quality auditor understands. No marketing words.
Return only JSON: {"claims": [{"text": "...", "rowIds": ["..."]}]}`;

const validateClaims = (o) => {
  if (!Array.isArray(o?.claims)) throw new Error('claims must be an array');
  return { claims: o.claims.slice(0, 20).map((c) => ({ text: String(c?.text ?? '').slice(0, 600), rowIds: (Array.isArray(c?.rowIds) ? c.rowIds : []).map(String).slice(0, 20) })) };
};

function fallbackNarrative(rows) {
  const changes = rows.filter((r) => r.kind === 'change');
  const ai = changes.filter((c) => c.label !== 'human');
  const gaps = rows.filter((r) => r.kind === 'open gap');
  return {
    claims: [
      { text: `${changes.length} changes are in scope; ${ai.length} are AI-written or of unknown authorship.`, rowIds: changes.map((c) => c.id) },
      gaps.length
        ? { text: `${gaps.length} verification gaps are open: ${gaps.map((g) => `${g.change} on ${g.riskControl}: ${g.text}`).join('; ')}.`, rowIds: gaps.map((g) => g.id) }
        : { text: 'No verification gaps are open for AI-written or unknown changes on risk controls.', rowIds: changes.map((c) => c.id) },
    ].filter((c) => c.rowIds.length),
  };
}

// Opus 5 writes the summary narrative (shared ADR 0004). Runs in the async consumer.
export async function writeNarrative(rows, release) {
  const { value, source, reason } = await llm({
    model: MODELS.long,
    system: `You write the summary of a change-control record for medical device software (IEC 62304 style) for release ${release}. 4 to 8 sentences: what changed, which changes were AI-written and how each was verified, and what is still open.\n${CITE_RULES}`,
    user: JSON.stringify(rows),
    validate: validateClaims,
    fallback: () => fallbackNarrative(rows),
    timeoutMs: 240_000,
  });
  return { ...keepCited(value.claims, rows.map((r) => r.id)), source, reason };
}

// Sonnet 5 answers an auditor question (ADR 0005). Claims without a real row ID are dropped.
export async function answerQuestion(question, rows) {
  const { value, source, reason } = await llm({
    model: MODELS.default,
    system: `You are Provenance's Auditor mode. A quality auditor asked a question about how software changes were made and verified. Answer it from the evidence rows.\n${CITE_RULES}`,
    user: JSON.stringify({ question, evidence: rows }),
    validate: validateClaims,
    fallback: () => fallbackNarrative(rows),
    timeoutMs: 17_000, // action functions have the 25 s limit; leave room for the Jira reads
  });
  const kept = keepCited(value.claims, rows.map((r) => r.id));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    answer: kept.claims.map((c) => ({ text: c.text, links: c.rowIds.map((id) => linkOf(id, byId.get(id)?.url)) })), // #48: ready-made links, no url for Rovo to imitate
    droppedClaims: kept.dropped,
    citedIds: [...new Set(kept.claims.flatMap((c) => c.rowIds))], // for the rule check (#83)
    source,
    ...(reason ? { note: `Model not used (${reason}); this is the rule-based summary.` } : {}),
  };
}

export function recordBody({ summary, rows, release, narrative, projectKey }) {
  const changes = rows.filter((r) => r.kind === 'change');
  const trace = summary.traces.flatMap((t) =>
    (t.riskControls.length ? t.riskControls : [null]).map((rc) => {
      const cs = t.changes.filter((c) => (!release || c.release === release) && (!rc || c.checks.some((k) => k.riskControl === rc.key) || c.label === 'human'));
      const open = t.gaps.filter((g) => !rc || g.riskControl === rc.key);
      return [
        a(t.issue.url, `${t.issue.key} ${t.issue.summary}`),
        rc ? a(rc.url, `${rc.key} ${rc.summary}`) : 'None',
        rc ? esc(rc.riskClass || '?') : '',
        esc(cs.map((c) => c.id).join(', ') || 'None'),
        rc ? rc.tests.map((x) => a(x.url, x.key)).join(', ') || 'None' : '',
        open.length ? `<strong>Open: ${esc(open.map((g) => g.id).join(', '))}</strong>` : 'No open gap',
      ];
    }),
  );
  const gapRows = rows.filter((r) => r.kind === 'open gap');
  const sentences = narrative?.claims?.length
    ? narrative.claims.map((c) => `<p>${esc(c.text)} <em>[${esc(c.rowIds.join(', '))}]</em></p>`).join('')
    : '<p><em>Summary is being written. Tables below are complete.</em></p>';
  return [
    `<p><em>Generated by Provenance from project ${esc(projectKey)} on ${esc(new Date().toISOString())}. Tables are built by code from stored data; the summary is written by a model and every sentence cites row IDs. ${esc(historySource(summary.history) ?? '')}</em></p>`,
    `<h2>Summary</h2>${sentences}`,
    narrative?.dropped ? `<p><em>${narrative.dropped} model sentence(s) dropped for citing no evidence.</em></p>` : '',
    `<h2>Attribution coverage</h2><p>${summary.coverage.known} of ${summary.coverage.total} changes (${summary.coverage.percent}%) have known authorship.</p>`,
    `<h2>Trace matrix</h2>`,
    table(['Requirement', 'Risk control', 'Class', 'Changes', 'Tests', 'Gaps'], trace),
    `<h2>Changes</h2>`,
    table(
      ['ID', 'Change', 'Authorship', 'Evidence for label', 'Author', 'Merged', 'Approvals'],
      changes.map((c) => [esc(c.id), a(c.url, c.text), `<strong>${esc(c.label)}</strong>`, esc(c.labelSource), esc(c.author), esc(day(c.mergedAt)), esc(rows.filter((r) => r.kind === 'approval' && r.change === c.id).map((r) => `${r.id} ${r.approver} (${day(r.at)})`).join('; ') || 'None')]),
    ),
    `<h2>Test runs</h2>`,
    table(['ID', 'Test', 'Result', 'When', 'By'], rows.filter((r) => r.kind === 'test run').map((r) => [esc(r.id), esc(r.test), esc(r.result), esc(day(r.at)), esc(r.by)])),
    `<h2>Open verification gaps</h2>`,
    gapRows.length ? table(['ID', 'Change', 'Risk control', 'What is missing'], gapRows.map((g) => [esc(g.id), esc(g.change), esc(g.riskControl), esc(g.text)])) : '<p>None.</p>',
    `<h2>Reviewer groups</h2>`,
    // Account IDs render as the person's name in Confluence (a user link); emails stay text.
    table(['Risk class', 'Qualified reviewers'], Object.entries(summary.config.reviewerGroups ?? {}).map(([k, v]) => [esc(`Class ${k}`), v.map((r) => (isAccountId(r) ? `<ac:link><ri:user ri:account-id="${esc(r)}" /></ac:link>` : esc(r))).join(', ')])),
    `<h2>Sign-off</h2><p>Sign-off is done in Provenance (Apps → Provenance), not on this page; whether this release is signed off is shown there. On sign-off Provenance stores this page's version and a SHA-256 of its body. The page can still be edited: Provenance does not prevent edits, it shows any later edit as "changed since sign-off".</p>`,
  ].join('');
}

// --- Confluence ---

const SPACE_KEY = 'PROVDEMO';

export async function ensureSpace() {
  const user = asUser();
  let space;
  try {
    space = (await confluence(user, route`/wiki/api/v2/spaces?keys=${SPACE_KEY}`)).results?.[0];
  } catch (e) {
    // Confluence is optional for the app (ADR 0007); the record needs it.
    console.warn(`Confluence not reachable: ${e.message}`);
    throw new Error('The change-control record needs Provenance connected to Confluence on this site. Ask a site admin to add Provenance to Confluence, then try again.');
  }
  if (space) return space;
  try {
    return await confluence(user, route`/wiki/api/v2/spaces`, { body: { key: SPACE_KEY, name: 'Provenance records (demo)' } });
  } catch (e) {
    console.warn(`could not create space, using an existing one: ${e.message}`);
    space = (await confluence(user, route`/wiki/api/v2/spaces?type=global&limit=1`)).results?.[0];
    if (!space) throw new Error('No Confluence space found. Create any space, then try again.');
    return space;
  }
}

export async function getPage(pageId) {
  const p = await confluence(asUser(), route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  return { id: String(p.id), title: p.title, version: p.version?.number, storage: p.body?.storage?.value ?? '', url: (p._links?.base ?? '') + (p._links?.webui ?? '') };
}

export async function upsertPage({ spaceId, pageId, title, storage }) {
  const user = asUser();
  if (pageId) {
    const cur = await getPage(pageId);
    await confluence(user, route`/wiki/api/v2/pages/${pageId}`, {
      method: 'PUT',
      body: { id: pageId, status: 'current', title, body: { representation: 'storage', value: storage }, version: { number: cur.version + 1, message: 'Updated by Provenance' } },
    });
    return getPage(pageId);
  }
  const existing = (await confluence(user, route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}`)).results?.[0];
  if (existing) return upsertPage({ pageId: String(existing.id), title, storage });
  const p = await confluence(user, route`/wiki/api/v2/pages`, { body: { spaceId, status: 'current', title, body: { representation: 'storage', value: storage } } });
  return getPage(String(p.id));
}

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
