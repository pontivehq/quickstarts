import { handleAuth } from "@pontive/react-router/server";

// Sign-in, its callback and sign-out, under /api/auth.
export const loader = handleAuth;
export const action = handleAuth;
