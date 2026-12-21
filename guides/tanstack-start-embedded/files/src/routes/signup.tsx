import { createFileRoute } from '@tanstack/react-router'
import { Signup } from '@pontive/tanstack-start'

export const Route = createFileRoute('/signup')({ component: SignUp })

// Your sign-up page.
function SignUp() {
  return (
    <main>
      <Signup />
    </main>
  )
}
