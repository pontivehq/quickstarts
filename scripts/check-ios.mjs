// The iOS guides' check (pontive-spec 64 D9), on macOS with Xcode and XcodeGen:
// the app a developer makes with Xcode's New Project → App, generated here
// with XcodeGen as that template sets it up, the guide's files and
// Pontive.plist written into it, Pontive's package added, then built for the
// iOS simulator twice (the template's own Swift settings, and Swift 6's
// strict concurrency) at iOS 15, the SDK's oldest. The app is then launched
// on a simulator and must still be running a few seconds later, so the plist
// is in the app and reads. Signing in through the system sheet is not run.
//
//   node scripts/check-ios.mjs            every iOS guide
//   node scripts/check-ios.mjs ios        one
//   node scripts/check-ios.mjs --list     their ids, as JSON
//
// QUICKSTARTS_SWIFT_SDK: a checkout of pontive-swift to build against, in
// place of the released package.
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { envFile, nativeRedirectUri } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const keep = args.includes("--keep");

const targets = loadGuides().filter((g) => g.guide.app?.type === "native" && g.guide.app.platform === "ios");
if (args.includes("--list")) {
  console.log(JSON.stringify(targets.map((t) => t.id)));
  process.exit(0);
}
const all = targets.filter((g) => only.length === 0 || only.includes(g.id));
if (all.length === 0) {
  console.error(`no iOS guide named ${only.join(", ")}`);
  process.exit(2);
}

const SDK_URL = "https://github.com/pontivehq/pontive-swift";
const DEPLOYMENT_TARGET = "15.0";

/** Swift settings to build with: Xcode 26's App template's, then Swift 6's strict concurrency. */
const MODES = {
  template: {
    SWIFT_VERSION: "5.0",
    SWIFT_APPROACHABLE_CONCURRENCY: "YES",
    SWIFT_DEFAULT_ACTOR_ISOLATION: "MainActor",
    SWIFT_UPCOMING_FEATURE_MEMBER_IMPORT_VISIBILITY: "YES",
  },
  swift6: {
    SWIFT_VERSION: "6.0",
    SWIFT_STRICT_CONCURRENCY: "complete",
  },
};

function run(file, argv, cwd) {
  try {
    return execFileSync(file, argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
    // xcodebuild's errors, not its whole log.
    const errors = out.split("\n").filter((l) => /error:|warning:|BUILD FAILED|\*\* /.test(l));
    throw new Error(`${file} ${argv.join(" ")}\n${(errors.length ? errors : out.split("\n").slice(-40)).join("\n")}`);
  }
}

const yaml = (value) => JSON.stringify(value); // JSON is YAML

/** XcodeGen's spec for the App template's project, with Pontive's package. */
function projectSpec(name, bundleId, mode) {
  const sdk = process.env.QUICKSTARTS_SWIFT_SDK;
  const pkg = sdk ? `    path: ${yaml(resolve(sdk))}` : `    url: ${SDK_URL}\n    from: "0.1.0"`;
  const settings = {
    PRODUCT_BUNDLE_IDENTIFIER: bundleId,
    GENERATE_INFOPLIST_FILE: "YES",
    INFOPLIST_KEY_UILaunchScreen_Generation: "YES",
    INFOPLIST_KEY_UIApplicationSceneManifest_Generation: "YES",
    CODE_SIGNING_ALLOWED: "NO",
    SWIFT_TREAT_WARNINGS_AS_ERRORS: "YES",
    ...MODES[mode],
  };
  return [
    `name: ${name}`,
    "options:",
    `  deploymentTarget: { iOS: ${yaml(DEPLOYMENT_TARGET)} }`,
    "packages:",
    "  Pontive:",
    pkg,
    "targets:",
    `  ${name}:`,
    "    type: application",
    "    platform: iOS",
    `    sources: [${name}]`,
    "    dependencies:",
    "      - package: Pontive",
    "        product: Pontive",
    "    settings:",
    "      base:",
    ...Object.entries(settings).map(([k, v]) => `        ${k}: ${yaml(v)}`),
    "",
  ].join("\n");
}

function bootedSimulator() {
  const { devices } = JSON.parse(run("xcrun", ["simctl", "list", "devices", "available", "--json"]));
  const iphones = Object.entries(devices)
    .filter(([runtime]) => runtime.includes("iOS"))
    .flatMap(([, list]) => list.filter((d) => d.name.startsWith("iPhone")));
  if (iphones.length === 0) throw new Error("no iPhone simulator");
  const device = iphones.find((d) => d.state === "Booted") ?? iphones[0];
  if (device.state !== "Booted") run("xcrun", ["simctl", "boot", device.udid]);
  run("xcrun", ["simctl", "bootstatus", device.udid, "-b"]);
  return device.udid;
}

function checkGuide({ id, guide, check }) {
  const name = check.productName;
  const work = mkdtempSync(join(tmpdir(), `quickstarts-${id}-`));
  try {
    const project = join(work, name);
    const write = (path, content) => {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), content);
    };

    // What the guide has the developer write: its files, and Pontive.plist with this app's values.
    for (const step of guide.steps) write(step.path, step.content);
    const plist = envFile(guide, {
      PONTIVE_ISSUER: "https://quickstarts-check-dev.auth.us.pontive.dev",
      PONTIVE_CLIENT_ID: "app_quickstartcheck",
      PONTIVE_REDIRECT_URI: nativeRedirectUri(guide.app, check.bundleId),
    });
    write(guide.env.file, plist);
    run("plutil", ["-lint", join(project, guide.env.file)]);

    let app;
    for (const mode of Object.keys(MODES)) {
      console.log(`  build (${mode})`);
      writeFileSync(join(project, "project.yml"), projectSpec(name, check.bundleId, mode));
      run("xcodegen", ["generate", "--quiet"], project);
      const derived = join(work, `derived-${mode}`);
      run("xcodebuild", [
        "-project", `${name}.xcodeproj`, "-scheme", name,
        "-destination", "generic/platform=iOS Simulator",
        "-derivedDataPath", derived, "-quiet", "build",
      ], project);
      app = join(derived, "Build", "Products", "Debug-iphonesimulator", `${name}.app`);
    }

    // Pontive.plist is in the app, with the values the SDK reads.
    const bundled = join(app, "Pontive.plist");
    if (!existsSync(bundled)) throw new Error(`${guide.env.file} is not in ${name}.app`);
    const redirect = run("plutil", ["-extract", "RedirectURI", "raw", bundled]).trim();
    if (redirect !== `${check.bundleId}://${guide.app.callbackHost}`) throw new Error(`RedirectURI is ${redirect}`);

    // It launches, reads the plist and stays up.
    console.log("  launch");
    const udid = bootedSimulator();
    run("xcrun", ["simctl", "install", udid, app]);
    run("xcrun", ["simctl", "launch", "--terminate-running-process", udid, check.bundleId]);
    execSync("sleep 5");
    const services = run("xcrun", ["simctl", "spawn", udid, "launchctl", "list"]);
    const line = services.split("\n").find((l) => l.includes(`UIKitApplication:${check.bundleId}`));
    if (!line || /^\s*-\s/.test(line)) throw new Error(`${name} is not running 5 seconds after launch: ${line ?? "not listed"}`);
    run("xcrun", ["simctl", "terminate", udid, check.bundleId]);
  } finally {
    if (keep) console.log(`  kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

const failed = [];
for (const g of all) {
  const started = Date.now();
  console.log(g.id);
  try {
    checkGuide(g);
    console.log(`  passed in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (err) {
    failed.push(g.id);
    console.log(`  FAILED: ${err.message}`);
  }
}
console.log(failed.length === 0 ? `\nall ${all.length} passed` : `\n${failed.length} of ${all.length} failed: ${failed.join(", ")}`);
process.exit(failed.length === 0 ? 0 : 1);
