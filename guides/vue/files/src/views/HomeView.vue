<script setup lang="ts">
import { AccountMenu, useAuth } from '@pontive/vue'

const { user } = useAuth()
</script>

<template>
  <AccountMenu />
  <p>Signed in as {{ user?.email }}</p>
</template>
