import { pontive } from '@pontive/pontkit-loader/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Your API, reached through the dev server: the browser calls /api on its
  // own origin, so the API needs no CORS. In production, route /api the same
  // way on the app's host.
  const { API_URL } = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: API_URL, changeOrigin: true } }

  return {
    plugins: [react(), pontive()],
    server: { proxy },
    preview: { proxy },
  }
})
