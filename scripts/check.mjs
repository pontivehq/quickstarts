#!/usr/bin/env node
// The guide check, credential-free: for each guide, its
// framework's scaffold at @latest, the guide applied from its one source,
// the framework's own lint, type-check and build, then the app started and
// used against a mock issuer: signed out, signed in through the hosted
// sign-in's redirects, signed out again; or, for an API, called with no
// token, a token without the scope, and a good one. A sign-in guide with a
// callsApi part is checked a second time as `<id>+api`, signing in for the
// API and calling a reference API that takes only a token addressed to it
// with the read scope, as the API guides do.
//
//   node scripts/check.mjs                 every guide
//   node scripts/check.mjs nextjs express  these (express+api: its callsApi part)
//   --list                                 print every check's name, as JSON
//   --keep                                 keep the projects (printed)
//
// Against an SDK build not yet released, so an SDK's own CI can run the
// guides before it releases:
//   QUICKSTARTS_NPM_TARBALLS=dir   the @pontive/* tarballs in dir (npm pack)
//   QUICKSTARTS_PYTHON_WHEEL=file  this pontive wheel
//   QUICKSTARTS_GO_SDK=dir         this checkout of pontive-go
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyEdits, envFile, withCallsApi } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";
import { startMockIssuer, TEST_USER } from "./mock-issuer.mjs";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const only = args.filter((a) => !a.startsWith("--"));

const CLIENT_ID = "app_quickstartcheck";
const API_IDENTIFIER = "api://quickstarts";

// --- running commands ------------------------------------------------------------

function sh(command, cwd, env, { timeout = 600_000, quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", command], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve(output);
      if (!quiet) process.stderr.write(output.split("\n").slice(-40).join("\n"));
      reject(new Error(`\`${command}\` exited ${code}`));
    });
  });
}

function freePort() {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Starts the app; resolves once its port answers. */
async function start(command, cwd, env, port) {
  const child = spawn("bash", ["-c", command], { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const stop = () => {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  };
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`the app exited ${child.exitCode}:\n${output.slice(-3000)}`);
    try {
      await http("GET", `http://127.0.0.1:${port}/`);
      return { stop, output: () => output };
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  stop();
  throw new Error(`the app did not answer on ${port}:\n${output.slice(-3000)}`);
}

// --- HTTP, as a browser would send it ------------------------------------------

/** node:http rather than fetch, which adds Sec-Fetch-Mode: cors and can't send a navigation's. */
function http(method, url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      // HTML comments dropped, as a browser shows the text: React puts <!-- --> between adjacent text nodes.
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: text.replace(/<!--.*?-->/gs, "") }));
    });
    req.on("error", reject);
    req.setTimeout(30_000, () => req.destroy(new Error(`${method} ${url} timed out`)));
    req.end(body);
  });
}

class Jar {
  cookies = new Map();
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  take(response) {
    const set = response.headers["set-cookie"] ?? [];
    for (const line of Array.isArray(set) ? set : [set]) {
      const [pair, ...attributes] = line.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1).replace(/^"(.*)"$/, "$1");
      const expired = attributes.some((a) => /^max-age=0$/i.test(a)) || value === "";
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

const NAVIGATE = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", accept: "text/html" };

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

// --- the probes ------------------------------------------------------------------

/**
 * The developer's API as the API guides build it, at `url`: a token the issuer
 * signed, addressed to the API and holding the read scope, gets 200 naming the
 * caller; any other gets 401 or 403. `calls` records each answer's status.
 */
async function startReferenceApi(verify) {
  const calls = [];
  const server = createHttpServer(async (req, res) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    let status = 401;
    let body = { error: "invalid_token" };
    try {
      const claims = token ? await verify(token) : null;
      if (claims && [claims.aud].flat().includes(API_IDENTIFIER)) {
        if (String(claims.scope ?? "").split(" ").includes("read")) {
          status = 200;
          body = { caller: claims.sub, organization: claims.org_id ?? null };
        } else {
          status = 403;
          body = { error: "insufficient_scope" };
        }
      }
    } catch {
      // A token the issuer did not sign, or expired: 401.
    }
    calls.push({ path: req.url, status });
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function signInGuide(base, check, issuer, callsApi) {
  const jar = new Jar();
  const page = async (path) => {
    const res = await http("GET", `${base}${path}`, { headers: { ...NAVIGATE, cookie: jar.header() } });
    jar.take(res);
    return res;
  };

  const out = await page("/");
  expect(out.status === 200 && out.text.includes(check.signedOut), `signed out, / should say "${check.signedOut}": ${out.status} ${out.text.slice(0, 300)}`);

  if (check.protected) {
    const guarded = await page(check.protected);
    expect(guarded.status >= 300 && guarded.status < 400, `signed out, ${check.protected} should send a page load to sign in: ${guarded.status}`);
    // A fetch gets a 401 rather than a sign-in page, unless the framework's own guard answers it (Django's redirects).
    const fetched = await http("GET", `${base}${check.protected}`, { headers: { "sec-fetch-mode": "cors", accept: "application/json" } });
    const want = check.protectedFetch ?? 401;
    expect(fetched.status === want, `signed out, a fetch of ${check.protected} should get ${want}: ${fetched.status}`);
  }

  // The hosted sign-in, through its redirects.
  const login = await page(check.signIn ?? "/api/auth/login");
  expect(login.status === 302 || login.status === 307, `sign-in should redirect: ${login.status} ${login.text.slice(0, 200)}`);
  const authorize = new URL(login.headers.location);
  expect(authorize.origin === issuer && authorize.pathname === "/oauth2/authorize", `sign-in should go to the issuer's authorize: ${authorize}`);
  const q = authorize.searchParams;
  expect(q.get("code_challenge_method") === "S256" && q.get("state") && q.get("nonce") && q.get("response_type") === "code", `authorize needs PKCE S256, state and nonce: ${authorize.search}`);
  if (callsApi) {
    expect(q.get("resource") === API_IDENTIFIER, `sign-in should name your API as the resource: ${authorize.search}`);
    expect((q.get("scope") ?? "").split(" ").includes("read"), `sign-in should ask for your API's read scope: ${q.get("scope")}`);
  }

  const issued = await http("GET", authorize.toString());
  expect(issued.status === 302, `the issuer should send the code back: ${issued.status} ${issued.text}`);
  const callback = new URL(issued.headers.location);
  expect(callback.origin === base, `the callback should be on the app: ${callback}`);
  const landed = await page(callback.pathname + callback.search);
  expect(landed.status >= 300 && landed.status < 400, `the callback should redirect: ${landed.status} ${landed.text.slice(0, 300)}`);
  const after = new URL(landed.headers.location, base);
  expect(after.origin === base, `after sign-in, back on the app: ${after}`);

  const signedIn = await page(after.pathname + after.search);
  expect(signedIn.status === 200, `after sign-in, ${after.pathname}: ${signedIn.status} ${signedIn.text.slice(0, 300)}`);
  const home = await page("/");
  expect(home.text.includes(check.signedIn), `signed in, / should say "${check.signedIn}": ${home.text.slice(0, 400)}`);
  if (check.protected) {
    const guarded = await page(check.protected);
    expect(guarded.status === 200 && guarded.text.includes(TEST_USER.email), `signed in, ${check.protected}: ${guarded.status} ${guarded.text.slice(0, 300)}`);
  }
  if (callsApi) {
    const before = callsApi.api.calls.length;
    const shown = await page(callsApi.page);
    const calls = callsApi.api.calls.slice(before);
    expect(calls.some((c) => c.status === 200), `signed in, ${callsApi.page} should call your API with a token for it: ${JSON.stringify(calls)}`);
    expect(shown.status === 200 && shown.text.includes("caller"), `signed in, ${callsApi.page} should show your API's answer: ${shown.status} ${shown.text.slice(0, 400)}`);
  }

  // Sign out: a form's POST, through the issuer's logout, back to the home page.
  const logout = await http("POST", `${base}${check.signOut ?? "/api/auth/logout"}`, {
    headers: { cookie: jar.header(), origin: base, "content-type": "application/x-www-form-urlencoded", ...(check.signOutHeaders ?? {}) },
    body: check.signOutBody ?? "",
  });
  jar.take(logout);
  expect(logout.status >= 300 && logout.status < 400, `sign-out should redirect: ${logout.status} ${logout.text.slice(0, 300)}`);
  const end = new URL(logout.headers.location);
  expect(end.origin === issuer && end.pathname === "/oauth2/logout", `sign-out should end the issuer's session: ${end}`);
  const back = end.searchParams.get("post_logout_redirect_uri");
  expect(back === `${base}/`, `sign-out should land on the home page: ${back}`);
  const again = await page("/");
  expect(again.text.includes(check.signedOut), `signed out again, / should say "${check.signedOut}": ${again.text.slice(0, 300)}`);
}

async function spaGuide(base, check, issuer, project, callsApi) {
  const page = await http("GET", `${base}/`, { headers: NAVIGATE });
  expect(page.status === 200, `/ should answer: ${page.status}`);
  // The dev and preview servers' proxy reaches the issuer.
  const proxied = await http("GET", `${base}${check.proxy}`);
  expect(proxied.status === 200 && proxied.text.includes('"keys"'), `${check.proxy} should reach the issuer's keys through the proxy: ${proxied.status} ${proxied.text.slice(0, 200)}`);
  // The bundle carries the client id and nothing server-only.
  const assets = join(project, check.bundle);
  const bundle = readdirSync(assets).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(assets, f), "utf8")).join("\n");
  expect(bundle.includes(CLIENT_ID), "the bundle should carry the client id");
  expect(!bundle.includes(issuer), "the bundle should not carry the issuer: the browser reaches it through the proxy");
  if (callsApi) {
    // The page signs in for your API (the bundle names it) and calls it on its own origin,
    // which the dev and preview servers pass on: without a token, your API's 401.
    expect(bundle.includes(API_IDENTIFIER), "the bundle should name your API, for the Provider's api");
    const before = callsApi.api.calls.length;
    const reached = await http("GET", `${base}${callsApi.proxy}`);
    const calls = callsApi.api.calls.slice(before);
    expect(
      reached.status === 401 && calls.some((c) => c.path === callsApi.proxy),
      `${callsApi.proxy} should reach your API through the dev server: ${reached.status} ${JSON.stringify(calls)}`,
    );
  }
}

async function apiGuide(base, guide, mint) {
  const route = `${base}${guide.api.route}`;
  const none = await http("GET", route);
  expect(none.status === 401 && /^Bearer/i.test(String(none.headers["www-authenticate"] ?? "")), `no token: 401 with a Bearer challenge, got ${none.status} ${none.headers["www-authenticate"]}`);
  const wrongAudience = await http("GET", route, { headers: { authorization: `Bearer ${await mint({ aud: "api://elsewhere", scope: guide.api.scope })}` } });
  expect(wrongAudience.status === 401, `a token for another API: 401, got ${wrongAudience.status}`);
  const noScope = await http("GET", route, { headers: { authorization: `Bearer ${await mint({ aud: API_IDENTIFIER, scope: "other" })}` } });
  expect(noScope.status === 403 && /insufficient_scope/.test(String(noScope.headers["www-authenticate"] ?? "") + noScope.text), `a token without ${guide.api.scope}: 403 insufficient_scope, got ${noScope.status} ${noScope.text.slice(0, 200)}`);
  const good = await http("GET", route, { headers: { authorization: `Bearer ${await mint({ aud: API_IDENTIFIER, scope: guide.api.scope })}` } });
  expect(good.status === 200 && good.text.includes(TEST_USER.sub), `a good token: 200 naming the caller, got ${good.status} ${good.text.slice(0, 200)}`);
}

// --- one guide -------------------------------------------------------------------

async function checkGuide({ id, guide: base, check, callsApi }, issuer, api) {
  const guide = callsApi ? withCallsApi(base) : base;
  const work = mkdtempSync(join(realpathSync(tmpdir()), `quickstart-${id.replace("+", "-")}-`));
  const project = join(work, guide.scaffold.dir);
  const env = { ...process.env, CI: "1", npm_config_yes: "true", NEXT_TELEMETRY_DISABLED: "1", PONTIVE_KEYLESS: "0" };
  for (const name of Object.keys(env)) if (name.startsWith("PONTIVE_") && name !== "PONTIVE_KEYLESS") delete env[name];
  const step = (label) => process.stdout.write(`  ${label}\n`);

  try {
    step("scaffold");
    await sh((check.scaffold ?? guide.scaffold.commands).join(" && "), work, env);
    step("install");
    await sh(guide.install.map(withVenv(guide)).join(" && "), project, env);
    const local = localSdk(guide, project);
    if (local) {
      step(`local SDK: ${local}`);
      await sh(withVenv(guide)(local), project, env);
    }

    step("apply");
    const values = {
      PONTIVE_ISSUER: issuer.issuer,
      PONTIVE_CLIENT_ID: CLIENT_ID,
      PONTIVE_CLIENT_SECRET: randomBytes(24).toString("base64url"),
      PONTIVE_SESSION_SECRET: randomBytes(32).toString("base64url"),
      PONTIVE_API_IDENTIFIER: API_IDENTIFIER,
      API_URL: api.url,
    };
    writeFileSync(join(project, guide.env.file), envFile(guide, values));
    for (const s of guide.steps) {
      const file = join(project, s.path);
      if (s.action === "edit") {
        writeFileSync(file, applyEdits(readFileSync(file, "utf8"), s.edits, s.path));
      } else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, s.content);
      }
    }

    for (const command of check.verify ?? []) {
      step(command);
      await sh(withVenv(guide)(command), project, env);
    }

    const port = await freePort();
    step(`start on ${port}`);
    const app = await start(withVenv(guide)(check.start.replaceAll("$PORT", String(port))), project, { ...env, PORT: String(port) }, port);
    try {
      const base = `http://127.0.0.1:${port}`;
      if (guide.job === "api") await apiGuide(base, guide, issuer.mint);
      else if (guide.app.type === "spa") await spaGuide(base, check, issuer.issuer, project, callsApi ? { proxy: check.callsApi.proxy, api } : null);
      else await signInGuide(base, check, issuer.issuer, callsApi ? { page: check.callsApi.page, api } : null);
    } catch (err) {
      err.message += `\n--- the app's output ---\n${app.output().slice(-3000)}`;
      throw err;
    } finally {
      app.stop();
    }
    if (!keep) rmSync(work, { recursive: true, force: true });
    else step(`kept ${project}`);
  } catch (err) {
    step(`project kept for a look: ${project}`);
    throw err;
  }
}

/** The command that swaps the released SDK for a local build, or null. */
function localSdk(guide, project) {
  const { QUICKSTARTS_NPM_TARBALLS: npm, QUICKSTARTS_PYTHON_WHEEL: wheel, QUICKSTARTS_GO_SDK: go } = process.env;
  if (guide.language === "python") return wheel ? `pip install --force-reinstall --no-deps ${JSON.stringify(wheel)}` : null;
  if (guide.language === "go") {
    return go ? `go mod edit -replace github.com/pontivehq/pontive-go=${JSON.stringify(go)} && go mod tidy` : null;
  }
  if (!npm) return null;
  const manifest = join(project, "package.json");
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  if (!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((n) => n.startsWith("@pontive/"))) return null;
  // Each tarball by the package it holds (pontive-nextjs-1.2.3.tgz is @pontive/nextjs).
  const tarballs = new Map(
    readdirSync(npm)
      .filter((f) => f.endsWith(".tgz"))
      .map((f) => [`@pontive/${f.replace(/^pontive-/, "").replace(/-\d+\.\d+\.\d+.*\.tgz$/, "")}`, join(npm, f)]),
  );
  // The guide's own packages from the build, and through overrides their
  // @pontive dependencies too, without adding any the guide doesn't install.
  // npm refuses an override that differs from a direct dependency, so the
  // direct ones name the same file.
  pkg.overrides = { ...pkg.overrides, ...Object.fromEntries([...tarballs].map(([name, file]) => [name, `file:${file}`])) };
  for (const field of ["dependencies", "devDependencies"]) {
    for (const name of Object.keys(pkg[field] ?? {})) if (tarballs.has(name)) pkg[field][name] = `file:${tarballs.get(name)}`;
  }
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
  return "npm install --no-audit --no-fund";
}

/** Python guides run inside their virtualenv. */
function withVenv(guide) {
  return (command) => (guide.language === "python" ? `. .venv/bin/activate && ${command}` : command);
}

// --- all of them -----------------------------------------------------------------

// Every guide, and each sign-in guide's callsApi part as `<id>+api`.
const targets = loadGuides().flatMap((g) => (g.guide.callsApi ? [g, { ...g, id: `${g.id}+api`, callsApi: true }] : [g]));
if (args.includes("--list")) {
  console.log(JSON.stringify(targets.map((t) => t.id)));
  process.exit(0);
}
const all = targets.filter((g) => only.length === 0 || only.includes(g.id));
if (all.length === 0) {
  console.error(`no guide named ${only.join(", ")}`);
  process.exit(2);
}

const issuer = await startMockIssuer();
const api = await startReferenceApi(issuer.verify);
const failed = [];
for (const g of all) {
  const started = Date.now();
  console.log(`${g.id}`);
  try {
    await checkGuide(g, issuer, api);
    console.log(`  passed in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (err) {
    failed.push(g.id);
    console.log(`  FAILED: ${err.message}`);
  }
}
await api.close();
await issuer.close();

console.log(failed.length === 0 ? `\nall ${all.length} passed` : `\n${failed.length} of ${all.length} failed: ${failed.join(", ")}`);
process.exit(failed.length === 0 ? 0 : 1);
