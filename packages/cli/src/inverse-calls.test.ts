import test from "node:test";
import assert from "node:assert/strict";
import { inverseCalls } from "./inverse-calls.js";

test("inverse calls follow shortest incoming call paths, even across cycles", () => {
  const nodes = [..."ABCDEFG"].map((id) => ({ id, label: id }));
  const edges = ["AB", "CB", "DC", "ED", "CD", "FE", "GF", "GB"].map(
    ([source, target]) => ({
      source: source!,
      target: target!,
      relation: "calls",
    }),
  );
  edges.push({ source: "F", target: "B", relation: "imports" });
  const query = inverseCalls({ nodes, edges }, "B", 8);
  assert.deepEqual(
    query.callers?.map((row) => [row.id, row.distance]),
    [
      ["A", 1],
      ["C", 1],
      ["G", 1],
      ["D", 2],
      ["E", 3],
      ["F", 4],
    ],
  );
  assert.equal(inverseCalls({ nodes, edges }, "unknown", 2).state, "not-found");
  assert.equal(
    inverseCalls(
      { nodes: nodes.map((n) => ({ ...n, label: "duplicate" })), edges },
      "duplicate",
      2,
    ).state,
    "ambiguous",
  );
});
