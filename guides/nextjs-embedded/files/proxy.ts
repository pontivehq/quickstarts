import type { NextRequest } from "next/server";
import { pontive } from "@/lib/pontive";

// Keeps the session current before anything renders.
export function proxy(request: NextRequest) {
  return pontive.middleware(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
