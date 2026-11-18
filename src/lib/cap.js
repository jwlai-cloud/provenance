// Model calls per install per day, shared by the record summary, Auditor mode and the Evidence agent.
// The Forge variable LLM_DAILY_CAP overrides it; 0 turns model calls off, so the fallbacks can be
// checked on a site without paying for a call (#8). A cached record summary is still shown at 0.
export const DEFAULT_DAILY_CAP = 50;
const MAX_DAILY_CAP = 1000; // a typo must not raise spending without limit

export function dailyCap(env = process.env, warn = console.warn) {
  const raw = String(env.LLM_DAILY_CAP ?? '').trim();
  if (raw === '') return DEFAULT_DAILY_CAP;
  if (/^\d{1,4}$/.test(raw) && Number(raw) <= MAX_DAILY_CAP) return Number(raw);
  warn(`LLM_DAILY_CAP must be a whole number from 0 to ${MAX_DAILY_CAP}; using ${DEFAULT_DAILY_CAP}`);
  return DEFAULT_DAILY_CAP;
}
