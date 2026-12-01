import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { register as full } from "../hooks/usage.js";
import { register as minimal } from "../hooks/guard-module.js";

test("generated worker guard matches the canonical source and entry point", async () => {
  const root = new URL("../hooks/", import.meta.url);
  const generated = new URL("lib/context-guard-plugin/hooks/", root);
  const files = await readdir(generated);
  assert.deepEqual(
    JSON.parse(await readFile(new URL("hooks.json", generated))),
    { modules: ["./guard-module.js"] },
  );
  for (const file of files.filter((name) => name.endsWith(".js"))) {
    assert.deepEqual(
      await readFile(new URL(file, generated)),
      await readFile(new URL(file, root)),
      file,
    );
  }
});
test("full and worker plugins register each guard hook once", () => {
  for (const register of [full, minimal]) {
    const names = [];
    register((name) => {
      names.push(name);
      return { catch() {} };
    });
    for (const hook of [
      "http.fetch",
      "settings.read",
      "session.start",
      "turn.step",
    ])
      assert.equal(names.filter((n) => n === hook).length, 1);
    assert.equal(names.includes("command.run"), register === full);
  }
});
