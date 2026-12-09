// The sign-off state of each record (issue #70), with the page read and the hash passed in, so the
// "could not verify" path is tested. A page that can't be read, or comes back without a body, is
// "could not verify", never "unchanged".
import { signoffState } from './signoffState.js';
import { checkSignoff } from './signoffIntegrity.js';

// getStored(release) -> { signoff, copy } from Forge storage (#79); optional, for older callers and tests.
export async function recordStatus(config, { getPage, hash, getStored = async () => ({}) }) {
  const out = [];
  for (const [release, rec] of Object.entries(config?.records ?? {})) {
    let stored = {};
    try {
      stored = (await getStored(release)) ?? {};
    } catch (e) {
      stored = { failed: e.message };
    }
    const check = checkSignoff({ stored: stored.signoff, shown: config.signoffs?.[release], copy: stored.copy, hasMark: !!stored.mark });
    if (stored.failed) check.problems.push(`the kept sign-off could not be read (${stored.failed})`);
    const so = check.signoff;
    let page = null;
    let error = null;
    if (so) {
      try {
        const p = await getPage(so.pageId);
        if (typeof p?.storage !== 'string' || !p.storage) throw new Error('the page came back without a body');
        page = { version: p.version, sha256: hash(p.storage) };
      } catch (e) {
        error = e.message;
      }
    }
    // A sign-off whose stored record doesn't check out is never shown as verified.
    // Any problem, including a kept sign-off that couldn't be read, means it can't be shown as verified.
    const state = check.problems.length ? 'unverified' : signoffState(so, page);
    if (check.problems.length) error = [error, ...check.problems].filter(Boolean).join('; ');
    out.push({ release, ...rec, signoff: so ?? null, signoffState: state, changedSinceSignoff: state === 'changed', problems: check.problems, notes: check.notes ?? [], error });
  }
  return out;
}
