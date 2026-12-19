import { AccountMenu, Authenticated, Signin, Signup } from "@pontive/react";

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
      </Authenticated>
    </main>
  );
}
