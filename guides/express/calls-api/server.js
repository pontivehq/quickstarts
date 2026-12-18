import express from "express";
import { createServerAuth } from "@pontive/server";
import { getSession, pontiveRoutes, pontiveSession, requireSession } from "@pontive/server/express";

// Configured from the PONTIVE_* variables in .env.local. Sign-in also asks for
// your API's read scope, so the session's access token is addressed to it.
const pontive = createServerAuth({
  api: { resource: process.env.PONTIVE_API_IDENTIFIER, scopes: ["read"] },
});

const app = express();
app.use(pontiveRoutes(pontive)); // /api/auth/login, /api/auth/callback, /api/auth/logout
app.use(pontiveSession(pontive)); // keeps the session current ahead of your routes

app.get("/", (req, res) => {
  const session = getSession(req);
  if (!session) {
    return res.send('<form action="/api/auth/login"><button>Sign in</button></form>');
  }
  res.send(`<p>Signed in as ${escapeHtml(session.user.email ?? session.user.id)}</p>
<p><a href="/account">Account</a></p>
<form method="post" action="/api/auth/logout"><button>Sign out</button></form>`);
});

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

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
