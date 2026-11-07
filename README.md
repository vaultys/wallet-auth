# Sign in with VaultysID

Add wallet sign-in to your app. VaultysID verifies the wallet, and your app decides which account can sign in and creates its usual session.

## Find your integration

| If you use | Start here |
| --- | --- |
| Node.js or TypeScript | [Standalone SDK and demo](docs/standalone.md) |
| Express or Passport | [Passport strategy and Express starter](docs/passport.md) |
| Next.js or Auth.js | [Auth.js starter](docs/authjs.md#run-the-direct-authjs-starter) |
| Better Auth | [Better Auth plugin](docs/better-auth.md) |
| PHP, Laravel, or Symfony | [Composer client, PHP demo, and framework recipes](docs/php.md) |
| Python, FastAPI, Django, or Flask | [Python client, FastAPI demo, and framework recipes](docs/python.md) |
| Another backend language | [Private HTTP API](docs/verifier-api.md) and [OpenAPI contract](docs/verifier.openapi.yaml) |
| An existing VaultysHub issuer | [Auth.js with VaultysHub OpenID Connect](docs/authjs.md#run-the-authjs-starter-with-vaultyshub) |

Node integrations can run the verifier in the app process. PHP, Python, and other server languages can call the same verifier over a private HTTP connection. Both direct paths work without VaultysHub. Packages are available from this repository. Public registry releases are planned.

## Run the standalone starter

Use Node.js 22.13 or later and pnpm 12.15. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev:direct
```

Open [localhost:4173](http://localhost:4173) and choose **PeerJS QR** to try sign-in with your phone. See the [standalone guide](docs/standalone.md) for HTTPS setup, 8-digit codes, and offline animated QR.

![Standalone VaultysID demo showing QR sign-in, sign-out, and an 8-digit code for a returning wallet](docs/images/direct-demo.gif)

_Recorded with a test wallet._

## Reference and project status

- [Channel adapters](docs/channels.md) for PeerJS, offline QR, and custom transports
- [SDK server methods](docs/standalone.md#server-api) for starting and consuming verified attempts
- [Integration catalog and roadmap](docs/integrations.md) for tested examples, recipes, and planned packages

## Development

```sh
pnpm test
pnpm build
```
