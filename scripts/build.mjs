// Builds the package: every guide in guides/order.json, read from its folder
// (guide.json and the files its steps create), checked, and written to
// dist/guides.json and dist/index.js with the types from src/index.d.ts.
// The check settings stay here: they are the guide check's, not the guide's.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const JOBS = ["sign-in", "api"];
/** Where a sign-in guide's screen is: Pontive's hosted page, or PontKit's widgets on the app's own page. */
const SIGN_IN = ["hosted", "embedded"];
const GROUPS = ["front-end", "full-stack", "server-rendered", "mobile", "api"];
const LANGUAGES = ["typescript", "javascript", "python", "go", "swift", "kotlin", "dart"];
const VARIABLES = [
  "PONTIVE_ISSUER",
  "PONTIVE_CLIENT_ID",
  "PONTIVE_CLIENT_SECRET",
  "PONTIVE_SESSION_SECRET",
  "PONTIVE_API_IDENTIFIER",
  "API_URL",
  "NUXT_API_URL",
  "PONTIVE_REDIRECT_URI",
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
  if (manifest.job === "sign-in") {
    if (!SIGN_IN.includes(manifest.signIn)) fail(`signIn ${manifest.signIn}: hosted or embedded`);
    // A native app's own screens are not offered (headless is deferred): it signs in on the hosted page.
    if (manifest.app?.type === "native" && manifest.signIn !== "hosted") fail("a native guide signs in on the hosted page");
    if (manifest.framework !== undefined && !/^[a-z][a-z0-9-]*$/.test(manifest.framework)) fail(`framework ${manifest.framework}`);
  } else if (manifest.signIn !== undefined || manifest.framework !== undefined) {
    fail("only a sign-in guide has signIn and framework");
  }
  const variables = [...manifest.env.variables, ...(manifest.callsApi?.variables ?? [])];
  for (const name of variables) if (!VARIABLES.includes(name)) fail(`unknown variable ${name}`);
  if (manifest.app?.type === "spa" || manifest.app?.type === "native") {
    for (const name of SERVER_ONLY) if (variables.includes(name)) fail(`${name} in a front-end guide`);
  }
  if (manifest.app?.type === "native") checkNative(manifest, fail);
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
  // A sign-in guide's framework is its own id unless it is another way to sign in to one listed before it.
  if (manifest.job === "sign-in") published.framework = manifest.framework ?? id;
  const guide = { ...published, steps: readSteps(manifest.steps, "files") };
  if (manifest.callsApi) guide.callsApi = { ...manifest.callsApi, steps: readSteps(manifest.callsApi.steps, "calls-api") };
  return { guide, check };
}

/**
 * A native guide (pontive-spec 64 D8, D9, D11): a public client whose redirect
 * is its bundle ID or package name and a callback host, done in an IDE, its
 * settings in a plist (iOS) or string resources (Android). Its steps create or
 * replace files, since nothing checks an IDE's template.
 */
const NATIVE_FORMATS = { ios: "plist", android: "android-resources", flutter: "dart-define" };
const BUNDLE_ID = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/;
const PACKAGE_NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

function checkNative(manifest, fail) {
  const { app, env, ide, steps } = manifest;
  if (manifest.group !== "mobile") fail("a native guide is in the mobile group");
  if (!NATIVE_FORMATS[app.platform]) fail(`platform ${app.platform}`);
  if (!/^[a-z][a-z0-9-]*$/.test(app.callbackHost ?? "")) fail(`callbackHost ${app.callbackHost}`);
  if (env.format !== NATIVE_FORMATS[app.platform]) fail(`a native ${app.platform} guide's settings are ${NATIVE_FORMATS[app.platform]}`);
  if (app.platform === "android") {
    // Its files are written in an example package, which withPackageName replaces.
    if (!PACKAGE_NAME.test(app.packageName ?? "")) fail(`packageName ${app.packageName}`);
    const folder = `/java/${app.packageName.replaceAll(".", "/")}/`;
    for (const step of steps) {
      if (step.path.endsWith(".kt") && !step.path.includes(folder)) fail(`${step.path} is not in ${app.packageName}'s folder`);
    }
  } else if (app.packageName) {
    fail("only an Android guide has a packageName");
  }
  if (!env.variables.includes("PONTIVE_REDIRECT_URI")) fail("a native guide's plist holds its redirect URI");
  if (app.platform === "flutter") return checkFlutter(manifest, fail);
  if (app.bundleId) fail("only a Flutter guide has a bundleId");
  for (const part of ["create", "install", "run"]) {
    if (!Array.isArray(ide?.[part]) || ide[part].length === 0) fail(`ide.${part} says nothing`);
  }
  if (manifest.scaffold.commands.length || manifest.install.length || manifest.run.commands.length) {
    fail("a guide done in an IDE has no commands");
  }
  for (const step of steps) if (step.action === "edit") fail(`${step.path}: an edit, which nothing checks`);
}

/**
 * A Flutter guide (D13): done in a terminal on the project `flutter create`
 * makes for its example bundle ID, so its edits are checked against that
 * scaffold, and the Android redirect scheme it sets is the bundle ID lowercased.
 */
function checkFlutter(manifest, fail) {
  const { app, steps } = manifest;
  if (!BUNDLE_ID.test(app.bundleId ?? "")) fail(`bundleId ${app.bundleId}`);
  if (manifest.ide) fail("a Flutter guide is done in a terminal");
  if (!manifest.scaffold.commands.some((c) => c.startsWith("flutter create "))) fail("no flutter create");
  if (!manifest.install.includes("flutter pub add pontive_flutter")) fail("no flutter pub add pontive_flutter");
  if (!manifest.run.commands.some((c) => c.includes(`--dart-define-from-file=${manifest.env.file}`))) {
    fail(`flutter run does not read ${manifest.env.file}`);
  }
  const scheme = `manifestPlaceholders["pontiveRedirectScheme"] = "${app.bundleId.toLowerCase()}"`;
  if (!steps.some((s) => s.edits?.some((e) => e.replace.includes(scheme)))) fail(`no step sets ${scheme}`);
}

export function loadGuides() {
  const order = JSON.parse(readFileSync(join(root, "guides", "order.json"), "utf8"));
  const loaded = order.map((id) => ({ id, ...loadGuide(id) }));
  checkWays(loaded.map(({ guide }) => guide));
  return loaded;
}

/**
 * A framework's ways to sign in (pontive-spec 61 §7.3): its own guide, whose id
 * is the framework's, and at most one more, signing in the other way, listed
 * after it. Both are for the same app, so one app created for the framework
 * works with either guide: the same type, port and paths.
 */
function checkWays(guides) {
  const seen = new Map();
  for (const guide of guides) {
    if (guide.job !== "sign-in") continue;
    const fail = (message) => {
      throw new Error(`guides/${guide.id}: ${message}`);
    };
    const first = seen.get(guide.framework);
    if (!first) {
      if (guide.framework !== guide.id) fail(`framework ${guide.framework} is not a sign-in guide listed before it`);
      seen.set(guide.framework, guide);
      continue;
    }
    if (first.signIn === guide.signIn) fail(`${guide.framework} already has a ${guide.signIn} guide, ${first.id}`);
    if (guide.id !== `${guide.framework}-${guide.signIn}`) fail(`its id is ${guide.framework}-${guide.signIn}`);
    for (const key of ["name", "group", "language"]) {
      if (guide[key] !== first[key]) fail(`${key} ${JSON.stringify(guide[key])}, not ${first.id}'s ${JSON.stringify(first[key])}`);
    }
    if (JSON.stringify(guide.app) !== JSON.stringify(first.app)) fail(`its app is not ${first.id}'s: one app serves both ways`);
    if (Boolean(guide.callsApi) !== Boolean(first.callsApi)) fail(`callsApi where ${first.id} ${first.callsApi ? "has one" : "has none"}`);
  }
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
      "}\n\n" +
      "export function signInWays(framework) {\n" +
      "  return guides.filter((g) => g.job === \"sign-in\" && g.framework === framework).map((g) => g.signIn);\n" +
      "}\n\n" +
      "export function signInGuide(framework, signIn, options = {}) {\n" +
      "  const found = guides.find((g) => g.job === \"sign-in\" && g.framework === framework && (signIn ? g.signIn === signIn : g.id === framework));\n" +
      "  return found && options.callsApi ? withCallsApi(found) : found;\n" +
      "}\n",
  );
  copyFileSync(join(root, "src", "index.d.ts"), join(root, "dist", "index.d.ts"));
  console.log(`built ${guides.length} guides: ${guides.map((g) => g.id).join(", ")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
