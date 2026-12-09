// ADR 0008 (option 4): at sign-off, keep a copy of the signed page body when it is small, so a later PDF
// (or an auditor's request) can use exactly what was signed. Kept in Forge storage: the sign-off entry
// lives in a Jira project property (32 KB), which can't hold a page body. Pure functions.
import { sha } from './webhook.js';

export const MAX_SIGNED_BODY = 200_000; // characters; Forge storage takes 240 KB per value

// Release names come from users, so the key is a hash.
export const signedBodyKey = (projectKey, release, pageId, version) => `signed:${sha(`${projectKey}\n${release}\n${pageId}\n${version}`)}`;

/** -> the value to store, or null when the body is too big to keep. */
export function signedCopy(page) {
  const storage = String(page?.storage ?? '');
  if (storage.length > MAX_SIGNED_BODY) return null;
  return { pageId: page.id, version: page.version, sha256: sha(storage), storage };
}

/** Is a stored copy the body that was signed? Both its own hash and the sign-off's must match. */
export const isSignedCopy = (copy, signoff) =>
  !!copy && !!signoff && copy.pageId === signoff.pageId && copy.version === signoff.version && copy.sha256 === signoff.sha256 && sha(copy.storage) === copy.sha256;
