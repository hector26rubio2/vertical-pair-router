import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { retrieveCapabilities, type CapabilityCard } from "@vpr/knowledge";
import {
  routeWorkflow,
  inspectProvider,
  type WorkflowRoutingRequest,
  type WorkflowCase,
} from "@vpr/runtime";
import type { CliIo } from "./cli.js";
import { readEffectiveProfile } from "./project-workspace.js";
import { inspectNativeSelection } from "./native-selection.js";
import { loadWorkflowCases } from "./workflow-cases.js";
import { flagValue, moduleDirectory, readFirstJson } from "./models-shared.js";

type ProjectProfile = Awaited<ReturnType<typeof readEffectiveProfile>>;
type OrchestrationPolicy = NonNullable<ProjectProfile["orchestration"]>;

const inputDeclaredAvailability = "input-declared; not a live provider probe";

async function readWorkflowRequest(
  input: string,
): Promise<WorkflowRoutingRequest> {
  const content = await readFile(resolve(input), "utf8");
  if (Buffer.byteLength(content) > 1_048_576)
    throw new Error("Workflow request exceeds 1 MiB");
  const request = JSON.parse(content) as WorkflowRoutingRequest;
  if (
    !request ||
    ![
      "currentModelId",
      "preferredExecutorId",
      "plannerId",
      "advancedPlannerId",
    ].every(
      (key) => typeof request[key as keyof WorkflowRoutingRequest] === "string",
    ) ||
    !Array.isArray(request.allowedProviders) ||
    !request.allowedProviders.every((value) => typeof value === "string") ||
    !Array.isArray(request.verifiedModelIds) ||
    !request.verifiedModelIds.every((value) => typeof value === "string") ||
    !Array.isArray(request.history)
  )
    throw new TypeError("Invalid workflow request");
  if (
    request.executorModelIds !== undefined &&
    (!Array.isArray(request.executorModelIds) ||
      request.executorModelIds.length > 20 ||
      !request.executorModelIds.every((id) => typeof id === "string"))
  )
    throw new TypeError("Invalid executor alternatives");
  return request;
}

async function applyCapabilityQuery(
  request: WorkflowRoutingRequest,
  capabilityQuery: string,
  profile: ProjectProfile,
  policy: OrchestrationPolicy,
): Promise<{ request: WorkflowRoutingRequest; capabilityEvidence: unknown[] }> {
  const local = moduleDirectory();
  const cards = (
    await readFirstJson<{ cards: CapabilityCard[] }>([
      resolve(local, "../data/model-capabilities.json"),
      resolve(local, "../../../docs/research/model-capability-catalog.json"),
    ])
  )?.cards;
  if (!Array.isArray(cards))
    throw new TypeError("Capability catalog unavailable");
  const matches = retrieveCapabilities({
    queryTags: [capabilityQuery],
    allowedProviders: request.allowedProviders.filter((provider) =>
      profile.policy.allowedProviders?.includes(provider),
    ),
    verifiedCardIds: [],
    cards,
    observations: [],
    now: new Date().toISOString(),
    limit: 20,
  });
  const modelIds = matches.flatMap((match) =>
    policy.models
      .filter(
        (model) =>
          model.provider === match.card.provider &&
          model.model === match.card.model &&
          model.roles.includes(request.executionRole ?? "coding"),
      )
      .map((model) => model.id),
  );
  return {
    request: {
      ...request,
      executorModelIds: [
        ...new Set([...(request.executorModelIds ?? []), ...modelIds]),
      ].slice(0, 20),
    },
    capabilityEvidence: matches.map((match) => ({
      cardId: match.card.id,
      sources: match.card.sources,
      matchedTerms: match.matchedTerms,
      documentedCapabilityOnly: true,
    })),
  };
}

export async function runModelPlan(
  args: readonly string[],
  io: CliIo,
  inspect: typeof inspectProvider = inspectProvider,
): Promise<number> {
  const input = flagValue(args, "--input");
  if (!input) {
    io.stderr(
      "Usage: vpr models plan --input <workflow-request.json> [--project <path>]\n",
    );
    return 2;
  }
  const root = resolve(flagValue(args, "--project") ?? process.cwd());
  const profile = await readEffectiveProfile(root);
  if (!profile.orchestration)
    throw new Error(
      "Configure orchestration before requesting a workflow plan",
    );
  const policy = profile.orchestration;
  let request = await readWorkflowRequest(input);
  let availabilityVerification = inputDeclaredAvailability;
  let capabilityEvidence: unknown[] = [];
  const capabilityQuery = flagValue(args, "--capability-query");
  if (capabilityQuery) {
    const refined = await applyCapabilityQuery(
      request,
      capabilityQuery,
      profile,
      policy,
    );
    request = refined.request;
    capabilityEvidence = refined.capabilityEvidence;
  }
  if (args.includes("--live-status")) {
    const { permitted, verified, statuses } = await inspectNativeSelection(
      policy.models, request.allowedProviders, profile.policy.allowedProviders ?? [], root, inspect,
    );
    request = { ...request, allowedProviders: permitted, verifiedModelIds: verified.map(model => model.id),
      providerCapacity: statuses.map(status => ({
        provider: status.provider, state: status.quota, observedAt: status.observedAt, source: "provider_reported",
      })),
    };
    availabilityVerification = "Native subscription metadata; individual Claude entitlement and file-tool access require execution";
  }
  const resolveHistory = await loadWorkflowCases(root, policy);
  let caseLibraryRowsLoaded = 0;
  const result = routeWorkflow(policy, {
    ...request,
    history: (roles) => {
      const localHistory = resolveHistory(roles);
      caseLibraryRowsLoaded = localHistory.length;
      return [...(request.history as readonly WorkflowCase[]), ...localHistory];
    },
    allowedProviders: request.allowedProviders.filter((provider) =>
      profile.policy.allowedProviders?.includes(provider),
    ),
    now: new Date().toISOString(),
  });
  io.stdout(
    JSON.stringify({
      ...result,
      caseLibraryRowsLoaded,
      availabilityVerification,
      capabilityEvidence,
    }) + "\n",
  );
  return result.status === "blocked" ? 3 : 0;
}
