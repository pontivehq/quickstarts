import express from "express";
import { createServerAuth } from "@pontive/server";
import { getSession, pontiveRoutes, pontiveSession, requireSession } from "@pontive/server/express";

// Configured from the PONTIVE_* variables in .env.local. People sign in on
// your own /login and /signup pages; sign-in also asks for your API's read
// scope, so the session's access token is addressed to it.
const pontive = createServerAuth({
  signInPath: "/login",
  signUpPath: "/signup",
  api: { resource: process.env.PONTIVE_API_IDENTIFIER, scopes: ["read"] },
});

const app = express();
app.use(pontiveRoutes(pontive)); // /api/auth/login, /callback, /logout, and the widgets' calls
app.use(pontiveSession(pontive)); // keeps the session current ahead of your routes

app.get("/", (req, res) => {
  const session = getSession(req);
  if (!session) {
    return res.send('<a href="/login">Sign in</a>');
  }
  res.send(`<p>Signed in as ${escapeHtml(session.user.email ?? session.user.id)}</p>
<p><a href="/account">Account</a></p>
<form method="post" action="/api/auth/logout"><button>Sign out</button></form>`);
});

// Your sign-in and sign-up pages: the widget signs people in here, and the browser never holds a token.
app.get("/login", widgetPage("pont-signin"));
app.get("/signup", widgetPage("pont-signup"));

// Signed in only: a page load is sent to sign in and back, anything else gets a 401.
app.get("/account", requireSession(), async (req, res) => {
  const session = getSession(req);
  // Your API, called as the signed-in user.
  const answer = await fetch(new URL("/api/data", process.env.API_URL), {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  res.json({ user: session.user, api: answer.ok ? await answer.json() : { status: answer.status } });
});

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));

// A page with one of Pontive's widgets, loaded from the CDN. The provider takes
// the server's props, with the browser SDK, which in server mode only runs the flow.
function widgetPage(widget) {
  return async (req, res) => {
    if (getSession(req)) return res.redirect("/");
    const props = await pontive.providerProps(req.headers.cookie);
    res.send(`<!doctype html>
<meta charset="utf-8">
<pont-provider id="pontive"><${widget}></${widget}></pont-provider>
<script type="module">
  import { loadWebComponents } from "https://cdn.jsdelivr.net/npm/@pontive/pontkit-loader@1.33.39/+esm";
  import { Auth } from "https://cdn.jsdelivr.net/npm/@pontive/oidc-client@1.17.6/+esm";

  const props = ${scriptJson(props)};
  await loadWebComponents({ domain: props.domain, runtimeConfig: props.runtimeConfig });
  Object.assign(document.getElementById("pontive"), props, { sdk: Auth });
</script>`);
  };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// JSON a <script> can hold: no "</script>" can close it early.
function scriptJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
