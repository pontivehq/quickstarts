import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // Your Pontive sign-in page sends the browser back here, where the SDK finishes signing in.
    { path: '/', component: HomeView },
  ],
})

export default router
