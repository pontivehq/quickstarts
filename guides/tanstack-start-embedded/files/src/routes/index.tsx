import { createFileRoute } from '@tanstack/react-router'
import { AccountMenu } from '@pontive/tanstack-start'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const { session } = Route.useRouteContext().pontive

  if (!session) {
    return (
      <main>
        <a href="/login">Sign in</a>
      </main>
    )
  }

  return (
    <main>
      <AccountMenu />
      <p>Signed in as {session.user.email}</p>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </main>
  )
}
