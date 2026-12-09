// The shared live-eval handler keeps results under evals:status:<n>. A second agent's evals use the same
// handler, so its keys are renamed (evals:... -> <prefix>:...) to keep the two sets apart. Other keys,
// such as the daily model-call cap, pass through unchanged so both share one cap.
// ponytail: a key-prefix option in the hub's liveEvalHandlers would make this unnecessary.
export function prefixKvs(kvs, prefix) {
  const k = (key) => (String(key).startsWith('evals:') ? `${prefix}:${String(key).slice('evals:'.length)}` : key);
  return {
    get: (key, ...rest) => kvs.get(k(key), ...rest),
    set: (key, ...rest) => kvs.set(k(key), ...rest),
    delete: (key, ...rest) => kvs.delete(k(key), ...rest),
  };
}
