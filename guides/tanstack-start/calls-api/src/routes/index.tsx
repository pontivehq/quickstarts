import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { AccountMenu } from '@pontive/tanstack-start'
import { sessionMiddleware } from '@pontive/tanstack-start/server'

// Runs on the server as the signed-in user, and refuses anyone else: the
// access token never reaches the browser.
const getData = createServerFn()
  .middleware([sessionMiddleware])
  .handler(async ({ context }) => {
    const res = await fetch(`${process.env.API_URL}/api/data`, {
      headers: { authorization: `Bearer ${context.session.accessToken}` },
    })
    return res.text()
  })

export const Route = createFileRoute('/')({
  loader: ({ context }) => (context.pontive.session ? getData() : null),
  component: Home,
})

function Home() {
  const { session } = Route.useRouteContext().pontive
  const data = Route.useLoaderData()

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
      <pre>Your API says: {data}</pre>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </main>
  )
}
