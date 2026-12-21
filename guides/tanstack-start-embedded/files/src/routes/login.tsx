import { createFileRoute } from '@tanstack/react-router'
import { Signin } from '@pontive/tanstack-start'

export const Route = createFileRoute('/login')({ component: Login })

// Your sign-in page: the widget signs people in here, and the browser never holds a token.
function Login() {
  return (
    <main>
      <Signin />
    </main>
  )
}
