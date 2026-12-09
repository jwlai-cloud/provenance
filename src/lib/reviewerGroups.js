// Reviewer groups per risk class (issue #72). An entry is an email address or an Atlassian account ID:
// Bitbucket hides emails, so a real pull request's approver is known only by account ID.
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
// Account IDs: "557058:f5c…" style (number, colon, UUID) or the older 24-hex form.
const ACCOUNT_ID = /^(\d{1,10}:[0-9a-f-]{8,64}|[0-9a-f]{24})$/i;
export const CLASSES = ['A', 'B', 'C', 'D'];

export const isReviewerId = (s) => EMAIL.test(s) || ACCOUNT_ID.test(s);

/**
 * parseReviewerGroups(input, existing) -> { groups, rejected }
 * input: { A: 'a@x.com, 557058:…', ... } from the form. Classes the form doesn't send keep their
 * existing list. Emails are lowercased; account IDs are kept as given. Unknown entries are rejected.
 */
export function parseReviewerGroups(input, existing = {}) {
  const groups = {};
  for (const k of CLASSES) if (Array.isArray(existing?.[k])) groups[k] = existing[k];
  const rejected = [];
  for (const [k, v] of Object.entries(input ?? {})) {
    if (!CLASSES.includes(k)) continue;
    const entries = String(v ?? '').split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
    const ok = [];
    for (const e of entries) {
      if (EMAIL.test(e)) ok.push(e.toLowerCase());
      else if (ACCOUNT_ID.test(e)) ok.push(e);
      else rejected.push(e.slice(0, 80));
    }
    groups[k] = [...new Set(ok)];
  }
  return { groups, rejected };
}

export const isAccountId = (s) => ACCOUNT_ID.test(String(s ?? ''));

// Comment parts for a list of reviewers: account IDs become Jira mentions, so the person is named and
// notified; emails stay text. -> ['a@x.com', ', ', { mention: '557058:…' }]
export function reviewerParts(reviewers) {
  return (reviewers ?? []).flatMap((r, i) => [...(i ? [', '] : []), isAccountId(r) ? { mention: r } : String(r)]);
}
