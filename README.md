# Sign in with VaultysID

Use the VaultysID wallet for passwordless sign-in through VaultysHub. This repository currently contains an Auth.js provider and a Next.js starter that demonstrates the login and logout flow with an Auth.js session. VaultysHub serves the wallet approval flow and issues OpenID Connect tokens.

## Run the starter

Use Node.js 22.13 or later and pnpm 12.15. In VaultysHub, create an OpenID Connect application and assign it to a test user with an enrolled wallet. Configure the client as follows.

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

Set `AUTH_SECRET` to the generated secret and fill in the VaultysHub values in `examples/nextjs/.env.local`. Run `pnpm dev`, open [localhost:3000](http://localhost:3000), and choose **Sign in with VaultysID**. Approve the request in the wallet. The protected account page shows the issuer and subject. Sign out and repeat to check that they stay the same.

For a device that needs to open the starter outside your development machine, use an HTTPS address reachable from that device. Set `AUTH_URL` to that address and register its full callback URI in VaultysHub.

## Provider usage

The starter imports the provider from the local workspace package. The package is currently private.

```ts
import { VaultysID } from "@vaultys/authjs";
import NextAuth from "next-auth";

export const { auth, handlers, signIn, signOut } = NextAuth({
  providers: [VaultysID({ issuer, clientId, clientSecret })],
});
```

Use the verified issuer and subject together as the external account identifier. VaultysHub currently issues membership IDs with that subject setting. A membership ID may be shared across apps, so this starter does not provide pairwise subject identifiers. The starter uses a session cookie and has no local account database.

## Development

```sh
pnpm test
pnpm build
```

Next milestones are validating the flow with the released iOS and Android wallets, adding account linking and recovery, and extracting the direct browser and server SDK.
