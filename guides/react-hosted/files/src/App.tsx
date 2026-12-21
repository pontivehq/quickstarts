import { AccountMenu, SignedIn, SignedOut, useSignInWithRedirect } from "@pontive/react";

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
      </SignedIn>
    </main>
  );
}
