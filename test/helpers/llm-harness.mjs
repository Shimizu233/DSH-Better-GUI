import assert from 'node:assert/strict';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function callConfigEquals(a, b) {
  return a.provider === b.provider
    && a.model === b.model
    && a.reasoningEffort === b.reasoningEffort
    && a.temperature === b.temperature
    && a.maxTokens === b.maxTokens
    && String(a.stop) === String(b.stop);
}

/**
 * Minimal model of LlmRuntime's waterfall + PreparedLlmCall semantics.
 * Mirrors 0.4 LlmRuntime: prepared.stream() checks callConfigEquals inside the
 * waterfall terminal and never calls instance `llm.stream` itself.
 */
export function createLlmHarness() {
  const hooks = [];
  const adapterDispatches = [];
  const disposers = [];

  function runWaterfall(options, inner) {
    let index = 0;
    const dispatch = () => {
      while (hooks[index]?.removed) index += 1;
      const hook = hooks[index++];
      if (!hook) return inner();
      let called = false;
      const next = () => {
        assert.equal(called, false, 'next() called multiple times');
        called = true;
        return dispatch();
      };
      return hook.listener(options, next);
    };
    return dispatch();
  }

  const ctx = {
    logger: {warn() {}, info() {}},
    on(event, listener, options) {
      assert.equal(event, 'llm/stream');
      const hook = {
        listener,
        global: options?.global === true,
        prepend: options?.prepend === true,
        removed: false,
      };
      if (hook.prepend) hooks.unshift(hook);
      else hooks.push(hook);
      const dispose = () => { hook.removed = true; };
      disposers.push(dispose);
      return dispose;
    },
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };

  const llm = {
    stream(options) {
      return runWaterfall(options, () => {
        adapterDispatches.push({via: 'direct', options});
        return options;
      });
    },
    prepareCall(config) {
      const resolvedConfig = deepFreeze({
        ...config,
        reasoningEffort: config.reasoningEffort ?? 'low',
        maxTokens: config.maxTokens ?? 8192,
      });
      return {
        config: resolvedConfig,
        stream(options) {
          return runWaterfall(options, () => {
            if (!callConfigEquals(options, resolvedConfig)) {
              throw new Error('INVALID_PREPARED_CALL: prepared LLM call config changed');
            }
            adapterDispatches.push({via: 'prepared', options});
            return options;
          });
        },
      };
    },
  };

  return {
    ctx,
    llm,
    adapterDispatches,
    hooks,
    disposers,
    disposeAll() {
      for (const dispose of [...disposers].reverse()) dispose();
    },
    callBoth(baseOptions) {
      const direct = llm.stream(deepFreeze({...baseOptions}));
      const prepared = llm.prepareCall({
        provider: baseOptions.provider,
        model: baseOptions.model,
        temperature: 0,
        ...(baseOptions.reasoningEffort === undefined ? {} : {reasoningEffort: baseOptions.reasoningEffort}),
      });
      const viaPrepared = prepared.stream(deepFreeze({...prepared.config, ...baseOptions}));
      return {direct, viaPrepared};
    },
  };
}
