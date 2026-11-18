// #54: the Evidence agent must record a verdict. The shared runtime ends a run on the first reply with no
// tool calls, and has no hook to refuse that, but the app supplies its model call. So the call is wrapped:
// a final answer in a run that never called record_verdict is sent back once, in the same step, asking for
// the verdict. The runtime then runs record_verdict (which checks the value against the rules) and the
// model answers again.
// ponytail: the second call isn't counted against the daily cap (the runtime claims one slot per step).
// It happens at most once per run.
export const VERDICT_NUDGE =
  'You have not called record_verdict. Call it now for this change, with the value the rules give, before your final answer.';

const calledVerdict = (messages) =>
  (messages ?? []).some((m) => m?.role === 'assistant' && (m.tool_calls ?? []).some((tc) => tc?.function?.name === 'record_verdict'));
const asked = (messages) => (messages ?? []).some((m) => m?.role === 'user' && m.content === VERDICT_NUDGE);

export function requireVerdict(chat) {
  return async (req) => {
    const res = await chat(req);
    const choice = res?.choices?.[0];
    const final = !(choice?.message?.tool_calls?.length);
    const cut = ['length', 'max_tokens'].includes(choice?.finish_reason);
    if (!final || cut || calledVerdict(req?.messages) || asked(req?.messages)) return res;
    const again = await chat({ ...req, messages: [...(req.messages ?? []), { role: 'user', content: VERDICT_NUDGE }] });
    if (!again?.choices?.[0]?.message?.tool_calls?.length) return res; // asked once; keep the first answer
    // Both calls are billed: report their tokens together.
    const u = (r, k) => r?.usage?.[k] ?? 0;
    return { ...again, usage: { ...again.usage, input_tokens: u(res, 'input_tokens') + u(again, 'input_tokens'), output_tokens: u(res, 'output_tokens') + u(again, 'output_tokens') } };
  };
}
