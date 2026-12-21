// The real sign-in for the check against a real instance (QUICKSTARTS_REAL,
// real-issuer.mjs): a headless Chromium driving Pontive's sign-in widget, on
// the instance's hosted page or on a single-page app's own /login. Playwright
// is loaded only for that check, so the mock check needs no browser.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/** A browser with one page; `close()` when done. */
export async function openBrowser() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  return { page, close: () => browser.close() };
}

/** The page's text, as a person reads it. */
export async function textOf(page) {
  return (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
}

/**
 * The page's text once it says `needle`, or after 15 s whatever it says: a
 * streamed page reveals a <Suspense> boundary's content a moment after load.
 */
export async function textWith(page, needle) {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const text = await textOf(page).catch(() => "");
    if (text.includes(needle) || Date.now() > deadline) return text;
    await page.waitForTimeout(250);
  }
}

/**
 * Where the browser is and what it shows, for a failure: the URL, the text,
 * and with QUICKSTARTS_REPORT a screenshot beside the check's report.
 */
export async function describePage(page, name) {
  const text = await textOf(page).catch(() => "");
  let shot = "";
  if (process.env.QUICKSTARTS_REPORT) {
    mkdirSync(process.env.QUICKSTARTS_REPORT, { recursive: true });
    const file = join(process.env.QUICKSTARTS_REPORT, `${name}.png`);
    if (await page.screenshot({ path: file, fullPage: true }).then(() => true, () => false)) shot = ` (screenshot ${name}.png)`;
  }
  return `at ${page.url()}${shot}: "${text.slice(0, 500)}"`;
}

/**
 * Signs in on the sign-in widget the page shows with email and password, and
 * waits until `done(url)` holds: back on the app, off its callback or its own
 * sign-in page. A refusal fails with the widget's message.
 */
export async function signIn(page, user, done, name) {
  const email = page.getByLabel("Email", { exact: true });
  try {
    await email.waitFor({ timeout: 30_000 });
  } catch (err) {
    throw new Error(`no sign-in form ${await describePage(page, name)}: ${err.message.split("\n")[0]}`);
  }
  await email.fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  try {
    // The instance may offer to set up a passkey once the password is accepted: skip it.
    const skip = page.getByRole("button", { name: "Skip for now", exact: true });
    // Whichever comes first; the other's timeout is caught, the last wait below says what failed.
    await Promise.race([
      page.waitForURL(done, { timeout: 30_000 }).catch(() => {}),
      skip.waitFor({ timeout: 30_000 }).then(() => skip.click(), () => {}),
    ]);
    await page.waitForURL(done, { timeout: 30_000 });
    await page.waitForLoadState("load");
  } catch (err) {
    // By its element: pont-alert carries no role="alert" yet.
    const alert = await page.locator("pont-alert").filter({ hasText: /\S/ }).first().innerText({ timeout: 1_000 }).catch(() => "");
    throw new Error(`signing in did not come back to the app${alert ? ` ("${alert.trim()}")` : ""} ${await describePage(page, name)}: ${err.message.split("\n")[0]}`);
  }
}
