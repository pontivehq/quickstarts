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

export function envFile(guide, values) {
  return guide.env.variables.map((name) => `${name}=${values[name] ?? ""}`).join("\n") + "\n";
}
