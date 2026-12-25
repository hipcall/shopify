# Hipcall Live Chat for Shopify

Shopify app that adds the Hipcall webchat widget to a store and passes
logged-in customers to Hipcall as verified users.

## How it works

- **Theme app embed** (`extensions/hipcall-widget`): loads the Hipcall widget
  on the storefront. Settings are read from app-data metafields.
- **Settings page** (`app/routes/app._index.jsx`): region, widget ID, tracker
  ID, secret key, phone option, embed status. English and Turkish (`app/i18n.js`).
- **Identity** (`app/routes/proxy.identify.jsx`): the embed signs
  `<customer id>:<email>` with a per-shop signing key; the app proxy
  (`/apps/hipcall/identify`) checks it against Shopify's `logged_in_customer_id`
  and returns `user_hash = HMAC-SHA256(hipcall secret, email)`.
- **Secrets**: the Hipcall secret is stored AES-256-GCM encrypted in the app
  database (`HipcallConfig`), never in Shopify.
- **Webhooks**: `app/uninstalled`, `app/scopes_update` and the mandatory
  privacy webhooks (`/webhooks/compliance`).

## Development

```sh
npm install
shopify app dev
```

Access scopes: `write_app_proxy` only.

## Checks and tests

```sh
npm run lint
npm run typecheck
npm test                 # Vitest, no database or Shopify store needed
npm run test:coverage    # writes coverage/lcov.info
```

The tests mock Shopify's `authenticate` and the Prisma client, so they run
anywhere. `test/extensions/` runs the storefront script
(`hipcall-widget.js`) in jsdom.

CI (`.github/workflows/ci.yml`) runs all of the above on every PR and push,
posts the coverage summary on the PR and fails below `COVERAGE_MINIMUM`. On a
`v*` tag it then builds the image and deploys to the GB cluster; the deploy job
needs the self-hosted runner.
