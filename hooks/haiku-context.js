// No inference and no approximate token counter: historical usage is not a
// measurement of the next request (new tool results can change it abruptly).
export const HAIKU_COMPACT_AT = 90000;
export const HAIKU_PROMPT_CEILING = 100000;
export const ANTHROPIC_VERSION = "2026-10-21";
export const HAIKU_GUARD_REASON =
  "VPR: no se pudo verificar el contexto de Haiku. La petición se detuvo en modo block.";

export function isHaiku(model) {
  return (
    typeof model === "string" && /(?:^|[^a-z])haiku(?:[^a-z]|$)/iu.test(model)
  );
}

export function haikuContextDecision(model, measurement, options = {}) {
  if (!isHaiku(model)) return { action: "continue", reason: "other-model" };
  if (
    measurement?.source !== "exact-next-request" ||
    !Number.isSafeInteger(measurement.tokens) ||
    measurement.tokens < 0
  )
    return { action: "block", reason: "next-request-size-unverified" };
  if (measurement.tokens > (options.autoCompactWindow ?? HAIKU_PROMPT_CEILING))
    return { action: "block", reason: "base-tier-ceiling-exceeded" };
  if (measurement.tokens >= (options.compactAt ?? HAIKU_COMPACT_AT))
    return { action: "compact", reason: "compaction-required-before-request" };
  return { action: "continue", reason: "base-tier-measured" };
}

export function guardOptions(profile = {}, override) {
  const enabled =
    override == null || override === ""
      ? profile?.enabled === true
      : ["1", "true", "warn", "block"].includes(override);
  const mode = ["warn", "block"].includes(override)
    ? override
    : profile.mode === "block"
      ? "block"
      : "warn";
  const positive = (value) => Number.isSafeInteger(value) && value > 0;
  const autoCompactWindow = positive(profile.autoCompactWindow)
    ? profile.autoCompactWindow
    : HAIKU_PROMPT_CEILING;
  const compactAt = Math.min(
    positive(profile.compactAt) ? profile.compactAt : HAIKU_COMPACT_AT,
    autoCompactWindow,
  );
  const anthropicVersion = /^\d{4}-\d{2}-\d{2}$/u.test(profile.anthropicVersion)
    ? profile.anthropicVersion
    : ANTHROPIC_VERSION;
  return {
    enabled,
    mode,
    compactAt,
    autoCompactWindow,
    anthropicVersion,
    models: Array.isArray(profile.models) ? profile.models.filter(isHaiku) : [],
  };
}
