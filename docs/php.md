# Sign in with VaultysID in PHP

Install the Composer client in your PHP app. A private Node verifier runs the wallet protocol, including wallet key types supported by the standalone SDK. Your PHP app owns user lookup and session creation. This setup works without VaultysHub.

## Try the plain PHP example

Install PHP 8.1 or later with cURL, Composer, Node.js 22.13 or later, and pnpm 12.15. From the repository root:

```sh
composer install
pnpm install --frozen-lockfile
export APP_ORIGIN=http://localhost:8080
export VAULTYS_VERIFIER_TOKEN="$(openssl rand -hex 32)"
export VAULTYS_APP_SECRET="$(cd packages/wallet-auth && node --input-type=module -e 'import { VaultysId } from "@vaultys/id"; console.log((await VaultysId.generateMachine()).getSecret("base64"))')"
pnpm dev:verifier
```

In another terminal, set the same `APP_ORIGIN` and `VAULTYS_VERIFIER_TOKEN`, then run:

```sh
php -S localhost:8080 -t examples/php examples/php/index.php
```

Open [localhost:8080](http://localhost:8080) and start sign-in. When testing with a separate phone, use an HTTPS origin that the phone can reach and set `APP_ORIGIN` to that origin in both processes. The verifier listens on localhost port 4180 by default. Set `VERIFIER_PORT` on the verifier and `VAULTYS_VERIFIER_URL` on the PHP side to change it. Persist the machine secret across restarts so the wallet continues to recognize the app.

The example accepts any verified wallet and uses a native PHP session. A real app maps the verified DID to an allowed local user. The verifier keeps attempts in one process.

## Install in an existing PHP app

Until there is a tagged Composer release, use a local checkout of this repository:

```sh
composer config repositories.vaultys path /absolute/path/to/wallet-auth
composer require 'vaultys/wallet-auth:@dev'
```

Create a server-side client with `new Vaultys\WalletAuth\Verifier($url, $token)`. Keep the verifier token in server configuration. Use `start($binding)` and `status($id, $binding)` from the app's login flow. The binding is a random server-side string stored in the browser's PHP session. Only publish the invitation and QR image to the browser.

Expose `GET /.well-known/vaultys.json` from `metadata()` and `POST /api/auth/connect/{registration}` from `walletFrame($registration, $body)`. The latter returns the base64 reply as plain text. The [example router](../examples/php/index.php) shows CORS and request size limits for those two wallet routes.

When the originating browser completes the attempt, call `consume($id, $binding)` once in a CSRF-protected action. Look up the returned `did` in the app's wallet-to-user mapping, and create the app's usual authenticated session.

### Laravel

Add the wallet endpoints as routes and put the browser actions under Laravel's web session and CSRF middleware. After consuming the verified attempt, load the associated user, call `Auth::login($user)`, and regenerate the request session. [Laravel authentication](https://laravel.com/docs/13.x/authentication)

### Symfony

Add the wallet endpoints to a controller and keep the browser's binding and CSRF token in the app session. After consuming the verified attempt, load the associated `UserInterface` and call `Security::login($user)` on the app's stateful firewall. [Symfony Security](https://symfony.com/doc/current/security.html#login-programmatically)

The plain PHP example was smoke-tested end to end. Laravel and Symfony are recipes for using the same client with their existing session systems.
