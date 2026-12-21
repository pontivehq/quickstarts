import { useEffect, useState } from "react";
import { AccountMenu, SignedIn, SignedOut, useAccessToken, useSignInWithRedirect } from "@pontive/react";

// Calls your API as the signed-in user, with an access token addressed to it.
function YourApi() {
  const getAccessToken = useAccessToken();
  const [answer, setAnswer] = useState("…");

  useEffect(() => {
    let current = true;
    (async () => {
      const res = await fetch("/api/data", {
        headers: { Authorization: `Bearer ${await getAccessToken()}` },
      });
      const body = JSON.stringify(await res.json());
      if (current) setAnswer(body);
    })().catch((err: unknown) => {
      if (current) setAnswer(String(err));
    });
    return () => {
      current = false;
    };
  }, [getAccessToken]);

  return <pre>Your API says: {answer}</pre>;
}

// Signed out, Sign in sends the browser to your Pontive sign-in page, which
// sends it back here signed in.
export default function App() {
  const signInWithRedirect = useSignInWithRedirect();

  return (
    <main>
      <SignedOut>
        <button type="button" onClick={() => void signInWithRedirect()}>
          Sign in
        </button>
      </SignedOut>
      <SignedIn>
        <AccountMenu />
        <YourApi />
      </SignedIn>
    </main>
  );
}
