// Who may change evidence (issue #68): a project admin (ADMINISTER_PROJECTS) or a Jira admin (ADMINISTER),
// the same rule as approving the Evidence agent's proposals. Pure, so it is tested; the Jira call is in index.js.
export const isProjectAdmin = (res) => !!(res?.permissions?.ADMINISTER_PROJECTS?.havePermission || res?.permissions?.ADMINISTER?.havePermission);
export const isJiraAdmin = (res) => !!res?.permissions?.ADMINISTER?.havePermission;

// Sign-offs that a regenerated record or a new sign-off replaces are kept, newest last, so nothing is
// lost without a trace. The config lives in a 32 KB Jira project property, so only the last 10 per release.
export const MAX_SUPERSEDED = 10;
export function supersede(config, release, reason, at = new Date().toISOString()) {
  const old = config?.signoffs?.[release];
  if (!old) return config;
  const signoffs = { ...config.signoffs };
  delete signoffs[release];
  const kept = [...(config.supersededSignoffs?.[release] ?? []), { ...old, supersededAt: at, supersededBy: reason }].slice(-MAX_SUPERSEDED);
  return { ...config, signoffs, supersededSignoffs: { ...config.supersededSignoffs, [release]: kept } };
}
