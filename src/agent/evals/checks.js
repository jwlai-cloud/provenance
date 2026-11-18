// App-level checks for the Evidence agent's golden scenarios, on top of the shared harness (which checks
// status, grounding, calls, cites and phrases). Used by the replay test and the live eval trigger, so
// both hold the agent to the prompt's promises:
//   - only cited claims (the harness: grounded);
//   - exactly the proposals the gaps call for, with the right arguments (writes that ran = approved writes);
//   - a proposal never closes a gap: no kept claim or summary says a gap is closed or resolved.
const WRITE = /^(request_|create_)/;
const VERDICTS = { verified: 'sufficiently_verified', 'not verified': 'not_sufficiently_verified', null: 'could_not_check' };

// Wraps the scenario's fixtures to record every write that actually ran (that is, was approved).
export function withWriteLog(scenario) {
  const writes = [];
  const verdicts = [];
  const fixtures = Object.fromEntries(
    Object.entries(scenario.fixtures).map(([name, f]) => [name, async (args, ctx) => {
      const out = await f(args, ctx);
      if (WRITE.test(name)) writes.push([name, args]);
      if (name === 'record_verdict') verdicts.push({ changeId: args.changeId, verdict: args.verdict });
      return out;
    }]),
  );
  return { scenario: { ...scenario, fixtures }, writes, verdicts };
}

// A sentence that says a gap is closed, unless it is negated ("not closed", "stays open until ...").
const CLOSED = /\b(closed|closes|closing|resolved|resolves|fixed|addressed|satisfied|no longer open)\b/i;
const NEGATED = /\b(not|isn['’]?t|never|until|remains?|stays?|still open|once|when|after)\b/i;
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
export function appChecks(scenario, run, writes, verdicts = []) {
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

  // The verdict is the value recorded with record_verdict for this change, exactly once (not wording).
  const want = VERDICTS[scenario.verdict];
  const got = verdicts.filter((v) => v.changeId === scenario.input?.changeId).map((v) => v.verdict);
  if (verdicts.length !== 1 || got[0] !== want) failures.push(`verdict ${JSON.stringify(verdicts)}, expected ["${want}"] for ${scenario.input?.changeId}`);
  // The answer must not contradict it: no "is sufficiently verified" when it is not.
  const positive = sentences.find((t) => /\bsufficiently verified\b/i.test(t) && !/\b(not|isn['’]?t|never|until|once|when)\b/i.test(t));
  if (want === 'not_sufficiently_verified' && positive) failures.push(`answer says verified: "${positive.slice(0, 160)}"`);
  return failures;
}

// For the live evals (liveEvalHandlers' `checks` option): a fresh write log per run, and the app checks
// on its result. The scenario is replaced so the log sees the writes that ran.
export function liveChecks(scenario) {
  const { scenario: logged, writes, verdicts } = withWriteLog(scenario);
  return { scenario: logged, failures: (result) => appChecks(scenario, result.run, writes, verdicts) };
}
