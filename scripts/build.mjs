// Builds the package: every guide in guides/order.json, read from its folder
// (guide.json and the files its steps create), checked, and written to
// dist/guides.json and dist/index.js with the types from src/index.d.ts.
// The check settings stay here: they are the guide check's, not the guide's.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const JOBS = ["sign-in", "api"];
const GROUPS = ["front-end", "full-stack", "server-rendered", "api"];
const LANGUAGES = ["typescript", "javascript", "python", "go"];
const VARIABLES = ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_CLIENT_SECRET", "PONTIVE_SESSION_SECRET", "PONTIVE_API_IDENTIFIER"];
/** What only a server may hold: never in a front-end guide. */
const SERVER_ONLY = ["PONTIVE_CLIENT_SECRET", "PONTIVE_SESSION_SECRET"];

/** Reads and checks one guide. Returns the guide as published, and its check settings. */
export function loadGuide(id) {
  const dir = join(root, "guides", id);
  const manifest = JSON.parse(readFileSync(join(dir, "guide.json"), "utf8"));
  const fail = (message) => {
    throw new Error(`guides/${id}: ${message}`);
  };

  if (manifest.id !== id) fail(`id is ${JSON.stringify(manifest.id)}, not the folder's name`);
  if (!JOBS.includes(manifest.job)) fail(`job ${manifest.job}`);
  if (!GROUPS.includes(manifest.group)) fail(`group ${manifest.group}`);
  if (!LANGUAGES.includes(manifest.language)) fail(`language ${manifest.language}`);
  if (manifest.job === "sign-in" && !manifest.app) fail("a sign-in guide names its app");
  if (manifest.job === "api" && !manifest.api) fail("an API guide names its api");
  for (const name of manifest.env.variables) if (!VARIABLES.includes(name)) fail(`unknown variable ${name}`);
  if (manifest.app?.type === "spa") {
    for (const name of SERVER_ONLY) if (manifest.env.variables.includes(name)) fail(`${name} in a front-end guide`);
  }
  if (!manifest.check) fail("no check settings");

  const steps = manifest.steps.map((step) => {
    if (step.action === "edit") {
      if (!Array.isArray(step.edits) || step.edits.length === 0) fail(`${step.path}: an edit with no edits`);
      return step;
    }
    if (step.action !== "create" && step.action !== "replace") fail(`${step.path}: action ${step.action}`);
    const file = join(dir, "files", step.path);
    if (!existsSync(file)) fail(`${step.path}: no files/${step.path}`);
    return { ...step, content: readFileSync(file, "utf8") };
  });

  const { check, ...published } = manifest;
  return { guide: { ...published, steps }, check };
}

export function loadGuides() {
  const order = JSON.parse(readFileSync(join(root, "guides", "order.json"), "utf8"));
  return order.map((id) => ({ id, ...loadGuide(id) }));
}

function build() {
  const guides = loadGuides().map(({ guide }) => guide);
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(join(root, "dist", "guides.json"), `${JSON.stringify(guides, null, 2)}\n`);
  const runtime = readFileSync(join(root, "src", "runtime.js"), "utf8");
  writeFileSync(
    join(root, "dist", "index.js"),
    `${runtime}\nexport const guides = Object.freeze(${JSON.stringify(guides, null, 2)});\n\n` +
      "export function guide(id) {\n  return guides.find((g) => g.id === id);\n}\n",
  );
  copyFileSync(join(root, "src", "index.d.ts"), join(root, "dist", "index.d.ts"));
  console.log(`built ${guides.length} guides: ${guides.map((g) => g.id).join(", ")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
