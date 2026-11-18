// Model calls per install per day, shared by the record summary, Auditor mode and the Evidence agent.
// The Forge variable LLM_DAILY_CAP overrides it; 0 turns model calls off, so the fallbacks can be
// checked on a site without paying for a call (#8).
export const DEFAULT_DAILY_CAP = 50;

export function dailyCap(env = process.env) {
  const raw = String(env.LLM_DAILY_CAP ?? '').trim();
  const n = Number(raw);
  return raw !== '' && Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_CAP;
}
