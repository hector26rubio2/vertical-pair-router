import { register as registerGuard } from "./guard-module.js";

async function bridge(run, root, action, input) {
  const result = await run(
    ["node", root + "/hooks/scripts/usage-bridge.mjs", action],
    { stdin: JSON.stringify(input), timeoutMs: 5000 },
  );
  if (result.exitCode !== 0) throw Error("Local usage collector unavailable");
  return JSON.parse(result.stdout);
}
const BATCH_SIZE = 8;
async function flushUsage(host) {
  const keys = (await host.keys()).filter((key) => key.startsWith("usage:"));
  for (let offset = 0; offset < keys.length; offset += BATCH_SIZE) {
    const batch = keys.slice(offset, offset + BATCH_SIZE);
    const rows = (await Promise.all(batch.map((key) => host.get(key)))).filter(
      Boolean,
    );
    if (rows.length) await host.record(rows);
    // A failed or interrupted batch remains durable. Ledger IDs deduplicate replay.
    for (const key of batch) await host.remove(key);
  }
}

async function runWorkflow(run, spawn, root, cwd, sessionId, argument) {
  const preview = /^--preview(?:\s|$)/u.test(argument);
  let file = preview ? argument.replace(/^--preview\s*/u, "") : argument;
  if (
    file.length >= 2 &&
    ['"', "'"].includes(file[0]) &&
    file.at(-1) === file[0]
  )
    file = file.slice(1, -1);
  if (!file || file.includes("\0")) throw Error("A task file is required");
  const candidates = [
    root + "/bin/vpr.mjs",
    root + "/../bin/vpr.mjs",
    root + "/packages/cli/dist/bin.js",
  ];
  const probe = await run(
    [
      "node",
      "--input-type=module",
      "-e",
      'import {access} from "node:fs/promises"; for(const file of process.argv.slice(1))try{await access(file);console.log(file);process.exit(0);}catch{} process.exit(2);',
      ...candidates,
    ],
    { timeoutMs: 5000 },
  );
  if (probe.exitCode !== 0)
    throw Error("VPR executable missing from plugin installation");
  // Native process.run is capped at ten minutes. The owned stream keeps
  // cancellation attached to the command while the CLI enforces its own deadline.
  const stream = spawn({
    argv: [
      "node",
      probe.stdout.trim(),
      "agent",
      "run",
      "--project",
      cwd,
      "--input",
      file,
      ...(preview ? ["--preview"] : []),
    ],
    env: { VPR_PARENT_SESSION: sessionId },
  });
  let stdout = "",
    finished = false;
  try {
    for (;;) {
      const part = await stream.next();
      if (part.done) {
        finished = true;
        return { stdout, exitCode: part.value.code ?? 1 };
      }
      if (part.value.stream === "stdout") {
        stdout += part.value.text;
        if (stdout.length > 1048576)
          throw Error("Workflow output exceeded the bounded receipt size");
      }
    }
  } finally {
    if (!finished) await stream.return();
  }
}
export function register(on) {
  let account = null;
  let pending = 0;
  registerGuard(on, {
    async start(host) {
      // An account belongs to the current session even when recovery fails.
      account = null;
      if ((await host.disabled()) !== "1") {
        try {
          account = (await bridge(host.run, host.root, "identify", {})).accountKey ?? null;
        } catch {}
        try {
          await flushUsage({
            ...host,
            record: (rows) => bridge(host.run, host.root, "record-batch", rows),
          });
        } catch {
          host.log("VPR: mediciones pendientes para el próximo intento.");
        }
      }
      await host.command({
        name: "vpr-use",
        description:
          "Consumo por sesión, cuenta, proveedor y modelo; sin inferencia",
        argumentHint: "[all|account]",
        immediate: true,
      });
      await host.command({
        name: "vpr-run",
        description:
          "Ejecuta una tarea JSON con proveedores autorizados y registra su consumo",
        argumentHint: "[--preview] <tarea.json>",
        immediate: true,
      });
    },
    async record(host, event, result, started) {
      if (result?.usage && (await host.disabled()) !== "1") {
        try {
          const measurement = result.usage;
          const sessionId = await host.id();
          const agent = event.agentId ?? "main";
          const id = event.turnId + ":" + event.index + ":" + agent;
          const usage = {
            input_tokens: measurement.input_tokens,
            output_tokens: measurement.output_tokens,
            cache_read_input_tokens: measurement.cache_read_input_tokens,
            cache_creation_input_tokens:
              measurement.cache_creation_input_tokens,
          };
          await host.set("usage:" + sessionId + ":" + id, {
            provider: "claude",
            sessionId,
            accountKey: account,
            id,
            model: measurement.model,
            agent,
            role: event.agentId ? "subagent" : "main",
            wallMs: Math.max(0, Date.now() - started),
            usage,
          });
          if (++pending >= BATCH_SIZE) {
            pending = 0;
            await flushUsage({
              ...host,
              record: (rows) =>
                bridge(host.run, host.root, "record-batch", rows),
            });
          }
        } catch {
          host.log("VPR: no se pudo guardar la medición local.");
        }
      }
    },
  });
  on("session.end", async ($, event, next) => {
    if ((await $.env.get("VPR_CAPTURE_DISABLED")) !== "1")
      try {
        await flushUsage({
          keys: () => $.store.keys(),
          get: (key) => $.store.get(key),
          remove: (key) => $.store.delete(key),
          record: (rows) =>
            bridge(
              (argv, opts) => $.process.run(argv, opts),
              $.plugin.root,
              "record-batch",
              rows,
            ),
        });
      } catch {
        $.ui.log("VPR: lote pendiente para la próxima sesión.");
      }
    return next(event);
  });
  on("session.measure", async ($, event, next) => {
    if (account && (await $.env.get("VPR_CAPTURE_DISABLED")) !== "1")
      try {
        await bridge(
          (argv, options) => $.process.run(argv, options),
          $.plugin.root,
          "observe",
          {
            provider: "claude",
            accountKey: account,
            context: event.context,
            windows: event.rateLimits,
          },
        );
      } catch {}
    return next(event);
  });
  on("command.run", { command: "vpr-use" }, async ($, event) => {
    const live = await $.session.usage();
    const parts = event.args.trim().split(/\s+/u),
      scope = parts.includes("all")
        ? "machine"
        : parts.includes("account")
          ? "account"
          : "session";
    let report = { text: "VPR: captura local desactivada." };
    if ((await $.env.get("VPR_CAPTURE_DISABLED")) !== "1")
      try {
        await flushUsage({
          keys: () => $.store.keys(),
          get: (key) => $.store.get(key),
          remove: (key) => $.store.delete(key),
          record: (rows) =>
            bridge(
              (argv, opts) => $.process.run(argv, opts),
              $.plugin.root,
              "record-batch",
              rows,
            ),
        });
        report = await bridge(
          (argv, options) => $.process.run(argv, options),
          $.plugin.root,
          "report",
          {
            scope,
            sessionId: await $.session.id(),
            account,
            detail: parts.includes("detail"),
          },
        );
      } catch {
        report = {
          text: "VPR: registro local no disponible; consumo desconocido.",
        };
      }
    const limits =
      live.rateLimits
        .map(
          (w) =>
            w.kind +
            ": " +
            Math.max(0, 100 - w.percentUsed) +
            "% restante" +
            (w.resetsAt ? " · reinicia " + w.resetsAt : ""),
        )
        .join("\n") || "Cuota de cuenta: no disponible";
    const text =
      report.text +
      "\nModelo actual: " +
      (await $.session.model()) +
      "\nContexto actual: " +
      (live.context.tokens ?? "N/D") +
      " / " +
      live.context.window +
      " tokens\n" +
      limits +
      "\nCosto estimado del host Claude: " +
      (live.cost?.usd ?? "N/D") +
      " USD. No se suma otra vez al desglose.";
    // ui.log is display-only in the native contract. Command text would enter
    // later model prompts even with an empty context array.
    for (let at = 0; at < text.length; at += 1800)
      $.ui.log(text.slice(at, at + 1800));
    return { context: [], exitCode: 0 };
  });
  on("command.run", { command: "vpr-run" }, async ($, event) => {
    if (!event.args.trim()) {
      $.ui.log("Uso: /vpr-run ruta/tarea.json");
      return { context: [], exitCode: 2 };
    }
    const result = await runWorkflow(
      (argv, options) => $.process.run(argv, options),
      (request) => $.process.spawn(request),
      $.plugin.root,
      await $.session.cwd(),
      await $.session.id(),
      event.args.trim(),
    );
    try {
      const receipt = JSON.parse(result.stdout);
      $.ui.log(
        "VPR: " +
          (receipt.state ?? receipt.decision?.status ?? "desconocido") +
          " · " +
          (receipt.receipt ?? "sin ejecución") +
          "\nUsa /vpr-use para el desglose de consumo.",
      );
      if (typeof receipt.reviewSummary === "string")
        for (let at = 0; at < receipt.reviewSummary.length; at += 1800)
          $.ui.log(receipt.reviewSummary.slice(at, at + 1800));
    } catch {
      $.ui.log(
        "VPR no completó la ejecución. Comprueba el perfil, el archivo de tarea y los permisos del host.",
      );
    }
    return { context: [], exitCode: result.exitCode ?? 1 };
  });
}
