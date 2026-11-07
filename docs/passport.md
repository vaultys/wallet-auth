# Sign in with VaultysID in Express and Passport

`@vaultys/passport` provides a Passport strategy for the standalone wallet verifier. The strategy consumes a verified attempt and asks your app which user it belongs to. Passport then creates its usual session.

## Run the Express starter

Use Node.js 22.13 or later and pnpm 12.15. From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm dev:express
```

Open [localhost:8082](http://localhost:8082). The Express starter uses the same browser interface as the standalone demo. Choose **PeerJS QR** to try sign-in with a phone while the app runs on localhost. For HTTPS QR or server-routed codes from another device, set `APP_ORIGIN` to the HTTPS origin the wallet can reach.

The starter uses an in-memory Express session store and generates a demo machine identity at startup. Set `VAULTYS_APP_SECRET` to reuse an identity, and `EXPRESS_SESSION_SECRET` to supply a session signing secret. The [starter source](../examples/express/app.mjs) shows the verifier routes and where to plug in your own account lookup and session store.

## Integrate with an existing Passport app

Use the workspace package `@vaultys/passport`. It is currently unpublished. Mount your existing session middleware before Passport, and use your existing user serialization and lookup. [Passport sessions](https://www.passportjs.org/concepts/authentication/sessions/)

```ts
import { VaultysIDStrategy } from "@vaultys/passport";

passport.use(new VaultysIDStrategy({
  getBrowserSession: (request) => readWalletBinding(request),
  consume: (id, binding) => walletServer.consume(id, binding),
  resolveUser: ({ did }) => findLinkedUser(did),
}));

app.post(
  "/sign-in/wallet",
  requireSameOrigin,
  express.json({ limit: "4kb" }),
  passport.authenticate("vaultysid"),
  (request, response) => response.json({ signedIn: request.isAuthenticated() }),
);
```

The sample helpers belong to the app. `readWalletBinding` reads the same server-controlled browser binding you passed when starting the attempt. `findLinkedUser` looks up a permitted local user by the verified wallet DID or returns `null`. `requireSameOrigin` protects the browser action against cross-site requests.

Use the [standalone server API](standalone.md#server-api) for the invitation, wallet frame exchange, and status. Once the attempt is verified, submit `{ attemptId }` in a same-origin JSON POST. The Passport strategy checks the initiating browser and consumes the attempt once. Keep the app's usual session middleware, protected routes, and logout flow.

Run the [Express integration test](../examples/express/test/sign-in.test.mjs) with `pnpm --filter 'wallet-auth-express...' test`.
