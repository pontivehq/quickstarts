// The Flutter guides' check (pontive-spec 64 D13), with Flutter and the
// Android SDK, and on macOS Xcode: the guide is shown for the check's own iOS
// bundle ID (withBundleId), and followed as a developer would, in a terminal.
// Its `flutter create` makes the project, its install adds pontive_flutter
// from pub.dev, its edits are applied to the files flutter create wrote (so a
// changed template fails here), and pontive.json is written with this app's
// values. It is analysed with infos as errors, then built:
//
//   Android: the redirect activity pontive_flutter declares must open the
//   app's redirect URI, the scheme the guide sets; the app is launched on the
//   running emulator or device and must still be running a few seconds later,
//   so pontive.json was built in and read.
//   iOS (macOS only): built for the simulator with no CocoaPods (D14) and
//   launched there the same way.
//
// Signing in through the browser is not run.
//
//   node scripts/check-flutter.mjs                every Flutter guide, every platform this machine has
//   node scripts/check-flutter.mjs flutter        one
//   node scripts/check-flutter.mjs --android      Android only (--ios: iOS only)
//   node scripts/check-flutter.mjs --no-launch    build only, with no device
//   node scripts/check-flutter.mjs --list         their ids, as JSON
//   node scripts/check-flutter.mjs --keep         keep the project it made
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyEdits, envFile, nativeRedirectUri, withBundleId } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const keep = args.includes("--keep");
const launch = !args.includes("--no-launch");
const mac = process.platform === "darwin";
const platforms = args.includes("--android") ? ["android"] : args.includes("--ios") ? ["ios"] : mac ? ["android", "ios"] : ["android"];

const targets = loadGuides().filter((g) => g.guide.app?.type === "native" && g.guide.app.platform === "flutter");
if (args.includes("--list")) {
  console.log(JSON.stringify(targets.map((t) => t.id)));
  process.exit(0);
}
const all = targets.filter((g) => only.length === 0 || only.includes(g.id));
if (all.length === 0) {
  console.error(`no Flutter guide named ${only.join(", ")}`);
  process.exit(2);
}
if (platforms.includes("ios") && !mac) {
  console.error("the iOS build needs macOS and Xcode");
  process.exit(2);
}

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (platforms.includes("android") && !sdk) {
  console.error("set ANDROID_HOME to the Android SDK");
  process.exit(2);
}
const adb = sdk && join(sdk, "platform-tools", "adb");

function run(file, argv, cwd, env) {
  try {
    return execFileSync(file, argv, {
      cwd,
      env: { ...process.env, ...env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
    throw new Error(`${file} ${argv.join(" ")}\n${out.split("\n").slice(-40).join("\n")}`);
  }
}

/** A guide's shell command, as a developer types it. */
function shell(command, cwd) {
  try {
    return execSync(command, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    throw new Error(`${command}\n${`${err.stdout ?? ""}${err.stderr ?? ""}`.split("\n").slice(-40).join("\n")}`);
  }
}

function find(dir, name) {
  if (!existsSync(dir)) return undefined;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = find(path, name);
      if (found) return found;
    } else if (path.endsWith(name)) return path;
  }
  return undefined;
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

function checkAndroid(project, applicationId, redirectUri, defines) {
  console.log("  android: build");
  // Maven Central and the Gradle plugin portal refuse a busy runner now and then (429): try again.
  for (let attempt = 1; ; attempt++) {
    try {
      run("flutter", ["build", "apk", "--debug", defines], project);
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      console.log(`  android: build failed, trying again (${attempt} of 2)`);
      execSync("sleep 30");
    }
  }
  const manifest = readFileSync(find(join(project, "build/app/intermediates/merged_manifest/debug"), "AndroidManifest.xml"), "utf8");
  const redirect = manifest.match(/<activity[^>]*com\.pontive\.android\.RedirectActivity[\s\S]*?<\/activity>/)?.[0] ?? "";
  // Each <data> element's scheme and host, in whichever order the merge wrote them.
  const attribute = (element, name) => element.match(new RegExp(`android:${name}="([^"]+)"`))?.[1];
  const opens = [...redirect.matchAll(/<data\b[^>]*>/g)].map(([data]) => `${attribute(data, "scheme")}://${attribute(data, "host")}`);
  if (!opens.includes(redirectUri)) throw new Error(`the app opens ${opens.join(", ") || "nothing"}, not ${redirectUri}`);
  if (!launch) return;

  console.log("  android: launch");
  run(adb, ["install", "-r", join(project, "build/app/outputs/flutter-apk/app-debug.apk")]);
  run(adb, ["logcat", "-c"]);
  run(adb, ["shell", "am", "start", "-W", "-n", `${applicationId}/.MainActivity`]);
  execSync("sleep 8");
  let pid = "";
  try {
    pid = run(adb, ["shell", "pidof", applicationId]).trim();
  } catch {}
  if (!pid) {
    const crash = run(adb, ["logcat", "-d"])
      .split("\n")
      .filter((l) => /flutter|FATAL|Exception|Caused by/.test(l) && !/\tat /.test(l))
      .slice(-30)
      .join("\n");
    throw new Error(`the app is not running 8 seconds after launch\n${crash}`);
  }
  // The Dart side ran: an error in main() is logged, the process stays up.
  const log = run(adb, ["logcat", "-d", "-s", "flutter"]);
  if (/Unhandled Exception|ConfigurationException/.test(log)) throw new Error(`the app failed as it started\n${log.slice(-2000)}`);
  run(adb, ["shell", "am", "force-stop", applicationId]);
  run(adb, ["uninstall", applicationId]);
}

function checkIOS(project, bundleId, defines) {
  console.log("  ios: build");
  run("flutter", ["build", "ios", "--simulator", "--debug", defines], project);
  if (existsSync(join(project, "ios/Podfile")) || existsSync(join(project, "ios/Pods"))) {
    throw new Error("the iOS build used CocoaPods: pontive_flutter is a Swift package only");
  }
  if (!launch) return;

  console.log("  ios: launch");
  const udid = bootedSimulator();
  run("xcrun", ["simctl", "install", udid, join(project, "build/ios/iphonesimulator/Runner.app")]);
  run("xcrun", ["simctl", "launch", "--terminate-running-process", udid, bundleId]);
  execSync("sleep 8");
  const services = run("xcrun", ["simctl", "spawn", udid, "launchctl", "list"]);
  const line = services.split("\n").find((l) => l.includes(`UIKitApplication:${bundleId}`));
  if (!line || /^\s*-\s/.test(line)) throw new Error(`the app is not running 8 seconds after launch: ${line ?? "not listed"}`);
  run("xcrun", ["simctl", "terminate", udid, bundleId]);
  run("xcrun", ["simctl", "uninstall", udid, bundleId]);
}

function checkGuide({ id, guide: published, check }) {
  const guide = withBundleId(published, check.bundleId);
  const work = mkdtempSync(join(tmpdir(), `quickstarts-${id}-`));
  try {
    // The project, as the guide makes it for this bundle ID.
    console.log("  create");
    for (const command of guide.scaffold.commands) shell(command, work);
    const project = join(work, guide.scaffold.dir);
    const applicationId = run("sed", ["-n", 's/^ *applicationId = "\\(.*\\)"$/\\1/p', "android/app/build.gradle.kts"], project).trim();
    for (const command of guide.install) shell(command, project);

    // What the guide has the developer write: edits to the files flutter create wrote, and pontive.json.
    for (const step of guide.steps) {
      const path = join(project, step.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, step.action === "edit" ? applyEdits(readFileSync(path, "utf8"), step.edits, step.path) : step.content);
    }
    const redirectUri = nativeRedirectUri(guide.app, check.bundleId);
    writeFileSync(
      join(project, guide.env.file),
      envFile(guide, {
        PONTIVE_ISSUER: "https://quickstarts-check-dev.auth.us.pontive.dev",
        PONTIVE_CLIENT_ID: "app_quickstartcheck",
        PONTIVE_REDIRECT_URI: redirectUri,
      }),
    );
    const defines = guide.run.commands[0].match(/--dart-define-from-file=\S+/)[0];

    console.log("  analyze");
    run("flutter", ["analyze", "--fatal-infos", "lib"], project);
    if (platforms.includes("android")) checkAndroid(project, applicationId, redirectUri, defines);
    if (platforms.includes("ios")) checkIOS(project, check.bundleId, defines);
  } finally {
    if (keep) console.log(`  kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

if (launch && platforms.includes("android")) {
  const devices = run(adb, ["devices"]).split("\n").filter((l) => /\tdevice$/.test(l));
  if (devices.length === 0) {
    console.error("no emulator or device: start one, or pass --no-launch");
    process.exit(2);
  }
}

const failed = [];
for (const g of all) {
  const started = Date.now();
  console.log(`${g.id} (${platforms.join(", ")})`);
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
