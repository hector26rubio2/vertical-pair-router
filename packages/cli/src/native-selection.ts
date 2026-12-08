import { filterNativeModels, inspectProvider } from "@vpr/runtime";

export async function inspectNativeSelection(
  models: Parameters<typeof filterNativeModels>[0],
  requested: readonly string[],
  allowed: readonly string[],
  root: string,
  inspect: typeof inspectProvider = inspectProvider,
) {
  const permitted = [...new Set(requested)].filter(
    (provider): provider is "claude" | "codex" | "copilot" =>
      allowed.includes(provider) && ["claude", "codex", "copilot"].includes(provider),
  );
  const statuses = await Promise.all(permitted.map(provider => inspect(provider, models, root)));
  const selectionFilters = filterNativeModels(models, permitted, statuses);
  const eligible = new Set(selectionFilters.filter(item => item.eligible).map(item => item.modelId));
  const verified = models.filter(model => eligible.has(model.id));
  return { permitted, statuses, selectionFilters, verified };
}
