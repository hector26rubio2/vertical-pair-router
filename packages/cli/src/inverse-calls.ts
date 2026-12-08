import { readFile } from "node:fs/promises";
import { join } from "node:path";

interface GraphNode {
  id: string;
  label: string;
  source_file?: string;
  source_location?: string;
}
interface CallGraph {
  nodes: GraphNode[];
  edges: { source: string; target: string; relation: string }[];
}

/** Follow incoming direct call edges only. Distances are shortest paths in the index. */
export function inverseCalls(graph: CallGraph, symbol: string, depth: number) {
  if (!Number.isInteger(depth) || depth < 1 || depth > 8)
    throw Error("Depth must be 1..8");
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const exact = byId.get(symbol);
  const matches = exact
    ? [exact]
    : graph.nodes.filter((node) => node.label === symbol);
  if (matches.length !== 1)
    return {
      state: matches.length ? "ambiguous" : "not-found",
      matches: matches.slice(0, 20).map((node) => node.id),
    };
  const incoming = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.relation !== "calls" || !byId.has(edge.source)) continue;
    const callers = incoming.get(edge.target) ?? new Set<string>();
    callers.add(edge.source);
    incoming.set(edge.target, callers);
  }
  const target = matches[0]!.id;
  const visited = new Set([target]);
  let frontier = [target];
  const callers = [];
  for (let distance = 1; distance <= depth && frontier.length; distance++) {
    const next = [];
    for (const id of frontier)
      for (const caller of incoming.get(id) ?? []) {
        if (visited.has(caller)) continue;
        visited.add(caller);
        next.push(caller);
        const { id, label, source_file, source_location } = byId.get(caller)!;
        callers.push({ distance, id, label, source_file, source_location });
      }
    frontier = next;
  }
  return { state: "ready", target, callers };
}

export async function queryInverseCalls(
  root: string,
  symbol: string,
  depth: number,
) {
  const path = join(root, ".vpr", "graphify", "graphify-out", "graph.json");
  return inverseCalls(JSON.parse(await readFile(path, "utf8")), symbol, depth);
}
