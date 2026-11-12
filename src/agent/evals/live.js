// Live eval trigger (hub README, "Evals"): one scenario per request against the real model, behind a
// secret, static responses only (keeps Runs on Atlassian). Results and recordings stay in Forge storage.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { runScenario } from '@codegeist/agent/evals.js';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';
import { withWriteLog, appChecks } from './checks.js';

const config = evidenceAgentConfig({}); // tools are replaced by each scenario's fixtures

export async function liveEvals(req) {
  const token = process.env.EVAL_TOKEN;
  const n = Number(req.queryParameters?.scenario?.[0]);
  const s = Number.isInteger(n) ? scenarios[n] : undefined;
  if (!token || req.headers?.['x-eval-token']?.[0] !== token || !s) return { outputKey: 'end' };
  const { scenario, writes, verdicts } = withWriteLog(s);
  const { name, failures, recording, run } = await runScenario(config, scenario, { chat, capKvs: kvs }); // counts against the daily cap
  const all = [...failures, ...appChecks(s, run, writes, verdicts)];
  console.log(JSON.stringify({ eval: name, pass: !all.length, failures: all, modelCalls: run.modelCalls, costUsd: run.costUsd }));
  try {
    await kvs.set(`evals:last:${n}`, { name, pass: !all.length, failures: all, answer: run.answer, recording });
  } catch (e) {
    console.log(JSON.stringify({ eval: name, recordingNotSaved: e.message }));
  }
  return { outputKey: all.length ? 'fail' : 'pass' };
}
