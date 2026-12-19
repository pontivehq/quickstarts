import { createFileRoute } from '@tanstack/react-router'
import { AccountMenu } from '@pontive/tanstack-start'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const { session } = Route.useRouteContext().pontive

  if (!session) {
    return (
      <main>
        <form action="/api/auth/login">
          <button type="submit">Sign in</button>
        </form>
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
