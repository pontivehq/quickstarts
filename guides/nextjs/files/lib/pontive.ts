import "server-only";
import { pontiveAuth } from "@pontive/nextjs/server";

// Configured from the PONTIVE_* variables in .env.local.
export const pontive = pontiveAuth();
