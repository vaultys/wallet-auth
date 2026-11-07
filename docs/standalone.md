# Standalone Node.js SDK

## Run the standalone starter

Use Node.js 22.13 or later and pnpm 12.15.

```sh
pnpm install --frozen-lockfile
pnpm dev:direct
```

Open [localhost:4173](http://localhost:4173). Try **PeerJS QR** with your phone and choose **Sign out** to try an 8-digit PeerJS code with the same wallet. To try HTTPS QR, mobile links, or a server-resolved 8-digit code, expose the app behind an HTTPS reverse proxy reachable by the wallet. Set `APP_ORIGIN` to that public origin. `PORT` sets the local listening port and `PEERJS_HOST` sets the signaling host for QR and link attempts.

For **Offline animated QR**, load the page first, then turn off networking on both devices. Open the scanner inside WalletID and point each device's camera at the other device's screen. The demo enrolls the first verified wallet locally and checks that same identity on subsequent offline unlocks. It stores the offline demo's machine identity in this browser and uses a separate machine identity for online sign-in.

This example stores online attempts, enrollment, and sessions in memory and generates a persistent demo machine key in `examples/direct/.wallet-auth-secret`. A real app supplies its own durable machine key, account policy, enrollment storage, and session management. `WalletAuthServer` currently keeps attempts in a single process.

## Standalone SDK modes

The example runs on the integrating app's own backend and uses WalletID's existing challenge exchange. Each mode uses the same verifier.

| Mode | User flow |
| --- | --- |
| HTTPS QR or mobile link | Scan the app's QR code or open WalletID from the same device. Choose a wallet profile and approve. This is the initial enrollment path. |
| PeerJS QR or mobile link | WalletID and the app exchange challenge messages over a WebRTC data channel. The app can configure its PeerServer for link-based sign-in. |
| 8-digit code for returning users | The app displays a code. In WalletID, select the app already linked to the wallet profile, enter the code, and approve. |
| Offline animated QR | The app and WalletID exchange signed challenge messages through their screens and cameras. The relying device verifies the wallet and applies its local access policy. |

## Server API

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

The [channel guide](channels.md) covers PeerJS setup, custom adapters, and wallet compatibility. Validation on physical iOS and Android wallets is a follow-up milestone.
