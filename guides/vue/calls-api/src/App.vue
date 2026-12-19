<script setup lang="ts">
import { PontiveProvider } from '@pontive/vue'
</script>

<template>
  <PontiveProvider>
    <main>
      <RouterView />
    </main>
  </PontiveProvider>
</template>
