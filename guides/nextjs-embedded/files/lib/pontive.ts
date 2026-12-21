import "server-only";
import { pontiveAuth } from "@pontive/nextjs/server";

// Configured from the PONTIVE_* variables in .env.local. People sign in on
// your own /login and /signup pages, with Pontive's widgets.
export const pontive = pontiveAuth({ signInPath: "/login", signUpPath: "/signup" });
