<script setup lang="ts">
// Who is signed in, as the server read it for this page.
const { user } = useAuth()
</script>

<template>
  <main>
    <template v-if="user">
      <AccountMenu />
      <p>Signed in as {{ user.email }}</p>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </template>
    <a v-else href="/login">Sign in</a>
  </main>
</template>
