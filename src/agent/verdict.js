// #54: the Evidence agent must record a verdict. The shared runtime ends a run on the first reply with no
// tool calls, and has no hook to refuse that, but the app supplies its model call. So the call is wrapped:
// a final answer in a run with no recorded verdict is sent back, in the same step, asking for the verdict.
// The runtime then runs record_verdict (which checks the value against the rules) and the model answers
// again. The nudge is not stored, so the stored history is what tells how often it was asked:
// - a nudge reply is used only if it calls record_verdict, so every nudge leaves a verdict attempt;
// - no nudge after MAX_ATTEMPTS attempts, so a run gets at most that many extra model calls.
// ponytail: the extra call isn't counted against the daily cap (the runtime claims one slot per step).
export const VERDICT_NUDGE =
  'You have not recorded a verdict. Call record_verdict now for this change, with the value the rules give, before your final answer.';
const MAX_ATTEMPTS = 2;

const isVerdictCall = (tc) => tc?.function?.name === 'record_verdict';
// Stored tool results are JSON: { id, result } on success, { id, error } when refused or invalid.
const recorded = (m) => {
  try {
    return JSON.parse(m.content)?.result?.recorded === true;
  } catch {
    return false;
  }
};

// The nudge goes into the system message, so no extra user turn breaks the turn order after tool results.
const withNudge = (messages) =>
  messages[0]?.role === 'system' ? [{ ...messages[0], content: `${messages[0].content}\n\n${VERDICT_NUDGE}` }, ...messages.slice(1)] : [{ role: 'system', content: VERDICT_NUDGE }, ...messages];

export function verdictState(messages = []) {
  const attempts = messages.filter((m) => m?.role === 'assistant').flatMap((m) => m.tool_calls ?? []).filter(isVerdictCall).length;
  const done = messages.some((m) => m?.role === 'tool' && m.name === 'record_verdict' && recorded(m));
  return { attempts, done };
}

export function requireVerdict(chat) {
  return async (req) => {
    const res = await chat(req);
    const choice = res?.choices?.[0];
    if (!choice?.message || choice.message.tool_calls?.length) return res; // malformed, or not a final answer
    if (['length', 'max_tokens'].includes(choice.finish_reason)) return res; // cut: asking again won't help
    const { attempts, done } = verdictState(req?.messages);
    if (done || attempts >= MAX_ATTEMPTS) return res;
    let again;
    try {
      again = await chat({ ...req, messages: withNudge(req.messages ?? []) });
    } catch {
      return res; // a failed nudge must not cost the answer we have
    }
    if (!(again?.choices?.[0]?.message?.tool_calls ?? []).some(isVerdictCall)) return res;
    // Both calls are billed: report their tokens together.
    const u = (r, k) => r?.usage?.[k] ?? 0;
    return { ...again, usage: { ...again.usage, input_tokens: u(res, 'input_tokens') + u(again, 'input_tokens'), output_tokens: u(res, 'output_tokens') + u(again, 'output_tokens') } };
  };
}
