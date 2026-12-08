import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  retrieveCapabilities,
  type CapabilityCard,
  type EmpiricalCapability,
} from "@vpr/knowledge";
import { inspectProvider, type NativeProviderStatus } from "@vpr/runtime";
import { readEffectiveProfile } from "./project-workspace.js";
import type { CliIo } from "./cli.js";
import { flagValue, moduleDirectory, readFirstJson } from "./models-shared.js";

export const modelQueryUsage =
  "Usage: vpr models query --query <task> [--project <path>] [--live-status]\n";
async function readBenchmarkEvidence(directory: string, cards: readonly CapabilityCard[]) {
  const observations: EmpiricalCapability[] = [];
  try {
    for (const file of await readdir(directory)) {
      if (!/^model-cases-\d+\.json$/u.test(file)) continue;
      const content = await readFile(join(directory, file), "utf8");
      if (Buffer.byteLength(content) > 1_048_576)
        throw new Error("Benchmark report exceeds 1 MiB");
      const report = JSON.parse(content) as {
        scenario?: string;
        rows?: Record<string, unknown>[];
      };
      if (!Array.isArray(report.rows)) continue;
      for (const [index, row] of report.rows.entries()) {
        if (
          row.modelVerification !== "confirmed" ||
          row.source !== "provider_reported" ||
          typeof row.requestedModel !== "string" ||
          typeof row.complexity !== "string" ||
          typeof row.checksPassed !== "boolean" ||
          typeof row.totalTokens !== "number"
        )
          continue;
        // Earlier reports from the Claude-only benchmark omitted the provider.
        const provider = row.provider ?? (report.scenario === "Isolated pure-function capability tests; not full VPR workflow savings" ? "claude" : undefined);
        const card = cards.find(item => item.provider === provider && item.model === row.requestedModel);
        if (!card) continue;
        observations.push({
          evidenceId: `${file}:${index}`,
          cardId: card.id,
          taskTags: [row.complexity, "coding", String(row.taskId)],
          modelConfirmed: true,
          qualityPassed: row.checksPassed,
          totalTokens: row.totalTokens,
          ...(typeof row.requestedEffort === "string"
            ? { requestedEffort: row.requestedEffort }
            : {}),
        });
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return observations;
}

export async function runModelQuery(
  args: readonly string[],
  io: CliIo,
): Promise<number> {
  const query = flagValue(args, "--query");
  if (!query) {
    io.stderr(modelQueryUsage);
    return 2;
  }
  const local = moduleDirectory();
  const catalog = await readFirstJson<{
    checkedAt: string;
    cards: CapabilityCard[];
  }>([
    resolve(local, "../data/model-capabilities.json"),
    resolve(local, "../../../docs/research/model-capability-catalog.json"),
  ]);
  if (!catalog || !Array.isArray(catalog.cards))
    throw new Error("Model capability catalog unavailable");
  const root = resolve(flagValue(args, "--project") ?? process.cwd());
  const now = Date.now();
  const observations = await readBenchmarkEvidence(join(root, ".vpr", "benchmarks"), catalog.cards);
  const statuses: NativeProviderStatus[] = [];
  if (args.includes("--live-status")) {
    const profile = await readEffectiveProfile(root);
    for (const provider of ["claude", "codex", "copilot"] as const) {
      if (profile.policy.allowedProviders?.includes(provider)) {
        statuses.push(await inspectProvider(provider, profile.orchestration?.models ?? [], root));
      }
    }
  }
  const results = retrieveCapabilities({
    queryTags: [query],
    allowedProviders: ["claude", "codex", "copilot"],
    verifiedCardIds: [],
    cards: catalog.cards,
    observations,
    now: new Date(now).toISOString(),
  }).map(result => {
    const status = statuses.find(s => s.provider === result.card.provider);
    const accountVerified = Boolean(status?.status === "ready" && status.accountKey &&
      status.models.some(model => model.model === result.card.model && model.access === "listed"));
    return {...result, accountVerified, availability: accountVerified && status
      ? {provider: status.provider, accountKey: status.accountKey, observedAt: status.observedAt, source: "native-catalog"}
      : null};
  });
  io.stdout(
    JSON.stringify({
      decisionInferenceTokens: 0,
      catalogCheckedAt: catalog.checkedAt,
      availabilitySource: args.includes("--live-status") ? "native-metadata" : "not-probed",
      results,
    }) + "\n",
  );
  return 0;
}
