# Integrate from any backend language

The standalone verifier provides a private HTTP and JSON API. An app can call it from any backend with an HTTP client, use its existing user database, and issue its usual application session. The verifier handles wallet signatures and transport keys. A VaultysHub installation is optional for integrations that use its OIDC issuer.

## Run the verifier

Install the repository's Node dependencies and run `pnpm dev:verifier` with:

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Canonical public HTTPS origin of the integrating app. Use `http://localhost:<port>` for local testing. |
| `VAULTYS_APP_SECRET` | Persistent base64 VaultysID machine secret. See the [key-generation command](php.md#try-the-plain-php-example). |
| `VAULTYS_VERIFIER_TOKEN` | Random server-only bearer token. For example, generate one with `openssl rand -hex 32`. |
| `VERIFIER_PORT` | Optional localhost port, default `4180`. |

The current verifier listens on localhost and stores attempts in a single process. All calls for an attempt must reach that process.

## Private endpoints

Use the [OpenAPI 3.1 contract](verifier.openapi.yaml) for client generation and schema validation.

Send `Authorization: Bearer <VAULTYS_VERIFIER_TOKEN>` with each request and `Content-Type: application/json` for POST bodies. Keep the bearer token and the verifier address on the backend.

| Method and path | JSON request | Successful response |
| --- | --- | --- |
| `GET /v1/metadata` | — | `{ serverId, signature, timestamp }` |
| `POST /v1/attempt` | `{ browserSession, mode?, enrolledWalletId? }` | `{ id, expiresAt, url?, qr?, code?, peer? }` |
| `POST /v1/frame/{registration}` | `{ frame }` | `{ reply }`, where `reply` is the base64 channel response |
| `POST /v1/attempt/{id}/status` | `{ browserSession }` | `{ status }`, one of `waiting`, `exchanging`, `verified`, `refused`, or `expired` |
| `POST /v1/attempt/{id}/consume` | `{ browserSession }` | `{ wallet: { did, publicId } }`, or `{ wallet: null }` if no verified result is available |
| `POST /v1/attempt/{id}/cancel` | `{ browserSession }` | `{}` |

`browserSession` is a cryptographically random server-side binding. Generate at least 32 random bytes, encode them as base64url or hex, and keep the result in the app's browser session. `expiresAt` is Unix time in milliseconds. `mode` defaults to `https`; the other modes are `peerjs`, `code`, and `peer-code`. Code modes take the enrolled wallet's base64 public identity and return the eight digits as a string. PeerJS modes return the signaling host, peer ID, and frame endpoint.

## App flow

1. Start an attempt from the app backend and show the returned invitation or QR code. Keep the attempt tied to the browser that started it.
2. Serve `GET /.well-known/vaultys.json` on the app's public origin by forwarding the verifier's metadata. At `POST /api/auth/connect/{registration}`, forward the base64 request body as `{ frame }` and return the verifier's `reply` as plain text. See the [PHP example](../examples/php/index.php) for request size limits and CORS handling.
3. After approval, consume the result in a CSRF-protected action on the initiating browser. Look up the verified `did` in your local account store and create the framework's normal session. Consumption is one-time.

The [integration catalog](integrations.md) tracks native wrappers and the planned OpenID Connect bridge. The bridge will provide a configuration path for frameworks that already include an OIDC client.
