<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAuth } from '@pontive/vue'

const { getToken } = useAuth()
const answer = ref('…')

// Calls your API as the signed-in user, with an access token addressed to it.
onMounted(async () => {
  try {
    const res = await fetch('/api/data', {
      headers: { Authorization: `Bearer ${await getToken()}` },
    })
    answer.value = JSON.stringify(await res.json())
  } catch (err) {
    answer.value = String(err)
  }
})
</script>

<template>
  <pre>Your API says: {{ answer }}</pre>
</template>
