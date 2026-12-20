// The helpers every consumer uses on a guide: the dashboard, the docs, the
// CLI and the check. Bundled into dist/index.js by scripts/build.mjs.

export function applyEdits(source, edits, path = "the file") {
  let out = source;
  for (const { find, replace } of edits) {
    const first = out.indexOf(find);
    if (first === -1) throw new Error(`${path}: not found, so the scaffold has changed: ${JSON.stringify(find)}`);
    if (out.indexOf(find, first + find.length) !== -1) throw new Error(`${path}: found more than once: ${JSON.stringify(find)}`);
    out = out.slice(0, first) + replace + out.slice(first + find.length);
  }
  return out;
}

export function withCallsApi(guide) {
  const { callsApi, ...rest } = guide;
  if (!callsApi) return rest;
  const replacing = new Map(callsApi.steps.map((step) => [step.path, step]));
  const steps = guide.steps.map((step) => replacing.get(step.path) ?? step);
  const added = callsApi.steps.filter((step) => !guide.steps.some((s) => s.path === step.path));
  return {
    ...rest,
    env: { ...guide.env, variables: [...new Set([...guide.env.variables, ...callsApi.variables])] },
    steps: [...steps, ...added],
  };
}

export function envFile(guide, values) {
  if (guide.env.format === "plist") return plist(guide.env.variables, values);
  if (guide.env.format === "android-resources") return androidResources(guide.env.variables, values);
  return guide.env.variables.map((name) => `${name}=${values[name] ?? ""}`).join("\n") + "\n";
}

/** The keys pontive-swift's Configuration(plist:) reads, for each variable. */
const PLIST_KEYS = {
  PONTIVE_ISSUER: "Issuer",
  PONTIVE_CLIENT_ID: "ClientID",
  PONTIVE_REDIRECT_URI: "RedirectURI",
};

const xml = (value) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

function plist(variables, values) {
  const entries = variables.flatMap((name) => [
    `\t<key>${PLIST_KEYS[name] ?? name}</key>`,
    `\t<string>${xml(values[name] ?? "")}</string>`,
  ]);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    ...entries,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

/** The string resources pontive-android's Configuration.fromResources reads, for each variable. */
const ANDROID_RESOURCES = {
  PONTIVE_ISSUER: "pontive_issuer",
  PONTIVE_CLIENT_ID: "pontive_client_id",
  PONTIVE_REDIRECT_URI: "pontive_redirect_uri",
};

// An Android string resource also gives ' and " a meaning, and @ or ? at its start.
const androidString = (value) => {
  const escaped = xml(value).replace(/\\/g, "\\\\").replace(/&apos;/g, "\\'").replace(/&quot;/g, '\\"');
  return /^[@?]/.test(escaped) ? `\\${escaped}` : escaped;
};

function androidResources(variables, values) {
  const entries = variables.map(
    (name) => `    <string name="${ANDROID_RESOURCES[name] ?? name.toLowerCase()}" translatable="false">${androidString(values[name] ?? "")}</string>`,
  );
  return ['<?xml version="1.0" encoding="utf-8"?>', "<resources>", ...entries, "</resources>", ""].join("\n");
}

export function nativeRedirectUri(app, appId) {
  // Android matches a scheme case-sensitively, and a browser sends it in lowercase.
  const scheme = app.platform === "android" ? appId.toLowerCase() : appId;
  return `${scheme}://${app.callbackHost}`;
}

export function withPackageName(guide, packageName) {
  const example = guide.app?.platform === "android" ? guide.app.packageName : undefined;
  if (!example || packageName === example) return guide;
  const fromPath = `/java/${example.replaceAll(".", "/")}/`;
  const toPath = `/java/${packageName.replaceAll(".", "/")}/`;
  const swap = (step) => ({
    ...step,
    path: step.path.replace(fromPath, toPath),
    ...(step.content === undefined ? {} : { content: step.content.replaceAll(`package ${example}`, `package ${packageName}`) }),
  });
  return { ...guide, app: { ...guide.app, packageName }, steps: guide.steps.map(swap) };
}
