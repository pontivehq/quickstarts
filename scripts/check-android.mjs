// The Android guides' check (pontive-spec 64 §7.7), with a JDK 17 or later and
// the Android SDK: the app a developer makes with Android Studio's New Project
// → Empty Activity, written here as that template sets it up (Kotlin DSL, a
// version catalog, Compose), at the guide's minimum SDK. The guide is applied
// for the check's own package name (withPackageName), so its files move as a
// developer's would; Pontive's dependency is added as the guide's install
// sentence says, and must be the release Maven Central serves; pontive.xml is
// written with this app's values. It is built with Kotlin warnings as errors,
// the redirect activity the SDK's manifest declares must open this app's
// redirect URI, and the app is launched on the running emulator or device and
// must still be running a few seconds later, so pontive.xml reads. Signing in
// through the browser is not run.
//
//   node scripts/check-android.mjs              every Android guide
//   node scripts/check-android.mjs android      one
//   node scripts/check-android.mjs --list       their ids, as JSON
//   node scripts/check-android.mjs --no-launch  build only, with no device
//   node scripts/check-android.mjs --keep       keep the project it made
//
// It needs ANDROID_HOME (or ANDROID_SDK_ROOT), and Gradle on the PATH or the
// network to fetch it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { envFile, nativeRedirectUri, withPackageName } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const keep = args.includes("--keep");
const launch = !args.includes("--no-launch");

const targets = loadGuides().filter((g) => g.guide.app?.type === "native" && g.guide.app.platform === "android");
if (args.includes("--list")) {
  console.log(JSON.stringify(targets.map((t) => t.id)));
  process.exit(0);
}
const all = targets.filter((g) => only.length === 0 || only.includes(g.id));
if (all.length === 0) {
  console.error(`no Android guide named ${only.join(", ")}`);
  process.exit(2);
}

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (!sdk) {
  console.error("set ANDROID_HOME to the Android SDK");
  process.exit(2);
}
const adb = join(sdk, "platform-tools", "adb");

/** What Android Studio's Empty Activity template is built with now. */
const TEMPLATE = {
  gradle: { version: "9.9.4", sha256: "b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b" },
  agp: "9.5.3",
  kotlin: "2.5.0",
  // The newest platform, which the newest Compose compiles against.
  compileSdk: { release: 37, minor: 1 },
  coreKtx: "1.20.0",
  lifecycleRuntimeKtx: "2.11.1",
  activityCompose: "1.13.1",
  composeBom: "2026.12.00",
};
/** The oldest Android the guide says to choose, the SDK's minSdk. */
const MIN_SDK = 26;

function run(file, argv, options = {}) {
  try {
    return execFileSync(file, argv, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
      ...options,
    });
  } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
    // Gradle's errors, not its whole log.
    const errors = out.split("\n").filter((l) => /^e: |^w: |error:|What went wrong|FAILURE|> /.test(l));
    throw new Error(`${file} ${argv.join(" ")}\n${(errors.length ? errors : out.split("\n").slice(-40)).join("\n")}`);
  }
}

/** A Gradle to make the project's wrapper with: the one on the PATH, else the pinned release, checked. */
function gradle(work) {
  try {
    run("gradle", ["--version"]);
    return "gradle";
  } catch {
    const { version, sha256 } = TEMPLATE.gradle;
    const zip = join(work, `gradle-${version}-bin.zip`);
    run("curl", ["-sSfL", "-o", zip, `https://services.gradle.org/distributions/gradle-${version}-bin.zip`]);
    const sum = createHash("sha256").update(readFileSync(zip)).digest("hex");
    if (sum !== sha256) throw new Error(`gradle-${version}-bin.zip has checksum ${sum}`);
    run("unzip", ["-q", zip, "-d", work]);
    return join(work, `gradle-${version}`, "bin", "gradle");
  }
}

/** The release of a library Maven Central lists as its latest. */
function latestRelease(group, artifact) {
  const url = `https://repo1.maven.org/maven2/${group.replaceAll(".", "/")}/${artifact}/maven-metadata.xml`;
  const xml = run("curl", ["-sSfL", url]);
  return xml.match(/<release>([^<]+)<\/release>/)?.[1];
}

/** Android Studio's Empty Activity project: every file but the ones the guide writes. */
function template(name, applicationId) {
  const themeName = name.replace(/[^A-Za-z0-9]/g, "");
  const pkg = applicationId.replaceAll(".", "/");
  const theme = `${applicationId}.ui.theme`;
  return {
    "settings.gradle.kts": `pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\\\.android.*")
                includeGroupByRegex("com\\\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "${name}"
include(":app")
`,
    "build.gradle.kts": `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
`,
    "gradle.properties": `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    "gradle/libs.versions.toml": `[versions]
agp = "${TEMPLATE.agp}"
kotlin = "${TEMPLATE.kotlin}"
coreKtx = "${TEMPLATE.coreKtx}"
lifecycleRuntimeKtx = "${TEMPLATE.lifecycleRuntimeKtx}"
activityCompose = "${TEMPLATE.activityCompose}"
composeBom = "${TEMPLATE.composeBom}"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycleRuntimeKtx" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-compose-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-compose-ui-graphics = { group = "androidx.compose.ui", name = "ui-graphics" }
androidx-compose-ui-tooling = { group = "androidx.compose.ui", name = "ui-tooling" }
androidx-compose-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-compose-material3 = { group = "androidx.compose.material3", name = "material3" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
`,
    "app/build.gradle.kts": `plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "${applicationId}"
    compileSdk {
        version = release(${TEMPLATE.compileSdk.release}) {
            minorApiLevel = ${TEMPLATE.compileSdk.minor}
        }
    }

    defaultConfig {
        applicationId = "${applicationId}"
        minSdk = ${MIN_SDK}
        targetSdk = ${TEMPLATE.compileSdk.release}
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
    }
}

// The check's, not the template's: the guide's code compiles without a warning.
kotlin {
    compilerOptions {
        allWarningsAsErrors.set(true)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)
}
`,
    "app/proguard-rules.pro": "",
    "app/src/main/AndroidManifest.xml": `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.${themeName}">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:label="@string/app_name"
            android:theme="@style/Theme.${themeName}">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />

                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>

</manifest>
`,
    "app/src/main/res/values/strings.xml": `<resources>
    <string name="app_name">${name}</string>
</resources>
`,
    "app/src/main/res/values/themes.xml": `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.${themeName}" parent="android:Theme.Material.Light.NoActionBar" />
</resources>
`,
    [`app/src/main/java/${pkg}/MainActivity.kt`]: `package ${applicationId}

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Text

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { Text("Hello Android!") }
    }
}
`,
    [`app/src/main/java/${pkg}/ui/theme/Theme.kt`]: `package ${theme}

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable

@Composable
fun ${themeName}Theme(content: @Composable () -> Unit) {
    MaterialTheme(content = content)
}
`,
  };
}

/** The guide's dependency line, as its install sentence gives it: `implementation("group:artifact:version")`. */
function dependencyOf(guide) {
  const line = guide.ide.install.join("\n").match(/implementation\("([^"]+)"\)/);
  if (!line) throw new Error("the install sentences name no implementation(...) dependency");
  const [group, artifact, version] = line[1].split(":");
  return { line: line[0], group, artifact, version };
}

function checkGuide({ id, guide: published, check }) {
  const name = check.projectName;
  const applicationId = check.applicationId;
  const guide = withPackageName(published, applicationId);
  const work = mkdtempSync(join(tmpdir(), `quickstarts-${id}-`));
  try {
    const project = join(work, name.replace(/\s/g, ""));
    const write = (path, content) => {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), content);
    };

    // The release the guide names is Maven Central's latest.
    const dependency = dependencyOf(guide);
    const latest = latestRelease(dependency.group, dependency.artifact);
    if (dependency.version !== latest) {
      throw new Error(`the guide installs ${dependency.artifact} ${dependency.version}; Maven Central's latest is ${latest}`);
    }

    // The template, then what the guide has the developer do.
    for (const [path, content] of Object.entries(template(name, applicationId))) write(path, content);
    const buildFile = join(project, "app/build.gradle.kts");
    const gradleFile = readFileSync(buildFile, "utf8");
    writeFileSync(buildFile, gradleFile.replace("dependencies {\n", `dependencies {\n    ${dependency.line}\n`));
    for (const step of guide.steps) write(step.path, step.content);
    const redirectUri = nativeRedirectUri(guide.app, applicationId);
    write(
      guide.env.file,
      envFile(guide, {
        PONTIVE_ISSUER: "https://quickstarts-check-dev.auth.us.pontive.dev",
        PONTIVE_CLIENT_ID: "app_quickstartcheck",
        PONTIVE_REDIRECT_URI: redirectUri,
      }),
    );
    write("local.properties", `sdk.dir=${sdk}\n`);

    console.log("  build");
    const { version, sha256 } = TEMPLATE.gradle;
    run(gradle(work), ["wrapper", "--gradle-version", version, "--gradle-distribution-sha256-sum", sha256, "-q"], { cwd: project });
    run(join(project, "gradlew"), ["--no-daemon", "-q", ":app:assembleDebug"], { cwd: project });

    // The SDK's redirect activity opens this app's redirect URI.
    const manifest = readFileSync(
      join(project, "app/build/intermediates/merged_manifest/debug/processDebugMainManifest/AndroidManifest.xml"),
      "utf8",
    );
    const redirect = manifest.match(/<activity[^>]*com\.pontive\.android\.RedirectActivity[\s\S]*?<\/activity>/)?.[0] ?? "";
    const scheme = redirect.match(/android:scheme="([^"]+)"/)?.[1];
    const host = redirect.match(/android:host="([^"]+)"/)?.[1];
    if (`${scheme}://${host}` !== redirectUri) throw new Error(`the app opens ${scheme}://${host}, not ${redirectUri}`);

    if (!launch) return;
    // It launches, reads pontive.xml and stays up.
    console.log("  launch");
    const apk = join(project, "app/build/outputs/apk/debug/app-debug.apk");
    run(adb, ["install", "-r", apk]);
    run(adb, ["logcat", "-c"]);
    run(adb, ["shell", "am", "start", "-W", "-n", `${applicationId}/.MainActivity`]);
    run("sleep", ["5"]);
    // pidof exits 1 when nothing runs under the name.
    let pid = "";
    try {
      pid = run(adb, ["shell", "pidof", applicationId]).trim();
    } catch {}
    if (!pid) {
      // The exception and what caused it, not the frames.
      const crash = run(adb, ["logcat", "-d", "-b", "crash"])
        .split("\n")
        .filter((l) => /FATAL|Exception|Error|Caused by/.test(l) && !/\tat /.test(l))
        .join("\n");
      throw new Error(`${name} is not running 5 seconds after launch\n${crash}`);
    }
    run(adb, ["shell", "am", "force-stop", applicationId]);
    run(adb, ["uninstall", applicationId]);
  } finally {
    if (keep) console.log(`  kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

if (launch) {
  const devices = run(adb, ["devices"]).split("\n").filter((l) => /\tdevice$/.test(l));
  if (devices.length === 0) {
    console.error("no emulator or device: start one, or pass --no-launch");
    process.exit(2);
  }
}
if (!existsSync(join(homedir(), ".android"))) mkdirSync(join(homedir(), ".android"), { recursive: true });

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
