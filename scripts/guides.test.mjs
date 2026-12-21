// The package's own tests: every guide loads and keeps its rules, and the
// helpers consumers use do what the types say. The guides themselves are
// run by scripts/check.mjs.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyEdits, envFile, nativeRedirectUri, withBundleId, withCallsApi, withPackageName } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";

const guidesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "guides");

test("every guide folder is listed once in order.json, and loads", () => {
  const folders = readdirSync(guidesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const loaded = loadGuides().map((g) => g.id);
  assert.deepEqual([...loaded].sort(), [...folders].sort());
  assert.equal(new Set(loaded).size, loaded.length);
});

test("a web sign-in guide lands back on its home page after sign-out", () => {
  for (const { guide } of loadGuides()) {
    if (guide.job === "sign-in" && guide.app.type !== "native") assert.deepEqual(guide.app.postLogoutPaths, ["/"], guide.id);
  }
});

test("a native guide is done in its IDE, and its settings hold no secret", () => {
  const natives = loadGuides().filter(({ guide }) => guide.app?.type === "native" && guide.app.platform !== "flutter");
  assert.deepEqual(natives.map(({ guide }) => guide.app.platform).sort(), ["android", "ios"]);
  for (const { guide, check } of natives) {
    assert.equal(guide.env.format, { ios: "plist", android: "android-resources" }[guide.app.platform], guide.id);
    assert.deepEqual(guide.env.variables, ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_REDIRECT_URI"], guide.id);
    assert.deepEqual([guide.scaffold.commands, guide.install, guide.run.commands], [[], [], []], guide.id);
    for (const part of ["create", "install", "run"]) assert.ok(guide.ide[part].length > 0, `${guide.id} ide.${part}`);
    assert.match(check.bundleId ?? check.applicationId, /^[a-z][a-z0-9-_]*(\.[a-z][a-z0-9-_]*)+$/, guide.id);
  }
});

test("the Android guide's files are in its example package, and its install names the SDK", () => {
  const { guide } = loadGuides().find(({ id }) => id === "android");
  for (const step of guide.steps) {
    assert.ok(step.path.startsWith("app/src/main/java/com/example/myapp/"), step.path);
    assert.match(step.content, /^package com\.example\.myapp\n/, step.path);
  }
  assert.match(guide.ide.install.join("\n"), /implementation\("com\.pontive\.android:pontive:\d+\.\d+\.\d+"\)/);
});

test("withPackageName moves an Android guide's files to the app's package", () => {
  const { guide } = loadGuides().find(({ id }) => id === "android");
  const mine = withPackageName(guide, "com.acme.shop");
  assert.equal(mine.app.packageName, "com.acme.shop");
  for (const step of mine.steps) {
    assert.ok(step.path.startsWith("app/src/main/java/com/acme/shop/"), step.path);
    assert.match(step.content, /^package com\.acme\.shop\n/);
    assert.doesNotMatch(step.content, /com\.example\.myapp/);
  }
  // The guide's own package, and a guide that isn't Android's, come back as they are.
  assert.equal(withPackageName(guide, "com.example.myapp"), guide);
  const ios = loadGuides().find(({ id }) => id === "ios").guide;
  assert.equal(withPackageName(ios, "com.acme.shop"), ios);
});

test("no guide prints a session's value into HTML unescaped", () => {
  for (const { guide } of loadGuides()) {
    for (const step of [...guide.steps, ...(guide.callsApi?.steps ?? [])]) {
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

test("envFile writes a plist env with the keys the Swift SDK reads, escaped", () => {
  const guide = { env: { format: "plist", variables: ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_REDIRECT_URI"] } };
  const out = envFile(guide, { PONTIVE_ISSUER: "https://a.test", PONTIVE_CLIENT_ID: "app_<1>&" });
  assert.match(out, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE plist/);
  assert.match(out, /<key>Issuer<\/key>\n\t<string>https:\/\/a\.test<\/string>/);
  assert.match(out, /<key>ClientID<\/key>\n\t<string>app_&lt;1&gt;&amp;<\/string>/);
  assert.match(out, /<key>RedirectURI<\/key>\n\t<string><\/string>/);
  assert.ok(out.endsWith("</plist>\n"));
});

test("envFile writes Android string resources the Kotlin SDK reads, escaped", () => {
  const guide = { env: { format: "android-resources", variables: ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_REDIRECT_URI"] } };
  const out = envFile(guide, { PONTIVE_ISSUER: "https://acme.auth.us.pontive.com", PONTIVE_CLIENT_ID: "app_1'<\"&", PONTIVE_REDIRECT_URI: "@x" });
  assert.equal(
    out,
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<resources>",
      '    <string name="pontive_issuer" translatable="false">https://acme.auth.us.pontive.com</string>',
      '    <string name="pontive_client_id" translatable="false">app_1\\\'&lt;\\"&amp;</string>',
      '    <string name="pontive_redirect_uri" translatable="false">\\@x</string>',
      "</resources>",
      "",
    ].join("\n"),
  );
});

test("nativeRedirectUri lowercases an Android package name, which Android matches case-sensitively", () => {
  assert.equal(nativeRedirectUri({ type: "native", platform: "android", callbackHost: "auth" }, "com.Acme.App"), "com.acme.app://auth");
});

test("nativeRedirectUri is the bundle ID as the scheme and the callback host", () => {
  assert.equal(nativeRedirectUri({ type: "native", platform: "ios", callbackHost: "auth" }, "com.acme.app"), "com.acme.app://auth");
});

test("withCallsApi puts the API's steps in place of the guide's, and adds its variables once", () => {
  const guide = {
    id: "g",
    env: { file: ".env", variables: ["PONTIVE_ISSUER", "API_URL"] },
    steps: [
      { path: "a.js", action: "create", content: "a" },
      { path: "b.js", action: "create", content: "b" },
    ],
    callsApi: {
      variables: ["PONTIVE_API_IDENTIFIER", "API_URL"],
      steps: [
        { path: "b.js", action: "create", content: "b, calling the API" },
        { path: "c.js", action: "create", content: "c" },
      ],
    },
  };
  const out = withCallsApi(guide);
  assert.deepEqual(out.env.variables, ["PONTIVE_ISSUER", "API_URL", "PONTIVE_API_IDENTIFIER"]);
  assert.deepEqual(
    out.steps.map((s) => s.content),
    ["a", "b, calling the API", "c"],
  );
  assert.equal("callsApi" in out, false);
  assert.deepEqual(withCallsApi({ id: "plain", env: guide.env, steps: guide.steps }).steps, guide.steps);
});

test("every callsApi part signs in for the API from its identifier and calls API_URL", () => {
  for (const { guide } of loadGuides()) {
    if (!guide.callsApi) continue;
    // Nuxt's runtime config reads the address as NUXT_API_URL (apiUrl).
    const url = guide.framework === "nuxt" ? "NUXT_API_URL" : "API_URL";
    assert.deepEqual(guide.callsApi.variables, ["PONTIVE_API_IDENTIFIER", url], guide.id);
    const text = guide.callsApi.steps.map((s) => s.content ?? s.edits.map((e) => e.replace).join("\n")).join("\n");
    assert.match(text, /PONTIVE_API_IDENTIFIER/, guide.id);
    assert.match(text, new RegExp(url), guide.id);
    assert.match(text, /Bearer/, guide.id);
  }
});

test("the Flutter guide is done in a terminal, its settings in pontive.json, and sets the Android scheme", () => {
  const { guide } = loadGuides().find(({ id }) => id === "flutter");
  assert.equal(guide.ide, undefined);
  assert.deepEqual(guide.scaffold, { commands: ["flutter create --org com.example --platforms ios,android my_app"], dir: "my_app" });
  assert.deepEqual(guide.install, ["flutter pub add pontive_flutter"]);
  assert.deepEqual(guide.run.commands, ["flutter run --dart-define-from-file=pontive.json"]);
  assert.deepEqual(guide.env.variables, ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_REDIRECT_URI"]);
  const gradle = guide.steps.find((s) => s.path === "android/app/build.gradle.kts");
  assert.match(gradle.edits.map((e) => e.replace).join(""), /manifestPlaceholders\["pontiveRedirectScheme"\] = "com\.example\.myapp"/);
});

test("envFile writes a dart-define env as the JSON flutter run reads", () => {
  const guide = { env: { format: "dart-define", variables: ["PONTIVE_ISSUER", "PONTIVE_CLIENT_ID", "PONTIVE_REDIRECT_URI"] } };
  const text = envFile(guide, { PONTIVE_ISSUER: "https://a.example", PONTIVE_CLIENT_ID: 'app_"1' });
  assert.deepEqual(JSON.parse(text), { PONTIVE_ISSUER: "https://a.example", PONTIVE_CLIENT_ID: 'app_"1', PONTIVE_REDIRECT_URI: "" });
  assert.ok(text.endsWith("}\n"));
});

test("nativeRedirectUri lowercases a Flutter app's bundle ID (pontive-spec 64 D13)", () => {
  assert.equal(nativeRedirectUri({ type: "native", platform: "flutter", callbackHost: "auth" }, "com.acme.myApp"), "com.acme.myapp://auth");
});

test("withBundleId makes the Flutter project and its redirect scheme for the app's bundle ID", () => {
  const { guide } = loadGuides().find(({ id }) => id === "flutter");
  const mine = withBundleId(guide, "com.acme.shopFront");
  assert.equal(mine.app.bundleId, "com.acme.shopFront");
  assert.deepEqual(mine.scaffold, { commands: ["flutter create --org com.acme --platforms ios,android shop_front"], dir: "shop_front" });
  const replaces = mine.steps.flatMap((s) => s.edits ?? []).map((e) => e.replace).join("");
  assert.match(replaces, /"com\.acme\.shopfront"/);
  assert.doesNotMatch(replaces, /com\.example/);
  // A bundle ID no project name gives keeps the scaffold, with the scheme still its own.
  for (const id of ["com.acme.Shop", "com.acme.my-app", "com.acme.class"]) {
    const other = withBundleId(guide, id);
    assert.deepEqual(other.scaffold, guide.scaffold, id);
    assert.match(other.steps.flatMap((s) => s.edits ?? []).map((e) => e.replace).join(""), new RegExp(`"${id.toLowerCase().replaceAll(".", "\\.")}"`), id);
  }
  // The guide's own bundle ID, and a guide that isn't Flutter's, come back as they are.
  assert.equal(withBundleId(guide, "com.example.myApp"), guide);
  const ios = loadGuides().find(({ id }) => id === "ios").guide;
  assert.equal(withBundleId(ios, "com.acme.app"), ios);
});
