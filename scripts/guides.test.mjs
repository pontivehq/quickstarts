// The package's own tests: every guide loads and keeps its rules, and the
// helpers consumers use do what the types say. The guides themselves are
// run by scripts/check.mjs.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyEdits, envFile } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";

const guidesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "guides");

test("every guide folder is listed once in order.json, and loads", () => {
  const folders = readdirSync(guidesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const loaded = loadGuides().map((g) => g.id);
  assert.deepEqual([...loaded].sort(), [...folders].sort());
  assert.equal(new Set(loaded).size, loaded.length);
});

test("a sign-in guide lands back on its home page after sign-out", () => {
  for (const { guide } of loadGuides()) {
    if (guide.job === "sign-in") assert.deepEqual(guide.app.postLogoutPaths, ["/"], guide.id);
  }
});

test("no guide prints a session's value into HTML unescaped", () => {
  for (const { guide } of loadGuides()) {
    for (const step of guide.steps) {
      const text = step.content ?? step.edits.map((e) => e.replace).join("\n");
      // Template literals and f-strings that build HTML go through an escape.
      for (const line of text.split("\n")) {
        if (/[`f]["'`]?.*<\w/.test(line) && /\$\{|\{[a-z_.]+\}/.test(line) && !/escape/i.test(line) && /session|user/.test(line)) {
          assert.fail(`${guide.id} ${step.path}: ${line.trim()}`);
        }
      }
    }
  }
});

test("a front-end guide's env holds nothing a browser must not have", () => {
  for (const { guide } of loadGuides()) {
    if (guide.app?.type !== "spa") continue;
    assert.deepEqual(
      guide.env.variables.filter((v) => v === "PONTIVE_CLIENT_SECRET" || v === "PONTIVE_SESSION_SECRET"),
      [],
      guide.id,
    );
  }
});

test("applyEdits replaces each find once, in order", () => {
  assert.equal(applyEdits("a b c", [{ find: "b", replace: "B" }, { find: "c", replace: "C" }]), "a B C");
});

test("applyEdits refuses a find that is missing or repeated", () => {
  assert.throws(() => applyEdits("a b", [{ find: "x", replace: "y" }], "f.ts"), /f\.ts: not found/);
  assert.throws(() => applyEdits("a a", [{ find: "a", replace: "b" }]), /more than once/);
});

test("envFile writes the guide's variables in order, empty when unknown", () => {
  const guide = { env: { variables: ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID"] } };
  assert.equal(envFile(guide, { PONTIVE_CLIENT_ID: "app_1" }), "PONTIVE_ISSUER=\nPONTIVE_CLIENT_ID=app_1\n");
});
