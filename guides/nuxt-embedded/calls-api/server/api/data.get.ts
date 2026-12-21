import { requireSession } from '@pontive/nuxt/server'

// Your API, called as the signed-in user with their access token. Anyone
// signed out gets a 401 from requireSession.
export default defineEventHandler(async (event) => {
  const session = requireSession(event)
  const { apiUrl } = useRuntimeConfig(event)
  return await $fetch<unknown>('/api/data', {
    baseURL: apiUrl,
    headers: { authorization: `Bearer ${session.accessToken}` },
  })
})
