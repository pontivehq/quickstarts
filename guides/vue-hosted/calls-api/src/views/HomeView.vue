<script setup lang="ts">
import { AccountMenu, SignedIn, SignedOut, useAuth } from '@pontive/vue'
import YourApi from '../components/YourApi.vue'

// Signed out, Sign in sends the browser to your Pontive sign-in page, which
// sends it back here signed in.
const { signInWithRedirect } = useAuth()
</script>

<template>
  <SignedOut>
    <button type="button" @click="signInWithRedirect()">Sign in</button>
  </SignedOut>
  <SignedIn>
    <AccountMenu />
    <YourApi />
  </SignedIn>
</template>
