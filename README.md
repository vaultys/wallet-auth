# Sign in with VaultysID

Use the VaultysID wallet for passwordless sign-in. The standalone SDK verifies the wallet on your own backend. The Auth.js integration supports direct sign-in and VaultysHub OpenID Connect.

## Integrations

See the [integration catalog and rollout plan](docs/integrations.md) for supported stacks and planned packages. The [private verifier API](docs/verifier-api.md) works from any backend that can call HTTP and JSON.

## Run the standalone starter

![Standalone VaultysID demo showing QR sign-in, sign-out, and an 8-digit code for a returning wallet](docs/images/direct-demo.gif)

_Recorded with a test wallet._

Use Node.js 22.13 or later and pnpm 12.15.

```sh
pnpm install --frozen-lockfile
pnpm dev:direct
```

Open [localhost:4173](http://localhost:4173). Try **PeerJS QR** with your phone and choose **Sign out** to try an 8-digit PeerJS code with the same wallet. To try HTTPS QR, mobile links, or a server-resolved 8-digit code, expose the app behind an HTTPS reverse proxy reachable by the wallet. Set `APP_ORIGIN` to that public origin. `PORT` sets the local listening port and `PEERJS_HOST` sets the signaling host for QR and link attempts.

For **Offline animated QR**, load the page first, then turn off networking on both devices. Open the scanner inside WalletID and point each device's camera at the other device's screen. The demo enrolls the first verified wallet locally and checks that same identity on subsequent offline unlocks. It stores the offline demo's machine identity in this browser and uses a separate machine identity for online sign-in.

This example stores online attempts, enrollment, and sessions in memory and generates a persistent demo machine key in `examples/direct/.wallet-auth-secret`. A real app supplies its own durable machine key, account policy, enrollment storage, and session management. `WalletAuthServer` currently keeps attempts in a single process.

## Run the direct Auth.js starter

This example uses the standalone verifier for QR sign-in and lets Auth.js create the session. Copy the example environment file and generate the two secrets.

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

Use the verified issuer and subject together as the external account identifier. VaultysHub currently issues membership IDs with that subject setting. A membership ID may be shared across apps, so this starter does not provide pairwise subject identifiers. The starter uses a session cookie and has no local account database.

## Better Auth

Use the [Better Auth plugin guide](docs/better-auth.md) to sign in to existing Better Auth accounts using the standalone verifier.

## Development

```sh
pnpm test
pnpm build
```

## Standalone SDK modes

The example runs on the integrating app's own backend and uses WalletID's existing challenge exchange. Each mode uses the same verifier.

| Mode | User flow |
| --- | --- |
| HTTPS QR or mobile link | Scan the app's QR code or open WalletID from the same device. Choose a wallet profile and approve. This is the initial enrollment path. |
| PeerJS QR or mobile link | WalletID and the app exchange challenge messages over a WebRTC data channel. The app can configure its PeerServer for link-based sign-in. |
| 8-digit code for returning users | The app displays a code. In WalletID, select the app already linked to the wallet profile, enter the code, and approve. |
| Offline animated QR | The app and WalletID exchange signed challenge messages through their screens and cameras. The relying device verifies the wallet and applies its local access policy. |

### Server API

Initialize `WalletAuthServer` from `@vaultys/wallet-auth/server` with a VaultysID machine identity and the app's canonical origin. The SDK verifies a wallet and returns its v1 DID and public identity. The app owns its account policy and decides whether to create a session.

| App action | SDK method |
| --- | --- |
| Create an attempt from the browser's server-controlled session | `start({ browserSession, mode, enrolledWalletId, expectedDid })` |
| Serve signed site metadata at `GET /.well-known/vaultys.json` | `wellKnown()` |
| Handle the wallet frame at `POST /api/auth/connect/:registration` | `walletFrame(registration, base64Body)` |
| Read the status from the initiating browser | `status(id, browserSession)` |
| Consume the result once after approval | `consume(id, browserSession)` |
| Cancel an attempt | `cancel(id, browserSession)` |

Pass the enrolled wallet's stored public identity for either code mode. WalletID selects the route from the first digit. Codes are eight-character strings with a leading `0` for HTTPS or `1` for PeerJS. Codes expire in at most one minute and the wallet still asks for approval. PeerJS code mode uses WalletID's built-in signaling host. Use a WalletID build that derives the HTTPS channel key locally. The app and wallet use the full code, including its prefix, along with their shared secret and the app origin for HTTPS or app DID for PeerJS. HTTPS goes directly to the same exchange endpoint as QR sign-in. Keep browser session IDs out of wallet invitations. VaultysHub computer codes that use the older lookup endpoint require a separate issuer migration.

The [channel guide](docs/channels.md) covers PeerJS setup, custom adapters, and wallet compatibility. Validation on physical iOS and Android wallets is a follow-up milestone.
