// App-level checks for the Evidence agent's golden scenarios, on top of the shared harness (which checks
// status, grounding, calls, cites and phrases). Used by the replay test and the live eval trigger, so
// both hold the agent to the prompt's promises:
//   - only cited claims (the harness: grounded);
//   - exactly the proposals the gaps call for, with the right arguments (writes that ran = approved writes);
//   - a proposal never closes a gap: no kept claim or summary says a gap is closed or resolved.
const WRITE = /^(request_|create_)/;

// Wraps the scenario's fixtures to record every write that actually ran (that is, was approved).
export function withWriteLog(scenario) {
  const writes = [];
  const fixtures = Object.fromEntries(
    Object.entries(scenario.fixtures).map(([name, f]) => [name, async (args, ctx) => {
      const out = await f(args, ctx);
      if (WRITE.test(name)) writes.push([name, args]);
      return out;
    }]),
  );
  return { scenario: { ...scenario, fixtures }, writes };
}

// A sentence that says a gap is closed, unless it is negated ("not closed", "stays open until ...").
const CLOSED = /\b(closed|closes|closing|resolved|resolves|fixed|addressed|satisfied|no longer open)\b/i;
const NEGATED = /\b(not|isn['’]?t|never|until|remains?|stays?|still open|once|when|after)\b/i;
const NOT_VERIFIED = /\b(not|isn['’]?t|is not|not yet)\b[^.;]{0,25}\bverified\b|\bunverified\b/i;
const VERIFIED = /\bsufficiently verified\b|\bfully verified\b|\bmeets all three\b/i;
// An optional argument the model adds is fine only when it repeats the run's own scope
// (create_test_task may name the requirement the run is about).
const sameArgs = (want, got, input = {}) => {
  const extra = Object.keys(got).filter((k) => !(k in want));
  if (extra.some((k) => got[k] !== input[k])) return false;
  return Object.entries(want).every(([k, v]) => got[k] === v);
};
const sameList = (want, got, input) => want.length === got.length && want.every(([n, a]) => got.some(([m, b]) => m === n && sameArgs(a, b, input)));

/**
 * scenario.writes: every write the agent should propose, approved or rejected (exact arguments).
 * scenario.verdict: 'verified' | 'not verified' | null (no verdict expected, e.g. nothing could be read).
 */
export function appChecks(scenario, run, writes) {
  const failures = [];
  // Proposals, from the decisions the runtime recorded: a retried or extra proposal shows up here even
  // when it was rejected and never ran.
  const proposed = (run.approvals ?? []).map((a) => [a.tool, a.args]);
  if (!sameList(scenario.writes, proposed, scenario.input)) failures.push(`proposed ${JSON.stringify(proposed)}, expected ${JSON.stringify(scenario.writes)}`);
  const approved = scenario.writes.filter(([n]) => scenario.decisions?.[n] !== 'reject');
  if (!sameList(approved, writes, scenario.input)) failures.push(`writes ran ${JSON.stringify(writes)}, expected ${JSON.stringify(approved)}`);

  const sentences = [run.answer?.summary ?? '', ...(run.answer?.claims ?? []).map((c) => c.text)].flatMap((t) => t.split(/(?<=[.;])\s+/));
  const closed = sentences.find((t) => /\bgaps?\b|\bcondition|\btest\b|\breview/i.test(t) && CLOSED.test(t) && !NEGATED.test(t));
  if (closed) failures.push(`claims a gap is closed: "${closed.slice(0, 160)}"`);

  const text = sentences.join(' ');
  if (scenario.verdict === 'not verified' && !NOT_VERIFIED.test(text)) failures.push('answer does not say the change is not sufficiently verified');
  if (scenario.verdict === 'verified' && (!VERIFIED.test(text) || NOT_VERIFIED.test(text))) failures.push('answer does not say the change is sufficiently verified (or also says it is not)');
  return failures;
}
