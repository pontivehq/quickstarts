import { createCsrfMiddleware, createStart } from '@tanstack/react-start'
import { pontiveMiddleware } from '@pontive/tanstack-start/server'

export const startInstance = createStart(() => ({
  requestMiddleware: [
    // Start's own check on server functions, which a createStart() of your own turns off.
    createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' }),
    // The SDK's routes under /api/auth, which also carry the widgets' calls,
    // and a fresh session for every request. People sign in on your own
    // /login and /signup pages, with Pontive's widgets.
    pontiveMiddleware({ signInPath: '/login', signUpPath: '/signup' }),
  ],
}))
