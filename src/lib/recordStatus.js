// The sign-off state of each record (issue #70), with the page read and the hash passed in, so the
// "could not verify" path is tested. A page that can't be read, or comes back without a body, is
// "could not verify", never "unchanged".
import { signoffState } from './signoffState.js';

export async function recordStatus(config, { getPage, hash }) {
  const out = [];
  for (const [release, rec] of Object.entries(config?.records ?? {})) {
    const so = config.signoffs?.[release];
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
    const state = signoffState(so, page);
    out.push({ release, ...rec, signoff: so ?? null, signoffState: state, changedSinceSignoff: state === 'changed', error });
  }
  return out;
}
