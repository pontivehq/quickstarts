<script setup lang="ts">
// Who is signed in, as the server read it for this page.
const { user } = useAuth()
</script>

<template>
  <PontiveProvider>
    <main>
      <template v-if="user">
        <AccountMenu />
        <p>Signed in as {{ user.email }}</p>
        <form action="/api/auth/logout" method="post">
          <button type="submit">Sign out</button>
        </form>
      </template>
      <form v-else action="/api/auth/login">
        <button type="submit">Sign in</button>
      </form>
    </main>
  </PontiveProvider>
</template>
