import { fileURLToPath, URL } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { pontive } from '@pontive/pontkit-loader/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Your API, reached through the dev server: the browser calls /api on its
  // own origin, so the API needs no CORS. In production, route /api the same
  // way on the app's host.
  const { API_URL } = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: API_URL, changeOrigin: true } }

  return {
    plugins: [vue(), vueDevTools(), pontive()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: { proxy },
    preview: { proxy },
  }
})
