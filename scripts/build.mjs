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
const VARIABLES = [
  "PONTIVE_ISSUER",
  "PONTIVE_CLIENT_ID",
  "PONTIVE_CLIENT_SECRET",
  "PONTIVE_SESSION_SECRET",
  "PONTIVE_API_IDENTIFIER",
  "API_URL",
  "NUXT_API_URL",
];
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
  const variables = [...manifest.env.variables, ...(manifest.callsApi?.variables ?? [])];
  for (const name of variables) if (!VARIABLES.includes(name)) fail(`unknown variable ${name}`);
  if (manifest.app?.type === "spa") {
    for (const name of SERVER_ONLY) if (variables.includes(name)) fail(`${name} in a front-end guide`);
  }
  if (!manifest.check) fail("no check settings");
  if (manifest.callsApi) {
    if (manifest.job !== "sign-in") fail("only a sign-in guide calls an API");
    if (!manifest.check.callsApi) fail("callsApi with no check settings for it");
    // A server's page that calls the API, or the SPA's path its dev server passes on to it.
    const want = manifest.app?.type === "spa" ? "proxy" : "page";
    if (!String(manifest.check.callsApi[want] ?? "").startsWith("/")) fail(`check.callsApi.${want} is not a path`);
  }

  // A step's file is in files/, or calls-api/ for callsApi's steps.
  const readSteps = (steps, folder) =>
    steps.map((step) => {
      if (step.action === "edit") {
        if (!Array.isArray(step.edits) || step.edits.length === 0) fail(`${step.path}: an edit with no edits`);
        return step;
      }
      if (step.action !== "create" && step.action !== "replace") fail(`${step.path}: action ${step.action}`);
      const file = join(dir, folder, step.path);
      if (!existsSync(file)) fail(`${step.path}: no ${folder}/${step.path}`);
      return { ...step, content: readFileSync(file, "utf8") };
    });

  const { check, ...published } = manifest;
  const guide = { ...published, steps: readSteps(manifest.steps, "files") };
  if (manifest.callsApi) guide.callsApi = { ...manifest.callsApi, steps: readSteps(manifest.callsApi.steps, "calls-api") };
  return { guide, check };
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
      "export function guide(id, options = {}) {\n" +
      "  const found = guides.find((g) => g.id === id);\n" +
      "  return found && options.callsApi ? withCallsApi(found) : found;\n" +
      "}\n",
  );
  copyFileSync(join(root, "src", "index.d.ts"), join(root, "dist", "index.d.ts"));
  console.log(`built ${guides.length} guides: ${guides.map((g) => g.id).join(", ")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
