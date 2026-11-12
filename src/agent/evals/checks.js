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

const CLOSED = /\b(gaps?|condition)\b[^.]*\b(closed|closes|resolved|fixed)\b|\b(closed|closes|resolved|fixed)\b[^.]*\bgaps?\b/i;
const sameArgs = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export function appChecks(scenario, run, writes) {
  const failures = [];
  const expected = scenario.writes.filter(([n]) => scenario.decisions?.[n] !== 'reject');
  const ok = expected.length === writes.length && expected.every(([n, a]) => writes.some(([m, b]) => m === n && sameArgs(a, b)));
  if (!ok) failures.push(`writes ${JSON.stringify(writes)}, expected ${JSON.stringify(expected)}`);
  const said = [run.answer?.summary ?? '', ...(run.answer?.claims ?? []).map((c) => c.text)];
  const closed = said.find((t) => CLOSED.test(t));
  if (closed) failures.push(`claims a gap is closed: "${closed.slice(0, 160)}"`);
  return failures;
}
