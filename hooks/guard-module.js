import { isHaiku, HAIKU_GUARD_REASON, guardOptions } from "./haiku-context.js";
import { guardHttp } from "./haiku-http-guard.js";

export function createContextGuard() {
  let ready = false;
  let options = guardOptions();
  let loaded;
  const configure = (host) =>
    (loaded ??= (async () => {
      let profile;
      try {
        profile = JSON.parse(await host.readProfile()).haikuGuard;
      } catch {}
      options = guardOptions(profile ?? {}, await host.override());
    })());
  const contexts = new Map();
  const observed = new Set();
  const request = async (api, event, next) =>
    ready
      ? guardHttp(api, event, next, [...contexts.values()], options)
      : next(event);
  const adjusted = new Set();
  let started = false,
    announced = false;
  const announce = (log) => {
    if (started && !announced && adjusted.size) {
      log(
        "VPR: ajustes de compactación para esta sesión: " +
          [...adjusted].join(", "),
      );
      announced = true;
    }
  };
  const settings = async (event, next, host) => {
    const result = await next(event);
    if (
      event.source ||
      next.origin.plugin !== "engine" ||
      event.layers.some(
        (layer) =>
          layer.source === "policy" && Object.keys(layer.settings ?? {}).length,
      )
    )
      return result;
    await configure(host);
    if (!options.enabled) return result;
    const current = result.value ?? result;
    const value = { ...current };
    let sessionModel;
    try {
      sessionModel = await host.model();
    } catch {}
    const models = new Set(
      [
        ...observed,
        ...options.models,
        sessionModel,
        current.model,
        ...Object.keys(current.modelSettings ?? {}),
      ].filter(isHaiku),
    );
    for (const model of models) {
      if (current.modelSettings?.[model]?.autoCompactWindow !== undefined)
        continue;
      value.modelSettings = {
        ...value.modelSettings,
        [model]: {
          ...current.modelSettings?.[model],
          autoCompactWindow: options.autoCompactWindow,
        },
      };
      adjusted.add(model + ".autoCompactWindow=" + options.autoCompactWindow);
    }
    if (
      current.env?.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE === undefined &&
      (await host.percent()) === undefined
    ) {
      const percent = String(
        Math.max(
          1,
          Math.floor((100 * options.compactAt) / options.autoCompactWindow),
        ),
      );
      value.env = { ...current.env, CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: percent };
      adjusted.add("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=" + percent);
    }
    announce(host.log);
    return result.value ? { ...result, value } : value;
  };
  const initialize = async (host) => {
    await configure(host);
    started = true;
    announce(host.log);
    if (!options.enabled) return;
    try {
      const policy = await host.policy();
      const auth = await host.auth();
      const base = await host.base();
      ready =
        auth?.kind === "bearer" &&
        policy &&
        !Object.keys(policy).length &&
        (!base || /^https:\/\/api\.anthropic\.com\/?$/u.test(base)) &&
        !((await host.bedrock()) === "1" || (await host.vertex()) === "1");
    } catch {
      ready = false;
    }
    if (!ready)
      host.log(
        "VPR: no se puede verificar el contexto de Haiku en esta cuenta.",
      );
  };
  const step = async function* (event, next, messages) {
    if (!options.enabled || !isHaiku(event.model)) return yield* next(event);
    observed.add(event.model);
    if (!ready || !Array.isArray(messages)) return yield* fallback(event, next);
    const key = event.agentId ?? "main";
    const context = {
      ...contexts.get(key),
      model: event.model,
      messages,
      active: true,
    };
    contexts.set(key, context);
    try {
      return yield* next(event);
    } finally {
      context.active = false;
      context.messages = [];
    }
  };
  const fallback = async function* (event, next) {
    if (
      next.called ||
      !options.enabled ||
      options.mode !== "block" ||
      !isHaiku(event.model)
    )
      return yield* next(event);
    yield { kind: "text", index: 0, text: HAIKU_GUARD_REASON };
    yield { kind: "stop", stopReason: "end_turn", usage: null };
    return {
      turnId: event.turnId,
      index: event.index,
      answer: HAIKU_GUARD_REASON,
      toolUses: [],
      stopReason: "end_turn",
      usage: null,
    };
  };
  return {
    request,
    settings,
    initialize,
    step,
    fallback,
    needsHistory: (model) => isHaiku(model) && ready,
  };
}

export function register(on, usage = {}) {
  const guard = createContextGuard();
  on("http.fetch", async ($, event, next) =>
    guard.request(
      {
        ui: { log: (text) => $.ui.log(text) },
        session: { authorize: () => $.session.authorize() },
        http: { fetch: (url, init) => $.http.fetch(url, init) },
      },
      event,
      next,
    ),
  ).catch(($, event, next) => next(event));
  on("settings.read", async ($, event, next) =>
    guard.settings(event, next, {
      readProfile: () => $.fs.read(".vpr/profile.json"),
      override: () => $.env.get("VPR_HAIKU_GUARD"),
      model: () => $.session.model(),
      percent: () => $.env.get("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE"),
      log: (text) => $.ui.log(text),
    }),
  );
  on("session.start", async ($, event, next) => {
    try {
      await guard.initialize({
        readProfile: () => $.fs.read(".vpr/profile.json"),
        override: () => $.env.get("VPR_HAIKU_GUARD"),
        policy: () => $.settings.read({ source: "policy" }),
        auth: () => $.session.authorize(),
        base: () => $.env.get("ANTHROPIC_BASE_URL"),
        bedrock: () => $.env.get("CLAUDE_CODE_USE_BEDROCK"),
        vertex: () => $.env.get("CLAUDE_CODE_USE_VERTEX"),
        log: (text) => $.ui.log(text),
      });
    } catch {}
    await usage.start?.({
      keys: () => $.store.keys(),
      get: (key) => $.store.get(key),
      remove: (key) => $.store.delete(key),
      disabled: () => $.env.get("VPR_CAPTURE_DISABLED"),
      run: (argv, opts) => $.process.run(argv, opts),
      root: $.plugin.root,
      command: (cmd) => $.command.register(cmd),
      log: (text) => $.ui.log(text),
    });
    return next(event);
  });
  on("turn.step", async function* ($, event, next) {
    const started = Date.now();
    let messages = null;
    if (guard.needsHistory(event.model)) {
      try {
        messages = await $.session.messages({
          as: "api",
          ...(event.agentId ? { agentId: event.agentId } : {}),
        });
      } catch {
        $.ui.log("VPR: historial de Haiku no disponible.");
      }
    }
    const result = yield* guard.step(event, next, messages);
    await usage.record?.(
      {
        keys: () => $.store.keys(),
        get: (key) => $.store.get(key),
        remove: (key) => $.store.delete(key),
        disabled: () => $.env.get("VPR_CAPTURE_DISABLED"),
        run: (argv, opts) => $.process.run(argv, opts),
        root: $.plugin.root,
        id: () => $.session.id(),
        set: (key, value) => $.store.set(key, value),
        log: (text) => $.ui.log(text),
      },
      event,
      result,
      started,
    );
    return result;
  }).catch(async function* ($, event, next) {
    return yield* guard.fallback(event, next);
  });
}
