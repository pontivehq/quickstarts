import { AccountMenu } from "@pontive/react-router";
import { getSession } from "@pontive/react-router/server";
import type { Route } from "./+types/home";

export function loader({ context }: Route.LoaderArgs) {
  // The user, never the session: the session holds the access token.
  return { user: getSession(context)?.user ?? null };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { user } = loaderData;

  if (!user) {
    return (
      <main>
        <a href="/login">Sign in</a>
      </main>
    );
  }

  return (
    <main>
      <AccountMenu />
      <p>Signed in as {user.email}</p>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
