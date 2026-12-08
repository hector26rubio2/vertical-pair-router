import { createHash } from "node:crypto";
import { requestedModelEffort, routeWorkflow, type WorkflowRoutingRequest } from "@vpr/runtime";

type Policy = Parameters<typeof routeWorkflow>[0];

type AgentModel = Policy["models"][number];

/** Isolate accounting for the graph query and reader, including its provider and effort. */
export function graphRecipeSignature(
  base: string,
  symbol?: string,
  reader?: AgentModel,
  graphEnabled = false,
) {
  if (!graphEnabled && !symbol && !reader) return base;
  const key = [
    base,
    symbol ?? null,
    reader ? [reader.provider, reader.model, requestedModelEffort(reader) ?? null] : null,
  ];
  return (
    "graph-v1-" + createHash("sha256").update(JSON.stringify(key)).digest("hex")
  );
}

export function selectGraphWorkflow(
  policy: Policy,
  request: WorkflowRoutingRequest,
  symbol: string | undefined,
  readers: readonly AgentModel[],
  explicitId?: string,
  graphEnabled = false,
) {
  const candidates = [undefined, ...readers].map((reader) => {
    const taskSignature = graphRecipeSignature(
      request.taskSignature,
      symbol,
      reader,
      graphEnabled,
    );
    const decision = routeWorkflow(policy, { ...request, taskSignature });
    return { reader, taskSignature, decision };
  });
  const direct = candidates[0]!;
  let selected = direct;
  if (explicitId !== undefined) {
    const explicit = candidates.find(
      (candidate) => candidate.reader?.id === explicitId,
    );
    if (!explicit)
      throw Error(
        "Graph reader requires Graphify and an eligible light inventory model",
      );
    selected = explicit;
  } else if (direct.decision.estimatedReferenceUsdPerAccepted !== null) {
    for (const candidate of candidates.slice(1)) {
      const cost = candidate.decision.estimatedReferenceUsdPerAccepted;
      if (
        cost !== null &&
        cost < selected.decision.estimatedReferenceUsdPerAccepted!
      )
        selected = candidate;
    }
  }
  return {
    reader: selected.reader,
    decision: {
      ...selected.decision,
      graphReaderId: selected.reader?.id ?? null,
      taskSignature: selected.taskSignature,
    },
    graphRecipes: candidates.map((c) => ({
      graphReaderId: c.reader?.id ?? null,
      taskSignature: c.taskSignature,
      status: c.decision.status,
      estimatedReferenceUsdPerAccepted:
        c.decision.estimatedReferenceUsdPerAccepted,
    })),
  };
}
