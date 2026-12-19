// The real sign-in for the check against a real instance (QUICKSTARTS_REAL,
// real-issuer.mjs): a headless Chromium driving Pontive's sign-in widget, on
// the instance's hosted page or on a single-page app's own /login. Playwright
// is loaded only for that check, so the mock check needs no browser.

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
 * Signs in on the sign-in widget the page shows with email and password, and
 * waits until `done(url)` holds: back on the app, off its callback or its own
 * sign-in page. A refusal fails with the widget's message.
 */
export async function signIn(page, user, done) {
  const email = page.getByLabel("Email", { exact: true });
  await email.waitFor({ timeout: 30_000 });
  await email.fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  try {
    await page.waitForURL(done, { timeout: 30_000 });
    await page.waitForLoadState("load");
  } catch (err) {
    // By its element: pont-alert carries no role="alert" yet.
    const alert = await page.locator("pont-alert").filter({ hasText: /\S/ }).first().innerText({ timeout: 1_000 }).catch(() => "");
    throw new Error(`signing in did not come back to the app (at ${page.url()})${alert ? `: "${alert.trim()}"` : ""}: ${err.message.split("\n")[0]}`);
  }
}
