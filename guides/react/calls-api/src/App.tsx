import { useEffect, useState } from "react";
import { AccountMenu, SignedIn, SignedOut, Signin, useAccessToken } from "@pontive/react";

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

export default function App() {
  return (
    <main>
      <SignedOut>
        <Signin />
      </SignedOut>
      <SignedIn>
        <AccountMenu />
        <YourApi />
      </SignedIn>
    </main>
  );
}
