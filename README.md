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

## Standalone SDK roadmap

The next example will run on the integrating app's own backend and use WalletID's existing challenge exchange. The same verifier will support several ways to start sign-in.

| Mode | User flow |
| --- | --- |
| HTTPS QR or mobile link | Scan the app's QR code or open WalletID from the same device. Choose a wallet profile and approve. This is the initial enrollment path. |
| PeerJS QR or mobile link | WalletID and the app exchange challenge messages over a WebRTC data channel. The app can configure its PeerServer for link-based sign-in. |
| 8-digit code for returning users | The app displays a code. In WalletID, select the app already linked to the wallet profile, enter the code, and approve. |
| Offline animated QR | The app and WalletID exchange signed challenge messages through their screens and cameras. The relying device verifies the wallet and applies its local access policy. |

See the [channel integration guide](docs/channels.md) for PeerJS setup, custom adapter requirements, and WalletID compatibility.

### 8-digit code

Implement the existing WalletID server route on the integrating app's domain. Advertise `userCode: true` in `/.well-known/vaultys.json` and serve `POST /api/auth/code` with WalletID's existing request and response format. Server codes start with `0`. Preserve the leading zero and accept spaces or hyphens as display separators.

Bind the attempt to the originating browser and the enrolled wallet. Use WalletID's existing proof derived from the wallet and app keys, the code, and the app origin. Expire attempts, rate-limit lookups, and allow the verified result to be consumed once. A matching code proof starts the signed exchange and the wallet still asks for approval. Test with an enrolled wallet, including leading zero, expired code, wrong wallet, and replay cases.

Also support WalletID's existing PeerJS code mode. These codes start with `1`. The app and enrolled wallet derive the same channel key using their shared secret, the code, and the app DID. The released wallet uses its built-in PeerJS host for code mode. A configurable host is supported for QR and link mode, and changing the host for code mode would require a WalletID change.

### Offline animated QR

Reuse WalletID's existing air-gap transport for two-way animated QR. Both devices need a screen and a camera. The relying device needs the app loaded, its own identity, and enough local account and trust data to decide who gets access. Verification and local unlock must work with networking disabled on both devices. A remote web session requires the app's server to be reachable.

Test the two-way exchange with networking disabled, including an interrupted scan, cancellation, and refusal of an unexpected wallet. Account linking and recovery remain separate milestones.
