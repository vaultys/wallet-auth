# Auth.js and Next.js

Choose direct sign-in for an app that runs its own wallet verifier. Use OpenID Connect if you already have a VaultysHub issuer. Both modes use the same Next.js starter.

## Run the direct Auth.js starter

Use Node.js 22.13 or later and pnpm 12.15. The example uses the standalone verifier for QR sign-in and lets Auth.js create the session. Copy the environment template and generate two secrets.

```sh
pnpm install --frozen-lockfile
cp examples/nextjs/.env.example examples/nextjs/.env.local
openssl rand -base64 32
(cd examples/nextjs && node --input-type=module -e 'import { VaultysId } from "@vaultys/id"; console.log((await VaultysId.generateMachine()).getSecret("base64"))')
```

Put the generated values into `AUTH_SECRET` and `VAULTYS_APP_SECRET`, respectively. Leave `VAULTYS_AUTH_MODE=direct`. Run `pnpm dev` and open [localhost:3000](http://localhost:3000). Use **PeerJS QR** when testing with a phone on a localhost setup. To use **QR or mobile link** with a separate device, set `AUTH_URL` to the HTTPS origin serving the app so the wallet can reach it.

### Add direct wallet sign-in to an Auth.js app

```ts
import { VaultysIDDirect } from "@vaultys/authjs";
import NextAuth from "next-auth";

export const { auth, handlers, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  providers: [
    VaultysIDDirect({
      getBrowserSession: (request) => readBrowserSessionCookie(request),
      consume: (id, browserSession) => walletServer.consume(id, browserSession),
      resolveUser: (wallet) => findLocalUserByWalletDid(wallet.did),
    }),
  ],
});
```

The browser waits for a verified attempt, then calls `signIn("vaultysid-direct", { attemptId })`. The provider reads the browser binding from a server-controlled cookie, consumes the attempt once, and calls your user lookup. Return a stable application user ID or `null` to deny access. The example looks up a stable account ID in SQLite using the wallet DID. It stores attempts in one server process, so all requests for an attempt must reach that process.

### Link a recovery wallet

1. Sign in and select **Add a recovery wallet** on the account page.
2. Approve the first request with the wallet you used to sign in. Approve the second with the wallet you want to link.
3. Sign out and sign in with the recovery wallet. Both wallets open the same account.
4. To remove a lost wallet, sign in with a different linked wallet, select **Revoke wallet**, and approve with the wallet you're using. The revoked wallet loses access, including existing sessions issued to it.

A wallet already attached to an account cannot be linked to another one. The demo keeps account and revocation records in `.vaultys-accounts.sqlite` under `examples/nextjs` by default. Set `VAULTYS_ACCOUNT_DB` to use a different persistent path. Accounts created in this starter are wallet-first. Integrating apps can use their existing account store and require their own reauthentication for existing password accounts.

## Run the Auth.js starter with VaultysHub

Use Node.js 22.13 or later and pnpm 12.15. In VaultysHub, create an OpenID Connect application and assign it to a test user with an enrolled wallet. Use these client settings.

| Setting | Value |
| --- | --- |
| Redirect URI | `http://localhost:3000/api/auth/callback/vaultysid` |
| Grant and response type | Authorization code, `code` |
| PKCE | Required |
| Scope | `openid` |
| Token endpoint authentication | `client_secret_basic` |
| Subject | Membership ID |

Copy the exact HTTPS issuer from the app's OpenID discovery document. VaultysHub app issuers normally include `/api/oidc/<client-id>`. If your VaultysHub test instance uses a private CA, configure Node to trust its CA with `NODE_EXTRA_CA_CERTS`.

```sh
pnpm install --frozen-lockfile
cp examples/nextjs/.env.example examples/nextjs/.env.local
openssl rand -base64 32
```

Set `VAULTYS_AUTH_MODE=oidc`, set `AUTH_SECRET` to the generated secret, and fill in the VaultysHub values in `examples/nextjs/.env.local`. Run `pnpm dev`, open [localhost:3000](http://localhost:3000), and choose **Sign in with VaultysID**. Approve the request in the wallet. The protected account page shows the issuer and subject. Sign out and repeat to check that they stay the same.

For a device that needs to open the starter outside your development machine, use an HTTPS address reachable from that device. Set `AUTH_URL` to that address and register its full callback URI in VaultysHub.

### VaultysHub provider usage

The starter imports the provider from the local workspace package. The package is currently private.

```ts
import { VaultysID } from "@vaultys/authjs";
import NextAuth from "next-auth";

export const { auth, handlers, signIn, signOut } = NextAuth({
  providers: [VaultysID({ issuer, clientId, clientSecret })],
});
```

Use the verified issuer and subject together as the external account identifier. VaultysHub currently issues membership IDs with that subject setting. A membership ID may be shared across apps, so this starter does not provide pairwise subject identifiers. In VaultysHub mode, the starter uses an Auth.js session cookie. The SQLite account store is used only by direct mode.
