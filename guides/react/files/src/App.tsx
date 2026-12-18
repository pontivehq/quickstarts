import { AccountMenu, SignedIn, SignedOut, Signin } from "@pontive/react";

export default function App() {
  return (
    <main>
      <SignedOut>
        <Signin />
      </SignedOut>
      <SignedIn>
        <AccountMenu />
      </SignedIn>
    </main>
  );
}
