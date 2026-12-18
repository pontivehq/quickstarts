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

  return (
    <>
      <AccountMenu />
      <p>Signed in as {session.user.email}</p>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
