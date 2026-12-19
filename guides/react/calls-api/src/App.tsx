import { useEffect, useState } from "react";
import { AccountMenu, Authenticated, Signin, Signup, useAccessToken } from "@pontive/react";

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

// /login and /signup are the SDK's sign-in and sign-up pages; every other
// page is for a signed-in user, and <Authenticated> sends anyone else to /login.
export default function App() {
  const { pathname } = window.location;
  if (pathname === "/login") {
    return (
      <main>
        <Signin />
      </main>
    );
  }
  if (pathname === "/signup") {
    return (
      <main>
        <Signup />
      </main>
    );
  }
  return (
    <main>
      <Authenticated>
        <AccountMenu />
        <YourApi />
      </Authenticated>
    </main>
  );
}
