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
//
// With QUICKSTARTS_REPORT naming a folder, each check writes <check>.json
// there: whether it passed, the step it failed at, and the versions its
// project installed of what the guide names (pontive-spec 61 §9.7).
//   --keep                                 keep the projects (printed)
//
// Against a real instance instead of the mock issuer (the private CI's
// nightly check, pontive-spec 61 D10): QUICKSTARTS_REAL names a file with the
// instance, the run's user and the guides' clients (real-issuer.mjs). Each
// sign-in is then a real one, in a headless browser (Playwright's Chromium,
// `npx playwright install chromium`), and an API guide's tokens are real.
//
// Against an SDK build not yet released, so an SDK's own CI can run the
// guides before it releases:
//   QUICKSTARTS_NPM_TARBALLS=dir   the @pontive/* tarballs in dir (npm pack)
//   QUICKSTARTS_PYTHON_WHEEL=file  this pontive wheel
//   QUICKSTARTS_GO_SDK=dir         this checkout of pontive-go
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyEdits, envFile, withCallsApi } from "../src/runtime.js";
import { loadGuides } from "./build.mjs";
import { startMockIssuer, TEST_USER } from "./mock-issuer.mjs";
import { claimsOf, loadRealIssuer } from "./real-issuer.mjs";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const only = args.filter((a) => !a.startsWith("--"));

const MOCK_CLIENT_ID = "app_quickstartcheck";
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

/** Signed out: the home page, and a protected page sending a page load to sign in and answering a fetch 401. */
async function signedOutProbes(base, check, page) {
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
}

/**
 * An embedded guide's own sign-in page, signed out: it answers with
 * PontKit's sign-in widget. The mock issuer runs no flow, so the sign-in
 * itself is checked through the SDK's login route, which every server app
 * keeps; against a real instance it is signed in on the page.
 */
async function ownSignInPageProbes(base, check) {
  const own = await http("GET", `${base}${check.signInPage}`, { headers: NAVIGATE });
  expect(own.status === 200 && own.text.includes(check.widget), `signed out, ${check.signInPage} should show the sign-in widget (${check.widget}): ${own.status} ${own.text.slice(0, 300)}`);
}

/** The app's request to the issuer's authorize: PKCE S256, state and nonce, and for your API its resource and read scope. */
function authorizeProbes(authorize, issuer, callsApi) {
  expect(authorize && authorize.origin === issuer && authorize.pathname === "/oauth2/authorize", `sign-in should go to the issuer's authorize: ${authorize}`);
  const q = authorize.searchParams;
  expect(q.get("code_challenge_method") === "S256" && q.get("state") && q.get("nonce") && q.get("response_type") === "code", `authorize needs PKCE S256, state and nonce: ${authorize.search}`);
  if (callsApi) {
    expect(q.get("resource") === API_IDENTIFIER, `sign-in should name your API as the resource: ${authorize.search}`);
    expect((q.get("scope") ?? "").split(" ").includes("read"), `sign-in should ask for your API's read scope: ${q.get("scope")}`);
  }
}

/** What a signed-in page says, for this run's user. */
function signedInText(check, user) {
  return check.signedIn.replaceAll(TEST_USER.email, user.email);
}

async function signInGuide(base, check, issuer, callsApi, embedded) {
  const jar = new Jar();
  const page = async (path) => {
    const res = await http("GET", `${base}${path}`, { headers: { ...NAVIGATE, cookie: jar.header() } });
    jar.take(res);
    return res;
  };

  await signedOutProbes(base, check, page);
  if (embedded) await ownSignInPageProbes(base, check);

  // The hosted sign-in, through its redirects.
  const login = await page(check.signIn ?? "/api/auth/login");
  expect(login.status === 302 || login.status === 307, `sign-in should redirect: ${login.status} ${login.text.slice(0, 200)}`);
  authorizeProbes(new URL(login.headers.location), issuer, callsApi);
  const authorize = new URL(login.headers.location);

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

/**
 * signInGuide against a real instance: the signed-out probes as there, then
 * in a browser the app's sign-in, the hosted page with the run's user, back
 * signed in, and the page's own Sign out through the issuer's logout.
 */
async function realSignInGuide(base, check, issuer, callsApi, shot, embedded) {
  await signedOutProbes(base, check, (path) => http("GET", `${base}${path}`, { headers: NAVIGATE }));
  if (embedded) await ownSignInPageProbes(base, check);

  const { describePage, openBrowser, signIn, textOf, textWith } = await import("./browser.mjs");
  const { page, close } = await openBrowser();
  const seen = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin === issuer.issuer) seen.push(u);
  });
  const user = issuer.user;
  try {
    if (embedded) {
      // On the app's own page: the server pushes the request, so the browser never visits authorize.
      await page.goto(`${base}${check.signInPage}`);
      await signIn(page, user, (u) => u.origin === base && u.pathname !== check.signInPage && !/\/callback\b/.test(u.pathname), shot);
      expect(!seen.some((u) => u.pathname === "/oauth2/authorize"), "an embedded sign-in should not visit the issuer's authorize");
    } else {
      await page.goto(`${base}${check.signIn ?? "/api/auth/login"}`);
      await signIn(page, user, (u) => u.origin === base && !/\/callback\b/.test(u.pathname), shot);
      authorizeProbes(seen.find((u) => u.pathname === "/oauth2/authorize"), issuer.issuer, callsApi);
    }

    await page.goto(`${base}/`);
    const home = await textWith(page, signedInText(check, user));
    expect(home.includes(signedInText(check, user)), `signed in, / should say "${signedInText(check, user)}": ${home.slice(0, 400)}`);
    if (check.protected) {
      const guarded = await page.goto(`${base}${check.protected}`);
      const text = await textWith(page, user.email);
      expect(guarded?.status() === 200 && text.includes(user.email), `signed in, ${check.protected}: ${guarded?.status()} ${text.slice(0, 300)}`);
    }
    if (callsApi) {
      const before = callsApi.api.calls.length;
      const shown = await page.goto(`${base}${callsApi.page}`);
      const text = await textWith(page, "caller");
      const calls = callsApi.api.calls.slice(before);
      expect(calls.some((c) => c.status === 200), `signed in, ${callsApi.page} should call your API with a token for it: ${JSON.stringify(calls)}`);
      expect(shown?.status() === 200 && text.includes("caller"), `signed in, ${callsApi.page} should show your API's answer: ${shown?.status()} ${text.slice(0, 400)}`);
    }

    // Sign out with the page's own button: through the issuer's logout, back to the home page.
    await page.goto(`${base}/`);
    const before = seen.length;
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await until(async () => {
      // An embedded session is ended by revoking its refresh token: no browser holds it at the issuer, so no logout page.
      const logout = seen.slice(before).find((u) => u.pathname === "/oauth2/logout");
      if ((!embedded && !logout) || new URL(page.url()).origin !== base) return null;
      if (embedded) {
        expect(!logout, "an embedded sign-in's sign-out should not visit the issuer's logout");
      } else {
        const back = logout.searchParams.get("post_logout_redirect_uri");
        expect(back === `${base}/`, `sign-out should land on the home page: ${back}`);
      }
      return (await textOf(page).catch(() => "")).includes(check.signedOut) || null;
    }, () => `signed out, back on / saying "${check.signedOut}" (at ${page.url()}, issuer: ${seen.slice(before).map((u) => u.pathname).join(", ") || "not reached"})`);
  } catch (err) {
    if (!err.message.includes(" at http")) err.message += ` ${await describePage(page, shot)}`;
    throw err;
  } finally {
    await close();
  }
}

/** Waits up to 30 s for probe to return a truthy value. */
async function until(probe, describe) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const got = await probe().catch((err) => {
      if (err?.message?.startsWith("sign-out")) throw err;
      return null;
    });
    if (got) return got;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${describe()}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function spaGuide(base, check, issuer, project, callsApi, clientId, shot, hosted) {
  const page = await http("GET", `${base}/`, { headers: NAVIGATE });
  expect(page.status === 200, `/ should answer: ${page.status}`);
  // The dev and preview servers' proxy reaches the issuer.
  const proxied = await http("GET", `${base}${check.proxy}`);
  expect(proxied.status === 200 && proxied.text.includes('"keys"'), `${check.proxy} should reach the issuer's keys through the proxy: ${proxied.status} ${proxied.text.slice(0, 200)}`);
  // The bundle carries the client id and nothing server-only.
  const assets = join(project, check.bundle);
  const bundle = readdirSync(assets).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(assets, f), "utf8")).join("\n");
  expect(bundle.includes(clientId), "the bundle should carry the client id");
  expect(!bundle.includes(issuer.issuer), "the bundle should not carry the issuer: the browser reaches it through the proxy");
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
  if (issuer.user) await (hosted ? realSpaHostedSignIn(base, check, issuer, callsApi, shot) : realSpaSignIn(base, issuer, callsApi, shot));
}

/**
 * A single-page app signing in on the hosted page, against a real instance, in
 * a browser: signed out, / offers Sign in, which sends the browser to the
 * issuer's authorize (PKCE S256, state, and for your API its resource and read
 * scope); the run's user signs in there and lands back on the app, where the
 * account menu names them (and with your API, the page shows its answer); its
 * Sign out returns to the app, signed out.
 */
async function realSpaHostedSignIn(base, check, issuer, callsApi, shot) {
  const { describePage, openBrowser, signIn, textWith } = await import("./browser.mjs");
  const { page, close } = await openBrowser();
  const user = issuer.user;
  const seen = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.origin === issuer.issuer) seen.push(u);
  });
  try {
    await page.goto(`${base}/`);
    await page.getByRole("button", { name: check.signedOut, exact: true }).click();
    const before = callsApi?.api.calls.length ?? 0;
    await signIn(page, user, (u) => u.origin === base, shot);
    authorizeProbes(seen.find((u) => u.pathname === "/oauth2/authorize"), issuer.issuer, callsApi);
    await page.locator("[data-pont-account-menu-user][data-place=trigger]").filter({ hasText: user.email }).waitFor({ timeout: 30_000 });
    if (callsApi) {
      const text = await textWith(page, "caller");
      const calls = callsApi.api.calls.slice(before);
      expect(calls.some((c) => c.status === 200), `signed in, the page should call your API with a token for it: ${JSON.stringify(calls)}`);
      expect(text.includes("caller"), `signed in, the page should show your API's answer: ${text.slice(0, 400)}`);
    }

    await page.locator("[data-pont-account-menu-user][data-place=trigger]").click();
    await page.getByText("Sign out", { exact: true }).click();
    await page.getByRole("button", { name: check.signedOut, exact: true }).waitFor({ timeout: 30_000 });
    expect(new URL(page.url()).origin === base, `signed out, back on the app: ${page.url()}`);
  } catch (err) {
    if (!err.message.includes(" at http")) err.message += ` ${await describePage(page, shot)}`;
    throw err;
  } finally {
    await close();
  }
}

/**
 * A single-page app against a real instance, in a browser: <Authenticated>
 * sends a signed-out visitor to /login, where the app's own sign-in widget
 * signs the run's user in; back on /, the account menu names them (and with
 * your API, the page shows its answer); its Sign out returns to /login.
 */
async function realSpaSignIn(base, issuer, callsApi, shot) {
  const { describePage, openBrowser, signIn, textWith } = await import("./browser.mjs");
  const { page, close } = await openBrowser();
  const user = issuer.user;
  try {
    await page.goto(`${base}/`);
    await page.waitForURL((u) => u.pathname === "/login", { timeout: 30_000 });
    const before = callsApi?.api.calls.length ?? 0;
    await signIn(page, user, (u) => u.origin === base && u.pathname !== "/login", shot);
    await page.locator("[data-pont-account-menu-user][data-place=trigger]").filter({ hasText: user.email }).waitFor({ timeout: 30_000 });
    if (callsApi) {
      const text = await textWith(page, "caller");
      const calls = callsApi.api.calls.slice(before);
      expect(calls.some((c) => c.status === 200), `signed in, the page should call your API with a token for it: ${JSON.stringify(calls)}`);
      expect(text.includes("caller"), `signed in, the page should show your API's answer: ${text.slice(0, 400)}`);
    }

    await page.locator("[data-pont-account-menu-user][data-place=trigger]").click();
    await page.getByText("Sign out", { exact: true }).click();
    await page.getByLabel("Email", { exact: true }).waitFor({ timeout: 30_000 });
    expect(new URL(page.url()).origin === base, `signed out, back on the app's sign-in: ${page.url()}`);
  } catch (err) {
    if (!err.message.includes(" at http")) err.message += ` ${await describePage(page, shot)}`;
    throw err;
  } finally {
    await close();
  }
}

async function apiGuide(base, guide, mint, elsewhere) {
  const route = `${base}${guide.api.route}`;
  // A scope the API has that isn't the one the guide's route needs.
  const otherScope = guide.api.scope === "write" ? "read" : "write";
  const none = await http("GET", route);
  expect(none.status === 401 && /^Bearer/i.test(String(none.headers["www-authenticate"] ?? "")), `no token: 401 with a Bearer challenge, got ${none.status} ${none.headers["www-authenticate"]}`);
  const wrongAudience = await http("GET", route, { headers: { authorization: `Bearer ${await mint({ aud: elsewhere, scope: guide.api.scope })}` } });
  expect(wrongAudience.status === 401, `a token for another API: 401, got ${wrongAudience.status}`);
  const noScope = await http("GET", route, { headers: { authorization: `Bearer ${await mint({ aud: API_IDENTIFIER, scope: otherScope })}` } });
  expect(noScope.status === 403 && /insufficient_scope/.test(String(noScope.headers["www-authenticate"] ?? "") + noScope.text), `a token without ${guide.api.scope}: 403 insufficient_scope, got ${noScope.status} ${noScope.text.slice(0, 200)}`);
  const token = await mint({ aud: API_IDENTIFIER, scope: guide.api.scope });
  const good = await http("GET", route, { headers: { authorization: `Bearer ${token}` } });
  const { sub } = claimsOf(token);
  expect(good.status === 200 && good.text.includes(sub), `a good token: 200 naming the caller ${sub}, got ${good.status} ${good.text.slice(0, 200)}`);
}

// --- one guide -------------------------------------------------------------------

async function checkGuide({ id, guide: base, check, callsApi }, issuer, api) {
  const guide = callsApi ? withCallsApi(base) : base;
  const work = mkdtempSync(join(realpathSync(tmpdir()), `quickstart-${id.replace("+", "-")}-`));
  const project = join(work, guide.scaffold.dir);
  const env = { ...process.env, CI: "1", npm_config_yes: "true", NEXT_TELEMETRY_DISABLED: "1", PONTIVE_KEYLESS: "0" };
  for (const name of Object.keys(env)) if (name.startsWith("PONTIVE_") && name !== "PONTIVE_KEYLESS") delete env[name];
  // The step the check is at, for a failure's report.
  let at = "scaffold";
  const step = (label) => {
    at = label;
    process.stdout.write(`  ${label}\n`);
  };

  try {
    step("scaffold");
    await sh((check.scaffold ?? guide.scaffold.commands).join(" && "), work, env);
    step("install");
    await sh(guide.install.map(withVenv(guide)).map(localInstall).join(" && "), project, env);
    const local = localSdk(guide, project);
    if (local) {
      step(`local SDK: ${local}`);
      await sh(withVenv(guide)(local), project, env);
    }

    step("apply");
    // A real instance's app for a sign-in guide, its framework's: one app serves both ways to sign in, and a
    // +api check signs in with its guide's. An API guide has none.
    const client = (guide.job !== "api" && issuer.client?.(guide.framework)) || { clientId: MOCK_CLIENT_ID };
    const values = {
      PONTIVE_ISSUER: issuer.issuer,
      PONTIVE_CLIENT_ID: client.clientId,
      PONTIVE_CLIENT_SECRET: client.clientSecret ?? randomBytes(24).toString("base64url"),
      PONTIVE_SESSION_SECRET: randomBytes(32).toString("base64url"),
      PONTIVE_API_IDENTIFIER: API_IDENTIFIER,
      API_URL: api.url,
      NUXT_API_URL: api.url,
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
      const real = Boolean(issuer.user);
      at = guide.job === "api" ? "calling the API" : real ? "signing in for real" : "signing in";
      if (guide.job === "api") await apiGuide(base, guide, issuer.mintFor?.(id) ?? issuer.mint, issuer.elsewhere ?? "api://elsewhere");
      else if (guide.app.type === "spa") await spaGuide(base, check, issuer, project, callsApi ? { proxy: check.callsApi.proxy, api } : null, client.clientId, id.replace("+", "-"), guide.signIn === "hosted");
      else if (real) await realSignInGuide(base, check, issuer, callsApi ? { page: check.callsApi.page, api } : null, id.replace("+", "-"), guide.signIn === "embedded");
      else await signInGuide(base, check, issuer.issuer, callsApi ? { page: check.callsApi.page, api } : null, guide.signIn === "embedded");
    } catch (err) {
      err.message += `\n--- the app's output ---\n${app.output().slice(-3000)}`;
      throw err;
    } finally {
      app.stop();
    }
    const versions = versionsOf(project, guide);
    if (!keep) rmSync(work, { recursive: true, force: true });
    else step(`kept ${project}`);
    return versions;
  } catch (err) {
    err.step = at;
    err.versions = versionsOf(project, guide);
    process.stdout.write(`  project kept for a look: ${project}\n`);
    throw err;
  }
}

/**
 * The versions the project installed of what it depends on directly: the
 * framework, the SDK and their peers (npm: package.json's; Python: what the
 * guide's install names; Go: go.mod's direct requires). Empty if the check
 * got no further than its scaffold.
 */
function versionsOf(project, guide) {
  const out = {};
  try {
    if (guide.language === "python") {
      const named = guide.install.join(" ").toLowerCase();
      const lib = join(project, ".venv", "lib");
      for (const py of readdirSync(lib)) {
        for (const entry of readdirSync(join(lib, py, "site-packages"))) {
          const m = /^(.+)-([^-]+)\.dist-info$/.exec(entry);
          const name = m?.[1].toLowerCase().replaceAll("_", "-");
          if (name && name !== "pip" && named.includes(name)) out[m[1]] = m[2];
        }
      }
    } else if (guide.language === "go") {
      const mod = readFileSync(join(project, "go.mod"), "utf8");
      for (const m of mod.matchAll(/^\s*(?:require\s+)?([\w./-]+\.[\w./-]+)\s+(v\S+)(?!.*\/\/ indirect)/gm)) out[m[1]] = m[2];
    } else {
      const pkg = JSON.parse(readFileSync(join(project, "package.json"), "utf8"));
      for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
        try {
          out[name] = JSON.parse(readFileSync(join(project, "node_modules", name, "package.json"), "utf8")).version;
        } catch {
          out[name] = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
        }
      }
    }
  } catch {
    // Not installed yet.
  }
  return out;
}

/** Each tarball in QUICKSTARTS_NPM_TARBALLS by the package it holds (pontive-nextjs-1.2.3.tgz is @pontive/nextjs). */
function npmTarballs() {
  const dir = process.env.QUICKSTARTS_NPM_TARBALLS;
  if (!dir) return new Map();
  return new Map(
    readdirSync(dir)
      .filter((f) => f.endsWith(".tgz"))
      .map((f) => [`@pontive/${f.replace(/^pontive-/, "").replace(/-\d+\.\d+\.\d+.*\.tgz$/, "")}`, join(dir, f)]),
  );
}

/**
 * An install command with each @pontive package npm does not have yet taken
 * from its local build, so a guide can be checked before its SDK's first
 * release. One npm has is installed from it, and swapped after (`localSdk`).
 */
function localInstall(command) {
  const tarballs = npmTarballs();
  if (tarballs.size === 0 || !/^npm (install|i) /.test(command)) return command;
  return command.replace(/@pontive\/[a-z0-9-]+/g, (name) =>
    tarballs.has(name) && !published(name) ? JSON.stringify(tarballs.get(name)) : name,
  );
}

/** Whether npm has the package. */
function published(name) {
  try {
    execFileSync("npm", ["view", name, "name"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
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
  const tarballs = npmTarballs();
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

// Every guide, and each sign-in guide's callsApi part as `<id>+api`. A native
// app's guide is built on macOS instead (scripts/check-ios.mjs).
const targets = loadGuides()
  .filter((g) => g.guide.app?.type !== "native")
  .flatMap((g) => (g.guide.callsApi ? [g, { ...g, id: `${g.id}+api`, callsApi: true }] : [g]));
if (args.includes("--list")) {
  console.log(JSON.stringify(targets.map((t) => t.id)));
  process.exit(0);
}
const all = targets.filter((g) => only.length === 0 || only.includes(g.id));
if (all.length === 0) {
  console.error(`no guide named ${only.join(", ")}`);
  process.exit(2);
}

const issuer = process.env.QUICKSTARTS_REAL ? await loadRealIssuer(process.env.QUICKSTARTS_REAL) : await startMockIssuer();
const api = await startReferenceApi(issuer.verify);
const failed = [];
const reports = process.env.QUICKSTARTS_REPORT;
for (const g of all) {
  const started = Date.now();
  console.log(`${g.id}`);
  let report;
  try {
    const versions = await checkGuide(g, issuer, api);
    console.log(`  passed in ${Math.round((Date.now() - started) / 1000)}s`);
    report = { check: g.id, passed: true, versions };
  } catch (err) {
    failed.push(g.id);
    console.log(`  FAILED: ${err.message}`);
    report = { check: g.id, passed: false, step: err.step ?? null, error: err.message.split("\n--- the app's output ---")[0].slice(0, 2000), versions: err.versions ?? {} };
  }
  if (reports) {
    mkdirSync(reports, { recursive: true });
    writeFileSync(join(reports, `${g.id.replace("+", "-")}.json`), `${JSON.stringify({ ...report, seconds: Math.round((Date.now() - started) / 1000) }, null, 2)}\n`);
  }
}
await api.close();
await issuer.close();

console.log(failed.length === 0 ? `\nall ${all.length} passed` : `\n${failed.length} of ${all.length} failed: ${failed.join(", ")}`);
process.exit(failed.length === 0 ? 0 : 1);
