<script setup lang="ts">
// Who is signed in, as the server read it for this page.
const { user } = useAuth()

// Your API's answer, through this app's server (server/api/data.get.ts).
const { data } = await useFetch('/api/data', { immediate: !!user.value })
</script>

<template>
  <main>
    <template v-if="user">
      <AccountMenu />
      <p>Signed in as {{ user.email }}</p>
      <pre>Your API says: {{ data }}</pre>
      <form action="/api/auth/logout" method="post">
        <button type="submit">Sign out</button>
      </form>
    </template>
    <a v-else href="/login">Sign in</a>
  </main>
</template>
