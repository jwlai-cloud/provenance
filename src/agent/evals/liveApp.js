// Live evals (hub README, "Evals"): the static web trigger queues one scenario, a queue consumer runs it
// against the real model, and scripts/live-evals.sh polls. Same protocol as the hub's liveEvalHandlers
// (outputs, ?start=<nonce>, KVS key evals:status:<n>), plus this app's checks (appChecks).
// ponytail: liveEvalHandlers has no hook for app checks. Switch to it when the hub adds one.
// No Forge imports here, so it runs under node --test; live.js wires in chat, kvs and the queue.
import { createHash, timingSafeEqual } from 'node:crypto';
import { runScenario, isTokenLimit } from '@codegeist/agent/evals.js';
import { withWriteLog, appChecks } from './checks.js';

const PENDING_TIMEOUT_MS = 330_000; // longer than the consumer's 300 s: a pending result older than this never came
const NONCE = /^[A-Za-z0-9_-]{6,64}$/;
const statusKey = (n) => `evals:status:${n}`;
const log = (line) => console.log(JSON.stringify(line));

// Constant-time compare of fixed-length hashes, so the check doesn't leak how much of the token matched.
const digest = (v) => createHash('sha256').update(String(v ?? '')).digest();
const sameToken = (given, token) => !!token && !!given && timingSafeEqual(digest(given), digest(token));

export function liveEvalApp({ scenarios, config, store, queue, model, run = runScenario, token = () => process.env.EVAL_TOKEN, now = () => Date.now() }) {
  const pick = (req) => {
    const n = Number(req?.queryParameters?.scenario?.[0]);
    return sameToken(req?.headers?.['x-eval-token']?.[0], token()) && Number.isInteger(n) && scenarios[n] ? n : null;
  };
  // A job runs only while its own start is still pending: not after a newer start, not twice.
  const current = async (n, nonce) => {
    const s = await store.get(statusKey(n));
    return s?.state === 'pending' && s.nonce === nonce;
  };

  return {
    async trigger(req) {
      const n = pick(req);
      if (n === null) return { outputKey: 'end' };
      const nonce = req.queryParameters?.start?.[0];
      if (nonce !== undefined) {
        if (!NONCE.test(nonce)) return { outputKey: 'end' };
        await store.set(statusKey(n), { state: 'pending', nonce, at: now() });
        try {
          await queue.push({ body: { evalScenario: n, nonce } });
        } catch (e) {
          await store.set(statusKey(n), { state: 'notrun', nonce, at: now(), failures: [`queue push failed: ${e?.message ?? e}`] });
          return { outputKey: 'notrun' };
        }
        return { outputKey: 'queued' };
      }
      const s = await store.get(statusKey(n));
      if (s?.state === 'pending' && now() - s.at > PENDING_TIMEOUT_MS) return { outputKey: 'notrun' }; // the consumer died or timed out
      return { outputKey: s?.state ?? 'end' };
    },

    async consumer(event) {
      const { evalScenario: n, nonce } = event?.body ?? {};
      if (!Number.isInteger(n) || !scenarios[n] || !(await current(n, nonce))) return; // stale or duplicate job
      let result;
      try {
        const { scenario, writes, verdicts } = withWriteLog(scenarios[n]);
        const out = await run(config, scenario, { chat: model, capKvs: store }); // counts against the daily cap
        const failures = [...out.failures, ...appChecks(scenarios[n], out.run, writes, verdicts)];
        const limited = failures.length > 0 && (isTokenLimit(out.run.reason) || failures.some(isTokenLimit));
        result = { state: limited ? 'notrun' : failures.length ? 'fail' : 'pass', name: out.name, failures, reason: out.run.reason, answer: out.run.answer, usage: out.run.usage, costUsd: out.run.costUsd, recording: out.recording };
        log({ eval: out.name, state: result.state, failures, modelCalls: out.run.modelCalls, costUsd: out.run.costUsd });
      } catch (e) {
        result = { state: isTokenLimit(e?.message) ? 'notrun' : 'fail', failures: [String(e?.message ?? e)] };
        log({ eval: n, state: result.state, error: String(e?.message ?? e) });
      }
      if (!(await current(n, nonce))) return; // a newer start replaced this one while it ran
      try {
        await store.set(statusKey(n), { ...result, nonce, at: now() });
      } catch (e) {
        // e.g. a recording over the KVS value limit: keep the verdict without it.
        await store.set(statusKey(n), { state: result.state, failures: result.failures, nonce, at: now(), recordingNotSaved: String(e?.message) }).catch((e2) => log({ eval: n, state: result.state, resultNotSaved: String(e2?.message) }));
      }
    },
  };
}
