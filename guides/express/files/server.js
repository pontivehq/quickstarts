import express from "express";
import { createServerAuth } from "@pontive/server";
import { getSession, pontiveRoutes, pontiveSession, requireSession } from "@pontive/server/express";

// Configured from the PONTIVE_* variables in .env.local.
const pontive = createServerAuth();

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
app.get("/account", requireSession(), (req, res) => {
  res.json({ user: getSession(req).user });
});

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
