import "server-only";
import { pontiveAuth } from "@pontive/nextjs/server";

// Configured from the PONTIVE_* variables in .env.local. Sign-in also asks for
// your API's read scope, so the session's access token is addressed to it.
export const pontive = pontiveAuth({
  api: { resource: process.env.PONTIVE_API_IDENTIFIER, scopes: ["read"] },
});
