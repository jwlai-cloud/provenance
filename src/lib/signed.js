// ADR 0008 (option 4): at sign-off, keep a copy of the signed page body when it is small, so a later PDF
// (or an auditor's request) can use exactly what was signed. Kept in Forge storage: the sign-off entry
// lives in a Jira project property (32 KB), which can't hold a page body. One copy per release: a new
// sign-off replaces it, and regenerating the record deletes it. Pure functions.
import { sha } from './webhook.js';

// Forge storage takes 240 KB per value, counted as bytes of the stored JSON: multi-byte text and
// escaped quotes count more than one byte, so the limit is on that, with room to spare.
export const MAX_SIGNED_BYTES = 230_000;

// Release names are user text, so the key is a hash of the parts, kept apart unambiguously.
export const signedBodyKey = (projectKey, release) => `signed:${sha(JSON.stringify([projectKey, release]))}`;

/** -> the value to store, or null when it is too big to keep. */
export function signedCopy(page) {
  const storage = String(page?.storage ?? '');
  const copy = { pageId: page?.id, version: page?.version, sha256: sha(storage), storage };
  return Buffer.byteLength(JSON.stringify(copy), 'utf8') <= MAX_SIGNED_BYTES ? copy : null;
}

/** Is a stored copy the body that was signed? Both its own hash and the sign-off's must match. */
export const isSignedCopy = (copy, signoff) =>
  !!copy && !!signoff && copy.pageId === signoff.pageId && copy.version === signoff.version && copy.sha256 === signoff.sha256 && sha(copy.storage) === copy.sha256;
