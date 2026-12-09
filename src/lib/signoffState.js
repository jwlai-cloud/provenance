// What the Provenance page and the panel say about a record's sign-off (issue #70). Pure, no Node
// imports, so the UI can use it too. A page that can't be read is "could not verify", never "unchanged".
export const SIGNOFF = { NONE: 'none', UNCHANGED: 'unchanged', CHANGED: 'changed', UNVERIFIED: 'unverified' };

// signoff: the stored sign-off or null. page: the live page ({ version, sha256 }) or null when it
// couldn't be read.
export function signoffState(signoff, page) {
  if (!signoff) return SIGNOFF.NONE;
  if (!page || typeof page.sha256 !== 'string') return SIGNOFF.UNVERIFIED;
  return page.version === signoff.version && page.sha256 === signoff.sha256 ? SIGNOFF.UNCHANGED : SIGNOFF.CHANGED;
}

export function signoffLabel(r) {
  const state = r?.signoffState ?? (r?.signoff ? SIGNOFF.UNVERIFIED : SIGNOFF.NONE);
  if (state === SIGNOFF.NONE) return 'not signed off';
  if (state === SIGNOFF.CHANGED) return '⚠️ changed since sign-off';
  if (state === SIGNOFF.UNVERIFIED) return `⚠️ signed off by ${r.signoff.by}, but the page could not be read to verify it`;
  return `signed off by ${r.signoff.by}, unchanged${r.signoff.bodyKept ? '; a copy was kept at sign-off' : ''}`;
}
