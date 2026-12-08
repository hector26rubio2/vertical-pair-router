import assert from "node:assert/strict";
import test from "node:test";
import { selectGraphWorkflow, graphRecipeSignature } from "./graph-workflow.js";
import type { WorkflowRoutingRequest, WorkflowCase } from "@vpr/runtime";

test("a reader needs cheaper comparable full-workflow receipts or an explicit choice", () => {
  const reader = {
    id: "h",
    model: "haiku",
    provider: "claude",
    effort: "low",
    tier: "light",
    roles: ["inventory"],
  } as const;
  const policy = {
    maxWorkers: 1,
    allowLightCoding: true,
    orchestratorId: "s",
    models: [
      {
        id: "s",
        model: "sonnet",
        provider: "claude",
        tier: "standard",
        roles: ["coding", "orchestrator", "review"],
      },
      {
        id: "o",
        model: "opus",
        provider: "claude",
        tier: "high",
        roles: ["coding", "review"],
      },
      reader,
    ],
  } as const;
  const request: WorkflowRoutingRequest = {
    kind: "bugfix",
    taskSignature: "key",
    complexity: "simple",
    risk: "low",
    needsPlanning: false,
    hasAcceptanceChecks: true,
    executorModelIds: "eligible",
    allowedProviders: ["claude"],
    verifiedModelIds: ["s", "o", "h"],
    history: [],
    now: "2026-12-07",
  };
  const run = (history: WorkflowCase[], explicit?: string) =>
    selectGraphWorkflow(
      policy,
      { ...request, history },
      "foo",
      [reader],
      explicit,
    );
  const initial = run([]);
  assert.equal(initial.reader, undefined);
  assert.equal(run([], "h").reader?.id, "h");
  assert.throws(() => run([], "unverified"));
  const rows: WorkflowCase[] = [];
  for (const recipe of initial.graphRecipes)
    for (const candidate of initial.decision.candidates)
      for (let i = 0; i < 3; i++) {
        rows.push({
          caseId: String(rows.length),
          taskKind: request.kind,
          complexity: request.complexity,
          risk: request.risk,
          taskSignature: recipe.taskSignature,
          plannerId: candidate.plannerId,
          executorId: candidate.executorId,
          reviewerId: candidate.reviewerId,
          technicalPlannerId: candidate.technicalPlannerId,
          accepted: true,
          modelConfirmed: true,
          completeAccounting: true,
          pricesExpireAt: "2027-01-01",
          usdMax: recipe.graphReaderId ? 1 : 2,
        });
      }
  assert.equal(run(rows).reader?.id, "h");
  assert.equal(
    run(rows.map((row) => ({ ...row, usdMax: 2 }))).reader,
    undefined,
  );
  assert.equal(
    run(
      rows.filter(
        (row) =>
          row.taskSignature === graphRecipeSignature("key", "foo", reader),
      ),
    ).reader,
    undefined,
  );
});
