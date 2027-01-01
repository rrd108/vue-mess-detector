# CORS

The `cors` rule warns when a Nuxt route sets `Access-Control-Allow-Origin` to `*` in `nuxt.config.ts` or `nuxt.config.js`.

## Why review this header?

Browsers normally prevent scripts on one origin from reading responses from another. Cross-origin resource sharing (CORS) lets the server grant access. With `*`, scripts on any origin can read the response to a request made without credentials, provided the other CORS checks pass.

This can be intentional for public data. Review which routes the wildcard covers before using it across an entire API.

### Permissive configuration

```ts
export default defineNuxtConfig({
  routeRules: {
    '/api/**': {
      headers: { 'Access-Control-Allow-Origin': '*' },
    },
  },
})
```

### Restricted configuration

If only one web app needs cross-origin access, specify its trusted origin.

```ts
export default defineNuxtConfig({
  routeRules: {
    '/api/**': {
      headers: { 'Access-Control-Allow-Origin': 'https://app.example.com' },
    },
  },
})
```

If no cross-origin reads are needed, omit the header. Consider [Nuxt Security](https://nuxt-security.vercel.app/) to manage CORS policies. Keep authentication and authorization checks on the server because CORS only controls browser access to responses.

The rule checks static headers in `routeRules` and `nitro.routeRules`. It skips dynamic policies and headers added by infrastructure such as a reverse proxy.
