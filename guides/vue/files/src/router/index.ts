import { createRouter, createWebHistory } from 'vue-router'
import { requireAuth, Signin, Signup } from '@pontive/vue'
import HomeView from '../views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // The SDK's sign-in and sign-up pages: Pontive's widgets.
    { path: '/login', component: Signin },
    { path: '/signup', component: Signup },
    // Every other page is for a signed-in user: requireAuth() sends anyone else to /login.
    { path: '/', component: HomeView, beforeEnter: requireAuth() },
  ],
})

export default router
