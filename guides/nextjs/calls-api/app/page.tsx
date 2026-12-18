import { Suspense } from "react";
import { AccountMenu } from "@pontive/nextjs";
import { pontive } from "@/lib/pontive";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <Suspense>
        <Account />
      </Suspense>
    </main>
  );
}

// Reads the session, so it renders at request time, inside the <Suspense> above.
async function Account() {
  const session = await pontive.auth();

  if (!session) {
    return (
      <form action="/api/auth/login">
        <button type="submit">Sign in</button>
      </form>
    );
  }

  // Your API, called as the signed-in user.
  const answer = await fetch(new URL("/api/data", process.env.API_URL), {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  const data: unknown = answer.ok ? await answer.json() : { status: answer.status };

  return (
    <>
      <AccountMenu />
      <p>Signed in as {session.user.email}</p>
      <pre>Your API says: {JSON.stringify(data)}</pre>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
