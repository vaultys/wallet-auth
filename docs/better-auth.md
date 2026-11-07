# Sign in with VaultysID in Better Auth

Use the `@vaultys/better-auth` server plugin with the standalone wallet verifier. The app verifies the wallet, looks up its linked user, and lets Better Auth issue its usual session cookie. The workspace currently tests Better Auth 1.7.18.

## Configure the server

Add the plugin to your existing Better Auth configuration. Set `baseURL` to the origin serving your sign-in page and Better Auth routes. Use the same `WalletAuthServer` instance for creating, verifying, and consuming attempts.

```ts
import { betterAuth } from "better-auth";
import { vaultysID } from "@vaultys/better-auth";
import { origin, database, walletServer, readBrowserBinding, findLinkedUserId } from "./app-auth";

export const auth = betterAuth({
  baseURL: origin,
  database,
  plugins: [
    vaultysID({
      getBrowserSession: readBrowserBinding,
      consume: (attemptId, binding) => walletServer.consume(attemptId, binding),
      resolveUserId: ({ did }) => findLinkedUserId(did),
    }),
  ],
});
```

The helper functions in the example belong to your app. `readBrowserBinding(request)` reads the server-controlled browser cookie you used when starting the attempt. `findLinkedUserId(did)` returns an existing Better Auth user ID for an enrolled wallet, or `null` to deny sign-in. Store this association during an explicit enrollment or account-linking flow.

## Complete sign-in

Use the [standalone server API](standalone.md#server-api) to start the wallet request, handle the signed exchange, and check its status. Once the app reports that the attempt is verified, call the plugin endpoint from the same browser and origin.

```ts
const response = await fetch("/api/auth/sign-in/vaultysid", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ attemptId }),
});

if (!response.ok) {
  throw new Error("Could not sign in. Start a new wallet request.");
}
```

If your Better Auth instance uses a custom base path, adjust the endpoint accordingly. On success the response sets the Better Auth session cookie. Use your existing session lookup, protected pages, and sign-out flow.

Run the [integration test](../packages/better-auth/test/direct.test.mjs) with `pnpm --filter '@vaultys/better-auth...' test`. It uses a test wallet to complete the signed exchange and verifies that Better Auth recognizes and signs out the resulting session.
