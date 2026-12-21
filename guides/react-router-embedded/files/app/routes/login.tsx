import { Signin } from "@pontive/react-router";

// Your sign-in page: the widget signs people in here, and the browser never holds a token.
export default function Login() {
  return (
    <main>
      <Signin />
    </main>
  );
}
