import { AccountMenu } from "@pontive/react-router";
import { getSession } from "@pontive/react-router/server";
import type { Route } from "./+types/home";

// Runs on the server as the signed-in user: the access token never reaches
// the browser, only what the page shows.
export async function loader({ context }: Route.LoaderArgs) {
  const session = getSession(context);
  if (!session) return { user: null, data: null };

  const res = await fetch(`${process.env.API_URL}/api/data`, {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  return { user: session.user, data: await res.text() };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { user, data } = loaderData;

  if (!user) {
    return (
      <main>
        <form action="/api/auth/login">
          <button type="submit">Sign in</button>
        </form>
      </main>
    );
  }

  return (
    <main>
      <AccountMenu />
      <p>Signed in as {user.email}</p>
      <pre>Your API says: {data}</pre>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
