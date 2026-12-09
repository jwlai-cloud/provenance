// Sign-off integrity (issue #79, ADR 0003). Pure, with the hash passed in.
// - The record page Provenance generated is marked (version + SHA-256), so a sign-off can say when the
//   page was edited between generation and sign-off.
// - The live sign-off is kept in Forge storage, which people can't edit; the copy in the Jira project
//   property (shown on screen, editable by project admins through the REST API) is checked against it.
// - The kept copy of the signed page (ADR 0008) is checked against the sign-off.
import { isSignedCopy } from './signed.js';
import { sha } from './webhook.js';

// Forge storage keys, one per project and release (hashed: release names are user text).
export const generatedKey = (projectKey, release) => `generated:${sha(JSON.stringify([projectKey, release]))}`;
export const signoffStoreKey = (projectKey, release) => `signoff:${sha(JSON.stringify([projectKey, release]))}`;

export const generatedMark = (page, hash) => ({ pageId: String(page.id), version: page.version, sha256: hash(String(page.storage ?? '')) });

// -> true when the page differs from what Provenance generated, null when there's no mark to compare.
export function editedAfterGeneration(mark, page, hash) {
  if (!mark) return null;
  return mark.pageId !== String(page.id) || mark.version !== page.version || mark.sha256 !== hash(String(page.storage ?? ''));
}

const same = (a, b) => !!a && !!b && String(a.pageId) === String(b.pageId) && a.version === b.version && a.sha256 === b.sha256;

/**
 * The sign-off to trust, and what is wrong with it.
 * stored: the sign-off in Forge storage. shown: the one in the project property. copy: the kept page copy.
 * -> { signoff, problems: [text] }. A problem means the sign-off can't be shown as verified.
 */
export function checkSignoff({ stored, shown, copy }) {
  const problems = [];
  if (!stored && !shown) return { signoff: null, problems };
  // Signed before sign-offs were kept in Forge storage: shown as it is, with a note.
  if (!stored) return { signoff: shown, problems: [], notes: ['signed before sign-offs were kept in Forge storage'] };
  if (!shown || !same(stored, shown)) problems.push('the sign-off in the project settings does not match the one Provenance kept');
  if (stored.bodyKept && !isSignedCopy(copy, stored)) problems.push('the kept copy of the signed page is missing or does not match');
  return { signoff: stored, problems, notes: [] };
}
