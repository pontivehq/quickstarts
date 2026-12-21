import { Signin } from "@pontive/nextjs";

// Your sign-in page: the widget signs people in here, and the browser never holds a token.
export default function Login() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-8">
      <Signin />
    </main>
  );
}
