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
 * hasMark: Provenance has a generated-page mark for this release, which exists only for records made
 * since sign-offs moved to Forge storage. -> { signoff, problems: [text], notes: [text] }
 */
export function checkSignoff({ stored, shown, copy, hasMark = false }) {
  const problems = [];
  if (!stored && !shown) return { signoff: null, problems, notes: [] };
  if (!stored) {
    // A record made since this change always has its sign-off in Forge storage: a property-only one is
    // not Provenance's (it could have been written through the REST API).
    if (hasMark) return { signoff: shown, problems: ['the sign-off is not one Provenance kept'], notes: [] };
    // Older records: shown, and said to be from before.
    return { signoff: shown, problems: [], notes: ['signed before sign-offs were kept in Forge storage'] };
  }
  if (!shown || !same(stored, shown)) problems.push('the sign-off in the project settings is missing or does not match the one Provenance kept');
  if (stored.bodyKept && !isSignedCopy(copy, stored)) problems.push('the kept copy of the signed page is missing or does not match');
  return { signoff: stored, problems, notes: [] };
}

// signOff: signing again changes nothing only when the kept sign-off already matches the live page.
// The project property is never copied into Forge storage: that would make an edited property trusted.
export const alreadySigned = (stored, page, pageHash) => !!stored && String(stored.pageId) === String(page.id) && stored.version === page.version && stored.sha256 === pageHash;
