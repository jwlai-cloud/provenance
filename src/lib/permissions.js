// Who may change evidence (issue #68): a project admin (ADMINISTER_PROJECTS) or a Jira admin (ADMINISTER),
// the same rule as approving the Evidence agent's proposals. Pure, so it is tested; the Jira call is in index.js.
export const isProjectAdmin = (res) => res?.permissions?.ADMINISTER_PROJECTS?.havePermission === true || res?.permissions?.ADMINISTER?.havePermission === true;
export const isJiraAdmin = (res) => res?.permissions?.ADMINISTER?.havePermission === true;

// Sign-offs that a regenerated record or a new sign-off replaces are kept, newest last, so nothing is
// lost without a trace: when, why and by whom. Their signed-page copy is not kept (one copy per release),
// so a superseded entry says bodyKept: false. The config lives in a 32 KB Jira project property, so at most
// MAX_SUPERSEDED entries are kept in all; the oldest go first, and that is logged.
// ponytail: move the trail to Forge storage if teams need more than the last 30.
export const MAX_SUPERSEDED = 30;
export function supersede(config, release, { reason, by = null, byAccountId = null, at = new Date().toISOString() } = {}, log = console.warn) {
  const old = config?.signoffs?.[release];
  if (!old) return config;
  const signoffs = { ...config.signoffs };
  delete signoffs[release];
  const trail = { ...config.supersededSignoffs, [release]: [...(config.supersededSignoffs?.[release] ?? []), { ...old, bodyKept: false, supersededAt: at, supersededBy: reason, supersededByName: by, supersededByAccountId: byAccountId }] };
  // Drop the oldest entries, across releases, beyond the cap.
  const all = Object.entries(trail).flatMap(([r, list]) => list.map((e) => [r, e]));
  const drop = new Set(all.sort((a, b) => String(a[1].supersededAt).localeCompare(String(b[1].supersededAt))).slice(0, Math.max(0, all.length - MAX_SUPERSEDED)).map(([, e]) => e));
  if (drop.size) log(`superseded sign-offs: dropped the ${drop.size} oldest to fit the project property`);
  const kept = Object.fromEntries(Object.entries(trail).map(([r, list]) => [r, list.filter((e) => !drop.has(e))]).filter(([, list]) => list.length));
  return { ...config, signoffs, supersededSignoffs: kept };
}
